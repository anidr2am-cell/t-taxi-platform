import 'package:flutter/material.dart';
import '../l10n/app_localizations.dart';
import '../providers/booking_provider.dart';
import '../utils/customer_language_url.dart';
import 'language_name_label.dart';
import 'package:provider/provider.dart';

class LanguageSelector extends StatelessWidget {
  const LanguageSelector({
    super.key,
    this.iconColor = Colors.white,
    this.supportedLanguages = AppLocalizations.customerSupportedLanguages,
  });

  final Color iconColor;
  final List<String> supportedLanguages;

  @override
  Widget build(BuildContext context) {
    final locale = context.watch<LocaleState>();

    return PopupMenuButton<String>(
      icon: Icon(Icons.language, color: iconColor),
      onSelected: (code) {
        updateCustomerLanguageUrl(code);
        context.read<LocaleState>().setLanguage(code);
      },
      itemBuilder: (context) => supportedLanguages
          .map(
            (code) => PopupMenuItem(
              value: code,
              child: Row(
                children: [
                  if (locale.languageCode == code)
                    const Icon(Icons.check, size: 18, color: Colors.green),
                  if (locale.languageCode == code) const SizedBox(width: 8),
                  LanguageNameLabel(languageCode: code),
                ],
              ),
            ),
          )
          .toList(),
    );
  }
}
