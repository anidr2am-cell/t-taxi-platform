import 'package:flutter/material.dart';
import '../../../l10n/app_localizations.dart';
import '../services/admin_pricing_api_service.dart';

class AdminSpecialPeriodPage extends StatefulWidget {
  const AdminSpecialPeriodPage({super.key, this.api});
  final AdminSpecialPeriodApiService? api;
  @override
  State<AdminSpecialPeriodPage> createState() => _AdminSpecialPeriodPageState();
}

class _AdminSpecialPeriodPageState extends State<AdminSpecialPeriodPage> {
  late final api = widget.api ?? const AdminSpecialPeriodApiService();
  Map<String, dynamic>? data;
  String? error;
  bool busy = false;
  List<Map<String, dynamic>> get periods => List<Map<String, dynamic>>.from(
    (data?['periods'] as List? ?? []).map(
      (v) => Map<String, dynamic>.from(v as Map),
    ),
  );
  String text(String key) => context.l10n.t('special_period_$key');
  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final result = await api.getSpecialPeriods();
      if (mounted) setState(() => data = result);
    } catch (_) {
      if (mounted) setState(() => error = text('failed'));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<String?> persist(List<Map<String, dynamic>> rows) async {
    setState(() => busy = true);
    try {
      final result = await api.saveSpecialPeriods({
        'revision': data!['revision'],
        'periods': rows,
      });
      if (mounted) setState(() => data = result);
      return null;
    } catch (e) {
      return text(
        e is AdminPricingApiException && e.statusCode == 409
            ? 'stale'
            : 'failed',
      );
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> edit([int? index]) async {
    final old = index == null ? null : periods[index];
    final start = TextEditingController(
      text: old?['startDate'] as String? ?? '',
    );
    final end = TextEditingController(text: old?['endDate'] as String? ?? '');
    final types = List<Map<String, dynamic>>.from(
      (data!['vehicleTypes'] as List).map(
        (v) => Map<String, dynamic>.from(v as Map),
      ),
    );
    final amounts = {
      for (final t in types)
        t['code'] as String: TextEditingController(
          text: '${(old?['vehicleAmounts'] as Map?)?[t['code']] ?? 0}',
        ),
    };
    var active = old?['active'] as bool? ?? true;
    var saving = false;
    String? message;
    final form = GlobalKey<FormState>();
    bool validDate(String s) {
      final d = DateTime.tryParse(s);
      return RegExp(r'^\d{4}-\d{2}-\d{2}$').hasMatch(s) &&
          s.compareTo('0001-01-01') >= 0 &&
          d != null &&
          d.toIso8601String().substring(0, 10) == s;
    }

    final dialog = DialogRoute<void>(
      context: context,
      barrierDismissible: false,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, update) {
          Widget dateField(
            TextEditingController c,
            String label,
          ) => TextFormField(
            controller: c,
            decoration: InputDecoration(
              labelText: label,
              suffixIcon: IconButton(
                icon: const Icon(Icons.calendar_month),
                onPressed: saving
                    ? null
                    : () async {
                        final now = DateTime.now();
                        final selected = await showDatePicker(
                          context: ctx,
                          initialDate: validDate(c.text)
                              ? DateTime.parse(c.text)
                              : now,
                          firstDate: DateTime(1),
                          lastDate: DateTime(9999, 12, 31),
                        );
                        if (selected != null) {
                          c.text =
                              '${selected.year.toString().padLeft(4, '0')}-${selected.month.toString().padLeft(2, '0')}-${selected.day.toString().padLeft(2, '0')}';
                        }
                      },
              ),
            ),
            keyboardType: TextInputType.datetime,
            validator: (v) => validDate(v ?? '') ? null : text('invalid'),
          );
          return AlertDialog(
            title: Text(text('menu')),
            content: SizedBox(
              width: 520,
              child: SingleChildScrollView(
                child: Form(
                  key: form,
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Text(text('help')),
                      const SizedBox(height: 20),
                      dateField(start, text('start')),
                      const SizedBox(height: 16),
                      dateField(end, text('end')),
                      const SizedBox(height: 20),
                      for (final t in types)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 16),
                          child: TextFormField(
                            controller: amounts[t['code']],
                            decoration: InputDecoration(
                              labelText: text(
                                'amount',
                              ).replaceAll('{vehicle}', t['code'] as String),
                            ),
                            keyboardType: const TextInputType.numberWithOptions(
                              decimal: true,
                            ),
                            validator: (v) {
                              final n = num.tryParse(v ?? '');
                              return n != null &&
                                      n.isFinite &&
                                      n >= 0 &&
                                      n <= 1000000 &&
                                      RegExp(
                                        r'^\d+(\.\d{1,2})?$',
                                      ).hasMatch(v ?? '')
                                  ? null
                                  : text('invalid');
                            },
                          ),
                        ),
                      SwitchListTile(
                        contentPadding: EdgeInsets.zero,
                        title: Text(text('active')),
                        value: active,
                        onChanged: saving
                            ? null
                            : (v) => update(() => active = v),
                      ),
                      if (message != null)
                        Text(
                          message!,
                          style: TextStyle(
                            color: Theme.of(ctx).colorScheme.error,
                          ),
                        ),
                    ],
                  ),
                ),
              ),
            ),
            actions: [
              TextButton(
                onPressed: saving ? null : () => Navigator.pop(ctx),
                child: Text(text('cancel')),
              ),
              FilledButton(
                onPressed: saving
                    ? null
                    : () async {
                        if (!form.currentState!.validate()) return;
                        if (start.text.compareTo(end.text) > 0) {
                          update(() => message = text('invalid'));
                          return;
                        }
                        update(() {
                          saving = true;
                          message = null;
                        });
                        final rows = periods;
                        final row = <String, dynamic>{
                          if (old?['id'] != null) 'id': old!['id'],
                          'startDate': start.text,
                          'endDate': end.text,
                          'active': active,
                          'vehicleAmounts': {
                            for (final e in amounts.entries)
                              e.key: num.parse(e.value.text),
                          },
                        };
                        if (index == null) {
                          rows.add(row);
                        } else {
                          rows[index] = row;
                        }
                        final failure = await persist(rows);
                        if (!ctx.mounted) return;
                        if (failure == null) {
                          Navigator.pop(ctx);
                        } else {
                          update(() {
                            saving = false;
                            message = failure;
                          });
                        }
                      },
                child: Text(text('save')),
              ),
            ],
          );
        },
      ),
    );
    await Navigator.of(context).push(dialog);
    await dialog.completed;
    start.dispose();
    end.dispose();
    for (final c in amounts.values) {
      c.dispose();
    }
  }

  Future<void> remove(int index) async {
    final yes = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(text('remove')),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: Text(text('cancel')),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(text('delete')),
          ),
        ],
      ),
    );
    if (yes != true) return;
    final rows = periods..removeAt(index);
    final failure = await persist(rows);
    if (mounted && failure != null) setState(() => error = failure);
  }

  @override
  Widget build(BuildContext context) => SingleChildScrollView(
    padding: const EdgeInsets.all(24),
    child: Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 1000),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              text('menu'),
              style: Theme.of(context).textTheme.headlineSmall,
            ),
            const SizedBox(height: 12),
            Text(text('help')),
            const SizedBox(height: 16),
            Wrap(
              spacing: 12,
              runSpacing: 8,
              children: [
                FilledButton.icon(
                  onPressed: busy || data == null ? null : () => edit(),
                  icon: const Icon(Icons.add),
                  label: Text(text('add')),
                ),
                OutlinedButton.icon(
                  onPressed: busy ? null : load,
                  icon: const Icon(Icons.refresh),
                  label: Text(text('refresh')),
                ),
              ],
            ),
            if (busy) const LinearProgressIndicator(),
            if (error != null)
              Padding(
                padding: const EdgeInsets.all(12),
                child: Text(
                  error!,
                  style: TextStyle(color: Theme.of(context).colorScheme.error),
                ),
              ),
            if (data != null && periods.isEmpty)
              Padding(
                padding: const EdgeInsets.all(24),
                child: Text(text('empty')),
              ),
            for (var i = 0; i < periods.length; i++)
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Text(
                        '${periods[i]['startDate']} ~ ${periods[i]['endDate']}',
                        style: Theme.of(context).textTheme.titleMedium,
                      ),
                      Text(
                        '${text('active')}: ${periods[i]['active'] == true ? '✓' : '—'}',
                      ),
                      for (final e
                          in (periods[i]['vehicleAmounts'] as Map).entries)
                        Text('${e.key}: ${e.value} THB'),
                      Wrap(
                        spacing: 12,
                        children: [
                          TextButton.icon(
                            onPressed: busy ? null : () => edit(i),
                            icon: const Icon(Icons.edit),
                            label: Text(text('edit')),
                          ),
                          TextButton.icon(
                            onPressed: busy ? null : () => remove(i),
                            icon: const Icon(Icons.delete_outline),
                            label: Text(text('delete')),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
          ],
        ),
      ),
    ),
  );
}
