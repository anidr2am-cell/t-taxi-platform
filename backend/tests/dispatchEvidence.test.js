'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {collect}=require('../src/services/dispatchEvidence.service');
const now=Date.parse('2026-01-01T17:00:00.000Z');
const iso=delta=>new Date(now+delta).toISOString();
const db={async execute(){return [[{assigned_count:0,unassigned_count:0,
  urgent_unassigned_count:0,delayed_count:0,missing_clock:0,missing_pickup:0}]];}};
const sample=()=>Array.from({length:31},(_,i)=>({at:iso((i-30)*60000),
  epoch:'qa',sequence:100+i,total:7+(i>=5?1:0)+(i===30?1:0),complete:true}));
const health=(fields={})=>({status:200,body:{success:true,data:{
  app:'qa',timestamp:iso(-500),database:'connected',status:'ok',...fields,
}}});
const run=(extra={})=>collect(db,420,{
  health:()=>health(),failures:sample,alerts:({at})=>({at,complete:true,unresolved:false}),
  ...extra,
},'qa',now);
test('cumulative difference counts final interval, repeated collection is stable',async()=>{
  const r=await run();
  assert.equal(r.collection_ok,true);
  assert.equal(r.failed_count,2);
  assert.equal(r.failed_total,9);
  assert.deepEqual(await run(),r);
});
test('complete quiet window vs incomplete coverage',async()=>{
  assert.deepEqual(await run({failures:()=>sample().map(p=>({...p,total:7}))}),
    require('./fixtures/dispatch-v1/no-sample.json'));
  for(const patch of [{epoch:'reset'},{total:0},{sequence:0},{complete:false},
    {at:iso(-1)},{total:10},{total:NaN},{sequence:109}]){
    const s=sample();
    Object.assign(s[5],patch);
    const r=await run({failures:()=>s});
    assert.equal(r.failed_count,null);
    assert.equal(r.failed_total,null);
    assert.equal(r.collection_ok,false);
  }
  assert.equal((await run({failures:()=>sample().slice(1)})).failed_count,null);
});
test('200 degraded is unhealthy, wrong app, stale, future and contradictory are unknown',async()=>{
  const r=await run({health:()=>health({status:'degraded',database:'disconnected'})});
  assert.equal(r.service_ok,false);
  assert.equal(r.collection_ok,true);
  for(const patch of [{app:'wrong'},{timestamp:iso(-30001)},{timestamp:iso(1)},
    {database:'disconnected'}, {timestamp:undefined}]){
    assert.equal((await run({health:()=>health(patch)})).service_ok,null);
  }
});
test('missing providers, stale alerts and exceptions do not expose data',async()=>{
  const r=await run({health:()=>{throw Error('private')},failures:undefined,
    alerts:()=>({at:iso(-1),complete:true,unresolved:false})});
  assert.deepEqual(r,require('./fixtures/dispatch-v1/partial.json'));
});
