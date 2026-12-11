import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:frontend/features/admin_dispatch/utils/admin_driver_check_messages.dart';
import 'package:frontend/features/admin_dispatch/widgets/admin_driver_check_cards.dart';
import 'package:frontend/l10n/app_localizations.dart';

Map<String, dynamic> sample() => {
  'bookingNumber': 'TX209901010183',
  'scheduledPickupAt': '2026-10-29T17:15:00.000Z',
  'route': {
    'origin': {
      'name': 'QA Airport',
      'nameTh': 'สนามบินทดสอบ',
      'address': 'QA meeting gate 4',
    },
    'destination': {'nameTh': 'โรงแรมทดสอบ', 'address': 'QA Hotel Road'},
  },
  'serviceType': {'code': 'AIRPORT_PICKUP'},
  'vehicle': {'typeCode': 'SEDAN'},
  'passengers': {'adults': 2, 'children': 1, 'infants': 0},
  'luggage': {'carriers20Inch': 2, 'carriers24InchPlus': 1, 'golfBags': 0},
  'flight': {'flightNumber': 'KE651'},
  'options': {'nameSign': true},
  'activeAssignment': {
    'driverDisplayName': 'QA Somchai',
    'vehicle': {'plateNumber': 'QA 1234'},
    'isActive': true,
  },
  'customer': {
    'phone': '+821012345678',
    'email': 'private@example.invalid',
    'messengerId': 'PRIVATE_ID',
  },
};
Widget host({String language = 'ko', Future<void> Function(String)? copy}) =>
    MaterialApp(
      locale: Locale(language),
      supportedLocales: AppLocalizations.supportedLanguages
          .map(Locale.new)
          .toList(),
      localizationsDelegates: [
        AppLocalizationsDelegate(language),
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      home: Scaffold(
        body: SingleChildScrollView(
          child: AdminDriverCheckCards(detail: sample(), copyText: copy),
        ),
      ),
    );

void main() {
  test('new staff policy shows inclusive customer collection, 300 remittance and no driver advance', () {
    final detail = sample()..['driverFinancialSummary'] = {
      'collectionMode': 'DRIVER_COLLECTS', 'paymentStatus': 'UNPAID', 'currency': 'THB',
      'customerTotalAmount': 1100, 'collectFromCustomerAmount': 1100,
      'commissionAmount': 300, 'companyCommissionAmount': 200,
      'nameSignStaffAmount': 100, 'nameSignManagedByAdmin': true,
      'driverReceiptAmount': 800, 'driverOperatingIncomeAmount': 800,
      'nameSignAdvanceAmount': 0, 'needsConfirmation': false,
    };
    final message = buildAdminDriverCheckMessages(detail).single;
    for (final amount in ['฿1,100', '฿300', '฿200', '฿100', '฿800']) { expect(message.thai, contains(amount)); }
    expect(message.thai, isNot(contains('ผู้ดูแลจัดการป้าย')));
    expect(message.thai, isNot(contains('สำรองจ่ายและรับคืน')));
    expect(message.korean, isNot(contains('관리자가 피켓 직원에게 지시')));
    expect(message.korean, isNot(contains('피켓 포함')));
    expect(message.korean, contains('฿300'));
  });
  for (final lang in AppLocalizations.supportedLanguages) {
    testWidgets('collection selector fits 375px in $lang', (tester) async {
      tester.view.physicalSize = const Size(375, 1000);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      final d = sample()
        ..['driverFinancialSummary'] = {
          'requiresCollectionDecision': true,
          'collectionDecisionRequired': true,
          'paymentStatus': 'UNPAID',
        };
      await tester.pumpWidget(
        MaterialApp(
          locale: Locale(lang),
          supportedLocales: [Locale(lang)],
          localizationsDelegates: [
            AppLocalizationsDelegate(lang),
            GlobalMaterialLocalizations.delegate,
            GlobalWidgetsLocalizations.delegate,
            GlobalCupertinoLocalizations.delegate,
          ],
          home: Scaffold(
            body: SingleChildScrollView(
              child: AdminDriverCheckCards(detail: d, onDecision: (_) async {}),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(
        find.text(AppLocalizations(lang).t('admin_collection_paid')),
        findsOneWidget,
      );
      expect(
        find.text(AppLocalizations(lang).t('admin_collection_direct')),
        findsOneWidget,
      );
    });
  }
  test('unselected online payment never generates copy text', () {
    final d = sample()
      ..['driverFinancialSummary'] = {'collectionDecisionRequired': true};
    expect(buildAdminDriverCheckMessages(d), isEmpty);
  });
  for (final choice in ['PAID', 'CUSTOMER_DIRECT']) {
    testWidgets('explicit collection choice requires confirmation $choice', (
      tester,
    ) async {
      String? saved;
      final d = sample()
        ..['driverFinancialSummary'] = {
          'requiresCollectionDecision': true,
          'collectionDecisionRequired': true,
          'paymentStatus': 'UNPAID',
        };
      await tester.pumpWidget(
        MaterialApp(
          locale: const Locale('ko'),
          supportedLocales: const [Locale('ko')],
          localizationsDelegates: [
            AppLocalizationsDelegate('ko'),
            GlobalMaterialLocalizations.delegate,
            GlobalWidgetsLocalizations.delegate,
            GlobalCupertinoLocalizations.delegate,
          ],
          home: Scaffold(
            body: SingleChildScrollView(
              child: AdminDriverCheckCards(
                detail: d,
                onDecision: (v) async {
                  saved = v;
                },
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byType(SelectableText), findsNothing);
      await tester.tap(find.text(choice == 'PAID' ? '결제 완료' : '고객 직접 결제'));
      await tester.pumpAndSettle();
      expect(saved, isNull);
      await tester.tap(find.text('확인 후 저장'));
      await tester.pumpAndSettle();
      expect(saved, choice);
    });
  }

  test(
    'customer requests, special luggage and female-driver request are never omitted or truncated',
    () {
      final d = sample();
      final request =
          'กรุณารอที่ประตู 3 ' +
          List.filled(80, 'ห้ามตัดคำขอ {finance}').join(' ');
      d['specialRequests'] = request;
      d['luggage'] = <String, dynamic>{
        ...Map<String, dynamic>.from(d['luggage'] as Map),
        'specialItems': 'รถเข็นเด็ก',
      };
      (d['options'] as Map)['preferFemaleDriver'] = true;
      d['internalNotes'] = 'DO NOT COPY INTERNAL NOTE';
      final text = buildAdminDriverCheckMessages(d).single;
      expect(text.thai, contains('คำขอของลูกค้า: $request'));
      expect(text.thai, contains('รถเข็นเด็ก'));
      expect(text.thai, contains('ขอคนขับผู้หญิง'));
      expect(text.korean, contains('고객 요청사항: $request'));
      expect(text.thai, isNot(contains('DO NOT COPY INTERNAL NOTE')));
      final normal = buildAdminDriverCheckMessages(sample()).single.thai;
      expect(normal, isNot(contains('คำขอของลูกค้า')));
      expect(normal.split('\n').length, lessThanOrEqualTo(22));
    },
  );
  test(
    'driver copy omits sign usage and sign name for every sign state',
    () {
      final detail = sample();
      for (final name in ['홍길동 สมชาย Jane {booking}', null, '  ']) {
        detail['options'] = {'nameSign': true, 'nameSignText': name};
        final message = buildAdminDriverCheckMessages(detail).single;
        expect(message.thai, isNot(contains('ป้ายชื่อ:')));
        expect(message.thai, isNot(contains('ชื่อที่ต้องเขียนบนป้าย:')));
        expect(message.korean, isNot(contains('피켓: 예약에 포함')));
        expect(message.korean, isNot(contains('피켓에 적을 이름:')));
        if (name != null && name.trim().isNotEmpty) {
          expect(message.thai, isNot(contains(name)));
          expect(message.korean, isNot(contains(name)));
        }
      }
      detail['options'] = {'nameSign': false, 'nameSignText': 'STALE NAME'};
      expect(
        buildAdminDriverCheckMessages(detail).single.thai,
        isNot(contains('STALE NAME')),
      );
    },
  );

  test(
    'Thai date, weekday and 24-hour time use Bangkok across midnight and offsets',
    () {
      final original = buildAdminDriverCheckMessages(sample());
      expect(original.first.thai, contains('2026-10-30 (วันศุกร์)'));
      expect(original.first.korean, contains('2026-10-30 (금요일)'));
      expect(original.first.thai, contains('เวลารับ: 00:15'));
      expect(original.first.korean, contains('픽업 시각: 00:15'));
      for (final raw in ['2026-10-30T02:15:00+09:00', '2026-10-30 00:15:00']) {
        final value = sample()..['scheduledPickupAt'] = raw;
        expect(
          buildAdminDriverCheckMessages(value).first.thai,
          original.first.thai,
        );
      }
    },
  );
  test(
    'sendable content has booking, meeting point and reference assignment but no customer contacts',
    () {
      for (final message in buildAdminDriverCheckMessages(sample())) {
        expect(message.thai, contains('TX209901010183'));
        expect(message.thai, isNot(contains('+821012345678')));
        expect(message.thai, isNot(contains('PRIVATE_ID')));
        expect(message.thai, isNot(contains('private@example.invalid')));
      }
      final messages = buildAdminDriverCheckMessages(sample());
      expect(messages, hasLength(1));
      final text = messages.single.thai;
      for (final part in [
        'สนามบินทดสอบ · QA meeting gate 4',
        'โรงแรมทดสอบ · QA Hotel Road',
        'รับจากสนามบิน',
        'ซีดาน',
        'KE651',
        'ผู้ใหญ่ 2 / เด็ก 1 / ทารก 0',
        'QA Somchai',
        'QA 1234',
      ]) {
        expect(text, contains(part));
      }
      for (final removed in [
        '______',
        'ตอบกลับ',
        'กรอก',
        'ETA',
        'พร้อมรับงานใหม่',
      ]) {
        expect(text, isNot(contains(removed)));
      }
      expect(text, contains('ไม่ได้หมายความว่าคนขับออกเดินทางแล้ว'));
      expect(text, contains('ติดต่อผู้ดูแลหากมีปัญหา'));
    },
  );
  test(
    'missing or inactive assignments never use previous driver or infer departure',
    () {
      final detail = sample()
        ..['activeAssignment'] = null
        ..['scheduledPickupAt'] = 'invalid'
        ..['assignmentHistory'] = [
          {
            'driverDisplayName': 'OLD DRIVER',
            'vehicle': {'plateNumber': 'OLD PLATE'},
          },
        ]
        ..['status'] = 'ON_ROUTE';
      final text = buildAdminDriverCheckMessages(detail).first;
      expect(text.thai, contains('ยังไม่ระบุ'));
      expect(text.thai, isNot(contains('OLD DRIVER')));
      expect(text.thai, isNot(contains('OLD PLATE')));
      expect(text.thai, isNot(contains('2026-10-30')));
      final inactive = sample()
        ..['activeAssignment'] = {
          'driverDisplayName': 'INACTIVE',
          'isActive': false,
        };
      expect(
        buildAdminDriverCheckMessages(inactive).first.thai,
        isNot(contains('INACTIVE')),
      );
    },
  );
  test(
    'no fabricated counts, no optional lines or empty placeholders when absent',
    () {
      final detail = sample()
        ..remove('passengers')
        ..remove('luggage')
        ..remove('flight')
        ..remove('options');
      final text = buildAdminDriverCheckMessages(detail).single.thai;
      expect(text, contains('ผู้ใหญ่ ยังไม่ระบุ'));
      expect(text, isNot(contains('✈️')));
      expect(text, isNot(contains('🪧')));
      expect(text, isNot(matches(RegExp(r'\{[A-Za-z]+\}'))));
      final value = sample();
      (value['route'] as Map)['origin'] = {'nameTh': '{driver}'};
      expect(
        buildAdminDriverCheckMessages(value).single.thai,
        contains('จุดรับ: {driver}'),
      );
    },
  );
  test(
    'all service and vehicle labels are Thai with no status-dependent departure claims',
    () {
      for (final service in [
        'AIRPORT_PICKUP',
        'AIRPORT_DROPOFF',
        'CITY_TRANSFER',
        'GOLF_TRANSFER',
      ]) {
        for (final vehicle in ['SEDAN', 'SUV', 'VAN']) {
          final detail = sample()
            ..['serviceType'] = {'code': service}
            ..['vehicle'] = {'typeCode': vehicle}
            ..['status'] = 'ON_ROUTE';
          final text = buildAdminDriverCheckMessages(detail).single.thai;
          expect(text, isNot(contains(service)));
          expect(text, isNot(contains(vehicle)));
          expect(text, isNot(contains('ETA')));
        }
      }
    },
  );
  test('finance separates collection commission sign and net', () {
    final detail = sample()
      ..['driverFinancialSummary'] = {
        'collectionMode': 'DRIVER_COLLECTS',
        'paymentStatus': 'UNPAID',
        'currency': 'THB',
        'customerTotalAmount': 1100,
        'collectFromCustomerAmount': 1100,
        'commissionAmount': 200,
        'nameSignAmount': 100,
        'companyDeductionAmount': 200,
        'driverNetAmount': 900,
        'driverReceiptAmount': 900,
        'driverOperatingIncomeAmount': 800,
        'nameSignAdvanceAmount': 100,
        'nameSignReimbursementAmount': 100,
        'basis': 'CURRENT_TRIP_RULE_ESTIMATE',
        'needsConfirmation': false,
      };
    final text = buildAdminDriverCheckMessages(detail).single.thai;
    expect(text, contains('คนขับต้องเก็บค่าโดยสารจากลูกค้าโดยตรง'));
    expect(text, contains('ค่าคอมมิชชันบริษัท: ฿200'));
    expect(text, contains('ยอดรับของคนขับ: ฿900'));
    expect(text, contains('฿1,100'));
    expect(text, contains('รายได้หลังหักค่าป้าย: ฿800'));
    expect(text, isNot(contains('ยอดหักรวมของบริษัท')));
    expect(text, contains('ห้ามเก็บเพิ่ม'));
    final paid = sample()
      ..['driverFinancialSummary'] = <String, dynamic>{
        ...Map<String, dynamic>.from(detail['driverFinancialSummary'] as Map),
        'paymentStatus': 'PAID',
        'collectFromCustomerAmount': 0,
      };
    final paidText = buildAdminDriverCheckMessages(paid).single.thai;
    expect(paidText, isNot(contains('คนขับต้องเก็บค่าโดยสารจากลูกค้าโดยตรง')));
    expect(paidText, contains('ไม่เรียกเก็บซ้ำ'));
    detail['driverFinancialSummary'] = <String, dynamic>{
      ...Map<String, dynamic>.from(detail['driverFinancialSummary'] as Map),
      'collectionMode': 'ADMIN_PAYS',
      'collectFromCustomerAmount': 0,
      'adminPayoutAmount': 900,
      'paymentStatus': 'PAID',
      'basis': 'REGISTERED_PAYOUT',
    };
    final admin = buildAdminDriverCheckMessages(detail).single.thai;
    expect(admin, contains('ห้ามเรียกเก็บเงินจากลูกค้า'));
    expect(admin, contains('เก็บจากลูกค้า: ฿0'));
    final korean = buildAdminDriverCheckMessages(detail).single.korean;
    expect(korean, contains('회사 수수료: ฿200'));
    expect(korean, isNot(contains('회사 수수료 몫')));
    expect(korean, contains('기사 수령액: ฿900'));
    expect(korean, contains('운행 수익: ฿800'));
  });
  test('missing or invalid money needs confirmation, not zero', () {
    final missing = buildAdminDriverCheckMessages(sample()).single.thai;
    expect(missing, contains('ต้องให้ผู้ดูแลตรวจสอบ'));
    expect(missing, contains('ค่าคอมมิชชันบริษัท: ยังไม่ระบุ'));
    expect(missing, isNot(contains('฿0')));
    final detail = sample()
      ..['driverFinancialSummary'] = {
        'currency': 'THB',
        'driverReceiptAmount': -1,
        'needsConfirmation': true,
      };
    expect(
      buildAdminDriverCheckMessages(detail).single.thai,
      contains('ยอดรับของคนขับ: ยังไม่ระบุ'),
    );
  });
  testWidgets(
    'copy contains Thai only, reports success and does not send or change booking',
    (tester) async {
      String? copied;
      await tester.pumpWidget(
        host(
          copy: (text) async {
            copied = text;
          },
        ),
      );
      await tester.pumpAndSettle();
      final tooltip = AppLocalizations('ko')
          .t('admin_copy_action')
          .replaceAll('{field}', '예약 정보 복사 · 태국어 · 기사에게 보낼 내용');
      await tester.tap(find.byTooltip(tooltip));
      await tester.pumpAndSettle();
      expect(copied, buildAdminDriverCheckMessages(sample()).first.thai);
      expect(copied, isNot(contains('한국어 뜻')));
      expect(find.text('복사했습니다'), findsOneWidget);
    },
  );
  testWidgets('copy failure gives existing localized guidance', (tester) async {
    await tester.pumpWidget(
      host(
        copy: (_) async {
          throw Exception('denied');
        },
      ),
    );
    await tester.pumpAndSettle();
    final tooltip = AppLocalizations('ko')
        .t('admin_copy_action')
        .replaceAll('{field}', '예약 정보 복사 · 태국어 · 기사에게 보낼 내용');
    await tester.tap(find.byTooltip(tooltip));
    await tester.pumpAndSettle();
    expect(
      find.text(AppLocalizations('ko').t('admin_copy_failed')),
      findsOneWidget,
    );
  });
  for (final lang in AppLocalizations.supportedLanguages) {
    testWidgets('cards and bilingual content fit 375px in $lang', (
      tester,
    ) async {
      tester.view.physicalSize = const Size(375, 812);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      await tester.pumpWidget(host(language: lang));
      await tester.pumpAndSettle();
      final title = AppLocalizations(lang).t('admin_driver_check_handoff');
      expect(title, isNot('admin_driver_check_handoff'));
      expect(find.text(title), findsOneWidget);
      expect(
        find.text(AppLocalizations(lang).t('admin_driver_check_korean')),
        findsOneWidget,
      );
      expect(tester.takeException(), isNull);
    });
  }
}
