import '../../admin_dispatch/widgets/driver_directory.dart';
import '../../driver_location/utils/driver_search.dart';
import '../../admin/widgets/admin_selection_area.dart';
import 'package:flutter/material.dart';
import '../../settlement/widgets/picket_remittance_breakdown.dart';

import '../../../l10n/app_localizations.dart';
import '../../../theme/app_tokens.dart';
import '../../../utils/user_facing_error.dart';
import '../../../widgets/app_ui.dart';
import '../../settlement/utils/settlement_receipt.dart';
import '../../driver/utils/driver_backend_datetime.dart';
import '../services/admin_settlement_api_service.dart';

class AdminSettlementQueuePage extends StatefulWidget {
  const AdminSettlementQueuePage({super.key, this.api});

  final AdminSettlementApiService? api;

  @override
  State<AdminSettlementQueuePage> createState() =>
      _AdminSettlementQueuePageState();
}

class _AdminSettlementQueuePageState extends State<AdminSettlementQueuePage> {
  late final AdminSettlementApiService _api =
      widget.api ?? const AdminSettlementApiService();
  bool _loading = true;
  String? _error;
  List<dynamic> _items = [];
  Map<String,dynamic>? _driver;
  int _generation=0;
  String? _statusFilter;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final request=++_generation;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final data = _driver==null?await _api.listSettlements(status: _statusFilter):await _api.driverSettlements(_driver!['driverId'],_statusFilter);
      if(!mounted||request!=_generation)return;
      setState(() {
        _items = data['items'] as List<dynamic>? ?? [];
        _loading = false;
      });
    } catch (err) {
      if(!mounted||request!=_generation)return;
      setState(() {
        _error = userFacingError(
          err,
          fallback: context.l10n.t('ui_load_failed'),
        );
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: Column(
        children: [
          ListTile(leading:const Icon(Icons.person_search_outlined),title:Text(_driver==null?directoryText(context,'search'):driverLabel(_driver!)),onTap:()async{
            final d=await pickDriver(context);
            if(!mounted||d==null)return;
            _driver=d;_load();
          },trailing:_driver==null?null:IconButton(icon:const Icon(Icons.clear),onPressed:(){_driver=null;_load();})),
          AppUi.adminFilterBar(
            children: [
              DropdownButton<String?>(
                value: _statusFilter,
                hint: Text(context.l10n.t('admin_ui_status')),
                items: [
                  DropdownMenuItem(value: null, child: Text(context.l10n.t('admin_ui_all'))),
                  DropdownMenuItem(value: 'PENDING', child: Text(context.l10n.t('admin_ui_pending'))),
                  DropdownMenuItem(
                    value: 'RECEIPT_SUBMITTED',
                    child: Text(context.l10n.t('admin_ui_receipt_submitted')),
                  ),
                  DropdownMenuItem(value: 'OVERDUE', child: Text('Overdue')),
                  DropdownMenuItem(value: 'APPROVED', child: Text('Approved')),
                  DropdownMenuItem(value: 'REJECTED', child: Text('Rejected')),
                ],
                onChanged: (v) {
                  setState(() => _statusFilter = v);
                  _load();
                },
              ),
              IconButton(onPressed: _load, icon: const Icon(Icons.refresh)),
            ],
          ),
          Expanded(
            child: _loading
                ? AppUi.loadingState()
                : _error != null
                ? AppUi.errorState(
                    message: _error!,
                    onRetry: _load,
                    retryLabel: context.l10n.t('admin_dispatch_retry'),
                  )
                : _items.isEmpty
                ? AppUi.emptyState(
                    title: context.l10n.t('admin_ui_no_settlements'),
                    icon: Icons.receipt_long_outlined,
                  )
                : RefreshIndicator(
                    onRefresh: _load,
                    child: ListView.separated(
                      padding: AppUi.pagePadding(context),
                      itemCount: _items.length,
                      separatorBuilder: (_, index) =>
                          const SizedBox(height: AppTokens.spaceSm),
                      itemBuilder: (context, index) {
                        final item = Map<String, dynamic>.from(
                          _items[index] as Map,
                        );
                        final status =
                            item['commissionStatus'] as String? ?? '';
                        return AppUi.adminQueueCard(
                          backgroundColor: status == 'OVERDUE' ? AppTokens.warningLight : AppTokens.surface,
                          onTap: () => Navigator.push(
                            context,
                            AdminPageRoute(
                              builder: (_) => AdminSettlementDetailPage(
                                bookingNumber: item['bookingNumber'] as String,
                                api: _api,
                                onChanged: _load,
                              ),
                            ),
                          ),
                          child: Row(
                            children: [
                              Container(
                                padding: const EdgeInsets.all(10),
                                decoration: BoxDecoration(
                                  color: AppTokens.primaryLight,
                                  borderRadius: AppTokens.borderRadiusSm,
                                ),
                                child: const Icon(
                                  Icons.receipt_long_outlined,
                                  color: AppTokens.primary,
                                ),
                              ),
                              const SizedBox(width: AppTokens.spaceSm),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      item['bookingNumber'] as String? ?? '',
                                      style: const TextStyle(
                                        fontWeight: FontWeight.w800,
                                      ),
                                    ),
                                    Text(
                                      [if(item['driverId']!=null)driverCode(item['driverId']),if((item['adminAlias']??'')!='')item['adminAlias'],item['driverName']??''].join(' · '),
                                      style: const TextStyle(
                                        color: AppTokens.textSecondary,
                                        fontSize: 13,
                                      ),
                                    ),
                                    const SizedBox(height: 2),
                                    _AdminSettlementRouteSummary(
                                      origin:
                                          _adminSettlementRouteEndpointFromItem(
                                            item['origin'],
                                          ),
                                      destination:
                                          _adminSettlementRouteEndpointFromItem(
                                            item['destination'],
                                          ),
                                    ),
                                    if (item['dueAt'] != null)
                                      Text(
                                        'Due: ${formatBackendServiceDateTimeBangkok(item['dueAt']?.toString()) ?? '-'}',
                                        style: const TextStyle(
                                          color: AppTokens.textMuted,
                                          fontSize: 12,
                                        ),
                                      ),
                                    if (settlementReceiptPresent(item))
                                      Text(
                                        item['receiptStatus'] as String? ??
                                            'RECEIPT_SUBMITTED',
                                        style: const TextStyle(
                                          color: AppTokens.primary,
                                          fontSize: 12,
                                          fontWeight: FontWeight.w600,
                                        ),
                                      ),
                                  ],
                                ),
                              ),
                              Column(
                                crossAxisAlignment: CrossAxisAlignment.end,
                                children: [
                                  Text(
                                    '${item['commissionAmount']} ${item['currency']}',
                                    style: const TextStyle(
                                      fontWeight: FontWeight.w800,
                                      fontSize: 19,
                                      color: AppTokens.primary,
                                    ),
                                  ),
                                  const SizedBox(height: 4),
                                  AppUi.statusBadge(
                                    status,
                                    tone: AppUi.toneForCommissionStatus(status),
                                  ),
                                ],
                              ),
                            ],
                          ),
                        );
                      },
                    ),
                  ),
          ),
        ],
      ),
    );
  }
}

