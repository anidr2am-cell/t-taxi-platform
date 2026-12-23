import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:frontend/features/driver/driver_ux.dart';
import 'package:frontend/features/driver/models/driver_booking.dart';
import 'package:frontend/features/driver/models/driver_status.dart';
import 'package:frontend/features/driver/pages/driver_booking_detail_page.dart';
import 'package:frontend/features/driver/pages/driver_account_page.dart';
import 'package:frontend/features/driver/pages/driver_today_page.dart';
import 'package:frontend/features/driver_settlement/pages/driver_settlement_list_page.dart';
import 'package:frontend/features/driver_settlement/services/driver_settlement_api_service.dart';
import 'package:frontend/features/driver/pages/driver_jobs_page.dart';
import 'package:frontend/features/driver/pages/driver_login_page.dart';
import 'package:frontend/features/driver/pages/driver_qr_scan_page.dart';
import 'package:frontend/features/driver/pages/driver_shell_page.dart';
import 'package:frontend/features/driver_location/services/driver_location_api_service.dart';
import 'package:frontend/features/driver/services/driver_api_service.dart';
import 'package:frontend/features/driver/services/driver_urgent_negotiation_controller.dart';
import 'package:frontend/features/driver/widgets/driver_status_control.dart';

void main() {
  setUp(() {
    DriverUrgentNegotiationController.instance.clear();
  });

  tearDown(() {
    DriverUrgentNegotiationController.instance.clear();
  });

  group('driverIsAuthError', () {
    test('detects driver, settlement, and location 401 errors', () {
      expect(
        driverIsAuthError(
          const DriverApiException('Unauthorized', statusCode: 401),
        ),
        isTrue,
      );
      expect(
        driverIsAuthError(
          const DriverSettlementApiException('Unauthorized', statusCode: 401),
        ),
        isTrue,
      );
      expect(
        driverIsAuthError(
          const DriverLocationApiException('Unauthorized', statusCode: 401),
        ),
        isTrue,
      );
      expect(
        driverIsAuthError(
          const DriverSettlementApiException('Server error', statusCode: 500),
        ),
        isFalse,
      );
    });
  });

  group('DriverUx grouping', () {
    test('active jobs include assigned, arrived, and picked up', () {
      expect(DriverUx.groupForStatus('DRIVER_ASSIGNED'), DriverJobGroup.active);
      expect(DriverUx.groupForStatus('DRIVER_ARRIVED'), DriverJobGroup.active);
      expect(DriverUx.groupForStatus('PICKED_UP'), DriverJobGroup.active);
    });

    test('completed group includes terminal statuses', () {
      expect(DriverUx.groupForStatus('COMPLETED'), DriverJobGroup.completed);
      expect(DriverUx.groupForStatus('CANCELLED'), DriverJobGroup.completed);
      expect(DriverUx.groupForStatus('NO_SHOW'), DriverJobGroup.completed);
    });

    test('groupBookings sorts active before upcoming and completed', () {
      final items = [
        _booking(status: 'COMPLETED', time: '18:00'),
        _booking(
          status: 'DRIVER_ASSIGNED',
          time: '10:00',
          number: 'TX202607010002',
        ),
        _booking(status: 'CONFIRMED', time: '12:00', number: 'TX202607010003'),
        _booking(status: 'PICKED_UP', time: '09:00', number: 'TX202607010004'),
      ];
      final grouped = DriverUx.groupBookings(items);
      expect(grouped[DriverJobGroup.active]!.length, 2);
      expect(grouped[DriverJobGroup.active]!.first.status, 'PICKED_UP');
      expect(grouped[DriverJobGroup.upcoming]!.length, 1);
      expect(grouped[DriverJobGroup.completed]!.length, 1);
    });

    test('canContactCustomer requires active booking status', () {
      expect(DriverUx.canContactCustomer('DRIVER_ASSIGNED'), true);
      expect(DriverUx.canContactCustomer('PICKED_UP'), true);
      expect(DriverUx.canContactCustomer('COMPLETED'), false);
      expect(DriverUx.canContactCustomer('CONFIRMED'), false);
    });
    test('selectCurrentTrip prefers picked up over assigned', () {
      final items = [
        _booking(status: 'DRIVER_ASSIGNED', time: '08:00'),
        _booking(status: 'PICKED_UP', time: '09:00', number: 'TX202607010004'),
      ];
      final current = DriverUx.selectCurrentTrip(items);
      expect(current?.status, 'PICKED_UP');
    });

    test('selectCurrentTrip uses nearest upcoming when no active trip', () {
      final items = [
        _booking(status: 'CONFIRMED', time: '12:00', number: 'TX202607010003'),
        _booking(status: 'PENDING', time: '10:00', number: 'TX202607010002'),
      ];
      final current = DriverUx.selectCurrentTrip(items);
      expect(current?.bookingNumber, 'TX202607010002');
    });

    test('remainingTodayTrips excludes current trip', () {
      final current = _booking(status: 'PICKED_UP', number: 'TX202607010004');
      final items = [
        current,
        _booking(status: 'DRIVER_ASSIGNED', number: 'TX202607010002'),
        _booking(status: 'COMPLETED', number: 'TX202607010001'),
      ];
      final remaining = DriverUx.remainingTodayTrips(items, current: current);
      expect(remaining.length, 1);
      expect(remaining.first.bookingNumber, 'TX202607010002');
    });

    test('selectCurrentTrip prefers settlement pending over assigned', () {
      final items = [
        _booking(status: 'DRIVER_ASSIGNED', number: 'TX202607010002'),
        _booking(status: 'SETTLEMENT_PENDING', number: 'TX202607010099'),
      ];
      final current = DriverUx.selectCurrentTrip(items);
      expect(current?.status, 'SETTLEMENT_PENDING');
    });

    test(
      'selectCurrentTrip prefers action-required settlement over picked up',
      () {
        final items = [
          _booking(status: 'PICKED_UP', number: 'TX202607010004'),
          _booking(status: 'SETTLEMENT_PENDING', number: 'TX202607010099'),
        ];
        final current = DriverUx.selectCurrentTrip(
          items,
          settlementsByBooking: {
            'TX202607010099': {'commissionStatus': 'PENDING'},
          },
        );
        expect(current?.status, 'SETTLEMENT_PENDING');
      },
    );

    test('selectCurrentTrip prefers picked up over waiting settlement', () {
      final items = [
        _booking(status: 'PICKED_UP', number: 'TX202607010004'),
        _booking(status: 'SETTLEMENT_PENDING', number: 'TX202607010099'),
      ];
      final current = DriverUx.selectCurrentTrip(
        items,
        settlementsByBooking: {
          'TX202607010099': {'commissionStatus': 'RECEIPT_SUBMITTED'},
        },
      );
      expect(current?.status, 'PICKED_UP');
    });

    test('todayPrimaryCtaKey uses settlement-specific labels', () {
      final booking = _booking(status: 'SETTLEMENT_PENDING');
      expect(
        DriverUx.todayPrimaryCtaKey(
          booking,
          settlement: {'commissionStatus': 'PENDING'},
        ),
        'driver_today_cta_settlement_submit',
      );
      expect(
        DriverUx.todayPrimaryCtaKey(
          booking,
          settlement: {'commissionStatus': 'RECEIPT_SUBMITTED'},
        ),
        'driver_today_cta_settlement_waiting',
      );
      expect(
        DriverUx.todayPrimaryCtaKey(booking),
        'driver_today_cta_settlement',
      );
    });
  });

  testWidgets('login success routes to Today shell', (tester) async {
    await tester.pumpWidget(
      MaterialApp(home: _driverTestLogin(api: _FakeLoginApi())),
    );
    await tester.pumpAndSettle();

    await tester.enterText(find.byType(TextField).first, 'driver@test.com');
    await tester.enterText(find.byType(TextField).last, 'secret');
    await tester.tap(find.text('เข้าสู่ระบบ'));
    await tester.pump();
    await tester.pumpAndSettle();

    expect(find.byType(NavigationBar), findsOneWidget);
    expect(find.textContaining('ไม่มีงานที่กำหนดไว้'), findsOneWidget);

    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(find.byType(NavigationBar), findsOneWidget);
  });

  testWidgets('saved token opens Today shell on login page load', (
    tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        home: _driverTestLogin(api: _FakeLoginApi(initialToken: 'tok')),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.byType(NavigationBar), findsOneWidget);
    expect(find.text('เข้าสู่ระบบคนขับ'), findsNothing);
  });

  testWidgets('expired token on jobs redirects to login', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        home: _driverTestShell(
          api: _FakeJobsApi(
            initialToken: 'tok',
            error: const DriverApiException('Please log in', statusCode: 401),
          ),
        ),
      ),
    );
    await tester.pump();
    await tester.pumpAndSettle();

    expect(find.text('เข้าสู่ระบบคนขับ'), findsOneWidget);
  });

  testWidgets('today page shows remaining trips excluding current card', (
    tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        home: DriverTodayPage(
          api: _FakeJobsApi(
            jobs: DriverJobsToday(
              date: '2026-07-01',
              items: [
                _booking(
                  status: 'PICKED_UP',
                  time: '09:00',
                  number: 'TX202607010004',
                ),
                _booking(
                  status: 'DRIVER_ASSIGNED',
                  time: '10:00',
                  number: 'TX202607010002',
                ),
                _booking(
                  status: 'PENDING',
                  time: '12:00',
                  number: 'TX202607010003',
                ),
              ],
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('ดำเนินงานต่อ'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.textContaining('งานที่เหลือวันนี้'),
      120,
      scrollable: find.byType(Scrollable),
    );
    expect(find.textContaining('งานที่เหลือวันนี้'), findsOneWidget);
    expect(find.text('Kim'), findsWidgets);
  });

  testWidgets('settlement pending CTA opens settlement detail only', (
    tester,
  ) async {
    _useTallViewport(tester);
    final api = _FakeJobsApi(
      jobs: DriverJobsToday(
        date: '2026-07-01',
        items: [
          _booking(status: 'SETTLEMENT_PENDING', number: 'TX202607010099'),
        ],
      ),
    );
    await tester.pumpWidget(
      MaterialApp(
        home: DriverTodayPage(
          api: api,
          settlementApi: _FakeSettlementApi(
            settlements: {
              'TX202607010099': {'commissionStatus': 'PENDING'},
            },
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('ชำระเงินและส่งหลักฐาน'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.text('ชำระเงินและส่งหลักฐาน'),
      120,
      scrollable: find.byType(Scrollable),
    );
    await tester.tap(find.text('ชำระเงินและส่งหลักฐาน'));
    await tester.pumpAndSettle();

    expect(api.startRouteCalls, 0);
    expect(find.byType(DriverSettlementDetailPage), findsOneWidget);
    expect(find.byType(DriverBookingDetailPage), findsNothing);
  });

  testWidgets('account page hides terms and privacy placeholder menus', (
    tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        home: DriverAccountPage(
          api: _FakeJobsApi(initialToken: 'tok'),
          settlementApi: _FakeSettlementApi(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.textContaining('ข้อกำหนดการใช้งาน'), findsNothing);
    expect(find.textContaining('นโยบายความเป็นส่วนตัว'), findsNothing);
  });

  testWidgets('today page fetches phone only for current trip', (tester) async {
    _useTallViewport(tester);
    final api = _TrackingDetailApi(
      jobs: DriverJobsToday(
        date: '2026-07-01',
        items: [
          _booking(
            status: 'DRIVER_ASSIGNED',
            number: 'TX202607010001',
            phone: null,
          ),
          _booking(status: 'CONFIRMED', number: 'TX202607010003', phone: null),
        ],
      ),
    );
    await tester.pumpWidget(MaterialApp(home: DriverTodayPage(api: api)));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 100));
    await tester.pumpAndSettle();

    expect(api.detailCalls, 1);
    expect(api.detailCallsFor, 'TX202607010001');
  });

  testWidgets('driver shell has four bottom navigation tabs', (tester) async {
    final api = _FakeJobsApi(
      initialToken: 'tok',
      jobs: const DriverJobsToday(date: '2026-07-01', items: []),
    );
    await tester.pumpWidget(MaterialApp(home: _driverTestShell(api: api)));
    await tester.pumpAndSettle();

    expect(find.textContaining('งานของฉัน'), findsWidgets);
    expect(find.textContaining('งาน'), findsWidgets);
    expect(find.textContaining('รายได้'), findsOneWidget);
    expect(find.textContaining('บัญชี'), findsOneWidget);
    expect(find.textContaining('ประวัติการเดินทาง'), findsNothing);
  });

  testWidgets('today page shows current trip CTA without status mutation', (
    tester,
  ) async {
    _useTallViewport(tester);
    final api = _FakeJobsApi(
      jobs: DriverJobsToday(
        date: '2026-07-01',
        items: [
          _booking(status: 'DRIVER_ASSIGNED', actions: ['START_ON_ROUTE']),
        ],
      ),
    );
    await tester.pumpWidget(MaterialApp(home: DriverTodayPage(api: api)));
    await tester.pumpAndSettle();

    expect(find.text('픽업 장소로 เริ่มเดินทางไปยังจุดรับ'), findsNothing);
    expect(find.text('ดำเนินงานต่อ'), findsOneWidget);

    await tester.scrollUntilVisible(
      find.text('ดำเนินงานต่อ'),
      120,
      scrollable: find.byType(Scrollable),
    );
    await tester.tap(find.text('ดำเนินงานต่อ'));
    await tester.pumpAndSettle();

    expect(api.startRouteCalls, 0);
    expect(find.byType(DriverBookingDetailPage), findsOneWidget);
  });

  testWidgets('active job session card opens existing booking detail', (
    tester,
  ) async {
    _useTallViewport(tester);
    final api = _FakeJobsApi(
      initialToken: 'tok',
      hasActiveJob: true,
      jobs: DriverJobsToday(
        date: '2026-07-01',
        items: [_booking(status: 'DRIVER_ASSIGNED', number: 'TX202607010099')],
      ),
    );

    await tester.pumpWidget(MaterialApp(home: _driverTestShell(api: api)));
    await tester.pumpAndSettle();

    await tester.scrollUntilVisible(
      find.text('ดำเนินงานต่อ'),
      120,
      scrollable: find.byType(Scrollable).last,
    );
    await tester.tap(find.text('ดำเนินงานต่อ'));
    await tester.pumpAndSettle();

    expect(find.byType(DriverBookingDetailPage), findsOneWidget);
    expect(find.text('TX202607010099'), findsWidgets);
  });

  testWidgets('driver shell does not expose QR scan menu', (tester) async {
    final api = _FakeJobsApi(
      initialToken: 'tok',
      hasActiveJob: true,
      jobs: DriverJobsToday(
        date: '2026-07-01',
        items: [_booking(status: 'DRIVER_ARRIVED')],
      ),
    );

    await tester.pumpWidget(MaterialApp(home: _driverTestShell(api: api)));
    await tester.pumpAndSettle();

    expect(find.byIcon(Icons.qr_code_scanner), findsNothing);
    expect(find.byType(DriverQrScanPage), findsNothing);
  });

  testWidgets(
    'driver shell fixed status control renders offline and goes online',
    (tester) async {
      final api = _ShellStatusApi(
        status: const DriverStatus(
          driverId: 7,
          active: true,
          online: false,
          status: 'OFFLINE',
          hasActiveJob: false,
        ),
      );

      await tester.pumpWidget(MaterialApp(home: _driverTestShell(api: api)));
      await tester.pumpAndSettle();

      expect(find.textContaining('ออฟไลน์'), findsWidgets);
      await tester.tap(
        find.widgetWithIcon(FilledButton, Icons.play_circle_fill),
      );
      await tester.pump();
      await tester.pumpAndSettle();

      expect(api.onlineCalls, 1);
      expect(find.textContaining('ออนไลน์'), findsWidgets);
    },
  );

  testWidgets('driver shell offline action asks for confirmation', (
    tester,
  ) async {
    final api = _ShellStatusApi(
      status: const DriverStatus(
        driverId: 7,
        active: true,
        online: true,
        status: 'AVAILABLE',
        hasActiveJob: false,
      ),
    );

    await tester.pumpWidget(MaterialApp(home: _driverTestShell(api: api)));
    await tester.pumpAndSettle();

    await tester.tap(
      find.widgetWithIcon(OutlinedButton, Icons.power_settings_new),
    );
    await tester.pumpAndSettle();
    expect(find.byType(AlertDialog), findsOneWidget);
    expect(api.offlineCalls, 0);

    await tester.tap(find.byType(FilledButton).last);
    await tester.pumpAndSettle();
    expect(api.offlineCalls, 1);
  });

  testWidgets('driver shell active job disables offline action', (
    tester,
  ) async {
    final api = _ShellStatusApi(
      status: const DriverStatus(
        driverId: 7,
        active: true,
        online: true,
        status: 'AVAILABLE',
        hasActiveJob: true,
      ),
    );

    await tester.pumpWidget(MaterialApp(home: _driverTestShell(api: api)));
    await tester.pumpAndSettle();

    final button = tester.widget<OutlinedButton>(
      find.widgetWithIcon(OutlinedButton, Icons.power_settings_new),
    );
    expect(button.onPressed, isNull);
    expect(find.textContaining('ออนไลน์'), findsWidgets);
    expect(find.textContaining('กำลังให้บริการ'), findsNothing);
  });

  testWidgets('driver shell status control shows API error', (tester) async {
    final api = _ShellStatusApi(
      status: const DriverStatus(
        driverId: 7,
        active: true,
        online: false,
        status: 'OFFLINE',
        hasActiveJob: false,
      ),
      onlineError: const DriverApiException('Online failed'),
    );

    await tester.pumpWidget(MaterialApp(home: _driverTestShell(api: api)));
    await tester.pumpAndSettle();

    await tester.tap(find.widgetWithIcon(FilledButton, Icons.play_circle_fill));
    await tester.pumpAndSettle();

    expect(find.text('Online failed'), findsOneWidget);
  });

  testWidgets(
    'driver shell status control blocks duplicate taps while loading',
    (tester) async {
      final api = _ShellStatusApi(
        status: const DriverStatus(
          driverId: 7,
          active: true,
          online: false,
          status: 'OFFLINE',
          hasActiveJob: false,
        ),
        delayStatusChange: true,
      );

      await tester.pumpWidget(MaterialApp(home: _driverTestShell(api: api)));
      await tester.pumpAndSettle();

      final button = find.byType(FilledButton).first;
      await tester.tap(button);
      await tester.pump();
      await tester.tap(button);
      await tester.pump();

      expect(api.onlineCalls, 1);
      api.completePending();
      await tester.pumpAndSettle();
    },
  );

  testWidgets('driver shell status control has no overflow on narrow mobile', (
    tester,
  ) async {
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    for (final width in <double>[320, 360]) {
      tester.view.physicalSize = Size(width, 800);
      await tester.pumpWidget(
        MaterialApp(
          home: _driverTestShell(
            api: _ShellStatusApi(
              status: const DriverStatus(
                driverId: 7,
                active: true,
                online: true,
                status: 'AVAILABLE',
                hasActiveJob: false,
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(tester.takeException(), isNull);
    }
  });

  testWidgets('driver shell status control explains ready call eligibility', (
    tester,
  ) async {
    final api = _ShellStatusApi(
      status: const DriverStatus(
        driverId: 7,
        active: true,
        online: true,
        status: 'AVAILABLE',
        hasActiveJob: false,
        callEligibility: DriverCallEligibility(
          canReceiveCalls: true,
          reasonCode: DriverCallEligibilityReason.ready,
        ),
      ),
    );

    await tester.pumpWidget(
      MaterialApp(
        locale: const Locale('en'),
        home: Scaffold(body: DriverStatusControl(api: api)),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.textContaining('ออนไลน์'), findsWidgets);
    expect(find.textContaining('พร้อมรับงาน'), findsOneWidget);

    await tester.tap(find.textContaining('พร้อมรับงาน'));
    await tester.pumpAndSettle();
    expect(find.textContaining('สถานะการรับงาน'), findsOneWidget);
    expect(find.textContaining('สามารถรับงานใหม่ได้'), findsOneWidget);
  });

  for (final reason in [
    DriverCallEligibilityReason.ready,
    DriverCallEligibilityReason.unpaidSettlement,
    DriverCallEligibilityReason.accountRestricted,
    DriverCallEligibilityReason.offline,
    DriverCallEligibilityReason.unknownRestriction,
  ]) {
    testWidgets('assigned booking respects server eligibility $reason at 375px', (
      tester,
    ) async {
      await tester.binding.setSurfaceSize(const Size(375, 900));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final ready = reason == DriverCallEligibilityReason.ready;
      final api = _ShellStatusApi(
        status: DriverStatus(
          driverId: 7,
          active: true,
          online: reason != DriverCallEligibilityReason.offline,
          status: 'AVAILABLE',
          hasActiveJob: true,
          callEligibility: DriverCallEligibility(
            canReceiveCalls: ready,
            reasonCode: reason,
          ),
        ),
      );
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: DriverStatusControl(api: api)),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.textContaining('กำลังให้บริการ'), findsNothing);
      if (ready) {
        expect(
          find.textContaining(
            'มีงานที่ได้รับมอบหมายแล้ว คุณยังรับงานที่เวลาไม่ทับซ้อนกันได้',
          ),
          findsOneWidget,
        );
        expect(find.textContaining('เวลาไม่ทับซ้อนกัน'), findsOneWidget);
        expect(find.textContaining('ยังรับงานใหม่ไม่ได้'), findsNothing);
        // Existing restriction on going offline with an assignment is unchanged.
        expect(
          tester.widget<OutlinedButton>(find.byType(OutlinedButton)).onPressed,
          isNull,
        );
        await tester.tap(
          find.textContaining(
            'มีงานที่ได้รับมอบหมายแล้ว คุณยังรับงานที่เวลาไม่ทับซ้อนกันได้',
          ),
        );
        await tester.pumpAndSettle();
        expect(
          find.textContaining(
            'มีงานที่ได้รับมอบหมายแล้ว คุณยังรับงานที่เวลาไม่ทับซ้อนกันได้',
          ),
          findsWidgets,
        );
      } else {
        expect(
          find.textContaining(
            'มีงานที่ได้รับมอบหมายแล้ว คุณยังรับงานที่เวลาไม่ทับซ้อนกันได้',
          ),
          findsNothing,
        );
        if (reason == DriverCallEligibilityReason.unpaidSettlement) {
          expect(find.textContaining('ต้องตรวจสอบยอดชำระ'), findsOneWidget);
        }
      }
      expect(tester.takeException(), isNull);
    });
  }

  test('status parsing preserves server eligibility with assignments', () {
    for (final allowed in [true, false]) {
      final status = DriverStatus.fromJson({
        'driverId': 7,
        'active': true,
        'online': true,
        'status': 'AVAILABLE',
        'hasActiveJob': true,
        'callEligibility': {
          'canReceiveCalls': allowed,
          'reasonCode': allowed ? 'READY' : 'UNPAID_SETTLEMENT',
        },
      });
      expect(status.callEligibility.canReceiveCalls, allowed);
    }
    final legacy = DriverStatus.fromJson({
      'online': true,
      'status': 'AVAILABLE',
      'hasActiveJob': true,
    });
    expect(legacy.callEligibility.canReceiveCalls, isTrue);
  });

  testWidgets('driver shell status control explains settlement blocker', (
    tester,
  ) async {
    final api = _ShellStatusApi(
      status: const DriverStatus(
        driverId: 7,
        active: true,
        online: true,
        status: 'AVAILABLE',
        hasActiveJob: false,
        callEligibility: DriverCallEligibility(
          canReceiveCalls: false,
          reasonCode: DriverCallEligibilityReason.unpaidSettlement,
        ),
      ),
    );

    await tester.pumpWidget(
      MaterialApp(
        locale: const Locale('en'),
        home: Scaffold(body: DriverStatusControl(api: api)),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.textContaining('ต้องตรวจสอบยอดชำระ'), findsOneWidget);
    expect(find.textContaining('ออนไลน์'), findsWidgets);
  });

  testWidgets('today empty state', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        home: DriverTodayPage(
          api: _FakeJobsApi(
            jobs: const DriverJobsToday(date: '2026-07-01', items: []),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.textContaining('ไม่มีงานที่กำหนดไว้'), findsOneWidget);
  });

  testWidgets('today page shows new calls prompt without inline claim cards', (
    tester,
  ) async {
    final api = _FakeJobsApi(
      initialToken: 'tok',
      online: true,
      openCalls: [_openCall(number: 'TX202607130001')],
    );
    await tester.pumpWidget(MaterialApp(home: DriverTodayPage(api: api)));
    await tester.pumpAndSettle();

    expect(find.textContaining('ดูงานใหม่'), findsOneWidget);
    expect(find.textContaining('Claim call'), findsNothing);
    expect(find.textContaining('Waiting calls'), findsNothing);
  });

  testWidgets('today page shows settlement blocked new-call guidance', (
    tester,
  ) async {
    final api = _FakeJobsApi(
      initialToken: 'tok',
      online: true,
      openCallBlockedReason: 'UNPAID_SETTLEMENT',
      openCallBlockedMessage:
          'ยังไม่สามารถรับงานใหม่ได้ กรุณาชำระค่าคอมมิชชั่นและรอการตรวจสอบจากแอดมิน',
    );
    await tester.pumpWidget(
      const MaterialApp(locale: Locale('th'), home: SizedBox.shrink()),
    );
    await tester.pumpWidget(MaterialApp(home: DriverTodayPage(api: api)));
    await tester.pumpAndSettle();

    expect(find.textContaining('ยังไม่สามารถรับงานใหม่ได้'), findsWidgets);
    expect(find.textContaining('ไปที่หน้าชำระเงิน'), findsOneWidget);
    expect(find.textContaining('Claim call'), findsNothing);
  });

  testWidgets('today settlement blocked guidance has no overflow at 360px', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(360, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await tester.pumpWidget(
      MaterialApp(
        locale: const Locale('th'),
        home: DriverTodayPage(
          api: _FakeJobsApi(
            initialToken: 'tok',
            online: true,
            openCallBlockedReason: 'UNPAID_SETTLEMENT',
            openCallBlockedMessage:
                'ยังไม่สามารถรับงานใหม่ได้ กรุณาชำระค่าคอมมิชชั่นและรอการตรวจสอบจากแอดมิน',
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(tester.takeException(), isNull);
    expect(find.textContaining('ยังไม่สามารถรับงานใหม่ได้'), findsWidgets);
  });

  testWidgets('jobs page claim open call success refreshes jobs', (
    tester,
  ) async {
    _useTallViewport(tester);
    final api = _FakeJobsApi(
      initialToken: 'tok',
      online: true,
      openCalls: [_openCall(number: 'TX202607130002')],
    );
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(body: DriverJobsPage(api: api)),
      ),
    );
    await tester.pumpAndSettle();

    final claimButton = find.widgetWithText(FilledButton, 'ดูงานและรับงาน');
    await tester.scrollUntilVisible(
      claimButton,
      400,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.ensureVisible(claimButton);
    await tester.tap(claimButton);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('claimConfirmButton')));
    await tester.pumpAndSettle();

    expect(api.claimCalls, 1);
    expect(find.byType(DriverBookingDetailPage), findsOneWidget);
  });

  testWidgets('jobs page claim conflict shows already claimed message', (
    tester,
  ) async {
    _useTallViewport(tester);
    final api = _FakeJobsApi(
      initialToken: 'tok',
      online: true,
      claimError: const DriverApiException(
        'Already assigned',
        statusCode: 409,
        errorCode: 'ALREADY_ASSIGNED',
      ),
      openCalls: [_openCall(number: 'TX202607130003')],
    );
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(body: DriverJobsPage(api: api)),
      ),
    );
    await tester.pumpAndSettle();

    final claimButton = find.widgetWithText(FilledButton, 'ดูงานและรับงาน');
    await tester.scrollUntilVisible(
      claimButton,
      400,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.ensureVisible(claimButton);
    await tester.tap(claimButton);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('claimConfirmButton')));
    await tester.pumpAndSettle();

    expect(api.claimCalls, 1);
    expect(find.textContaining('งานนี้มีคนขับรับไปแล้ว'), findsOneWidget);
  });

  testWidgets('jobs page urgent accept opens ETA dialog and submits', (
    tester,
  ) async {
    _useTallViewport(tester);
    final api = _FakeJobsApi(
      initialToken: 'tok',
      online: true,
      openCalls: [_urgentOpenCall()],
    );
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(body: DriverJobsPage(api: api)),
      ),
    );
    await tester.pumpAndSettle();

    final acceptButton = find.widgetWithText(FilledButton, 'รับงาน');
    await tester.scrollUntilVisible(
      acceptButton,
      400,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.ensureVisible(acceptButton);
    await tester.tap(acceptButton);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));

    expect(api.lockCalls, 1);
    expect(find.byType(AlertDialog), findsOneWidget);
    expect(
      find.textContaining('กรอกเวลาที่จะถึง ลูกค้ายืนยันแล้วจึงจะยืนยันการจอง'),
      findsOneWidget,
    );

    await tester.enterText(find.byType(TextFormField), '20');
    await tester.tap(find.widgetWithText(TextButton, 'ส่ง'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));

    expect(find.textContaining('รอลูกค้ายืนยัน เหลือ'), findsOneWidget);
    expect(find.textContaining('02:00'), findsNothing);
  });

  testWidgets('jobs page urgent lock conflict removes card', (tester) async {
    _useTallViewport(tester);
    final api = _FakeJobsApi(
      initialToken: 'tok',
      online: true,
      lockError: const DriverApiException(
        'Already locked',
        statusCode: 409,
        errorCode: 'URGENT_ALREADY_LOCKED',
      ),
      openCalls: [_urgentOpenCall(number: 'TX202607130100')],
    );
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(body: DriverJobsPage(api: api)),
      ),
    );
    await tester.pumpAndSettle();

    final acceptButton = find.widgetWithText(FilledButton, 'รับงาน');
    await tester.scrollUntilVisible(
      acceptButton,
      400,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.tap(acceptButton);
    await tester.pumpAndSettle();

    expect(api.lockCalls, 1);
    expect(find.textContaining('คนขับคนอื่นรับงานนี้แล้ว'), findsOneWidget);
    expect(find.text('TX202607130100'), findsNothing);
  });

  testWidgets('today layout has no horizontal overflow at 360px', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(360, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await tester.pumpWidget(
      MaterialApp(
        home: DriverTodayPage(
          api: _FakeJobsApi(
            jobs: DriverJobsToday(
              date: '2026-07-01',
              items: [
                _booking(
                  status: 'DRIVER_ASSIGNED',
                  origin:
                      'Suvarnabhumi Airport Terminal 1 International Arrivals Hall',
                  destination:
                      'Pattaya Beach Road Hotel Resort and Spa Thailand',
                ),
              ],
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(tester.takeException(), isNull);
  });

  testWidgets('booking detail hides removed customer message action', (
    tester,
  ) async {
    _useTallViewport(tester);
    await tester.pumpWidget(
      MaterialApp(
        home: DriverBookingDetailPage(
          bookingNumber: 'TX202607010001',
          api: _FakeDetailApi(
            detail: _booking(
              status: 'DRIVER_ASSIGNED',
              actions: ['VIEW_DETAILS'],
              phone: '+66123456789',
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('ส่งข้อความหาลูกค้า'), findsNothing);
  });

  testWidgets('cancelled booking is read-only without primary action', (
    tester,
  ) async {
    _useTallViewport(tester);
    await tester.pumpWidget(
      MaterialApp(
        home: DriverBookingDetailPage(
          bookingNumber: 'TX202607010001',
          api: _FakeDetailApi(
            detail: _booking(status: 'CANCELLED', actions: []),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('ออกเดินทางไปรับลูกค้า'), findsNothing);
    expect(find.text('Cancelled'), findsOneWidget);
  });

  testWidgets('stale status error refreshes booking', (tester) async {
    _useTallViewport(tester);
    final api = _FakeDetailApi(
      detail: _booking(status: 'ON_ROUTE', actions: ['MARK_ARRIVED']),
      arrivedError: const DriverApiException(
        'Invalid status transition',
        errorCode: 'INVALID_STATUS_TRANSITION',
      ),
      refreshed: _booking(
        status: 'DRIVER_ARRIVED',
        actions: ['MARK_PICKED_UP'],
      ),
    );
    await tester.pumpWidget(
      MaterialApp(
        home: DriverBookingDetailPage(
          bookingNumber: 'TX202607010001',
          api: api,
        ),
      ),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.widgetWithText(FilledButton, 'ถึงจุดรับแล้ว'));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'ถึงแล้ว'));
    await tester.pumpAndSettle();

    expect(find.textContaining('current trip stage'), findsOneWidget);
    expect(
      find.widgetWithText(FilledButton, 'รับลูกค้าขึ้นรถแล้ว'),
      findsOneWidget,
    );
  });
}

DriverBooking _booking({
  String status = 'DRIVER_ASSIGNED',
  String time = '09:30',
  String number = 'TX202607010001',
  List<String> actions = const ['VIEW_DETAILS'],
  String? phone = '+66123456789',
  String origin = 'BKK Airport',
  String destination = 'Pattaya Hotel',
}) {
  return DriverBooking(
    bookingNumber: number,
    status: status,
    serviceTypeName: 'Airport Pickup',
    pickupDate: '2026-07-01',
    pickupTime: time,
    origin: origin,
    destination: destination,
    passengerCount: 2,
    vehicleTypeName: 'SUV',
    customerDisplayName: 'Kim',
    customerPhone: phone,
    allowedActions: actions,
  );
}

DriverOpenCall _openCall({String number = 'TX202607130001'}) {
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
    companyCommissionAmount: 300,
    companyCommissionCurrency: 'THB',
    driverExpectedIncomeAmount: 2200,
    driverExpectedIncomeCurrency: 'THB',
    passengerCount: 2,
    luggage: const {
      'carriers20Inch': 1,
      'carriers24InchPlus': 2,
      'golfBags': 1,
    },
  );
}

DriverOpenCall _urgentOpenCall({String number = 'TX202607130099'}) {
  return _openCall(
    number: number,
  ).copyWith(isUrgentRequest: true, negotiationId: 100);
}

void _useTallViewport(WidgetTester tester) {
  tester.view.physicalSize = const Size(800, 1400);
  tester.view.devicePixelRatio = 1.0;
  addTearDown(tester.view.resetPhysicalSize);
  addTearDown(tester.view.resetDevicePixelRatio);
}

DriverShellPage _driverTestShell({
  required DriverApiService api,
  DriverSettlementApiService? settlementApi,
}) {
  return DriverShellPage(
    api: api,
    enableCallSocket: false,
    settlementApi: settlementApi ?? _FakeSettlementApi(),
  );
}

DriverLoginPage _driverTestLogin({
  required DriverApiService api,
  DriverSettlementApiService? settlementApi,
}) {
  return DriverLoginPage(
    api: api,
    enableCallSocket: false,
    settlementApi: settlementApi ?? _FakeSettlementApi(),
  );
}

class _FakeLoginApi extends DriverApiService {
  _FakeLoginApi({String? initialToken}) : _token = initialToken;

  String? _token;

  @override
  Future<String?> getSavedToken() async => _token;

  @override
  Future<void> login({required String email, required String password}) async {
    _token = 'test-token';
  }

  @override
  Future<String?> getDriverDisplayName() async => 'Somchai';

  @override
  Future<int> getUnreadNotificationCount() async => 0;

  @override
  Future<Map<String, dynamic>> listNotifications({bool? unreadOnly}) async => {
    'items': [],
  };

  @override
  Future<Map<String, dynamic>> getRatingSummary() async => {
    'averageRating': null,
    'reviewCount': 0,
  };

  @override
  Future<Map<String, dynamic>> getProfile() async => {
    'name': 'Somchai',
    'phone': '+66812345678',
    'email': 'driver@example.com',
    'vehicle': null,
  };

  @override
  Future<DriverJobsToday> getTodayBookings() async =>
      const DriverJobsToday(date: '2026-07-01', items: []);

  @override
  Future<DriverOpenCalls> getOpenCalls() async =>
      const DriverOpenCalls(items: []);

  @override
  Future<DriverStatus> getStatus() async => DriverStatus(
    driverId: 7,
    active: true,
    online: false,
    status: 'OFFLINE',
    hasActiveJob: false,
  );
}

class _FakeJobsApi extends DriverApiService {
  _FakeJobsApi({
    this.jobs,
    this.openCalls = const [],
    this.openCallBlockedReason,
    this.openCallBlockedMessage,
    this.error,
    this.claimError,
    this.lockError,
    this.etaError,
    this.hasActiveJob = false,
    this.online = false,
    String? initialToken,
  }) : _token = initialToken;

  DriverJobsToday? jobs;
  final List<DriverOpenCall> openCalls;
  final String? openCallBlockedReason;
  final String? openCallBlockedMessage;
  final Object? error;
  final Object? claimError;
  final Object? lockError;
  final Object? etaError;
  final bool hasActiveJob;
  final bool online;
  final String? _token;
  int todayCalls = 0;
  int claimCalls = 0;
  int lockCalls = 0;
  int startRouteCalls = 0;
  int markArrivedCalls = 0;
  int boardingScanCalls = 0;
  int dropoffScanCalls = 0;
  String? lastScannedToken;
  int? lastClaimedDriverVehicleId;

  @override
  Future<String?> getSavedToken() async => _token;

  @override
  Future<String?> getDriverDisplayName() async => 'Somchai';

  @override
  Future<int> getUnreadNotificationCount() async => 0;

  @override
  Future<Map<String, dynamic>> listNotifications({bool? unreadOnly}) async => {
    'items': [],
  };

  @override
  Future<Map<String, dynamic>> getRatingSummary() async => {
    'averageRating': null,
    'reviewCount': 0,
  };

  @override
  Future<Map<String, dynamic>> getProfile() async => {
    'name': 'Somchai',
    'phone': '+66812345678',
    'email': 'driver@example.com',
    'vehicle': {
      'typeCode': 'SUV',
      'typeName': 'SUV',
      'modelName': 'Camry',
      'plateNumber': 'ABC-1234',
      'color': 'White',
      'year': 2022,
    },
  };

  @override
  Future<DriverJobsToday> getTodayBookings() async {
    todayCalls += 1;
    if (error != null) throw error!;
    return jobs ?? const DriverJobsToday(date: '2026-07-01', items: []);
  }

  @override
  Future<DriverOpenCalls> getOpenCalls() async {
    return DriverOpenCalls(
      items: openCalls,
      blockedReason: openCallBlockedReason,
      message: openCallBlockedMessage,
    );
  }

  @override
  Future<DriverBooking> claimOpenCall(
    String bookingNumber, {
    int? driverVehicleId,
  }) async {
    claimCalls += 1;
    lastClaimedDriverVehicleId = driverVehicleId;
    if (claimError != null) throw claimError!;
    return _booking(status: 'DRIVER_ASSIGNED', number: bookingNumber);
  }

  @override
  Future<Map<String, dynamic>> lockUrgentCall(String bookingNumber) async {
    lockCalls += 1;
    if (lockError != null) throw lockError!;
    return {
      'bookingNumber': bookingNumber,
      'negotiationId': 100,
      'attemptNumber': 1,
      'status': 'LOCKED',
      'lockExpiresAt': '2099-07-23 01:30:00.000',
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
      'customerDecisionExpiresAt': '2099-07-23 01:32:00.000',
    };
  }

  @override
  Future<DriverBooking> startOnRoute(String bookingNumber) async {
    startRouteCalls += 1;
    final current =
        jobs ?? const DriverJobsToday(date: '2026-07-01', items: []);
    final updatedItems = current.items.map((booking) {
      if (booking.bookingNumber != bookingNumber) return booking;
      return _booking(
        status: 'ON_ROUTE',
        number: booking.bookingNumber,
        actions: ['MARK_ARRIVED'],
        time: booking.pickupTime,
        origin: booking.origin,
        destination: booking.destination,
      );
    }).toList();
    jobs = DriverJobsToday(date: current.date, items: updatedItems);
    return updatedItems.firstWhere(
      (booking) => booking.bookingNumber == bookingNumber,
    );
  }

  @override
  Future<DriverBooking> getBookingDetail(String bookingNumber) async {
    return jobs!.items.firstWhere(
      (booking) => booking.bookingNumber == bookingNumber,
    );
  }

  @override
  Future<DriverBooking> markArrived(String bookingNumber) async {
    markArrivedCalls += 1;
    throw UnimplementedError('list view must not call markArrived');
  }

  @override
  Future<DriverBooking> scanBoarding(String bookingNumber, String token) async {
    boardingScanCalls += 1;
    lastScannedToken = token;
    final current = jobs!;
    final updated = _booking(
      status: 'PICKED_UP',
      number: bookingNumber,
      actions: ['COMPLETE_TRIP'],
    );
    jobs = DriverJobsToday(
      date: current.date,
      items: current.items
          .map((item) => item.bookingNumber == bookingNumber ? updated : item)
          .toList(),
    );
    return updated;
  }

  @override
  Future<DriverBooking> scanDropoff(String bookingNumber, String token) async {
    dropoffScanCalls += 1;
    lastScannedToken = token;
    return _booking(status: 'COMPLETED', number: bookingNumber, actions: []);
  }

  @override
  Future<DriverStatus> getStatus() async => DriverStatus(
    driverId: 7,
    active: true,
    online: online,
    status: online ? 'AVAILABLE' : 'OFFLINE',
    hasActiveJob: hasActiveJob,
  );
}

class _ShellStatusApi extends DriverApiService {
  _ShellStatusApi({
    required DriverStatus status,
    this.onlineError,
    this.delayStatusChange = false,
  }) : _status = status;

  DriverStatus _status;
  final Object? onlineError;
  final bool delayStatusChange;
  int onlineCalls = 0;
  int offlineCalls = 0;

  Completer<DriverStatus>? _pending;
  DriverStatus? _pendingStatus;

  @override
  Future<String?> getSavedToken() async => 'tok';

  @override
  Future<String?> getDriverDisplayName() async => 'Somchai';

  @override
  Future<int> getUnreadNotificationCount() async => 0;

  @override
  Future<Map<String, dynamic>> listNotifications({bool? unreadOnly}) async => {
    'items': [],
  };

  @override
  Future<DriverJobsToday> getTodayBookings() async =>
      const DriverJobsToday(date: '2026-07-01', items: []);

  @override
  Future<DriverOpenCalls> getOpenCalls() async =>
      const DriverOpenCalls(items: []);

  @override
  Future<DriverStatus> getStatus() async => _status;

  @override
  Future<DriverStatus> goOnline() async {
    onlineCalls += 1;
    if (onlineError != null) throw onlineError!;
    return _finishStatusChange(
      DriverStatus(
        driverId: _status.driverId,
        active: _status.active,
        online: true,
        status: 'AVAILABLE',
        hasActiveJob: false,
        lastSeenAt: _status.lastSeenAt,
        callEligibility: const DriverCallEligibility(
          canReceiveCalls: true,
          reasonCode: DriverCallEligibilityReason.ready,
        ),
      ),
    );
  }

  @override
  Future<DriverStatus> goOffline() async {
    offlineCalls += 1;
    return _finishStatusChange(
      DriverStatus(
        driverId: _status.driverId,
        active: _status.active,
        online: false,
        status: 'OFFLINE',
        hasActiveJob: false,
        lastSeenAt: _status.lastSeenAt,
        callEligibility: const DriverCallEligibility(
          canReceiveCalls: false,
          reasonCode: DriverCallEligibilityReason.offline,
        ),
      ),
    );
  }

  Future<DriverStatus> _finishStatusChange(DriverStatus next) {
    if (!delayStatusChange) {
      _status = next;
      return Future.value(_status);
    }
    _pending = Completer<DriverStatus>();
    _pendingStatus = next;
    return _pending!.future.then((value) {
      _status = value;
      return _status;
    });
  }

  void completePending() {
    final pending = _pending;
    final next = _pendingStatus;
    if (pending == null || next == null || pending.isCompleted) return;
    pending.complete(next);
    _pending = null;
    _pendingStatus = null;
  }
}

class _FakeDetailApi extends DriverApiService {
  _FakeDetailApi({
    required DriverBooking detail,
    this.arrivedError,
    this.refreshed,
  }) : _current = detail;

  DriverBooking _current;
  final DriverApiException? arrivedError;
  final DriverBooking? refreshed;
  bool _refreshAfterError = false;

  @override
  Future<DriverBooking> getBookingDetail(String bookingNumber) async {
    if (_refreshAfterError && refreshed != null) {
      _current = refreshed!;
      _refreshAfterError = false;
    }
    return _current;
  }

  @override
  Future<DriverBooking> markArrived(String bookingNumber) async {
    if (arrivedError != null) {
      _refreshAfterError = true;
      throw arrivedError!;
    }
    return _current;
  }
}

class _FakeSettlementApi extends DriverSettlementApiService {
  _FakeSettlementApi({this.settlements = const {}});

  final Map<String, Map<String, dynamic>> settlements;

  @override
  Future<List<dynamic>> listSettlements() async => settlements.values.toList();

  @override
  Future<Map<String, dynamic>> getSettlement(String bookingNumber) async {
    final item = settlements[bookingNumber];
    if (item == null) {
      throw const DriverSettlementApiException('Settlement not found');
    }
    return item;
  }
}

class _TrackingDetailApi extends DriverApiService {
  _TrackingDetailApi({required this.jobs});

  final DriverJobsToday jobs;
  int detailCalls = 0;
  String? detailCallsFor;

  @override
  Future<DriverJobsToday> getTodayBookings() async => jobs;

  @override
  Future<DriverOpenCalls> getOpenCalls() async =>
      const DriverOpenCalls(items: []);

  @override
  Future<String?> getDriverDisplayName() async => 'Somchai';

  @override
  Future<int> getUnreadNotificationCount() async => 0;

  @override
  Future<Map<String, dynamic>> listNotifications({bool? unreadOnly}) async => {
    'items': [],
  };

  @override
  Future<DriverStatus> getStatus() async => DriverStatus(
    driverId: 7,
    active: true,
    online: false,
    status: 'OFFLINE',
    hasActiveJob: false,
  );

  @override
  Future<DriverBooking> getBookingDetail(String bookingNumber) async {
    detailCalls += 1;
    detailCallsFor = bookingNumber;
    return jobs.items.firstWhere(
      (booking) => booking.bookingNumber == bookingNumber,
    );
  }
}
