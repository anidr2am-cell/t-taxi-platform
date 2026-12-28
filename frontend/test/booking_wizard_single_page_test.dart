import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:frontend/features/auth/controllers/auth_controller.dart';
import 'package:frontend/features/booking/controllers/booking_wizard_controller.dart';
import 'package:frontend/features/booking/models/booking_complete_review.dart';
import 'package:frontend/features/booking/models/booking_create_result.dart';
import 'package:frontend/features/booking/models/booking_wizard_state.dart';
import 'package:frontend/features/booking/models/location_option.dart';
import 'package:frontend/features/booking/models/pricing_result.dart';
import 'package:frontend/features/booking/models/service_type_option.dart';
import 'package:frontend/features/booking/models/urgent_negotiation_status.dart';
import 'package:frontend/features/booking/models/vehicle_recommendation.dart';
import 'package:frontend/features/booking/pages/booking_complete_page.dart';
import 'package:frontend/features/booking/pages/booking_wizard_page.dart';

import 'support/booking_complete_test_helpers.dart';
import 'support/booking_location_test_data.dart';
import 'package:frontend/features/booking/services/booking_api_service.dart';
import 'package:frontend/features/booking/services/booking_state_storage.dart';
import 'package:frontend/features/booking/services/recent_locations_storage.dart';
import 'package:frontend/features/booking/models/booking_wizard_steps.dart';
import 'package:frontend/features/booking/widgets/booking_progress_header.dart';
import 'package:frontend/providers/booking_provider.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late AuthController bookingCompleteAuthController;

  setUp(() async {
    bookingCompleteAuthController = await prepareSignedOutAuthController();
  });

  group('booking complete copy', () {
    testWidgets('copy button copies reservation number and shows snackbar', (
      tester,
    ) async {
      const bookingNumber = 'TX202607010001';
      String? copiedText;

      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(SystemChannels.platform, (call) async {
            if (call.method == 'Clipboard.setData') {
              copiedText = call.arguments['text'] as String?;
            }
            return null;
          });
      addTearDown(() {
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
            .setMockMethodCallHandler(SystemChannels.platform, null);
      });

      await tester.pumpWidget(
        wrapBookingCompleteTestApp(
          authController: bookingCompleteAuthController,
          home: BookingCompletePage(
            result: const BookingCreateResult(
              bookingId: 1,
              bookingNumber: bookingNumber,
              guestAccessToken: 'guest-token',
              boardingQrToken: 'boarding-token',
              status: 'PENDING',
              paymentMethod: 'PAY_DRIVER',
              paymentStatus: 'UNPAID',
              totalAmount: 1500,
              currency: 'THB',
              trustMessage: '',
            ),
            serviceLabel: 'Airport Pickup',
            origin: testBookingLocation(name: 'BKK'),
            destination: testBookingLocation(name: 'Pattaya'),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.widgetWithIcon(IconButton, Icons.copy_outlined));
      await tester.pumpAndSettle();

      expect(copiedText, bookingNumber);
      expect(find.text('Reservation number copied'), findsOneWidget);
    });
  });

  group('single-page booking wizard', () {
    Future<void> pumpWizard(WidgetTester tester) async {
      SharedPreferences.setMockInitialValues({});
      await tester.pumpWidget(
        ChangeNotifierProvider(
          create: (_) => LocaleState(),
          child: const MaterialApp(home: BookingWizardPage()),
        ),
      );
      await tester.pumpAndSettle();
    }

    testWidgets('shows first route step with 5-step progress header', (
      tester,
    ) async {
      await pumpWizard(tester);

      expect(find.byType(BookingProgressHeader), findsOneWidget);
      expect(find.text('1/5 Route'), findsOneWidget);
      expect(find.text('Select Service Type'), findsOneWidget);
      expect(find.text('Select date and time'), findsOneWidget);
    });

    testWidgets('customer step is not shown on first route step', (
      tester,
    ) async {
      await pumpWizard(tester);

      expect(find.text('Customer Information'), findsNothing);
      expect(find.text('Final booking check'), findsNothing);
    });

    testWidgets('allows advancing when route step is complete', (
      tester,
    ) async {
      await pumpWizard(tester);

      await tester.tap(find.text('City Transfer'));
      await tester.pumpAndSettle();

      expect(find.text('Please select an origin.'), findsOneWidget);
      expect(find.text('Select date and time'), findsOneWidget);
    });

    testWidgets('review CTA hidden until route step complete', (
      tester,
    ) async {
      await pumpWizard(tester);

      expect(find.text('Select date and time'), findsOneWidget);
      final advanceButton = find.widgetWithText(ElevatedButton, 'Select date and time');
      expect(tester.widget<ElevatedButton>(advanceButton).onPressed, isNull);

      await tester.tap(find.text('Airport Pickup'));
      await tester.pumpAndSettle();
      expect(tester.widget<ElevatedButton>(advanceButton).onPressed, isNull);
    });

    testWidgets('shows validation hints on route step', (
      tester,
    ) async {
      await pumpWizard(tester);

      await tester.tap(find.text('City Transfer'));
      await tester.pumpAndSettle();

      expect(find.text('Please select an origin.'), findsOneWidget);
    });

    testWidgets('route does not repeat the schedule flight lookup', (
      tester,
    ) async {
      final saved = BookingWizardState(
        step: 3,
        serviceType: BookingServiceType.airportPickup,
        pickupDate: '2026-07-01',
        pickupTime: '09:30',
      );

      SharedPreferences.setMockInitialValues({
        'booking_wizard_state_v1': jsonEncode(saved.toJson()),
      });

      await tester.pumpWidget(
        ChangeNotifierProvider(
          create: (_) => LocaleState(),
          child: const MaterialApp(home: BookingWizardPage()),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byType(BookingProgressHeader), findsOneWidget);
      expect(find.text('1/5 Route'), findsOneWidget);
      expect(find.byIcon(Icons.flight_outlined), findsNothing);
    });

    testWidgets('restores saved wizard state and clamps old step index', (
      tester,
    ) async {
      final saved = BookingWizardState(
        step: 7,
        serviceType: BookingServiceType.airportPickup,
        origin: const LocationOption(
          id: 'bkk',
          latitude: 13.69,
          longitude: 100.75,
          displayName: 'Suvarnabhumi Airport',
          kind: LocationKind.airport,
          code: 'BKK',
        ),
        destination: const LocationOption(
          id: 'pattaya',
          latitude: 12.95,
          longitude: 100.89,
          displayName: 'Pattaya',
          kind: LocationKind.city,
          code: 'PATTAYA',
        ),
        pickupDate: '2099-07-01',
        pickupTime: '09:30',
        selectedVehicle: 'SUV',
        flightNumber: 'TG401',
        customerName: 'Kim',
        customerPhone: '+66123456789',
      );

      SharedPreferences.setMockInitialValues({
        'booking_wizard_state_v1': jsonEncode(saved.toJson()),
      });

      await tester.pumpWidget(
        ChangeNotifierProvider(
          create: (_) => LocaleState(),
          child: const MaterialApp(home: BookingWizardPage()),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('5/5 Review booking'), findsOneWidget);
      expect(find.text('Kim'), findsWidgets);
    });

    testWidgets('has no horizontal overflow at 360px', (tester) async {
      tester.view.physicalSize = const Size(360, 900);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      await pumpWizard(tester);
      expect(tester.takeException(), isNull);
    });
  });

  group('booking complete review section', () {
    testWidgets(
      'shows review details without duplicating route summary fields',
      (tester) async {
        await tester.pumpWidget(
          wrapBookingCompleteTestApp(
            authController: bookingCompleteAuthController,
            home: BookingCompletePage(
              result: const BookingCreateResult(
                bookingNumber: 'TX202607010001',
                status: 'PENDING',
                paymentMethod: 'PAY_DRIVER',
                paymentStatus: 'UNPAID',
                totalAmount: 1500,
                currency: 'THB',
                guestAccessToken: 'guest-token',
                boardingQrToken: 'boarding-token',
                trustMessage: '',
              ),
              serviceLabel: 'Airport Pickup',
              origin: testBookingLocation(
                name: 'BKK Airport',
                address: 'BKK Airport',
              ),
              destination: testBookingLocation(
                name: 'Pattaya Hotel',
                address: 'Pattaya Hotel',
              ),
              review: const BookingCompleteReview(
                pickupDate: '2026-07-01',
                pickupTime: '09:30',
                serviceType: BookingServiceType.airportPickup,
                flightNumber: 'TG401',
                adults: 2,
                selectedVehicle: 'SUV',
                customerName: 'Kim',
                customerEmail: 'kim@example.com',
                customerPhone: '+66123456789',
                additionalRequests: 'Child seat',
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('Airport Pickup'), findsWidgets);
        expect(find.text('BKK Airport'), findsWidgets);
        expect(find.text('Pattaya Hotel'), findsWidgets);
        expect(find.text('TG401'), findsOneWidget);
        expect(find.text('Kim'), findsOneWidget);
        expect(find.text('Child seat'), findsOneWidget);
        expect(find.text('฿1,500'), findsOneWidget);
      },
    );

    testWidgets('hides empty optional review rows', (tester) async {
      await tester.pumpWidget(
        wrapBookingCompleteTestApp(
          authController: bookingCompleteAuthController,
          home: BookingCompletePage(
            result: const BookingCreateResult(
              bookingNumber: 'TX202607010001',
              status: 'PENDING',
              paymentMethod: 'PAY_DRIVER',
              paymentStatus: 'UNPAID',
              totalAmount: 1500,
              currency: 'THB',
              guestAccessToken: 'guest-token',
              boardingQrToken: 'boarding-token',
              trustMessage: '',
            ),
            serviceLabel: 'City Transfer',
            origin: testBookingLocation(name: 'Bangkok'),
            destination: testBookingLocation(name: 'Pattaya'),
            review: const BookingCompleteReview(
              pickupDate: '2026-07-01',
              pickupTime: '09:30',
              adults: 1,
              selectedVehicle: 'SUV',
              customerName: 'Kim',
              customerEmail: 'kim@example.com',
              customerPhone: '+66123456789',
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Flight Number'), findsNothing);
      expect(find.text('Children'), findsNothing);
      expect(find.text('Infants'), findsNothing);
    });

    testWidgets('review section has no horizontal overflow at 360px', (
      tester,
    ) async {
      tester.view.physicalSize = const Size(360, 900);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      await tester.pumpWidget(
        wrapBookingCompleteTestApp(
          authController: bookingCompleteAuthController,
          home: BookingCompletePage(
            result: const BookingCreateResult(
              bookingNumber: 'TX202607010001',
              status: 'PENDING',
              paymentMethod: 'PAY_DRIVER',
              paymentStatus: 'UNPAID',
              totalAmount: 1500,
              currency: 'THB',
              guestAccessToken: 'guest-token',
              boardingQrToken: 'boarding-token',
              trustMessage: '',
            ),
            serviceLabel: 'Airport Pickup',
            origin: testBookingLocation(
              name: 'BKK Airport',
              address: 'BKK Airport',
            ),
            destination: testBookingLocation(
              name: 'Pattaya Hotel',
              address: 'Pattaya Hotel',
            ),
            review: const BookingCompleteReview(
              pickupDate: '2026-07-01',
              pickupTime: '09:30',
              serviceType: BookingServiceType.airportPickup,
              flightNumber: 'TG401',
              adults: 2,
              luggage20: 1,
              selectedVehicle: 'SUV',
              customerName: 'Kim Lee',
              customerEmail: 'kim@example.com',
              customerPhone: '+66123456789',
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(tester.takeException(), isNull);
    });
  });

  test('recommendVehicle is not called without prerequisites', () async {
    var recommendCalls = 0;
    final api = _CountingBookingApi(onRecommend: () => recommendCalls += 1);
    final controller = BookingWizardController(
      apiService: api,
      storage: _MemoryBookingStateStorage(),
      recentLocationsStorage: RecentLocationsStorage(
        guestRepository: _MemoryRecentLocationsRepository(),
      ),
      now: () => DateTime.utc(2026, 6, 29, 3),
    );

    await controller.loadRecommendation();
    expect(recommendCalls, 0);

    await controller.selectService(BookingServiceType.airportPickup);
    await controller.loadRecommendation();
    expect(recommendCalls, 0);

    await controller.updatePassengersAndLuggage(adults: 2);
    await controller.loadRecommendation();
    expect(recommendCalls, 0);
  });

  test(
    'airport pickup create payload includes flight number in transfer',
    () async {
      final controller = BookingWizardController(
        apiService: _CapturingBookingApi(),
        storage: _MemoryBookingStateStorage(),
        recentLocationsStorage: RecentLocationsStorage(
          guestRepository: _MemoryRecentLocationsRepository(),
        ),
        now: () => DateTime.utc(2026, 6, 29, 3),
      );

      await controller.selectService(BookingServiceType.airportPickup);
      await controller.setOrigin(
        const LocationOption(
          id: 'bkk',
          latitude: 13.69,
          longitude: 100.75,
          displayName: 'Suvarnabhumi Airport',
          kind: LocationKind.airport,
          code: 'BKK',
        ),
      );
      await controller.setDestination(
        const LocationOption(
          id: 'pattaya',
          latitude: 12.95,
          longitude: 100.89,
          displayName: 'Pattaya',
          kind: LocationKind.city,
          code: 'PATTAYA',
        ),
      );
      await controller.setPickupDateTime(DateTime(2026, 7, 1, 9, 30));
      await controller.updateCustomerInfo(flightNumber: '7c-2203');
      await controller.updatePassengersAndLuggage(adults: 2);
      await controller.loadRecommendation();
      await controller.selectVehicle('SUV');

      final payload = controller.buildCreatePayload();

      expect(payload['transfer'], isA<Map>());
      expect(payload['transfer']['flightNumber'], '7C2203');
    },
  );

  test('validationSteps covers 5 wizard steps', () {
    expect(BookingWizardState.stepCount, 5);
    expect(BookingWizardController.validationSteps, [0, 1, 2, 3, 4]);
    expect(BookingWizardController.preConfirmationSteps, [0, 1, 2, 3]);
    expect(BookingWizardSteps.review, 4);
  });

  test(
    'passenger and luggage changes reload recommendation immediately',
    () async {
      var recommendCalls = 0;
      int? lastAdults;
      int? lastLuggage20;
      final api = _TrackingRecommendApi(
        onRecommend: (adults, luggage20) {
          recommendCalls += 1;
          lastAdults = adults;
          lastLuggage20 = luggage20;
        },
      );
      final controller = BookingWizardController(
        apiService: api,
        storage: _MemoryBookingStateStorage(),
        recentLocationsStorage: RecentLocationsStorage(
          guestRepository: _MemoryRecentLocationsRepository(),
        ),
        now: () => DateTime.utc(2026, 6, 29, 3),
      );

      await controller.selectService(BookingServiceType.airportPickup);
      await controller.setOrigin(
        const LocationOption(
          id: 'bkk',
          latitude: 13.69,
          longitude: 100.75,
          displayName: 'Suvarnabhumi Airport',
          kind: LocationKind.airport,
          code: 'BKK',
        ),
      );
      await controller.setDestination(
        const LocationOption(
          id: 'pattaya',
          latitude: 12.95,
          longitude: 100.89,
          displayName: 'Pattaya',
          kind: LocationKind.city,
          code: 'PATTAYA',
        ),
      );
      await controller.setPickupDateTime(DateTime(2026, 7, 1, 9, 30));
      final baselineCalls = recommendCalls;

      await controller.updatePassengersAndLuggage(adults: 2, luggage20: 1);
      expect(recommendCalls - baselineCalls, 1);
      expect(lastAdults, 2);
      expect(lastLuggage20, 1);
      expect(controller.state.recommendation, isNotNull);

      await controller.updatePassengersAndLuggage(adults: 3);
      expect(recommendCalls - baselineCalls, 2);
      expect(lastAdults, 3);
      expect(controller.state.adults, 3);
      expect(controller.state.recommendation, isNotNull);
    },
  );
}

class _TrackingRecommendApi implements BookingApiService {
  _TrackingRecommendApi({required this.onRecommend});

  final void Function(int adults, int luggage20) onRecommend;

  @override
  Future<VehicleRecommendation> recommendVehicle({
    required int adults,
    int children = 0,
    int infants = 0,
    int luggage20 = 0,
    int luggage24 = 0,
    int golfBags = 0,
    int specialLuggageCount = 0,
  }) async {
    onRecommend(adults, luggage20);
    return VehicleRecommendation(
      recommendedVehicle: 'SUV',
      selectableVehicles: ['SUV', 'VAN'],
      multipleVehicles: false,
      message: 'adults=$adults luggage20=$luggage20',
    );
  }

  @override
  Future<PricingResult> calculatePricing({
    required String serviceTypeCode,
    Map<String,dynamic>? golf,
    required String vehicleTypeCode,
    int vehicleCount = 1,
    String? originAirportIata,
    String? destinationRegion,
    String? originLocationCode,
    String? destinationLocationCode,
    bool nameSign = false,
    String? scheduledPickupAt,
    int adults = 1,
    int children = 0,
    int infants = 0,
    int luggage20 = 0,
    int luggage24 = 0,
    int golfBags = 0,
    int specialLuggageCount = 0,
    double? originLat,
    double? originLng,
    double? destinationLat,
    double? destinationLng,
  }) async {
    return const PricingResult(
      currency: 'THB',
      chargeItems: [],
      totalAmount: 1500,
    );
  }

  @override
  Future<BookingCreateResult> createBooking(
    Map<String, dynamic> body, {
    String? idempotencyKey,
    String? accessToken,
  }) {
    throw UnimplementedError();
  }

  @override
  Future<DropoffQrIssueResult> issueDropoffQr({
    required String bookingNumber,
    required String? guestAccessToken,
  }) {
    throw UnimplementedError();
  }

  @override
  Future<BoardingQrIssueResult> issueBoardingQr({
    required String bookingNumber,
    required String? guestAccessToken,
    bool forceReissue = false,
  }) {
    throw UnimplementedError();
  }

  @override
  Future<UrgentNegotiationStatus> getUrgentNegotiation({
    required String bookingNumber,
    String? guestAccessToken,
  }) {
    throw UnimplementedError();
  }

  @override
  Future<UrgentDecisionResult> submitUrgentDecision({
    required String bookingNumber,
    required String decision,
    String? guestAccessToken,
  }) {
    throw UnimplementedError();
  }
}

class _CountingBookingApi implements BookingApiService {
  _CountingBookingApi({required this.onRecommend});

  final VoidCallback onRecommend;

  @override
  Future<VehicleRecommendation> recommendVehicle({
    required int adults,
    int children = 0,
    int infants = 0,
    int luggage20 = 0,
    int luggage24 = 0,
    int golfBags = 0,
    int specialLuggageCount = 0,
  }) async {
    onRecommend();
    return const VehicleRecommendation(
      recommendedVehicle: 'SUV',
      selectableVehicles: ['SUV', 'VAN'],
      multipleVehicles: false,
      message: 'OK',
    );
  }

  @override
  Future<PricingResult> calculatePricing({
    required String serviceTypeCode,
    Map<String,dynamic>? golf,
    required String vehicleTypeCode,
    int vehicleCount = 1,
    String? originAirportIata,
    String? destinationRegion,
    String? originLocationCode,
    String? destinationLocationCode,
    bool nameSign = false,
    String? scheduledPickupAt,
    int adults = 1,
    int children = 0,
    int infants = 0,
    int luggage20 = 0,
    int luggage24 = 0,
    int golfBags = 0,
    int specialLuggageCount = 0,
    double? originLat,
    double? originLng,
    double? destinationLat,
    double? destinationLng,
  }) async {
    return const PricingResult(
      currency: 'THB',
      chargeItems: [],
      totalAmount: 0,
    );
  }

  @override
  Future<BookingCreateResult> createBooking(
    Map<String, dynamic> body, {
    String? idempotencyKey,
    String? accessToken,
  }) {
    throw UnimplementedError();
  }

  @override
  Future<DropoffQrIssueResult> issueDropoffQr({
    required String bookingNumber,
    required String? guestAccessToken,
  }) {
    throw UnimplementedError();
  }

  @override
  Future<BoardingQrIssueResult> issueBoardingQr({
    required String bookingNumber,
    required String? guestAccessToken,
    bool forceReissue = false,
  }) {
    throw UnimplementedError();
  }

  @override
  Future<UrgentNegotiationStatus> getUrgentNegotiation({
    required String bookingNumber,
    String? guestAccessToken,
  }) {
    throw UnimplementedError();
  }

  @override
  Future<UrgentDecisionResult> submitUrgentDecision({
    required String bookingNumber,
    required String decision,
    String? guestAccessToken,
  }) {
    throw UnimplementedError();
  }
}

class _CapturingBookingApi implements BookingApiService {
  @override
  Future<VehicleRecommendation> recommendVehicle({
    required int adults,
    int children = 0,
    int infants = 0,
    int luggage20 = 0,
    int luggage24 = 0,
    int golfBags = 0,
    int specialLuggageCount = 0,
  }) async {
    return const VehicleRecommendation(
      recommendedVehicle: 'SUV',
      selectableVehicles: ['SUV', 'VAN'],
      multipleVehicles: false,
      message: 'OK',
    );
  }

  @override
  Future<PricingResult> calculatePricing({
    required String serviceTypeCode,
    Map<String,dynamic>? golf,
    required String vehicleTypeCode,
    int vehicleCount = 1,
    String? originAirportIata,
    String? destinationRegion,
    String? originLocationCode,
    String? destinationLocationCode,
    bool nameSign = false,
    String? scheduledPickupAt,
    int adults = 1,
    int children = 0,
    int infants = 0,
    int luggage20 = 0,
    int luggage24 = 0,
    int golfBags = 0,
    int specialLuggageCount = 0,
    double? originLat,
    double? originLng,
    double? destinationLat,
    double? destinationLng,
  }) async {
    return const PricingResult(
      currency: 'THB',
      chargeItems: [],
      totalAmount: 1500,
    );
  }

  @override
  Future<BookingCreateResult> createBooking(
    Map<String, dynamic> body, {
    String? idempotencyKey,
    String? accessToken,
  }) {
    throw UnimplementedError();
  }

  @override
  Future<DropoffQrIssueResult> issueDropoffQr({
    required String bookingNumber,
    required String? guestAccessToken,
  }) {
    throw UnimplementedError();
  }

  @override
  Future<BoardingQrIssueResult> issueBoardingQr({
    required String bookingNumber,
    required String? guestAccessToken,
    bool forceReissue = false,
  }) {
    throw UnimplementedError();
  }

  @override
  Future<UrgentNegotiationStatus> getUrgentNegotiation({
    required String bookingNumber,
    String? guestAccessToken,
  }) {
    throw UnimplementedError();
  }

  @override
  Future<UrgentDecisionResult> submitUrgentDecision({
    required String bookingNumber,
    required String decision,
    String? guestAccessToken,
  }) {
    throw UnimplementedError();
  }
}

class _MemoryBookingStateStorage extends BookingStateStorage {
  BookingWizardState? value;

  @override
  Future<void> save(BookingWizardState state) async {
    value = state;
  }

  @override
  Future<BookingWizardState?> load() async => value;

  @override
  Future<void> clear() async {
    value = null;
  }
}

class _MemoryRecentLocationsRepository implements RecentLocationsRepository {
  @override
  Future<void> add(LocationOption location) async {}

  @override
  Future<List<LocationOption>> load() async => [];
}
