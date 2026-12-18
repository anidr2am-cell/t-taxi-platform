process.env.NODE_ENV = "test";
process.env.DB_USER = process.env.DB_USER || "test";
process.env.DB_NAME = process.env.DB_NAME || "ttaxi_test";
process.env.JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET || "test-access-secret-value";
process.env.JWT_REFRESH_SECRET =
  process.env.JWT_REFRESH_SECRET || "test-refresh-secret-value";
process.env.SOCIAL_TOKEN_ENCRYPTION_KEY =
  process.env.SOCIAL_TOKEN_ENCRYPTION_KEY ||
  Buffer.alloc(32, 1).toString("base64");

const { test } = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const request = require("supertest");
const { appEvents, EVENTS } = require("../src/events");

const ERROR_CODES = require("../src/constants/errorCodes");
const BOOKING_STATUS = require("../src/constants/reservationStatus");
const AdminDispatchService = require("../src/services/adminDispatch.service");
const BookingRepository = require("../src/repositories/booking.repository");
const DriverRepository = require("../src/repositories/driver.repository");
const DriverCandidateScoringService = require("../src/services/driverCandidateScoring.service");
const container = require("../src/helpers/container");
const app = require("../src/app");

const settlementStub = {
  async driverHasBlockingSettlement() {
    return false;
  },
};
const scoringService = new DriverCandidateScoringService();

test('legacy manual BKK detail exposes arrival-link airport without rewriting booking or assignment', async () => {
  const row = queueRow({booking_source:'ADMIN_MANUAL',status:'DRIVER_ASSIGNED',origin_lat:13.689999,origin_lng:100.747924,airport_iata:null,airport_code_custom:null});
  const assignments = [{id:10,driver_id:2,is_active:1,status:'ASSIGNED'}];
  const before = JSON.stringify({row,assignments});
  const repository = {
    findAdminBookingDetail:async()=>row,
    findActiveAirportRegions:async()=>require('./helpers/airportRegionFixture')(),
    findChargeItemsByBookingId:async()=>[],
    findStatusLogsByBookingId:async()=>[],
    findAssignmentsByBookingId:async()=>assignments,
  };
  const service = new AdminDispatchService({},repository,{}, {},settlementStub,null,null,scoringService);
  const detail = await service.getBookingDetail(row.booking_number);
  assert.equal(detail.flight.airportIata,'BKK');
  assert.equal(detail.serviceType.code,'AIRPORT_PICKUP');
  assert.equal(detail.options.nameSign,false);
  assert.equal(JSON.stringify({row,assignments}),before);
});

function sign(role = "ADMIN", id = 1) {
  return jwt.sign(
    {
      sub: id,
      email: `${role.toLowerCase()}@example.com`,
      role,
      type: "access",
    },
    process.env.JWT_ACCESS_SECRET,
    { expiresIn: "1h" },
  );
}

function queueRow(overrides = {}) {
  return {
    booking_number: "TX202607010001",
    status: "PENDING",
    scheduled_pickup_at: "2026-07-01 09:30:00",
    origin_address: "BKK",
    destination_address: "Pattaya",
    customer_name: "Kim",
    customer_phone: "+66123456789",
    payment_method: "PAY_DRIVER",
    total_amount: 1200,
    currency: "THB",
    created_at: "2026-06-30 10:00:00",
    service_type_code: "AIRPORT_PICKUP",
    service_type_name: "Airport Pickup",
    vehicle_type_code: "SUV",
    vehicle_type_name: "SUV",
    adults: 2,
    children: 0,
    infants: 0,
    carriers_20_inch: 1,
    carriers_24_inch_plus: 0,
    golf_bags: 0,
    special_items: null,
    flight_number: "TG409",
    delay_status: null,
    assignment_id: null,
    assignment_driver_id: null,
    assignment_status: null,
    driver_name: null,
    driver_phone: null,
    is_new_booking: 1,
    ...overrides,
  };
}

test("ADMIN can list bookings", async () => {
  container.register("adminDispatchService", () => ({
    async listBookings() {
      return {
        page: 1,
        pageSize: 20,
        total: 1,
        items: [{ bookingNumber: "TX202607010001" }],
      };
    },
  }));

  const res = await request(app)
    .get("/api/v1/admin/bookings")
    .set("Authorization", `Bearer ${sign("ADMIN")}`);

  assert.equal(res.status, 200);
  assert.equal(res.body.data.total, 1);
});

test("SUPER_ADMIN can list bookings", async () => {
  container.register("adminDispatchService", () => ({
    async listBookings() {
      return { page: 1, pageSize: 20, total: 0, items: [] };
    },
  }));

  const res = await request(app)
    .get("/api/v1/admin/bookings")
    .set("Authorization", `Bearer ${sign("SUPER_ADMIN")}`);

  assert.equal(res.status, 200);
});

test("admin booking list accepts view search date range and pagination query", async () => {
  let captured = null;
  container.register("adminDispatchService", () => ({
    async listBookings(query) {
      captured = query;
      return { page: 1, pageSize: 20, total: 0, items: [] };
    },
  }));

  const res = await request(app)
    .get("/api/v1/admin/bookings")
    .query({
      view: "all",
      search: "TX202607160001",
      serviceDateFrom: "2026-07-22",
      serviceDateTo: "2026-07-24",
      page: 1,
      limit: 20,
    })
    .set("Authorization", `Bearer ${sign("ADMIN")}`);

  assert.equal(res.status, 200);
  assert.equal(captured.search, "TX202607160001");
  assert.equal(captured.serviceDateFrom, "2026-07-22");
  assert.equal(captured.serviceDateTo, "2026-07-24");
});

test("admin booking list rejects impossible date and exposes validation details", async () => {
  const res = await request(app)
    .get("/api/v1/admin/bookings")
    .query({ serviceDateFrom: "2026-02-31" })
    .set("Authorization", `Bearer ${sign("ADMIN")}`);

  assert.equal(res.status, 400);
  assert.equal(res.body.error_code, ERROR_CODES.VALIDATION_ERROR);
  assert.deepEqual(res.body.errors[0], {
    field: "serviceDateFrom",
    type: "date.format",
    message: '"serviceDateFrom" must be a real YYYY-MM-DD date',
    source: "query",
  });
});

test("admin booking list rejects end date before start date", async () => {
  const res = await request(app)
    .get("/api/v1/admin/bookings")
    .query({ serviceDateFrom: "2026-07-24", serviceDateTo: "2026-07-22" })
    .set("Authorization", `Bearer ${sign("ADMIN")}`);

  assert.equal(res.status, 400);
  assert.equal(res.body.error_code, ERROR_CODES.VALIDATION_ERROR);
  assert.equal(res.body.errors[0].field, "serviceDateTo");
  assert.equal(res.body.errors[0].type, "date.range");
  assert.equal(res.body.errors[0].source, "query");
});

test("DRIVER and CUSTOMER are rejected", async () => {
  const resDriver = await request(app)
    .get("/api/v1/admin/bookings")
    .set("Authorization", `Bearer ${sign("DRIVER", 9)}`);
  assert.equal(resDriver.status, 403);

  const resCustomer = await request(app)
    .get("/api/v1/admin/bookings")
    .set("Authorization", `Bearer ${sign("CUSTOMER", 8)}`);
  assert.equal(resCustomer.status, 403);
  assert.equal(resCustomer.body.error_code, ERROR_CODES.FORBIDDEN);
});

test("non-admin archive requests are rejected", async () => {
  const res = await request(app)
    .post("/api/v1/admin/bookings/archive")
    .set("Authorization", `Bearer ${sign("DRIVER", 9)}`)
    .send({ bookingNumbers: ["TX202607010001"] });

  assert.equal(res.status, 403);
  assert.equal(res.body.error_code, ERROR_CODES.FORBIDDEN);
});

