const test=require('node:test');const assert=require('node:assert/strict');const fs=require('fs');const path=require('path');
const {copy,CUSTOMER_TYPES,resolveEmailLocale,isCustomerEmail,bangkokDateTime,renderCustomerEmail}=require('../src/templates/customerEmail');
const {EmailNotificationAdapter}=require('../src/services/notificationDelivery.adapters');
const base={type:'TRIP_ENDED',audience_role:'CUSTOMER',recipient_type:'GUEST_BOOKING',booking_number:'QA_EMAIL',booking_metadata:{locale:'ko'},scheduled_pickup_at:'2026-10-15 23:30:00',booking_total_amount:'1000.00',booking_currency:'THB',origin_address:'QA origin',destination_address:'QA destination'};
test('email locale prioritizes booking, then member, then booking-screen locale, then English',()=>{
 assert.equal(resolveEmailLocale({...base,booking_metadata:'{"locale":"ja"}',recipient_locale:'ko',payload:{locale:'th'}}),'ja');
 assert.equal(resolveEmailLocale({...base,booking_metadata:{locale:'invalid'},recipient_locale:'zh-CN',payload:{locale:'th'}}),'zh');
 assert.equal(resolveEmailLocale({...base,booking_metadata:null,recipient_locale:null,payload:{locale:'th'}}),'th');
 assert.equal(resolveEmailLocale({recipient_type:'GUEST_BOOKING',booking_metadata:null}),'en');
 assert.equal(resolveEmailLocale({booking_metadata:'broken',recipient_locale:'invalid',payload:{locale:'invalid'}}),'en');
});
for(const locale of ['ko','en','th','ja','zh'])for(const type of CUSTOMER_TYPES){
 test(`customer email renders ${locale} ${type} with policies, Bangkok time, THB, no contacts`,()=>{
  const n={...base,type,booking_metadata:{locale},customerPhone:'PHONE_CANARY',customer_email:'EMAIL_CANARY',driverPhone:'DRIVER_PHONE_CANARY',customerContact:{messengerId:'ID_CANARY'},body:'UNTRUSTED_BODY',payload:{messengerId:'PAYLOAD_CANARY'}};
  const r=renderCustomerEmail(n,{googleReviewUrl:'https://g.page/r/test/review'});const t=copy[locale];
  if(type==='TRIP_ENDED')assert(r.subject.includes('T-Rider'));else assert.equal(r.subject,t.messages[type].subject);assert(r.text.includes(t.fare));assert(r.text.includes(t.cancel));assert(r.text.includes(t.payment));assert(r.text.includes(t.support));
  assert(r.text.includes('2026-10-15 23:30'));assert(r.text.includes('1,000 '+t.currency));assert(r.text.includes('lang='+locale));assert(r.html.includes('lang="'+locale+'"'));
  for(const secret of ['PHONE_CANARY','EMAIL_CANARY','DRIVER_PHONE_CANARY','ID_CANARY','PAYLOAD_CANARY','UNTRUSTED_BODY','SETTLEMENT_PENDING'])assert(!r.text.includes(secret)&&!r.html.includes(secret));
  if(type==='TRIP_COMPLETED')assert(!r.text.includes('g.page')&&!r.text.includes(t.google.split(':')[0])&&!r.text.includes(t.review));
 });
}
for (const locale of Object.keys(copy)) {
  const t = copy[locale];
  const lookup = 'https://trider.taxi/booking/lookup?bookingNumber=QA_EMAIL&lang=' + locale;
  for (const event of [{type:'TRIP_ENDED'}, {type:'TRIP_COMPLETED', payload:{tripEndedDirectly:true}}, {type:'REVIEW_REQUESTED'}]) {
    test('Google only in review, separate booking lookup, no gating: ' + locale + ' ' + event.type, () => {
      const n = {...base, ...event, booking_metadata:{locale}};
      for (const url of ['https://g.page/r/test/review','https://search.google.com/local/writereview?placeid=QA_1']) {
        const options = {googleReviewUrl:url};
        const r = renderCustomerEmail({...n, rating:1, review_submitted:true}, options);
        assert.deepEqual(r, renderCustomerEmail({...n, rating:5}, options));
        assert(r.text.includes(t.review + '\n' + t.google.replace('{googleUrl}',url)));
        assert(!t.review.includes('{bookingUrl}'));
        assert(r.text.includes(t.lookup + ': ' + lookup));
        assert(r.text.indexOf(url) < r.text.indexOf(lookup));
        for (const links of [r.text.match(/https?:\/\/\S+/g), Array.from(r.html.matchAll(/href="([^"]+)"/g), m=>m[1].replaceAll('&amp;', '&'))]) {
          assert.deepEqual(links, [url, lookup, 'https://trider.taxi/support?lang=' + locale]);
        }
      }
    });
  }
  test('invalid review destination keeps the receipt and lookup only: ' + locale, () => {
    for (const googleReviewUrl of ['', 'http://g.page/r/qa/review', 'https://trider.taxi/review', 'https://g.page.example/r/x/review', 'https://user:pass@g.page/r/x/review', 'javascript:alert(1)']) {
      const r = renderCustomerEmail({...base,booking_metadata:{locale}}, {googleReviewUrl});
      assert(r.text.includes(t.thanks) && r.text.includes(lookup));
      assert(!r.text.includes(t.review) && !r.html.includes(t.review));
      assert.equal((r.html.match(/href="/g)||[]).length,2);
    }
  });
}
test('service datetime parser preserves SQL/mysql Date and converts explicit UTC across midnight',()=>{
 assert.equal(bangkokDateTime('2026-10-15 23:30:00'),'2026-10-15 23:30');
 assert.equal(bangkokDateTime(new Date('2026-10-15T23:30:00Z')),'2026-10-15 23:30');
 assert.equal(bangkokDateTime('2026-10-15T18:30:00Z'),'2026-10-16 01:30');
 assert.equal(bangkokDateTime('invalid'),null);
});
test('HTML escapes itinerary content and excludes credentials from Google links',()=>{
 const r=renderCustomerEmail({...base,origin_address:'<script>alert(1)</script>'},{googleReviewUrl:'https://user:secret@example.com/review'});assert(!r.html.includes('<script>'));assert(r.html.includes('&lt;script&gt;'));assert(!r.text.includes('secret'));
});
test('driver emails are disabled and admin emails retain legacy adapter template and never query review setting',async()=>{
 let settings=0,sends=0;const a=new EmailNotificationAdapter({smtp:{host:'smtp.example',fromEmail:'qa@example.com'},googleReviewUrlProvider:async()=>{settings++;return ''},transport:{async sendMail(){sends++}}});
 for(const audience_role of ['DRIVER','ADMIN']){const n={type:'TRIP_ENDED',audience_role,title:'Legacy',body:'Legacy body',recipient_email:'qa@example.com'};assert(!isCustomerEmail(n));assert.equal(a.buildMessage(n).subject,'Legacy');await a.send(n)}assert.equal(settings,0);assert.equal(sends,1);
});
test('customer send uses one SMTP call, optional Google setting failure does not change delivery',async()=>{
 let settings=0;const sent=[];const a=new EmailNotificationAdapter({smtp:{host:'smtp.example',fromEmail:'qa@example.com'},googleReviewUrlProvider:async()=>{settings++;throw Error('setting unavailable')},transport:{async sendMail(m){sent.push(m)}}});
 const result=await a.send({...base,recipient_email:'qa@example.com'});assert.equal(result.status,'DELIVERED');assert.equal(settings,1);assert.equal(sent.length,1);assert(sent[0].html);assert(!sent[0].text.includes('g.page'));
 const complete=await a.send({...base,type:'TRIP_COMPLETED',recipient_email:'qa@example.com'});assert.equal(complete.status,'SKIPPED');assert.equal(settings,1);
});
test('repository selects booking locale and amount without selecting contact fields',async()=>{
 const Repo=require('../src/repositories/notification.repository');let sql='';const repo=new Repo({async query(q){sql=q;return [[{id:1,payload:'{}'}]]}});await repo.findById(1);assert(sql.includes('b.metadata AS booking_metadata'));assert(sql.includes('b.total_amount AS booking_total_amount'));assert(!sql.includes('customer_phone'));assert(!sql.includes('driver_phone'));
});

for(const locale of ['ko','en','th','ja','zh'])test(`assignment confirmation includes allowlisted driver/vehicle details only: ${locale}`,()=>{
 const r=renderCustomerEmail({...base,type:'DRIVER_ASSIGNED',booking_metadata:{locale},booking_vehicle_type:'SEDAN',
  assigned_vehicle_type:'SUV',assigned_driver_name:'QA Driver <test>',assigned_vehicle_model:'QA Fortuner',assigned_vehicle_color:'White',assigned_vehicle_plate:'QA-1234',
  driver_phone:'PRIVATE_PHONE',driver_email:'PRIVATE_EMAIL',customer_phone:'PRIVATE_CUSTOMER',payload:{driverPhone:'PRIVATE_PAYLOAD'}});
 const t=copy[locale];assert.equal(r.subject,t.messages.DRIVER_ASSIGNED.subject);
 for(const value of [t.driverName,t.vehicleModel,t.vehicleColor,t.vehiclePlate,t.assignmentNote,t.vehicles.SUV,'QA Driver <test>','QA Fortuner','White','QA-1234'])assert(r.text.includes(value));
 assert(r.html.includes('QA Driver &lt;test&gt;'));assert(!r.text.includes('PRIVATE_'));assert(!r.html.includes('PRIVATE_'));assert(!r.receiptPdfModel);
 const missing=renderCustomerEmail({...base,type:'DRIVER_ASSIGNED',booking_metadata:{locale}});assert(missing.text.includes(t.assignmentMissing));assert(!missing.text.includes('undefined'));assert(!missing.text.includes(': null'));
});

test('assignment details come from the active assignment and its vehicle, never driver contacts',async()=>{
 const Repo=require('../src/repositories/notification.repository');let sql='';await new Repo({async query(q){sql=q;return [[{id:1,payload:'{}'}]]}}).findById(1);
 for(const part of ['x.is_active=1','x.deleted_at IS NULL','dv.id=ba.driver_vehicle_id','dr.name AS assigned_driver_name','dv.plate_number AS assigned_vehicle_plate'])assert(sql.includes(part));
 assert(!/dr\.(phone|email)/.test(sql));
});

test('every actual customer event type has a translated email in all five locales',()=>{
 const source=fs.readFileSync(path.join(__dirname,'../src/services/notification.service.js'),'utf8');
 const types=[...source.matchAll(/addCustomer\(NOTIFICATION_TYPES\.([A-Z_]+)\)/g)].map(x=>x[1]);
 assert.equal(new Set(types).size,13);
 for(const type of types)for(const locale of Object.keys(copy))assert(copy[locale].messages[type].subject && (copy[locale].messages[type].body || type==='TRIP_ENDED'));
 assert(!isCustomerEmail({...base,audience_role:'DRIVER',recipient_user_role:'CUSTOMER'}));
});
