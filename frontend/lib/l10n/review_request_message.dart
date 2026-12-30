// Only the manual admin message uses this copy. Booking numbers never enter it.
const _messages = {
  'ko':
      'T-Rider를 이용해 주셔서 감사합니다 😊\n이번 이동은 어떠셨나요? 구글에 솔직한 후기를 남겨 주시면 서비스 개선에 도움이 됩니다.',
  'en':
      'Thank you for choosing T-Rider 😊\nHow was your ride? Your honest review on Google helps us improve.',
  'ja':
      'T-Riderをご利用いただきありがとうございます 😊\n今回のご乗車はいかがでしたか？サービス向上のため、Google で率直なご感想をお聞かせください。',
  'zh': '感谢您选择 T-Rider 😊\n这次乘车体验如何？欢迎在 Google 上分享您的真实感受，帮助我们改进服务。',
  'zh-TW': '感謝您選擇 T-Rider 😊\n這次的搭乘體驗如何？歡迎在 Google 上分享您的真實感受，幫助我們改善服務。',
  'th':
      'ขอบคุณที่ใช้บริการ T-Rider 😊\nการเดินทางครั้งนี้เป็นอย่างไรบ้าง? แชร์ประสบการณ์จริงของคุณบน Google เพื่อช่วยเราปรับปรุงบริการได้ที่ลิงก์นี้',
  'ru':
      'Спасибо, что выбрали T-Rider 😊\nКак прошла поездка? Поделитесь впечатлениями в Google. Ваш честный отзыв поможет нам улучшить сервис.',
};

String reviewRequestMessage(String locale, String googleUrl) {
  final message = _messages[locale];
  final url = googleUrl.trim();
  final uri = Uri.tryParse(url);
  if (message == null ||
      uri == null ||
      uri.scheme != 'https' ||
      uri.hasPort ||
      uri.userInfo.isNotEmpty ||
      uri.hasFragment ||
      RegExp(r'\s').hasMatch(url)) {
    return '';
  }
  final shortLink =
      uri.host == 'g.page' &&
      RegExp(r'^/r/[a-zA-Z0-9_-]+/review/?$').hasMatch(uri.path) &&
      !uri.hasQuery;
  final placeLink =
      uri.host == 'search.google.com' &&
      uri.path == '/local/writereview' &&
      RegExp(r'^placeid=[a-zA-Z0-9_-]+$').hasMatch(uri.query);
  return shortLink || placeLink ? '$message\n$url' : '';
}
