// Verified against Places details. Never supply coordinates or fabricate predictions.
const hotels = [
  ['ChIJm3fTmwWWAjERWKKhI-eRcQM', 'Hilton Pattaya',
    '힐튼 파타야|힐튼 호텔 파타야|ヒルトン パタヤ|芭堤雅希尔顿酒店|芭提雅希尔顿酒店|芭達雅希爾頓酒店|ฮิลตัน พัทยา|Хилтон Паттайя|Хилтон Паттая'],
  ['ChIJs6CnycSY4jAR5cqJZjPOsgs', 'Mandarin Oriental, Bangkok',
    '만다린 오리엔탈 방콕|만다린 오리엔탈 호텔 방콕|マンダリン オリエンタル バンコク|曼谷文华东方酒店|曼谷文華東方酒店|แมนดาริน โอเรียนเต็ล กรุงเทพ|Мандарин Ориентал Бангкок'],
  ['ChIJJdjrvIq9AjERwUYbGvGnua4', 'Grande Centre Point Pattaya',
    '그란데 센터 포인트 파타야|그랜드 센터 포인트 파타야|グランデ センター ポイント パタヤ|グランド センター ポイント パタヤ|แกรนด์ เซนเตอร์ พอยต์ พัทยา|แกรนด์ เซ็นเตอร์ พอยท์ พัทยา|Grand Center Point Pattaya|Grande Center Point Pattaya'],
  ['ChIJ0ZBzXf69AjERFCesMTFiFCA', 'Holiday Inn Pattaya',
    '홀리데이 인 파타야|ホリデイ イン パタヤ|芭堤雅假日酒店|芭提雅假日酒店|芭達雅假日酒店|ฮอลิเดย์ อินน์ พัทยา|Холидей Инн Паттайя|Холидэй Инн Паттайя'],
  ['ChIJQeBAPwSWAjERZ1R-C9zxC_c', 'Dusit Thani Pattaya',
    '두짓타니 파타야|두싯타니 파타야|デュシタニ パタヤ|芭堤雅都喜天丽酒店|芭提雅都喜天丽酒店|芭達雅都喜天麗酒店|ดุสิตธานี พัทยา|Дусит Тани Паттайя'],
  ['ChIJcf_j1C-Z4jARfDy3FlDr-Wc', 'Shangri-La Bangkok',
    '샹그릴라 방콕|シャングリラ バンコク|曼谷香格里拉大酒店|曼谷香格里拉酒店|แชงกรีลา กรุงเทพ|Шангри Ла Бангкок'],
  ['ChIJp8e_7NOY4jARN83NYCd7tVc', 'The Peninsula Bangkok',
    '더 페닌슐라 방콕|페닌슐라 방콕|ザ ペニンシュラ バンコク|曼谷半岛酒店|曼谷半島酒店|เดอะ เพนนินซูลา กรุงเทพ|Пенинсула Бангкок|Пенинсула Бангкок Отель'],
  ['ChIJP5u9pGCZ4jARukuKPYb6FeY', 'Banyan Tree Bangkok',
    '반얀트리 방콕|バンヤンツリー バンコク|曼谷悦榕庄|曼谷悅榕莊|บันยันทรี กรุงเทพ|Баньян Три Бангкок|Баньяン Три Бангкок'],
];

function key(text) {
  return text.normalize('NFKC').toLowerCase().replace(/[\s,・.‐‑–—-]+/gu, '');
}

const index = new Map();
for (const [placeId, english, variants] of hotels) {
  const hotel = { placeId, english };
  for (const name of [english, ...variants.split('|')]) index.set(key(name), hotel);
}

function hotelAlias(input) {
  const name = key(input);
  if (/^芭[達达堤提]雅(?:格[蘭兰]德中心[點点]|大中心[點点]|中心[點点]大)(?:酒店|飯店|饭店)?$/u.test(name) ||
      /^(?:отель)?гранд[еэ]?(?:центр|сентер|центер)по[ий]нтпатта[й]?я$/u.test(name)) {
    return index.get(key('Grande Centre Point Pattaya'));
  }
  return index.get(name);
}

module.exports = hotelAlias;
