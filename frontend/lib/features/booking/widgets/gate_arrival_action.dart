import 'dart:async';
import 'arrival_copy.dart';
import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../../l10n/app_localizations.dart';
import '../../../theme/app_tokens.dart';
import '../services/gate_arrival_api.dart';

class GateArrivalAction extends StatefulWidget {
  const GateArrivalAction({
    super.key,
    required this.bookingNumber,
    this.guestToken,
    this.customerToken,
    this.api,
    this.nameSign = false,
  });
  final String bookingNumber;
  final String? guestToken, customerToken;
  final GateArrivalApi? api;
  final bool nameSign;
  @override
  State<GateArrivalAction> createState() => _GateArrivalActionState();
}

class _GateArrivalActionState extends State<GateArrivalAction> {
  late final GateArrivalApi _api = widget.api ?? GateArrivalApi();
  Map<String, dynamic>? _status;
  Timer? _refresh;
  int _generation = 0;
  bool get _sign => _status == null ? widget.nameSign : _status?['gate'] == '3';
  List<String> get _words =>
      arrivalCopy[context.l10n.languageCode] ?? arrivalCopy['en']!;
  @override
  void dispose() {
    _refresh?.cancel();
    super.dispose();
  }

  bool _busy = false, _failed = false;
  @override
  void initState() {
    super.initState();
    _request();
    if (Uri.base.queryParameters['arrival'] != null) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted)
          Scrollable.ensureVisible(
            context,
            duration: const Duration(milliseconds: 300),
          );
      });
    }
  }

  @override
  void didUpdateWidget(covariant GateArrivalAction old) {
    super.didUpdateWidget(old);
    if (old.bookingNumber != widget.bookingNumber ||
        old.guestToken != widget.guestToken ||
        old.customerToken != widget.customerToken) {
      _refresh?.cancel();
      _status = null;
      _busy = false;
      _request();
    }
  }

  Future<void> _request({bool send = false}) async {
    if (_busy) return;
    final number = widget.bookingNumber;
    final serial = ++_generation;
    setState(() {
      _busy = true;
      _failed = false;
    });
    try {
      final result = await _api.request(
        number,
        guestToken: widget.guestToken,
        customerToken: widget.customerToken,
        send: send,
      );
      if (mounted && serial == _generation && widget.bookingNumber == number) {
        setState(() => _status = result);
        _refresh?.cancel();
        if (result['sent'] == true &&
            result['notificationRead'] != true &&
            result['available'] == true) {
          _refresh = Timer(const Duration(seconds: 30), () {
            if (mounted) _request();
          });
        }
      }
    } catch (_) {
      if (mounted && serial == _generation) setState(() => _failed = true);
    } finally {
      if (mounted && serial == _generation) setState(() => _busy = false);
    }
  }

  Future<void> _send() async {
    final before = _generation;
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text(
          _sign ? _words[2] : context.l10n.t('gate_arrival_confirm_title'),
        ),
        content: Text(
          _sign ? _words[0] : context.l10n.t('gate_arrival_confirm_body'),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(c, false),
            child: Text(context.l10n.t('gate_arrival_cancel')),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(c, true),
            child: Text(context.l10n.t('gate_arrival_send')),
          ),
        ],
      ),
    );
    if (ok == true && mounted && before == _generation)
      await _request(send: true);
  }

  @override
  Widget build(BuildContext context) {
    final t = context.l10n.t;
    final sent = _status?['sent'] == true;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          _sign ? _words[5] : t('gate_arrival_title'),
          style: const TextStyle(
            fontWeight: FontWeight.bold,
            color: AppTokens.primary,
          ),
        ),
        const SizedBox(height: AppTokens.spaceSm),
        Text(
          !sent && _sign
              ? _words[0]
              : t(sent ? 'gate_arrival_sent' : 'gate_arrival_intro'),
        ),
        if (_status?['needsSupport'] == true) Text(_words[3]),
        if (_status?['notificationRead'] == true) Text(t('gate_arrival_read')),
        if (_failed)
          Text(
            t('gate_arrival_error'),
            style: const TextStyle(color: AppTokens.error),
          ),
        if (!_failed && !sent && !_busy && _status?['available'] != true)
          Text(t('gate_arrival_unavailable')),
        const SizedBox(height: AppTokens.spaceSm),
        if (!sent)
          FilledButton(
            onPressed: !_busy && _status?['available'] == true ? _send : null,
            child: Text(
              _sign ? _words[1] : t('gate_arrival_button'),
              textAlign: TextAlign.center,
            ),
          ),
        TextButton(
          onPressed: _busy ? null : () => _request(),
          child: Text(t('gate_arrival_refresh')),
        ),
        TextButton(
          onPressed: () => launchUrl(
            Uri(
              path: '/support',
              queryParameters: {'lang': context.l10n.languageCode},
            ),
          ),
          child: Text(t('gate_arrival_support')),
        ),
      ],
    );
  }
}
