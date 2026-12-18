'use strict';
const {generate}=require('./dispatchSnapshot.service');
const {healthValue}=require('./dispatchEvidence.service');
const {evidence}=require('../repositories/dispatchJournal.repository');
const {readV2}=require('../repositories/dispatchV2.repository');

// Caller owns a dedicated read-only consistent snapshot, not the booking connection.
async function snapshotV2(db,offset,{health,app,coverage}={},now=Date.now()) {
  const end=Math.floor(now/1000)*1000;
  let signals={};
  try { signals=await evidence(db,end,coverage); } catch { /* preserve unknown */ }
  const r=await generate(db,offset,{...signals,generated_at:new Date(end).toISOString(),
    service_ok:healthValue(health,end,app)},end,readV2);
  return {...r,version:2,delay_basis:'dispatch_eligible_at'};
}

// Observe the final logical operation after retries. Never re-run dispatch.
// A failed journal write invalidates coverage; never turn it into a booking failure.
async function observeFinal({operationId,run,ledger,invalidate,now=Date.now}) {
  async function record(outcome) {
    try { await ledger.outcome(operationId,outcome,now()); }
    catch {
      // A telemetry failure must not cause a second dispatch attempt.
      try { await invalidate(); } catch { /* producer latch already failed closed */ }
    }
  }
  let result;
  try { result=await run(); }
  catch (error) {
    if (require('./dispatchObservation').didCommit()) {
      await record('SUCCESS');
      throw error;
    }
    const status=error?.statusCode;
    await record(Number.isInteger(status)&&status>=400&&status<500?'REFUSED':'TECHNICAL_FAILURE');
    throw error;
  }
  await record('SUCCESS');
  return result;
}
// Use one producer per trusted stream. The external completeness watermark
// remains mandatory even after restart. A local gap can only revoke it.
function producer(ledger,reportGap,now=Date.now,{recordTimeoutMs=250}={}) {
  if (!Number.isSafeInteger(recordTimeoutMs)||recordTimeoutMs<1||recordTimeoutMs>2147483647)
    throw RangeError('invalid record timeout');
  let gap=false;
  function invalidate() {
    if (gap) return;
    gap=true;
    Promise.resolve().then(reportGap).catch(()=>{}); // never hold a dispatch response
  }
  const bounded={
    async outcome(...args) {
      let timer;
      try {
        await Promise.race([
          new Promise((_,reject)=>{
            timer=setTimeout(()=>reject(Error('dispatch journal timeout')),recordTimeoutMs);
          }),
          ledger.outcome(...args)
        ]);
      } finally {
        clearTimeout(timer);
      }
    }
  };
  return {
    dispatch(operationId,run) {
      return observeFinal({operationId,run,ledger:bounded,invalidate,now});
    },
    async decision(booking,log,trigger,occurredAt) {
      // Neither creation nor driver visibility establishes a dispatch deadline.
      if (!['ADVANCE_DEFERRED','OPERATOR_STARTED','SCHEDULER_RELEASED'].includes(trigger) ||
          !Number.isSafeInteger(occurredAt) || occurredAt>now()) {
        throw Error('explicit dispatch decision required');
      }
      try {
        await ledger.eligibility(booking,log,
          trigger==='ADVANCE_DEFERRED'?'DEFERRED':'STARTED',occurredAt);
      } catch (err) {
        try { await invalidate(); } catch { /* gap latched */ }
        throw err;
      }
    },
    async snapshot(db,offset,input,end) {
      const result=await snapshotV2(db,offset,input,end);
      if (gap) Object.assign(result,{collection_ok:false,delayed_count:null,
        failed_count:null,failed_total:null,unresolved_alert:null});
      return result;
    },
  };
}
module.exports={snapshotV2,observeFinal,producer};
