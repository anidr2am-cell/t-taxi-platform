import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tride_driver/core/firebase/driver_alert.dart';
import 'package:tride_driver/core/firebase/fcm_message_service.dart';
import 'package:tride_driver/features/bookings/presentation/booking_detail_screen.dart';
import 'package:tride_driver/features/dispatch/presentation/driver_home_shell.dart';
import 'fcm_message_service_test.dart' show FakeFcmMessageStreams;
import 'l10n_test_helpers.dart';
import 'test_fakes.dart';

const number = 'TX209912319988';
RemoteMessage notice(String type, {String booking = number}) => RemoteMessage(
  data: {
    'notificationType': type,
    'notificationId': type,
    'bookingNumber': booking,
  },
);
const gate = 'CUSTOMER_GATE_ARRIVED';
const call = 'DRIVER_CALL_AVAILABLE';

void main() {
  test('name sign arrival opens the assigned trip',(){
    final alert=DriverAlert.parse({'notificationType':'CUSTOMER_SIGN_ARRIVED','bookingNumber':'TX209901010001'});
    expect(alert?.isGate,true);
    expect(alert?.number,'TX209901010001');
  });
  late FakeFcmMessageStreams streams;
  late FcmMessageService service;
  late FakeBookingReader reader;
  int sounds = 0;
  setUp(() {
    streams = FakeFcmMessageStreams();
    service = FcmMessageService(messaging: streams);
    reader = FakeBookingReader()..listResult = bookingList(items: const []);
    sounds = 0;
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(
          const MethodChannel('com.trider.driver/alerts'),
          (method) async {
            expect(method.method, 'play');
            sounds++;
            return true;
          },
        );
  });
  tearDown(() async {
    service.dispose();
    await streams.close();
  });
  Future<void> start(WidgetTester t) async {
    await t.pumpWidget(
      localizedMaterialApp(
        home: DriverHomeShell(
          bookingRepository: reader,
          dispatchRepository: FakeDispatchReader(),
          localeController: await createTestLocaleController(),
          onUnauthorized: () async {},
          onLogout: () async {},
          fcmMessageService: service,
        ),
      ),
    );
    await t.pumpAndSettle();
  }

  testWidgets(
    'foreground call, duplicate and gate queue; only a tap opens the exact booking',
    (t) async {
      await start(t);
      for (final type in [call, call, gate]) {
        streams.foregroundController.add(notice(type));
      }
      await t.pumpAndSettle();
      expect(sounds, 2);
      expect(reader.detailCount, 0);
      await t.tap(find.text('신규콜 보기'));
      await t.pumpAndSettle();
      expect(find.text('운행 상세 보기'), findsOneWidget);
      await t.tap(find.text('운행 상세 보기'));
      await t.pumpAndSettle();
      expect(reader.requestedBookingNumber, number);
      expect(reader.detailCount, 1);
      expect(find.byType(BookingDetailScreen), findsOneWidget);
    },
  );
  for (final cold in [true, false]) {
    testWidgets('gate tap cold=$cold resolves booking without a second sound', (
      t,
    ) async {
      if (cold) streams.initialMessage = notice(gate);
      await start(t);
      if (!cold) streams.openedAppController.add(notice(gate));
      await t.pumpAndSettle();
      expect(reader.requestedBookingNumber, number);
      expect(sounds, 0);
    });
  }
  testWidgets(
    'invalid booking falls back to trips without requesting arbitrary path',
    (t) async {
      await start(t);
      streams.openedAppController.add(notice(gate, booking: '../other'));
      await t.pumpAndSettle();
      expect(
        t.widget<NavigationBar>(find.byType(NavigationBar)).selectedIndex,
        1,
      );
      expect(reader.detailCount, 0);
    },
  );
  testWidgets(
    'urgent call expires without navigation and detach leaves no banner',
    (t) async {
      await start(t);
      streams.foregroundController.add(notice('DRIVER_URGENT_CALL_NEW'));
      await t.pumpAndSettle();
      expect(find.byType(DriverAlertCard), findsOneWidget);
      await t.pump(const Duration(seconds: 13));
      await t.pumpAndSettle();
      expect(find.byType(DriverAlertCard), findsNothing);
      streams.foregroundController.add(notice(gate));
      await t.pumpAndSettle();
      await t.pumpWidget(const SizedBox());
      await t.pumpAndSettle();
      expect(reader.detailCount, 0);
    },
  );
}
