import 'dart:io';
import 'dart:typed_data';
import 'package:flutter_test/flutter_test.dart';
import 'package:frontend/theme/app_fonts.dart';

// Read real OpenType cmaps: a family name alone does not prove glyph coverage.
bool covers(ByteData b, int cp) {
  int u16(int p) => b.getUint16(p);
  int u32(int p) => b.getUint32(p);
  for (var t = 0; t < u16(4); t++) {
    final table = 12 + t * 16;
    if (u32(table) != 0x636d6170) continue;
    final cmap = u32(table + 8);
    for (var i = 0; i < u16(cmap + 2); i++) {
      final p = cmap + u32(cmap + 8 + i * 8);
      if (u16(p) == 12) {
        for (var j = 0; j < u32(p + 12); j++) {
          final g = p + 16 + j * 12;
          if (cp >= u32(g) && cp <= u32(g + 4) && u32(g + 8) + cp - u32(g) != 0)
            return true;
        }
      } else if (u16(p) == 4 && cp <= 0xffff) {
        final n = u16(p + 6) ~/ 2;
        final ends = p + 14, starts = p + 16 + n * 2;
        final deltas = starts + n * 2, ranges = deltas + n * 2;
        for (var j = 0; j < n; j++) {
          if (cp < u16(starts + j * 2) || cp > u16(ends + j * 2)) continue;
          final delta = b.getInt16(deltas + j * 2);
          final r = u16(ranges + j * 2);
          var glyph = r == 0
              ? cp
              : u16(ranges + j * 2 + r + 2 * (cp - u16(starts + j * 2)));
          if (glyph != 0 && ((glyph + delta) & 0xffff) != 0) return true;
        }
      }
    }
  }
  return false;
}

void main() {
  test('bundled fallback covers booking arrows and currency glyphs', () {
    final files = Directory(
      'assets/fonts',
    ).listSync().whereType<File>().where((f) => f.path.endsWith('.ttf'));
    final fonts = files
        .map((f) => ByteData.sublistView(f.readAsBytesSync()))
        .toList();
    expect(AppFonts.fallbackFamilies, contains(AppFonts.symbolsFamily));
    final symbols = ByteData.sublistView(
      File('assets/fonts/NotoSansSymbols.ttf').readAsBytesSync(),
    );
    for (final cp in '→↔'.runes) {
      expect(
        covers(symbols, cp),
        isTrue,
        reason: 'symbol U+${cp.toRadixString(16)}',
      );
    }
    for (final cp in '→↔฿″′·–—…'.runes) {
      expect(
        fonts.any((b) => covers(b, cp)),
        isTrue,
        reason: 'booking U+${cp.toRadixString(16)}',
      );
    }
  });
}
