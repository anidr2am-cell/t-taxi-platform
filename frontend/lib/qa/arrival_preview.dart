import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import '../features/booking/widgets/airport_meeting_guide_card.dart';
import '../l10n/app_localizations.dart';

void main() => runApp(const Preview());

class Preview extends StatefulWidget {
  const Preview({super.key});
  @override
  State<Preview> createState() => _PreviewState();
}

class _PreviewState extends State<Preview> {
  String lang = 'ko';
  bool legacy = true;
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
                const Text('수완나품 공항 픽업 · 2027.01.01'),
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
                SwitchListTile(
                  title: const Text('QA · 기존 피켓 미신청 예약'),
                  value: legacy,
                  onChanged: (v) => setState(() => legacy = v),
                ),
                AirportMeetingGuideCard(
                  serviceTypeCode: 'AIRPORT_PICKUP',
                  originAirportCode: 'BKK',
                  nameSignRequested: !legacy,
                ),
              ],
            ),
          ),
        ),
      ),
    ),
  );
}
