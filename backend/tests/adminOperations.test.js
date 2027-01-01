process.env.NODE_ENV = "test";
process.env.DB_USER = process.env.DB_USER || "test";
process.env.DB_NAME = process.env.DB_NAME || "ttaxi_test";
process.env.JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET || "test-access-secret-value";
process.env.JWT_REFRESH_SECRET =
  process.env.JWT_REFRESH_SECRET || "test-refresh-secret-value";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const request = require("supertest");
const AdminOperationsService = require("../src/services/adminOperations.service");
const AdminDispatchService = require("../src/services/adminDispatch.service");
const BookingRepository = require("../src/repositories/booking.repository");
const DriverCandidateScoringService = require("../src/services/driverCandidateScoring.service");
const container = require("../src/helpers/container");
const app = require("../src/app");
const ERROR_CODES = require("../src/constants/errorCodes");
const { ADMIN_BOOKING_VIEWS } = require("../src/constants/adminOperations.constants");

const settlementStub = {
  async driverHasBlockingSettlement() {
    return false;
  },
};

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

function fixedNow() {
  return new Date("2026-07-11T10:00:00+07:00");
}

test("AdminOperationsService defaults view to needs_action", () => {
  const service = new AdminOperationsService(() => fixedNow());
  const filters = service.buildFilters({});
  assert.equal(filters.view, ADMIN_BOOKING_VIEWS.NEEDS_ACTION);
  assert.equal(filters.needsActionOnly, true);
  assert.equal(filters.excludeTerminalStatuses, true);
});

test("AdminOperationsService rejects invalid view", () => {
  const service = new AdminOperationsService(() => fixedNow());
  const filters = service.buildFilters({ view: "invalid" });
  assert.equal(filters.invalidView, true);
});

test("trip-ended view includes settlement pending and completed without implicit history cutoff", () => {
  const service = new AdminOperationsService(() => fixedNow());
  const filters = service.buildFilters({ view: ADMIN_BOOKING_VIEWS.COMPLETED });
  assert.equal(filters.completedTripsOnly, true);
  assert.equal(filters.serviceDateFrom, null);
  assert.equal(filters.serviceDateTo, null);
  const sql=new BookingRepository().buildAdminBookingFilters(filters);
  assert(sql.whereSql.includes("b.status IN ('SETTLEMENT_PENDING', 'COMPLETED')"));
  assert(!sql.whereSql.includes('scheduled_pickup_at >='));
  assert(!sql.whereSql.includes('b.status NOT IN'));
  const ranged=service.buildFilters({view:ADMIN_BOOKING_VIEWS.COMPLETED,serviceDateFrom:'2026-01-01',serviceDateTo:'2026-02-01'});
  assert(ranged.serviceDateFrom && ranged.serviceDateTo);
});

test("exact booking number search bypasses view, date, status, and archive filters", () => {
  const service = new AdminOperationsService(() => fixedNow());
  const repo = new BookingRepository();
  const filters = service.buildFilters({
    view: ADMIN_BOOKING_VIEWS.CANCELLED,
    search: "  tx202610100001  ",
    status: "CANCELLED",
    archived: "true",
    dateFrom: "2026-07-01",
    dateTo: "2026-07-02",
  });

  assert.equal(filters.exactBookingNumber, "TX202610100001");
  const built = repo.buildAdminBookingFilters(filters);
  assert.equal(
    built.whereSql,
    "b.deleted_at IS NULL AND b.booking_number = ?",
  );
  assert.deepEqual(built.params, ["TX202610100001"]);
});

test("partial and general admin searches retain existing view filters and LIKE matching", () => {
  const service = new AdminOperationsService(() => fixedNow());
  const repo = new BookingRepository();
  const filters = service.buildFilters({
    view: ADMIN_BOOKING_VIEWS.CANCELLED,
    search: "TX20261010",
  });

  assert.equal(filters.exactBookingNumber, null);
  assert.equal(filters.cancelledTab, true);
  assert.ok(filters.serviceDateFrom);
  assert.ok(filters.serviceDateTo);
  const built = repo.buildAdminBookingFilters(filters);
  assert.match(built.whereSql, /b\.status IN \('CANCELLED', 'NO_SHOW'\)/);
  assert.match(built.whereSql, /b\.scheduled_pickup_at >= \?/);
  assert.match(built.whereSql, /b\.booking_number LIKE \?/);
  assert.ok(built.params.includes("%TX20261010%"));
});

