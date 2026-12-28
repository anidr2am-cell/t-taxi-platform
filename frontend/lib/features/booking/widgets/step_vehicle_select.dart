import 'special_period_note.dart';
import 'pattaya_distance_note.dart';
import 'package:flutter/material.dart';
import '../../../l10n/app_localizations.dart';
import '../../../theme/app_tokens.dart';
import '../../../widgets/app_ui.dart';
import '../controllers/booking_wizard_controller.dart';
import '../models/booking_wizard_state.dart';
import '../models/pricing_result.dart';
import '../utils/pricing_display.dart';
import 'wizard_compact.dart';
import 'wizard_status_views.dart';
import 'wizard_ui.dart';
import 'fare_inquiry_card.dart';
import '../utils/customer_booking_format.dart';

/// Keep the current choice visible before the passenger and luggage inputs.
class SelectedVehicleOverview extends StatelessWidget {
  const SelectedVehicleOverview({
    super.key,
    required this.state,
    required this.controller,
  });

  final BookingWizardState state;
  final BookingWizardController controller;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final vehicle =
        state.selectedVehicle ?? state.recommendation?.recommendedVehicle;
    if (vehicle == null) return const SizedBox.shrink();
    final price = controller.isLoading
        ? l10n.t('ux_calculating')
        : state.pricing != null
        ? CustomerBookingFormat.money(
            state.pricing!.totalAmount,
            state.pricing!.currency,
          )
        : l10n.t(
            state.errorMessage == 'pricing_inquiry_required'
                ? 'fare_inquiry_title'
                : 'ux_fare_pending',
          );
    return KeyedSubtree(
      key: const Key('selected_vehicle_overview'),
      child: AppUi.surfaceCard(
        backgroundColor: AppTokens.primaryLight,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              '${l10n.t(state.selectedVehicle == null ? 'recommended' : 'vehicle')}: ${CustomerBookingFormat.vehicle(l10n, vehicle)}',
              style: const TextStyle(fontWeight: FontWeight.w700),
            ),
            Text(price, key: const Key('selected_vehicle_overview_price'), style: const TextStyle(color: AppTokens.primary, fontWeight: FontWeight.w800, fontSize: 23)),
            Text(
              '${l10n.t('passengers')}: ${state.adults + state.children + state.infants} · '
              '${l10n.t('small_carriers')}: ${state.luggage20} · '
              '${l10n.t('large_carriers')}: ${state.luggage24} · '
              '${l10n.t('golf_bags')}: ${state.golfBags}',
              style: Theme.of(context).textTheme.bodySmall,
            ),
          ],
        ),
      ),
    );
  }
}

class StepVehicleSelect extends StatelessWidget {
  final BookingWizardState state;
  final BookingWizardController controller;
  final bool embedded;
  final Widget? options;

  const StepVehicleSelect({
    super.key,
    required this.state,
    required this.controller,
    this.embedded = false,
    this.options,
  });

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final recommendation = state.recommendation;

    if (!controller.canLoadRecommendation()) {
      return const SizedBox.shrink();
    }

    if (controller.isLoading && recommendation == null) {
      return WizardLoadingView(message: l10n.t('loading_recommendation'));
    }

    if (state.errorMessage != null &&
        recommendation == null &&
        !controller.isLoading) {
      return WizardErrorView(
        message: state.errorMessage!,
        onRetry: controller.loadRecommendation,
      );
    }

    if (recommendation == null) {
      if (controller.isLoading) {
        return WizardLoadingView(message: l10n.t('loading_recommendation'));
      }
      return const SizedBox.shrink();
    }

