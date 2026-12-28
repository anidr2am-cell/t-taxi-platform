import 'package:flutter/material.dart';
import '../../../l10n/app_localizations.dart';
import '../../../theme/app_tokens.dart';
import '../../../widgets/app_ui.dart';
import '../controllers/booking_wizard_controller.dart';
import '../models/booking_wizard_state.dart';
import '../models/flight_lookup_models.dart';
import '../models/service_type_option.dart';
import '../services/flight_lookup_api_service.dart';
import '../utils/flight_time_format.dart';
import '../utils/pickup_time_format.dart';
import 'pickup_time_picker_sheet.dart';
import 'wizard_compact.dart';
import 'wizard_ui.dart';
import 'step_flight_lookup.dart';

enum _PickupTimeSource { manual, flight }

const _pickupFlightConflictThresholdMinutes = 30;

class StepPickupDateTime extends StatefulWidget {
  const StepPickupDateTime({
    super.key,
    required this.state,
    required this.controller,
    this.onFlightNumberChanged,
    this.flightLookupApi,
    this.embedded = false,
    this.focusNode,
    this.onFlightConfirmed,
  });

  final BookingWizardState state;
  final BookingWizardController controller;
  final ValueChanged<String>? onFlightNumberChanged;
  final FlightLookupApiService? flightLookupApi;
  final bool embedded;
  final FocusNode? focusNode;
  final VoidCallback? onFlightConfirmed;

  @override
  State<StepPickupDateTime> createState() => _StepPickupDateTimeState();
}

class _StepPickupDateTimeState extends State<StepPickupDateTime> {
  late final TextEditingController _flightController;
  late final TextEditingController _manualTimeController;
  final FocusNode _manualTimeFocus = FocusNode();
  String? _manualTimeErrorKey;
  bool _isLookingUp = false;
  bool _flightMethod = true;
  bool _manualTimeExpanded = false;
  FlightSearchResult? _lookupResult;
  String? _lookupErrorCode;
  bool _lookupConfirmed = false;
  int? _pickupTimeConflictMinutes;
  DateTime? _flightArrivalBangkok;
  DateTime? _manualPickupAtConfirm;
  _PickupTimeSource? _selectedPickupSource;
  bool _applyingFlightPickupTime = false;

  FlightLookupApiService get _flightLookupApi =>
      widget.flightLookupApi ?? FlightLookupApiService();

  @override
  void initState() {
    super.initState();
    _flightMethod = widget.state.scheduleByFlight;
    _manualTimeExpanded = widget.state.manualTimeExpanded;
    _flightController = TextEditingController(text: widget.state.flightNumber);
    _manualTimeController = TextEditingController();
    _flightController.addListener(_onFlightControllerChanged);
  }

  void _onFlightControllerChanged() {
    if (mounted) setState(() {});
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _syncManualTimeField();
  }

