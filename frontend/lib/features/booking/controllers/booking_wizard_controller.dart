import 'package:flutter/foundation.dart';

import '../../../core/analytics/marketing_attribution_provider.dart';
import '../../account/services/coupon_api_service.dart';
import '../../account/services/mileage_api_service.dart';
import '../models/booking_wizard_steps.dart';
import '../models/airport_shortcuts.dart';
import '../models/pricing_result.dart';
import '../models/booking_wizard_state.dart';
import '../models/booking_complete_review.dart';
import '../models/booking_create_result.dart';
import '../models/location_option.dart';
import '../models/service_type_option.dart';
import '../services/booking_analytics.dart';
import '../services/booking_api_service.dart';
import '../services/booking_state_storage.dart';
import '../services/places_api_service.dart';
import '../services/recent_locations_storage.dart';
import '../utils/pricing_location_params.dart'
    show airportDestinationCodeFromOption;
import '../utils/transitional_messenger_placeholders.dart';
import '../utils/booking_contact_preference.dart';
import '../utils/flight_time_format.dart';

class BookingWizardController extends ChangeNotifier {
  BookingWizardController({
    BookingApiService? apiService,
    BookingStateStorage? storage,
    RecentLocationsStorage? recentLocationsStorage,
    PlacesApiService? placesApiService,
    BookingAnalytics? analytics,
    DateTime Function()? now,
    String placesLanguageCode = 'en',
    CouponApiService? couponApiService,
    MileageApiService? mileageApiService,
  }) : _api = apiService ?? BookingApiService(),
       _storage = storage ?? BookingStateStorage(),
       _recentLocations = recentLocationsStorage ?? RecentLocationsStorage(),
       _placesApi = placesApiService ?? PlacesApiService(),
       _analytics = analytics ?? BookingAnalytics.instance,
       _now = now ?? DateTime.now,
       _placesLanguageCode = placesLanguageCode,
       _couponApi = couponApiService ?? CouponApiService(),
       _mileageApi = mileageApiService ?? MileageApiService();

  final BookingApiService _api;
  final BookingStateStorage _storage;
  final RecentLocationsStorage _recentLocations;
  final PlacesApiService _placesApi;
  final BookingAnalytics _analytics;
  final DateTime Function() _now;
  final String _placesLanguageCode;
  final CouponApiService _couponApi;
  final MileageApiService _mileageApi;

  List<CustomerCouponItem> _availableCoupons = const [];
  bool _loadingCoupons = false;
  int _mileageBalance = 0;
  bool _loadingMileage = false;

  List<CustomerCouponItem> get availableCoupons => _availableCoupons;
  bool get loadingCoupons => _loadingCoupons;
  int get mileageBalance => _mileageBalance;
  bool get loadingMileage => _loadingMileage;

  BookingAnalytics get analytics => _analytics;

  void syncAnalyticsContext({
    required String locale,
    required String deviceType,
  }) {
    final locations = _pricingLocationParams();
    final airportIata = _airportIataForTransfer();
    final attribution =
        MarketingAttributionProvider.snapshotForAnalytics()
            ?.analyticsParams() ??
        const {};
    _analytics.setSessionContext({
      'locale': locale,
      'device_type': deviceType,
      'passenger_count': _state.adults + _state.children + _state.infants,
      'luggage_count':
          _state.luggage20 +
          _state.luggage24 +
          _state.golfBags +
          _state.specialLuggageCount,
      if (_state.serviceType != null)
        'route_type': BookingAnalytics.routeTypeFor(_state.serviceType),
      if (_state.selectedVehicle != null)
        'vehicle_type': _state.selectedVehicle,
      if (locations['originLocationCode'] != null)
        'origin_location_code': locations['originLocationCode'],
      if (locations['destinationLocationCode'] != null)
        'destination_location_code': locations['destinationLocationCode'],
      if (airportIata != null) 'origin_airport_iata': airportIata,
      ...attribution,
    });
  }

  bool pickupTimeInputValid = true;
  void setPickupTimeInputValid(bool valid) {
    if (pickupTimeInputValid == valid) return;
    pickupTimeInputValid = valid;
    notifyListeners();
  }

  int _originGeneration = 0;
  int _destinationGeneration = 0;
  bool routeNeedsReview = false;
  BookingWizardState _state = const BookingWizardState();
  bool _isLoading = false;
  String? _submitIdempotencyKey;
  String? _submitLocale;
  bool _isSubmitting = false;
  bool _isInitialized = false;
  bool _returnToReview = false;
  int _recommendationGeneration = 0;
  int _pricingGeneration = 0;

  BookingWizardState get state => _state;
  bool get isLoading => _isLoading;
  bool get isSubmitting => _isSubmitting;
  bool get isInitialized => _isInitialized;

  /// Marks the controller ready for widget tests that inject a preconfigured instance.
  @visibleForTesting
  void markInitializedForTest() {
    _isInitialized = true;
    notifyListeners();
  }

  static const validationSteps = BookingWizardSteps.validationSteps;
  static const preConfirmationSteps = BookingWizardSteps.preConfirmationSteps;

  bool get returnToReview => _returnToReview;

  static const vehicleTierOrder = [
    'SEDAN',
    'SUV',
    'VIP_SUV',
    'VAN',
    'VIP_VAN',
    'LUXURY',
  ];

  static const customerHiddenVehicleCodes = {'VIP_SUV', 'VIP_VAN', 'LUXURY'};

  static List<String> get customerVehicleTierOrder => vehicleTierOrder
      .where((code) => !customerHiddenVehicleCodes.contains(code))
      .toList(growable: false);

  bool _isCustomerVisibleVehicle(String? vehicleCode) {
    return vehicleCode != null &&
        !customerHiddenVehicleCodes.contains(vehicleCode);
  }

  void _sanitizeCustomerVehicleSelection() {
    if (!_isCustomerVisibleVehicle(_state.selectedVehicle)) {
      _state = _state.copyWith(clearSelectedVehicle: true, clearPricing: true);
      return;
    }

    final selected = _state.selectedVehicle;
    final recommendation = _state.recommendation;
    if (selected == null || recommendation == null) return;

    if (!recommendation.selectableVehicles.contains(selected) ||
        !isVehicleEnabled(selected)) {
      _state = _state.copyWith(clearSelectedVehicle: true, clearPricing: true);
    }
  }

  static const Map<String, String> _knownAirportIataByText = {
    'BKK': 'BKK',
    'SUVARNABHUMI': 'BKK',
    'สุวรรณภูมิ': 'BKK',
    'スワンナプーム': 'BKK',
    '素万那普': 'BKK',
    'DMK': 'DMK',
    'DON MUEANG': 'DMK',
    'DON MUANG': 'DMK',
    'ดอนเมือง': 'DMK',
    'ドンムアン': 'DMK',
    '廊曼': 'DMK',
    'HKT': 'HKT',
    'PHUKET AIRPORT': 'HKT',
    'CNX': 'CNX',
    'CHIANG MAI AIRPORT': 'CNX',
    'UTP': 'UTP',
    'U-TAPAO': 'UTP',
    'UTAPAO': 'UTP',
  };

  static const Map<String, String> _knownLocationCodeByText = {
    'PATTAYA': 'PATTAYA',
    '파타야': 'PATTAYA',
    'เมืองพัทยา': 'PATTAYA',
    'พัทยา': 'PATTAYA',
    '芭堤雅': 'PATTAYA',
    'パタヤ': 'PATTAYA',
    'パッタヤ': 'PATTAYA',
    'BANGKOK': 'BANGKOK',
    '방콕': 'BANGKOK',
    'กรุงเทพ': 'BANGKOK',
    'กรุงเทพมหานคร': 'BANGKOK',
    '曼谷': 'BANGKOK',
    'バンコク': 'BANGKOK',
    'HUA_HIN': 'HUA_HIN',
    'HUAHIN': 'HUA_HIN',
    'หัวหิน': 'HUA_HIN',
    '华欣': 'HUA_HIN',
    'フアヒン': 'HUA_HIN',
    '후아힌': 'HUA_HIN',
    'RAYONG': 'RAYONG',
    'ระยอง': 'RAYONG',
    '罗勇': 'RAYONG',
    'ラヨン': 'RAYONG',
    '라용': 'RAYONG',
    'AYUTTHAYA': 'AYUTTHAYA',
    'อยุธยา': 'AYUTTHAYA',
    '大城': 'AYUTTHAYA',
    'アユタヤ': 'AYUTTHAYA',
    '아유타야': 'AYUTTHAYA',
  };

  Future<void> initialize({
    BookingServiceType? initialServiceType,
    bool freshEntry = false,
  }) async {
    if (freshEntry) await _storage.clear();
    entryServiceCollapsed = initialServiceType != null;
    final restored = await _storage.load();
    if (restored != null) {
      final serviceChanged =
          initialServiceType != null &&
          initialServiceType != restored.serviceType;
      final migratedStep = serviceChanged
          ? BookingWizardSteps.route
          : safeEntryStep(restored, restored.step);
      _state = restored.copyWith(
        step: migratedStep,
        pickupTime: _normalizePickupTime(restored.pickupTime),
        clearRecommendation: true,
        clearPricing: true,
        clearError: true,
      );
      _sanitizeCustomerVehicleSelection();
      if (!_hasSelectablePickupDateTime()) {
        _state = _state.copyWith(clearPickupDateTime: true);
      }
      if (serviceChanged) {
        _state = _state.copyWith(
          step: BookingWizardSteps.route,
          serviceType: initialServiceType,
          clearOrigin: true,
          clearDestination: true,
          clearRecommendation: true,
          clearSelectedVehicle: true,
          clearPricing: true,
          clearError: true,
          flightNumber: '',
          clearFlightDeparture: true,
          flightDate: '',
          clearPickupDateTime:
              initialServiceType == BookingServiceType.airportPickup,
        );
      }
    } else {
      _state = _state.copyWith(serviceType: initialServiceType);
      if (initialServiceType != BookingServiceType.airportPickup) {
        await _seedDefaultPickupDateTime();
      }
    }
    await _persist();
    _isInitialized = true;
    await syncDerivedData();
    notifyListeners();
  }

