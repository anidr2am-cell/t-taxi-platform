const test = require('node:test');
const assert = require('node:assert/strict');
const update = require('../src/services/adminCustomerBookingUpdate');
const { formatInstantAsServiceDateTime } = require('../src/utils/serviceDateTime.util');
const { assertNoPickupTimeConflict } = require('../src/policies/driverBookingConflictPolicy');
const { adminManualBookingUpdateSchema } = require('../src/validators/admin.validator');

function fixture({ status = 'CONFIRMED', assigned = false, conflicts = [], capacity = ['SEDAN', 'SUV'] } = {}) {
  const calls = { commits: 0, fields: null, logs: [], contact: [], checks: [], passengers: [], luggage: [] };
  const fields = { customer_user_id: 12, customer_name: 'QA guest', customer_phone: '+66800000000', customer_email: 'qa@example.invalid',
    service_type_id: 1, service_type_code: 'CITY_TRANSFER', vehicle_type_id: 1, vehicle_type_code: 'SEDAN',
    scheduled_pickup_at: '2026-12-20T10:00:00+07:00', payment_method: 'CARD', payment_status: 'PAID',
    origin_address: 'QA hotel', destination_address: 'QA airport', origin_lat: 12.9, origin_lng: 100.8, destination_lat: 13.6, destination_lng: 100.7,
    prefer_female_driver: 1, name_sign_text: 'QA SIGN', special_requests: 'Keep this request' };
  const booking = { id: 1, booking_number: 'TX202612200001', booking_source: 'CUSTOMER', total_amount: '1400.00', commission_exempt: 0, status };
  const metadata = { customerPayment: { method: 'CARD' }, messengerType: 'LINE', messengerId: 'QA', originLocation: {name: 'Old', nameTh: 'old Thai'}, campaign: 'retained' };
  const conn = { async commit() { calls.commits++; }, async query(sql, args) { calls.contact.push({sql,args}); } };
  const repo = {
    async findAdminManualBookingFieldsForUpdate() { return fields; },
    async findPassengersByBookingId() { return { adults: 2 }; }, async findLuggageByBookingId() { return { carriers20Inch: 1 }; },
    async findActiveAssignmentForUpdate() { return assigned ? {id: 7, driver_id: 9} : null; },
    async findBookingMetadataForUpdate() { return metadata; },
    async updateAdminManualBookingFields(_c, _id, next) { calls.fields = next; },
    async updatePassengers(_c, _id, p) { calls.passengers.push(p); }, async updateLuggage(_c, _id, l) { calls.luggage.push(l); },
    async findTransferByBookingId() { return {flight_number: 'QA1'}; }, async insertActivityLog(_c,_id,log) {calls.logs.push(log);},
  };
  const service = {
    bookingRepository: repo, mapExistingAdminManualPassengers: x => ({adults:x.adults,children:0,infants:0}), mapExistingAdminManualLuggage: x=>x,
    resolveAdminManualPassengers: (x,{existing})=>x?{...existing,...x}:undefined,
    resolveAdminManualLuggage: (x,{existing})=>x?{...existing,...x}:undefined,
    pricingService: {async resolveServiceType(code) {return {id:1,code};}},
    vehicleRepository: { async findTypeByCode(code) {return {id:code==='SUV'?2:1,code};}},
    vehicleRecommendationService: {async recommend() {return {selectableVehicles:capacity};}},
    driverRepository: {async findByIdForUpdate() {return {id:9};}, async findActiveAssignmentPickupsForConflict(_c,d,exclude) {calls.checks.push({d,exclude});return conflicts;}},
    formatThailandDateTime: formatInstantAsServiceDateTime, parseBookingMetadata: x=>structuredClone(x), async buildLocationMetadata(x) {return {name:x.name};},
    resolvePlaceAddress: x=>x.address, resolveAdminManualNameSignUpdate: (_x,f)=>({nameSign:Boolean(f.name_sign_text)}),
    async persistAdminManualTransfer(_c,_id,input) {calls.transfer=input.transfer;},
  };
  return {service,conn,booking,calls,fields,metadata};
}
const actor={id:5,role:'ADMIN'};
const save=(f,input={})=>update(f.service,f.conn,f.booking,{preserveFareConfirmed:true,...input},actor);

