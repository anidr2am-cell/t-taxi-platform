'use strict';
const {createHash}=require('node:crypto');
const {time}=require('./dispatchJournal.repository');
const valid=x=>typeof x==='string'&&/^[0-9a-f]{32}$/.test(x);

// Called by an independent ingress recorder before handoff, never inferred
// from completed outcomes. A failed reservation must invalidate its seal.
async function expectOperation(db,writer,seq,op){
  if(!valid(writer)||!valid(op)||!Number.isSafeInteger(seq)||seq<1) throw Error('invalid reservation');
  const hash=createHash('sha256').update(op).digest();
  try {
    await db.execute('INSERT INTO dispatch_expected VALUES(UNHEX(?),?,?)',[writer,seq,hash]);
  } catch(err){
    if(err.code!=='ER_DUP_ENTRY') throw err;
    const [rows]=await db.execute('SELECT 1 FROM dispatch_expected WHERE writer=UNHEX(?) AND seq=? AND operation_key=?',[writer,seq,hash]);
    if(!rows.length) throw Error('reservation conflict');
  }
}

// Cumulative sequence from 1 per immutable writer epoch, including retired
// epochs. A trusted coordinator seals all streams at one UTC cut.
async function complete(db,end,{writers,seals}={}){
  if(!Array.isArray(writers)||!writers.length||!writers.every(valid)||
    new Set(writers).size!==writers.length||!Array.isArray(seals)||seals.length!==writers.length)return false;
  const counts=new Map();
  for(const s of seals){
    if(!s||!writers.includes(s.writer)||counts.has(s.writer)||s.through!==new Date(end).toISOString()||
      !Number.isSafeInteger(s.last)||s.last<0||s.continuous!==true)return false;
    counts.set(s.writer,s.last);
  }
  const [rows]=await db.execute(`SELECT LOWER(HEX(e.writer)) w,COUNT(*) n,MAX(e.seq) last_seq,
    COUNT(o.operation_key) done FROM dispatch_expected e LEFT JOIN dispatch_outcomes o
    ON o.operation_key=e.operation_key AND o.occurred_utc<=? GROUP BY e.writer`,[time(end)]);
  for(const r of rows){
    if(!counts.has(r.w)||[r.n,r.last_seq,r.done].some(v=>Number(v)!==counts.get(r.w)))return false;
    counts.delete(r.w);
  }
  if([...counts.values()].some(n=>n!==0))return false;
  const [extra]=await db.execute(`SELECT 1 FROM dispatch_outcomes o LEFT JOIN dispatch_expected e
    ON e.operation_key=o.operation_key WHERE e.operation_key IS NULL AND o.occurred_utc<=? LIMIT 1`,[time(end)]);
  return extra.length===0;
}
module.exports={expectOperation,complete};