    final content = Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (!embedded && !recommendation.multipleVehicles)
          AppUi.sectionHeader(
            context,
            title: l10n.t('select_vehicle'),
            subtitle:
                '${l10n.t('recommended')}: ${l10n.t('cx_vehicle_${recommendation.recommendedVehicle}')}',
          ),
        if (embedded && !recommendation.multipleVehicles)
          Padding(
            padding: const EdgeInsets.only(bottom: WizardCompact.fieldGap),
            child: Text(
              '${l10n.t('recommended')}: ${l10n.t('cx_vehicle_${recommendation.recommendedVehicle}')}',
              style: WizardCompact.hintTextStyle,
            ),
          ),
        AppUi.surfaceCard(
          backgroundColor: AppTokens.infoLight,
          padding: const EdgeInsets.all(WizardCompact.cardPadding),
          child: Text(
            l10n.t('customer_vehicle_guidance'),
            style: const TextStyle(
              color: AppTokens.textSecondary,
              height: 1.45,
            ),
          ),
        ),
        const SizedBox(height: WizardCompact.fieldGap),
        ...BookingWizardController.customerVehicleTierOrder.map((vehicle) {
          final enabled = controller.isVehicleEnabled(vehicle);
          final selected = state.selectedVehicle == vehicle;
          final price = controller.vehiclePrices[vehicle];
          final error = controller.vehiclePriceErrors[vehicle];
          final rules = recommendation.capacityRules.where(
            (r) => r['vehicleCode'] == vehicle,
          );
          return Padding(
            padding: const EdgeInsets.only(bottom: AppTokens.spaceSm),
            child: Material(
              color: enabled
                  ? (selected ? AppTokens.primaryLight : AppTokens.surface)
                  : AppTokens.surfaceMuted,
              shape: RoundedRectangleBorder(
                borderRadius: AppTokens.borderRadiusMd,
                side: BorderSide(
                  color: selected ? AppTokens.primary : AppTokens.border,
                ),
              ),
              child: InkWell(
                excludeFromSemantics: true,
                borderRadius: AppTokens.borderRadiusMd,
                onTap: enabled ? () => controller.selectVehicle(vehicle) : null,
                child: Padding(
                  padding: const EdgeInsets.all(AppTokens.spaceMd),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          CustomerVehicleArtwork(vehicle: vehicle),
                          const SizedBox(width: AppTokens.spaceSm),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  l10n.t('cx_vehicle_$vehicle'),
                                  style: const TextStyle(
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                                if (recommendation.recommendedVehicle ==
                                    vehicle)
                                  Container(
                                    padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
                                    decoration: BoxDecoration(color: const Color(0xffd8f6ea), borderRadius: BorderRadius.circular(16)),
                                    child: Text(l10n.t('recommended'), style: const TextStyle(color: Color(0xff006451), fontWeight: FontWeight.w700)),
                                  ),
                                Text(
                                  price != null
                                      ? CustomerBookingFormat.money(
                                          price.totalAmount,
                                          price.currency,
                                        )
                                      : error == 'pricing_inquiry_required'
                                      ? l10n.t('pricing_inquiry_required')
                                      : controller.isLoading
                                      ? l10n.t('calculating_price')
                                      : l10n.t('cx_vehicle_error'),
                                  style: TextStyle(fontWeight: FontWeight.w800, fontSize: price == null ? 16 : 20, color: enabled ? AppTokens.primary : AppTokens.textSecondary),
                                ),
                              ],
                            ),
                          ),
                          if (selected)
                            const Icon(
                              Icons.check_circle,
                              color: AppTokens.primary,
                            ),
                        ],
                      ),
                      for (final r in rules)
                        Padding(
                          padding: const EdgeInsets.only(
                            top: AppTokens.spaceSm,
                          ),
                          child: Text(
                            l10n
                                .t(
                                  (r['constraints'] as Map?)?['maxCases'] !=
                                          null
                                      ? 'cx_capacity_cases'
                                      : 'cx_capacity',
                                )
                                .replaceAll(
                                  '{c}',
                                  '${(r['constraints'] as Map?)?['maxCases']}',
                                )
                                .replaceAll('{p}', '${r['passengers']}')
                                .replaceAll('{s}', '${r['luggage20']}')
                                .replaceAll('{l}', '${r['luggage24']}')
                                .replaceAll('{g}', '${r['golfBags']}'),
                          ),
                        ),
                      for (final r in rules) ...[
                        if ((r['constraints'] as Map?)?['noLargeAtGolf'] !=
                            null)
                          Text(
                            l10n
                                .t('cx_capacity_no_large')
                                .replaceAll(
                                  '{g}',
                                  '${r['constraints']['noLargeAtGolf']}',
                                ),
                          ),
                        if ((r['constraints'] as Map?)?['maxCasesAndGolf'] !=
                            null)
                          Text(
                            l10n
                                .t('cx_capacity_combined')
                                .replaceAll(
                                  '{n}',
                                  '${r['constraints']['maxCasesAndGolf']}',
                                ),
                          ),
                      ],
                      if (enabled)
                        Text(
                          l10n.t(
                            recommendation.recommendedVehicle == vehicle
                                ? 'ux_recommendation_reason'
                                : 'ux_vehicle_fits',
                          ),
                        ),
                      OutlinedButton.icon(
                        onPressed: enabled
                            ? () => controller.selectVehicle(vehicle)
                            : null,
                        icon: Icon(
                          selected
                              ? Icons.check_circle
                              : Icons.radio_button_unchecked,
                        ),
                        label: Text(
                          '${l10n.t('select_vehicle')} · ${l10n.t('cx_vehicle_$vehicle')}',
                        ),
                      ),
                      if (!enabled)
                        Text(
                          l10n.t('customer_vehicle_not_suitable'),
                          style: const TextStyle(
                            color: AppTokens.textSecondary,
                          ),
                        ),
                    ],
                  ),
                ),
              ),
            ),
          );
        }),
        Text(
          l10n.t('cx_capacity_note'),
          style: const TextStyle(color: AppTokens.textSecondary),
        ),
        if (options != null) options!,
        if (state.selectedVehicle == null)
          WizardUi.infoHint(l10n.t('wizard_pricing_after_vehicle'))
        else if (controller.isLoading && state.pricing == null)
          Padding(
            padding: const EdgeInsets.only(top: WizardCompact.fieldGap),
            child: WizardLoadingView(message: l10n.t('calculating_price')),
          )
        else if (state.errorMessage != null && state.pricing == null)
          Padding(
            padding: const EdgeInsets.only(top: WizardCompact.fieldGap),
            child: state.errorMessage == 'pricing_inquiry_required'
                ? (embedded
                      ? const SizedBox.shrink()
                      : FareInquiryCard(trip: state))
                : WizardErrorView(
                    message: state.errorMessage!,
                    onRetry: controller.loadPricing,
                  ),
          )
        else if (state.pricing != null) ...[
          const SizedBox(height: WizardCompact.fieldGap),
          if (!embedded)
            AppUi.sectionHeader(context, title: l10n.t('pricing_summary')),
          _PricingBreakdown(
            pricing: state.pricing!,
            l10n: l10n,
            compact: embedded,
          ),
          const SizedBox(height: WizardCompact.fieldGap),
          AppUi.surfaceCard(
            backgroundColor: AppTokens.accentLight,
            padding: const EdgeInsets.all(WizardCompact.cardPadding),
            child: Text(
              l10n.t('customer_price_conditions'),
              style: const TextStyle(
                color: AppTokens.textSecondary,
                height: 1.45,
              ),
            ),
          ),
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

class _PricingBreakdown extends StatelessWidget {
  final PricingResult pricing;
  final AppLocalizations l10n;
  final bool compact;

  const _PricingBreakdown({
    required this.pricing,
    required this.l10n,
    this.compact = false,
  });

  @override
  Widget build(BuildContext context) {
    return AppUi.surfaceCard(
      backgroundColor: AppTokens.primaryLight,
      padding: compact
          ? const EdgeInsets.all(WizardCompact.cardPadding)
          : const EdgeInsets.all(AppTokens.spaceMd),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          AppUi.summaryRow(
            label: l10n.t('base_price'),
            value: CustomerBookingFormat.money(
              pricing.basePrice,
              pricing.currency,
            ),
          ),
          for (final item in pricing.additionalCharges)
            AppUi.summaryRow(
              label: PricingDisplay.chargeItemLabel(l10n, item),
              value: CustomerBookingFormat.money(item.amount, pricing.currency),
            ),
          PattayaDistanceNote(pricing: pricing, l10n: l10n),
              SpecialPeriodNote(pricing: pricing),
          Divider(height: compact ? 16 : 24),
          AppUi.summaryRow(
            label: l10n.t('total'),
            value: CustomerBookingFormat.money(
              pricing.totalAmount,
              pricing.currency,
            ),
            emphasize: true,
          ),
        ],
      ),
    );
  }
}

/// Replace the asset path with a licensed JPG/PNG/WebP to switch to photography.
class CustomerVehicleArtwork extends StatelessWidget {
  const CustomerVehicleArtwork({super.key, required this.vehicle});
  final String vehicle;
  static const assets = {
    'SEDAN': 'assets/images/vehicle_sedan.png',
    'SUV': 'assets/images/vehicle_suv.png',
    'VAN': 'assets/images/vehicle_van.png',
  };
  @override
  Widget build(BuildContext context) {
    final asset = assets[vehicle]!;
    return Image.asset(
      asset,
      width: AppTokens.spaceXl * 3,
      height: AppTokens.spaceXl * 2,
      fit: BoxFit.contain,
    );
  }
}