  @override
  void didUpdateWidget(covariant StepPickupDateTime oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.state.flightNumber != widget.state.flightNumber &&
        _flightController.text != widget.state.flightNumber) {
      _flightController.text = widget.state.flightNumber;
    }
    if (oldWidget.state.pickupTime != widget.state.pickupTime ||
        oldWidget.state.pickupDate != widget.state.pickupDate) {
      _syncManualTimeField();
      if (oldWidget.state.pickupDate != widget.state.pickupDate) {
        _clearLookup();
      } else if (!_applyingFlightPickupTime) {
        _onPickupDateTimeChangedExternally();
      }
    }
  }

  DateTime? _bangkokWallClockFromIsoUtc(String? isoUtc) {
    if (isoUtc == null || isoUtc.isEmpty) return null;
    final utc = DateTime.parse(isoUtc).toUtc();
    final bangkok = utc.add(const Duration(hours: 7));
    return DateTime(
      bangkok.year,
      bangkok.month,
      bangkok.day,
      bangkok.hour,
      bangkok.minute,
    );
  }

  int? _absoluteMinuteDifference(DateTime? left, DateTime? right) {
    if (left == null || right == null) return null;
    return left.difference(right).inMinutes.abs();
  }

  void _resetPickupTimeConflict() {
    _pickupTimeConflictMinutes = null;
    _flightArrivalBangkok = null;
    _manualPickupAtConfirm = null;
    _selectedPickupSource = null;
  }

  void _evaluatePickupTimeConflict({required bool clearSelection}) {
    final result = _lookupResult;
    if (!_lookupConfirmed || result == null) {
      _resetPickupTimeConflict();
      return;
    }

    final flightArrival = _bangkokWallClockFromIsoUtc(
      result.arrival.scheduledAt,
    );
    final manualPickup = widget.controller.selectedPickupDateTime();
    if (flightArrival == null || manualPickup == null) {
      _resetPickupTimeConflict();
      return;
    }

    final diff = _absoluteMinuteDifference(manualPickup, flightArrival);
    if (diff == null || diff < _pickupFlightConflictThresholdMinutes) {
      _resetPickupTimeConflict();
      return;
    }

    _flightArrivalBangkok = flightArrival;
    _manualPickupAtConfirm = manualPickup;
    _pickupTimeConflictMinutes = diff;
    if (clearSelection) {
      _selectedPickupSource = null;
    }
  }

  void _onPickupDateTimeChangedExternally() {
    if (_lookupConfirmed && _lookupResult != null) {
      setState(() {
        _evaluatePickupTimeConflict(clearSelection: true);
      });
      return;
    }
    if (_pickupTimeConflictMinutes != null || _selectedPickupSource != null) {
      setState(_resetPickupTimeConflict);
    }
  }

  void _clearLookup() {
    if (_lookupResult == null &&
        _lookupErrorCode == null &&
        !_isLookingUp &&
        !_lookupConfirmed &&
        _pickupTimeConflictMinutes == null) {
      return;
    }
    setState(() {
      _lookupResult = null;
      _lookupErrorCode = null;
      _lookupConfirmed = false;
      _isLookingUp = false;
      _resetPickupTimeConflict();
    });
  }

  void _confirmFlightLookup() {
    setState(() {
      _lookupConfirmed = true;
      _evaluatePickupTimeConflict(clearSelection: true);
    });
  }

  String _formatPickupSummary(AppLocalizations l10n, DateTime value) {
    final amLabel = l10n.t('pickup_time_am');
    final pmLabel = l10n.t('pickup_time_pm');
    final date = widget.controller.formatDate(value);
    final time = PickupTimeFormat.formatDisplay(
      hour24: value.hour,
      minute: value.minute,
      amLabel: amLabel,
      pmLabel: pmLabel,
      use24Hour: ['ko', 'ru'].contains(l10n.languageCode),
    );
    return '$date $time';
  }

  Future<void> _selectManualPickupTime() async {
    final manualPickup = _manualPickupAtConfirm;
    setState(() => _selectedPickupSource = _PickupTimeSource.manual);
    if (manualPickup == null) return;

    final current = widget.controller.selectedPickupDateTime();
    if (current != null &&
        current.year == manualPickup.year &&
        current.month == manualPickup.month &&
        current.day == manualPickup.day &&
        current.hour == manualPickup.hour &&
        current.minute == manualPickup.minute) {
      return;
    }

    await widget.controller.setPickupDateTime(manualPickup);
  }

  Future<void> _selectFlightPickupTime() async {
    final flightArrival = _flightArrivalBangkok;
    if (flightArrival == null) return;

    setState(() => _selectedPickupSource = _PickupTimeSource.flight);
    _applyingFlightPickupTime = true;
    await widget.controller.setPickupDateTime(flightArrival);
    if (!mounted) return;
    setState(() {
      _applyingFlightPickupTime = false;
      _evaluatePickupTimeConflict(clearSelection: false);
    });
  }

  void _onFlightNumberChanged(String value) {
    _clearLookup();
    widget.onFlightNumberChanged?.call(value);
  }

  Future<void> _searchFlight() async {
    final flightNumber = _flightController.text.trim();
    final flightDate = widget.state.pickupDate;
    if (flightNumber.isEmpty || flightDate == null || _isLookingUp) return;

    setState(() {
      _isLookingUp = true;
      _lookupResult = null;
      _lookupErrorCode = null;
      _lookupConfirmed = false;
      _resetPickupTimeConflict();
    });

    try {
      final result = await _flightLookupApi.searchFlight(
        flightNumber,
        flightDate,
      );
      if (!mounted) return;
      setState(() {
        _isLookingUp = false;
        _lookupResult = result;
      });
    } on FlightLookupException catch (err) {
      if (!mounted) return;
      setState(() {
        _isLookingUp = false;
        _lookupErrorCode = err.errorCode;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _isLookingUp = false;
        _lookupErrorCode = 'FLIGHT_PROVIDER_ERROR';
      });
    }
  }

  String? _lookupErrorMessage(AppLocalizations l10n) {
    final code = _lookupErrorCode;
    if (code == null) return null;
    switch (code) {
      case 'FLIGHT_NOT_FOUND':
        return l10n.t('flight_lookup_not_found');
      case 'INVALID_FLIGHT_NUMBER':
        return l10n.t('flight_number_invalid');
      case 'INVALID_FLIGHT_DATE':
        return l10n.t('flight_lookup_invalid_date');
      case 'FLIGHT_PROVIDER_NOT_CONFIGURED':
      case 'FLIGHT_PROVIDER_TIMEOUT':
      case 'FLIGHT_PROVIDER_RATE_LIMITED':
      case 'FLIGHT_PROVIDER_ERROR':
        return l10n.t('flight_lookup_provider_unavailable');
      default:
        return l10n.t('flight_lookup_provider_unavailable');
    }
  }

  Widget _buildFlightLookupSection(AppLocalizations l10n) {
    final canSearch =
        _flightController.text.trim().isNotEmpty &&
        widget.state.pickupDate != null &&
        !_isLookingUp;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: TextField(
                key: const Key('flight_number_field'),
                controller: _flightController,
                focusNode: widget.focusNode,
                scrollPadding: WizardCompact.fieldScrollPadding,
                decoration:
                    WizardCompact.inputDecoration(
                      label: l10n.t('flight_number'),
                      hint: l10n.t('flight_number_hint'),
                      prefixIcon: const Icon(Icons.flight_outlined, size: 20),
                    ).copyWith(
                      errorText:
                          widget.state.errorMessage == 'flight_number_invalid'
                          ? l10n.t('flight_number_invalid')
                          : null,
                    ),
                textCapitalization: TextCapitalization.characters,
                onChanged: _onFlightNumberChanged,
              ),
            ),
            const SizedBox(width: 8),
            SizedBox(
              height: WizardCompact.minTouchHeight,
              child: FilledButton.tonal(
                key: const Key('flight_lookup_search_button'),
                onPressed: canSearch ? _searchFlight : null,
                child: _isLookingUp
                    ? SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: Theme.of(
                            context,
                          ).colorScheme.onSecondaryContainer,
                        ),
                      )
                    : Text(l10n.t('flight_lookup_search')),
              ),
            ),
          ],
        ),
        if (_lookupErrorCode != null) ...[
          const SizedBox(height: WizardCompact.fieldGap),
          AppUi.surfaceCard(
            backgroundColor: AppTokens.warningLight,
            padding: widget.embedded
                ? const EdgeInsets.all(WizardCompact.cardPadding)
                : const EdgeInsets.all(AppTokens.spaceMd),
            child: Text(
              _lookupErrorMessage(l10n) ?? '',
              style: const TextStyle(height: 1.45),
            ),
          ),
        ],
        if (_lookupResult != null) ...[
          const SizedBox(height: WizardCompact.fieldGap),
          _buildLookupResultCard(l10n, _lookupResult!),
        ],
      ],
    );
  }

  Widget _buildLookupResultCard(
    AppLocalizations l10n,
    FlightSearchResult result,
  ) {
    final amLabel = l10n.t('pickup_time_am');
    final pmLabel = l10n.t('pickup_time_pm');

    return AppUi.surfaceCard(
      padding: widget.embedded
          ? const EdgeInsets.all(WizardCompact.cardPadding)
          : const EdgeInsets.all(AppTokens.spaceMd),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if ((result.airlineName ?? '').isNotEmpty)
            Text(
              result.airlineName!,
              style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
            ),
          if ((result.airlineName ?? '').isNotEmpty) const SizedBox(height: 6),
          Text(
            result.routeLabel(),
            style: const TextStyle(fontSize: 14, height: 1.4),
          ),
          const SizedBox(height: 8),
          Text(
            '${l10n.t('flight_lookup_departure')}: '
            '${FlightTimeFormat.formatBangkokDisplay(result.departure.scheduledAt, amLabel: amLabel, pmLabel: pmLabel, use24Hour: ['ko', 'ru'].contains(l10n.languageCode))}',
            style: TextStyle(color: AppTokens.textSecondary, height: 1.4),
          ),
          const SizedBox(height: 4),
          Text(
            '${l10n.t('flight_lookup_arrival')}: '
            '${FlightTimeFormat.formatBangkokDisplay(result.arrival.scheduledAt, amLabel: amLabel, pmLabel: pmLabel, use24Hour: ['ko', 'ru'].contains(l10n.languageCode))}',
            style: TextStyle(color: AppTokens.textSecondary, height: 1.4),
          ),
          if (result.arrival.estimatedAt != null &&
              result.arrival.estimatedAt != result.arrival.scheduledAt) ...[
            const SizedBox(height: 4),
            Text(
              '${l10n.t('flight_lookup_estimated_arrival')}: '
              '${FlightTimeFormat.formatBangkokDisplay(result.arrival.estimatedAt, amLabel: amLabel, pmLabel: pmLabel, use24Hour: ['ko', 'ru'].contains(l10n.languageCode))}',
              style: TextStyle(color: AppTokens.textSecondary, height: 1.4),
            ),
          ],
          const SizedBox(height: 10),
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton.icon(
              key: const Key('flight_lookup_confirm_button'),
              onPressed: _confirmFlightLookup,
              icon: Icon(
                _lookupConfirmed
                    ? Icons.check_circle
                    : Icons.check_circle_outline,
                size: 18,
                color: _lookupConfirmed ? AppTokens.success : AppTokens.primary,
              ),
              label: Text(l10n.t('flight_lookup_confirm')),
            ),
          ),
          if (_lookupConfirmed && _pickupTimeConflictMinutes != null) ...[
            const SizedBox(height: WizardCompact.fieldGap),
            _buildPickupTimeConflictSection(l10n),
          ],
        ],
      ),
    );
  }

  Widget _buildPickupTimeConflictSection(AppLocalizations l10n) {
    final minutes = _pickupTimeConflictMinutes!;
    final manualPickup = _manualPickupAtConfirm;
    final flightArrival = _flightArrivalBangkok;
    if (manualPickup == null || flightArrival == null) {
      return const SizedBox.shrink();
    }

    final copy = _FlightPickupConflictCopy(l10n.languageCode);
    final manualSubtitle = _formatPickupSummary(l10n, manualPickup);
    final flightSubtitle = _formatPickupSummary(l10n, flightArrival);
    final selectedPickup = widget.controller.selectedPickupDateTime();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          key: const Key('flight_pickup_conflict_warning'),
          copy.warning(minutes),
          style: const TextStyle(
            color: AppTokens.error,
            height: 1.45,
            fontWeight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: WizardCompact.fieldGap),
        Material(
          key: const Key('flight_pickup_use_manual_tile'),
          color: Colors.transparent,
          child: WizardUi.selectionTile(
            title: copy.useManualTime,
            subtitle: manualSubtitle,
            icon: Icons.edit_calendar_outlined,
            selected: _selectedPickupSource == _PickupTimeSource.manual,
            onTap: _selectManualPickupTime,
          ),
        ),
        const SizedBox(height: WizardCompact.fieldGap),
        Material(
          key: const Key('flight_pickup_use_flight_tile'),
          color: Colors.transparent,
          child: WizardUi.selectionTile(
            title: copy.useFlightTime,
            subtitle: flightSubtitle,
            icon: Icons.flight_land_outlined,
            selected: _selectedPickupSource == _PickupTimeSource.flight,
            onTap: _selectFlightPickupTime,
          ),
        ),
        if (_selectedPickupSource != null && selectedPickup != null) ...[
          const SizedBox(height: WizardCompact.fieldGap),
          Text(
            key: const Key('flight_pickup_final_summary'),
            '${copy.finalPickupLabel}: ${_formatPickupSummary(l10n, selectedPickup)}',
            style: const TextStyle(fontWeight: FontWeight.w700, height: 1.45),
          ),
        ],
      ],
    );
  }

  void _syncManualTimeField() {
    // Keep the user's unfinished minute (for example 22:0) and caret intact.
    // The selected time still updates through onChanged; picker changes sync
    // normally once this input no longer owns focus.
    if (_manualTimeFocus.hasFocus) return;
    final selected = widget.controller.selectedPickupDateTime();
    if (selected == null) return;
    final l10n = context.l10n;
    final display = PickupTimeFormat.formatDisplay(
      hour24: selected.hour,
      minute: selected.minute,
      amLabel: l10n.t('pickup_time_am'),
      pmLabel: l10n.t('pickup_time_pm'),
      use24Hour: ['ko', 'ru'].contains(l10n.languageCode),
    );
    if (_manualTimeController.text != display) {
      _manualTimeController.text = display;
    }
  }

  @override
  void dispose() {
    _flightController.removeListener(_onFlightControllerChanged);
    _flightController.dispose();
    _manualTimeController.dispose();
    _manualTimeFocus.dispose();
    super.dispose();
  }

  bool get _showFlightField =>
      widget.state.serviceType == BookingServiceType.airportPickup &&
      widget.onFlightNumberChanged != null;

  String _timeDisplayValue(AppLocalizations l10n, DateTime selected) {
    if (widget.state.pickupTime != null) {
      final parts = widget.state.pickupTime!.split(':');
      if (parts.length == 2) {
        final hour = int.tryParse(parts[0]);
        final minute = int.tryParse(parts[1]);
        if (hour != null && minute != null) {
          return PickupTimeFormat.formatDisplay(
            hour24: hour,
            minute: minute,
            amLabel: l10n.t('pickup_time_am'),
            pmLabel: l10n.t('pickup_time_pm'),
            use24Hour: ['ko', 'ru'].contains(l10n.languageCode),
          );
        }
      }
    }
    return l10n.t('pickup_time_select');
  }

  Future<void> _pickTime(BuildContext context, DateTime selected) async {
    _manualTimeFocus.unfocus();
    final result = await PickupTimePickerSheet.show(
      context,
      initialHour24: selected.hour,
      initialMinute: selected.minute,
    );
    if (result == null) return;
    await widget.controller.setPickupTime(
      hour24: result.hour24,
      minute: result.minute,
    );
  }

  Future<void> _applyManualTime() async {
    final l10n = context.l10n;
    final parsed = PickupTimeFormat.parseManualInput(
      _manualTimeController.text,
      amLabel: l10n.t('pickup_time_am'),
      pmLabel: l10n.t('pickup_time_pm'),
    );
    if (parsed == null) {
      setState(() => _manualTimeErrorKey = 'pickup_time_invalid');
      return;
    }
    final accepted = await widget.controller.setPickupTime(
      hour24: parsed.hour24,
      minute: parsed.minute,
    );
    if (!mounted) return;
    setState(() {
      _manualTimeErrorKey = accepted
          ? null
          : (widget.controller.state.errorMessage ?? 'pickup_time_minimum');
    });
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final selected = widget.controller.pickupDateTimeForPicker();
    final min = widget.controller.earliestSelectablePickupDateTime();
    final showUrgentHint = widget.controller.isUrgentPickupWindowSelected();
    final statePickupErrorKey =
        {
          'pickup_date_past',
          'pickup_time_minimum',
        }.contains(widget.state.errorMessage)
        ? widget.state.errorMessage
        : null;

    final content = Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (!widget.embedded)
          AppUi.sectionHeader(context, title: l10n.t('pickup_datetime')),
        if (showUrgentHint) ...[
          if (widget.embedded) const SizedBox(height: WizardCompact.fieldGap),
          AppUi.surfaceCard(
            backgroundColor: AppTokens.warningLight,
            padding: widget.embedded
                ? const EdgeInsets.all(WizardCompact.cardPadding)
                : const EdgeInsets.all(AppTokens.spaceMd),
            child: Text(
              l10n.t('customer_urgent_pickup_hint'),
              style: const TextStyle(height: 1.45),
            ),
          ),
        ],
        if (widget.embedded) const SizedBox(height: WizardCompact.fieldGap),
        LayoutBuilder(
          builder: (context, constraints) {
            final dateTimeCard = AppUi.surfaceCard(
              padding: widget.embedded
                  ? const EdgeInsets.symmetric(
                      horizontal: WizardCompact.cardPadding,
                      vertical: 2,
                    )
                  : const EdgeInsets.all(AppTokens.spaceMd),
              child: Column(
                children: [
                  Padding(
                    padding: const EdgeInsets.only(top: 10),
                    child: Row(children: [
                      const Icon(Icons.schedule, size: 18, color: AppTokens.primary),
                      const SizedBox(width: 8),
                      Expanded(child: Text(l10n.t('admin_manual_booking_pickup_timezone'),
                        style: const TextStyle(fontWeight: FontWeight.w700, color: AppTokens.primary))),
                    ]),
                  ),
                  _PickerRow(
                    key: const Key('pickup_date_picker'),
                    compact: widget.embedded,
                    icon: Icons.calendar_today_outlined,
                    title: l10n.t('pickup_date'),
                    value:
                        widget.state.pickupDate ?? l10n.t('pickup_date_select'),
                    onTap: () => _pickDate(context, selected, min),
                  ),
                  const Divider(height: 1),
                  _PickerRow(
                    key: const Key('pickup_time_picker'),
                    compact: widget.embedded,
                    icon: Icons.schedule_outlined,
                    title:
                        '${l10n.t('pickup_time')} · ${l10n.t('ux_thailand_time')}',
                    value: _timeDisplayValue(l10n, selected),
                    onTap: () => _pickTime(context, selected),
                  ),
                ],
              ),
            );

            final manualTimeField = TextField(
              key: const Key('pickup_manual_time_field'),
              controller: _manualTimeController,
              focusNode: _manualTimeFocus,
              decoration:
                  WizardCompact.inputDecoration(
                    label: l10n.t('pickup_time_enter_manually'),
                    hint: PickupTimeFormat.formatDisplay(
                      hour24: 9,
                      minute: 30,
                      amLabel: l10n.t('pickup_time_am'),
                      pmLabel: l10n.t('pickup_time_pm'),
                      use24Hour: ['ko', 'ru'].contains(l10n.languageCode),
                    ),
                  ).copyWith(
                    errorText: _manualTimeErrorKey != null
                        ? l10n.t(_manualTimeErrorKey!)
                        : statePickupErrorKey != null
                        ? l10n.t(statePickupErrorKey)
                        : null,
                  ),
              onSubmitted: (_) => _applyManualTime(),
              textInputAction: TextInputAction.done,
              onChanged: (value) {
                final parsed = PickupTimeFormat.parseManualInput(
                  value,
                  amLabel: l10n.t('pickup_time_am'),
                  pmLabel: l10n.t('pickup_time_pm'),
                );
                widget.controller.setPickupTimeInputValid(parsed != null);
                if (parsed != null) {
                  _applyManualTime();
                }
                if (_manualTimeErrorKey != null) {
                  setState(() => _manualTimeErrorKey = null);
                }
              },
            );

            if (!_showFlightField) {
              return Focus(
                focusNode: widget.focusNode,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    dateTimeCard,
                    const SizedBox(height: WizardCompact.fieldGap),
                    ExpansionTile(
                      key: const Key('manual_time_expander'),
                      title: Text(l10n.t('ux_manual_time_toggle')),
                      initiallyExpanded: _manualTimeExpanded,
                      onExpansionChanged: (value) {
                        _manualTimeExpanded = value;
                        widget.controller.updateScheduleInputUi(
                          manualExpanded: value,
                        );
                        if (!value)
                          widget.controller.setPickupTimeInputValid(true);
                      },
                      children: [manualTimeField],
                    ),
                  ],
                ),
              );
            }

            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Padding(
                  padding: const EdgeInsets.only(bottom: 12),
                  child: Text(
                    l10n.t('ux_arrival_question'),
                    style: Theme.of(context).textTheme.titleLarge?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
                for (final flight in [true, false]) ...[
                  RadioListTile<bool>(
                    key: Key(
                      flight
                          ? 'schedule_method_flight'
                          : 'schedule_method_manual',
                    ),
                    tileColor: Colors.white,
                    selected: _flightMethod == flight,
                    selectedTileColor: const Color(0xffe2f6f2),
                    controlAffinity: ListTileControlAffinity.trailing,
                    activeColor: const Color(0xff00756c),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(14),
                    ),
                    value: flight,
                    groupValue: _flightMethod,
                    title: Text(
                      l10n.t(flight ? 'ux_flight_mode' : 'ux_manual_mode'),
                      style: const TextStyle(
                        fontWeight: FontWeight.bold,
                        fontSize: 17,
                      ),
                    ),
                    onChanged: (value) {
                      widget.controller.setPickupTimeInputValid(true);
                      setState(() => _flightMethod = value!);
                      widget.controller.updateScheduleInputUi(byFlight: value);
                    },
                  ),
                  if (flight) ...[
                    Visibility(
                      visible: _flightMethod,
                      maintainState: true,
                      child: StepFlightLookup(
                        state: widget.state,
                        controller: widget.controller,
                        flightLookupApi: widget.flightLookupApi,
                        onFlightConfirmed: widget.onFlightConfirmed,
                        onManualFallback: () {
                          widget.controller.setPickupTimeInputValid(true);
                          setState(() => _flightMethod = false);
                          widget.controller.updateScheduleInputUi(
                            byFlight: false,
                          );
                        },
                      ),
                    ),
                    if (_flightMethod && widget.state.pickupDate != null)
                      Padding(
                        padding: const EdgeInsets.symmetric(vertical: 8),
                        child: Text(
                          '${widget.state.pickupDate} · ${_timeDisplayValue(l10n, selected)} · ${l10n.t('ux_thailand_time')}',
                        ),
                      ),
                  ],
                ],
                if (!_flightMethod) ...[
                  Text(l10n.t('flight_first_manual_help')),
                  const SizedBox(height: AppTokens.spaceSm),
                  dateTimeCard,
                  ExpansionTile(
                    key: const Key('manual_time_expander'),
                    title: Text(l10n.t('ux_manual_time_toggle')),
                    initiallyExpanded: _manualTimeExpanded,
                    onExpansionChanged: (value) {
                      _manualTimeExpanded = value;
                      widget.controller.updateScheduleInputUi(
                        manualExpanded: value,
                      );
                      if (!value)
                        widget.controller.setPickupTimeInputValid(true);
                    },
                    children: [manualTimeField],
                  ),
                ],
                const SizedBox(height: 12),
                AppUi.surfaceCard(
                  backgroundColor: const Color(0xffe3efff),
                  child: Text(
                    l10n.t('ux_overnight'),
                    style: const TextStyle(height: 1.5),
                  ),
                ),
              ],
            );
          },
        ),
        if (!widget.embedded && widget.state.errorMessage != null) ...[
          const SizedBox(height: AppTokens.spaceMd),
          AppUi.errorState(message: l10n.t(widget.state.errorMessage!)),
        ],
      ],
    );

    if (widget.embedded) return content;

    return ListView(padding: AppUi.pagePadding(context), children: [content]);
  }

  Future<void> _pickDate(
    BuildContext context,
    DateTime selected,
    DateTime min,
  ) async {
    _manualTimeFocus.unfocus();
    final date = await showDatePicker(
      context: context,
      initialDate:
          DateTime(
            selected.year,
            selected.month,
            selected.day,
          ).isBefore(DateTime(min.year, min.month, min.day))
          ? DateTime(min.year, min.month, min.day)
          : DateTime(selected.year, selected.month, selected.day),
      firstDate: DateTime(min.year, min.month, min.day),
      lastDate: DateTime(min.year + 2),
    );
    if (date == null) return;
    await widget.controller.setPickupDate(date);
  }
}

