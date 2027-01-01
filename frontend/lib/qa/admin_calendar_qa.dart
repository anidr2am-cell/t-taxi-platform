// Isolated synthetic admin calendar. No real API, database, email or push access.
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../features/admin_dispatch/pages/admin_dispatch_queue_page.dart';
import '../features/admin_dispatch/services/admin_dispatch_api_service.dart';

class AdminCalendarQa extends StatefulWidget {
  const AdminCalendarQa({super.key});
  @override
  State<AdminCalendarQa> createState() => _AdminCalendarQaState();
}

class _AdminCalendarQaState extends State<AdminCalendarQa> {
  bool ready = false, confirmed = false;
  late AdminDispatchApiService api;
  @override
  void initState() {
    super.initState();
    api = AdminDispatchApiService(
      client: MockClient(_handle),
      baseUrl: 'https://admin-calendar-20261201.preview.invalid',
    );
    _prepare();
  }

  Future<void> _prepare() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('admin_access_token', 'QA_MEMORY_ONLY');
    if (mounted) setState(() => ready = true);
  }

  Map<String, dynamic> row(
    int i, {
    bool flight = false,
    bool missing = false,
    String day = '2026-12-01',
    String pickup = '2026-12-02',
  }) => {
    'bookingNumber': 'TX20991201000$i',
    'status': 'CONFIRMED',
    'scheduledPickupAt': i == 4
        ? '${pickup}T01:00:00+07:00'
        : '${pickup}T05:00:00+07:00',
    'serviceType': {
      'code': flight ? 'AIRPORT_PICKUP' : 'CITY_TRANSFER',
      'name': flight ? 'Airport pickup' : 'City transfer',
    },
    'vehicleType': {'code': 'SEDAN', 'name': 'Sedan'},
    'origin': {'name': 'QA airport / hotel', 'address': 'QA only'},
    'destination': {'name': 'QA destination', 'address': 'QA only'},
    'customerDisplayName': 'QA synthetic guest',
    'passengerCount': 2,
    'totalAmount': 1000,
    'currency': 'THB',
    'contactStatus': 'VERIFIED',
    'vehicleTypeCode': 'SEDAN',
    'adminSchedule': {
      'basis': flight ? 'FLIGHT_DEPARTURE' : 'PICKUP',
      'localAt': flight && !missing ? '${day}T23:40:00' : null,
      'airportCode': 'ICN',
      'missing': missing,
    },
    'allowedActions': ['ASSIGN_DRIVER'],
    'primaryCta': 'ASSIGN_DRIVER',
    'activeAssignment': null,
  };
  Future<http.Response> _handle(http.Request request) async {
    final u = request.url;
    dynamic data = {};
    final rows = [
      row(1, flight: true),
      row(2, pickup: '2026-12-01'),
      row(3, flight: true, day: '2026-12-02', pickup: '2026-12-01'),
      row(4, flight: true, missing: !confirmed, pickup: '2027-01-14'),
    ];
    if (u.path.endsWith('/summary'))
      data = {
        'needsAction': 4,
        'today': confirmed ? 3 : 2,
        'flightDepartureMissing': confirmed ? 0 : 1,
        'unassigned': 4,
        'inProgress': 0,
        'settlementPending': 0,
        'issues': 0,
      };
    else if (u.path.endsWith('/flight-departure/preview'))
      data = {
        'flightNumber': 'QA123',
        'options': [
          {
            'scheduledAt': '2026-12-01T14:40:00Z',
            'scheduledLocal': '2026-12-01T23:40:00+09:00',
            'airportCode': 'ICN',
          },
        ],
      };
    else if (u.path.endsWith('/flight-departure/confirm')) {
      confirmed = true;
      data = {'confirmed': true, 'changed': true};
    } else if (u.path.endsWith('/bookings')) {
      var items = rows;
      if (u.queryParameters['view'] == 'today') {
        final from = u.queryParameters['serviceDateFrom'] ?? '2026-12-01';
        final to = u.queryParameters['serviceDateTo'] ?? '2026-12-01';
        items = rows.where((r) {
          final s = r['adminSchedule'] as Map;
          final date = ((s['localAt'] ?? r['scheduledPickupAt']) as String)
              .substring(0, 10);
          return date.compareTo(from) >= 0 && date.compareTo(to) <= 0;
        }).toList();
      }
      if (u.queryParameters['view'] == 'flight_departure_missing')
        items = rows
            .where((r) => (r['adminSchedule'] as Map)['missing'] == true)
            .toList();
      data = {'items': items, 'total': items.length};
    } else {
      return http.Response(
        jsonEncode({'success': false, 'message': 'QA endpoint disabled'}),
        403,
        headers: {'content-type': 'application/json'},
      );
    }
    return http.Response(
      jsonEncode({'success': true, 'data': data}),
      200,
      headers: {
        'content-type': 'application/json',
        'X-Preview-Backend': 'admin-calendar-memory-20261201',
      },
    );
  }

  @override
  Widget build(BuildContext context) => ready
      ? AdminDispatchQueuePage(api: api)
      : const Scaffold(body: Center(child: CircularProgressIndicator()));
}
