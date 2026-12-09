import 'dart:convert';
import 'dart:io';
import 'package:flutter_test/flutter_test.dart';
import '../tool/version_web_fonts.dart';

void main() {
  test('font URLs track the actual build bytes and remain idempotent', () async {
    final web = await Directory.systemTemp.createTemp('trider-font-version-');
    addTearDown(() => web.delete(recursive: true));
    await Directory('${web.path}/assets/fonts').create(recursive: true);
    final manifest = File('${web.path}/assets/FontManifest.json');
    final original = File('${web.path}/assets/fonts/MaterialIcons-Regular.otf');
    await original.writeAsBytes([1, 2, 3]);
    await manifest.writeAsString(
      jsonEncode([
        {
          'family': 'MaterialIcons',
          'fonts': [
            {'asset': 'fonts/MaterialIcons-Regular.otf'},
          ],
        },
      ]),
    );
    String asset() =>
        (jsonDecode(manifest.readAsStringSync()) as List)
                .single['fonts']
                .single['asset']
            as String;
    await versionWebFonts(web);
    final first = asset();
    expect(first, matches(r'MaterialIcons-Regular-[0-9a-f]{16}\.otf$'));
    expect(await File('${web.path}/assets/$first').readAsBytes(), [1, 2, 3]);
    await versionWebFonts(web);
    expect(asset(), first);
    // A rebuilt subset at the previous URL must get a different immutable URL.
    await File('${web.path}/assets/$first').writeAsBytes([1, 2, 3, 4]);
    await versionWebFonts(web);
    expect(asset(), isNot(first));
    expect(await File('${web.path}/assets/${asset()}').readAsBytes(), [
      1,
      2,
      3,
      4,
    ]);
  });
}
