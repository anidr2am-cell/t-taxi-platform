import '../../admin_dispatch/widgets/driver_directory.dart';
import '../../admin/widgets/admin_selection_area.dart';
import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../../l10n/app_localizations.dart';
import '../../../theme/app_tokens.dart';
import '../../../widgets/app_ui.dart';
import '../../../utils/user_facing_error.dart';
import '../../admin_dispatch/services/admin_dispatch_api_service.dart';
import '../../admin_dispatch/pages/admin_booking_detail_page.dart';
import '../../admin_dispatch/widgets/admin_driver_detail_dialog.dart';
import '../../driver/utils/driver_backend_datetime.dart';
import '../models/driver_location.dart';
import '../utils/driver_search.dart';
import '../services/driver_location_api_service.dart';
import '../services/driver_location_socket_service.dart';
import '../widgets/driver_location_map.dart';

class AdminDriverMonitorPage extends StatefulWidget {
  const AdminDriverMonitorPage({
    super.key,
    this.api,
    this.dispatchApi,
    this.socket,
  });

  final DriverLocationApiService? api;
  final AdminDispatchApiService? dispatchApi;
  final DriverLocationSocketService? socket;

  @override
  State<AdminDriverMonitorPage> createState() => _AdminDriverMonitorPageState();
}

class _AdminDriverMonitorPageState extends State<AdminDriverMonitorPage> {
  bool _loading = true;
  final _search = TextEditingController();
  bool _onlineOnly = false;
  bool _activeAccountOnly = true;
  bool _activeJobOnly = false;
  bool _staleOnly = false;
  bool _showArchived = false;
  bool _archiveSubmitting = false;
  String? _error;
  List<Map<String, dynamic>> _drivers = [];
  final Set<int> _selectedForArchive = {};
  List<DriverLocation> _locations = [];
  DriverLocation? _selected;
  late final DriverLocationApiService _api =
      widget.api ?? DriverLocationApiService();
  late final AdminDispatchApiService _dispatchApi =
      widget.dispatchApi ?? const AdminDispatchApiService();
  late final DriverLocationSocketService _socket =
      widget.socket ?? DriverLocationSocketService();

  @override
  void initState() {
    super.initState();
    directoryRevision.addListener(_load);
    _load();
    _connectSocket();
  }

  @override
  void dispose() {
    directoryRevision.removeListener(_load);
    _search.dispose();
    _socket.disconnect();
    super.dispose();
  }

