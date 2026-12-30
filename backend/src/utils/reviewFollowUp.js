'use strict';

// Only conclusive, permanent non-delivery permits a human follow-up.
// Never infer delivery from the in-app notification status.
const endMail = `FROM notifications rn
 LEFT JOIN notification_deliveries rd ON rd.notification_id=rn.id AND rd.channel='EMAIL'
 WHERE rn.booking_id=b.id AND rn.audience_role='CUSTOMER'
 AND (rn.type IN ('TRIP_ENDED','REVIEW_REQUESTED') OR
 (rn.type='TRIP_COMPLETED' AND JSON_UNQUOTE(JSON_EXTRACT(rn.payload,'$.tripEndedDirectly'))='true'))`;
const delivered = `rd.delivery_status='DELIVERED'
 OR EXISTS (SELECT 1 FROM notification_email_reviews ar WHERE ar.delivery_id=rd.id AND ar.action='ACCEPTED_CONFIRMED')
 OR EXISTS (SELECT 1 FROM notification_email_attempts ra WHERE ra.delivery_id=rd.id AND ra.outcome='ACCEPTED')`;
const failed = `((rd.delivery_status='FAILED' AND rd.last_error='PERMANENT_INVALID_RECIPIENT')
 OR (rd.delivery_status='SKIPPED' AND rd.last_error='PERMANENT_MISSING_ADDRESS'
 AND NOT EXISTS (SELECT 1 FROM notification_email_attempts ma WHERE ma.delivery_id=rd.id)))`;
const followUpSql = `CASE
 WHEN EXISTS (SELECT 1 FROM reviews rv WHERE rv.booking_id=b.id) THEN 'REVIEWED'
 WHEN EXISTS (SELECT 1 ${endMail} AND (${delivered})) THEN 'DELIVERED'
 WHEN NOT EXISTS (SELECT 1 ${endMail} AND ${failed}) THEN 'HOLD'
 WHEN EXISTS (SELECT 1 ${endMail} AND (NOT COALESCE((${failed}),0)
 OR EXISTS (SELECT 1 FROM notification_email_attempts ra WHERE ra.delivery_id=rd.id AND ra.outcome IN ('UNKNOWN','SENDING')))) THEN 'HOLD'
 WHEN JSON_VALUE(b.metadata,'$.reviewRequestEligibleAt') IS NULL OR b.is_archived=1 THEN 'HOLD'
 WHEN b.customer_user_id IS NOT NULL AND EXISTS (
 SELECT 1 FROM bookings other WHERE other.customer_user_id=b.customer_user_id AND other.id<>b.id
 AND other.deleted_at IS NULL AND (
 JSON_UNQUOTE(JSON_EXTRACT(other.metadata,'$.reviewRequest.optedOut'))='true'
 OR LEFT(JSON_VALUE(other.metadata,'$.reviewRequest.sentAt'),10)>=DATE_FORMAT(UTC_DATE()-INTERVAL 30 DAY,'%Y-%m-%d')
 OR EXISTS (SELECT 1 FROM notifications prev JOIN notification_deliveries pd ON pd.notification_id=prev.id
 WHERE prev.booking_id=other.id AND prev.audience_role='CUSTOMER' AND prev.type IN ('TRIP_ENDED','TRIP_COMPLETED','REVIEW_REQUESTED')
 AND pd.channel='EMAIL' AND pd.delivery_status='DELIVERED' AND pd.delivered_at>=NOW()-INTERVAL 30 DAY)
 )) THEN 'HOLD'
 ELSE 'MANUAL' END`;
module.exports = { followUpSql };
