// Synthetic, read-only QA. No real API, DB, mail or push access.
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../features/admin_dispatch/pages/admin_booking_detail_page.dart';
import '../features/admin_dispatch/pages/admin_dispatch_queue_page.dart';
import '../features/admin_dispatch/services/admin_dispatch_api_service.dart';
import '../features/admin_settlement/services/admin_settlement_api_service.dart';

const qaTripAssignment = {
  'assignmentId': 5,
  'driverId': 15,
  'driverDisplayName': 'QA Driver Somchai',
  'status': 'COMPLETED',
  'isActive': false,
  'assignedAt': '2026-12-01T09:00:00+07:00',
  'completedAt': '2026-12-01T12:00:00+07:00',
  'vehicle': {
    'typeCode': 'SEDAN',
    'typeName': 'Sedan',
    'plateNumber': 'QA-555',
    'modelName': 'QA Toyota',
  },
};
Map<String, dynamic> qaTrip(String kind) {
  final completed = kind == 'completed' || kind == 'missing';
  final active = kind == 'active';
  final assignment = active
      ? {
          ...qaTripAssignment,
          'assignmentId': 6,
          'driverDisplayName': 'QA Current Driver',
          'status': 'ASSIGNED',
          'isActive': true,
        }
      : null;
  return {
    'bookingNumber': 'QA-${kind.toUpperCase()}',
    'status': completed
        ? 'COMPLETED'
        : active
        ? 'SETTLEMENT_PENDING'
        : 'OPEN',
    'serviceType': {'code': 'CITY_TRANSFER', 'name': 'City transfer'},
    'vehicleType': {'code': 'SEDAN', 'name': 'Sedan'},
    'scheduledPickupAt': '2026-12-01T10:00:00+07:00',
    'updatedAt': '2026-12-01T12:00:00+07:00',
    'origin': {'name': 'QA Hotel', 'address': 'Synthetic location'},
    'destination': {'name': 'QA Airport', 'address': 'Synthetic location'},
    'route': {
      'origin': {'name': 'QA Hotel', 'address': 'Synthetic location'},
      'destination': {'name': 'QA Airport', 'address': 'Synthetic location'},
    },
    'customer': {'name': 'QA synthetic guest', 'phone': null},
    'customerDisplayName': 'QA synthetic guest',
    'passengerCount': 1,
    'pricing': {
      'totalAmount': 1000,
      'currency': 'THB',
      'paymentMethod': 'PAY_DRIVER',
      'paymentStatus': 'PAID',
      'chargeItems': [],
    },
    'totalAmount': 1000,
    'currency': 'THB',
    'commissionStatus': completed ? 'PAID' : 'DUE',
    'contactStatus': 'VERIFIED',
    'activeAssignment': assignment,
    'completedAssignment': kind == 'completed' ? qaTripAssignment : null,
    'assignmentHistory': kind == 'completed' ? [qaTripAssignment] : [],
    'operations': {
      'primaryCta': completed
          ? 'STATUS_HISTORY'
          : active
          ? 'SETTLEMENT_DETAIL'
          : 'ASSIGN_DRIVER',
      'severity': 'NORMAL',
      'actionReasons': [],
    },
    'primaryCta': completed
        ? 'STATUS_HISTORY'
        : active
        ? 'SETTLEMENT_DETAIL'
        : 'ASSIGN_DRIVER',
    'allowedActions': kind == 'open' ? ['ASSIGN_DRIVER'] : [],
    'statusHistory': completed
        ? [
            {
              'fromStatus': 'SETTLEMENT_PENDING',
              'toStatus': 'COMPLETED',
              'changedByRole': 'ADMIN',
              'createdAt': '2026-12-01T12:00:00+07:00',
              'memo': 'QA only',
            },
          ]
        : [],
  };
}

class _QaSettlement extends AdminSettlementApiService {
  @override
  Future<Map<String, dynamic>> getSettlement(String n) async => {
    'bookingNumber': n,
    'commissionStatus': 'PAID',
    'commissionAmount': 200,
    'currency': 'THB',
  };
}

class CompletedDriverQa extends StatefulWidget {
  const CompletedDriverQa({super.key});
  @override
  State<CompletedDriverQa> createState() => _CompletedDriverQaState();
}

class _CompletedDriverQaState extends State<CompletedDriverQa> {
  bool ready = false;
  late AdminDispatchApiService api;
  @override
  void initState() {
    super.initState();
    api = AdminDispatchApiService(
      baseUrl: 'https://completed-driver-20261205.preview.invalid',
      client: MockClient(handle),
    );
    prepare();
  }

  Future<void> prepare() async {
    final p = await SharedPreferences.getInstance();
    await p.setString('admin_access_token', 'QA_MEMORY_ONLY');
    if (mounted) setState(() => ready = true);
  }

  Future<http.Response> handle(http.Request req) async {
    if (req.method != 'GET')
      return http.Response(
        jsonEncode({'success': false, 'message': 'QA read-only'}),
        403,
      );
    dynamic data = {};
    final path = req.url.path;
    if (path.endsWith('/summary'))
      data = {
        'needsAction': 1,
        'today': 0,
        'unassigned': 1,
        'inProgress': 0,
        'settlementPending': 1,
        'completed': 1,
        'issues': 0,
      };
    else if (path.endsWith('/bookings')) {
      final all = [qaTrip('completed'), qaTrip('active'), qaTrip('open')];
      final view = req.url.queryParameters['view'];
      final rows = view == 'completed'
          ? all.take(2).toList()
          : view == 'needs_action'
          ? [all.last]
          : all;
      data = {'items': rows, 'page': 1, 'page_size': 20, 'total': rows.length};
    } else if (path.endsWith('/notes'))
      data = {'items': [], 'total': 0};
    else if (path.endsWith('/receipt-email'))
      data = {'eligible': false, 'configured': false, 'reason': 'QA_READ_ONLY'};
    else if (path.endsWith('/review-request'))
      data = {'eligible': false};
    else if (path.contains('/bookings/'))
      data = qaTrip(Uri.base.queryParameters['case'] ?? 'completed');
    return http.Response(
      jsonEncode({'success': true, 'data': data}),
      200,
      headers: {
        'content-type': 'application/json',
        'X-Preview-Backend': 'completed-driver-memory-20261205',
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    if (!ready)
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    final content = Uri.base.queryParameters['screen'] == 'queue'
        ? AdminDispatchQueuePage(api: api)
        : AdminBookingDetailPage(
            bookingNumber:
                qaTrip(
                      Uri.base.queryParameters['case'] ?? 'completed',
                    )['bookingNumber']
                    as String,
            api: api,
            settlementApi: _QaSettlement(),
            onChanged: () {},
          );
    return Column(
      children: [
        const Material(
          color: Color(0xfffff1d6),
          child: SafeArea(
            bottom: false,
            child: Padding(
              padding: EdgeInsets.all(8),
              child: Text('QA · synthetic bookings · read-only'),
            ),
          ),
        ),
        Expanded(child: content),
      ],
    );
  }
}
