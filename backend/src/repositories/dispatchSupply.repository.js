'use strict';
const {expectOperation}=require('./dispatchCoverage.repository');
const {journal}=require('./dispatchJournal.repository');

// One connection per writer. Never use a booking transaction or the API pool.
async function acquire(db,writer){
  await db.query('SET SESSION innodb_lock_wait_timeout=1, lock_wait_timeout=1, max_statement_time=1');
  const [[lease]]=await db.execute("SELECT GET_LOCK(CONCAT('trider.dispatch.',?),0) acquired",[writer]);
  if(lease.acquired!==1){
    // Even an independent reader must not report a duplicate writer as healthy.
    await db.execute('UPDATE dispatch_writers SET gap=1 WHERE writer=UNHEX(?)',[writer]);
    throw Error('duplicate dispatch writer');
  }
  await db.execute(`INSERT INTO dispatch_writers(writer,since_utc,pulse_utc)
    VALUES(UNHEX(?),UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))
    ON DUPLICATE KEY UPDATE gap=IF(online=1,1,gap),since_utc=UTC_TIMESTAMP(3),online=1,pulse_utc=UTC_TIMESTAMP(3)`,[writer]);
  const [[row]]=await db.execute('SELECT last_seq FROM dispatch_writers WHERE writer=UNHEX(?)',[writer]);
  let last=Number(row.last_seq);
  return {
    async reserve(id){
      if(!Number.isSafeInteger(last+1))throw Error('sequence exhausted');
      const [r]=await db.execute(`UPDATE dispatch_writers SET last_seq=last_seq+1,pulse_utc=UTC_TIMESTAMP(3)
        WHERE writer=UNHEX(?) AND last_seq=? AND online=1`,[writer,last]);
      if(r.affectedRows!==1)throw Error('writer sequence mismatch');
      // Separate commits deliberately expose a crash between admission and journal.
      await expectOperation(db,writer,++last,id);
    },
    outcome:journal(db).outcome,
    async pulse(gap,online=true){
      const [r]=await db.execute(`UPDATE dispatch_writers SET pulse_utc=UTC_TIMESTAMP(3),
        gap=GREATEST(gap,?),online=? WHERE writer=UNHEX(?)`,[Number(gap),Number(online),writer]);
      if(!r.affectedRows)throw Error('writer missing');
    }
  };
}

// Read in the same consistent snapshot as multiSnapshot. Roster is external.
async function coverage(db,writers,end){
  const [rows]=await db.query(`SELECT LOWER(HEX(writer)) writer,last_seq,online,gap,
    TIMESTAMPDIFF(MICROSECOND,'1970-01-01',since_utc) DIV 1000 since_ms,
    TIMESTAMPDIFF(MICROSECOND,'1970-01-01',pulse_utc) DIV 1000 pulse_ms
    FROM dispatch_writers`);
  const through=new Date(end).toISOString();
  const seals=rows.map(r=>({writer:r.writer,last:Number(r.last_seq),through,
    continuous:r.online===1&&r.gap===0&&Number(r.pulse_ms)>=end-15000&&Number(r.pulse_ms)<end+1000}));
  return {through,sinceMs:Math.max(...rows.map(r=>Number(r.since_ms))),manifest:{writers,seals}};
}
module.exports={acquire,coverage};
