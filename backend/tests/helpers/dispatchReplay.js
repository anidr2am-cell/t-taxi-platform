'use strict';
// Each replay runs in an independent process against the local pipe only.
const assert=require('node:assert/strict');
const mysql=require('mysql2/promise');
const {journal}=require('../../src/repositories/dispatchJournal.repository');
async function main(){
  assert.match(process.env.QA_PIPE,/^triderqa[a-f0-9]{32}$/);
  const db=await mysql.createConnection({socketPath:'\\\\.\\pipe\\'+process.env.QA_PIPE,
    user:'root',password:process.env.QA_SECRET,database:'trider_dispatch_qa'});
  try{
    assert.equal((await db.query('SELECT @@skip_networking AS isolated'))[0][0].isolated,1);
    const applied=await journal(db).outcome(process.argv[2],'SUCCESS',Number(process.argv[3]));
    process.stdout.write(applied?'insert':'duplicate');
  }finally{await db.end();}
}
main().catch(()=>{process.exitCode=1;});
