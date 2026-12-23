import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:frontend/features/driver/models/driver_booking.dart';
import 'package:frontend/features/driver/widgets/driver_open_call_summary.dart';

DriverOpenCall call({
  double? commission = 100,
  double? staff = 0,
  Map<String, dynamic>? luggage,
}) => DriverOpenCall.fromJson({
  'bookingNumber': 'QA_ONLY',
  'status': 'OPEN',
  'pickupDate': '2026-12-24',
  'pickupTime': '00:05:00',
  'origin': 'BKK Airport',
  'destination': 'โรงแรมทดสอบ ปลายทางที่มีชื่อยาวมากในเมืองพัทยา',
  'serviceType': {'name': 'Airport'},
  'vehicleType': {'name': 'Sedan'},
  'amount': 1100,
  'customerPaymentAmount': 1100,
  'currency': 'THB',
  'passengerCount': 3,
  'companyCommissionAmount': commission,
  'administratorRemittanceAmount': commission == null
      ? null
      : commission + (staff ?? 0),
  'nameSignAmount': staff,
  if (luggage != null) 'luggage': luggage,
  'customerName': 'DO_NOT_EXPOSE',
  'customerPhone': 'DO_NOT_EXPOSE',
});

void main() {
  for (final width in [360.0, 390.0, 430.0, 1440.0]) {
    for (final scale in [1.0, 1.3]) {
      testWidgets('six-field summary wraps at $width / $scale', (tester) async {
        tester.view.physicalSize = Size(width, 1000);
        tester.view.devicePixelRatio = 1;
        tester.platformDispatcher.textScaleFactorTestValue = scale;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);
        addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: SingleChildScrollView(
                child: Padding(
                  padding: const EdgeInsets.all(20),
                  child: DriverOpenCallSummary(
                    call: call(
                      luggage: {
                        'carriers20Inch': 1,
                        'carriers24InchPlus': 2,
                        'golfBags': 1,
                      },
                    ),
                  ),
                ),
              ),
            ),
          ),
        );
        expect(find.textContaining('2026-12-24  00:05'), findsOneWidget);
        expect(find.textContaining('รถเก๋ง'), findsOneWidget);
        expect(find.textContaining('3 คน'), findsOneWidget);
        expect(find.textContaining('3 ใบ'), findsOneWidget);
        expect(find.textContaining('ถุงกอล์ฟ 1'), findsOneWidget);
        expect(find.textContaining('DO_NOT_EXPOSE'), findsNothing);
        expect(tester.takeException(), isNull);
      });
    }
  }
  testWidgets(
    'uses API fee including staff cost, no fixed 200 or driver advance',
    (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: DriverOpenCallSummary(
              call: call(commission: 200, staff: 100),
            ),
          ),
        ),
      );
      expect(find.textContaining('300'), findsOneWidget);
      expect(
        find.textContaining(
          'ผู้ดูแลสั่งงานเจ้าหน้าที่ถือป้ายโดยตรง คนขับไม่ต้องยื่นคำขอหรือสำรองจ่าย',
        ),
        findsNothing,
      );
      expect(find.textContaining('ชื่อที่ต้องเขียนบนป้าย'), findsNothing);
      expect(find.textContaining('ไม่ระบุ'), findsOneWidget);
    },
  );
  testWidgets('unknown fee is not silently invented, zero fee remains zero', (
    tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: DriverOpenCallSummary(call: call(commission: null)),
        ),
      ),
    );
    expect(find.text('สอบถามผู้ดูแล'), findsOneWidget);
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: DriverOpenCallSummary(call: call(commission: 0, luggage: {})),
        ),
      ),
    );
    expect(find.text('สอบถามผู้ดูแล'), findsNothing);
    expect(find.textContaining('0 ใบ'), findsOneWidget);
  });
}
