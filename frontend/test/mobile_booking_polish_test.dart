import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:provider/provider.dart';
import 'package:frontend/l10n/app_localizations.dart';
import 'package:frontend/providers/booking_provider.dart';
import 'package:frontend/features/booking/controllers/booking_wizard_controller.dart';
import 'package:frontend/features/booking/models/booking_wizard_state.dart';
import 'package:frontend/features/booking/models/location_option.dart';
import 'package:frontend/features/booking/models/service_type_option.dart';
import 'package:frontend/features/booking/pages/booking_wizard_page.dart';
import 'package:frontend/features/booking/widgets/step_vehicle_select.dart';
import 'package:frontend/features/booking/widgets/step_passengers_luggage.dart';
import 'package:frontend/features/booking/services/recent_locations_storage.dart';
import 'support/booking_wizard_test_helpers.dart';

void main() {
  final variants = <({double width, String lang})>[
    for (final w in [320.0, 360.0, 390.0, 430.0])
      for (final l in ['ko', 'en', 'ja', 'zh-TW', 'zh', 'th', 'ru'])
        (width: w, lang: l),
  ];
  for (final service in BookingServiceType.values) {
    for (final v in variants) {
      testWidgets(
        'mobile audit ' +
            service.name +
            ' ' +
            v.lang +
            ' ' +
            v.width.toString() +
            ' all steps and keyboard',
        (t) async {
          SharedPreferences.setMockInitialValues({});
          t.view.devicePixelRatio = 1;
          t.view.physicalSize = Size(v.width, 844);
          addTearDown(t.view.resetPhysicalSize);
          addTearDown(t.view.resetDevicePixelRatio);
          addTearDown(t.view.resetViewInsets);
          final api = CapturingBookingApi(),
              storage = MemoryBookingStateStorage();
          final c = BookingWizardController(
            apiService: api,
            storage: storage,
            recentLocationsStorage: RecentLocationsStorage(
              guestRepository: MemoryRecentLocationsRepository(),
            ),
            now: () => DateTime.utc(2026, 12, 9, 9),
          );
          c.markInitializedForTest();
          const airport = LocationOption(
            id: 'airport:BKK',
            displayName: 'BKK Suvarnabhumi Airport',
            kind: LocationKind.airport,
            code: 'BKK',
            latitude: 13.69,
            longitude: 100.75,
          );
          const hotel = LocationOption(
            id: 'qa-hotel',
            displayName: 'QA Very Long Hotel Name Pattaya Beach Road Residence',
            kind: LocationKind.place,
            code: 'PATTAYA',
            latitude: 12.94,
            longitude: 100.89,
          );
          const city = LocationOption(
            id: 'qa-bangkok',
            displayName: 'QA Hotel Bangkok',
            kind: LocationKind.place,
            code: 'BANGKOK',
            latitude: 13.75,
            longitude: 100.5,
          );
          const golf = LocationOption(
            id: 'golf:1',
            displayName: 'QA Golf Course',
            kind: LocationKind.golf,
            latitude: 12.95,
            longitude: 101.02,
          );
          await c.selectService(service);
          await c.setOrigin(
            service == BookingServiceType.airportPickup ? airport : hotel,
          );
          await c.setDestination(
            service == BookingServiceType.airportDropoff
                ? airport
                : service == BookingServiceType.cityTransfer
                ? city
                : service == BookingServiceType.golfTransfer
                ? golf
                : hotel,
          );
          if (service == BookingServiceType.golfTransfer)
            await c.setGolf({
              'courseId': 1,
              'tripType': 'ROUND_TRIP',
              'holes': 18,
            });
          await c.setPickupDateTime(DateTime(2026, 12, 16, 23, 45));
          await c.updateScheduleInputUi(byFlight: false, manualExpanded: true);
          await c.updatePassengersAndLuggage(
            adults: 2,
            children: 1,
            infants: 1,
            luggage20: 1,
            luggage24: 2,
            golfBags: service == BookingServiceType.golfTransfer ? 2 : 0,
          );
          await c.loadRecommendation();
          await c.selectVehicle('SUV');
          await c.updateCustomerInfo(
            name: 'QA DO NOT BOOK',
            phone: '+12025550123',
            countryCode: '+1',
            messengerType: 'LINE',
            messengerId: '',
          );
          await c.goToStep(0);
          await t.pumpWidget(
            ChangeNotifierProvider(
              create: (_) => LocaleState()..setLanguage(v.lang),
              child: MaterialApp(
                locale: AppLocalizations.flutterLocale(v.lang),
                supportedLocales: [AppLocalizations.flutterLocale(v.lang)],
                localizationsDelegates: [
                  AppLocalizationsDelegate(v.lang),
                  GlobalMaterialLocalizations.delegate,
                  GlobalWidgetsLocalizations.delegate,
                  GlobalCupertinoLocalizations.delegate,
                ],
                home: BookingWizardPage(controller: c),
              ),
            ),
          );
          await t.pumpAndSettle();
          for (var step = 0; step < 5; step++) {
            await c.goToStep(step);
            await t.pumpAndSettle();
            if (step > 0) {
              final schedule = find.byKey(const Key('summary_pickup_datetime'));
              expect(schedule, findsOneWidget);
              expect(t.widget<Text>(schedule).maxLines, isNull);
              expect(
                t.renderObject<RenderParagraph>(schedule).didExceedMaxLines,
                isFalse,
              );
              expect(find.byKey(const Key('summary_vehicle')), findsOneWidget);
              expect(find.byKey(const Key('summary_fare')), findsOneWidget);
            }
            if (step == 2) {
              expect(
                find.byKey(const Key('selected_vehicle_overview')),
                findsOneWidget,
              );
              final panels = find.byType(StepPassengersLuggage);
              expect(panels, findsNWidgets(2));
              expect(
                t
                    .getTopLeft(
                      find.byKey(const Key('selected_vehicle_overview')),
                    )
                    .dy,
                lessThan(t.getTopLeft(panels.at(0)).dy),
              );
              expect(
                t.getTopLeft(find.byType(StepVehicleSelect)).dy,
                lessThan(t.getTopLeft(panels.at(1)).dy),
              );
              final cta = find.byKey(const Key('booking_wizard_cta_bar'));
              expect(
                find.descendant(
                  of: cta,
                  matching: find.textContaining(
                    AppLocalizations(v.lang).t('cx_vehicle_SUV'),
                  ),
                ),
                findsWidgets,
              );
            }
            expect(
              t.takeException(),
              isNull,
              reason: 'step ' + step.toString(),
            );
            final scroll = t.widget<SingleChildScrollView>(
              find.byType(SingleChildScrollView).first,
            );
            scroll.controller?.jumpTo(
              scroll.controller!.position.maxScrollExtent,
            );
            await t.pumpAndSettle();
            expect(
              t.takeException(),
              isNull,
              reason: 'bottom step ' + step.toString(),
            );
            if (step == 3) {
              final help = find.text(
                AppLocalizations(v.lang).t('ux_line_no_id_help'),
              );
              expect(help, findsOneWidget);
              expect(
                t.renderObject<RenderParagraph>(help).didExceedMaxLines,
                isFalse,
                reason: 'LINE helper must be fully visible',
              );
              t.view.viewInsets = const FakeViewPadding(bottom: 300);
              await t.pumpAndSettle();
              expect(t.takeException(), isNull, reason: 'keyboard');
              expect(
                find.byKey(const Key('booking_wizard_cta_bar')),
                findsNothing,
              );
              t.view.resetViewInsets();
              await t.pumpAndSettle();
            }
          }
          expect(api.lastCreateRequest, isNull);
          expect(c.state.pickupTime, '23:45');
          expect(c.state.scheduleByFlight, false);
          expect(c.state.messengerId, isEmpty);
          final restored = BookingWizardState.fromJson(storage.value!.toJson());
          expect(restored.scheduleByFlight, false);
          expect(restored.manualTimeExpanded, true);
          await t.pumpWidget(const SizedBox());
        },
      );
    }
  }
}
