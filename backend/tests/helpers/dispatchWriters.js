'use strict';
const {expectOperation}=require('../../src/repositories/dispatchCoverage.repository');
const {multiSnapshot}=require('../../src/services/dispatchV2.service');
const {journal}=require('../../src/repositories/dispatchJournal.repository');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

module.exports=async function verify({pool,db,id,end,when,input,dir,read}){
  const writers=[id(501),id(502)];
  const seals=writers.map(writer=>({writer,last:0,continuous:true,through:input.coverage.through}));
  const records=[...new Set([...read().map(e=>e[0]),id(204)])];
  const a=await pool.getConnection(),b=await pool.getConnection();
  try{
    for(const [i,op] of records.entries()){
      const s=seals[i%2];
      await expectOperation(i%2?a:b,s.writer,++s.last,op);
    }
    const inspect=async(manifest,ok,name)=>{
      await db.query('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
      try{
        const r=await multiSnapshot(db,0,{...input,coverage:{...input.coverage,manifest}},end);
        assert.equal(r.collection_ok,ok);
        assert.equal(r.failed_total,ok?8:null);
        if(name)fs.writeFileSync(path.join(dir,name+'.json'),JSON.stringify(r,null,2)+'\n');
      }finally{await db.rollback();}
    };
    const all={writers,seals};
    await inspect(undefined,false);
    await inspect({writers,seals:seals.slice(1)},false,'writer-missing');
    await inspect({writers,seals:[seals[0],seals[0]]},false);
    await inspect(all,true);
    const s=seals[1];
    s.last+=2;
    await expectOperation(a,s.writer,s.last,id(602));
    await journal(b).outcome(id(602),'SUCCESS',when);
    await inspect(all,false);
    await expectOperation(b,s.writer,s.last-1,id(601));
    await inspect(all,false,'writer-gap');
    await assert.rejects(expectOperation(a,s.writer,s.last,id(603)),/conflict/);
    const execute=require('node:util').promisify(require('node:child_process').execFile);
    const replay=()=>execute(process.execPath,[path.join(__dirname,'dispatchReplay.js'),id(601),String(when)],
      {windowsHide:true,timeout:10000,env:{QA_PIPE:process.env.QA_PIPE,QA_SECRET:process.env.QA_SECRET,
        SystemRoot:process.env.SystemRoot}});
    const done=await Promise.all([replay(),replay()]);
    assert.deepEqual(done.map(x=>x.stdout).sort(),['duplicate','insert']);
    await inspect(all,true,'writer-recovered');
    console.log('writer seals, missing sequence, missing outcome, replay OK');
  }finally{a.release();b.release();}
};
