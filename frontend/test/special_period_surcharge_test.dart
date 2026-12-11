import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:frontend/l10n/app_localizations.dart';
import 'package:frontend/features/admin_pricing/pages/admin_special_period_page.dart';
import 'package:frontend/features/admin_pricing/services/admin_pricing_api_service.dart';
import 'package:frontend/features/booking/models/pricing_result.dart';
import 'package:frontend/features/booking/utils/pricing_display.dart';

class FakeSpecialPeriodApi extends AdminSpecialPeriodApiService {
  Map<String, dynamic> config = {
    'revision': 0,
    'periods': <dynamic>[],
    'vehicleTypes': [
      {'code': 'SEDAN', 'name': 'Sedan'},
      {'code': 'SUV', 'name': 'SUV'},
      {'code': 'VAN', 'name': 'Van'},
    ],
  };
  int saves = 0;
  bool fail = false;
  @override
  Future<Map<String, dynamic>> getSpecialPeriods() async => config;
  @override
  Future<Map<String, dynamic>> saveSpecialPeriods(
    Map<String, dynamic> body,
  ) async {
    saves++;
    if (fail) throw const AdminPricingApiException('conflict', statusCode: 409);
    config = {...config, ...body, 'revision': (config['revision'] as int) + 1};
    return config;
  }
}

Locale locale(String lang) =>
    lang == 'zh-TW' ? const Locale('zh', 'TW') : Locale(lang);
Widget host(String lang, FakeSpecialPeriodApi api) => MaterialApp(
  locale: locale(lang),
  supportedLocales: AppLocalizations.customerSupportedLanguages
      .map(locale)
      .toList(),
  localizationsDelegates: [
    AppLocalizationsDelegate(lang),
    GlobalMaterialLocalizations.delegate,
    GlobalWidgetsLocalizations.delegate,
    GlobalCupertinoLocalizations.delegate,
  ],
  home: Scaffold(body: AdminSpecialPeriodPage(api: api)),
);
void main() {
  for (final lang in AppLocalizations.customerSupportedLanguages) {
    testWidgets('period menu and editor fit 375px $lang', (tester) async {
      tester.view.physicalSize = const Size(375, 1000);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      final api = FakeSpecialPeriodApi();
      await tester.pumpWidget(host(lang, api));
      await tester.pumpAndSettle();
      final l = AppLocalizations(lang);
      await tester.tap(find.text(l.t('special_period_add')));
      await tester.pumpAndSettle();
      expect(find.byType(TextFormField), findsNWidgets(5));
      expect(tester.takeException(), isNull);
      final label = PricingDisplay.chargeItemLabel(
        l,
        const ChargeLineItem(
          chargeType: 'SEASON_SURCHARGE',
          description: 'Special period surcharge (2026-12-24 ~ 2027-01-03)',
          quantity: 1,
          unitPrice: 200,
          amount: 200,
        ),
      );
      expect(label, contains(l.t('special_period_label')));
      expect(label, contains('2026-12-24'));
      expect(label, contains('2027-01-03'));
    });
  }
  testWidgets(
    'invalid dates never save; valid period saves entered vehicle amounts',
    (tester) async {
      final api = FakeSpecialPeriodApi();
      await tester.pumpWidget(host('ko', api));
      await tester.pumpAndSettle();
      await tester.tap(find.text('기간 추가'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextFormField).at(0), '2026-02-30');
      await tester.tap(find.text('저장'));
      await tester.pumpAndSettle();
      expect(api.saves, 0);
      await tester.enterText(find.byType(TextFormField).at(0), '2026-12-24');
      await tester.enterText(find.byType(TextFormField).at(1), '2027-01-03');
      await tester.enterText(find.byType(TextFormField).at(2), '200');
      await tester.tap(find.text('저장'));
      await tester.pumpAndSettle();
      expect(api.saves, 1);
      expect(
        (api.config['periods'] as List).single['vehicleAmounts']['SEDAN'],
        200,
      );
      expect(tester.takeException(), isNull);
    },
  );
  testWidgets('stale save keeps editor input and shows reload guidance', (
    tester,
  ) async {
    final api = FakeSpecialPeriodApi()..fail = true;
    await tester.pumpWidget(host('ko', api));
    await tester.pumpAndSettle();
    await tester.tap(find.text('기간 추가'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextFormField).at(0), '2026-12-24');
    await tester.enterText(find.byType(TextFormField).at(1), '2027-01-03');
    await tester.enterText(find.byType(TextFormField).at(2), '200');
    await tester.tap(find.text('저장'));
    await tester.pumpAndSettle();
    expect(find.text('2026-12-24'), findsOneWidget);
    expect(
      find.text(AppLocalizations('ko').t('special_period_stale')),
      findsOneWidget,
    );
    expect(tester.takeException(), isNull);
  });
}
