import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';
import 'package:url_launcher/url_launcher.dart';

const rideNavy = Color(0xff102f44);

// Payment channel alone (including card) is not proof of collection.
String collectionText(
  BuildContext context,
  String? method,
  num? amount,
  String? currency,
) {
  final ko = Localizations.localeOf(context).languageCode == 'ko';
  final known = currency != null && currency.trim().isNotEmpty;
  if (method == 'ADMIN_COLLECTED') {
    return '${known ? baht(0, currency) : "0"} · ${ko ? "수금 완료 · 중복 수금 금지" : "ชำระแล้ว ห้ามเก็บซ้ำ"}';
  }
  if (method == 'PAY_DRIVER_AT_DESTINATION' &&
      known &&
      amount != null &&
      amount >= 0) {
    return baht(amount, currency);
  }
  return ko ? '수금 전 관리자 확인' : 'สอบถามผู้ดูแลก่อนเก็บเงิน';
}

String? vehicleArt(String name) => switch (name.trim().toUpperCase()) {
  'SEDAN' || '세단' || 'รถเก๋ง' => 'sedan',
  'SUV' || '에스유브이' || 'รถ SUV' => 'suv',
  'VAN' || '밴' || 'รถตู้' => 'van',
  _ => null,
};

const sea = Color(0xff006c67);
const mint = Color(0xffdef8ef);
const heavy = TextStyle(
  fontSize: 19,
  fontWeight: FontWeight.w800,
  height: 1.32,
);
const pad = SizedBox(height: 12);

String baht(num? value, String? currency) {
  if (value == null || currency == null || currency.isEmpty) {
    return 'สอบถามผู้ดูแล';
  }
  final n = value
      .toStringAsFixed(value % 1 == 0 ? 0 : 2)
      .replaceAllMapped(RegExp(r'(\d)(?=(\d{3})+(?!\d))'), (m) => '${m[1]},');
  return currency == 'THB' ? '฿$n' : '$n $currency';
}

String serviceLabel(BuildContext context, String name) =>
    switch (name.trim().toUpperCase().replaceAll(' ', '_')) {
      'AIRPORT_PICKUP' || '공항_픽업' || 'รับที่สนามบิน' =>
        (Localizations.localeOf(context).languageCode == 'ko'
            ? '공항 픽업'
            : 'รับที่สนามบิน'),
      'AIRPORT_DROP_OFF' || 'AIRPORT_DROPOFF' || '공항_샌딩' || 'ส่งสนามบิน' =>
        (Localizations.localeOf(context).languageCode == 'ko'
            ? '공항 샌딩'
            : 'ส่งสนามบิน'),
      'INTERCITY' || '도시간_이동' =>
        (Localizations.localeOf(context).languageCode == 'ko'
            ? '도시간 이동'
            : 'เดินทางระหว่างเมือง'),
      'GOLF' || '골프_이동' =>
        (Localizations.localeOf(context).languageCode == 'ko'
            ? '골프장 이동'
            : 'รถรับส่งสนามกอล์ฟ'),
      _ => name,
    };
String vehicleLabel(BuildContext context, String name) => switch (name
    .trim()
    .toUpperCase()) {
  '세단' || 'SEDAN' =>
    (Localizations.localeOf(context).languageCode == 'ko' ? '세단' : 'รถเก๋ง'),
  '밴' || 'VAN' =>
    (Localizations.localeOf(context).languageCode == 'ko' ? '밴' : 'รถตู้'),
  '에스유브이' || 'SUV' =>
    (Localizations.localeOf(context).languageCode == 'ko' ? 'SUV' : 'รถ SUV'),
  _ => name,
};

class RiderTitle extends StatelessWidget {
  final String title;
  const RiderTitle(this.title, {super.key});
  @override
  Widget build(BuildContext context) => Row(
    children: [
      ClipRRect(
        borderRadius: BorderRadius.circular(8),
        child: Image.asset(
          'assets/images/driver_brand.png',
          width: 31,
          height: 31,
        ),
      ),
      const SizedBox(width: 8),
      Expanded(
        child: Text(
          title,
          style: heavy,
          maxLines: 2,
          overflow: TextOverflow.ellipsis,
        ),
      ),
    ],
  );
}

