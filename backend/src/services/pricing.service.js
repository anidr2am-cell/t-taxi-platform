const { customerQuote } = require('../utils/freeBkkSign');
const AppError = require('../utils/AppError');
const HTTP_STATUS = require('../constants/httpStatus');
const ERROR_CODES = require('../constants/errorCodes');
const CHARGE_POLICY_TYPES = require('../constants/chargePolicyTypes');
const CHARGE_TYPES = require('../constants/chargeTypes');
const CALCULATION_TYPES = require('../constants/calculationTypes');
const SERVICE_TYPES = require('../constants/serviceTypes');
const logger = require('../utils/logger');
const { estimateRoadDistanceKm } = require('../utils/geo.util');
const {
  ROUTE_DISTANCE_INCLUDED_KM,
  ROUTE_DISTANCE_STEP_KM,
  ROUTE_DISTANCE_STEP_PRICE,
} = require('../constants/cityTransferDistance.constants');
const {
  isEffectiveAt,
  mapPolicyTypeToChargeType,
  roundMoney,
} = require('../utils/pricing.util');

const CUSTOMER_EXCLUDED_POLICY_TYPES = new Set([
  CHARGE_POLICY_TYPES.NIGHT,
  CHARGE_POLICY_TYPES.AIRPORT,
  CHARGE_POLICY_TYPES.WAITING,
  CHARGE_POLICY_TYPES.PARKING,
  CHARGE_POLICY_TYPES.TOLL,
]);

// 2026-10 included-fare policy: these costs are included in every quoted fare.
// Keep accepting legacy option flags, but never create a separate charge item.
const INCLUDED_POLICY_TYPES = new Set([
  CHARGE_POLICY_TYPES.WAITING,
  CHARGE_POLICY_TYPES.PARKING,
  CHARGE_POLICY_TYPES.TOLL,
]);

const REFERENCE_ROUTE_SERVICES = new Set([
  SERVICE_TYPES.AIRPORT_PICKUP,
  SERVICE_TYPES.AIRPORT_DROPOFF,
  SERVICE_TYPES.CITY_TRANSFER,
]);

class PricingService {
  constructor(
    serviceTypeRepository,
    locationRepository,
    routeRepository,
    vehiclePriceRepository,
    chargePolicyRepository,
    vehicleRepository,
    cityTransferDistancePricingService = null,
    pricingRegionRepository = null,
  ) {
    this.serviceTypeRepository = serviceTypeRepository;
    this.locationRepository = locationRepository;
    this.routeRepository = routeRepository;
    this.vehiclePriceRepository = vehiclePriceRepository;
    this.chargePolicyRepository = chargePolicyRepository;
    this.vehicleRepository = vehicleRepository;
    this.cityTransferDistancePricingService = cityTransferDistancePricingService;
    this.pricingRegionRepository = pricingRegionRepository;
  }

  extractPricingCoordinates(input) {
    const originLat = input.originLat ?? input.origin?.lat ?? null;
    const originLng = input.originLng ?? input.origin?.lng ?? null;
    const destinationLat = input.destinationLat ?? input.destination?.lat ?? null;
    const destinationLng = input.destinationLng ?? input.destination?.lng ?? null;

    const coords = [originLat, originLng, destinationLat, destinationLng].map((value) => {
      if (value == null || value === '') {
        return null;
      }
      const numeric = Number(value);
      return Number.isFinite(numeric) ? numeric : null;
    });

    if (coords.some((value) => value == null)) {
      return null;
    }

    return {
      originLat: coords[0],
      originLng: coords[1],
      destinationLat: coords[2],
      destinationLng: coords[3],
    };
  }

  routeEndpointDistances(route, coords) {
    const originDistanceKm = estimateRoadDistanceKm(
      coords.originLat,
      coords.originLng,
      route.originLatitude,
      route.originLongitude,
    );
    const destinationDistanceKm = estimateRoadDistanceKm(
      coords.destinationLat,
      coords.destinationLng,
      route.destinationLatitude,
      route.destinationLongitude,
    );
    if (originDistanceKm == null || destinationDistanceKm == null) {
      return null;
    }
    return { originDistanceKm, destinationDistanceKm };
  }

