const test = require('node:test');
const assert = require('node:assert/strict');
const Repo = require('../src/repositories/booking.repository');
const { adminManualBookingCreateSchema, adminManualBookingUpdateSchema } = require('../src/validators/admin.validator');
const { normalizeDeparture, scheduleFromRow } = require('../src/utils/adminBookingSchedule.util');
const Operations = require('../src/services/adminOperations.service');
const departure = { scheduledAt: '2099-12-01T15:40:00Z', scheduledLocal: '2099-12-02T00:40:00+09:00', airportCode: 'ICN' };

for (const schema of [adminManualBookingCreateSchema, adminManualBookingUpdateSchema]) {
  test('admin transfer validation retains selected departure with stripUnknown enabled', () => {
    const result = schema.extract('transfer').validate({ flightNumber: '7C2551', departure }, { stripUnknown: true });
    assert.ifError(result.error);
    assert.deepEqual(result.value.departure, { ...departure, scheduledAt: new Date(departure.scheduledAt).toISOString() });
    for (const invalid of [
      { ...departure, scheduledLocal: '2099-12-02T00:40:00' },
      { ...departure, scheduledLocal: '2099-12-02T00:40:00+07:00' },
      { scheduledAt: departure.scheduledAt },
    ]) assert.ok(schema.extract('transfer').validate({ departure: invalid }).error);
  });
}

for (const existing of [false, true]) test(`selected departure persists on ${existing ? 'update' : 'insert'} without changing pickup`, async () => {
  const calls = [];
  const repo = new Repo({});
  const snapshot = normalizeDeparture('7C2551', departure);
  await repo.upsertTransferDetails({ async query(sql, params) {
    calls.push({ sql, params });
    return sql.includes('SELECT id') ? [[...(existing ? [{ id: 2 }] : [])]] : [{}];
  } }, 1, { flightNumber: '7C2551', flightDate: '2099-12-02', flightRawData: snapshot });
  const write = calls.at(-1);
  assert.match(write.sql, /flight_raw_data/);
  assert.doesNotMatch(write.sql, /scheduled_pickup_at|assignments|settlements/);
  const stored = JSON.parse(write.params.find(p => typeof p === 'string' && p.startsWith('{')));
  assert.deepEqual(stored, snapshot);
  assert.equal(scheduleFromRow({ flight_number: '7C2551', flight_raw_data: stored }).localAt, '2099-12-02T00:40:00');
});

test('edit without a newly selected departure preserves same identity and clears changed flight/date', async () => {
  let write;
  await new Repo({}).upsertTransferDetails({ async query(sql, params) {
    if (sql.includes('SELECT id')) return [[{ id: 2 }]];
    write = { sql, params }; return [{}];
  } }, 1, { flightNumber: 'NEW123', flightDate: '2099-12-03' });
  assert.match(write.sql, /IF\(flight_number <=> \? AND flight_date <=> \?, flight_raw_data, NULL\)/);
  assert.deepEqual(write.params.slice(0, 2), ['NEW123', '2099-12-03']);
});

test('missing queue and its count filter exclude finished and settlement-pending only in that view', () => {
  const repo = new Repo({}); const ops = new Operations();
  const sql = repo.buildAdminBookingFilters(ops.buildFilters({ view: 'flight_departure_missing' }, 1)).whereSql;
  assert.match(sql, /NOT IN \('SETTLEMENT_PENDING', 'COMPLETED', 'CANCELLED', 'NO_SHOW'\)/);
  const other = repo.buildAdminBookingFilters(ops.buildFilters({ view: 'today' }, 1)).whereSql;
  assert.doesNotMatch(other, /NOT IN \('SETTLEMENT_PENDING'/);
  assert.equal(scheduleFromRow({ flight_number: '7C2551', flight_raw_data: null }).missing, true);
});
