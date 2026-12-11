import 'package:flutter/material.dart';
import '../../../l10n/app_localizations.dart';
import '../models/pricing_result.dart';

class SpecialPeriodNote extends StatelessWidget {
  const SpecialPeriodNote({super.key, required this.pricing});
  final PricingResult pricing;
  @override
  Widget build(BuildContext context) =>
      pricing.chargeItems.any((i) => i.chargeType == 'SEASON_SURCHARGE')
      ? Padding(
          padding: const EdgeInsets.symmetric(vertical: 8),
          child: Text(context.l10n.t('special_period_note')),
        )
      : const SizedBox.shrink();
}