test("service maps queue item without secrets", () => {
  const service = new AdminDispatchService(
    {},
    {},
    {},
    {},
    settlementStub,
    null,
    null,
    scoringService,
  );
  const item = service.mapQueueItem(queueRow());
  assert.equal(item.bookingNumber, "TX202607010001");
  assert.equal(item.scheduledPickupAt, "2026-07-01T02:30:00.000Z");
  assert.equal(item.activeAssignment, null);
  assert.equal(item.bookingGroup, "NEW");
  assert.equal(item.passengerCount, 2);
  assert.ok(!("boardingQrTokenHash" in item));
});

test("queue contact warning becomes urgent within 24 hours", () => {
  const service = new AdminDispatchService(
    {}, {}, {}, {}, settlementStub, null, null, scoringService,
  );
  const item = service.mapQueueItem(queueRow({
    customer_phone: null,
    contact_status: "PENDING",
    scheduled_pickup_at: new Date(Date.now() + 60 * 60 * 1000),
  }));

  assert.equal(item.contactUnverified, true);
  assert.equal(item.contactUnverifiedUrgent, true);
});

test("mapQueueItem exposes route endpoints with metadata location names", () => {
  const service = new AdminDispatchService(
    {},
    {},
    {},
    {},
    settlementStub,
    null,
    null,
    scoringService,
  );
  const item = service.mapQueueItem(
    queueRow({
      origin_address: "999 Moo 1, Samut Prakan, Thailand",
      destination_address: "Pattaya Hotel Address",
      metadata: JSON.stringify({
        originLocation: {
          name: "BKK — Suvarnabhumi Airport",
          nameTh: "ท่าอากาศยานสุวรรณภูมิ",
        },
        destinationLocation: {
          name: "Pattaya Hotel",
        },
      }),
    }),
  );

  assert.deepEqual(item.origin, {
    name: "ท่าอากาศยานสุวรรณภูมิ",
    address: "999 Moo 1, Samut Prakan, Thailand",
  });
  assert.deepEqual(item.destination, {
    name: "Pattaya Hotel",
    address: "Pattaya Hotel Address",
  });

  const addressOnly = service.mapQueueItem(queueRow());
  assert.deepEqual(addressOnly.origin, {
    name: null,
    address: "BKK",
  });
  assert.deepEqual(addressOnly.destination, {
    name: null,
    address: "Pattaya",
  });
});

test("driver active-job queries use all non-terminal operating statuses", async () => {
  const queries = [];
  const pool = {
    async query(sql) {
      queries.push(sql.replace(/\s+/g, " "));
      return [[], []];
    },
  };
  const repository = new DriverRepository(pool);

  await repository.listForAdminAssignment();
  await repository.listForCandidateEvaluation("2026-07-01 09:30:00");
  await repository.hasActiveJob(pool, 6);
  await repository.findByUserId(66);

  const activeStatuses =
    "('DRIVER_ASSIGNED', 'ON_ROUTE', 'DRIVER_ARRIVED', 'PICKED_UP', 'SETTLEMENT_PENDING')";
  const activeQueries = queries.filter((sql) =>
    sql.includes("booking_driver_assignments"),
  );
  assert.ok(activeQueries.length >= 4);
  for (const sql of activeQueries) {
    assert.ok(sql.includes(`b.status IN ${activeStatuses}`));
    assert.ok(!sql.includes("b.status IN ('COMPLETED'"));
  }
});

test("auto-assignment candidates exclude a driver with an active or unsettled job", async () => {
  const service = new AdminDispatchService(
    {},
    {},
    {
      async listForCandidateEvaluation() {
        return [
          {
            id: 6,
            name: "Busy Driver",
            is_active: 1,
            user_is_active: 1,
            status: "AVAILABLE",
            is_online: 1,
            primary_vehicle_id: 9,
            primary_vehicle_type_id: 3,
            primary_vehicle_type_code: "SUV",
            active_assignment_count: 1,
            schedule_conflict_count: 0,
          },
        ];
      },
    },
    {},
    settlementStub,
    null,
    null,
    scoringService,
  );

  const result = await service.buildDriverCandidatePreview({
    vehicle_type_id: 3,
  });
  assert.equal(result.candidates.length, 0);
  assert.deepEqual(result.excluded[0].reasons, ["MAX_ACTIVE_JOBS"]);
});

test("direct assign rejects driver when pickup is within 60 minutes of another job", async () => {
  let inserted = false;
  const conn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
  };
  const service = new AdminDispatchService(
    {
      async getConnection() {
        return conn;
      },
    },
    {
      async findByBookingNumberForUpdate() {
        return {
          id: 1,
          status: BOOKING_STATUS.PENDING,
          booking_number: "TX202607010001",
          scheduled_pickup_at: "2026-07-13 10:30:00",
        };
      },
      async findActiveAssignmentForUpdate() {
        return null;
      },
      async insertDriverAssignment() {
        inserted = true;
      },
    },
    {
      async findByIdForUpdate() {
        return {
          id: 6,
          name: "Busy Driver",
          is_active: 1,
          status: "AVAILABLE",
        };
      },
      async findActiveAssignmentPickupsForConflict() {
        return [{ id: 2, scheduled_pickup_at: "2026-07-13 10:00:00" }];
      },
    },
    {},
    settlementStub,
    null,
    null,
    scoringService,
  );

  await assert.rejects(
    () =>
      service.assignDriver(
        "TX202607010001",
        { driverId: 6 },
        { id: 1, role: "ADMIN" },
      ),
    (err) => err.errorCode === ERROR_CODES.DRIVER_BOOKING_TIME_CONFLICT,
  );
  assert.equal(inserted, false);
});

test("direct assign allows driver with another job when pickups are 61+ minutes apart", async () => {
  let inserted = false;
  const conn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
  };
  const service = new AdminDispatchService(
    {
      async getConnection() {
        return conn;
      },
    },
    {
      async findByBookingNumberForUpdate() {
        return {
          id: 1,
          status: BOOKING_STATUS.PENDING,
          booking_number: "TX202607010001",
          scheduled_pickup_at: "2026-07-13 11:01:00",
        };
      },
      async findActiveAssignmentForUpdate() {
        return null;
      },
      async insertDriverAssignment() {
        inserted = true;
        return 99;
      },
      async insertActivityLog() {},
    },
    {
      async findByIdForUpdate() {
        return {
          id: 6,
          name: "Busy Driver",
          is_active: 1,
          status: "AVAILABLE",
        };
      },
      async findPrimaryVehicle() {
        return { id: 3 };
      },
      async findActiveAssignmentPickupsForConflict() {
        return [{ id: 2, scheduled_pickup_at: "2026-07-13 10:00:00" }];
      },
    },
    {
      async transitionInTransaction() {
        return { result: {}, domainEvent: null, eventPayload: null };
      },
    },
    settlementStub,
    null,
    null,
    scoringService,
  );

  await service.assignDriver(
    "TX202607010001",
    { driverId: 6 },
    { id: 1, role: "ADMIN" },
  );
  assert.equal(inserted, true);
});

test("ensureDriverEligible no longer rejects drivers solely for having an active job", async () => {
  const driver = {
    id: 6,
    name: "Available Driver",
    is_active: 1,
    status: "AVAILABLE",
  };
  const service = new AdminDispatchService(
    {},
    {},
    {
      async findByIdForUpdate() {
        return driver;
      },
    },
    {},
    settlementStub,
    null,
    null,
    scoringService,
  );

  assert.equal(await service.ensureDriverEligible({}, 6), driver);
});

