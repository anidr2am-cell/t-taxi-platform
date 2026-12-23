const types=["DRIVER_CALL_AVAILABLE","DRIVER_URGENT_CALL_NEW","DRIVER_ASSIGNED","DRIVER_REASSIGNED","ADMIN_RELEASED","BOOKING_CANCELLED","BOOKING_NO_SHOW","COMMISSION_REQUIRED","SETTLEMENT_REJECTED","SETTLEMENT_APPROVED","FLIGHT_DELAYED","FLIGHT_CANCELLED","FLIGHT_LANDED","CUSTOMER_GATE_ARRIVED","CUSTOMER_BOOKING_UPDATED"];
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {driverPush}=require('../src/services/driverPush');
for(const type of types) test('device language and role isolation '+type,()=>{
 const n=Object.freeze({type,booking_number:'TEST',audience_role:'DRIVER',title:'old',body:'old',payload:{assignmentId:17}});
 for (const device_name of [null,'T-Ride Web','TRider Driver Android (ko)','TRider Driver Web (ko)','TRider Driver Android (th)']){
  const msg=driverPush(n,{device_name}); const ko=device_name?.endsWith('(ko)');
  for(const part of [msg.title,msg.body]){assert.match(part,ko?/[가-힣]/:/[ก-๛]/); assert.doesNotMatch(part,ko?/[ก-๛]/:/[가-힣]/);}
  assert.equal(msg.payload,n.payload); assert.equal(msg.type,type); assert.match(msg.body,/TEST/);
  for(const audience_role of ['CUSTOMER','ADMIN',null]){const other={...n,audience_role};assert.equal(driverPush(other,{device_name}),other);}
 }
});