class RoutePreview extends StatelessWidget {
  final LatLng? from, to;
  final VoidCallback? navigate;
  const RoutePreview(this.from, this.to, {this.navigate, super.key});
  factory RoutePreview.coords(
    double? a,
    double? b,
    double? c,
    double? d, {
    VoidCallback? navigate,
  }) => RoutePreview(point(a, b), point(c, d), navigate: navigate);
  static LatLng? point(double? a, double? b) =>
      a != null &&
          b != null &&
          a.abs() < 85 &&
          b.abs() <= 180 &&
          (a != 0 || b != 0)
      ? LatLng(a, b)
      : null;
  @override
  Widget build(BuildContext context) {
    final points = [?from, ?to];
    if (points.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(15),
        child: SizedBox(
          height: 158,
          child: Stack(
            children: [
              FlutterMap(
                key: ValueKey(points.join()),
                options: MapOptions(
                  initialCenter: points.first,
                  initialZoom: 14,
                  initialCameraFit: points.length == 2 && from != to
                      ? CameraFit.coordinates(
                          coordinates: points,
                          padding: const EdgeInsets.all(35),
                          maxZoom: 15,
                        )
                      : null,
                  interactionOptions: const InteractionOptions(
                    flags: InteractiveFlag.none,
                  ),
                ),
                children: [
                  TileLayer(
                    urlTemplate: const String.fromEnvironment(
                      'MAP_TILE_URL_TEMPLATE',
                      defaultValue:
                          'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
                    ),
                    userAgentPackageName: 'taxi.trider.driver',
                  ),
                  MarkerLayer(
                    markers: [
                      for (final p in points)
                        Marker(
                          point: p,
                          width: 36,
                          height: 36,
                          child: CircleAvatar(
                            backgroundColor: Colors.white,
                            child: Icon(
                              p == from ? Icons.trip_origin : Icons.location_on,
                              color: p == from ? sea : Colors.red.shade800,
                            ),
                          ),
                        ),
                    ],
                  ),
                ],
              ),
              Positioned(
                bottom: 0,
                left: 0,
                child: Material(
                  color: Colors.white,
                  child: InkWell(
                    onTap: () => launchUrl(
                      Uri.parse('https://www.openstreetmap.org/copyright'),
                    ),
                    child: const Text(
                      ' © OpenStreetMap contributors ',
                      style: TextStyle(fontSize: 11, color: Colors.black87),
                    ),
                  ),
                ),
              ),
              if (navigate != null)
                Positioned(
                  right: 8,
                  top: 6,
                  child: FilledButton.icon(
                    onPressed: navigate,
                    icon: const Icon(Icons.navigation),
                    label: Text(
                      (Localizations.localeOf(context).languageCode == 'ko'
                          ? '길 안내'
                          : 'นำทาง'),
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class RidePanel extends StatelessWidget {
  const RidePanel({
    super.key,
    this.route,
    this.heading,
    required this.time,
    required this.service,
    required this.origin,
    required this.destination,
    required this.vehicle,
    required this.people,
    required this.bags,
    this.extra = '',
    this.fare,
    this.fee,
    this.income,
    this.map,
    this.collection,
  });
  final Widget? route, heading;
  final String time, service, origin, destination, vehicle, people, bags, extra;
  final String? fare, fee, income, collection;
  final Widget? map;
  Widget line(BuildContext context, IconData icon, String label, Color color) =>
      Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(
            icon,
            color: color,
            semanticLabel: icon == Icons.trip_origin
                ? (Localizations.localeOf(context).languageCode == 'ko'
                      ? '출발지'
                      : 'จุดรับ')
                : (Localizations.localeOf(context).languageCode == 'ko'
                      ? '도착지'
                      : 'จุดส่ง'),
          ),
          const SizedBox(width: 10),
          Expanded(child: Text(label, style: heavy)),
        ],
      );
  Widget stat(IconData icon, String label) => Text.rich(
    TextSpan(
      children: [
        WidgetSpan(
          alignment: PlaceholderAlignment.middle,
          child: Icon(icon, size: 21),
        ),
        TextSpan(text: ' $label'),
      ],
    ),
    style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
  );
  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: rideNavy,
          borderRadius: BorderRadius.circular(16),
        ),
        child: Wrap(
          spacing: 8,
          runSpacing: 5,
          alignment: WrapAlignment.spaceBetween,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            Text(
              serviceLabel(context, service),
              style: heavy.copyWith(fontSize: 16, color: Colors.white),
            ),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
              decoration: BoxDecoration(
                color: mint,
                borderRadius: BorderRadius.circular(9),
              ),
              child:
                  heading ??
                  Text(
                    time,
                    style: heavy.copyWith(color: rideNavy, fontSize: 21),
                  ),
            ),
          ],
        ),
      ),
      pad,
      if (route != null)
        route!
      else ...[
        line(context, Icons.trip_origin, origin, sea),
        Padding(
          padding: const EdgeInsets.only(left: 11),
          child: Align(
            alignment: Alignment.centerLeft,
            child: Container(width: 2, height: 14, color: sea),
          ),
        ),
        line(context, Icons.location_on, destination, const Color(0xffc53b31)),
      ],
      const Divider(height: 24),
      Wrap(
        alignment: WrapAlignment.spaceBetween,
        crossAxisAlignment: WrapCrossAlignment.center,
        spacing: 10,
        runSpacing: 6,
        children: [
          if (vehicleArt(vehicle) case final art?)
            Image.asset(
              'assets/images/vehicle_$art.png',
              width: 70,
              height: 36,
              fit: BoxFit.contain,
              excludeFromSemantics: true,
            ),
          stat(Icons.directions_car_outlined, vehicleLabel(context, vehicle)),
          stat(Icons.people_outline, people),
          stat(Icons.luggage_outlined, bags),
        ],
      ),
      if (extra.isNotEmpty) Text(extra),
      if (collection != null) ...[
        pad,
        highlight(
          (Localizations.localeOf(context).languageCode == 'ko'
              ? '고객 수금액'
              : 'เก็บเงินจากลูกค้า'),
          collection!,
          true,
        ),
      ],
      if (fare != null) ...[
        const Divider(height: 24),
        Wrap(
          alignment: WrapAlignment.spaceBetween,
          spacing: 12,
          children: [
            for (final row in [
              (
                (Localizations.localeOf(context).languageCode == 'ko'
                    ? '운임'
                    : 'ค่าโดยสาร'),
                fare,
              ),
              (
                (Localizations.localeOf(context).languageCode == 'ko'
                    ? '수수료'
                    : 'ค่าธรรมเนียม'),
                fee,
              ),
            ])
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(row.$1),
                  Text(row.$2 ?? '—', style: heavy),
                ],
              ),
          ],
        ),
      ],
      if (income != null) ...[
        pad,
        highlight(
          (Localizations.localeOf(context).languageCode == 'ko'
              ? '예상 수입'
              : 'รายได้โดยประมาณ'),
          income!,
          false,
        ),
      ],
      if (map != null) ...[pad, map!],
    ],
  );
}

