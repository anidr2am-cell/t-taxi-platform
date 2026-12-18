const { afterEach, test } = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test';
process.env.DB_USER = process.env.DB_USER || 'test';
process.env.DB_NAME = process.env.DB_NAME || 'ttaxi_test';
process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'test-access-secret-value';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-refresh-secret-value';

const BookingStatusService = require('../src/services/bookingStatus.service');
const AppError = require('../src/utils/AppError');
const ERROR_CODES = require('../src/constants/errorCodes');
const ROLES = require('../src/constants/roles');
const BOOKING_STATUS = require('../src/constants/reservationStatus');
const { appEvents, EVENTS } = require('../src/events');
const { driverUserRoom, setRealtimeIo } = require('../src/socket/realtime');

const actor = { id: 7, role: ROLES.ADMIN };

function createBooking(overrides = {}) {
  return {
    id: 10,
    booking_number: 'TX202607010001',
    status: 'PENDING',
    total_amount: '1600.00',
    currency: 'THB',
    payment_status: 'UNPAID',
    payment_method: 'PAY_DRIVER',
    customer_user_id: 55,
    driver_id: 9,
    driver_user_id: 99,
    scheduled_pickup_at: '2026-07-25 15:00:00',
    ...overrides,
  };
}

function createHarness({
  booking = createBooking(),
  commitError = null,
  activeAssignment = { id: 1 },
  mileageService = null,
} = {}) {
  const calls = {
    beginTransaction: 0,
    commit: 0,
    rollback: 0,
    release: 0,
    updateStatus: 0,
    insertStatusLog: 0,
    insertActivityLog: 0,
    outboxInsert: 0,
    outboxDispatch: 0,
  };
  const records = {};
  const conn = {
    async beginTransaction() {
      calls.beginTransaction += 1;
    },
    async commit() {
      calls.commit += 1;
      if (commitError) throw commitError;
    },
    async rollback() {
      calls.rollback += 1;
    },
    release() {
      calls.release += 1;
    },
  };
  const pool = {
    async getConnection() {
      return conn;
    },
  };
  const repository = {
    async findByBookingNumberForUpdate() {
      return booking;
    },
    async markReviewRequestEligible() {},
    async updateStatus(_conn, bookingId, status, actorUserId, statusFields) {
      calls.updateStatus += 1;
      records.updateStatus = { bookingId, status, actorUserId, statusFields };
    },
    async insertStatusLog(_conn, bookingId, log) {
      calls.insertStatusLog += 1;
      records.statusLog = { bookingId, log };
    },
    async insertActivityLog(_conn, bookingId, activity) {
      calls.insertActivityLog += 1;
      records.activityLog = { bookingId, activity };
    },
    async updateCommissionFields(_conn, bookingId, fields) {
      calls.updateCommissionFields = (calls.updateCommissionFields ?? 0) + 1;
      records.commissionFields = { bookingId, fields };
    },
    async completeActiveAssignment(_conn, bookingId) {
      calls.completeActiveAssignment = (calls.completeActiveAssignment ?? 0) + 1;
      records.completeActiveAssignment = { bookingId };
    },
    async clearAssignmentOnCancel(_conn, bookingId, actorUserId, reason) {
      calls.clearAssignmentOnCancel = (calls.clearAssignmentOnCancel ?? 0) + 1;
      records.clearAssignmentOnCancel = { bookingId, actorUserId, reason };
      return { id: 1, driver_id: booking.driver_id };
    },
    async findActiveGuestTokenForBooking() {
      return { id: 1 };
    },
    async findActiveAssignmentForUpdate() {
      return activeAssignment;
    },
  };
  const outboxRepository = {
    async insertNotificationEvent(_conn, data) {
      calls.outboxInsert += 1;
      records.outbox = data;
      return 42;
    },
  };
  const outboxProcessor = {
    async dispatchOutboxIds(ids) {
      calls.outboxDispatch += 1;
      records.dispatchedIds = ids;
    },
  };

  return {
    calls,
    records,
    service: new BookingStatusService(
      pool,
      repository,
      outboxRepository,
      outboxProcessor,
      mileageService,
    ),
  };
}

