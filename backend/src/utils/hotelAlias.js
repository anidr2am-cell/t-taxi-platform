// Exact provider identities only. Display labels are also accepted search aliases.
const hotels = [
  {
    placeId: 'ChIJm3fTmwWWAjERWKKhI-eRcQM',
    names: {
      ko: '힐튼 파타야',
      en: 'Hilton Pattaya',
      ja: 'ヒルトン パタヤ',
      zh: '芭提雅希尔顿酒店',
      'zh-TW': '芭達雅希爾頓酒店',
      th: 'ฮิลตัน พัทยา',
      ru: 'Хилтон Паттайя',
    },
    variants: ['힐튼 호텔 파타야', '芭堤雅希尔顿酒店', 'Хилтон Паттая'],
  },
  {
    placeId: 'ChIJs6CnycSY4jAR5cqJZjPOsgs',
    names: {
      ko: '만다린 오리엔탈 방콕',
      en: 'Mandarin Oriental, Bangkok',
      ja: 'マンダリン オリエンタル バンコク',
      zh: '曼谷文华东方酒店',
      'zh-TW': '曼谷文華東方酒店',
      th: 'แมนดาริน โอเรียนเต็ล กรุงเทพ',
      ru: 'Мандарин Ориентал Бангкок',
    },
    variants: ['만다린 오리엔탈 호텔 방콕'],
  },
  {
    placeId: 'ChIJJdjrvIq9AjERwUYbGvGnua4',
    names: {
      ko: '그란데 센터 포인트 파타야',
      en: 'Grande Centre Point Pattaya',
      ja: 'グランデ センター ポイント パタヤ',
      zh: '芭堤雅格兰德中心点酒店',
      'zh-TW': '芭達雅格蘭德中心點酒店',
      th: 'แกรนด์ เซนเตอร์ พอยต์ พัทยา',
      ru: 'Гранде Центр Поинт Паттайя',
    },
    variants: ['그랜드 센터 포인트 파타야', 'グランド センター ポイント パタヤ', 'แกรนด์ เซ็นเตอร์ พอยท์ พัทยา', 'Grand Center Point Pattaya', 'Grande Center Point Pattaya'],
  },
  {
    placeId: 'ChIJ0ZBzXf69AjERFCesMTFiFCA',
    names: {
      ko: '홀리데이 인 파타야',
      en: 'Holiday Inn Pattaya',
      ja: 'ホリデイ イン パタヤ',
      zh: '芭堤雅假日酒店',
      'zh-TW': '芭達雅假日酒店',
      th: 'ฮอลิเดย์ อินน์ พัทยา',
      ru: 'Холидей Инн Паттайя',
    },
    variants: ['芭提雅假日酒店', 'Холидэй Инн Паттайя'],
  },
  {
    placeId: 'ChIJQeBAPwSWAjERZ1R-C9zxC_c',
    names: {
      ko: '두짓타니 파타야',
      en: 'Dusit Thani Pattaya',
      ja: 'デュシタニ パタヤ',
      zh: '芭堤雅都喜天丽酒店',
      'zh-TW': '芭達雅都喜天麗酒店',
      th: 'ดุสิตธานี พัทยา',
      ru: 'Дусит Тани Паттайя',
    },
    variants: ['두싯타니 파타야', '芭提雅都喜天丽酒店'],
  },
  {
    placeId: 'ChIJcf_j1C-Z4jARfDy3FlDr-Wc',
    names: {
      ko: '샹그릴라 방콕',
      en: 'Shangri-La Bangkok',
      ja: 'シャングリラ バンコク',
      zh: '曼谷香格里拉大酒店',
      'zh-TW': '曼谷香格里拉大酒店',
      th: 'แชงกรีลา กรุงเทพ',
      ru: 'Шангри Ла Бангкок',
    },
    variants: ['曼谷香格里拉酒店'],
  },
  {
    placeId: 'ChIJp8e_7NOY4jARN83NYCd7tVc',
    names: {
      ko: '더 페닌슐라 방콕',
      en: 'The Peninsula Bangkok',
      ja: 'ザ ペニンシュラ バンコク',
      zh: '曼谷半岛酒店',
      'zh-TW': '曼谷半島酒店',
      th: 'เดอะ เพนนินซูลา กรุงเทพ',
      ru: 'Пенинсула Бангкок',
    },
    variants: ['페닌슐라 방콕', 'Пенинсула Бангкок Отель'],
  },
  {
    placeId: 'ChIJP5u9pGCZ4jARukuKPYb6FeY',
    names: {
      ko: '반얀트리 방콕',
      en: 'Banyan Tree Bangkok',
      ja: 'バンヤンツリー バンコク',
      zh: '曼谷悦榕庄',
      'zh-TW': '曼谷悅榕莊',
      th: 'บันยันทรี กรุงเทพ',
      ru: 'Баньян Три Бангкок',
    },
    variants: ['Банян Три Бангкок'],
  },
];

function key(text) {
  return text.normalize('NFKC').toLowerCase().replace(/[\s,・.‐‑–—-]+/gu, '');
}

const index = new Map();
const byId = new Map();
for (const { placeId, names, variants } of hotels) {
  const hotel = { placeId, english: names.en };
  byId.set(placeId, names);
  for (const name of [...Object.values(names), ...variants]) index.set(key(name), hotel);
}

// Keep ranking, route identifiers and addresses independent of the UI language.
function displayHotel(place, language, field) {
  const names = byId.get(place.placeId);
  if (!names || !Object.hasOwn(names, language)) return place;
  const label = names[language];
  if (field === 'name') return { ...place, name: label };
  const description = place.mainText && place.description.startsWith(place.mainText)
    ? label + place.description.slice(place.mainText.length)
    : [label, place.secondaryText].filter(Boolean).join(', ');
  return { ...place, mainText: label, description };
}

function hotelAlias(input) {
  const name = key(input);
  if (/^芭[達达堤提]雅(?:格[蘭兰]德中心[點点]|大中心[點点]|中心[點点]大)(?:酒店|飯店|饭店)?$/u.test(name) ||
      /^(?:отель)?гранд[еэ]?(?:центр|сентер|центер)по[ий]нтпатта[й]?я$/u.test(name)) {
    return index.get(key('Grande Centre Point Pattaya'));
  }
  return index.get(name);
}

module.exports = { hotelAlias, displayHotel };
