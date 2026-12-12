import 'package:flutter/material.dart';

import '../../../theme/app_tokens.dart';
import '../driver_today_trip_formatters.dart';
import '../driver_trip_contact.dart';
import '../models/driver_booking.dart';
import '../utils/driver_money_format.dart';

/// Read-only presentation of the server's open call; no fare/claim decisions.
class DriverOpenCallSummary extends StatelessWidget {
  const DriverOpenCallSummary({super.key, required this.call});

  final DriverOpenCall call;

  @override
  Widget build(BuildContext context) {
    final total =
        call.customerPaymentAmount ?? (call.amount > 0 ? call.amount : null);
    final currency = call.customerPaymentCurrency ?? call.currency;
    // Keep settlement rules on the server; older responses remain unconfirmed.
    final remittance = call.administratorRemittanceAmount;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _field(
          Icons.schedule,
          'เวลารับ / 출발 요청시간',
          '${call.pickupDate}  ${call.pickupTime.split(':').take(2).join(':')}\nเวลาไทย UTC+7 / 태국 시간',
          prominent: true,
        ),
        _field(
          Icons.trip_origin,
          'จุดรับ / 출발 장소',
          _place(call.pickupLocation, fallbackAddress: call.origin),
        ),
        _field(
          Icons.people_outline,
          'ผู้โดยสาร / 인원수',
          '${call.passengerCount} คน / 명',
        ),
        _field(
          Icons.luggage_outlined,
          'สัมภาระ / 수하물 수',
          _luggage(call.luggage),
        ),
        _field(
          Icons.location_on_outlined,
          'จุดส่ง / 도착 장소',
          _place(call.destinationLocation, fallbackAddress: call.destination),
        ),
        const Divider(height: 24),
        _field(
          Icons.payments_outlined,
          'ค่าโดยสารรวม / 총요금',
          total == null
              ? 'สอบถามผู้ดูแล / 관리자 확인'
              : DriverMoneyFormat.money(total, currency),
          prominent: true,
        ),
        _field(
          Icons.receipt_long_outlined,
          'ค่าธรรมเนียมรวม / 수수료 합계',
          remittance == null
              ? 'สอบถามผู้ดูแล / 관리자 확인'
              : DriverMoneyFormat.money(
                  remittance,
                  call.companyCommissionCurrency ?? currency,
                ),
        ),
      ],
    );
  }

  String _luggage(Map<String, dynamic>? luggage) {
    if (luggage == null) return 'ไม่ระบุ / 미등록';
    int count(String key) => (luggage[key] as num?)?.toInt() ?? 0;
    final small = count('carriers20Inch');
    final large = count('carriers24InchPlus');
    final golf = count('golfBags');
    final special = luggage['specialItems']?.toString().trim();
    return [
      'กระเป๋า / 캐리어 ${small + large} · ถุงกอล์ฟ / 골프백 $golf',
      if (small + large > 0) '20″ $small · 24″+ $large',
      if (special != null && special.isNotEmpty) special,
    ].join('\n');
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

  Widget _field(
    IconData icon,
    String label,
    String value, {
    bool prominent = false,
  }) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, size: 22, color: AppTokens.primary),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  label,
                  style: const TextStyle(
                    fontSize: 14,
                    color: AppTokens.textSecondary,
                  ),
                ),
                const SizedBox(height: 3),
                Text(
                  value.isEmpty ? 'ไม่ระบุ / 미등록' : value,
                  style: TextStyle(
                    fontSize: prominent ? 20 : 17,
                    fontWeight: FontWeight.w700,
                    color: AppTokens.textPrimary,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
