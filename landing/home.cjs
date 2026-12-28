const copy = {
  ru: ['По Таиланду','с','Без депозита','Платные дороги включены','При задержке рейса','Тарифы и авто','Проверьте итоговую цену при выборе автомобиля.'],
  ko: ['방콕·파타야 이동','공항 택시','예약금 없음','통행료 포함','항공편 지연 대응','노선별 요금·차량 안내','차량 선택 단계에서 최종 요금을 확인하세요.'],
  en: ['A smooth start','in Thailand with','No deposit','Tolls included','Flight delay support','Route fares and vehicles','See the final fare when you choose your vehicle.'],
  ja: ['タイでの移動を','快適に。','予約金不要','高速料金込み','フライト遅延対応','区間別料金・車種','車種選択時に最終料金をご確認ください。'],
  zh: ['泰国之旅，','舒适启程。','无需订金','含高速费','航班延误服务','路线价格与车型','选择车型时可查看最终价格。'],
  th: ['เริ่มต้นการเดินทาง','ในไทยอย่างสบายกับ','ไม่ต้องมัดจำ','รวมค่าทางด่วน','รองรับเที่ยวบินล่าช้า','ค่าโดยสารและประเภทรถ','ตรวจสอบราคาสุทธิในขั้นตอนเลือกรถ'],
  'zh-TW': ['泰國之旅，','舒適啟程。','免訂金','含高速公路費','航班延誤服務','路線費用與車型','選擇車型時可查看最終費用。'],
};
const guides = {
  ru:['Как заказать','Частые вопросы'],
  ko:['예약 방법','자주 묻는 질문'], en:['How to book','Frequently asked questions'],
  ja:['予約方法','よくある質問'], th:['วิธีจอง','คำถามที่พบบ่อย'],
  zh:['预订流程','常见问题'], 'zh-TW':['預訂流程','常見問題'],
};
const paths = {
  "arrow": "M3 12h17m-7-7 7 7-7 7",
  "pin": "M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 1 1 14 0M14.5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0",
  "air": "M21 16v-2l-7-5V4a2 2 0 0 0-4 0v5l-7 5v2l7-2v4l-2 2v1l4-1 4 1v-1l-2-2v-4z",
  "pickup": "M2 20h20M3 4l3 1 2 5 4 1-2-8 3 1 4 9 4 2q2 3-2 3L3 12z",
  "send": "M2 21h20M2 11h3l3 2 4-2-4-7 3-1 6 6 4-1q3 1 0 4L7 18z",
  "city": "M3 8h18l-4-4M21 16H3l4 4",
  "golf": "M6 21V3l13 4-13 5M3 21h6M16 19h3",
  "chat": "M21 11a9 8 0 0 1-10 8l-7 2 1-5a9 8 0 1 1 16-5M8 11h.1M12 11h.1M16 11h.1",
  "check": "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M8 12l3 3 5-6",
  "card": "M3 5h18v14H3zM3 10h18M6 15h4",
  "clock": "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 6v6l4 2",
  "shield": "M12 2l8 3v6q0 7-8 11-8-4-8-11V5zM8 11l3 3 5-5",
};
function icon(name) {
  return '<svg aria-hidden="true" viewBox="0 0 24 24" class="symbol"><path d="'+paths[name]+'"/></svg>';
}
exports.icon = icon;
exports.serviceIcon = index => icon(['pickup','send','city','golf'][index]);
exports.home = lang => {
  const [first, second, deposit, tolls, delay, fares, hint] = copy[lang];
  return {
    HOW_LINK: guides[lang][0], FAQ_LINK: guides[lang][1],
    HEADLINE: lang==='ko' ? first+'<br><span>TRider</span> '+second : first+'<br>'+second+' <span>TRider</span>',
    ROUTE_LINK: fares+' '+icon('arrow'),
    TRUST: [deposit,tolls,delay].map((label,i)=>'<span>'+icon(['card','shield','clock'][i])+label+'</span>').join(''),
    FARE_HELP: hint,
  };
};

exports.fareCopy = {
  ru: ['Пример цены за седан','бат','Платные дороги, парковка в аэропорту и ожидание при задержке включены','Итог зависит от даты, адреса и опций.','Пример авто'],
  "ko": [
    "세단 1대 기본요금 예시",
    "바트",
    "통행료·공항 주차비·항공편 지연 대기 포함",
    "날짜·주소·옵션에 따라 총액이 달라질 수 있어요.",
    "차량 예시"
  ],
  "en": [
    "Sample base fare per sedan",
    "THB",
    "Tolls, airport parking and flight-delay waiting included",
    "Final fare depends on date, exact address and extras.",
    "Example car"
  ],
  "ja": [
    "セダン1台の基本料金例",
    "バーツ",
    "高速料金・空港駐車料・便の遅延による待機料込み",
    "日付・住所・オプションにより総額は変わります。",
    "車両例"
  ],
  "zh": [
    "轿车单车基础价示例",
    "泰铢",
    "含高速费、机场停车费及航班延误等候费",
    "总价取决于日期、详细地址和附加服务。",
    "车辆示例"
  ],
  "zh-TW": [
    "轎車每車基本車資範例",
    "泰銖",
    "含通行費、機場停車費及航班延誤等候費",
    "總額依日期、詳細地址及加購服務而定。",
    "車輛示意"
  ],
  "th": [
    "ตัวอย่างราคาพื้นฐานต่อรถเก๋ง 1 คัน",
    "บาท",
    "รวมค่าทางด่วน ค่าจอดรถที่สนามบิน และค่ารอเที่ยวบินล่าช้า",
    "ราคาขึ้นอยู่กับวันเดินทาง ที่อยู่ และบริการเสริม",
    "รถตัวอย่าง"
  ]
};