  Future<void> _connectSocket() async {
    final prefs = await SharedPreferences.getInstance();
    final token = prefs.getString('admin_access_token');
    if (token == null || token.isEmpty) return;
    _socket.onAdminChanged = (payload) {
      final next = DriverLocation.fromJson(payload);
      setState(() {
        final index = _locations.indexWhere(
          (item) => item.driverId == next.driverId,
        );
        if (index >= 0) {
          _locations[index] = next;
        } else {
          _locations = [next, ..._locations];
        }
      });
    };
    _socket.onStateChanged = () {
      if (mounted) setState(() {});
    };
    await _socket.connect(accessToken: token);
    _socket.subscribeAdmin();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final results = await Future.wait([
        _dispatchApi.listDrivers(archived: _showArchived ? true : null),
        _api.listAdminLocations(
          onlineOnly: false,
          activeJobOnly: false,
          staleOnly: false,
        ),
      ]);
      if (!mounted) return;
      setState(() {
        _drivers = (results[0] as Iterable)
            .map(
              (row) => Map<String, dynamic>.from(row as Map<String, dynamic>),
            )
            .toList(growable: false);
        _locations = results[1] as List<DriverLocation>;
        _selectedForArchive.clear();
        _loading = false;
      });
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = userFacingError(
          err,
          fallback: context.l10n.t('ui_load_failed'),
        );
      });
    }
  }

  void _toggle(VoidCallback update) {
    setState(update);
  }

  List<Map<String, dynamic>> get _filteredDrivers {
    return _drivers.where((driver) {
      if (!matchesDriverSearch(driver, _search.text)) return false;
      if (_activeAccountOnly && driver['activeState'] != 'ACTIVE') return false;
      final archive = driver['archive'];
      final archived = archive is Map && archive['isArchived'] == true;
      if (_showArchived != archived) return false;
      if (_onlineOnly && driver['onlineState'] != 'ONLINE') return false;
      if (_activeJobOnly &&
          (driver['activeAssignmentCount'] as num? ?? 0) == 0) {
        return false;
      }
      return true;
    }).toList();
  }

  List<DriverLocation> get _filteredLocations {
    final allowedIds = _filteredDrivers
        .map((d) => d['driverId'] as int)
        .toSet();
    var items = _locations.where((item) => allowedIds.contains(item.driverId));
    if (_onlineOnly) {
      items = items.where((item) => item.online == true);
    }
    if (_activeJobOnly) {
      items = items.where((item) => item.activeBooking != null);
    }
    if (_staleOnly) {
      items = items.where((item) => item.stale);
    }
    return items.toList();
  }

  DriverLocation? _locationForDriver(int driverId) {
    for (final item in _locations) {
      if (item.driverId == driverId) return item;
    }
    return null;
  }

  String _vehicleLabel(Map<String, dynamic> driver) {
    final vehicle = driver['primaryVehicle'];
    if (vehicle is Map) {
      final code = vehicle['vehicleTypeCode'] as String?;
      final plate = vehicle['plateNumber'] as String?;
      return [
        code,
        plate,
      ].whereType<String>().where((v) => v.isNotEmpty).join(' · ');
    }
    return '';
  }

  void _toggleArchiveSelection(int driverId, bool selected) {
    setState(() {
      if (selected) {
        _selectedForArchive.add(driverId);
      } else {
        _selectedForArchive.remove(driverId);
      }
    });
  }

  Future<void> _archiveSelectedDrivers() async {
    if (_selectedForArchive.isEmpty || _archiveSubmitting) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('선택한 기사를 테스트 데이터로 숨기시겠습니까?'),
        content: const Text(
          '숨긴 기사는 기본 기사 목록, 오픈콜 후보, 온라인 상태 처리에서 제외됩니다. 과거 예약/정산 기록은 삭제하지 않습니다.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: const Text('취소'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(context).pop(true),
            child: const Text('테스트 기사 숨기기'),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    setState(() => _archiveSubmitting = true);
    try {
      await _dispatchApi.archiveDrivers(_selectedForArchive.toList());
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text('선택한 기사를 숨겼습니다.')));
      await _load();
    } catch (err) {
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(userFacingError(err))));
    } finally {
      if (mounted) setState(() => _archiveSubmitting = false);
    }
  }

  Future<void> _restoreDriver(int driverId) async {
    try {
      await _dispatchApi.restoreDriver(driverId);
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text('숨긴 기사를 복원했습니다.')));
      await _load();
    } catch (err) {
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(userFacingError(err))));
    }
  }

  Future<void> _changeSuspension(Map<String, dynamic> driver) async {
    final l10n = context.l10n;
    final driverId = driver['driverId'] as int;
    final suspended = driver['driverStatus'] == 'SUSPENDED';
    Map<String, dynamic>? preview;
    List<dynamic> history = const [];
    try {
      history = await _dispatchApi.getDriverSuspensionHistory(driverId);
      if (!suspended) {
        preview = await _dispatchApi.getDriverSuspensionPreview(driverId);
      }
    } catch (err) {
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(userFacingError(err))));
      return;
    }
    if (!mounted) return;
    final reasonController = TextEditingController();
    final blocking = (preview?['blocking'] as List? ?? const []);
    final releasable = (preview?['releasable'] as List? ?? const []);
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setDialogState) => AlertDialog(
          title: Text(
            l10n.t(
              suspended
                  ? 'admin_driver_unsuspend_title'
                  : 'admin_driver_suspend_title',
            ),
          ),
          content: SizedBox(
            width: 560,
            child: SingleChildScrollView(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (!suspended) ...[
                    Text(
                      '${l10n.t('admin_driver_suspend_release_count')}: ${releasable.length}',
                    ),
                    ...releasable.map((raw) {
                      final item = Map<String, dynamic>.from(raw as Map);
                      final urgent = item['within24Hours'] == true;
                      final pickupAt = formatBackendServiceDateTimeBangkok(
                        item['pickupAt'] as String?,
                      );
                      return ListTile(
                        dense: true,
                        tileColor: urgent ? AppTokens.warningLight : null,
                        title: Text(item['bookingNumber'] as String? ?? ''),
                        subtitle: Text(
                          pickupAt ?? '-',
                          style: urgent
                              ? const TextStyle(
                                  color: AppTokens.warning,
                                  fontWeight: FontWeight.w700,
                                )
                              : null,
                        ),
                        trailing: urgent
                            ? AppUi.statusBadge(
                                l10n.t('admin_driver_suspend_urgent'),
                                tone: AppStatusTone.warning,
                              )
                            : null,
                        onTap: () => Navigator.of(context).push(
                          AdminPageRoute(
                            builder: (_) => AdminBookingDetailPage(
                              bookingNumber: item['bookingNumber'] as String,
                              api: _dispatchApi,
                              onChanged: _load,
                            ),
                          ),
                        ),
                      );
                    }),
                    if (blocking.isNotEmpty) ...[
                      const SizedBox(height: AppTokens.spaceSm),
                      Text(
                        l10n.t('admin_driver_suspend_blocked'),
                        style: const TextStyle(
                          color: AppTokens.error,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      ...blocking.map((raw) {
                        final item = Map<String, dynamic>.from(raw as Map);
                        final pickupAt = formatBackendServiceDateTimeBangkok(
                          item['pickupAt'] as String?,
                        );
                        return ListTile(
                          dense: true,
                          title: Text(item['bookingNumber'] as String? ?? ''),
                          subtitle: Text(pickupAt ?? '-'),
                          trailing: const Icon(
                            Icons.open_in_new,
                            color: AppTokens.error,
                          ),
                          onTap: () => Navigator.of(context).push(
                            AdminPageRoute(
                              builder: (_) => AdminBookingDetailPage(
                                bookingNumber: item['bookingNumber'] as String,
                                api: _dispatchApi,
                                onChanged: _load,
                              ),
                            ),
                          ),
                        );
                      }),
                    ],
                  ],
                  const SizedBox(height: AppTokens.spaceSm),
                  TextField(
                    controller: reasonController,
                    minLines: 2,
                    maxLines: 4,
                    onChanged: (_) => setDialogState(() {}),
                    decoration: InputDecoration(
                      labelText: l10n.t(
                        suspended
                            ? 'admin_driver_unsuspend_reason_required'
                            : 'admin_driver_suspend_reason_required',
                      ),
                    ),
                  ),
                  const SizedBox(height: AppTokens.spaceMd),
                  Text(
                    l10n.t('admin_driver_suspension_history'),
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                  if (history.isEmpty)
                    Text(l10n.t('admin_driver_suspension_history_empty'))
                  else
                    ...history.take(5).map((raw) {
                      final item = Map<String, dynamic>.from(raw as Map);
                      final action = item['action'] == 'DRIVER_SUSPENDED'
                          ? l10n.t('admin_driver_suspension_history_suspended')
                          : l10n.t(
                              'admin_driver_suspension_history_unsuspended',
                            );
                      final changedAt = formatBackendServiceDateTimeBangkok(
                        item['createdAt'] as String?,
                      );
                      return ListTile(
                        dense: true,
                        contentPadding: EdgeInsets.zero,
                        title: Text(action),
                        subtitle: Text(
                          '${item['reason'] ?? '-'}${changedAt == null ? '' : ' · $changedAt'}',
                        ),
                      );
                    }),
                ],
              ),
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialogContext, false),
              child: Text(l10n.t('admin_driver_suspension_cancel')),
            ),
            FilledButton(
              onPressed:
                  blocking.isNotEmpty || reasonController.text.trim().length < 3
                  ? null
                  : () => Navigator.pop(dialogContext, true),
              child: Text(
                l10n.t(
                  suspended
                      ? 'admin_driver_unsuspend_confirm'
                      : 'admin_driver_suspend_confirm',
                ),
              ),
            ),
          ],
        ),
      ),
    );
    final reason = reasonController.text.trim();
    reasonController.dispose();
    if (confirmed != true) return;
    try {
      if (suspended) {
        await _dispatchApi.unsuspendDriver(driverId, reason);
      } else {
        await _dispatchApi.suspendDriver(driverId, reason);
      }
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            l10n.t(
              suspended ? 'admin_driver_unsuspended' : 'admin_driver_suspended',
            ),
          ),
        ),
      );
      await _load();
    } catch (err) {
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(userFacingError(err))));
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final drivers = _filteredDrivers;
    final mapLocations = _filteredLocations;

    return Padding(
      padding: AppUi.pagePadding(context),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          AppUi.sectionHeader(
            context,
            title: l10n.t('admin_drivers'),
            subtitle: l10n.t('admin_driver_management_help'),
            trailing: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(
                  _socket.connected ? Icons.cloud_done : Icons.cloud_off,
                  size: 18,
                  color: _socket.connected
                      ? AppTokens.success
                      : AppTokens.textMuted,
                ),
                IconButton(
                  onPressed: _load,
                  icon: const Icon(Icons.refresh),
                  tooltip: l10n.t('admin_dispatch_retry'),
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.only(bottom: AppTokens.spaceSm),
            child: TextField(
              key: const Key('adminDriverSearch'),
              controller: _search,
              onChanged: (_) => setState(() {
                _selectedForArchive.clear();
                _selected = null;
              }),
              decoration: InputDecoration(
                labelText: directoryText(context,'search'),
                hintText:l10n.t('admin_driver_search'),
                prefixIcon: const Icon(Icons.search),
                suffixIcon: _search.text.isEmpty ? null : IconButton(
                  tooltip: l10n.t('admin_driver_search_clear'),
                  icon: const Icon(Icons.clear),
                  onPressed: () => setState(() {
                    _search.clear();
                    _selectedForArchive.clear();
                    _selected = null;
                  }),
                ),
              ),
            ),
          ),
          AppUi.adminFilterBar(
            children: [
              FilterChip(
                label: Text(l10n.t('admin_driver_filter_active_accounts')),
                selected: _activeAccountOnly,
                onSelected: (value) =>
                    _toggle(() => _activeAccountOnly = value),
              ),
              FilterChip(
                label: Text(l10n.t('admin_driver_filter_online_only')),
                selected: _onlineOnly,
                onSelected: (value) => _toggle(() => _onlineOnly = value),
              ),
              FilterChip(
                label: Text(l10n.t('admin_driver_filter_active_jobs')),
                selected: _activeJobOnly,
                onSelected: (value) => _toggle(() => _activeJobOnly = value),
              ),
              FilterChip(
                label: Text(l10n.t('admin_driver_filter_stale_locations')),
                selected: _staleOnly,
                onSelected: (value) => _toggle(() => _staleOnly = value),
              ),
              FilterChip(
                label: const Text('숨긴 기사 보기'),
                selected: _showArchived,
                onSelected: (value) {
                  setState(() {
                    _showArchived = value;
                    _selectedForArchive.clear();
                    if (value) _activeAccountOnly = false;
                  });
                  _load();
                },
              ),
              if (!_showArchived)
                FilledButton.icon(
                  onPressed: _selectedForArchive.isEmpty || _archiveSubmitting
                      ? null
                      : _archiveSelectedDrivers,
                  icon: _archiveSubmitting
                      ? const SizedBox(
                          width: 16,
                          height: 16,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Icon(Icons.archive_outlined),
                  label: Text('테스트 기사 숨기기 (${_selectedForArchive.length})'),
                ),
            ],
          ),
          if (_loading) const LinearProgressIndicator(),
          if (_error != null) ...[
            const SizedBox(height: AppTokens.spaceSm),
            AppUi.errorState(
              message: _error!,
              onRetry: _load,
              retryLabel: l10n.t('admin_dispatch_retry'),
            ),
          ],
          Expanded(
            child: Column(
              children: [
                Expanded(
                  flex: 2,
                  child: AppUi.surfaceCard(
                    padding: EdgeInsets.zero,
                    child: ClipRRect(
                      borderRadius: AppTokens.borderRadiusLg,
                      child: LayoutBuilder(
                        builder: (context, constraints) => SelectionContainer.disabled(child: DriverLocationMap(
                          locations: mapLocations,
                          height: constraints.maxHeight,
                          onTapLocation: (location) =>
                              setState(() => _selected = location),
                        )),
                      ),
                    ),
                  ),
                ),
                if (!_loading && mapLocations.isEmpty)
                  Padding(
                    padding: const EdgeInsets.only(top: AppTokens.spaceSm),
                    child: Text(
                      l10n.t('admin_no_driver_locations'),
                      style: const TextStyle(color: AppTokens.textSecondary),
                    ),
                  ),
                const SizedBox(height: AppTokens.spaceSm),
                Expanded(
                  flex: 3,
                  child: _loading
                      ? const SizedBox.shrink()
                      : drivers.isEmpty
                      ? AppUi.emptyState(
                          title: l10n.t('admin_no_drivers_found'),
                          icon: Icons.person_off_outlined,
                        )
                      : ListView.separated(
                          itemCount: drivers.length,
                          separatorBuilder: (_, index) =>
                              const SizedBox(height: AppTokens.spaceSm),
                          itemBuilder: (context, index) {
                            final driver = drivers[index];
                            final driverId = driver['driverId'] as int;
                            final location = _locationForDriver(driverId);
                            final selected = _selected?.driverId == driverId;
                            final vehicleLabel = _vehicleLabel(driver);
                            final online = driver['onlineState'] == 'ONLINE';
                            final archive = driver['archive'];
                            final archived =
                                archive is Map && archive['isArchived'] == true;
                            final activeJobs =
                                driver['activeAssignmentCount'] as num? ?? 0;
                            final suspended =
                                driver['driverStatus'] == 'SUSPENDED';
                            final suspension = driver['suspension'];

                            return AppUi.adminQueueCard(
                              onTap: () async {
                                setState(() => _selected = location);
                                final deleted = await showDialog<bool>(context: context, builder: (_) => AdminDriverDetailDialog(driverId: driverId, api: _dispatchApi, onChanged: _load));
                                if (deleted == true && mounted) {
                                  setState(() { _selected = null; _selectedForArchive.remove(driverId); });
                                  await _load();
                                }
                              },
                              backgroundColor: selected
                                  ? AppTokens.primaryLight
                                  : AppTokens.surface,
                              child: Row(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  if (!_showArchived)
                                    Checkbox(
                                      value: _selectedForArchive.contains(
                                        driverId,
                                      ),
                                      onChanged: (value) =>
                                          _toggleArchiveSelection(
                                            driverId,
                                            value == true,
                                          ),
                                    ),
                                  Container(
                                    padding: const EdgeInsets.all(10),
                                    decoration: BoxDecoration(
                                      color: online
                                          ? AppTokens.successLight
                                          : AppTokens.surfaceMuted,
                                      borderRadius: AppTokens.borderRadiusSm,
                                    ),
                                    child: Icon(
                                      online
                                          ? Icons.person_pin_circle
                                          : Icons.person_off_outlined,
                                      color: online
                                          ? AppTokens.success
                                          : AppTokens.textMuted,
                                    ),
                                  ),
                                  const SizedBox(width: AppTokens.spaceSm),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          driverLabel({...driver, 'displayName': ''}),
                                          style: const TextStyle(fontWeight: FontWeight.w700, color: AppTokens.primary),
                                        ),
                                        Text(
                                          driver['displayName'] as String? ?? '',
                                          style: const TextStyle(
                                            fontWeight: FontWeight.w800,
                                            fontSize: 16,
                                          ),
                                        ),
                                        const SizedBox(height: 4),
                                        Wrap(
                                          spacing: AppTokens.spaceSm,
                                          runSpacing: 4,
                                          children: [
                                            if (driver['insurance'] is Map) ...[
                                              AppUi.statusBadge(
                                                '${l10n.t('admin_vehicle_insurance_${(driver['insurance'] as Map)['status'] ?? 'MISSING'}')}${(driver['insurance'] as Map)['expiresOn'] == null ? '' : ' · ${(driver['insurance'] as Map)['expiresOn']}'}',
                                                tone: (driver['insurance'] as Map)['status'] == 'EXPIRED'
                                                  ? AppStatusTone.error
                                                  : (driver['insurance'] as Map)['status'] == 'EXPIRING'
                                                    ? AppStatusTone.warning : AppStatusTone.neutral,
                                              ),
                                              if (((driver['insurance'] as Map)['missingDates'] as num? ?? 0) > 0
                                                && (driver['insurance'] as Map)['status'] != 'MISSING')
                                                AppUi.statusBadge(l10n.t('admin_vehicle_insurance_MISSING'), tone: AppStatusTone.warning),
                                            ],
                                            AppUi.statusBadge(
                                              online
                                                  ? l10n.t(
                                                      'admin_driver_online',
                                                    )
                                                  : l10n.t(
                                                      'admin_driver_offline',
                                                    ),
                                              tone: online
                                                  ? AppStatusTone.success
                                                  : AppStatusTone.neutral,
                                            ),
                                            AppUi.statusBadge(
                                              '${l10n.t('admin_driver_active_jobs')}: $activeJobs',
                                              tone: activeJobs > 0
                                                  ? AppStatusTone.info
                                                  : AppStatusTone.neutral,
                                            ),
                                            if (archived)
                                              AppUi.statusBadge(
                                                'Archived/Test',
                                                tone: AppStatusTone.neutral,
                                              ),
                                            if (suspended)
                                              AppUi.statusBadge(
                                                l10n.t(
                                                  'admin_driver_suspended_badge',
                                                ),
                                                tone: AppStatusTone.error,
                                              ),
                                          ],
                                        ),
                                        const SizedBox(height: 6),
                                        Text(
                                          vehicleLabel.isNotEmpty
                                              ? vehicleLabel
                                              : l10n.t(
                                                  'admin_driver_no_vehicle',
                                                ),
                                          style: const TextStyle(
                                            color: AppTokens.textSecondary,
                                            fontSize: 13,
                                          ),
                                        ),
                                        if (location?.activeBooking !=
                                            null) ...[
                                          const SizedBox(height: 4),
                                          Text(
                                            '${location!.activeBooking!.bookingNumber} ${location.activeBooking!.status}',
                                            style: const TextStyle(
                                              color: AppTokens.primaryDark,
                                              fontWeight: FontWeight.w600,
                                              fontSize: 13,
                                            ),
                                          ),
                                          const SizedBox(height: 2),
                                          _MonitorActiveBookingRouteLine(
                                            label: l10n.t('origin'),
                                            name: location
                                                .activeBooking!
                                                .originName,
                                            address: location
                                                .activeBooking!
                                                .originAddress,
                                          ),
                                          const SizedBox(height: 2),
                                          _MonitorActiveBookingRouteLine(
                                            label: l10n.t('destination'),
                                            name: location
                                                .activeBooking!
                                                .destinationName,
                                            address: location
                                                .activeBooking!
                                                .destinationAddress,
                                          ),
                                        ],
                                        if (location?.lastSeenAt != null) ...[
                                          const SizedBox(height: 4),
                                          Text(
                                            '${l10n.t('admin_driver_last_seen')} ${formatBackendServiceDateTimeBangkok(location!.lastSeenAt) ?? '-'}',
                                            style: const TextStyle(
                                              color: AppTokens.textMuted,
                                              fontSize: 12,
                                            ),
                                          ),
                                        ],
                                        if (suspended && suspension is Map) ...[
                                          const SizedBox(height: 4),
                                          Text(
                                            '${l10n.t('admin_driver_suspend_reason_label')}: ${suspension['reason'] ?? '-'}',
                                            style: const TextStyle(
                                              color: AppTokens.error,
                                              fontSize: 12,
                                            ),
                                          ),
                                          Text(
                                            formatBackendServiceDateTimeBangkok(
                                                  suspension['changedAt']
                                                      as String?,
                                                ) ??
                                                '-',
                                            style: const TextStyle(
                                              color: AppTokens.textMuted,
                                              fontSize: 12,
                                            ),
                                          ),
                                        ],
                                      ],
                                    ),
                                  ),
                                  Column(
                                    crossAxisAlignment: CrossAxisAlignment.end,
                                    children: [
                                      if (!archived)
                                        OutlinedButton.icon(
                                          onPressed: () =>
                                              _changeSuspension(driver),
                                          icon: Icon(
                                            suspended
                                                ? Icons.lock_open
                                                : Icons.block,
                                            size: 16,
                                          ),
                                          label: Text(
                                            l10n.t(
                                              suspended
                                                  ? 'admin_driver_unsuspend'
                                                  : 'admin_driver_suspend',
                                            ),
                                          ),
                                        ),
                                      if (_showArchived)
                                        OutlinedButton.icon(
                                          onPressed: () =>
                                              _restoreDriver(driverId),
                                          icon: const Icon(
                                            Icons.restore,
                                            size: 16,
                                          ),
                                          label: const Text('복원'),
                                        ),
                                      if (_showArchived)
                                        const SizedBox(
                                          height: AppTokens.spaceXs,
                                        ),
                                      if (location == null)
                                        AppUi.statusBadge(
                                          l10n.t('admin_driver_no_location'),
                                          tone: AppStatusTone.neutral,
                                        )
                                      else
                                        AppUi.statusBadge(
                                          location.stale
                                              ? l10n.t(
                                                  'admin_driver_location_stale',
                                                )
                                              : l10n.t(
                                                  'admin_driver_location_live',
                                                ),
                                          tone: location.stale
                                              ? AppStatusTone.warning
                                              : AppStatusTone.success,
                                        ),
                                    ],
                                  ),
                                ],
                              ),
                            );
                          },
                        ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

const _monitorLocationHighlightColor = Color(0xFF006A60);

class _MonitorActiveBookingRouteLine extends StatelessWidget {
  const _MonitorActiveBookingRouteLine({
    required this.label,
    required this.name,
    required this.address,
  });

  final String label;
  final String? name;
  final String? address;

  @override
  Widget build(BuildContext context) {
    final displayName = name?.trim();
    final displayAddress = address?.trim();
    final hasName = displayName != null && displayName.isNotEmpty;
    final value = hasName
        ? displayName!
        : (displayAddress != null && displayAddress.isNotEmpty
              ? displayAddress
              : null);
    if (value == null) {
      return const SizedBox.shrink();
    }

    return Text.rich(
      TextSpan(
        children: [
          TextSpan(
            text: '$label : ',
            style: const TextStyle(
              color: AppTokens.textSecondary,
              fontSize: 13,
            ),
          ),
          TextSpan(
            text: value,
            style: TextStyle(
              fontSize: 13,
              fontWeight: hasName ? FontWeight.w700 : FontWeight.normal,
              color: hasName ? _monitorLocationHighlightColor : null,
            ),
          ),
        ],
      ),
    );
  }
}
