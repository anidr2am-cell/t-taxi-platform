import 'special_period_note.dart';
import 'pattaya_distance_note.dart';
import 'package:flutter/material.dart';

import '../../../l10n/app_localizations.dart';
import '../../../theme/app_tokens.dart';
import '../../../widgets/app_ui.dart';
import '../utils/pricing_display.dart';
import '../utils/customer_booking_format.dart';
import '../utils/booking_contact_preference.dart';
import '../models/booking_complete_review.dart';
import '../models/country_option.dart';

class BookingCompleteReviewSection extends StatelessWidget {
  const BookingCompleteReviewSection({super.key, required this.review});

  final BookingCompleteReview review;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final pricing = review.pricing;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        AppUi.surfaceCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              AppUi.summaryRow(
                label: l10n.t('pickup_datetime'),
                value: CustomerBookingFormat.pickupDate(
                  l10n,
                  review.pickupDate,
                  review.pickupTime,
                ),
              ),
              if (review.showFlightNumber)
                AppUi.summaryRow(
                  label: l10n.t('flight_number'),
                  value: review.flightNumber.trim(),
                ),
              AppUi.summaryRow(
                label: l10n.t('adults'),
                value: '${review.adults}',
              ),
              if (review.children > 0)
                AppUi.summaryRow(
                  label: l10n.t('children'),
                  value: '${review.children}',
                ),
              if (review.infants > 0)
                AppUi.summaryRow(
                  label: l10n.t('infants'),
                  value: '${review.infants}',
                ),
              if (review.luggage20 > 0)
                AppUi.summaryRow(
                  label: l10n.t('small_carriers'),
                  value: '${review.luggage20}',
                ),
              if (review.luggage24 > 0)
                AppUi.summaryRow(
                  label: l10n.t('large_carriers'),
                  value: '${review.luggage24}',
                ),
              if (review.golfBags > 0)
                AppUi.summaryRow(
                  label: l10n.t('golf_bags'),
                  value: '${review.golfBags}',
                ),
              if (review.specialLuggageCount > 0)
                AppUi.summaryRow(
                  label: l10n.t('special_luggage'),
                  value: '${review.specialLuggageCount}',
                ),
              if (review.nameSign)
                AppUi.summaryRow(
                  label: l10n.t('name_sign'),
                  value: l10n.t('yes'),
                ),
              if (review.selectedVehicle != null)
                AppUi.summaryRow(
                  label: l10n.t('vehicle'),
                  value: CustomerBookingFormat.vehicle(
                    l10n,
                    review.selectedVehicle,
                  ),
                ),
              if (review.customerName.trim().isNotEmpty)
                AppUi.summaryRow(
                  label: l10n.t('name'),
                  value: review.customerName.trim(),
                ),
              if (review.customerEmail.trim().isNotEmpty)
                AppUi.summaryRow(
                  label: l10n.t('email'),
                  value: review.customerEmail.trim(),
                ),
              if (review.showCountryCode)
                AppUi.summaryRow(
                  label: l10n.t('country'),
                  value: CountryCatalog.displayName(
                    review.customerCountryCode,
                    l10n,
                  ),
                ),
              if (review.messengerType.trim().isNotEmpty)
                AppUi.summaryRow(
                  label: l10n.t('booking_contact_method_summary'),
                  value: BookingContactPreference.summaryValue(
                    type: review.messengerType,
                    channelLabel: l10n.t(
                      BookingContactPreference.labelKey(review.messengerType),
                    ),
                    messengerId: review.messengerId,
                    dialCode: review.customerCountryCode,
                    localNumber: review.customerPhone,
                    idLabel:
                        !const ['KAKAO', 'LINE'].contains(
                          BookingContactPreference.normalize(
                            review.messengerType,
                          ),
                        )
                        ? 'ID'
                        : l10n.t(
                            BookingContactPreference.normalize(
                                      review.messengerType,
                                    ) ==
                                    'LINE'
                                ? 'booking_contact_line_id'
                                : 'booking_contact_kakao_id',
                          ),
                  ),
                ),
              if (BookingContactPreference.allowsEmergencyPhone(
                    BookingContactPreference.normalize(review.messengerType),
                  ) &&
                  review.customerPhone.trim().isNotEmpty)
                AppUi.summaryRow(
                  label: l10n.t('booking_contact_emergency_summary'),
                  value: BookingContactPreference.formatInternationalPhone(
                    BookingContactPreference.normalizeBookingPhone(
                      review.customerCountryCode,
                      review.customerPhone,
                    ),
                  ),
                ),
              if (review.showAdditionalRequests)
                AppUi.summaryRow(
                  label: l10n.t('additional_requests'),
                  value: review.additionalRequests.trim(),
                ),
            ],
          ),
        ),
        if (review.showPricingBreakdown && pricing != null) ...[
          const SizedBox(height: AppTokens.spaceMd),
          AppUi.surfaceCard(
            backgroundColor: AppTokens.primaryLight,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  l10n.t('pricing_summary'),
                  style: Theme.of(context).textTheme.titleSmall?.copyWith(
                    color: AppTokens.primaryDark,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: AppTokens.spaceSm),
                AppUi.summaryRow(
                  label: l10n.t('base_price'),
                  value: CustomerBookingFormat.money(
                    pricing.basePrice,
                    pricing.currency,
                  ),
                ),
                PattayaDistanceNote(pricing:pricing,l10n:l10n),
              SpecialPeriodNote(pricing: pricing),
                for (final item in pricing.additionalCharges)
                  AppUi.summaryRow(
                    label: PricingDisplay.chargeItemLabel(l10n, item),
                    value: CustomerBookingFormat.money(
                      item.amount,
                      pricing.currency,
                    ),
                  ),
              ],
            ),
          ),
        ],
      ],
    );
  }
}
