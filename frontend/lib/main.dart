import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_web_plugins/url_strategy.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'core/navigation/app_navigator.dart';
import 'core/seo/booking_search_metadata.dart';
import 'core/seo/booking_search_metadata_bridge_stub.dart'
    if (dart.library.js_interop) 'core/seo/booking_search_metadata_bridge_web.dart';
import 'core/analytics/analytics_consent_provider.dart';
import 'core/analytics/ga4_booking_analytics_sink.dart';
import 'core/analytics/ga4_bridge_stub.dart'
    if (dart.library.js_interop) 'core/analytics/ga4_bridge_web.dart';
import 'core/analytics/ga4_route_observer.dart';
import 'core/analytics/marketing_attribution_provider.dart';
import 'core/pwa/driver_pwa_install_prompt.dart';
import 'features/admin/widgets/admin_auth_gate.dart';
import 'features/admin_settlement/pages/admin_settlement_queue_page.dart';
import 'features/admin_settlement/services/admin_settlement_api_service.dart';
import 'features/booking/models/booking_wizard_route_args.dart';
import 'features/booking/pages/booking_contact_connect_page.dart';
import 'features/booking/pages/booking_wizard_page.dart';
import 'features/booking/pages/guest_booking_lookup_page.dart';
import 'features/booking/widgets/arrival_entry.dart';
import 'features/account/pages/account_page.dart';
import 'features/booking/pages/my_bookings_page.dart';
import 'features/booking/utils/booking_entry_query.dart';
import 'features/driver/pages/driver_login_page.dart';
import 'features/driver/pages/driver_shell_page.dart';
import 'features/driver_application/pages/driver_application_form_page.dart';
import 'features/driver_settlement/pages/driver_settlement_list_page.dart';
import 'features/driver_settlement/services/driver_settlement_api_service.dart';
import 'features/driver_settlement/utils/e2e_receipt_file_picker.dart'
    if (dart.library.html) 'features/driver_settlement/utils/e2e_receipt_file_picker_web.dart';
import 'features/legal/pages/privacy_policy_page.dart';
import 'features/support/pages/customer_support_page.dart';
import 'l10n/app_localizations.dart';
import 'providers/booking_provider.dart';
import 'features/auth/pages/kakao_oauth_callback_page.dart';
import 'features/auth/pages/line_oauth_callback_page.dart';
import 'features/auth/pages/profile_completion_page.dart';
import 'features/auth/controllers/auth_controller.dart';
import 'features/auth/widgets/booking_social_login_section.dart';
import 'features/auth/widgets/profile_completion_gate.dart';
import 'screens/admin/admin_screen.dart';
import 'screens/home_screen.dart';
import 'theme/app_theme.dart';
import 'widgets/analytics_consent_banner.dart';

const bool _enableE2ERoutes = bool.fromEnvironment('TRIDE_ENABLE_E2E_ROUTES');
final Ga4RouteObserver _ga4RouteObserver = Ga4RouteObserver();
final BookingSearchMetadataObserver _bookingSearchMetadataObserver =
    BookingSearchMetadataObserver(
      initialPath: kIsWeb ? Uri.base.path : '',
      onMetadataChanged: BookingSearchMetadataBridge.apply,
    );
final Map<String, WidgetBuilder> _landingUtilityRoutes = {
  '/booking/lookup': (_) => arrivalEntry(Uri.base) ?? GuestBookingLookupPage(
    enableCustomerTools: true,
    initialBookingNumber: Uri.base.queryParameters['bookingNumber'],
  ),
  '/support': (_) => const CustomerSupportPage(),
  '/privacy-policy': (_) => const PrivacyPolicyPage(),
};

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  if (kIsWeb) {
    usePathUrlStrategy();
    _bootstrapWebAnalytics();
  }
  final driverPrefs = kIsWeb && LocaleState.isDriver(Uri.base)
      ? await SharedPreferences.getInstance()
      : null;
  runApp(
    MultiProvider(
      providers: [
        ChangeNotifierProvider(
          create: (_) => LocaleState(
            driverPrefs: driverPrefs,
            entryUri: kIsWeb ? Uri.base : null,
          ),
        ),
        ChangeNotifierProvider(create: (_) => BookingState()),
        ChangeNotifierProvider(create: (_) => AuthController()),
      ],
      child: const _AppRoot(),
    ),
  );
}

