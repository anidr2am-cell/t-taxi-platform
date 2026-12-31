import 'package:frontend/features/booking/services/registered_airport_service.dart';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:frontend/l10n/app_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:frontend/features/booking/controllers/booking_wizard_controller.dart';
import 'package:frontend/features/booking/models/booking_wizard_state.dart';
import 'package:frontend/features/booking/models/location_option.dart';
import 'package:frontend/features/booking/models/service_type_option.dart';
import 'package:frontend/features/booking/services/booking_state_storage.dart';
import 'package:frontend/features/booking/services/flight_lookup_api_service.dart';
import 'package:frontend/features/booking/services/recent_locations_storage.dart';
import 'package:frontend/features/booking/widgets/step_flight_lookup.dart';
import 'package:frontend/features/booking/widgets/step_pickup_datetime.dart';
import 'package:frontend/features/booking/widgets/step_origin_select.dart';
import 'package:frontend/features/booking/widgets/step_route_select.dart';
import 'package:frontend/providers/booking_provider.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:provider/provider.dart';

class _MemoryStorage extends BookingStateStorage {
  _MemoryStorage([this.value]);
  BookingWizardState? value;

  @override
  Future<void> clear() async => value = null;
  @override
  Future<BookingWizardState?> load() async => value;
  @override
  Future<void> save(BookingWizardState state) async => value = state;
}

class _NoopRecentRepository implements RecentLocationsRepository {
  @override
  Future<void> add(LocationOption location) async {}

  @override
  Future<List<LocationOption>> load() async => const [];
}

FlightLookupApiService _api({required bool succeeds, bool multiple = false}) {
  return FlightLookupApiService.test(
    baseUrl: 'http://localhost:3000',
    client: MockClient((_) async {
      if (!succeeds) {
        return http.Response(
          jsonEncode({'error_code': 'FLIGHT_NOT_FOUND', 'message': 'none'}),
          404,
        );
      }
      return http.Response(
        jsonEncode({
          'data': {
            'flightNumber': 'TG401',
            'airlineName': 'Thai Airways',
            'departure': {
              'airportCode': 'ICN',
              'scheduledAt': '2026-10-15T14:00:00Z',
              'scheduledLocal': '2026-10-15T23:00:00+09:00',
            },
            'arrival': {
              'airportCode': 'BKK',
              'scheduledAt': '2026-10-15T19:30:00Z',
            },
            'status': 'SCHEDULED',
            if (multiple)
              'matches': [
                {
                  'flightNumber': 'TG401',
                  'airlineName': 'Thai Airways',
                  'departure': {
                    'airportCode': 'ICN',
                    'scheduledAt': '2026-10-15T14:00:00Z',
                    'scheduledLocal': '2026-10-15T23:00:00+09:00',
                  },
                  'arrival': {
                    'airportCode': 'BKK',
                    'scheduledAt': '2026-10-15T19:30:00Z',
                  },
                },
                {
                  'flightNumber': 'TG401',
                  'airlineName': 'Thai Airways',
                  'departure': {
                    'airportCode': 'PUS',
                    'scheduledAt': '2026-10-15T15:00:00Z',
                    'scheduledLocal': '2026-10-16T00:00:00+09:00',
                  },
                  'arrival': {
                    'airportCode': 'BKK',
                    'scheduledAt': '2026-10-15T20:30:00Z',
                  },
                },
              ],
          },
        }),
        200,
      );
    }),
  );
}

Future<BookingWizardController> _controller() async {
  final controller = BookingWizardController(
    storage: _MemoryStorage(),
    recentLocationsStorage: RecentLocationsStorage(
      guestRepository: _NoopRecentRepository(),
    ),
    now: () => DateTime.parse('2026-10-15T09:00:00+09:00'),
  );
  await controller.initialize(
    initialServiceType: BookingServiceType.airportPickup,
  );
  await controller.updateCustomerInfo(
    flightNumber: 'TG401',
    flightDate: '2026-10-15',
  );
  return controller;
}

Future<void> _pump(
  WidgetTester tester,
  BookingWizardController controller,
  FlightLookupApiService api,
) async {
  await tester.pumpWidget(
    ChangeNotifierProvider(
      create: (_) => LocaleState()..setLanguage('ko'),
      child: MaterialApp(
        home: Scaffold(
          body: SingleChildScrollView(
            child: AnimatedBuilder(
              animation: controller,
              builder: (_, __) => StepFlightLookup(
                state: controller.state,
                controller: controller,
                flightLookupApi: api,
              ),
            ),
          ),
        ),
      ),
    ),
  );
  await tester.pump();
}

