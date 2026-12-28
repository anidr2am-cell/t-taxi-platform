// Run after node build.cjs with Playwright and Chrome installed. No live requests.
const {chromium}=require('playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
const data=require('./snapshot.json');
const locales=Object.keys(require('./locales.json'));
const out=process.env.HOME_PREVIEW;
if(out)fs.mkdirSync(out,{recursive:true});
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try {
 for(const lang of locales){
  const hotelLabel=lang==='zh-TW'?'芭達雅希爾頓酒店':'Hilton Pattaya';
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(4500);
  await page.route('**/*',r=>{
   const u=new URL(r.request().url()),p=u.pathname;
   if(u.origin!=='https://test.invalid'||r.request().method()!=='GET')return r.abort();
   if(p==='/api/v1/public/landing-data')return r.fulfill({json:{success:true,data}});
   if(p.endsWith('/autocomplete'))return r.fulfill({json:{predictions:[{placeId:'demo',mainText:hotelLabel}]}});
   if(p.endsWith('/details'))return r.fulfill({json:{data:{placeId:'demo',name:'Hilton Pattaya',lat:12.93,lng:100.88}}});
   if(p==='/booking')return r.fulfill({contentType:'text/html',body:'mock'});
   const file='dist'+p+(p.endsWith('/')?'index.html':'');
   return fs.existsSync(file)?r.fulfill({path:file}):r.fulfill({status:404,body:''});
  });
  await page.goto('https://test.invalid/'+(lang==='ko'?'':lang+'/'));
  await page.waitForTimeout(300);
  assert.deepEqual(errors,[]);
  const initial=page.url();
  assert.equal(await page.locator('.map-art').evaluate(e=>e.naturalWidth>0),true);
  if(await page.locator('#cookie-deny').isVisible()){
    for(const width of [360,390,430,1280]){
      await page.setViewportSize({width,height:844});
      await page.waitForTimeout(150);
      const checks=await page.evaluate(language=>{
        function reachable(selector){
          const el=document.querySelector(selector),box=el.getBoundingClientRect();
          return box.height>=44 && box.top>=0 && box.bottom<=innerHeight &&
            [.1,.5,.9].every(f=>el.contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height*f)));
        }
        const link=document.querySelector('#hero-support a');
        return [
          reachable('.primary-action')||reachable('#mobile-booking-bar button'),
          reachable('#hero-support a')||reachable('#mobile-booking-bar a'),
          link.querySelector('img').naturalWidth>0,
          link.pathname==='/support' && new URL(link.href).searchParams.get('lang')===language,
          reachable('#cookie-deny')&&reachable('#cookie-accept'),
        ];
      },lang);
      assert.ok(checks.every(Boolean),lang+' '+width+' CTA/help/icon/link/consent '+checks);
    }
    await page.setViewportSize({width:390,height:844});
    await page.click('#cookie-deny');
  }
  await page.selectOption('#airport-from','BKK');
  const sample=page.locator('#fare-preview');
  assert.ok(await sample.isVisible());
  await page.selectOption('#airport-from','DMK');
  assert.equal(await page.locator('#sample-price').textContent(),data.rows.find(r=>r.origin==='DMK'&&r.destination==='PATTAYA').prices.SEDAN.toLocaleString('en-US'));
  await page.selectOption('#airport-from','BKK');
  await page.fill('#quick-to','Hilton');
  assert.ok(await sample.isHidden());
  await page.click('#results-to button');
  await page.waitForSelector('#results-to button',{state:'hidden'});
  assert.ok(await sample.isVisible());
  assert.equal(await page.locator('#sample-price').textContent(),data.rows.find(r=>r.origin==='BKK'&&r.destination==='PATTAYA').prices.SEDAN.toLocaleString('en-US'));
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
  for(const width of [390,360,430,1440]){
    await page.setViewportSize({width,height:width===1440?900:844});
    await page.waitForTimeout(150);
    const metrics=await page.evaluate(()=>[document.body.scrollWidth,document.body.scrollHeight,document.querySelector('.primary-action').getBoundingClientRect().bottom]);
    console.log(lang,width,metrics);
    await page.mouse.move(1,1);
    if(out)await page.screenshot({path:out+'/'+lang+width+'.png'});
    assert.ok(metrics[0]<=width && metrics[2]<=844);
  }
  assert.deepEqual(errors,[]);
  if(out)await page.screenshot({path:out+'/'+lang+'-full.png',fullPage:true});
  const next=locales[(locales.indexOf(lang)+1)%locales.length];
  await page.selectOption('#language-select',next);
  await page.waitForURL('https://test.invalid/'+(next==='ko'?'':next+'/'));
  assert.equal(await page.inputValue('#airport-from'),'BKK');
  assert.equal(await page.inputValue('#quick-to'),hotelLabel);
  await page.goto(initial);
  await page.click('#fares>summary');
  assert.ok(await page.locator('#fares table').isVisible());
  assert.equal((await page.locator('#hero-price-amount').textContent()).replace(/\D/g,''),String(data.rows.find(r=>r.origin==='BKK'&&r.destination==='PATTAYA').prices.SEDAN));
  for (const service of ['AIRPORT_PICKUP','AIRPORT_DROPOFF','CITY_TRANSFER','GOLF_TRANSFER']){
    await page.click('[data-service="'+service+'"]');
    for(const side of ['from','to']){
      const airport=page.locator('#airport-'+side);
      if(await airport.isVisible())await airport.selectOption('BKK');
      else{
        const input=page.locator('#quick-'+side);
        await input.fill('Hilton');
        await page.click('#results-'+side+' button');
        await page.waitForSelector('#results-'+side+' button',{state:'hidden'});
      }
    }
    await page.click('[data-service="'+service+'"]');
    await page.click('.primary-action');
    await page.waitForURL('**/booking?*');
    const q=new URL(page.url()).searchParams;
    const state=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('tride_landing_route_v1')));
    assert.equal(q.get('service'),service);
    assert.equal(q.get('lang'),lang);
    assert.equal(q.get('entry'),state.entry);
    assert.equal(state.origin.name,service==='AIRPORT_PICKUP'?'BKK — Suvarnabhumi Airport':hotelLabel);
    assert.equal(state.destination.name,service==='AIRPORT_DROPOFF'?'BKK — Suvarnabhumi Airport':hotelLabel);
    await page.goto(initial);
  }
  assert.deepEqual(errors,[]);
  console.log(lang,'4 handoffs OK');
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
  await page.click('[data-service="AIRPORT_PICKUP"]');
  if(out)await page.screenshot({path:out+'/'+lang+'-empty.png',fullPage:true});
  await page.close();
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