  distanceSteps(distanceKm) {
    if (distanceKm <= ROUTE_DISTANCE_INCLUDED_KM) return 0;
    return Math.ceil(
      (distanceKm - ROUTE_DISTANCE_INCLUDED_KM) / ROUTE_DISTANCE_STEP_KM,
    );
  }

  distanceAdjustment(route, coords, vehicleCount = 1) {
    // Endpoint deviation remains the reference-route matching metric. The fare
    // adjustment itself compares total estimated travel distance, so a place
    // that is closer than the selected route anchor can never cost more merely
    // because it sits away from that anchor.
    const endpointDistances = this.routeEndpointDistances(route, coords);
    const actualDistanceKm = estimateRoadDistanceKm(
      coords.originLat,
      coords.originLng,
      coords.destinationLat,
      coords.destinationLng,
    );
    const referenceDistanceKm = estimateRoadDistanceKm(
      route.originLatitude,
      route.originLongitude,
      route.destinationLatitude,
      route.destinationLongitude,
    );
    if (!endpointDistances || actualDistanceKm == null || referenceDistanceKm == null) {
      return null;
    }
    const excessDistanceKm = Math.max(0, actualDistanceKm - referenceDistanceKm);
    const totalSteps = this.distanceSteps(excessDistanceKm);
    return {
      ...endpointDistances,
      actualDistanceKm,
      referenceDistanceKm,
      excessDistanceKm: Math.round(excessDistanceKm * 100) / 100,
      totalSteps,
      amount: roundMoney(totalSteps * ROUTE_DISTANCE_STEP_PRICE * vehicleCount),
    };
  }

  applyDistanceAdjustment(quote, adjustment, vehicleCount = 1) {
    if (!adjustment || adjustment.amount <= 0) return quote;
    const unitPrice = roundMoney(adjustment.amount / vehicleCount);
    quote.chargeItems.push({
      chargeType: CHARGE_TYPES.DISTANCE_SURCHARGE,
      description: 'Distance extension surcharge',
      quantity: vehicleCount,
      unitPrice,
      amount: adjustment.amount,
      referenceType: 'ROUTE_DISTANCE_EXTENSION',
      referenceId: quote.route.id,
    });
    quote.subtotal = roundMoney(quote.subtotal + adjustment.amount);
    quote.totalAmount = roundMoney(quote.totalAmount + adjustment.amount);
    return quote;
  }

  async findNearestPricedReferenceRoute(serviceType, vehicleType, coords, at) {
    if (!REFERENCE_ROUTE_SERVICES.has(serviceType.code)
      || typeof this.routeRepository.findActiveByService !== 'function') {
      return null;
    }
    const routes = await this.routeRepository.findActiveByService(serviceType.id);
    const ranked = routes
      .filter((route) => isEffectiveAt(route, at))
      .map((route) => ({
        route,
        adjustment: this.distanceAdjustment(route, coords),
      }))
      .filter((entry) => entry.adjustment != null)
      .sort((a, b) => (
        (a.adjustment.originDistanceKm + a.adjustment.destinationDistanceKm)
        - (b.adjustment.originDistanceKm + b.adjustment.destinationDistanceKm)
      ));

    for (const entry of ranked) {
      const prices = await this.vehiclePriceRepository.findByRouteId(entry.route.id);
      if (this.selectVehiclePrice(prices, vehicleType.id, at)) {
        return entry;
      }
    }
    return null;
  }

