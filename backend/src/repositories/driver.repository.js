const database = require("../config/database");
const SCORING = require("../constants/driverAssignmentScoring");
const {
  PICKUP_CONFLICT_MIN_GAP_MINUTES,
  PICKUP_CONFLICT_MIN_GAP_SECONDS,
} = require("../policies/driverBookingConflictPolicy");
const {
  compatibleDriverVehicleIdSubquerySql,
} = require("../utils/vehicleMatchTier");

class DriverRepository {
  constructor(pool = database.pool) {
    this.pool = pool;
  }

  async listForAdminAssignment({ archived = false, driverId = null } = {}) {
    const [rows] = await this.pool.query(
      `
        SELECT
          d.id,
          labels.admin_alias, labels.messenger_name,
          d.name,
          d.phone,
          d.status,
          d.is_online,
          d.is_active,
          d.is_archived,
          d.archived_at,
          d.archive_reason,
          d.primary_vehicle_type_id,
          vt.code AS primary_vehicle_type_code,
          vt.name AS primary_vehicle_type_name,
          dv.id AS primary_vehicle_id,
          dv.plate_number AS primary_vehicle_plate,
          dv.model_name AS primary_vehicle_model,
          (
            SELECT DATE_FORMAT(MIN(vi.insurance_expires_on), '%Y-%m-%d') FROM driver_vehicles vi
            WHERE vi.driver_id=d.id AND vi.deleted_at IS NULL AND vi.is_active=1
          ) AS earliest_insurance_expiry,
          (
            SELECT COUNT(*) FROM driver_vehicles vi
            WHERE vi.driver_id=d.id AND vi.deleted_at IS NULL AND vi.is_active=1
              AND vi.insurance_expires_on IS NULL
          ) AS missing_insurance_dates,
          (
            SELECT GROUP_CONCAT(vs.plate_number SEPARATOR '|')
            FROM driver_vehicles vs
            WHERE vs.driver_id=d.id AND vs.deleted_at IS NULL
          ) AS search_vehicle_plates,
          (
            SELECT GROUP_CONCAT(DISTINCT vt2.code ORDER BY vt2.code SEPARATOR ',')
            FROM driver_vehicles dv2
            INNER JOIN vehicle_types vt2
              ON vt2.id = dv2.vehicle_type_id
             AND vt2.deleted_at IS NULL
            WHERE dv2.driver_id = d.id
              AND dv2.is_active = 1
              AND COALESCE(dv2.approval_status, 'APPROVED') = 'APPROVED'
              AND dv2.deleted_at IS NULL
          ) AS active_vehicle_type_codes,
          (
            SELECT COUNT(*)
            FROM booking_driver_assignments bda
            INNER JOIN bookings b ON b.id = bda.booking_id AND b.deleted_at IS NULL AND b.is_archived = 0
            WHERE bda.driver_id = d.id
              AND bda.is_active = 1
              AND bda.deleted_at IS NULL
              AND bda.status IN ('ASSIGNED', 'ACCEPTED')
              AND b.status IN ('DRIVER_ASSIGNED', 'ON_ROUTE', 'DRIVER_ARRIVED', 'PICKED_UP', 'SETTLEMENT_PENDING')
          ) AS active_assignment_count,
          (
            SELECT ROUND(AVG(r.rating), 1)
            FROM reviews r
            WHERE r.driver_id = d.id
              AND r.moderation_status = 'VISIBLE'
          ) AS average_rating,
          (
            SELECT COUNT(*)
            FROM reviews r
            WHERE r.driver_id = d.id
              AND r.moderation_status = 'VISIBLE'
          ) AS review_count,
          (
            SELECT al.action FROM audit_logs al
            WHERE al.entity_type = 'driver' AND al.entity_id = d.id
              AND al.action IN ('DRIVER_SUSPENDED','DRIVER_UNSUSPENDED')
            ORDER BY al.id DESC LIMIT 1
          ) AS suspension_action,
          (
            SELECT JSON_UNQUOTE(JSON_EXTRACT(al.payload, '$.reason')) FROM audit_logs al
            WHERE al.entity_type = 'driver' AND al.entity_id = d.id
              AND al.action IN ('DRIVER_SUSPENDED','DRIVER_UNSUSPENDED')
            ORDER BY al.id DESC LIMIT 1
          ) AS suspension_reason,
          (
            SELECT al.created_at FROM audit_logs al
            WHERE al.entity_type = 'driver' AND al.entity_id = d.id
              AND al.action IN ('DRIVER_SUSPENDED','DRIVER_UNSUSPENDED')
            ORDER BY al.id DESC LIMIT 1
          ) AS suspension_changed_at
        FROM drivers d
        LEFT JOIN admin_driver_labels labels ON labels.driver_id=d.id
        LEFT JOIN vehicle_types vt ON vt.id = d.primary_vehicle_type_id AND vt.deleted_at IS NULL
        LEFT JOIN driver_vehicles dv ON dv.driver_id = d.id
          AND dv.is_primary = 1
          AND dv.is_active = 1
          AND dv.deleted_at IS NULL
        WHERE d.deleted_at IS NULL
          AND d.is_archived = ?
          AND (? IS NULL OR d.id = ?)
        ORDER BY d.name ASC
      `,
      [archived ? 1 : 0, driverId, driverId],
    );
    return rows;
  }

