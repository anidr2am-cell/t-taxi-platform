'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { driverNumber } = require('../src/utils/driverNumber');
const { directory, save, match } = require('../src/repositories/adminDriverLabels');
const DriverProfile = require('../src/services/driverProfile.service');

test('driver numbers are unique across padding boundaries and independent of login',()=>{
  const numbers = [1,99,999,1000,10000].map(driverNumber);
  assert.deepEqual(numbers,['D001','D099','D999','D1000','D10000']);
  assert.equal(driverNumber(undefined),null);
  const profile = DriverProfile.prototype.mapProfile({driver_id:7,name:'Real',admin_alias:'PRIVATE',messenger_name:'PRIVATE'});
  assert.equal(profile.driverNumber,'D007');
  assert.ok(!JSON.stringify(profile).includes('PRIVATE'));
});
test('directory update binds both strings and targets only a live driver', async()=>{
  const db={execute:async(sql,args)=>{
    assert.match(sql,/WHERE d.id=\? AND d.deleted_at IS NULL/);
    assert.deepEqual(args,["O'Neil",'ก้อง',7]);
    assert.ok(!sql.includes("O'Neil"));
    return [{affectedRows:1}];
  },query:async()=>[[{driverId:7,displayName:'Real'}]]};
  assert.equal(await save(db,7,{adminAlias:"O'Neil",messengerName:'ก้อง'}),true);
  assert.equal((await directory(db))[0].driverNumber,'D007');
  assert.throws(()=>match('b;'));
});
test('directory read and write reject customer and driver roles before SQL',()=>{
  const routes=require('../src/routes/admin.dispatch.routes').stack.map(l=>l.route).filter(r=>r && ['/drivers/directory','/drivers/:id/labels'].includes(r.path));
  assert.equal(routes.length,2);
  for(const r of routes){
    for(const role of ['CUSTOMER','DRIVER','ADMIN','SUPER_ADMIN']){
      let result='not-called';
      r.stack[1].handle({user:{role}}, {},err=>{result=err?.statusCode??200;});
      assert.equal(result,role.endsWith('ADMIN')?200:403);
    }
    if(r.methods.patch){
      for(const [adminAlias,ok] of [['',true],['별칭',true],['x'.repeat(61),false],['a\nb',false]]){
        let valid;
        const req={params:{id:'7'},body:{adminAlias,messengerName:'LINE',name:'unsafe'}};
        r.stack[2].handle(req,{},err=>{valid=!err;});
        assert.equal(valid,ok);
        if(ok)assert.equal(req.body.name,undefined);
      }
    }
  }
});
