'use strict';

const {createHash}=require('node:crypto');
function key(id) {
  if (typeof id!=='string' || !/^[a-f0-9]{32}$/.test(id)) throw Error('opaque operation id required');
  return createHash('sha256').update(id).digest();
}
function time(ms) {
  if (!Number.isSafeInteger(ms) || ms<0) throw Error('invalid event time');
  return new Date(ms).toISOString().slice(0,23).replace('T',' ');
}

// Dedicated autocommit connection, never the booking transaction.
function journal(db) {
  async function once(sql,params,check,expected) {
    try { await db.execute(sql,params); return true; }
    catch(err) {
      if (err.code!=='ER_DUP_ENTRY') throw err;
      const [rows]=await db.execute(check,[params[0]]);
      if (rows[0]?.value!==expected) throw Error('inconsistent replay');
      return false;
    }
  }
  return {
    outcome(id,result,ms) {
      if (!['SUCCESS','REFUSED','TECHNICAL_FAILURE'].includes(result)) throw Error('invalid outcome');
      return once('INSERT INTO dispatch_outcomes VALUES(?,?,?)',[key(id),result,time(ms)],
        'SELECT result AS value FROM dispatch_outcomes WHERE operation_key=?',result);
    },
    open(id,ms) {
      return once('INSERT INTO dispatch_incidents VALUES(?,?,NULL)',[key(id),time(ms)],
        'SELECT 1 AS value FROM dispatch_incidents WHERE incident_key=?',1);
    },
    async resolve(id,ms) {
      const [r]=await db.execute('UPDATE dispatch_incidents SET resolved_utc=? WHERE incident_key=? AND resolved_utc IS NULL AND opened_utc<=?',
        [time(ms),key(id),time(ms)]);
      if (r.affectedRows===1) return true;
      const [rows]=await db.execute('SELECT 1 FROM dispatch_incidents WHERE incident_key=? AND resolved_utc IS NOT NULL',[key(id)]);
      if (!rows.length) throw Error('invalid resolution');
      return false;
    },
    async eligibility(booking,log,decision,ms) {
      if (![booking,log].every(x=>Number.isSafeInteger(x)&&x>0) ||
          !['STARTED','DEFERRED'].includes(decision)) throw Error('invalid dispatch event');
      const at=time(ms);
      const [rows]=await db.execute(`SELECT 1 FROM booking_status_logs
        WHERE booking_id=? AND id=? AND to_status IN ('OPEN','PENDING','CONFIRMED')
        AND id=(SELECT MAX(id) FROM booking_status_logs WHERE booking_id=?)`,[booking,log,booking]);
      if (!rows.length) throw Error('stale dispatch cycle');
      await db.execute(`INSERT INTO dispatch_eligibility VALUES(?,?,?,?,?)
        ON DUPLICATE KEY UPDATE
        dispatch_eligible_at=IF(decision='DEFERRED' AND VALUES(decision)='STARTED',VALUES(dispatch_eligible_at),dispatch_eligible_at),
        decision=IF(VALUES(decision)='STARTED','STARTED',decision)`,
        [log,booking,decision,at,decision==='STARTED'?at:null]);
    },
  };
}

// Internal producer must attest continuous, durable coverage across all writers.
// Missing watermark or gaps cannot be interpreted as a zero.
async function evidence(db,end,coverage) {
  const at=new Date(end).toISOString();
  const start=end-1800000;
  const signals={};
  if (coverage?.through!==at || !Number.isSafeInteger(coverage.sinceMs) ||
      coverage.sinceMs<0 || coverage.sinceMs>start) return signals;
  if (coverage.incidentsComplete===true) {
    const [[r]]=await db.execute(`SELECT EXISTS(SELECT 1 FROM dispatch_incidents
      WHERE opened_utc<=? AND (resolved_utc IS NULL OR resolved_utc>?)) AS active`,[time(end),time(end)]);
    signals.unresolved_alert=r.active===1;
  }
  if (coverage.outcomesComplete===true) {
    const [[r]]=await db.execute(`SELECT COUNT(*) AS total,COUNT(CASE WHEN occurred_utc<=? THEN 1 END) AS initial
      FROM dispatch_outcomes WHERE result='TECHNICAL_FAILURE' AND occurred_utc<=?`,[time(start),time(end)]);
    Object.assign(signals,{continuous:true,window_start:new Date(start).toISOString(),
      failed_total:r.total,total_at_window_start:r.initial});
  }
  return signals;
}
module.exports={journal,evidence,time};