  async listForCandidateEvaluation(scheduledPickupAt) {
    const [rows] = await this.pool.query(
      `
        SELECT
          d.id,
          d.name,
          d.phone,
          d.status,
          d.is_online,
          d.is_active,
          d.primary_vehicle_type_id,
          d.current_lat,
          d.current_lng,
          d.location_updated_at,
          d.location_recorded_at,
          u.is_active AS user_is_active,
          vt.code AS primary_vehicle_type_code,
          dv.id AS primary_vehicle_id,
          dv.vehicle_type_id,
          (
            SELECT COUNT(*)
            FROM booking_driver_assignments bda
            INNER JOIN bookings b ON b.id = bda.booking_id AND b.deleted_at IS NULL AND b.is_archived = 0
            WHERE bda.driver_id = d.id
              AND bda.is_active = 1
              AND bda.deleted_at IS NULL
              AND bda.status IN ('ASSIGNED', 'ACCEPTED')
              AND b.status IN ('DRIVER_ASSIGNED', 'ON_ROUTE', 'DRIVER_ARRIVED', 'PICKED_UP', 'SETTLEMENT_PENDING')
          ) AS active_assignment_count,
          (
            SELECT ROUND(AVG(r.rating), 1)
            FROM reviews r
            WHERE r.driver_id = d.id
              AND r.moderation_status = 'VISIBLE'
          ) AS average_rating,
          (
            SELECT COUNT(*)
            FROM booking_driver_assignments bda
            INNER JOIN bookings b ON b.id = bda.booking_id AND b.deleted_at IS NULL AND b.is_archived = 0
            WHERE bda.driver_id = d.id
              AND bda.deleted_at IS NULL
              AND DATE(bda.assigned_at) = CURDATE()
          ) AS assignments_today_count,
          (
            SELECT MAX(bda.assigned_at)
            FROM booking_driver_assignments bda
            WHERE bda.driver_id = d.id
              AND bda.deleted_at IS NULL
          ) AS last_assigned_at,
          (
            SELECT COUNT(*)
            FROM booking_driver_assignments bda
            INNER JOIN bookings b ON b.id = bda.booking_id AND b.deleted_at IS NULL AND b.is_archived = 0
            WHERE bda.driver_id = d.id
              AND bda.is_active = 1
              AND bda.deleted_at IS NULL
              AND bda.status IN ('ASSIGNED', 'ACCEPTED')
              AND b.status IN ('DRIVER_ASSIGNED', 'ON_ROUTE', 'DRIVER_ARRIVED', 'PICKED_UP', 'SETTLEMENT_PENDING')
              AND b.scheduled_pickup_at IS NOT NULL
              AND ? IS NOT NULL
              AND ABS(TIMESTAMPDIFF(MINUTE, b.scheduled_pickup_at, ?)) <= ?
          ) AS schedule_conflict_count
        FROM drivers d
        INNER JOIN users u ON u.id = d.user_id AND u.deleted_at IS NULL
        LEFT JOIN vehicle_types vt ON vt.id = d.primary_vehicle_type_id AND vt.deleted_at IS NULL
        LEFT JOIN driver_vehicles dv ON dv.driver_id = d.id
          AND dv.is_primary = 1
          AND dv.is_active = 1
          AND dv.deleted_at IS NULL
        WHERE d.deleted_at IS NULL
          AND d.is_archived = 0
        ORDER BY d.name ASC
      `,
      [
        scheduledPickupAt,
        scheduledPickupAt,
        Math.floor(SCORING.SCHEDULE_CONFLICT_WINDOW_MS / 60000),
      ],
    );
    return rows;
  }

  async findByIdForUpdate(conn, driverId) {
    const [rows] = await conn.query(
      `
        SELECT
          d.id,
          d.user_id,
          d.name,
          d.phone,
          d.status,
          d.is_online,
          d.is_active,
          d.is_archived
        FROM drivers d
        WHERE d.id = ? AND d.deleted_at IS NULL
        LIMIT 1
        FOR UPDATE
      `,
      [driverId],
    );
    return rows[0] || null;
  }

  async findByUserIdForUpdate(conn, userId) {
    const [rows] = await conn.query(
      `
        SELECT
          d.id,
          d.user_id,
          d.name,
          d.phone,
          d.status,
          d.is_online,
          d.is_active,
          d.last_seen_at,
          u.is_active AS user_is_active
        FROM drivers d
        INNER JOIN users u ON u.id = d.user_id AND u.deleted_at IS NULL
        WHERE d.user_id = ? AND d.deleted_at IS NULL AND d.is_archived = 0
        LIMIT 1
        FOR UPDATE
      `,
      [userId],
    );
    return rows[0] || null;
  }

  async updateOnlineState(conn, driverId, { isOnline, status }) {
    await conn.query(
      `
        UPDATE drivers
        SET is_online = ?,
            status = ?,
            last_seen_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND deleted_at IS NULL
      `,
      [isOnline ? 1 : 0, status, driverId],
    );
  }

  async updateSuspensionState(conn, driverId, { suspended, actorUserId }) {
    const [result] = await conn.query(
      `UPDATE drivers SET status = ?, is_online = 0, updated_by = ?,
         updated_at = CURRENT_TIMESTAMP WHERE id = ? AND deleted_at IS NULL`,
      [suspended ? "SUSPENDED" : "OFFLINE", actorUserId, driverId],
    );
    return result.affectedRows === 1;
  }

  async listAssignmentsForSuspension(
    executor,
    driverId,
    { forUpdate = false } = {},
  ) {
    const [rows] = await executor.query(
      `SELECT b.id AS booking_id, b.booking_number, b.status,
              b.scheduled_pickup_at, b.is_urgent_request,
              bda.id AS assignment_id, bda.status AS assignment_status,
              d.user_id AS driver_user_id
       FROM booking_driver_assignments bda
       INNER JOIN bookings b ON b.id = bda.booking_id
         AND b.deleted_at IS NULL AND b.is_archived = 0
       INNER JOIN drivers d ON d.id = bda.driver_id AND d.deleted_at IS NULL
       WHERE bda.driver_id = ? AND bda.is_active = 1
         AND bda.deleted_at IS NULL AND bda.status IN ('ASSIGNED','ACCEPTED')
         AND b.status IN ('DRIVER_ASSIGNED','ON_ROUTE','DRIVER_ARRIVED','PICKED_UP')
       ORDER BY b.booking_number ASC${forUpdate ? " FOR UPDATE" : ""}`,
      [driverId],
    );
    return rows;
  }

