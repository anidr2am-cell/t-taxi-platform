import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:frontend/features/booking/models/contact_channel.dart';
import 'package:frontend/features/booking/services/booking_contact_connection_service.dart';
import 'package:frontend/features/booking/widgets/guest_booking_lookup_inquiry_banner.dart';
import 'package:frontend/features/booking/utils/booking_status_display.dart';
import 'package:frontend/features/platform_settings/services/platform_settings_api_service.dart';
import 'package:frontend/l10n/app_localizations.dart';

class Settings extends PlatformSettingsApiService {
  @override
  Future<Map<String, dynamic>> getGuestLookupInquiry() async => {
    'enabled': true,
    'channels': [
      {
        'code': 'KAKAO',
        'displayName': 'KakaoTalk',
        'addUrl': 'https://open.kakao.com/o/example',
      },
      {
        'code': 'LINE',
        'displayName': 'LINE',
        'addUrl': 'https://lin.ee/example',
      },
    ],
  };
}

class Reader extends BookingContactConnectionService {
  Reader(this.status, this.contact, this.code);
  final String status, contact, code;
  @override
  Future<ContactConnectionState> getConnection({
    required String bookingNumber,
    required String guestAccessToken,
  }) async => ContactConnectionState(
    bookingNumber: bookingNumber,
    bookingStatus: status,
    contactStatus: contact,
    contactChannel: code,
  );
}

void main() {
  for (final lang in ['ko', 'en', 'ja', 'zh', 'zh-TW', 'th', 'ru']) {
    testWidgets('lookup messenger $lang', (tester) async {
      tester.view.physicalSize = const Size(360, 850);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final calls = <String>[];
      var deny = false;
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
        SystemChannels.platform,
        (call) async {
          if (call.method == 'Clipboard.setData') {
            if (deny) throw PlatformException(code: 'denied');
            calls.add(call.arguments['text'] as String);
          }
          return null;
        },
      );
      final locale = AppLocalizations.flutterLocale(lang);
      Future<void> show(String status, String contact, String code) async {
        await tester.pumpWidget(
          MaterialApp(
            locale: locale,
            supportedLocales: [locale],
            localizationsDelegates: [
              AppLocalizationsDelegate(lang),
              GlobalMaterialLocalizations.delegate,
              GlobalWidgetsLocalizations.delegate,
              GlobalCupertinoLocalizations.delegate,
            ],
            home: Scaffold(
              body: SingleChildScrollView(
                child: GuestBookingLookupInquiryBanner(
                  key: UniqueKey(),
                  api: Settings(),
                  guestToken: 'demo',
                  number: 'TXDEMO',
                  status: status,
                  service: Reader(status, contact, code),
                  launchUrlOverride: (u) async {
                    calls.add(u.host);
                    return true;
                  },
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
      }

      final action = find.byKey(const Key('lookup_copy_open'));
      for (final code in ['KAKAO', 'LINE']) {
        await show(
          code == 'LINE' ? 'DRIVER_ASSIGNED' : 'OPEN',
          'PENDING',
          code,
        );
        final strings = tester.element(action).l10n;
        expect(
          find.descendant(
            of: action,
            matching: find.textContaining(
              code == 'LINE' ? 'LINE' : 'KakaoTalk',
            ),
          ),
          findsOneWidget,
        );
        expect(
          BookingStatusDisplay.label(strings, 'OPEN'),
          strings.t('ux_wait_confirmation'),
        );
        await tester.tap(action);
        await tester.pumpAndSettle();
        expect(calls, [
          'T-Rider TXDEMO',
          code == 'LINE' ? 'lin.ee' : 'open.kakao.com',
        ]);
        calls.clear();
      }
      deny = true;
      await show('OPEN', 'PENDING', 'LINE');
      await tester.tap(action);
      await tester.pumpAndSettle();
      expect(calls, isEmpty);
      expect(find.byType(SelectableText), findsOneWidget);
      for (final state in ['VERIFIED', 'CONFIRM_REQUESTED']) {
        await show('DRIVER_ASSIGNED', state, 'KAKAO');
        expect(action, findsNothing);
        final key = state == 'VERIFIED'
            ? 'ux_contact_verified'
            : 'contact_connect_waiting';
        final text = tester
            .element(find.byType(GuestBookingLookupInquiryBanner))
            .l10n
            .t(key);
        expect(text, isNot(key));
        expect(find.text(text), findsOneWidget);
      }
      for (final status in [
        'CANCELLED',
        'COMPLETED',
        'NO_SHOW',
        'SETTLEMENT_PENDING',
      ]) {
        await show(status, 'PENDING', 'LINE');
        expect(
          find.byKey(const Key('guest_lookup_inquiry_banner')),
          findsNothing,
        );
      }
    });
  }
}
