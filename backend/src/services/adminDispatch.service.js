const { committed: markDispatchCommitted } = require('./dispatchObservation');
const {scheduleFromRow,storedDeparture}=require('../utils/adminBookingSchedule.util');
const { resolveBookingAirport } = require('../utils/bookingAirport.util');
const { driverInsurance } = require('../utils/driverInsurance.util');
const { buildAdminDriverFinancialSummary } = require('../utils/adminDriverFinancialSummary');
const { randomUUID } = require("node:crypto");
const AppError = require("../utils/AppError");
const HTTP_STATUS = require("../constants/httpStatus");
const ERROR_CODES = require("../constants/errorCodes");
const BOOKING_STATUS = require("../constants/reservationStatus");
const ROLES = require("../constants/roles");
const { EVENTS } = require("../events");
const { parseStoredTags } = require("../constants/reviewTags");
const AdminOperationsService = require("./adminOperations.service");
const {
  ADMIN_BOOKING_VIEWS,
} = require("../constants/adminOperations.constants");
const {
  ADMIN_ASSIGNMENT_RELEASE_MARKER,
  ADMIN_UNASSIGN_ACTIVITY_TYPE,
  ADMIN_RELEASED_REASON_CODE,
} = require("../constants/bookingAssignmentRelease.constants");
const { formatServiceDateTimeIso } = require("../utils/serviceDateTime.util");
const { normalizeMessengerType } = require("../utils/customerMessengerFields");
const { emitDriverAssignmentReleased } = require("../socket/realtime");
const {
  assertBookingDispatchEligible,
} = require("../policies/bookingDispatchEligibility.policy");
const {
  deriveContactDispatch,
  canVerifyContact,
  contactDispatchInputFromBooking,
  isUrgentBooking,
} = require("../policies/adminContactDispatch.policy");
const {
  assertNoPickupTimeConflict,
} = require("../policies/driverBookingConflictPolicy");

const TERMINAL_ASSIGN_STATUSES = new Set([
  BOOKING_STATUS.CANCELLED,
  BOOKING_STATUS.COMPLETED,
  BOOKING_STATUS.NO_SHOW,
]);

const TERMINAL_REASSIGN_STATUSES = new Set([
  BOOKING_STATUS.PICKED_UP,
  BOOKING_STATUS.SETTLEMENT_PENDING,
  BOOKING_STATUS.COMPLETED,
  BOOKING_STATUS.CANCELLED,
  BOOKING_STATUS.NO_SHOW,
]);

const CANDIDATE_ASSIGN_STATUSES = new Set([
  BOOKING_STATUS.PENDING,
  BOOKING_STATUS.OPEN,
  BOOKING_STATUS.CONFIRMED,
]);

const ADMIN_MANUAL_EDIT_STATUSES = new Set([
  BOOKING_STATUS.OPEN,
  BOOKING_STATUS.CONFIRMED,
  BOOKING_STATUS.DRIVER_ASSIGNED,
]);

const ADMIN_COMPLETABLE_TRIP_STATUSES = new Set([
  BOOKING_STATUS.DRIVER_ASSIGNED,
  BOOKING_STATUS.ON_ROUTE,
  BOOKING_STATUS.DRIVER_ARRIVED,
  BOOKING_STATUS.PICKED_UP,
]);

