import 'package:flutter_test/flutter_test.dart';
import 'package:frontend/providers/booking_provider.dart';
import 'package:frontend/l10n/driver_text.dart';
import 'package:frontend/l10n/app_localizations.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  test('Driver preferences are scoped and Thai by default', () async {
    SharedPreferences.setMockInitialValues({});
    final prefs = await SharedPreferences.getInstance();
    LocaleState enter(String path) =>
        LocaleState(entryUri: Uri.parse(path), driverPrefs: prefs);
    for (final path in [
      '/driver',
      '/driver/login',
      '/driver/home',
      '/driver/apply',
      '/driver?lang=en',
    ]) {
      expect(enter(path).languageCode, 'th');
    }
    enter('/driver').setLanguage('ko');
    expect(enter('/driver/home').languageCode, 'ko');
    expect(enter('/?lang=ja').languageCode, 'ja');
    enter('/driver').setLanguage('th');
    expect(enter('/driver').languageCode, 'th');
    expect(enter('/').languageCode, 'ko');
  });
  test('Driver labels do not mix scripts or lose arguments', () {
    for (final key in driverLabels.keys) {
      final th = AppLocalizations('th').t(key);
      final ko = AppLocalizations('ko').t(key);
      expect(th, matches(RegExp('[ก-๛]')), reason: key);
      expect(ko, matches(RegExp('[가-힣]')), reason: key);
      expect(th, isNot(matches(RegExp('[가-힣]'))), reason: key);
      expect(ko, isNot(matches(RegExp('[ก-๛]'))), reason: key);
      List<String> args(String s) =>
          RegExp(r'\{\w+\}').allMatches(s).map((m) => m[0]!).toList()..sort();
      expect(args(th), args(ko), reason: key);
    }
  });
}
