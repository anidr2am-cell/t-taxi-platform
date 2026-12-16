import test from 'node:test';
import assert from 'node:assert/strict';
import {calculate} from '../assets/golf-budget-v1.js';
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
    assert.equal(html.match(/data-standard=/g).length,96);
    assert.equal(html.match(/data-standard=""/g).length,3);
    assert.ok(html.includes('data-standard="2400" data-pm="2550"'));
    assert.ok(html.includes('data-standard="3300" data-pm="2350"'));
    assert.ok(html.includes('data-standard="2900" data-pm="2550"'));
    assert.doesNotMatch(html,/undefined|\bNaN\b|band\.us/i);
    assert.ok(html.includes('id="gb-players" inputmode="numeric" type="number" min="'+(lang==='ko'?1:2)+'"'));
  }
});
