/**
 * helpers/container.js — Simple Dependency Injection container
 */
const UserRepository = require("../repositories/user.repository");
const SocialAccountRepository = require("../repositories/socialAccount.repository");
const VehicleRepository = require("../repositories/vehicle.repository");
const VehicleService = require("../services/vehicle.service");
const LocationRepository = require("../repositories/location.repository");
const ServiceTypeRepository = require("../repositories/serviceType.repository");
const RouteRepository = require("../repositories/route.repository");
const VehiclePriceRepository = require("../repositories/vehiclePrice.repository");
const ChargePolicyRepository = require("../repositories/chargePolicy.repository");
const RevokedRefreshTokenStore = require("../services/revokedRefreshToken.store");
const TokenService = require("../services/token.service");
const AuthService = require("../services/auth.service");
const DriverPasswordResetRepository = require("../repositories/driverPasswordReset.repository");
const DriverPasswordResetService = require("../services/driverPasswordReset.service");
const DriverPasswordResetEmailService = require("../services/driverPasswordResetEmail.service");
const SocialAuthService = require("../services/socialAuth.service");
const VehicleRecommendationService = require("../services/vehicleRecommendation.service");
const PricingService = require("../services/pricing.service");
const PricingRegionRepository = require('../repositories/pricingRegion.repository');
const RouteAdminService = require("../services/routeAdmin.service");
const VehiclePriceAdminService = require("../services/vehiclePriceAdmin.service");
const ChargePolicyAdminService = require("../services/chargePolicyAdmin.service");
const CityTransferDistanceBandRepository = require("../repositories/cityTransferDistanceBand.repository");
const CityTransferDistancePricingService = require("../services/cityTransferDistancePricing.service");
const CityTransferDistanceBandAdminService = require("../services/cityTransferDistanceBandAdmin.service");
const PricingAdminService = require("../services/pricingAdmin.service");
const BookingRepository = require("../repositories/booking.repository");
const AdminDashboardRepository = require("../repositories/adminDashboard.repository");
const BookingNumberService = require("../services/bookingNumber.service");
const BookingService = require("../services/booking.service");
const GuestBookingLookupService = require("../services/guestBookingLookup.service");
const CustomerBookingService = require("../services/customerBooking.service");
const CustomerProfileService = require("../services/customerProfile.service");
const GuestVehiclePhotoService = require("../services/guestVehiclePhoto.service");
const GuestNameSignPhotoService = require("../services/guestNameSignPhoto.service");
const BookingNameSignPhotoService = require("../services/bookingNameSignPhoto.service");
const BookingStatusService = require("../services/bookingStatus.service");
const AdminDashboardService = require("../services/adminDashboard.service");
const FlightService = require("../services/flight.service");
const PlacesService = require("../services/places.service");
const DriverJobService = require("../services/driverJob.service");
const DriverCallService = require("../services/driverCall.service");
const BookingAssignmentReopenService = require("../services/bookingAssignmentReopen.service");
const DriverStatusService = require("../services/driverStatus.service");
const DriverSuspensionService = require("../services/driverSuspension.service");
const DriverRepository = require("../repositories/driver.repository");
const DriverLocationRepository = require("../repositories/driverLocation.repository");
const DriverLocationService = require("../services/driverLocation.service");
const FileRepository = require("../repositories/file.repository");
const SettingsRepository = require("../repositories/settings.repository");
const CommissionSettlementService = require("../services/commissionSettlement.service");
const PlatformSettingsService = require("../services/platformSettings.service");
const ReviewRepository = require("../repositories/review.repository");
const ReviewService = require("../services/review.service");
const AdminDispatchService = require("../services/adminDispatch.service");
const DriverCandidateScoringService = require("../services/driverCandidateScoring.service");
const AdminQrReissueService = require("../services/adminQrReissue.service");
const DriverQrService = require("../services/driverQr.service");
const DriverTripFlowService = require("../services/driverTripFlow.service");
const DriverBookingAcceptanceService = require("../services/driverBookingAcceptance.service");
const NotificationRepository = require("../repositories/notification.repository");
const NotificationService = require("../services/notification.service");
const OutboxRepository = require("../repositories/outbox.repository");
const OutboxProcessor = require("../services/outboxProcessor.service");
const FlightMonitorRepository = require("../repositories/flightMonitor.repository");
const DriverApplicationRepository = require("../repositories/driverApplication.repository");
const SupportInquiryRepository = require("../repositories/supportInquiry.repository");
const AdminFlightMonitorService = require("../services/adminFlightMonitor.service");
const FlightSyncWorker = require("../workers/flightSync.worker");
const FlightSyncSchedulerService = require("../services/flightSyncScheduler.service");
const DriverApplicationService = require("../services/driverApplication.service");
const DriverProfileService = require("../services/driverProfile.service");
const DriverVehicleService = require("../services/driverVehicle.service");
const UrgentNegotiationRepository = require("../repositories/urgentNegotiation.repository");
const UrgentNegotiationService = require("../services/urgentNegotiation.service");
const UrgentNegotiationTimeoutWorker = require("../workers/urgentNegotiationTimeout.worker");
const UrgentNegotiationSchedulerService = require("../services/urgentNegotiationScheduler.service");
const BookingIdempotencyCleanupWorker = require("../workers/bookingIdempotencyCleanup.worker");
const BookingIdempotencyCleanupSchedulerService = require("../services/bookingIdempotencyCleanupScheduler.service");
const SupportInquiryService = require("../services/supportInquiry.service");
const AdminBookingNoteRepository = require("../repositories/adminBookingNote.repository");
const BookingNoShowPenaltyRepository = require("../repositories/bookingNoShowPenalty.repository");
const BookingIdempotencyRepository = require("../repositories/bookingIdempotency.repository");
const BookingIdempotencyService = require("../services/bookingIdempotency.service");
const SettlementReceiptIdempotencyRepository = require("../repositories/settlementReceiptIdempotency.repository");
const SettlementReceiptIdempotencyService = require("../services/settlementReceiptIdempotency.service");
const BookingContactConnectionRepository = require("../repositories/bookingContactConnection.repository");
const BookingContactConnectionService = require("../services/bookingContactConnection.service");
const AdminBookingNoteService = require("../services/adminBookingNote.service");
const MileageRepository = require("../repositories/mileage.repository");
const MileageService = require("../services/mileage.service");
const CouponRepository = require("../repositories/coupon.repository");
const CouponTemplateRepository = require("../repositories/couponTemplate.repository");
const CouponService = require("../services/coupon.service");
const HomeBannerRepository = require("../repositories/homeBanner.repository");
const HomeBannerService = require("../services/homeBanner.service");
const config = require("../config/env");
const database = require("../config/database");

