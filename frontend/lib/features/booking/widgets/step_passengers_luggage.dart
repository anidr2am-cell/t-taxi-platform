import 'package:flutter/material.dart';
import '../../../l10n/app_localizations.dart';
import '../../../theme/app_tokens.dart';
import '../../../widgets/app_ui.dart';
import '../controllers/booking_wizard_controller.dart';
import '../models/booking_wizard_state.dart';
import '../models/vehicle_recommendation.dart';
import 'wizard_compact.dart';
import 'name_sign_info_card.dart';
import 'wizard_status_views.dart';
import 'wizard_ui.dart';

class StepPassengersLuggage extends StatelessWidget {
  final BookingWizardState state;
  final BookingWizardController controller;
  final VoidCallback? onRetryRecommendation;
  final bool embedded;
  final bool showPassengerInputs;
  final bool showOptions;
  final bool expandOptions;

  const StepPassengersLuggage({
    super.key,
    required this.state,
    required this.controller,
    this.onRetryRecommendation,
    this.embedded = false,
    this.showPassengerInputs = true,
    this.showOptions = true,
    this.expandOptions = false,
  });

  Widget _counter({
    required String label,
    required int value,
    required ValueChanged<int> onChanged,
    int min = 0,
    required bool compact,
  }) {
    if (compact) {
      return WizardUi.counterRow(
        label: label,
        value: value,
        min: min,
        onChanged: onChanged,
      );
    }
    return AppUi.counterRow(
      label: label,
      value: value,
      min: min,
      onChanged: onChanged,
    );
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final gap = embedded ? WizardCompact.fieldGap : AppTokens.spaceMd;
    final cardPadding = embedded
        ? const EdgeInsets.symmetric(
            horizontal: WizardCompact.cardPadding,
            vertical: 4,
          )
        : const EdgeInsets.all(AppTokens.spaceMd);

    final content = Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (showPassengerInputs) ...[
          if (!embedded)
            AppUi.sectionHeader(context, title: l10n.t('passengers')),
          AppUi.surfaceCard(
            padding: cardPadding,
            child: Column(
              children: [
                _counter(
                  compact: embedded,
                  label: l10n.t('adults'),
                  value: state.adults,
                  min: 1,
                  onChanged: (v) =>
                      controller.updatePassengersAndLuggage(adults: v),
                ),
                _counter(
                  compact: embedded,
                  label: l10n.t('children'),
                  value: state.children,
                  onChanged: (v) =>
                      controller.updatePassengersAndLuggage(children: v),
                ),
                _counter(
                  compact: embedded,
                  label: l10n.t('infants'),
                  value: state.infants,
                  onChanged: (v) =>
                      controller.updatePassengersAndLuggage(infants: v),
                ),
              ],
            ),
          ),
          SizedBox(height: gap),
          if (!embedded) AppUi.sectionHeader(context, title: l10n.t('luggage')),
          if (embedded)
            Text(l10n.t('luggage'), style: WizardCompact.hintTextStyle),
          if (embedded) const SizedBox(height: 4),
          AppUi.surfaceCard(
            padding: cardPadding,
            child: Column(
              children: [
                _counter(
                  compact: embedded,
                  label: l10n.t('small_carriers'),
                  value: state.luggage20,
                  onChanged: (v) =>
                      controller.updatePassengersAndLuggage(luggage20: v),
                ),
                _counter(
                  compact: embedded,
                  label: l10n.t('large_carriers'),
                  value: state.luggage24,
                  onChanged: (v) =>
                      controller.updatePassengersAndLuggage(luggage24: v),
                ),
                _counter(
                  compact: embedded,
                  label: l10n.t('golf_bags'),
                  value: state.golfBags,
                  onChanged: (v) =>
                      controller.updatePassengersAndLuggage(golfBags: v),
                ),
                _counter(
                  compact: embedded,
                  label: l10n.t('special_luggage'),
                  value: state.specialLuggageCount,
                  onChanged: (v) => controller.updatePassengersAndLuggage(
                    specialLuggageCount: v,
                  ),
                ),
              ],
            ),
          ),
          SizedBox(
            height: embedded ? WizardCompact.fieldGap : AppTokens.spaceSm,
          ),
          AppUi.surfaceCard(
            backgroundColor: AppTokens.infoLight,
            padding: cardPadding,
            child: Text(
              l10n.t('customer_luggage_guidance'),
              style: const TextStyle(
                color: AppTokens.textSecondary,
                height: 1.45,
              ),
            ),
          ),
          SizedBox(
            height: embedded ? WizardCompact.fieldGap : AppTokens.spaceSm,
          ),
        ],
        if (showOptions && state.freeBkkSign)
          AppUi.surfaceCard(
            backgroundColor: AppTokens.infoLight,
            padding: cardPadding,
            child: Column(children: [
              Text(l10n.t('free_bkk_sign')),
              const BkkNameSignExample(),
            ]),
          ),
        if (showOptions)
          ExpansionTile(
            initiallyExpanded:
                expandOptions || state.paidNameSign || state.preferFemaleDriver,
            tilePadding: EdgeInsets.zero,
            title: Text(l10n.t('ux_options')),
            children: [
              if (!state.bkkStaffPickup)
                AppUi.surfaceCard(
                  padding: cardPadding,
                  child: SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    dense: embedded,
                    title: Text(
                      l10n.t('name_sign'),
                      style: TextStyle(
                        fontWeight: FontWeight.w600,
                        fontSize: embedded ? 14 : 16,
                      ),
                    ),
                    value: state.nameSign,
                    onChanged: (v) =>
                        controller.updatePassengersAndLuggage(nameSign: v),
                  ),
                ),
              if (state.paidNameSign) ...[
                SizedBox(
                  height: embedded ? WizardCompact.fieldGap : AppTokens.spaceSm,
                ),
                _NameSignTextField(
                  initialValue: state.nameSignText ?? '',
                  embedded: embedded,
                  onChanged: (value) => controller.updatePassengersAndLuggage(
                    nameSignText: value,
                  ),
                ),
              ],
              NameSignInfoCard(visible: state.paidNameSign),
              SizedBox(
                height: embedded ? WizardCompact.fieldGap : AppTokens.spaceSm,
              ),
              AppUi.surfaceCard(
                padding: cardPadding,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    _BookingPreferenceToggle(
                      embedded: embedded,
                      title: l10n.t('booking_prefer_female_driver'),
                      disclaimer: l10n.t('booking_preference_disclaimer'),
                      value: state.preferFemaleDriver,
                      onChanged: (v) => controller.updatePassengersAndLuggage(
                        preferFemaleDriver: v,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        if (!embedded && showPassengerInputs) ...[
          SizedBox(height: gap),
          if (controller.isLoading)
            WizardLoadingView(message: l10n.t('loading_recommendation'))
          else if (state.errorMessage != null)
            WizardErrorView(
              message: state.errorMessage!,
              onRetry: onRetryRecommendation,
            )
          else if (state.recommendation != null)
            _RecommendationCard(recommendation: state.recommendation!),
        ],
      ],
    );

    if (embedded) return content;

    return SingleChildScrollView(
      padding: AppUi.pagePadding(context),
      child: content,
    );
  }
}

class _BookingPreferenceToggle extends StatelessWidget {
  final bool embedded;
  final String title;
  final String disclaimer;
  final bool value;
  final ValueChanged<bool> onChanged;

  const _BookingPreferenceToggle({
    required this.embedded,
    required this.title,
    required this.disclaimer,
    required this.value,
    required this.onChanged,
  });

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          dense: embedded,
          title: Text(
            title,
            style: TextStyle(
              fontWeight: FontWeight.w600,
              fontSize: embedded ? 14 : 16,
            ),
          ),
          value: value,
          onChanged: onChanged,
        ),
        Padding(
          padding: const EdgeInsets.only(left: 2, right: 2, bottom: 4),
          child: Text(
            disclaimer,
            style: TextStyle(
              color: AppTokens.textSecondary,
              fontSize: embedded ? 12 : 13,
              height: 1.4,
            ),
          ),
        ),
      ],
    );
  }
}

