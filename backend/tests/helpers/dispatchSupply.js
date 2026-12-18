'use strict';
const assert=require('node:assert/strict');
const mysql=require('mysql2/promise');
const fs=require('node:fs');
const path=require('node:path');
const {supply,install}=require('../../src/services/dispatchSupply.service');
const {atDispatch}=require('../../src/services/dispatchObservation');
const {coverage}=require('../../src/repositories/dispatchSupply.repository');
const {complete}=require('../../src/repositories/dispatchCoverage.repository');

module.exports=async function exerciseSupply({opts,phase,id}){
  const db=await mysql.createConnection(opts);
  const feeds=[];
  try{
    assert.equal((await db.query('SELECT @@skip_networking isolated'))[0][0].isolated,1);
    const database='trider_supply_qa';
    if(phase==='before')await db.query('CREATE DATABASE trider_supply_qa');
    await db.query('USE trider_supply_qa');
    const writers=[id(800),id(801)];
    const connect=()=>mysql.createConnection({...opts,database});
    if(phase==='before'){
      const sql=fs.readFileSync(path.resolve(__dirname,'../../../database/80_dispatch_supply.sql'),'utf8');
      for(const part of sql.split(';'))if(part.trim())await db.query(part);
      for(const name of ['bookings','booking_status_logs','booking_driver_assignments'])
        await db.query('CREATE TABLE '+name+' LIKE trider_dispatch_qa.'+name);
      await db.query("CREATE USER 'qa_writer'@'localhost' IDENTIFIED BY ?",[opts.password]);
      for(const [table,grants] of [['dispatch_expected','SELECT,INSERT'],['dispatch_outcomes','SELECT,INSERT'],['dispatch_writers','SELECT,INSERT,UPDATE']])
        await db.query("GRANT "+grants+" ON trider_supply_qa."+table+" TO 'qa_writer'@'localhost'");
    }
    const apps=writers.map(writer=>{
      const app={locals:{}};
      feeds.push(install(app,{enabled:true,writer,writers,db:{...opts,database,user:'qa_writer'}},console));
      return app;
    });
    await Promise.all(feeds.map(f=>f.ready));
    const submit=(i,run)=>atDispatch({app:apps[i]},{locals:{dispatchOperationId:id(42)}},run);
    const count=async()=>Number((await db.query('SELECT COUNT(*) n FROM dispatch_outcomes'))[0][0].n);
    if(phase==='before'){
      await Promise.all([submit(0,async()=>1),submit(1,async()=>2)]);
      await assert.rejects(submit(0,async()=>{throw Error('QA technical');}));
      await assert.rejects(submit(1,async()=>{throw Object.assign(Error('QA refusal'),{statusCode:409});}));
      assert.equal(await count(),4);
      console.log('Two restricted writers, success/failure/refusal OK');
    }else{
      assert.equal(await count(),4);
      await submit(1,async()=>true);
      assert.equal(await count(),5);
      const end=Math.ceil(Date.now()/1000)*1000;
      const proof=await coverage(db,writers,end);
      assert.equal(await complete(db,end,proof.manifest),true);
      assert.equal(await complete(db,end,(await coverage(db,writers,end+20000)).manifest),false);
      const inspect=async()=>{
        await db.query('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
        try{return await feeds[0].snapshot(db,0,{coverage:{incidentsComplete:true},
          app:'qa',health:{status:200,body:{success:true,data:{app:'qa',status:'ok',database:'connected',timestamp:new Date(end).toISOString()}}}},end);}
        finally{await db.rollback();}
      };
      assert.equal((await inspect()).failed_total,null);
      await db.query('UPDATE dispatch_writers SET since_utc=UTC_TIMESTAMP()-INTERVAL 31 MINUTE');
      const r=await inspect();
      assert.equal(r.collection_ok,true);
      assert.equal(r.failed_total,1);
      assert.equal(r.failed_count,1);
      const dup=supply({writer:writers[0],writers,connect});
      feeds.push(dup);await dup.ready;
      assert.equal((await inspect()).failed_total,null);
      assert.equal(await dup.dispatch(null,async()=>17),17);
      assert.equal(await count(),5);
      console.log('Restart, warm-up, writer exclusion, stale pulse and v2 OK');
      await db.query('LOCK TABLES dispatch_expected WRITE');
      try{
        let calls=0;
        const start=performance.now();
        assert.equal(await submit(1,async()=>++calls),1);
        const elapsed=performance.now()-start;
        assert.ok(elapsed>=80&&elapsed<500);
        console.log('Reservation blocking ms',Math.round(elapsed));
      }finally{await db.query('UNLOCK TABLES');}
      assert.equal((await inspect()).failed_total,null);
    }
  }finally{await Promise.allSettled(feeds.map(f=>f.close()));await db.end();}
};