class Container {
  constructor() {
    this.registry = new Map();
  }

  register(name, factory) {
    this.registry.set(name, { factory, instance: null });
  }

  get(name) {
    const entry = this.registry.get(name);
    if (!entry) {
      throw new Error(`DI: '${name}' is not registered`);
    }
    if (!entry.instance) {
      entry.instance = entry.factory(this);
    }
    return entry.instance;
  }

  clear() {
    this.registry.clear();
  }
}

const container = new Container();

container.register("userRepository", () => new UserRepository());
container.register("driverPasswordResetRepository", () => new DriverPasswordResetRepository());
container.register("driverPasswordResetEmailService", () => new DriverPasswordResetEmailService());
container.register(
  "driverPasswordResetService",
  (c) => new DriverPasswordResetService(
    c.get("userRepository"),
    c.get("driverPasswordResetRepository"),
    c.get("driverPasswordResetEmailService"),
  ),
);
container.register("socialAccountRepository", () => new SocialAccountRepository());
container.register(
  "revokedRefreshTokenStore",
  () => new RevokedRefreshTokenStore(),
);
container.register(
  "tokenService",
  (c) => new TokenService(c.get("revokedRefreshTokenStore")),
);
container.register(
  "authService",
  (c) => new AuthService(
    c.get("userRepository"),
    c.get("tokenService"),
    c.get("socialAccountRepository"),
  ),
);
container.register("mileageRepository", () => new MileageRepository());
container.register(
  "mileageService",
  (c) => new MileageService(
    database.pool,
    c.get("mileageRepository"),
    c.get("bookingRepository"),
  ),
);
container.register("couponRepository", () => new CouponRepository());
container.register("couponTemplateRepository", () => new CouponTemplateRepository());
container.register(
  "couponService",
  (c) => new CouponService(
    c.get("couponRepository"),
    database.pool,
    c.get("couponTemplateRepository"),
  ),
);
container.register("homeBannerRepository", () => new HomeBannerRepository());
container.register(
  "homeBannerService",
  (c) => new HomeBannerService(c.get("homeBannerRepository")),
);
container.register(
  "socialAuthService",
  (c) => new SocialAuthService(
    c.get("userRepository"),
    c.get("socialAccountRepository"),
    c.get("authService"),
    {
      googleClientId: config.external.googleOAuthClientId,
      kakaoRestApiKey: config.external.kakaoRestApiKey,
      kakaoClientSecret: config.external.kakaoClientSecret,
      lineLoginChannelId: config.external.lineLoginChannelId,
      lineLoginChannelSecret: config.external.lineLoginChannelSecret,
    },
  ),
);
container.register("vehicleRepository", () => new VehicleRepository());
container.register(
  "vehicleService",
  (c) => new VehicleService(c.get("vehicleRepository")),
);
container.register(
  "vehicleRecommendationService",
  (c) => new VehicleRecommendationService(c.get("vehicleRepository")),
);
container.register("locationRepository", () => new LocationRepository());
container.register("serviceTypeRepository", () => new ServiceTypeRepository());
container.register("routeRepository", () => new RouteRepository());
container.register(
  "vehiclePriceRepository",
  () => new VehiclePriceRepository(),
);
container.register(
  "chargePolicyRepository",
  () => new ChargePolicyRepository(),
);
container.register(
  "cityTransferDistanceBandRepository",
  () => new CityTransferDistanceBandRepository(),
);
container.register(
  "cityTransferDistancePricingService",
  (c) => new CityTransferDistancePricingService(
    c.get("cityTransferDistanceBandRepository"),
  ),
);
container.register('specialPeriodSurchargeService',c=>new (require('../services/specialPeriodSurcharge.service').SpecialPeriodSurchargeService)(
  new (require('../repositories/specialPeriodSurcharge.repository'))(),c.get('vehicleRepository')));
