'use strict';

// Disposable Windows named pipe only. No default host or production credentials.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const mysql=require('mysql2/promise');
const {producer}=require('../../src/services/dispatchV2.service');
const {journal}=require('../../src/repositories/dispatchJournal.repository');
const {createHash}=require('node:crypto');
const end=Date.parse('2026-01-01T17:00:00Z');
const at=new Date(end).toISOString();
const when=end-5000;
const id=i=>i.toString(16).padStart(32,'0');
const phase=process.argv[2];
assert.match(process.env.QA_PIPE,/^triderqa[a-f0-9]{32}$/);
assert.ok(process.env.QA_SECRET);
assert.ok(['before','after'].includes(phase));
const opts={socketPath:'\\\\.\\pipe\\'+process.env.QA_PIPE,user:'root',password:process.env.QA_SECRET};
const dir=path.join(__dirname,'../fixtures/dispatch-v2/generated');
const file=path.join(process.env.QA_DIR,process.env.QA_PIPE+'.ndjson');
const input={app:'qa',health:{status:200,body:{success:true,data:{
  app:'qa',status:'ok',database:'connected',timestamp:at}}},
  coverage:{through:at,sinceMs:end-1800000,outcomesComplete:true,incidentsComplete:true}};

async function exercise(pool,db,recorder,snapshot){
  const express=require('express');
  const request=require('supertest');
  const container=require('../../src/helpers/container');
  const Admin=require('../../src/services/adminDispatch.service');
  const Repo=require('../../src/repositories/booking.repository');
  const repo=new Repo(pool);
  // Reduced schema. Keep the real insert and service transaction; substitute
  // driver lookup, status transition, activity and outbound delivery.
  Object.assign(repo,{
    async findByBookingNumberForUpdate(c,n){
      const [[b]]=await c.query('SELECT id,status,scheduled_pickup_at FROM bookings WHERE id=? FOR UPDATE',[Number(n.slice(-4))]);
      return {...b,booking_number:n,contact_status:'VERIFIED'};
    },
    async findActiveAssignmentForUpdate(c,b){
      const [[a]]=await c.query('SELECT booking_id FROM booking_driver_assignments WHERE booking_id=? AND is_active=1',[b]);
      return a;
    },
    async insertActivityLog(){},
  });
  let fail=false;
  const admin=new Admin(pool,repo,{
    async findByIdForUpdate(){return {id:1,name:'QA',is_active:1,status:'AVAILABLE'};},
    async findActiveAssignmentPickupsForConflict(){return [];},
    async findPrimaryVehicle(){return {id:1};},
  },{
    async transitionInTransaction(c,n,{status}){
      if(fail) throw Error('synthetic transaction failure');
      await c.execute('UPDATE bookings SET status=? WHERE id=?',[status,Number(n.slice(-4))]);
      return {outboxId:1};
    }
  },null,null,{async dispatchOutboxIds(){if(postCommit) throw Error('synthetic notification failure');}});
  let postCommit=false;
  container.register('adminDispatchService',()=>admin);
  container.register('authService',()=>({verifyAccessToken:()=>({id:7,role:'ADMIN'})}));
  const app=express();
  let current;
  app.use(express.json(),(req,res,next)=>{res.locals.dispatchOperationId=current;next();});
  app.use('/admin',require('../../src/routes/admin.dispatch.routes'));
  app.use((err,req,res,next)=>res.status(err.statusCode||500).end());
  async function submit(n,operation,expected){
    current=id(operation);
    await request(app).post('/admin/bookings/TX20260101'+String(n).padStart(4,'0')+'/assign-driver')
      .set('Authorization','Bearer synthetic').send({driverId:1}).expect(expected);
  }
  await submit(1,1,200);
  assert.equal((await db.query('SELECT COUNT(*) n FROM dispatch_outcomes'))[0][0].n,0);
  app.locals.dispatchMetrics=recorder;
  await submit(2,2,200);
  await submit(2,3,409);
  const normal=await snapshot('assigned');
  assert.equal(normal.assigned_count,2);
  assert.equal(normal.failed_count,0);
  fail=true;
  await submit(3,4,500);
  await submit(3,4,500);
  const [[r]]=await db.query('SELECT COUNT(*) n FROM booking_driver_assignments WHERE booking_id=3');
  assert.equal(r.n,0);
  fail=false;
  await submit(3,5,200);
  postCommit=true;
  await submit(4,6,500);
  const [[post]]=await db.query("SELECT result FROM dispatch_outcomes WHERE operation_key=UNHEX(SHA2(?,256))",[id(6)]);
  assert.equal(post.result,'SUCCESS');
  await journal(db).open(id(99),when);
  const incident=await snapshot('incident');
  assert.equal(incident.failed_total,1);
  assert.equal(incident.assigned_count,4);
  assert.equal(incident.unresolved_alert,true);
  fail=true;
  await submit(5,7,500);
  const gap=await snapshot('gap');
  assert.equal(gap.collection_ok,false);
  assert.equal(gap.failed_total,null);
}