  async listSuspensionHistory(driverId) {
    const [rows] = await this.pool.query(
      `SELECT action, payload, created_at, user_id
       FROM audit_logs WHERE entity_type = 'driver' AND entity_id = ?
         AND action IN ('DRIVER_SUSPENDED','DRIVER_UNSUSPENDED')
       ORDER BY id DESC`,
      [driverId],
    );
    return rows;
  }

  async hasActiveJob(conn, driverId) {
    const [rows] = await conn.query(
      `
        SELECT 1
        FROM booking_driver_assignments bda
        INNER JOIN bookings b ON b.id = bda.booking_id AND b.deleted_at IS NULL AND b.is_archived = 0
        WHERE bda.driver_id = ?
          AND bda.is_active = 1
          AND bda.deleted_at IS NULL
          AND bda.status IN ('ASSIGNED', 'ACCEPTED')
          AND b.status IN ('DRIVER_ASSIGNED', 'ON_ROUTE', 'DRIVER_ARRIVED', 'PICKED_UP', 'SETTLEMENT_PENDING')
        LIMIT 1
      `,
      [driverId],
    );
    return rows.length > 0;
  }

  async findPrimaryVehicle(conn, driverId) {
    const [rows] = await conn.query(
      `
        SELECT id, vehicle_type_id, plate_number, model_name
        FROM driver_vehicles
        WHERE driver_id = ?
          AND is_primary = 1
          AND is_active = 1
          AND deleted_at IS NULL
        LIMIT 1
      `,
      [driverId],
    );
    return rows[0] || null;
  }

  async findMatchingVehicle(conn, driverId, vehicleTypeId) {
    const [rows] = await conn.query(
      `
        SELECT
          dv.id,
          dv.vehicle_type_id,
          dv.plate_number,
          dv.model_name,
          vt_driver.code AS vehicle_type_code,
          vt_driver.name AS vehicle_type_name,
          vt_driver.match_tier AS driver_match_tier,
          vt_booking.code AS booking_vehicle_type_code,
          vt_booking.match_tier AS booking_match_tier
        FROM driver_vehicles dv
        INNER JOIN vehicle_types vt_driver
          ON vt_driver.id = dv.vehicle_type_id
         AND vt_driver.deleted_at IS NULL
        INNER JOIN vehicle_types vt_booking
          ON vt_booking.id = ?
         AND vt_booking.deleted_at IS NULL
        WHERE dv.driver_id = ?
          AND dv.is_active = 1
          AND COALESCE(dv.approval_status, 'APPROVED') = 'APPROVED'
          AND dv.deleted_at IS NULL
          AND (
            dv.vehicle_type_id = vt_booking.id
            OR (
              vt_booking.match_tier IS NOT NULL
              AND vt_driver.match_tier IS NOT NULL
              AND vt_driver.match_tier >= vt_booking.match_tier
            )
          )
        ORDER BY
          CASE WHEN dv.vehicle_type_id = vt_booking.id THEN 0 ELSE 1 END,
          vt_driver.match_tier ASC,
          dv.is_primary DESC,
          dv.id ASC
        LIMIT 1
      `,
      [vehicleTypeId, driverId],
    );
    return rows[0] || null;
  }

  async listApprovedActiveVehicles(driverId) {
    const [rows] = await this.pool.query(
      `
        SELECT
          dv.id,
          dv.vehicle_type_id,
          dv.plate_number,
          dv.model_name,
          dv.is_primary,
          vt.code AS vehicle_type_code,
          vt.name AS vehicle_type_name,
          vt.match_tier
        FROM driver_vehicles dv
        INNER JOIN vehicle_types vt
          ON vt.id = dv.vehicle_type_id
         AND vt.deleted_at IS NULL
        WHERE dv.driver_id = ?
          AND dv.is_active = 1
          AND COALESCE(dv.approval_status, 'APPROVED') = 'APPROVED'
          AND dv.deleted_at IS NULL
        ORDER BY dv.is_primary DESC, vt.match_tier ASC, dv.id ASC
      `,
      [driverId],
    );
    return rows;
  }

  async findApprovedVehicleByIdForDriver(conn, driverId, vehicleId) {
    const executor = conn ?? this.pool;
    const [rows] = await executor.query(
      `
        SELECT
          dv.id,
          dv.driver_id,
          dv.vehicle_type_id,
          dv.plate_number,
          dv.model_name,
          vt.code AS vehicle_type_code,
          vt.name AS vehicle_type_name,
          vt.match_tier
        FROM driver_vehicles dv
        INNER JOIN vehicle_types vt
          ON vt.id = dv.vehicle_type_id
         AND vt.deleted_at IS NULL
        WHERE dv.id = ?
          AND dv.driver_id = ?
          AND dv.is_active = 1
          AND COALESCE(dv.approval_status, 'APPROVED') = 'APPROVED'
          AND dv.deleted_at IS NULL
        LIMIT 1
      `,
      [vehicleId, driverId],
    );
    return rows[0] || null;
  }

  async findCompatibleVehicleById(
    conn,
    driverId,
    vehicleId,
    bookingVehicleTypeId,
  ) {
    const [rows] = await conn.query(
      `
        SELECT
          dv.id,
          dv.vehicle_type_id,
          dv.plate_number,
          dv.model_name,
          vt_driver.code AS vehicle_type_code,
          vt_driver.name AS vehicle_type_name,
          vt_driver.match_tier AS driver_match_tier,
          vt_booking.code AS booking_vehicle_type_code,
          vt_booking.match_tier AS booking_match_tier
        FROM driver_vehicles dv
        INNER JOIN vehicle_types vt_driver
          ON vt_driver.id = dv.vehicle_type_id
         AND vt_driver.deleted_at IS NULL
        INNER JOIN vehicle_types vt_booking
          ON vt_booking.id = ?
         AND vt_booking.deleted_at IS NULL
        WHERE dv.id = ?
          AND dv.driver_id = ?
          AND dv.is_active = 1
          AND COALESCE(dv.approval_status, 'APPROVED') = 'APPROVED'
          AND dv.deleted_at IS NULL
          AND (
            dv.vehicle_type_id = vt_booking.id
            OR (
              vt_booking.match_tier IS NOT NULL
              AND vt_driver.match_tier IS NOT NULL
              AND vt_driver.match_tier >= vt_booking.match_tier
            )
          )
        LIMIT 1
      `,
      [bookingVehicleTypeId, vehicleId, driverId],
    );
    return rows[0] || null;
  }

