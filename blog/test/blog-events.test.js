import {createRequire} from 'node:module';
const require = createRequire(import.meta.url);
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync(require.resolve('../assets/blog-events.js'), 'utf8');

test('blog consent, internal booking CTA only, safe fields and revocation', () => {
  const buttons = [], scripts = [], window = {addEventListener(){}};
  let click, value;
  const document = {
    currentScript:{dataset:{ga:'G-TEST'}}, documentElement:{lang:'ko'},
    referrer:'https://example.org/private?email=secret',
    createElement:()=>({append(){}, addEventListener(_,fn){buttons.push(fn);}}),
    querySelector:()=>({after(){},append(){}}),head:{append(s){scripts.push(s);}},
    addEventListener(_,fn){click=fn;}
  };
  const localStorage = {getItem:()=>value,setItem:(_,v)=>{value=v;}};
  vm.runInNewContext(source,{window,document,localStorage,URL,location:new URL('https://trider.taxi/blog/guide?token=secret')});
  const tap = path => click({target:{closest:()=>({href:path})}});
  const booking = 'https://trider.taxi/booking?service=AIRPORT_PICKUP&entry=secret';
  tap(booking);
  assert.equal(scripts.length,0);
  buttons[1]();
  tap(booking);
  assert.equal(scripts.length,0);
  buttons[0]();
  tap('https://example.org/booking');
  tap('https://trider.taxi/booking/lookup');
  tap(booking);
  buttons[1]();
  tap(booking);
  assert.equal(scripts.length,1);
  assert.equal(window.dataLayer.filter(e=>e[0]==='config').length,1);
  assert.equal(window.dataLayer.filter(e=>e[1]==='blog_booking_click').length,1);
  assert.ok(!JSON.stringify(window.dataLayer).includes('secret'));
});