  async calculateReferenceRouteQuote(input, serviceType, vehicleType) {
    const coords = this.extractPricingCoordinates(input);
    if (!coords) return null;
    const at = input.scheduledPickupAt ? new Date(input.scheduledPickupAt) : new Date();
    const match = await this.findNearestPricedReferenceRoute(
      serviceType,
      vehicleType,
      coords,
      at,
    );
    if (!match) return null;
    const vehicleCount = input.vehicleCount ?? 1;
    const quote = await this.computeQuote({
      serviceType,
      vehicleType,
      originLocationId: match.route.originLocationId,
      destinationLocationId: match.route.destinationLocationId,
      vehicleCount,
      options: input.options ?? {},
      scheduledPickupAt: input.scheduledPickupAt,
      customerFacing: true,
      routeOverride: match.route,
    });
    return this.formatCalculateResponse(
      this.applyDistanceAdjustment(quote, match.adjustment, vehicleCount),
    );
  }

  shouldUseCityTransferDistanceFallback(err, input, serviceType) {
    if (serviceType.code !== SERVICE_TYPES.CITY_TRANSFER) {
      return false;
    }
    if (!this.cityTransferDistancePricingService) {
      return false;
    }
    if (err?.errorCode !== ERROR_CODES.NOT_FOUND) {
      return false;
    }
    return this.extractPricingCoordinates(input) != null;
  }

  mapQuoteChargeItems(chargeItems) {
    return chargeItems.map((item) => ({
      chargeType: item.chargeType,
      description: item.description,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      amount: item.amount,
      referenceType: item.referenceType ?? null,
      referenceId: item.referenceId ?? null,
    }));
  }

  formatCalculateResponse(quote) {
    return {
      currency: quote.currency,
      chargeItems: this.mapQuoteChargeItems(quote.chargeItems),
      totalAmount: quote.totalAmount,
      appliedPricingRuleId: quote.appliedPricingRuleId ?? quote.route?.id ?? null,
      routeId: quote.route?.id ?? null,
      vehiclePriceId: quote.vehiclePrice?.id ?? null,
    };
  }

  async appendPolicyChargeItems({
    chargeItems,
    baseAmount,
    options,
    serviceTypeCode,
    scheduledPickupAt,
    customerFacing,
    vehicleTypeCode,
    vehicleCount = 1,
    currency = 'THB',
  }) {
    let subtotal = baseAmount;
    const policies = await this.chargePolicyRepository.findActivePolicies();
    const context = {
      options,
      serviceTypeCode,
      scheduledPickupAt,
    };
    const at = scheduledPickupAt ? new Date(scheduledPickupAt) : new Date();

    for (const policy of policies) {
      if (INCLUDED_POLICY_TYPES.has(policy.chargeType)) {
        continue;
      }
      if (customerFacing && CUSTOMER_EXCLUDED_POLICY_TYPES.has(policy.chargeType)) {
        continue;
      }
      if (!isEffectiveAt(policy, at) || !this.shouldApplyPolicy(policy, context)) {
        continue;
      }

      const policyAmount = this.calculatePolicyAmount(policy, baseAmount, subtotal);
      if (policyAmount === 0) {
        continue;
      }

      chargeItems.push({
        chargeType: mapPolicyTypeToChargeType(policy.chargeType),
        description: this.buildPolicyDescription(policy),
        quantity: 1,
        unitPrice: policyAmount,
        amount: policyAmount,
        referenceType: 'CHARGE_POLICY',
        referenceId: policy.id,
      });
      subtotal = roundMoney(subtotal + policyAmount);
    }

    const special = await this.specialPeriodSurchargeService?.charge(scheduledPickupAt,vehicleTypeCode,vehicleCount,currency);
    if (special) { chargeItems.push(special); subtotal = roundMoney(subtotal + special.amount); }
    const discount = 0;
    return {
      chargeItems,
      subtotal,
      discount,
      totalAmount: roundMoney(subtotal - discount),
    };
  }

