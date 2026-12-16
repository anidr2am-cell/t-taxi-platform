import fs from 'node:fs';
const catalog=JSON.parse(fs.readFileSync(new URL('./golf-rates.json',import.meta.url),'utf8').replace(/^\uFEFF/,''));
export function compileRates(input){
  if(!Array.isArray(input)||input.length!==97||JSON.stringify(input[0])!==JSON.stringify(['골프장','시즌','요일구분','금액','비고'])) throw Error('Unexpected rate range');
  const rates={};
  for(const [,name] of catalog) rates[name]=Array(4).fill(null);
  for(const row of input.slice(1)){
    if(!Array.isArray(row)||row.length<4||row.length>5) throw Error('Invalid row');
    const [ko,season,day,price,remark='']=row;
    const course=catalog.find(r=>r[0]===ko);
    const s=['성수기','비수기'].indexOf(season);
    const d=['평일','주말'].indexOf(String(day).replace(/\s/g,''));
    if(!course||s<0||d<0) throw Error('Unknown course or period');
    const i=2*s+d;
    const slots=rates[course[1]];
    if(slots[i]) throw Error('Duplicate rate');
    const note=String(remark).trim();
    if(note&&!/^오후(?:\s*\d{1,5})?$/.test(note))throw Error('Unknown time restriction');
    const pm=note.length>2?Number(note.slice(2).trim()):price;
    for(const n of [price,pm]){
      if(!Number.isSafeInteger(n)||n<500||n>20000||n<course[i+3]*0.5||n>course[i+3]*2)throw Error('Check amount for '+course[1]);
    }
    slots[i]=[note==='오후'?null:price,pm];
  }
  if(Object.values(rates).some(slots=>slots.includes(null)))throw Error('Incomplete rate matrix');
  return rates;
}