  /// Keeps restored or prefilled navigation behind the first incomplete step.
  ///
  /// This deliberately checks persisted user input rather than derived pricing
  /// and recommendation objects, which are cleared and recalculated on restore.
  int safeEntryStep(BookingWizardState state, int requestedStep) {
    final requested = BookingWizardSteps.clampStep(requestedStep);
    final routeComplete =
        state.serviceType != null &&
        state.origin?.isInThailand == true &&
        state.destination?.isInThailand == true &&
        !_isSamePlace(state.origin, state.destination) &&
        _golfComplete(state);
    if (!routeComplete) return BookingWizardSteps.route;

    final pickup = pickupDateTimeFrom(state.pickupDate, state.pickupTime);
    if (pickup == null || !isPickupSelectable(pickup)) {
      return requested < BookingWizardSteps.schedule
          ? requested
          : BookingWizardSteps.schedule;
    }

    final vehicleComplete =
        state.adults >= 1 &&
        (!state.nameSign || (state.nameSignText?.trim().isNotEmpty ?? false)) &&
        state.selectedVehicle != null;
    if (!vehicleComplete) {
      return requested < BookingWizardSteps.vehicle
          ? requested
          : BookingWizardSteps.vehicle;
    }

    final customerComplete = _isContactPreferenceValidFor(state);
    if (!customerComplete) {
      return requested < BookingWizardSteps.customer
          ? requested
          : BookingWizardSteps.customer;
    }
    return requested;
  }

  bool _hasSelectablePickupDateTime() {
    final selected = selectedPickupDateTime();
    return pickupTimeInputValid &&
        selected != null &&
        isPickupSelectable(selected);
  }

  Future<void> _seedDefaultPickupDateTime() async {
    final initialPickup = defaultPickupDateTime();
    _state = _state.copyWith(
      pickupDate: formatDate(initialPickup),
      pickupTime: formatTime(initialPickup),
    );
    await _persist();
  }

  Future<void> _persist() async {
    await _storage.save(_state);
  }

  void _setLoading(bool value) {
    _isLoading = value;
    notifyListeners();
  }

  Future<void> selectService(BookingServiceType type) async {
    _invalidateSubmitIdempotencyKey();
    _state = _state.copyWith(
      serviceType: type,
      clearOrigin: true,
      clearDestination: true,
      clearRecommendation: true,
      clearPricing: true,
      clearError: true,
      flightNumber: '',
          clearFlightDeparture: true,
      flightDate: '',
      clearPickupDateTime: type == BookingServiceType.airportPickup,
    );
    if (type != BookingServiceType.airportPickup &&
        !_hasSelectablePickupDateTime()) {
      final initialPickup = defaultPickupDateTime();
      _state = _state.copyWith(
        pickupDate: formatDate(initialPickup),
        pickupTime: formatTime(initialPickup),
      );
    }
    await _persist();
    notifyListeners();
    await syncDerivedData();
  }

  Future<void> applyRoutePrefill({
    required BookingServiceType serviceType,
    required LocationOption origin,
    required LocationOption destination,
    required int initialStep,
    BookingWizardState? returnSeed,
  }) async {
    if (initialStep < 0 || initialStep >= BookingWizardState.stepCount) {
      return;
    }
    _invalidateSubmitIdempotencyKey();
    final prefilled = (returnSeed ?? const BookingWizardState()).copyWith(
      serviceType: serviceType,
      origin: origin,
      destination: destination,
    );
    _state = prefilled.copyWith(step: safeEntryStep(prefilled, initialStep));
    if (returnSeed == null && serviceType != BookingServiceType.airportPickup) {
      await _seedDefaultPickupDateTime();
    } else {
      await _persist();
    }
    await _recentLocations.add(origin);
    await _recentLocations.add(destination);
    _isInitialized = true;
    notifyListeners();
    await syncDerivedData();
  }

  Future<void> setGolf(Map<String, dynamic> selection) async {
    _invalidateSubmitIdempotencyKey();
    _pricingGeneration++;
    _state = _state.copyWith(
      golf: selection,
      clearPricing: true,
      clearError: true,
    );
    await _persist();
    notifyListeners();
  }

  Future<void> selectGolfCourse(
    Map<String, dynamic> selection,
    Map<String, dynamic>? course,
  ) async {
    final previousType = _state.golf?['tripType'];
    var origin = _state.origin;
    var destination = _state.destination;
    LocationOption? selectedCourse;
    if (course != null) {
      final option = LocationOption(
        id: 'golf:${course['id']}',
        displayName: course['name'].toString(),
        kind: LocationKind.golf,
        code: 'GOLF_${course['id']}',
        name: course['name'].toString(),
        address: course['name'].toString(),
        latitude: (course['lat'] as num).toDouble(),
        longitude: (course['lng'] as num).toDouble(),
      );
      if (selection['tripType'] == 'RETURN') {
        if (previousType != 'RETURN' &&
            origin?.kind != LocationKind.golf &&
            origin != null) {
          destination = origin;
        }
        origin = option;
      } else {
        if (previousType == 'RETURN' &&
            destination?.kind != LocationKind.golf &&
            destination != null) {
          origin = destination;
        }
        destination = option;
      }
      selectedCourse = option;
    }
    // Commit the selected package and both endpoints before any async work.
    // An older recommendation must never restore an earlier course selection.
    _invalidateSubmitIdempotencyKey();
    _recommendationGeneration++;
    _pricingGeneration++;
    _isLoading = false;
    _state = _state.copyWith(
      golf: selection,
      origin: origin,
      destination: destination,
      clearOrigin: origin == null,
      clearDestination: destination == null,
      clearRecommendation: true,
      clearPricing: true,
      clearError: true,
    );
    notifyListeners();
    await _persist();
    if (selectedCourse != null) await _recentLocations.add(selectedCourse);
    await syncDerivedData();
  }

  bool _golfComplete(BookingWizardState state) =>
      state.serviceType != BookingServiceType.golfTransfer ||
      (state.golf?['courseId'] is int &&
          [
            'ROUND_TRIP',
            'OUTBOUND',
            'RETURN',
          ].contains(state.golf?['tripType']) &&
          (state.golf?['tripType'] != 'ROUND_TRIP' ||
              [18, 27, 36].contains(state.golf?['holes'])));

  Future<void> swapOriginDestination() async {
    final origin = _state.origin;
    final destination = _state.destination;
    if (origin == null && destination == null) return;
    _invalidateSubmitIdempotencyKey();
    _state = _state.copyWith(
      origin: destination,
      destination: origin,
      clearRecommendation: true,
      clearPricing: true,
      clearError: true,
    );
    await _persist();
    notifyListeners();
    await syncDerivedData();
  }

  bool get isSameOriginDestination =>
      _isSamePlace(_state.origin, _state.destination);

  bool _isSamePlace(LocationOption? a, LocationOption? b) {
    if (a == null || b == null) return false;
    if (a.id == b.id) return true;
    final aPlaceId = a.placeId;
    final bPlaceId = b.placeId;
    if (aPlaceId != null && aPlaceId.isNotEmpty && aPlaceId == bPlaceId) {
      return true;
    }
    final aLat = a.latitude;
    final aLng = a.longitude;
    final bLat = b.latitude;
    final bLng = b.longitude;
    if (aLat != null && aLng != null && bLat != null && bLng != null) {
      const epsilon = 0.0001;
      if ((aLat - bLat).abs() < epsilon && (aLng - bLng).abs() < epsilon) {
        return true;
      }
    }
    final aCode = a.code;
    if (aCode != null &&
        aCode.isNotEmpty &&
        aCode == b.code &&
        a.kind == b.kind) {
      return true;
    }
    return false;
  }

  Future<void> invalidateRouteLocation({required bool origin}) async {
    routeNeedsReview = true;
    _invalidateSubmitIdempotencyKey();
    _pricingGeneration++;
    _recommendationGeneration++;
    if (origin) {
      _originGeneration++;
    } else {
      _destinationGeneration++;
    }
    _isLoading = false;
    _state = _state.copyWith(
      clearOrigin: origin,
      clearDestination: !origin,
      clearRecommendation: true,
      clearPricing: true,
      clearError: true,
    );
    vehiclePrices.clear();
    await _persist();
    notifyListeners();
  }

  Future<void> setOrigin(LocationOption location) async {
    final generation = ++_originGeneration;
    final resolved = await _resolveLocationCoordinates(location);
    if (generation != _originGeneration) return;
    _recommendationGeneration++;
    _pricingGeneration++;
    _isLoading = false;
    if (_state.pickupDate != null) routeNeedsReview = true;
    _invalidateSubmitIdempotencyKey();
    _state = _state.copyWith(
      origin: resolved,
      clearRecommendation: true,
      clearPricing: true,
      clearError: true,
    );
    await _recentLocations.add(resolved);
    await _persist();
    notifyListeners();
    await syncDerivedData();
  }

