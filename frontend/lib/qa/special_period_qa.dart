import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import '../config/app_config.dart';
import '../features/admin_pricing/pages/admin_special_period_page.dart';
import '../features/booking/widgets/step_confirmation.dart';
import '../features/booking/models/booking_wizard_state.dart';
import '../features/booking/models/service_type_option.dart';
import '../features/booking/models/location_option.dart';
import '../features/booking/models/pricing_result.dart';
import '../l10n/app_localizations.dart';

class SpecialPeriodQa extends StatefulWidget {
  const SpecialPeriodQa({super.key});
  @override
  State<SpecialPeriodQa> createState() => _SpecialPeriodQaState();
}

class _SpecialPeriodQaState extends State<SpecialPeriodQa> {
  bool ready = false;
  String? error;
  @override
  void initState() {
    super.initState();
    init();
  }

  Future<void> init() async {
    try {
      final response = await http.get(
        Uri.parse('${AppConfig.apiBaseUrl}/qa/session'),
      );
      final data = jsonDecode(response.body) as Map;
      if (data['qaOnly'] != true) throw StateError('QA only');
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString('admin_access_token', data['token'] as String);
      if (mounted) setState(() => ready = true);
    } catch (_) {
      if (mounted) setState(() => error = 'QA connection unavailable');
    }
  }

  @override
  Widget build(BuildContext context) => !ready
      ? Scaffold(
          body: Center(
            child: error == null
                ? const CircularProgressIndicator()
                : Text(error!),
          ),
        )
      : DefaultTabController(
          length: 2,
          initialIndex: Uri.base.queryParameters['panel'] == 'customer' ? 1 : 0,
          child: Scaffold(
            appBar: AppBar(
              title: const Text(
                'QA · isolated DB · no booking / payment / messages',
              ),
              bottom: TabBar(
                tabs: [
                  Tab(text: context.l10n.t('special_period_menu')),
                  const Tab(text: 'Customer quote preview'),
                ],
              ),
            ),
            body: const TabBarView(
              children: [AdminSpecialPeriodPage(), _CustomerQuoteQa()],
            ),
          ),
        );
}

class _CustomerQuoteQa extends StatefulWidget {
  const _CustomerQuoteQa();
  @override
  State<_CustomerQuoteQa> createState() => _CustomerQuoteQaState();
}

class _CustomerQuoteQaState extends State<_CustomerQuoteQa> {
  late final date = TextEditingController(
    text: Uri.base.queryParameters['date'] ?? '2026-12-25',
  );
  String vehicle = 'SEDAN';
  PricingResult? pricing;
  String? error;
  bool busy = false;
  @override
  void initState() {
    super.initState();
    load();
  }

  @override
  void dispose() {
    date.dispose();
    super.dispose();
  }

  Future<void> load() async {
    setState(() => busy = true);
    try {
      final response = await http.post(
        Uri.parse('${AppConfig.apiBaseUrl}/api/v1/bookings/pricing/calculate'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'serviceTypeCode': 'AIRPORT_PICKUP',
          'vehicleTypeCode': vehicle,
          'vehicleCount': 1,
          'scheduledPickupAt': '${date.text}T00:00:00+07:00',
        }),
      );
      if (response.statusCode != 200) throw StateError('quote');
      final result = PricingResult.fromJson(
        Map<String, dynamic>.from(jsonDecode(response.body)['data'] as Map),
      );
      if (mounted) {
        setState(() {
          pricing = result;
          error = null;
        });
      }
    } catch (_) {
      if (mounted) setState(() => error = 'QA quote unavailable');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => SingleChildScrollView(
    padding: const EdgeInsets.all(20),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Text(
          'QA reference base fare: SEDAN 1,000 / SUV 1,200 / VAN 1,400 THB. Not production fare data.',
        ),
        TextField(
          controller: date,
          decoration: const InputDecoration(
            labelText: 'QA pickup date · Thailand (YYYY-MM-DD)',
          ),
        ),
        DropdownButtonFormField<String>(
          initialValue: vehicle,
          items: [
            for (final type in ['SEDAN', 'SUV', 'VAN'])
              DropdownMenuItem(value: type, child: Text(type)),
          ],
          onChanged: busy
              ? null
              : (v) {
                  setState(() => vehicle = v!);
                  load();
                },
        ),
        FilledButton(
          onPressed: busy ? null : load,
          child: const Text('Refresh quote'),
        ),
        if (busy) const LinearProgressIndicator(),
        if (error != null) Text(error!),
        if (pricing != null)
          StepConfirmation(
            embedded: true,
            state: BookingWizardState(
              serviceType: BookingServiceType.airportPickup,
              origin: const LocationOption(
                id: 'QA-BKK',
                displayName: 'QA BKK',
                kind: LocationKind.airport,
                code: 'BKK',
              ),
              destination: const LocationOption(
                id: 'QA-HOTEL',
                displayName: 'QA Hotel',
                kind: LocationKind.place,
              ),
              pickupDate: date.text,
              pickupTime: '00:00',
              adults: 2,
              selectedVehicle: vehicle,
              pricing: pricing,
              customerName: 'QA',
              customerPhone: '+66000000000',
              messengerType: 'LINE',
              messengerId: 'QA',
            ),
          ),
      ],
    ),
  );
}