class AdminSettlementDetailPage extends StatefulWidget {
  const AdminSettlementDetailPage({
    super.key,
    required this.bookingNumber,
    required this.api,
    required this.onChanged,
  });

  final String bookingNumber;
  final AdminSettlementApiService api;
  final VoidCallback onChanged;

  @override
  State<AdminSettlementDetailPage> createState() =>
      _AdminSettlementDetailPageState();
}

class _AdminSettlementDetailPageState extends State<AdminSettlementDetailPage> {
  bool _loading = true;
  String? _error;
  Map<String, dynamic>? _detail;
  bool _submitting = false;
  final _reasonController = TextEditingController();
  final _manualNoteController = TextEditingController();

  @override
  void dispose() {
    _reasonController.dispose();
    _manualNoteController.dispose();
    super.dispose();
  }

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
      final detail = await widget.api.getSettlement(widget.bookingNumber);
      setState(() {
        _detail = detail;
        _loading = false;
      });
    } catch (err) {
      setState(() {
        _error = userFacingError(
          err,
          fallback: context.l10n.t('ui_load_failed'),
        );
        _loading = false;
      });
    }
  }

  Future<void> _approve() async {
    if (_submitting) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(context.l10n.t('admin_ui_approve_settlement')),
        content: Column(mainAxisSize: MainAxisSize.min, children: [
          Text('Approve settlement for ${widget.bookingNumber} and complete this booking?'),
          if (_detail != null) PicketRemittanceBreakdown(item: _detail!),
        ]),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: Text(context.l10n.t('admin_ui_cancel')),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: Text(context.l10n.t('admin_ui_approve')),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    setState(() => _submitting = true);
    try {
      if ((_detail?['picketStaffDueAmount'] as num? ?? 0) > 0) {
        await widget.api.approvePicket(widget.bookingNumber, _detail!['commissionAmount'] as num);
      } else {
        await widget.api.approve(widget.bookingNumber);
      }
      widget.onChanged();
      await _load();
    } catch (err) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              userFacingError(
                err,
                fallback: context.l10n.t('ui_action_failed'),
              ),
            ),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  Future<void> _reject() async {
    if (_submitting || _reasonController.text.trim().isEmpty) return;
    setState(() => _submitting = true);
    try {
      await widget.api.reject(
        widget.bookingNumber,
        _reasonController.text.trim(),
      );
      widget.onChanged();
      await _load();
    } catch (err) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              userFacingError(
                err,
                fallback: context.l10n.t('ui_action_failed'),
              ),
            ),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  Future<void> _manualApprove() async {
    if (_submitting) return;
    _manualNoteController.clear();
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) {
        return AlertDialog(
          title: Text(_settlementText(context, 'manual_title')),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(_settlementText(context, 'manual_body')),
              if (_detail != null) PicketRemittanceBreakdown(item: _detail!),
              const SizedBox(height: AppTokens.spaceSm),
              Text(
                _settlementText(context, 'manual_warning'),
                style: const TextStyle(
                  color: AppTokens.warning,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: AppTokens.spaceMd),
              TextField(
                controller: _manualNoteController,
                maxLines: 3,
                decoration: InputDecoration(
                  labelText: _settlementText(context, 'manual_note_label'),
                  border: const OutlineInputBorder(),
                ),
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context, false),
              child: Text(_settlementText(context, 'cancel')),
            ),
            FilledButton(
              onPressed: () {
                if (_manualNoteController.text.trim().isEmpty) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(
                      content: Text(
                        _settlementText(context, 'manual_note_required'),
                      ),
                    ),
                  );
                  return;
                }
                Navigator.pop(context, true);
              },
              child: Text(_settlementText(context, 'manual_confirm')),
            ),
          ],
        );
      },
    );
    if (confirmed != true || !mounted) return;

    setState(() => _submitting = true);
    try {
      if ((_detail?['picketStaffDueAmount'] as num? ?? 0) > 0) {
        await widget.api.approvePicket(widget.bookingNumber, _detail!['commissionAmount'] as num, note: _manualNoteController.text.trim());
      } else {
        await widget.api.manualApprove(widget.bookingNumber, _manualNoteController.text.trim());
      }
      widget.onChanged();
      await _load();
    } catch (err) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              userFacingError(
                err,
                fallback: context.l10n.t('ui_action_failed'),
              ),
            ),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  Future<void> _viewReceipt() async {
    setState(() => _submitting = true);
    try {
      final receipt = await widget.api.getReceipt(widget.bookingNumber);
      if (!mounted) return;
      await showDialog<void>(
        context: context,
        builder: (context) => AlertDialog(
          title: Text(context.l10n.t('admin_ui_transfer_slip')),
          content: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 560, maxHeight: 560),
            child: receipt.contentType.startsWith('image/')
                ? Image.memory(
                    receipt.bytes,
                    fit: BoxFit.contain,
                    errorBuilder: (_, _, _) =>
                        Text(context.l10n.t('admin_ui_unable_to_load_transfer_slip')),
                  )
                : Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(Icons.description_outlined, size: 52),
                      const SizedBox(height: AppTokens.spaceSm),
                      Text(receipt.filename ?? context.l10n.t('admin_ui_transfer_slip')),
                    ],
                  ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context),
              child: Text('Close'),
            ),
          ],
        ),
      );
    } catch (err) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              userFacingError(err, fallback: context.l10n.t('admin_ui_unable_to_load_transfer_slip')),
            ),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final status = _detail?['commissionStatus'] as String? ?? '';
    final canReview = settlementCanApprove(_detail);
    final hasReceipt = settlementReceiptPresent(_detail);
    final canManualApprove = _detail?['canManualApprove'] == true;
    final approval = _detail?['approval'] is Map
        ? Map<String, dynamic>.from(_detail!['approval'] as Map)
        : <String, dynamic>{};
    final approvalMode = approval['mode'] as String?;

    return Scaffold(
      appBar: AppBar(title: Text(widget.bookingNumber)),
      body: _loading
          ? AppUi.loadingState()
          : _error != null
          ? AppUi.errorState(
              message: _error!,
              onRetry: _load,
              retryLabel: context.l10n.t('admin_ui_retry'),
            )
          : ListView(
              padding: AppUi.pagePadding(context),
              children: [
                AppUi.surfaceCard(
                  backgroundColor: AppTokens.primaryLight,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              '${_detail?['commissionAmount']} ${_detail?['currency']}',
                              style: const TextStyle(
                                fontSize: 28,
                                fontWeight: FontWeight.w800,
                                color: AppTokens.primaryDark,
                              ),
                            ),
                          ),
                          AppUi.statusBadge(
                            status,
                            tone: AppUi.toneForCommissionStatus(status),
                          ),
                        ],
                      ),
                      const SizedBox(height: AppTokens.spaceSm),
                      if (_detail != null) PicketRemittanceBreakdown(item: _detail!),
                      Text(
                        'Status: $status',
                        style: const TextStyle(fontSize: 18),
                      ),
                      if (_detail?['dueAt'] != null)
                        Text(
                          'Due: ${formatBackendServiceDateTimeBangkok(_detail?['dueAt']?.toString()) ?? '-'}',
                        ),
                      const SizedBox(height: AppTokens.spaceSm),
                      _AdminSettlementRouteLine(
                        label: context.l10n.t('origin'),
                        location: _adminSettlementRouteEndpointFromItem(
                          _detail?['origin'],
                        ),
                      ),
                      const SizedBox(height: 4),
                      _AdminSettlementRouteLine(
                        label: context.l10n.t('destination'),
                        location: _adminSettlementRouteEndpointFromItem(
                          _detail?['destination'],
                        ),
                      ),
                      if (hasReceipt)
                        Padding(
                          padding: const EdgeInsets.only(
                            top: AppTokens.spaceSm,
                          ),
                          child: Text(
                            'Receipt: ${_detail?['receiptStatus'] ?? 'RECEIPT_SUBMITTED'}',
                          ),
                        ),
                      if (approvalMode != null) ...[
                        const SizedBox(height: AppTokens.spaceSm),
                        AppUi.statusBadge(
                          approvalMode == 'MANUAL_WITHOUT_RECEIPT'
                              ? _settlementText(context, 'manual_badge')
                              : _settlementText(context, 'receipt_verified'),
                          tone: approvalMode == 'MANUAL_WITHOUT_RECEIPT'
                              ? AppStatusTone.warning
                              : AppStatusTone.success,
                        ),
                      ],
                    ],
                  ),
                ),
                if (approvalMode != null) ...[
                  const SizedBox(height: AppTokens.spaceMd),
                  AppUi.adminDetailSection(
                    context: context,
                    title: _settlementText(context, 'approval_method'),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        AppUi.summaryRow(
                          label: _settlementText(context, 'approval_method'),
                          value: approvalMode == 'MANUAL_WITHOUT_RECEIPT'
                              ? _settlementText(context, 'manual_badge')
                              : _settlementText(context, 'receipt_verified'),
                        ),
                        if (approval['approvedByUserId'] != null)
                          AppUi.summaryRow(
                            label: _settlementText(context, 'approved_by'),
                            value: '${approval['approvedByUserId']}',
                          ),
                        if (approval['approvedAt'] != null)
                          AppUi.summaryRow(
                            label: _settlementText(context, 'approved_at'),
                            value:
                                formatBackendServiceDateTimeBangkok(
                                  approval['approvedAt']?.toString(),
                                ) ??
                                '-',
                          ),
                        if ((approval['note'] as String?)?.isNotEmpty == true)
                          AppUi.summaryRow(
                            label: _settlementText(
                              context,
                              'manual_note_label',
                            ),
                            value: approval['note'] as String,
                          ),
                        if (approval['receiptMissingAtApproval'] == true)
                          AppUi.statusBadge(
                            _settlementText(context, 'receipt_missing'),
                            tone: AppStatusTone.warning,
                          ),
                      ],
                    ),
                  ),
                ],
                if (hasReceipt) ...[
                  const SizedBox(height: AppTokens.spaceMd),
                  AppUi.secondaryButton(
                    label: context.l10n.t('admin_ui_view_transfer_slip'),
                    icon: Icons.receipt_long_outlined,
                    onPressed: _submitting ? null : _viewReceipt,
                    fullWidth: true,
                  ),
                ],
                if (canReview) ...[
                  const SizedBox(height: AppTokens.spaceMd),
                  AppUi.adminDetailSection(
                    context: context,
                    title: context.l10n.t('admin_ui_review_receipt'),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        SizedBox(
                          height: 48,
                          child: FilledButton(
                            onPressed: _submitting ? null : _approve,
                            child: Text(context.l10n.t('admin_ui_approve')),
                          ),
                        ),
                        const SizedBox(height: AppTokens.spaceMd),
                        TextField(
                          controller: _reasonController,
                          decoration: InputDecoration(
                            labelText: context.l10n.t('admin_ui_rejection_reason'),
                            border: OutlineInputBorder(),
                          ),
                        ),
                        const SizedBox(height: AppTokens.spaceSm),
                        SizedBox(
                          height: 48,
                          child: OutlinedButton(
                            onPressed: _submitting ? null : _reject,
                            child: Text(context.l10n.t('admin_ui_reject')),
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
                if (canManualApprove) ...[
                  const SizedBox(height: AppTokens.spaceMd),
                  AppUi.adminDetailSection(
                    context: context,
                    title: _settlementText(context, 'manual_title'),
                    subtitle: _settlementText(context, 'manual_section_hint'),
                    child: SizedBox(
                      height: 52,
                      child: FilledButton.icon(
                        style: FilledButton.styleFrom(
                          backgroundColor: AppTokens.warning,
                          foregroundColor: Colors.white,
                        ),
                        onPressed: _submitting ? null : _manualApprove,
                        icon: const Icon(Icons.verified_user_outlined),
                        label: Text(_settlementText(context, 'manual_button')),
                      ),
                    ),
                  ),
                ],
              ],
            ),
    );
  }
}