function collectEvents(eventName) {
  const events = [];
  const listener = (payload) => events.push(payload);
  appEvents.on(eventName, listener);
  return {
    events,
    stop() {
      appEvents.off(eventName, listener);
    },
  };
}

afterEach(() => {
  appEvents.removeAllListeners(EVENTS.BOOKING_CONFIRMED);
});

test('valid transition writes logs and outbox event after commit', async () => {
  const harness = createHarness();

  const result = await harness.service.transition(
    'TX202607010001',
    { status: 'CONFIRMED', reason: 'PAYMENT_CONFIRMED', memo: 'manual confirm' },
    actor,
  );

  assert.equal(result.status, 'CONFIRMED');
  assert.equal(result.idempotent, false);
  assert.equal(harness.calls.updateStatus, 1);
  assert.equal(harness.calls.insertStatusLog, 1);
  assert.equal(harness.calls.insertActivityLog, 1);
  assert.equal(harness.calls.commit, 1);
  assert.equal(harness.calls.rollback, 0);
  assert.equal(harness.calls.outboxInsert, 1);
  assert.equal(harness.calls.outboxDispatch, 1);
  assert.deepEqual(harness.records.dispatchedIds, [42]);

  assert.deepEqual(harness.records.activityLog.activity.payload, {
    bookingNumber: 'TX202607010001',
    previousStatus: 'PENDING',
    newStatus: 'CONFIRMED',
    changedByUserId: 7,
    changedByRole: 'ADMIN',
    occurredAt: harness.records.activityLog.activity.payload.occurredAt,
    driverId: 9,
    reason: 'PAYMENT_CONFIRMED',
    memo: 'manual confirm',
  });
  assert.match(harness.records.activityLog.activity.payload.occurredAt, /^\d{4}-\d{2}-\d{2}T/);

  assert.equal(harness.records.outbox.eventType, EVENTS.BOOKING_CONFIRMED);
  assert.equal(harness.records.outbox.aggregateId, 10);
  const event = harness.records.outbox.payload;
  assert.equal(event.eventName, EVENTS.BOOKING_CONFIRMED);
  assert.match(event.eventId, /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.equal(event.bookingId, 10);
  assert.equal(event.bookingNumber, 'TX202607010001');
  assert.equal(event.previousStatus, 'PENDING');
  assert.equal(event.newStatus, 'CONFIRMED');
  assert.equal(event.actorUserId, 7);
  assert.equal(event.actorRole, 'ADMIN');
  assert.equal(event.driverId, 9);
  assert.equal(event.occurredAt, harness.records.activityLog.activity.payload.occurredAt);
});

test('invalid transition returns INVALID_STATUS_TRANSITION', async () => {
  const harness = createHarness();

  await assert.rejects(
    () => harness.service.transition('TX202607010001', { status: 'COMPLETED' }, actor),
    (err) => err instanceof AppError
      && err.errorCode === ERROR_CODES.INVALID_STATUS_TRANSITION,
  );

  assert.equal(harness.calls.updateStatus, 0);
  assert.equal(harness.calls.insertStatusLog, 0);
  assert.equal(harness.calls.insertActivityLog, 0);
  assert.equal(harness.calls.rollback, 1);
});

test('dedicated admin completion can move any assigned trip status to settlement pending', async () => {
  for (const status of [
    BOOKING_STATUS.DRIVER_ASSIGNED,
    BOOKING_STATUS.ON_ROUTE,
    BOOKING_STATUS.DRIVER_ARRIVED,
    BOOKING_STATUS.PICKED_UP,
  ]) {
    const harness = createHarness({ booking: createBooking({ status }) });
    const result = await harness.service.transition(
      'TX202607010001',
      { status: BOOKING_STATUS.SETTLEMENT_PENDING, reason: 'ADMIN_COMPLETE_TRIP' },
      actor,
      {
        allowAdminCompleteActiveTrip: true,
        requireActiveAssignment: true,
      },
    );

    assert.equal(result.status, BOOKING_STATUS.SETTLEMENT_PENDING, status);
    assert.equal(harness.calls.updateStatus, 1, status);
  }
});

test('dedicated admin completion rejects a booking without an active assignment', async () => {
  const harness = createHarness({
    booking: createBooking({ status: BOOKING_STATUS.DRIVER_ASSIGNED }),
    activeAssignment: null,
  });

  await assert.rejects(
    () => harness.service.transition(
      'TX202607010001',
      { status: BOOKING_STATUS.SETTLEMENT_PENDING },
      actor,
      {
        allowAdminCompleteActiveTrip: true,
        requireActiveAssignment: true,
      },
    ),
    (err) => err instanceof AppError
      && err.errorCode === ERROR_CODES.NO_ACTIVE_ASSIGNMENT,
  );
});

test('same-status request is idempotent and creates no duplicate side effects', async () => {
  const harness = createHarness({ booking: createBooking({ status: 'PICKED_UP' }) });
  const collector = collectEvents(EVENTS.TRIP_PICKED_UP);

  const result = await harness.service.transition(
    'TX202607010001',
    { status: 'PICKED_UP' },
    actor,
  );

  collector.stop();

  assert.equal(result.status, 'PICKED_UP');
  assert.equal(result.idempotent, true);
  assert.equal(harness.calls.updateStatus, 0);
  assert.equal(harness.calls.insertStatusLog, 0);
  assert.equal(harness.calls.insertActivityLog, 0);
  assert.equal(harness.calls.commit, 1);
  assert.equal(harness.calls.rollback, 0);
  assert.equal(collector.events.length, 0);
});

test('repeated same-status request does not duplicate logs', async () => {
  const harness = createHarness({ booking: createBooking({ status: 'CONFIRMED' }) });

  await harness.service.transition('TX202607010001', { status: 'CONFIRMED' }, actor);
  await harness.service.transition('TX202607010001', { status: 'CONFIRMED' }, actor);

  assert.equal(harness.calls.updateStatus, 0);
  assert.equal(harness.calls.insertStatusLog, 0);
  assert.equal(harness.calls.insertActivityLog, 0);
  assert.equal(harness.calls.commit, 2);
});

test('transaction failure prevents outbox dispatch', async () => {
  const harness = createHarness({ commitError: new Error('commit failed') });

  await assert.rejects(
    () => harness.service.transition('TX202607010001', { status: 'CONFIRMED' }, actor),
    /commit failed/,
  );

  assert.equal(harness.calls.updateStatus, 1);
  assert.equal(harness.calls.insertStatusLog, 1);
  assert.equal(harness.calls.insertActivityLog, 1);
  assert.equal(harness.calls.outboxInsert, 1);
  assert.equal(harness.calls.outboxDispatch, 0);
  assert.equal(harness.calls.rollback, 1);
});

test('ON_ROUTE transition enqueues TRIP_ON_ROUTE outbox event', async () => {
  const harness = createHarness({
    booking: createBooking({ status: BOOKING_STATUS.DRIVER_ASSIGNED }),
  });

  await harness.service.transition(
    'TX202607010001',
    { status: BOOKING_STATUS.ON_ROUTE },
    { id: 99, role: ROLES.DRIVER },
  );

  assert.equal(harness.records.outbox.eventType, EVENTS.TRIP_ON_ROUTE);
});

test('SETTLEMENT_PENDING transition enqueues TRIP_ENDED outbox event', async () => {
  const harness = createHarness({
    booking: createBooking({ status: BOOKING_STATUS.PICKED_UP }),
  });

  await harness.service.transition(
    'TX202607010001',
    { status: BOOKING_STATUS.SETTLEMENT_PENDING },
    { id: 99, role: ROLES.DRIVER },
  );

  assert.equal(harness.records.outbox.eventType, EVENTS.TRIP_ENDED);
});

test('ending a commission-exempt trip waives settlement and completes it immediately', async () => {
  const mileageCalls = [];
  const harness = createHarness({
    booking: createBooking({
      status: BOOKING_STATUS.PICKED_UP,
      commission_exempt: 1,
    }),
    mileageService: {
      async accrueForBooking(bookingId) {
        mileageCalls.push(bookingId);
      },
    },
  });

  const result = await harness.service.transition(
    'TX202607010001',
    { status: BOOKING_STATUS.SETTLEMENT_PENDING },
    { id: 99, role: ROLES.DRIVER },
  );

  assert.equal(result.status, BOOKING_STATUS.COMPLETED);
  assert.equal(harness.records.updateStatus.status, BOOKING_STATUS.COMPLETED);
  assert.equal(harness.records.commissionFields.fields.commissionStatus, 'WAIVED');
  assert.equal(harness.records.commissionFields.fields.commissionAmount, 0);
  assert.equal(harness.calls.completeActiveAssignment, 1);
  assert.equal(harness.records.outbox.eventType, EVENTS.TRIP_COMPLETED);
  assert.deepEqual(mileageCalls, [10]);
});

test('ending a driver-collected admin trip uses its calculated settlement amount', async () => {
  const harness = createHarness({
    booking: createBooking({
      status: BOOKING_STATUS.PICKED_UP,
      booking_source: 'ADMIN_MANUAL',
      commission_exempt: 0,
      commission_amount: '100.00',
    }),
  });
  const result = await harness.service.transition(
    'TX202607010001',
    { status: BOOKING_STATUS.SETTLEMENT_PENDING },
    actor,
  );
  assert.equal(result.status, BOOKING_STATUS.SETTLEMENT_PENDING);
  assert.equal(harness.records.commissionFields.fields.commissionStatus, 'DUE');
  assert.equal(harness.records.commissionFields.fields.commissionAmount, 100);
});

test('COMPLETED transition closes active driver assignment', async () => {
  const harness = createHarness({
    booking: createBooking({ status: 'SETTLEMENT_PENDING' }),
  });

  const result = await harness.service.transition(
    'TX202607010001',
    { status: 'COMPLETED' },
    { id: 99, role: ROLES.ADMIN },
  );

  assert.equal(result.status, 'COMPLETED');
  assert.equal(harness.calls.completeActiveAssignment, 1);
  assert.deepEqual(harness.records.completeActiveAssignment, { bookingId: 10 });
});

test('customer can cancel DRIVER_ASSIGNED when more than 2h remain', async () => {
  const harness = createHarness({
    booking: createBooking({ status: BOOKING_STATUS.DRIVER_ASSIGNED }),
  });
  const deadlineMs = Date.parse('2026-07-25T13:00:00+07:00');

  const result = await harness.service.transition(
    'TX202607010001',
    { status: BOOKING_STATUS.CANCELLED, reason: 'CUSTOMER_CANCELLED' },
    { id: 55, role: ROLES.CUSTOMER },
    { nowMs: deadlineMs - 1000 },
  );

  assert.equal(result.status, BOOKING_STATUS.CANCELLED);
  assert.equal(harness.calls.clearAssignmentOnCancel, 1);
  assert.equal(harness.records.clearAssignmentOnCancel.reason, 'CUSTOMER_CANCELLED');
  assert.equal(harness.records.outbox.eventType, EVENTS.BOOKING_CANCELLED);
});

test('customer cancel emits assignment released socket with CUSTOMER_CANCELLED after commit', async () => {
  const emitted = [];
  setRealtimeIo({
    to(room) {
      return {
        emit(event, payload) {
          emitted.push({ room, event, payload });
        },
      };
    },
  });
  const harness = createHarness({
    booking: createBooking({
      status: BOOKING_STATUS.DRIVER_ASSIGNED,
      driver_user_id: 99,
    }),
  });
  const deadlineMs = Date.parse('2026-07-25T13:00:00+07:00');

  try {
    await harness.service.transition(
      'TX202607010001',
      { status: BOOKING_STATUS.CANCELLED, reason: 'CUSTOMER_CANCELLED' },
      { id: 55, role: ROLES.CUSTOMER },
      { nowMs: deadlineMs - 1000 },
    );

    assert.equal(emitted.length, 1);
    assert.equal(emitted[0].room, driverUserRoom(99));
    assert.equal(emitted[0].event, 'driver:assignment:released');
    assert.equal(emitted[0].payload.bookingNumber, 'TX202607010001');
    assert.equal(emitted[0].payload.reasonCode, 'CUSTOMER_CANCELLED');
    assert.equal(emitted[0].payload.bookingStatus, BOOKING_STATUS.CANCELLED);
    assert.ok(emitted[0].payload.releasedAt);
    assert.equal(emitted[0].payload.guestAccessToken, undefined);
    assert.equal(emitted[0].payload.phone, undefined);
  } finally {
    setRealtimeIo(null);
  }
});

test('customer cancel rollback emits no socket event', async () => {
  const emitted = [];
  setRealtimeIo({
    to(room) {
      return {
        emit(event, payload) {
          emitted.push({ room, event, payload });
        },
      };
    },
  });
  const harness = createHarness({
    booking: createBooking({ status: BOOKING_STATUS.DRIVER_ASSIGNED }),
    commitError: new Error('commit failed'),
  });
  const deadlineMs = Date.parse('2026-07-25T13:00:00+07:00');

  try {
    await assert.rejects(
      () => harness.service.transition(
        'TX202607010001',
        { status: BOOKING_STATUS.CANCELLED },
        { id: 55, role: ROLES.CUSTOMER },
        { nowMs: deadlineMs - 1000 },
      ),
    );
    assert.equal(emitted.length, 0);
  } finally {
    setRealtimeIo(null);
  }
});

test('customer cannot cancel DRIVER_ASSIGNED at exact 2h deadline', async () => {
  const harness = createHarness({
    booking: createBooking({ status: BOOKING_STATUS.DRIVER_ASSIGNED }),
  });
  const deadlineMs = Date.parse('2026-07-25T13:00:00+07:00');

  await assert.rejects(
    () => harness.service.transition(
      'TX202607010001',
      { status: BOOKING_STATUS.CANCELLED },
      { id: 55, role: ROLES.CUSTOMER },
      { nowMs: deadlineMs },
    ),
    (err) => err instanceof AppError
      && err.errorCode === ERROR_CODES.INVALID_STATUS_TRANSITION
      && err.errors?.[0]?.reason === 'WITHIN_TWO_HOURS',
  );
  assert.equal(harness.calls.updateStatus, 0);
});

test('admin can force-cancel DRIVER_ASSIGNED inside 2h window', async () => {
  const harness = createHarness({
    booking: createBooking({ status: BOOKING_STATUS.DRIVER_ASSIGNED }),
  });
  const deadlineMs = Date.parse('2026-07-25T13:00:00+07:00');

  const result = await harness.service.transition(
    'TX202607010001',
    { status: BOOKING_STATUS.CANCELLED, reason: 'ADMIN_FORCE' },
    { id: 7, role: ROLES.ADMIN },
    { nowMs: deadlineMs + 60_000 },
  );

  assert.equal(result.status, BOOKING_STATUS.CANCELLED);
  assert.equal(harness.records.clearAssignmentOnCancel.reason, 'ADMIN_CANCELLED');
});

test('customer cancel via guest token clears assignment', async () => {
  const harness = createHarness({
    booking: createBooking({
      status: BOOKING_STATUS.DRIVER_ASSIGNED,
      customer_user_id: null,
    }),
  });
  const deadlineMs = Date.parse('2026-07-25T13:00:00+07:00');

  const result = await harness.service.cancelByCustomer(
    'TX202607010001',
    { guestAccessToken: 'guest-token-value' },
    null,
    { nowMs: deadlineMs - 1000 },
  );

  assert.equal(result.status, BOOKING_STATUS.CANCELLED);
  assert.equal(harness.calls.clearAssignmentOnCancel, 1);
  assert.equal(result.canCancel, false);
  assert.equal(result.cancellationBlockedReason, 'ALREADY_CANCELLED');
});

test('duplicate customer cancel is idempotent', async () => {
  const harness = createHarness({
    booking: createBooking({ status: BOOKING_STATUS.CANCELLED }),
  });

  const result = await harness.service.cancelByCustomer(
    'TX202607010001',
    { guestAccessToken: 'guest-token-value' },
    null,
  );

  assert.equal(result.status, BOOKING_STATUS.CANCELLED);
  assert.equal(result.idempotent, true);
  assert.equal(harness.calls.updateStatus, 0);
  assert.equal(harness.calls.clearAssignmentOnCancel ?? 0, 0);
});

test('customer cannot cancel ON_ROUTE even with ample time', async () => {
  const harness = createHarness({
    booking: createBooking({ status: BOOKING_STATUS.ON_ROUTE }),
  });
  const deadlineMs = Date.parse('2026-07-25T13:00:00+07:00');

  await assert.rejects(
    () => harness.service.transition(
      'TX202607010001',
      { status: BOOKING_STATUS.CANCELLED },
      { id: 55, role: ROLES.CUSTOMER },
      { nowMs: deadlineMs - 3_600_000 },
    ),
    (err) => err instanceof AppError
      && err.errorCode === ERROR_CODES.INVALID_STATUS_TRANSITION,
  );
});

test('admin cannot PATCH DRIVER_ASSIGNED to OPEN without dedicated unassign API', async () => {
  const harness = createHarness({
    booking: createBooking({ status: BOOKING_STATUS.DRIVER_ASSIGNED }),
  });

  await assert.rejects(
    () => harness.service.transition(
      'TX202607010001',
      { status: BOOKING_STATUS.OPEN },
      { id: 7, role: ROLES.ADMIN },
    ),
    (err) => err instanceof AppError
      && err.errorCode === ERROR_CODES.INVALID_STATUS_TRANSITION,
  );
  assert.equal(harness.calls.updateStatus, 0);
});

test('guest cancellation commits before dispatch and does not block on mail', async () => {
  const h = createHarness({ booking: createBooking({ status: BOOKING_STATUS.DRIVER_ASSIGNED, customer_user_id: null }) });
  let finished = false;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let dispatched;
  h.service.outboxProcessor.dispatchOutboxIds = async ids => {
    assert.deepEqual(ids, [42]);
    assert.equal(h.calls.commit, 1);
    dispatched = gate.then(() => { finished = true; });
    await dispatched;
  };
  const result = await h.service.cancelByCustomer('TX202607010001',
    { guestAccessToken: 'guest-token-value' }, null, { nowMs: Date.parse('2026-07-25T12:59:59+07:00') });
  assert.equal(result.status, BOOKING_STATUS.CANCELLED);
  assert.equal(finished, false);
  assert.equal(h.records.outbox.payload.asyncCancellation, true);
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(dispatched);
  release();
  await dispatched;
  assert.equal(finished, true);
});

test('missing cancellation event rolls back without waking delivery', async () => {
  const h = createHarness({ booking: createBooking({ status: BOOKING_STATUS.DRIVER_ASSIGNED, customer_user_id: null }) });
  h.service.outboxRepository.insertNotificationEvent = async () => null;
  await assert.rejects(h.service.cancelByCustomer('TX202607010001',
    { guestAccessToken: 'guest-token-value' }, null, { nowMs: Date.parse('2026-07-25T12:59:59+07:00') }), /event was not saved/);
  assert.equal(h.calls.commit, 0);
  assert.equal(h.calls.rollback, 1);
  assert.equal(h.calls.outboxDispatch, 0);
});
