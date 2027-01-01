import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:frontend/features/admin_dispatch/pages/admin_dispatch_queue_page.dart';
import 'package:frontend/features/admin_dispatch/services/admin_dispatch_api_service.dart';
import 'package:frontend/l10n/app_localizations.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  testWidgets(
    'Today card follows date-filtered total across refresh, error and reset',
    (tester) async {
      tester.view.physicalSize = const Size(1500, 1250);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      SharedPreferences.setMockInitialValues({
        'admin_access_token': 'synthetic',
      });
      int total = 31;
      final api = AdminDispatchApiService(
        baseUrl: 'https://example.invalid',
        client: MockClient((request) async {
          final q = request.url.queryParameters;
          final filtered =
              q['serviceDateFrom'] == '2027-01-14' &&
              q['serviceDateTo'] == '2027-01-14';
          if (filtered && total < 0) return http.Response('{}', 500);
          final data = request.url.path.endsWith('/summary')
              ? {'today': 7, 'flightDepartureMissing': 3}
              : {
                  'items': filtered && total > 0
                      ? [
                          {
                            'bookingNumber': q['page'] == '2'
                                ? 'QA002'
                                : 'QA001',
                            'status': 'CONFIRMED',
                            'scheduledPickupAt': '2027-01-14T01:00:00+07:00',
                          },
                        ]
                      : [],
                  'total': filtered ? total : 0,
                };
          return http.Response(
            jsonEncode({'success': true, 'data': data}),
            200,
            headers: {'content-type': 'application/json'},
          );
        }),
      );
      await tester.pumpWidget(
        MaterialApp(
          localizationsDelegates: [AppLocalizationsDelegate('en')],
          home: AdminDispatchQueuePage(api: api),
        ),
      );
      await tester.pumpAndSettle();
      final l = AppLocalizations('en');
      final card = find
          .ancestor(
            of: find.text(l.t('admin_ops_summary_today')),
            matching: find.byType(InkWell),
          )
          .first;
      void check(String n) => expect(
        find.descendant(of: card, matching: find.text(n)),
        findsOneWidget,
      );
      Future<void> tap(Finder f) async {
        await tester.ensureVisible(f);
        await tester.tap(f);
        await tester.pumpAndSettle();
      }

      await tap(card);
      check('7');
      await tap(find.byIcon(Icons.tune));
      final fields = tester
          .widgetList<TextField>(find.byType(TextField))
          .where((w) => w.readOnly)
          .toList();
      expect(fields.length, 2);
      for (final f in fields) {
        f.controller!.text = '2027-01-14';
      }
      await tap(find.text('Apply'));
      check('31');
      await tap(find.text(l.t('admin_dispatch_load_more')));
      check('31');
      expect(find.text('QA002'), findsWidgets);
      total = 0;
      await tap(find.byIcon(Icons.refresh).first);
      check('0');
      total = -1;
      await tap(find.byIcon(Icons.refresh).first);
      check('—');
      await tap(find.byIcon(Icons.tune));
      await tap(find.text('Reset'));
      check('7');
    },
  );
}
