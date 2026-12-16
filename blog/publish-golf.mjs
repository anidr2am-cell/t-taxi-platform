// Run from the authorised operator's computer. Only normalized numeric rates leave it.
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import {compileRates} from './golf-feed.js';
import assert from 'node:assert/strict';
const rates=compileRates(JSON.parse(fs.readFileSync(0,'utf8').replace(/^\uFEFF/,'')));
if(process.argv[2]==='--publish'){
  const script=fs.readFileSync(new URL('./publish-golf.py',import.meta.url),'utf8');
  const result=execFileSync('ssh',['-T','-o','BatchMode=yes','tride-prod','python3 -'],{
    input:'rates='+JSON.stringify(JSON.stringify(rates))+'\n'+script.replace(/^\uFEFF/,''),encoding:'utf8',timeout:90000});
  console.log(result.trim());
  const response=await fetch('https://trider.taxi/downloads/golf-rates-v1.json?check='+Date.now(),{signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error('Public readback failed');
  assert.deepStrictEqual((await response.json()).rates,rates);
  console.log('Verified 96 public rates');
}else console.log('Validated 96 rates (dry run)');
