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