test("assign rejects already assigned booking", async () => {
  const conn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
  };
  const pool = {
    async getConnection() {
      return conn;
    },
  };
  const bookingRepo = {
    async findByBookingNumberForUpdate() {
      return {
        id: 1,
        status: BOOKING_STATUS.PENDING,
        booking_number: "TX202607010001",
      };
    },
    async findActiveAssignmentForUpdate() {
      return { id: 10, driver_id: 5 };
    },
  };
  const service = new AdminDispatchService(
    pool,
    bookingRepo,
    {},
    {},
    settlementStub,
    null,
    null,
    scoringService,
  );

  await assert.rejects(
    () =>
      service.assignDriver(
        "TX202607010001",
        { driverId: 6 },
        { id: 1, role: "ADMIN" },
      ),
    (err) => err.errorCode === ERROR_CODES.ALREADY_ASSIGNED,
  );
});

test("reassign rejects same driver", async () => {
  const bookingRepo = {
    async findByBookingNumberForUpdate() {
      return {
        id: 1,
        status: BOOKING_STATUS.DRIVER_ASSIGNED,
        booking_number: "TX202607010001",
      };
    },
    async findActiveAssignmentForUpdate() {
      return { id: 10, driver_id: 5 };
    },
  };
  const conn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
  };
  const pool = {
    async getConnection() {
      return conn;
    },
  };
  const service = new AdminDispatchService(
    pool,
    bookingRepo,
    {},
    {},
    settlementStub,
    null,
    null,
    scoringService,
  );

  await assert.rejects(
    () =>
      service.reassignDriver(
        "TX202607010001",
        { driverId: 5, reason: "test" },
        { id: 1, role: "ADMIN" },
      ),
    (err) => err.statusCode === 409,
  );
});

test("reassign rejects PICKED_UP booking", async () => {
  const bookingRepo = {
    async findByBookingNumberForUpdate() {
      return {
        id: 1,
        status: BOOKING_STATUS.PICKED_UP,
        booking_number: "TX202607010001",
      };
    },
  };
  const conn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
  };
  const pool = {
    async getConnection() {
      return conn;
    },
  };
  const service = new AdminDispatchService(
    pool,
    bookingRepo,
    {},
    {},
    settlementStub,
    null,
    null,
    scoringService,
  );

  await assert.rejects(
    () =>
      service.reassignDriver(
        "TX202607010001",
        { driverId: 6, reason: "swap" },
        { id: 1, role: "ADMIN" },
      ),
    (err) => err.errorCode === ERROR_CODES.INVALID_STATUS_TRANSITION,
  );
});

test("reassign rejects SETTLEMENT_PENDING booking", async () => {
  const conn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
  };
  const service = new AdminDispatchService(
    {
      async getConnection() {
        return conn;
      },
    },
    {
      async findByBookingNumberForUpdate() {
        return {
          id: 1,
          status: BOOKING_STATUS.SETTLEMENT_PENDING,
          booking_number: "TX202607010001",
        };
      },
    },
    {},
    {},
    settlementStub,
    null,
    null,
    scoringService,
  );

  await assert.rejects(
    () =>
      service.reassignDriver(
        "TX202607010001",
        { driverId: 6, reason: "swap" },
        { id: 1, role: "ADMIN" },
      ),
    (err) => err.errorCode === ERROR_CODES.INVALID_STATUS_TRANSITION,
  );
});

test("assign uses BookingStatusService transitions", async () => {
  const transitions = [];
  const bookingRepo = {
    async findByBookingNumberForUpdate() {
      return {
        id: 1,
        status: BOOKING_STATUS.PENDING,
        booking_number: "TX202607010001",
        scheduled_pickup_at: "2026-07-13 12:00:00",
      };
    },
    async findActiveAssignmentForUpdate() {
      return null;
    },
    async insertDriverAssignment() {
      return 99;
    },
    async insertActivityLog() {},
  };
  const driverRepo = {
    async findByIdForUpdate() {
      return {
        id: 6,
        name: "Driver A",
        phone: "+6600",
        is_active: 1,
        status: "AVAILABLE",
      };
    },
    async findPrimaryVehicle() {
      return { id: 3 };
    },
    async findActiveAssignmentPickupsForConflict() {
      return [];
    },
  };
  const statusService = {
    async transitionInTransaction(_conn, _bookingNumber, input) {
      transitions.push(input.status);
      return { result: {}, domainEvent: null, eventPayload: null };
    },
  };
  const conn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
  };
  const pool = {
    async getConnection() {
      return conn;
    },
  };
  const service = new AdminDispatchService(
    pool,
    bookingRepo,
    driverRepo,
    statusService,
    settlementStub,
    null,
    null,
    scoringService,
  );

  await service.assignDriver(
    "TX202607010001",
    { driverId: 6 },
    { id: 1, role: "ADMIN" },
  );
  assert.deepEqual(transitions, [
    BOOKING_STATUS.CONFIRMED,
    BOOKING_STATUS.DRIVER_ASSIGNED,
  ]);
});

test("reassign dispatches outbox only after commit", async () => {
  let dispatched = 0;
  const outboxRepository = {
    async insertNotificationEvent() {
      return 77;
    },
  };
  const outboxProcessor = {
    async dispatchOutboxIds(ids) {
      assert.deepEqual(ids, [77]);
      dispatched += 1;
    },
  };

  const bookingRepo = {
    async findByBookingNumberForUpdate() {
      return {
        id: 1,
        status: BOOKING_STATUS.DRIVER_ASSIGNED,
        booking_number: "TX202607010001",
        scheduled_pickup_at: "2026-07-13 12:00:00",
      };
    },
    async findActiveAssignmentForUpdate() {
      return { id: 10, driver_id: 5 };
    },
    async deactivateAssignment() {
      return true;
    },
    async insertDriverAssignment() {
      return 11;
    },
    async insertActivityLog() {},
  };
  const driverRepo = {
    async findByIdForUpdate() {
      return {
        id: 6,
        name: "Driver B",
        phone: "+6601",
        is_active: 1,
        status: "AVAILABLE",
      };
    },
    async findPrimaryVehicle() {
      return null;
    },
    async findActiveAssignmentPickupsForConflict() {
      return [];
    },
  };
  const conn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
  };
  const pool = {
    async getConnection() {
      return conn;
    },
  };
  const service = new AdminDispatchService(
    pool,
    bookingRepo,
    driverRepo,
    {},
    settlementStub,
    outboxRepository,
    outboxProcessor,
    scoringService,
  );

  await service.reassignDriver(
    "TX202607010001",
    { driverId: 6, reason: "Closer driver" },
    { id: 1, role: "ADMIN" },
  );
  assert.equal(dispatched, 1);
});

test("booking detail excludes secrets and serializes Bangkok flight arrival times", async () => {
  const bookingRepo = {
    async findAdminBookingDetail() {
      return {
        id: 1,
        booking_number: "TX202607010001",
        status: "PENDING",
        scheduled_pickup_at: "2026-07-01 09:30:00",
        origin_address: "BKK",
        destination_address: "Pattaya",
        customer_name: "Kim",
        customer_email: "kim@example.com",
        customer_phone: "+66123456789",
        customer_country_code: "TH",
        special_requests: null,
        payment_method: "PAY_DRIVER",
        payment_status: "UNPAID",
        commission_status: "NOT_DUE_YET",
        total_amount: 1200,
        currency: "THB",
        vehicle_count: 1,
        created_at: "2026-06-30 10:00:00",
        updated_at: "2026-06-30 10:00:00",
        metadata: null,
        service_type_code: "AIRPORT_PICKUP",
        service_type_name: "Airport Pickup",
        vehicle_type_code: "SUV",
        vehicle_type_name: "SUV",
        adults: +2,
        children: 0,
        infants: 0,
        carriers_20_inch: 1,
        carriers_24_inch_plus: 0,
        golf_bags: 0,
        special_items: null,
        flight_number: "TG409",
        flight_scheduled_arrival_at: new Date("2026-07-01T09:00:00.000Z"),
        flight_estimated_arrival_at: "2026-07-01 09:15:00",
        delay_status: null,
        delay_minutes: null,
        airport_code_custom: "BKK",
        airport_iata: "BKK",
        boarding_qr_token_hash: "secret",
      };
    },
    async findChargeItemsByBookingId() {
      return [];
    },
    async findStatusLogsByBookingId() {
      return [];
    },
    async findAssignmentsByBookingId() {
      return [];
    },
  };
  const service = new AdminDispatchService(
    {},
    bookingRepo,
    {},
    {},
    settlementStub,
    null,
    null,
    scoringService,
  );
  const detail = await service.getBookingDetail("TX202607010001");
  assert.equal(detail.bookingNumber, "TX202607010001");
  assert.equal(detail.scheduledPickupAt, "2026-07-01T02:30:00.000Z");
  assert.equal(detail.flight.scheduledArrivalAt, "2026-07-01T02:00:00.000Z");
  assert.equal(detail.flight.estimatedArrivalAt, "2026-07-01T02:15:00.000Z");
  assert.equal(detail.driverFinancialSummary.driverNetAmount, 1000);
  assert.equal(detail.driverFinancialSummary.collectionMode, 'DRIVER_COLLECTS');
  assert.equal(detail.driverFinancialSummary.basis, 'CURRENT_TRIP_RULE_ESTIMATE');
  assert.ok(!("boardingQrTokenHash" in detail));
  assert.ok(!("guestAccessToken" in detail));
});

