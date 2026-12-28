'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createBookingSchema } = require('../src/validators/booking.validator');
const { normalizeMessengerType } = require('../src/utils/customerMessengerFields');
const BookingService = require('../src/services/booking.service');
const CONTACT_STATUS = require('../src/constants/contactStatus');

function payload(customer) {
  return {
    serviceTypeCode: 'AIRPORT_PICKUP',
    vehicleTypeCode: 'SEDAN',
    scheduledPickupAt: new Date(Date.now() + 86400000).toISOString(),
    origin: { lat: 13.69, lng: 100.75, address: 'BKK' },
    destination: { lat: 12.92, lng: 100.89, address: 'Pattaya' },
    passengers: { adults: 1 },
    customer: { name: 'Guest', ...customer },
  };
}

test('normalizes legacy messenger labels', () => {
  assert.equal(normalizeMessengerType('kakao talk'), 'KAKAO');
  assert.equal(normalizeMessengerType('line'), 'LINE');
  assert.equal(normalizeMessengerType('WhatsApp'), 'WHATSAPP');
  assert.equal(normalizeMessengerType('phone'), 'SMS');
});

test('requires a KakaoTalk phone but keeps the Kakao ID optional', () => {
  assert.ok(createBookingSchema.validate(payload({
    messengerType: 'KAKAO',
    messengerId: 'searchable-id',
  })).error);

  const phoneOnly = createBookingSchema.validate(payload({
    messengerType: 'KAKAO',
    phone: '+821012345678',
  }));
  assert.equal(phoneOnly.error, undefined);
  assert.equal(phoneOnly.value.customer.phone, '+821012345678');
  assert.equal(phoneOnly.value.customer.messengerId, undefined);

  const withId = createBookingSchema.validate(payload({
    messengerType: 'KAKAO',
    messengerId: 'searchable-id',
    phone: '+821012345678',
  }));
  assert.equal(withId.error, undefined);
  assert.equal(withId.value.customer.messengerId, 'searchable-id');
});

test('requires LINE fallback phone but permits missing ID', () => {
  const result = createBookingSchema.validate(payload({
    messengerType: 'LINE',
    messengerId: 'searchable-id',
  }));
  assert.ok(result.error);
  const valid = createBookingSchema.validate(payload({
    messengerType: 'LINE', messengerId: 'searchable-id', phone: '+821012345678',
  }));
  assert.equal(valid.error, undefined);
  assert.equal(valid.value.customer.phone, '+821012345678');
  assert.equal(createBookingSchema.validate(payload({messengerType: 'LINE', phone: '+821012345678'})).error, undefined);
});

test('requires messenger type and id as a pair', () => {
  assert.ok(createBookingSchema.validate(payload({ messengerType: 'LINE' })).error);
  assert.ok(createBookingSchema.validate(payload({ messengerId: 'line-id' })).error);
});

test('keeps legacy phone-only booking requests compatible during rollout', () => {
  const result = createBookingSchema.validate(payload({ phone: '0812345678' }));
  assert.equal(result.error, undefined);
  assert.equal(result.value.customer.phone, '0812345678');
});

test('requires international WhatsApp and SMS numbers', () => {
  for (const messengerType of ['WHATSAPP', 'SMS']) {
    assert.ok(createBookingSchema.validate(payload({
      messengerType,
      messengerId: '0812345678',
      phone: '0812345678',
    })).error);
    const valid = createBookingSchema.validate(payload({
      messengerType,
      messengerId: '+66812345678',
      phone: '+66812345678',
    }));
    assert.equal(valid.error, undefined);
  }
});

test('all preferred contact channels start unverified even when a phone exists', () => {
  const service = new BookingService(null, null, null, null, null, null, null);
  for (const messengerType of ['KAKAO', 'LINE', 'WHATSAPP', 'SMS']) {
    assert.equal(
      service.resolveInitialContactStatus({
        messengerType,
        phone: '+821012345678',
      }),
      CONTACT_STATUS.PENDING,
    );
  }
});
