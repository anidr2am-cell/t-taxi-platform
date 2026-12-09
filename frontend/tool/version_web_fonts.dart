import 'dart:convert';
import 'dart:io';
import 'package:crypto/crypto.dart';

/// Flutter subsets MaterialIcons on every build. The stable original URL must
/// not retrieve an older subset from a browser/CDN's immutable asset cache.
Future<void> versionWebFonts(Directory web) async {
  final manifest = File('${web.path}/assets/FontManifest.json');
  final families = jsonDecode(await manifest.readAsString()) as List;
  for (final family in families) {
    for (final font in family['fonts'] as List) {
      final asset = font['asset'] as String;
      final source = File('${web.path}/assets/$asset');
      final bytes = await source.readAsBytes();
      final digest = sha256.convert(bytes).toString().substring(0, 16);
      final base = asset.replaceFirst(RegExp(r'-[0-9a-f]{16}(?=\.[^.]+$)'), '');
      final dot = base.lastIndexOf('.');
      final versioned =
          '${base.substring(0, dot)}-$digest${base.substring(dot)}';
      if (asset != versioned) {
        await File('${web.path}/assets/$versioned').writeAsBytes(bytes);
      }
      font['asset'] = versioned;
    }
  }
  await manifest.writeAsString(jsonEncode(families));
}

Future<void> main(List<String> args) async {
  await versionWebFonts(Directory(args.isEmpty ? 'build/web' : args.single));
}
