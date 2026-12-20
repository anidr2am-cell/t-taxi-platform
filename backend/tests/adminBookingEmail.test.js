const {test}=require('node:test');const assert=require('node:assert/strict');
const Service=require('../src/services/adminBookingEmail.service');const {emailPolicyError}=require('../src/policies/notificationEmail.policy');
const actor={id:77,role:'ADMIN'};
function harness({status='CONFIRMED',history=[],configured=true,outcome='ACCEPTED'}={}){
 const h={row:{id:1,booking_number:'TX209901010201',status,customer_email:null,total_amount:'1100',currency:'THB',payment_status:'PAID',payment_method:'ADMIN_COLLECTED',metadata:{locale:'ko'},vehicle_type_code:'SEDAN',scheduled_pickup_at:'2026-11-06 23:40:00',origin_address:'QA BKK',destination_address:'QA Hotel'},history:structuredClone(history),smtp:0,activities:[],notifications:[],queries:[]};let tail=Promise.resolve();
 const pool={async getConnection(){let release,snapshot;return {async beginTransaction(){const previous=tail;tail=new Promise(r=>{release=r});await previous;snapshot=structuredClone({row:h.row,history:h.history,notifications:h.notifications,activities:h.activities})},async commit(){release();release=null},async rollback(){Object.assign(h,snapshot);release?.();release=null},release(){},async query(sql,args){h.queries.push(sql);if(sql.includes("SET delivery_status='PENDING'")){const row=h.history.find(x=>x.id===args[0]);row.delivery_status='PENDING';row.last_error=null;}return [{}]}}}};
 const repo={async approveBookingEmailResend(_c,row,record){h.row.metadata={...h.row.metadata,adminBookingEmailResend:record}},async approveBookingEmail(_c,row,email,record){h.row.customer_email=email;h.row.metadata={...h.row.metadata,adminBookingConfirmationEmail:record};for(const x of h.history)if(x.type==='BOOKING_CREATED'&&x.id!==record.deliveryId&&!x.smtp_attempts)x.delivery_status='SKIPPED'},async decideDriverCollection(_c,row,record){h.row.payment_status=record.choice==='PAID'?'PAID':row.payment_status;h.row.metadata={...h.row.metadata,driverCollectionDecision:record}},async confirmPayment(_c,row,record){h.row.payment_status='PAID';h.row.metadata={...h.row.metadata,customerPaymentConfirmation:record}},async booking(){return structuredClone(h.row)},async history(){return structuredClone(h.history)},async approve(_c,row,email,record){h.row.customer_email=email;h.row.metadata={...h.row.metadata,adminReceiptEmail:record};for(const x of h.history)if(x.id!==record.deliveryId&&!x.smtp_attempts&&x.delivery_status!=='DELIVERED'){x.delivery_status='SKIPPED';x.last_error='EMAIL_POLICY_SUPERSEDED_BY_ADMIN_RECEIPT'}}};
 const notifications={async findByIdempotencyKey(_c,key){return h.notifications.find(x=>x.idempotencyKey===key)},async insertEmailOnly(_c,n){h.notifications.push({...n,id:101+h.notifications.length,channel:'EMAIL'});return h.notifications.at(-1).id},async insertDelivery(_c,d){h.history.push({id:201+h.notifications.length-1,notification_id:d.notificationId,event_name:h.notifications.at(-1).eventName,type:'BOOKING_CREATED',delivery_status:'PENDING',smtp_attempts:0,attempt_count:0});return h.history.at(-1).id}};
 const booking={async insertActivityLog(_c,_id,a){h.activities.push(a)}};
 const notificationService={adapters:{EMAIL:{isConfigured:()=>configured,googleReviewUrlProvider:async()=>'',customerWebOrigin:'https://trider.taxi'}},async processDeliveries(id){await tail;const d=h.history.find(x=>x.notification_id===id);if(d.delivery_status!=='PENDING')return;h.smtp++;d.smtp_attempts=1;d.outcome=outcome;d.delivery_status=outcome==='ACCEPTED'?'DELIVERED':'FAILED';d.last_error=outcome==='UNKNOWN'?'PERMANENT_EMAIL_SEND_UNCERTAIN':null}};
 h.service=new Service(pool,repo,notifications,booking,notificationService,()=>new Date('2026-10-31T02:00:00Z'));return h;
}

