import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:frontend/features/driver/ride_ui.dart';

void main() {
  testWidgets('only confirmed collection waives cash; channel and missing data do not', (tester) async {
    await tester.pumpWidget(const MaterialApp(home: Scaffold()));
    final context = tester.element(find.byType(Scaffold));
    String display(String? method, num? amount) =>
        collectionText(context, method, amount, 'THB');
    expect(display('ADMIN_COLLECTED', 1100), contains('฿0'));
    expect(display('PAY_DRIVER_AT_DESTINATION', 1100), '฿1,100');
    for (final method in [null, 'CARD', 'BANK_TRANSFER', 'UNKNOWN']) {
      expect(display(method, 1100), contains('สอบถาม'));
    }
    expect(display('PAY_DRIVER_AT_DESTINATION', null), contains('สอบถาม'));
    expect(display('PAY_DRIVER_AT_DESTINATION', 0), '฿0');
  });
}
