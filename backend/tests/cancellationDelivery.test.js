const test = require('node:test');
const assert = require('node:assert/strict');
const { EmailNotificationAdapter, sendCancellation } = require('../src/services/notificationDelivery.adapters');
const OutboxProcessor = require('../src/services/outboxProcessor.service');
const OutboxRepository = require('../src/repositories/outbox.repository');

test('missing and malformed email never reach SMTP', async () => {
  const adapter = new EmailNotificationAdapter({ smtp: { host: 'mock', from: 'test@example.org' },
    transport: { sendMail: assert.fail } });
  const n = { type: 'BOOKING_CANCELLED', recipient_type: 'GUEST_BOOKING' };
  assert.equal((await adapter.send(n)).error, 'PERMANENT_MISSING_ADDRESS');
  for (const email of ['bad', 'a@b.co,x@y.com', 'x@example.com\nBcc:x']) {
    assert.equal((await adapter.send({ ...n, recipient_email: email })).error, 'PERMANENT_INVALID_RECIPIENT');
  }
});

test('only definite temporary rejection retries, capped at three sends', async () => {
  for (const [code, expected] of [[451, 3], [550, 1], [undefined, 1]]) {
    let calls = 0;
    await assert.rejects(sendCancellation({ async sendMail() {
      calls++;
      throw Object.assign(new Error(), { command: 'DATA', responseCode: code });
    } }, {}, async () => {}));
    assert.equal(calls, expected);
  }
  let calls = 0;
  assert.equal(await sendCancellation({ async sendMail() {
    if (++calls === 1) throw Object.assign(new Error(), { command: 'CONN', code: 'EDNS' });
    return 'accepted';
  } }, {}, async () => {}), 'accepted');
  assert.equal(calls, 2);
});

test('recovery after restart claims abandoned work once and resumes pending channels', async () => {
  let expired = false;
  let status = 'PROCESSING';
  const conn = { async beginTransaction() {}, async commit() {}, release() {},
    async query() { return [[{ id: 9, event_type: 'booking.cancelled', status, expired, payload: {} }]]; } };
  const repo = new OutboxRepository({ getConnection: async () => conn });
  repo.dueCancellations = async () => [9];
  repo.markCompleted = async () => { status = 'COMPLETED'; };
  const work = [];
  const service = { handleDomainEvent: async () => work.push('event'),
    notificationRepository: { flagInterruptedCancellations: async () => 0, dueCancellationDeliveries: async () => expired && !work.includes('delivery') ? [7] : [] },
    processDeliveries: async () => work.push('delivery') };
  const processor = new OutboxProcessor(repo, () => service);
  await processor.recoverCancellations();
  assert.deepEqual(work, []);
  expired = true;
  await Promise.all([processor.recoverCancellations(), processor.recoverCancellations()]);
  await processor.recoverCancellations();
  assert.deepEqual(work, ['event', 'delivery']);
});

test('SQL recovery selects only tagged work and prevents duplicate external claims', {
  skip: !process.env.GUEST_LOOKUP_TEST_DB,
}, async () => {
  const database = process.env.GUEST_LOOKUP_TEST_DB;
  assert.match(database, /^qa_guest_lookup_[a-z0-9_]+$/);
  const db = await require('mysql2/promise').createConnection({
    host: process.env.GUEST_LOOKUP_TEST_DB_HOST || '127.0.0.1',
    port: Number(process.env.GUEST_LOOKUP_TEST_DB_PORT || 3306),
    user: 'root', password: '', database,
  });
  try {
    const NotificationRepository = require('../src/repositories/notification.repository');
    const deliveries = new NotificationRepository(db);
    const events = new OutboxRepository(db);
    await db.query('CREATE TEMPORARY TABLE outbox_events(id INT, event_type TEXT, status TEXT, retry_count INT, max_retries INT, scheduled_at DATETIME, updated_at DATETIME, payload JSON)');
    await db.query("INSERT INTO outbox_events VALUES (1,'booking.cancelled','PROCESSING',0,3,NOW(),NOW()-INTERVAL 11 MINUTE,?), (2,'booking.cancelled','PENDING',0,3,NOW(),NOW()-INTERVAL 1 HOUR,'{}')", [JSON.stringify({ asyncCancellation: true })]);
    assert.deepEqual(await events.dueCancellations(), [1]);
    await db.query('CREATE TEMPORARY TABLE notifications(id INT,type TEXT,deleted_at DATETIME,payload JSON)');
    await db.query("INSERT INTO notifications VALUES(1,'BOOKING_CANCELLED',NULL,?)", [JSON.stringify({asyncCancellation:true})]);
    await db.query('CREATE TEMPORARY TABLE notification_deliveries(id INT,notification_id INT,delivery_status TEXT,attempt_count INT,last_error TEXT,updated_at DATETIME)');
    await db.query("INSERT INTO notification_deliveries VALUES(11,1,'FAILED',1,NULL,NOW()-INTERVAL 2 MINUTE)");
    assert.deepEqual(await deliveries.dueCancellationDeliveries(), [1]);
    const item = { id: 11, attempt_count: 1 };
    assert.equal(await deliveries.reserveCancellationChannel(item), true);
    assert.equal(await deliveries.reserveCancellationChannel(item), false);
    assert.deepEqual(await deliveries.dueCancellationDeliveries(), []);
    await db.query('UPDATE notification_deliveries SET updated_at=NOW()-INTERVAL 11 MINUTE');
    assert.equal(await deliveries.flagInterruptedCancellations(), 1);
    assert.equal(await deliveries.flagInterruptedCancellations(), 0);
  } finally {
    await db.end();
  }
});