const _adminLocationHighlightColor = Color(0xFF006A60);

Map<String, dynamic> _adminSettlementRouteEndpointFromItem(dynamic value) {
  if (value is Map) {
    return Map<String, dynamic>.from(value);
  }
  if (value is String) {
    final trimmed = value.trim();
    if (trimmed.isNotEmpty) {
      return {'name': null, 'address': trimmed};
    }
  }
  return const {};
}

String? _adminSettlementRouteEndpointName(Map<String, dynamic> location) {
  final name = (location['name'] as String?)?.trim();
  if (name != null && name.isNotEmpty) {
    return name;
  }
  return null;
}

String? _adminSettlementRouteEndpointAddress(Map<String, dynamic> location) {
  final address = (location['address'] as String?)?.trim();
  if (address != null && address.isNotEmpty) {
    return address;
  }
  return null;
}

List<InlineSpan> _adminSettlementRouteEndpointValueSpans(
  Map<String, dynamic> location,
) {
  final name = _adminSettlementRouteEndpointName(location);
  final address = _adminSettlementRouteEndpointAddress(location);
  if (name == null) {
    return [TextSpan(text: address ?? '-')];
  }
  final showAddress = address != null && address.isNotEmpty && address != name;
  return [
    TextSpan(
      text: name,
      style: const TextStyle(
        color: _adminLocationHighlightColor,
        fontWeight: FontWeight.bold,
      ),
    ),
    if (showAddress) TextSpan(text: ' $address'),
  ];
}

