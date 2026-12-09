import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:frontend/features/booking/models/booking_wizard_state.dart';
import 'package:frontend/features/booking/models/contact_channel.dart';
import 'package:frontend/features/booking/models/location_option.dart';
import 'package:frontend/features/booking/utils/fare_inquiry_handoff.dart';
import 'package:frontend/features/booking/widgets/fare_inquiry_card.dart';

const trip = BookingWizardState(
  origin: LocationOption(
    id: 'BKK',
    displayName: 'BKK — Suvarnabhumi Airport',
    kind: LocationKind.airport,
  ),
  destination: LocationOption(
    id: 'hotel',
    displayName: 'SN Plus Hotel Pattaya',
    kind: LocationKind.place,
  ),
  pickupDate: '2026-12-16',
  pickupTime: '03:05',
  adults: 2,
  luggage24: 2,
  customerName: 'PRIVATE_NAME',
  customerEmail: 'private@example.com',
  customerPhone: 'PRIVATE_PHONE',
  additionalRequests: 'PRIVATE_REQUEST',
  messengerId: 'PRIVATE_MESSENGER',
  nameSignText: 'PRIVATE_SIGN',
);

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  test(
    'trip whitelist includes selected schedule/counts but excludes identity and notes',
    () {
      final details = fareInquiryTripDetails(trip);
      expect(
        details,
        contains('BKK — Suvarnabhumi Airport → SN Plus Hotel Pattaya'),
      );
      expect(details, contains('2026-12-16 03:05 (UTC+7)'));
      expect(details, contains('adults 2'));
      expect(details, contains('24-inch 2'));
      expect(details, isNot(contains('PRIVATE')));
      expect(details, isNot(contains('private@example.com')));
      expect(
        fareInquiryTripDetails(const BookingWizardState()),
        isNot(contains('00:00')),
      );
      expect(trip.pickupDate, '2026-12-16');
      expect(trip.pricing, isNull);
    },
  );
  test('handoff has customer copy for all supported languages', () {
    for (final language in ['en', 'ko', 'ja', 'zh', 'zh-TW', 'th', 'ru']) {
      for (final key in [
        'title',
        'body',
        'copy',
        'copied',
        'copyFailed',
        'ask',
      ]) {
        expect(fareInquiryText(language, key), isNotEmpty);
      }
    }
  });
  testWidgets(
    'clipboard failure keeps selectable trip text and never opens a channel',
    (tester) async {
      var opens = 0;
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
        SystemChannels.platform,
        (call) async {
          if (call.method == 'Clipboard.setData') {
            throw PlatformException(code: 'denied');
          }
          return null;
        },
      );
      addTearDown(
        () => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
          SystemChannels.platform,
          null,
        ),
      );
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SingleChildScrollView(
              child: FareInquiryCard(
                trip: trip,
                loadChannels: () async => const [],
                openChannel: (_) async {
                  opens++;
                  return true;
                },
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      final copy = find.byKey(const Key('fare-inquiry-copy'));
      await tester.ensureVisible(copy);
      await tester.tap(copy);
      await tester.pumpAndSettle();
      expect(
        find.text('Could not copy. You can select the trip details above.'),
        findsOneWidget,
      );
      expect(
        find.byKey(const Key('fare-inquiry-trip-details')),
        findsOneWidget,
      );
      expect(opens, 0);
      expect(tester.takeException(), isNull);
    },
  );
  testWidgets(
    '390px card copies only on request and opens bare official channel only on tap',
    (tester) async {
      tester.view.physicalSize = const Size(390, 844);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      String? copied;
      final opened = <Uri>[];
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
        SystemChannels.platform,
        (call) async {
          if (call.method == 'Clipboard.setData') {
            copied = (call.arguments as Map)['text'] as String;
          }
          return null;
        },
      );
      addTearDown(
        () => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
          SystemChannels.platform,
          null,
        ),
      );
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SingleChildScrollView(
              child: FareInquiryCard(
                trip: trip,
                loadChannels: () async => const [
                  ContactChannel(
                    code: 'WHATSAPP',
                    displayName: 'WhatsApp',
                    phoneNumber: '+66 81 569 3445',
                  ),
                  ContactChannel(
                    code: 'LINE',
                    displayName: 'LINE',
                    addUrl: 'https://lin.ee/55A9phq',
                  ),
                  ContactChannel(
                    code: 'KAKAO',
                    displayName: 'KakaoTalk',
                    addUrl: 'https://open.kakao.com/o/suG4krMi',
                  ),
                ],
                openChannel: (uri) async {
                  opened.add(uri);
                  return true;
                },
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(find.text('Confirm your fare with our team'), findsOneWidget);
      expect(
        find.textContaining('not in our automatic fare table'),
        findsNothing,
      );
      expect(find.textContaining('THB'), findsNothing);
      expect(copied, isNull);
      expect(opened, isEmpty);
      final copy = find.byKey(const Key('fare-inquiry-copy'));
      await tester.ensureVisible(copy);
      await tester.tap(copy);
      await tester.pumpAndSettle();
      expect(copied, fareInquiryTripDetails(trip));
      expect(opened, isEmpty);
      final ask = find.text('Ask on WhatsApp');
      await tester.ensureVisible(ask);
      await tester.tap(ask);
      await tester.pumpAndSettle();
      expect(opened.single.toString(), 'https://wa.me/66815693445');
      expect(opened.single.queryParameters, isEmpty);
      expect(find.text('Contact support · LINE'), findsOneWidget);
      expect(find.text('Contact support · KakaoTalk'), findsOneWidget);
      expect(trip.customerName, 'PRIVATE_NAME');
      expect(trip.pricing, isNull);
      expect(tester.takeException(), isNull);
    },
  );
}