async function main(){
  const db=await mysql.createConnection(opts);
  let pool;
  try{
    const [[info]]=await db.query('SELECT @@skip_networking AS isolated,VERSION() version');
    assert.equal(info.isolated,1);
    console.log(phase,info);
    if(phase==='before') await db.query('CREATE DATABASE trider_dispatch_qa');
    await db.query('USE trider_dispatch_qa');
    await db.query("SET time_zone='+00:00'");
    if(phase==='before'){
      for(const sql of fs.readFileSync(path.join(__dirname,'../fixtures/dispatch-v2/schema.sql'),'utf8').split(';')){
        if(sql.trim()) await db.query(sql);
      }
      await db.query('CREATE TABLE bookings(id INT PRIMARY KEY,status VARCHAR(25),scheduled_pickup_at DATETIME,deleted_at DATETIME,is_archived INT)');
      await db.query("INSERT INTO bookings SELECT seq,'OPEN','2026-01-03',NULL,0 FROM seq_1_to_5");
      await db.query('CREATE TABLE booking_status_logs(id INT PRIMARY KEY,booking_id INT,created_at DATETIME,to_status VARCHAR(25))');
      await db.query("INSERT INTO booking_status_logs SELECT id,id,'2026-01-01 01:00:00',status FROM bookings");
      await db.query("CREATE TABLE booking_driver_assignments(id INT AUTO_INCREMENT PRIMARY KEY,booking_id INT,driver_id INT,driver_vehicle_id INT,status VARCHAR(30),assigned_by_user_id INT,assignment_reason VARCHAR(100),assigned_at DATETIME DEFAULT '2026-01-01 16:59:55',unassigned_at DATETIME,deleted_at DATETIME,is_active INT)");
      for(let i=1;i<=5;i++)await journal(db).eligibility(i,i,'DEFERRED',when-1000);
      fs.mkdirSync(dir,{recursive:true});
    }
    await require('./dispatchSupply')({opts,phase,id});
    const ledger=journal(db);
    const read=()=>fs.readFileSync(file,'utf8').trim().split('\n').map(JSON.parse);
    async function complete(){
      const rows=(await db.query('SELECT HEX(operation_key) k,result,UNIX_TIMESTAMP(occurred_utc)*1000 AS ms FROM dispatch_outcomes'))[0];
      const expected=new Map(read().map(([op,result,ms])=>[createHash('sha256').update(op).digest('hex').toUpperCase(),[result,ms]]));
      return expected.size===rows.length && rows.every(r=>expected.get(r.k)?.[0]===r.result && expected.get(r.k)[1]===Number(r.ms));
    }
    const source=producer({async outcome(...event){
      fs.appendFileSync(file,JSON.stringify(event)+'\n',{flush:true});
      if(event[0]===id(7)) throw Error('injected journal gap');
      return ledger.outcome(...event);
    }},async()=>{},()=>when);
    async function snapshot(name){
      const covered=await complete();
      await db.query('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
      let r;
      try{r=await source.snapshot(db,0,{...input,coverage:{...input.coverage,outcomesComplete:covered}},end);}
      finally{await db.rollback();}
      assert.equal(Object.keys(r).length,13);
      fs.writeFileSync(path.join(dir,name+'.json'),JSON.stringify(r,null,2)+'\n');
      return r;
    }
    if(phase==='before'){
      pool=mysql.createPool({...opts,database:'trider_dispatch_qa',connectionLimit:2});
      await exercise(pool,db,source,snapshot);
    }else{
      const gap=await snapshot('restart-gap');
      assert.equal(gap.collection_ok,false);
      assert.equal(gap.failed_total,null);
      assert.equal(gap.unresolved_alert,true);
      assert.equal(gap.assigned_count,4);
      const events=read();
      assert.equal(events.length,7);
      for(let i=0;i<2;i++)for(const event of events) await ledger.outcome(...event);
      assert.equal(await complete(),true);
      const fixed=await snapshot('recovered');
      assert.equal(fixed.failed_total,2);
      assert.equal(fixed.unresolved_alert,true);
      await ledger.resolve(id(99),end);
      const closed=await snapshot('resolved');
      assert.equal(closed.unresolved_alert,false);
      assert.equal(closed.collection_ok,true);
      assert.equal(closed.failed_count,2);
      assert.equal(closed.assigned_count,4);
      console.log('Restart, replay twice, resolution OK');
      pool=mysql.createPool({...opts,database:'trider_dispatch_qa',connectionLimit:2});
      await require('./dispatchPaths')({pool,db,id,when,source,snapshot,file});
      await require('./dispatchWriters')({pool,db,id,end,when,input,dir,read});
    }
  }finally{await pool?.end();await db.end();}
}
main().catch(err=>{console.error(err.code||err.name,err.message.slice(0,160),err.stack.split('\n')[1]);process.exitCode=1;});
