import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:frontend/features/admin_dispatch/services/admin_dispatch_api_service.dart';
import 'package:frontend/features/admin_dispatch/widgets/driver_directory.dart';

class DemoApi extends AdminDispatchApiService {
  final row = <String, dynamic>{
    'driverId': 13,
    'displayName': 'สมชาย',
    'adminAlias': '벤',
    'messengerName': 'LINE QA',
  };
  @override
  Future<List<Map<String, dynamic>>> directory() async => [row];
  @override
  Future<void> saveLabels(int id, String alias, String messenger) async {
    expect(id, 13);
    row['adminAlias'] = alias;
    row['messengerName'] = messenger;
  }
}

void main() {
  testWidgets('private editor and number lookup at phone width', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(375, 812);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final api = DemoApi();
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Builder(
            builder: (context) => Column(
              children: [
                DriverLabelEditor(driver: api.row, api: api, onSaved: () {}),
                TextButton(
                  onPressed: () => pickDriver(context, api: api),
                  child: const Text('Find'),
                ),
              ],
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.byKey(const Key('editDriverLabel')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).first, '  나나  ');
    await tester.enterText(find.byType(TextField).last, 'Nana QA');
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();
    expect(api.row['adminAlias'], '나나');
    expect(api.row['messengerName'], 'Nana QA');
    expect(api.row['displayName'], 'สมชาย');
    await tester.tap(find.text('Find'));
    await tester.pumpAndSettle();
    for (final q in ['D013', '나나', 'nanaqa']) {
      await tester.enterText(find.byType(TextField), q);
      await tester.pumpAndSettle();
      expect(find.text('D013 · 나나 · สมชาย'), findsOneWidget);
    }
    expect(tester.takeException(), isNull);
  });
}
