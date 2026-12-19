const AppError = require('../utils/AppError');
const {normalizeMessengerType} = require('../utils/customerMessengerFields');

async function returnTrip(service, number, user, token) {
  const conn = await service.pool.getConnection();
  try {
    const row = await service.bookings.findGuestLookupBookingByNumber(conn, number);
    if (!row) throw new AppError('Booking is not accessible', {
      statusCode: 403, errorCode: 'BOOKING_NOT_ACCESSIBLE',
    });
    await service.bookingService.assertCustomerOrGuestAccess(conn, row, user, token);
    if (row.service_type_code !== 'AIRPORT_PICKUP' ||
        ['CANCELLED','NO_SHOW'].includes(row.status)) return {available:false};
    const [existing] = await conn.query(`
      SELECT 1 FROM bookings b JOIN service_types s ON b.service_type_id=s.id
      WHERE b.scheduled_pickup_at BETWEEN ? AND DATE_ADD(?, INTERVAL 14 DAY)
        AND b.deleted_at IS NULL AND b.is_archived=0 AND s.code='AIRPORT_DROPOFF'
        AND b.status NOT IN ('CANCELLED','NO_SHOW')
        AND (b.customer_user_id=? OR
             (LENGTH(?)>=8 AND b.customer_phone_digits=? AND b.customer_name=?))
      LIMIT 1`, [row.scheduled_pickup_at_text, row.scheduled_pickup_at_text,
        row.customer_user_id, row.customer_phone_digits, row.customer_phone_digits, row.customer_name]);
    if (existing.length) return {available:false};
    let m = row.metadata || {};
    if (typeof m === 'string') { try { m = JSON.parse(m) || {}; } catch { m = {}; } }
    const point = (key, code) => ({
      name:m[key+'Location']?.name || row[key+'_address'],
      address:row[key+'_address'], placeId:row[key+'_place_id'],
      lat:row[key+'_lat'], lng:row[key+'_lng'], code,
    });
    return {
      available:true,
      origin:point('destination',row.destination_location_code),
      destination:point('origin',row.origin_airport_iata || row.airport_iata || row.airport_code_custom || row.origin_location_code),
      adults:row.adults, children:row.children, infants:row.infants,
      luggage20:row.carriers_20_inch, luggage24:row.carriers_24_inch_plus,
      golfBags:row.golf_bags, specialLuggageCount:Number(row.special_items)||0,
      vehicle:row.vehicle_type_code, name:row.customer_name, phone:row.customer_phone,
      messengerType:normalizeMessengerType(m.messengerType), messengerId:m.messengerId,
    };
  } finally { conn.release(); }
}
module.exports = returnTrip;
