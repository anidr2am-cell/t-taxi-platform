import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import matter from 'gray-matter';
const root=path.resolve(import.meta.dirname,'../..');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'trider-language-policy-'));
const blog=path.join(temp,'blog'),landing=path.join(temp,'landing');
execFileSync(process.execPath,['blog/build.js'],{cwd:root,env:{...process.env,BLOG_DIST_DIR:blog}});
execFileSync(process.execPath,['landing/build.cjs'],{cwd:root,env:{...process.env,LANDING_DIST_DIR:landing}});
const posts=fs.readdirSync(path.join(root,'blog/posts')).filter(n=>n.endsWith('.md')).map(n=>matter(fs.readFileSync(path.join(root,'blog/posts',n),'utf8')).data);
const read=(dir,part)=>fs.readFileSync(path.join(dir,part,'index.html'),'utf8');
const forbidden=/최저가\s*보장|차액\s*환불|price[ -]match|lowest[ -]price|価格保証|最安値保証|价格保[障证]|最低价保证|รับประกันราคาต่ำสุด/i;
test('landing guide links retain the existing blog language and English SEO is specific',()=>{
 for(const lang of ['ko','en','ja','zh','th','zh-TW','ru']){
  const html=read(landing,lang==='ko'?'':lang),expected=lang!=='ko'?`/blog/lang/${lang}/`:'/blog/';
  assert.ok(html.includes(`href="${expected}"`),lang);
 }
 const en=read(landing,'en');assert.match(en,/<title>[^<]*Tolls &amp; airport parking included/);assert.doesNotMatch(en,/<title>[^<]*No extra charges/);
 assert.doesNotMatch(en,/optional name.sign/);assert.match(en,/free name sign/);assert.match(en,/Gate 3/);assert.match(en,/Confirm the final fare/);assert.doesNotMatch(en,/address-based distance charge/);
});
test('all blog headers, article CTAs and inline booking links preserve page language',()=>{
 for(const post of posts){
  const html=read(blog,post.slug);
  // Only the Korean footer links home. Every booking CTA still goes to /booking.
  const homeLink='<footer><a href="/">TRider 공항 택시 공식 홈페이지</a>';
  assert.equal(html.includes(homeLink),post.lang==='ko',post.slug);
  const links=[...html.replace(homeLink,'<footer>').matchAll(/href="([^"#]+)"/g)].map(m=>new URL(m[1].replaceAll('&amp;','&'),'https://trider.taxi'));
  const booking=links.filter(u=>u.origin==='https://trider.taxi'&&['/','/booking'].includes(u.pathname));
  assert(booking.length>=2,post.slug);for(const url of booking){assert.equal(url.pathname,'/booking',post.slug);assert.equal(url.searchParams.get('lang'),post.lang,post.slug);}
 }
 for(const lang of ['en','ja','zh','ru']) assert.ok(read(blog,`lang/${lang}`).includes(`/booking?lang=${lang}`));
});
test('guarantees disappear from published body, list, related cards, titles, metadata and JSON-LD; legacy slugs remain',()=>{
 function audit(dir){for(const item of fs.readdirSync(dir,{withFileTypes:true})){const p=path.join(dir,item.name);if(item.isDirectory())audit(p);else if(item.name.endsWith('.html')){
  // The published URL/translation identity is intentionally unchanged.
  const html=fs.readFileSync(p,'utf8').replaceAll(/pattaya-golf-price-match-guarantee(?:-(?:en|ja|zh))?/g,'legacy-golf-guide');assert.doesNotMatch(html,forbidden,p);
 }}}audit(blog);
 for(const suffix of ['','-en','-ja','-zh','-ru']){const slug='pattaya-golf-price-match-guarantee'+suffix,html=read(blog,slug);assert.ok(html.includes('https://trider.taxi/blog/'+slug));assert.match(html,/"@type":"Article"/);const updated=fs.readFileSync(path.join(root,'blog/posts',slug+'.md'),'utf8').match(/^updated:\s*(\S+)/m)[1];assert.ok(html.includes('"dateModified":"'+updated+'"'));}
 const sitemap=fs.readFileSync(path.join(blog,'sitemap-blog.xml'),'utf8');for(const post of posts)assert.ok(sitemap.includes('/blog/'+post.slug+'</loc>'),post.slug);
});
test.after(()=>fs.rmSync(temp,{recursive:true,force:true}));

test('airport and localized golf guides preset the correct service without changing other CTAs',()=>{
 const slug='pattaya-to-airport-transfer-en',html=read(blog,slug);
 const expected='/booking?service=AIRPORT_DROPOFF&amp;lang=en';
 assert.equal((html.match(/href="\/booking[^"]*"/g)||[]).length,3);
 assert.equal(html.split('href="'+expected+'"').length-1,3);
 assert.ok(html.includes('>Book your airport drop-off in English</a>'));
 const pickupSlug='suvarnabhumi-to-pattaya-en',pickup=read(blog,pickupSlug);
 const pickupLinks=[...pickup.matchAll(/href="(\/booking[^\"]*)"/g)].map(m=>new URL(m[1].replaceAll('&amp;','&'),'https://trider.taxi'));
 assert.equal(pickupLinks.length,5);
 for(const url of pickupLinks){assert.equal(url.searchParams.get('service'),'AIRPORT_PICKUP');assert.equal(url.searchParams.get('lang'),'en');assert.equal(url.searchParams.has('utm_source'),false);}
 assert.match(pickup,/<aside class="cta"><strong>✈️ Airport pickup/);
 const guideSlug='suvarnabhumi-airport-pickup-guide-en',guide=read(blog,guideSlug);
 const guideLinks=[...guide.matchAll(/href="(\/booking[^\"]*)"/g)].map(m=>new URL(m[1].replaceAll('&amp;','&'),'https://trider.taxi'));
 assert.equal(guideLinks.length,4);
 for(const url of guideLinks){assert.equal(url.searchParams.get('service'),'AIRPORT_PICKUP');assert.equal(url.searchParams.get('lang'),'en');assert.equal(url.searchParams.has('utm_source'),false);}
 assert.match(guide,/<aside class="cta"><strong>✈️ Airport pickup/);
 assert.ok(guide.includes('address-based distance charge'));
 assert.doesNotMatch(guide,/with no extra charges/);
 const dmkSlug='don-mueang-to-pattaya-en',dmk=read(blog,dmkSlug);
 const dmkLinks=[...dmk.matchAll(/href="(\/booking[^\"]*)"/g)].map(m=>new URL(m[1].replaceAll('&amp;','&'),'https://trider.taxi'));
 assert.equal(dmkLinks.length,4);
 for(const url of dmkLinks){assert.equal(url.searchParams.get('service'),'AIRPORT_PICKUP');assert.equal(url.searchParams.get('lang'),'en');assert.equal(url.searchParams.has('utm_source'),false);}
 assert.match(dmk,/<aside class="cta"><strong>✈️ Airport pickup/);
 assert.ok(dmk.includes('EN-DMK-PATTAYA-GUIDE'));
 assert.ok(dmk.includes('https://wa.me/66815693445'));
 assert.doesNotMatch(dmk,/Gate 7/);
 const zhAirportSlugs=['don-mueang-to-pattaya-zh','suvarnabhumi-to-pattaya-zh'];
 for(const zhSlug of zhAirportSlugs){
  const page=read(blog,zhSlug);
  const links=[...page.matchAll(/href="(\/booking[^\"]*)"/g)].map(m=>new URL(m[1].replaceAll('&amp;','&'),'https://trider.taxi'));
  assert.equal(links.length,4,zhSlug);
  for(const url of links){assert.equal(url.searchParams.get('service'),'AIRPORT_PICKUP',zhSlug);assert.equal(url.searchParams.get('lang'),'zh',zhSlug);assert.equal(url.searchParams.has('utm_source'),false,zhSlug);}
  assert.ok(page.includes('https://wa.me/66815693445'),zhSlug);
  assert.ok(page.includes('并先确认沟通语言'),zhSlug);
 }
 assert.ok(read(blog,zhAirportSlugs[0]).includes('不要套用素万那普机场的说明'));
 assert.ok(read(blog,zhAirportSlugs[0]).includes('ZH-DMK-PATTAYA-GUIDE'));
 assert.ok(read(blog,zhAirportSlugs[1]).includes('ZH-BKK-PATTAYA-GUIDE'));
 const checklist=read(blog,'thailand-airport-taxi-booking-guide-en');
 const checklistLinks=[...checklist.matchAll(/href="(\/booking[^\"]*)"/g)].map(m=>new URL(m[1].replaceAll('&amp;','&'),'https://trider.taxi'));
 assert.equal(checklistLinks.length,6);
 assert.equal(checklistLinks.filter(url=>!url.searchParams.has('service')).length,2); // Shared header/footer remain neutral.
 for(const service of ['AIRPORT_PICKUP','AIRPORT_DROPOFF']) assert.equal(checklistLinks.filter(url=>url.searchParams.get('service')===service).length,2);
 for(const url of checklistLinks){assert.equal(url.searchParams.get('lang'),'en');assert.equal(url.searchParams.has('utm_source'),false);}
 assert.match(checklist,/Airport pickup: airport to accommodation/);
 assert.match(checklist,/Airport drop-off: accommodation to airport/);
 assert.ok(checklist.includes('https://wa.me/66815693445'));
 assert.ok(checklist.includes('/blog/pattaya-to-airport-transfer-en'));
 assert.match(checklist,/final total/);
 assert.doesNotMatch(checklist,/child seat|unlimited waiting|with no extra charges/i);
 const topicPosts=posts.filter(p=>p.category==='golf'||p.translationKey==='pattaya-to-airport-transfer');
 const golfLabels={th:/สนามกอล์ฟ/,ko:/골프장/,en:/Golf course/,ja:/ゴルフ場/,zh:/高尔夫球场/,"zh-TW":/高爾夫球場/,ru:/гольфа/};
 const dropoffLabels={ko:/공항 샌딩/,en:/to the airport/,ja:/空港への/,zh:/送机/,ru:/в аэропорт/};
 for(const post of topicPosts){
  const service=post.category==='golf'?'GOLF_TRANSFER':'AIRPORT_DROPOFF',lang=post.lang, bookingLang=lang;
  assert.equal(post.bookingService,service,post.slug);
  const page=read(blog,post.slug),expectedTopic='/booking?service='+service+'&amp;lang='+bookingLang;
  const isJoinGuide=post.lang==='ko'&&post.slug==='pattaya-solo-golf-join';
  if(isJoinGuide){
   for(const button of ['book-button','cta-primary']) assert.ok(page.includes('class="'+button+'" href="https://open.kakao.com/o/s1NCCSWi">골프 조인·라운드 상담</a>'),post.slug);
   assert.ok(page.includes('class="cta-secondary" href="'+expectedTopic+'" rel="noopener noreferrer">골프장 차량만 예약</a>'),post.slug);
   assert.ok(page.includes('차량 양식 제출만으로 골프 티타임이 확정되는 것은 아니므로'),post.slug);
  }else{
   assert.ok(page.includes('class="book-button" href="'+expectedTopic+'"'),post.slug);
   assert.ok(page.includes('class="cta-primary" href="'+expectedTopic+'"'),post.slug);
  }
  const title=page.match(/<aside class="cta"><strong>([^<]+)<\/strong>/)?.[1];
  assert.match(title,isJoinGuide?/모아모아.*조인·라운드/: (post.category==='golf'?golfLabels:dropoffLabels)[post.lang],post.slug);
  if(post.category==='golf')assert.doesNotMatch(title,/공항|airport|空港|机场|аэропорт/i,post.slug);
  const bookingLinks=[...page.matchAll(/href="(\/booking[^\"]*)"/g)].map(m=>new URL(m[1].replaceAll('&amp;','&'),'https://trider.taxi'));
  assert.ok(bookingLinks.length>=2,post.slug);
  for(const url of bookingLinks){assert.equal(url.searchParams.get('service'),service,post.slug);assert.equal(url.searchParams.get('lang'),bookingLang,post.slug);assert.equal(url.searchParams.has('utm_source'),false,post.slug);}
 }
 for(const post of posts.filter(p=>![pickupSlug,guideSlug,dmkSlug,...zhAirportSlugs,...topicPosts.map(p=>p.slug)].includes(p.slug))){
  const page=read(blog,post.slug);
  const bookingLang=post.lang;
  const bookingHref=post.bookingService?'/booking?service='+post.bookingService+'&amp;lang='+bookingLang:'/booking?lang='+bookingLang;
  assert.ok(page.includes('class="book-button" href="'+bookingHref+'"'),post.slug);
  assert.ok(page.includes('class="cta-primary" href="'+bookingHref+'"'),post.slug);
 }
});

test('BKK to Pattaya keeps pickup and language on every article booking link',()=>{
 for(const lang of ['ko','ja','ru','en','zh']){
  const html=read(blog,'suvarnabhumi-to-pattaya'+(lang==='ko'?'':'-'+lang));
  const links=[...html.matchAll(/href="(?:https:\/\/trider\.taxi)?(\/booking\?[^"]+)"/g)];
  assert.ok(links.length>=2,lang);
  for(const [,href] of links)assert.equal(href,'/booking?service=AIRPORT_PICKUP&amp;lang='+lang);
 }
});

test('Korean landing identifies TRider and its booking service on a single canonical homepage',()=>{
 const html=read(landing,'');
 assert.ok(html.includes('<title>TRider 공항 택시 |'));
 assert.ok(html.includes('<link rel="canonical" href="https://trider.taxi/">'));
 assert.ok(html.includes('<meta property="og:site_name" content="TRider">'));
 assert.ok(html.includes('<span>TRider</span> 공항 택시</h1>'));
 const graph=JSON.parse(html.split('<script type="application/ld+json">')[1].split('</script>')[0])['@graph'];
 const sites=graph.filter(n=>n['@type']==='WebSite');
 assert.equal(sites.length,1);
 assert.equal(sites[0].name,'TRider');
 assert.equal(sites[0].url,'https://trider.taxi/');
 assert.ok(sites[0].alternateName.includes('티라이더'));
 const org=graph.find(n=>n['@type']==='Organization');
 assert.equal(org['@id'],sites[0].publisher['@id']);
 assert.equal(org['@id'],graph.find(n=>n['@type']==='TaxiService').provider['@id']);
});

test('golf consultation separates Korean joins from private parties and solo transfers',()=>{
 for(const slug of ['pattaya-solo-golf-join','pattaya-one-day-golf','pattaya-golf-transfer-price','trounding-golf-join-bar-benefits','burapha-cc-green-fee','pattaya-golf-price-match-guarantee']){
  const html=read(blog,slug);
  assert.match(html,/조인골프는 한국인만 신청/);
  assert.match(html,/일본·대만 고객은 실제 플레이어 2명 이상인 일행 단독/);
 }
 for(const [lang,rule] of [['ja',/2名以上.*組み合わせはできません.*送迎のみなら1名/],['zh-tw',/至少兩人.*不與其他旅客併組.*接送可一人/],['zh',/至少两人.*不与他人拼组.*接送可一人/]]){
  assert.match(read(blog,'pattaya-golf-price-match-guarantee-'+lang),rule);
 }
 assert.match(read(blog,'pattaya-solo-golf-join-ja'),/組み合わせは承っておりません/);
 assert.match(read(blog,'pattaya-one-day-golf-zh-tw'),/不提供單人併組/);
});

test('landing pages distinguish private golf from vehicle booking',()=>{
 assert.match(read(landing,''),/조인골프는 한국인만 신청/);
 assert.match(read(landing,'ja'),/ご同行の方だけで回るラウンドに限ります/);
 assert.match(read(landing,'zh-TW'),/限同行親友獨立成組/);
});

test('MoaMoa consultation matches the landing page on every golf article',()=>{
 for(const lang of ['ko','en','ru','th','ja','zh','zh-TW']){
  const url=lang==='ko'?'https://open.kakao.com/o/s1NCCSWi':
    ['ja','th','zh-TW'].includes(lang)?'https://lin.ee/55A9phq':'https://wa.me/66815693445';
  const home=read(landing,lang==='ko'?'':lang);
  assert.equal(home.match(/id="golf-consult"[\s\S]*?<a [^>]*href="([^"]+)"/)?.[1],url,lang);
  const golf=posts.filter(p=>p.lang===lang&&p.category==='golf');
  assert.ok(golf.length,lang);
  for(const post of golf){
   const cta=read(blog,post.slug).match(/<aside class="cta">[\s\S]*?<\/aside>/)?.[0];
   assert.ok(cta?.includes('href="'+url+'"'),post.slug);
  }
 }
});
