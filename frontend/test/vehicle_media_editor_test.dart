import 'dart:convert';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:frontend/l10n/app_localizations.dart';
import 'package:frontend/features/admin_dispatch/services/admin_dispatch_api_service.dart';
import 'package:frontend/features/admin_dispatch/widgets/vehicle_media_editor.dart';
import 'package:http/http.dart' as http;

class FakeMediaApi extends AdminDispatchApiService {
  final submissions = <Map<String, String>>[];
  final parts = <String>[];
  @override
  Future<Map<String, dynamic>> uploadVehicleMedia(
    int driverId,
    int vehicleId, {
    required Map<String, String> fields,
    required List<http.MultipartFile> files,
  }) async {
    expect([driverId, vehicleId], [6, 3]);
    submissions.add(fields);
    parts.addAll(files.map((f) => f.field));
    return {'expiresOn': fields['expiresOn'], 'status': 'VALID'};
  }
}

void main() {
  testWidgets(
    'vehicle editor requires date for certificate and preserves selection through date picker',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(360, 800));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final api = FakeMediaApi();
      final png = base64Decode(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==',
      );
      await tester.pumpWidget(
        MaterialApp(
          locale: const Locale('en'),
          localizationsDelegates: [
            AppLocalizationsDelegate('en'),
            ...GlobalMaterialLocalizations.delegates,
          ],
          home: Scaffold(
            body: Builder(
              builder: (ctx) => TextButton(
                onPressed: () => showDialog<Map<String, dynamic>>(
                  context: ctx,
                  builder: (_) => VehicleMediaEditor(
                    api: api,
                    driverId: 6,
                    vehicleId: 3,
                    plate: 'QA123',
                    expiresOn: '2028-05-01',
                    media: const [
                      {
                        'category': 'DRIVER_VEHICLE_PHOTO',
                        'fileId': 55,
                        'available': true,
                      },
                    ],
                    pickFiles: (cert) async => [
                      PlatformFile(
                        name: cert ? 'policy.pdf' : 'car.png',
                        bytes: png,
                        size: png.length,
                      ),
                    ],
                  ),
                ),
                child: const Text('Open'),
              ),
            ),
          ),
        ),
      );
      Future<void> tap(String text) async {
        final item = find.text(text);
        if (text != 'Open') await tester.ensureVisible(item);
        await tester.tap(item);
        await tester.pumpAndSettle();
      }

      await tester.pumpAndSettle();
      await tap('Open');
      expect(
        tester.widget<FilledButton>(find.byType(FilledButton)).onPressed,
        isNull,
      );
      await tap('Add photos');
      expect(find.text('car.png'), findsOneWidget);
      await tap('Replace all existing photos with the new selection');
      await tap('Upload or replace certificate');
      expect(
        tester.widget<FilledButton>(find.byType(FilledButton)).onPressed,
        isNull,
      );
      await tap('Choose expiry date (required)');
      await tap('OK');
      await tap('Save changes');
      expect(api.submissions.single, {
        'plate': 'QA123',
        'version': '55',
        'mode': 'replace',
        'previousExpiry': '2028-05-01',
        'expiresOn': '2028-05-01',
      });
      expect(api.parts, ['vehiclePhotos', 'insuranceCertificate']);
      expect(find.byType(VehicleMediaEditor), findsNothing);
    },
  );
}
