import 'package:flutter/material.dart';
import '../../../l10n/app_localizations.dart';
import '../services/admin_dispatch_api_service.dart';
import '../utils/admin_schedule_text.dart';

class AdminFlightDepartureDialog extends StatefulWidget {
  const AdminFlightDepartureDialog({
    super.key,
    required this.api,
    required this.number,
    required this.l10n,
  });
  final AdminDispatchApiService api;
  final String number;
  final AppLocalizations l10n;
  @override
  State<AdminFlightDepartureDialog> createState() =>
      _AdminFlightDepartureDialogState();
}

class _AdminFlightDepartureDialogState
    extends State<AdminFlightDepartureDialog> {
  final _date = TextEditingController();
  List<dynamic> _options = [];
  String? _selected, _verifiedDate, _error, _flight;
  bool _busy = false;
  String t(int i) => AdminScheduleText.text(widget.l10n, i);
  @override
  void dispose() {
    _date.dispose();
    super.dispose();
  }

  Future<void> _lookup() async {
    final date = _date.text.trim();
    if (!RegExp(r'^\d{4}-\d{2}-\d{2}$').hasMatch(date) ||
        DateTime.tryParse(date) == null) {
      setState(() => _error = t(7));
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
      _options = [];
      _selected = null;
      _verifiedDate = null;
    });
    try {
      final result = await widget.api.previewFlightDeparture(
        widget.number,
        date,
      );
      if (!mounted) return;
      setState(() {
        _options = result['options'] as List? ?? [];
        _flight = result['flightNumber'] as String?;
        _verifiedDate = date;
        if (_options.isEmpty) _error = t(7);
      });
    } catch (_) {
      if (mounted) setState(() => _error = t(7));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _save() async {
    if (_selected == null || _verifiedDate == null) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.api.confirmFlightDeparture(
        widget.number,
        _verifiedDate!,
        _selected!,
      );
      if (mounted) Navigator.pop(context, true);
    } catch (_) {
      if (mounted)
        setState(() {
          _busy = false;
          _error = t(7);
        });
    }
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(t(3)),
    content: SizedBox(
      width: 520,
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(widget.number),
            Text(t(8)),
            const SizedBox(height: 12),
            Text(t(4)),
            const SizedBox(height: 6),
            TextField(
              controller: _date,
              enabled: !_busy,
              decoration: InputDecoration(
                labelText: 'YYYY-MM-DD',
                hintText: '2026-12-01',
              ),
              onChanged: (_) => setState(() {
                _options = [];
                _selected = null;
                _verifiedDate = null;
              }),
            ),
            const SizedBox(height: 12),
            OutlinedButton(
              onPressed: _busy ? null : _lookup,
              child: Text(t(5)),
            ),
            if (_busy) const LinearProgressIndicator(),
            if (_error != null)
              Text(_error!, style: const TextStyle(color: Colors.red)),
            if (_flight != null) Text(_flight!),
            for (final raw in _options)
              Builder(
                builder: (context) {
                  final o = Map<String, dynamic>.from(raw as Map);
                  return RadioListTile<String>(
                    value: o['scheduledAt'] as String,
                    groupValue: _selected,
                    onChanged: _busy
                        ? null
                        : (v) => setState(() => _selected = v),
                    title: Text(
                      '${(o['scheduledLocal'] as String).substring(0,10)} · ${(o['scheduledLocal'] as String).substring(11,16)} · ${o['airportCode'] ?? ''}',
                    ),
                  );
                },
              ),
          ],
        ),
      ),
    ),
    actions: [
      TextButton(
        onPressed: _busy ? null : () => Navigator.pop(context),
        child: Text(MaterialLocalizations.of(context).cancelButtonLabel),
      ),
      FilledButton(
        onPressed: _busy || _selected == null ? null : _save,
        child: Text(t(6)),
      ),
    ],
  );
}