void _bootstrapWebAnalytics() {
  MarketingAttributionProvider.captureLanding(
    uri: Uri.base,
    documentReferrer: Ga4Bridge.documentReferrer,
  );
  Ga4AnalyticsBootstrap.ensureInitialized(
    consentService: AnalyticsConsentProvider.instance,
  );
  _ga4RouteObserver.trackInitialRoute(
    Uri.base.path.isEmpty ? '/' : Uri.base.path,
  );
}

class _AppRoot extends StatelessWidget {
  const _AppRoot();

  @override
  Widget build(BuildContext context) {
    return AuthScope(
      controller: context.watch<AuthController>(),
      child: const TTaxiApp(),
    );
  }
}

class TTaxiApp extends StatelessWidget {
  const TTaxiApp({super.key});

  @override
  Widget build(BuildContext context) {
    final locale = context.watch<LocaleState>();
    if (kIsWeb) {
      _bookingSearchMetadataObserver.setLanguage(locale.languageCode);
    }

    return MaterialApp(
      navigatorKey: appNavigatorKey,
      navigatorObservers: [
        _ga4RouteObserver,
        if (kIsWeb) _bookingSearchMetadataObserver,
      ],
      onGenerateTitle: (_) => kIsWeb
          ? _bookingSearchMetadataObserver.metadata?.title ?? 'T-Rider'
          : 'T-Rider',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.lightTheme,
      builder: (context, child) {
        return Column(
          children: [
            Expanded(
              child: ProfileCompletionGate(
                child: child ?? const SizedBox.shrink(),
              ),
            ),
            const AnalyticsConsentBanner(),
          ],
        );
      },
      locale: AppLocalizations.flutterLocale(locale.languageCode),
      supportedLocales: AppLocalizations.customerSupportedLanguages
          .map(AppLocalizations.flutterLocale)
          .toList(),
      localizationsDelegates: [
        AppLocalizationsDelegate(locale.languageCode),
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      routes: {
        '/': (_) => const HomeScreen(),
        '/booking': (context) {
          final args = ModalRoute.of(context)?.settings.arguments;
          return BookingWizardPage(
            routeArgs: args is BookingWizardRouteArgs ? args : null,
          );
        },
        '/booking/contact-connect': (_) =>
            const BookingContactConnectRouteLoader(),
        '/admin': (_) => const AdminScreen(initialTab: 1),
        ..._landingUtilityRoutes,
        '/my-bookings': (_) => const MyBookingsPage(),
        '/account': (_) => const AccountPage(),
        ProfileCompletionPage.routeName: (context) {
          final args = ModalRoute.of(context)?.settings.arguments;
          return ProfileCompletionPage(
            returnContext: args is ProfileCompletionRouteArgs
                ? args.returnContext
                : null,
          );
        },
        '/driver': (_) =>
            const DriverPwaInstallPromptHost(child: DriverLoginPage()),
        '/driver/login': (_) =>
            const DriverPwaInstallPromptHost(child: DriverLoginPage()),
        '/driver/apply': (_) => const DriverApplicationFormPage(),
        '/driver/application-status': (_) => const DriverApplicationFormPage(),
        '/driver/home': (_) =>
            const DriverPwaInstallPromptHost(child: DriverShellPage()),
        '/driver/jobs': (_) =>
            const DriverPwaInstallPromptHost(child: DriverShellPage()),
        if (_enableE2ERoutes) ...{
          '/admin/e2e/settlement-detail': (_) =>
              AdminE2ESettlementDetailRoute(uri: Uri.base),
          '/driver/e2e/settlement-detail': (_) => DriverPwaInstallPromptHost(
            child: DriverE2ESettlementDetailRoute(uri: Uri.base),
          ),
        },
      },
      onGenerateRoute: (settings) {
        return buildBookingEntryRoute(settings) ??
            buildLandingUtilityRoute(settings) ??
            buildKakaoOAuthCallbackRoute(settings) ??
            buildLineOAuthCallbackRoute(settings) ??
            buildE2ERoute(settings);
      },
      onGenerateInitialRoutes: (initialRoute) {
        final bookingRoute = buildBookingEntryRoute(
          RouteSettings(name: initialRoute),
        );
        if (bookingRoute != null) return [bookingRoute];
        final utilityRoute = buildLandingUtilityRoute(
          RouteSettings(name: initialRoute),
        );
        if (utilityRoute != null) return [utilityRoute];

        final kakaoRoute = buildKakaoOAuthCallbackRoute(
          RouteSettings(name: initialRoute),
        );
        if (kakaoRoute != null) {
          return [kakaoRoute];
        }

        final lineRoute = buildLineOAuthCallbackRoute(
          RouteSettings(name: initialRoute),
        );
        if (lineRoute != null) {
          return [lineRoute];
        }

        final e2eRoute = buildE2ERoute(RouteSettings(name: initialRoute));
        if (e2eRoute != null) return [e2eRoute];

        final navigator = appNavigatorKey.currentState;
        if (navigator != null) {
          return Navigator.defaultGenerateInitialRoutes(
            navigator,
            LocaleState.isDriver(Uri.parse(initialRoute))
                ? Uri.parse(initialRoute).path
                : initialRoute,
          );
        }
        return [
          MaterialPageRoute<void>(
            settings: RouteSettings(name: initialRoute),
            builder: (_) => const HomeScreen(),
          ),
        ];
      },
    );
  }
}

@visibleForTesting
Route<dynamic>? buildLandingUtilityRoute(RouteSettings settings) {
  final uri = Uri.tryParse(settings.name ?? '');
  if (uri == null || !uri.hasQuery) return null;
  final builder = _landingUtilityRoutes[uri.path];
  return builder == null
      ? null
      : MaterialPageRoute<void>(settings: settings, builder: builder);
}

@visibleForTesting
Route<dynamic>? buildBookingEntryRoute(RouteSettings settings) {
  final uri = Uri.tryParse(settings.name ?? '');
  if (uri?.path == '/booking/contact-connect') {
    return MaterialPageRoute<void>(
      settings: settings,
      builder: (_) => BookingContactConnectRouteLoader(uri: uri),
    );
  }
  if (uri == null || uri.path != '/booking' || !uri.hasQuery) return null;
  final args = BookingEntryQuery.parse(uri);
  return MaterialPageRoute<void>(
    settings: settings,
    builder: (_) => BookingWizardPage(routeArgs: args),
  );
}

@visibleForTesting
bool driverE2ESettlementRouteEnabled({bool enabled = _enableE2ERoutes}) {
  return enabled;
}

@visibleForTesting
Route<dynamic>? buildDriverE2ERoute(
  RouteSettings settings, {
  bool enabled = _enableE2ERoutes,
}) {
  return buildE2ERoute(settings, enabled: enabled, includeAdmin: false);
}

@visibleForTesting
bool adminE2ERoutesEnabled({bool enabled = _enableE2ERoutes}) {
  return enabled;
}

@visibleForTesting
Route<dynamic>? buildAdminE2ERoute(
  RouteSettings settings, {
  bool enabled = _enableE2ERoutes,
}) {
  return buildE2ERoute(settings, enabled: enabled, includeDriver: false);
}

@visibleForTesting
Route<dynamic>? buildE2ERoute(
  RouteSettings settings, {
  bool enabled = _enableE2ERoutes,
  bool includeAdmin = true,
  bool includeDriver = true,
}) {
  if (!enabled) return null;

  final uri = Uri.tryParse(settings.name ?? '');
  if (uri == null) return null;

  if (includeDriver && uri.path == '/driver/e2e/settlement-detail') {
    return MaterialPageRoute<void>(
      settings: settings,
      builder: (_) => DriverPwaInstallPromptHost(
        child: DriverE2ESettlementDetailRoute(uri: uri),
      ),
    );
  }

  if (includeAdmin && uri.path == '/admin/e2e/settlement-detail') {
    return MaterialPageRoute<void>(
      settings: settings,
      builder: (_) => AdminE2ESettlementDetailRoute(uri: uri),
    );
  }

  return null;
}

@visibleForTesting
String? driverE2ESettlementBookingNumber(Uri uri) {
  final bookingNumber = uri.queryParameters['bookingNumber']?.trim();
  if (bookingNumber == null || bookingNumber.isEmpty) return null;
  if (!RegExp(r'^TX[0-9A-Za-z_-]+$').hasMatch(bookingNumber)) return null;
  return bookingNumber;
}

@visibleForTesting
class DriverE2ESettlementDetailRoute extends StatelessWidget {
  const DriverE2ESettlementDetailRoute({
    super.key,
    required this.uri,
    this.routesEnabled = _enableE2ERoutes,
  });

