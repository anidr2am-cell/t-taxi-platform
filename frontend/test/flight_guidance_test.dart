import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:frontend/features/booking/widgets/flight_guidance.dart';
import 'package:frontend/features/booking/widgets/ticket_entry.dart';
import 'package:frontend/l10n/app_localizations.dart';

void main() {
  test('suggestion is bounded to the relevant route and season', () {
    expect(showAlternate('BX725', '2027-01-13', 'DMK'), isFalse);
    expect(showAlternate('BX725', '2027-03-28', 'BKK'), isFalse);
    expect(showAlternate('BX545', '2027-01-13', 'BKK'), isFalse);
  });
  for (final lang in AppLocalizations.customerSupportedLanguages) {
    testWidgets('explicit alternate lookup only · $lang', (tester) async {
      int calls = 0;
      await tester.pumpWidget(
        MaterialApp(
          localizationsDelegates: [AppLocalizationsDelegate(lang)],
          home: Scaffold(
            body: SizedBox(
              width: 360,
              child: SingleChildScrollView(
                child: TicketEntry(
                  number: 'BX725',
                  date: '2027-01-13',
                  airport: 'BKK',
                  searchAlternate: () => calls++,
                  onResult: (_) => fail('unexpected selection'),
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text(alternateHint[lang]!), findsOneWidget);
      expect(calls, 0);
      for (final code in ['ICN', 'PUS', 'HND', 'NRT', 'KIX', 'TPE']) {
        expect(find.text(code), findsOneWidget);
      }
      await tester.tap(find.byIcon(Icons.search));
      expect(calls, 1);
      expect(tester.takeException(), isNull);
    });
  }
}
