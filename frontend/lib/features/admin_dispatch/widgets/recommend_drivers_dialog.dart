import 'driver_directory.dart';
import '../../driver_location/utils/driver_search.dart';
import 'package:flutter/material.dart';

import '../../../l10n/app_localizations.dart';
import '../../../theme/app_tokens.dart';
import '../../../widgets/app_ui.dart';
import '../../../utils/user_facing_error.dart';
import '../services/admin_dispatch_api_service.dart';
import '../utils/admin_customer_preference_options.dart';

class RecommendDriversDialogResult {
  const RecommendDriversDialogResult({
    required this.driverId,
    required this.useTopCandidate,
    required this.assignmentVersion,
  });

  final int driverId;
  final bool useTopCandidate;
  final int assignmentVersion;
}

Future<RecommendDriversDialogResult?> showRecommendDriversDialog({
  required BuildContext context,
  required AdminDispatchApiService api,
  required String bookingNumber,
  bool preferFemaleDriver = false,
}) {
  return showDialog<RecommendDriversDialogResult>(
    context: context,
    builder: (ctx) => _RecommendDriversDialog(
      api: api,
      bookingNumber: bookingNumber,
      preferFemaleDriver: preferFemaleDriver,
    ),
  );
}

class _RecommendDriversDialog extends StatefulWidget {
  const _RecommendDriversDialog({
    required this.api,
    required this.bookingNumber,
    this.preferFemaleDriver = false,
  });

  final AdminDispatchApiService api;
  final String bookingNumber;
  final bool preferFemaleDriver;

  @override
  State<_RecommendDriversDialog> createState() => _RecommendDriversDialogState();
}

class _RecommendDriversDialogState extends State<_RecommendDriversDialog> {
  String _query='';
  bool _loading = true;
  String? _error;
  Map<String, dynamic>? _data;
  int? _selectedDriverId;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final data = await widget.api.getDriverCandidates(widget.bookingNumber);
      final labels = <int, Map<String,dynamic>>{};
      try {
        for (final row in await widget.api.directory()) {
          labels[row['driverId']] = row;
        }
      } on Exception {
        // The original recommendation remains usable without private metadata.
      }
      List<Map<String,dynamic>> annotated(String key) => [
        for(final row in data[key] as List? ?? [])
          {...Map<String, dynamic>.from(row as Map),
           'adminAlias':labels[row['driverId']]?['adminAlias'],
           'messengerName':labels[row['driverId']]?['messengerName']},
      ];
      if (!mounted) return;
      setState(() {
        _data = {...data, 'candidates':annotated('candidates'), 'excluded':annotated('excluded')};
        _selectedDriverId = data['recommendedDriverId'] as int?;
        _loading = false;
      });
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _error = userFacingError(err, fallback: context.l10n.t('admin_ui_could_not_load_recommendations'));
        _loading = false;
      });
    }
  }

  List<dynamic> get _candidates => _data?['candidates'] as List<dynamic>? ?? [];

  List<dynamic> get _excluded => _data?['excluded'] as List<dynamic>? ?? [];

  @override
  Widget build(BuildContext context) {
    final recommendedId = _data?['recommendedDriverId'] as int?;
    final preferenceOptions = AdminCustomerPreferenceOptions(
      preferFemaleDriver: widget.preferFemaleDriver,
    );

    return AlertDialog(
      shape: RoundedRectangleBorder(borderRadius: AppTokens.borderRadiusLg),
      title: Text(context.l10n.t('admin_ui_recommend_drivers')),
      content: SizedBox(
        width: 560,
        child: _loading
            ? AppUi.loadingState(message: context.l10n.t('admin_ui_loading_candidates'))
            : _error != null
                ? AppUi.errorState(message: _error!, onRetry: _load)
                : SingleChildScrollView(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        TextField(decoration:InputDecoration(labelText:directoryText(context,'search')),onChanged:(q)=>setState((){_query=q;_selectedDriverId=null;})),
                        if (_query.isNotEmpty && ![..._candidates,..._excluded].any((d)=>matchesDriverSearch(d,_query))) Text(directoryText(context,'empty')),
                        if (preferenceOptions.hasAny) ...[
                          AdminCustomerPreferenceBanner(
                            options: preferenceOptions,
                          ),
                          const SizedBox(height: AppTokens.spaceMd),
                        ],
                        if (_candidates.isEmpty)
                          AppUi.emptyState(title: context.l10n.t('admin_ui_no_eligible_drivers_found_for_this_booking')),
                        ..._candidates.asMap().entries.where((e)=>matchesDriverSearch(e.value,_query)).map((entry) {
                          final index = entry.key;
                          final map = Map<String, dynamic>.from(entry.value as Map);
                          return _CandidateCard(
                            map: map,
                            rank: index + 1,
                            recommendedId: recommendedId,
                            selectedDriverId: _selectedDriverId,
                            onSelect: (id) => setState(() => _selectedDriverId = id),
                          );
                        }),
                        if (_excluded.isNotEmpty) ...[
                          const SizedBox(height: AppTokens.spaceMd),
                          AppUi.sectionHeader(context, title: context.l10n.t('admin_ui_excluded')),
                          ..._excluded.where((d)=>matchesDriverSearch(d,_query)).map((row) {
                            final map = Map<String, dynamic>.from(row as Map);
                            return AppUi.surfaceCard(
                              backgroundColor: AppTokens.surfaceMuted,
                              padding: const EdgeInsets.all(12),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text([driverCode(map['driverId']),if((map['adminAlias']??'')!='')map['adminAlias']].join(' · ')),
                                  Text(
                                    map['displayName']??'',
                                    style: const TextStyle(fontWeight: FontWeight.w600),
                                  ),
                                  const SizedBox(height: 4),
                                  Text(
                                    (map['reasons'] as List<dynamic>? ?? []).join(', '),
                                    style: const TextStyle(color: AppTokens.textSecondary, fontSize: 13),
                                  ),
                                ],
                              ),
                            );
                          }),
                        ],
                      ],
                    ),
                  ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context), child: Text(context.l10n.t('admin_ui_cancel'))),
        if (!_loading && _error == null && _candidates.isNotEmpty) ...[
          AppUi.secondaryButton(
            label: context.l10n.t('admin_ui_assign_recommended'),
            icon: Icons.star_outline,
            onPressed: _query.isNotEmpty || recommendedId == null
                ? null
                : () => Navigator.pop(
                      context,
                      RecommendDriversDialogResult(
                        driverId: recommendedId,
                        useTopCandidate: true,
                        assignmentVersion: _data?['assignmentVersion'] as int? ?? 0,
                      ),
                    ),
          ),
          const SizedBox(width: 8),
          AppUi.primaryButton(
            label: context.l10n.t('admin_ui_assign_selected'),
            icon: Icons.check,
            onPressed: _selectedDriverId == null
                ? null
                : () => Navigator.pop(
                      context,
                      RecommendDriversDialogResult(
                        driverId: _selectedDriverId!,
                        useTopCandidate: false,
                        assignmentVersion: _data?['assignmentVersion'] as int? ?? 0,
                      ),
                    ),
          ),
        ],
      ],
    );
  }
}

