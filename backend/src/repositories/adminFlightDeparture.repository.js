const database = require("../config/database");
class AdminFlightDepartureRepository {
  constructor(pool = database.pool) {
    this.pool = pool;
  }
  async find(number, conn = this.pool, lock = false) {
    const [r] = await conn.query(
      `SELECT b.id,b.status,btd.id transfer_id,btd.flight_number,btd.flight_raw_data FROM bookings b JOIN booking_transfer_details btd ON btd.booking_id=b.id AND btd.deleted_at IS NULL WHERE b.booking_number=? AND b.deleted_at IS NULL AND b.is_archived=0 ${lock ? "FOR UPDATE" : ""}`,
      [number],
    );
    return r[0] || null;
  }
  async save(conn, row, snapshot, actor) {
    const raw = JSON.stringify(snapshot);
    let old = row.flight_raw_data;
    try {
      if (typeof old === "string") old = JSON.parse(old);
    } catch {
      old = null;
    }
    if (JSON.stringify(old) === raw) return false;
    await conn.query(
      "UPDATE booking_transfer_details SET flight_raw_data=? WHERE id=? AND flight_number=? AND deleted_at IS NULL",
      [raw, row.transfer_id, row.flight_number],
    );
    await conn.query(
      `INSERT INTO booking_activity_logs(booking_id,activity_type,actor_user_id,actor_role,description,payload) VALUES(?, 'ADMIN_FLIGHT_DEPARTURE_CONFIRMED', ?, 'ADMIN', 'Flight departure confirmed for admin calendar', ?)`,
      [
        row.id,
        actor.id,
        JSON.stringify({
          flightNumber: row.flight_number,
          departureAt: snapshot.departure.scheduledAt,
        }),
      ],
    );
    return true;
  }
}
module.exports = AdminFlightDepartureRepository;
