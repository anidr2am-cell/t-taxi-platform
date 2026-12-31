const test = require("node:test"),
  assert = require("node:assert/strict");
const Admin = require("../src/services/adminDispatch.service");
const Repo = require("../src/repositories/booking.repository");
const Ops = require("../src/services/adminOperations.service");
function row(status = "COMPLETED") {
  return {
    id: 100,
    booking_number: "QA-COMPLETED",
    status,
    service_type_code: "CITY_TRANSFER",
    vehicle_type_code: "SEDAN",
    payment_method: "PAY_DRIVER",
    payment_status: "PAID",
    commission_status: "PAID",
    total_amount: 1000,
    currency: "THB",
    scheduled_pickup_at: "2026-11-01 10:00:00",
    contact_status: "VERIFIED",
    metadata: {},
    origin_address: "QA A",
    destination_address: "QA B",
  };
}
function history(id, status = "COMPLETED", is_active = 0) {
  return {
    id,
    driver_id: id + 10,
    driver_name: "QA Driver " + id,
    status,
    is_active,
    assigned_at: "2026-10-31 10:00:00",
    completed_at: status === "COMPLETED" ? "2026-11-01 11:00:00" : null,
    vehicle_plate: "QA-" + id,
    vehicle_model: "QA model",
    vehicle_type_code: "SEDAN",
  };
}
function service(r, assignments) {
  const repo = {
    findAdminBookingDetail: async () => r,
    findActiveAirportRegions: async () => [],
    findChargeItemsByBookingId: async () => [],
    findStatusLogsByBookingId: async () => [],
    findAssignmentsByBookingId: async () => assignments,
  };
  return new Admin(
    {},
    repo,
    {},
    {},
    { driverHasBlockingSettlement: async () => false },
  );
}
test("completed detail shows actual completed driver, never a newer cancelled/released driver; no mutation/actions", async () => {
  const r = row(),
    list = [history(99, "CANCELLED"), history(5), history(4)];
  const before = JSON.stringify({ r, list });
  const s = service(r, list),
    d = await s.getBookingDetail(r.booking_number);
  assert.equal(d.activeAssignment, null);
  assert.equal(d.completedAssignment.driverId, 15);
  assert.equal(d.completedAssignment.vehicle.plateNumber, "QA-5");
  assert.equal(d.completedAssignment.isActive, false);
  for (const action of [
    "ASSIGN_DRIVER",
    "REASSIGN_DRIVER",
    "COMPLETE_TRIP",
    "UNASSIGN_DRIVER",
  ])
    assert(!d.allowedActions.includes(action));
  assert(
    !d.operations.reasons?.some((x) => /UNASSIGNED|REASSIGNMENT/.test(x.code)),
  );
  assert.equal(JSON.stringify({ r, list }), before);
});
test("genuine current assignment retains precedence; open released/cancelled bookings do not revive history", async () => {
  for (const status of ["OPEN", "CANCELLED", "NO_SHOW"]) {
    const r = row(status),
      d = await service(r, [history(5)]).getBookingDetail(r.booking_number);
    assert.equal(d.completedAssignment, null);
  }
  const r = row("SETTLEMENT_PENDING"),
    d = await service(r, [
      history(20, "ASSIGNED", 1),
      history(5),
    ]).getBookingDetail(r.booking_number);
  assert.equal(d.activeAssignment.driverId, 30);
  assert.equal(d.completedAssignment, null);
});
test("no completed history stays absent, not inferred from cancelled history", async () => {
  const r = row(),
    d = await service(r, [history(99, "CANCELLED")]).getBookingDetail(
      r.booking_number,
    );
  assert.equal(d.completedAssignment, null);
  assert.equal(d.activeAssignment, null);
});
test("queue completed mapping is separate from active state and contains the trip vehicle", () => {
  const s = service(row(), []),
    r = {
      ...row(),
      completed_assignment_id: 5,
      completed_driver_id: 15,
      completed_driver_name: "QA Driver 5",
      completed_vehicle_plate: "QA-5",
      completed_vehicle_type_code: "SEDAN",
    };
  const q = s.mapQueueItem(r);
  assert.equal(q.activeAssignment, null);
  assert.equal(q.completedAssignment.driverId, 15);
  assert.equal(q.completedAssignment.isActive, false);
  assert.equal(q.completedAssignment.vehicle.plateNumber, "QA-5");
  assert.equal(s.mapCompletedAssignment({ ...r, status: "OPEN" }), null);
  assert.equal(s.mapCompletedAssignment({ ...r, assignment_id: 99 }), null);
});
test("completion does not trigger unassigned/overdue diagnostics; real released orders still do", () => {
  const ops = new Ops(() => new Date("2026-11-02T10:00:00Z"));
  assert.equal(ops.isUnassigned(row()), false);
  assert.equal(
    ops.isUnassigned({
      ...row("SETTLEMENT_PENDING"),
      completed_assignment_id: 5,
    }),
    false,
  );
  assert.equal(ops.isUnassigned(row("OPEN")), true);
});
test("queue SQL selects exactly one inactive completed history and preserves active join plus completed driver search", () => {
  const repo = new Repo({});
  const sql = repo.adminQueueSelectSql();
  assert.match(sql, /bda.is_active = 1/);
  assert.match(sql, /history.status = 'COMPLETED' AND history.is_active = 0/);
  assert.match(
    sql,
    /ORDER BY COALESCE\(history.completed_at, history.unassigned_at, history.assigned_at\) DESC, history.id DESC LIMIT 1/,
  );
  assert.match(sql, /bda.id IS NULL/);
  assert.match(sql, /completed_driver.name AS completed_driver_name/);
  const q = repo.buildAdminBookingFilters({ search: "QA-5" });
  assert.match(q.whereSql, /completed_vehicle.plate_number LIKE/);
  assert.equal(q.params.filter((x) => x === "%QA-5%").length, 19);
});