  Future<void> setDestination(LocationOption location) async {
    final generation = ++_destinationGeneration;
    final resolved = await _resolveLocationCoordinates(location);
    if (generation != _destinationGeneration) return;
    _recommendationGeneration++;
    _pricingGeneration++;
    _isLoading = false;
    if (_state.pickupDate != null) routeNeedsReview = true;
    _invalidateSubmitIdempotencyKey();
    _state = _state.copyWith(
      destination: resolved,
      clearRecommendation: true,
      clearPricing: true,
      clearError: true,
    );
    await _recentLocations.add(resolved);
    await _persist();
    notifyListeners();
    await syncDerivedData();
  }

  Future<LocationOption> _resolveLocationCoordinates(
    LocationOption location,
  ) async {
    if (_state.serviceType != BookingServiceType.cityTransfer) {
      return location;
    }
    if (location.hasCoordinates) {
      return location;
    }
    final placeId = location.placeId;
    if (placeId == null || placeId.isEmpty) {
      return location;
    }
    try {
      final details = await _placesApi.getPlaceDetails(
        placeId: placeId,
        language: _placesLanguageCode,
      );
      return LocationOption.fromPlaceDetails(details);
    } catch (_) {
      return location;
    }
  }

  DateTime _bangkokWallTime(DateTime value) {
    return DateTime(
      value.year,
      value.month,
      value.day,
      value.hour,
      value.minute,
      value.second,
      value.millisecond,
      value.microsecond,
    );
  }

  DateTime thailandNow() {
    final adjusted = _now().toUtc().add(const Duration(hours: 7));
    return _bangkokWallTime(adjusted);
  }

  DateTime minimumPickupDateTime() => thailandNow();

  DateTime earliestSelectablePickupDateTime() => thailandNow();

  DateTime maximumUrgentPickupDateTime() {
    return thailandNow().add(const Duration(hours: 2));
  }

  DateTime defaultPickupDateTime() {
    return thailandNow().add(const Duration(minutes: 30));
  }

  bool isStandardPickupAllowed(DateTime value) {
    return !_bangkokWallTime(value).isBefore(minimumPickupDateTime());
  }

  bool isUrgentPickupWindow(DateTime? value) => false;

  bool isUrgentPickupWindowSelected() {
    return isUrgentPickupWindow(selectedPickupDateTime());
  }

  bool isPickupSelectable(DateTime value) {
    return isStandardPickupAllowed(value) || isUrgentPickupWindow(value);
  }

  String formatDate(DateTime value) {
    final y = value.year.toString().padLeft(4, '0');
    final m = value.month.toString().padLeft(2, '0');
    final d = value.day.toString().padLeft(2, '0');
    return '$y-$m-$d';
  }

  String formatTime(DateTime value) {
    final h = value.hour.toString().padLeft(2, '0');
    final m = value.minute.toString().padLeft(2, '0');
    return '$h:$m';
  }

  String? _normalizePickupTime(String? value) {
    if (value == null) return null;
    final trimmed = value.trim();
    final match = RegExp(
      r'^(\d{1,2}):(\d{2})(?:\s*(.*))?$',
    ).firstMatch(trimmed);
    if (match == null) return value;

    final rawHour = int.tryParse(match.group(1)!);
    final minute = int.tryParse(match.group(2)!);
    if (rawHour == null || minute == null || minute < 0 || minute > 59) {
      return value;
    }

    final suffix = (match.group(3) ?? '').trim().toLowerCase();
    var hour = rawHour;
    if (suffix.isNotEmpty) {
      final isPm =
          suffix.contains('pm') ||
          suffix.contains('오후') ||
          suffix.contains('午後') ||
          suffix.contains('下午');
      final isAm =
          suffix.contains('am') ||
          suffix.contains('오전') ||
          suffix.contains('午前') ||
          suffix.contains('上午');
      if (!isPm && !isAm) return value;
      if (rawHour < 1 || rawHour > 12) return value;
      hour = rawHour % 12;
      if (isPm) hour += 12;
    } else if (hour < 0 || hour > 23) {
      return value;
    }

    return '${hour.toString().padLeft(2, '0')}:${minute.toString().padLeft(2, '0')}';
  }

  DateTime? pickupDateTimeFrom(String? date, String? time) {
    if (date == null || time == null) return null;
    final dateParts = date.split('-').map(int.tryParse).toList();
    final timeParts = time.split(':').map(int.tryParse).toList();
    if (dateParts.length != 3 || timeParts.length != 2) return null;
    if (dateParts.any((part) => part == null) ||
        timeParts.any((part) => part == null)) {
      return null;
    }
    return DateTime(
      dateParts[0]!,
      dateParts[1]!,
      dateParts[2]!,
      timeParts[0]!,
      timeParts[1]!,
    );
  }

  DateTime pickupDateTimeForPicker() {
    final selected = selectedPickupDateTime();
    if (selected != null) return selected;

    final fallback = defaultPickupDateTime();
    final date = pickupDateTimeFrom(_state.pickupDate, '00:00');
    if (date == null) return fallback;
    return DateTime(
      date.year,
      date.month,
      date.day,
      fallback.hour,
      fallback.minute,
    );
  }

  DateTime? selectedPickupDateTime() {
    return pickupDateTimeFrom(_state.pickupDate, _state.pickupTime);
  }

  String? scheduledPickupAtIso() {
    final selected = selectedPickupDateTime();
    if (selected == null) return null;
    return serializeThailandPickupAt(selected);
  }

  String? scheduledPickupAtIsoFor(BookingWizardState state) {
    final selected = pickupDateTimeFrom(state.pickupDate, state.pickupTime);
    if (selected == null) return null;
    return serializeThailandPickupAt(selected);
  }

  String serializeThailandPickupAt(DateTime value) {
    final thailandWallTime = value.isUtc
        ? value.add(const Duration(hours: 7))
        : value;
    return '${formatDate(thailandWallTime)}T${formatTime(thailandWallTime)}:00+07:00';
  }

  bool isPickupDateTimeAllowed(DateTime value) {
    return isPickupSelectable(value);
  }

  Future<bool> setPickupDateTime(DateTime value) async {
    final bangkokValue = _bangkokWallTime(value);
    final today = DateTime(
      thailandNow().year,
      thailandNow().month,
      thailandNow().day,
    );
    if (bangkokValue.isBefore(today)) {
      _state = _state.copyWith(errorMessage: 'pickup_date_past');
      await _persist();
      notifyListeners();
      return false;
    }
    if (!isPickupSelectable(bangkokValue)) {
      _state = _state.copyWith(
        errorMessage: bangkokValue.isBefore(thailandNow())
            ? 'pickup_date_past'
            : 'pickup_time_minimum',
      );
      await _persist();
      notifyListeners();
      return false;
    }
    _invalidateSubmitIdempotencyKey();
    _state = _state.copyWith(
      pickupDate: formatDate(bangkokValue),
      pickupTime: formatTime(bangkokValue),
      clearPricing: true,
      clearError: true,
    );
    await _persist();
    notifyListeners();
    await syncDerivedData();
    return true;
  }

  Future<List<LocationOption>> loadRecentLocations() {
    return _recentLocations.load();
  }

  Future<void> updatePassengersAndLuggage({
    int? adults,
    int? children,
    int? infants,
    int? luggage20,
    int? luggage24,
    int? golfBags,
    int? specialLuggageCount,
    bool? nameSign,
    String? nameSignText,
    bool? preferFemaleDriver,
  }) async {
    final affectsRecommendationOrPricing =
        adults != null ||
        children != null ||
        infants != null ||
        luggage20 != null ||
        luggage24 != null ||
        golfBags != null ||
        specialLuggageCount != null ||
        nameSign != null;
    _state = _state.copyWith(
      adults: adults,
      children: children,
      infants: infants,
      luggage20: luggage20,
      luggage24: luggage24,
      golfBags: golfBags,
      specialLuggageCount: specialLuggageCount,
      nameSign: nameSign,
      nameSignText: nameSignText,
      preferFemaleDriver: preferFemaleDriver,
      clearRecommendation: affectsRecommendationOrPricing,
      clearPricing: affectsRecommendationOrPricing,
      clearError: true,
    );
    if (affectsRecommendationOrPricing) {
      _invalidateSubmitIdempotencyKey();
      _recommendationGeneration += 1;
      _pricingGeneration += 1;
    }
    await _persist();
    if (affectsRecommendationOrPricing && canLoadRecommendation()) {
      _setLoading(true);
    }
    notifyListeners();
    if (affectsRecommendationOrPricing && canLoadRecommendation()) {
      await loadRecommendation();
    }
  }

  Future<void> updateCustomerInfo({
    String? name,
    String? email,
    String? phone,
    String? countryCode,
    String? messengerType,
    String? messengerId,
    String? additionalRequests,
    String? flightNumber,
    String? flightDate,
  }) async {
    _state = _state.copyWith(
      customerName: name,
      customerEmail: email,
      customerPhone: phone,
      customerCountryCode: countryCode,
      messengerType: messengerType,
      messengerId: messengerId,
      additionalRequests: additionalRequests,
      flightNumber: flightNumber,
      clearFlightDeparture: (flightNumber != null && _normalizeFlightNumber(flightNumber) != _normalizeFlightNumber(_state.flightNumber)) || (flightDate != null && flightDate != _state.flightDate),
      flightDate: flightDate,
      clearError: true,
    );
    await _persist();
    notifyListeners();
  }

