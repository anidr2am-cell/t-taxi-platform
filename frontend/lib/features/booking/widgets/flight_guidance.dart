const alternateHint = {
  'ko':
      '부산 → 방콕이라면 항공권의 편명이 BX545인지 확인하세요. 같은 항공편으로 단정할 수 없습니다. 항공권과 일치할 때만 다시 조회하세요.',
  'en':
      'Busan to Bangkok? Check whether your ticket says BX545. It may be a different flight. Search again only if it matches.',
  'ja': '釜山発バンコク行きの場合、航空券の便名がBX545かご確認ください。別の便の可能性があります。一致する場合のみ再検索してください。',
  'zh': '釜山飞曼谷？请核对机票上是否为 BX545。可能是不同航班，仅在票面一致时重新查询。',
  'zh-TW': '釜山飛曼谷？請核對機票上是否為 BX545。可能是不同航班，僅在票面相符時重新查詢。',
  'ru':
      'Пусан — Бангкок? Проверьте, указан ли в билете BX545. Это может быть другой рейс. Ищите его только при совпадении номера.',
  'th':
      'หากเดินทางจากปูซานไปกรุงเทพฯ โปรดตรวจสอบว่าตั๋วระบุ BX545 หรือไม่ อาจเป็นคนละเที่ยวบิน ค้นหาอีกครั้งเฉพาะเมื่อหมายเลขตรงกับตั๋ว',
};

bool showAlternate(String number, String date, String? airport) {
  final day = DateTime.tryParse(date);
  return number.toUpperCase().replaceAll(RegExp(r'[\s-]'), '') == 'BX725' &&
      (airport == null || airport == 'BKK') &&
      day != null &&
      date.compareTo('2027-01-01') >= 0 &&
      date.compareTo('2027-03-27') <= 0;
}

const intlSchedules = {
  'HND': 'https://www.tokyo-haneda.com/en/flight/int_search.html',
  'NRT': 'https://www.narita-airport.jp/en/flight/dep-search/',
  'KIX': 'https://www.kansai-airport.or.jp/en/flight/schedule',
  'TPE': 'https://www.taoyuan-airport.com/flight_depart?lang=en&time=all',
};