test("booking detail returns latest active assignment and ignores old inactive assignment", async () => {
  const bookingRepo = {
    async findAdminBookingDetail() {
      return {
        id: 1,
        booking_number: "TX202607010001",
        status: "DRIVER_ASSIGNED",
        scheduled_pickup_at: "2026-07-01 09:30:00",
        origin_address: "BKK",
        destination_address: "Pattaya",
        customer_name: "Kim",
        customer_email: "kim@example.com",
        customer_phone: "+66123456789",
        customer_country_code: "TH",
        special_requests: null,
        payment_method: "PAY_DRIVER",
        payment_status: "UNPAID",
        commission_status: "NOT_DUE_YET",
        total_amount: 1200,
        currency: "THB",
        vehicle_count: 1,
        created_at: "2026-06-30 10:00:00",
        updated_at: "2026-06-30 10:00:00",
        metadata: null,
        service_type_code: "AIRPORT_PICKUP",
        service_type_name: "Airport Pickup",
        vehicle_type_code: "SUV",
        vehicle_type_name: "SUV",
        adults: 2,
        children: 0,
        infants: 0,
        carriers_20_inch: 1,
        carriers_24_inch_plus: 0,
        golf_bags: 0,
        special_items: null,
        flight_number: null,
        flight_scheduled_arrival_at: null,
        flight_estimated_arrival_at: null,
        delay_status: null,
        delay_minutes: null,
        airport_code_custom: null,
        airport_iata: null,
      };
    },
    async findChargeItemsByBookingId() {
      return [];
    },
    async findStatusLogsByBookingId() {
      return [];
    },
    async findAssignmentsByBookingId() {
      return [
        {
          id: 12,
          driver_id: 7,
          driver_name: "New Driver",
          driver_phone: "+6601",
          driver_status: "AVAILABLE",
          status: "ASSIGNED",
          is_active: 1,
          assigned_at: "2026-06-30 12:00:00",
          unassigned_at: null,
          assignment_reason: "AUTO_ASSIGN",
          vehicle_type_code: "SUV",
          vehicle_type_name: "SUV",
          vehicle_plate: "LOCAL-SUV-D2",
          vehicle_model: "Local Test SUV",
        },
        {
          id: 11,
          driver_id: 6,
          driver_name: "Old Driver",
          driver_phone: "+6600",
          driver_status: "OFFLINE",
          status: "CANCELLED",
          is_active: 0,
          assigned_at: "2026-06-30 11:00:00",
          unassigned_at: "2026-06-30 12:00:00",
          assignment_reason: "Reassigned",
        },
      ];
    },
  };
  const service = new AdminDispatchService(
    {},
    bookingRepo,
    {},
    {},
    settlementStub,
    null,
    null,
    scoringService,
  );
  const detail = await service.getBookingDetail("TX202607010001");

  assert.equal(detail.activeAssignment.driverId, 7);
  assert.equal(detail.activeAssignment.driverDisplayName, "New Driver");
  assert.equal(detail.activeAssignment.driverStatus, "AVAILABLE");
  assert.equal(detail.activeAssignment.vehicle.plateNumber, "LOCAL-SUV-D2");
  assert.equal(detail.assignmentHistory[1].isActive, false);
  assert.ok(!("driverEmail" in detail.activeAssignment));
  // Admin-only staff briefing needs the assigned driver's contact; never auth/email.
  assert.equal(detail.activeAssignment.driverPhone, '+6601');
  assert.ok(!("driverPhone" in detail.assignmentHistory[0]));
});

test("queue active assignment maps driver and vehicle without private auth data", () => {
  const service = new AdminDispatchService(
    {},
    {},
    {},
    {},
    settlementStub,
    null,
    null,
    scoringService,
  );
  const item = service.mapQueueItem(
    queueRow({
      assignment_id: 20,
      assignment_driver_id: 7,
      assignment_status: "ASSIGNED",
      driver_name: "Driver A",
      driver_status: "AVAILABLE",
      assigned_vehicle_type_code: "SUV",
      assigned_vehicle_type_name: "SUV",
      assigned_vehicle_plate: "LOCAL-SUV-D2",
      assigned_vehicle_model: "Local Test SUV",
    }),
  );

  assert.equal(item.activeAssignment.driverDisplayName, "Driver A");
  assert.equal(item.activeAssignment.driverStatus, "AVAILABLE");
  assert.equal(item.activeAssignment.vehicle.plateNumber, "LOCAL-SUV-D2");
  assert.ok(!("email" in item.activeAssignment));
  assert.ok(!("driverPhone" in item.activeAssignment));
});

test("listBookings passes search and assignment filters to repository", async () => {
  let capturedFilters = null;
  const bookingRepo = {
    async countAdminBookings(filters) {
      capturedFilters = filters;
      return 0;
    },
    async findAdminBookings() {
      return [];
    },
  };
  const service = new AdminDispatchService(
    {},
    bookingRepo,
    {},
    {},
    settlementStub,
    null,
    null,
    scoringService,
  );
  await service.listBookings({
    search: "TG409",
    status: "PENDING",
    assignmentState: "UNASSIGNED",
    serviceDateFrom: "2026-07-01",
    serviceDateTo: "2026-07-02",
    page: 2,
    limit: 10,
  });
  assert.equal(capturedFilters.search, "TG409");
  assert.equal(capturedFilters.status, "PENDING");
  assert.equal(capturedFilters.assignmentState, "UNASSIGNED");
  assert.equal(capturedFilters.serviceDateFrom, "2026-07-01 00:00:00");
  assert.equal(capturedFilters.serviceDateTo, "2026-07-03 00:00:00");
});

test("unassigned booking filters use the same official dispatch definition", async () => {
  const captured = [];
  const bookingRepo = {
    async countAdminBookings(filters) {
      captured.push(filters);
      return 5;
    },
    async findAdminBookings() {
      return [];
    },
  };
  const service = new AdminDispatchService(
    {},
    bookingRepo,
    {},
    {},
    settlementStub,
    null,
    null,
    scoringService,
  );

  await service.listBookings({
    view: "all",
    assignmentState: "UNASSIGNED",
    page: 1,
    limit: 100,
  });
  await service.listBookings({
    view: "all",
    unassigned: "true",
    page: 1,
    limit: 100,
  });
  await service.getBookingsSummary({ id: 1, role: "ADMIN" });

  const listFilter = captured[0];
  const legacyFilter = captured[1];
  const summaryFilter = captured.find(
    (filter) =>
      filter.unassignedOnly === true &&
      filter.adminUserId === 1 &&
      filter.view === "all",
  );

  for (const filter of [listFilter, legacyFilter, summaryFilter]) {
    assert.equal(filter.assignmentState, "UNASSIGNED");
    assert.equal(filter.unassignedOnly, true);
    assert.deepEqual(filter.statuses, [
      BOOKING_STATUS.PENDING,
      BOOKING_STATUS.OPEN,
      BOOKING_STATUS.CONFIRMED,
    ]);
    assert.equal(filter.serviceDateFrom, null);
    assert.equal(filter.serviceDateTo, null);
    assert.equal(filter.needsActionOnly, false);
  }
});