test("evaluateOperations marks overdue unassigned as urgent", () => {
  const service = new AdminOperationsService(() => fixedNow());
  const ops = service.evaluateOperations({
    status: "PENDING",
    scheduled_pickup_at: "2026-07-11 08:00:00",
    driver_id: null,
    assignment_id: null,
    updated_at: "2026-07-11 08:00:00",
  });
  assert.equal(ops.severity, "URGENT");
  assert.equal(ops.primaryActionReason, "PICKUP_OVERDUE_UNASSIGNED");
  assert.equal(ops.primaryCta, "ASSIGN_DRIVER");
  assert.equal(ops.needsAction, true);
});

test("evaluateOperations treats stale driver_id without active assignment as unassigned", () => {
  const service = new AdminOperationsService(() => fixedNow());
  const ops = service.evaluateOperations({
    status: "OPEN",
    scheduled_pickup_at: "2026-07-11 08:00:00",
    driver_id: 42,
    assignment_id: null,
    updated_at: "2026-07-11 08:00:00",
  });
  assert.equal(ops.primaryActionReason, "PICKUP_OVERDUE_UNASSIGNED");
  assert.equal(ops.primaryCta, "ASSIGN_DRIVER");
  assert.equal(ops.needsAction, true);
});

test("evaluateOperations does not mark active assignment as unassigned", () => {
  const service = new AdminOperationsService(() => fixedNow());
  const ops = service.evaluateOperations({
    status: "OPEN",
    scheduled_pickup_at: "2026-07-11 08:00:00",
    driver_id: 42,
    assignment_id: 7,
    updated_at: "2026-07-11 08:00:00",
  });
  assert.notEqual(ops.primaryActionReason, "PICKUP_OVERDUE_UNASSIGNED");
  assert.notEqual(ops.primaryCta, "ASSIGN_DRIVER");
});

test("evaluateOperations flags a four-hour-future unassigned booking as urgent reassignment window", () => {
  const service = new AdminOperationsService(() => fixedNow());
  const ops = service.evaluateOperations({
    status: "PENDING",
    scheduled_pickup_at: "2026-07-11 14:00:00",
    driver_id: null,
    assignment_id: null,
    updated_at: "2026-07-11 10:00:00",
  });
  assert.equal(ops.needsAction, true);
  assert.equal(ops.primaryActionReason, "URGENT_UNASSIGNED");
  assert.equal(ops.severity, "URGENT");
});

test("evaluateOperations includes a 30-minute-future unassigned booking in needs action", () => {
  const service = new AdminOperationsService(() => fixedNow());
  const ops = service.evaluateOperations({
    status: "PENDING",
    scheduled_pickup_at: "2026-07-11 10:30:00",
    driver_id: null,
    assignment_id: null,
    updated_at: "2026-07-11 10:00:00",
  });
  assert.equal(ops.needsAction, true);
  assert.equal(ops.primaryActionReason, "CRITICAL_UNASSIGNED");
  assert.equal(ops.severity, "CRITICAL");
});

test("evaluateOperations marks low rating as urgent", () => {
  const service = new AdminOperationsService(() => fixedNow());
  const ops = service.evaluateOperations({
    status: "COMPLETED",
    scheduled_pickup_at: "2026-07-10 08:00:00",
    driver_id: 3,
    assignment_id: 9,
    updated_at: "2026-07-10 12:00:00",
    review_rating: 1,
  });
  assert.equal(ops.severity, "URGENT");
  assert.equal(ops.primaryActionReason, "LOW_RATING");
  assert.equal(ops.primaryCta, "REVIEW_RATING");
});

