const {test} = require('node:test');
const assert = require('node:assert/strict');
const Adapter = require('../src/adapters/aeroDataBoxFlight.adapter');
const health = require('../src/services/flightLookupHealth');
const Booking = require('../src/services/booking.service');

test('empty HTTP 204 is an empty result even without JSON', async () => {
  const adapter = new Adapter({apiKey:'test', host:'test', baseUrl:'https://example.invalid'},
    {get: async () => ({status:204, data:''})});
  assert.deepEqual(await adapter.fetchFlights('BX725','2027-01-13'), []);
});
test('alerts aggregate by airline, expire and do not store flight numbers', () => {
  health.record('BX725','missing',0);
  health.record('BX726','errors',0);
  assert.equal(health.snapshot(0)[0].alert,false);
  health.record('BX725','ok',0);
  assert.deepEqual(health.snapshot(0),[{airline:'BX',missing:1,errors:1,ok:1,attempts:3,failurePercent:67,alert:true}]);
  assert.deepEqual(health.snapshot(3600000),[]);
});
test('overnight transfer uses validated local departure day and keeps old fallback', () => {
  const input={scheduledPickupAt:'2027-01-14T01:00:00+07:00',transfer:{flightNumber:'BX725'}};
  const service=Object.create(Booking.prototype);
  assert.equal(service.resolveTransferFlight(input).flightDate,'2027-01-14');
  input.transfer.departure={scheduledAt:'2027-01-13T11:00:00Z',scheduledLocal:'2027-01-13T20:00:00+09:00'};
  assert.equal(service.resolveTransferFlight(input).flightDate,'2027-01-13');
});