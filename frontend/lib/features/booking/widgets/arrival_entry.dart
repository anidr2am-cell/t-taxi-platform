import 'package:flutter/material.dart';
import '../pages/guest_booking_lookup_page.dart';
import '../../../l10n/app_localizations.dart';
import 'arrival_copy.dart';
import 'gate_arrival_action.dart';

Widget? arrivalEntry(Uri uri) {
  final number = uri.queryParameters['bookingNumber'];
  if (number == null ||
      !RegExp(r'^TX[0-9]{12}$').hasMatch(number) ||
      !RegExp(r'^arrival:[a-f0-9]{64}$').hasMatch(uri.fragment))
    return null;
  return Builder(
    builder: (context) {
      final words =
          arrivalCopy[context.l10n.languageCode] ?? arrivalCopy['en']!;
      return Scaffold(
        appBar: AppBar(title: const Text('TRider · BKK')),
        body: SafeArea(
          child: ListView(
            padding: const EdgeInsets.all(20),
            children: [
              Text(number, style: Theme.of(context).textTheme.titleLarge),
              const SizedBox(height: 20),
              GateArrivalAction(
                bookingNumber: number,
                guestToken: uri.fragment,
                nameSign: uri.queryParameters['arrival'] == 'gate3',
              ),
              OutlinedButton(
                onPressed: () => Navigator.of(context).push(
                  MaterialPageRoute(
                    builder: (_) => GuestBookingLookupPage(
                      enableCustomerTools: true,
                      initialBookingNumber: number,
                    ),
                  ),
                ),
                child: Text(words[4]),
              ),
            ],
          ),
        ),
      );
    },
  );
}
