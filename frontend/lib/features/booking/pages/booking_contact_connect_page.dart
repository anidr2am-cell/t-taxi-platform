import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../l10n/app_localizations.dart';
import '../../../providers/booking_provider.dart';
import '../../../theme/app_tokens.dart';
import '../../../utils/clipboard_writer.dart';
import '../../../widgets/app_ui.dart';
import '../../../widgets/language_selector.dart';
import '../models/booking_contact_connect_args.dart';
import '../models/booking_create_result.dart';
import '../models/contact_channel.dart';
import '../services/booking_analytics.dart';
import '../services/booking_contact_connection_service.dart';
import '../utils/contact_channel_url.dart';
import '../widgets/airport_meeting_guide_card.dart';
import '../widgets/booking_review_form.dart';
import '../utils/customer_booking_format.dart';
import '../utils/booking_status_display.dart';
import 'booking_complete_page.dart';
import 'urgent_booking_flow_page.dart';

class BookingContactConnectPage extends StatefulWidget {
  const BookingContactConnectPage({
    super.key,
    required this.bookingNumber,
    this.args,
    this.service,
    this.analytics,
  });

  final String bookingNumber;
  final BookingContactConnectArgs? args;
  final BookingContactConnectionService? service;
  final BookingAnalytics? analytics;

  @visibleForTesting
  static String bookingRefMessage(String bookingNumber) =>
      'T-Rider $bookingNumber';

  @override
  State<BookingContactConnectPage> createState() =>
      _BookingContactConnectPageState();
}