test("evaluateOperations marks receipt submitted for settlement review", () => {
  const service = new AdminOperationsService(() => fixedNow());
  const ops = service.evaluateOperations({
    status: "SETTLEMENT_PENDING",
    scheduled_pickup_at: "2026-07-10 08:00:00",
    driver_id: 3,
    assignment_id: 9,
    commission_status: "DUE",
    commission_receipt_file_id: 44,
    updated_at: "2026-07-10 12:00:00",
  });
  assert.equal(ops.primaryActionReason, "RECEIPT_REVIEW");
  assert.equal(ops.primaryCta, "CONFIRM_SETTLEMENT");
  assert.equal(ops.settlementState, "RECEIPT_SUBMITTED");
});

test("evaluateOperations marks receipt missing without approve CTA path", () => {
  const service = new AdminOperationsService(() => fixedNow());
  const ops = service.evaluateOperations({
    status: "SETTLEMENT_PENDING",
    scheduled_pickup_at: "2026-07-10 08:00:00",
    driver_id: 3,
    assignment_id: 9,
    commission_status: "DUE",
    commission_receipt_file_id: null,
    metadata: null,
    updated_at: "2026-07-10 12:00:00",
  });
  assert.equal(ops.primaryActionReason, "RECEIPT_MISSING");
  assert.equal(ops.primaryCta, "SETTLEMENT_DETAIL");
  assert.equal(ops.settlementState, "RECEIPT_MISSING");
});

test("evaluateOperations keeps rejected receipt out of approve CTA path", () => {
  const service = new AdminOperationsService(() => fixedNow());
  const ops = service.evaluateOperations({
    status: "SETTLEMENT_PENDING",
    scheduled_pickup_at: "2026-07-10 08:00:00",
    driver_id: 3,
    assignment_id: 9,
    commission_status: "DUE",
    commission_receipt_file_id: null,
    metadata: JSON.stringify({ commissionRejectionReason: "Unreadable slip" }),
    updated_at: "2026-07-10 12:00:00",
  });
  assert.equal(ops.primaryActionReason, "RECEIPT_REJECTED");
  assert.equal(ops.primaryCta, "SETTLEMENT_DETAIL");
  assert.equal(ops.settlementState, "RECEIPT_REJECTED");
});

test("evaluateOperations maps stalled pickup to check status CTA", () => {
  const service = new AdminOperationsService(() => fixedNow());
  const ops = service.evaluateOperations({
    status: "DRIVER_ASSIGNED",
    scheduled_pickup_at: "2026-07-11 08:00:00",
    driver_id: 3,
    assignment_id: 9,
    updated_at: "2026-07-11 08:00:00",
  });
  assert.equal(ops.primaryActionReason, "PICKUP_OVERDUE_STALLED");
  assert.equal(ops.primaryCta, "CHECK_STATUS");
});

test("evaluateOperations maps boarding delay to check status CTA", () => {
  const service = new AdminOperationsService(() => fixedNow());
  const ops = service.evaluateOperations({
    status: "DRIVER_ARRIVED",
    scheduled_pickup_at: "2026-07-11 11:00:00",
    driver_id: 3,
    assignment_id: 9,
    updated_at: "2026-07-11 09:00:00",
  });
  assert.equal(ops.primaryActionReason, "BOARDING_DELAY");
  assert.equal(ops.primaryCta, "CHECK_STATUS");
});

test("evaluateOperations maps long trip to check status CTA", () => {
  const service = new AdminOperationsService(() => fixedNow());
  const ops = service.evaluateOperations({
    status: "PICKED_UP",
    scheduled_pickup_at: "2026-07-11 02:00:00",
    driver_id: 3,
    assignment_id: 9,
    updated_at: "2026-07-11 03:00:00",
  });
  assert.equal(ops.primaryActionReason, "LONG_TRIP");
  assert.equal(ops.primaryCta, "CHECK_STATUS");
});

