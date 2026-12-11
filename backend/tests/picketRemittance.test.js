const test = require('node:test'), assert = require('node:assert/strict');
const { picketRemittance, snapshotPicketRemittance } = require('../src/utils/picketRemittance');
const { buildAdminDriverFinancialSummary } = require('../src/utils/adminDriverFinancialSummary');
const Settlement = require('../src/services/commissionSettlement.service');
const row = (more = {}) => ({ total_amount: 1100, currency: 'THB', commission_amount: 200, name_sign_amount: 100,
  payment_method: 'PAY_DRIVER', payment_status: 'UNPAID', booking_source: 'CUSTOMER', status: 'SETTLEMENT_PENDING', commission_status: 'DUE', commission_exempt: 0, ...more });
test('customer collection includes sign: 1100 collected, 300 remitted, 800 retained', () => {
  const original = row(), before = JSON.stringify(original), service = new Settlement({}, {}, {}, {}, {});
  assert.deepEqual(picketRemittance(original), { amount: 300, companyCommissionAmount: 200, staffAmount: 100, currentPolicy: true });
  const mapped = service.mapSettlementListItem(original, '', 'ADMIN');
  assert.equal(mapped.commissionAmount, 300);assert.equal(mapped.companyCommissionAmount, 200);
  assert.equal(mapped.companyRemittanceAmount, 300);assert.equal(mapped.picketStaffDueAmount, 100);assert.equal(mapped.driverExpectedIncomeAmount, 800);
  assert.equal(JSON.stringify(original), before);
});
test('manual pricing that already includes staff is not charged twice', () => {
  assert.equal(picketRemittance(row({ booking_source: 'ADMIN_MANUAL', commission_amount: 300 })).amount, 300);
  assert.equal(picketRemittance(row({ booking_source: 'ADMIN_MANUAL', commission_amount: 300 })).companyCommissionAmount, 200);
});
test('paid and waived legacy settlements preserve the original amount', () => {
  for (const status of ['PAID', 'WAIVED']) {
    const original = row({ commission_status: status, status: 'COMPLETED' });
    const before = JSON.stringify(original);assert.equal(picketRemittance(original).amount, 200);assert.equal(picketRemittance(original).staffAmount, 0);assert.equal(JSON.stringify(original), before);
  }
});
test('new paid settlement preserves acknowledged 300 through a versioned snapshot', () => {
  const original = row(), metadata = {};
  snapshotPicketRemittance(original, metadata);
  const paid = { ...original, metadata, commission_status: 'PAID', status: 'COMPLETED' };
  assert.equal(picketRemittance(paid).amount, 300);
  const summary = buildAdminDriverFinancialSummary(paid, [{charge_type: 'NAME_SIGN', amount:100}]);
  assert.equal(summary.driverReceiptAmount,800);assert.equal(summary.commissionAmount,300);assert.equal(summary.nameSignAdvanceAmount,0);
  assert.equal(original.metadata, undefined);
});
test('new snapshot is bound to customer total and currency', () => {
  const metadata = {};snapshotPicketRemittance(row(), metadata);
  assert.equal(picketRemittance(row({ metadata, commission_status:'PAID', total_amount:1200 })).amount,200);
  assert.equal(picketRemittance(row({ metadata, commission_status:'PAID', currency:'USD' })).amount,200);
});
test('admin-collected, exempt, no-sign and non-THB retain existing settlement amount', () => {
  for (const more of [{payment_method:'ADMIN_COLLECTED'}, {commission_exempt:1}, {name_sign_amount:0}, {currency:'USD'}]) {
    assert.equal(picketRemittance(row(more)).amount,200);
  }
});
test('bank/card direct collection requires a valid explicit choice', () => {
  const metadata = { driverCollectionDecision: {choice:'CUSTOMER_DIRECT', amount:1100, currency:'THB'} };
  assert.equal(picketRemittance(row({payment_method:'CARD', metadata})).amount,300);
  assert.equal(picketRemittance(row({payment_method:'CARD', metadata:{}})).amount,200);
  assert.equal(picketRemittance(row({payment_method:'CARD', metadata, total_amount:1200})).amount,200);
});
test('outdated clients cannot approve a different remittance amount', () => {
  const service = new Settlement({}, {}, {}, {}, {});
  for (const input of [{}, {expectedRemittanceAmount:200}, {expectedRemittanceAmount:'300'}]) assert.throws(()=>service.assertPicketRemittanceConfirmed(row(),input), /Refresh/);
  assert.doesNotThrow(()=>service.assertPicketRemittanceConfirmed(row(),{expectedRemittanceAmount:300}));
  assert.doesNotThrow(()=>service.assertPicketRemittanceConfirmed(row({name_sign_amount:0}),{}));
  assert.throws(()=>service.assertPicketRemittanceConfirmed(row({total_amount:250}),{expectedRemittanceAmount:300}), /inconsistent/);
});

test('currency precision and malformed legacy metadata stay safe',()=>{
  assert.equal(picketRemittance(row({commission_amount:200.11,name_sign_amount:100.22})).amount,300.33);
  for(const metadata of ['null','[1]','invalid'])assert.equal(picketRemittance(row({metadata})).amount,300);
});

for (const receipt of [true, false]) test(`approval ${receipt ? 'with receipt' : 'without receipt'} records acknowledged 300, preserves commission base and old-client rollback`, async () => {
  const current = row({ id: 1, booking_number:'TX209912110001', driver_id:1, commission_receipt_file_id:receipt?9:null });
  let writes=0, commits=0, rollbacks=0;
  const conn={async beginTransaction(){},async commit(){commits++;},async rollback(){rollbacks++;},release(){}};
  const repository={
    async findSettlementByBookingNumberForUpdate(){return structuredClone(current);},
    async updateCommissionFields(_conn,_id,fields){writes++;current.commission_status=fields.commissionStatus;current.metadata=fields.metadata;},
    async insertActivityLog(){},async findSettlementByBookingNumber(){return current;},
  };
  const service=new Settlement({async getConnection(){return conn;}},repository,{}, {}, {});
  service.bookingStatusService={async transitionInTransaction(){current.status='COMPLETED';return {};},async dispatchOutboxAfterCommit(){},emitDomainEvent(){}};
  const act=(input)=>receipt?service.approve(current.booking_number,{id:1,role:'ADMIN'},input):service.manualApproveWithoutReceipt(current.booking_number,'QA verified',{id:1,role:'ADMIN'},input);
  await assert.rejects(()=>act({expectedRemittanceAmount:200}),/Refresh/);
  assert.equal(writes,0);assert.equal(commits,0);assert.equal(rollbacks,1);
  await act({expectedRemittanceAmount:300});
  assert.equal(writes,1);assert.equal(commits,1);assert.equal(current.metadata.picketRemittance.amount,300);
  assert.equal(current.commission_amount,200);assert.equal(picketRemittance(current).amount,300);
});