test('customer edit retains paid fare, owner, payment, options and customer metadata',async()=>{
  const f=fixture(),before=JSON.stringify(f.booking);await save(f,{customer:{name:'QA revised',email:'new@example.invalid'},memo:'New request'});
  assert.equal(f.calls.commits,1);assert.equal(f.calls.fields.totalAmount,'1400.00');assert.equal(f.calls.fields.paymentMethod,'CARD');assert.equal(f.calls.fields.paymentStatus,'PAID');
  assert.equal(f.calls.fields.customerUserId,12);assert.equal(f.calls.fields.customerName,'QA revised');assert.equal(f.calls.fields.specialRequests,'New request');
  assert.equal(f.calls.fields.preferFemaleDriver,true);assert.deepEqual(f.calls.fields.metadata,f.metadata);assert.equal(JSON.stringify(f.booking),before);
  assert.equal(f.calls.logs[0].actorRole,'ADMIN');assert.equal(f.calls.logs[0].payload.financialFieldsPreserved,true);
});
test('contact-only edit preserves assignment and does not run dispatch or settlement',async()=>{
  const f=fixture({assigned:true});await save(f,{customer:{phone:'+66811111111'}});assert.equal(f.calls.fields.customerPhone,'+66811111111');assert.equal(f.calls.contact.length,1);assert.match(f.calls.contact[0].sql,/contact_verified_at=NULL/);assert.equal(f.calls.checks.length,0);
});
test('route metadata is replaced instead of retaining the previous Thai place name',async()=>{
  const f=fixture();await save(f,{origin:{name:'New QA hotel',address:'New QA address',lat:12,lng:100}});assert.deepEqual(f.calls.fields.metadata.originLocation,{name:'New QA hotel'});assert.equal(f.calls.fields.originAddress,'New QA address');
});
test('assigned pickup change checks existing conflict policy excluding this booking',async()=>{
  const f=fixture({assigned:true});await save(f,{scheduledPickupAt:'2026-12-21T12:00:00+07:00'});assert.deepEqual(f.calls.checks,[{d:9,exclude:1}]);assert.equal(f.calls.fields.scheduledPickupAt,'2026-12-21 12:00:00');
});
test('conflicting pickup is rejected before any write',async()=>{
  const rows=[{booking_id:2,scheduled_pickup_at:'2026-12-21 12:00:00'}];const f=fixture({assigned:true,conflicts:rows});
  assert.throws(()=>assertNoPickupTimeConflict(rows,'2026-12-21 12:00:00'));
  await assert.rejects(save(f,{scheduledPickupAt:'2026-12-21T12:00:00+07:00'}));assert.equal(f.calls.fields,null);assert.equal(f.calls.commits,0);
});
test('vehicle type change cannot silently invalidate the assigned vehicle',async()=>{const f=fixture({assigned:true});await assert.rejects(save(f,{vehicleTypeCode:'SUV'}));assert.equal(f.calls.fields,null);});
test('vehicle capacity uses existing recommendation service',async()=>{const f=fixture({capacity:['SUV']});await assert.rejects(save(f,{passengers:{adults:3}}));assert.equal(f.calls.fields,null);});
for(const status of ['ON_ROUTE','DRIVER_ARRIVED','PICKED_UP','SETTLEMENT_PENDING','COMPLETED','CANCELLED','NO_SHOW'])test(`reject edit of ${status}`,async()=>{const f=fixture({status});await assert.rejects(save(f));assert.equal(f.calls.fields,null);assert.equal(f.calls.commits,0);});
for(const input of [{payoutAmount:800},{customerChargeAmount:1500},{paymentCollection:'ADMIN_COLLECTED'},{customer:{customerUserId:99}},{nameSign:false},{preferFemaleDriver:false}])test(`reject unsafe customer edit ${Object.keys(input)[0]}`,async()=>{const f=fixture();await assert.rejects(save(f,input));assert.equal(f.calls.fields,null);});
test('confirmation and administrator identity required',async()=>{const f=fixture();await assert.rejects(update(f.service,f.conn,f.booking,{},actor));await assert.rejects(update(f.service,f.conn,f.booking,{preserveFareConfirmed:true},{id:12,role:'CUSTOMER'}));assert.equal(f.calls.fields,null);});
test('update validator retains explicit fare preservation confirmation',()=>{const r=adminManualBookingUpdateSchema.validate({preserveFareConfirmed:true,customer:{name:'QA'},memo:''});assert.equal(r.error,undefined);assert.equal(r.value.preserveFareConfirmed,true);});

test('unchanged location keeps its saved multilingual names',async()=>{
 const f=fixture();await save(f,{origin:{address:f.fields.origin_address,name:'Localized UI name',lat:f.fields.origin_lat,lng:f.fields.origin_lng}});
 assert.deepEqual(f.calls.fields.metadata.originLocation,f.metadata.originLocation);
});