test("listBookings defaults to visible bookings and supports archived-only mode", async () => {
  const captured = [];
  const bookingRepo = {
    async countAdminBookings(filters) {
      captured.push(filters);
      return 0;
    },
    async findAdminBookings() {
      return [];
    },
  };
  const service = new AdminDispatchService(
    {},
    bookingRepo,
    {},
    {},
    settlementStub,
    null,
    null,
    scoringService,
  );

  await service.listBookings({ view: "all" }, { id: 1, role: "ADMIN" });
  await service.listBookings(
    { view: "all", archived: true },
    { id: 1, role: "ADMIN" },
  );

  assert.equal(captured[0].archivedOnly, false);
  assert.equal(captured[0].includeArchived, undefined);
  assert.equal(captured[1].archivedOnly, true);
  assert.equal(captured[1].includeArchived, true);
});

test("archiveBookings stores TEST_DATA reason and keeps child data intact", async () => {
  const calls = {
    archived: null,
    restored: null,
    activity: [],
    deleted: 0,
  };
  const conn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
  };
  const pool = {
    async getConnection() {
      return conn;
    },
  };
  const bookingRepo = {
    async findArchiveCandidatesForUpdate() {
      return [
        {
          id: 10,
          booking_number: "TX202607010001",
          status: BOOKING_STATUS.COMPLETED,
          commission_status: "PAID",
          is_archived: 0,
          has_assignment: 1,
          has_trip_status_log: 1,
        },
      ];
    },
    async archiveBookings(_conn, ids, options) {
      calls.archived = { ids, options };
      return ids.length;
    },
    async insertActivityLog(_conn, bookingId, activity) {
      calls.activity.push({ bookingId, activity });
    },
  };
  const service = new AdminDispatchService(
    pool,
    bookingRepo,
    {},
    {},
    settlementStub,
    null,
    null,
    scoringService,
  );

  const result = await service.archiveBookings(
    { bookingNumbers: ["TX202607010001"] },
    { id: 1, role: "ADMIN" },
  );

  assert.deepEqual(calls.archived.ids, [10]);
  assert.equal(calls.archived.options.reason, "TEST_DATA");
  assert.equal(calls.deleted, 0);
  assert.equal(calls.activity[0].activity.activityType, "BOOKING_ARCHIVED");
  assert.ok(result.items[0].warnings.includes("COMPLETED_OR_SETTLED"));
});

test("restoreBookings clears archive flags and writes audit log", async () => {
  const calls = { restored: null, activity: [] };
  const conn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
  };
  const pool = {
    async getConnection() {
      return conn;
    },
  };
  const bookingRepo = {
    async findArchiveCandidatesForUpdate() {
      return [
        {
          id: 10,
          booking_number: "TX202607010001",
          archive_reason: "TEST_DATA",
        },
      ];
    },
    async restoreBookings(_conn, ids, options) {
      calls.restored = { ids, options };
      return ids.length;
    },
    async insertActivityLog(_conn, bookingId, activity) {
      calls.activity.push({ bookingId, activity });
    },
  };
  const service = new AdminDispatchService(
    pool,
    bookingRepo,
    {},
    {},
    settlementStub,
    null,
    null,
    scoringService,
  );

  const result = await service.restoreBookings(
    { bookingNumbers: ["TX202607010001"] },
    { id: 1, role: "ADMIN" },
  );

  assert.deepEqual(calls.restored.ids, [10]);
  assert.equal(calls.activity[0].activity.activityType, "BOOKING_RESTORED");
  assert.equal(result.restored, 1);
});

test("archiveDrivers stores TEST_DATA reason and blocks active drivers", async () => {
  const conn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
  };
  const pool = {
    async getConnection() {
      return conn;
    },
  };
  const auditLogs = [];
  const driverRepo = {
    async findArchiveCandidatesForUpdate() {
      return [
        {
          id: 7,
          user_id: 70,
          name: "Test Driver",
          is_online: 1,
          active_assignment_count: 0,
          completed_trip_count: 0,
          settlement_count: 0,
          message_count: 0,
          review_count: 0,
        },
      ];
    },
    async archiveDrivers(_conn, ids, options) {
      return { ids, options };
    },
    async insertAuditLog(_conn, log) {
      auditLogs.push(log);
    },
  };
  let archivedCall;
  driverRepo.archiveDrivers = async (_conn, ids, options) => {
    archivedCall = { ids, options };
    return ids.length;
  };
  const service = new AdminDispatchService(
    pool,
    {},
    driverRepo,
    {},
    settlementStub,
    null,
    null,
    scoringService,
  );

  const result = await service.archiveDrivers(
    { driverIds: [7] },
    { id: 1, role: "ADMIN" },
  );

  assert.deepEqual(archivedCall.ids, [7]);
  assert.equal(archivedCall.options.reason, "TEST_DATA");
  assert.equal(auditLogs[0].action, "driver.archived");
  assert.equal(auditLogs[0].driverId, 7);
  assert.equal(auditLogs[0].payload.reason, "TEST_DATA");
  assert.deepEqual(auditLogs[0].payload.warnings, ["WILL_FORCE_OFFLINE"]);
  assert.equal(result.archived, 1);
  assert.equal(result.blocked.length, 0);

  driverRepo.findArchiveCandidatesForUpdate = async () => [
    {
      id: 7,
      name: "Test Driver",
      is_online: 1,
      active_assignment_count: 0,
    },
    {
      id: 8,
      name: "Busy Driver",
      is_online: 1,
      active_assignment_count: 1,
    },
  ];
  const partial = await service.archiveDrivers(
    { driverIds: [7, 8] },
    { id: 1, role: "ADMIN" },
  );
  assert.equal(partial.archived, 1);
  assert.deepEqual(partial.blocked, [
    { driverId: 8, displayName: "Busy Driver", reason: "ACTIVE_ASSIGNMENT" },
  ]);

  driverRepo.findArchiveCandidatesForUpdate = async () => [
    {
      id: 8,
      name: "Busy Driver",
      is_online: 1,
      active_assignment_count: 1,
    },
  ];
  await assert.rejects(
    () => service.archiveDrivers({ driverIds: [8] }, { id: 1, role: "ADMIN" }),
    (err) => err.errorCode === ERROR_CODES.DRIVER_NOT_ELIGIBLE,
  );
});

test("restoreDriver clears archive flag through repository", async () => {
  const conn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
  };
  const pool = {
    async getConnection() {
      return conn;
    },
  };
  let restored = null;
  const auditLogs = [];
  const driverRepo = {
    async findArchiveCandidatesForUpdate() {
      return [
        {
          id: 7,
          user_id: 70,
          name: "Test Driver",
          is_archived: 1,
          archive_reason: "TEST_DATA",
        },
      ];
    },
    async restoreDriver(_conn, driverId, options) {
      restored = { driverId, options };
      return 1;
    },
    async insertAuditLog(_conn, log) {
      auditLogs.push(log);
    },
  };
  const service = new AdminDispatchService(
    pool,
    {},
    driverRepo,
    {},
    settlementStub,
    null,
    null,
    scoringService,
  );

  const result = await service.restoreDriver(7, { id: 1, role: "ADMIN" });

  assert.equal(restored.driverId, 7);
  assert.equal(restored.options.actorUserId, 1);
  assert.equal(auditLogs[0].action, "driver.restored");
  assert.equal(auditLogs[0].driverId, 7);
  assert.equal(auditLogs[0].payload.previousReason, "TEST_DATA");
  assert.equal(result.restored, true);
});

