import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../features/admin_dispatch/pages/admin_manual_booking_create_page.dart';
import '../features/admin_dispatch/services/admin_dispatch_api_service.dart';
import '../features/booking/services/booking_api_service.dart';
import '../features/booking/services/vehicle_type_api_service.dart';
import 'completed_driver_qa.dart';

// Synthetic memory-only editor. No production API, DB, email or push connection.
class AdminCustomerEditQa extends StatefulWidget {
  const AdminCustomerEditQa({super.key});
  @override
  State<AdminCustomerEditQa> createState() => _AdminCustomerEditQaState();
}

class _AdminCustomerEditQaState extends State<AdminCustomerEditQa> {
  late final MockClient client;
  late Map<String, dynamic> detail;
  Map<String, dynamic>? saved;
  bool ready = false;
  @override
  void initState() {
    super.initState();
    detail = {
      ...qaTrip('active'),
      'bookingNumber': 'TX202612200001', 'bookingSource': 'CUSTOMER',
      'status': 'DRIVER_ASSIGNED', 'manualCallActions': {'canEdit': true, 'canCancel': false},
      'scheduledPickupAt': '2026-12-20T10:00:00+07:00',
      'vehicle': {'typeCode': 'SEDAN'},
      'route': {
        'origin': {'name': 'QA Hotel', 'address': 'Synthetic hotel', 'lat': 12.95, 'lng': 100.89},
        'destination': {'name': 'QA Airport', 'address': 'Synthetic airport', 'lat': 13.69, 'lng': 100.75},
      },
      'customer': {'customerUserId': 12, 'name': 'QA synthetic guest', 'phone': '+66800000000', 'email': 'qa@example.invalid', 'messengerType': 'LINE', 'messengerId': 'QA ONLY'},
      'passengers': {'adults': 2, 'children': 0, 'infants': 0},
      'luggage': {'carriers20Inch': 1, 'carriers24InchPlus': 0, 'golfBags': 0},
      'pricing': {'paymentMethod': 'CARD', 'paymentStatus': 'PAID', 'totalAmount': 1400, 'currency': 'THB', 'chargeItems': []},
      'options': {'nameSign': true, 'nameSignText': 'QA SIGN', 'preferFemaleDriver': false},
      'specialRequests': 'QA: Please help with luggage',
    };
    client = MockClient((request) async {
      dynamic data = {};
      if (request.method == 'PATCH' && request.url.path.endsWith('/manual')) {
        saved = Map<String, dynamic>.from(jsonDecode(request.body) as Map);
        if (saved!['preserveFareConfirmed'] != true || ['payoutAmount', 'paymentCollection', 'customerChargeAmount'].any(saved!.containsKey)) {
          return http.Response('{"success":false,"message":"QA financial guard"}', 409);
        }
        data = {'bookingNumber': detail['bookingNumber']};
      } else if (request.method != 'GET') {
        return http.Response('{"success":false,"message":"QA only"}',403);
      } else if (request.url.path.endsWith('/vehicles/types')) {
        data = [{'code': 'SEDAN'}, {'code': 'SUV'}, {'code': 'VAN'}];
      } else if (request.url.path.contains('/bookings/')) {
        data = detail;
      }
      return http.Response(jsonEncode({'success': true, 'data': data}),200,headers: {'content-type':'application/json'});
    });
    prepare();
  }
  Future<void> prepare() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('admin_access_token','QA_MEMORY_ONLY');
    if (mounted) setState(() => ready = true);
  }
  Future<void> open() async {
    await Navigator.of(context).push(MaterialPageRoute<bool>(builder: (_) => Scaffold(
      appBar: AppBar(title: const Text('QA · CUSTOMER booking · memory only')),
      body: AdminManualBookingCreatePage(
        editBookingNumber: 'TX202612200001',
        dispatchApi: AdminDispatchApiService(baseUrl:'https://customer-edit.preview.invalid',client:client),
        vehicleTypeApi: VehicleTypeApiService(baseUrl:'https://customer-edit.preview.invalid',client:client),
        bookingApi: BookingApiService.test(baseUrl:'https://customer-edit.preview.invalid',client:client),
      ),
    )));
    if (mounted) setState(() {});
  }
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('QA · Customer booking edit')),
    body: Padding(padding: const EdgeInsets.all(24), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch,children:[
      const Text('가상 고객 예약 · 메모리에서만 저장됩니다. 실제 예약·결제·배정·메시지는 변경되지 않습니다.'),
      const SizedBox(height:24),
      FilledButton(onPressed:ready?open:null,child:const Text('고객 예약 수정 미리보기')),
      if(saved != null) ...[
        const SizedBox(height:24),
        const Text('QA 저장 완료 · 기존 CARD / PAID / 1,400 THB / 기사 배정 유지'),
        Text('요청사항: ${saved!['memo'] ?? ''}'),
      ],
    ])),
  );
}