test("evaluateOperations maps stale status to check status CTA", () => {
  const service = new AdminOperationsService(() => fixedNow());
  const ops = service.evaluateOperations({
    status: "CONFIRMED",
    scheduled_pickup_at: "2026-07-11 14:00:00",
    driver_id: 3,
    assignment_id: 9,
    updated_at: "2026-07-11 07:00:00",
  });
  assert.equal(ops.primaryActionReason, "STATUS_STALE");
  assert.equal(ops.primaryCta, "CHECK_STATUS");
});

test("buildPrimaryCta keeps unknown reason on view booking fallback", () => {
  const service = new AdminOperationsService(() => fixedNow());
  const cta = service.buildPrimaryCta(
    {
      status: "DRIVER_ASSIGNED",
      scheduled_pickup_at: "2026-07-11 14:00:00",
      driver_id: 3,
      assignment_id: 9,
      updated_at: "2026-07-11 10:00:00",
    },
    { code: "UNKNOWN_REASON" },
  );
  assert.equal(cta, "VIEW_BOOKING");
});

test("sortQueueItems orders urgent before review", () => {
  const service = new AdminOperationsService(() => fixedNow());
  const dispatch = new AdminDispatchService(
    {},
    {},
    {},
    {},
    settlementStub,
    null,
    null,
    new DriverCandidateScoringService(),
  );
  const urgent = dispatch.mapQueueItem({
    booking_number: "TX2",
    status: "PENDING",
    scheduled_pickup_at: "2026-07-11 08:00:00",
    driver_id: null,
    updated_at: "2026-07-11 08:00:00",
    adults: 1,
    total_amount: 100,
    currency: "THB",
    is_new_booking: 1,
  });
  const review = dispatch.mapQueueItem({
    booking_number: "TX1",
    status: "DRIVER_ARRIVED",
    scheduled_pickup_at: "2026-07-11 11:00:00",
    driver_id: 2,
    assignment_id: 1,
    updated_at: "2026-07-11 08:00:00",
    adults: 1,
    total_amount: 100,
    currency: "THB",
    is_new_booking: 0,
  });
  const sorted = service.sortQueueItems([review, urgent]);
  assert.equal(sorted[0].bookingNumber, "TX2");
});

test("ADMIN can fetch bookings summary", async () => {
  container.register("adminDispatchService", () => ({
    async getBookingsSummary() {
      return {
        needsAction: 3,
        unassigned: 1,
        today: 5,
        inProgress: 2,
        settlementPending: 4,
        issues: 1,
      };
    },
  }));

  const res = await request(app)
    .get("/api/v1/admin/bookings/summary")
    .set("Authorization", `Bearer ${sign("ADMIN")}`);

  assert.equal(res.status, 200);
  assert.equal(res.body.data.needsAction, 3);
});

test("list bookings rejects invalid view", async () => {
  container.register("adminDispatchService", () => ({
    async listBookings(query) {
      const service = new AdminOperationsService(() => fixedNow());
      const filters = service.buildFilters(query);
      if (filters.invalidView) {
        const AppError = require("../src/utils/AppError");
        throw new AppError("Invalid booking view", { statusCode: 400 });
      }
      return { page: 1, pageSize: 20, total: 0, view: filters.view, items: [] };
    },
  }));

  const res = await request(app)
    .get("/api/v1/admin/bookings?view=bad")
    .set("Authorization", `Bearer ${sign("ADMIN")}`);

  assert.equal(res.status, 400);
});

test("CUSTOMER cannot access bookings summary", async () => {
  const res = await request(app)
    .get("/api/v1/admin/bookings/summary")
    .set("Authorization", `Bearer ${sign("CUSTOMER", 8)}`);
  assert.equal(res.status, 403);
  assert.equal(res.body.error_code, ERROR_CODES.FORBIDDEN);
});

test("search trim skips blank query in filters", () => {
  const service = new AdminOperationsService(() => fixedNow());
  const filters = service.buildFilters({ view: ADMIN_BOOKING_VIEWS.TODAY, search: "   " });
  assert.equal(filters.search, null);
});

test("resolveAdminUserId returns numeric admin id", () => {
  const service = new AdminOperationsService(() => fixedNow());
  assert.equal(service.resolveAdminUserId({ id: 7 }), 7);
  assert.equal(service.resolveAdminUserId({ id: "9" }), 9);
  assert.equal(service.resolveAdminUserId(null), null);
  assert.equal(service.resolveAdminUserId({}), null);
});

