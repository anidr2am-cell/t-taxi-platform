const test = require('node:test');
const assert = require('node:assert/strict');
const { generateKeyPairSync } = require('node:crypto');
const { deleteApp, getApps } = require('firebase-admin/app');
const { getMessaging } = require('firebase-admin/messaging');
const { FcmNotificationAdapter } = require('../src/services/notificationDelivery.adapters');
const DELIVERY_STATUS = require('../src/constants/notificationDeliveryStatus');

test('FCM adapter reuses the configured Firebase app and submits one message offline', async (t) => {
  const config = require('../src/config/env');
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const original = config.firebase;
  config.firebase = {
    projectId: 'offline-test',
    clientEmail: 'offline@example.invalid',
    privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  };
  t.after(() => { config.firebase = original; });
  const app = require('../src/config/firebase').initFirebase();
  assert.ok(app);
  t.after(() => deleteApp(app));
  const send = t.mock.method(getMessaging(app), 'send', async () => 'offline-id');
  const adapter = new FcmNotificationAdapter({ firebase: config.firebase });
  const result = await adapter.send({
    id: 1, type: 'TEST', title: 'Test', body: 'Offline', fcmToken: 'offline-test-token',
  });
  assert.equal(result.status, DELIVERY_STATUS.DELIVERED);
  assert.deepEqual(getApps(), [app]);
  assert.equal(send.mock.callCount(), 1);
  assert.equal(send.mock.calls[0].arguments[0].token, 'offline-test-token');
});