class _BookingContactConnectPageState extends State<BookingContactConnectPage>
    with WidgetsBindingObserver {
  late final BookingContactConnectionService _service;
  late final BookingAnalytics _analytics;

  List<ContactChannel> _channels = const [];
  ContactConnectionState? _connection;
  String? _guestToken;
  String? _selectedChannelCode;
  String? _errorMessage;
  bool _loading = true;
  bool _actionBusy = false;
  bool _confirmSubmitting = false;
  bool _isRefreshing = false;
  bool _viewTracked = false;
  bool _navigatingToCompletion = false;

  BookingCreateResult? get _result => widget.args?.result;

  String? get _preferred =>
      _connection?.contactChannel ??
      _connection?.connectionChannel ??
      widget.args?.preferredChannel;

  bool get _isVerified => _connection?.isVerified ?? false;

  bool get _isConfirmRequested => _connection?.isConfirmRequested ?? false;

  bool get _hasStartedConnection =>
      _selectedChannelCode != null ||
      (_connection?.connectionChannel?.isNotEmpty ?? false);

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _service = widget.service ?? BookingContactConnectionService();
    _analytics = widget.analytics ?? BookingAnalytics.instance;
    _bootstrap();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && _isConfirmRequested) {
      _refreshConnection();
    }
  }

  Future<void> _bootstrap() async {
    setState(() {
      _loading = true;
      _errorMessage = null;
    });

    try {
      final tokenFromResult = _result?.guestAccessToken;
      final token = (tokenFromResult != null && tokenFromResult.isNotEmpty)
          ? tokenFromResult
          : await const BookingReviewApi().loadGuestToken(widget.bookingNumber);

      if (token == null || token.isEmpty) {
        throw BookingContactConnectionException('Guest access token missing');
      }

      if (_result != null) {
        await BookingReviewApi().persistGuestToken(widget.bookingNumber, token);
      }

      final channelsFuture = _service.getPublicChannels();
      final connectionFuture = _service.getConnection(
        bookingNumber: widget.bookingNumber,
        guestAccessToken: token,
      );
      final channels = await channelsFuture;
      final connection = await connectionFuture;

      if (!mounted) return;
      setState(() {
        _guestToken = token;
        _channels = channels;
        _connection = connection;
        _selectedChannelCode = connection.connectionChannel;
        _loading = false;
      });

      _trackViewOnce(connection.contactStatus);
      if (connection.isVerified || connection.isConfirmRequested) {
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (!mounted) return;
          _navigateToCompletion(connection: connection, guestToken: token);
        });
        return;
      }
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _errorMessage = context.l10n.t('ui_load_failed');
      });
    }
  }

  void _trackViewOnce([String? contactStatus]) {
    if (_viewTracked) return;
    _viewTracked = true;
    _analytics.trackContactConnectViewed(
      bookingId: widget.bookingNumber,
      contactStatus: contactStatus ?? _connection?.contactStatus,
    );
  }

  Future<void> _refreshConnection({bool silent = false}) async {
    if (_isRefreshing) return;

    final token = _guestToken;
    if (token == null || token.isEmpty) return;

    _isRefreshing = true;
    try {
      final connection = await _service.getConnection(
        bookingNumber: widget.bookingNumber,
        guestAccessToken: token,
      );
      if (!mounted) return;
      setState(() {
        _connection = connection;
        _selectedChannelCode ??= connection.connectionChannel;
      });
      if (connection.isVerified || connection.isConfirmRequested) {
        _navigateToCompletion(connection: connection, guestToken: token);
      }
    } catch (_) {
      if (!silent && mounted) {
        setState(
          () => _errorMessage = context.l10n.t('contact_connect_load_failed'),
        );
      }
    } finally {
      _isRefreshing = false;
    }
  }

  void _showPageSnackBar(String message) {
    if (!mounted) return;

    final bottomSafe = MediaQuery.paddingOf(context).bottom;

    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(
          content: Text(message),
          behavior: SnackBarBehavior.floating,
          margin: EdgeInsets.fromLTRB(
            AppTokens.spaceMd,
            0,
            AppTokens.spaceMd,
            AppTokens.spaceMd + bottomSafe,
          ),
          duration: const Duration(milliseconds: 2000),
        ),
      );
  }

  Future<void> _copyBookingRef() async {
    final l10n = context.l10n;
    final ref = BookingContactConnectPage.bookingRefMessage(
      widget.bookingNumber,
    );
    try {
      await writeClipboardText(ref);
    } catch (_) {
      if (mounted) _showPageSnackBar(context.l10n.t('ux_booking_copy_failed'));
      return;
    }
    if (!mounted) return;
    _showPageSnackBar(l10n.t('contact_connect_ref_copied'));
  }

  Future<void> _handleChannelTap(ContactChannel channel) async {
    final token = _guestToken;
    if (token == null || _actionBusy) return;

    final ref = BookingContactConnectPage.bookingRefMessage(
      widget.bookingNumber,
    );
    var copied = true;
    try {
      await writeClipboardText(ref);
    } catch (_) {
      copied = false;
      if (mounted) _showPageSnackBar(context.l10n.t('ux_booking_copy_failed'));
    }
    if (!mounted) return;

    if (channel.code == 'WECHAT') {
      setState(() {
        _selectedChannelCode = channel.code;
        _errorMessage = null;
      });
    } else {
      final launched = await _launchChannel(channel, ref);
      if (!launched && mounted) {
        _showPageSnackBar(context.l10n.t('contact_connect_launch_failed'));
      }
    }

    // Reopening an existing chat must not start another connection.
    if (!mounted || (_hasStartedConnection && channel.code != 'WECHAT')) return;
    setState(() => _actionBusy = true);
    try {
      final connection = await _service.startConnection(
        bookingNumber: widget.bookingNumber,
        channel: channel.code,
        guestAccessToken: token,
      );
      if (!mounted) return;
      setState(() {
        _connection = connection;
        _selectedChannelCode =
            connection.connectionChannel ??
            connection.contactChannel ??
            channel.code;
        _actionBusy = false;
      });
      if (copied)
        _showPageSnackBar(context.l10n.t('contact_connect_ref_copied'));
      _analytics.trackContactConnectStarted(
        bookingId: widget.bookingNumber,
        channel: channel.code,
      );
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _actionBusy = false;
        _errorMessage = context.l10n.t('ui_load_failed');
      });
    }
  }

  Future<bool> _launchChannel(ContactChannel channel, String ref) async {
    Uri? uri;
    switch (channel.code) {
      case 'WHATSAPP':
        final phone = channel.phoneNumber?.replaceAll(RegExp(r'\D'), '') ?? '';
        if (phone.isEmpty) return false;
        uri = parseAllowedContactChannelUrl(
          'https://wa.me/$phone?text=${Uri.encodeComponent(ref)}',
          allowHttp: allowHttpContactUrlsForEnvironment(),
        );
        break;
      case 'LINE':
      case 'KAKAO':
      case 'TELEGRAM':
        final url = channel.addUrl?.trim();
        if (url == null || url.isEmpty) return false;
        uri = parseAllowedContactChannelUrl(
          url,
          allowHttp: allowHttpContactUrlsForEnvironment(),
        );
        break;
      default:
        return false;
    }
    if (uri == null) {
      if (mounted) {
        setState(() {
          _errorMessage = context.l10n.t('contact_connect_unsafe_url');
        });
      }
      return false;
    }
    return launchUrl(uri, mode: LaunchMode.externalApplication);
  }

  Future<void> _confirmSent() async {
    final token = _guestToken;
    if (token == null || _actionBusy) return;

    setState(() {
      _actionBusy = true;
      _confirmSubmitting = true;
    });
    try {
      final connection = await _service.confirmSent(
        bookingNumber: widget.bookingNumber,
        guestAccessToken: token,
      );
      if (!mounted) return;
      if (!connection.isConfirmRequested && !connection.isVerified) {
        throw BookingContactConnectionException(
          'Message confirmation was not recorded',
        );
      }
      setState(() {
        _connection = connection;
        _actionBusy = false;
        _confirmSubmitting = false;
      });
      _analytics.trackContactConfirmRequested(
        bookingId: widget.bookingNumber,
        channel: _selectedChannelCode,
      );
      _navigateToCompletion(connection: connection, guestToken: token);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _actionBusy = false;
        _confirmSubmitting = false;
        _errorMessage = context.l10n.t('ui_load_failed');
      });
    }
  }

  void _navigateToCompletion({
    ContactConnectionState? connection,
    String? guestToken,
  }) {
    if (_navigatingToCompletion) return;
    _navigatingToCompletion = true;
    final args = widget.args;
    final resolvedConnection = connection ?? _connection;
    final token = guestToken ?? _guestToken;
    final result =
        (args?.result != null && resolvedConnection != null
            ? args!.result.withContactState(
                contactStatus: resolvedConnection.contactStatus,
                contactChannel:
                    resolvedConnection.contactChannel ??
                    resolvedConnection.connectionChannel,
                bookingStatus: resolvedConnection.bookingStatus,
              )
            : args?.result) ??
        (resolvedConnection != null
            ? resolvedConnection.toMinimalCreateResult(guestAccessToken: token)
            : null);
    if (result == null) {
      Navigator.of(context).pushReplacementNamed('/booking/lookup');
      return;
    }

    switch (resolveContactCompletionTarget(
      args: args,
      connection: resolvedConnection,
      result: result,
    )) {
      case ContactCompletionTarget.lookup:
        Navigator.of(context).pushReplacementNamed('/booking/lookup');
        return;
      case ContactCompletionTarget.urgentFlow:
        if (resolvedConnection?.isVerified == true)
          _analytics.trackContactConnectSucceeded(
            bookingId: widget.bookingNumber,
          );
        _analytics.trackBookingFullyCompleted(
          bookingId: widget.bookingNumber,
          vehicleType: args?.selectedVehicle,
          totalPrice: result.totalAmount,
          isUrgent: true,
        );
        Navigator.of(context).pushReplacement(
          MaterialPageRoute(
            builder: (_) => UrgentBookingFlowPage(
              result: result,
              customerPhone: args?.customerPhone,
            ),
          ),
        );
        return;
      case ContactCompletionTarget.completePage:
        if (resolvedConnection?.isVerified == true)
          _analytics.trackContactConnectSucceeded(
            bookingId: widget.bookingNumber,
          );
        _analytics.trackBookingFullyCompleted(
          bookingId: widget.bookingNumber,
          vehicleType: args?.selectedVehicle,
          totalPrice: result.totalAmount,
          isUrgent: false,
        );
        if (args == null) {
          Navigator.of(context).pushReplacement(
            MaterialPageRoute(
              builder: (_) => BookingCompletePage(
                result: result,
                serviceLabel: '',
                contactReload: true,
                hasFare: resolvedConnection?.totalAmount != null,
                origin: null,
                destination: null,
                enableCustomerTools: true,
              ),
            ),
          );
          return;
        }

        Navigator.of(context).pushReplacement(
          MaterialPageRoute(
            builder: (_) => BookingCompletePage(
              result: result,
              serviceLabel: args.serviceLabel,
              origin: args.origin,
              destination: args.destination,
              review: args.review,
              serviceTypeCode: args.serviceTypeCode,
              originAirportCode: args.originAirportCode,
              nameSignRequested: args.nameSignRequested,
              customerPhone: args.customerPhone,
              scheduledPickupAt: args.scheduledPickupAt,
              selectedVehicle: args.selectedVehicle,
              enableCustomerTools: true,
              meetingVehicleInfo:
                  args.meetingVehicleInfo ??
                  AirportMeetingVehicleInfo(vehicleType: args.selectedVehicle),
            ),
          ),
        );
    }
  }

  int get _progressStep {
    if (_isVerified) return 3;
    if (_isConfirmRequested) return 2;
    if (_hasStartedConnection) return 2;
    return 1;
  }

  String get _stepContentKey {
    if (_isConfirmRequested) return 'waiting';
    if (!_hasStartedConnection) return 'channels';
    if (_selectedChannelCode == 'WECHAT') return 'wechat';
    return 'connected';
  }

  Widget _buildStepStatusSection({
    required AppLocalizations l10n,
    required List<ContactChannel> orderedChannels,
    required ContactChannel? selectedChannel,
  }) {
    if (_isConfirmRequested) {
      return Text(l10n.t('contact_connect_sent_complete_notice'));
    }
    if (!_hasStartedConnection) {
      return Column(
        key: const ValueKey('channels'),
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (!orderedChannels.any(
            (c) =>
                const {'KAKAO', 'LINE'}.contains(c.code) &&
                c.code == _preferred,
          ))
            Text(
              l10n.t('contact_connect_choose_channel'),
              style: Theme.of(context).textTheme.titleSmall,
            ),
          const SizedBox(height: 12),
          for (final channel in orderedChannels) ...[
            _ChannelButton(
              channel: channel,
              preferred:
                  const {'KAKAO', 'LINE'}.contains(channel.code) &&
                  channel.code == _preferred,
              busy: _actionBusy,
              onTap: () => _handleChannelTap(channel),
            ),
            const SizedBox(height: 8),
            if (const {'KAKAO', 'LINE'}.contains(channel.code) &&
                channel.code == _preferred)
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: Text(
                  l10n.t(
                    const {'OPEN', 'REQUESTED', 'PENDING'}.contains(
                          _connection?.bookingStatus ?? _result?.status,
                        )
                        ? 'ux_send_number'
                        : 'ux_booking_send_help',
                  ),
                  textAlign: TextAlign.center,
                ),
              ),
          ],
        ],
      );
    }
    if (selectedChannel?.code == 'WECHAT') {
      return _WeChatPanel(
        key: const ValueKey('wechat'),
        channel: selectedChannel!,
        l10n: l10n,
        onCopyId: () async {
          final id = selectedChannel.accountId?.trim();
          if (id == null || id.isEmpty) return;
          await writeClipboardText(id);
          if (!context.mounted) return;
          _showPageSnackBar(l10n.t('contact_connect_wechat_id_copied'));
        },
      );
    }
    if (widget.args == null &&
        selectedChannel != null &&
        const {'KAKAO', 'LINE'}.contains(selectedChannel.code)) {
      return Column(
        children: [
          _ChannelButton(
            channel: selectedChannel,
            preferred: true,
            busy: _actionBusy,
            onTap: () => _handleChannelTap(selectedChannel),
          ),
          const SizedBox(height: 12),
          Text(
            l10n.t('contact_connect_after_launch'),
            textAlign: TextAlign.center,
          ),
        ],
      );
    }
    return KeyedSubtree(
      key: const ValueKey('connected'),
      child: AppUi.surfaceCard(
        backgroundColor: AppTokens.accentLight,
        child: Text(
          l10n.t('contact_connect_after_launch'),
          style: const TextStyle(height: 1.45),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final locale = context.watch<LocaleState>().languageCode;
    final keyboardVisible = MediaQuery.viewInsetsOf(context).bottom > 0;
    final status = _connection?.bookingStatus ?? _result?.status;
    final waiting = const {'PENDING', 'OPEN', 'REQUESTED'}.contains(status);
    final finished = const {
      'SETTLEMENT_PENDING',
      'COMPLETED',
      'CANCELLED',
      'NO_SHOW',
    }.contains(status);
    final showCtaBar =
        !finished &&
        !_loading &&
        !_isConfirmRequested &&
        _hasStartedConnection &&
        !keyboardVisible;
    final orderedChannels = orderContactChannels(_channels, locale)
        .where(
          (c) =>
              _connection?.contactChannelManaged != true ||
              c.code == _connection?.contactChannel,
        )
        .toList();
    final preferred = _preferred;
    if (preferred != null) {
      orderedChannels.sort((a, b) {
        if (a.code == preferred) return -1;
        if (b.code == preferred) return 1;
        return 0;
      });
    }
    final selectedChannel = orderedChannels.cast<ContactChannel?>().firstWhere(
      (channel) => channel!.code == _selectedChannelCode,
      orElse: () => null,
    );

    final args = widget.args;
    final showIntro =
        _connection != null &&
        !_loading &&
        (finished ||
            waiting ||
            const {
              'CONFIRMED',
              'DRIVER_ASSIGNED',
              'ON_ROUTE',
              'DRIVER_ARRIVED',
              'PICKED_UP',
            }.contains(status)) &&
        (finished || orderedChannels.any((c) => c.code == preferred));
    return Scaffold(
      backgroundColor: const Color(0xfff3f8ff),
      resizeToAvoidBottomInset: true,
      appBar: AppBar(
        backgroundColor: Colors.white,
        foregroundColor: const Color(0xff102d4f),
        title: showIntro
            ? Image.asset(
                'assets/images/logo.png',
                width: 88,
                height: 32,
                fit: BoxFit.contain,
                semanticLabel: 'T-Rider',
              )
            : Text(l10n.t('contact_connect_title')),
        automaticallyImplyLeading: false,
        actions: const [LanguageSelector(iconColor: AppTokens.textPrimary)],
      ),
      body: Stack(
        children: [
          if (_loading)
            const Center(child: CircularProgressIndicator())
          else
            SingleChildScrollView(
              padding: const EdgeInsets.all(AppTokens.spaceMd),
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 430),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      if (!finished &&
                          args?.serviceTypeCode == 'AIRPORT_PICKUP' &&
                          args?.originAirportCode == 'BKK' &&
                          args?.nameSignRequested == true)
                        Card(
                          child: Padding(
                            padding: const EdgeInsets.all(14),
                            child: Text(l10n.t('bkk_arrivals_sign')),
                          ),
                        ),
                      if (showIntro) ...[
                        CircleAvatar(
                          radius: 29,
                          backgroundColor: Color(0xffcbf5ef),
                          child: Icon(
                            finished ? Icons.info_outline : Icons.check_rounded,
                            color: Color(0xff008577),
                            size: 34,
                          ),
                        ),
                        const SizedBox(height: 10),
                        Text(
                          waiting ? l10n.t('ux_wait_confirmation') : 'TRider',
                          textAlign: TextAlign.center,
                          style: const TextStyle(
                            color: Color(0xff1055d4),
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                        Text(
                          waiting
                              ? l10n.t('ux_received')
                              : BookingStatusDisplay.label(l10n, status!),
                          textAlign: TextAlign.center,
                          style: const TextStyle(
                            fontSize: 23,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                      ] else
                        _ProgressSteps(currentStep: _progressStep, l10n: l10n),
                      const SizedBox(height: AppTokens.spaceMd),
                      AppUi.surfaceCard(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Text(
                              l10n.t('contact_connect_booking_number'),
                              style: Theme.of(context).textTheme.labelLarge,
                            ),
                            const SizedBox(height: 8),
                            Row(
                              children: [
                                Expanded(
                                  child: SelectableText(
                                    widget.bookingNumber,
                                    style: Theme.of(context)
                                        .textTheme
                                        .titleMedium
                                        ?.copyWith(fontWeight: FontWeight.w700),
                                  ),
                                ),
                                IconButton(
                                  tooltip: l10n.t('booking_number_copy'),
                                  onPressed: _confirmSubmitting
                                      ? null
                                      : _copyBookingRef,
                                  icon: const Icon(Icons.copy_outlined),
                                ),
                              ],
                            ),
                            if (showIntro && args != null) ...[
                              const Divider(),
                              if (args.origin != null &&
                                  args.destination != null)
                                Text(
                                  '${args.origin!.displayName} → ${args.destination!.displayName}',
                                  style: const TextStyle(
                                    fontWeight: FontWeight.bold,
                                    fontSize: 16,
                                  ),
                                ),
                              if (args.scheduledPickupAt != null)
                                Text(
                                  CustomerBookingFormat.pickupDateTime(
                                    l10n,
                                    args.scheduledPickupAt,
                                  ),
                                ),
                              if (args.selectedVehicle != null)
                                Text(
                                  CustomerBookingFormat.vehicle(
                                    l10n,
                                    args.selectedVehicle,
                                  ),
                                ),
                            ],
                          ],
                        ),
                      ),
                      const SizedBox(height: AppTokens.spaceMd),
                      if (!showIntro)
                        Text(
                          l10n.t('contact_connect_intro'),
                          style: const TextStyle(height: 1.5),
                        ),
                      const SizedBox(height: AppTokens.spaceMd),
                      if (_errorMessage != null) ...[
                        AppUi.surfaceCard(
                          backgroundColor: AppTokens.warningLight,
                          child: Text(
                            _errorMessage!,
                            style: const TextStyle(height: 1.45),
                          ),
                        ),
                        const SizedBox(height: AppTokens.spaceMd),
                      ],
                      if (finished)
                        Center(
                          child: Text(
                            orderedChannels
                                    .where((c) => c.code == preferred)
                                    .firstOrNull
                                    ?.displayName ??
                                '',
                            style: Theme.of(context).textTheme.titleMedium,
                          ),
                        )
                      else
                        AnimatedSwitcher(
                          duration: const Duration(milliseconds: 220),
                          switchInCurve: Curves.easeOut,
                          switchOutCurve: Curves.easeIn,
                          child: KeyedSubtree(
                            key: ValueKey(_stepContentKey),
                            child: _buildStepStatusSection(
                              l10n: l10n,
                              orderedChannels: orderedChannels,
                              selectedChannel: selectedChannel,
                            ),
                          ),
                        ),
                      if (showIntro) ...[
                        const SizedBox(height: 20),
                        AppUi.surfaceCard(
                          backgroundColor: const Color(0xffe3efff),
                          child: Text(l10n.t('booking_trust_message')),
                        ),
                        const SizedBox(height: 12),
                        OutlinedButton.icon(
                          style: OutlinedButton.styleFrom(
                            textStyle: Theme.of(context).textTheme.titleMedium,
                          ),
                          onPressed: () => Navigator.of(
                            context,
                          ).pushNamed('/booking/lookup?lang=$locale'),
                          icon: const Icon(Icons.search),
                          label: Text(l10n.t('booking_complete_track_cta')),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
            ),
          if (_confirmSubmitting)
            Positioned.fill(
              child: ColoredBox(
                key: const Key('contact_connect_confirm_overlay'),
                color: const Color(0x3D000000),
                child: const Center(child: CircularProgressIndicator()),
              ),
            ),
        ],
      ),
      bottomNavigationBar: showCtaBar
          ? Container(
              key: const Key('contact_connect_cta_bar'),
              decoration: const BoxDecoration(
                color: AppTokens.surface,
                border: Border(top: BorderSide(color: AppTokens.border)),
                boxShadow: [
                  BoxShadow(
                    color: Color(0x0F000000),
                    blurRadius: 12,
                    offset: Offset(0, -2),
                  ),
                ],
              ),
              child: SafeArea(
                top: false,
                child: Padding(
                  padding: const EdgeInsets.all(AppTokens.spaceMd),
                  child: SizedBox(
                    width: double.infinity,
                    child: FilledButton(
                      style: FilledButton.styleFrom(
                        minimumSize: const Size(0, 52),
                        textStyle: Theme.of(context).textTheme.titleMedium,
                      ),
                      onPressed: _actionBusy ? null : _confirmSent,
                      child: _actionBusy
                          ? const SizedBox(
                              width: 20,
                              height: 20,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : Text(l10n.t('contact_connect_confirm_sent')),
                    ),
                  ),
                ),
              ),
            )
          : null,
    );
  }
}

class _ProgressSteps extends StatelessWidget {
  const _ProgressSteps({required this.currentStep, required this.l10n});

  final int currentStep;
  final AppLocalizations l10n;

  @override
  Widget build(BuildContext context) {
    final steps = [
      l10n.t('contact_connect_step_created'),
      l10n.t('contact_connect_step_connecting'),
      l10n.t('contact_connect_step_complete'),
    ];
    return Row(
      children: [
        for (var i = 0; i < steps.length; i++) ...[
          if (i > 0)
            Expanded(
              child: Container(
                height: 2,
                color: currentStep > i + 1
                    ? AppTokens.primary
                    : AppTokens.border,
              ),
            ),
          Column(
            children: [
              CircleAvatar(
                radius: 14,
                backgroundColor: currentStep >= i + 1
                    ? AppTokens.primary
                    : AppTokens.border,
                child: currentStep > i + 1
                    ? const Icon(Icons.check, size: 16, color: Colors.white)
                    : Text(
                        '${i + 1}',
                        style: TextStyle(
                          color: currentStep >= i + 1
                              ? Colors.white
                              : AppTokens.textSecondary,
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
              ),
              const SizedBox(height: 4),
              SizedBox(
                width: 96,
                child: Text(
                  steps[i],
                  textAlign: TextAlign.center,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(context).textTheme.labelSmall,
                ),
              ),
            ],
          ),
        ],
      ],
    );
  }
}

class _ChannelButton extends StatelessWidget {
  const _ChannelButton({
    required this.channel,
    required this.onTap,
    this.busy = false,
    this.preferred = false,
  });

  final ContactChannel channel;
  final VoidCallback onTap;
  final bool busy;
  final bool preferred;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      label: channel.displayName,
      child: SizedBox(
        width: double.infinity,
        child: preferred
            ? FilledButton.icon(
                style: FilledButton.styleFrom(
                  textStyle: Theme.of(context).textTheme.titleMedium,
                  minimumSize: const Size(0, 54),
                  backgroundColor: channel.code == 'KAKAO'
                      ? const Color(0xfffee500)
                      : const Color(0xff007840),
                  foregroundColor: channel.code == 'KAKAO'
                      ? const Color(0xff261800)
                      : Colors.white,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                  ),
                ),
                icon: const Icon(Icons.chat_bubble_rounded),
                onPressed: busy ? null : onTap,
                label: Text(
                  context.l10n
                      .t('ux_copy_open')
                      .replaceAll('{channel}', channel.displayName),
                  textAlign: TextAlign.center,
                ),
              )
            : OutlinedButton(
                onPressed: busy ? null : onTap,
                child: Text(channel.displayName),
              ),
      ),
    );
  }
}

class _WeChatPanel extends StatelessWidget {
  const _WeChatPanel({
    super.key,
    required this.channel,
    required this.l10n,
    required this.onCopyId,
  });

  final ContactChannel channel;
  final AppLocalizations l10n;
  final Future<void> Function() onCopyId;

  @override
  Widget build(BuildContext context) {
    final qrUrl = channel.qrImageUrl?.trim();
    final accountId = channel.accountId?.trim();
    return AppUi.surfaceCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            l10n.t('contact_connect_wechat_title'),
            style: Theme.of(context).textTheme.titleSmall,
          ),
          const SizedBox(height: 8),
          Text(
            l10n.t('booking_wechat_qr_help'),
            style: const TextStyle(height: 1.45),
          ),
          if (qrUrl != null && qrUrl.isNotEmpty) ...[
            const SizedBox(height: 12),
            Center(
              child: ClipRRect(
                borderRadius: AppTokens.borderRadiusMd,
                child: Image.network(
                  qrUrl,
                  width: 280,
                  fit: BoxFit.contain,
                  errorBuilder: (_, error, stackTrace) => const SizedBox(
                    width: 180,
                    height: 180,
                    child: Icon(Icons.qr_code_2, size: 72),
                  ),
                ),
              ),
            ),
          ],
          if (qrUrl != null && qrUrl.isNotEmpty)
            TextButton.icon(
              onPressed: () async {
                final uri = parseAllowedContactChannelUrl(
                  qrUrl,
                  allowHttp: allowHttpContactUrlsForEnvironment(),
                );
                if (uri != null)
                  await launchUrl(uri, mode: LaunchMode.externalApplication);
              },
              icon: const Icon(Icons.open_in_new),
              label: Text(l10n.t('booking_wechat_open_qr')),
            ),
          if (accountId != null && accountId.isNotEmpty) ...[
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: SelectableText(
                    accountId,
                    style: Theme.of(context).textTheme.bodyLarge,
                  ),
                ),
                TextButton(
                  onPressed: onCopyId,
                  child: Text(l10n.t('booking_number_copy')),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}

/// Resolves [BookingContactConnectPage] from route args or query parameters.
class BookingContactConnectRouteLoader extends StatelessWidget {
  const BookingContactConnectRouteLoader({
    super.key,
    this.uri,
    this.service,
    this.analytics,
  });

  final Uri? uri;
  final BookingContactConnectionService? service;
  final BookingAnalytics? analytics;

  @visibleForTesting
  static String? bookingNumberFromUri(Uri uri) {
    final bookingNumber = uri.queryParameters['bookingNumber']?.trim();
    if (bookingNumber == null || bookingNumber.isEmpty) return null;
    if (!RegExp(r'^TX[0-9A-Za-z_-]+$').hasMatch(bookingNumber)) return null;
    return bookingNumber;
  }

  @override
  Widget build(BuildContext context) {
    final args = ModalRoute.of(context)?.settings.arguments;
    if (args is BookingContactConnectArgs) {
      return BookingContactConnectPage(
        bookingNumber: args.result.bookingNumber,
        args: args,
        service: service,
        analytics: analytics,
      );
    }

    final resolvedUri = uri ?? Uri.base;
    final bookingNumber = bookingNumberFromUri(resolvedUri);
    if (bookingNumber == null) {
      return Scaffold(
        body: Center(
          child: Text(context.l10n.t('contact_connect_invalid_link')),
        ),
      );
    }

    return BookingContactConnectPage(
      bookingNumber: bookingNumber,
      service: service,
      analytics: analytics,
    );
  }
}
