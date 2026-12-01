const AppError = require("../utils/AppError");
const { normalizeDeparture } = require("../utils/adminBookingSchedule.util");
class AdminFlightDepartureService {
  constructor(pool, repository, flightService) {
    Object.assign(this, { pool, repository, flightService });
  }
  assertRow(row) {
    if (
      !row ||
      !row.flight_number ||
      ["COMPLETED", "CANCELLED", "NO_SHOW"].includes(row.status)
    )
      throw new AppError(
        "Flight departure cannot be confirmed for this booking",
        { statusCode: 409, errorCode: "FLIGHT_DEPARTURE_UNAVAILABLE" },
      );
  }
  async preview(number, input) {
    const row = await this.repository.find(number);
    this.assertRow(row);
    const result = await this.flightService.search({
      flightNumber: row.flight_number,
      flightDate: input.flightDate,
    });
    const options = (result.matches || [result])
      .map((f) => normalizeDeparture(row.flight_number, f.departure))
      .filter(Boolean);
    return {
      flightNumber: row.flight_number,
      options: options.map((s) => s.departure),
    };
  }
  async confirm(number, input, actor) {
    const preview = await this.preview(number, input);
    const selected = preview.options.find(
      (o) => Date.parse(o.scheduledAt) === Date.parse(input.scheduledAt),
    );
    if (!selected)
      throw new AppError("Select a verified departure", {
        statusCode: 409,
        errorCode: "FLIGHT_DEPARTURE_UNAVAILABLE",
      });
    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();
      const row = await this.repository.find(number, conn, true);
      this.assertRow(row);
      if (row.flight_number !== preview.flightNumber)
        throw new AppError("Flight changed; refresh and retry", {
          statusCode: 409,
          errorCode: "FLIGHT_DEPARTURE_UNAVAILABLE",
        });
      const changed = await this.repository.save(
        conn,
        row,
        normalizeDeparture(row.flight_number, selected),
        actor,
      );
      await conn.commit();
      return { confirmed: true, changed };
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
  }
}
module.exports = AdminFlightDepartureService;
