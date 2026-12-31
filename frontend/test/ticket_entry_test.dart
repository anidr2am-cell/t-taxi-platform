import 'package:flutter_test/flutter_test.dart';
import 'package:frontend/features/booking/widgets/ticket_entry.dart';

void main() {
  test('Korea departure and next-day Thai arrival retain local days', () {
    final flight = ticketFlight(
      'BX725',
      '2027-01-13',
      '2000',
      '+09:00',
      '2027-01-14',
      '00:10',
      'BKK',
    )!;
    expect(flight.departure.scheduledAt, '2027-01-13T11:00:00.000Z');
    expect(flight.arrival.scheduledAt, '2027-01-13T17:10:00.000Z');
    expect(flight.arrival.scheduledLocal, '2027-01-14T00:10:00+07:00');
  });
  test('reject impossible dates, reversed times and missing offset', () {
    for (final value in ['24:00', '00:00', '26:99', 'abc']) {
      expect(
        ticketFlight(
          'BX725',
          '2027-01-13',
          '20:00',
          '+09:00',
          '2027-01-13',
          value,
          'BKK',
        ),
        isNull,
      );
    }
    expect(
      ticketFlight(
        'BX725',
        '2027-01-13',
        '20:00',
        '',
        '2027-01-14',
        '0010',
        'BKK',
      ),
      isNull,
    );
    expect(
      ticketFlight(
        'BX725',
        '2027-02-29',
        '20:00',
        '+09:00',
        '2027-03-01',
        '0010',
        'BKK',
      ),
      isNull,
    );
  });
  test('every language has complete ticket labels', () {
    expect(flightHelp.length, greaterThanOrEqualTo(7));
    for (final row in flightHelp.values) {
      expect(row.length, 14);
      expect(row.every((s) => s.isNotEmpty), isTrue);
    }
  });
}
