import 'special_period_note.dart';
import 'pattaya_distance_note.dart';
import 'package:flutter/material.dart';
import '../../../l10n/app_localizations.dart';
import '../../../theme/app_tokens.dart';
import '../../../widgets/app_ui.dart';
import '../../account/services/coupon_api_service.dart';
import '../utils/customer_booking_format.dart';
import '../utils/location_display.dart';
import '../models/booking_wizard_state.dart';
import '../models/booking_wizard_steps.dart';
import '../models/service_type_option.dart';
import '../utils/pricing_display.dart';
import '../utils/booking_contact_preference.dart';

class StepConfirmation extends StatelessWidget {
  final BookingWizardState state;
  final bool embedded;
  final ValueChanged<int>? onEditStep;
  final List<CustomerCouponItem> availableCoupons;
  final bool loadingCoupons;
  final ValueChanged<int?>? onCouponSelected;
  final int mileageBalance;
  final int mileageAmountToUse;
  final ValueChanged<int>? onMileageAmountChanged;
  final num? estimatedTotal;
  final num? couponDiscount;
  final num? mileageDiscount;
  final ValueChanged<String>? onPaymentMethodChanged;
  final ValueChanged<String>? onPaymentCurrencyChanged;

  const StepConfirmation({
    super.key,
    required this.state,
    this.embedded = false,
    this.onEditStep,
    this.availableCoupons = const [],
    this.loadingCoupons = false,
    this.onCouponSelected,
    this.mileageBalance = 0,
    this.mileageAmountToUse = 0,
    this.onMileageAmountChanged,
    this.estimatedTotal,
    this.couponDiscount,
    this.mileageDiscount,
    this.onPaymentMethodChanged,
    this.onPaymentCurrencyChanged,
  });

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final pricing = state.pricing;
    final displayTotal = estimatedTotal ?? pricing?.totalAmount;
    final total = displayTotal == null
        ? '-'
        : CustomerBookingFormat.money(displayTotal, pricing?.currency ?? 'THB');

