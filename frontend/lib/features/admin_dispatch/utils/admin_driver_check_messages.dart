import 'admin_booking_assignment_display.dart';
import 'package:intl/intl.dart';
import '../../../l10n/app_localizations.dart';
import '../../driver/utils/driver_backend_datetime.dart';

class AdminDriverCheckMessage {
  const AdminDriverCheckMessage({
    required this.id,
    required this.titleKey,
    required this.thai,
    required this.korean,
  });
  final String id;
  final String titleKey;
  final String thai;
  final String korean;
}

Map<String, dynamic> _map(dynamic value) =>
    value is Map ? Map<String, dynamic>.from(value) : {};
String _text(dynamic value) {
  if (value is! String) return '';
  final result = value.trim().replaceAll(RegExp(r'[\r\n]+'), ' ');
  return result == '-' || result.toLowerCase() == 'null' ? '' : result;
}

String _financialMessage(Map<String, dynamic> detail, AppLocalizations l10n) {
  final summary = _map(detail['driverFinancialSummary']);
  final currency = _text(summary['currency']);
  String amount(dynamic value) {
    if (value is! num || !value.isFinite || value < 0 || currency.isEmpty)
      return l10n.t('admin_driver_check_missing');
    final number = NumberFormat('#,##0.##', 'en_US').format(value);
    return currency == 'THB' ? '฿$number' : '$number $currency';
  }

  String fill(String key, Map<String, String> values) => l10n
      .t('admin_driver_finance_$key')
      .replaceAllMapped(
        RegExp(r'\{([A-Za-z]+)\}'),
        (m) => values[m.group(1)] ?? m.group(0)!,
      );
  final mode = summary['collectionMode'];
  final staffManaged = summary['nameSignManagedByAdmin'] == true &&
      summary['nameSignStaffAmount'] is num && summary['nameSignStaffAmount'] > 0;
  final thai = l10n.languageCode == 'th';
  return [
    l10n.t(
      'admin_driver_finance_${mode == 'DRIVER_COLLECTS' && summary['paymentStatus'] == 'PAID'
          ? 'paid'
          : mode == 'DRIVER_COLLECTS'
          ? 'driver'
          : mode == 'ADMIN_PAYS'
          ? 'admin'
          : 'unknown'}',
    ),
    if (staffManaged)
      thai
          ? 'ลูกค้าชำระรวม: ${amount(summary['customerTotalAmount'])} · เก็บจากลูกค้า: ${amount(summary['collectFromCustomerAmount'])}\n${mode == 'DRIVER_COLLECTS' ? 'ยอดโอนให้ผู้ดูแล' : 'ยอดหักโดยผู้ดูแล'}: ${amount(summary['commissionAmount'])} (คอมฯ ${amount(summary['companyCommissionAmount'])} + ค่าป้าย ${amount(summary['nameSignStaffAmount'])})\nคนขับรับสุทธิ / รายได้: ${amount(summary['driverReceiptAmount'])}'
          : '고객 요금(피켓 포함): ${amount(summary['customerTotalAmount'])} · 고객 수금: ${amount(summary['collectFromCustomerAmount'])}\n${mode == 'DRIVER_COLLECTS' ? '관리자 납부 수수료 합계' : '관리자 공제 합계'}: ${amount(summary['commissionAmount'])} (회사 수수료 ${amount(summary['companyCommissionAmount'])} + 피켓비 ${amount(summary['nameSignStaffAmount'])})\n기사 실수령·운행 수익: ${amount(summary['driverReceiptAmount'])}'
    else fill('short_amounts', {
      'total': amount(summary['customerTotalAmount']),
      'collect': amount(summary['collectFromCustomerAmount']),
      'commission': amount(summary['commissionAmount']),
      'receipt': amount(summary['driverReceiptAmount']),
      'income': amount(summary['driverOperatingIncomeAmount']),
    }),
    if (staffManaged)
      thai
          ? 'ผู้ดูแลจัดการป้าย คนขับไม่ต้องสำรองจ่ายหรือยื่นคำขอ รวมค่าป้ายแล้ว ห้ามเก็บเพิ่ม'
          : '관리자가 피켓 직원에게 지시·지급합니다. 기사 선납·신청은 필요 없으며, 피켓비 포함·추가 청구 금지입니다.',
    if (summary['nameSignAdvanceAmount'] is num &&
        summary['nameSignAdvanceAmount'] > 0)
      fill('short_sign', {'advance': amount(summary['nameSignAdvanceAmount'])}),
    if (summary['needsConfirmation'] == true &&
        summary['registeredPayoutAmount'] != null)
      fill('registered_amount', {
        'amount': amount(summary['registeredPayoutAmount']),
      }),
    if (summary.isEmpty || summary['needsConfirmation'] == true)
      l10n.t('admin_driver_finance_confirm'),
  ].join('\n');
}

