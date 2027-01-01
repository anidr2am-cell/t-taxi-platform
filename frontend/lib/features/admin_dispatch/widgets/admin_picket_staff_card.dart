import 'package:flutter/material.dart';
import '../../../l10n/app_localizations.dart';
import '../../../widgets/app_ui.dart';
import '../../admin/widgets/admin_copy_button.dart';
import '../utils/admin_picket_staff_message.dart';

class AdminPicketStaffCard extends StatelessWidget {
  const AdminPicketStaffCard({super.key, required this.detail, this.copyText});
  final Map<String, dynamic> detail;
  final Future<void> Function(String)? copyText;
  @override
  Widget build(BuildContext context) {
    if (!bkkStaffPickup(detail) && (detail['options'] is! Map || detail['options']['nameSign'] != true)) return const SizedBox.shrink();
    final l = context.l10n, thai = buildAdminPicketStaffMessage(detail);
    return AppUi.adminDetailSection(context: context, title: picketStaffLabel(l, 'title'), child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(picketStaffLabel(l, 'notice')),
        if (thai.isEmpty) Text(picketStaffLabel(l, 'unassigned')) else ...[
          Align(alignment: Alignment.centerRight, child: AdminCopyButton(text: thai, label: picketStaffLabel(l, 'title'), copyText: copyText)),
          SelectableText(thai),
          const SizedBox(height: 12),
          ExpansionTile(title: const Text('한국어 뜻'), children: [SelectableText(buildAdminPicketStaffMessage(detail, language: 'ko'))]),
        ],
      ],
    ));
  }
}