  async listEligibleForOpenBooking(conn, vehicleTypeId, options = {}) {
    const executor = conn ?? this.pool;
    const excludeReleasedBookingId = options.excludeReleasedBookingId ?? null;
    const scheduledPickupAt = options.scheduledPickupAt ?? null;
    const [rows] = await executor.query(
      `
        SELECT
          d.id,
          d.user_id,
          d.name,
          d.status,
          d.is_online,
          d.is_active,
          u.is_active AS user_is_active,
          dv.id AS driver_vehicle_id,
          dv.vehicle_type_id
        FROM drivers d
        INNER JOIN users u ON u.id = d.user_id
          AND u.role = 'DRIVER'
          AND u.is_active = 1
          AND u.deleted_at IS NULL
        INNER JOIN driver_vehicles dv ON dv.id = ${compatibleDriverVehicleIdSubquerySql(
          {
            driverIdExpr: "d.id",
            bookingVehicleTypeIdParam: "?",
          },
        )}
        WHERE d.deleted_at IS NULL
          AND d.is_archived = 0
          AND d.is_active = 1
          AND d.is_online = 1
          AND d.status = 'AVAILABLE'
          AND NOT EXISTS (
            SELECT 1
            FROM booking_driver_assignments bda
            INNER JOIN bookings b ON b.id = bda.booking_id AND b.deleted_at IS NULL AND b.is_archived = 0
            WHERE bda.driver_id = d.id
              AND bda.is_active = 1
              AND bda.deleted_at IS NULL
              AND bda.status IN ('ASSIGNED', 'ACCEPTED')
              AND b.status IN ('DRIVER_ASSIGNED', 'ON_ROUTE', 'DRIVER_ARRIVED', 'PICKED_UP', 'SETTLEMENT_PENDING')
              AND (
                ? IS NULL
                OR b.scheduled_pickup_at IS NULL
                OR ABS(TIMESTAMPDIFF(SECOND, b.scheduled_pickup_at, ?)) <= ?
              )
          )
          AND (
            ? IS NULL
            OR NOT EXISTS (
              SELECT 1
              FROM booking_driver_assignments released_bda
              WHERE released_bda.booking_id = ?
                AND released_bda.driver_id = d.id
                AND released_bda.is_active = 0
                AND released_bda.deleted_at IS NULL
                AND released_bda.assignment_reason = 'DRIVER_RELEASED_ASSIGNMENT'
            )
          )
        ORDER BY d.last_seen_at DESC, d.id ASC
      `,
      [
        vehicleTypeId,
        scheduledPickupAt,
        scheduledPickupAt,
        PICKUP_CONFLICT_MIN_GAP_SECONDS,
        excludeReleasedBookingId,
        excludeReleasedBookingId,
      ],
    );
    return rows;
  }

  async findById(driverId) {
    const [rows] = await this.pool.query(
      `
        SELECT id, user_id, name, phone, status, is_online, is_active
        FROM drivers
        WHERE id = ? AND deleted_at IS NULL
        LIMIT 1
      `,
      [driverId],
    );
    return rows[0] || null;
  }

  async findByUserId(userId) {
    const [rows] = await this.pool.query(
      `
        SELECT
          d.id,
          d.user_id,
          d.name,
          d.phone,
          d.status,
          d.is_online,
          d.is_active,
          d.last_seen_at,
          u.is_active AS user_is_active,
          (
            SELECT COUNT(*)
            FROM booking_driver_assignments bda
            INNER JOIN bookings b ON b.id = bda.booking_id AND b.deleted_at IS NULL AND b.is_archived = 0
            WHERE bda.driver_id = d.id
              AND bda.is_active = 1
              AND bda.deleted_at IS NULL
              AND bda.status IN ('ASSIGNED', 'ACCEPTED')
              AND b.status IN ('DRIVER_ASSIGNED', 'ON_ROUTE', 'DRIVER_ARRIVED', 'PICKED_UP', 'SETTLEMENT_PENDING')
          ) AS active_job_count,
          (
            SELECT COUNT(*)
            FROM driver_vehicles dv
            WHERE dv.driver_id = d.id
              AND dv.is_active = 1
              AND dv.deleted_at IS NULL
          ) AS active_vehicle_count
        FROM drivers d
        INNER JOIN users u ON u.id = d.user_id AND u.deleted_at IS NULL
        WHERE d.user_id = ? AND d.deleted_at IS NULL AND d.is_archived = 0
        LIMIT 1
      `,
      [userId],
    );
    return rows[0] || null;
  }

  async findArchiveCandidatesForUpdate(conn, driverIds) {
    if (!driverIds.length) return [];
    const placeholders = driverIds.map(() => "?").join(", ");
    const [rows] = await conn.query(
      `
        SELECT
          d.id,
          d.user_id,
          d.name,
          d.status,
          d.is_online,
          d.is_active,
          d.is_archived,
          d.archive_reason,
          (
            SELECT COUNT(*)
            FROM booking_driver_assignments bda
            WHERE bda.driver_id = d.id
              AND bda.deleted_at IS NULL
          ) AS assignment_count,
          (
            SELECT COUNT(*)
            FROM booking_driver_assignments bda
            INNER JOIN bookings b ON b.id = bda.booking_id
              AND b.deleted_at IS NULL
              AND b.is_archived = 0
            WHERE bda.driver_id = d.id
              AND bda.is_active = 1
              AND bda.deleted_at IS NULL
              AND bda.status IN ('ASSIGNED', 'ACCEPTED')
              AND b.status IN ('DRIVER_ASSIGNED', 'ON_ROUTE', 'DRIVER_ARRIVED', 'PICKED_UP', 'SETTLEMENT_PENDING')
          ) AS active_assignment_count,
          (
            SELECT COUNT(*)
            FROM bookings b
            WHERE b.driver_id = d.id
              AND b.deleted_at IS NULL
              AND b.status IN ('COMPLETED', 'SETTLEMENT_PENDING')
          ) AS completed_trip_count,
          (
            SELECT COUNT(*)
            FROM bookings b
            WHERE b.driver_id = d.id
              AND b.deleted_at IS NULL
              AND b.commission_status IS NOT NULL
              AND b.commission_status <> 'NOT_DUE_YET'
          ) AS settlement_count,
          (
            SELECT COUNT(*)
            FROM reviews r
            WHERE r.driver_id = d.id
          ) AS review_count,
          (
            SELECT COUNT(*)
            FROM driver_vehicles dv
            WHERE dv.driver_id = d.id
              AND dv.deleted_at IS NULL
          ) AS vehicle_count
        FROM drivers d
        WHERE d.id IN (${placeholders})
          AND d.deleted_at IS NULL
        FOR UPDATE
      `,
      driverIds,
    );
    return rows;
  }