/// No customer contact fields, API calls or inferred departure/ETA values.
List<AdminDriverCheckMessage> buildAdminDriverCheckMessages(
  Map<String, dynamic> detail,
) {
  if (_map(detail['driverFinancialSummary'])['collectionDecisionRequired'] ==
      true) {
    return [];
  }
  final raw = _text(detail['scheduledPickupAt']);
  final parsed = parseBackendServiceDateTime(raw);
  final bangkok = parsed?.toUtc().add(const Duration(hours: 7));
  final formatted = formatBackendServiceDateTimeBangkok(raw);
  final route = _map(detail['route']);
  String place(dynamic endpoint, String missing) {
    final location = _map(endpoint);
    final name = [
      _text(location['nameTh']),
      _text(location['name']),
      _text(location['displayName']),
    ].firstWhere((v) => v.isNotEmpty, orElse: () => '');
    final address = _text(location['address']);
    final parts = [
      name,
      if (address != name) address,
    ].where((v) => v.isNotEmpty).join(' · ');
    return parts.isEmpty ? missing : parts;
  }

  final assignment = adminBookingDisplayAssignment(detail) ?? <String,dynamic>{};
  final vehicle = _map(assignment['vehicle']);

  String render(String language) {
    final l10n = AppLocalizations(language);
    final missing = l10n.t('admin_driver_check_missing');
    String value(String s) => s.isEmpty ? missing : s;
    String count(dynamic n) => n is num && n >= 0 && n == n.roundToDouble()
        ? n.toInt().toString()
        : missing;
    final thai = language == 'th';
    final serviceNames = thai
        ? {
            'AIRPORT_PICKUP': 'รับจากสนามบิน',
            'AIRPORT_DROPOFF': 'ส่งสนามบิน',
            'CITY_TRANSFER': 'เดินทางระหว่างเมือง',
            'GOLF_TRANSFER': 'รับส่งสนามกอล์ฟ',
          }
        : {
            'AIRPORT_PICKUP': '공항 픽업',
            'AIRPORT_DROPOFF': '공항 샌딩',
            'CITY_TRANSFER': '도시간 이동',
            'GOLF_TRANSFER': '골프 이동',
          };
    final vehicleNames = thai
        ? {'SEDAN': 'ซีดาน', 'SUV': 'เอสยูวี', 'VAN': 'รถตู้'}
        : {'SEDAN': '세단', 'SUV': 'SUV', 'VAN': '밴'};
    final passengers = _map(detail['passengers']);
    final luggage = _map(detail['luggage']);
    final flight = _map(detail['flight']);
    final flightNumber = _text(flight['flightNumber']);
    final options = _map(detail['options']);
    final requests = [
      _text(detail['specialRequests']),
      _text(luggage['specialItems']),
      if (options['preferFemaleDriver'] == true)
        l10n.t('admin_driver_brief_female'),
    ].where((v) => v.isNotEmpty).toSet().join(' / ');
    final values = {
      'requests': requests.isEmpty
          ? ''
          : '${l10n.t('admin_driver_brief_requests')}: $requests',

      'finance': _financialMessage(detail, l10n),
      'booking': value(_text(detail['bookingNumber'])),
      'service':
          serviceNames[_text(_map(detail['serviceType'])['code'])] ?? missing,
      'date': formatted?.split(' ').first ?? missing,
      'time': formatted?.split(' ').last ?? missing,
      'weekday': bangkok == null
          ? missing
          : l10n.t('admin_driver_check_weekdays').split('|')[bangkok.weekday -
                1],
      'pickup': place(route['origin'], missing),
      'destination': place(route['destination'], missing),
      'vehicleType':
          vehicleNames[_text(_map(detail['vehicle'])['typeCode'])] ?? missing,
      'adults': count(passengers['adults']),
      'children': count(passengers['children']),
      'infants': count(passengers['infants']),
      'smallBags': count(luggage['carriers20Inch']),
      'largeBags': count(luggage['carriers24InchPlus']),
      'golfBags': count(luggage['golfBags']),
      'flight': flightNumber.isEmpty
          ? ''
          : '${thai ? '✈️ เที่ยวบิน' : '✈️ 항공편'}: $flightNumber',
      'nameSign': options['nameSign'] == true
          ? '${thai ? '🪧 ป้ายชื่อ: รวมในรายการจอง' : '🪧 피켓: 예약에 포함'}\n${l10n.t('admin_driver_check_name_sign_text')}: ${_text(options['nameSignText']).isEmpty ? l10n.t('admin_driver_check_name_sign_missing') : _text(options['nameSignText'])}'
          : '',
      'driver': value(_text(assignment['driverDisplayName'])),
      'plate': value(_text(vehicle['plateNumber'])),
    };
    // Single-pass replacement: user-supplied place names are never templates.
    return l10n
        .t('admin_driver_check_context')
        .replaceAllMapped(
          RegExp(r'\{([A-Za-z]+)\}'),
          (m) => values[m.group(1)] ?? m.group(0)!,
        )
        .replaceAll(RegExp(r'\n{3,}'), '\n\n')
        .trim();
  }

  return [
    AdminDriverCheckMessage(
      id: 'brief',
      titleKey: 'admin_driver_check_handoff',
      thai: render('th'),
      korean: render('ko'),
    ),
  ];
}
