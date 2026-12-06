// Administrator editing of customer bookings must never turn them into manual calls.
const AppError = require('../utils/AppError');
const { assertNoPickupTimeConflict } = require('../policies/driverBookingConflictPolicy');
const { formatServiceDateTimeIso } = require('../utils/serviceDateTime.util');

const EDITABLE = new Set(['PENDING', 'OPEN', 'CONFIRMED', 'DRIVER_ASSIGNED']);
const fail = (message) => { throw new AppError(message, { statusCode: 409, errorCode: 'VALIDATION_ERROR' }); };

module.exports = async function updateCustomerBooking(service, conn, booking, input, actor) {
  if (!['ADMIN', 'SUPER_ADMIN'].includes(actor?.role)) throw new AppError('Forbidden', { statusCode: 403, errorCode: 'FORBIDDEN' });
  if (input.preserveFareConfirmed !== true) fail('Confirm preservation of the agreed booking fare');
  if (!EDITABLE.has(booking.status)) fail('Booking cannot be edited after the trip has started');
  if (input.payoutAmount !== undefined || input.paymentCollection !== undefined || input.customerChargeAmount !== undefined) {
    fail('Customer booking payment and settlement must be changed using their dedicated actions');
  }
  const repo = service.bookingRepository;
  const fields = await repo.findAdminManualBookingFieldsForUpdate(conn, booking.id);
  if (!fields) fail('Booking not found');
  if (input.customer?.customerUserId !== undefined && input.customer.customerUserId !== fields.customer_user_id) {
    fail('The booking owner cannot be replaced');
  }
  const c = input.customer ?? {};
  const customer = {
    customerUserId: fields.customer_user_id,
    customerName: c.name === undefined ? fields.customer_name : c.name.trim(),
    customerPhone: c.phone === undefined ? fields.customer_phone : (c.phone?.trim() || null),
    customerEmail: c.email === undefined ? fields.customer_email : (c.email?.trim() || null),
  };
  if (!customer.customerName || (fields.customer_phone && !customer.customerPhone)) fail('Customer name and existing phone are required');
  const serviceType = input.serviceTypeCode === undefined
    ? { id: fields.service_type_id, code: fields.service_type_code }
    : await service.pricingService.resolveServiceType(input.serviceTypeCode);
  const vehicleType = await service.vehicleRepository.findTypeByCode(input.vehicleTypeCode ?? fields.vehicle_type_code);
  if (!vehicleType) fail('Vehicle type not found');
  const oldPassengers = service.mapExistingAdminManualPassengers(await repo.findPassengersByBookingId(conn, booking.id));
  const oldLuggage = service.mapExistingAdminManualLuggage(await repo.findLuggageByBookingId(conn, booking.id));
  const passengers = service.resolveAdminManualPassengers(input.passengers, { existing: oldPassengers, partial: true });
  const luggage = service.resolveAdminManualLuggage(input.luggage, { existing: oldLuggage, partial: true });
  if (input.passengers || input.luggage || input.vehicleTypeCode) {
    const p = passengers ?? oldPassengers, l = luggage ?? oldLuggage;
    const recommendation = await service.vehicleRecommendationService.recommend({
      adults: p.adults, children: p.children, infants: p.infants,
      luggage20: l.carriers20Inch, luggage24: l.carriers24InchPlus,
      golfBags: l.golfBags, specialLuggageCount: input.luggage?.specialLuggageCount ?? (Number(l.specialItems) || (l.specialItems ? 1 : 0)),
    });
    if (!recommendation.selectableVehicles.includes(vehicleType.code)) fail('The selected vehicle cannot accommodate the passengers and luggage');
  }
  const pickupIso = input.scheduledPickupAt ?? formatServiceDateTimeIso(fields.scheduled_pickup_at);
  const pickup = service.formatThailandDateTime(pickupIso);
  const assignment = await repo.findActiveAssignmentForUpdate(conn, booking.id);
  if (assignment && (pickup !== service.formatThailandDateTime(formatServiceDateTimeIso(fields.scheduled_pickup_at)) || vehicleType.id !== fields.vehicle_type_id)) {
    if (!await service.driverRepository.findByIdForUpdate(conn, assignment.driver_id)) fail('Assigned driver not found');
    const rows = await service.driverRepository.findActiveAssignmentPickupsForConflict(conn, assignment.driver_id, booking.id);
    assertNoPickupTimeConflict(rows, pickup, { excludeBookingId: booking.id });
    if (vehicleType.id !== fields.vehicle_type_id) fail('Unassign the driver before changing vehicle type');
  }
  const metadata = service.parseBookingMetadata(await repo.findBookingMetadataForUpdate(conn, booking.id));
  const location = async (key, previous) => {
    const value = input[key];
    if (value === undefined) return previous;
    const sameNumber = (a, b) => (a == null && b == null) || (a != null && b != null && Number(a) === Number(b));
    if ((value.placeId ?? null) === (previous.placeId ?? null) && value.address === previous.address &&
        sameNumber(value.lat, previous.lat) && sameNumber(value.lng, previous.lng)) return value;
    const built = await service.buildLocationMetadata({ name: value.name, placeId: value.placeId });
    // Do not carry translated names belonging to the previous place.
    metadata[key + 'Location'] = built ?? { name: value.name?.trim() || value.address };
    return value;
  };
  const origin = await location('origin', { address: fields.origin_address, placeId: fields.origin_place_id, lat: fields.origin_lat, lng: fields.origin_lng });
  const destination = await location('destination', { address: fields.destination_address, placeId: fields.destination_place_id, lat: fields.destination_lat, lng: fields.destination_lng });
  const currentNameSign = await service.resolveAdminManualNameSignUpdate({}, fields);
  // Optional paid services retain their booked selection and charge items.
  if (input.nameSign !== undefined && input.nameSign !== currentNameSign.nameSign) fail('Paid options must retain their booked selection');
  if (input.preferFemaleDriver !== undefined && Boolean(input.preferFemaleDriver) !== Boolean(fields.prefer_female_driver)) fail('Paid options must retain their booked selection');
  const nameSignText = input.nameSignText === undefined ? fields.name_sign_text : (input.nameSignText?.trim() || null);
  if (currentNameSign.nameSign && !nameSignText) fail('The name to print on the sign is required');
  await repo.updateAdminManualBookingFields(conn, booking.id, {
    originAddress: service.resolvePlaceAddress(origin), originPlaceId: origin.placeId ?? null, originLat: origin.lat ?? null, originLng: origin.lng ?? null,
    destinationAddress: service.resolvePlaceAddress(destination), destinationPlaceId: destination.placeId ?? null, destinationLat: destination.lat ?? null, destinationLng: destination.lng ?? null,
    scheduledPickupAt: pickup, vehicleTypeId: vehicleType.id, serviceTypeId: serviceType.id,
    paymentStatus: fields.payment_status, paymentMethod: fields.payment_method,
    ...customer, nameSignText,
    specialRequests: input.memo === undefined ? fields.special_requests : (input.memo?.trim() || null),
    preferFemaleDriver: Boolean(fields.prefer_female_driver), metadata,
    totalAmount: booking.total_amount, commissionExempt: Boolean(booking.commission_exempt), updatedBy: actor.id,
  });
  if (passengers !== undefined) await repo.updatePassengers(conn, booking.id, passengers);
  if (luggage !== undefined) await repo.updateLuggage(conn, booking.id, luggage);
  const transfer = await repo.findTransferByBookingId(conn, booking.id);
  await service.persistAdminManualTransfer(conn, booking.id, input, { scheduledPickupAtIso: pickupIso, partial: true, existingTransfer: transfer });
  await repo.insertActivityLog(conn, booking.id, { activityType: 'BOOKING_UPDATED', actorUserId: actor.id, actorRole: actor.role,
    description: 'Administrator updated a customer booking; payment, fare, settlement and assignment retained',
    payload: { bookingNumber: booking.booking_number, changedFields: Object.keys(input), financialFieldsPreserved: true } });
  if (customer.customerPhone !== fields.customer_phone) {
    await conn.query("UPDATE bookings SET contact_status='PENDING', contact_verified_at=NULL WHERE id=?", [booking.id]);
  }
  await conn.commit();
  return { bookingNumber: booking.booking_number, status: booking.status, paymentMethod: fields.payment_method, paymentStatus: fields.payment_status };
};
