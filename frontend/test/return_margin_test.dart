import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:frontend/features/booking/widgets/return_trip_card.dart';
import 'package:frontend/features/booking/models/service_type_option.dart';
import 'package:frontend/features/admin_dispatch/widgets/margin_panel.dart';
import 'package:frontend/l10n/app_localizations.dart';

const fixture = {
  'available': true,
  'origin': {'name': 'Hotel', 'lat': 12.9, 'lng': 100.8},
  'destination': {'name': 'Airport', 'code': 'BKK', 'lat': 13.7, 'lng': 100.7},
  'vehicle': 'SUV',
  'adults': 2,
  'luggage24': 2,
  'phone': '+66812345678',
  'messengerType': 'WHATSAPP',
  'paymentMethod': 'CARD',
  'nameSign': true,
  'totalAmount': 999,
};
void main() {
  test('fresh airport dropoff retains trip inputs only', () {
    final args = returnArgs(fixture)!;
    expect(args.serviceType, BookingServiceType.airportDropoff);
    expect(args.origin!.name, 'Hotel');
    expect(args.destination!.code, 'BKK');
    final s = args.returnSeed!;
    expect(s.customerCountryCode, '+66');
    expect(s.adults, 2);
    expect(s.luggage24, 2);
    expect(s.selectedVehicle, 'SUV');
    expect(s.nameSign, false);
    expect(s.pricing, isNull);
    expect(s.pickupDate, isNull);
    expect(s.paymentMethod, 'PAY_DRIVER');
    expect(returnArgs({'available': false}), isNull);
  });
  for (final lang in returnCopy.keys) {
    testWidgets('return card $lang at 360px', (tester) async {
      await tester.binding.setSurfaceSize(const Size(360, 800));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(
        MaterialApp(
          routes: {
            '/booking': (_) => const Scaffold(body: Text('return wizard')),
          },
          localizationsDelegates: [AppLocalizationsDelegate(lang)],
          home: Scaffold(
            body: ListView(
              children: [
                ReturnTripCard(
                  service: 'AIRPORT_PICKUP',
                  status: 'OPEN',
                  number: 'QA',
                  guest: 'test',
                  customer: null,
                  loader: () async => fixture,
                ),
              ],
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text(returnCopy[lang]![2]), findsOneWidget);
      await tester.tap(find.text(returnCopy[lang]![2]));
      await tester.pumpAndSettle();
      expect(find.text('return wizard'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  }
  testWidgets('direct costs and sign deducted once, warn at zero', (
    tester,
  ) async {
    final cost = TextEditingController(text: '20');
    await tester.pumpWidget(
      MaterialApp(
        localizationsDelegates: [AppLocalizationsDelegate('ko')],
        home: Scaffold(
          body: MarginPanel(
            charge: TextEditingController(text: '1200'),
            payout: TextEditingController(text: '900'),
            cost: cost,
            reason: TextEditingController(),
            admin: true,
            sign: true,
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.textContaining('฿180'), findsOneWidget);
    cost.text = '200';
    await tester.pump();
    expect(find.textContaining('0 이하'), findsOneWidget);
  });
}
