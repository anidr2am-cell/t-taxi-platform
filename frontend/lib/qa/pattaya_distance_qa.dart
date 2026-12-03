import 'package:flutter/material.dart';
import '../features/booking/models/pricing_result.dart';
import '../features/booking/widgets/pattaya_distance_note.dart';
import '../features/booking/utils/pricing_display.dart';
import '../l10n/app_localizations.dart';

/// Synthetic QA quote only; never reads or creates an operating reservation.
class PattayaDistanceQa extends StatelessWidget {
  const PattayaDistanceQa({super.key});
  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final blocks = int.tryParse(Uri.base.queryParameters['blocks'] ?? '') ?? 5;
    final extra = blocks * 100;
    final quote = PricingResult.fromJson({
      'currency': 'THB',
      'totalAmount': 1000 + extra,
      'chargeItems': [
        {'chargeType': 'VEHICLE_BASE', 'amount': 1000},
        if (extra > 0) {'chargeType': 'DISTANCE_SURCHARGE', 'amount': extra},
      ],
      'distanceAdjustment': {
        'referenceDistanceMeters': 121600,
        'tripDistanceMeters': 121600 + blocks * 5000 + 4100,
        'chargedBlocks': blocks,
      },
    });
    return Scaffold(
      appBar: AppBar(title: const Text('T-Rider · QA')),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text('QA · synthetic distances / not a live quote'),
            const SizedBox(height: 16),
            Text(
              l10n.t('select_vehicle'),
              style: Theme.of(context).textTheme.headlineSmall,
            ),
            for (final entry in {
              'SEDAN': 1000,
              'SUV': 1300,
              'VAN': 1700,
            }.entries)
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Row(
                    children: [
                      Expanded(child: Text(l10n.t('cx_vehicle_${entry.key}'))),
                      Text('฿${entry.value + extra}'),
                    ],
                  ),
                ),
              ),
            PattayaDistanceNote(pricing: quote, l10n: l10n),
            for (final item in quote.chargeItems)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 8),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(PricingDisplay.chargeItemLabel(l10n, item)),
                    ),
                    Text('฿${item.amount}'),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }
}