class _NameSignTextField extends StatefulWidget {
  final String initialValue;
  final bool embedded;
  final ValueChanged<String> onChanged;

  const _NameSignTextField({
    required this.initialValue,
    required this.embedded,
    required this.onChanged,
  });

  @override
  State<_NameSignTextField> createState() => _NameSignTextFieldState();
}

class _NameSignTextFieldState extends State<_NameSignTextField> {
  late final TextEditingController _controller;

  @override
  void initState() {
    super.initState();
    _controller = TextEditingController(text: widget.initialValue);
  }

  @override
  void didUpdateWidget(covariant _NameSignTextField oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.initialValue != oldWidget.initialValue &&
        widget.initialValue != _controller.text) {
      _controller.text = widget.initialValue;
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final trimmed = _controller.text.trim();
    final showRequiredError = trimmed.isEmpty;
    final showLengthError = trimmed.length > 100;

    return AppUi.surfaceCard(
      padding: widget.embedded
          ? const EdgeInsets.symmetric(
              horizontal: WizardCompact.cardPadding,
              vertical: 8,
            )
          : const EdgeInsets.all(AppTokens.spaceMd),
      child: TextField(
        controller: _controller,
        maxLength: 100,
        textInputAction: TextInputAction.done,
        scrollPadding: WizardCompact.fieldScrollPadding,
        decoration: InputDecoration(
          labelText: l10n.t('name_sign_text_label'),
          hintText: l10n.t('name_sign_text_hint'),
          errorText: showRequiredError || showLengthError
              ? l10n.t('wizard_required_name_sign_text')
              : null,
          counterText: '',
        ),
        onChanged: (value) {
          setState(() {});
          widget.onChanged(value);
        },
      ),
    );
  }
}

