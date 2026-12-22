import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../l10n/app_localizations.dart';
import '../../../theme/app_tokens.dart';
import '../../../widgets/app_ui.dart';
import '../../auth/widgets/social_brand_icons.dart';
import '../../platform_settings/services/platform_settings_api_service.dart';
import '../../../utils/clipboard_writer.dart';
import '../services/booking_contact_connection_service.dart';
import '../utils/booking_status_display.dart';
import '../models/contact_channel.dart';
import '../models/guest_lookup_inquiry_settings.dart';
import '../utils/contact_channel_url.dart';

typedef GuestLookupInquiryUrlLauncher = Future<bool> Function(Uri uri);

class GuestBookingLookupInquiryBanner extends StatefulWidget {
  const GuestBookingLookupInquiryBanner({
    super.key,
    this.api = const PlatformSettingsApiService(),
    this.launchUrlOverride,
    this.number = '',
    this.guestToken = '',
    this.status = '',
    this.reassigning = false,
    this.service,
  });

  final String number, guestToken, status;
  final bool reassigning;
  final BookingContactConnectionService? service;
  final PlatformSettingsApiService api;
  final GuestLookupInquiryUrlLauncher? launchUrlOverride;

  @override
  State<GuestBookingLookupInquiryBanner> createState() =>
      _GuestBookingLookupInquiryBannerState();
}

class _GuestBookingLookupInquiryBannerState
    extends State<GuestBookingLookupInquiryBanner> {
  late final Future<GuestLookupInquirySettings> _settingsFuture =
      _loadSettings();

  Future<GuestLookupInquirySettings> _loadSettings() async {
    final data = await widget.api.getGuestLookupInquiry();
    return GuestLookupInquirySettings.fromJson(data);
  }

  ContactConnectionState? _contact;
  bool _busy = false;
  bool _manual = false;
  bool get _waiting =>
      const {'OPEN', 'PENDING', 'REQUESTED'}.contains(widget.status) &&
      !widget.reassigning;
  bool get _active =>
      _waiting ||
      widget.reassigning ||
      const {
        'CONFIRMED',
        'DRIVER_ASSIGNED',
        'ON_ROUTE',
        'DRIVER_ARRIVED',
        'PICKED_UP',
      }.contains(widget.status);

  @override
  void initState() {
    super.initState();
    if (_active && widget.number.isNotEmpty && widget.guestToken.isNotEmpty) {
      _readContact();
    }
  }

  Future<void> _readContact() async {
    try {
      final data = await (widget.service ?? BookingContactConnectionService())
          .getConnection(
            bookingNumber: widget.number,
            guestAccessToken: widget.guestToken,
          );
      if (mounted &&
          data.bookingNumber == widget.number &&
          data.bookingStatus == widget.status) {
        setState(() => _contact = data);
      }
    } catch (_) {
      // Keep the configured general support options if guest access expires.
    }
  }

  Future<void> _openChannel(ContactChannel channel) async {
    final url = channel.addUrl?.trim();
    if (url == null || url.isEmpty) return;
    final uri = parseAllowedContactChannelUrl(
      url,
      allowHttp: allowHttpContactUrlsForEnvironment(),
    );
    if (_busy) return;
    if (uri == null) {
      _error('contact_connect_unsafe_url');
      return;
    }
    setState(() => _busy = true);
    try {
      if (widget.number.isNotEmpty && !_manual) {
        try {
          await writeClipboardText('T-Rider ${widget.number}');
        } catch (_) {
          if (mounted) setState(() => _manual = true);
          return;
        }
      }
      if (!mounted) return;
      final launch = widget.launchUrlOverride ?? _defaultLaunchUrl;
      if (!await launch(uri)) _error('contact_connect_launch_failed');
    } catch (_) {
      _error('contact_connect_launch_failed');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _error(String key) {
    if (mounted) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(context.l10n.t(key))));
    }
  }

  Future<bool> _defaultLaunchUrl(Uri uri) {
    return launchUrl(uri, mode: LaunchMode.externalApplication);
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<GuestLookupInquirySettings>(
      future: _settingsFuture,
      builder: (context, snapshot) {
        final settings = snapshot.data;
        if ((widget.number.isNotEmpty && !_active) ||
            settings == null ||
            !settings.shouldShowBanner) {
          return const SizedBox.shrink();
        }

        final l10n = context.l10n;
        final message = settings.message.trim();
        final channels = settings.channels
            .where((c) => const {'LINE', 'KAKAO'}.contains(c.code))
            .toList();
        final contact = _contact;
        final selected = contact?.contactChannel ?? contact?.connectionChannel;
        final first = channels.indexWhere((c) => c.code == selected);
        if (first > 0) channels.insert(0, channels.removeAt(first));
        final primary =
            first >= 0 &&
            contact!.isPending &&
            !const {
              'CONFIRM_REQUESTED',
              'VERIFIED',
            }.contains(contact.connectionStatus);
        final guidance = BookingStatusDisplay.customerGuidanceKey(
          widget.status,
          reassignmentInProgress: widget.reassigning,
        );
        if (message.isEmpty && channels.isEmpty) {
          return const SizedBox.shrink();
        }
        final showChannelHint = channels.isNotEmpty && message.isEmpty;

        return KeyedSubtree(
          key: const Key('guest_lookup_inquiry_banner'),
          child: AppUi.surfaceCard(
            backgroundColor: AppTokens.infoLight,
            padding: const EdgeInsets.all(AppTokens.spaceMd),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (widget.number.isNotEmpty) ...[
                  Text(
                    _waiting
                        ? l10n.t('ux_wait_confirmation')
                        : BookingStatusDisplay.label(
                            l10n,
                            widget.status,
                            reassignmentInProgress: widget.reassigning,
                          ),
                    style: Theme.of(context).textTheme.titleMedium?.copyWith(
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                  if (contact?.isConfirmRequested == true)
                    Text(l10n.t('contact_connect_waiting'))
                  else if (contact?.isVerified == true)
                    Text(l10n.t('ux_contact_verified'))
                  else if (!_waiting && guidance != null && _active)
                    Text(l10n.t(guidance)),
                  const SizedBox(height: 8),
                ],
                if (primary) ...[
                  FilledButton.icon(
                    key: const Key('lookup_copy_open'),
                    style: FilledButton.styleFrom(
                      minimumSize: const Size(0, 52),
                      backgroundColor: selected == 'LINE'
                          ? const Color(0xff007943)
                          : const Color(0xffffdf00),
                      foregroundColor: selected == 'LINE'
                          ? Colors.white
                          : Colors.black,
                    ),
                    onPressed: _busy
                        ? null
                        : () => _openChannel(channels.first),
                    icon: const Icon(Icons.chat_bubble_rounded),
                    label: Text(
                      _manual
                          ? channels.first.displayName
                          : l10n
                                .t('ux_copy_open')
                                .replaceAll(
                                  '{channel}',
                                  channels.first.displayName,
                                ),
                      textAlign: TextAlign.center,
                    ),
                  ),
                  const SizedBox(height: 8),
                  if (!_manual)
                    Text(
                      l10n.t(
                        _waiting ? 'ux_send_number' : 'ux_booking_send_help',
                      ),
                    ),
                ],
                if (_manual) ...[
                  Text(l10n.t('ux_booking_copy_failed')),
                  SelectableText('T-Rider ${widget.number}'),
                ],
                if (!primary &&
                    message.isNotEmpty &&
                    (widget.number.isEmpty ||
                        (_active && contact?.isPending != false)))
                  Text(
                    message,
                    style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                      color: AppTokens.textPrimary,
                      height: 1.45,
                    ),
                  ),
                if (showChannelHint && widget.number.isEmpty) ...[
                  Text(
                    l10n.t('guest_lookup_inquiry_channels_hint'),
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: AppTokens.textSecondary,
                      height: 1.4,
                    ),
                  ),
                ],
                if (primary && channels.length > 1) ...[
                  const SizedBox(height: 8),
                  for (final channel in channels.skip(1))
                    OutlinedButton(
                      onPressed: _busy ? null : () => _openChannel(channel),
                      child: Text(
                        _manual
                            ? channel.displayName
                            : l10n
                                  .t('ux_copy_open')
                                  .replaceAll('{channel}', channel.displayName),
                        textAlign: TextAlign.center,
                      ),
                    ),
                ] else if (!primary && channels.isNotEmpty) ...[
                  if (message.isNotEmpty || showChannelHint)
                    const SizedBox(height: AppTokens.spaceSm),
                  Wrap(
                    spacing: AppTokens.spaceMd,
                    runSpacing: AppTokens.spaceSm,
                    children: [
                      for (final channel in channels)
                        _ChannelIconButton(
                          channel: channel,
                          label: _channelLabel(l10n, channel.code),
                          onTap: () => _openChannel(channel),
                        ),
                    ],
                  ),
                ],
              ],
            ),
          ),
        );
      },
    );
  }

  String _channelLabel(AppLocalizations l10n, String code) {
    switch (code.toUpperCase()) {
      case 'KAKAO':
        return l10n.t('guest_lookup_inquiry_channel_kakao');
      case 'LINE':
        return l10n.t('guest_lookup_inquiry_channel_line');
      default:
        return code;
    }
  }
}

