'use strict';
// Lookup only. Never rewrite an existing booking or a background sync key.
const carriers = new Map(Object.entries({
  ABL:'BX', JJA:'7C', JNA:'LJ', TWB:'TW', ESR:'ZE', ASV:'RS', EOK:'RF',
  ANA:'NH', JAL:'JL', APJ:'MM', TZP:'ZG', EVA:'BR', CAL:'CI', SJX:'JX', TTW:'IT',
}));
function lookupNumber(input) {
  const text = String(input ?? '').normalize('NFKC').toUpperCase()
    .replace(/\s/gu, '').replace(/^([A-Z]{3}|[A-Z0-9]{2})[-‐‑–—](?=\d)/u,'$1');
  const parts = /^([A-Z]{3}|[A-Z0-9]{2})(\d{1,4})([A-Z]?)$/.exec(text);
  if (!parts || Number(parts[2]) === 0) return text;
  return (carriers.get(parts[1]) || parts[1]) + Number(parts[2]) + parts[3];
}
const zones = {
  'Asia/Seoul':'ICN GMP PUS TAE CJJ CJU MWX',
  'Asia/Tokyo':'NRT HND KIX NGO FUK CTS OKA',
  'Asia/Taipei':'TPE KHH TSA RMQ',
};
function localDay(departure) {
  const time = departure?.scheduledTime;
  if (time?.local) return time.local.slice(0,10);
  const zone = Object.keys(zones).find(z => zones[z].split(' ').includes(departure?.airport?.iata));
  if (!zone) return time?.utc?.slice(0,10);
  const raw = time?.utc;
  if (typeof raw !== 'string' || !/Z$/i.test(raw)) return null;
  const instant = new Date(raw.replace(' ','T'));
  return Number.isFinite(+instant)
    ? new Intl.DateTimeFormat('sv-SE',{timeZone:zone}).format(instant) : null;
}
module.exports = {lookupNumber,localDay};
