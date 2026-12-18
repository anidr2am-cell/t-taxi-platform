'use strict';
const assert=require('node:assert/strict');
const express=require('express');
const request=require('supertest');
const container=require('../../src/helpers/container');
const Admin=require('../../src/services/adminDispatch.service');
const Driver=require('../../src/services/driverCall.service');
const Repo=require('../../src/repositories/booking.repository');
const {producer}=require('../../src/services/dispatchV2.service');
const {journal}=require('../../src/repositories/dispatchJournal.repository');

module.exports=async function paths({pool,db,id,when,source,snapshot,file}){
  await db.query('ALTER TABLE booking_driver_assignments ADD updated_at DATETIME NULL');
  await db.query("INSERT INTO bookings VALUES(6,'DRIVER_ASSIGNED','2026-01-03',NULL,0),(7,'OPEN','2026-01-03',NULL,0),(8,'OPEN','2026-01-03',NULL,0)");
  await db.query("INSERT INTO booking_driver_assignments(booking_id,driver_id,status,is_active) VALUES(6,1,'ASSIGNED',1)");
  await db.query("INSERT INTO booking_status_logs SELECT id,id,'2026-01-01 01:00:00',status FROM bookings WHERE id>=6");
  for(const n of [7,8])await journal(db).eligibility(n,n,'DEFERRED',when-1000);
  let fail,current;
  const repo=new Repo(pool);
  Object.assign(repo,{
    async findByBookingNumberForUpdate(c,n){
      const [[b]]=await c.query('SELECT * FROM bookings WHERE id=? FOR UPDATE',[Number(n.slice(-4))]);
      return {...b,booking_number:n,contact_status:'VERIFIED',vehicle_type_id:1};
    },
    async findActiveAssignmentForUpdate(c,b){
      return (await c.query('SELECT * FROM booking_driver_assignments WHERE booking_id=? AND is_active=1 FOR UPDATE',[b]))[0][0];
    },
    async hasReleasedAssignment(){return false;},
    async findActiveDriverBookingByNumberForUpdate(){return {status:'DRIVER_ASSIGNED'};},
    async updateStatus(c,b,status){await c.query('UPDATE bookings SET status=? WHERE id=?',[status,b]);},
    async insertStatusLog(){},
    async insertActivityLog(){if(fail)throw Error('QA rollback');}
  });
  const drivers={
    async findByIdForUpdate(c,id){return {id,is_active:1,status:'AVAILABLE',name:'QA'};},
    async findPrimaryVehicle(){return {id:1};},
    async findActiveAssignmentPickupsForConflict(){return [];},
    async findByUserIdForUpdate(){return {id:3,user_id:7,user_is_active:1,is_online:1,is_active:1,status:'AVAILABLE',name:'QA'};},
    async findMatchingVehicle(){return {id:1,vehicle_type_code:'SEDAN'};}
  };
  const admin=new Admin(pool,repo,drivers,{
    async transitionInTransaction(c,n,{status}){
      await repo.updateStatus(c,Number(n.slice(-4)),status);
      return {outboxId:1};
    }
  });
  admin.getDriverCandidates=async()=>({candidates:[{driverId:2}],assignmentVersion:1});
  const driver=new Driver(pool,repo,drivers,{validateBookingNumber:n=>n,mapDetail:r=>r});
  container.register('adminDispatchService',()=>admin);
  container.register('driverCallService',()=>driver);
  container.register('authService',()=>({verifyAccessToken:t=>({id:7,role:t==='driver'?'DRIVER':'ADMIN'})}));
  const app=express();
  app.locals.dispatchMetrics=source;
  app.use(express.json(),(req,res,next)=>{res.locals.dispatchOperationId=current;next();});
  app.use('/admin',require('../../src/routes/admin.dispatch.routes'));
  app.use('/driver',require('../../src/routes/driver.routes'));
  app.use((err,req,res,next)=>{if(!err.statusCode&&err.message!=='QA rollback')console.log(err.stack.slice(0,250));res.status(err.statusCode||500).end();});
  for(const [n,action,body] of [[6,'reassign-driver',{driverId:2,reason:'QA test'}],[7,'auto-assign',{useTopCandidate:true,expectedAssignmentVersion:1}],[8,'claim',{}]]){
    const url=(n===8?'/driver/calls/':'/admin/bookings/')+'TX20260101000'+n+'/'+action;
    const submit=(op,status)=>{
      current=id(n*10+op);
      return request(app).post(url).set('Authorization',n===8?'Bearer driver':'Bearer admin').send(body).expect(status);
    };
    const active=async()=> (await db.query('SELECT driver_id FROM booking_driver_assignments WHERE booking_id=? AND is_active=1',[n]))[0].map(r=>r.driver_id);
    console.log(action);
    fail=true;
    await submit(1,500);
    await submit(1,500);
    assert.deepEqual(await active(),n===6?[1]:[]);
    fail=false;
    await submit(2,200);
    await submit(n===8?2:3,n===8?200:409);
    assert.deepEqual(await active(),[n===8?3:2]);
  }
  const result=await snapshot('paths');
  assert.equal(result.failed_total,5);
  assert.equal(result.assigned_count,8);
  assert.equal(result.collection_ok,true);
  const fs=require('node:fs');
  const expected=i=>[id(i),'TECHNICAL_FAILURE',when];
  const write=i=>fs.appendFileSync(file,JSON.stringify(expected(i))+'\n',{flush:true});
  const a=await pool.getConnection();
  const b=await pool.getConnection();
  try{
    assert.notEqual(a.threadId,b.threadId);
    write(201);write(202);write(203);
    await Promise.all([journal(a).outcome(...expected(201)),journal(b).outcome(...expected(202))]);
    const missing=await snapshot('multi-gap');
    assert.equal(missing.collection_ok,false);
    assert.equal(missing.failed_total,null);
    const applied=await Promise.all([a,b].map(c=>journal(c).outcome(...expected(203))));
    assert.deepEqual(applied.sort(),[false,true]);
    const restored=await snapshot('multi-recovered');
    assert.equal(restored.collection_ok,true);
    assert.equal(restored.failed_total,8);
    console.log('Two connections, gap, concurrent replay OK');
    // Force a real statement to wait behind a separate connection.
    await a.query('LOCK TABLES dispatch_outcomes WRITE');
    try{
      let pending,reported=0;
      const timed=producer({outcome(...args){return pending=journal(b).outcome(...args);}},
        ()=>{reported++;return new Promise(()=>{});},()=>when,{recordTimeoutMs:50});
      const start=performance.now();
      assert.equal(await timed.dispatch(id(204),async()=>42),42);
      const elapsed=performance.now()-start;
      console.log('50ms journal deadline elapsed ms',elapsed);
      assert.ok(elapsed>=40 && elapsed<500);
      assert.equal(reported,1);
      await a.query('UNLOCK TABLES');
      assert.equal(await pending,true);
    } finally {await a.query('UNLOCK TABLES');}
  }finally{a.release();b.release();}
};