container.register(
  "pricingService",
  (c) => {
    const pricing = new PricingService(
      c.get("serviceTypeRepository"),
      c.get("locationRepository"),
      c.get("routeRepository"),
      c.get("vehiclePriceRepository"),
      c.get("chargePolicyRepository"),
      c.get("vehicleRepository"),
      c.get("cityTransferDistancePricingService"),
      require('../config/env').regionFixedFaresEnabled ? new PricingRegionRepository() : null,
    );
    const config = require('../config/env');
    if (config.pattayaAirportDistanceSurchargeEnabled) {
      const RoadDistanceService = require('../services/roadDistance.service');
      const { PattayaAirportDistanceService } = require('../services/pattayaAirportDistance.service');
      pricing.pattayaAirportDistanceService = new PattayaAirportDistanceService(
        new RoadDistanceService(config.external.googleMapsApiKey),
      );
    }
    pricing.golfPricingService = new (require('../services/golfPricing.service'))(
      new (require('../repositories/golfPricing.repository'))(), new PricingRegionRepository(), pricing);
    pricing.specialPeriodSurchargeService = c.get('specialPeriodSurchargeService');
    return pricing;
  },
);
container.register(
  "routeAdminService",
  (c) =>
    new RouteAdminService(
      c.get("routeRepository"),
      c.get("vehiclePriceRepository"),
      c.get("serviceTypeRepository"),
      c.get("locationRepository"),
    ),
);
container.register(
  "vehiclePriceAdminService",
  (c) =>
    new VehiclePriceAdminService(
      c.get("vehiclePriceRepository"),
      c.get("routeRepository"),
      c.get("vehicleRepository"),
    ),
);
container.register(
  "chargePolicyAdminService",
  (c) => new ChargePolicyAdminService(c.get("chargePolicyRepository")),
);
container.register(
  "cityTransferDistanceBandAdminService",
  (c) => new CityTransferDistanceBandAdminService(
    c.get("cityTransferDistanceBandRepository"),
  ),
);
container.register(
  "pricingAdminService",
  (c) =>
    new PricingAdminService(
      c.get("routeRepository"),
      c.get("vehiclePriceRepository"),
      c.get("chargePolicyRepository"),
    ),
);
container.register("bookingRepository", () => new BookingRepository());
container.register(
  "adminBookingNoteRepository",
  () => new AdminBookingNoteRepository(),
);
container.register(
  "bookingNoShowPenaltyRepository",
  () => new BookingNoShowPenaltyRepository(),
);
container.register(
  "adminBookingNoteService",
  (c) =>
    new AdminBookingNoteService(
      database.pool,
      c.get("adminBookingNoteRepository"),
      c.get("bookingRepository"),
    ),
);
container.register(
  "adminDashboardRepository",
  () => new AdminDashboardRepository(),
);
container.register("bookingNumberService", () => new BookingNumberService());
container.register(
  "bookingStatusService",
  (c) =>
    new BookingStatusService(
      database.pool,
      c.get("bookingRepository"),
      c.get("outboxRepository"),
      c.get("outboxProcessor"),
      c.get("mileageService"),
    ),
);
container.register(
  "bookingIdempotencyRepository",
  () => new BookingIdempotencyRepository(),
);
container.register(
  "bookingIdempotencyService",
  (c) => new BookingIdempotencyService(c.get("bookingIdempotencyRepository")),
);
container.register(
  "settlementReceiptIdempotencyRepository",
  () => new SettlementReceiptIdempotencyRepository(),
);
container.register(
  "settlementReceiptIdempotencyService",
  (c) => new SettlementReceiptIdempotencyService(
    c.get("settlementReceiptIdempotencyRepository"),
  ),
);
container.register(
  "bookingService",
  (c) =>
    new BookingService(
      database.pool,
      c.get("bookingRepository"),
      c.get("bookingNumberService"),
      c.get("pricingService"),
      c.get("vehicleRecommendationService"),
      c.get("vehicleRepository"),
      c.get("outboxRepository"),
      c.get("outboxProcessor"),
      c.get("flightService"),
      c.get("driverRepository"),
      () => c.get("notificationService"),
      c.get("commissionSettlementService"),
      c.get("urgentNegotiationRepository"),
      c.get("placesService"),
      c.get("bookingIdempotencyService"),
      c.get("couponService"),
      c.get("mileageService"),
      c.get("bookingStatusService"),
      c.get("platformSettingsService"),
    ),
);
container.register(
  "bookingContactConnectionRepository",
  () => new BookingContactConnectionRepository(database.pool),
);
container.register(
  "bookingContactConnectionService",
  (c) =>
    new BookingContactConnectionService(
      database.pool,
      c.get("bookingRepository"),
      c.get("bookingContactConnectionRepository"),
      c.get("bookingService"),
      c.get("platformSettingsService"),
    ),
);
container.register(
  "guestVehiclePhotoService",
  (c) => new GuestVehiclePhotoService(
    c.get("bookingRepository"),
    c.get("bookingService"),
    database.pool,
  ),
);
container.register(
  "guestNameSignPhotoService",
  (c) => new GuestNameSignPhotoService(c.get("bookingRepository")),
);
container.register(
  "guestBookingLookupService",
  (c) =>
    new GuestBookingLookupService(
      database.pool,
      c.get("bookingRepository"),
      c.get("guestVehiclePhotoService"),
      c.get("reviewRepository"),
    ),
);
container.register(
  "customerBookingService",
  (c) =>
    new CustomerBookingService(
      c.get("bookingRepository"),
      c.get("guestBookingLookupService"),
      c.get("reviewRepository"),
    ),
);
container.register(
  "customerProfileService",
  (c) => new CustomerProfileService(database.pool, c.get("userRepository")),
);
container.register(
  "adminDashboardService",
  (c) => new AdminDashboardService(c.get("adminDashboardRepository")),
);
container.register(
  "flightService",
  () =>
    new FlightService({
      apiKey: config.external.aeroDataBoxApiKey,
      baseUrl: config.external.aeroDataBoxBaseUrl,
      host: config.external.aeroDataBoxHost,
      timeoutMs: config.external.aeroDataBoxTimeoutMs,
    }),
);
container.register(
  "placesService",
  () =>
    new PlacesService({
      apiKey: config.external.googleMapsApiKey,
    }),
);
container.register(
  "driverJobService",
  (c) => new DriverJobService(c.get("bookingRepository")),
);
container.register(
  "bookingNameSignPhotoService",
  (c) =>
    new BookingNameSignPhotoService(
      database.pool,
      c.get("bookingRepository"),
      c.get("fileRepository"),
    ),
);
container.register(
  "bookingAssignmentReopenService",
  (c) =>
    new BookingAssignmentReopenService(
      c.get("bookingRepository"),
      c.get("driverRepository"),
      () => c.get("notificationService"),
      c.get("commissionSettlementService"),
      c.get("urgentNegotiationRepository"),
    ),
);
container.register(
  "driverCallService",
  (c) =>
    new DriverCallService(
      database.pool,
      c.get("bookingRepository"),
      c.get("driverRepository"),
      c.get("driverJobService"),
      c.get("notificationRepository"),
      c.get("commissionSettlementService"),
      c.get("urgentNegotiationRepository"),
      c.get("bookingAssignmentReopenService"),
    ),
);
container.register(
  "driverStatusService",
  (c) =>
    new DriverStatusService(
      database.pool,
      c.get("driverRepository"),
      c.get("commissionSettlementService"),
    ),
);
container.register("driverRepository", () => new DriverRepository());
container.register(
  "driverSuspensionService",
  (c) =>
    new DriverSuspensionService({
      pool: database.pool,
      driverRepository: c.get("driverRepository"),
      userRepository: c.get("userRepository"),
      bookingRepository: c.get("bookingRepository"),
      bookingAssignmentReopenService: c.get("bookingAssignmentReopenService"),
      driverCallService: c.get("driverCallService"),
    }),
);
container.register(
  "driverLocationRepository",
  () => new DriverLocationRepository(),
);
container.register(
  "driverLocationService",
  (c) =>
    new DriverLocationService(
      database.pool,
      c.get("driverLocationRepository"),
      c.get("bookingRepository"),
      c.get("bookingService"),
    ),
);
container.register("settingsRepository", () => new SettingsRepository());
container.register(
  "platformSettingsService",
  (c) => new PlatformSettingsService(c.get("settingsRepository")),
);
container.register("fileRepository", () => new FileRepository());
container.register(
  "commissionSettlementService",
  (c) =>
    new CommissionSettlementService(
      database.pool,
      c.get("bookingRepository"),
      c.get("driverRepository"),
      c.get("fileRepository"),
      c.get("settingsRepository"),
      c.get("outboxRepository"),
      c.get("outboxProcessor"),
      c.get("bookingStatusService"),
      c.get("settlementReceiptIdempotencyService"),
    ),
);
container.register("reviewRepository", () => new ReviewRepository());
container.register(
  "reviewService",
  (c) =>
    new ReviewService(
      database.pool,
      c.get("bookingRepository"),
      c.get("reviewRepository"),
      c.get("driverRepository"),
      c.get("bookingService"),
      c.get("outboxRepository"),
      c.get("outboxProcessor"),
    ),
);
container.register(
  "driverCandidateScoringService",
  () => new DriverCandidateScoringService(),
);
container.register(
  "adminQrReissueService",
  (c) => new AdminQrReissueService(database.pool, c.get("bookingRepository")),
);
container.register("adminFlightDepartureService",c=>new (require('../services/adminFlightDeparture.service'))(database.pool,new (require('../repositories/adminFlightDeparture.repository'))(),c.get('flightService')));
container.register(
  "adminDispatchService",
  (c) =>
    new AdminDispatchService(
      database.pool,
      c.get("bookingRepository"),
      c.get("driverRepository"),
      c.get("bookingStatusService"),
      c.get("commissionSettlementService"),
      c.get("outboxRepository"),
      c.get("outboxProcessor"),
      c.get("driverCandidateScoringService"),
      c.get("adminQrReissueService"),
      c.get("reviewRepository"),
      c.get("bookingAssignmentReopenService"),
      c.get("driverCallService"),
      c.get("bookingNoShowPenaltyRepository"),
      c.get("bookingContactConnectionRepository"),
    ),
);
container.register(
  "driverTripFlowService",
  (c) =>
    new DriverTripFlowService(
      database.pool,
      c.get("bookingRepository"),
      c.get("bookingStatusService"),
      c.get("driverJobService"),
      c.get("driverRepository"),
    ),
);
container.register(
  "driverBookingAcceptanceService",
  (c) =>
    new DriverBookingAcceptanceService(
      database.pool,
      c.get("bookingRepository"),
      c.get("driverRepository"),
      c.get("driverJobService"),
    ),
);
container.register(
  "driverQrService",
  (c) =>
    new DriverQrService(
      database.pool,
      c.get("bookingRepository"),
      c.get("bookingStatusService"),
      c.get("driverJobService"),
      c.get("driverRepository"),
    ),
);
container.register(
  "notificationRepository",
  () => new NotificationRepository(),
);
container.register(
  "notificationService",
  (c) =>
    new NotificationService(
      database.pool,
      c.get("notificationRepository"),
      c.get("userRepository"),
      c.get("bookingRepository"),
      c.get("driverRepository"),
      c.get("bookingService"),
    ),
);
container.register(
  "outboxRepository",
  () => new OutboxRepository(database.pool),
);
container.register(
  "outboxProcessor",
  (c) =>
    new OutboxProcessor(c.get("outboxRepository"), () =>
      c.get("notificationService"),
    ),
);
container.register(
  "flightMonitorRepository",
  () => new FlightMonitorRepository(),
);
container.register(
  "driverApplicationRepository",
  () => new DriverApplicationRepository(),
);
container.register(
  "supportInquiryRepository",
  () => new SupportInquiryRepository(),
);
container.register(
  "adminFlightMonitorService",
  (c) =>
    new AdminFlightMonitorService(
      database.pool,
      c.get("flightMonitorRepository"),
      c.get("flightService"),
      c.get("bookingRepository"),
      c.get("outboxRepository"),
      c.get("outboxProcessor"),
      {
        syncEnabled: true,
        minSyncIntervalMs: config.external.flightSyncMinIntervalMs,
        delayNotificationDeltaMinutes:
          config.external.flightDelayNotificationDeltaMinutes,
      },
    ),
);
container.register(
  "flightSyncWorker",
  (c) =>
    new FlightSyncWorker({
      flightMonitorRepository: c.get("flightMonitorRepository"),
      adminFlightMonitorService: c.get("adminFlightMonitorService"),
      config: {
        enabled: config.external.flightSyncEnabled,
        batchSize: config.external.flightSyncBatchSize,
        lookbackHours: config.external.flightSyncLookbackHours,
        lookaheadHours: config.external.flightSyncLookaheadHours,
        maxRetries: config.external.flightSyncMaxRetries,
        retryBaseMs: config.external.flightSyncRetryBaseMs,
      },
    }),
);
container.register(
  "flightSyncSchedulerService",
  (c) =>
    new FlightSyncSchedulerService(
      c.get("flightSyncWorker"),
      {
        enabled: config.external.flightSyncEnabled,
        intervalMs: config.external.flightSyncIntervalMs,
        batchSize: config.external.flightSyncBatchSize,
      },
      () => c.get("flightService").isProviderConfigured(),
    ),
);
container.register(
  "driverApplicationService",
  (c) =>
    new DriverApplicationService(
      database.pool,
      c.get("driverApplicationRepository"),
      c.get("fileRepository"),
      c.get("userRepository"),
    ),
);
container.register(
  "driverProfileService",
  (c) =>
    new DriverProfileService(
      database.pool,
      c.get("driverRepository"),
      c.get("vehicleRepository"),
      c.get("fileRepository"),
      c.get("driverApplicationRepository"),
    ),
);
container.register(
  "driverVehicleService",
  (c) =>
    new DriverVehicleService(
      database.pool,
      c.get("driverRepository"),
      c.get("vehicleRepository"),
      c.get("fileRepository"),
    ),
);
container.register(
  "urgentNegotiationRepository",
  () => new UrgentNegotiationRepository(database.pool),
);
container.register(
  "urgentNegotiationService",
  (c) =>
    new UrgentNegotiationService(
      database.pool,
      c.get("urgentNegotiationRepository"),
      c.get("driverRepository"),
      c.get("driverJobService"),
      c.get("bookingRepository"),
      c.get("bookingService"),
    ),
);
container.register(
  "urgentNegotiationTimeoutWorker",
  (c) =>
    new UrgentNegotiationTimeoutWorker({
      urgentNegotiationService: c.get("urgentNegotiationService"),
      config: {
        batchSize: config.external.urgentNegotiationTimeoutBatchSize,
      },
    }),
);
container.register(
  "urgentNegotiationSchedulerService",
  (c) =>
    new UrgentNegotiationSchedulerService(
      c.get("urgentNegotiationTimeoutWorker"),
      {
        enabled: config.external.urgentNegotiationTimeoutEnabled,
        intervalMs: config.external.urgentNegotiationTimeoutIntervalMs,
        batchSize: config.external.urgentNegotiationTimeoutBatchSize,
      },
    ),
);
container.register(
  "bookingIdempotencyCleanupWorker",
  (c) =>
    new BookingIdempotencyCleanupWorker({
      pool: database.pool,
      bookingIdempotencyRepository: c.get("bookingIdempotencyRepository"),
      settlementReceiptIdempotencyRepository: c.get(
        "settlementReceiptIdempotencyRepository",
      ),
      config: {
        batchSize: config.external.bookingIdempotencyCleanupBatchSize,
      },
    }),
);
container.register(
  "bookingIdempotencyCleanupSchedulerService",
  (c) =>
    new BookingIdempotencyCleanupSchedulerService(
      c.get("bookingIdempotencyCleanupWorker"),
      {
        enabled: config.external.bookingIdempotencyCleanupEnabled,
        intervalMs: config.external.bookingIdempotencyCleanupIntervalMs,
        batchSize: config.external.bookingIdempotencyCleanupBatchSize,
      },
    ),
);
container.register(
  "supportInquiryService",
  (c) =>
    new SupportInquiryService(database.pool, c.get("supportInquiryRepository")),
);

