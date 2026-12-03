import 'package:flutter/material.dart';
import '../../../l10n/app_localizations.dart';
import '../models/pricing_result.dart';

class PattayaDistanceNote extends StatelessWidget {
  const PattayaDistanceNote({
    super.key,
    required this.pricing,
    required this.l10n,
  });
  final PricingResult pricing;
  final AppLocalizations l10n;
  static const rules = {
    'ko':
        '수완나품→파타야 중심부 도로 거리가 기준입니다. 더 짧아도 기본요금은 유지하며, 초과 거리 중 완성된 5km마다 차량 1대당 100바트를 추가합니다. 5km 미만 잔여 거리는 부과하지 않습니다.',
    'en':
        'The reference is the road distance from BKK to central Pattaya. Shorter trips retain the base fare. Each complete extra 5 km adds ฿100 per vehicle; any remaining distance under 5 km is not charged.',
    'th':
        'ใช้ระยะทางถนนจากสุวรรณภูมิถึงใจกลางพัทยาเป็นเกณฑ์ ระยะสั้นกว่ายังคงราคาเริ่มต้น ระยะส่วนเกินที่ครบทุก 5 กม. เพิ่ม 100 บาทต่อคัน เศษที่ไม่ครบ 5 กม. ไม่คิดเพิ่ม',
    'ja':
        'スワンナプーム空港からパタヤ中心部までの道路距離が基準です。短くても基本料金は変わりません。超過分が5kmに達するごとに1台100バーツ加算し、5km未満の端数は加算しません。',
    'zh': '以素万那普机场至芭堤雅市中心的道路距离为基准。较短行程仍收基本车费，超出部分每满5公里每车加收100泰铢，不满5公里的余数不收费。',
    'zh-TW':
        '以素萬那普機場至芭達雅市中心的道路距離為基準。較短行程仍收基本車資，超出部分每滿5公里每車加收100泰銖，不滿5公里的餘數不收費。',
    'ru':
        'За основу взято расстояние по дороге от BKK до центра Паттайи. Для более коротких поездок базовый тариф сохраняется. За каждые полные 5 км сверх нормы — 100 бат за автомобиль. Остаток менее 5 км не оплачивается.',
  };
  static const metrics = {
    'ko': '기준 {base}km · 이 구간 {trip}km · 부과 대상 {charged}km',
    'en':
        'Reference {base} km · This trip {trip} km · Charged excess {charged} km',
    'th':
        'เกณฑ์ {base} กม. · เส้นทางนี้ {trip} กม. · ส่วนเกินที่คิดเงิน {charged} กม.',
    'ja': '基準 {base}km · この経路 {trip}km · 加算対象 {charged}km',
    'zh': '基准 {base}公里 · 本行程 {trip}公里 · 计费超出距离 {charged}公里',
    'zh-TW': '基準 {base}公里 · 本行程 {trip}公里 · 計費超出距離 {charged}公里',
    'ru':
        'Норма {base} км · Поездка {trip} км · Оплачиваемое превышение {charged} км',
  };
  @override
  Widget build(BuildContext context) {
    final d = pricing.distanceAdjustment;
    if (d == null) return const SizedBox.shrink();
    final line = (metrics[l10n.languageCode] ?? metrics['en']!)
        .replaceAll(
          '{base}',
          ((d['referenceDistanceMeters'] as num) / 1000).toStringAsFixed(3),
        )
        .replaceAll(
          '{trip}',
          ((d['tripDistanceMeters'] as num) / 1000).toStringAsFixed(3),
        )
        .replaceAll('{charged}', '${(d['chargedBlocks'] as num) * 5}');
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            rules[l10n.languageCode] ?? rules['en']!,
            style: Theme.of(context).textTheme.bodyMedium,
          ),
          const SizedBox(height: 4),
          Text(line, style: Theme.of(context).textTheme.bodyMedium),
        ],
      ),
    );
  }
}
