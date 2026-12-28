// ISO 3166-1 alpha-2 names from Node ICU, independent of the UI language.
const regions = (
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ ' +
  'CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR ' +
  'GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP ' +
  'KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ ' +
  'NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW ' +
  'SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TJ TK TL TM TN TO TR TT TV TW TZ ' +
  'UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'
).split(' ');

const names = new Set(['한국', '미국', '영국', '대만', '홍콩', '마카오', 'китай', 'тайвань',
  'сша', 'америка', 'вьетнам', 'оаэ', 'англия', 'korea', 'usa', 'uk', 'uae', 'hong kong',
  '台湾', '台灣', '香港', '澳门', '澳門', '米国', '韓国', 'อเมริกา', 'เกาหลีใต้']);
const normalize = value => value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
for (const locale of ['en', 'ko', 'ja', 'th', 'ru', 'zh', 'zh-TW']) {
  const display = new Intl.DisplayNames(locale, { type: 'region', fallback: 'none' });
  for (const region of regions) {
    const name = display.of(region);
    if (name) names.add(normalize(name));
  }
}

// Avoid matching fragments such as "Mali" in "Malibu". In scripts that
// omit spaces, accept country names at the start or end of the query.
const compact = [...names].filter(name => /[\p{Script=Han}\p{Script=Thai}\p{Script=Katakana}]/u.test(name));
const domestic = /(?:\b(?:thailand|bangkok|patt?aya|phuket|chiang mai|samui|bkk)\b|таиланд|тайланд|бангкок|паттай?я|пхукет|ประเทศไทย|กรุงเทพ|พัทยา|ภูเก็ต|태국|방콕|파타야|푸켓|タイ国内|バンコク|パタヤ|プーケット|泰國|泰国|曼谷|芭[提堤達达]雅|普吉|布吉)/u;

module.exports = function foreignDestination(input) {
  const text = normalize(input);
  if (domestic.test(text)) return false;
  const padded = ' ' + text + ' ';
  for (const name of names) {
    if (padded.includes(' ' + name + ' ')) return true;
  }
  return compact.some(name => text.startsWith(name) || text.endsWith(name));
};