container.register("reviewRequestService", (c) => new (require("../services/reviewRequest.service"))(
  database.pool, c.get("bookingRepository"), c.get("platformSettingsService"),
));
container.register("adminInvoiceEmailService",(c)=>new (require('../services/adminInvoiceEmail.service'))(
  database.pool,new (require('../repositories/adminReceiptEmail.repository'))(),
  c.get('notificationRepository'),c.get('bookingRepository'),c.get('notificationService'),
));

container.register("adminReceiptEmailService",(c)=>new (require('../services/adminReceiptEmail.service'))(
  database.pool,new (require('../repositories/adminReceiptEmail.repository'))(),
  c.get('notificationRepository'),c.get('bookingRepository'),c.get('notificationService'),
));
container.register("adminBookingEmailService",(c)=>new (require('../services/adminBookingEmail.service'))(
  database.pool,new (require('../repositories/adminReceiptEmail.repository'))(),
  c.get('notificationRepository'),c.get('bookingRepository'),c.get('notificationService'),
));
module.exports = container;

container.register('customerGateArrivalService', (c) => new (require('../services/customerGateArrival.service'))(
  database.pool, c.get('bookingRepository'), c.get('bookingService'), c.get('notificationService'),
));

container.register('customerBookingEditService',c=>new (require('../services/customerBookingEdit.service').CustomerBookingEditService)(database.pool,c.get('bookingRepository'),c.get('bookingService'),c.get('notificationService')));