test("admin booking query groups unassigned first with group-specific newest ordering", async () => {
  let capturedSql = "";
  const pool = {
    async query(sql) {
      capturedSql = sql;
      return [[]];
    },
  };
  const repository = new BookingRepository(pool);
  await repository.findAdminBookings({}, { limit: 20, offset: 0 });

  assert.match(
    capturedSql,
    /CASE WHEN\s+NOT EXISTS\s+\(/,
  );
  assert.match(capturedSql, /active_bda\.booking_id = b\.id/);
  assert.match(
    capturedSql,
    /THEN b\.created_at END DESC/,
  );
  assert.match(
    capturedSql,
    /EXISTS\s+\([\s\S]*THEN b\.scheduled_pickup_at END DESC/,
  );
  assert.doesNotMatch(capturedSql, /b\.driver_id IS NULL THEN 0 ELSE 1/);
  assert.match(capturedSql, /b\.is_archived = 0/);
});

test("admin unassigned count uses active-assignment absence and distinct bookings", async () => {
  let capturedSql = "";
  let capturedParams = [];
  const pool = {
    async query(sql, params) {
      capturedSql = sql;
      capturedParams = params;
      return [[{ total: 5 }]];
    },
  };
  const repository = new BookingRepository(pool);
  const total = await repository.countAdminBookings({
    assignmentState: "UNASSIGNED",
    statuses: [
      BOOKING_STATUS.PENDING,
      BOOKING_STATUS.OPEN,
      BOOKING_STATUS.CONFIRMED,
    ],
  });

  assert.equal(total, 5);
  assert.match(capturedSql, /COUNT\(DISTINCT b\.id\)/);
  assert.match(capturedSql, /b\.status IN \(\?, \?, \?\)/);
  assert.match(capturedSql, /NOT EXISTS/);
  assert.match(capturedSql, /active_bda\.is_active = 1/);
  assert.match(capturedSql, /active_bda\.deleted_at IS NULL/);
  assert.doesNotMatch(capturedSql, /b\.driver_id IS NULL/);
  assert.deepEqual(capturedParams.slice(-3), [
    BOOKING_STATUS.PENDING,
    BOOKING_STATUS.OPEN,
    BOOKING_STATUS.CONFIRMED,
  ]);
});

test("needs action SQL uses official active-assignment absence for unassigned reasons", () => {
  const repository = new BookingRepository({});
  const where = repository.buildNeedsActionWhere({
    operationsNow: "2026-07-11 10:00:00",
    operationsUrgentCutoff: "2026-07-11 10:30:00",
    adminUserId: null,
  });

  assert.match(where.sql, /NOT EXISTS/);
  assert.match(where.sql, /active_bda\.booking_id = b\.id/);
  assert.match(where.sql, /b\.status IN \('PENDING', 'OPEN', 'CONFIRMED'\)/);
  assert.doesNotMatch(where.sql, /b\.driver_id IS NULL/);
});

test("ADMIN can get booking detail", async () => {
  container.register("adminDispatchService", () => ({
    async getBookingDetail(bookingNumber) {
      return {
        bookingNumber,
        status: "PENDING",
        allowedActions: ["ASSIGN_DRIVER"],
      };
    },
  }));

  const res = await request(app)
    .get("/api/v1/admin/bookings/TX202607010001")
    .set("Authorization", `Bearer ${sign("ADMIN")}`);

  assert.equal(res.status, 200);
  assert.equal(res.body.data.bookingNumber, "TX202607010001");
});

test("assign rejects ineligible driver", async () => {
  const bookingRepo = {
    async findByBookingNumberForUpdate() {
      return {
        id: 1,
        status: BOOKING_STATUS.PENDING,
        booking_number: "TX202607010001",
      };
    },
    async findActiveAssignmentForUpdate() {
      return null;
    },
  };
  const driverRepo = {
    async findByIdForUpdate() {
      return {
        id: 6,
        name: "Suspended",
        phone: "+6600",
        is_active: 0,
        status: "SUSPENDED",
      };
    },
  };
  const conn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
  };
  const pool = {
    async getConnection() {
      return conn;
    },
  };
  const service = new AdminDispatchService(
    pool,
    bookingRepo,
    driverRepo,
    {},
    settlementStub,
    null,
    null,
    scoringService,
  );

  await assert.rejects(
    () =>
      service.assignDriver(
        "TX202607010001",
        { driverId: 6 },
        { id: 1, role: "ADMIN" },
      ),
    (err) => err.errorCode === ERROR_CODES.DRIVER_NOT_ELIGIBLE,
  );
});

test("assign rejects terminal booking status", async () => {
  const bookingRepo = {
    async findByBookingNumberForUpdate() {
      return {
        id: 1,
        status: BOOKING_STATUS.COMPLETED,
        booking_number: "TX202607010001",
      };
    },
  };
  const conn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
  };
  const pool = {
    async getConnection() {
      return conn;
    },
  };
  const service = new AdminDispatchService(
    pool,
    bookingRepo,
    {},
    {},
    settlementStub,
    null,
    null,
    scoringService,
  );

  await assert.rejects(
    () =>
      service.assignDriver(
        "TX202607010001",
        { driverId: 6 },
        { id: 1, role: "ADMIN" },
      ),
    (err) => err.errorCode === ERROR_CODES.INVALID_STATUS_TRANSITION,
  );
});

test("assign creates exactly one active assignment", async () => {
  let insertCount = 0;
  const bookingRepo = {
    async findByBookingNumberForUpdate() {
      return {
        id: 1,
        status: BOOKING_STATUS.CONFIRMED,
        booking_number: "TX202607010001",
        scheduled_pickup_at: "2026-07-13 12:00:00",
      };
    },
    async findActiveAssignmentForUpdate() {
      return null;
    },
    async insertDriverAssignment() {
      insertCount += 1;
      return 42;
    },
    async insertActivityLog() {},
  };
  const driverRepo = {
    async findByIdForUpdate() {
      return {
        id: 6,
        user_id: 66,
        name: "Driver A",
        phone: "+6600",
        is_active: 1,
        status: "AVAILABLE",
      };
    },
    async findPrimaryVehicle() {
      return { id: 3 };
    },
    async findActiveAssignmentPickupsForConflict() {
      return [];
    },
  };
  const statusService = {
    async transitionInTransaction() {
      return { result: {}, domainEvent: null, eventPayload: null };
    },
  };
  const conn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
  };
  const pool = {
    async getConnection() {
      return conn;
    },
  };
  const service = new AdminDispatchService(
    pool,
    bookingRepo,
    driverRepo,
    statusService,
    settlementStub,
    null,
    null,
    scoringService,
  );

  await service.assignDriver(
    "TX202607010001",
    { driverId: 6 },
    { id: 1, role: "ADMIN" },
  );
  assert.equal(insertCount, 1);
});

test("admin reassign allows debt and preserves exactly one active assignment", async () => {
  let deactivated = false;
  let insertCount = 0;
  const bookingRepo = {
    async findByBookingNumberForUpdate() {
      return {
        id: 1,
        status: BOOKING_STATUS.DRIVER_ASSIGNED,
        booking_number: "TX202607010001",
        scheduled_pickup_at: "2026-07-13 12:00:00",
      };
    },
    async findActiveAssignmentForUpdate() {
      return { id: 10, driver_id: 5 };
    },
    async deactivateAssignment() {
      deactivated = true;
      return true;
    },
    async insertDriverAssignment() {
      insertCount += 1;
      return 11;
    },
    async insertActivityLog() {},
  };
  const driverRepo = {
    async findByIdForUpdate() {
      return {
        id: 6,
        name: "Driver B",
        phone: "+6601",
        is_active: 1,
        status: "AVAILABLE",
      };
    },
    async findPrimaryVehicle() {
      return null;
    },
    async findActiveAssignmentPickupsForConflict() {
      return [];
    },
  };
  const conn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
  };
  const pool = {
    async getConnection() {
      return conn;
    },
  };
  const service = new AdminDispatchService(
    pool,
    bookingRepo,
    driverRepo,
    {},
    { async driverHasBlockingSettlement() { return true; } },
    null,
    null,
    scoringService,
  );

  await service.reassignDriver(
    "TX202607010001",
    { driverId: 6, reason: "Closer" },
    { id: 1, role: "ADMIN" },
  );
  assert.equal(deactivated, true);
  assert.equal(insertCount, 1);
});

