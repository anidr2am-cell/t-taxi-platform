const inThailand = require('../utils/thailand');
/**
 * validators/booking.validator.js
 */
const Joi = require('joi');
const SERVICE_TYPES = require('../constants/serviceTypes');
const VEHICLE_TYPES = require('../constants/vehicleTypes');
const BOOKING_STATUS = require('../constants/reservationStatus');
const { unicodeText, paginationQuery } = require('./common.validator');
const {
  FLIGHT_NUMBER_INVALID_MESSAGE,
  isValidFlightNumber,
  normalizeFlightNumber,
} = require('../utils/flightNumber.util');
const { marketingAttributionSchema } = require('../utils/marketingAttribution.util');
const {
  stripTransitionalMessengerPlaceholders,
  normalizeMessengerType,
} = require('../utils/customerMessengerFields');
const { CUSTOMER_PAYMENT_METHODS, TRANSFER_CURRENCIES } = require('../utils/customerPayment');

const luggageCountField = Joi.number().integer().min(0).default(0);
const nameSignTextField = Joi.string().trim().min(1).max(100);

function normalizeOptionalEmail(value) {
  if (value == null) return null;
  const normalized = String(value).trim();
  return normalized || null;
}

const optionalEmailField = Joi.string().max(255).allow(null, '').custom((value, helpers) => {
  const normalized = normalizeOptionalEmail(value);
  if (normalized == null) return null;
  const { error } = Joi.string().email().validate(normalized);
  if (error) return helpers.error('string.email');
  return normalized;
}).default(null);

function normalizeOptionalCountry(value) {
  if (value == null) return null;
  const normalized = String(value).trim();
  return normalized || null;
}

const optionalCountryField = Joi.string()
  .trim()
  .max(100)
  .allow(null)
  .empty('')
  .custom((value) => normalizeOptionalCountry(value))
  .default(null);

function validateStandardScheduledPickupAt(value, helpers) {
  const timestamp = Date.parse(value);
  if (Number.isNaN(timestamp)) {
    return helpers.error('date.format');
  }
  if (timestamp < Date.now()) {
    return helpers.message('scheduledPickupAt must be in the future');
  }
  return value;
}

function validateUrgentScheduledPickupAt(value, helpers) {
  const timestamp = Date.parse(value);
  if (Number.isNaN(timestamp)) {
    return helpers.error('date.format');
  }

  const now = Date.now();
  const maximum = now + (2 * 60 * 60 * 1000);
  if (timestamp < now) {
    return helpers.message('scheduledPickupAt must be in the future');
  }
  if (timestamp >= maximum) {
    return helpers.message('scheduledPickupAt must be within 2 hours for urgent booking');
  }

  return value;
}

const vehicleRecommendSchema = Joi.object({
  adults: Joi.number().integer().min(1).required(),
  children: luggageCountField,
  infants: luggageCountField,
  luggage20: luggageCountField,
  luggage24: luggageCountField,
  golfBags: luggageCountField,
  specialLuggageCount: luggageCountField,
});

const placeSchema = Joi.object({
  address: unicodeText({ max: 500 }),
  placeId: Joi.string().max(255).allow(null, ''),
  lat: Joi.number().required(),
  lng: Joi.number().required(),
  name: unicodeText({ max: 255, allowEmpty: true }).default(null),
}).custom((place, helpers) => inThailand(place.lat, place.lng)
  ? place : helpers.error('place.country')).messages({
  'place.country': 'Please select a location in Thailand',
});

