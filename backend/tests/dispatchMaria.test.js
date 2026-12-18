'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {journal}=require('../src/repositories/dispatchJournal.repository');
const {snapshotV2,observeFinal,producer}=require('../src/services/dispatchV2.service');
const end=Date.parse('2026-01-01T17:00:00Z');
const at=new Date(end).toISOString();
const input={coverage:{through:at,sinceMs:end-1800000,outcomesComplete:true,incidentsComplete:true},
  app:'qa',health:{status:200,body:{success:true,data:{timestamp:at,app:'qa',database:'connected',status:'ok'}}}};
const id=n=>n.toString(16).padStart(32,'0');
test('disposable local MariaDB only: journal replay, alerts, clocks, load', {
  skip: !/^triderqa[a-f0-9]{32}$/.test(process.env.QA_PIPE||'')
},async()=>{
  const mysql=require('mysql2/promise');
  const opts={socketPath:'\\\\.\\pipe\\'+process.env.QA_PIPE,user:'root',password:process.env.QA_SECRET};
  const db=await mysql.createConnection(opts);
  let other;
  try{
    const [[info]]=await db.query('SELECT VERSION() AS version, @@skip_networking AS isolated');
    assert.equal(info.isolated,1);
    console.log(info);
    await db.query('CREATE DATABASE dispatch_qa');
    await db.query('USE dispatch_qa');
    const connect=()=>mysql.createConnection({...opts,database:'dispatch_qa'});
    other=await connect();
    for(const sql of fs.readFileSync(__dirname+'/fixtures/dispatch-v2/schema.sql','utf8').split(';')){
      if(sql.trim()) await db.query(sql);
    }
    await db.query('CREATE TABLE bookings(id BIGINT PRIMARY KEY,status VARCHAR(25),scheduled_pickup_at DATETIME,deleted_at DATETIME,is_archived INT,KEY(status,scheduled_pickup_at))');
    await db.query('CREATE TABLE booking_status_logs(id BIGINT PRIMARY KEY,booking_id BIGINT,created_at DATETIME,to_status VARCHAR(25),KEY(booking_id,created_at))');
    await db.query('CREATE TABLE booking_driver_assignments(booking_id BIGINT,assigned_at DATETIME,unassigned_at DATETIME,deleted_at DATETIME,is_active INT,KEY(booking_id,is_active))');
    const j=journal(other);
    const view=async(offset=420,source=input)=>{
      await db.query('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
      try{return await snapshotV2(db,offset,source,end);}finally{await db.rollback();}
    };
    assert.deepEqual(await view(),require('./fixtures/dispatch-v2/no-sample.json'));
    assert.deepEqual(await view(420,{}),require('./fixtures/dispatch-v2/partial.json'));
    assert.deepEqual(await view(null),require('./fixtures/dispatch-v2/unknown.json'));
    await db.query("INSERT INTO bookings VALUES (1,'OPEN','2027-01-01',NULL,0),(2,'OPEN','2026-01-02 01:00:00',NULL,0),(3,'OPEN','2026-01-02 01:00:01',NULL,0)");
    await db.query("INSERT INTO booking_status_logs SELECT id,id,'2026-01-01 22:00:00','OPEN' FROM bookings");
    assert.equal((await view()).delayed_count,null);
    const source=producer(j,()=>assert.fail(),()=>end);
    await assert.rejects(source.decision(1,1,'BOOKING_CREATED',end-7200000),/explicit/);
    await source.decision(1,1,'ADVANCE_DEFERRED',end-7200000);
    await source.decision(2,2,'OPERATOR_STARTED',end-600000);
    await source.decision(3,3,'SCHEDULER_RELEASED',end-599999);
    await j.eligibility(2,2,'STARTED',end-1);
    await db.query("INSERT INTO booking_driver_assignments VALUES (4,'2026-01-01 23:30:00',NULL,NULL,1),(5,'2026-01-02 00:00:00',NULL,NULL,1)");
    await db.query("INSERT INTO bookings VALUES (4,'DRIVER_ASSIGNED',NULL,NULL,0),(5,'DRIVER_ASSIGNED',NULL,NULL,0)");
    await j.outcome(id(1),'TECHNICAL_FAILURE',end-1800000);
    await db.beginTransaction();
    await assert.rejects(observeFinal({operationId:id(2),ledger:j,now:()=>end-1,
      run:async()=>{throw Error('synthetic')},invalidate:()=>assert.fail()}),/synthetic/);
    await db.rollback();
    await Promise.all([j,journal(db)].map(x=>x.outcome(id(2),'TECHNICAL_FAILURE',end-1)));
    await assert.rejects(j.outcome(id(2),'SUCCESS',end),/inconsistent/);
    await assert.rejects(observeFinal({operationId:id(3),ledger:j,now:()=>end,run:async()=>{
      throw Object.assign(Error('policy'),{statusCode:409});},invalidate:()=>assert.fail()}),/policy/);
    await j.open(id(7),end-300000);
    await j.open(id(7),end-300000);
    await other.end(); other=await connect();
    assert.deepEqual(await view(),require('./fixtures/dispatch-v2/alert.json'));
    await journal(other).resolve(id(7),end);
    assert.equal(await journal(other).resolve(id(7),end),false);
    assert.equal((await view()).unresolved_alert,false);
    assert.equal((await view(420,{})).failed_total,null);
    await db.query("INSERT INTO booking_status_logs VALUES(6,2,'2026-01-01 23:58:00','OPEN')");
    assert.equal((await view()).delayed_count,null);
    await journal(other).eligibility(2,6,'STARTED',end-120000);
    assert.equal((await view()).delayed_count,0);
    await db.query("SET time_zone='+00:00'");
    await db.query('UPDATE booking_status_logs SET created_at=DATE_SUB(created_at,INTERVAL 7 HOUR)');
    await db.query('UPDATE booking_driver_assignments SET assigned_at=DATE_SUB(assigned_at,INTERVAL 7 HOUR)');
    const utc=await view(0);
    assert.deepEqual([utc.assigned_count,utc.urgent_unassigned_count,utc.delayed_count],[1,1,0]);
    await db.query("INSERT INTO bookings SELECT seq+10,IF(seq<=200,'OPEN','COMPLETED'),'2026-02-01',NULL,0 FROM seq_1_to_10000");
    await db.query("INSERT INTO booking_status_logs SELECT id,id,'2026-01-01 15:00:00',status FROM bookings WHERE id>10");
    await db.query("INSERT INTO dispatch_eligibility SELECT id,id,'DEFERRED','2026-01-01 15:00:00',NULL FROM bookings WHERE id>10 AND status='OPEN'");
    await db.query("INSERT INTO booking_driver_assignments SELECT id,'2025-01-01',NULL,NULL,0 FROM bookings WHERE status='COMPLETED'");
    await db.query("INSERT INTO dispatch_outcomes SELECT UNHEX(SHA2(CONCAT('qa-',seq),256)),'TECHNICAL_FAILURE','2025-01-01' FROM seq_1_to_10000");
    const durations=[];
    for(let i=0;i<30;i++){
      const t=performance.now();const r=await view(0);durations.push(performance.now()-t);
      assert.equal(r.collection_ok,true);assert.equal(r.unassigned_count,203);
      assert.equal(r.failed_total,10002);assert.equal(r.failed_count,1);
    }
    durations.sort((a,b)=>a-b);
    console.log('30 samples ms median/p95/max',durations[14],durations[28],durations[29]);
  }finally{await other?.end();await db.end();}
});

test('a broken recorder and alarm do not mutate dispatch results or report normal',async()=>{
  const source=producer({outcome:async()=>{throw Error('unavailable');}},
    async()=>{throw Error('offline');},()=>end);
  let attempts=0;
  assert.equal(await source.dispatch(id(1),async()=>{attempts++;return 'ok';}),'ok');
  assert.equal(attempts,1);
  const original=Error('original');
  await assert.rejects(source.dispatch(id(2),async()=>{throw original;}),e=>e===original);
  const db={execute:async()=>[[{active:0,total:0,initial:0,assigned_count:0,
    unassigned_count:0,delayed_count:0,urgent_unassigned_count:0,missing_clock:0,missing_pickup:0}]]};
  const r=await source.snapshot(db,420,input,end);
  assert.equal(r.collection_ok,false);
  assert.equal(r.failed_count,null);
  assert.equal(r.delayed_count,null);
});
