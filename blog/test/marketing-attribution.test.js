import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const source = fs.readFileSync(new URL('../assets/marketing-attribution.js', import.meta.url), 'utf8');
function page(href, { storage = new Map(), referrer = '', blocked = false } = {}) {
  const location = new URL(href), links = ['/booking?lang=en', '/blog/test', '/admin', 'https://band.us/@trounding']
    .map(href => ({ href: new URL(href, location).href }));
  const listeners = {};
  const document = { referrer, querySelectorAll: () => links, addEventListener(name,fn) { listeners[name]=fn; } };
  let entry = 0;
  const window = {crypto:{randomUUID:()=>`qa-entry-${++entry}`}};
  vm.runInNewContext(source, {window, document, location, URL, URLSearchParams, Date,
    localStorage: {getItem: k => {if (blocked) throw Error('blocked'); return storage.get(k) ?? null;},
      setItem: (k,v) => storage.set(k,v), removeItem: k => storage.delete(k)}});
  return {api:window.trideMarketing, links, storage, listeners};
}
const first = 'tride_marketing_first_touch', last = 'tride_marketing_last_touch';
const campaign = '?utm_source=facebook&utm_medium=organic_social&utm_campaign=202611_golf_planning&utm_content=story_20261101&phone=private';

test('unknown consent carries safe post labels through language/blog/booking without storage', () => {
  const a = page('https://trider.taxi/' + campaign);
  assert.equal(a.storage.size, 0);
  assert.equal(new URL(a.api.decorateUrl('/zh-TW/')).searchParams.get('utm_content'), 'story_20261101');
  const en = a.api.decorateUrl('/en/');
  assert.equal(new URL(en).searchParams.get('utm_content'), 'story_20261101');
  assert.equal(new URL(en).searchParams.has('phone'), false);
  const b = page(en, {storage:a.storage});
  const c = page(b.links[1].href, {storage:a.storage});
  assert.equal(new URL(c.links[0].href).searchParams.get('utm_source'), 'facebook');
  assert.equal(a.links[2].href, 'https://trider.taxi/admin');
  assert.equal(a.links[3].href, 'https://band.us/@trounding');
});

test('consent stores first and last content and survives reload and internal article UTM', () => {
  const storage = new Map([['tride_analytics_consent','granted']]);
  page('https://trider.taxi/' + campaign, {storage,referrer:'https://l.facebook.com/redirect?private=1'});
  const firstTouch = storage.get(first), lastTouch = storage.get(last);
  page('https://trider.taxi/blog/test?utm_source=blog&utm_content=internal', {storage,referrer:'https://trider.taxi/'});
  page('https://trider.taxi/booking', {storage,referrer:'https://trider.taxi/blog/test'});
  assert.equal(storage.get(first), firstTouch);
  assert.equal(storage.get(last), lastTouch);
  assert.equal(JSON.parse(lastTouch).referrer_host, 'l.facebook.com');
  const c = page('https://trider.taxi/en/', {storage});
  assert.equal(Object.keys(c.api.campaignParams()).length, 0);
  assert.equal(storage.get(last), lastTouch);
  const tagged = page('https://trider.taxi/' + campaign, {storage});
  assert.equal(tagged.api.campaignParams().campaign_content, 'story_20261101');
  for (const path of ['/', '/ja/', '/?utm_source=invalid%40example.org', '/admin' + campaign, '/driver' + campaign]) {
    assert.equal(Object.keys(page('https://trider.taxi' + path, {storage}).api.campaignParams()).length, 0);
  }
  assert.equal(JSON.stringify(c.api.campaignParams()).includes('private'), false);
  const next = page('https://trider.taxi/?utm_source=naver&utm_content=another_post', {storage});
  assert.equal(next.api.campaignParams().campaign_source, 'naver');
  assert.equal(next.api.campaignParams().campaign_name, undefined);
  assert.equal(storage.get(first), firstTouch);
  assert.equal(JSON.parse(storage.get(last)).content, 'another_post');
});

test('denial clears records and removes labels from booking navigation', () => {
  const storage = new Map([['tride_analytics_consent','denied'],[first,'{}'],[last,'{}']]);
  const a = page('https://trider.taxi/' + campaign, {storage});
  assert.equal(storage.has(first), false);
  assert.equal(storage.has(last), false);
  assert.equal(new URL(a.links[0].href).searchParams.has('utm_source'), false);
  assert.equal(Object.keys(a.api.campaignParams()).length, 0);
});