  async archiveDrivers(conn, driverIds, { actorUserId, reason }) {
    if (!driverIds.length) return 0;
    const placeholders = driverIds.map(() => "?").join(", ");
    const [result] = await conn.query(
      `
        UPDATE drivers
        SET
          is_archived = 1,
          archived_at = CURRENT_TIMESTAMP,
          archived_by = ?,
          archive_reason = ?,
          is_online = 0,
          status = 'OFFLINE',
          updated_at = CURRENT_TIMESTAMP
        WHERE id IN (${placeholders})
          AND deleted_at IS NULL
      `,
      [actorUserId, reason, ...driverIds],
    );
    return result.affectedRows;
  }

  async restoreDriver(conn, driverId, { actorUserId }) {
    const [result] = await conn.query(
      `
        UPDATE drivers
        SET
          is_archived = 0,
          archived_at = NULL,
          archived_by = NULL,
          archive_reason = NULL,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
          AND deleted_at IS NULL
      `,
      [driverId],
    );
    return result.affectedRows;
  }

  async insertAuditLog(conn, { userId, action, driverId, payload }) {
    await conn.query(
      `
        INSERT INTO audit_logs (user_id, action, entity_type, entity_id, payload)
        VALUES (?, ?, 'driver', ?, ?)
      `,
      [userId, action, driverId, JSON.stringify(payload ?? {})],
    );
  }

  async findActiveAssignmentPickupsForConflict(
    conn,
    driverId,
    excludeBookingId = null,
  ) {
    const params = [driverId];
    let excludeSql = "";
    if (excludeBookingId != null) {
      excludeSql = "AND b.id <> ?";
      params.push(excludeBookingId);
    }
    const [rows] = await conn.query(
      `
        SELECT
          b.id,
          b.booking_number,
          b.scheduled_pickup_at
        FROM booking_driver_assignments bda
        INNER JOIN bookings b ON b.id = bda.booking_id
          AND b.deleted_at IS NULL
          AND b.is_archived = 0
        WHERE bda.driver_id = ?
          AND bda.is_active = 1
          AND bda.deleted_at IS NULL
          AND bda.status IN ('ASSIGNED', 'ACCEPTED')
          AND b.status IN ('DRIVER_ASSIGNED', 'ON_ROUTE', 'DRIVER_ARRIVED', 'PICKED_UP', 'SETTLEMENT_PENDING')
          ${excludeSql}
      `,
      params,
    );
    return rows;
  }

  async findProfileByUserId(userId) {
    const [rows] = await this.pool.query(
      `
        SELECT
          d.id AS driver_id,
          d.user_id,
          d.name,
          d.phone,
          d.status,
          d.is_active,
          u.email,
          u.phone AS user_phone,
          up.display_name,
          up.avatar_url,
          dv.id AS vehicle_id,
          dv.plate_number,
          dv.model_name,
          dv.color,
          vt.id AS vehicle_type_id,
          vt.code AS vehicle_type_code,
          vt.name AS vehicle_type_name,
          da.id AS application_id,
          da.vehicle_year,
          (
            SELECT f.id
            FROM driver_application_files daf
            INNER JOIN files f ON f.id = daf.file_id AND f.deleted_at IS NULL
            WHERE daf.driver_application_id = da.id
              AND daf.category = 'DRIVER_VEHICLE_PHOTO'
            ORDER BY daf.sort_order ASC, f.id ASC
            LIMIT 1
          ) AS vehicle_photo_file_id
        FROM drivers d
        INNER JOIN users u ON u.id = d.user_id AND u.deleted_at IS NULL
        LEFT JOIN user_profiles up ON up.user_id = d.user_id AND up.deleted_at IS NULL
        LEFT JOIN driver_vehicles dv ON dv.driver_id = d.id
          AND dv.is_primary = 1
          AND dv.is_active = 1
          AND dv.deleted_at IS NULL
        LEFT JOIN vehicle_types vt ON vt.id = dv.vehicle_type_id AND vt.deleted_at IS NULL
        LEFT JOIN driver_applications da ON da.approved_driver_id = d.id
          AND da.status = 'APPROVED'
          AND da.deleted_at IS NULL
        WHERE d.user_id = ?
          AND d.deleted_at IS NULL
          AND d.is_archived = 0
        LIMIT 1
      `,
      [userId],
    );
    return rows[0] || null;
  }

  async findProfileByUserIdForUpdate(conn, userId) {
    const [rows] = await conn.query(
      `
        SELECT
          d.id,
          d.user_id,
          d.name,
          d.phone,
          d.primary_vehicle_type_id,
          u.email,
          u.phone AS user_phone,
          up.id AS profile_id,
          up.avatar_url,
          dv.id AS vehicle_id,
          dv.vehicle_type_id,
          dv.plate_number,
          dv.model_name,
          dv.color,
          da.id AS application_id,
          da.vehicle_year
        FROM drivers d
        INNER JOIN users u ON u.id = d.user_id AND u.deleted_at IS NULL
        LEFT JOIN user_profiles up ON up.user_id = d.user_id AND up.deleted_at IS NULL
        LEFT JOIN driver_vehicles dv ON dv.driver_id = d.id
          AND dv.is_primary = 1
          AND dv.is_active = 1
          AND dv.deleted_at IS NULL
        LEFT JOIN driver_applications da ON da.approved_driver_id = d.id
          AND da.status = 'APPROVED'
          AND da.deleted_at IS NULL
        WHERE d.user_id = ?
          AND d.deleted_at IS NULL
          AND d.is_archived = 0
        LIMIT 1
        FOR UPDATE
      `,
      [userId],
    );
    return rows[0] || null;
  }

