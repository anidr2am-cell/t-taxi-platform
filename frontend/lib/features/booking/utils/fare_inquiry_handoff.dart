import '../models/booking_wizard_state.dart';

/// Deliberately whitelist trip fields: state also contains identity and notes.
String fareInquiryTripDetails(BookingWizardState state) {
  final lines = <String>[];
  final origin = state.origin?.displayName.trim() ?? '';
  final destination = state.destination?.displayName.trim() ?? '';
  if (origin.isNotEmpty || destination.isNotEmpty) {
    lines.add('$origin → $destination');
  }
  if (state.pickupDate?.isNotEmpty == true) {
    final time = state.pickupTime?.isNotEmpty == true
        ? ' ${state.pickupTime}'
        : '';
    lines.add('Thailand pickup: ${state.pickupDate}$time (UTC+7)');
  }
  lines.add(
    'Passengers: adults ${state.adults}, children ${state.children}, infants ${state.infants}',
  );
  lines.add(
    'Luggage: 20-inch ${state.luggage20}, 24-inch ${state.luggage24}, golf bags ${state.golfBags}, special items ${state.specialLuggageCount}',
  );
  return lines.join('\n');
}

String fareInquiryText(String language, String key) {
  const texts = <String, Map<String, String>>{
    'en': {
      'title': 'Confirm your fare with our team',
      'body':
          'We couldn’t confirm an online fare for this trip. Ask our team to check the final quote and availability before booking.',
      'copy': 'Copy trip details',
      'copied': 'Trip details copied. Review them before sending.',
      'copyFailed': 'Could not copy. You can select the trip details above.',
      'ask': 'Ask on WhatsApp',
    },
    'ko': {
      'title': '최종 요금을 상담으로 확인해주세요',
      'body': '온라인 요금을 확인하지 못했습니다. 선택한 일정의 최종 견적과 예약 가능 여부를 상담해주세요.',
      'copy': '여정 복사',
      'copied': '여정을 복사했습니다. 내용을 확인한 뒤 직접 보내주세요.',
      'copyFailed': '복사하지 못했습니다. 위 여정 내용을 선택해 복사해주세요.',
      'ask': 'WhatsApp으로 상담',
    },
    'ja': {
      'title': '最終料金をスタッフに確認する',
      'body': 'この行程のオンライン料金を確認できませんでした。予約前に最終見積もりと空き状況をスタッフへご確認ください。',
      'copy': '行程をコピー',
      'copied': '行程をコピーしました。内容を確認してから送信してください。',
      'copyFailed': 'コピーできませんでした。上の行程を選択してコピーしてください。',
      'ask': 'WhatsAppで相談',
    },
    'zh': {
      'title': '请向客服确认最终报价',
      'body': '未能确认此行程的在线价格。预订前请向客服确认最终报价及是否可以安排。',
      'copy': '复制行程',
      'copied': '行程已复制。请确认内容后自行发送。',
      'copyFailed': '无法复制。您可以选择上方行程进行复制。',
      'ask': '通过WhatsApp咨询',
    },
    'zh-TW': {
      'title': '請向客服確認最終報價',
      'body': '未能確認此行程的線上價格。預訂前請向客服確認最終報價及是否可以安排。',
      'copy': '複製行程',
      'copied': '行程已複製。請確認內容後自行傳送。',
      'copyFailed': '無法複製。您可以選取上方行程進行複製。',
      'ask': '透過WhatsApp諮詢',
    },
    'th': {
      'title': 'สอบถามราคาสุดท้ายกับเจ้าหน้าที่',
      'body':
          'ยังไม่สามารถยืนยันราคาออนไลน์สำหรับการเดินทางนี้ได้ โปรดสอบถามราคาสุดท้ายและความพร้อมก่อนจอง',
      'copy': 'คัดลอกการเดินทาง',
      'copied': 'คัดลอกแล้ว โปรดตรวจสอบก่อนส่งด้วยตนเอง',
      'copyFailed': 'คัดลอกไม่ได้ โปรดเลือกข้อความการเดินทางด้านบน',
      'ask': 'สอบถามทาง WhatsApp',
    },
    'ru': {
      'title': 'Уточните итоговую стоимость',
      'body':
          'Не удалось подтвердить онлайн-тариф для этой поездки. До бронирования уточните итоговую стоимость и доступность у нашей команды.',
      'copy': 'Скопировать поездку',
      'copied': 'Данные скопированы. Проверьте их перед отправкой.',
      'copyFailed': 'Не удалось скопировать. Выделите данные поездки выше.',
      'ask': 'Спросить в WhatsApp',
    },
  };
  return texts[language]?[key] ?? texts['en']![key]!;
}