  Future<bool> setPickupTime({required int hour24, required int minute}) async {
    pickupTimeInputValid = true;
    final base = pickupDateTimeForPicker();
    return setPickupDateTime(
      DateTime(base.year, base.month, base.day, hour24, minute),
    );
  }

  Future<void> applyCustomerContactDefaults({
    required String languageCode,
    String? authProvider,
    String? profileName,
    String? profilePhone,
  }) async {
    final changes = <String, String>{};
    if (_state.customerName.trim().isEmpty &&
        (profileName ?? '').trim().isNotEmpty) {
      changes['name'] = profileName!.trim();
    }
    if (BookingContactPreference.normalize(_state.messengerType) ==
        BookingContactPreference.sms) {
      changes['messengerType'] = BookingContactPreference.whatsapp;
    } else if (_state.messengerType.trim().isEmpty) {
      changes['messengerType'] = BookingContactPreference.defaultFor(
        languageCode: languageCode,
        authProvider: authProvider,
      );
    }
    if (_state.customerCountryCode.trim().isEmpty) {
      changes['countryCode'] = BookingContactPreference.defaultDialCode(
        languageCode,
      );
    }
    final selectedType =
        changes['messengerType'] ??
        BookingContactPreference.normalize(_state.messengerType);
    if (BookingContactPreference.requiresPhone(selectedType) &&
        _state.customerPhone.trim().isEmpty &&
        (profilePhone ?? '').trim().isNotEmpty) {
      changes['phone'] = profilePhone!.trim();
      if (BookingContactPreference.usesPhone(selectedType)) {
        changes['messengerId'] = _normalizedPhone(
          profilePhone,
          changes['countryCode'] ?? _state.customerCountryCode,
        );
      }
    }
    if (changes.isEmpty) return;
    await updateCustomerInfo(
      name: changes['name'],
      phone: changes['phone'],
      countryCode: changes['countryCode'],
      messengerType: changes['messengerType'],
      messengerId: changes['messengerId'],
    );
  }

  String _normalizedPhone(String value, String dialCode) {
    return BookingContactPreference.normalizeBookingPhone(dialCode, value);
  }

  Future<void> updateContactType(String type) async {
    final normalized = BookingContactPreference.normalize(type);
    final countryCode = normalized == BookingContactPreference.kakao
        ? '+82'
        : _state.customerCountryCode;
    final phone = _normalizedPhone(_state.customerPhone, countryCode);
    await updateCustomerInfo(
      messengerType: normalized,
      countryCode: countryCode,
      messengerId: BookingContactPreference.usesPhone(normalized) ? phone : '',
    );
  }

  Future<void> updateContactPhone(String value) async {
    final type = BookingContactPreference.normalize(_state.messengerType);
    final normalized = _normalizedPhone(value, _state.customerCountryCode);
    await updateCustomerInfo(
      phone: value,
      messengerId: BookingContactPreference.usesPhone(type) ? normalized : null,
    );
  }

  Future<void> updateContactDialCode(String value) async {
    final type = BookingContactPreference.normalize(_state.messengerType);
    final normalized = _normalizedPhone(_state.customerPhone, value);
    await updateCustomerInfo(
      countryCode: value,
      messengerId: BookingContactPreference.usesPhone(type) ? normalized : null,
    );
  }

  Future<bool> setPickupDate(DateTime value) async {
    final date = DateTime(value.year, value.month, value.day);
    final today = thailandNow();
    final todayDate = DateTime(today.year, today.month, today.day);
    if (date.isBefore(todayDate)) {
      _state = _state.copyWith(errorMessage: 'pickup_date_past');
      await _persist();
      notifyListeners();
      return false;
    }
    final formattedDate = formatDate(date);
    final combined = pickupDateTimeFrom(formattedDate, _state.pickupTime);
    final isValid = combined == null || isPickupSelectable(combined);
    final errorKey = combined != null && !isValid
        ? (combined.isBefore(thailandNow())
              ? 'pickup_date_past'
              : 'pickup_time_minimum')
        : null;

    _invalidateSubmitIdempotencyKey();
    _state = _state.copyWith(
      pickupDate: formattedDate,
      clearPricing: true,
      errorMessage: errorKey,
      clearError: errorKey == null,
    );
    await _persist();
    notifyListeners();
    if (combined != null && isValid) {
      await syncDerivedData();
    }
    return isValid;
  }

  Future<bool> applyConfirmedFlight({
    required String flightNumber,
    required String flightDate,
    Map<String,dynamic>? departure,
    required String? arrivalAirportCode,
    required String? arrivalTimestamp,
    int pickupDelayMinutes = 50,
  }) async {
    final airport = AirportShortcuts.byCode(arrivalAirportCode);
    final arrivalBangkok = FlightTimeFormat.bangkokWallClock(arrivalTimestamp);
    if (airport == null || arrivalBangkok == null) return false;

    final pickupBangkok = arrivalBangkok.add(
      Duration(minutes: pickupDelayMinutes),
    );
    if (!isPickupSelectable(pickupBangkok)) return false;

    _invalidateSubmitIdempotencyKey();
    _state = _state.copyWith(
      origin: airport,
      pickupDate: formatDate(pickupBangkok),
      pickupTime: formatTime(pickupBangkok),
      flightNumber: flightNumber.trim().toUpperCase(),
      flightDeparture: departure,
      clearFlightDeparture: departure == null,
      flightDate: flightDate,
      clearRecommendation: true,
      clearSelectedVehicle: true,
      clearPricing: true,
      clearError: true,
    );
    await _recentLocations.add(airport);
    await _persist();
    notifyListeners();
    await syncDerivedData();
    return true;
  }

  String _normalizeFlightNumber(String value) {
    final compact = value.trim().replaceAll(RegExp(r'\s+'), '').toUpperCase();
    return compact.replaceFirstMapped(
      RegExp(r'^([A-Z0-9]{2}|[A-Z]{3})-(?=\d)'),
      (match) => match.group(1)!,
    );
  }

  Map<String, dynamic> _placePayload(LocationOption? location) {
    if (location == null) return {};
    return {
      'address': location.address ?? location.displayName,
      'placeId': location.placeId,
      'lat': location.latitude,
      'lng': location.longitude,
      'name': location.name,
    };
  }

  String? _airportIataForTransfer() {
    final service = _state.serviceType;
    if (service == BookingServiceType.airportPickup &&
        _state.origin?.kind == LocationKind.airport) {
      return _state.origin?.code;
    }
    if (service == BookingServiceType.airportDropoff &&
        _state.destination?.kind == LocationKind.airport) {
      return _state.destination?.code;
    }
    return null;
  }

  Map<String, String> _optionalPersistableCustomerMessengerFields() {
    final messengerType =
        TransitionalMessengerPlaceholders.sanitizeMessengerTypeField(
          _state.messengerType,
        );
    final messengerId =
        TransitionalMessengerPlaceholders.sanitizeMessengerIdField(
          _state.messengerId,
        );
    return {
      if (messengerType.isNotEmpty) 'messengerType': messengerType,
      if (messengerId.isNotEmpty) 'messengerId': messengerId,
    };
  }

  Map<String, dynamic> buildCreatePayload({String bookingMode = 'STANDARD'}) {
    final locations = _pricingLocationParams();
    final airportIata = _airportIataForTransfer();
    final scheduledPickupAt = scheduledPickupAtIso();
    if (scheduledPickupAt == null) {
      throw StateError('Pickup date and time are required');
    }

    final attribution =
        MarketingAttributionProvider.snapshotForBooking()?.toApiJson() ?? {};

    return {
      'bookingMode': bookingMode,
      'expectedSpecialPeriodSurcharge': _state.pricing?.chargeItems.where((i)=>i.chargeType=='SEASON_SURCHARGE').fold<num>(0,(s,i)=>s+i.amount) ?? 0,
      if (_state.serviceType == BookingServiceType.golfTransfer &&
          _state.golf != null)
        'golf': _state.golf,
      'serviceTypeCode': _state.serviceType!.apiCode,
      'vehicleTypeCode': _state.selectedVehicle!,
      'vehicleCount': 1,
      'origin': _placePayload(_state.origin),
      'destination': _placePayload(_state.destination),
      if (locations['originAirportIata'] != null)
        'originAirportIata': locations['originAirportIata'],
      if (locations['destinationRegion'] != null)
        'destinationRegion': locations['destinationRegion'],
      if (locations['originLocationCode'] != null)
        'originLocationCode': locations['originLocationCode'],
      if (locations['destinationLocationCode'] != null)
        'destinationLocationCode': locations['destinationLocationCode'],
      'scheduledPickupAt': scheduledPickupAt,
      'passengers': {
        'adults': _state.adults,
        'children': _state.children,
        'infants': _state.infants,
      },
      'luggage': {
        'carriers20Inch': _state.luggage20,
        'carriers24InchPlus': _state.luggage24,
        'golfBags': _state.golfBags,
        'specialLuggageCount': _state.specialLuggageCount,
      },
      'options': {
        'nameSign': _state.nameSign,
        if (_state.nameSign) 'nameSignText': _state.nameSignText?.trim(),
        'preferFemaleDriver': _state.preferFemaleDriver,
      },
      if (airportIata != null)
        'transfer': {
          'airportIata': airportIata,
          if (_state.serviceType == BookingServiceType.airportPickup &&
              _state.flightNumber.trim().isNotEmpty)
            'flightNumber': _normalizeFlightNumber(_state.flightNumber),
          if (_state.flightNumber.trim().isNotEmpty && _state.flightDeparture != null)
            'departure': _state.flightDeparture,
        },
      'customer': {
        'name': _state.customerName.trim(),
        if (_state.customerEmail.trim().isNotEmpty)
          'email': _state.customerEmail.trim(),
        'phone':
            _normalizedPhone(
              _state.customerPhone,
              _state.customerCountryCode,
            ).isEmpty
            ? null
            : _normalizedPhone(
                _state.customerPhone,
                _state.customerCountryCode,
              ),
        ..._optionalPersistableCustomerMessengerFields(),
      },
      'payment': {
        'method': _state.paymentMethod,
        if (_state.paymentMethod == 'BANK_TRANSFER')
          'transferCurrency': _state.paymentCurrency,
      },
      if (_state.additionalRequests.trim().isNotEmpty)
        'additionalRequests': _state.additionalRequests.trim(),
      if (attribution.isNotEmpty) 'marketingAttribution': attribution,
      if (_state.selectedCouponId != null) 'couponId': _state.selectedCouponId,
      if (_state.mileageAmountToUse > 0)
        'mileageAmount': _state.mileageAmountToUse,
    };
  }