  async calculateCityTransferDistanceQuote(input, serviceType, vehicleType) {
    const coords = this.extractPricingCoordinates(input);
    const distanceResult = await this.cityTransferDistancePricingService.calculateByDistance(
      coords.originLat,
      coords.originLng,
      coords.destinationLat,
      coords.destinationLng,
      vehicleType.code,
    );

    const vehicleCount = input.vehicleCount ?? 1;
    const baseUnitPrice = roundMoney(distanceResult.price);
    const baseAmount = roundMoney(baseUnitPrice * vehicleCount);
    const chargeItems = [{
      chargeType: CHARGE_TYPES.VEHICLE_BASE,
      description: `${vehicleType.code} ${serviceType.code} (${distanceResult.estimatedDistanceKm} km est.)`,
      quantity: vehicleCount,
      unitPrice: baseUnitPrice,
      amount: baseAmount,
      referenceType: 'CITY_TRANSFER_DISTANCE_BAND',
      referenceId: distanceResult.band.id,
    }];

    const priced = await this.appendPolicyChargeItems({
      chargeItems,
      baseAmount,
      options: input.options ?? {},
      serviceTypeCode: serviceType.code,
      scheduledPickupAt: input.scheduledPickupAt,
      customerFacing: true,
      vehicleTypeCode: vehicleType.code, vehicleCount,
      currency: distanceResult.currency,
    });

    return this.formatCalculateResponse({
      currency: distanceResult.currency,
      chargeItems: priced.chargeItems,
      totalAmount: priced.totalAmount,
      appliedPricingRuleId: distanceResult.band.id,
    });
  }

  normalizeRegionCode(value) {
    const normalized = String(value).trim().toUpperCase().replace(/\s+/g, '_');
    const compact = normalized.replace(/[^A-Z0-9\u0E00-\u0E7F\uAC00-\uD7AF\u3040-\u30FF\u3400-\u9FFF]/g, '');
    const aliases = [
      { code: 'PATTAYA', tokens: ['PATTAYA', 'PATTAYACITY', '파타야', 'เมืองพัทยา', 'พัทยา', '芭堤雅', 'パタヤ', 'パッタヤ'] },
      { code: 'BANGKOK', tokens: ['BANGKOK', 'กรุงเทพ', 'กรุงเทพมหานคร', '방콕', '曼谷', 'バンコク'] },
      { code: 'BKK', tokens: ['BKK', 'SUVARNABHUMI', 'สุวรรณภูมิ', 'スワンナプーム', '素万那普'] },
      { code: 'DMK', tokens: ['DMK', 'DONMUEANG', 'DONMUANG', 'ดอนเมือง', 'ドンムアン', '廊曼'] },
      { code: 'HUA_HIN', tokens: ['HUAHIN', 'HUA_HIN', 'หัวหิน', '华欣', 'フアヒン', '후아힌'] },
      { code: 'RAYONG', tokens: ['RAYONG', 'ระยอง', '罗勇', 'ラヨン', '라용'] },
      { code: 'AYUTTHAYA', tokens: ['AYUTTHAYA', 'อยุธยา', '大城', 'アユタヤ', '아유타야'] },
    ];
    const matched = aliases.find((entry) => (
      entry.tokens.some((token) => compact.includes(token.toUpperCase()))
    ));
    return matched?.code ?? normalized;
  }

  async resolveLocations(input) {
    let origin = null;
    let destination = null;

    if (input.originLocationId) {
      origin = await this.locationRepository.findById(input.originLocationId);
    } else if (input.originLocationCode) {
      origin = await this.locationRepository.findByCode(
        this.normalizeRegionCode(input.originLocationCode),
      );
    } else if (input.originAirportIata) {
      origin = await this.locationRepository.findByAirportIata(
        input.originAirportIata.trim().toUpperCase(),
      );
    }

    if (input.destinationLocationId) {
      destination = await this.locationRepository.findById(input.destinationLocationId);
    } else if (input.destinationLocationCode) {
      destination = await this.locationRepository.findByCode(
        this.normalizeRegionCode(input.destinationLocationCode),
      );
    } else if (input.destinationRegion) {
      destination = await this.locationRepository.findByCode(
        this.normalizeRegionCode(input.destinationRegion),
      );
    } else if (input.destinationAirportIata) {
      destination = await this.locationRepository.findByAirportIata(input.destinationAirportIata.trim().toUpperCase());
    }

    return { origin, destination };
  }