void main() {
  for (final delay in [0, 50]) {
    testWidgets(
      'flight choice $delay minutes invokes next step once without another confirmation',
      (tester) async {
        final controller = await _controller();
        var advances = 0;
        await tester.pumpWidget(
          ChangeNotifierProvider(
            create: (_) => LocaleState()..setLanguage('ko'),
            child: MaterialApp(
              home: Scaffold(
                body: SingleChildScrollView(
                  child: AnimatedBuilder(
                    animation: controller,
                    builder: (_, __) => StepPickupDateTime(
                      embedded: true,
                      state: controller.state,
                      controller: controller,
                      onFlightNumberChanged: (_) {},
                      flightLookupApi: _api(succeeds: true),
                      onFlightConfirmed: () {
                        advances++;
                        expect(
                          controller.state.pickupTime,
                          delay == 50 ? '03:20' : '02:30',
                        );
                      },
                    ),
                  ),
                ),
              ),
            ),
          ),
        );
        await tester.tap(find.byKey(const Key('route_flight_lookup_button')));
        await tester.pumpAndSettle();
        final button = find.byKey(
          Key(
            delay == 50
                ? 'route_flight_confirm_button_0'
                : 'route_flight_use_arrival_0',
          ),
        );
        await tester.ensureVisible(button);
        await tester.tap(button);
        await tester.pumpAndSettle();
        expect(advances, 1);
        expect(controller.state.pickupDate, '2026-10-16');
        expect(
          find.byKey(const Key('flight_pickup_conflict_warning')),
          findsNothing,
        );
      },
    );
  }
  testWidgets(
    'manual input choice and expanded time survive leaving the step',
    (tester) async {
      final controller = await _controller();
      await controller.setPickupDateTime(DateTime(2026, 10, 24, 14, 30));
      await controller.updateScheduleInputUi(
        byFlight: false,
        manualExpanded: true,
      );
      Widget page() => ChangeNotifierProvider(
        create: (_) => LocaleState()..setLanguage('ko'),
        child: MaterialApp(
          home: Scaffold(
            body: SingleChildScrollView(
              child: StepPickupDateTime(
                embedded: true,
                onFlightNumberChanged: (_) {},
                state: controller.state,
                controller: controller,
                flightLookupApi: _api(succeeds: false),
              ),
            ),
          ),
        ),
      );
      await tester.pumpWidget(page());
      await tester.pumpAndSettle();
      expect(
        tester
            .widget<RadioListTile<bool>>(
              find.byKey(const Key('schedule_method_manual')),
            )
            .groupValue,
        false,
      );
      await tester.pumpWidget(const SizedBox());
      await tester.pumpWidget(page());
      await tester.pumpAndSettle();
      expect(
        tester
            .widget<RadioListTile<bool>>(
              find.byKey(const Key('schedule_method_manual')),
            )
            .groupValue,
        false,
      );
      expect(
        tester
            .widget<ExpansionTile>(
              find.byKey(const Key('manual_time_expander')),
            )
            .initiallyExpanded,
        true,
      );
      expect(controller.state.pickupTime, '14:30');
      final restored = BookingWizardState.fromJson(controller.state.toJson());
      expect(restored.scheduleByFlight, false);
      expect(restored.manualTimeExpanded, true);
    },
  );
  setUp(() {
    airportCatalogLoader = () async => {'BKK', 'DMK', 'UTP'};
  });
  tearDown(() {
    airportCatalogLoader = null;
  });
  testWidgets('flight confirmation applies Bangkok arrival plus 50 minutes', (
    tester,
  ) async {
    final controller = await _controller();
    await _pump(tester, controller, _api(succeeds: true));

    await tester.tap(find.byKey(const Key('route_flight_lookup_button')));
    await tester.pumpAndSettle();
    expect(find.text('ICN 23:00 → BKK 02:30'), findsOneWidget);

    await tester.ensureVisible(
      find.byKey(const Key('route_flight_confirm_button_0')),
    );
    await tester.tap(find.byKey(const Key('route_flight_confirm_button_0')));
    await tester.pumpAndSettle();

    expect(controller.state.origin?.code, 'BKK');
    expect(controller.state.pickupDate, '2026-10-16');
    expect(controller.state.pickupTime, '03:20');
    expect(controller.state.flightNumber, 'TG401');
  });

  testWidgets(
    'flight confirmation immediately replaces origin editor with BKK card',
    (tester) async {
      final controller = await _controller();
      final api = _api(succeeds: true);
      await tester.pumpWidget(
        ChangeNotifierProvider(
          create: (_) => LocaleState()..setLanguage('ko'),
          child: MaterialApp(
            home: Scaffold(
              body: SingleChildScrollView(
                child: AnimatedBuilder(
                  animation: controller,
                  builder: (_, __) => Column(
                    children: [
                      StepFlightLookup(
                        state: controller.state,
                        controller: controller,
                        flightLookupApi: api,
                      ),
                      StepOriginSelect(
                        embedded: true,
                        serviceType: controller.state.serviceType,
                        selected: controller.state.origin,
                        languageCode: 'ko',
                        onSelected: controller.setOrigin,
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pump();

      expect(find.text('BKK'), findsOneWidget);
      await tester.tap(find.byKey(const Key('route_flight_lookup_button')));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));
      await tester.ensureVisible(
        find.byKey(const Key('route_flight_confirm_button_0')),
      );
      await tester.tap(find.byKey(const Key('route_flight_confirm_button_0')));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));

      expect(find.text('BKK — Suvarnabhumi Airport'), findsOneWidget);
      expect(find.text('BKK'), findsNothing);
    },
  );

  testWidgets(
    'flight confirmation closes origin editor after airport change is opened',
    (tester) async {
      final controller = await _controller();
      final api = _api(succeeds: true);
      await tester.pumpWidget(
        ChangeNotifierProvider(
          create: (_) => LocaleState()..setLanguage('ko'),
          child: MaterialApp(
            home: Scaffold(
              body: SingleChildScrollView(
                child: AnimatedBuilder(
                  animation: controller,
                  builder: (_, __) => StepRouteSelect(
                    state: controller.state,
                    controller: controller,
                    languageCode: 'ko',
                    flightLookupApi: api,
                  ),
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));

      final airportShortcut = find.widgetWithText(OutlinedButton, 'BKK');
      await tester.ensureVisible(airportShortcut);
      await tester.tap(airportShortcut);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));
      expect(find.text('BKK — Suvarnabhumi Airport'), findsOneWidget);

      final changeButton = find.byKey(const Key('route_origin_change_button'));
      await tester.ensureVisible(changeButton);
      await tester.tap(changeButton);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));
      expect(find.widgetWithText(OutlinedButton, 'BKK'), findsOneWidget);

      expect(find.byType(StepFlightLookup), findsNothing);
      await controller.applyConfirmedFlight(
        flightNumber: 'TG401',
        flightDate: '2026-10-15',
        arrivalAirportCode: 'BKK',
        arrivalTimestamp: '2026-10-15T19:30:00Z',
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));
      expect(find.text('BKK — Suvarnabhumi Airport'), findsOneWidget);
      expect(find.widgetWithText(OutlinedButton, 'BKK'), findsNothing);
    },
  );

  testWidgets('lookup failure offers manual airport and time selection', (
    tester,
  ) async {
    final controller = await _controller();
    await _pump(tester, controller, _api(succeeds: false));

    await tester.tap(find.byKey(const Key('route_flight_lookup_button')));
    await tester.pumpAndSettle();

    expect(find.textContaining('This does not mean the flight is cancelled'), findsOneWidget);
    expect(find.byKey(const Key('ticket_entry')), findsOneWidget);
  });

  testWidgets('multiple flight matches render as separate selectable cards', (
    tester,
  ) async {
    final controller = await _controller();
    await _pump(tester, controller, _api(succeeds: true, multiple: true));

    await tester.tap(find.byKey(const Key('route_flight_lookup_button')));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('route_flight_result_0')), findsOneWidget);
    expect(find.byKey(const Key('route_flight_result_1')), findsOneWidget);
    expect(
      find.byKey(const Key('route_flight_confirm_button_0')),
      findsOneWidget,
    );
    expect(
      find.byKey(const Key('route_flight_confirm_button_1')),
      findsOneWidget,
    );
  });

  testWidgets('flight results scroll into view on a 390px mobile viewport', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(390, 600));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final scrollController = ScrollController();
    addTearDown(scrollController.dispose);
    final controller = await _controller();

    await tester.pumpWidget(
      ChangeNotifierProvider(
        create: (_) => LocaleState()..setLanguage('ko'),
        child: MaterialApp(
          home: Scaffold(
            body: SingleChildScrollView(
              controller: scrollController,
              child: Column(
                children: [
                  const SizedBox(height: 420),
                  AnimatedBuilder(
                    animation: controller,
                    builder: (_, __) => StepFlightLookup(
                      state: controller.state,
                      controller: controller,
                      flightLookupApi: _api(succeeds: true),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
    await tester.pump();

    final lookupButton = find.byKey(const Key('route_flight_lookup_button'));
    await tester.ensureVisible(lookupButton);
    final offsetBeforeLookup = scrollController.offset;
    await tester.tap(lookupButton);
    await tester.pumpAndSettle();

    final result = find.byKey(const Key('route_flight_result_0'));
    expect(result, findsOneWidget);
    expect(scrollController.offset, greaterThan(offsetBeforeLookup));
    expect(tester.getTopLeft(result).dy, greaterThanOrEqualTo(0));
    expect(tester.getBottomLeft(result).dy, lessThanOrEqualTo(600));
  });

  testWidgets('confirming flight date starts lookup on the first action', (
    tester,
  ) async {
    var requests = 0;
    final api = FlightLookupApiService.test(
      baseUrl: 'http://localhost:3000',
      client: MockClient((_) async {
        requests += 1;
        return http.Response(
          jsonEncode({
            'data': {
              'flightNumber': 'TG401',
              'airlineName': 'Thai Airways',
              'departure': {
                'airportCode': 'ICN',
                'scheduledAt': '2026-10-15T14:00:00Z',
                'scheduledLocal': '2026-10-15T23:00:00+09:00',
              },
              'arrival': {
                'airportCode': 'BKK',
                'scheduledAt': '2026-10-15T19:30:00Z',
              },
            },
          }),
          200,
        );
      }),
    );
    final controller = BookingWizardController(
      storage: _MemoryStorage(),
      recentLocationsStorage: RecentLocationsStorage(
        guestRepository: _NoopRecentRepository(),
      ),
      now: () => DateTime.parse('2026-10-15T09:00:00+09:00'),
    );
    await controller.initialize(
      initialServiceType: BookingServiceType.airportPickup,
    );
    await controller.updateCustomerInfo(flightNumber: 'TG401');
    await _pump(tester, controller, api);

    await tester.tap(find.byKey(const Key('route_flight_date_button')));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(TextButton, 'OK'));
    await tester.pumpAndSettle();

    expect(requests, 1);
    expect(find.byKey(const Key('route_flight_result_0')), findsOneWidget);
  });
  testWidgets(
    'arrival itself is selectable across Bangkok midnight and remains editable',
    (tester) async {
      final controller = await _controller();
      await _pump(tester, controller, _api(succeeds: true));
      await tester.tap(find.byKey(const Key('route_flight_lookup_button')));
      await tester.pumpAndSettle();
      final useArrival = find.byKey(const Key('route_flight_use_arrival_0'));
      await tester.ensureVisible(useArrival);
      await tester.tap(useArrival);
      await tester.pumpAndSettle();
      expect(controller.state.pickupDate, '2026-10-16');
      expect(controller.state.pickupTime, '02:30');
      expect(
        find.descendant(
          of: useArrival,
          matching: find.byIcon(Icons.check_circle),
        ),
        findsOneWidget,
      );
      expect(
        find.descendant(
          of: find.byKey(const Key('route_flight_confirm_button_0')),
          matching: find.byIcon(Icons.check_circle),
        ),
        findsNothing,
      );
      await controller.setPickupDateTime(DateTime(2026, 10, 17, 9, 45));
      expect(controller.state.pickupDate, '2026-10-17');
      expect(controller.state.pickupTime, '09:45');
    },
  );

  for (final locale in ['ko', 'en', 'th', 'ja', 'zh', 'ru']) {
    testWidgets('flight first then manual pickup fits 375px in $locale', (
      tester,
    ) async {
      tester.view.physicalSize = const Size(375, 1800);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      final controller = await _controller();
      await tester.pumpWidget(
        ChangeNotifierProvider(
          create: (_) => LocaleState()..setLanguage(locale),
          child: MaterialApp(
            locale: Locale(locale),
            supportedLocales: AppLocalizations.customerSupportedLanguages
                .map((l) => Locale(l))
                .toList(),
            localizationsDelegates: [
              AppLocalizationsDelegate(locale),
              GlobalMaterialLocalizations.delegate,
              GlobalWidgetsLocalizations.delegate,
              GlobalCupertinoLocalizations.delegate,
            ],
            home: Scaffold(
              body: SingleChildScrollView(
                child: AnimatedBuilder(
                  animation: controller,
                  builder: (_, __) => StepPickupDateTime(
                    state: controller.state,
                    controller: controller,
                    embedded: true,
                    onFlightNumberChanged: (v) =>
                        controller.updateCustomerInfo(flightNumber: v),
                    flightLookupApi: _api(succeeds: true),
                  ),
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('pickup_date_picker')), findsNothing);
      expect(
        find.byKey(const Key('route_flight_lookup_button')),
        findsOneWidget,
      );
      await tester.tap(find.byKey(const Key('route_flight_lookup_button')));
      await tester.pumpAndSettle();
      final arrival = find.byKey(const Key('route_flight_use_arrival_0'));
      await tester.ensureVisible(arrival);
      await tester.tap(arrival);
      await tester.pumpAndSettle();
      expect(controller.state.pickupTime, '02:30');
      await tester.ensureVisible(
        find.byKey(const Key('schedule_method_manual')),
      );
      await tester.tap(find.byKey(const Key('schedule_method_manual')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('pickup_date_picker')), findsOneWidget);
      expect(find.byKey(const Key('route_flight_lookup_button')), findsNothing);
      expect(controller.state.pickupTime, '02:30');
      expect(tester.takeException(), isNull);
    });
  }
}