  CustomerCouponItem? selectedCoupon() {
    final selectedId = _state.selectedCouponId;
    if (selectedId == null) return null;
    for (final coupon in _availableCoupons) {
      if (coupon.id == selectedId) return coupon;
    }
    return null;
  }

  num? estimatedTotalAfterCoupon() {
    final pricing = _state.pricing;
    if (pricing == null) return null;
    final coupon = selectedCoupon();
    if (coupon == null) return pricing.totalAmount;
    final discount = coupon.discountAmount > pricing.totalAmount
        ? pricing.totalAmount
        : coupon.discountAmount;
    return pricing.totalAmount - discount;
  }

  num? appliedCouponDiscount() {
    final pricing = _state.pricing;
    final coupon = selectedCoupon();
    if (pricing == null || coupon == null) return null;
    final discount = coupon.discountAmount > pricing.totalAmount
        ? pricing.totalAmount
        : coupon.discountAmount;
    return discount > 0 ? discount : null;
  }

  Future<void> loadAvailableCoupons({String? accessToken}) async {
    if (accessToken == null || accessToken.trim().isEmpty) {
      _availableCoupons = const [];
      _state = _state.copyWith(clearSelectedCoupon: true);
      notifyListeners();
      return;
    }

    _loadingCoupons = true;
    notifyListeners();
    try {
      final coupons = await _couponApi.listCoupons();
      _availableCoupons = coupons.where((item) => item.isAvailable).toList();
      if (_state.selectedCouponId != null &&
          !_availableCoupons.any(
            (item) => item.id == _state.selectedCouponId,
          )) {
        _state = _state.copyWith(clearSelectedCoupon: true);
      }
    } catch (_) {
      _availableCoupons = const [];
      _state = _state.copyWith(clearSelectedCoupon: true);
    } finally {
      _loadingCoupons = false;
      notifyListeners();
    }
  }

  void selectCoupon(int? couponId) {
    _state = _state.copyWith(
      selectedCouponId: couponId,
      clearSelectedCoupon: couponId == null,
    );
    notifyListeners();
  }

  Future<void> loadMileageBalance({String? accessToken}) async {
    if (accessToken == null || accessToken.trim().isEmpty) {
      _mileageBalance = 0;
      _state = _state.copyWith(mileageAmountToUse: 0);
      notifyListeners();
      return;
    }
    _loadingMileage = true;
    notifyListeners();
    try {
      final result = await _mileageApi.getMileageBalance();
      _mileageBalance = result.balance;
      if (_state.mileageAmountToUse > maxMileageUsable()) {
        _state = _state.copyWith(mileageAmountToUse: maxMileageUsable());
      }
    } catch (_) {
      _mileageBalance = 0;
      _state = _state.copyWith(mileageAmountToUse: 0);
    } finally {
      _loadingMileage = false;
      notifyListeners();
    }
  }

  int maxMileageUsable() {
    final afterCoupon = estimatedTotalAfterCoupon();
    if (afterCoupon == null) return 0;
    final cap = afterCoupon.floor();
    return cap < _mileageBalance ? (cap < 0 ? 0 : cap) : _mileageBalance;
  }

  void setMileageAmountToUse(int amount) {
    final clamped = amount.clamp(0, maxMileageUsable());
    _state = _state.copyWith(mileageAmountToUse: clamped);
    notifyListeners();
  }

  void setPaymentMethod(String method) {
    _state = _state.copyWith(
      paymentMethod: method,
      clearPaymentCurrency: method != 'BANK_TRANSFER',
      paymentCurrency: method == 'BANK_TRANSFER'
          ? (_state.paymentCurrency ?? 'KRW')
          : null,
    );
    notifyListeners();
  }

  void setPaymentCurrency(String currency) {
    _state = _state.copyWith(paymentCurrency: currency);
    notifyListeners();
  }

  num? estimatedTotalAfterMileage() {
    final afterCoupon = estimatedTotalAfterCoupon();
    if (afterCoupon == null) return null;
    return afterCoupon - _state.mileageAmountToUse;
  }

  String formatLocationLabel(LocationOption? location) {
    if (location == null) return '-';
    final name = location.name ?? location.displayName;
    if (location.address != null && location.address!.isNotEmpty) {
      return '$name — ${location.address}';
    }
    return name;
  }

  BookingCompleteReview buildCompleteReview() {
    return BookingCompleteReview(
      pickupDate: _state.pickupDate,
      pickupTime: _state.pickupTime,
      serviceType: _state.serviceType,
      flightNumber: _state.flightNumber,
      adults: _state.adults,
      children: _state.children,
      infants: _state.infants,
      luggage20: _state.luggage20,
      luggage24: _state.luggage24,
      golfBags: _state.golfBags,
      specialLuggageCount: _state.specialLuggageCount,
      nameSign: _state.nameSign,
      selectedVehicle: _state.selectedVehicle,
      pricing: _state.pricing,
      customerName: _state.customerName,
      customerEmail: _state.customerEmail,
      customerPhone: _state.customerPhone,
      customerCountryCode: _state.customerCountryCode,
      messengerType: _state.messengerType,
      messengerId: _state.messengerId,
      additionalRequests: _state.additionalRequests,
      paymentMethod: _state.paymentMethod,
      paymentCurrency: _state.paymentCurrency,
    );
  }

  Future<BookingCreateResult?> submitBooking({
    String? accessToken,
    String? locale,
  }) async {
    return _submitBooking(
      bookingMode: 'STANDARD',
      validatePickup: isStandardPickupAllowed,
      accessToken: accessToken,
      locale: locale,
    );
  }

  Future<BookingCreateResult?> submitUrgentBooking({
    String? accessToken,
    String? locale,
  }) async {
    return _submitBooking(
      bookingMode: 'URGENT',
      validatePickup: isUrgentPickupWindow,
      accessToken: accessToken,
      locale: locale,
    );
  }

  Future<BookingCreateResult?> _submitBooking({
    required String bookingMode,
    required bool Function(DateTime value) validatePickup,
    String? accessToken,
    String? locale,
  }) async {
    if (_isSubmitting || _isLoading) return null;
    if (_state.origin?.hasCoordinates == false ||
        _state.destination?.hasCoordinates == false) {
      _state = _state.copyWith(errorMessage: 'booking_location_reselect_required');
      notifyListeners();
      return null;
    }
    if (!canSubmitAll(validatePickup: validatePickup)) return null;

    _analytics.trackBookingSubmitted(
      vehicleType: _state.selectedVehicle,
      paymentMethod: _state.paymentMethod,
      bookingMode: bookingMode,
    );

    _isSubmitting = true;
    _setLoading(true);
    final idempotencyKey = _ensureSubmitIdempotencyKey();
    final submissionLocale = _submitLocale ??= locale;
    const maxInProgressRetries = 3;
    try {
      if (!await _ensurePricingCoordinates()) {
        _analytics.trackBookingFailed(
          stepName: BookingAnalytics.stepNameFor(
            _state.step == BookingWizardSteps.review
                ? BookingWizardSteps.review
                : _state.step,
          ),
          errorCategory: 'validation',
        );
        _state = _state.copyWith(
          errorMessage: 'booking_location_reselect_required',
        );
        notifyListeners();
        return null;
      }
      for (var attempt = 0; attempt <= maxInProgressRetries; attempt++) {
        try {
          final result = await _api.createBooking(
            {
              ...buildCreatePayload(bookingMode: bookingMode),
              if (submissionLocale != null) 'locale': submissionLocale,
            },
            idempotencyKey: idempotencyKey,
            accessToken: accessToken,
          );
          _analytics.trackBookingCreated(
            bookingId: result.bookingNumber,
            vehicleType: _state.selectedVehicle,
            totalPrice: result.totalAmount,
            isUrgent: bookingMode == 'URGENT',
          );
          _analytics.trackBookingCompleted(
            bookingId: result.bookingNumber,
            vehicleType: _state.selectedVehicle,
            totalPrice: result.totalAmount,
          );
          _submitIdempotencyKey = null;
          _submitLocale = null;
          await _storage.clear();
          _state = const BookingWizardState();
          notifyListeners();
          return result;
        } on BookingApiException catch (e) {
          if (e.errorCode == 'IDEMPOTENCY_REQUEST_IN_PROGRESS' &&
              attempt < maxInProgressRetries) {
            await Future<void>.delayed(
              Duration(milliseconds: 400 * (attempt + 1)),
            );
            continue;
          }
          rethrow;
        }
      }
      return null;
    } catch (e) {
      if(e is BookingApiException && e.errorCode=='SPECIAL_PERIOD_PRICE_CHANGED') {
        _invalidateSubmitIdempotencyKey();
        _pricingGeneration++;
        _state=_state.copyWith(step:BookingWizardSteps.vehicle,clearPricing:true,errorMessage:'special_period_changed');
        notifyListeners();
        return null;
      }
      final fieldError = _bookingValidationError(e);
      _analytics.trackBookingFailed(
        stepName: BookingAnalytics.stepNameFor(
          _state.step == BookingWizardSteps.review
              ? BookingWizardSteps.review
              : (fieldError?.step ?? _state.step),
        ),
        errorCategory: BookingAnalytics.errorCategoryFor(e),
      );
      _state = _state.copyWith(
        step: _state.step == BookingWizardSteps.review
            ? BookingWizardSteps.review
            : (fieldError?.step ?? _state.step),
        errorMessage: fieldError?.messageKey ?? 'ui_load_failed',
      );
      notifyListeners();
      return null;
    } finally {
      _isSubmitting = false;
      _setLoading(false);
    }
  }