  async resolveServiceType(serviceType) {
    if (typeof serviceType === 'number') {
      const row = await this.serviceTypeRepository.findById(serviceType);
      if (!row) {
        throw new AppError('Service type not found', {
          statusCode: HTTP_STATUS.BAD_REQUEST,
          errorCode: ERROR_CODES.VALIDATION_ERROR,
        });
      }
      return row;
    }

    const code = String(serviceType).trim().toUpperCase();
    if (!Object.values(SERVICE_TYPES).includes(code)) {
      throw new AppError('Service type not found', {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        errorCode: ERROR_CODES.VALIDATION_ERROR,
      });
    }

    const row = await this.serviceTypeRepository.findByCode(code);
    if (!row) {
      throw new AppError('Service type not found', {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        errorCode: ERROR_CODES.VALIDATION_ERROR,
      });
    }
    return row;
  }

  selectRoute(routes, at) {
    const effective = routes.filter((route) => isEffectiveAt(route, at));
    return effective[0] || routes[0] || null;
  }

  selectVehiclePrice(prices, vehicleTypeId, at) {
    const active = prices.filter(
      (price) => price.vehicleTypeId === vehicleTypeId
        && price.isActive
        && isEffectiveAt(price, at),
    );
    return active[0] || null;
  }

  isNightTime(scheduledAt) {
    if (!scheduledAt) {
      return false;
    }
    const date = new Date(scheduledAt);
    if (Number.isNaN(date.getTime())) {
      return false;
    }
    const hour = date.getHours();
    return hour >= 22 || hour < 6;
  }

  isWeekend(scheduledAt) {
    if (!scheduledAt) {
      return false;
    }
    const date = new Date(scheduledAt);
    if (Number.isNaN(date.getTime())) {
      return false;
    }
    const day = date.getDay();
    return day === 0 || day === 6;
  }

  isAirportService(serviceTypeCode) {
    return serviceTypeCode === 'AIRPORT_PICKUP' || serviceTypeCode === 'AIRPORT_DROPOFF';
  }

  shouldApplyPolicy(policy, context) {
    const { options, serviceTypeCode, scheduledPickupAt } = context;

    switch (policy.chargeType) {
      case CHARGE_POLICY_TYPES.NAME_SIGN:
        return Boolean(options?.nameSign);
      case CHARGE_POLICY_TYPES.NIGHT:
        return this.isNightTime(scheduledPickupAt);
      case CHARGE_POLICY_TYPES.HOLIDAY:
        return this.isWeekend(scheduledPickupAt);
      case CHARGE_POLICY_TYPES.AIRPORT:
        return this.isAirportService(serviceTypeCode);
      default:
        return false;
    }
  }

  calculatePolicyAmount(policy, baseAmount, subtotal) {
    switch (policy.calculationType) {
      case CALCULATION_TYPES.FIXED:
        return roundMoney(Number(policy.amount));
      case CALCULATION_TYPES.PERCENT_OF_BASE:
        return roundMoney(baseAmount * (Number(policy.amount) / 100));
      case CALCULATION_TYPES.PERCENT_OF_SUBTOTAL:
        return roundMoney(subtotal * (Number(policy.amount) / 100));
      default:
        return 0;
    }
  }

  buildPolicyDescription(policy) {
    const labels = {
      [CHARGE_POLICY_TYPES.NAME_SIGN]: 'Name sign service',
      [CHARGE_POLICY_TYPES.WAITING]: 'Waiting charge',
      [CHARGE_POLICY_TYPES.PARKING]: 'Parking charge',
      [CHARGE_POLICY_TYPES.TOLL]: 'Toll charge',
      [CHARGE_POLICY_TYPES.HOLIDAY]: 'Holiday surcharge',
      [CHARGE_POLICY_TYPES.NIGHT]: 'Night surcharge',
      [CHARGE_POLICY_TYPES.AIRPORT]: 'Airport surcharge',
    };
    return labels[policy.chargeType] || policy.chargeType;
  }

