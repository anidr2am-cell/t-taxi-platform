'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {install,supply}=require('../src/services/dispatchSupply.service');
const {atDispatch}=require('../src/services/dispatchObservation');
const {coverage}=require('../src/repositories/dispatchSupply.repository');
const {complete}=require('../src/repositories/dispatchCoverage.repository');
const writer='a'.repeat(32);
test('dispatch supply has no default connection and rejects ambiguous roster',()=>{
  const app={locals:{}};
  install(app,{enabled:false});
  assert.equal(app.locals.dispatchMetrics,undefined);
  assert.throws(()=>supply({writer,writers:[writer,writer]}),/roster/);
  assert.throws(()=>supply({writer,writers:[]}),/roster/);
});
test('offline supply preserves success and original failure exactly once',async()=>{
  let runs=0;
  const f=supply({writer,writers:[writer],connect:async()=>{throw Error('offline');}});
  try{
    const failure=Error('original');
    assert.equal(await f.dispatch(null,async()=>++runs),1);
    await assert.rejects(f.dispatch(null,async()=>{runs++;throw failure;}),e=>e===failure);
    assert.equal(runs,2);
  }finally{await f.close();}
});
const ci=process.env.GITHUB_ACTIONS==='true'&&process.env.GUEST_LOOKUP_TEST_DB==='qa_guest_lookup_ci'&&
  process.env.GUEST_LOOKUP_TEST_DB_HOST==='127.0.0.1'&&process.env.GUEST_LOOKUP_TEST_DB_PORT==='33317';
test('CI MariaDB: dedicated writer records independently, refuses missing roster',{skip:!ci},async()=>{
  const mysql=require('mysql2/promise');
  const opts={host:'127.0.0.1',port:33317,user:'root',password:''};
  const db=await mysql.createConnection(opts);
  const database='qa_supply_'+randomBytes(8).toString('hex');
  let f;
  try{
    await db.query('CREATE DATABASE '+database);
    await db.query('USE '+database);
    const sql=require('node:fs').readFileSync(require('node:path').resolve(__dirname,'../../database/80_dispatch_supply.sql'),'utf8');
    for(const part of sql.split(';'))if(part.trim())await db.query(part);
    f=supply({writer,writers:[writer],connect:()=>mysql.createConnection({...opts,database})});
    await f.ready;
    const app={locals:{dispatchMetrics:f}};
    assert.equal(await atDispatch({app},{locals:{}},async()=>17),17);
    await assert.rejects(f.dispatch(null,async()=>{throw Error('synthetic');}));
    const end=Math.ceil(Date.now()/1000)*1000;
    const proof=await coverage(db,[writer],end);
    assert.equal(proof.manifest.seals[0].last,2);
    assert.equal(await complete(db,end,proof.manifest),true);
    assert.equal(await complete(db,end,(await coverage(db,[writer,'c'.repeat(32)],end)).manifest),false);
  }finally{
    await f?.close();
    await db.end();
  }
});