test("assign maps ER_DUP_ENTRY to ASSIGNMENT_CONFLICT", async () => {
  const bookingRepo = {
    async findByBookingNumberForUpdate() {
      return {
        id: 1,
        status: BOOKING_STATUS.PENDING,
        booking_number: "TX202607010001",
        scheduled_pickup_at: "2026-07-13 12:00:00",
      };
    },
    async findActiveAssignmentForUpdate() {
      return null;
    },
    async insertDriverAssignment() {
      const err = new Error("dup");
      err.code = "ER_DUP_ENTRY";
      throw err;
    },
  };
  const driverRepo = {
    async findByIdForUpdate() {
      return {
        id: 6,
        name: "Driver A",
        phone: "+6600",
        is_active: 1,
        status: "AVAILABLE",
      };
    },
    async findPrimaryVehicle() {
      return null;
    },
    async findActiveAssignmentPickupsForConflict() {
      return [];
    },
  };
  const conn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
  };
  const pool = {
    async getConnection() {
      return conn;
    },
  };
  const service = new AdminDispatchService(
    pool,
    bookingRepo,
    driverRepo,
    {},
    settlementStub,
    null,
    null,
    scoringService,
  );

  await assert.rejects(
    () =>
      service.assignDriver(
        "TX202607010001",
        { driverId: 6 },
        { id: 1, role: "ADMIN" },
      ),
    (err) => err.errorCode === ERROR_CODES.ASSIGNMENT_CONFLICT,
  );
});

test("reassign does not dispatch outbox when transaction fails", async () => {
  let dispatched = 0;
  const outboxRepository = {
    async insertNotificationEvent() {
      return 77;
    },
  };
  const outboxProcessor = {
    async dispatchOutboxIds() {
      dispatched += 1;
    },
  };

  const bookingRepo = {
    async findByBookingNumberForUpdate() {
      return {
        id: 1,
        status: BOOKING_STATUS.DRIVER_ASSIGNED,
        booking_number: "TX202607010001",
      };
    },
    async findActiveAssignmentForUpdate() {
      return { id: 10, driver_id: 5 };
    },
    async deactivateAssignment() {
      const err = new Error("fail");
      throw err;
    },
  };
  const conn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
  };
  const pool = {
    async getConnection() {
      return conn;
    },
  };
  const service = new AdminDispatchService(
    pool,
    bookingRepo,
    {},
    {},
    settlementStub,
    outboxRepository,
    outboxProcessor,
    scoringService,
  );

  await assert.rejects(() =>
    service.reassignDriver(
      "TX202607010001",
      { driverId: 6, reason: "swap" },
      { id: 1, role: "ADMIN" },
    ),
  );
  assert.equal(dispatched, 0);
});

test("booking detail exposes route customer pricing messenger and flight contract fields", async () => {
  const bookingRepo = {
    async findAdminBookingDetail() {
      return {
        id: 1,
        booking_number: "TX202607010001",
        status: "OPEN",
        scheduled_pickup_at: "2026-07-01 09:30:00",
        origin_address: "999 Moo 1, Samut Prakan, Thailand",
        origin_place_id: "google-bkk",
        origin_lat: 13.69,
        origin_lng: 100.75,
        destination_address: "Pattaya, Chon Buri, Thailand",
        destination_place_id: "google-pattaya",
        destination_lat: 12.92,
        destination_lng: 100.88,
        customer_name: "Kim Test",
        customer_email: null,
        customer_phone: null,
        contact_status: "PENDING",
        customer_country_code: null,
        special_requests: "Need child seat",
        payment_method: "PAY_DRIVER",
        payment_status: "UNPAID",
        commission_status: "NOT_DUE_YET",
        total_amount: 1300,
        currency: "THB",
        vehicle_count: 1,
        created_at: "2026-06-30 10:00:00",
        updated_at: "2026-06-30 10:00:00",
        metadata: JSON.stringify({
          messengerType: "LINE",
          messengerId: "line-user-id",
          originLocation: {
            name: "Suvarnabhumi Airport",
            nameTh: "ท่าอากาศยานสุวรรณภูมิ",
          },
          destinationLocation: {
            name: "Pattaya Hotel",
          },
        }),
        service_type_code: "AIRPORT_PICKUP",
        service_type_name: "Airport Pickup",
        vehicle_type_code: "SUV",
        vehicle_type_name: "SUV",
        adults: 2,
        children: 1,
        infants: 0,
        carriers_20_inch: 1,
        carriers_24_inch_plus: 2,
        golf_bags: 1,
        special_items: "1",
        flight_number: "TG409",
        flight_scheduled_arrival_at: null,
        flight_estimated_arrival_at: null,
        delay_status: null,
        delay_minutes: null,
        airport_code_custom: "BKK",
        airport_iata: "BKK",
      };
    },
    async findChargeItemsByBookingId() {
      return [
        {
          charge_type: "VEHICLE_BASE",
          description: "SUV AIRPORT_PICKUP",
          quantity: 1,
          unit_price: 1300,
          amount: 1300,
        },
      ];
    },
    async findStatusLogsByBookingId() {
      return [];
    },
    async findAssignmentsByBookingId() {
      return [];
    },
  };
  const service = new AdminDispatchService(
    {},
    bookingRepo,
    {},
    {},
    settlementStub,
    null,
    null,
    scoringService,
  );

  const detail = await service.getBookingDetail("TX202607010001");

  assert.equal(detail.bookingNumber, "TX202607010001");
  assert.equal(detail.route.origin.address, "999 Moo 1, Samut Prakan, Thailand");
  assert.equal(detail.route.origin.placeId, "google-bkk");
  assert.equal(detail.route.destination.address, "Pattaya, Chon Buri, Thailand");
  assert.equal(detail.scheduledPickupAt, "2026-07-01T02:30:00.000Z");
  assert.equal(detail.vehicle.typeCode, "SUV");
  assert.equal(detail.customer.contactUnverified, true);
  assert.deepEqual(detail.passengers, { adults: 2, children: 1, infants: 0 });
  assert.deepEqual(detail.luggage, {
    carriers20Inch: 1,
    carriers24InchPlus: 2,
    golfBags: 1,
    specialItems: "1",
  });
  assert.equal(detail.flight.flightNumber, "TG409");
  assert.equal(detail.flight.airportIata, "BKK");
  assert.equal(detail.customer.name, "Kim Test");
  assert.equal(detail.customer.phone, null);
  assert.equal(detail.customer.messengerType, "LINE");
  assert.equal(detail.customer.messengerId, "line-user-id");
  assert.equal(detail.pricing.totalAmount, 1300);
  assert.equal(detail.pricing.chargeItems[0].chargeType, "VEHICLE_BASE");
  assert.equal(detail.pricing.chargeItems[0].amount, 1300);
});

test("GET /admin/drivers passes bookingNumber query through validator to listDrivers", async () => {
  let captured = null;
  container.register("adminDispatchService", () => ({
    async listDrivers(query) {
      captured = query;
      return [{ driverId: 6, assignmentEligible: true, pickupTimeConflict: false }];
    },
  }));

  const res = await request(app)
    .get("/api/v1/admin/drivers")
    .query({ bookingNumber: "TX202607010001" })
    .set("Authorization", `Bearer ${sign("ADMIN")}`);

  assert.equal(res.status, 200);
  assert.equal(captured.bookingNumber, "TX202607010001");
});