const input={email:'qa@example.invalid',locale:'ko'};
for(const locale of ['ko','en','th','ja','zh'])test('booking preview is read-only and uses chosen language '+locale,async()=>{
 const h=harness(),d=await h.service.preview(h.row.booking_number,{...input,locale},actor);
 assert.equal(d.subject,require('../src/templates/customer-email.json')[locale].messages.BOOKING_CREATED.subject);
 assert(d.text.includes('2030')===false);assert(d.text.includes('23:40'));assert(d.text.includes('QA BKK'));assert(d.text.includes('1,100'));assert(d.text.includes('lang='+locale));
 assert.equal(h.smtp,0);assert.equal(h.row.customer_email,null);assert.equal(h.notifications.length,0);
});
test('missing-address mail repairs only receipt slot and freezes recipient/content with audit',async()=>{
 const h=harness({history:[{id:1,type:'BOOKING_CREATED',delivery_status:'FAILED',attempt_count:1,smtp_attempts:0,last_error:'PERMANENT_INVALID_RECIPIENT'}]});
 const old=structuredClone(h.row),p=await h.service.preview(h.row.booking_number,input,actor);
 await h.service.send(h.row.booking_number,{...input,previewHash:p.previewHash,confirmed:true},actor);
 assert.equal(h.smtp,1);assert.equal(h.row.customer_email,input.email);assert.equal(h.row.payment_status,old.payment_status);assert.equal(h.row.status,old.status);assert.equal(h.row.total_amount,old.total_amount);assert.equal(h.history[0].delivery_status,'SKIPPED');assert.equal(h.activities.length,1);
 const n=h.notifications[0];assert.equal(n.notificationType,'BOOKING_CREATED');assert.equal(n.channel,'EMAIL');assert.equal(n.payload.adminBookingConfirmation,true);
 const {decrypt}=require('../src/utils/tokenEncryption.util');const envelope=JSON.parse(decrypt(n.payload.approvedEmail));assert.equal(envelope.to,input.email);assert.equal(envelope.text,p.text);
 await assert.rejects(h.service.send(h.row.booking_number,{...input,previewHash:p.previewHash,confirmed:true},actor),/PREVIEW_CHANGED/);assert.equal(h.smtp,1);
});
test('concurrent approval is one mail and one activity',async()=>{
 const h=harness(),p=await h.service.preview(h.row.booking_number,input,actor);const a={...input,previewHash:p.previewHash,confirmed:true};
 const r=await Promise.allSettled([h.service.send(h.row.booking_number,a,actor),h.service.send(h.row.booking_number,a,actor)]);assert.equal(r.filter(x=>x.status==='fulfilled').length,1);assert.equal(h.smtp,1);assert.equal(h.activities.length,1);
});
for(const item of [{smtp_attempts:1,outcome:'UNKNOWN'},{smtp_attempts:1,outcome:'NOT_ACCEPTED'},{smtp_attempts:1,outcome:'SENDING'}])test('unconfirmed SMTP is never bypassed '+JSON.stringify(item),async()=>{
 const h=harness({history:[{type:'BOOKING_CREATED',id:1,...item}]});await assert.rejects(h.service.preview(h.row.booking_number,input,actor));assert.equal(h.smtp,0);assert.equal(h.row.customer_email,null);
});
test('changed preview, unsupported trip state, configuration and role are protected',async()=>{
 for(const status of ['COMPLETED','SETTLEMENT_PENDING','CANCELLED','NO_SHOW']){const h=harness({status});await assert.rejects(h.service.preview(h.row.booking_number,input,actor));}
 const h=harness(),p=await h.service.preview(h.row.booking_number,input,actor);h.row.total_amount='1200';await assert.rejects(h.service.send(h.row.booking_number,{...input,previewHash:p.previewHash,confirmed:true},actor),/PREVIEW_CHANGED/);assert.equal(h.smtp,0);
 await assert.rejects(h.service.preview(h.row.booking_number,input,{role:'DRIVER'}),/FORBIDDEN/);
 const off=harness({configured:false});const v=await off.service.preview(off.row.booking_number,input,actor);await assert.rejects(off.service.send(off.row.booking_number,{...input,previewHash:v.previewHash,confirmed:true},actor),/UNAVAILABLE/);
});
test('worker with a stale original notification is blocked by current booking metadata',async()=>{
 const Repo=require('../src/repositories/notification.repository');let committed=false;
 const conn={async beginTransaction(){},async query(sql){if(sql.startsWith('SELECT id, metadata'))return [[{id:1,metadata:{adminBookingConfirmationEmail:{notificationId:99}}}]];throw Error('unexpected SQL')},async commit(){committed=true},async rollback(){},release(){}};
 const result=await new Repo({getConnection:async()=>conn}).claimCustomerEmail({id:1,type:'BOOKING_CREATED',booking_id:1},{id:10});assert.equal(result.allowed,false);assert.equal(result.error,'EMAIL_POLICY_SUPERSEDED_BY_ADMIN_BOOKING');assert(committed);
});
test('repository only changes contact/email metadata and old customer EMAIL delivery rows',async()=>{
 const Repo=require('../src/repositories/adminReceiptEmail.repository'),calls=[];await new Repo({}).approveBookingEmail({query:async(sql,args)=>{calls.push({sql,args});return [{}]}},{id:1},input.email,{actorUserId:77,deliveryId:9});
 assert.equal(calls.length,2);assert(calls[0].sql.includes("d.channel='EMAIL'"));assert(calls[0].sql.includes("n.type='BOOKING_CREATED'"));assert(calls[0].sql.includes("='CUSTOMER'"));assert(calls[0].sql.includes('NOT EXISTS'));assert(!/commission_|driver_id|payment_status|total_amount\s*=/.test(calls[1].sql));
});

