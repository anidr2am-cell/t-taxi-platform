const test=require('node:test');
const assert=require('node:assert/strict');
const read=require('../src/services/returnTrip');
function setup({deny=false,status='COMPLETED',exists=false,service='AIRPORT_PICKUP'}={}){
 const row={service_type_code:service,status,origin_address:'Airport',origin_airport_iata:'BKK',
   destination_address:'Hotel',destination_lat:'12.9',adults:2,carriers_20_inch:1,vehicle_type_code:'SUV',
   metadata:{adminManualPricing:{payoutAmount:700}},customer_phone_digits:'00000000'};
 const calls=[];
 const conn={release:()=>calls.push('release'),query:async sql=>{
   assert.match(sql,/^\s*SELECT/);assert.match(sql,/INTERVAL 14 DAY/);
   calls.push('select');return [exists?[{}]:[]];
 }};
 const api={pool:{getConnection:async()=>conn},bookings:{findGuestLookupBookingByNumber:async()=>row},
 bookingService:{assertCustomerOrGuestAccess:async()=>{calls.push('auth');if(deny)throw Error('denied');}}};
 return {calls,go:()=>read(api,'QA',null,'test')};
}
test('return trip requires booking access before search',async()=>{
 const x=setup({deny:true});await assert.rejects(x.go(),/denied/);assert.deepEqual(x.calls,['auth','release']);
});
test('reverse endpoints without copying prices, payment or settlement',async()=>{
 const x=setup();const r=await x.go();assert.equal(r.origin.name,'Hotel');assert.equal(r.destination.code,'BKK');
 assert.equal(r.luggage20,1);assert.equal(r.vehicle,'SUV');assert.equal(r.adults,2);
 assert.doesNotMatch(JSON.stringify(r),/payout|payment|metadata|token|settlement/i);
 assert.deepEqual(x.calls,['auth','select','release']);
});
for(const opts of [{exists:true},{status:'NO_SHOW'},{status:'CANCELLED'},{service:'AIRPORT_DROPOFF'}])
 test('no offer '+JSON.stringify(opts),async()=>assert.deepEqual(await setup(opts).go(),{available:false}));