  void _invalidateSubmitIdempotencyKey() {
    _submitIdempotencyKey = null;
    _submitLocale = null;
  }

  String _ensureSubmitIdempotencyKey() {
    return _submitIdempotencyKey ??= BookingApiService.generateIdempotencyKey();
  }

  ({int step, String messageKey})? _bookingValidationError(Object error) {
    if (error is! BookingApiException ||
        error.errorCode != 'VALIDATION_ERROR' ||
        error.errors.isEmpty) {
      return null;
    }

    final first = error.errors.firstWhere(
      (item) => item.field.isNotEmpty,
      orElse: () => error.errors.first,
    );
    final field = first.field;
    if (field == 'customer.email') {
      return (
        step: BookingWizardSteps.customer,
        messageKey: 'booking_email_invalid',
      );
    }
    if (field == 'customer.name') {
      return (
        step: BookingWizardSteps.customer,
        messageKey: 'wizard_required_customer_name',
      );
    }
    if (field == 'customer.phone') {
      return (
        step: BookingWizardSteps.customer,
        messageKey: 'wizard_required_customer_phone',
      );
    }
    if (field == 'customer.messengerType' || field == 'customer.messengerId') {
      return (
        step: BookingWizardSteps.customer,
        messageKey: 'wizard_required_customer',
      );
    }
    if (field.startsWith('customer.')) {
      return (
        step: BookingWizardSteps.customer,
        messageKey: 'wizard_required_customer',
      );
    }
    if (field == 'origin' || field.startsWith('origin.')) {
      return (
        step: BookingWizardSteps.route,
        messageKey: 'wizard_required_origin',
      );
    }
    if (field == 'destination' || field.startsWith('destination.')) {
      return (
        step: BookingWizardSteps.route,
        messageKey: 'wizard_required_destination',
      );
    }
    if (field == 'scheduledPickupAt') {
      return (
        step: BookingWizardSteps.schedule,
        messageKey: 'pickup_datetime_required',
      );
    }
    if (field == 'transfer.flightNumber') {
      return (
        step: BookingWizardSteps.schedule,
        messageKey: 'flight_number_invalid',
      );
    }
    if (field.startsWith('passengers.') || field.startsWith('luggage.')) {
      return (
        step: BookingWizardSteps.vehicle,
        messageKey: 'wizard_required_passengers',
      );
    }
    if (field == 'options.nameSignText') {
      return (
        step: BookingWizardSteps.vehicle,
        messageKey: 'wizard_required_name_sign_text',
      );
    }
    if (field == 'vehicleTypeCode' || field == 'vehicleCount') {
      return (
        step: BookingWizardSteps.vehicle,
        messageKey: 'wizard_required_vehicle',
      );
    }
    return (step: _state.step, messageKey: 'ui_action_failed');
  }

  Future<void> loadRecommendation() async {
    if (!canLoadRecommendation()) return;

    final generation = ++_recommendationGeneration;
    final requestCounts = (
      adults: _state.adults,
      children: _state.children,
      infants: _state.infants,
      luggage20: _state.luggage20,
      luggage24: _state.luggage24,
      golfBags: _state.golfBags,
      specialLuggageCount: _state.specialLuggageCount,
    );

    _setLoading(true);
    try {
      final recommendation = await _api.recommendVehicle(
        adults: requestCounts.adults,
        children: requestCounts.children,
        infants: requestCounts.infants,
        luggage20: requestCounts.luggage20,
        luggage24: requestCounts.luggage24,
        golfBags: requestCounts.golfBags,
        specialLuggageCount: requestCounts.specialLuggageCount,
      );
      if (generation != _recommendationGeneration) return;
      if (_state.adults != requestCounts.adults ||
          _state.children != requestCounts.children ||
          _state.infants != requestCounts.infants ||
          _state.luggage20 != requestCounts.luggage20 ||
          _state.luggage24 != requestCounts.luggage24 ||
          _state.golfBags != requestCounts.golfBags ||
          _state.specialLuggageCount != requestCounts.specialLuggageCount) {
        return;
      }

      final autoSelected = recommendation.multipleVehicles
          ? null
          : (_isCustomerVisibleVehicle(recommendation.recommendedVehicle)
                ? recommendation.recommendedVehicle
                : null);
      _state = _state.copyWith(
        recommendation: recommendation,
        selectedVehicle: _state.selectedVehicle ?? autoSelected,
        clearPricing: true,
        clearError: true,
      );
      _sanitizeCustomerVehicleSelection();
      await _persist();
    } catch (e) {
      if (generation != _recommendationGeneration) return;
      _state = _state.copyWith(
        errorMessage: 'ui_load_failed',
        clearRecommendation: true,
      );
      _analytics.trackBookingFailed(
        stepName: BookingAnalytics.stepNameFor(BookingWizardSteps.vehicle),
        errorCategory: BookingAnalytics.errorCategoryFor(e),
      );
    } finally {
      if (generation == _recommendationGeneration) {
        _setLoading(false);
        notifyListeners();
        if (_state.recommendation != null && _state.pricing == null) {
          await loadPricing();
        }
      }
    }
  }

  bool isVehicleEnabled(String vehicleCode) {
    if (!_isCustomerVisibleVehicle(vehicleCode)) return false;
    final recommendation = _state.recommendation;
    if (recommendation == null) return false;
    if (!recommendation.selectableVehicles.contains(vehicleCode)) return false;

    final recommended = recommendation.recommendedVehicle;
    if (recommended == null) return true;

    final recommendedIndex = vehicleTierOrder.indexOf(recommended);
    final vehicleIndex = vehicleTierOrder.indexOf(vehicleCode);
    if (recommendedIndex >= 0 &&
        vehicleIndex >= 0 &&
        vehicleIndex < recommendedIndex) {
      return false;
    }
    return true;
  }

  Future<void> selectVehicle(String vehicleCode) async {
    if (!_isCustomerVisibleVehicle(vehicleCode) ||
        !isVehicleEnabled(vehicleCode)) {
      return;
    }
    _invalidateSubmitIdempotencyKey();
    _state = _state.copyWith(
      selectedVehicle: vehicleCode,
      clearPricing: true,
      clearError: true,
    );
    await _persist();
    notifyListeners();
    await loadPricing();
    _analytics.trackVehicleSelected(
      vehicleType: vehicleCode,
      quotedPrice: _state.pricing?.totalAmount,
    );
  }

  void reportVehicleCapacityWarning(String vehicleCode) {
    if (isVehicleEnabled(vehicleCode)) return;
    final recommendation = _state.recommendation;
    final warningType =
        recommendation != null &&
            !recommendation.selectableVehicles.contains(vehicleCode)
        ? 'capacity_exceeded'
        : 'tier_too_small';
    _analytics.trackVehicleCapacityWarning(
      vehicleType: vehicleCode,
      warningType: warningType,
    );
  }

  void reportPlaceSearchFailed({
    required String placeType,
    required String errorCategory,
  }) {
    _analytics.trackPlaceSearchFailed(
      placeType: placeType,
      errorCategory: errorCategory,
    );
  }

  void _trackStepCompleted(int step) {
    _analytics.trackStepCompleted(
      stepNumber: step + 1,
      stepName: BookingAnalytics.stepNameFor(step),
      routeType: BookingAnalytics.routeTypeFor(_state.serviceType),
    );
  }