  async computeQuote({
    serviceType,
    vehicleType,
    originLocationId,
    destinationLocationId,
    vehicleCount = 1,
    options = {},
    scheduledPickupAt,
    customerFacing = false,
    routeOverride = null,
  }) {
    if (originLocationId === destinationLocationId) {
      throw new AppError('Origin and destination must be different', {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        errorCode: ERROR_CODES.VALIDATION_ERROR,
      });
    }

    const routes = routeOverride
      ? [routeOverride]
      : await this.routeRepository.findActiveByServiceAndLocations(
        serviceType.id,
        originLocationId,
        destinationLocationId,
      );

    if (!routes.length) {
      logger.warn('Pricing route not found', {
        serviceTypeCode: serviceType.code,
        serviceTypeId: serviceType.id,
        originLocationId,
        destinationLocationId,
      });
      throw new AppError('Route not found for the given service and locations', {
        statusCode: HTTP_STATUS.NOT_FOUND,
        errorCode: ERROR_CODES.NOT_FOUND,
      });
    }

    const at = scheduledPickupAt ? new Date(scheduledPickupAt) : new Date();
    const route = this.selectRoute(routes, at);

    const vehiclePrices = await this.vehiclePriceRepository.findByRouteId(route.id);
    const vehiclePrice = this.selectVehiclePrice(vehiclePrices, vehicleType.id, at);

    if (!vehiclePrice) {
      logger.warn('Pricing vehicle price not found', {
        routeId: route.id,
        vehicleTypeCode: vehicleType.code,
        vehicleTypeId: vehicleType.id,
      });
      throw new AppError('Vehicle price not configured for this route', {
        statusCode: HTTP_STATUS.NOT_FOUND,
        errorCode: ERROR_CODES.NOT_FOUND,
      });
    }

    const baseUnitPrice = roundMoney(vehiclePrice.price);
    const baseAmount = roundMoney(baseUnitPrice * vehicleCount);

    const chargeItems = [{
      chargeType: CHARGE_TYPES.VEHICLE_BASE,
      description: `${vehicleType.code} ${serviceType.code}`,
      quantity: vehicleCount,
      unitPrice: baseUnitPrice,
      amount: baseAmount,
      referenceType: 'VEHICLE_PRICE',
      referenceId: vehiclePrice.id,
    }];

    const priced = await this.appendPolicyChargeItems({
      chargeItems,
      baseAmount,
      options,
      serviceTypeCode: serviceType.code,
      scheduledPickupAt,
      customerFacing,
      vehicleTypeCode: vehicleType.code, vehicleCount,
      currency: vehiclePrice.currency,
    });

    return {
      route,
      vehiclePrice,
      vehicleType,
      serviceType,
      chargeItems: priced.chargeItems,
      subtotal: priced.subtotal,
      discount: priced.discount,
      totalAmount: priced.totalAmount,
      currency: vehiclePrice.currency,
    };
  }

  async simulate(input) {
    const serviceType = await this.resolveServiceType(input.serviceType);

    const origin = await this.locationRepository.findById(input.originLocationId);
    const destination = await this.locationRepository.findById(input.destinationLocationId);
    if (!origin || !destination) {
      throw new AppError('Origin or destination location not found', {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        errorCode: ERROR_CODES.VALIDATION_ERROR,
      });
    }

    const vehicleType = await this.vehicleRepository.findTypeById(input.vehicleTypeId);
    if (!vehicleType) {
      throw new AppError('Vehicle type not found', {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        errorCode: ERROR_CODES.VALIDATION_ERROR,
      });
    }

    const quote = await this.computeQuote({
      serviceType,
      vehicleType,
      originLocationId: input.originLocationId,
      destinationLocationId: input.destinationLocationId,
      vehicleCount: 1,
      options: input.options ?? {},
      scheduledPickupAt: input.scheduledPickupAt,
      customerFacing: false,
    });

    const responseChargeItems = quote.chargeItems.map((item) => ({
      chargeType: item.chargeType,
      description: item.description,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      amount: item.amount,
    }));

    return {
      matchedRoute: quote.route,
      vehicleBasePrice: {
        id: quote.vehiclePrice.id,
        routeId: quote.vehiclePrice.routeId,
        vehicleTypeId: quote.vehiclePrice.vehicleTypeId,
        vehicleTypeCode: quote.vehicleType.code,
        price: quote.vehiclePrice.price,
        currency: quote.vehiclePrice.currency,
        effectiveFrom: quote.vehiclePrice.effectiveFrom,
        effectiveTo: quote.vehiclePrice.effectiveTo,
      },
      chargeItems: responseChargeItems,
      subtotal: quote.subtotal,
      discount: quote.discount,
      totalAmount: quote.totalAmount,
      currency: quote.currency,
    };
  }