class _FlightPickupConflictCopy {
  _FlightPickupConflictCopy(this.languageCode);
  final String languageCode;
  AppLocalizations get _l10n => AppLocalizations(languageCode);
  String warning(int minutes) => _l10n
      .t('flight_pickup_conflict_warning')
      .replaceAll('{minutes}', '$minutes');
  String get useManualTime => _l10n.t('flight_pickup_keep_manual');
  String get useFlightTime => _l10n.t('flight_pickup_use_arrival');
  String get finalPickupLabel => _l10n.t('flight_pickup_final_time');
}

class _PickerRow extends StatelessWidget {
  const _PickerRow({
    super.key,
    required this.icon,
    required this.title,
    required this.value,
    required this.onTap,
    this.compact = false,
  });

  final IconData icon;
  final String title;
  final String value;
  final VoidCallback onTap;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final verticalPadding = compact ? 10.0 : 14.0;
    return Semantics(
      button: true,
      label: title,
      child: InkWell(
        onTap: onTap,
        borderRadius: AppTokens.borderRadiusMd,
        child: ConstrainedBox(
          constraints: const BoxConstraints(
            minHeight: WizardCompact.minTouchHeight,
          ),
          child: Padding(
            padding: EdgeInsets.symmetric(
              vertical: verticalPadding,
              horizontal: 4,
            ),
            child: Row(
              children: [
                Container(
                  padding: EdgeInsets.all(compact ? 8 : 10),
                  decoration: BoxDecoration(
                    color: AppTokens.primary.withValues(alpha: 0.1),
                    borderRadius: AppTokens.borderRadiusSm,
                  ),
                  child: Icon(
                    icon,
                    color: AppTokens.primary,
                    size: compact ? 20 : 22,
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Text(
                        title,
                        style: TextStyle(
                          color: AppTokens.textSecondary,
                          fontSize: compact ? 12 : 13,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        value,
                        style: TextStyle(
                          fontWeight: FontWeight.w700,
                          fontSize: compact ? 15 : 16,
                        ),
                      ),
                    ],
                  ),
                ),
                const Icon(
                  Icons.chevron_right,
                  color: AppTokens.textMuted,
                  size: 20,
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
