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
  root.querySelector('details').open=false;
}
if (typeof document!=='undefined') {
  const root=document.getElementById('golf-budget');
  if(root) start(root);
}
