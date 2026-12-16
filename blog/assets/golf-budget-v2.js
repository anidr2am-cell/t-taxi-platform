export function calculate(rate, car, players, rounds, tip, extra) {
  if (!rate || ![rate,car,players,rounds,tip,extra].every(n=>Number.isSafeInteger(n) && n>=0) || !players || !rounds) return null;
  const golf = rate * players * rounds;
  const ride = car * rounds;
  const other = tip * players * rounds + extra;
  const total = golf + ride + other;
  return [golf, ride, other, total, total / players];
}

export function start(root) {
  const get = id=>root.querySelector('#gb-'+id);
  const fields=root.querySelector('.gb-fields');
  const result=root.querySelector('.gb-result');
  const format=new Intl.NumberFormat('en-US',{maximumFractionDigits:2});
  function update(){
    const row=root.querySelector('tbody').rows[get('course').selectedIndex];
    const cell=row.cells[1+get('slot').selectedIndex];
    const rate=Number(cell.dataset[get('time').selectedIndex?'pm':'standard']);
    const car=Number([0,...row.dataset.car.split(',')][get('car').selectedIndex]);
    const inputs=Array.from(fields.querySelectorAll('input'));
    const amounts=inputs.every(input=>input.validity.valid) && calculate(rate,car,...inputs.map(input=>input.valueAsNumber));
    result.querySelectorAll('b,strong').forEach((el,i)=>{
      el.textContent=amounts ? format.format(amounts[i])+' THB' : (i===3?root.dataset.error:'—');
    });
  }
  fields.addEventListener('input',update);
  fields.addEventListener('change',update);
  update();
  fields.hidden=result.hidden=false;
  return update;
}
export function applyFeed(root,feed){
  const valid=n=>Number.isSafeInteger(n)&&n>=500&&n<=20000;
  const date=new Date(feed.updated);
  if(!Number.isFinite(date.getTime())||Object.keys(feed.rates).length!==24)throw Error('Incomplete feed');
  const cells=Array.from(root.querySelectorAll('[data-course]'));
  const changes=cells.map(cell=>{
    const pair=feed.rates[cell.dataset.course]?.[cell.dataset.slot];
    if(!Array.isArray(pair)||pair.length!==2||(pair[0]!==null&&!valid(pair[0]))||!valid(pair[1])) throw Error('Invalid rate');
    return [cell,...pair];
  });
  for(const [cell,standard,pm] of changes){
    cell.dataset.standard=standard??'';
    cell.dataset.pm=pm;
    cell.textContent=[standard,standard!==pm?root.dataset.pmLabel+' '+pm:null].filter(Boolean).join(' · ');
  }
  const status=root.querySelector('[role=status]');
  status.textContent='THB · '+date.toLocaleDateString('sv-SE',{timeZone:'Asia/Bangkok'});
  root.querySelector('details,dl').hidden=false;
  if(root.id==='golf-budget'){
    if(!root.refreshAmounts)root.refreshAmounts=start(root);
    else root.refreshAmounts();
  }
}

export async function refresh(root){
  try{
    const response=await fetch('/downloads/golf-rates-v1.json?t='+Math.floor(Date.now()/60000),
      {cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(12000)});
    if(!response.ok)throw Error('Unavailable');
    applyFeed(root,await response.json());
  }catch{
    const status=root.querySelector('[role=status]');
    if(!status.textContent.includes(root.dataset.error))status.textContent+=' · '+root.dataset.error;
  }
}
if(typeof document!=='undefined'){
  const root=document.querySelector('[data-golf-feed]');
  if(root){
    refresh(root);
    setInterval(()=>{if(!document.hidden)refresh(root)},60000);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh(root)});
  }
}