  // Registered catalog prices are also the landing fallback. Never rematch a
  // catalog row geographically or recalculate an already persisted booking.
  async calculateRegisteredRoute(input) { return this.legacyCalculate(input); }

  async calculate(input) {
    input = customerQuote(input);
    if (input.serviceTypeCode === SERVICE_TYPES.GOLF_TRANSFER) {
      if (this.golfPricingService) return this.golfPricingService.calculate(input);
      throw new AppError('Fare inquiry required', { statusCode: 422, errorCode: 'INQUIRY_REQUIRED' });
    }
    if (!this.pricingRegionRepository) {
      return this.legacyCalculate(input);
    }
    const { matchRegion, regionalServiceType } = require('../utils/pricingRegion.util');
    const regions = await this.pricingRegionRepository.list();
    const airportCodes = new Set(regions.map(r => r.airport_iata).filter(Boolean));
    const originIata = input.originAirportIata || (airportCodes.has(input.originLocationCode) ? input.originLocationCode : null);
    const destinationIata = input.destinationAirportIata || (airportCodes.has(input.destinationLocationCode) ? input.destinationLocationCode : null);
    const origin = matchRegion(regions, input.originLat ?? input.origin?.lat, input.originLng ?? input.origin?.lng, originIata);
    const destination = matchRegion(regions, input.destinationLat ?? input.destination?.lat, input.destinationLng ?? input.destination?.lng, destinationIata);
    if (origin && destination && origin.code === destination.code && input.serviceTypeCode === SERVICE_TYPES.CITY_TRANSFER) {
      return this.legacyCalculate(input); // Same-region policy is intentionally unchanged in phase 1.
    }
    const inquiry = () => {
      logger.info('Regional fare inquiry', { originRegion: origin?.code ?? 'UNMATCHED',
        destinationRegion: destination?.code ?? 'UNMATCHED' });
      return new AppError('Fare inquiry required', { statusCode: 422, errorCode: 'INQUIRY_REQUIRED' });
    };
    if (!origin || !destination) throw inquiry();
    const serviceType = await this.resolveServiceType(regionalServiceType(origin, destination));
    const vehicleType = await this.vehicleRepository.findTypeByCode(input.vehicleTypeCode);
    if (!vehicleType) throw new AppError('Vehicle type not found', { statusCode: 400, errorCode: ERROR_CODES.VALIDATION_ERROR });
    // Approved additions live separately so neither the landing catalog nor
    // the flag-disabled legacy calculation gains any new fallback routes.
    const regionalFare = await this.pricingRegionRepository.findFare?.(
      origin.fare_location_code, destination.fare_location_code, vehicleType.code);
    if (regionalFare) {
      const quantity = input.vehicleCount ?? 1;
      const baseAmount = roundMoney(regionalFare.price * quantity);
      const priced = await this.appendPolicyChargeItems({
        chargeItems: [{ chargeType: CHARGE_TYPES.VEHICLE_BASE, description: `${vehicleType.code} ${serviceType.code}`,
          quantity, unitPrice: regionalFare.price, amount: baseAmount,
          referenceType: 'REGION_FARE', referenceId: regionalFare.id }],
        baseAmount, options: input.options ?? {}, serviceTypeCode: serviceType.code,
        scheduledPickupAt: input.scheduledPickupAt, customerFacing: true,
        vehicleTypeCode: vehicleType.code, vehicleCount: quantity,
        currency: regionalFare.currency,
      });
      const quote = { ...this.formatCalculateResponse({ ...priced, currency: regionalFare.currency }),
        pricingMode: 'REGION_FIXED', originRegion: origin.code, destinationRegion: destination.code };
      return this.pattayaAirportDistanceService ? this.pattayaAirportDistanceService.apply(quote,input,origin,destination) : quote;
    }
    const [o, d] = await Promise.all([
      this.locationRepository.findByCode(origin.fare_location_code),
      this.locationRepository.findByCode(destination.fare_location_code),
    ]);
    if (!o || !d) throw inquiry();
    try {
      const quote = await this.computeQuote({ serviceType, vehicleType, originLocationId: o.id,
        destinationLocationId: d.id, vehicleCount: input.vehicleCount ?? 1, options: input.options ?? {},
        scheduledPickupAt: input.scheduledPickupAt, customerFacing: true });
      // No nearest-route or C-distance fallback for a region-matched quote.
      const response = { ...this.formatCalculateResponse(quote), pricingMode: 'REGION_FIXED',
        originRegion: origin.code, destinationRegion: destination.code };
      return this.pattayaAirportDistanceService ? this.pattayaAirportDistanceService.apply(response,input,origin,destination) : response;
    } catch (err) {
      if (err.errorCode === ERROR_CODES.NOT_FOUND || o.id === d.id) throw inquiry();
      throw err;
    }
  }