test("GET /admin/drivers rejects invalid bookingNumber query", async () => {
  const res = await request(app)
    .get("/api/v1/admin/drivers")
    .query({ bookingNumber: "NOT-A-BOOKING" })
    .set("Authorization", `Bearer ${sign("ADMIN")}`);

  assert.equal(res.status, 400);
  assert.equal(res.body.error_code, ERROR_CODES.VALIDATION_ERROR);
});

test("listDrivers excludes target booking from pickup conflict checks", async () => {
  let capturedExcludeBookingId = null;
  const conn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
  };
  const service = new AdminDispatchService(
    {
      async getConnection() {
        return conn;
      },
    },
    {
      async findBookingPickupContextByNumber() {
        return { id: 99, scheduled_pickup_at: "2026-07-13 10:30:00" };
      },
    },
    {
      async listForAdminAssignment() {
        return [
          {
            id: 6,
            user_id: 16,
            name: "Driver A",
            phone: "+6600",
            is_active: 1,
            status: "AVAILABLE",
            active_assignment_count: 1,
          },
        ];
      },
      async findActiveAssignmentPickupsForConflict(_conn, _driverId, excludeBookingId) {
        capturedExcludeBookingId = excludeBookingId;
        return [{ id: 99, scheduled_pickup_at: "2026-07-13 10:30:00" }];
      },
    },
    {},
    settlementStub,
    null,
    null,
    scoringService,
  );

  const items = await service.listDrivers({ bookingNumber: "TX202607010001" });
  assert.equal(capturedExcludeBookingId, 99);
  assert.equal(items[0].assignmentEligible, true);
  assert.notEqual(items[0].pickupTimeConflict, true);
});

test("listDrivers marks pickup conflict without masking other errors", async () => {
  const conn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
  };
  const service = new AdminDispatchService(
    {
      async getConnection() {
        return conn;
      },
    },
    {
      async findBookingPickupContextByNumber() {
        return { id: 1, scheduled_pickup_at: "2026-07-13 10:30:00" };
      },
    },
    {
      async listForAdminAssignment() {
        return [
          {
            id: 6,
            user_id: 16,
            name: "Driver A",
            phone: "+6600",
            is_active: 1,
            status: "AVAILABLE",
            active_assignment_count: 1,
          },
        ];
      },
      async findActiveAssignmentPickupsForConflict() {
        return [{ id: 2, scheduled_pickup_at: "2026-07-13 10:00:00" }];
      },
    },
    {},
    settlementStub,
    null,
    null,
    scoringService,
  );

  const items = await service.listDrivers({ bookingNumber: "TX202607010001" });
  assert.equal(items[0].assignmentEligible, false);
  assert.equal(items[0].pickupTimeConflict, true);
});

for (const pickup of ['2020-01-01 12:00:00','2099-01-01 12:00:00']) {
  test(`admin assignment permits debt and is not restricted by pickup ${pickup}`, async () => {
    let committed = false;
    const conn = {async beginTransaction(){},async commit(){committed=true;},async rollback(){},release(){}};
    const repo = {
      async findByBookingNumberForUpdate(){return {id:900,status:'OPEN',booking_number:'TX209901010001',scheduled_pickup_at:pickup};},
      async findActiveAssignmentForUpdate(){return null;},
      async insertDriverAssignment(){return 900;},
      async insertActivityLog(){},
    };
    const driverRepo = {
      async findByIdForUpdate(){return {id:6,name:'QA Driver',is_active:1,status:'OFFLINE',is_online:0};},
      async findPrimaryVehicle(){return {id:3};},
      async findActiveAssignmentPickupsForConflict(){return [];},
    };
    const statusService={async transitionInTransaction(){return {result:{},domainEvent:null,eventPayload:null};}};
    const service=new AdminDispatchService({async getConnection(){return conn;}},repo,driverRepo,statusService,{async driverHasBlockingSettlement(){return true;}},null,null,scoringService);
    const result=await service.assignDriver('TX209901010001',{driverId:6},{id:1,role:'ADMIN'});
    assert.equal(result.bookingStatus,'DRIVER_ASSIGNED');
    assert.equal(result.driver.driverId,6);
    assert.equal(committed,true);
  });
}


test('customer itinerary request is visible in admin detail without applying it', async () => {
 const change={message:'QA: change route please',requestedAt:'2026-11-06T01:00:00Z',requestId:'QA_REQUEST'};
 const row=queueRow({metadata:JSON.stringify({customerChangeRequest:change}),airport_iata:'BKK',status:'DRIVER_ASSIGNED'});
 const repository={findAdminBookingDetail:async()=>row,findChargeItemsByBookingId:async()=>[],findStatusLogsByBookingId:async()=>[],findAssignmentsByBookingId:async()=>[]};
 const service=new AdminDispatchService({},repository,{}, {},settlementStub,null,null,scoringService);
 const detail=await service.getBookingDetail(row.booking_number);assert.deepEqual(detail.customerChangeRequest,change);assert.equal(detail.route.destination.address,row.destination_address);assert.equal(detail.pricing.totalAmount,row.total_amount);
});

for (const conflict of [false,true]) {
 test(`admin list allows debtor unless pickup conflicts: ${conflict}`,async()=>{
  const driver={id:6,name:'QA Debtor',is_active:1,is_archived:0,status:'OFFLINE',active_assignment_count:1};
  const service=new AdminDispatchService({async getConnection(){return {release(){}};}},
    {async findBookingPickupContextByNumber(){return {id:1,scheduled_pickup_at:'2026-12-01 12:00:00'};}},
    {async listForAdminAssignment(){return [driver];},async findActiveAssignmentPickupsForConflict(){return conflict?[{id:2,scheduled_pickup_at:'2026-12-01 12:30:00'}]:[];}},
    {},{async driverHasBlockingSettlement(){return true;}},null,null,scoringService);
  const [item]=await service.listDrivers({bookingNumber:'TX209901010001'});
  assert.equal(item.assignmentEligible,!conflict);
  assert.match(item.settlementBlockReason,/commission/);
 });
}
for(const driver of [{id:6,is_active:0,status:'OFFLINE'},{id:6,is_active:1,is_archived:1,status:'OFFLINE'},{id:6,is_active:1,status:'SUSPENDED'}]) {
 test(`admin debt exception keeps operational restrictions ${JSON.stringify(driver)}`,async()=>{
  const service=new AdminDispatchService({}, {},{async findByIdForUpdate(){return driver;}},{},{async driverHasBlockingSettlement(){return true;}});
  await assert.rejects(()=>service.ensureDriverEligible({},6),e=>e.errorCode===ERROR_CODES.DRIVER_NOT_ELIGIBLE);
 });
}

for (const status of ['PENDING','OPEN','CONFIRMED','DRIVER_ASSIGNED','ON_ROUTE','DRIVER_ARRIVED','PICKED_UP','SETTLEMENT_PENDING','NO_SHOW','CANCELLED','COMPLETED']) test(`customer booking edit capability for ${status}`, async () => {
 const row=queueRow({booking_source:'CUSTOMER',status});
 const repo={findAdminBookingDetail:async()=>row,findActiveAirportRegions:async()=>require('./helpers/airportRegionFixture')(),findChargeItemsByBookingId:async()=>[],findStatusLogsByBookingId:async()=>[],findAssignmentsByBookingId:async()=>[]};
 const service=new AdminDispatchService({},repo,{}, {},settlementStub,null,null,scoringService);
 const detail=await service.getBookingDetail(row.booking_number);
 assert.equal(detail.manualCallActions.canEdit,['PENDING','OPEN','CONFIRMED','DRIVER_ASSIGNED'].includes(status));
 assert.equal(detail.manualCallActions.canCancel,['PENDING','OPEN','CONFIRMED','DRIVER_ASSIGNED','ON_ROUTE','DRIVER_ARRIVED'].includes(status));
});