class _AdminSettlementRouteSummary extends StatelessWidget {
  const _AdminSettlementRouteSummary({
    required this.origin,
    required this.destination,
  });

  final Map<String, dynamic> origin;
  final Map<String, dynamic> destination;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return Text.rich(
      TextSpan(
        style: const TextStyle(
          color: AppTokens.textSecondary,
          fontSize: 12,
          height: 1.35,
        ),
        children: [
          TextSpan(text: '${l10n.t('origin')} : '),
          ..._adminSettlementRouteEndpointValueSpans(origin),
          const TextSpan(text: '\n'),
          TextSpan(text: '${l10n.t('destination')} : '),
          ..._adminSettlementRouteEndpointValueSpans(destination),
        ],
      ),
      maxLines: 2,
      overflow: TextOverflow.ellipsis,
    );
  }
}

class _AdminSettlementRouteLine extends StatelessWidget {
  const _AdminSettlementRouteLine({
    required this.label,
    required this.location,
  });

  final String label;
  final Map<String, dynamic> location;

  @override
  Widget build(BuildContext context) {
    return Text.rich(
      TextSpan(
        style: const TextStyle(color: AppTokens.textSecondary, height: 1.4),
        children: [
          TextSpan(text: '$label : '),
          ..._adminSettlementRouteEndpointValueSpans(location),
        ],
      ),
    );
  }
}

