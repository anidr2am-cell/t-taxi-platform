import 'package:flutter_test/flutter_test.dart';
import 'package:frontend/features/booking/models/airport_shortcuts.dart';
import 'package:frontend/features/booking/models/thailand.dart';

void main() {
  test('airport shortcuts and Bangkok and Pattaya hotels remain selectable', () {
    for (final airport in AirportShortcuts.all) {
      expect(airport.isInThailand, isTrue, reason: airport.displayName);
    }
    expect(inThailand(13.7236158, 100.5143168), isTrue);
    expect(inThailand(12.9348521, 100.8826471), isTrue);
  });

  test('reject missing coordinates, Moscow, Vientiane and Siem Reap', () {
    expect(inThailand(null, null), isFalse);
    expect(inThailand(double.nan, 100), isFalse);
    expect(inThailand(55.75, 37.62), isFalse);
    expect(inThailand(17.9757, 102.6331), isFalse);
    expect(inThailand(13.36, 103.86), isFalse);
  });
}