test("issues summary filter uses issues view not needs_action", () => {
  const service = new AdminOperationsService(() => fixedNow());
  const filters = service.buildSummaryFilter("issues", 3);
  assert.equal(filters.view, ADMIN_BOOKING_VIEWS.ISSUES);
  assert.equal(filters.issuesOnly, true);
  assert.equal(filters.adminUserId, 3);
  assert.notEqual(filters.needsActionOnly, true);
});

test("summary card filters match their list filters", () => {
  const service = new AdminOperationsService(() => fixedNow());
  const fields = [
    "view",
    "status",
    "statuses",
    "serviceDateFrom",
    "serviceDateTo",
    "assignmentState",
    "unassignedOnly",
    "archivedOnly",
    "settlementStatus",
    "issuesOnly",
    "needsActionOnly",
    "excludeTerminalStatuses",
    "adminUserId",
  ];
  const comparable = (filters) =>
    Object.fromEntries(fields.map((field) => [field, filters[field] ?? null]));
  const cases = [
    ["needs_action", { view: ADMIN_BOOKING_VIEWS.NEEDS_ACTION }],
    ["unassigned", { view: ADMIN_BOOKING_VIEWS.ALL, assignmentState: "UNASSIGNED" }],
    ["today", { view: ADMIN_BOOKING_VIEWS.TODAY }],
    ["in_progress", { view: ADMIN_BOOKING_VIEWS.IN_PROGRESS }],
    ["settlement", { view: ADMIN_BOOKING_VIEWS.SETTLEMENT }],
    ["issues", { view: ADMIN_BOOKING_VIEWS.ISSUES }],
  ];

  for (const [summaryKey, listQuery] of cases) {
    assert.deepEqual(
      comparable(service.buildSummaryFilter(summaryKey, 3)),
      comparable(service.buildFilters(listQuery, 3)),
      summaryKey,
    );
  }
});

test("issues SQL is narrower than needs action SQL", () => {
  const repo = new BookingRepository({});
  const service = new AdminOperationsService(() => fixedNow());
  const needsFilters = service.buildFilters(
    { view: ADMIN_BOOKING_VIEWS.NEEDS_ACTION },
    1,
  );
  const issueFilters = service.buildFilters(
    { view: ADMIN_BOOKING_VIEWS.ISSUES },
    1,
  );
  const needs = repo.buildAdminBookingFilters(needsFilters);
  const issues = repo.buildAdminBookingFilters(issueFilters);
  assert.match(needs.whereSql, /commission_receipt_file_id IS NOT NULL/);
  assert.doesNotMatch(issues.whereSql, /commission_receipt_file_id IS NOT NULL/);
  assert.doesNotMatch(needs.whereSql, /scheduled_pickup_at <= \?/);
  assert.ok(needs.whereSql.includes(`(${repo.unassignedBookingSql()})`));
  assert.doesNotMatch(issues.whereSql, /scheduled_pickup_at <= \?/);
});

test("needs action settlement conditions require DUE or OVERDUE", () => {
  const repo = new BookingRepository({});
  const where = repo.buildNeedsActionWhere({
    operationsNow: "2026-07-11 10:00:00",
    operationsUrgentCutoff: "2026-07-11 10:30:00",
    adminUserId: 1,
  });
  assert.match(where.sql, /commission_status IN \('DUE', 'OVERDUE'\)/);
});

test("needs action includes bookings reopened after driver suspension regardless of pickup horizon", () => {
  const repo = new BookingRepository({});
  const where = repo.buildNeedsActionWhere({
    operationsNow: "2026-07-11 10:00:00",
    operationsUrgentCutoff: "2026-07-11 10:30:00",
    adminUserId: null,
  });

  assert.match(where.sql, /assignment_reason = 'ADMIN_SUSPENDED_DRIVER_RELEASE'/);
  assert.match(where.sql, /suspended_release_bda\.is_active = 0/);
});