Widget highlight(String title, String value, bool cash) => Container(
  padding: const EdgeInsets.all(12),
  decoration: BoxDecoration(
    color: cash ? rideNavy : mint,
    borderRadius: BorderRadius.circular(12),
  ),
  child: Wrap(
    spacing: 8,
    alignment: WrapAlignment.spaceBetween,
    crossAxisAlignment: WrapCrossAlignment.center,
    children: [
      Text(
        title,
        style: heavy.copyWith(
          fontSize: 16,
          color: cash ? Colors.white : Colors.black87,
        ),
      ),
      Text(
        value,
        style: heavy.copyWith(
          fontSize: 24,
          color: cash ? const Color(0xff78eed0) : sea,
        ),
      ),
    ],
  ),
);

class RideReview extends StatelessWidget {
  const RideReview({
    super.key,
    required this.panel,
    required this.vehicle,
    required this.cancel,
    required this.confirm,
  });
  final Widget panel;
  final String vehicle, cancel, confirm;
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: RiderTitle(
        (Localizations.localeOf(context).languageCode == 'ko'
            ? '운행 상세'
            : 'รายละเอียดงาน'),
      ),
    ),
    body: SafeArea(
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (vehicle.isNotEmpty)
            ListTile(
              shape: RoundedRectangleBorder(
                side: const BorderSide(color: sea),
                borderRadius: BorderRadius.circular(12),
              ),
              leading: const Icon(Icons.directions_car),
              title: Text(vehicle),
            ),
          if (vehicle.isNotEmpty) pad,
          panel,
        ],
      ),
    ),
    bottomNavigationBar: SafeArea(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            FilledButton(
              key: const Key('claimConfirmButton'),
              style: FilledButton.styleFrom(
                backgroundColor: sea,
                minimumSize: const Size(0, 54),
              ),
              onPressed: () => Navigator.pop(context, true),
              child: Text(confirm, style: heavy),
            ),
            TextButton(
              key: const Key('claimCancelButton'),
              onPressed: () => Navigator.pop(context, false),
              child: Text(cancel),
            ),
          ],
        ),
      ),
    ),
  );
}

