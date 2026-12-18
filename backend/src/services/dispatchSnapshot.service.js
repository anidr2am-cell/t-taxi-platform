'use strict';

const {readQueue} = require('../repositories/dispatchSnapshot.repository');

function count(n) {
  if (typeof n === 'string' && /^(0|[1-9][0-9]*)$/.test(n)) n=Number(n);
  return Number.isSafeInteger(n) && n>=0 ? n : null;
}

// Trusted internal observations only. No HTTP parameters or environment defaults.
// A continuous counter must cover the entire window, including process restarts.
async function generate(connection, eventOffsetMinutes, evidence={}, now=Date.now(), reader=readQueue) {
  const end=Math.floor(now/1000)*1000;
  const generated_at=new Date(end).toISOString();
  const result={
    version:1, generated_at, window_seconds:1800, collection_ok:false,
    service_ok:null, assigned_count:null, failed_count:null, delayed_count:null,
    urgent_unassigned_count:null, unassigned_count:null, failed_total:null,
    unresolved_alert:null,
  };
  try {
    const row=await reader(connection,end,eventOffsetMinutes);
    const waiting=count(row.unassigned_count);
    const delayed=count(row.delayed_count);
    const urgent=count(row.urgent_unassigned_count);
    if (waiting===null || delayed>waiting || urgent>waiting) return result;
    result.assigned_count=count(row.assigned_count);
    result.unassigned_count=waiting;
    if (count(row.missing_clock)===0) result.delayed_count=delayed;
    if (count(row.missing_pickup)===0) result.urgent_unassigned_count=urgent;
    if (evidence.generated_at===generated_at) {
      for (const key of ['service_ok','unresolved_alert']) {
        if (typeof evidence[key]==='boolean') result[key]=evidence[key];
      }
      const total=count(evidence.failed_total);
      const start=count(evidence.total_at_window_start);
      if (evidence.continuous===true && total!==null && start!==null && start<=total &&
          evidence.window_start===new Date(end-1800000).toISOString()) {
        result.failed_count=total-start;
        result.failed_total=total;
      }
    }
    result.collection_ok=Object.values(result).every(v=>v!==null);
  } catch {
    // Never export SQL, exception messages or connection metadata.
    result.collection_ok=false;
  }
  return result;
}
module.exports={generate};