test("needs action stale-status condition excludes active trips", () => {
  const repo = new BookingRepository({});
  const where = repo.buildNeedsActionWhere({
    operationsNow: "2026-07-11 10:00:00",
    operationsUrgentCutoff: "2026-07-11 10:30:00",
    adminUserId: null,
  });

  assert.match(
    where.sql,
    /status NOT IN \(\s*'DRIVER_ASSIGNED',\s*'ON_ROUTE',\s*'DRIVER_ARRIVED',\s*'PICKED_UP',\s*'SETTLEMENT_PENDING'/,
  );
});

test("admin unread is excluded from needs_action when admin id missing", () => {
  const repo = new BookingRepository({});
  const where = repo.buildNeedsActionWhere({
    operationsNow: "2026-07-11 10:00:00",
    operationsUrgentCutoff: "2026-07-11 10:30:00",
    adminUserId: null,
  });
  assert.doesNotMatch(where.sql, new RegExp('ch' + 'at_participants'));
});

test("admin unread is not included after conversation removal", () => {
  const repo = new BookingRepository({});
  const where = repo.buildNeedsActionWhere({
    operationsNow: "2026-07-11 10:00:00",
    operationsUrgentCutoff: "2026-07-11 10:30:00",
    adminUserId: 5,
  });
  assert.doesNotMatch(where.sql, new RegExp('ch' + 'at_participants'));
});

test("list and count filters share buildAdminBookingFilters", () => {
  const repo = new BookingRepository({});
  const service = new AdminOperationsService(() => fixedNow());
  const filters = service.buildFilters(
    { view: ADMIN_BOOKING_VIEWS.TODAY, search: "Kim", driverId: "4" },
    2,
  );
  const built = repo.buildAdminBookingFilters(filters);
  assert.ok(built.whereSql.includes("b.deleted_at IS NULL"));
  assert.ok(built.whereSql.includes("st.code = ?") === false);
  assert.ok(built.whereSql.includes("$.departure.scheduledLocal"));
  assert.ok(built.whereSql.includes(require("../src/utils/adminBookingSchedule.util").calendarSql));
  assert.ok(built.params.length > 0);
  assert.equal(filters.adminUserId, 2);
});

test("evaluateOperations exposes adminUnreadCount from row", () => {
  const service = new AdminOperationsService(() => fixedNow());
  const ops = service.evaluateOperations({
    status: "DRIVER_ASSIGNED",
    scheduled_pickup_at: "2026-07-11 12:00:00",
    driver_id: 2,
    assignment_id: 1,
    updated_at: "2026-07-11 10:00:00",
    admin_unread_count: 2,
  });
  assert.equal(ops.adminUnreadCount, 2);
  assert.equal(ops.hasUnreadInquiry, true);
  assert.equal(ops.primaryActionReason, "CUSTOMER_INQUIRY");
});

test("evaluateOperations hides unread inquiry when count is zero", () => {
  const service = new AdminOperationsService(() => fixedNow());
  const ops = service.evaluateOperations({
    status: "DRIVER_ASSIGNED",
    scheduled_pickup_at: "2026-07-11 12:00:00",
    driver_id: 2,
    assignment_id: 1,
    updated_at: "2026-07-11 10:00:00",
    admin_unread_count: 0,
  });
  assert.equal(ops.hasUnreadInquiry, false);
  assert.equal(ops.actionReasons.includes("CUSTOMER_INQUIRY"), false);
});

test("paid commission is not treated as receipt submitted", () => {
  const service = new AdminOperationsService(() => fixedNow());
  const ops = service.evaluateOperations({
    status: "SETTLEMENT_PENDING",
    scheduled_pickup_at: "2026-07-10 08:00:00",
    driver_id: 3,
    assignment_id: 9,
    commission_status: "PAID",
    commission_receipt_file_id: 44,
    updated_at: "2026-07-10 12:00:00",
  });
  assert.equal(ops.settlementState, "ADMIN_CONFIRMED");
  assert.equal(ops.primaryActionReason, null);
  assert.equal(ops.primaryCta, "VIEW_BOOKING");
});

test("count query uses COUNT DISTINCT booking id", async () => {
  let countSql = null;
  const repo = new BookingRepository({
    async query(sql) {
      countSql = sql;
      return [[{ total: 3 }]];
    },
  });
  const service = new AdminOperationsService(() => fixedNow());
  const filters = service.buildFilters({ view: ADMIN_BOOKING_VIEWS.TODAY }, 1);
  const total = await repo.countAdminBookings(filters);
  assert.equal(total, 3);
  assert.ok(countSql.includes("COUNT(DISTINCT b.id)"));
});

test("getBookingDetail uses actor for unread count", async () => {
  let unreadArgs = null;
  const bookingRepository = {
    async findAdminBookingDetail() {
      return {
        id: 10,
        booking_number: "TX1",
        status: "DRIVER_ASSIGNED",
        scheduled_pickup_at: "2026-07-11 12:00:00",
        driver_id: 2,
        commission_status: "NOT_DUE_YET",
        commission_receipt_file_id: null,
        metadata: null,
        updated_at: "2026-07-11 10:00:00",
        service_type_code: "AIRPORT_PICKUP",
        service_type_name: "Pickup",
      };
    },
    async findChargeItemsByBookingId() {
      return [];
    },
    async findStatusLogsByBookingId() {
      return [];
    },
    async findAssignmentsByBookingId() {
      return [{ id: 1, is_active: 1, driver_id: 2 }];
    },
    async countAdminUnreadForBooking(adminUserId, bookingId) {
      unreadArgs = { adminUserId, bookingId };
      return 2;
    },
  };
  const dispatch = new AdminDispatchService(
    {},
    bookingRepository,
    {},
    {},
    settlementStub,
    null,
    null,
    new DriverCandidateScoringService(),
    null,
    null,
    null,
  );
  const detail = await dispatch.getBookingDetail("TX1", { id: 5, role: "ADMIN" });
  assert.deepEqual(unreadArgs, { adminUserId: 5, bookingId: 10 });
  assert.equal(detail.operations.adminUnreadCount, 2);
  assert.equal(detail.operations.hasUnreadInquiry, true);
});

for (const status of ['PENDING', 'OPEN', 'CONFIRMED']) {
  for (const pickup of ['2026-07-11 09:00:00', '2026-07-11 10:30:00', '2026-07-12 10:00:00', '2026-07-18 10:00:00', '2026-08-10 10:00:00']) {
    test(`unassigned ${status} ${pickup} is actionable regardless of pickup time`, () => {
      const service = new AdminOperationsService(() => fixedNow());
      const row = {status, scheduled_pickup_at: pickup, assignment_id: null, driver_id: null, updated_at: '2026-07-11 10:00:00'};
      const ops = service.evaluateOperations(row);
      assert.equal(ops.needsAction, true);
      assert.equal(ops.primaryCta, 'ASSIGN_DRIVER');
      assert.equal(ops.nextAction.code, 'ASSIGN_DRIVER');
    });
  }
}
test('needs-action unassigned branch has no pickup-time cutoff', () => {
  const repo = new BookingRepository();
  const where = repo.buildNeedsActionWhere({operationsNow: '2026-07-11 10:00:00', operationsUrgentCutoff: '2026-07-11 10:30:00'});
  assert.ok(where.sql.includes(`(${repo.unassignedBookingSql()})`));
  assert.ok(!where.params.includes('2026-07-11 10:30:00'));
  assert.ok(where.sql.includes("b.status IN ('PENDING', 'OPEN', 'CONFIRMED')"));
});
test('fresh distant booking gets an explicit unassigned reason', () => {
  const service = new AdminOperationsService(() => fixedNow());
  const ops = service.evaluateOperations({status:'OPEN',scheduled_pickup_at:'2026-08-10 10:00:00',assignment_id:null,updated_at:'2026-07-11 10:00:00'});
  assert.equal(ops.primaryActionReason,'UNASSIGNED_BOOKING');
  assert.equal(ops.severity,'REVIEW');
});
