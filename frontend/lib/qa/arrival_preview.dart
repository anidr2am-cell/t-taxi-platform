// Isolated QA entry point. Never import from the production router.
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import '../features/booking/widgets/gate_arrival_action.dart';
import '../features/booking/services/gate_arrival_api.dart';
import '../features/admin_dispatch/widgets/arrival_watch.dart';
import '../features/admin_dispatch/services/admin_dispatch_api_service.dart';
import '../l10n/app_localizations.dart';

class FakeGate extends GateArrivalApi {
  FakeGate(this.gate, this.notify);
  final VoidCallback notify;
  final String gate;
  bool sent = false;
  bool read = false;
  @override
  Future<Map<String, dynamic>> request(
    String number, {
    String? guestToken,
    String? customerToken,
    bool send = false,
  }) async {
    if (send) {
      sent = true;
      notify();
    }
    return {
      'available': true,
      'sent': sent,
      'notificationRead': read,
      'needsSupport': sent && !read,
      'gate': gate,
    };
  }
}

class FakeAdmin extends AdminDispatchApiService {
  @override
  Future<List<String>> unreadArrivals() async => ['TX209901010001'];
}

void main() => runApp(const Preview());

class Preview extends StatefulWidget {
  const Preview({super.key});
  @override
  State<Preview> createState() => _PreviewState();
}

class _PreviewState extends State<Preview> {
  String lang = 'ko';
  void changed() {
    if (mounted) setState(() {});
  }

  late FakeGate api = FakeGate('3', changed);
  int revision = 0;
  @override
  Widget build(BuildContext context) => MaterialApp(
    debugShowCheckedModeBanner: false,
    theme: ThemeData(colorSchemeSeed: const Color(0xff006c67)),
    locale: AppLocalizations.flutterLocale(lang),
    supportedLocales: AppLocalizations.customerSupportedLanguages.map(
      AppLocalizations.flutterLocale,
    ),
    localizationsDelegates: [
      AppLocalizationsDelegate(lang),
      GlobalMaterialLocalizations.delegate,
      GlobalWidgetsLocalizations.delegate,
      GlobalCupertinoLocalizations.delegate,
    ],
    home: Scaffold(
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 480),
            child: ListView(
              padding: const EdgeInsets.all(20),
              children: [
                const Text(
                  'TRider   /   BKK     ·     QA',
                  style: TextStyle(fontSize: 24, fontWeight: FontWeight.bold),
                ),
                const Text('모의 화면 · 실제 발송 없음 · 3분 대기 즉시 재현'),
                DropdownButton<String>(
                  value: lang,
                  onChanged: (v) => setState(() => lang = v!),
                  items: [
                    for (final l in AppLocalizations.customerSupportedLanguages)
                      DropdownMenuItem(
                        value: l,
                        child: Text(AppLocalizations.languageNames[l]!),
                      ),
                  ],
                ),
                Wrap(
                  children: [
                    for (final g in ['3', '7'])
                      ChoiceChip(
                        label: Text('Gate $g'),
                        selected: api.gate == g,
                        onSelected: (_) => setState(() {
                          api = FakeGate(g, changed);
                          revision++;
                        }),
                      ),
                  ],
                ),
                const Divider(height: 32),
                GateArrivalAction(
                  key: ValueKey(revision),
                  api: api,
                  bookingNumber: 'TX209901010001',
                  nameSign: api.gate == '3',
                ),
                const Divider(height: 32),
                OutlinedButton(
                  onPressed: () => setState(() {
                    api.read = api.sent;
                    revision++;
                  }),
                  child: const Text('QA · 기사 열람 처리'),
                ),
                if (api.sent && !api.read) ArrivalWatch(api: FakeAdmin()),
                const Text('관리자 경고 예시 · 게이트를 다시 선택하면 초기화'),
              ],
            ),
          ),
        ),
      ),
    ),
  );
}