  Map<String, String?> _pricingLocationParams() {
    final service = _state.serviceType;
    final origin = _state.origin;
    final destination = _state.destination;

    String? originAirportIata;
    String? destinationRegion;
    String? originLocationCode;
    String? destinationLocationCode;

    if (service == BookingServiceType.airportPickup) {
      originAirportIata = _airportIataFromOption(origin);
      destinationLocationCode =
          airportDestinationCodeFromOption(destination) ??
          _internalLocationCodeFromOption(destination);
      destinationRegion = destinationLocationCode == null
          ? _regionFromLocation(destination)
          : null;
    } else if (service == BookingServiceType.airportDropoff) {
      originLocationCode =
          _internalLocationCodeFromOption(origin) ??
          _regionFromLocation(origin);
      final destinationAirportIata = _airportIataFromOption(destination);
      destinationLocationCode =
          _internalLocationCodeFromOption(destination) ??
          destinationAirportIata;
      destinationRegion = destinationLocationCode == null
          ? _regionFromLocation(destination)
          : null;
    } else if (service == BookingServiceType.cityTransfer) {
      originAirportIata = _airportIataFromOption(origin);
      originLocationCode = originAirportIata == null
          ? (_internalLocationCodeFromOption(origin) ??
                _regionFromLocation(origin))
          : null;
      destinationLocationCode = _internalLocationCodeFromOption(destination);
      destinationRegion = destinationLocationCode == null
          ? _regionFromLocation(destination)
          : null;
    } else if (service == BookingServiceType.golfTransfer) {
      originAirportIata = _airportIataFromOption(origin);
      originLocationCode = originAirportIata == null
          ? (_internalLocationCodeFromOption(origin) ??
                _regionFromLocation(origin))
          : null;
      destinationLocationCode = _internalLocationCodeFromOption(destination);
      destinationRegion = destinationLocationCode == null
          ? _regionFromLocation(destination ?? origin)
          : null;
    }

    return {
      'originAirportIata': originAirportIata,
      'destinationRegion': destinationRegion,
      'originLocationCode': originLocationCode,
      'destinationLocationCode': destinationLocationCode,
    };
  }

  String? _regionFromLocation(LocationOption? location) {
    if (location == null) return null;
    if (location.region != null && location.region!.isNotEmpty) {
      return location.region;
    }
    if (location.code != null &&
        location.kind != LocationKind.place &&
        location.kind != LocationKind.golf) {
      return location.code;
    }
    if (location.name != null && location.name!.isNotEmpty) {
      return location.name;
    }
    if (location.address != null && location.address!.isNotEmpty) {
      return location.address!.split(',').first.trim();
    }
    final name = location.displayName.split(',').first.trim();
    return name.isEmpty ? null : name;
  }

  String? _airportIataFromOption(LocationOption? location) {
    if (location == null) return null;
    final code = location.code?.trim().toUpperCase();
    if (code != null && _knownAirportIataByText.containsValue(code)) {
      return code;
    }

    final text = [
      location.code,
      location.name,
      location.displayName,
      location.address,
    ].whereType<String>().join(' ').toUpperCase();

    for (final entry in _knownAirportIataByText.entries) {
      if (text.contains(entry.key)) return entry.value;
    }
    return null;
  }

  String? _internalLocationCodeFromOption(LocationOption? location) {
    if (location == null) return null;
    final code = location.code?.trim().toUpperCase();
    if (code != null &&
        code.isNotEmpty &&
        _knownLocationCodeByText.containsValue(code)) {
      return code;
    }
    if (code != null &&
        code.isNotEmpty &&
        location.kind != LocationKind.place) {
      return code;
    }

    final text = [
      location.region,
      location.name,
      location.displayName,
      location.address,
    ].whereType<String>().join(' ').toUpperCase();

    for (final entry in _knownLocationCodeByText.entries) {
      if (text.contains(entry.key)) return entry.value;
    }
    return null;
  }

  Future<bool> _ensurePricingCoordinates() async {
    var origin = _state.origin;
    var destination = _state.destination;
    if (origin == null || destination == null) {
      return false;
    }

    if (!origin.hasCoordinates) {
      origin = await _resolveLocationCoordinates(origin);
    }
    if (!destination.hasCoordinates) {
      destination = await _resolveLocationCoordinates(destination);
    }

    if (origin != _state.origin || destination != _state.destination) {
      _state = _state.copyWith(origin: origin, destination: destination);
      await _persist();
    }

    if (origin.hasCoordinates && destination.hasCoordinates) {
      return true;
    }

    return _hasKnownPricingLocationCodes();
  }

  bool _hasKnownPricingLocationCodes() {
    final locations = _pricingLocationParams();
    final originKey =
        locations['originAirportIata'] ?? locations['originLocationCode'];
    final destinationKey =
        locations['destinationLocationCode'] ?? locations['destinationRegion'];
    if (originKey == null || destinationKey == null) {
      return false;
    }
    return _isKnownPricingLocationCode(originKey) &&
        _isKnownPricingLocationCode(destinationKey);
  }

  bool _isKnownPricingLocationCode(String value) {
    final normalized = value.trim().toUpperCase().replaceAll(
      RegExp(r'\s+'),
      '_',
    );
    const knownCodes = {
      'BANGKOK',
      'PATTAYA',
      'BKK',
      'DMK',
      'HUA_HIN',
      'RAYONG',
      'AYUTTHAYA',
    };
    return knownCodes.contains(normalized);
  }

  Future<Map<String, double>?> _pricingCoordinateParams() async {
    if (!await _ensurePricingCoordinates()) {
      return null;
    }

    final origin = _state.origin;
    final destination = _state.destination;
    if (origin == null ||
        destination == null ||
        !origin.hasCoordinates ||
        !destination.hasCoordinates) {
      return null;
    }

    return {
      'originLat': origin.latitude!,
      'originLng': origin.longitude!,
      'destinationLat': destination.latitude!,
      'destinationLng': destination.longitude!,
    };
  }

  bool entryServiceCollapsed = false;

  final Map<String, PricingResult> vehiclePrices = {};
  final Map<String, String> vehiclePriceErrors = {};

  Future<void> loadPricing() async {
    if (!canLoadRecommendation() || _state.recommendation == null) return;
    if (_state.serviceType == null) return;

    final generation = ++_pricingGeneration;
    final scheduledPickupAt = scheduledPickupAtIso();
    if (scheduledPickupAt == null) {
      _state = _state.copyWith(
        errorMessage: 'pickup_datetime_required',
        clearPricing: true,
      );
      await _persist();
      notifyListeners();
      return;
    }

    final locations = _pricingLocationParams();
    final coordinates = await _pricingCoordinateParams();
    final requestVehicle = _state.selectedVehicle ?? 'SEDAN';
    _setLoading(true);
    try {
      vehiclePrices.clear();
      vehiclePriceErrors.clear();
      await Future.wait(
        [
          ...customerVehicleTierOrder.where((v) => v != requestVehicle),
          requestVehicle,
        ].map((vehicle) async {
          try {
            final price = await _api.calculatePricing(
              golf: _state.serviceType == BookingServiceType.golfTransfer
                  ? _state.golf
                  : null,
              serviceTypeCode: _state.serviceType!.apiCode,
              vehicleTypeCode: vehicle,
              originAirportIata: locations['originAirportIata'],
              destinationRegion: locations['destinationRegion'],
              originLocationCode: locations['originLocationCode'],
              destinationLocationCode: locations['destinationLocationCode'],
              originLat: coordinates?['originLat'],
              originLng: coordinates?['originLng'],
              destinationLat: coordinates?['destinationLat'],
              destinationLng: coordinates?['destinationLng'],
              scheduledPickupAt: scheduledPickupAt,
              nameSign: _state.nameSign,
              adults: _state.adults,
              children: _state.children,
              infants: _state.infants,
              luggage20: _state.luggage20,
              luggage24: _state.luggage24,
              golfBags: _state.golfBags,
              specialLuggageCount: _state.specialLuggageCount,
            );
            if (generation == _pricingGeneration)
              vehiclePrices[vehicle] = price;
          } catch (e) {
            if (generation == _pricingGeneration)
              vehiclePriceErrors[vehicle] =
                  bookingPricingInquiryMessage(e) ?? 'ui_action_failed';
          }
        }),
      );
      final pricing = vehiclePrices[requestVehicle];
      if (pricing == null)
        throw BookingApiException(
          vehiclePriceErrors[requestVehicle] ?? 'ui_action_failed',
          vehiclePriceErrors[requestVehicle] == 'pricing_inquiry_required'
              ? 'INQUIRY_REQUIRED'
              : null,
        );
      if (generation != _pricingGeneration ||
          _state.selectedVehicle != requestVehicle) {
        return;
      }
      _state = _state.copyWith(pricing: pricing, clearError: true);
    } catch (e) {
      if (generation != _pricingGeneration ||
          _state.selectedVehicle != requestVehicle) {
        return;
      }
      _state = _state.copyWith(
        errorMessage: bookingPricingInquiryMessage(e) ?? 'ui_action_failed',
        clearPricing: true,
      );
      _analytics.trackBookingFailed(
        stepName: BookingAnalytics.stepNameFor(BookingWizardSteps.vehicle),
        errorCategory: BookingAnalytics.errorCategoryFor(e),
      );
    } finally {
      if (generation == _pricingGeneration) {
        _setLoading(false);
        await _persist();
        notifyListeners();
      }
    }
  }

  Future<bool> goNext() async {
    if (_state.step == BookingWizardSteps.vehicle) {
      if (!canProceedFromStep(BookingWizardSteps.vehicle)) {
        if (_state.adults >= 1 &&
            _isNameSignTextValid() &&
            canLoadRecommendation() &&
            _state.recommendation == null) {
          await loadRecommendation();
        }
        if (!canProceedFromStep(BookingWizardSteps.vehicle)) {
          _state = _state.copyWith(
            errorMessage: stepValidationMessageKey(BookingWizardSteps.vehicle),
            clearRecommendation: _state.recommendation == null,
          );
          await _persist();
          notifyListeners();
          return false;
        }
      }
    } else if (!canProceedFromStep(_state.step)) {
      _state = _state.copyWith(
        errorMessage: stepValidationMessageKey(_state.step),
      );
      await _persist();
      notifyListeners();
      return false;
    }

    if (_returnToReview && _state.step != BookingWizardSteps.review) {
      _trackStepCompleted(_state.step);
      _returnToReview = false;
      _state = _state.copyWith(
        step: BookingWizardSteps.review,
        clearError: true,
      );
      await _persist();
      notifyListeners();
      return true;
    }

    if (_state.step < BookingWizardState.stepCount - 1) {
      final completedStep = _state.step;
      final nextStep = _state.step + 1;
      _state = _state.copyWith(step: nextStep, clearError: true);
      await _persist();
      notifyListeners();
      _trackStepCompleted(completedStep);

      if (nextStep == BookingWizardSteps.vehicle &&
          _state.recommendation == null) {
        await loadRecommendation();
      }
      if (nextStep == BookingWizardSteps.vehicle &&
          _state.selectedVehicle != null &&
          _state.pricing == null) {
        await loadPricing();
      }
      return true;
    }
    return false;
  }

