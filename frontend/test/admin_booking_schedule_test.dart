import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:frontend/l10n/app_localizations.dart';
import 'package:frontend/features/admin_dispatch/utils/admin_schedule_text.dart';
import 'package:frontend/features/admin_dispatch/widgets/admin_flight_departure_dialog.dart';
import 'package:frontend/features/admin_dispatch/services/admin_dispatch_api_service.dart';
import 'package:frontend/features/booking/models/booking_wizard_state.dart';

class FakeDepartureApi extends AdminDispatchApiService {
  int saved = 0;
  bool fail = false;
  @override
  Future<Map<String, dynamic>> previewFlightDeparture(
    String number,
    String date,
  ) async {
    if (fail) throw Exception('private provider error');
    return {
      'flightNumber': 'QA123',
      'options': [
        {
          'scheduledAt': '2099-12-01T15:40:00Z',
          'scheduledLocal': '2099-12-02T00:40:00+09:00',
          'airportCode': 'ICN',
        },
      ],
    };
  }

  @override
  Future<void> confirmFlightDeparture(
    String number,
    String date,
    String at,
  ) async {
    saved++;
  }
}

void main() {
  test(
    'draft roundtrip preserves departure; clearing flight leaves pickup untouched',
    () {
      const state = BookingWizardState(
        flightNumber: 'QA123',
        pickupDate: '2099-12-02',
        pickupTime: '05:00',
        flightDeparture: {
          'scheduledAt': '2099-12-01T15:40:00Z',
          'scheduledLocal': '2099-12-02T00:40:00+09:00',
        },
      );
      final restored = BookingWizardState.fromJson(state.toJson());
      expect(restored.flightDeparture, state.flightDeparture);
      final cleared = restored.copyWith(clearFlightDeparture: true);
      expect(cleared.flightDeparture, isNull);
      expect(cleared.pickupTime, '05:00');
    },
  );
  for (final lang in ['ko', 'en', 'th', 'ja', 'zh', 'zh-TW', 'ru']) {
    testWidgets('local departure label and unknown guidance $lang', (
      tester,
    ) async {
      final l10n = AppLocalizations(lang);
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AdminFlightDepartureLabel(
              item: {
                'adminSchedule': {
                  'basis': 'FLIGHT_DEPARTURE',
                  'localAt': '2099-12-02T00:40:00',
                  'airportCode': 'ICN',
                  'missing': false,
                },
              },
              l10n: l10n,
            ),
          ),
        ),
      );
      expect(find.textContaining('2099-12-02 00:40 ICN'), findsOneWidget);
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AdminFlightDepartureLabel(
              item: {
                'adminSchedule': {'basis': 'FLIGHT_DEPARTURE', 'missing': true},
              },
              l10n: l10n,
            ),
          ),
        ),
      );
      expect(find.text(AdminScheduleText.text(l10n, 0)), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  }
  testWidgets(
    'confirmation requires query and explicit selection; editing date clears result',
    (tester) async {
      final api = FakeDepartureApi(), l10n = AppLocalizations('ko');
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AdminFlightDepartureDialog(
              api: api,
              number: 'TX209901010001',
              l10n: l10n,
            ),
          ),
        ),
      );
      expect(
        tester.widget<FilledButton>(find.byType(FilledButton)).onPressed,
        isNull,
      );
      await tester.enterText(find.byType(TextField), '2099-12-02');
      await tester.tap(find.text(AdminScheduleText.text(l10n, 5)));
      await tester.pumpAndSettle();
      expect(api.saved, 0);
      await tester.tap(find.byType(RadioListTile<String>));
      await tester.pumpAndSettle();
      expect(
        tester.widget<FilledButton>(find.byType(FilledButton)).onPressed,
        isNotNull,
      );
      await tester.enterText(find.byType(TextField), '2099-12-03');
      await tester.pumpAndSettle();
      expect(
        tester.widget<FilledButton>(find.byType(FilledButton)).onPressed,
        isNull,
      );
      expect(api.saved, 0);
    },
  );
  testWidgets(
    'lookup failure preserves date and never reveals raw provider error',
    (tester) async {
      final api = FakeDepartureApi()..fail = true;
      final l10n = AppLocalizations('th');
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AdminFlightDepartureDialog(
              api: api,
              number: 'TX209901010001',
              l10n: l10n,
            ),
          ),
        ),
      );
      await tester.enterText(find.byType(TextField), '2099-12-02');
      await tester.tap(find.text(AdminScheduleText.text(l10n, 5)));
      await tester.pumpAndSettle();
      expect(find.text(AdminScheduleText.text(l10n, 7)), findsOneWidget);
      expect(find.textContaining('private provider error'), findsNothing);
      expect(
        tester.widget<TextField>(find.byType(TextField)).controller!.text,
        '2099-12-02',
      );
      expect(api.saved, 0);
    },
  );
  for(final lang in ['ko','en','th','ja','zh','zh-TW','ru']){
    testWidgets('departure form does not truncate the date label at 375px $lang',(tester)async{
      tester.view.physicalSize=const Size(375,950);tester.view.devicePixelRatio=1;
      addTearDown(tester.view.resetPhysicalSize);addTearDown(tester.view.resetDevicePixelRatio);
      final l10n=AppLocalizations(lang);await tester.pumpWidget(MaterialApp(home:Scaffold(body:AdminFlightDepartureDialog(api:FakeDepartureApi(),number:'TX209912010001',l10n:l10n))));
      expect(find.text(AdminScheduleText.text(l10n,4)),findsOneWidget);
      expect(tester.widget<Text>(find.text(AdminScheduleText.text(l10n,4))).maxLines,isNull);
      expect(tester.takeException(),isNull);
    });
  }

}