class _ChannelIconButton extends StatelessWidget {
  const _ChannelIconButton({
    required this.channel,
    required this.label,
    required this.onTap,
  });

  final ContactChannel channel;
  final String label;
  final VoidCallback onTap;

  static const _iconSize = 48.0;
  static const _columnWidth = 72.0;

  @override
  Widget build(BuildContext context) {
    final code = channel.code.toUpperCase();
    final isKakao = code == 'KAKAO';
    final isLine = code == 'LINE';
    if (!isKakao && !isLine) return const SizedBox.shrink();

    return Semantics(
      button: true,
      label: label,
      child: InkWell(
        key: Key('guest_lookup_inquiry_channel_$code'),
        onTap: onTap,
        borderRadius: AppTokens.borderRadiusMd,
        child: SizedBox(
          width: _columnWidth,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              isKakao
                  ? const KakaoBrandIcon(
                      size: _iconSize,
                      style: SocialBrandIconStyle.appIcon,
                    )
                  : const LineBrandIcon(
                      size: _iconSize,
                      style: SocialBrandIconStyle.appIcon,
                    ),
              const SizedBox(height: 4),
              Text(
                label,
                key: Key('guest_lookup_inquiry_channel_label_$code'),
                style: const TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w600,
                  color: AppTokens.textSecondary,
                ),
                textAlign: TextAlign.center,
              ),
            ],
          ),
        ),
      ),
    );
  }
}