  async updateSelfProfile(
    conn,
    { driverId, userId, name, phone, actorUserId },
  ) {
    await conn.query(
      `
        UPDATE drivers
        SET name = ?, phone = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND deleted_at IS NULL
      `,
      [name, phone, actorUserId, driverId],
    );
    await conn.query(
      `
        UPDATE users
        SET phone = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND deleted_at IS NULL
      `,
      [phone, userId],
    );
    if (name) {
      const [existing] = await conn.query(
        `SELECT id FROM user_profiles WHERE user_id = ? AND deleted_at IS NULL LIMIT 1`,
        [userId],
      );
      if (existing[0]) {
        await conn.query(
          `
            UPDATE user_profiles
            SET display_name = ?, updated_at = CURRENT_TIMESTAMP
            WHERE user_id = ? AND deleted_at IS NULL
          `,
          [name, userId],
        );
      } else {
        await conn.query(
          `INSERT INTO user_profiles (user_id, display_name) VALUES (?, ?)`,
          [userId, name],
        );
      }
    }
  }

  async updatePrimaryVehicle(
    conn,
    {
      vehicleId,
      driverId,
      vehicleTypeId,
      plateNumber,
      modelName,
      color,
      actorUserId,
    },
  ) {
    await conn.query(
      `
        UPDATE driver_vehicles
        SET
          vehicle_type_id = ?,
          plate_number = ?,
          model_name = ?,
          color = ?,
          updated_by = ?,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND driver_id = ? AND deleted_at IS NULL
      `,
      [
        vehicleTypeId,
        plateNumber,
        modelName,
        color,
        actorUserId,
        vehicleId,
        driverId,
      ],
    );
    await conn.query(
      `
        UPDATE drivers
        SET primary_vehicle_type_id = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND deleted_at IS NULL
      `,
      [vehicleTypeId, actorUserId, driverId],
    );
  }

  async insertPrimaryVehicle(
    conn,
    { driverId, vehicleTypeId, plateNumber, modelName, color, actorUserId },
  ) {
    const [result] = await conn.query(
      `
        INSERT INTO driver_vehicles (
          driver_id, vehicle_type_id, plate_number, model_name, color,
          is_primary, is_active, created_by, updated_by
        ) VALUES (?, ?, ?, ?, ?, 1, 1, ?, ?)
      `,
      [
        driverId,
        vehicleTypeId,
        plateNumber,
        modelName,
        color,
        actorUserId,
        actorUserId,
      ],
    );
    await conn.query(
      `
        UPDATE drivers
        SET primary_vehicle_type_id = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND deleted_at IS NULL
      `,
      [vehicleTypeId, actorUserId, driverId],
    );
    return result.insertId;
  }

  async updateApplicationVehicleYear(conn, applicationId, vehicleYear) {
    await conn.query(
      `
        UPDATE driver_applications
        SET vehicle_year = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND deleted_at IS NULL
      `,
      [vehicleYear, applicationId],
    );
  }

  async updateAvatarUrl(conn, userId, avatarUrl) {
    const [existing] = await conn.query(
      `SELECT id FROM user_profiles WHERE user_id = ? AND deleted_at IS NULL LIMIT 1`,
      [userId],
    );
    if (existing[0]) {
      await conn.query(
        `
          UPDATE user_profiles
          SET avatar_url = ?, updated_at = CURRENT_TIMESTAMP
          WHERE user_id = ? AND deleted_at IS NULL
        `,
        [avatarUrl, userId],
      );
    } else {
      await conn.query(
        `INSERT INTO user_profiles (user_id, avatar_url) VALUES (?, ?)`,
        [userId, avatarUrl],
      );
    }
  }

  async findAvatarFileByUserId(userId) {
    const [rows] = await this.pool.query(
      `
        SELECT f.id, f.file_path, f.mime_type, f.original_filename
        FROM files f
        WHERE f.entity_type = 'DRIVER_AVATAR'
          AND f.entity_id = ?
          AND f.deleted_at IS NULL
        ORDER BY f.id DESC
        LIMIT 1
      `,
      [userId],
    );
    return rows[0] || null;
  }

  async findVehiclePhotoFileByDriverId(driverId) {
    const [rows] = await this.pool.query(
      `
        SELECT f.id, f.file_path, f.mime_type, f.original_filename
        FROM driver_applications da
        INNER JOIN driver_application_files daf
          ON daf.driver_application_id = da.id
         AND daf.category = 'DRIVER_VEHICLE_PHOTO'
        INNER JOIN files f ON f.id = daf.file_id AND f.deleted_at IS NULL
        WHERE da.approved_driver_id = ?
          AND da.status = 'APPROVED'
          AND da.deleted_at IS NULL
        ORDER BY daf.sort_order ASC, f.id DESC
        LIMIT 1
      `,
      [driverId],
    );
    return rows[0] || null;
  }