const createBookingSchema = Joi.object({
  expectedSpecialPeriodSurcharge: Joi.number().min(0).max(5000000).precision(2).optional(),
  golf: require('./golf.validator').optional(),
  locale: Joi.string().valid('ko', 'en', 'zh', 'ja', 'th', 'ru', 'zh-TW').optional(),
  bookingMode: Joi.string().valid('STANDARD', 'URGENT').default('STANDARD'),
  serviceTypeCode: Joi.string().valid(...Object.values(SERVICE_TYPES)).required(),
  vehicleTypeCode: Joi.string().valid(...Object.values(VEHICLE_TYPES)).required(),
  vehicleCount: Joi.number().integer().min(1).max(5).default(1),
  scheduledPickupAt: Joi.string().isoDate().required().when('bookingMode', {
    is: 'URGENT',
    then: Joi.custom(validateUrgentScheduledPickupAt),
    otherwise: Joi.custom(validateStandardScheduledPickupAt),
  }),
  origin: placeSchema.required(),
  destination: placeSchema.required(),
  originAirportIata: Joi.string().length(3).uppercase().allow(null),
  destinationRegion: Joi.string().max(100).allow(null, ''),
  originLocationCode: Joi.string().max(50).allow(null, ''),
  destinationLocationCode: Joi.string().max(50).allow(null, ''),
  destinationAirportIata: Joi.string().length(3).uppercase().allow(null),
  passengers: Joi.object({
    adults: Joi.number().integer().min(1).required(),
    children: luggageCountField,
    infants: luggageCountField,
  }).required(),
  luggage: Joi.object({
    carriers20Inch: luggageCountField,
    carriers24InchPlus: luggageCountField,
    golfBags: luggageCountField,
    specialItems: unicodeText({ max: 500, allowEmpty: true }).default(null),
    specialLuggageCount: luggageCountField,
  }).default({}),
  options: Joi.object({
    nameSign: Joi.boolean().default(false),
    nameSignText: Joi.when('nameSign', {
      is: true,
      then: nameSignTextField.required(),
      otherwise: Joi.string().trim().max(100).allow(null, '').empty('').default(null),
    }),
    preferFemaleDriver: Joi.boolean().default(false),
  }).default({}),
  transfer: Joi.object({
    flightScheduledArrivalAt: Joi.string().isoDate().optional(),
    departure: Joi.object({scheduledAt:Joi.string().isoDate().required(),scheduledLocal:Joi.string().max(40).custom((v,h)=>Number.isFinite(Date.parse(v))?v:h.error('string.isoDate')).required(),airportCode:Joi.string().length(3).uppercase().allow(null)}).optional(),
    airportIata: Joi.string().length(3).uppercase().allow(null),
    flightNumber: Joi.string().max(20).allow(null).empty('').custom((value, helpers) => {
      const normalized = normalizeFlightNumber(value);
      if (normalized == null) return null;
      if (!isValidFlightNumber(normalized)) {
        return helpers.error('any.invalid');
      }
      return normalized;
    }).default(null).messages({
      'any.invalid': FLIGHT_NUMBER_INVALID_MESSAGE,
    }),
    golfCourseId: Joi.number().integer().positive().allow(null),
    golfRegion: Joi.string().max(50).allow(null, ''),
    driverIncluded: Joi.boolean().default(false),
  }).default({}),
  customer: Joi.object({
    name: unicodeText({ max: 100 }),
    email: optionalEmailField,
    phone: Joi.string().trim().max(30).allow(null, '').empty('').default(null),
    countryCode: optionalCountryField,
    messengerType: Joi.string().trim().min(1).max(30).optional(),
    messengerId: Joi.string().trim().min(1).max(100).optional(),
  }).required().custom((rawCustomer, helpers) => {
    const customer = stripTransitionalMessengerPlaceholders(rawCustomer);
    const suppliedType = customer.messengerType?.trim();
    const type = normalizeMessengerType(customer.messengerType);
    const id = customer.messengerId?.trim();
    // Keep phone-only requests from an already-open older web/app build working
    // while the new contact preference UI is rolled out. New clients require a
    // messenger selection before submission. Channel-specific requirements
    // below keep KAKAO phone-first while preserving legacy phone-only clients.
    if (suppliedType && !type) {
      return helpers.message('unsupported messengerType');
    }
    if (!type && !id) {
      if (!customer.phone?.trim()) return helpers.message('customer phone is required');
      return customer;
    }
    if (!type && id) {
      return helpers.message('messengerType is required when messengerId is supplied');
    }
    const phone = customer.phone?.trim();
    if (['KAKAO','LINE','WHATSAPP','WECHAT','TELEGRAM','SMS'].includes(type) && !/^\+[1-9]\d{6,14}$/.test(phone || '')) {
      return helpers.message('Selected messenger requires an international customer phone number');
    }
    if (!['KAKAO','LINE','WECHAT','TELEGRAM'].includes(type) && !id) {
      return helpers.message('messengerId is required for the selected messengerType');
    }
    if (['WHATSAPP', 'SMS'].includes(type) && !/^\+[1-9]\d{6,14}$/.test(id)) {
      return helpers.message('WhatsApp and phone contacts must use an international number');
    }
    if (customer.phone && !/^\+[1-9]\d{6,14}$/.test(customer.phone)) {
      return helpers.message('customer phone must use an international number');
    }
    return {
      ...customer,
      messengerType: type,
      ...(id ? { messengerId: id } : { messengerId: undefined }),
    };
  }),
  payment: Joi.object({
    method: Joi.string().valid(...Object.values(CUSTOMER_PAYMENT_METHODS)).default('PAY_DRIVER'),
    transferCurrency: Joi.when('method', {
      is: 'BANK_TRANSFER',
      then: Joi.string().valid(...Object.values(TRANSFER_CURRENCIES)).required(),
      otherwise: Joi.any().strip(),
    }),
  }).default({ method: 'PAY_DRIVER' }),
  additionalRequests: unicodeText({ max: 2000, allowEmpty: true }).default(null),
  specialRequests: unicodeText({ max: 2000, allowEmpty: true }).default(null),
  marketingAttribution: marketingAttributionSchema,
  couponId: Joi.number().integer().positive().optional(),
  mileageAmount: Joi.number().integer().min(0).optional(),
});

const updateBookingStatusSchema = Joi.object({
  status: Joi.string().valid(...Object.values(BOOKING_STATUS)).required(),
  reason: unicodeText({ max: 100, allowEmpty: true }).default(null),
  memo: unicodeText({ max: 500, allowEmpty: true }).default(null),
});

const cancelBookingSchema = Joi.object({
  guestAccessToken: Joi.string().trim().min(1).max(512).optional(),
  reason: unicodeText({ max: 100, allowEmpty: true }).default(null),
  memo: unicodeText({ max: 500, allowEmpty: true }).default(null),
});

const guestBookingLookupSchema = Joi.object({
  bookingNumber: Joi.string().trim().uppercase().pattern(/^TX\d{12}$/).required(),
  name: unicodeText({ max: 100 }).optional(),
  phone: Joi.string().trim().min(4).max(30).optional(),
}).xor('name', 'phone');

const guestBookingLookupByContactSchema = Joi.object({
  name: unicodeText({ max: 100 }).required(),
  phone: Joi.string().trim().min(4).max(30).required(),
});

const claimBookingSchema = Joi.object({
  bookingNumber: Joi.string().trim().uppercase().pattern(/^TX\d{12}$/).required(),
  guestAccessToken: Joi.string().trim().min(1).max(512).required(),
});

const customerBookingListQuerySchema = paginationQuery.keys({
  limit: Joi.number().integer().min(1).max(100).optional(),
});

module.exports = {
  vehicleRecommendSchema,
  createBookingSchema,
  updateBookingStatusSchema,
  cancelBookingSchema,
  guestBookingLookupSchema,
  guestBookingLookupByContactSchema,
  claimBookingSchema,
  customerBookingListQuerySchema,
  normalizeOptionalEmail,
  normalizeOptionalCountry,
};
