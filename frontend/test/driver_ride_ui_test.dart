import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:frontend/features/driver/ride_ui.dart';

void main() {
  test('unknown payment is never displayed as zero', () {
    expect(baht(null, 'THB'), 'สอบถามผู้ดูแล');
    expect(baht(0, 'THB'), '฿0');
    expect(baht(1350.50, 'THB'), '฿1,350.50');
    expect(RoutePreview.point(0, 0), isNull);
    expect(RoutePreview.point(13.69, 100.75), isNotNull);
  });
  testWidgets(
    'Bangkok midnight, Monday and monthly totals exclude future entries',
    (t) async {
      t.view.physicalSize = const Size(360, 800);
      t.view.devicePixelRatio = 1;
      addTearDown(t.view.resetPhysicalSize);
      addTearDown(t.view.resetDevicePixelRatio);
      IncomeRow entry(String at, int amount) => (
        at: at,
        income: amount,
        currency: 'THB',
        fare: amount + 100,
        fee: 100,
      );
      await t.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: ListView(
              children: [
                Earnings([
                  entry('2026-12-22T17:00:00Z', 1000),
                  entry('2026-12-22T16:59:59Z', 2000),
                  entry('2026-12-20T11:00:00+07:00', 3000),
                  entry('2026-12-31T22:00:00Z', 4000),
                ], nowUtc: DateTime.utc(2026, 12, 23, 1)),
              ],
            ),
          ),
        ),
      );
      expect(find.text('฿1,000'), findsOneWidget);
      await t.tap(find.text('สัปดาห์นี้'));
      await t.pumpAndSettle();
      expect(find.text('฿3,000'), findsOneWidget);
      await t.tap(find.text('เดือนนี้'));
      await t.pumpAndSettle();
      expect(find.text('฿6,000'), findsOneWidget);
      expect(t.takeException(), isNull);
    },
  );
}
