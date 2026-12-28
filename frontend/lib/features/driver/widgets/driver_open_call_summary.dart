import 'package:flutter/material.dart';

import '../ride_ui.dart';
import '../driver_today_trip_formatters.dart';
import '../driver_trip_contact.dart';
import '../models/driver_booking.dart';

/// Read-only presentation of the server's open call; no fare/claim decisions.
class DriverOpenCallSummary extends StatelessWidget {
  const DriverOpenCallSummary({
    super.key,
    required this.call,
    this.detail = false,
  });

  final DriverOpenCall call;
  final bool detail;

  @override
  Widget build(BuildContext context) {
    final total =
        call.customerPaymentAmount ?? (call.amount > 0 ? call.amount : null);
    final currency = call.customerPaymentCurrency ?? call.currency;
    // Keep settlement rules on the server; older responses remain unconfirmed.
    final remittance = call.administratorRemittanceAmount;
    final luggage = call.luggage;
    int count(String k) => (luggage?[k] as num?)?.toInt() ?? 0;
    final golf = count('golfBags');
    final from = call.pickupLocation, to = call.destinationLocation;
    return RidePanel(
      time:
          '${call.pickupDate}  ${call.pickupTime.split(':').take(2).join(':')}',
      service: call.serviceTypeName,
      origin: _place(from, fallbackAddress: call.origin),
      destination: _place(to, fallbackAddress: call.destination),
      vehicle: call.vehicleTypeName,
      people: (Localizations.localeOf(context).languageCode == 'ko'
          ? '${call.passengerCount}명'
          : '${call.passengerCount} คน'),
      bags: luggage == null
          ? (Localizations.localeOf(context).languageCode == 'ko'
                ? '미입력'
                : 'ไม่ระบุ')
          : (Localizations.localeOf(context).languageCode == 'ko'
                ? '${count('carriers20Inch') + count('carriers24InchPlus')}개'
                : '${count('carriers20Inch') + count('carriers24InchPlus')} ใบ'),
      extra: [
        if (golf > 0)
          (Localizations.localeOf(context).languageCode == 'ko'
              ? '골프백 $golf'
              : 'ถุงกอล์ฟ $golf'),
        if (detail && luggage != null)
          '20″ ${count('carriers20Inch')} · 24″+ ${count('carriers24InchPlus')}',
        luggage?['specialItems']?.toString() ?? '',
      ].join(' ').trim(),
      collection: collectionText(context, call.customerPaymentMethod, call.customerPaymentAmount, call.customerPaymentCurrency ?? call.currency),
      fare: baht(total, currency),
      fee: baht(remittance, call.companyCommissionCurrency ?? currency),
      income: call.driverExpectedIncomeAmount == null
          ? null
          : baht(
              call.driverExpectedIncomeAmount,
              call.driverExpectedIncomeCurrency ?? call.currency,
            ),
      map: detail
          ? RoutePreview.coords(
              from?.latitude,
              from?.longitude,
              to?.latitude,
              to?.longitude,
            )
          : null,
    );
  }

  String _place(
    DriverBookingLocation? location, {
    required String fallbackAddress,
  }) {
    final value = location ?? DriverBookingLocation(address: fallbackAddress);
    if ((value.nameTh?.trim().isEmpty ?? true) &&
        (value.name?.trim().isEmpty ?? true)) {
      final airport = DriverTripContact.resolveKnownAirport(value);
      if (airport != null) return airport.displayName;
    }
    return formatDriverRoutePlaceLabel(value, fallbackAddress: fallbackAddress);
  }
}