  final Uri uri;
  final bool routesEnabled;

  static const _driverTokenKey = 'driver_access_token';

  Future<bool> _hasDriverSession() async {
    final prefs = await SharedPreferences.getInstance();
    final token = prefs.getString(_driverTokenKey);
    return token != null && token.isNotEmpty;
  }

  @override
  Widget build(BuildContext context) {
    final bookingNumber = driverE2ESettlementBookingNumber(uri);
    if (!driverE2ESettlementRouteEnabled(enabled: routesEnabled)) {
      return const _E2ERouteBlockedPage(
        message: 'Driver E2E routes are disabled',
      );
    }
    if (bookingNumber == null) {
      return const _E2ERouteBlockedPage(
        message: 'Driver E2E settlement booking number is required',
      );
    }
    return FutureBuilder<bool>(
      future: _hasDriverSession(),
      builder: (context, snapshot) {
        if (snapshot.connectionState != ConnectionState.done) {
          return const Scaffold(
            body: Center(child: CircularProgressIndicator()),
          );
        }
        if (snapshot.data != true) {
          return const DriverLoginPage();
        }
        return DriverSettlementDetailPage(
          bookingNumber: bookingNumber,
          api: DriverSettlementApiService(),
          receiptPicker: kIsWeb ? e2eWebReceiptFilePicker() : null,
        );
      },
    );
  }
}

@visibleForTesting
String? adminE2ESettlementBookingNumber(Uri uri) {
  final bookingNumber = uri.queryParameters['bookingNumber']?.trim();
  if (bookingNumber == null || bookingNumber.isEmpty) return null;
  if (!RegExp(r'^TX[0-9A-Za-z_-]+$').hasMatch(bookingNumber)) return null;
  return bookingNumber;
}

@visibleForTesting
class AdminE2ESettlementDetailRoute extends StatelessWidget {
  const AdminE2ESettlementDetailRoute({
    super.key,
    required this.uri,
    this.routesEnabled = _enableE2ERoutes,
  });

  final Uri uri;
  final bool routesEnabled;

  @override
  Widget build(BuildContext context) {
    final bookingNumber = adminE2ESettlementBookingNumber(uri);
    if (!adminE2ERoutesEnabled(enabled: routesEnabled)) {
      return const _E2ERouteBlockedPage(
        message: 'Admin E2E routes are disabled',
      );
    }
    if (bookingNumber == null) {
      return const _E2ERouteBlockedPage(
        message: 'Admin E2E settlement booking number is required',
      );
    }
    return Material(
      child: AdminAuthGate(
        child: AdminSettlementDetailPage(
          bookingNumber: bookingNumber,
          api: const AdminSettlementApiService(),
          onChanged: () {},
        ),
      ),
    );
  }
}

class _E2ERouteBlockedPage extends StatelessWidget {
  const _E2ERouteBlockedPage({required this.message});

  final String message;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('T-Ride')),
      body: Center(child: Text(message, textAlign: TextAlign.center)),
    );
  }
}
