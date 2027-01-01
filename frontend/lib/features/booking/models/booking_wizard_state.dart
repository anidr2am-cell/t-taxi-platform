import 'location_option.dart';
import 'pricing_result.dart';
import 'service_type_option.dart';
import '../utils/transitional_messenger_placeholders.dart';
import '../utils/booking_contact_preference.dart';
import 'vehicle_recommendation.dart';

class BookingWizardState {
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

  static String? airportIataFromOption(LocationOption? location) {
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

  // pickupDate is already formatted as a Bangkok calendar date.
  bool get bkkStaffPickup => serviceType == BookingServiceType.airportPickup && airportIataFromOption(origin) == 'BKK';
  bool get freeBkkSign =>
      serviceType == BookingServiceType.airportPickup &&
      airportIataFromOption(origin) == 'BKK' &&
      (pickupDate ?? '').compareTo('2027-01-01') >= 0;

  bool get paidNameSign => nameSign && !freeBkkSign;


  final Map<String, dynamic>? golf;
  final int step;
  final BookingServiceType? serviceType;
  final LocationOption? origin;
  final LocationOption? destination;
  final String? pickupDate;
  final String? pickupTime;
  final bool scheduleByFlight;
  final bool manualTimeExpanded;
  final int adults;
  final int children;
  final int infants;
  final int luggage20;
  final int luggage24;
  final int golfBags;
  final int specialLuggageCount;
  final bool nameSign;
  final String? nameSignText;
  final bool preferFemaleDriver;
  final VehicleRecommendation? recommendation;
  final String? selectedVehicle;
  final PricingResult? pricing;
  final String? errorMessage;
  final String customerName;
  final String customerEmail;
  final String customerPhone;
  final String customerCountryCode;
  final String messengerType;
  final String messengerId;
  final String additionalRequests;
  final String flightNumber;
  final String flightDate;
  final Map<String, dynamic>? flightDeparture;
  final int? selectedCouponId;
  final int mileageAmountToUse;
  final String paymentMethod;
  final String? paymentCurrency;

  const BookingWizardState({
    this.golf,
    this.step = 0,
    this.serviceType,
    this.origin,
    this.destination,
    this.pickupDate,
    this.pickupTime,
    this.scheduleByFlight = true,
    this.manualTimeExpanded = false,
    this.adults = 1,
    this.children = 0,
    this.infants = 0,
    this.luggage20 = 0,
    this.luggage24 = 0,
    this.golfBags = 0,
    this.specialLuggageCount = 0,
    this.nameSign = false,
    this.nameSignText,
    this.preferFemaleDriver = false,
    this.recommendation,
    this.selectedVehicle,
    this.pricing,
    this.errorMessage,
    this.customerName = '',
    this.customerEmail = '',
    this.customerPhone = '',
    this.customerCountryCode = '',
    this.messengerType = '',
    this.messengerId = '',
    this.additionalRequests = '',
    this.flightNumber = '',
    this.flightDate = '',
    this.flightDeparture,
    this.selectedCouponId,
    this.mileageAmountToUse = 0,
    this.paymentMethod = 'PAY_DRIVER',
    this.paymentCurrency,
  });

  static const int stepCount = 5;

  BookingWizardState copyWith({
    Map<String, dynamic>? golf,
    bool clearGolf = false,
    int? step,
    BookingServiceType? serviceType,
    LocationOption? origin,
    LocationOption? destination,
    bool clearOrigin = false,
    bool clearDestination = false,
    String? pickupDate,
    String? pickupTime,
    bool? scheduleByFlight,
    bool? manualTimeExpanded,
    bool clearPickupDateTime = false,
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
    VehicleRecommendation? recommendation,
    bool clearRecommendation = false,
    bool clearSelectedVehicle = false,
    String? selectedVehicle,
    PricingResult? pricing,
    bool clearPricing = false,
    String? errorMessage,
    bool clearError = false,
    String? customerName,
    String? customerEmail,
    String? customerPhone,
    String? customerCountryCode,
    String? messengerType,
    String? messengerId,
    String? additionalRequests,
    String? flightNumber,
    String? flightDate,
    Map<String, dynamic>? flightDeparture,
    bool clearFlightDeparture = false,
    int? selectedCouponId,
    bool clearSelectedCoupon = false,
    int? mileageAmountToUse,
    String? paymentMethod,
    String? paymentCurrency,
    bool clearPaymentCurrency = false,
  }) {
    return BookingWizardState(
      golf: clearGolf ? null : (golf ?? this.golf),
      step: step ?? this.step,
      serviceType: serviceType ?? this.serviceType,
      origin: clearOrigin ? null : (origin ?? this.origin),
      destination: clearDestination ? null : (destination ?? this.destination),
      pickupDate: clearPickupDateTime ? null : (pickupDate ?? this.pickupDate),
      pickupTime: clearPickupDateTime ? null : (pickupTime ?? this.pickupTime),
      scheduleByFlight: scheduleByFlight ?? this.scheduleByFlight,
      manualTimeExpanded: manualTimeExpanded ?? this.manualTimeExpanded,
      adults: adults ?? this.adults,
      children: children ?? this.children,
      infants: infants ?? this.infants,
      luggage20: luggage20 ?? this.luggage20,
      luggage24: luggage24 ?? this.luggage24,
      golfBags: golfBags ?? this.golfBags,
      specialLuggageCount: specialLuggageCount ?? this.specialLuggageCount,
      nameSign: nameSign ?? this.nameSign,
      nameSignText: nameSignText ?? this.nameSignText,
      preferFemaleDriver: preferFemaleDriver ?? this.preferFemaleDriver,
      recommendation: clearRecommendation
          ? null
          : (recommendation ?? this.recommendation),
      selectedVehicle: clearSelectedVehicle
          ? null
          : (selectedVehicle ?? this.selectedVehicle),
      pricing: clearPricing ? null : (pricing ?? this.pricing),
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
      customerName: customerName ?? this.customerName,
      customerEmail: customerEmail ?? this.customerEmail,
      customerPhone: customerPhone ?? this.customerPhone,
      customerCountryCode: customerCountryCode ?? this.customerCountryCode,
      messengerType: messengerType ?? this.messengerType,
      messengerId: messengerId ?? this.messengerId,
      additionalRequests: additionalRequests ?? this.additionalRequests,
      flightNumber: flightNumber ?? this.flightNumber,
      flightDate: flightDate ?? this.flightDate,
      flightDeparture: clearFlightDeparture
          ? null
          : flightDeparture ?? this.flightDeparture,
      selectedCouponId: clearSelectedCoupon
          ? null
          : (selectedCouponId ?? this.selectedCouponId),
      mileageAmountToUse: mileageAmountToUse ?? this.mileageAmountToUse,
      paymentMethod: paymentMethod ?? this.paymentMethod,
      paymentCurrency: clearPaymentCurrency
          ? null
          : (paymentCurrency ?? this.paymentCurrency),
    );
  }

  Map<String, dynamic> toJson() => {
    'golf': golf,
    'step': step,
    'serviceType': serviceType?.apiCode,
    'origin': origin?.toJson(),
    'destination': destination?.toJson(),
    'pickupDate': pickupDate,
    'pickupTime': pickupTime,
    'scheduleByFlight': scheduleByFlight,
    'manualTimeExpanded': manualTimeExpanded,
    'adults': adults,
    'children': children,
    'infants': infants,
    'luggage20': luggage20,
    'luggage24': luggage24,
    'golfBags': golfBags,
    'specialLuggageCount': specialLuggageCount,
    'nameSign': nameSign,
    'nameSignText': nameSignText,
    'preferFemaleDriver': preferFemaleDriver,
    'selectedVehicle': selectedVehicle,
    'customerName': customerName,
    'customerEmail': customerEmail,
    'customerPhone': customerPhone,
    'customerCountryCode': customerCountryCode,
    'messengerType': messengerType,
    'messengerId': messengerId,
    'additionalRequests': additionalRequests,
    'flightNumber': flightNumber,
    'flightDate': flightDate,
    'flightDeparture': flightDeparture,
    'paymentMethod': paymentMethod,
    'paymentCurrency': paymentCurrency,
  };

  factory BookingWizardState.fromJson(Map<String, dynamic> json) {
    return BookingWizardState(
      golf: json['golf'] is Map
          ? Map<String, dynamic>.from(json['golf'] as Map)
          : null,
      step: json['step'] as int? ?? 0,
      serviceType: BookingServiceTypeX.fromApiCode(
        json['serviceType'] as String?,
      ),
      origin: json['origin'] != null
          ? LocationOption.fromJson(
              Map<String, dynamic>.from(json['origin'] as Map),
            )
          : null,
      destination: json['destination'] != null
          ? LocationOption.fromJson(
              Map<String, dynamic>.from(json['destination'] as Map),
            )
          : null,
      pickupDate: json['pickupDate'] as String?,
      pickupTime: json['pickupTime'] as String?,
      scheduleByFlight:
          json['scheduleByFlight'] as bool? ??
          !(json['pickupTime'] != null &&
              (json['flightNumber'] as String? ?? '').isEmpty),
      manualTimeExpanded: json['manualTimeExpanded'] as bool? ?? false,
      adults: json['adults'] as int? ?? 1,
      children: json['children'] as int? ?? 0,
      infants: json['infants'] as int? ?? 0,
      luggage20: json['luggage20'] as int? ?? 0,
      luggage24: json['luggage24'] as int? ?? 0,
      golfBags: json['golfBags'] as int? ?? 0,
      specialLuggageCount: json['specialLuggageCount'] as int? ?? 0,
      nameSign: json['nameSign'] as bool? ?? false,
      nameSignText: json['nameSignText'] as String?,
      preferFemaleDriver: json['preferFemaleDriver'] as bool? ?? false,
      selectedVehicle: json['selectedVehicle'] as String?,
      customerName: json['customerName'] as String? ?? '',
      customerEmail: json['customerEmail'] as String? ?? '',
      customerPhone: json['customerPhone'] as String? ?? '',
      customerCountryCode: json['customerCountryCode'] as String? ?? '',
      messengerType: BookingContactPreference.normalize(
        TransitionalMessengerPlaceholders.sanitizeMessengerTypeField(
          json['messengerType'] as String?,
        ),
      ),
      messengerId: TransitionalMessengerPlaceholders.sanitizeMessengerIdField(
        json['messengerId'] as String?,
      ),
      additionalRequests: json['additionalRequests'] as String? ?? '',
      flightNumber: json['flightNumber'] as String? ?? '',
      flightDate: json['flightDate'] as String? ?? '',
      flightDeparture: json['flightDeparture'] is Map
          ? Map<String, dynamic>.from(json['flightDeparture'] as Map)
          : null,
      paymentMethod: json['paymentMethod'] as String? ?? 'PAY_DRIVER',
      paymentCurrency: json['paymentCurrency'] as String?,
    );
  }
}