test('blocked storage never breaks booking links; malformed/expired/staff records are replaced', () => {
  assert.doesNotThrow(() => page('https://trider.taxi/' + campaign, {blocked:true}));
  for (const old of ['broken', JSON.stringify({landing_page:'/admin',expires_at:'2099-01-01'}),
    JSON.stringify({landing_page:'/',expires_at:'2020-01-01'}), JSON.stringify({landing_page:'/',expires_at:'invalid'})]) {
    const storage = new Map([['tride_analytics_consent','granted'],[first,old],[last,old]]);
    page('https://trider.taxi/' + campaign, {storage});
    assert.equal(JSON.parse(storage.get(first)).content,'story_20261101');
  }
});

test('invalid labels are dropped and both generated surfaces load the same content-hashed script', () => {
  const a = page('https://trider.taxi/?utm_source=person%40example.com&utm_content=0812345678');
  assert.equal(new URL(a.links[0].href).searchParams.has('utm_source'),false);
  const root = new URL('../../', import.meta.url);
  assert.match(fs.readFileSync(new URL('landing/index.template.html',root),'utf8'), /\{\{ATTRIBUTION\}\}/);
  assert.match(fs.readFileSync(new URL('blog/build.js',root),'utf8'), /attributionAsset/);
});


test('each deliberate booking click starts a fresh draft without changing language or attribution', () => {
  const a=page('https://trider.taxi/'+campaign),link=a.links[0];
  a.listeners.click({target:{closest:()=>link}});
  const first=new URL(link.href);
  assert.equal(first.searchParams.get('lang'),'en');
  assert.equal(first.searchParams.get('entry'),'qa-entry-1');
  assert.equal(first.searchParams.get('utm_content'),'story_20261101');
  a.listeners.click({target:{closest:()=>link}});
  assert.equal(new URL(link.href).searchParams.get('entry'),'qa-entry-2');
  assert.equal(new URL(link.href).searchParams.has('phone'),false);
});

test('GA4 skips staff entry, events and in-app routes while keeping booking views', () => {
  const html = fs.readFileSync(new URL('../../frontend/web/index.html', import.meta.url), 'utf8');
  const code = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  for (const pathname of ['/admin', '/admin/home', '/driver', '/driver/home', '/booking', '/booking/lookup']) {
    const w = {location:{pathname},document:{createElement:()=>({}),head:{appendChild:()=>{}}}};
    if(pathname==='/booking/lookup') w.location.hash='#arrival:example';
    w.window = w;
    vm.runInNewContext(code,w);
    w.trideGa4Init('test');
    assert.equal(Boolean(w.trideGa4MeasurementId),pathname === '/booking');
    w.trideGa4PageView('/admin');
    w.trideGa4PageView('/driver/home');
    w.trideGa4PageView('/booking');
    w.location.pathname='/admin';
    w.trideGa4Event('staff');
    assert.equal(w.dataLayer.filter(e=>e[0]==='event').length,pathname === '/booking'?1:0);
  }
});

test('untagged Google app referral reaches booking after consent without inferring an ad', () => {
  const referrer = 'android-app://com.google.android.googlequicksearchbox/private?secret=1';
  const storage = new Map();
  page('https://trider.taxi/', {storage, referrer});
  assert.equal(storage.size,0);
  storage.set('tride_analytics_consent','granted');
  const entry = page('https://trider.taxi/', {storage, referrer});
  assert.equal(Object.keys(entry.api.campaignParams()).length,0);
  page('https://trider.taxi/booking',{storage,referrer:'https://trider.taxi/'});
  for(const key of [first,last]) {
    const t=JSON.parse(storage.get(key));
    assert.equal(t.source,'google_app');
    assert.equal(t.medium,'referral');
    assert.equal(t.campaign,undefined);
    assert.equal(storage.get(key).includes('private'),false);
  }
  storage.set('tride_analytics_consent','denied');
  page('https://trider.taxi/',{storage,referrer});
  assert.equal(storage.has(first)||storage.has(last),false);
});