  async legacyCalculate(input) {
    const serviceType = await this.serviceTypeRepository.findByCode(input.serviceTypeCode);
    if (!serviceType) {
      throw new AppError('Service type not found', {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        errorCode: ERROR_CODES.VALIDATION_ERROR,
      });
    }

    const vehicleType = await this.vehicleRepository.findTypeByCode(input.vehicleTypeCode);
    if (!vehicleType) {
      throw new AppError('Vehicle type not found', {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        errorCode: ERROR_CODES.VALIDATION_ERROR,
      });
    }

    try {
      const { origin, destination } = await this.resolveLocations(input);
      if (!origin || !destination) {
        throw new AppError('Origin or destination location not found', {
          statusCode: HTTP_STATUS.NOT_FOUND,
          errorCode: ERROR_CODES.NOT_FOUND,
        });
      }

      const quote = await this.computeQuote({
        serviceType,
        vehicleType,
        originLocationId: origin.id,
        destinationLocationId: destination.id,
        vehicleCount: input.vehicleCount ?? 1,
        options: input.options ?? {},
        scheduledPickupAt: input.scheduledPickupAt,
        customerFacing: true,
      });

      const coords = this.extractPricingCoordinates(input);
      const adjustment = coords
        ? this.distanceAdjustment(quote.route, coords, input.vehicleCount ?? 1)
        : null;
      return this.formatCalculateResponse(
        this.applyDistanceAdjustment(quote, adjustment, input.vehicleCount ?? 1),
      );
    } catch (err) {
      if (err?.errorCode === ERROR_CODES.NOT_FOUND) {
        const referenceQuote = await this.calculateReferenceRouteQuote(
          input,
          serviceType,
          vehicleType,
        );
        if (referenceQuote) return referenceQuote;
      }
      if (!this.shouldUseCityTransferDistanceFallback(err, input, serviceType)) {
        throw err;
      }
      return this.calculateCityTransferDistanceQuote(input, serviceType, vehicleType);
    }
  }
}

module.exports = PricingService;
module.exports.CUSTOMER_EXCLUDED_POLICY_TYPES = CUSTOMER_EXCLUDED_POLICY_TYPES;
module.exports.INCLUDED_POLICY_TYPES = INCLUDED_POLICY_TYPES;
