import 'package:frontend/features/admin_dispatch/utils/admin_driver_check_messages.dart';
import 'package:frontend/features/admin_dispatch/utils/admin_customer_brief.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:frontend/l10n/app_localizations.dart';
import 'package:frontend/features/admin_dispatch/utils/admin_booking_assignment_display.dart';
import 'package:frontend/features/admin_dispatch/widgets/admin_booking_driver_section.dart';

const completed = {
  'assignmentId': 5,
  'driverId': 15,
  'driverDisplayName': 'QA Trip Driver',
  'status': 'COMPLETED',
  'isActive': false,
  'assignedAt': '2026-12-01T10:00:00+07:00',
  'completedAt': '2026-12-01T05:00:00.000Z',
  'vehicle': {
    'typeCode': 'SEDAN',
    'plateNumber': 'QA-555',
    'modelName': 'QA Model',
  },
};
const detail = {
  'status': 'COMPLETED',
  'activeAssignment': null,
  'completedAssignment': completed,
  'allowedActions': <String>[],
};
void main() {
  test(
    'admin copy uses completed driver without exposing customer contact or enabling customer handoff',
    () {
      final d = {
        ...detail,
        'customer': {
          'phone': 'PRIVATE_PHONE',
          'email': 'PRIVATE_EMAIL',
          'messengerId': 'PRIVATE_ID',
        },
      };
      final message = buildAdminDriverCheckMessages(d).single;
      expect(message.thai, contains('QA Trip Driver'));
      expect(message.thai, contains('QA-555'));
      expect(message.korean, contains('QA Trip Driver'));
      for (final private in ['PRIVATE_PHONE', 'PRIVATE_EMAIL', 'PRIVATE_ID']) {
        expect(message.thai, isNot(contains(private)));
        expect(message.korean, isNot(contains(private)));
      }
      expect(buildAdminCustomerBrief(d, 'ko'), '');
      expect(d['activeAssignment'], isNull);
    },
  );

  test(
    'display history does not become live assignment or revive a released order',
    () {
      expect(adminBookingDisplayAssignment(detail), completed);
      expect(detail['activeAssignment'], isNull);
      expect(
        adminBookingDisplayAssignment({...detail, 'status': 'OPEN'}),
        isNull,
      );
      expect(
        adminBookingDisplayAssignment({
          ...detail,
          'completedAssignment': {...completed, 'status': 'CANCELLED'},
        }),
        isNull,
      );
      final active = {
        ...completed,
        'driverDisplayName': 'Current QA',
        'isActive': true,
        'status': 'ASSIGNED',
      };
      expect(
        adminBookingDisplayAssignment({...detail, 'activeAssignment': active}),
        active,
      );
      expect(
        adminBookingDisplayAssignment({
          'status': 'OPEN',
          'activeAssignment': {...active, 'isActive': false},
        }),
        isNull,
      );
    },
  );
  for (final lang in ['ko', 'en', 'th', 'ja', 'zh', 'zh-TW', 'ru']) {
    testWidgets('completed driver and trip vehicle fit 375px $lang', (
      tester,
    ) async {
      tester.view.physicalSize = const Size(375, 1200);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      final l = AppLocalizations(lang);
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SingleChildScrollView(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: AdminBookingDriverSection(detail: detail, l10n: l),
              ),
            ),
          ),
        ),
      );
      expect(find.text('QA Trip Driver'), findsOneWidget);
      expect(find.text('QA-555'), findsOneWidget);
      expect(find.text('QA Model'), findsOneWidget);
      expect(find.text('2026-12-01 12:00'), findsOneWidget);
      expect(find.text(l.t('admin_dispatch_unassigned')), findsNothing);
      expect(find.text(l.t('booking_trip_completed')), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  }
  testWidgets(
    'missing history is flagged without claiming an open unassigned order',
    (tester) async {
      final l = AppLocalizations('ko');
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AdminBookingDriverSection(
              detail: const {'status': 'COMPLETED'},
              l10n: l,
            ),
          ),
        ),
      );
      expect(find.text(adminTripDriverText(l, 'missing')), findsOneWidget);
      expect(find.text(l.t('admin_dispatch_unassigned')), findsNothing);
    },
  );
}
