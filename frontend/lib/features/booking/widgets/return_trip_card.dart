import 'package:flutter/material.dart';
import 'package:phone_numbers_parser/phone_numbers_parser.dart';
import '../../../l10n/app_localizations.dart';
import '../models/booking_wizard_route_args.dart';
import '../models/booking_wizard_state.dart';
import '../models/location_option.dart';
import '../models/service_type_option.dart';
import '../utils/booking_contact_preference.dart';
import 'customer_booking_edit_card.dart';

const returnCopy = {
  'ko': [
    '귀국편 차량도 필요하신가요?',
    '숙소 → 공항 · 날짜와 요금을 새로 확인하세요.',
    '귀국편 차량 예약하기',
    '예약 정보를 불러오지 못했습니다. 다시 시도해 주세요.',
  ],
  'en': [
    'Need a ride back?',
    'Hotel → airport · Check the new date and fare.',
    'Book a return ride',
    'Could not load the trip. Please retry.',
  ],
  'zh': ['需要送机吗？', '酒店 → 机场 · 请重新确认日期和车费。', '预订送机', '加载失败，请重试。'],
  'zh-TW': ['需要送機嗎？', '飯店 → 機場 · 請重新確認日期和車資。', '預約送機', '載入失敗，請再試一次。'],
  'ja': [
    '帰りの送迎も必要ですか？',
    'ホテル → 空港 · 日付と料金をご確認ください。',
    '空港への送迎を予約',
    '読み込めませんでした。再度お試しください。',
  ],
  'ru': [
    'Нужен обратный трансфер?',
    'Отель → аэропорт · Уточните дату и стоимость.',
    'Заказать поездку в аэропорт',
    'Не удалось загрузить данные. Повторите попытку.',
  ],
};

BookingWizardRouteArgs? returnArgs(Map data) {
  if (data['available'] != true) return null;
  LocationOption? point(String key, bool airport) {
    final p = data[key];
    if (p is! Map) return null;
    final lat = double.tryParse('${p['lat']}'),
        lng = double.tryParse('${p['lng']}');
    final label = (p['name'] ?? p['address'] ?? '').toString().trim();
    final code = p['code']?.toString();
    if (lat == null ||
        lng == null ||
        !lat.isFinite ||
        !lng.isFinite ||
        lat.abs() > 90 ||
        lng.abs() > 180 ||
        label.isEmpty ||
        (airport && (code ?? '').isEmpty))
      return null;
    return LocationOption(
      id: airport ? 'airport:$code' : 'place:${p['placeId'] ?? label}',
      kind: airport ? LocationKind.airport : LocationKind.place,
      displayName: label,
      name: label,
      address: p['address'],
      code: code,
      placeId: p['placeId'],
      latitude: lat,
      longitude: lng,
    );
  }

  final from = point('origin', false), to = point('destination', true);
  int count(String key) => int.tryParse('${data[key]}') ?? 0;
  var dial = '', phone = '';
  final raw = (data['phone'] ?? '').toString();
  if (raw.startsWith('+')) {
    try {
      final n = PhoneNumber.parse(raw);
      dial = '+${n.countryCode}';
      phone = n.nsn;
    } catch (_) {
      /* Require fresh entry for ambiguous numbers. */
    }
  }
  final type = BookingContactPreference.normalize(data['messengerType']);
  return BookingWizardRouteArgs(
    serviceType: BookingServiceType.airportDropoff,
    freshEntry: true,
    origin: from,
    destination: to,
    returnSeed: BookingWizardState(
      adults: count('adults').clamp(1, 999),
      children: count('children'),
      infants: count('infants'),
      luggage20: count('luggage20'),
      luggage24: count('luggage24'),
      golfBags: count('golfBags'),
      specialLuggageCount: count('specialLuggageCount'),
      selectedVehicle: data['vehicle'],
      customerName: data['name'] ?? '',
      customerPhone: phone,
      customerCountryCode: dial,
      messengerType: type,
      messengerId: BookingContactPreference.usesPhone(type)
          ? (phone.isEmpty ? '' : raw)
          : data['messengerId'] ?? '',
    ),
  );
}

class ReturnTripCard extends StatefulWidget {
  const ReturnTripCard({
    super.key,
    required this.service,
    required this.status,
    required this.number,
    required this.guest,
    required this.customer,
    this.loader,
  });
  final String? service, customer;
  final String status, number, guest;
  final Future<Map<String, dynamic>> Function()? loader;
  @override
  State<ReturnTripCard> createState() => _ReturnState();
}

class _ReturnState extends State<ReturnTripCard> {
  Future<Map<String, dynamic>>? pending;
  bool busy = false;
  bool get eligible =>
      widget.service == 'AIRPORT_PICKUP' &&
      !['CANCELLED', 'NO_SHOW'].contains(widget.status) &&
      (widget.guest.isNotEmpty || (widget.customer ?? '').isNotEmpty);
  Future<Map<String, dynamic>> load() =>
      widget.loader?.call() ??
      CustomerBookingEditApi().request(
        widget.number,
        widget.guest,
        widget.customer,
        returnTrip: true,
      );
  @override
  void didUpdateWidget(ReturnTripCard old) {
    super.didUpdateWidget(old);
    if (old.number != widget.number ||
        old.guest != widget.guest ||
        old.customer != widget.customer ||
        old.status != widget.status)
      pending = null;
  }

  @override
  Widget build(BuildContext context) {
    if (!eligible) return const SizedBox.shrink();
    final t = returnCopy[context.l10n.languageCode] ?? returnCopy['en']!;
    return FutureBuilder<Map<String, dynamic>>(
      future: pending ??= load(),
      builder: (context, snap) {
        if (snap.connectionState == ConnectionState.done && snap.hasError) {
          return TextButton.icon(
            icon: const Icon(Icons.refresh),
            label: Text(t[3]),
            onPressed: () => setState(() => pending = null),
          );
        }
        if (snap.connectionState != ConnectionState.done ||
            snap.data?['available'] != true)
          return const SizedBox.shrink();
        return Card(
          color: const Color(0xffe9f7f5),
          margin: const EdgeInsets.symmetric(vertical: 12),
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(t[0], style: Theme.of(context).textTheme.titleMedium),
                const SizedBox(height: 6),
                Text(t[1]),
                const SizedBox(height: 12),
                FilledButton.icon(
                  style: FilledButton.styleFrom(
                    backgroundColor: const Color(0xff086763),
                    minimumSize: const Size(0, 50),
                  ),
                  icon: const Icon(Icons.flight_takeoff),
                  label: Text(t[2]),
                  onPressed: busy
                      ? null
                      : () async {
                          final request = pending;
                          setState(() => busy = true);
                          try {
                            final args = returnArgs(await load());
                            if (!mounted || pending != request) return;
                            if (args == null) {
                              setState(() => pending = null);
                              return;
                            }
                            await Navigator.of(
                              this.context,
                            ).pushNamed('/booking', arguments: args);
                            if (mounted) setState(() => pending = null);
                          } catch (_) {
                            if (mounted)
                              ScaffoldMessenger.of(
                                this.context,
                              ).showSnackBar(SnackBar(content: Text(t[3])));
                          } finally {
                            if (mounted) setState(() => busy = false);
                          }
                        },
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}
