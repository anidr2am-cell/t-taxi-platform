import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:frontend/features/booking/models/pricing_result.dart';
import 'package:frontend/features/booking/widgets/pattaya_distance_note.dart';
import 'package:frontend/features/booking/utils/pricing_display.dart';
import 'package:frontend/l10n/app_localizations.dart';

void main() {
  const adjustment = {
    'referenceDistanceMeters': 121600,
    'tripDistanceMeters': 150700,
    'chargedBlocks': 5,
  };
  test('quote retains verified distance metadata and existing charge math', () {
    final p = PricingResult.fromJson({
      'currency': 'THB',
      'totalAmount': 1500,
      'chargeItems': [
        {'chargeType': 'VEHICLE_BASE', 'amount': 1000},
        {'chargeType': 'DISTANCE_SURCHARGE', 'amount': 500},
      ],
      'distanceAdjustment': adjustment,
    });
    expect(p.basePrice, 1000);
    expect(p.totalAmount, 1500);
    expect(p.additionalCharges.single.amount, 500);
    expect(p.distanceAdjustment, adjustment);
    expect(
      PricingResult.fromJson({
        'totalAmount': 1000,
        'chargeItems': [],
      }).distanceAdjustment,
      isNull,
    );
  });
  for (final lang in ['ko', 'en', 'th', 'ja', 'zh', 'zh-TW', 'ru'])
    testWidgets(
      'distance rule and complete block explanation fit 375px $lang',
      (tester) async {
        tester.view.physicalSize = const Size(375, 950);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);
        final p = PricingResult.fromJson({
          'currency': 'THB',
          'totalAmount': 1500,
          'chargeItems': [
            {'chargeType': 'DISTANCE_SURCHARGE', 'amount': 500},
          ],
          'distanceAdjustment': adjustment,
        });
        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: SingleChildScrollView(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    children: [
                      Text(
                        PricingDisplay.chargeItemLabel(
                          AppLocalizations(lang),
                          p.additionalCharges.single,
                        ),
                      ),
                      PattayaDistanceNote(
                        pricing: p,
                        l10n: AppLocalizations(lang),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        );
        expect(find.text(PattayaDistanceNote.rules[lang]!), findsOneWidget);
        expect(find.textContaining('121.600'), findsOneWidget);
        expect(find.textContaining('150.700'), findsOneWidget);
        expect(tester.takeException(), isNull);
      },
    );
  testWidgets('unaffected fares do not show an airport-distance rule', (
    tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: PattayaDistanceNote(
            pricing: const PricingResult(
              currency: 'THB',
              chargeItems: [],
              totalAmount: 1600,
            ),
            l10n: AppLocalizations('ko'),
          ),
        ),
      ),
    );
    expect(find.byType(Text), findsNothing);
  });
}
