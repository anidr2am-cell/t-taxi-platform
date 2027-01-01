// A private email grants only status and one arrival per assignment.
// Bind to the current booking, recipient, meeting point and pickup window.
const { createHmac, timingSafeEqual } = require('node:crypto');
const { parseServiceDateTimeToMs } = require('../utils/serviceDateTime.util');
function pass(id,number,time,email,gate) {
  const ms=parseServiceDateTimeToMs(time);
  if (!id || !number || !email || !Number.isFinite(ms)) return null;
  return createHmac('sha256',require('../config/env').jwt.accessSecret)
    .update(JSON.stringify(['arrival-v1',String(id),number,ms,email.trim().toLowerCase(),gate])).digest('hex');
}
function valid(token,b,gate) {
  if (!/^arrival:[a-f0-9]{64}$/.test(token)) return false;
  const expected=pass(b.id,b.booking_number,b.scheduled_pickup_at,b.customer_email,gate);
  return !!expected && timingSafeEqual(Buffer.from(expected),Buffer.from(token.slice(8)));
}
module.exports={pass,valid};