test('approved booking mail uses frozen address and content with a mock transport only',async()=>{
 const h=harness(),p=await h.service.preview(h.row.booking_number,input,actor);await h.service.send(h.row.booking_number,{...input,confirmed:true,previewHash:p.previewHash},actor);
 const {EmailNotificationAdapter}=require('../src/services/notificationDelivery.adapters');const sent=[];
 const adapter=new EmailNotificationAdapter({smtp:{host:'smtp.example.invalid',fromEmail:'qa@example.invalid'},transport:{sendMail:async(m)=>{sent.push(m);return {messageId:'QA_ONLY',accepted:[m.to]}}}});
 const result=await adapter.send({type:'BOOKING_CREATED',audience_role:'CUSTOMER',recipient_type:'GUEST_BOOKING',recipient_email:'other@example.invalid',booking_number:h.row.booking_number,booking_total_amount:9999,payload:h.notifications[0].payload});
 assert.equal(result.status,'DELIVERED');assert.equal(sent.length,1);assert.equal(sent[0].to,input.email);assert.equal(sent[0].text,p.text);assert.equal(sent[0].subject,p.subject);
});


test('confirmed booking email can be resent repeatedly with a new approval and without changing the stored address',async()=>{
 const h=harness({history:[{id:8,type:'BOOKING_CREATED',delivery_status:'DELIVERED',smtp_attempts:1}]});
 h.row.customer_email='original@example.invalid';
 const state=await h.service.get(h.row.booking_number,actor);assert(state.eligible);assert(state.resend);
 const preview=await h.service.preview(h.row.booking_number,input,actor);assert.equal(h.smtp,0);
 const request={...input,previewHash:preview.previewHash,confirmed:true,resend:true};
 const results=await Promise.allSettled([h.service.send(h.row.booking_number,request,actor),h.service.send(h.row.booking_number,request,actor)]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 assert.equal(h.smtp,1);assert.equal(h.row.customer_email,'original@example.invalid');
 assert.equal(h.row.metadata.adminBookingEmailResend.sourceDeliveryId,8);
 assert.equal(h.notifications[0].eventName,'ADMIN_BOOKING_EMAIL_RESEND');
 assert.equal(h.activities[0].activityType,'BOOKING_EMAIL_RESEND_APPROVED');
 assert.equal(h.history[0].delivery_status,'DELIVERED');
 assert.equal((await h.service.get(h.row.booking_number,actor)).sentCount,2);
 await assert.rejects(h.service.send(h.row.booking_number,request,actor),/PREVIEW_CHANGED/);
 const next=await h.service.preview(h.row.booking_number,input,actor);
 const state3=await h.service.send(h.row.booking_number,{...request,previewHash:next.previewHash},actor);
 assert.equal(state3.sentCount,3);
 assert.equal(h.row.customer_email,'original@example.invalid');
 h.history.at(-1).delivery_status='FAILED';h.history.at(-1).outcome='UNKNOWN';
 const blocked=await h.service.get(h.row.booking_number,actor);
 assert.equal(blocked.sentCount,2);assert.equal(blocked.eligible,false);
});

test('booking count includes reviewed acceptance once and excludes other notices',async()=>{
 const h=harness({history:[
   {id:1,type:'BOOKING_CREATED',delivery_status:'DELIVERED',outcome:'ACCEPTED'},
   {id:2,type:'BOOKING_CREATED',event_name:'ADMIN_BOOKING_EMAIL_RESEND',accepted_confirmed:1},
   {id:3,type:'DRIVER_ASSIGNED',delivery_status:'DELIVERED'},
   {id:4,type:'BOOKING_CREATED',delivery_status:'SKIPPED'}
 ]});
 h.row.metadata.adminBookingEmailResend={deliveryId:2};
 const state=await h.service.get(h.row.booking_number,actor);
 assert.equal(state.sentCount,2);
 assert.equal(state.resend,true);
 assert.equal(h.smtp,0);
});

test('claim permits only the recorded resend and reserves a fresh SMTP attempt',async()=>{
 const Repo=require('../src/repositories/notification.repository');let reserved=false;
 const conn={async beginTransaction(){},async commit(){},async rollback(){},release(){},async query(sql){
   if(sql.startsWith('SELECT id, metadata'))return [[{metadata:{adminBookingConfirmationEmail:{notificationId:1},adminBookingEmailResend:{notificationId:2,deliveryId:20}}}]];
   if(sql.startsWith('SELECT delivery_status'))return [[{delivery_status:'PENDING',last_error:reserved?'PERMANENT_EMAIL_SEND_RESERVED':null}]];
   if(sql.startsWith('INSERT INTO notification_email_attempts'))return [{insertId:30}];
   if(sql.startsWith('UPDATE notification_deliveries')){reserved=true;return [{}]}
   throw Error('Unexpected claim SQL');
 }};
 const repo=new Repo({getConnection:async()=>conn});const resend={id:2,booking_id:1,type:'BOOKING_CREATED',event_name:'ADMIN_BOOKING_EMAIL_RESEND'};
 assert.equal((await repo.claimCustomerEmail(resend,{id:21})).allowed,false);
 assert.equal((await repo.claimCustomerEmail(resend,{id:20})).attempt.id,30);
 assert.equal((await repo.claimCustomerEmail(resend,{id:20})).alreadyProcessed,true);
});

test('missing booking email uses the three-email limit after assignment integration', async () => {
  const history = [
    { id: 1, type: 'BOOKING_CONFIRMED', delivery_status: 'DELIVERED', smtp_attempts: 1 },
    { id: 2, type: 'DRIVER_ASSIGNED', delivery_status: 'DELIVERED', smtp_attempts: 1 },
  ];
  const h = harness({ history });
  const preview = await h.service.preview(h.row.booking_number, input, actor);
  assert.ok(preview.previewHash);
  assert.equal(h.smtp, 0);
  h.history.push({ id: 3, type: 'DRIVER_ARRIVED', delivery_status: 'DELIVERED', smtp_attempts: 1 });
  await assert.rejects(h.service.preview(h.row.booking_number, input, actor), /RECEIPT_EMAIL_LIMIT/);
  assert.equal(h.smtp, 0);
});
