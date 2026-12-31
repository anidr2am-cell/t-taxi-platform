// Bounded, process-local provider attempts only. No passenger or flight identifiers.
const buckets = new Map();
function record(number, outcome, now = Date.now()) {
  const minute = Math.floor(now / 60000);
  for (const key of buckets.keys()) if (key <= minute - 60) buckets.delete(key);
  if (!buckets.has(minute)) buckets.set(minute, new Map());
  const rows = buckets.get(minute);
  const code = require('../utils/flightNumber.util').extractAirlineCode(number);
  if (!code) return;
  const airline = rows.has(code) || rows.size < 100 ? code : 'OTHER';
  if (!rows.has(airline)) rows.set(airline, { ok: 0, missing: 0, errors: 0 });
  rows.get(airline)[outcome]++;
}
function snapshot(now = Date.now()) {
  const totals = new Map();
  for (const [minute, rows] of buckets) {
    if (minute <= Math.floor(now / 60000) - 60) continue;
    for (const [airline, row] of rows) {
      if (!totals.has(airline)) totals.set(airline, { airline, ok: 0, missing: 0, errors: 0 });
      const total = totals.get(airline);
      for (const key of ['ok','missing','errors']) total[key] += row[key];
    }
  }
  return Array.from(totals.values(), row => {
    const failed = row.missing + row.errors;
    const attempts = row.ok + failed;
    return { ...row, attempts, failurePercent: Math.round(100 * failed / attempts),
      alert: attempts >= 3 && failed * 2 >= attempts };
  }).sort((a,b) => Number(b.alert)-Number(a.alert) || b.attempts-a.attempts);
}
module.exports = { record, snapshot };