test("legacy completion timestamps use the same fallback ordering in list and detail", async () => {
  const r = row(),
    older = history(8),
    newer = {
      ...history(5),
      completed_at: null,
      unassigned_at: "2026-11-02 12:00:00",
    };
  const d = await service(r, [older, newer]).getBookingDetail(r.booking_number);
  assert.equal(d.completedAssignment.driverId, newer.driver_id);
  assert.equal(
    new Date(d.completedAssignment.completedAt).getTime(),
    new Date("2026-11-02T12:00:00+07:00").getTime(),
  );
});

test("admin edit returns the validated local departure, falling back to stored flight date only",async()=>{
  const departure={scheduledAt:'2027-01-13T11:00:00.000Z',scheduledLocal:'2027-01-13T20:00:00+09:00',airportCode:null};
  const r={...row('CONFIRMED'),service_type_code:'AIRPORT_PICKUP',flight_number:'BX725',
    flight_date:'2027-01-14',flight_raw_data:JSON.stringify({flightNumber:'BX725',departure,extra:'private-provider-value'}),
    flight_scheduled_arrival_at:'2027-01-14 00:10:00'};
  const detail=()=>service(r,[]).getBookingDetail(r.booking_number);
  const saved=await detail();
  assert.deepEqual(saved.flight.departure,departure);
  assert.equal(saved.flight.flightDate,'2027-01-13');
  assert.equal(saved.flight.scheduledArrivalAt,'2027-01-13T17:10:00.000Z');
  assert.ok(!JSON.stringify(saved).includes('private-provider-value'));
  r.flight_number='BX726';
  assert.equal((await detail()).flight.departure,null);
  r.flight_raw_data='bad-json';
  assert.equal((await detail()).flight.flightDate,'2027-01-14');
  r.flight_date=null;
  assert.equal((await detail()).flight.flightDate,null);
});
