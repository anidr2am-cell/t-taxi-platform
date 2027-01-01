const test = require('node:test');
const assert = require('node:assert/strict');
const Service = require('../src/services/notification.service');

test('legacy airport arrival deliveries cannot send or retry', async () => {
  const results = [];
  await Service.prototype.processDeliveries.call({
    notificationRepository: {
      findById: async () => ({type:'CUSTOMER_GATE_ARRIVED'}),
      findDeliveriesByNotificationId: async () =>
        ['PENDING','FAILED','DELIVERED'].map(delivery_status => ({delivery_status})),
    },
    recordDeliveryResult: async (_, d, r) => results.push([d.delivery_status, r.status]),
  }, 1);
  assert.deepEqual(results, [['PENDING','SKIPPED'],['FAILED','SKIPPED']]);
});
