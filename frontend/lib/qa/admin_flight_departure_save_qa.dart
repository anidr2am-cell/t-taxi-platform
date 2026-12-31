// Synthetic memory-only preview. No database, notification or production API.
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../features/admin_dispatch/pages/admin_manual_booking_create_page.dart';
import '../features/admin_dispatch/services/admin_dispatch_api_service.dart';
import '../features/booking/services/booking_api_service.dart';
import '../features/booking/services/flight_lookup_api_service.dart';
import '../features/booking/services/vehicle_type_api_service.dart';

class AdminFlightDepartureSaveQa extends StatefulWidget {
  const AdminFlightDepartureSaveQa({super.key});
  @override
  State<AdminFlightDepartureSaveQa> createState() => _QaState();
}

class _QaState extends State<AdminFlightDepartureSaveQa> {
  bool ready = false;
  Map<String, dynamic>? saved;
  late MockClient client;
  final year = DateTime.now().year + 1;
  final ticket = Uri.base.queryParameters['case'] == 'BX725';
  static const base = 'https://flight-save.preview.invalid';
  @override
  void initState() {
    super.initState();
    client = MockClient((request) async {
      dynamic data = {};
      final path = request.url.path;
      if (path.contains('/flights/')) {
        if (ticket) {
          return http.Response('{"error_code":"FLIGHT_NOT_FOUND","message":"QA"}',404);
        }
        data = {
          'flightNumber': '7C2551',
          'departure': {'airportCode': 'ICN', 'scheduledAt': '2099-12-01T15:40:00Z', 'scheduledLocal': '2099-12-02T00:40:00+09:00'},
          'arrival': {'airportCode': 'BKK', 'scheduledAt': '2099-12-01T22:00:00Z', 'scheduledLocal': '2099-12-02T05:00:00+07:00'},
        };
      } else if (request.method == 'PATCH' && path.endsWith('/manual')) {
        saved = Map<String, dynamic>.from(jsonDecode(request.body));
        data = {'bookingNumber': 'TX209912020001'};
      } else if (request.method != 'GET') {
        return http.Response('{"message":"Blocked in QA"}', 403);
      } else if (path.endsWith('/vehicles/types')) {
        data = [{'code': 'SEDAN'}, {'code': 'SUV'}, {'code': 'VAN'}];
      } else if (path.contains('/bookings/')) {
        data = {
          'bookingNumber': 'TX209912020001', 'bookingSource': 'CUSTOMER',
          'status': 'CONFIRMED', 'manualCallActions': {'canEdit': true},
          'scheduledPickupAt': ticket ? '$year-01-14T02:00:00+07:00' : '2099-12-02T05:00:00+07:00',
          'vehicle': {'typeCode': 'SEDAN'}, 'serviceType': {'code': 'AIRPORT_PICKUP'},
          'route': {
            'origin': {'name': 'BKK', 'address': 'QA airport', 'lat': 13.69, 'lng': 100.75, 'airportIata': 'BKK'},
            'destination': {'name': 'QA Hotel', 'address': 'Synthetic hotel', 'lat': 12.95, 'lng': 100.89},
          },
          'flight': ticket ? {'flightNumber':'BX725', 'flightDate':'$year-01-13','airportIata':'BKK'} : {'flightNumber': '7C2551', 'airportIata': 'BKK'},
          'customer': {'name': 'QA synthetic guest', 'phone': '+66800000000', 'messengerType': 'LINE', 'messengerId': 'QA ONLY'},
          'passengers': {'adults': 1, 'children': 0, 'infants': 0},
          'luggage': {'carriers20Inch': 1, 'carriers24InchPlus': 0, 'golfBags': 0},
          'pricing': {'paymentMethod': 'CARD', 'paymentStatus': 'PAID', 'totalAmount': 1400, 'currency': 'THB', 'chargeItems': []},
        };
      }
      return http.Response(jsonEncode({'success': true, 'data': data}), 200, headers: {'content-type': 'application/json'});
    });
    prepare();
  }
  Future<void> prepare() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('admin_access_token', 'QA_MEMORY_ONLY');
    if (mounted) setState(() => ready = true);
  }
  Future<void> open() async {
    await Navigator.of(context).push(MaterialPageRoute<bool>(builder: (_) => Scaffold(
      appBar: AppBar(title: const Text('QA · 항공편 출발 일시 저장')),
      body: AdminManualBookingCreatePage(
        editBookingNumber: 'TX209912020001',
        dispatchApi: AdminDispatchApiService(baseUrl: base, client: client),
        bookingApi: BookingApiService.test(baseUrl: base, client: client),
        vehicleTypeApi: VehicleTypeApiService(baseUrl: base, client: client),
        flightLookupApi: FlightLookupApiService.test(baseUrl: base, client: client),
      ),
    )));
    if (mounted) setState(() {});
  }
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('격리 미리보기 · 가상 예약')),
    body: SingleChildScrollView(padding: const EdgeInsets.all(24), child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Text('운영 데이터·메일·알림과 연결되지 않습니다. 검색 → 조회 결과 확인 → 저장 순서로 테스트하세요.'),
        const SizedBox(height: 16),
        FilledButton(onPressed: ready ? open : null, child: const Text('항공편 선택·저장 테스트')),
        const SizedBox(height: 24),
        if(ticket)
          Text('BX725 · 가상 일정 · ${year}년 1월 13일 한국 출발, 14일 태국 도착\n예약 수정 → 편명 옆 돋보기 → 항공권 시간 직접 입력\n출발 20:00 · UTC+09:00 → 도착 날짜 14일 · 00:10 → 입력 내용 확인 → 도착 50분 후 선택\n예상 픽업은 14일 01:00입니다.')
        else const Text('테스트 항공편 7C2551 · 출발 2099-12-02 00:40 ICN (+09:00) / 태국 도착·픽업 05:00 (+07:00)'),
        const Text('미확인 목록: 진행 중인 미확인 예약만 표시. SETTLEMENT_PENDING·COMPLETED 제외는 백엔드 자동 테스트로 검증합니다.'),
        if (saved != null) ...[
          const SizedBox(height: 24),
          const Text('저장 요청 확인 (메모리만 사용)'),
          Text(saved!['scheduledPickupAt'].toString()),
          SelectableText(const JsonEncoder.withIndent('  ').convert(saved!['transfer'])),
        ],
      ],
    )),
  );
}
