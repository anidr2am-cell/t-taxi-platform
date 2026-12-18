'use strict';
const {time}=require('./dispatchJournal.repository');

// UNKNOWN if a waiting booking has no decision for its current status cycle.
// An explicit deferral is different from a missing signal.
async function readV2(connection,end,offset) {
  if (!Number.isInteger(offset) || Math.abs(offset)>840) throw Error('unknown writer offset');
  const clock=end+offset*60000;
  const [[row]]=await connection.execute({timeout:3000,sql:`
    SELECT (SELECT COUNT(*) FROM booking_driver_assignments a
       JOIN bookings x ON x.id=a.booking_id WHERE x.deleted_at IS NULL
       AND a.deleted_at IS NULL AND a.assigned_at>? AND a.assigned_at<=?) AS assigned_count,
      COUNT(*) AS unassigned_count,
      COUNT(CASE WHEN b.scheduled_pickup_at<=? THEN 1 END) AS urgent_unassigned_count,
      COUNT(CASE WHEN b.scheduled_pickup_at IS NULL THEN 1 END) AS missing_pickup,
      COUNT(CASE WHEN e.decision='STARTED' AND e.dispatch_eligible_at<=? THEN 1 END) AS delayed_count,
      COUNT(CASE WHEN e.status_log_id IS NULL OR e.observed_utc>? OR e.dispatch_eligible_at>?
        OR l.to_status<>b.status OR l.created_at>? OR EXISTS (
          SELECT 1 FROM booking_driver_assignments prev WHERE prev.booking_id=b.id
          AND prev.deleted_at IS NULL AND prev.unassigned_at>l.created_at
        ) THEN 1 END) AS missing_clock
    FROM bookings b
    LEFT JOIN booking_status_logs l ON l.booking_id=b.id AND l.id=(
      SELECT MAX(latest.id) FROM booking_status_logs latest WHERE latest.booking_id=b.id)
    LEFT JOIN dispatch_eligibility e ON e.status_log_id=l.id AND e.booking_id=b.id
    WHERE b.status IN ('PENDING','OPEN','CONFIRMED') AND b.deleted_at IS NULL AND b.is_archived=0
      AND NOT EXISTS (SELECT 1 FROM booking_driver_assignments a
        WHERE a.booking_id=b.id AND a.is_active=1 AND a.deleted_at IS NULL)`},
  [time(clock-1800000),time(clock),time(end+8*3600000),time(end-600000),time(end),time(end),time(clock)]);
  return row;
}
module.exports={readV2};
