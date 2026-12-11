import '../../../l10n/app_localizations.dart';
import '../models/pricing_result.dart';

class PricingDisplay {
  PricingDisplay._();

  static String chargeItemLabel(AppLocalizations l10n, ChargeLineItem item) {
    if (item.chargeType == 'SEASON_SURCHARGE') {
      final dates = RegExp(r'\d{4}-\d{2}-\d{2}').allMatches(item.description).map((m)=>m.group(0)!).toList();
      return '${l10n.t('special_period_label')}${dates.length == 2 ? ' (${dates[0]} ~ ${dates[1]})' : ''}';
    }
    if (item.chargeType == 'NAME_SIGN') {
      return l10n.t('pricing_name_sign_with_picket');
    }
    if (item.chargeType == 'VEHICLE_BASE') {
      return l10n.t('base_price');
    }
    if (item.chargeType == 'DISTANCE_SURCHARGE') {
      return l10n.t('pricing_distance_surcharge');
    }
    return item.description;
  }
}
