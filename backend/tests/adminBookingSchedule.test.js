const test = require("node:test"),
  assert = require("node:assert/strict");
const {
  normalizeDeparture,
  scheduleFromRow,
  departureSql,
  calendarSql,
} = require("../src/utils/adminBookingSchedule.util");
const Repo = require("../src/repositories/booking.repository");
const Dashboard = require("../src/repositories/adminDashboard.repository");
const Operations = require("../src/services/adminOperations.service");
const Departure = require("../src/services/adminFlightDeparture.service");
const Monitor = require("../src/services/adminFlightMonitor.service");
const { createBookingSchema } = require("../src/validators/booking.validator");
const stamp = {
  scheduledAt: "2099-12-01T15:40:00Z",
  scheduledLocal: "2099-12-02T00:40:00+09:00",
  airportCode: "ICN",
};
test("departure uses airport local clock across midnight, not Bangkok arrival/pickup", () => {
  const row = {
    flight_number: "7C2551",
    scheduled_pickup_at: "2099-12-02 05:00:00",
    flight_raw_data: JSON.stringify(normalizeDeparture("7C2551", stamp)),
  };
  assert.deepEqual(scheduleFromRow(row), {
    basis: "FLIGHT_DEPARTURE",
    localAt: "2099-12-02T00:40:00",
    airportCode: "ICN",
    missing: false,
  });
  assert.equal(row.scheduled_pickup_at, "2099-12-02 05:00:00");
});
for (const departure of [
  stamp,
  {
    scheduledAt: "2099-12-01T15:40Z",
    scheduledLocal: "2099-12-02T00:40+09:00",
  },
])
  test(
    "provider minute timestamps retain local date " + departure.scheduledAt,
    () => {
      assert.equal(
        normalizeDeparture("7C2551", departure).departure.scheduledLocal.slice(
          0,
          19,
        ),
        "2099-12-02T00:40:00",
      );
    },
  );
for (const raw of [
  null,
  "garbage",
  {},
  normalizeDeparture("OTHER", stamp),
  {
    flightNumber: "7C2551",
    departure: {
      scheduledAt: stamp.scheduledAt,
      scheduledLocal: "2099-12-01T15:40:00+09:00",
    },
  },
])
  test(
    "calendar fallback never confirms an unverified departure " + JSON.stringify(raw),
    () => {
      assert.equal(
        scheduleFromRow({ flight_number: "7C2551", flight_raw_data: raw })
          .missing,
        true,
      );
    },
  );
test("no flight uses pickup basis", () =>
  assert.equal(scheduleFromRow({ flight_number: "  " }).basis, "PICKUP"));
test("invalid dates or timezone-less timestamps cannot become known departures", () => {
  assert.equal(
    normalizeDeparture("X", {
      scheduledAt: "2099-02-30T00:00:00Z",
      scheduledLocal: "2099-02-30T00:00:00Z",
    }),
    null,
  );
  assert.equal(
    normalizeDeparture("X", {
      scheduledAt: "2099-01-01T00:00:00",
      scheduledLocal: "2099-01-01T00:00:00",
    }),
    null,
  );
});
test("today, counts and ordering share the same departure/pickup SQL; other tabs keep pickup", async () => {
  const repo = new Repo({});
  const ops = new Operations(() => new Date("2099-12-01T12:00:00Z"));
  const f = ops.buildFilters({ view: "today" }, 1);
  const built = repo.buildAdminBookingFilters(f);
  assert.equal(calendarSql, `COALESCE((${departureSql}), b.scheduled_pickup_at)`);
  assert(built.whereSql.includes(`(${calendarSql}) >= ?`));
  assert(built.whereSql.includes(`(${calendarSql}) < ?`));
  assert(repo.adminQueueOrderSql("today").includes(`(${calendarSql}) ASC`));
  assert.match(repo.adminQueueOrderSql("today"), /departure.scheduledLocal/);
  const upcoming = repo.buildAdminBookingFilters(
    ops.buildFilters({ view: "upcoming" }, 1),
  );
  assert.match(upcoming.whereSql, /b.scheduled_pickup_at >=/);
  const missing = ops.buildFilters({ view: "flight_departure_missing" }, 1);
  assert.equal(missing.serviceDateFrom, null);
  assert.equal(missing.serviceDateTo, null);
  assert.match(repo.buildAdminBookingFilters(missing).whereSql, /IS NULL/);
  let sql;
  const dashboard = new Dashboard({
    async query(s) {
      sql = s;
      return [[{}]];
    },
  });
  await dashboard.getBookingMetrics({
    start: "2099-12-01 00:00:00",
    end: "2099-12-02 00:00:00",
  });
  assert(sql.includes(calendarSql));
});
function harness({ changed = false, fail = false } = {}) {
  const original = {
    id: 1,
    transfer_id: 2,
    status: "OPEN",
    flight_number: "7C2551",
    scheduled_pickup_at: "2099-12-02 05:00:00",
  };
  const calls = { writes: 0, commits: 0, rollbacks: 0 };
  const conn = {
    async beginTransaction() {},
    async commit() {
      calls.commits++;
    },
    async rollback() {
      calls.rollbacks++;
    },
    release() {},
  };
  const repo = {
    async find(_n, _c, lock) {
      return lock && changed ? { ...original, flight_number: "NEW" } : original;
    },
    async save(_c, row, snapshot) {
      if (fail) throw Error("failure");
      calls.writes++;
      assert.equal(row.scheduled_pickup_at, original.scheduled_pickup_at);
      assert.equal(snapshot.departure.scheduledLocal, stamp.scheduledLocal);
      return true;
    },
  };
  const service = new Departure(
    {
      async getConnection() {
        return conn;
      },
    },
    repo,
    {
      async search() {
        return { departure: stamp };
      },
    },
  );
  return { service, calls };
}
test("admin preview has no writes; confirmation stores only verified departure", async () => {
  const { service, calls } = harness();
  await service.preview("QA", { flightDate: "2099-12-02" });
  assert.equal(calls.writes, 0);
  await service.confirm(
    "QA",
    { flightDate: "2099-12-02", scheduledAt: stamp.scheduledAt },
    { id: 1 },
  );
  assert.equal(calls.writes, 1);
  assert.equal(calls.commits, 1);
});
test("forged selection and concurrent flight change cannot save departure", async () => {
  let h = harness();
  await assert.rejects(() =>
    h.service.confirm(
      "QA",
      { flightDate: "2099-12-02", scheduledAt: "2099-12-03T00:00:00Z" },
      { id: 1 },
    ),
  );
  assert.equal(h.calls.writes, 0);
  h = harness({ changed: true });
  await assert.rejects(() =>
    h.service.confirm(
      "QA",
      { flightDate: "2099-12-02", scheduledAt: stamp.scheduledAt },
      { id: 1 },
    ),
  );
  assert.equal(h.calls.writes, 0);
  assert.equal(h.calls.rollbacks, 1);
});
test("monitor prefers confirmed local departure date; unknown legacy date cannot invent departure", () => {
  const monitor = new Monitor({}, {}, {}, {}, null, null);
  const raw = normalizeDeparture("7C2551", stamp);
  assert.equal(
    monitor.deriveFlightDate({
      flight_number: "7C2551",
      flight_date: "2099-12-03",
      flight_raw_data: raw,
    }),
    "2099-12-02",
  );
  assert.equal(
    monitor.mapProviderToTransferUpdate(
      { flightNumber: "7C2551", departure: stamp },
      "2099-12-02",
      { flight_number: "7C2551" },
    ).flightRawData,
    null,
  );
});

