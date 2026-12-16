import fs from 'node:fs';

const read = name => JSON.parse(fs.readFileSync(new URL(name, import.meta.url), 'utf8').replace(/^\uFEFF/, ''));
const rows = read('golf-rates.json');
const labels = read('golf-labels.json');
const key = 'pattaya-golf-price-match-guarantee';
const car = { A:[1600,1900,2300], B:[1800,2000,2300], C:[2100,2400,2800] };
// Weekend exceptions keyed by season. A null standard rate means afternoon only.
const pm = {
  'Royal Lakeside': {1:3500,3:3400},
  'Bangpakong Riverside': {1:3350,3:2350},
  Pattana: {3:2550}, Bangpra: {1:2550}
};
export function golfWidget(post, posts) {
  const lang = post.lang;
  if (post.category !== 'golf' || !labels[lang]) return '';
  const t = labels[lang].split('|');
  const target = posts.find(p => p.lang === lang && p.translationKey === key);
  if (!target) throw Error('Missing golf calculator '+lang);
  if (post !== target) return `<p><a class="cta-primary" href="/blog/${target.slug}#golf-budget">${t[0]} · ${t[21]} →</a></p>`;
  const min = lang === 'ko' ? 1 : 2;
  const contact = lang === 'ko' ? 'https://open.kakao.com/o/s1NCCSWi' : lang === 'ja' ? 'https://lin.ee/55A9phq' : 'https://wa.me/66815693445';
  const names = rows.map(([ko,en])=>lang==='ko'?ko:en);
  const select = (id,title,options,index=0)=>`<label>${title}<select id="gb-${id}">${options.map((s,i)=>`<option${i===index?' selected':''}>${s}</option>`).join('')}</select></label>`;
  const num = (id,title,value,low,high)=>`<label>${title}<input id="gb-${id}" inputmode="numeric" type="number" min="${low}" max="${high}" required value="${value}"></label>`;
  const slots=[3,3,4,4].map((k,i)=>t[k]+' · '+t[5+i%2]);
  const table=rows.map(([,name,group,...rates],i)=>{
    const cells=rates.map((price,j)=>{
      const afternoon=pm[name]?.[j];
      const standard=afternoon===price ? null : price;
      return `<td data-standard="${standard??''}" data-pm="${afternoon??price}">${standard??''}${afternoon?`<br>${t[7]} ${afternoon}`:''}</td>`;
    });
    return `<tr data-car="${car[group].join(',')}"><th scope="row">${names[i]}</th>${cells.join('')}</tr>`;
  }).join('');
  return `<section id="golf-budget" data-error="${t[18]}">
  <h2>${t[0]} · THB</h2><p>${t[1]}</p>
  <div class="gb-fields" hidden>
  ${select('course',t[2],names,names.indexOf(lang==='ko'?'부라파':'Burapha CC'))}
  ${select('slot',t[3]+' / '+t[4],slots)}
  ${select('time',t[26]+' / '+t[7],[t[26],t[7]])}
  ${select('car',t[10],[t[11],t[12],'SUV',t[13]])}
  ${num('players',t[8],2,min,4)}${num('rounds',t[9],1,1,31)}
  ${num('tip',t[14],0,0,99999)}${num('extra',t[15],0,0,99999999)}
  </div>
  <div class="gb-result" aria-live="polite" hidden>
  <span>${t[2]} <b></b></span><span>${t[10]} <b></b></span><span>${t[27]} <b></b></span>
  <span>${t[16]} <strong></strong></span><span>${t[17]} <strong></strong></span></div>
  <p>${t[19]}</p><a class="cta-primary" href="${contact}" rel="noopener noreferrer">${t[20]} →</a>
  <details open><summary>${t[21]} · THB</summary><div tabindex="0"><table><thead><tr><th>${t[2]}</th>${slots.map(s=>`<th>${s}</th>`).join('')}</tr></thead><tbody>${table}</tbody></table></div></details>
  <h2>${t[22]}</h2><figure><img loading="lazy" width="1200" height="863" src="/blog/assets/photos/chee-chan-course.jpg" alt="Chee Chan"><figcaption>${t[25]}</figcaption></figure>
  <p>${t[23]} <a href="https://www.golfsavers.com/thailand/pattaya-golf-courses/chee-chan-golf-resort" rel="noopener noreferrer">Chee Chan · 2026-11-24 / 29</a></p>
  <p>${t[24]} <a href="https://www.golfsavers.com/thailand/pattaya-golf-courses/burapha-golf-club" rel="noopener noreferrer">Burapha · 2026-11-11 / 13</a></p></section>`;
}
