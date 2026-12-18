'use strict';

// All time bounds are bound constants. The query never returns individual rows.
// Both current queue and assignment events use a single statement snapshot.
const SQL = `
SELECT
 (SELECT COUNT(*) FROM booking_driver_assignments a
    JOIN bookings b ON b.id=a.booking_id
    WHERE a.deleted_at IS NULL AND b.deleted_at IS NULL
      AND a.assigned_at > ? AND a.assigned_at <= ?) AS assigned_count,
 COUNT(*) AS unassigned_count,
 COUNT(CASE WHEN pickup <= ? THEN 1 END) AS urgent_unassigned_count,
 COUNT(CASE WHEN waiting_since <= ? THEN 1 END) AS delayed_count,
 COUNT(CASE WHEN waiting_since IS NULL OR waiting_since > ? THEN 1 END) AS missing_clock,
 COUNT(CASE WHEN pickup IS NULL THEN 1 END) AS missing_pickup
FROM (
 SELECT b.scheduled_pickup_at AS pickup,
   (SELECT MAX(l.created_at) FROM booking_status_logs l
    WHERE l.booking_id=b.id AND l.to_status IN ('PENDING','OPEN','CONFIRMED')
      AND (l.from_status IS NULL OR l.from_status NOT IN ('PENDING','OPEN','CONFIRMED'))
      AND l.created_at >= COALESCE((SELECT MAX(r.unassigned_at)
        FROM booking_driver_assignments r WHERE r.booking_id=b.id AND r.deleted_at IS NULL),
        '1000-01-01 00:00:00')) AS waiting_since
 FROM bookings b
 WHERE b.status IN ('PENDING','OPEN','CONFIRMED')
 AND b.deleted_at IS NULL AND b.is_archived=0
 AND NOT EXISTS (SELECT 1 FROM booking_driver_assignments a
    WHERE a.booking_id=b.id AND a.is_active=1 AND a.deleted_at IS NULL)
) queue_rows`;

function timestamp(ms) {
  return new Date(ms).toISOString().slice(0,19).replace('T',' ');
}

async function readQueue(connection, end, eventOffsetMinutes) {
  // DATETIME defaults use the DB writer clock, pickup uses Bangkok wall time.
  if (!Number.isInteger(eventOffsetMinutes) || Math.abs(eventOffsetMinutes)>840) {
    throw new Error('unverified writer offset');
  }
  const clock = end + eventOffsetMinutes * 60000;
  const [rows] = await connection.execute({sql:SQL, timeout:3000}, [
    timestamp(clock-1800000), timestamp(clock), timestamp(end + (7 + 1) * 3600000),
    timestamp(clock-600000), timestamp(clock),
  ]);
  return rows[0];
}
module.exports = { readQueue };