test("departure endpoints are administrator-only and validate preview versus confirmation", async () => {
  const request = require("supertest"),
    jwt = require("jsonwebtoken"),
    app = require("../src/app"),
    container = require("../src/helpers/container");
  const original = container.get.bind(container);
  let writes = 0;
  container.get = (name) =>
    name === "adminFlightDepartureService"
      ? {
          async preview() {
            return { flightNumber: "QA123", options: [stamp] };
          },
          async confirm(_n, _i, actor) {
            assert.equal(actor.id, 1);
            writes++;
            return { confirmed: true };
          },
        }
      : original(name);
  const url = "/api/v1/admin/bookings/TX209912010001/flight-departure";
  const token = (role) =>
    jwt.sign(
      { sub: 1, email: "qa@example.test", role, type: "access" },
      process.env.JWT_ACCESS_SECRET,
      { expiresIn: "1h" },
    );
  try {
    assert.equal(
      (
        await request(app)
          .post(url + "/preview")
          .send({ flightDate: "2099-12-02" })
      ).status,
      401,
    );
    assert.equal(
      (
        await request(app)
          .post(url + "/preview")
          .set("Authorization", "Bearer " + token("DRIVER"))
          .send({ flightDate: "2099-12-02" })
      ).status,
      403,
    );
    assert.equal(
      (
        await request(app)
          .post(url + "/preview")
          .set("Authorization", "Bearer " + token("ADMIN"))
          .send({ flightDate: "2099-12-02" })
      ).status,
      200,
    );
    assert.equal(writes, 0);
    assert.equal(
      (
        await request(app)
          .post(url + "/confirm")
          .set("Authorization", "Bearer " + token("ADMIN"))
          .send({ flightDate: "2099-12-02" })
      ).status,
      400,
    );
    assert.equal(
      (
        await request(app)
          .post(url + "/confirm")
          .set("Authorization", "Bearer " + token("ADMIN"))
          .send({ flightDate: "2099-12-02", scheduledAt: stamp.scheduledAt })
      ).status,
      200,
    );
    assert.equal(writes, 1);
  } finally {
    container.get = original;
  }
});

test("customer transfer validation preserves departure airport offset and date", () => {
  const result = createBookingSchema
    .extract("transfer")
    .validate({ flightNumber: "7C2551", departure: stamp });
  assert.ifError(result.error);
  assert.equal(result.value.departure.scheduledLocal, stamp.scheduledLocal);
  assert.equal(
    result.value.departure.scheduledLocal.slice(0, 10),
    "2099-12-02",
  );
});

test('new booking transfer persists departure snapshot without changing pickup columns',async()=>{
 let sql,params;const repo=new Repo({});const snapshot=normalizeDeparture('QA123',stamp);
 await repo.insertTransferDetails({async query(s,p){sql=s;params=p;return [{}];}},1,{flightNumber:'QA123',flightRawData:snapshot});
 assert.match(sql,/flight_raw_data/);assert.doesNotMatch(sql,/scheduled_pickup_at/);assert.deepEqual(JSON.parse(params.at(-1)),snapshot);
});