typedef IncomeRow = ({
  String? at,
  num? income,
  String? currency,
  num? fare,
  num? fee,
});

class Earnings extends StatefulWidget {
  final List<IncomeRow> rows;
  final DateTime? nowUtc;
  const Earnings(this.rows, {super.key, this.nowUtc});
  @override
  State<Earnings> createState() => _EarningsState();
}

class _EarningsState extends State<Earnings> {
  int period = 0;
  @override
  Widget build(BuildContext context) {
    final now = (widget.nowUtc ?? DateTime.now()).toUtc().add(
      const Duration(hours: 7),
    );
    final day = DateTime.utc(now.year, now.month, now.day);
    final start = switch (period) {
      0 => day,
      1 => day.subtract(Duration(days: day.weekday - 1)),
      _ => DateTime.utc(now.year, now.month),
    };
    final rows = widget.rows.where((e) {
      final s = e.at ?? '';
      final raw = DateTime.tryParse(s);
      if (raw == null) return false;
      final date = raw.isUtc
          ? raw.add(const Duration(hours: 7))
          : DateTime.utc(
              raw.year,
              raw.month,
              raw.day,
              raw.hour,
              raw.minute,
              raw.second,
            );
      return !date.isBefore(start) && !date.isAfter(now);
    }).toList();
    String total(num? Function(IncomeRow) get) {
      if (rows.isEmpty ||
          rows.any(
            (e) =>
                get(e) == null ||
                e.currency != rows.first.currency ||
                e.currency == null,
          )) {
        return '—';
      }
      return baht(
        rows.fold<num>(0, (n, e) => n + get(e)!),
        rows.first.currency,
      );
    }

    return Padding(
      padding: const EdgeInsets.all(12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SegmentedButton<int>(
            showSelectedIcon: false,
            segments: [
              ButtonSegment(
                value: 0,
                label: Text(
                  (Localizations.localeOf(context).languageCode == 'ko'
                      ? '오늘'
                      : 'วันนี้'),
                ),
              ),
              ButtonSegment(
                value: 1,
                label: Text(
                  (Localizations.localeOf(context).languageCode == 'ko'
                      ? '이번 주'
                      : 'สัปดาห์นี้'),
                ),
              ),
              ButtonSegment(
                value: 2,
                label: Text(
                  (Localizations.localeOf(context).languageCode == 'ko'
                      ? '이번 달'
                      : 'เดือนนี้'),
                ),
              ),
            ],
            selected: {period},
            onSelectionChanged: (v) => setState(() => period = v.single),
          ),
          pad,
          Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              color: rideNavy,
              borderRadius: BorderRadius.circular(16),
            ),
            child: Column(
              children: [
                Text(
                  (Localizations.localeOf(context).languageCode == 'ko'
                      ? '예상 수입 • 운행 완료'
                      : 'รายได้โดยประมาณ • งานที่เสร็จแล้ว'),
                  style: TextStyle(color: Colors.white),
                ),
                Text(
                  total((e) => e.income),
                  style: heavy.copyWith(fontSize: 36, color: Colors.white),
                ),
                Text(
                  (Localizations.localeOf(context).languageCode == 'ko'
                      ? '${rows.length}건 • 불러온 내역 기준'
                      : '${rows.length} งาน • เฉพาะรายการที่โหลด'),
                  style: const TextStyle(color: Colors.white),
                ),
              ],
            ),
          ),
          pad,
          for (final row in [
            (
              (Localizations.localeOf(context).languageCode == 'ko'
                  ? '총 운임'
                  : 'ค่าโดยสารรวม'),
              total((e) => e.fare),
            ),
            (
              (Localizations.localeOf(context).languageCode == 'ko'
                  ? '총 수수료'
                  : 'ค่าธรรมเนียมรวม'),
              total((e) => e.fee),
            ),
          ])
            Wrap(
              alignment: WrapAlignment.spaceBetween,
              children: [
                Text(row.$1),
                Text(row.$2, style: heavy),
              ],
            ),
          pad,
          Text(
            (Localizations.localeOf(context).languageCode == 'ko'
                ? '전체 정산 내역 • 모든 기간'
                : 'รายการชำระทั้งหมด • ทุกช่วงเวลา'),
            style: heavy,
          ),
        ],
      ),
    );
  }
}
