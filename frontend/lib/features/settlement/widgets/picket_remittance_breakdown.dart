import 'package:flutter/material.dart';
import '../../../l10n/app_localizations.dart';
import '../../../widgets/app_ui.dart';
import '../../driver/utils/driver_money_format.dart';

class PicketRemittanceBreakdown extends StatelessWidget {
  const PicketRemittanceBreakdown({super.key, required this.item, this.driver = false});
  final Map<String, dynamic> item;
  final bool driver;
  @override
  Widget build(BuildContext context) {
    final sign = item['picketStaffDueAmount'];
    if (sign is! num || sign <= 0) return const SizedBox.shrink();
    const labels = {
      'ko': ['관리자 송금 총액', '피켓 직원 비용 (관리자 지급)'],
      'th': ['ยอดโอนให้ผู้ดูแล', 'ค่าป้าย (ผู้ดูแลจ่ายเจ้าหน้าที่)'],
      'en': ['Total remittance to administrator', 'Picket staff fee (paid by administrator)'],
      'ja': ['管理者への送金合計', 'ネームボード担当者費用（管理者支払）'],
      'zh': ['转给管理员的总额', '接机牌工作人员费用（管理员支付）'],
      'zh-TW': ['轉給管理員的總額', '接機牌工作人員費用（管理員支付）'],
      'ru': ['Всего к перечислению администратору', 'Оплата сотрудника с табличкой (платит администратор)'],
    };
    final l = labels[context.l10n.languageCode] ?? labels['en']!;
    String label(int i) => driver ? '${labels['ko']![i]}\n(${labels['th']![i]})' : l[i];
    String money(dynamic n) => n is num ? DriverMoneyFormat.money(n, item['currency'] as String?) : '-';
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      AppUi.summaryRow(label: label(0), value: money(item['companyRemittanceAmount']), emphasize: true),
      if (!driver) AppUi.summaryRow(label: context.l10n.t('driver_company_commission'), value: money(item['companyCommissionAmount'])),
      AppUi.summaryRow(label: label(1), value: money(sign)),
    ]);
  }
}