String _settlementText(BuildContext context, String key) {
  final language = Localizations.localeOf(context).languageCode;
  const values = {
    'en': {
      'manual_button': 'Manual settlement approval',
      'manual_title': 'Manual settlement approval',
      'manual_body':
          'No transfer slip has been uploaded. Have you confirmed the actual deposit or separate settlement?',
      'manual_warning':
          'This settlement will be marked complete. If the driver has no other unresolved settlements, they can receive new calls again.',
      'manual_confirm': 'Confirm approval',
      'manual_note_label': 'Approval reason or confirmation note',
      'manual_note_required': 'Please enter an approval note.',
      'manual_section_hint':
          'Use only after confirming payment outside the transfer slip flow.',
      'manual_badge': 'Manual approval',
      'receipt_verified': 'Receipt verified',
      'approval_method': 'Approval method',
      'approved_by': 'Approved by',
      'approved_at': 'Approved at',
      'receipt_missing': 'No transfer slip',
      'cancel': 'Cancel',
    },
    'ko': {
      'manual_button': '수동 정산 승인',
      'manual_title': '수동 정산 승인',
      'manual_body': '송금증이 업로드되지 않았습니다. 실제 입금 또는 별도 정산이 완료된 것을 확인하셨습니까?',
      'manual_warning':
          '이 정산 건이 완료 처리됩니다. 다른 미정산 건이 없으면 해당 기사님은 다시 신규 콜을 받을 수 있습니다.',
      'manual_confirm': '확인 후 승인',
      'manual_note_label': '승인 사유 또는 확인 내용',
      'manual_note_required': '승인 메모를 입력해 주세요.',
      'manual_section_hint': '송금증 없이 외부 입금 확인이 끝난 경우에만 사용하세요.',
      'manual_badge': '수동 승인',
      'receipt_verified': '송금증 확인',
      'approval_method': '승인 방식',
      'approved_by': '승인 관리자',
      'approved_at': '승인 일시',
      'receipt_missing': '송금증 없음',
      'cancel': '취소',
    },
    'th': {
      'manual_button': 'อนุมัติชำระเงินด้วยตนเอง',
      'manual_title': 'อนุมัติชำระเงินด้วยตนเอง',
      'manual_body':
          'ยังไม่มีการอัปโหลดสลิปโอนเงิน คุณได้ตรวจสอบยอดเงินจริงหรือการชำระแยกแล้วหรือไม่?',
      'manual_warning':
          'รายการชำระนี้จะถูกทำเครื่องหมายว่าเสร็จสิ้น หากคนขับไม่มีรายการค้างชำระอื่น จะสามารถรับงานใหม่ได้อีกครั้ง',
      'manual_confirm': 'ยืนยันและอนุมัติ',
      'manual_note_label': 'เหตุผลหรือบันทึกการยืนยัน',
      'manual_note_required': 'กรุณากรอกบันทึกการอนุมัติ',
      'manual_section_hint': 'ใช้เฉพาะเมื่อยืนยันการชำระเงินนอกขั้นตอนสลิปแล้ว',
      'manual_badge': 'อนุมัติด้วยตนเอง',
      'receipt_verified': 'ตรวจสอบสลิปแล้ว',
      'approval_method': 'วิธีอนุมัติ',
      'approved_by': 'ผู้อนุมัติ',
      'approved_at': 'เวลาอนุมัติ',
      'receipt_missing': 'ไม่มีสลิป',
      'cancel': 'ยกเลิก',
    },
  };
  return values[language]?[key] ?? values['en']![key] ?? key;
}
