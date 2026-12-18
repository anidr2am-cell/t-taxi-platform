'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const {generate}=require('../src/services/dispatchSnapshot.service');
const now=Date.parse('2026-01-01T17:00:00Z');
const evidence={generated_at:new Date(now).toISOString(),service_ok:true,
  unresolved_alert:false,continuous:true,failed_total:7,total_at_window_start:7,
  window_start:'2026-01-01T16:30:00.000Z'};
const row={assigned_count:'0',unassigned_count:0,urgent_unassigned_count:0,
  delayed_count:0,missing_clock:0,missing_pickup:0};
const fake=(values={})=>({execute:async()=>[[{...row,...values}]]});
const run=(values={},signals={})=>generate(fake(values),0,{...evidence,...signals},now);

test('fixed anonymous examples distinguish zero samples, failures and no coverage',async()=>{
  assert.deepEqual(await run(),require('./fixtures/dispatch-v1/no-sample.json'));
  assert.deepEqual(await run({assigned_count:2,unassigned_count:3,delayed_count:2,
    urgent_unassigned_count:1},{failed_total:8,unresolved_alert:true}),
    require('./fixtures/dispatch-v1/alert.json'));
  assert.deepEqual(await generate(fake(),0,{},now),require('./fixtures/dispatch-v1/partial.json'));
  assert.deepEqual(await generate({execute(){throw Error('private');}},0,evidence,now),
    require('./fixtures/dispatch-v1/unknown.json'));
});
test('counter loss, resets and stale observations never become zero failures',async()=>{
  for (const delta of [{continuous:false},{failed_total:6},{failed_total:Infinity},
    {failed_total:-1},{failed_total:1.1},{generated_at:'old'},{window_start:null}]) {
    const r=await run({},delta);
    assert.equal(r.failed_count,null);
    assert.equal(r.collection_ok,false);
  }
});
test('fail closed on wrong bounds, missing timestamps and invalid numeric fields',async()=>{
  for (const delta of [{missing_clock:1},{missing_pickup:1},{delayed_count:2},
    {unassigned_count:null},{assigned_count:'-1'},{urgent_unassigned_count:0.1}]) {
    assert.equal((await run(delta)).collection_ok,false);
  }
  assert.equal((await generate(fake(),undefined,evidence,now)).collection_ok,false);
  const r=await run({customer_phone:'private'},{service_ok:false,raw:'private'});
  assert.equal(r.collection_ok,true);
  assert.equal(r.service_ok,false);
  assert.equal(JSON.stringify(r).includes('private'),false);
});
test('actual aggregate query on isolated in-memory tables, Bangkok midnight and re-open clock',
  {skip:!process.getBuiltinModule?.('node:sqlite')},async()=>{
  const db=new (process.getBuiltinModule('node:sqlite').DatabaseSync)(':memory:');
  try{
    db.exec(`
      CREATE TABLE bookings(id INT,status TEXT,scheduled_pickup_at TEXT,deleted_at TEXT,is_archived INT,driver_id INT);
      CREATE TABLE booking_driver_assignments(booking_id INT,assigned_at TEXT,unassigned_at TEXT,is_active INT,deleted_at TEXT);
      CREATE TABLE booking_status_logs(booking_id INT,created_at TEXT,from_status TEXT,to_status TEXT);
      INSERT INTO bookings VALUES
        (1,'OPEN','2026-01-02 01:00:00',NULL,0,NULL),
        (2,'CONFIRMED','2026-01-02 01:00:01',NULL,0,NULL),
        (3,'PENDING','2026-01-01 23:59:59',NULL,0,12),
        (4,'OPEN',NULL,NULL,1,NULL),(5,'OPEN',NULL,'deleted',0,NULL),
        (6,'DRIVER_ASSIGNED',NULL,NULL,0,1),(7,'CANCELLED',NULL,NULL,0,NULL),
        (8,'OPEN',NULL,NULL,0,NULL),(9,'COMPLETED',NULL,NULL,0,NULL);
      INSERT INTO booking_driver_assignments VALUES
        (6,'2026-01-02 00:00:00',NULL,1,NULL),
        (2,'2026-01-01 23:30:00','2026-01-01 23:55:00',0,NULL),
        (8,'2026-01-01 23:30:01',NULL,1,NULL);
      INSERT INTO booking_status_logs VALUES
        (1,'2026-01-01 23:50:00',NULL,'OPEN'),
        (2,'2026-01-01 20:00:00',NULL,'OPEN'),
        (2,'2026-01-01 23:55:00','DRIVER_ASSIGNED','CONFIRMED'),
        (3,'2026-01-01 23:50:01',NULL,'PENDING');`);
    const conn={execute:({sql},args)=>[db.prepare(sql).all(...args)]};
    const r=await generate(conn,420,evidence,now);
    assert.equal(r.collection_ok,true);
    assert.deepEqual([r.assigned_count,r.unassigned_count,r.delayed_count,r.urgent_unassigned_count],[2,3,1,2]);
    db.exec("DELETE FROM booking_status_logs WHERE booking_id=2 AND from_status='DRIVER_ASSIGNED'");
    assert.equal((await generate(conn,420,evidence,now)).delayed_count,null);
  }finally{db.close();}
});
