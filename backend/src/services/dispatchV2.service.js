'use strict';
const {generate}=require('./dispatchSnapshot.service');
const {healthValue}=require('./dispatchEvidence.service');
const {evidence}=require('../repositories/dispatchJournal.repository');
const {readV2}=require('../repositories/dispatchV2.repository');

// Caller owns a dedicated read-only consistent snapshot, not the booking connection.
async function snapshotV2(db,offset,{health,app,coverage}={},now=Date.now()) {
  const end=Math.floor(now/1000)*1000;
  let signals={};
  try {
    if (coverage && 'manifest' in coverage) {
      const ok=await require('../repositories/dispatchCoverage.repository').complete(db,end,coverage.manifest);
      coverage={...coverage,outcomesComplete:ok && coverage.outcomesComplete!==false};
    }
    signals=await evidence(db,end,coverage);
  } catch { /* preserve unknown */ }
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
function producer(ledger,reportGap,now=Date.now,{recordTimeoutMs=250,maxPending=8}={}) {
  if (!Number.isSafeInteger(recordTimeoutMs)||recordTimeoutMs<1||recordTimeoutMs>2147483647)
    throw RangeError('invalid record timeout');
  if (!Number.isSafeInteger(maxPending)||maxPending<1) throw RangeError('invalid pending limit');
  let pending=0,gap=false;
  function invalidate() {
    if (gap) return;
    gap=true;
    Promise.resolve().then(reportGap).catch(()=>{}); // never hold a dispatch response
  }
  async function limited(write) {
    if (pending>=maxPending) throw Error('journal saturated');
    pending++;
    let timer;
    try {
      await Promise.race([
        new Promise((_,reject)=>{
          timer=setTimeout(()=>reject(Error('dispatch journal timeout')),recordTimeoutMs);
        }),
        Promise.resolve().then(write).finally(()=>{pending--;})
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
  const bounded={outcome:(...args)=>limited(()=>ledger.outcome(...args))};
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
        await limited(()=>ledger.eligibility(booking,log,
          trigger==='ADVANCE_DEFERRED'?'DEFERRED':'STARTED',occurredAt));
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
// Multi-worker readers must use this entry point. Never trust a caller's
// success flag in place of the sealed independent stream.
async function multiSnapshot(db,offset,input,end) {
  const coverage=input?.coverage;
  return snapshotV2(db,offset,{...input,coverage:{...coverage,manifest:coverage?.manifest}},end);
}
module.exports={snapshotV2,multiSnapshot,observeFinal,producer};
