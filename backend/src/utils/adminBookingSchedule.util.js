// Administrator calendar only. Never use this clock for dispatch or pricing.
function normalizeDeparture(flightNumber, departure) {
  if (!flightNumber || !departure) return null;
  function canonical(value) {
    if (typeof value !== "string") return null;
    const m = value.match(
      /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/,
    );
    if (!m) return null;
    const parts = m.slice(1, 7).map((v) => Number(v || 0));
    const [year, month, day, hour, minute, second] = parts;
    const check = new Date(
      Date.UTC(year, month - 1, day, hour, minute, second),
    );
    if (
      check.getUTCFullYear() !== year ||
      check.getUTCMonth() !== month - 1 ||
      check.getUTCDate() !== day ||
      hour > 23 ||
      minute > 59 ||
      second > 59
    )
      return null;
    const result = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] || "00"}${m[7] || ""}${m[8]}`;
    return Number.isFinite(Date.parse(result)) ? result : null;
  }
  const utc = canonical(departure.scheduledAt),
    local = canonical(departure.scheduledLocal);
  if (!utc || !local || Date.parse(utc) !== Date.parse(local)) return null;
  return {
    flightNumber: String(flightNumber).trim().toUpperCase(),
    departure: {
      scheduledAt: new Date(utc).toISOString(),
      scheduledLocal: local,
      airportCode:
        typeof departure.airportCode === "string"
          ? departure.airportCode
          : null,
    },
  };
}
function storedDeparture(row) {
  const number = String(row.flight_number || "").trim();
  let raw = row.flight_raw_data;
  try {
    if (typeof raw === "string") raw = JSON.parse(raw);
  } catch {
    return null;
  }
  return raw?.flightNumber === number ? normalizeDeparture(number, raw.departure) : null;
}

function scheduleFromRow(row) {
  const flight = String(row.flight_number || "").trim();
  if (!flight)
    return {
      basis: "PICKUP",
      localAt: null,
      airportCode: null,
      missing: false,
    };
  const data = storedDeparture(row);
  return data
    ? {
        basis: "FLIGHT_DEPARTURE",
        localAt: data.departure.scheduledLocal.slice(0, 19),
        airportCode: data.departure.airportCode,
        missing: false,
      }
    : {
        basis: "FLIGHT_DEPARTURE",
        localAt: null,
        airportCode: null,
        missing: true,
      };
}
const hasFlightSql = "NULLIF(TRIM(btd.flight_number), '') IS NOT NULL";
// Only canonical snapshots produced below are eligible. Other raw provider data stays unknown.
const departureSql = `CASE WHEN ${hasFlightSql}
 AND JSON_UNQUOTE(JSON_EXTRACT(btd.flight_raw_data, '$.flightNumber')) = TRIM(btd.flight_number)
 AND JSON_UNQUOTE(JSON_EXTRACT(btd.flight_raw_data, '$.departure.scheduledAt')) IS NOT NULL
 THEN STR_TO_DATE(LEFT(JSON_UNQUOTE(JSON_EXTRACT(btd.flight_raw_data, '$.departure.scheduledLocal')),19), '%Y-%m-%dT%H:%i:%s') END`;
// Calendar fallback only. An unknown departure still needs confirmation.
const calendarSql = `COALESCE((${departureSql}), b.scheduled_pickup_at)`;
const missingSql = `(${hasFlightSql} AND (${departureSql}) IS NULL)`;
module.exports = {
  storedDeparture,
  normalizeDeparture,
  scheduleFromRow,
  hasFlightSql,
  departureSql,
  calendarSql,
  missingSql,
};