    final content = Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        AppUi.sectionHeader(
          context,
          title: l10n.t('customer_confirmation_title'),
          subtitle: l10n.t('customer_confirmation_subtitle'),
        ),
        _section(
          context,
          title: l10n.t('customer_confirmation_trip'),
          editStep: BookingWizardSteps.route,
          children: [
            if (state.serviceType == BookingServiceType.golfTransfer &&
                state.golf != null) ...[
              AppUi.summaryRow(
                label: l10n.t('golf_trip_type'),
                value: l10n.t('golf_trip_${state.golf!['tripType']}'),
              ),
              if (state.golf!['tripType'] == 'ROUND_TRIP')
                AppUi.summaryRow(
                  label: l10n.t('golf_holes'),
                  value: '${state.golf!['holes']}',
                ),
            ],
            AppUi.summaryRow(
              label: l10n.t('service_type'),
              value: l10n.t(state.serviceType?.labelKey ?? ''),
            ),
            bookingLocationOptionSummaryRow(
              label: l10n.t('origin'),
              location: state.origin,
            ),
            bookingLocationOptionSummaryRow(
              label: l10n.t('destination'),
              location: state.destination,
            ),
          ],
        ),
        const SizedBox(height: 12),
        _section(
          context,
          title: l10n.t('pickup_datetime'),
          editStep: BookingWizardSteps.schedule,
          children: [
            AppUi.summaryRow(
              label: l10n.t('pickup_datetime'),
              value: CustomerBookingFormat.pickupDate(
                l10n,
                state.pickupDate,
                state.pickupTime,
              ),
            ),
            if (state.serviceType == BookingServiceType.airportPickup &&
                state.flightNumber.trim().isNotEmpty)
              AppUi.summaryRow(
                label: l10n.t('flight_number'),
                value: state.flightNumber.trim().toUpperCase(),
              ),
          ],
        ),
        const SizedBox(height: 12),
        _section(
          context,
          title: l10n.t('customer_confirmation_passengers'),
          editStep: BookingWizardSteps.vehicle,
          children: [
            AppUi.summaryRow(label: l10n.t('adults'), value: '${state.adults}'),
            AppUi.summaryRow(
              label: l10n.t('children'),
              value: '${state.children}',
            ),
            AppUi.summaryRow(
              label: l10n.t('infants'),
              value: '${state.infants}',
            ),
            AppUi.summaryRow(
              label: l10n.t('small_carriers'),
              value: '${state.luggage20}',
            ),
            AppUi.summaryRow(
              label: l10n.t('large_carriers'),
              value: '${state.luggage24}',
            ),
            AppUi.summaryRow(
              label: l10n.t('golf_bags'),
              value: '${state.golfBags}',
            ),
            AppUi.summaryRow(
              label: l10n.t('special_luggage'),
              value: '${state.specialLuggageCount}',
            ),
            if (state.freeBkkSign) Text(l10n.t('free_bkk_sign')),
            if (state.paidNameSign)
              AppUi.summaryRow(
                label: l10n.t('name_sign'),
                value: l10n.t('yes'),
              ),
            if (state.paidNameSign &&
                (state.nameSignText?.trim().isNotEmpty ?? false))
              AppUi.summaryRow(
                label: l10n.t('name_sign_text_label'),
                value: state.nameSignText!.trim(),
              ),
            if (state.preferFemaleDriver)
              AppUi.summaryRow(
                label: l10n.t('booking_prefer_female_driver'),
                value: l10n.t('yes'),
              ),
            AppUi.summaryRow(
              label: l10n.t('vehicle'),
              value: CustomerBookingFormat.vehicle(l10n, state.selectedVehicle),
            ),
          ],
        ),
        const SizedBox(height: 12),
        _section(
          context,
          title: l10n.t('customer_confirmation_vehicle_payment'),
          editStep: BookingWizardSteps.vehicle,
          backgroundColor: AppTokens.primaryLight,
          children: [
            if (pricing != null) ...[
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
                  value: CustomerBookingFormat.money(
                    item.amount,
                    pricing.currency,
                  ),
                ),
              PattayaDistanceNote(pricing:pricing,l10n:l10n),
              SpecialPeriodNote(pricing: pricing),
              if (couponDiscount != null && couponDiscount! > 0)
                AppUi.summaryRow(
                  label: l10n.t('booking_coupon_discount_label'),
                  value:
                      '-${CustomerBookingFormat.money(couponDiscount!, pricing.currency)}',
                ),
              if (mileageDiscount != null && mileageDiscount! > 0)
                AppUi.summaryRow(
                  label: l10n.t('booking_mileage_discount_label'),
                  value:
                      '-${CustomerBookingFormat.money(mileageDiscount!, pricing.currency)}',
                ),
            ],
            if (availableCoupons.isNotEmpty || loadingCoupons) ...[
              const Divider(height: 24),
              Text(
                l10n.t('booking_coupon_section_title'),
                style: Theme.of(
                  context,
                ).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 8),
              if (loadingCoupons)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 8),
                  child: LinearProgressIndicator(minHeight: 2),
                )
              else
                DropdownButtonFormField<int?>(
                  value: state.selectedCouponId,
                  decoration: InputDecoration(
                    labelText: l10n.t('booking_coupon_section_title'),
                  ),
                  items: [
                    DropdownMenuItem<int?>(
                      value: null,
                      child: Text(l10n.t('booking_coupon_none')),
                    ),
                    ...availableCoupons.map(
                      (coupon) => DropdownMenuItem<int?>(
                        value: coupon.id,
                        child: Text(
                          '${coupon.title} (-${coupon.discountAmount} ${l10n.t('thb')})',
                        ),
                      ),
                    ),
                  ],
                  onChanged: onCouponSelected,
                ),
            ],
            if (mileageBalance > 0) ...[
              const Divider(height: 24),
              Text(
                l10n.t('booking_mileage_section_title'),
                style: Theme.of(
                  context,
                ).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 4),
              Text(
                l10n
                    .t('booking_mileage_available')
                    .replaceAll('{balance}', '$mileageBalance'),
                style: Theme.of(context).textTheme.bodySmall,
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  Expanded(
                    child: TextFormField(
                      key: ValueKey('mileage-input-$mileageAmountToUse'),
                      initialValue: '$mileageAmountToUse',
                      keyboardType: TextInputType.number,
                      decoration: InputDecoration(
                        labelText: l10n.t('booking_mileage_section_title'),
                      ),
                      onChanged: (value) {
                        final parsed = int.tryParse(value) ?? 0;
                        onMileageAmountChanged?.call(parsed);
                      },
                    ),
                  ),
                  const SizedBox(width: 8),
                  TextButton(
                    onPressed: () =>
                        onMileageAmountChanged?.call(mileageBalance),
                    child: Text(l10n.t('booking_mileage_use_all')),
                  ),
                ],
              ),
            ],
            const Divider(height: 24),
            AppUi.summaryRow(
              label: l10n.t('total'),
              value: total,
              emphasize: true,
            ),
            const SizedBox(height: 8),
            Text(
              l10n.t('customer_payment_method'),
              style: Theme.of(
                context,
              ).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: 8),
            _paymentChoice(
              context,
              value: 'PAY_DRIVER',
              icon: Icons.payments_outlined,
              title: l10n.t('customer_payment_cash'),
              description: l10n.t('payment_pay_driver_description'),
            ),
            _paymentChoice(
              context,
              value: 'BANK_TRANSFER',
              icon: Icons.account_balance_outlined,
              title: l10n.t('customer_payment_bank_transfer'),
              description: l10n.t('payment_bank_transfer_description'),
            ),
            if (state.paymentMethod == 'BANK_TRANSFER') ...[
              Padding(
                padding: const EdgeInsets.only(left: 12, right: 12, bottom: 8),
                child: SegmentedButton<String>(
                  segments: [
                    ButtonSegment(
                      value: 'KRW',
                      label: Text(l10n.t('cx_currency_KRW')),
                    ),
                    ButtonSegment(
                      value: 'THB',
                      label: Text(l10n.t('cx_currency_THB')),
                    ),
                  ],
                  selected: {state.paymentCurrency ?? 'KRW'},
                  onSelectionChanged: (values) =>
                      onPaymentCurrencyChanged?.call(values.first),
                ),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(12, 0, 12, 10),
                child: Text(
                  l10n.t('payment_depositor_name_notice'),
                  style: const TextStyle(
                    color: AppTokens.warning,
                    height: 1.4,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ],
            _paymentChoice(
              context,
              value: 'CARD',
              icon: Icons.credit_card_outlined,
              title: l10n.t('customer_payment_card'),
              description: l10n.t('payment_card_description'),
            ),
          ],
        ),
        const SizedBox(height: 12),
        _section(
          context,
          title: l10n.t('customer_confirmation_customer'),
          editStep: BookingWizardSteps.customer,
          children: [
            AppUi.summaryRow(label: l10n.t('name'), value: state.customerName),
            AppUi.summaryRow(
              label: l10n.t('booking_contact_method_summary'),
              value: BookingContactPreference.summaryValue(
                type: state.messengerType,
                channelLabel: l10n.t(
                  BookingContactPreference.labelKey(state.messengerType),
                ),
                messengerId: state.messengerId,
                dialCode: state.customerCountryCode,
                localNumber: state.customerPhone,
                idLabel: l10n.t(
                  BookingContactPreference.normalize(state.messengerType) ==
                          'LINE'
                      ? 'booking_contact_line_id'
                      : 'booking_contact_kakao_id',
                ),
              ),
            ),
            if (BookingContactPreference.allowsEmergencyPhone(
                  BookingContactPreference.normalize(state.messengerType),
                ) &&
                state.customerPhone.trim().isNotEmpty)
              AppUi.summaryRow(
                label: l10n.t('booking_contact_emergency_summary'),
                value: BookingContactPreference.formatInternationalPhone(
                  BookingContactPreference.normalizeBookingPhone(
                    state.customerCountryCode,
                    state.customerPhone,
                  ),
                ),
              ),
            if (state.customerEmail.trim().isNotEmpty)
              AppUi.summaryRow(
                label: l10n.t('email'),
                value: state.customerEmail.trim(),
              ),
            if (state.additionalRequests.trim().isNotEmpty)
              AppUi.summaryRow(
                label: l10n.t('additional_requests'),
                value: state.additionalRequests.trim(),
              ),
          ],
        ),
        const SizedBox(height: 12),
        AppUi.surfaceCard(
          backgroundColor: AppTokens.accentLight,
          child: Text(
            l10n.t('customer_price_conditions'),
            style: const TextStyle(
              color: AppTokens.textSecondary,
              height: 1.45,
            ),
          ),
        ),
      ],
    );

    if (embedded) return content;

    return SingleChildScrollView(
      padding: AppUi.pagePadding(context),
      child: content,
    );
  }

  Widget _paymentChoice(
    BuildContext context, {
    required String value,
    required IconData icon,
    required String title,
    required String description,
  }) {
    final selected = state.paymentMethod == value;
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: InkWell(
        borderRadius: BorderRadius.circular(14),
        onTap: () => onPaymentMethodChanged?.call(value),
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 160),
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: selected ? AppTokens.accentLight : Colors.white,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(
              color: selected ? AppTokens.primary : AppTokens.border,
              width: selected ? 2 : 1,
            ),
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(
                icon,
                color: selected ? AppTokens.primary : AppTokens.textSecondary,
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      description,
                      style: const TextStyle(
                        color: AppTokens.textSecondary,
                        height: 1.35,
                      ),
                    ),
                  ],
                ),
              ),
              Radio<String>(
                value: value,
                groupValue: state.paymentMethod,
                onChanged: (next) {
                  if (next != null) onPaymentMethodChanged?.call(next);
                },
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _section(
    BuildContext context, {
    required String title,
    required int editStep,
    required List<Widget> children,
    Color? backgroundColor,
  }) {
    final l10n = context.l10n;
    return AppUi.surfaceCard(
      backgroundColor: backgroundColor,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  title,
                  style: Theme.of(
                    context,
                  ).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700),
                ),
              ),
              if (onEditStep != null)
                TextButton.icon(
                  onPressed: () => onEditStep!(editStep),
                  icon: const Icon(Icons.edit_outlined, size: 18),
                  label: Text(l10n.t('customer_confirmation_edit')),
                ),
            ],
          ),
          const SizedBox(height: 8),
          ...children,
        ],
      ),
    );
  }
}
