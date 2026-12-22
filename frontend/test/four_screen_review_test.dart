import 'dart:io';
import 'package:frontend/features/booking/widgets/booking_review_form.dart';
import 'package:frontend/features/booking/utils/booking_status_display.dart';
import 'dart:ui' as ui;
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:frontend/features/auth/widgets/booking_social_login_section.dart';
import 'package:frontend/features/booking/controllers/booking_wizard_controller.dart';
import 'package:frontend/features/booking/models/booking_contact_connect_args.dart';
import 'package:frontend/features/booking/models/booking_create_result.dart';
import 'package:frontend/features/booking/models/contact_channel.dart';
import 'package:frontend/features/booking/models/service_type_option.dart';
import 'package:frontend/features/booking/pages/booking_contact_connect_page.dart';
import 'package:frontend/features/booking/pages/booking_wizard_page.dart';
import 'package:frontend/features/booking/services/booking_contact_connection_service.dart';
import 'package:frontend/l10n/app_localizations.dart';
import 'package:frontend/providers/booking_provider.dart';
import 'package:frontend/theme/app_theme.dart';
import 'package:provider/provider.dart';
import 'support/booking_complete_test_helpers.dart';
import 'support/booking_location_test_data.dart';

const output = String.fromEnvironment('REVIEW_DIR');
const number = 'TX202612270000';

