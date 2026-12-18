'use strict';

const { generate } = require('./dispatchSnapshot.service');

const WINDOW = 1800000;
const iso = ms => new Date(ms).toISOString();
const natural = n => Number.isSafeInteger(n) && n >= 0;

// GET /api/v1/health returns 200 even for a disconnected database.
// A missing response cannot establish the service state.
function healthValue(response, end, expectedApp) {
  const data = response?.body?.data;
  if (!expectedApp || response?.status !== 200 || response.body?.success !== true ||
      data?.app !== expectedApp || typeof data.timestamp !== 'string') return null;
  const time = Date.parse(data.timestamp);
  if (!Number.isFinite(time) || iso(time) !== data.timestamp || time > end ||
      end - time > 30000) return null;
  if (data.status === 'ok' && data.database === 'connected') return true;
  if (data.status === 'degraded' && data.database === 'disconnected') return false;
  return null;
}

// The trusted ledger, not this process, owns durable lifetime operation
// deduplication and sequence numbers. Never infer continuity from two totals.
function failureWindow(series, end) {
  if (!Array.isArray(series) || series.length !== 31) return {};
  const first = series[0];
  if (typeof first?.epoch !== 'string' || !first.epoch.trim()) return {};
  let previous = first;
  for (let i=0; i<series.length; i++) {
    const point = series[i];
    if (point?.at !== iso(end-WINDOW+i*60000) || point.epoch !== first.epoch ||
        point.complete !== true || !natural(point.total) || !natural(point.sequence) ||
        point.total < previous.total || point.total > point.sequence ||
        point.sequence < previous.sequence ||
        point.total-previous.total > point.sequence-previous.sequence) return {};
    previous = point;
  }
  return {continuous:true, failed_total:previous.total, total_at_window_start:first.total};
}

async function collect(connection, offset, sources, expectedApp, now=Date.now()) {
  const end = Math.floor(now/1000)*1000;
  const at = iso(end);
  const windowStart = iso(end-WINDOW);
  // Sources are local trusted readers. No request or URL comes from a consumer.
  async function read(key) {
    let timer;
    try {
      const signal = AbortSignal.timeout(2500);
      return await Promise.race([
        sources[key]({at,windowStart,signal}),
        new Promise(resolve => { timer=setTimeout(()=>resolve(null),2500); }),
      ]);
    } catch { return null; }
    finally { clearTimeout(timer); }
  }
  const [health, failures, alerts] = await Promise.all(
    ['health','failures','alerts'].map(read));
  return generate(connection, offset, {
    generated_at:at, window_start:windowStart,
    service_ok:healthValue(health,end,expectedApp),
    unresolved_alert:alerts?.at===at && alerts.complete===true &&
      typeof alerts.unresolved==='boolean' ? alerts.unresolved : null,
    ...failureWindow(failures,end),
  },end);
}

module.exports={collect,healthValue};
