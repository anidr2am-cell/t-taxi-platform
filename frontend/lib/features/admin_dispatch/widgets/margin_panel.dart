import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../../l10n/app_localizations.dart';

class MarginPanel extends StatelessWidget {
  const MarginPanel({
    super.key,
    required this.charge,
    required this.payout,
    required this.cost,
    required this.reason,
    required this.admin,
    required this.sign,
    this.storedCharge,
  });
  final TextEditingController charge, payout, cost, reason;
  final bool admin, sign;
  final int? storedCharge;
  @override
  Widget build(BuildContext context) {
    final lang = context.l10n.languageCode;
    String t(String ko, String en, String th) => lang == 'ko'
        ? ko
        : lang == 'th'
        ? th
        : en;
    return ListenableBuilder(
      listenable: Listenable.merge([charge, payout, cost]),
      builder: (context, _) {
        final pay = int.tryParse(payout.text);
        final picket = sign ? 100 : 0;
        final amount = charge.text.isEmpty
            ? storedCharge ?? (pay == null ? null : pay + picket)
            : int.tryParse(charge.text);
        final other = int.tryParse(cost.text);
        final spread = pay == null || amount == null || pay <= 0 || amount <= 0
            ? null
            : amount - pay - picket;
        final net = spread == null ? null : spread - (other ?? 0);
        final warn = net != null && net <= 0;
        return Card(
          color: warn ? const Color(0xffffefdf) : const Color(0xffe8f6f4),
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  t(
                    '예상 수익 · 관리자 전용',
                    'Estimated margin · Admin only',
                    'ประมาณกำไร · ผู้ดูแล',
                  ),
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                if (spread != null)
                  Text(
                    '${t("고객 요금 − 기사 지급 − 피켓비", "Fare − driver − sign", "ค่าโดยสาร − คนขับ − ป้าย")}\n฿$amount − ฿$pay − ฿$picket',
                  ),
                const SizedBox(height: 12),
                TextFormField(
                  controller: cost,
                  keyboardType: TextInputType.number,
                  inputFormatters: [
                    FilteringTextInputFormatter.digitsOnly,
                    LengthLimitingTextInputFormatter(7),
                  ],
                  validator: (v) => (int.tryParse(v ?? '') ?? 0) > 1000000
                      ? '≤ 1,000,000'
                      : null,
                  decoration: InputDecoration(
                    labelText: t(
                      '기타 직접비 (฿) · 없으면 0',
                      'Other direct costs (฿) · 0 if none',
                      'ต้นทุนอื่น (฿) · ถ้าไม่มีใส่ 0',
                    ),
                  ),
                ),
                const SizedBox(height: 8),
                Text(
                  '${other == null ? t("기타 비용 차감 전", "Before other costs", "ก่อนหักต้นทุนอื่น") : t("예상 이익", "Estimated contribution", "กำไรโดยประมาณ")}  ${net == null ? "—" : "฿$net"}',
                  style: const TextStyle(
                    fontSize: 18,
                    fontWeight: FontWeight.bold,
                  ),
                ),
                if (warn)
                  Text(
                    t(
                      '이익이 0 이하입니다. 금액을 확인하세요.',
                      'Non-positive margin. Check amounts.',
                      'กำไรไม่เกิน 0 โปรดตรวจสอบ',
                    ),
                    style: const TextStyle(color: Color(0xff942b12)),
                  ),
                Text(
                  t(
                    '정산과 별도 · 고정비 및 세금 제외',
                    'Separate from settlement · excludes overhead and tax',
                    'ไม่กระทบยอดชำระ ไม่รวมต้นทุนคงที่และภาษี',
                  ),
                ),
                if (admin || amount != null && pay != null && amount <= pay)
                  TextFormField(
                    controller: reason,
                    maxLength: 120,
                    decoration: InputDecoration(
                      labelText: t(
                        '수수료 면제 사유 (선택)',
                        'Exemption reason (optional)',
                        'เหตุผลยกเว้นค่าธรรมเนียม (ถ้ามี)',
                      ),
                    ),
                  ),
              ],
            ),
          ),
        );
      },
    );
  }
}