class _Channels extends BookingContactConnectionService {
  _Channels(
    this.code, {
    this.status,
    this.started = false,
    this.contact = 'PENDING',
  }) : super(baseUrl: 'https://test.invalid');
  final String code;
  final String? status;
  final bool started;
  final String contact;
  @override
  Future<List<ContactChannel>> getPublicChannels() async => [
    ContactChannel(code: code, displayName: code == 'KAKAO' ? '카카오톡' : 'LINE'),
  ];
  @override
  Future<ContactConnectionState> getConnection({
    required String bookingNumber,
    required String guestAccessToken,
  }) async => ContactConnectionState(
    bookingNumber: number,
    contactStatus: contact,
    bookingStatus: status,
    connectionChannel: started ? code : null,
    contactChannel: code,
    contactChannelManaged: true,
  );
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUpAll(() async {
    if (output.isEmpty) return;
    for (final name in ['NotoSans', 'NotoSansThai', 'NotoSansSymbols']) {
      final loader = FontLoader(name)
        ..addFont(rootBundle.load('assets/fonts/$name.ttf'));

      await loader.load();
    }
    for (final pair in {
      'MaterialIcons': 'build/unit_test_assets/fonts/MaterialIcons-Regular.otf',
      'sans-serif': 'C:/Windows/Fonts/malgun.ttf',
      'ReviewCN': 'C:/Windows/Fonts/msyh.ttc',
      'ReviewJP': 'C:/Windows/Fonts/msgothic.ttc',
    }.entries) {
      final loader = FontLoader(pair.key)
        ..addFont(
          File(pair.value).readAsBytes().then((b) => ByteData.sublistView(b)),
        );
      await loader.load();
    }
  });
  for (final lang in ['ko', 'en', 'ja', 'zh', 'zh-TW', 'th', 'ru']) {
    testWidgets('Pickup and pending contact $lang', (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(390, 844);
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      final auth = await prepareSignedOutAuthController();
      final locale = AppLocalizations.flutterLocale(lang);
      final l = AppLocalizations(lang);
      final channel = lang == 'ko' ? 'KAKAO' : 'LINE';
      final origin = testBookingLocation(
        name: lang == 'ko' ? '수완나품 공항' : 'BKK',
      );
      final hotel = testBookingLocation(
        name: lang == 'ko' ? '힐튼 파타야' : 'Hilton Pattaya',
      );
      Future<void> show(Widget page, String screen) async {
        final key = GlobalKey();
        await tester.pumpWidget(
          RepaintBoundary(
            key: key,
            child: ChangeNotifierProvider(
              create: (_) => LocaleState()..setLanguage(lang),
              child: MaterialApp(
                debugShowCheckedModeBanner: false,
                theme: AppTheme.lightTheme.copyWith(
                  elevatedButtonTheme: ElevatedButtonThemeData(
                    style: AppTheme.lightTheme.elevatedButtonTheme.style
                        ?.copyWith(
                          textStyle: WidgetStatePropertyAll(
                            AppTheme.lightTheme.textTheme.titleMedium,
                          ),
                        ),
                  ),
                ),
                locale: locale,
                supportedLocales: [locale],
                localizationsDelegates: [
                  AppLocalizationsDelegate(lang),
                  GlobalMaterialLocalizations.delegate,
                  GlobalWidgetsLocalizations.delegate,
                  GlobalCupertinoLocalizations.delegate,
                ],
                builder: (context, child) => AuthScope(controller: auth, child: child!),
                home: page,
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
        if (output.isNotEmpty) {
          await tester.runAsync(
            () => Future<void>.delayed(const Duration(milliseconds: 200)),
          );
          await tester.pumpAndSettle();
        }
        for (final width in [360.0, 430.0, 390.0]) {
          tester.view.physicalSize = Size(width, 844);
          await tester.pumpAndSettle();
          expect(tester.takeException(), isNull);
        }
        if (output.isNotEmpty)
          await tester.runAsync(() async {
            final image =
                await (key.currentContext!.findRenderObject()!
                        as RenderRepaintBoundary)
                    .toImage(pixelRatio: 1);
            final bytes = await image.toByteData(
              format: ui.ImageByteFormat.png,
            );
            await File(
              '$output/$lang-$screen.png',
            ).writeAsBytes(bytes!.buffer.asUint8List());
            image.dispose();
          });
      }

      final c = BookingWizardController(now: () => DateTime(2026, 12, 20));
      await c.initialize(initialServiceType: BookingServiceType.airportPickup);
      await c.setOrigin(origin);
      await c.setDestination(hotel);
      await c.updateCustomerInfo(
        flightNumber: 'KE651',
        flightDate: '2026-12-27',
      );
      await c.goToStep(1);
      await show(BookingWizardPage(controller: c), 'date');
      expect(find.text(l.t('ux_arrival_question')), findsOneWidget);
      expect(find.byKey(const Key('summary_edit_route')), findsOneWidget);
      await show(
        BookingContactConnectPage(
          bookingNumber: number,
          service: _Channels(channel),
          args: BookingContactConnectArgs(
            preferredChannel: channel,
            origin: origin,
            destination: hotel,
            serviceLabel: 'Pickup',
            scheduledPickupAt: '2026-12-28T01:20:00+07:00',
            selectedVehicle: 'SEDAN',
            result: const BookingCreateResult(
              bookingNumber: number,
              status: 'OPEN',
              paymentMethod: 'PAY_DRIVER',
              paymentStatus: 'UNPAID',
              totalAmount: 1000,
              currency: 'THB',
              boardingQrToken: '',
              guestAccessToken: 'fixture',
              trustMessage: '',
            ),
          ),
        ),
        'received',
      );
      expect(find.text(l.t('ux_wait_confirmation')), findsOneWidget);
      expect(find.text(number), findsOneWidget);
      expect(find.text(l.t('ux_send_number')), findsOneWidget);
      await BookingReviewApi().persistGuestToken(number, 'fixture');
      for (final type in ['KAKAO', 'LINE']) {
        for (final state in ['CONFIRM_REQUESTED', 'VERIFIED']) {
          await show(
            BookingContactConnectRouteLoader(
              uri: Uri.parse('/booking/contact-connect?bookingNumber=$number'),
              service: _Channels(
                type,
                status: 'DRIVER_ASSIGNED',
                contact: state,
                started: true,
              ),
            ),
            '$type-$state',
          );
          expect(find.text(l.t('ux_send_number')), findsNothing);
          expect(find.text(l.t('ux_wait_confirmation')), findsNothing);
          expect(find.byKey(const Key('booking_handoff_kakao')), findsNothing);
          expect(find.byKey(const Key('booking_handoff_line')), findsNothing);
          expect(
            find.text(BookingStatusDisplay.label(l, 'DRIVER_ASSIGNED')),
            findsWidgets,
          );
        }
        for (final status in [
          'OPEN',
          'DRIVER_ASSIGNED',
          'COMPLETED',
          'CANCELLED',
          'NO_SHOW',
        ]) {
          await show(
            BookingContactConnectRouteLoader(
              uri: Uri.parse("/booking/contact-connect?bookingNumber=$number"),
              service: _Channels(type, status: status),
            ),
            '$type-$status',
          );
          expect(
            find.text(
              status == 'OPEN'
                  ? l.t('ux_wait_confirmation')
                  : BookingStatusDisplay.label(l, status),
            ),
            findsOneWidget,
          );
          expect(
            find.text(l.t('ux_send_number')),
            status == 'OPEN' ? findsOneWidget : findsNothing,
          );
          final cta = l
              .t('ux_copy_open')
              .replaceAll('{channel}', type == 'KAKAO' ? '카카오톡' : 'LINE');
          expect(
            find.text(cta),
            const {'OPEN', 'DRIVER_ASSIGNED'}.contains(status)
                ? findsOneWidget
                : findsNothing,
          );
        }
        await show(
          BookingContactConnectPage(
            bookingNumber: number,
            service: _Channels(type, status: 'OPEN', started: true),
          ),
          '$type-started',
        );
        expect(
          find.byKey(const Key('contact_connect_cta_bar')),
          findsOneWidget,
        );
      }
    });
  }
}