class _CandidateCard extends StatelessWidget {
  const _CandidateCard({
    required this.map,
    required this.rank,
    required this.recommendedId,
    required this.selectedDriverId,
    required this.onSelect,
  });

  final Map<String, dynamic> map;
  final int rank;
  final int? recommendedId;
  final int? selectedDriverId;
  final ValueChanged<int> onSelect;

  @override
  Widget build(BuildContext context) {
    final driverId = map['driverId'] as int;
    final isRecommended = driverId == recommendedId;
    final selected = selectedDriverId == driverId;
    final online = map['online'] == true;
    final reasons = (map['reasons'] as List<dynamic>? ?? []).join(', ');

    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: AppUi.surfaceCard(
        onTap: () => onSelect(driverId),
        backgroundColor: isRecommended ? AppTokens.accentLight : (selected ? AppTokens.primaryLight : AppTokens.surface),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text([driverCode(driverId),if((map['adminAlias']??'')!='')map['adminAlias']].join(' · ')),
            Row(
              children: [
                Container(
                  width: 28,
                  height: 28,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: isRecommended ? AppTokens.accent.withValues(alpha: 0.15) : AppTokens.surfaceMuted,
                    borderRadius: AppTokens.borderRadiusSm,
                  ),
                  child: Text(
                    '#$rank',
                    style: TextStyle(
                      fontWeight: FontWeight.w800,
                      color: isRecommended ? AppTokens.accent : AppTokens.textSecondary,
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    '${map['displayName']} (${map['vehicleTypeCode'] ?? '-'})',
                    style: TextStyle(
                      fontWeight: isRecommended ? FontWeight.w800 : FontWeight.w600,
                      fontSize: 16,
                    ),
                  ),
                ),
                if (isRecommended) AppUi.statusBadge(context.l10n.t('admin_ui_recommended'), tone: AppStatusTone.warning),
              ],
            ),
            const SizedBox(height: 10),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                AppUi.statusBadge(context.l10n.t('admin_ui_score_score').replaceAll('{score}', '${map['score']}'), tone: AppStatusTone.info),
                AppUi.statusBadge(
                  online ? context.l10n.t('admin_ui_online') : context.l10n.t('admin_ui_offline'),
                  tone: online ? AppStatusTone.success : AppStatusTone.neutral,
                ),
                AppUi.statusBadge(context.l10n.t('admin_ui_jobs_count').replaceAll('{count}', '${map['activeJobCount']}'), tone: AppStatusTone.neutral),
                if (map['distanceKm'] != null)
                  AppUi.statusBadge('${map['distanceKm']} km', tone: AppStatusTone.info),
              ],
            ),
            if (reasons.isNotEmpty) ...[
              const SizedBox(height: 8),
              Text(reasons, style: const TextStyle(color: AppTokens.textSecondary, fontSize: 13, height: 1.4)),
            ],
            const SizedBox(height: 8),
            Row(
              children: [
                Icon(
                  selected ? Icons.radio_button_checked : Icons.radio_button_off,
                  color: selected ? AppTokens.primary : AppTokens.textMuted,
                  size: 20,
                ),
                const SizedBox(width: 6),
                Text(
                  selected ? context.l10n.t('admin_ui_selected') : context.l10n.t('admin_ui_tap_to_select'),
                  style: TextStyle(
                    color: selected ? AppTokens.primaryDark : AppTokens.textMuted,
                    fontWeight: FontWeight.w600,
                    fontSize: 12,
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
