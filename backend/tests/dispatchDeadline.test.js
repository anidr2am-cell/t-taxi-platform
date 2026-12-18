'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {producer}=require('../src/services/dispatchV2.service');

test('late journal rejection and stalled gap handler preserve the original failure',async()=>{
  let rejectWrite,reports=0;
  const p=producer({outcome:()=>new Promise((_,reject)=>{rejectWrite=reject;})},
    ()=>{reports++;return new Promise(()=>{});},Date.now,{recordTimeoutMs:10});
  const failure=Error('dispatch failed');
  await assert.rejects(p.dispatch('a'.repeat(32),async()=>{throw failure;}),e=>e===failure);
  rejectWrite(Error('late failure'));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(reports,1);
});

test('stuck writes keep their slot after timeout, excess calls still dispatch',async()=>{
  let writes=0,runs=0,gaps=0;
  const p=producer({outcome(){writes++;return new Promise(()=>{});}},
    ()=>{gaps++;},Date.now,{recordTimeoutMs:15,maxPending:2});
  const send=()=>p.dispatch('a'.repeat(32),async()=>++runs);
  assert.deepEqual(await Promise.all([send(),send(),send()]),[1,2,3]);
  assert.equal(await send(),4);
  assert.equal(writes,2);
  assert.equal(gaps,1);
});
test('missing and stale stream seals fail closed before any SQL',async()=>{
  const {complete}=require('../src/repositories/dispatchCoverage.repository');
  const writer='b'.repeat(32);
  for(const seals of [[],[{writer,last:0,continuous:true,through:'old'}]]){
    assert.equal(await complete(null,0,{writers:[writer],seals}),false);
  }
});