function addDaysToApiDate(value, days) {
  const [year, month, day] = String(value).split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

class AdminDispatchService {
  constructor(
    pool,
    bookingRepository,
    driverRepository,
    bookingStatusService,
    commissionSettlementService,
    outboxRepository,
    outboxProcessor,
    driverCandidateScoringService,
    adminQrReissueService = null,
    reviewRepository = null,
    bookingAssignmentReopenService = null,
    driverCallService = null,
    bookingNoShowPenaltyRepository = null,
    contactConnectionRepository = null,
  ) {
    this.pool = pool;
    this.bookingRepository = bookingRepository;
    this.driverRepository = driverRepository;
    this.bookingStatusService = bookingStatusService;
    this.commissionSettlementService = commissionSettlementService;
    this.outboxRepository = outboxRepository;
    this.outboxProcessor = outboxProcessor;
    this.driverCandidateScoringService = driverCandidateScoringService;
    this.adminQrReissueService = adminQrReissueService;
    this.reviewRepository = reviewRepository;
    this.bookingAssignmentReopenService = bookingAssignmentReopenService;
    this.driverCallService = driverCallService;
    this.bookingNoShowPenaltyRepository = bookingNoShowPenaltyRepository;
    this.contactConnectionRepository = contactConnectionRepository;
    this.adminOperationsService = new AdminOperationsService();
  }

  mapNoShowPenalty(row) {
    if (!row) return null;
    return {
      amount: Number(row.penalty_amount),
      currency: row.currency,
      reason: row.reason,
      createdByAdminId: row.created_by_admin_id,
      createdAt: row.created_at,
    };
  }

  actorFromUser(user) {
    return { id: user.id, role: user.role };
  }

  parsePagination(query) {
    const page = Number(query.page) || 1;
    const limit = Number(query.limit ?? query.page_size) || 20;
    const safeLimit = Math.min(Math.max(limit, 1), 100);
    const offset = (Math.max(page, 1) - 1) * safeLimit;
    return { page: Math.max(page, 1), limit: safeLimit, offset };
  }

  parseFilters(query) {
    const filters = {
      search: query.search?.trim() || null,
      status: query.status || null,
      driverId: query.driverId ? Number(query.driverId) : null,
      assignmentState: query.assignmentState || null,
      serviceDateFrom: null,
      serviceDateTo: null,
    };

    if (query.serviceDateFrom) {
      filters.serviceDateFrom = `${query.serviceDateFrom} 00:00:00`;
    }
    if (query.serviceDateTo) {
      filters.serviceDateTo = `${addDaysToApiDate(query.serviceDateTo, 1)} 00:00:00`;
    }

    return filters;
  }

  formatLuggageSummary(row) {
    const parts = [];
    if (row.carriers_20_inch) parts.push(`20":${row.carriers_20_inch}`);
    if (row.carriers_24_inch_plus)
      parts.push(`24+":${row.carriers_24_inch_plus}`);
    if (row.golf_bags) parts.push(`golf:${row.golf_bags}`);
    if (row.special_items) parts.push(row.special_items);
    return parts.length ? parts.join(", ") : null;
  }

  mapActiveAssignment(row) {
    if (!row.assignment_id) return null;
    const vehicle =
      row.assigned_vehicle_type_code ||
      row.assigned_vehicle_plate ||
      row.assigned_vehicle_model
        ? {
            typeCode: row.assigned_vehicle_type_code ?? null,
            typeName: row.assigned_vehicle_type_name ?? null,
            plateNumber: row.assigned_vehicle_plate ?? null,
            modelName: row.assigned_vehicle_model ?? null,
          }
        : null;
    return {
      assignmentId: row.assignment_id,
      driverId: row.assignment_driver_id,
      driverDisplayName: row.driver_name,
      driverStatus: row.driver_status ?? null,
      vehicle,
      status: row.assignment_status,
      isActive: true,
    };
  }

  mapCompletedAssignment(row) {
    if (row.assignment_id || !['COMPLETED', 'SETTLEMENT_PENDING'].includes(row.status) || !row.completed_assignment_id) return null;
    return {
      assignmentId: row.completed_assignment_id, driverId: row.completed_driver_id,
      driverDisplayName: row.completed_driver_name ?? null,
      status: 'COMPLETED', isActive: false,
      assignedAt: formatServiceDateTimeIso(row.completed_assigned_at),
      completedAt: formatServiceDateTimeIso(row.completed_at),
      vehicle: row.completed_vehicle_plate || row.completed_vehicle_model || row.completed_vehicle_type_code ? {
        plateNumber: row.completed_vehicle_plate ?? null, modelName: row.completed_vehicle_model ?? null,
        typeCode: row.completed_vehicle_type_code ?? null, typeName: row.completed_vehicle_type_name ?? null,
      } : null,
    };
  }

  mapQueueItem(row) {
    const passengerCount =
      (row.adults ?? 0) + (row.children ?? 0) + (row.infants ?? 0);
    const operations = this.adminOperationsService.evaluateOperations(row);
    const metadata = this.parseMetadata(row.metadata) ?? {};
    const locationNames = this.locationNamesFromMetadata(metadata);
    const contactUnverified =
      !String(row.customer_phone ?? "").trim() &&
      (row.contact_status ?? "VERIFIED") !== "VERIFIED";
    const pickupMs = new Date(row.scheduled_pickup_at).getTime();
    const contactUnverifiedUrgent =
      contactUnverified &&
      Number.isFinite(pickupMs) &&
      pickupMs >= Date.now() &&
      pickupMs - Date.now() <= 24 * 60 * 60 * 1000;
    return {
      bookingNumber: row.booking_number,
      status: row.status,
      serviceType: {
        code: row.service_type_code,
        name: row.service_type_name,
      },
      scheduledPickupAt: formatServiceDateTimeIso(row.scheduled_pickup_at),
      adminSchedule: scheduleFromRow(row),
      origin: this.mapRouteEndpoint(
        locationNames,
        "origin",
        row.origin_address,
      ),
      destination: this.mapRouteEndpoint(
        locationNames,
        "destination",
        row.destination_address,
      ),
      customerDisplayName: row.customer_name,
      customerPhone: row.customer_phone,
      contactStatus: row.contact_status ?? "VERIFIED",
      contactChannel: row.contact_channel ?? null,
      contactRequestedAt: row.contact_requested_at ?? null,
      contactUnverified,
      contactUnverifiedUrgent,
      passengerCount,
      luggageSummary: this.formatLuggageSummary(row),
      vehicleType: {
        code: row.vehicle_type_code,
        name: row.vehicle_type_name,
      },
      flightNumber: row.flight_number,
      flightStatus: row.delay_status,
      paymentMethod: metadata.customerPayment?.method ?? row.payment_method,
      paymentCurrency: metadata.customerPayment?.transferCurrency ?? null,
      totalAmount: Number(row.total_amount),
      currency: row.currency,
      ...(row.admin_alias ? { adminAlias: row.admin_alias } : {}),
      activeAssignment: this.mapActiveAssignment(row),
      completedAssignment: this.mapCompletedAssignment(row),
      bookingGroup: row.is_new_booking ? "NEW" : "EXISTING",
      archive: {
        isArchived: Boolean(row.is_archived),
        archivedAt: row.archived_at ?? null,
        archivedBy: row.archived_by ?? null,
        reason: row.archive_reason ?? null,
      },
      createdAt: formatServiceDateTimeIso(row.created_at),
      options: {
        preferFemaleDriver: Boolean(row.prefer_female_driver),
      },
      operations,
      primaryCta: operations.primaryCta,
      reassignment: row.last_driver_release_at
        ? {
            inProgress:
              !row.assignment_id &&
              ["PENDING", "OPEN", "CONFIRMED"].includes(row.status),
            lastReleasedAt: row.last_driver_release_at,
            lastReleasedDriverName: row.last_released_driver_name ?? null,
            lastReleaseReasonCode: row.last_driver_release_reason_code ?? null,
          }
        : null,
    };
  }

  mapDriverEligibility(driver) {
    if (!driver.is_active || driver.status === "SUSPENDED") {
      return "NOT_ELIGIBLE";
    }
    if (driver.status === "OFFLINE" || !driver.is_online) {
      return "INACTIVE";
    }
    return "ACTIVE";
  }

  isDriverAssignable(driver) {
    return (
      driver.is_active === 1 &&
      driver.is_archived !== 1 &&
      driver.status !== "SUSPENDED"
    );
  }

  mapDriverListItem(
    row,
    settlementBlocked = false,
    settlementBlockReason = null,
  ) {
    // Settlement debt blocks self-claim, not explicit administrator assignment.
    const eligibilityState = this.mapDriverEligibility(row);
    return {
      driverId: row.id,
      driverNumber: require('../utils/driverNumber').driverNumber(row.id),
      adminAlias: row.admin_alias || '',
      messengerName: row.messenger_name || '',
      displayName: row.name,
      phone: row.phone,
      insurance: {
        ...driverInsurance(row.earliest_insurance_expiry),
        missingDates: Number(row.missing_insurance_dates ?? 0),
      },
      vehiclePlateNumbers: String(row.search_vehicle_plates ?? '')
        .split('|').filter(Boolean),
      activeState: row.is_active ? "ACTIVE" : "INACTIVE",
      onlineState: row.is_online ? "ONLINE" : "OFFLINE",
      driverStatus: row.status,
      archive: {
        isArchived: Boolean(row.is_archived),
        archivedAt: row.archived_at ?? null,
        reason: row.archive_reason ?? null,
      },
      eligibilityState,
      assignmentEligible: eligibilityState !== "NOT_ELIGIBLE",
      settlementBlockReason: settlementBlockReason ?? null,
      primaryVehicle: row.primary_vehicle_id
        ? {
            vehicleId: row.primary_vehicle_id,
            vehicleTypeCode: row.primary_vehicle_type_code,
            vehicleTypeName: row.primary_vehicle_type_name,
            plateNumber: row.primary_vehicle_plate,
            modelName: row.primary_vehicle_model,
          }
        : null,
      vehicleTypeCodes: String(row.active_vehicle_type_codes ?? "")
        .split(",")
        .map((code) => code.trim())
        .filter(Boolean),
      activeAssignmentCount: Number(row.active_assignment_count ?? 0),
      averageRating:
        row.average_rating != null ? Number(row.average_rating) : null,
      reviewCount: Number(row.review_count ?? 0),
      suspension: row.suspension_action
        ? {
            action: row.suspension_action,
            reason: row.suspension_reason ?? null,
            changedAt: formatServiceDateTimeIso(row.suspension_changed_at),
          }
        : null,
    };
  }

  computeAllowedActions(booking, activeAssignment, contactDispatch = null) {
    const actions = [];
    const status = booking.status;
    const terminalAssign = TERMINAL_ASSIGN_STATUSES.has(status);
    const terminalReassign = TERMINAL_REASSIGN_STATUSES.has(status);

    if (!activeAssignment && !terminalAssign) {
      actions.push("ASSIGN_DRIVER");
    }
    if (activeAssignment && !terminalReassign) {
      actions.push("REASSIGN_DRIVER");
    }
    if (activeAssignment && ADMIN_COMPLETABLE_TRIP_STATUSES.has(status)) {
      actions.push("COMPLETE_TRIP");
    }
    if (canVerifyContact(booking)) {
      actions.push("VERIFY_CONTACT");
    }
    if (contactDispatch?.retryable) {
      actions.push("RETRY_CONTACT_DISPATCH");
    }
    return actions;
  }

  async resolveContactDispatch(row) {
    let hasConnectionRow = false;
    if (this.contactConnectionRepository && row?.id) {
      const connection = await this.contactConnectionRepository.findActiveByBookingId(
        null,
        row.id,
      );
      hasConnectionRow = Boolean(connection);
    }
    return deriveContactDispatch(contactDispatchInputFromBooking(row, { hasConnectionRow }));
  }

  parseMetadata(raw) {
    if (!raw) return null;
    if (typeof raw === "object") return raw;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  normalizeLocationText(value) {
    return typeof value === "string" && value.trim() ? value.trim() : null;
  }

  locationNamesFromMetadata(metadata) {
    const parsed = metadata ?? {};
    const originLocation = parsed.originLocation ?? {};
    const destinationLocation = parsed.destinationLocation ?? {};
    return {
      origin: {
        name: this.normalizeLocationText(originLocation.name),
        nameTh: this.normalizeLocationText(originLocation.nameTh),
      },
      destination: {
        name: this.normalizeLocationText(destinationLocation.name),
        nameTh: this.normalizeLocationText(destinationLocation.nameTh),
      },
    };
  }

  mapRouteEndpoint(locationNames, side, address) {
    const names = locationNames[side];
    return {
      name: names.nameTh ?? names.name ?? null,
      address: address ?? null,
    };
  }

  mapAssignmentVehicle(row) {
    if (!row.vehicle_type_code && !row.vehicle_plate && !row.vehicle_model) {
      return null;
    }
    return {
      typeCode: row.vehicle_type_code ?? null,
      typeName: row.vehicle_type_name ?? null,
      plateNumber: row.vehicle_plate ?? null,
      modelName: row.vehicle_model ?? null,
      color: row.vehicle_color ?? null,
    };
  }

  async listBookings(query, actorUser = null) {
    const adminUserId =
      this.adminOperationsService.resolveAdminUserId(actorUser);
    const filters = this.adminOperationsService.buildFilters(
      query,
      adminUserId,
    );
    if (filters.invalidView) {
      throw new AppError("Invalid booking view", {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        errorCode: ERROR_CODES.VALIDATION_ERROR,
      });
    }

    const pagination = this.parsePagination(query);
    const total = await this.bookingRepository.countAdminBookings(filters);
    const rows = await this.bookingRepository.findAdminBookings(
      filters,
      pagination,
    );

    let items = rows.map((row) => this.mapQueueItem(row));
    if (
      filters.view === ADMIN_BOOKING_VIEWS.NEEDS_ACTION ||
      filters.view === ADMIN_BOOKING_VIEWS.ISSUES
    ) {
      items = this.adminOperationsService.sortQueueItems(items);
    }

    return {
      page: pagination.page,
      pageSize: pagination.limit,
      total,
      view: filters.view,
      items,
    };
  }

  async getBookingsSummary(actorUser = null) {
    const adminUserId =
      this.adminOperationsService.resolveAdminUserId(actorUser);
    const keys = this.adminOperationsService.summaryViewKeys();
    const entries = await Promise.all(
      keys.map(async (key) => {
        const filters = this.adminOperationsService.buildSummaryFilter(
          key,
          adminUserId,
        );
        const count = await this.bookingRepository.countAdminBookings(filters);
        return [key, count];
      }),
    );
    const summary = Object.fromEntries(entries);
    return {
      needsAction: summary.needs_action ?? 0,
      unassigned: summary.unassigned ?? 0,
      today: summary.today ?? 0,
      flightDepartureMissing: summary.flight_departure_missing ?? 0,
      inProgress: summary.in_progress ?? 0,
      settlementPending: summary.settlement ?? 0,
      issues: summary.issues ?? 0,
    };
  }

  async getBookingDetail(bookingNumber, actorUser = null) {
    const adminUserId =
      this.adminOperationsService.resolveAdminUserId(actorUser);
    const row =
      await this.bookingRepository.findAdminBookingDetail(bookingNumber);
    if (!row) {
      throw new AppError("Booking not found", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        errorCode: ERROR_CODES.BOOKING_NOT_FOUND,
      });
    }

    const airportIata = await resolveBookingAirport(row, this.bookingRepository);
    const chargeItems = await this.bookingRepository.findChargeItemsByBookingId(
      row.id,
    );
    const statusHistory =
      await this.bookingRepository.findStatusLogsByBookingId(row.id);
    const departure = storedDeparture(row)?.departure ?? null;
    const assignments = await this.bookingRepository.findAssignmentsByBookingId(
      row.id, { adminLabels: true },
    );
    const activeAssignment = assignments.find((a) => a.is_active === 1) ?? null;
    // Completion history is separate from the live assignment used by all action checks.
    const completedAssignment = !activeAssignment && ['COMPLETED', 'SETTLEMENT_PENDING'].includes(row.status)
      ? assignments.filter(a => a.status === 'COMPLETED' && Number(a.is_active) === 0)
        .sort((a,b) => (new Date(b.completed_at ?? b.unassigned_at ?? b.assigned_at).getTime() - new Date(a.completed_at ?? a.unassigned_at ?? a.assigned_at).getTime()) || b.id-a.id)[0] ?? null
      : null;

    const metadata = this.parseMetadata(row.metadata);
    const locationNames = this.locationNamesFromMetadata(metadata);
    const reviewRow = this.reviewRepository
      ? await this.reviewRepository.findByBookingId(row.id)
      : null;
    const customerReview = reviewRow
      ? {
          reviewId: reviewRow.id,
          rating: reviewRow.rating,
          tags: parseStoredTags(reviewRow.tags_json),
          comment: reviewRow.comment,
          lowRating: Number(reviewRow.rating) <= 2,
          createdAt: reviewRow.created_at,
        }
      : null;

    const noShowPenaltyRow = this.bookingNoShowPenaltyRepository
      ? await this.bookingNoShowPenaltyRepository.findByBookingId(row.id)
      : null;

    const adminUnreadCount = adminUserId
      ? await this.bookingRepository.countAdminUnreadForBooking(
          adminUserId,
          row.id,
        )
      : 0;

    const operations = this.adminOperationsService.evaluateOperations({
      status: row.status,
      scheduled_pickup_at: row.scheduled_pickup_at,
      driver_id: row.driver_id,
      assignment_id: activeAssignment?.id ?? null,
      completed_assignment_id: completedAssignment?.id ?? null,
      commission_status: row.commission_status,
      commission_receipt_file_id: row.commission_receipt_file_id,
      metadata: row.metadata,
      updated_at: row.updated_at,
      review_rating: reviewRow?.rating ?? null,
      admin_unread_count: adminUnreadCount,
    });

    const isAdminManual = row.booking_source === "ADMIN_MANUAL";
    const manualManageable =
      isAdminManual && !TERMINAL_ASSIGN_STATUSES.has(row.status);
    const contactDispatch = await this.resolveContactDispatch(row);

    return {
      bookingNumber: row.booking_number,
      status: row.status,
      customerChangeRequest: metadata?.customerChangeRequest ?? null,
      ...(isAdminManual ? {manualEstimate: metadata?.adminManualPricing ?? null} : {}),
      bookingSource: row.booking_source ?? "CUSTOMER",
      isAdminManualCall: isAdminManual,
      manualCallActions: {
        canEdit: isAdminManual ? manualManageable && ADMIN_MANUAL_EDIT_STATUSES.has(row.status) : ['PENDING', 'OPEN', 'CONFIRMED', 'DRIVER_ASSIGNED'].includes(row.status),
        canCancel: ['CUSTOMER', 'ADMIN_MANUAL'].includes(row.booking_source) && !TERMINAL_REASSIGN_STATUSES.has(row.status),
      },
      archive: {
        isArchived: Boolean(row.is_archived),
        archivedAt: row.archived_at ?? null,
        archivedBy: row.archived_by ?? null,
        reason: row.archive_reason ?? null,
      },
      operations,
      primaryCta: operations.primaryCta,
      isUrgentRequest: isUrgentBooking(row),
      contactDispatch,
      serviceType: {
        code: row.service_type_code,
        name: row.service_type_name,
      },
      scheduledPickupAt: formatServiceDateTimeIso(row.scheduled_pickup_at),
      route: {
        origin: {
          name: locationNames.origin.name,
          nameTh: locationNames.origin.nameTh,
          nameKo: metadata?.originLocation?.nameKo ?? null,
          nameEn: metadata?.originLocation?.nameEn ?? null,
          nameJa: metadata?.originLocation?.nameJa ?? null,
          nameZh: metadata?.originLocation?.nameZh ?? null,
          address: row.origin_address,
          placeId: row.origin_place_id,
          lat: row.origin_lat,
          lng: row.origin_lng,
        },
        destination: {
          name: locationNames.destination.name,
          nameTh: locationNames.destination.nameTh,
          nameKo: metadata?.destinationLocation?.nameKo ?? null,
          nameEn: metadata?.destinationLocation?.nameEn ?? null,
          nameJa: metadata?.destinationLocation?.nameJa ?? null,
          nameZh: metadata?.destinationLocation?.nameZh ?? null,
          address: row.destination_address,
          placeId: row.destination_place_id,
          lat: row.destination_lat,
          lng: row.destination_lng,
        },
      },
      customer: {
        customerUserId: row.customer_user_id ?? null,
        name: row.customer_name,
        email: row.customer_email,
        phone: row.customer_phone,
        countryCode: row.customer_country_code,
        messengerType:
          normalizeMessengerType(metadata?.messengerType) ??
          metadata?.messengerType ??
          null,
        messengerId: metadata?.messengerId ?? null,
        contactUnverified:
          !String(row.customer_phone ?? "").trim() &&
          (row.contact_status ?? "VERIFIED") !== "VERIFIED",
        contactUnverifiedUrgent:
          !String(row.customer_phone ?? "").trim() &&
          (row.contact_status ?? "VERIFIED") !== "VERIFIED" &&
          Number.isFinite(new Date(row.scheduled_pickup_at).getTime()) &&
          new Date(row.scheduled_pickup_at).getTime() >= Date.now() &&
          new Date(row.scheduled_pickup_at).getTime() - Date.now() <=
            24 * 60 * 60 * 1000,
        contactStatus: row.contact_status ?? "VERIFIED",
        contactChannel: row.contact_channel ?? null,
        contactRequestedAt: row.contact_requested_at ?? null,
        contactVerifiedAt: row.contact_verified_at ?? null,
      },
      specialRequests: row.special_requests,
      options: {
        preferFemaleDriver: Boolean(row.prefer_female_driver),
        nameSign: chargeItems.some((item) => item.charge_type === "NAME_SIGN"),
        nameSignText: row.name_sign_text ?? null,
      },
      passengers: {
        adults: row.adults ?? 0,
        children: row.children ?? 0,
        infants: row.infants ?? 0,
      },
      luggage: {
        carriers20Inch: row.carriers_20_inch ?? 0,
        carriers24InchPlus: row.carriers_24_inch_plus ?? 0,
        golfBags: row.golf_bags ?? 0,
        specialItems: row.special_items,
      },
      vehicle: {
        typeCode: row.vehicle_type_code,
        typeName: row.vehicle_type_name,
        count: row.vehicle_count,
      },
      flight: {
        flightNumber: row.flight_number,
        flightDate: departure?.scheduledLocal.slice(0, 10) ?? row.flight_date ?? null,
        departure,
        airportIata,
        scheduledArrivalAt: formatServiceDateTimeIso(
          row.flight_scheduled_arrival_at,
        ),
        estimatedArrivalAt: formatServiceDateTimeIso(
          row.flight_estimated_arrival_at,
        ),
        actualArrivalAt: formatServiceDateTimeIso(
          row.flight_actual_arrival_at,
        ),
        lastSyncedAt: formatServiceDateTimeIso(row.last_synced_at),
        delayStatus: row.delay_status,
        delayMinutes: row.delay_minutes,
        golfCourseId: row.golf_course_id ?? null,
        golfRegion: row.golf_region ?? null,
        driverIncluded: Boolean(row.driver_included),
      },
      pricing: {
        totalAmount: Number(row.total_amount),
        currency: row.currency,
        paymentMethod: metadata?.customerPayment?.method ?? row.payment_method,
        paymentCurrency: metadata?.customerPayment?.transferCurrency ?? null,
        paymentStatus: row.payment_status,
        chargeItems: chargeItems.map((item) => ({
          chargeType: item.charge_type,
          description: item.description,
          quantity: Number(item.quantity),
          unitPrice: Number(item.unit_price),
          amount: Number(item.amount),
        })),
      },
      driverFinancialSummary: buildAdminDriverFinancialSummary(row, chargeItems),
      commissionStatus: row.commission_status,
      adminAlias: activeAssignment?.admin_alias ?? completedAssignment?.admin_alias ?? null,
      activeAssignment: activeAssignment
        ? {
            assignmentId: activeAssignment.id,
            driverId: activeAssignment.driver_id,
            driverDisplayName: activeAssignment.driver_name,
            driverPhone: activeAssignment.driver_phone ?? null,
            driverStatus: activeAssignment.driver_status ?? null,
            vehicle: this.mapAssignmentVehicle(activeAssignment),
            status: activeAssignment.status,
            isActive: true,
            assignedAt: formatServiceDateTimeIso(activeAssignment.assigned_at),
            assignmentReason: activeAssignment.assignment_reason,
          }
        : null,
      completedAssignment: completedAssignment ? {
        assignmentId: completedAssignment.id, driverId: completedAssignment.driver_id,
        driverDisplayName: completedAssignment.driver_name ?? null,
        vehicle: this.mapAssignmentVehicle(completedAssignment), status: 'COMPLETED', isActive: false,
        assignedAt: formatServiceDateTimeIso(completedAssignment.assigned_at),
        completedAt: formatServiceDateTimeIso(completedAssignment.completed_at ?? completedAssignment.unassigned_at),
      } : null,
      assignmentHistory: assignments.map((item) => ({
        assignmentId: item.id,
        driverId: item.driver_id,
        driverDisplayName: item.driver_name,
        driverStatus: item.driver_status ?? null,
        vehicle: this.mapAssignmentVehicle(item),
        status: item.status,
        isActive: item.is_active === 1,
        assignedAt: formatServiceDateTimeIso(item.assigned_at),
        unassignedAt: formatServiceDateTimeIso(item.unassigned_at),
        completedAt: formatServiceDateTimeIso(item.completed_at),
        assignmentReason: item.assignment_reason,
      })),
      statusHistory: statusHistory.map((item) => ({
        fromStatus: item.from_status,
        toStatus: item.to_status,
        changedByRole: item.changed_by_role,
        reason: item.reason,
        memo: item.memo,
        createdAt: formatServiceDateTimeIso(item.created_at),
      })),
      allowedActions: row.is_archived
        ? []
        : this.computeAllowedActions(row, activeAssignment, contactDispatch),
      customerReview,
      noShowPenalty: this.mapNoShowPenalty(noShowPenaltyRow),
      devQrTools: this.adminQrReissueService?.buildDevTools(row) ?? {
        qrReissueEnabled: false,
        disabledReason: "QR reissue service unavailable",
        boarding: {
          reissueAvailable: false,
          consumed: false,
          previouslyIssued: false,
          unavailableReason: null,
        },
        dropoff: {
          reissueAvailable: false,
          consumed: false,
          previouslyIssued: false,
          unavailableReason: null,
        },
      },
      createdAt: formatServiceDateTimeIso(row.created_at),
      updatedAt: formatServiceDateTimeIso(row.updated_at),
    };
  }

  normalizeBookingNumbers(values) {
    return [
      ...new Set(
        (values ?? [])
          .map((value) =>
            String(value ?? "")
              .trim()
              .toUpperCase(),
          )
          .filter((value) => /^TX\d{12}$/.test(value)),
      ),
    ];
  }

  archiveWarningsFor(row) {
    const warnings = [];
    const operatingStatuses = new Set([
      BOOKING_STATUS.DRIVER_ASSIGNED,
      BOOKING_STATUS.ON_ROUTE,
      BOOKING_STATUS.DRIVER_ARRIVED,
      BOOKING_STATUS.PICKED_UP,
      BOOKING_STATUS.SETTLEMENT_PENDING,
      BOOKING_STATUS.COMPLETED,
    ]);
    if (operatingStatuses.has(row.status) || row.has_assignment) {
      warnings.push("HAS_OPERATION_RECORD");
    }
    if (
      row.status === BOOKING_STATUS.COMPLETED ||
      row.commission_status === "PAID"
    ) {
      warnings.push("COMPLETED_OR_SETTLED");
    }
    if (row.has_trip_status_log) {
      warnings.push("HAS_TRIP_STATUS_LOG");
    }
    return warnings;
  }

  async archiveBookings(input, user) {
    const actor = this.actorFromUser(user);
    const bookingNumbers = this.normalizeBookingNumbers(input.bookingNumbers);
    if (!bookingNumbers.length) {
      throw new AppError("Booking numbers are required", {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        errorCode: ERROR_CODES.VALIDATION_ERROR,
      });
    }

    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();
      const rows = await this.bookingRepository.findArchiveCandidatesForUpdate(
        conn,
        bookingNumbers,
      );
      const foundNumbers = new Set(rows.map((row) => row.booking_number));
      const missing = bookingNumbers.filter(
        (number) => !foundNumbers.has(number),
      );
      if (missing.length) {
        throw new AppError("One or more bookings were not found", {
          statusCode: HTTP_STATUS.NOT_FOUND,
          errorCode: ERROR_CODES.BOOKING_NOT_FOUND,
        });
      }

      const ids = rows.map((row) => row.id);
      await this.bookingRepository.archiveBookings(conn, ids, {
        actorUserId: actor.id,
        reason: "TEST_DATA",
      });

      const results = rows.map((row) => ({
        bookingNumber: row.booking_number,
        wasArchived: Boolean(row.is_archived),
        warnings: this.archiveWarningsFor(row),
      }));

      for (const row of rows) {
        await this.bookingRepository.insertActivityLog(conn, row.id, {
          activityType: "BOOKING_ARCHIVED",
          actorUserId: actor.id,
          actorRole: actor.role,
          description: "Booking hidden as test data",
          payload: {
            bookingNumber: row.booking_number,
            reason: "TEST_DATA",
            warnings: this.archiveWarningsFor(row),
          },
        });
      }

      await conn.commit();
      return { archived: results.length, items: results };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  async restoreBookings(input, user) {
    const actor = this.actorFromUser(user);
    const bookingNumbers = this.normalizeBookingNumbers(input.bookingNumbers);
    if (!bookingNumbers.length) {
      throw new AppError("Booking numbers are required", {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        errorCode: ERROR_CODES.VALIDATION_ERROR,
      });
    }

    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();
      const rows = await this.bookingRepository.findArchiveCandidatesForUpdate(
        conn,
        bookingNumbers,
      );
      const foundNumbers = new Set(rows.map((row) => row.booking_number));
      const missing = bookingNumbers.filter(
        (number) => !foundNumbers.has(number),
      );
      if (missing.length) {
        throw new AppError("One or more bookings were not found", {
          statusCode: HTTP_STATUS.NOT_FOUND,
          errorCode: ERROR_CODES.BOOKING_NOT_FOUND,
        });
      }

      const ids = rows.map((row) => row.id);
      await this.bookingRepository.restoreBookings(conn, ids, {
        actorUserId: actor.id,
      });

      for (const row of rows) {
        await this.bookingRepository.insertActivityLog(conn, row.id, {
          activityType: "BOOKING_RESTORED",
          actorUserId: actor.id,
          actorRole: actor.role,
          description: "Archived booking restored",
          payload: {
            bookingNumber: row.booking_number,
            previousReason: row.archive_reason ?? null,
          },
        });
      }

      await conn.commit();
      return {
        restored: rows.length,
        items: rows.map((row) => ({ bookingNumber: row.booking_number })),
      };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  // Read-only admin detail. Do not expose identity documents or bank details.
  async getDriverDetail(driverId) {
    let rows = await this.driverRepository.listForAdminAssignment({ driverId });
    if (!rows.length) rows = await this.driverRepository.listForAdminAssignment({ driverId, archived: true });
    if (!rows.length) throw new AppError("Driver not found", { statusCode: 404, errorCode: ERROR_CODES.NOT_FOUND });
    const row = rows[0];
    const blocked = await this.commissionSettlementService.driverHasBlockingSettlement(row.id);
    const vehicles = await this.driverRepository.listVehiclesByDriverId(row.id);
    return {
      ...this.mapDriverListItem(row, blocked),
      vehicles: vehicles.map(v => ({
        vehicleId: v.id, typeCode: v.vehicle_type_code, modelName: v.model_name,
        plateNumber: v.plate_number, color: v.color, isPrimary: Boolean(v.is_primary),
        isActive: Boolean(v.is_active), approvalStatus: v.approval_status,
        insurance: driverInsurance(v.insurance_expires_on),
      })),
    };
  }

  // Every read is bound to the CURRENT assignment's exact vehicle, never an
  // arbitrary photo from another vehicle or an application document.
  async getCustomerBriefPhotos(bookingNumber, fileId = null) {
    const [rows] = await this.pool.query(`
      SELECT f.id, f.file_path, f.mime_type, f.original_filename
      FROM bookings b
      INNER JOIN booking_driver_assignments a ON a.booking_id = b.id
        AND a.is_active = 1 AND a.deleted_at IS NULL
      INNER JOIN driver_vehicles v ON v.id = a.driver_vehicle_id
        AND v.driver_id = a.driver_id AND v.deleted_at IS NULL
      INNER JOIN files f ON f.id IN (
        SELECT vf.file_id FROM driver_vehicle_files vf
          WHERE vf.driver_vehicle_id = v.id AND vf.category = 'DRIVER_VEHICLE_PHOTO'
        UNION
        SELECT af.file_id FROM driver_application_files af
          INNER JOIN driver_applications da ON da.id = af.driver_application_id
          WHERE da.approved_driver_id = v.driver_id AND da.status = 'APPROVED'
            AND da.deleted_at IS NULL AND da.vehicle_plate_number = v.plate_number
            AND af.category = 'DRIVER_VEHICLE_PHOTO'
            AND NOT EXISTS (SELECT 1 FROM driver_vehicle_files current_files
              WHERE current_files.driver_vehicle_id=v.id AND current_files.category=af.category)
      ) AND f.deleted_at IS NULL
        AND f.mime_type IN ('image/jpeg','image/png','image/webp')
      WHERE b.booking_number = ? AND b.deleted_at IS NULL
        AND (? IS NULL OR f.id = ?)
      ORDER BY f.id
    `, [bookingNumber, fileId, fileId]);
    if (fileId !== null) {
      if (!rows.length) throw new AppError("Photo not found", { statusCode: 404, errorCode: ERROR_CODES.NOT_FOUND });
      return rows[0];
    }
    return rows.map(f => ({ fileId: f.id, mimeType: f.mime_type,
      url: `/api/v1/admin/bookings/${encodeURIComponent(bookingNumber)}/customer-brief/photos/${f.id}` }));
  }

  async listDrivers(query = {}) {
    const rows = await this.driverRepository.listForAdminAssignment({
      archived: query.archived === true || query.archived === "true",
    });
    let targetPickupAt = null;
    let excludeBookingId = null;
    const bookingNumber = String(query.bookingNumber ?? "").trim();
    if (bookingNumber) {
      const pickupContext =
        await this.bookingRepository.findBookingPickupContextByNumber(
          bookingNumber,
        );
      targetPickupAt = pickupContext?.scheduled_pickup_at ?? null;
      excludeBookingId = pickupContext?.id ?? null;
    }

    const items = [];
    for (const row of rows) {
      const blocked =
        await this.commissionSettlementService.driverHasBlockingSettlement(
          row.id,
        );
      const blockReason = blocked
        ? "Outstanding overdue or unresolved commission settlement"
        : null;
      const item = this.mapDriverListItem(row, blocked, blockReason);

      if (
        targetPickupAt &&
        item.assignmentEligible &&
        Number(row.active_assignment_count ?? 0) > 0
      ) {
        const conn = await this.pool.getConnection();
        try {
          const conflictRows =
            await this.driverRepository.findActiveAssignmentPickupsForConflict(
              conn,
              row.id,
              excludeBookingId,
            );
          try {
            assertNoPickupTimeConflict(conflictRows, targetPickupAt, {
              excludeBookingId,
            });
          } catch (err) {
            if (err?.errorCode === ERROR_CODES.DRIVER_BOOKING_TIME_CONFLICT) {
              item.assignmentEligible = false;
              item.pickupTimeConflict = true;
            } else {
              throw err;
            }
          }
        } finally {
          conn.release();
        }
      }

      items.push(item);
    }
    return items;
  }

  normalizeDriverIds(values) {
    return [
      ...new Set(
        (values ?? [])
          .map((value) => Number(value))
          .filter((value) => Number.isInteger(value) && value > 0),
      ),
    ];
  }

  driverArchiveWarnings(row) {
    const warnings = [];
    if (Number(row.active_assignment_count ?? 0) > 0) {
      warnings.push("ACTIVE_ASSIGNMENT");
    }
    if (row.is_online) {
      warnings.push("WILL_FORCE_OFFLINE");
    }
    if (Number(row.completed_trip_count ?? 0) > 0) {
      warnings.push("HAS_COMPLETED_TRIPS");
    }
    if (Number(row.settlement_count ?? 0) > 0) {
      warnings.push("HAS_SETTLEMENTS");
    }
    if (Number(row.review_count ?? 0) > 0) {
      warnings.push("HAS_REVIEWS");
    }
    return warnings;
  }

  async archiveDrivers(input, user) {
    const driverIds = this.normalizeDriverIds(input.driverIds);
    if (!driverIds.length) {
      throw new AppError("Driver ids are required", {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        errorCode: ERROR_CODES.VALIDATION_ERROR,
      });
    }
    const actor = this.actorFromUser(user);
    const conn = await this.pool.getConnection();
    let rows = [];
    try {
      await conn.beginTransaction();
      rows = await this.driverRepository.findArchiveCandidatesForUpdate(
        conn,
        driverIds,
      );
      const found = new Set(rows.map((row) => Number(row.id)));
      const missing = driverIds.filter((id) => !found.has(id));
      if (missing.length) {
        throw new AppError("One or more drivers were not found", {
          statusCode: HTTP_STATUS.NOT_FOUND,
          errorCode: ERROR_CODES.DRIVER_NOT_FOUND,
        });
      }
      const blockedRows = rows.filter(
        (row) => Number(row.active_assignment_count ?? 0) > 0,
      );
      const archivableRows = rows.filter(
        (row) => Number(row.active_assignment_count ?? 0) <= 0,
      );
      if (!archivableRows.length) {
        throw new AppError(
          "No drivers can be archived because active jobs exist",
          {
            statusCode: HTTP_STATUS.CONFLICT,
            errorCode: ERROR_CODES.DRIVER_NOT_ELIGIBLE,
          },
        );
      }
      const archivableIds = archivableRows.map((row) => Number(row.id));
      await this.driverRepository.archiveDrivers(conn, archivableIds, {
        actorUserId: actor.id,
        reason: "TEST_DATA",
      });
      await Promise.all(
        archivableRows.map((row) =>
          this.driverRepository.insertAuditLog(conn, {
            userId: actor.id,
            action: "driver.archived",
            driverId: Number(row.id),
            payload: {
              reason: "TEST_DATA",
              driverId: Number(row.id),
              userId: row.user_id ? Number(row.user_id) : null,
              displayName: row.name,
              warnings: this.driverArchiveWarnings(row),
            },
          }),
        ),
      );
      await conn.commit();
      return {
        archived: archivableRows.length,
        blocked: blockedRows.map((row) => ({
          driverId: Number(row.id),
          displayName: row.name,
          reason: "ACTIVE_ASSIGNMENT",
        })),
        items: archivableRows.map((row) => ({
          driverId: Number(row.id),
          displayName: row.name,
          warnings: this.driverArchiveWarnings(row),
        })),
      };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  async restoreDriver(driverId, user) {
    const actor = this.actorFromUser(user);
    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();
      const rows = await this.driverRepository.findArchiveCandidatesForUpdate(
        conn,
        [Number(driverId)],
      );
      if (!rows[0]) {
        throw new AppError("Driver not found", {
          statusCode: HTTP_STATUS.NOT_FOUND,
          errorCode: ERROR_CODES.DRIVER_NOT_FOUND,
        });
      }
      await this.driverRepository.restoreDriver(conn, Number(driverId), {
        actorUserId: actor.id,
      });
      await this.driverRepository.insertAuditLog(conn, {
        userId: actor.id,
        action: "driver.restored",
        driverId: Number(driverId),
        payload: {
          driverId: Number(driverId),
          userId: rows[0].user_id ? Number(rows[0].user_id) : null,
          displayName: rows[0].name,
          previousReason: rows[0].archive_reason ?? null,
        },
      });
      await conn.commit();
      return { driverId: Number(driverId), restored: true };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  async getDriverDeletionPreview(driverId) {
    const conn = await this.pool.getConnection();
    try {
      const rows = await this.driverRepository.findArchiveCandidatesForUpdate(
        conn,
        [Number(driverId)],
      );
      const row = rows[0];
      if (!row) {
        throw new AppError("Driver not found", {
          statusCode: HTTP_STATUS.NOT_FOUND,
          errorCode: ERROR_CODES.DRIVER_NOT_FOUND,
        });
      }
      const dependencies = {
        bookings: Number(row.assignment_count ?? 0),
        completedTrips: Number(row.completed_trip_count ?? 0),
        settlements: Number(row.settlement_count ?? 0),
        reviews: Number(row.review_count ?? 0),
        vehicles: Number(row.vehicle_count ?? 0),
        documents: 0,
      };
      const canDelete =
        !row.is_online &&
        Object.values(dependencies).every((value) => Number(value) === 0);
      return {
        canDelete,
        dependencies,
        recommendedAction: canDelete ? "DELETE" : "ARCHIVE",
      };
    } finally {
      conn.release();
    }
  }

  async ensureDriverEligible(conn, driverId) {
    const driver = await this.driverRepository.findByIdForUpdate(
      conn,
      driverId,
    );
    if (!driver) {
      throw new AppError("Driver not found", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        errorCode: ERROR_CODES.DRIVER_NOT_FOUND,
      });
    }
    if (!this.isDriverAssignable(driver)) {
      throw new AppError("Driver is not eligible for assignment", {
        statusCode: HTTP_STATUS.CONFLICT,
        errorCode: ERROR_CODES.DRIVER_NOT_ELIGIBLE,
      });
    }
    // Keep operational checks; only the administrator may assign despite debt.
    return driver;
  }

  async assertDriverPickupTimeAvailable(
    conn,
    driverId,
    scheduledPickupAt,
    { excludeBookingId = null } = {},
  ) {
    const conflictRows =
      await this.driverRepository.findActiveAssignmentPickupsForConflict(
        conn,
        driverId,
        excludeBookingId,
      );
    assertNoPickupTimeConflict(conflictRows, scheduledPickupAt, {
      excludeBookingId,
    });
  }

  assertBookingSupportsCandidateRecommendation(booking, activeAssignment) {
    if (activeAssignment) {
      throw new AppError("Booking already has an active driver assignment", {
        statusCode: HTTP_STATUS.CONFLICT,
        errorCode: ERROR_CODES.ALREADY_ASSIGNED,
      });
    }
    if (!CANDIDATE_ASSIGN_STATUSES.has(booking.status)) {
      throw new AppError("Booking is not eligible for driver recommendation", {
        statusCode: HTTP_STATUS.CONFLICT,
        errorCode: ERROR_CODES.INVALID_STATUS_TRANSITION,
      });
    }
    if (TERMINAL_ASSIGN_STATUSES.has(booking.status)) {
      throw new AppError("Booking cannot be assigned in the current status", {
        statusCode: HTTP_STATUS.CONFLICT,
        errorCode: ERROR_CODES.INVALID_STATUS_TRANSITION,
      });
    }
    assertBookingDispatchEligible(booking);
  }

  async buildDriverCandidatePreview(booking) {
    const drivers = await this.driverRepository.listForCandidateEvaluation(
      booking.scheduled_pickup_at,
    );
    const candidates = [];
    const excluded = [];

    for (const driver of drivers) {
      const settlementBlocked =
        await this.commissionSettlementService.driverHasBlockingSettlement(
          driver.id,
        );
      const candidate = this.driverCandidateScoringService.buildCandidate(
        driver,
        booking,
        { settlementBlocked },
      );
      if (candidate.eligible) {
        candidates.push({
          driverId: candidate.driverId,
          displayName: candidate.displayName,
          vehicleTypeCode: candidate.vehicleTypeCode,
          online: candidate.online,
          activeJobCount: candidate.activeJobCount,
          distanceKm: candidate.distanceKm,
          locationFresh: candidate.locationFresh,
          score: candidate.score,
          reasons: candidate.reasons,
          eligible: true,
          lastAssignedAt: candidate.lastAssignedAt,
        });
      } else {
        excluded.push({
          driverId: candidate.driverId,
          displayName: candidate.displayName,
          reasons: candidate.exclusionReasons,
        });
      }
    }

    candidates.sort((a, b) =>
      this.driverCandidateScoringService.compareCandidates(a, b),
    );

    return {
      candidates,
      excluded,
      recommendedDriverId: candidates[0]?.driverId ?? null,
    };
  }

  async getDriverCandidates(bookingNumber) {
    const booking =
      await this.bookingRepository.findBookingForDriverCandidates(
        bookingNumber,
      );
    if (!booking) {
      throw new AppError("Booking not found", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        errorCode: ERROR_CODES.BOOKING_NOT_FOUND,
      });
    }

    const assignments = await this.bookingRepository.findAssignmentsByBookingId(
      booking.id,
    );
    const activeAssignment =
      assignments.find((row) => row.is_active === 1) ?? null;
    this.assertBookingSupportsCandidateRecommendation(
      booking,
      activeAssignment,
    );

    const preview = await this.buildDriverCandidatePreview(booking);

    return {
      bookingId: booking.id,
      bookingNumber: booking.booking_number,
      vehicleTypeCode: booking.vehicle_type_code,
      assignmentVersion: activeAssignment?.id ?? 0,
      recommendedDriverId: preview.recommendedDriverId,
      candidates: preview.candidates,
      excluded: preview.excluded,
    };
  }

  async assertAutoAssignCandidate(
    bookingNumber,
    driverId,
    expectedAssignmentVersion,
  ) {
    const preview = await this.getDriverCandidates(bookingNumber);
    if (
      expectedAssignmentVersion !== undefined &&
      Number(expectedAssignmentVersion) !== Number(preview.assignmentVersion)
    ) {
      throw new AppError("Assignment conflict", {
        statusCode: HTTP_STATUS.CONFLICT,
        errorCode: ERROR_CODES.ASSIGNMENT_CONFLICT,
      });
    }

    const candidate = preview.candidates.find(
      (row) => Number(row.driverId) === Number(driverId),
    );
    if (!candidate) {
      throw new AppError("Driver is not eligible for auto assignment", {
        statusCode: HTTP_STATUS.CONFLICT,
        errorCode: ERROR_CODES.DRIVER_NOT_ELIGIBLE,
      });
    }
    return candidate;
  }

  async autoAssignDriver(bookingNumber, input, user) {
    let driverId = input.driverId;
    if (input.useTopCandidate) {
      const preview = await this.getDriverCandidates(bookingNumber);
      const top = preview.candidates[0];
      if (!top) {
        throw new AppError(
          "No eligible drivers available for auto assignment",
          {
            statusCode: HTTP_STATUS.CONFLICT,
            errorCode: ERROR_CODES.DRIVER_NOT_ELIGIBLE,
          },
        );
      }
      driverId = top.driverId;
    }

    if (!driverId) {
      throw new AppError("driverId or useTopCandidate is required", {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        errorCode: ERROR_CODES.VALIDATION_ERROR,
      });
    }

    await this.assertAutoAssignCandidate(
      bookingNumber,
      driverId,
      input.expectedAssignmentVersion,
    );

    return this.assignDriver(
      bookingNumber,
      {
        driverId,
        assignmentReason: input.assignmentReason ?? "AUTO_ASSIGN",
      },
      user,
    );
  }

  async transitionToDriverAssigned(conn, bookingNumber, actor, initialStatus) {
    const transitions = [];
    if (initialStatus === BOOKING_STATUS.PENDING) {
      transitions.push(BOOKING_STATUS.CONFIRMED);
    }
    if (
      initialStatus === BOOKING_STATUS.PENDING ||
      initialStatus === BOOKING_STATUS.OPEN ||
      initialStatus === BOOKING_STATUS.CONFIRMED
    ) {
      transitions.push(BOOKING_STATUS.DRIVER_ASSIGNED);
    }

    const outboxIds = [];
    for (const status of transitions) {
      const result = await this.bookingStatusService.transitionInTransaction(
        conn,
        bookingNumber,
        { status },
        actor,
        { skipAccessCheck: true },
      );
      if (result.outboxId) {
        outboxIds.push(result.outboxId);
      }
    }
    return outboxIds;
  }

  async completeActiveTrip(bookingNumber, user) {
    const actor = this.actorFromUser(user);
    return this.bookingStatusService.transition(
      bookingNumber,
      {
        status: BOOKING_STATUS.SETTLEMENT_PENDING,
        reason: "ADMIN_COMPLETE_TRIP",
      },
      actor,
      {
        allowAdminCompleteActiveTrip: true,
        requireActiveAssignment: true,
      },
    );
  }

  async assignDriver(bookingNumber, input, user) {
    const actor = this.actorFromUser(user);
    const conn = await this.pool.getConnection();
    const pendingOutboxIds = [];

    try {
      await conn.beginTransaction();

      const booking = await this.bookingRepository.findByBookingNumberForUpdate(
        conn,
        bookingNumber,
      );
      if (!booking) {
        throw new AppError("Booking not found", {
          statusCode: HTTP_STATUS.NOT_FOUND,
          errorCode: ERROR_CODES.BOOKING_NOT_FOUND,
        });
      }

      assertBookingDispatchEligible(booking);

      if (TERMINAL_ASSIGN_STATUSES.has(booking.status)) {
        throw new AppError("Booking cannot be assigned in the current status", {
          statusCode: HTTP_STATUS.CONFLICT,
          errorCode: ERROR_CODES.INVALID_STATUS_TRANSITION,
        });
      }

      const active = await this.bookingRepository.findActiveAssignmentForUpdate(
        conn,
        booking.id,
      );
      if (active) {
        throw new AppError("Booking already has an active driver assignment", {
          statusCode: HTTP_STATUS.CONFLICT,
          errorCode: ERROR_CODES.ALREADY_ASSIGNED,
        });
      }

      const driver = await this.ensureDriverEligible(conn, input.driverId);
      await this.assertDriverPickupTimeAvailable(
        conn,
        driver.id,
        booking.scheduled_pickup_at,
      );
      let driverVehicleId = input.driverVehicleId ?? null;
      if (!driverVehicleId) {
        const primaryVehicle = await this.driverRepository.findPrimaryVehicle(
          conn,
          driver.id,
        );
        driverVehicleId = primaryVehicle?.id ?? null;
      }

      const assignmentId = await this.bookingRepository.insertDriverAssignment(
        conn,
        {
          bookingId: booking.id,
          driverId: driver.id,
          driverVehicleId,
          assignedByUserId: actor.id,
          assignmentReason: input.assignmentReason ?? input.reason ?? null,
        },
      );

      const statusOutboxIds = await this.transitionToDriverAssigned(
        conn,
        bookingNumber,
        actor,
        booking.status,
      );
      pendingOutboxIds.push(...statusOutboxIds);

      await this.bookingRepository.insertActivityLog(conn, booking.id, {
        activityType: "DRIVER_ASSIGNED",
        actorUserId: actor.id,
        actorRole: actor.role,
        description: `Driver ${driver.name} assigned by admin`,
        payload: {
          bookingNumber,
          driverId: driver.id,
          assignmentId,
        },
      });

      await conn.commit();
      markDispatchCommitted();

      if (this.outboxProcessor && pendingOutboxIds.length) {
        await this.outboxProcessor.dispatchOutboxIds(pendingOutboxIds);
      }

      return {
        assignmentId,
        isActive: true,
        driver: {
          driverId: driver.id,
          displayName: driver.name,
          phone: driver.phone,
        },
        bookingStatus: BOOKING_STATUS.DRIVER_ASSIGNED,
      };
    } catch (err) {
      await conn.rollback();
      if (err.code === "ER_DUP_ENTRY") {
        throw new AppError("Assignment conflict", {
          statusCode: HTTP_STATUS.CONFLICT,
          errorCode: ERROR_CODES.ASSIGNMENT_CONFLICT,
        });
      }
      throw err;
    } finally {
      conn.release();
    }
  }

  async reassignDriver(bookingNumber, input, user) {
    const actor = this.actorFromUser(user);
    const conn = await this.pool.getConnection();
    let outboxId = null;
    let response;

    try {
      await conn.beginTransaction();

      const booking = await this.bookingRepository.findByBookingNumberForUpdate(
        conn,
        bookingNumber,
      );
      if (!booking) {
        throw new AppError("Booking not found", {
          statusCode: HTTP_STATUS.NOT_FOUND,
          errorCode: ERROR_CODES.BOOKING_NOT_FOUND,
        });
      }

      if (TERMINAL_REASSIGN_STATUSES.has(booking.status)) {
        throw new AppError(
          "Booking cannot be reassigned in the current status",
          {
            statusCode: HTTP_STATUS.CONFLICT,
            errorCode: ERROR_CODES.INVALID_STATUS_TRANSITION,
          },
        );
      }

      const active = await this.bookingRepository.findActiveAssignmentForUpdate(
        conn,
        booking.id,
      );
      if (!active) {
        throw new AppError("Booking has no active driver assignment", {
          statusCode: HTTP_STATUS.CONFLICT,
          errorCode: ERROR_CODES.NO_ACTIVE_ASSIGNMENT,
        });
      }

      if (Number(active.driver_id) === Number(input.driverId)) {
        throw new AppError("New driver must differ from the current driver", {
          statusCode: HTTP_STATUS.CONFLICT,
          errorCode: ERROR_CODES.VALIDATION_ERROR,
        });
      }

      const driver = await this.ensureDriverEligible(conn, input.driverId);
      await this.assertDriverPickupTimeAvailable(
        conn,
        driver.id,
        booking.scheduled_pickup_at,
        { excludeBookingId: booking.id },
      );
      let driverVehicleId = input.driverVehicleId ?? null;
      if (!driverVehicleId) {
        const primaryVehicle = await this.driverRepository.findPrimaryVehicle(
          conn,
          driver.id,
        );
        driverVehicleId = primaryVehicle?.id ?? null;
      }

      const deactivated = await this.bookingRepository.deactivateAssignment(
        conn,
        active.id,
        input.reason ?? null,
      );
      if (!deactivated) {
        throw new AppError("Assignment conflict", {
          statusCode: HTTP_STATUS.CONFLICT,
          errorCode: ERROR_CODES.ASSIGNMENT_CONFLICT,
        });
      }

      const assignmentId = await this.bookingRepository.insertDriverAssignment(
        conn,
        {
          bookingId: booking.id,
          driverId: driver.id,
          driverVehicleId,
          assignedByUserId: actor.id,
          assignmentReason: input.reason ?? input.assignmentReason ?? null,
        },
      );

      await this.bookingRepository.insertActivityLog(conn, booking.id, {
        activityType: "DRIVER_REASSIGNED",
        actorUserId: actor.id,
        actorRole: actor.role,
        description: `Driver reassigned to ${driver.name}`,
        payload: {
          bookingNumber,
          previousDriverId: active.driver_id,
          newDriverId: driver.id,
          reason: input.reason ?? null,
          assignmentId,
        },
      });

      if (this.outboxRepository) {
        outboxId = await this.outboxRepository.insertNotificationEvent(conn, {
          aggregateId: booking.id,
          eventType: EVENTS.DRIVER_REASSIGNED,
          payload: {
            eventId: randomUUID(),
            eventName: EVENTS.DRIVER_REASSIGNED,
            bookingId: booking.id,
            bookingNumber,
            previousDriverId: active.driver_id,
            newDriverId: driver.id,
            assignmentId,
            actorUserId: actor.id,
            actorRole: actor.role,
            reason: input.reason ?? null,
            occurredAt: new Date().toISOString(),
          },
        });
      }

      await conn.commit();
      markDispatchCommitted();

      response = {
        assignmentId,
        isActive: true,
        driver: {
          driverId: driver.id,
          displayName: driver.name,
          phone: driver.phone,
        },
        bookingStatus: booking.status,
      };
    } catch (err) {
      await conn.rollback();
      if (err.code === "ER_DUP_ENTRY") {
        throw new AppError("Assignment conflict", {
          statusCode: HTTP_STATUS.CONFLICT,
          errorCode: ERROR_CODES.ASSIGNMENT_CONFLICT,
        });
      }
      throw err;
    } finally {
      conn.release();
    }

    if (outboxId && this.outboxProcessor) {
      await this.outboxProcessor.dispatchOutboxIds([outboxId]);
    }

    return response;
  }

  assertBookingAssignmentReopenService() {
    if (!this.bookingAssignmentReopenService || !this.driverCallService) {
      throw new AppError("Assignment reopen service is unavailable", {
        statusCode: HTTP_STATUS.CONFLICT,
        errorCode: ERROR_CODES.INTERNAL_SERVER_ERROR,
      });
    }
  }

  async unassignDriver(bookingNumber, input, user) {
    const actor = this.actorFromUser(user);
    this.assertBookingAssignmentReopenService();

    const conn = await this.pool.getConnection();
    let reopenEffects = null;
    let releasedDriverUserId = null;
    let previousDriverId = null;
    let response;

    try {
      await conn.beginTransaction();

      const booking = await this.bookingRepository.findByBookingNumberForUpdate(
        conn,
        bookingNumber,
      );
      if (!booking) {
        throw new AppError("Booking not found", {
          statusCode: HTTP_STATUS.NOT_FOUND,
          errorCode: ERROR_CODES.BOOKING_NOT_FOUND,
        });
      }

      if (booking.status !== BOOKING_STATUS.DRIVER_ASSIGNED) {
        throw new AppError(
          "Booking must be in DRIVER_ASSIGNED status to unassign the driver",
          {
            statusCode: HTTP_STATUS.CONFLICT,
            errorCode: ERROR_CODES.INVALID_STATUS_FOR_UNASSIGN,
          },
        );
      }

      const active = await this.bookingRepository.findActiveAssignmentForUpdate(
        conn,
        booking.id,
      );
      if (!active) {
        throw new AppError("Booking has no active driver assignment", {
          statusCode: HTTP_STATUS.CONFLICT,
          errorCode: ERROR_CODES.NO_ACTIVE_ASSIGNMENT,
        });
      }

      previousDriverId = active.driver_id;
      const previousDriver = await this.driverRepository.findById(active.driver_id);
      releasedDriverUserId = previousDriver?.user_id ?? booking.driver_user_id ?? null;

      reopenEffects = await this.bookingAssignmentReopenService.reopenAssignedBookingInTransaction(
        conn,
        {
          booking,
          bookingNumber,
          activeAssignment: active,
          actorUserId: actor.id,
          actorRole: actor.role,
          assignmentReleaseMarker: ADMIN_ASSIGNMENT_RELEASE_MARKER,
          assignmentSocketReasonCode: ADMIN_RELEASED_REASON_CODE,
          statusLogMemo: input.reason,
          activityType: ADMIN_UNASSIGN_ACTIVITY_TYPE,
          activityDescription: "Admin unassigned driver and reopened booking for dispatch",
          activityPayload: {
            bookingNumber,
            driverId: active.driver_id,
            assignmentId: active.id,
            reason: input.reason,
            eventName: "BOOKING_REOPENED_FOR_DISPATCH",
          },
          reassignmentPriority: "NORMAL",
          releasedByDriver: false,
          releasedDriverUserId,
          mapOpenCall: (row) => this.driverCallService.mapOpenCall(row),
        },
      );

      await conn.commit();
      response = {
        bookingNumber,
        status: BOOKING_STATUS.OPEN,
        bookingStatus: BOOKING_STATUS.OPEN,
        unassigned: true,
        previousDriverId,
        reason: input.reason,
        message: "Driver unassigned and booking reopened for dispatch.",
      };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }

    if (reopenEffects) {
      await this.bookingAssignmentReopenService.emitReopenEvents({
        ...reopenEffects,
        releasedDriverUserId,
      });
    }

    return response;
  }

  async processNoShow(bookingNumber, input, user) {
    const actor = this.actorFromUser(user);
    if (!this.bookingNoShowPenaltyRepository) {
      throw new AppError("No-show penalty repository unavailable", {
        statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
        errorCode: ERROR_CODES.INTERNAL_SERVER_ERROR,
      });
    }

    const conn = await this.pool.getConnection();
    let transition;
    let penaltyRow = null;
    let releasedDriverUserId = null;
    const releasedAt = new Date().toISOString();

    try {
      await conn.beginTransaction();

      const booking = await this.bookingRepository.findByBookingNumberForUpdate(
        conn,
        bookingNumber,
      );
      if (!booking) {
        throw new AppError("Booking not found", {
          statusCode: HTTP_STATUS.NOT_FOUND,
          errorCode: ERROR_CODES.BOOKING_NOT_FOUND,
        });
      }

      const existingPenalty =
        await this.bookingNoShowPenaltyRepository.findByBookingId(
          booking.id,
          conn,
        );
      if (existingPenalty || booking.status === BOOKING_STATUS.NO_SHOW) {
        throw new AppError("Booking no-show has already been processed", {
          statusCode: HTTP_STATUS.CONFLICT,
          errorCode: ERROR_CODES.BOOKING_NO_SHOW_ALREADY_PROCESSED,
        });
      }

      releasedDriverUserId = booking.driver_user_id ?? null;
      const statusReason =
        input.reason.length > 100 ? input.reason.slice(0, 100) : input.reason;
      const statusMemo =
        input.memo ??
        (input.reason.length > 100 ? input.reason.slice(0, 500) : null);

      transition = await this.bookingStatusService.transitionInTransaction(
        conn,
        bookingNumber,
        {
          status: BOOKING_STATUS.NO_SHOW,
          reason: statusReason,
          memo: statusMemo,
        },
        actor,
        { skipAccessCheck: true, recordPenalty: true },
      );

      await this.bookingRepository.clearAssignmentOnCancel(
        conn,
        booking.id,
        actor.id,
        "ADMIN_NO_SHOW",
      );

      penaltyRow = await this.bookingNoShowPenaltyRepository.insert(conn, {
        bookingId: booking.id,
        penaltyAmount: input.penaltyAmount,
        currency: "THB",
        reason: input.reason,
        createdByAdminId: actor.id,
      });

      await conn.commit();
    } catch (err) {
      await conn.rollback();
      if (err?.code === "ER_DUP_ENTRY") {
        throw new AppError("Booking no-show has already been processed", {
          statusCode: HTTP_STATUS.CONFLICT,
          errorCode: ERROR_CODES.BOOKING_NO_SHOW_ALREADY_PROCESSED,
        });
      }
      throw err;
    } finally {
      conn.release();
    }

    await this.bookingStatusService.dispatchOutboxAfterCommit(
      transition.outboxId,
    );
    if (releasedDriverUserId) {
      emitDriverAssignmentReleased(releasedDriverUserId, {
        bookingNumber,
        reason: "ADMIN_NO_SHOW",
        reasonCode: "ADMIN_NO_SHOW",
        bookingStatus: BOOKING_STATUS.NO_SHOW,
        releasedAt,
      });
    }

    return {
      bookingNumber,
      status: BOOKING_STATUS.NO_SHOW,
      noShowPenalty: this.mapNoShowPenalty(penaltyRow),
    };
  }

  async cancelManualBooking(bookingNumber, input, user, source = "ADMIN_MANUAL") {
    const actor = this.actorFromUser(user);
    const conn = await this.pool.getConnection();
    let transition;

    try {
      await conn.beginTransaction();
      const booking = await this.bookingRepository.findByBookingNumberForUpdate(
        conn,
        bookingNumber,
      );
      if (!booking) {
        throw new AppError("Booking not found", {
          statusCode: HTTP_STATUS.NOT_FOUND,
          errorCode: ERROR_CODES.BOOKING_NOT_FOUND,
        });
      }
      if (booking.booking_source !== source) {
        throw new AppError("Booking source or status changed", {
          statusCode: HTTP_STATUS.CONFLICT,
          errorCode: ERROR_CODES.VALIDATION_ERROR,
        });
      }
      if (TERMINAL_REASSIGN_STATUSES.has(booking.status)) {
        throw new AppError("Booking cannot be cancelled in the current status", {
          statusCode: HTTP_STATUS.CONFLICT,
          errorCode: ERROR_CODES.INVALID_STATUS_TRANSITION,
        });
      }

      transition = await this.bookingStatusService.transitionInTransaction(
        conn,
        bookingNumber,
        {
          status: BOOKING_STATUS.CANCELLED,
          reason: input.reason?.trim() || "ADMIN_MANUAL_CANCELLED",
          memo: input.memo?.trim() || null,
        },
        actor,
        { skipAccessCheck: true, asyncCancellation: true },
      );
      if (!transition.outboxId) {
        throw new Error("Cancellation event was not saved");
      }
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }

    this.bookingStatusService.scheduleCancellationDispatch(
      transition.outboxId,
    );
    if (transition.releasedDriverUserId) {
      emitDriverAssignmentReleased(transition.releasedDriverUserId, {
        bookingNumber,
        reason: transition.releaseReasonCode || "ADMIN_CANCELLED",
        reasonCode: transition.releaseReasonCode || "ADMIN_CANCELLED",
        bookingStatus: BOOKING_STATUS.CANCELLED,
        releasedAt: transition.releasedAt || new Date().toISOString(),
      });
    }

    return transition.result;
  }
}

module.exports = AdminDispatchService;
