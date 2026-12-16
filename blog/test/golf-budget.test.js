import test from 'node:test';
import assert from 'node:assert/strict';
import {calculate} from '../assets/golf-budget-v2.js';
import {golfWidget} from '../golf-budget.js';

test('rounds multiply per-player fees and shared transport, never trip extras',()=>{
  assert.deepEqual(calculate(3050,1800,2,1,0,0),[6100,1800,0,7900,3950]);
  assert.deepEqual(calculate(3050,1800,2,2,400,500),[12200,3600,2100,17900,8950]);
  assert.equal(calculate(0,1800,2,1,0,0),null);
  assert.equal(calculate(3050,0,2.5,1,0,0),null);
  assert.equal(calculate(3050,0,2,1,-10,0),null);
});

test('localized golf tables contain 24 courses and handle weekend restrictions',()=>{
  for(const lang of ['ko','en','ja','ru','zh','zh-TW']){
    const post={lang,category:'golf',translationKey:'pattaya-golf-price-match-guarantee'};
    const html=golfWidget(post,[post]);
    assert.equal(html.match(/data-car=/g).length,24);
    assert.equal(html.match(/data-slot=/g).length,96);
    assert.ok(html.includes('data-golf-feed'));
    assert.doesNotMatch(html,/undefined|\bNaN\b|band\.us/i);
    assert.ok(html.includes('id="gb-players" inputmode="numeric" type="number" min="'+(lang==='ko'?1:2)+'"'));
  }
});

import {compileRates} from '../golf-feed.js';
import {readFileSync} from 'node:fs';
const catalog=JSON.parse(readFileSync(new URL('../golf-rates.json',import.meta.url),'utf8').replace(/^\uFEFF/,''));
const matrix=()=>[['골프장','시즌','요일구분','금액','비고'],...catalog.flatMap(([ko,,, ...prices])=>prices.map((n,i)=>[ko,i<2?'성수기':'비수기',i%2?'주 말':'평 일',n]))];
test('sheet order, PM-only and separate PM rates',()=>{
  const [header,...rows]=matrix();
  const b=rows.find(r=>r[0]==='부라파');
  b[3]=3150;
  b[4]='오후 2700';
  rows[1][4]='오후';
  const data=compileRates([header,...rows.reverse()]);
  assert.deepEqual(data['Burapha CC'][0],[3150,2700]);
  assert.deepEqual(data['Khao Kheow'][1],[null,2750]);
});
test('reject malformed batches without partial publishing',()=>{
  for(const val of [0,null,'',-100,305000,3000.5,'#REF!']){
    const data=matrix(); data[1][3]=val;
    assert.throws(()=>compileRates(data));
  }
  const data=matrix();
  data[2]=data[1];
  assert.throws(()=>compileRates(data));
  assert.throws(()=>compileRates(matrix().slice(1)));
  const notes=matrix();notes[1][4]='문의';
  assert.throws(()=>compileRates(notes));
});
