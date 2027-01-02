const test = require('node:test');
const assert = require('node:assert/strict');
process.env.NODE_ENV='test';
const Flight = require('../src/services/flight.service');
const {lookupNumber,localDay}=require('../src/services/publicFlightNumber');
const day='2027-01-13';
for(const pair of 'ABL:BX JJA:7C JNA:LJ TWB:TW ESR:ZE ASV:RS EOK:RF ANA:NH JAL:JL APJ:MM TZP:ZG EVA:BR CAL:CI SJX:JX TTW:IT'.split(' ')){
  const [icao,iata]=pair.split(':');
  test('interactive '+pair+' with padding, midnight and cache',async()=>{
    const airport=['NH','JL','MM','ZG'].includes(iata)?'HND':['BR','CI','JX','IT'].includes(iata)?'TPE':'ICN';
    let calls=0;
    const service=new Flight({},null,new Map(),{isConfigured:()=>true,mapProviderError:e=>e,fetchFlights:async(number,date)=>{
      calls++;
      assert.equal(number,iata+'123');
      assert.equal(date,day);
      return [{number:icao+' 0123',departure:{airport:{iata:airport},scheduledTime:{utc:'2027-01-12 16:30Z'}},arrival:{airport:{iata:'BKK'},scheduledTime:{utc:'2027-01-12 22:00Z'}}}];
    }});
    for(const name of [icao+'-0123',iata+'123']){
      const result=await service.search({flightNumber:name,flightDate:day},true);
      assert.equal(result.flightNumber,iata+'123');
      assert.equal(result.arrival.scheduledAt,'2027-01-12T22:00:00Z');
    }
    assert.equal(calls,1);
  });
}
test('no flight substitution, no date substitution, no automatic extra calls',async()=>{
  assert.equal(lookupNumber('ｂｘ－０７２５'),'BX725');
  assert.equal(lookupNumber('BR 0211A'),'BR211A');
  assert.equal(localDay({scheduledTime:{local:'2027-01-14 00:00+09:00'}}),'2027-01-14');
  for(const rows of [[],[{number:'BX545',departure:{scheduledTime:{local:day}}}],[{number:'BX725',departure:{scheduledTime:{local:'2027-01-14'}}}]]){
    let calls=0;
    const svc=new Flight({},null,new Map(),{isConfigured:()=>true,mapProviderError:e=>e,fetchFlights:async()=>{calls++;return rows;}});
    await assert.rejects(svc.search({flightNumber:'BX725',flightDate:day},true),{errorCode:'FLIGHT_NOT_FOUND'});
    assert.equal(calls,1);
  }
});
test('concurrent public searches share one provider request and retry after a miss',async()=>{
  let calls=0;
  const svc=new Flight({},null,new Map(),{isConfigured:()=>true,fetchFlights:async()=>{calls++;return [];}});
  const search=()=>svc.search({flightNumber:'BX725',flightDate:day},true);
  const pair=await Promise.allSettled([search(),search()]);
  assert.ok(pair.every(r=>r.reason.errorCode==='FLIGHT_NOT_FOUND'));
  assert.equal(calls,1);
  await assert.rejects(search(),{errorCode:'FLIGHT_NOT_FOUND'});
  assert.equal(calls,2);
});
