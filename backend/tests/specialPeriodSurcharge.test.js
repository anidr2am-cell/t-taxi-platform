process.env.NODE_ENV='test';process.env.DB_USER='test';process.env.DB_NAME='test';
process.env.JWT_ACCESS_SECRET='test-secret-123456789012345';process.env.JWT_REFRESH_SECRET='test-refresh-123456789012345';
const {test}=require('node:test');const assert=require('node:assert/strict');
const {SpecialPeriodSurchargeService,validateConfig,assertSurchargeAcknowledged}=require('../src/services/specialPeriodSurcharge.service');
const PricingService=require('../src/services/pricing.service');
const config=()=>({revision:0,periods:[{startDate:'2026-12-24',endDate:'2027-01-03',active:true,vehicleAmounts:{SEDAN:200,SUV:300,VAN:0}}]});
const make=()=>new SpecialPeriodSurchargeService({read:async()=>config()},{});
test('Bangkok inclusive dates and UTC midnight edges, independent of host TZ',async()=>{
 const s=make();
 for(const value of ['2026-12-23T17:00:00Z','2026-12-24T00:00:00+07:00','2027-01-03T23:59:59.999+07:00','2027-01-03 23:59:59'])assert.equal((await s.charge(value,'SEDAN')).amount,200,value);
 for(const value of ['2026-12-23T16:59:59.999Z','2027-01-03T17:00:00Z','2027-01-04 00:00:00'])assert.equal(await s.charge(value,'SEDAN'),null,value);
});
test('vehicle amounts, quantity, date-free catalog and currency are explicit',async()=>{
 const s=make();assert.equal((await s.charge('2026-12-25T00:00:00+07:00','SUV',2)).amount,600);
 assert.equal(await s.charge('2026-12-25T00:00:00+07:00','VAN'),null);
 assert.equal(await s.charge(null,'SEDAN'),null);
 await assert.rejects(()=>s.charge('2026-12-25T00:00:00+07:00','SEDAN',1,'USD'),{errorCode:'INQUIRY_REQUIRED'});
});
test('disabled, single-day periods, adjacent periods and leap days',async()=>{
 const c=config();c.periods[0].active=false;
 const s=new SpecialPeriodSurchargeService({read:async()=>c},{});assert.equal(await s.charge('2026-12-25T00:00:00+07:00','SEDAN'),null);
 c.periods[0].active=true;c.periods[0].endDate=c.periods[0].startDate;
 assert.equal((await s.charge('2026-12-24T16:59:59Z','SEDAN')).amount,200);assert.equal(await s.charge('2026-12-24T17:00:00Z','SEDAN'),null);
 c.periods.push({...c.periods[0],startDate:'2026-12-25',endDate:'2026-12-26'});assert.doesNotThrow(()=>validateConfig(c));
 c.periods[0].startDate='2028-02-29';c.periods[0].endDate='2028-02-29';assert.doesNotThrow(()=>validateConfig(c));
});
test('bad date, reversed interval, negative/fractional amounts and inclusive overlap rejected',()=>{
 for(const patch of [{startDate:'2026-02-30'},{startDate:'0000-01-01'},{endDate:'2026-12-23'},{vehicleAmounts:{SEDAN:-1}},{vehicleAmounts:{SEDAN:1.234}}]){
  const c=config();Object.assign(c.periods[0],patch);assert.throws(()=>validateConfig(c),{errorCode:'SPECIAL_PERIOD_INVALID'});
 }
 const c=config();c.periods.push({...c.periods[0],startDate:'2027-01-03',endDate:'2027-01-05'});assert.throws(()=>validateConfig(c),/overlap/);
});
test('unknown retired vehicles rejected, generated IDs and saved audit actor forwarded',async()=>{
 let saved;
 const s=new SpecialPeriodSurchargeService({read:async()=>config(),save:async(...a)=>{saved=a;}},{findActiveTypesOrdered:async()=>[{code:'SEDAN'}]});
 await assert.rejects(()=>s.save(config(),9),{errorCode:'SPECIAL_PERIOD_VEHICLE'});
 const c=config();c.periods[0].vehicleAmounts={SEDAN:200};await s.save(c,9);
 assert.equal(saved[0],0);assert.match(saved[1][0].id,/^[a-f0-9-]{36}$/);assert.equal(saved[2],9);
});
test('all quote pipelines use a separate additive charge while options and base remain intact',async()=>{
 const pricing=new PricingService(null,null,{findActiveByServiceAndLocations:async()=>[{id:1,isActive:true}]},{findByRouteId:async()=>[{id:1,vehicleTypeId:1,isActive:true,price:1000,currency:'THB'}]},
  {findActivePolicies:async()=>[{id:3,chargeType:'NAME_SIGN',calculationType:'FIXED',amount:100,isActive:true}]},null);
 pricing.specialPeriodSurchargeService=make();
 const q=await pricing.computeQuote({serviceType:{id:1,code:'AIRPORT_PICKUP'},vehicleType:{id:1,code:'SEDAN'},originLocationId:1,destinationLocationId:2,scheduledPickupAt:'2026-12-25T00:00:00+07:00',options:{nameSign:true},customerFacing:true});
 assert.equal(q.totalAmount,1300);assert.deepEqual(q.chargeItems.map(i=>i.amount),[1000,100,200]);assert.equal(q.chargeItems[2].referenceType,'SPECIAL_PERIOD');
 for(const type of ['AIRPORT_PICKUP','AIRPORT_DROPOFF','CITY_TRANSFER','GOLF_TRANSFER']){
  const q=await pricing.appendPolicyChargeItems({chargeItems:[{chargeType:'VEHICLE_BASE',amount:1000}],baseAmount:1000,options:{},serviceTypeCode:type,vehicleTypeCode:'SUV',vehicleCount:2,scheduledPickupAt:'2026-12-25T00:00:00+07:00'});
  assert.equal(q.totalAmount,1600,type);assert.equal(q.chargeItems[1].quantity,2);
 }
});
test('unseen or changed surcharge is never accepted silently by booking creation',()=>{
 const q={chargeItems:[{chargeType:'SEASON_SURCHARGE',amount:200}]};
 for(const v of [undefined,0,100])assert.throws(()=>assertSurchargeAcknowledged(q,v),{errorCode:'SPECIAL_PERIOD_PRICE_CHANGED'});
 assert.doesNotThrow(()=>assertSurchargeAcknowledged(q,200));assert.doesNotThrow(()=>assertSurchargeAcknowledged({chargeItems:[]},undefined));
 assert.throws(()=>assertSurchargeAcknowledged({chargeItems:[]},200),{errorCode:'SPECIAL_PERIOD_PRICE_CHANGED'});
});
test('special-period endpoints enforce authentication and administrator roles',async()=>{
 const express=require('express'),container=require('../src/helpers/container');
 const Token=require('../src/services/token.service');const token=new Token({});
 const original=container.registry.get('specialPeriodSurchargeService');let writes=0;
 container.register('specialPeriodSurchargeService',()=>({get:async()=>config(),save:async(_body,actor)=>{writes++;return {actor};}}));
 const app=express();app.use(express.json());app.use('/admin',require('../src/routes/admin.pricing.routes'));
 app.use((err,_req,res,_next)=>res.status(err.statusCode||500).json({code:err.errorCode}));
 const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});const url=`http://127.0.0.1:${server.address().port}/admin/pricing/special-periods`;
 try {
  for(const method of ['GET','PUT']){
   const missing=await fetch(url,{method});assert.equal(missing.status,401);await missing.json();
   for(const role of ['CUSTOMER','DRIVER']){
    const response=await fetch(url,{method,headers:{Authorization:`Bearer ${token.signAccessToken({id:1,role})}`}});assert.equal(response.status,403);await response.json();
   }
  }
  assert.equal(writes,0);
  const headers={Authorization:`Bearer ${token.signAccessToken({id:9,role:'ADMIN'})}`,'Content-Type':'application/json'};
  assert.equal((await fetch(url,{headers})).status,200);
  const response=await fetch(url,{method:'PUT',headers,body:JSON.stringify(config())});assert.equal(response.status,200);assert.equal((await response.json()).data.actor,9);assert.equal(writes,1);
 }finally{container.registry.set('specialPeriodSurchargeService',original);await new Promise(resolve=>server.close(resolve));}
});
test('regional override, distance-band and golf quotes each add the surcharge exactly once',async()=>{
 const regions=[{code:'BKK',fare_location_code:'BKK',airport_iata:'BKK',geometry:{type:'Circle',lat:13.69,lng:100.75,radiusKm:2},priority:100,is_active:1},
 {code:'PATTAYA',fare_location_code:'PATTAYA',geometry:{type:'Circle',lat:12.9236,lng:100.8825,radiusKm:20},priority:10,is_active:1}];
 const s=new PricingService({findByCode:async code=>({id:1,code})},null,null,null,{findActivePolicies:async()=>[]},{findTypeByCode:async code=>({id:1,code})},
 {calculateByDistance:async()=>({price:1000,currency:'THB',estimatedDistanceKm:50,band:{id:1}})},
 {list:async()=>regions,findFare:async()=>({id:1,price:1000,currency:'THB'})});
 s.specialPeriodSurchargeService=make();const at='2026-12-25T00:00:00+07:00';
 const q=await s.calculate({serviceTypeCode:'AIRPORT_PICKUP',vehicleTypeCode:'SEDAN',originAirportIata:'BKK',destinationLat:12.9477908,destinationLng:100.8968352,scheduledPickupAt:at});
 assert.equal(q.totalAmount,1200);assert.equal(q.chargeItems.filter(i=>i.chargeType==='SEASON_SURCHARGE').length,1);
 const distance=await s.calculateCityTransferDistanceQuote({originLat:13,originLng:100,destinationLat:14,destinationLng:101,scheduledPickupAt:at},{code:'CITY_TRANSFER'},{code:'SEDAN'});assert.equal(distance.totalAmount,1200);
 const course=require('../src/constants/golfCourses.seed.json')[0];
 s.golfPricingService=new (require('../src/services/golfPricing.service'))({findCourse:async()=>({...course,id:1,name:course.names.en}),findPrice:async()=>({id:1,price:1600})},{list:async()=>regions},s);
 const golf=await s.calculate({serviceTypeCode:'GOLF_TRANSFER',vehicleTypeCode:'SEDAN',originLat:12.9477908,originLng:100.8968352,destinationLat:course.lat,destinationLng:course.lng,golf:{courseId:1,tripType:'ROUND_TRIP',holes:18},scheduledPickupAt:at});assert.equal(golf.totalAmount,1800);assert.equal(golf.chargeItems.length,2);
});