  Future<void> updateScheduleInputUi({bool? byFlight, bool? manualExpanded}) async {
    _state = _state.copyWith(scheduleByFlight: byFlight, manualTimeExpanded: manualExpanded);
    notifyListeners();
    await _persist();
  }

  Future<void> goBack() async {
    if (_state.step > 0) {
      _state = _state.copyWith(step: _state.step - 1, clearError: true);
      await _persist();
      notifyListeners();
    }
  }

  Future<void> goToStep(int step) async {
    if (step < 0 || step >= BookingWizardState.stepCount) return;
    _state = _state.copyWith(step: step, clearError: true);
    await _persist();
    notifyListeners();

    if (step == BookingWizardSteps.vehicle && _state.recommendation == null) {
      await loadRecommendation();
    }
    if (step == BookingWizardSteps.vehicle &&
        _state.selectedVehicle != null &&
        _state.pricing == null) {
      await loadPricing();
    }
  }

  Future<void> goToStepForEdit(int step) async {
    _returnToReview = true;
    await goToStep(step);
  }

  bool _isCustomerStepValid() {
    return _isContactPreferenceValidFor(_state);
  }

  bool _isContactPreferenceValidFor(BookingWizardState state) {
    if (state.customerName.trim().isEmpty) return false;
    if (state.customerEmail.trim().isNotEmpty &&
        (state.customerEmail.trim().length > 254 ||
            !RegExp(
              r'^[^\s@]+@[^\s@]+\.[^\s@]+$',
            ).hasMatch(state.customerEmail.trim())))
      return false;
    final type = BookingContactPreference.normalize(state.messengerType);
    // Phone-only drafts and already-open older clients remain resumable during
    // the rollout. The current customer UI always applies a channel default,
    // so newly entered bookings still require the selected channel details.
    if (type.isEmpty) {
      return _normalizedPhone(
        state.customerPhone,
        state.customerCountryCode,
      ).isNotEmpty;
    }
    if (!BookingContactPreference.values.contains(type)) return false;
    if (![
          BookingContactPreference.kakao,
          BookingContactPreference.line,
          BookingContactPreference.wechat,
          BookingContactPreference.telegram,
        ].contains(type) &&
        state.messengerId.trim().isEmpty) {
      return false;
    }
    if (BookingContactPreference.requiresPhone(type) &&
        _normalizedPhone(
          state.customerPhone,
          state.customerCountryCode,
        ).isEmpty) {
      return false;
    }
    if (BookingContactPreference.allowsEmergencyPhone(type) &&
        state.customerPhone.trim().isNotEmpty &&
        _normalizedPhone(
          state.customerPhone,
          state.customerCountryCode,
        ).isEmpty) {
      return false;
    }
    return true;
  }

  bool _isNameSignTextValid() {
    if (!_state.nameSign) return true;
    final text = _state.nameSignText?.trim() ?? '';
    return text.isNotEmpty && text.length <= 100;
  }

  bool canProceedFromStep(int step) {
    switch (step) {
      case BookingWizardSteps.route:
        return _state.serviceType != null &&
            _state.origin?.isInThailand == true &&
            _state.destination?.isInThailand == true &&
            !isSameOriginDestination &&
            _golfComplete(_state);
      case BookingWizardSteps.schedule:
        final selected = selectedPickupDateTime();
        return pickupTimeInputValid &&
            selected != null &&
            isPickupSelectable(selected);
      case BookingWizardSteps.vehicle:
        return _state.adults >= 1 &&
            _isNameSignTextValid() &&
            _state.selectedVehicle != null &&
            _state.pricing != null;
      case BookingWizardSteps.customer:
        return _isCustomerStepValid();
      case BookingWizardSteps.review:
        return canProceedToConfirmation();
      default:
        return false;
    }
  }

  bool isStepComplete(int step) => canProceedFromStep(step);

  bool canProceedFromCurrentStep() => canProceedFromStep(_state.step);

  bool canProceedToConfirmation() {
    for (final step in preConfirmationSteps) {
      if (!canProceedFromStep(step)) return false;
    }
    return true;
  }

  bool canLoadRecommendation() {
    if (_state.serviceType == null ||
        _state.origin == null ||
        _state.destination == null ||
        _state.adults < 1) {
      return false;
    }
    final selected = selectedPickupDateTime();
    return selected != null && isPickupDateTimeAllowed(selected);
  }

  bool canLoadPricing() {
    return canLoadRecommendation() &&
        _state.recommendation != null &&
        _state.selectedVehicle != null;
  }

  Future<void> syncDerivedData() async {
    if (_isSubmitting) return;
    if (canLoadRecommendation() &&
        _state.recommendation == null &&
        !_isLoading) {
      await loadRecommendation();
      return;
    }
    if (canLoadPricing() && _state.pricing == null && !_isLoading) {
      await loadPricing();
    }
  }

  Future<bool> prepareForSubmit() async {
    if (!canLoadRecommendation()) return false;
    if (_state.recommendation == null) {
      await loadRecommendation();
      if (_state.recommendation == null) return false;
    }
    if (_state.selectedVehicle == null) return false;
    if (_state.pricing == null) {
      await loadPricing();
    }
    return canSubmitAll();
  }

  int get completedRequiredCount =>
      validationSteps.where(canProceedFromStep).length;

  int get totalRequiredCount => validationSteps.length;

  bool canSubmitAll({bool Function(DateTime value)? validatePickup}) {
    if (_state.paymentMethod == 'BANK_TRANSFER' &&
        (_state.paymentCurrency == null || _state.paymentCurrency!.isEmpty)) {
      return false;
    }
    final pickupValidator = validatePickup ?? isStandardPickupAllowed;
    for (final step in validationSteps) {
      if (step == BookingWizardSteps.schedule) {
        final selected = selectedPickupDateTime();
        if (selected == null || !pickupValidator(selected)) return false;
        continue;
      }
      if (!canProceedFromStep(step)) return false;
    }
    return true;
  }

  bool canSubmitStandard() =>
      canSubmitAll(validatePickup: isStandardPickupAllowed);

  bool canSubmitUrgent() => canSubmitAll(validatePickup: isUrgentPickupWindow);

  int? firstIncompleteStep() {
    for (final step in validationSteps) {
      if (!canProceedFromStep(step)) return step;
    }
    return null;
  }

  String? stepValidationMessageKey(int step) {
    if (canProceedFromStep(step)) return null;
    switch (step) {
      case BookingWizardSteps.route:
        if (_state.serviceType == null) return 'wizard_required_service';
        if (!_golfComplete(_state)) return 'golf_required';
        if (_state.origin == null) return 'wizard_required_origin';
        if (_state.destination == null) return 'wizard_required_destination';
        if (!_state.origin!.isInThailand || !_state.destination!.isInThailand) {
          return 'wizard_thailand_only';
        }
        if (isSameOriginDestination) return 'wizard_same_place_error';
        return 'wizard_required_destination';
      case BookingWizardSteps.schedule:
        if (selectedPickupDateTime() == null) {
          return 'pickup_datetime_required';
        }
        if (isUrgentPickupWindowSelected()) {
          return 'customer_urgent_pickup_hint';
        }
        return _state.errorMessage ?? 'pickup_time_minimum';
      case BookingWizardSteps.vehicle:
        if (!_isNameSignTextValid()) {
          return 'wizard_required_name_sign_text';
        }
        if (_state.adults < 1) return 'wizard_required_passengers';
        if (_state.errorMessage == 'pricing_inquiry_required')
          return 'fare_inquiry_title';
        if (_state.selectedVehicle == null) {
          return canLoadRecommendation()
              ? 'wizard_required_vehicle'
              : 'wizard_vehicle_prerequisites';
        }
        return 'wizard_pricing_after_vehicle';
      case BookingWizardSteps.customer:
        if (_state.customerName.trim().isEmpty) {
          return 'wizard_required_customer_name';
        }
        if (!_isCustomerStepValid()) {
          return 'wizard_required_customer_contact';
        }
        return 'wizard_required_customer';
      case BookingWizardSteps.review:
        return 'customer_confirmation_required';
      default:
        return null;
    }
  }

  Future<void> reset() async {
    _state = const BookingWizardState();
    await _storage.clear();
    await _seedDefaultPickupDateTime();
    notifyListeners();
  }
}

String? bookingPricingInquiryMessage(Object err) {
  if (err is! BookingApiException) return null;
  if (err.errorCode == 'INQUIRY_REQUIRED') {
    return 'pricing_inquiry_required';
  }
  if (err.errorCode != 'NOT_FOUND') return null;
  final message = err.message;
  if (message.contains('Route not found') ||
      message.contains('Vehicle price not configured') ||
      message.contains('Origin or destination location not found')) {
    return 'pricing_inquiry_required';
  }
  return null;
}