class _RecommendationCard extends StatelessWidget {
  final VehicleRecommendation recommendation;

  const _RecommendationCard({required this.recommendation});

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;

    if (recommendation.multipleVehicles) {
      return AppUi.surfaceCard(
        backgroundColor: AppTokens.warningLight,
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Icon(
              Icons.directions_car_filled_outlined,
              color: AppTokens.warning,
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    l10n.t('multiple_vehicles_required'),
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                  if (recommendation.message.isNotEmpty) ...[
                    const SizedBox(height: 8),
                    Text(
                      l10n.t('customer_vehicle_guidance'),
                      style: const TextStyle(
                        color: AppTokens.textSecondary,
                        height: 1.4,
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ],
        ),
      );
    }

    return AppUi.surfaceCard(
      backgroundColor: AppTokens.accentLight,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: AppTokens.accent.withValues(alpha: 0.15),
              borderRadius: AppTokens.borderRadiusSm,
            ),
            child: const Icon(
              Icons.recommend_outlined,
              color: AppTokens.accent,
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  l10n.t('recommended'),
                  style: const TextStyle(
                    color: AppTokens.textSecondary,
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  recommendation.recommendedVehicle == null
                      ? '-'
                      : l10n.t(
                          'cx_vehicle_${recommendation.recommendedVehicle}',
                        ),
                  style: const TextStyle(
                    fontWeight: FontWeight.w700,
                    fontSize: 17,
                    color: AppTokens.textPrimary,
                  ),
                ),
                if (recommendation.message.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Text(
                    l10n.t('customer_vehicle_guidance'),
                    style: const TextStyle(
                      color: AppTokens.textSecondary,
                      height: 1.4,
                    ),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}
