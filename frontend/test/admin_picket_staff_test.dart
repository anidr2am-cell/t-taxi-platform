import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:frontend/l10n/app_localizations.dart';
import 'package:frontend/features/admin_dispatch/utils/admin_picket_staff_message.dart';
import 'package:frontend/features/admin_dispatch/widgets/admin_picket_staff_card.dart';

Map<String, dynamic> fixture() => {
  'bookingNumber': 'TX209912110001', 'scheduledPickupAt': '2099-12-11T17:40:00Z',
  'options': {'nameSign': true, 'nameSignText': 'QA SIGN'},
  'customer': {'name': 'WRONG NAME', 'phone': 'CUSTOMER PRIVATE', 'email': 'PRIVATE EMAIL'},
  'flight': {'flightNumber': 'QA123', 'scheduledArrivalAt': '2099-12-11T17:00:00Z'},
  'activeAssignment': {'isActive': true, 'driverDisplayName': 'QA Driver', 'driverPhone': '+66800000000', 'vehicle': {'typeCode': 'SUV', 'plateNumber': 'QA-123'}},
  'driverFinancialSummary': {'collectionDecisionRequired': true},
};
void main() {
 test('legacy BKK pickup uses customer name for staff without enabling a paid option',(){
 final d=fixture();d['serviceType']={'code':'AIRPORT_PICKUP'};d['flight']={'airportIata':'BKK'};d['options']={'nameSign':false};
 final text=buildAdminPicketStaffMessage(d);expect(text,contains('ประตู 3'));expect(text,contains('WRONG NAME'));expect(text,isNot(contains('CUSTOMER PRIVATE')));expect(d['options']['nameSign'],false);
 });
  test('staff receives sign name, actual assigned driver, Thai midnight and no customer contact or financials', () {
    final detail = fixture(), before = detail.toString();
    final text = buildAdminPicketStaffMessage(detail);
    for (final value in ['QA SIGN', 'QA Driver', '+66800000000', 'QA-123', 'QA123', '2099-12-12', '00:40', 'UTC+7']) {
      expect(text, contains(value));
    }
    for (final value in ['WRONG NAME', 'CUSTOMER PRIVATE', 'PRIVATE EMAIL', 'commission']) { expect(text, isNot(contains(value))); }
    expect(detail.toString(), before);
    (detail['activeAssignment'] as Map)['driverDisplayName'] = 'Replacement Driver';
    expect(buildAdminPicketStaffMessage(detail), contains('Replacement Driver'));
    expect(buildAdminPicketStaffMessage(detail), isNot(contains('QA Driver')));
  });
  test('no picket or no active assignment cannot produce an actionable staff message', () {
    final detail = fixture();detail['activeAssignment'] = null;
    expect(buildAdminPicketStaffMessage(detail), isEmpty);
    detail['activeAssignment'] = {'isActive': false};
    expect(buildAdminPicketStaffMessage(detail), isEmpty);
    detail['activeAssignment'] = fixture()['activeAssignment'];detail['options'] = {'nameSign': false};
    expect(buildAdminPicketStaffMessage(detail), isEmpty);
  });
  test('missing sign name requests administrator confirmation instead of guessing passenger name', () {
    final detail = fixture();detail['options'] = {'nameSign': true};
    expect(buildAdminPicketStaffMessage(detail), contains('โปรดตรวจสอบกับผู้ดูแล'));
    expect(buildAdminPicketStaffMessage(detail), isNot(contains('WRONG NAME')));
  });
  for (final locale in {...AppLocalizations.supportedLanguages, 'ru', 'zh-TW'}) {
    testWidgets('staff copy works at 375px in $locale', (tester) async {
      tester.view.physicalSize = const Size(375, 1600);tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);addTearDown(tester.view.resetDevicePixelRatio);
      String? copied;
      final selectedLocale = locale == 'zh-TW' ? const Locale('zh', 'TW') : Locale(locale);
      await tester.pumpWidget(MaterialApp(locale: selectedLocale, supportedLocales: [selectedLocale],
        localizationsDelegates: [AppLocalizationsDelegate(locale), GlobalMaterialLocalizations.delegate, GlobalWidgetsLocalizations.delegate, GlobalCupertinoLocalizations.delegate],
        home: Scaffold(body: SingleChildScrollView(child: AdminPicketStaffCard(detail: fixture(), copyText: (v) async => copied = v)))));
      await tester.pumpAndSettle();
      await tester.tap(find.byIcon(Icons.copy_outlined));await tester.pumpAndSettle();
      expect(copied, contains('QA SIGN'));expect(copied, contains('+66800000000'));
      expect(tester.takeException(), isNull);
    });
  }
}
