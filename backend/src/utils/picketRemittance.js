const { COMPANY_COMMISSION_THB } = require('./adminDriverFinancialSummary');
function picketRemittance(row) {
  let metadata = {};
  try { metadata = typeof row.metadata === 'string' ? JSON.parse(row.metadata) : row.metadata || {}; } catch (_) {}
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) metadata = {};
  const number = v => !['number','string'].includes(typeof v) || String(v).trim() === '' || !Number.isFinite(Number(v)) || Number(v) < 0 ? null : Math.round(Number(v)*100)/100;
  const stored = number(row.commission_amount), sign = number(row.name_sign_amount) ?? 0;
  const saved = metadata.picketRemittance;
  if (row.commission_status === 'PAID' && saved?.version === 2 && saved.currency === row.currency && number(row.total_amount) != null &&
      number(saved.customerTotalAmount) === number(row.total_amount) && number(saved.amount) != null &&
      number(saved.companyCommissionAmount) != null && number(saved.staffAmount) != null &&
      saved.amount === number(saved.companyCommissionAmount + saved.staffAmount)) {
    return { amount: saved.amount, companyCommissionAmount: saved.companyCommissionAmount, staffAmount: saved.staffAmount, currentPolicy: true };
  }
  const method = String(metadata.customerPayment?.method ?? row.payment_method ?? '').toUpperCase();
  const decision = metadata.driverCollectionDecision;
  const direct = ['PAY_DRIVER','PAY_DRIVER_AT_DESTINATION'].includes(method) ||
    (['ONLINE','BANK_TRANSFER','CARD','CREDIT_CARD'].includes(method) && decision?.choice === 'CUSTOMER_DIRECT' &&
      ['UNPAID','PENDING'].includes(row.payment_status) && Number(decision.amount) === Number(row.total_amount) && decision.currency === row.currency);
  const currentPolicy = direct && row.currency === 'THB' && !['PAID','WAIVED'].includes(row.commission_status) &&
    Number(row.commission_exempt) !== 1 && stored > 0;
  const staffAmount = currentPolicy ? sign : 0;
  // Manual pricing already records customer total minus payout: do not add the same sign twice.
  const includesStaff = row.booking_source === 'ADMIN_MANUAL' && staffAmount > 0 && stored === number(COMPANY_COMMISSION_THB + staffAmount);
  const companyCommissionAmount = stored == null ? null : number(stored - (includesStaff ? staffAmount : 0));
  return { amount: stored == null ? null : number(companyCommissionAmount + staffAmount), companyCommissionAmount, staffAmount, currentPolicy };
}
function snapshotPicketRemittance(row, metadata) {
  const value = picketRemittance(row);
  if (value.currentPolicy && value.staffAmount > 0) metadata.picketRemittance = {
    version: 2, amount: value.amount, companyCommissionAmount: value.companyCommissionAmount,
    staffAmount: value.staffAmount, customerTotalAmount: Number(row.total_amount), currency: row.currency,
  };
}
module.exports = { picketRemittance, snapshotPicketRemittance };