  async listVehiclesByDriverId(driverId) {
    const [rows] = await this.pool.query(
      `
        SELECT
          dv.id,
          dv.driver_id,
          dv.vehicle_type_id,
          dv.plate_number,
          dv.model_name,
          dv.color,
          DATE_FORMAT(dv.insurance_expires_on, '%Y-%m-%d') AS insurance_expires_on,
          dv.is_primary,
          dv.is_active,
          COALESCE(dv.approval_status, 'APPROVED') AS approval_status,
          dv.rejection_reason,
          dv.created_at,
          dv.updated_at,
          vt.code AS vehicle_type_code,
          vt.name AS vehicle_type_name,
          (
            SELECT COUNT(*)
            FROM driver_vehicle_files dvf
            WHERE dvf.driver_vehicle_id = dv.id
              AND dvf.category = 'DRIVER_VEHICLE_PHOTO'
          ) AS photo_count,
          (
            SELECT COUNT(*)
            FROM driver_vehicle_files dvf
            WHERE dvf.driver_vehicle_id = dv.id
              AND dvf.category = 'DRIVER_INSURANCE_CERTIFICATE'
          ) AS insurance_count,
          (
            SELECT COUNT(*)
            FROM driver_vehicle_files dvf
            WHERE dvf.driver_vehicle_id = dv.id
              AND dvf.category = 'DRIVER_VEHICLE_REGISTRATION'
          ) AS registration_count,
          (
            SELECT COUNT(*)
            FROM driver_vehicle_files dvf
            WHERE dvf.driver_vehicle_id = dv.id
              AND dvf.category = 'DRIVER_TAX_CERTIFICATE'
          ) AS tax_count
        FROM driver_vehicles dv
        INNER JOIN vehicle_types vt ON vt.id = dv.vehicle_type_id AND vt.deleted_at IS NULL
        WHERE dv.driver_id = ?
          AND dv.deleted_at IS NULL
        ORDER BY dv.is_primary DESC, dv.id DESC
      `,
      [driverId],
    );
    return rows;
  }

  async findVehicleByIdForDriver(driverId, vehicleId) {
    const [rows] = await this.pool.query(
      `
        SELECT
          dv.id,
          dv.driver_id,
          dv.vehicle_type_id,
          dv.plate_number,
          dv.model_name,
          dv.color,
          dv.is_primary,
          dv.is_active,
          COALESCE(dv.approval_status, 'APPROVED') AS approval_status,
          dv.rejection_reason,
          dv.created_at,
          dv.updated_at,
          vt.code AS vehicle_type_code,
          vt.name AS vehicle_type_name,
          (
            SELECT COUNT(*)
            FROM driver_vehicle_files dvf
            WHERE dvf.driver_vehicle_id = dv.id
              AND dvf.category = 'DRIVER_VEHICLE_PHOTO'
          ) AS photo_count,
          (
            SELECT COUNT(*)
            FROM driver_vehicle_files dvf
            WHERE dvf.driver_vehicle_id = dv.id
              AND dvf.category = 'DRIVER_INSURANCE_CERTIFICATE'
          ) AS insurance_count,
          (
            SELECT COUNT(*)
            FROM driver_vehicle_files dvf
            WHERE dvf.driver_vehicle_id = dv.id
              AND dvf.category = 'DRIVER_VEHICLE_REGISTRATION'
          ) AS registration_count,
          (
            SELECT COUNT(*)
            FROM driver_vehicle_files dvf
            WHERE dvf.driver_vehicle_id = dv.id
              AND dvf.category = 'DRIVER_TAX_CERTIFICATE'
          ) AS tax_count
        FROM driver_vehicles dv
        INNER JOIN vehicle_types vt ON vt.id = dv.vehicle_type_id AND vt.deleted_at IS NULL
        WHERE dv.id = ?
          AND dv.driver_id = ?
          AND dv.deleted_at IS NULL
        LIMIT 1
      `,
      [vehicleId, driverId],
    );
    return rows[0] || null;
  }

  async findVehicleByPlateForUpdate(conn, plateNumber) {
    const [rows] = await conn.query(
      `
        SELECT id, driver_id, plate_number, is_active, approval_status
        FROM driver_vehicles
        WHERE plate_number = ?
          AND deleted_at IS NULL
        LIMIT 1
        FOR UPDATE
      `,
      [plateNumber],
    );
    return rows[0] || null;
  }

  async insertPendingVehicle(
    conn,
    { driverId, vehicleTypeId, plateNumber, modelName, color, actorUserId },
  ) {
    const [result] = await conn.query(
      `
        INSERT INTO driver_vehicles (
          driver_id, vehicle_type_id, plate_number, model_name, color,
          is_primary, is_active, approval_status, created_by, updated_by
        ) VALUES (?, ?, ?, ?, ?, 0, 0, 'PENDING', ?, ?)
      `,
      [
        driverId,
        vehicleTypeId,
        plateNumber,
        modelName,
        color,
        actorUserId,
        actorUserId,
      ],
    );
    return result.insertId;
  }

  async insertVehicleFile(conn, { vehicleId, fileId, category, sortOrder }) {
    await conn.query(
      `
        INSERT INTO driver_vehicle_files (
          driver_vehicle_id, file_id, category, sort_order
        ) VALUES (?, ?, ?, ?)
      `,
      [vehicleId, fileId, category, sortOrder ?? 0],
    );
  }