test('only known hosts qualify and explicit tags win', () => {
  for (const [host,expected] of [['www.google.co.th','google'],['blog.naver.com','naver'],['google.com.fake.org',undefined],['accounts.google.com',undefined],['trider.taxi',undefined],['',undefined]]) {
    const storage=new Map([['tride_analytics_consent','granted']]);
    page('https://trider.taxi/',{storage,referrer:host?'https://'+host+'/':''});
    assert.equal(JSON.parse(storage.get(first)).source,expected);
    assert.equal(storage.has(last),Boolean(expected));
    page('https://trider.taxi/?utm_source=paid_test',{storage,referrer:'https://www.google.com/'});
    assert.equal(JSON.parse(storage.get(last)).source,'paid_test');
    assert.equal(JSON.parse(storage.get(first)).source,expected);
  }
});

test('delayed consent carries only a known channel in a same-site fragment',()=>{
  const a=page('https://trider.taxi/blog/article',{referrer:'https://m.search.naver.com/search?query=private'});
  const link=a.links[0];
  a.listeners.click({target:{closest:()=>link}});
  const dest=new URL(link.href);
  assert.equal(dest.hash,'#tride_ref=naver');
  assert.equal(dest.searchParams.has('utm_source'),false);
  assert.equal(a.storage.size,0);
  assert.equal(dest.href.includes('private'),false);
  const b=page('https://trider.taxi/en/'+dest.hash,{referrer:'https://trider.taxi/blog/article'});
  assert.equal(new URL(b.api.decorateUrl('/booking')).hash,dest.hash);
  for(const path of ['/admin','/booking/lookup','https://example.org/','/booking?utm_source=partner','/blog/post#section']){
    assert.equal(a.api.decorateUrl(path).includes('tride_ref'),false);
  }
  a.storage.set('tride_analytics_consent','denied');
  assert.equal(new URL(a.api.decorateUrl(link.href)).hash,'');
  for(const referrer of ['','https://unknown.example/','https://naver.com.fake.org/']){
    const x=page('https://trider.taxi/#tride_ref=naver',{referrer});
    assert.equal(new URL(x.api.decorateUrl('/booking')).hash,'');
  }
});

test('AI referrals use exact hosts, respect consent and yield to explicit campaign tags', () => {
  for (const [host, source] of Object.entries({
    'chatgpt.com':'chatgpt', 'chat.openai.com':'chatgpt', 'claude.ai':'claude',
    'gemini.google.com':'gemini', 'perplexity.ai':'perplexity', 'www.perplexity.ai':'perplexity',
  })) {
    const referrer = 'https://' + host + '/private-thread?prompt=secret';
    const {storage, api} = page('https://trider.taxi/blog/suvarnabhumi-to-pattaya', {referrer});
    assert.equal(storage.size, 0);
    assert.equal(new URL(api.decorateUrl('/booking')).hash, '#tride_ref=' + source);
    storage.set('tride_analytics_consent', 'granted');
    api.capture();
    for (const key of [first, last]) {
      const touch = JSON.parse(storage.get(key));
      assert.equal(touch.source, source);
      assert.equal(touch.medium, 'referral');
      assert.equal(touch.referrer_host, host);
      assert.doesNotMatch(storage.get(key), /private-thread|secret/);
    }
    page('https://trider.taxi/en/?utm_source=partner', {referrer, storage});
    assert.equal(JSON.parse(storage.get(last)).source, 'partner');
    assert.equal(JSON.parse(storage.get(first)).source, source);
    storage.set('tride_analytics_consent','denied');
    api.capture();
    assert.ok(!storage.has(last) && !storage.has(first));
    assert.equal(new URL(api.decorateUrl('/booking')).hash, '');
    const spoof = page('https://trider.taxi/', {referrer:'https://' + host + '.example/'});
    assert.equal(new URL(spoof.api.decorateUrl('/booking')).hash, '');
  }
});

test('consented write failure relays only allowlisted signals and respects denial', () => {
  const storage = new Map([['tride_analytics_consent','granted']]);
  storage.set = () => { throw Error('quota'); };
  const a = page('https://trider.taxi/blog/test', {storage,referrer:'https://search.naver.com/?private'});
  assert.equal(new URL(a.api.decorateUrl('/booking')).hash, '#tride_ref=naver');
  const b = page('https://trider.taxi/blog/test'+campaign, {storage});
  const target = new URL(b.api.decorateUrl('/booking'));
  assert.equal(target.searchParams.get('utm_source'), 'facebook');
  assert.equal(target.searchParams.has('phone'), false);
  Map.prototype.set.call(storage, 'tride_analytics_consent', 'denied');
  assert.equal(new URL(a.api.decorateUrl('/booking')).hash, '');
  assert.equal(new URL(b.api.decorateUrl(target.href)).search, '');
});
