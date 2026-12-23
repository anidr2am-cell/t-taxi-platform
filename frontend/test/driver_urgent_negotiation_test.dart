import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:frontend/features/driver/models/driver_booking.dart';
import 'package:frontend/features/driver/models/driver_status.dart';
import 'package:frontend/features/driver/pages/driver_jobs_page.dart';
import 'package:frontend/features/driver/services/driver_api_service.dart';
import 'package:frontend/features/driver/services/driver_call_socket_bridge.dart';
import 'package:frontend/features/driver/services/driver_urgent_negotiation_controller.dart';

void main() {
  setUp(() {
    DriverUrgentNegotiationController.instance.clear();
  });

  tearDown(() {
    DriverUrgentNegotiationController.instance.clear();
  });

  testWidgets('urgent lock success opens ETA dialog automatically', (
    tester,
  ) async {
    _useTallViewport(tester);
    final api = FakeUrgentJobsApi(
      initialToken: 'tok',
      online: true,
      openCalls: [urgentOpenCall()],
    );
    await tester.pumpWidget(
      MaterialApp(
        supportedLocales: const [Locale("ko")],
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        home: Scaffold(body: DriverJobsPage(api: api)),
      ),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.widgetWithText(FilledButton, '수락'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));

    expect(api.lockCalls, 1);
    expect(find.byType(AlertDialog), findsOneWidget);
  });

  testWidgets('urgent lock with ISO Z lockExpiresAt renders ETA countdown', (
    tester,
  ) async {
    _useTallViewport(tester);
    final lockExpiresAt = DateTime.now()
        .toUtc()
        .add(const Duration(minutes: 3))
        .toIso8601String();
    final api = FakeUrgentJobsApi(
      initialToken: 'tok',
      online: true,
      lockExpiresAt: lockExpiresAt,
      openCalls: [urgentOpenCall(number: 'TX202607230099')],
    );
    await tester.pumpWidget(
      MaterialApp(
        supportedLocales: const [Locale("ko")],
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        home: Scaffold(body: DriverJobsPage(api: api)),
      ),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.widgetWithText(FilledButton, '수락'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));

    expect(find.byType(AlertDialog), findsOneWidget);
    expect(find.byType(TextFormField), findsOneWidget);
    expect(find.textContaining('남은 시간'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets(
    'urgent lock with mysql naive lockExpiresAt renders ETA countdown',
    (tester) async {
      _useTallViewport(tester);
      final lockExpiresAt = _mysqlNaiveMinutesFromNow(3);
      final api = FakeUrgentJobsApi(
        initialToken: 'tok',
        online: true,
        lockExpiresAt: lockExpiresAt,
        openCalls: [urgentOpenCall(number: 'TX202607230098')],
      );
      await tester.pumpWidget(
        MaterialApp(
          supportedLocales: const [Locale("ko")],
          localizationsDelegates: GlobalMaterialLocalizations.delegates,
          home: Scaffold(body: DriverJobsPage(api: api)),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.widgetWithText(FilledButton, '수락'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(find.byType(AlertDialog), findsOneWidget);
      expect(find.textContaining('남은 시간'), findsOneWidget);
      expect(find.textContaining('7:'), findsNothing);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'legacy mislabeled ISO Z lockExpiresAt does not crash ETA dialog',
    (tester) async {
      _useTallViewport(tester);
      final api = FakeUrgentJobsApi(
        initialToken: 'tok',
        online: true,
        lockExpiresAt: _mislabeledIsoZMinutesFromNow(3),
        openCalls: [urgentOpenCall(number: 'TX202607230097')],
      );
      await tester.pumpWidget(
        MaterialApp(
          supportedLocales: const [Locale("ko")],
          localizationsDelegates: GlobalMaterialLocalizations.delegates,
          home: Scaffold(body: DriverJobsPage(api: api)),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.widgetWithText(FilledButton, '수락'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(find.byType(AlertDialog), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'urgent ETA submit with mysql naive customerDecisionExpiresAt shows banner',
    (tester) async {
      _useTallViewport(tester);
      final api = FakeUrgentJobsApi(
        initialToken: 'tok',
        online: true,
        customerDecisionExpiresAt: _mysqlNaiveMinutesFromNow(2),
        openCalls: [urgentOpenCall(number: 'TX202607230096')],
      );
      await tester.pumpWidget(
        MaterialApp(
          supportedLocales: const [Locale("ko")],
          localizationsDelegates: GlobalMaterialLocalizations.delegates,
          locale: const Locale('ko'),
          home: Scaffold(body: DriverJobsPage(api: api)),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.widgetWithText(FilledButton, '수락'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      await tester.enterText(find.byType(TextFormField), '25');
      await tester.tap(find.widgetWithText(TextButton, '제출'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(find.textContaining('고객 확인 대기 중'), findsOneWidget);
      expect(find.textContaining('7:'), findsNothing);
    },
  );

  testWidgets(
    'legacy mislabeled customerDecisionExpiresAt does not crash banner',
    (tester) async {
      _useTallViewport(tester);
      final api = FakeUrgentJobsApi(
        initialToken: 'tok',
        online: true,
        customerDecisionExpiresAt: _mislabeledIsoZMinutesFromNow(2),
        openCalls: [urgentOpenCall(number: 'TX202607230095')],
      );
      await tester.pumpWidget(
        MaterialApp(
          supportedLocales: const [Locale("ko")],
          localizationsDelegates: GlobalMaterialLocalizations.delegates,
          locale: const Locale('ko'),
          home: Scaffold(body: DriverJobsPage(api: api)),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.widgetWithText(FilledButton, '수락'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      await tester.enterText(find.byType(TextFormField), '25');
      await tester.tap(find.widgetWithText(TextButton, '제출'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(find.textContaining('고객 확인 대기 중'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets('urgent lock 409 removes card and shows message', (tester) async {
    _useTallViewport(tester);
    final api = FakeUrgentJobsApi(
      initialToken: 'tok',
      online: true,
      lockError: const DriverApiException(
        'Already locked',
        statusCode: 409,
        errorCode: 'URGENT_ALREADY_LOCKED',
      ),
      openCalls: [urgentOpenCall(number: 'TX202607130100')],
    );
    await tester.pumpWidget(
      MaterialApp(
        supportedLocales: const [Locale("ko")],
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        home: Scaffold(body: DriverJobsPage(api: api)),
      ),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.widgetWithText(FilledButton, '수락'));
    await tester.pumpAndSettle();

    expect(api.lockCalls, 1);
    expect(find.textContaining('다른 기사가 이미 수락한 콜입니다'), findsOneWidget);
    expect(find.text('TX202607130100'), findsNothing);
  });

  testWidgets('urgent ETA 422 shows inline error inside dialog', (
    tester,
  ) async {
    _useTallViewport(tester);
    final api = FakeUrgentJobsApi(
      initialToken: 'tok',
      online: true,
      etaError: const DriverApiException(
        'ETA not fast enough',
        statusCode: 422,
        errorCode: 'URGENT_ETA_NOT_FAST_ENOUGH',
      ),
      openCalls: [urgentOpenCall(number: 'TX202607130101')],
    );
    await tester.pumpWidget(
      MaterialApp(
        supportedLocales: const [Locale("ko")],
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        home: Scaffold(body: DriverJobsPage(api: api)),
      ),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.widgetWithText(FilledButton, '수락'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));

    await tester.enterText(find.byType(TextFormField), '30');
    await tester.tap(find.widgetWithText(TextButton, '제출'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));

    expect(find.byType(AlertDialog), findsOneWidget);
    expect(find.textContaining('이전 거절보다 더 빠른 도착 예상 시간'), findsOneWidget);
  });

  testWidgets('urgent ETA lock timer expiry closes dialog and shows notice', (
    tester,
  ) async {
    _useTallViewport(tester);
    final api = FakeUrgentJobsApi.expiredLock(
      initialToken: 'tok',
      online: true,
      openCalls: [urgentOpenCall(number: 'TX202607130102')],
    );
    await tester.pumpWidget(
      MaterialApp(
        supportedLocales: const [Locale("ko")],
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        home: Scaffold(body: DriverJobsPage(api: api)),
      ),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.widgetWithText(FilledButton, '수락'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));

    expect(find.byType(AlertDialog), findsNothing);
    expect(find.textContaining('도착 예상 시간 입력 시간이 만료되었습니다'), findsOneWidget);
  });

  testWidgets('urgent confirmed socket shows confirmation banner', (
    tester,
  ) async {
    _useTallViewport(tester);
    final api = FakeUrgentJobsApi(
      initialToken: 'tok',
      online: true,
      openCalls: const [],
    );
    await tester.pumpWidget(
      MaterialApp(
        supportedLocales: const [Locale("ko")],
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        home: Scaffold(body: DriverJobsPage(api: api)),
      ),
    );
    await tester.pumpAndSettle();

    DriverCallSocketBridge.instance.dispatch('confirmed', {
      'bookingNumber': 'TX202607130103',
      'negotiationId': 100,
    });
    await tester.pump();

    expect(find.textContaining('고객이 수락했습니다. 예약이 배정되었습니다'), findsOneWidget);
  });
}

DriverOpenCall urgentOpenCall({String number = 'TX202607130099'}) {
  return DriverOpenCall(
    bookingNumber: number,
    status: 'OPEN',
    pickupDate: '2026-07-13',
    pickupTime: '10:30',
    origin: 'BKK Airport',
    destination: 'Pattaya Hotel',
    serviceTypeName: 'Airport pickup',
    vehicleTypeName: 'Van',
    amount: 2500,
    currency: 'THB',
    customerPaymentAmount: 2500,
    customerPaymentCurrency: 'THB',
    passengerCount: 2,
    isUrgentRequest: true,
    negotiationId: 100,
  );
}

void _useTallViewport(WidgetTester tester) {
  tester.view.physicalSize = const Size(800, 1400);
  tester.view.devicePixelRatio = 1.0;
  addTearDown(tester.view.resetPhysicalSize);
  addTearDown(tester.view.resetDevicePixelRatio);
}

String _mysqlNaiveMinutesFromNow(int minutes) {
  final bangkokWall = DateTime.now().toUtc().add(const Duration(hours: 7));
  final target = bangkokWall.add(Duration(minutes: minutes));
  return '${target.year.toString().padLeft(4, '0')}-'
      '${target.month.toString().padLeft(2, '0')}-'
      '${target.day.toString().padLeft(2, '0')} '
      '${target.hour.toString().padLeft(2, '0')}:'
      '${target.minute.toString().padLeft(2, '0')}:'
      '${target.second.toString().padLeft(2, '0')}.000';
}

String _mislabeledIsoZMinutesFromNow(int minutes) {
  final bangkokWall = DateTime.now().toUtc().add(const Duration(hours: 7));
  final target = bangkokWall.add(Duration(minutes: minutes));
  return '${target.year.toString().padLeft(4, '0')}-'
      '${target.month.toString().padLeft(2, '0')}-'
      '${target.day.toString().padLeft(2, '0')}T'
      '${target.hour.toString().padLeft(2, '0')}:'
      '${target.minute.toString().padLeft(2, '0')}:'
      '${target.second.toString().padLeft(2, '0')}.000Z';
}

class FakeUrgentJobsApi extends DriverApiService {
  FakeUrgentJobsApi({
    this.openCalls = const [],
    this.lockError,
    this.etaError,
    this.online = false,
    String? initialToken,
    this.lockExpiresAt = '2099-07-23 01:30:00.000',
    this.customerDecisionExpiresAt = '2099-07-23 01:32:00.000',
  }) : _token = initialToken;

  FakeUrgentJobsApi.expiredLock({
    required String? initialToken,
    required bool online,
    required List<DriverOpenCall> openCalls,
  }) : this(
         initialToken: initialToken,
         online: online,
         openCalls: openCalls,
         lockExpiresAt: '2000-01-01 00:00:00.000',
       );

  final List<DriverOpenCall> openCalls;
  final Object? lockError;
  final Object? etaError;
  final bool online;
  final String lockExpiresAt;
  final String customerDecisionExpiresAt;
  final String? _token;
  int lockCalls = 0;

  @override
  Future<String?> getSavedToken() async => _token;

  @override
  Future<DriverJobsToday> getTodayBookings() async =>
      const DriverJobsToday(date: '2026-07-01', items: []);

  @override
  Future<DriverOpenCalls> getOpenCalls() async =>
      DriverOpenCalls(items: openCalls);

  @override
  Future<DriverStatus> getStatus() async => DriverStatus(
    driverId: 7,
    active: true,
    online: online,
    status: online ? 'ONLINE' : 'OFFLINE',
    hasActiveJob: false,
  );

  @override
  Future<Map<String, dynamic>> lockUrgentCall(String bookingNumber) async {
    lockCalls += 1;
    if (lockError != null) throw lockError!;
    return {
      'bookingNumber': bookingNumber,
      'negotiationId': 100,
      'attemptNumber': 1,
      'status': 'LOCKED',
      'lockExpiresAt': lockExpiresAt,
    };
  }

  @override
  Future<Map<String, dynamic>> submitUrgentCallEta(
    String bookingNumber,
    int etaMinutes,
  ) async {
    if (etaError != null) throw etaError!;
    return {
      'bookingNumber': bookingNumber,
      'etaMinutes': etaMinutes,
      'status': 'AWAITING_CUSTOMER',
      'customerDecisionExpiresAt': customerDecisionExpiresAt,
    };
  }
}