  async listVehiclesForAdmin(filters, pagination) {
    const where = ["dv.deleted_at IS NULL"];
    const params = [];

    if (filters.status) {
      where.push("dv.approval_status = ?");
      params.push(filters.status);
    }
    if (filters.search) {
      where.push(`(
        d.name LIKE ?
        OR ${require('./adminDriverLabels').match('d')}
        OR dv.plate_number LIKE ?
        OR vt.code LIKE ?
        OR vt.name LIKE ?
      )`);
      const like = `%${filters.search}%`;
      params.push(...Array(7).fill(like));
    }

    const whereSql = `WHERE ${where.join(" AND ")}`;
    const [countRows] = await this.pool.query(
      `
        SELECT COUNT(*) AS total
        FROM driver_vehicles dv
        INNER JOIN drivers d ON d.id = dv.driver_id AND d.deleted_at IS NULL
        INNER JOIN vehicle_types vt ON vt.id = dv.vehicle_type_id AND vt.deleted_at IS NULL
        ${whereSql}
      `,
      params,
    );

    const [rows] = await this.pool.query(
      `
        SELECT
          dv.id,
          dv.driver_id,
          d.user_id AS driver_user_id,
          d.name AS driver_name,
          d.phone AS driver_phone,
          dv.vehicle_type_id,
          vt.code AS vehicle_type_code,
          vt.name AS vehicle_type_name,
          dv.plate_number,
          dv.model_name,
          dv.color,
          dv.is_primary,
          dv.is_active,
          COALESCE(dv.approval_status, 'APPROVED') AS approval_status,
          dv.rejection_reason,
          dv.created_at,
          dv.updated_at,
          (
            SELECT COALESCE(
              JSON_ARRAYAGG(
                JSON_OBJECT(
                  'id', f.id,
                  'category', dvf.category,
                  'sortOrder', dvf.sort_order,
                  'originalFilename', f.original_filename,
                  'mimeType', f.mime_type,
                  'fileSize', f.file_size,
                  'url', CONCAT('/api/v1/admin/driver-vehicles/', dv.id, '/files/', f.id)
                )
              ),
              JSON_ARRAY()
            )
            FROM driver_vehicle_files dvf
            INNER JOIN files f ON f.id = dvf.file_id AND f.deleted_at IS NULL
            WHERE dvf.driver_vehicle_id = dv.id
          ) AS files_json
        FROM driver_vehicles dv
        INNER JOIN drivers d ON d.id = dv.driver_id AND d.deleted_at IS NULL
        INNER JOIN vehicle_types vt ON vt.id = dv.vehicle_type_id AND vt.deleted_at IS NULL
        ${whereSql}
        ORDER BY dv.created_at DESC, dv.id DESC
        LIMIT ? OFFSET ?
      `,
      [...params, pagination.limit, pagination.offset],
    );

    return {
      items: rows,
      total: Number(countRows[0]?.total ?? 0),
    };
  }

  async findVehicleByIdForAdmin(vehicleId) {
    const [rows] = await this.pool.query(
      `
        SELECT
          dv.id,
          dv.driver_id,
          d.user_id AS driver_user_id,
          d.name AS driver_name,
          d.phone AS driver_phone,
          dv.vehicle_type_id,
          vt.code AS vehicle_type_code,
          vt.name AS vehicle_type_name,
          dv.plate_number,
          dv.model_name,
          dv.color,
          dv.is_primary,
          dv.is_active,
          COALESCE(dv.approval_status, 'APPROVED') AS approval_status,
          dv.rejection_reason,
          dv.created_at,
          dv.updated_at,
          (
            SELECT COALESCE(
              JSON_ARRAYAGG(
                JSON_OBJECT(
                  'id', f.id,
                  'category', dvf.category,
                  'sortOrder', dvf.sort_order,
                  'originalFilename', f.original_filename,
                  'mimeType', f.mime_type,
                  'fileSize', f.file_size,
                  'url', CONCAT('/api/v1/admin/driver-vehicles/', dv.id, '/files/', f.id)
                )
              ),
              JSON_ARRAY()
            )
            FROM driver_vehicle_files dvf
            INNER JOIN files f ON f.id = dvf.file_id AND f.deleted_at IS NULL
            WHERE dvf.driver_vehicle_id = dv.id
          ) AS files_json
        FROM driver_vehicles dv
        INNER JOIN drivers d ON d.id = dv.driver_id AND d.deleted_at IS NULL
        INNER JOIN vehicle_types vt ON vt.id = dv.vehicle_type_id AND vt.deleted_at IS NULL
        WHERE dv.id = ?
          AND dv.deleted_at IS NULL
        LIMIT 1
      `,
      [vehicleId],
    );
    return rows[0] || null;
  }

  async findVehicleByIdForUpdate(conn, vehicleId) {
    const [rows] = await conn.query(
      `
        SELECT
          dv.id,
          dv.driver_id,
          d.user_id AS driver_user_id,
          d.name AS driver_name,
          dv.plate_number,
          dv.is_active,
          COALESCE(dv.approval_status, 'APPROVED') AS approval_status,
          dv.rejection_reason
        FROM driver_vehicles dv
        INNER JOIN drivers d ON d.id = dv.driver_id AND d.deleted_at IS NULL
        WHERE dv.id = ?
          AND dv.deleted_at IS NULL
        LIMIT 1
        FOR UPDATE
      `,
      [vehicleId],
    );
    return rows[0] || null;
  }

  async findVehicleFile(vehicleId, fileId) {
    const [rows] = await this.pool.query(
      `
        SELECT f.id, f.file_path, f.mime_type, f.original_filename
        FROM driver_vehicle_files dvf
        INNER JOIN files f ON f.id = dvf.file_id AND f.deleted_at IS NULL
        WHERE dvf.driver_vehicle_id = ?
          AND dvf.file_id = ?
        LIMIT 1
      `,
      [vehicleId, fileId],
    );
    return rows[0] || null;
  }

  async approveVehicle(conn, vehicleId, actorUserId) {
    await conn.query(
      `
        UPDATE driver_vehicles
        SET approval_status = 'APPROVED',
            is_active = 1,
            rejection_reason = NULL,
            updated_by = ?
        WHERE id = ?
          AND deleted_at IS NULL
      `,
      [actorUserId, vehicleId],
    );
  }

  async rejectVehicle(conn, vehicleId, { rejectionReason, actorUserId }) {
    await conn.query(
      `
        UPDATE driver_vehicles
        SET approval_status = 'REJECTED',
            is_active = 0,
            rejection_reason = ?,
            updated_by = ?
        WHERE id = ?
          AND deleted_at IS NULL
      `,
      [rejectionReason, actorUserId, vehicleId],
    );
  }

  async insertVehicleAuditLog(
    conn,
    { userId, action, entityId, payload, ipAddress = null },
  ) {
    await conn.query(
      `
        INSERT INTO audit_logs (user_id, action, entity_type, entity_id, payload, ip_address)
        VALUES (?, ?, 'driver_vehicle', ?, ?, ?)
      `,
      [userId, action, entityId, JSON.stringify(payload ?? {}), ipAddress],
    );
  }
}

module.exports = DriverRepository;
