const {test}=require('node:test');const assert=require('node:assert/strict');
const Service=require('../src/services/adminReceiptEmail.service');const {emailPolicyError}=require('../src/policies/notificationEmail.policy');
const actor={id:77,role:'ADMIN'};
test('reception and assignment emails do not consume the terminal receipt slot',async()=>{
 const h=harness({history:[{id:1,type:'BOOKING_CREATED',delivery_status:'DELIVERED',smtp_attempts:1,outcome:'ACCEPTED'},
 {id:2,type:'DRIVER_ASSIGNED',delivery_status:'DELIVERED',smtp_attempts:1,outcome:'ACCEPTED'}]});
 const state=await h.service.get(h.row.booking_number,actor);assert.equal(state.eligible,true);assert.equal(state.delivery,null);
 const preview=await h.service.preview(h.row.booking_number,input,actor);assert(preview.attachments[0]);assert.equal(h.smtp,0);
});
function harness({status='COMPLETED',history=[],configured=true,outcome='ACCEPTED'}={}){
 const h={row:{id:1,booking_number:'TX209901010201',status,customer_email:null,total_amount:'1100',currency:'THB',payment_status:'PAID',payment_method:'ADMIN_COLLECTED',metadata:{locale:'ko'},vehicle_type_code:'SEDAN',scheduled_pickup_at:'2026-11-06 23:40:00',origin_address:'QA BKK',destination_address:'QA Hotel'},history:structuredClone(history),smtp:0,activities:[],notifications:[],queries:[]};let tail=Promise.resolve();
 const pool={async getConnection(){let release,snapshot;return {async beginTransaction(){const previous=tail;tail=new Promise(r=>{release=r});await previous;snapshot=structuredClone({row:h.row,history:h.history,notifications:h.notifications,activities:h.activities})},async commit(){release();release=null},async rollback(){Object.assign(h,snapshot);release?.();release=null},release(){},async query(sql,args){h.queries.push(sql);if(sql.includes("SET delivery_status='PENDING'")){const row=h.history.find(x=>x.id===args[0]);row.delivery_status='PENDING';row.last_error=null;}return [{}]}}}};
 const repo={async decideDriverCollection(_c,row,record){h.row.payment_status=record.choice==='PAID'?'PAID':row.payment_status;h.row.metadata={...h.row.metadata,driverCollectionDecision:record}},async confirmPayment(_c,row,record){h.row.payment_status='PAID';h.row.metadata={...h.row.metadata,customerPaymentConfirmation:record}},async booking(){return structuredClone(h.row)},async history(){return structuredClone(h.history)},async approve(_c,row,email,record){h.row.customer_email=email;h.row.metadata={...h.row.metadata,adminReceiptEmail:record};for(const x of h.history)if(x.id!==record.deliveryId&&!x.smtp_attempts&&x.delivery_status!=='DELIVERED'){x.delivery_status='SKIPPED';x.last_error='EMAIL_POLICY_SUPERSEDED_BY_ADMIN_RECEIPT'}}};
 const notifications={async findByIdempotencyKey(_c,key){return h.notifications.find(x=>x.idempotencyKey===key)},async insertEmailOnly(_c,n){h.notifications.push({...n,id:101+h.notifications.length,channel:'EMAIL'});return h.notifications.at(-1).id},async insertDelivery(_c,d){h.history.push({id:200+h.notifications.length,notification_id:d.notificationId,type:'TRIP_ENDED',delivery_status:'PENDING',smtp_attempts:0,attempt_count:0});return h.history.at(-1).id}};
 const booking={async insertActivityLog(_c,_id,a){h.activities.push(a)}};
 const notificationService={adapters:{EMAIL:{isConfigured:()=>configured,googleReviewUrlProvider:async()=>'',customerWebOrigin:'https://trider.taxi'}},async processDeliveries(id){await tail;const d=h.history.find(x=>x.notification_id===id);if(d.delivery_status!=='PENDING')return;h.smtp++;d.smtp_attempts=1;d.outcome=outcome;d.delivery_status=outcome==='ACCEPTED'?'DELIVERED':'FAILED';d.last_error=outcome==='UNKNOWN'?'PERMANENT_EMAIL_SEND_UNCERTAIN':null}};
 h.service=new Service(pool,repo,notifications,booking,notificationService,()=>new Date('2026-10-31T02:00:00Z'));return h;
}
const input={email:'late@example.invalid',locale:'ja'};
test('preview does not save email or send; explicit admin locale wins',async()=>{const h=harness(),p=await h.service.preview(h.row.booking_number,input,actor);assert(p.subject.includes('領収書'));assert.equal(h.row.customer_email,null);assert.equal(h.smtp,0);assert.equal(h.notifications.length,0);assert.equal(p.previewHash.length,64)});
test('missing-email previous failure can send first receipt; only EMAIL + contact/audit change',async()=>{const h=harness({history:[{id:1,type:'TRIP_ENDED',delivery_status:'FAILED',attempt_count:1,smtp_attempts:0,last_error:'PERMANENT_INVALID_RECIPIENT'}]});const p=await h.service.preview(h.row.booking_number,input,actor);const s=await h.service.send(h.row.booking_number,{...input,previewHash:p.previewHash,confirmed:true},actor);assert.equal(h.smtp,1);assert.equal(h.row.customer_email,input.email);assert.equal(h.row.status,'COMPLETED');assert.equal(h.row.total_amount,'1100');assert.equal(h.row.payment_status,'PAID');assert.equal(h.activities.length,1);assert.equal(h.notifications[0].channel,'EMAIL');assert(!JSON.stringify(h.notifications).includes(input.email));assert.equal(s.delivery.status,'DELIVERED');assert.equal(s.eligible,false)});
test('double click cannot send twice',async()=>{const h=harness(),p=await h.service.preview(h.row.booking_number,input,actor);const a={...input,previewHash:p.previewHash,confirmed:true};const results=await Promise.allSettled([h.service.send(h.row.booking_number,a,actor),h.service.send(h.row.booking_number,a,actor)]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(h.smtp,1)});
test('uncertain SMTP outcome forbids another send or changed recipient',async()=>{const h=harness({outcome:'UNKNOWN'}),p=await h.service.preview(h.row.booking_number,input,actor);await h.service.send(h.row.booking_number,{...input,previewHash:p.previewHash,confirmed:true},actor);await assert.rejects(h.service.preview(h.row.booking_number,{...input,email:'other@example.invalid'},actor));assert.equal(h.smtp,1)});
for(const item of [{delivery_status:'DELIVERED'},{delivery_status:'FAILED',smtp_attempts:1,outcome:'UNKNOWN'},{delivery_status:'PENDING',smtp_attempts:1,outcome:'SENDING'},{delivery_status:'FAILED',smtp_attempts:1,outcome:'NOT_ACCEPTED'}])test('existing terminal delivery is not bypassed '+JSON.stringify(item),async()=>{const h=harness({history:[{id:1,type:'TRIP_ENDED',...item}]});await assert.rejects(h.service.preview(h.row.booking_number,input,actor));assert.equal(h.smtp,0);assert.equal(h.row.customer_email,null)});
test('financial changes invalidate preview without saving or sending',async()=>{const h=harness(),p=await h.service.preview(h.row.booking_number,input,actor);h.row.total_amount='1200';await assert.rejects(h.service.send(h.row.booking_number,{...input,confirmed:true,previewHash:p.previewHash},actor),/RECEIPT_EMAIL_PREVIEW_CHANGED/);assert.equal(h.smtp,0);assert.equal(h.row.customer_email,null)});
test('non-ended, unavailable SMTP, invalid email and non-admin cannot send',async()=>{for(const opt of [{status:'DRIVER_ASSIGNED'},{configured:false}]){const h=harness(opt);await assert.rejects(h.service.send(h.row.booking_number,{...input,confirmed:true},actor));assert.equal(h.smtp,0)}const h=harness();await assert.rejects(h.service.preview(h.row.booking_number,{...input,email:'a@@b.com'},actor));await assert.rejects(h.service.preview(h.row.booking_number,input,{id:2,role:'DRIVER'}));assert.equal(h.smtp,0)});
test('late booking-confirmation email is disabled after explicit receipt approval only',()=>{const n={type:'BOOKING_CREATED',audience_role:'CUSTOMER',booking_metadata:{adminReceiptEmail:{approvedAt:'2026-10-31'}}};assert.equal(emailPolicyError(n),'EMAIL_POLICY_LATE_CONFIRMATION_DISABLED');assert.equal(emailPolicyError({...n,booking_metadata:{}}),null)});
test('email-only approval rows are excluded from app list; original channels are not removed',()=>{const R=require('../src/repositories/notification.repository'),q=new R({}).buildListFilters({});assert(q.whereSql.includes("channel='EMAIL'"));assert(q.whereSql.includes('$.adminReceipt'));});

test('a worker loaded before approval cannot claim a different terminal message afterwards',async()=>{const R=require('../src/repositories/notification.repository');let committed=false,queries=0;const repo=new R({async getConnection(){return {async beginTransaction(){},async query(sql){queries++;assert(sql.startsWith('SELECT id, metadata FROM bookings'));return [[{id:1,metadata:{adminReceiptEmail:{notificationId:101}}}]]},async commit(){committed=true},async rollback(){},release(){}}}});const r=await repo.claimCustomerEmail({id:100,booking_id:1,type:'TRIP_ENDED'},{id:99});assert.equal(r.allowed,false);assert.equal(r.error,'EMAIL_POLICY_SUPERSEDED_BY_ADMIN_RECEIPT');assert.equal(queries,1);assert.equal(committed,true)});
test('approved recipient and content remain immutable even if current booking contact changes',async()=>{const h=harness(),p=await h.service.preview(h.row.booking_number,input,actor);await h.service.send(h.row.booking_number,{...input,previewHash:p.previewHash,confirmed:true},actor);const {EmailNotificationAdapter}=require('../src/services/notificationDelivery.adapters');const sent=[];const adapter=new EmailNotificationAdapter({smtp:{host:'smtp.invalid',fromEmail:'qa@example.invalid'},transport:{async sendMail(m){sent.push(m);return {response:'250 accepted'}}}});const n={...h.notifications[0],type:'TRIP_ENDED',audience_role:'CUSTOMER',recipient_email:'changed@example.invalid',booking_total_amount:'9999',booking_payment_status:'UNPAID',booking_metadata:{locale:'en'}};await adapter.send(n);assert.equal(sent.length,1);assert.equal(sent[0].to,input.email);assert.equal(sent[0].text,p.text);assert.equal(sent[0].subject,p.subject);assert(!sent[0].text.includes('9999'));});

test('three consumed customer emails block a new receipt',async()=>{const h=harness({history:[1,2,3].map(id=>({id,type:'BOOKING_CREATED',delivery_status:'DELIVERED',smtp_attempts:1,outcome:'ACCEPTED'}))});assert.equal((await h.service.get(h.row.booking_number,actor)).reason,'RECEIPT_EMAIL_LIMIT');await assert.rejects(h.service.preview(h.row.booking_number,input,actor),/RECEIPT_EMAIL_LIMIT/);assert.equal(h.smtp,0)});

const paymentInput={confirmed:true,reason:'QA customer cash received',expectedAmount:1100,expectedCurrency:'THB'};
test('customer payment confirmation creates receipt without mail, commission or assignment change',async()=>{const h=harness();Object.assign(h.row,{payment_status:'UNPAID',commission_status:'PAID',commission_amount:200,driver_id:6});const before=await h.service.preview(h.row.booking_number,input,actor);assert(before.subject.includes('利用明細'));const result=await h.service.confirmPayment(h.row.booking_number,paymentInput,actor);assert.equal(result.payment.status,'PAID');assert.equal(h.row.commission_status,'PAID');assert.equal(h.row.commission_amount,200);assert.equal(h.row.driver_id,6);assert.equal(h.row.status,'COMPLETED');assert.equal(h.row.total_amount,'1100');assert.equal(h.row.customer_email,null);assert.equal(h.smtp,0);assert.equal(h.notifications.length,0);assert.equal(h.activities[0].activityType,'CUSTOMER_PAYMENT_CONFIRMED');assert.equal(h.row.metadata.customerPaymentConfirmation.reason,paymentInput.reason);assert.equal(h.row.metadata.customerPaymentConfirmation.confirmedByUserId,77);const after=await h.service.preview(h.row.booking_number,input,actor);assert(after.subject.includes('領収書'));assert.notEqual(after.previewHash,before.previewHash);await assert.rejects(h.service.send(h.row.booking_number,{...input,confirmed:true,previewHash:before.previewHash},actor),/PREVIEW_CHANGED/);assert.equal(h.smtp,0)});
test('concurrent and repeated customer payment confirmations produce one audit',async()=>{const h=harness();h.row.payment_status='PENDING';await Promise.all([h.service.confirmPayment(h.row.booking_number,paymentInput,actor),h.service.confirmPayment(h.row.booking_number,paymentInput,actor)]);assert.equal(h.activities.length,1);assert.equal(h.row.payment_status,'PAID');assert.equal(h.smtp,0)});
test('payment confirmation rejects stale amount, invalid reason, role and unsupported states',async()=>{for(const status of ['OPEN','ON_ROUTE','PICKED_UP','CANCELLED']){const h=harness({status});h.row.payment_status='UNPAID';await assert.rejects(h.service.confirmPayment(h.row.booking_number,paymentInput,actor),/TRIP_NOT_ENDED/);assert.equal(h.activities.length,0)}for(const status of ['REFUNDED','FAILED']){const h=harness();h.row.payment_status=status;await assert.rejects(h.service.confirmPayment(h.row.booking_number,paymentInput,actor),/STATE_BLOCKED/)}for(const patch of [{expectedAmount:1000},{expectedCurrency:'USD'},{reason:''},{confirmed:false}]){const h=harness();h.row.payment_status='UNPAID';await assert.rejects(h.service.confirmPayment(h.row.booking_number,{...paymentInput,...patch},actor));assert.equal(h.row.payment_status,'UNPAID');assert.equal(h.activities.length,0)}const h=harness();await assert.rejects(h.service.confirmPayment(h.row.booking_number,paymentInput,{role:'DRIVER'}),/FORBIDDEN/)});
test('payment confirmation never unlocks already sent or uncertain mail',async()=>{for(const outcome of ['ACCEPTED','UNKNOWN','NOT_ACCEPTED']){const h=harness({history:[{id:1,type:'TRIP_ENDED',delivery_status:outcome==='ACCEPTED'?'DELIVERED':'FAILED',smtp_attempts:1,outcome}]});h.row.payment_status='UNPAID';const state=await h.service.confirmPayment(h.row.booking_number,paymentInput,actor);assert.equal(state.payment.status,'PAID');assert.equal(state.eligible,false);await assert.rejects(h.service.preview(h.row.booking_number,input,actor),/EXISTING_ATTEMPT/);assert.equal(h.smtp,0)}});
test('payment repository writes only payment, audit metadata and updater fields',async()=>{const Repo=require('../src/repositories/adminReceiptEmail.repository');const calls=[];await new Repo({}).confirmPayment({async query(sql,args){calls.push({sql,args})}},{id:9},{reason:'QA'},77);assert.equal(calls.length,1);assert(calls[0].sql.includes("payment_status='PAID'"));assert(!/commission_|assignment|driver_id|total_amount\s*=|status='COMPLETED'/.test(calls[0].sql));assert.deepEqual(calls[0].args,[JSON.stringify({reason:'QA'}),77,9]);});

test('administrator approval freezes the PDF in the existing encrypted envelope',async()=>{const h=harness(),p=await h.service.preview(h.row.booking_number,input,actor);assert.equal(p.attachments[0].contentType,'application/pdf');await h.service.send(h.row.booking_number,{...input,previewHash:p.previewHash,confirmed:true},actor);const {decrypt}=require('../src/utils/tokenEncryption.util');const saved=JSON.parse(decrypt(h.notifications[0].payload.approvedEmail));assert.equal(saved.attachments.length,1);assert.equal(Buffer.from(saved.attachments[0].content,'base64').subarray(0,5).toString(),'%PDF-');assert.equal(h.smtp,1);});

for(const choice of ['PAID','CUSTOMER_DIRECT']) test('driver collection audited without email or assignment change '+choice,async()=>{
 const h=harness({status:'DRIVER_ASSIGNED'});h.row.payment_method='ONLINE';h.row.payment_status='UNPAID';h.row.metadata.customerPayment={method:'CARD'};
 const old=structuredClone(h.row);await h.service.decideDriverCollection(h.row.booking_number,{choice,confirmed:true,expectedAmount:1100,expectedCurrency:'THB',expectedStatus:'UNPAID'},actor);
 assert.equal(h.row.payment_status,choice==='PAID'?'PAID':'UNPAID');assert.equal(h.row.metadata.driverCollectionDecision.choice,choice);assert.equal(h.activities.length,1);assert.equal(h.smtp,0);assert.equal(h.notifications.length,0);assert.equal(h.row.status,old.status);assert.equal(h.row.total_amount,old.total_amount);
});
test('driver collection rejects stale payment, paid direct collection, role and rolls back audit failure',async()=>{
 for(const patch of [{expectedStatus:'PAID'},{expectedAmount:999},{confirmed:false},{choice:'OTHER'}]){
  const h=harness();h.row.payment_method='ONLINE';h.row.payment_status='UNPAID';await assert.rejects(h.service.decideDriverCollection(h.row.booking_number,{choice:'CUSTOMER_DIRECT',confirmed:true,expectedAmount:1100,expectedCurrency:'THB',expectedStatus:'UNPAID',...patch},actor));assert.equal(h.activities.length,0);assert.equal(h.row.payment_status,'UNPAID');
 }
 const h=harness();h.row.payment_method='ONLINE';const x={choice:'CUSTOMER_DIRECT',confirmed:true,expectedAmount:1100,expectedCurrency:'THB',expectedStatus:'PAID'};
 await assert.rejects(h.service.decideDriverCollection(h.row.booking_number,x,actor),/ALREADY_PAID/);
 await assert.rejects(h.service.decideDriverCollection(h.row.booking_number,x,{role:'DRIVER'}),/FORBIDDEN/);
 h.row.payment_status='UNPAID';h.service.bookings.insertActivityLog=async()=>{throw Error('QA audit failure')};await assert.rejects(h.service.decideDriverCollection(h.row.booking_number,{...x,choice:'PAID',expectedStatus:'UNPAID'},actor),/audit failure/);assert.equal(h.row.payment_status,'UNPAID');assert.equal(h.row.metadata.driverCollectionDecision,undefined);
});

function invoiceHarness(status) {
  const h = harness({status});
  const Invoice = require('../src/services/adminInvoiceEmail.service');
  const {pool,repo,notifications,bookings,notificationService,now} = h.service;
  repo.approveInvoice = async (_,row,key,record) => {h.row.metadata[key]=record;};
  repo.invoiceHistory = async () => h.history;
  h.invoice = new Invoice(pool,repo,notifications,bookings,notificationService,now);
  return h;
}
test('manual PDF invoice before assignment and after receipt uses separate approvals',async()=>{
  const h=invoiceHarness('OPEN');
  h.row.payment_status='UNPAID';
  const n=h.row.booking_number;
  const params={email:'invoice@example.invalid',locale:'en'};
  const preview=()=>h.invoice.preview(n,params,actor);
  const send=p=>h.invoice.send(n,{...params,confirmed:true,previewHash:p.previewHash},actor);
  const p=await preview();
  assert.match(p.subject,/invoice/i);
  assert.match(p.text,/Payment is unconfirmed/);
  assert.doesNotMatch(p.text,/review|how was/i);
  assert.equal(h.smtp,0);
  assert.equal(h.activities.length,0);
  h.row.total_amount='1250';
  await assert.rejects(send(p),/PREVIEW_CHANGED/);
  const next=await preview();
  const results=await Promise.allSettled([send(next),send(next)]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(h.smtp,1);
  assert.equal(h.row.customer_email,null);
  assert.equal(h.row.payment_status,'UNPAID');
  const mail=h.notifications[0];
  const notification={type:mail.notificationType,event_name:mail.eventName,audience_role:'CUSTOMER',payload:mail.payload};
  assert.equal(emailPolicyError(notification),null);
  assert.ok(emailPolicyError({...notification,payload:{}}));
  const {EmailNotificationAdapter}=require('../src/services/notificationDelivery.adapters');
  const envelope=new EmailNotificationAdapter({smtp:{}}).approvedEmail(notification);
  const dispatched=[];
  const adapter=new EmailNotificationAdapter({smtp:{host:'mock',from:'qa@example.invalid'},
    transport:{async sendMail(message){dispatched.push(message);return {};}}});
  assert.equal((await adapter.send(notification)).status,'DELIVERED');
  assert.deepEqual(dispatched[0].attachments,envelope.attachments);
  assert.equal(envelope.to,params.email);
  assert.match(envelope.attachments[0].filename,/Invoice/);
  assert.equal(Buffer.from(envelope.attachments[0].content,'base64').subarray(0,4).toString(),'%PDF');
  h.row.status='DRIVER_ASSIGNED';
  const resendPreview=await preview();
  const resend={...params,confirmed:true,resend:true,previewHash:resendPreview.previewHash};
  await assert.rejects(send(resendPreview),/PREVIEW_CHANGED/);
  const again=()=>h.invoice.send(n,resend,actor);
  const repeated=await Promise.allSettled([again(),again()]);
  assert.equal(repeated.filter(r=>r.status==='fulfilled').length,1);
  assert.equal((await h.invoice.get(n,actor)).sentCount,2);
  await assert.rejects(again(),/PREVIEW_CHANGED/);
  h.row.status='SETTLEMENT_PENDING';
  h.row.metadata.adminReceiptEmail={approvedAt:'2026-12-19'};
  h.row.payment_status='PAID';
  const after=await preview();
  assert.match(after.text,/do not pay/i);
  await send(after);
  assert.equal(h.notifications.length,3);
  assert.notEqual(h.notifications[0].idempotencyKey,h.notifications[1].idempotencyKey);
  h.row.status='COMPLETED';
  const finalPreview=await preview();
  const final=await h.invoice.send(n,{...resend,previewHash:finalPreview.previewHash},actor);
  assert.equal(final.sentCount,4);
  assert.equal(new Set(h.notifications.map(x=>x.idempotencyKey)).size,4);
  assert.equal(h.row.customer_email,null);
  h.history.at(-1).delivery_status='PENDING';h.history.at(-1).outcome='UNKNOWN';
  await assert.rejects(preview(),/EXISTING_ATTEMPT/);
  assert.equal((await h.invoice.get(n,actor)).sentCount,3);
});
test('invoice availability is independent of driver, excludes cancelled and in-trip bookings',async()=>{
  for(const status of ['PENDING','OPEN','CONFIRMED','DRIVER_ASSIGNED','ON_ROUTE','DRIVER_ARRIVED','SETTLEMENT_PENDING','COMPLETED','PICKED_UP','NO_SHOW','CANCELLED']){
    const h=invoiceHarness(status);
    assert.equal((await h.invoice.get('QA',actor)).eligible,!['PICKED_UP','NO_SHOW','CANCELLED'].includes(status));
    await assert.rejects(h.invoice.get('QA',{role:'DRIVER'}),/FORBIDDEN/);
  }
});

test('invoice claim checks phase and approval before reserving a dedicated delivery',async()=>{
  const Repo=require('../src/repositories/notification.repository');
  let status='OPEN',reserved=0;
  const conn={async beginTransaction(){},async commit(){},async rollback(){},release(){},
    async query(sql){
      if(sql.includes('SELECT id, metadata'))return [[{metadata:{
        adminInvoiceBefore:{notificationId:7,deliveryId:8},adminReceiptEmail:{notificationId:9}}}]];
      if(sql.includes('SELECT status FROM bookings'))return [[{status}]];
      if(sql.includes('SELECT delivery_status'))return [[{delivery_status:'PENDING'}]];
      if(sql.includes('INSERT INTO notification_email_attempts')){reserved++;return [{insertId:1}];}
      if(sql.includes('UPDATE notification_deliveries'))return [{}];
      assert.fail('Unexpected query');
    }};
  const repo=new Repo({getConnection:async()=>conn});
  const claim=id=>repo.claimCustomerEmail({booking_id:1,id:7,type:'ADMIN_INVOICE'},{id});
  assert.equal((await claim(8)).allowed,true);
  assert.equal((await claim(11)).allowed,false);
  status='CANCELLED';
  assert.equal((await claim(8)).allowed,false);
  assert.equal(reserved,1);
});

test('no address skip permits first admin receipt only without SMTP attempts', async () => {
  const h = harness();
  const row = { type:'TRIP_ENDED', delivery_status:'SKIPPED', attempt_count:1,
    smtp_attempts:0, last_error:'PERMANENT_MISSING_ADDRESS' };
  assert.ok(!h.service.eligibility(h.row,[row]));
  assert.equal(h.service.eligibility(h.row,[{...row,smtp_attempts:1}]),'RECEIPT_EMAIL_EXISTING_ATTEMPT');
});
