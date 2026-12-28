// New customer quotes and creation only. Never derive existing booking
// benefits from today's policy: stored NAME_SIGN rows are authoritative.
const START = Date.parse('2027-01-01T00:00:00+07:00');

function includesBkkSign(input) {
  if (input.serviceTypeCode !== 'AIRPORT_PICKUP' ||
      (input.originAirportIata || input.originLocationCode) !== 'BKK') return false;
  const time = input.scheduledPickupAt;
  if (!time) return false;
  // Zone-less pickup values are Bangkok wall time.
  const local = typeof time === 'string' && !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(time);
  return new Date(local ? time.replace(' ', 'T') + '+07:00' : time).getTime() >= START;
}

function customerQuote(input) {
  if (!includesBkkSign(input) || !input.options?.nameSign) return input;
  return { ...input, options: { ...input.options, nameSign: false, nameSignText: null } };
}

module.exports = { includesBkkSign, customerQuote };
