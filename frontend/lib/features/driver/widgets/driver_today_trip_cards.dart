import 'package:flutter/material.dart';
import '../ride_ui.dart';

import '../../../l10n/app_localizations.dart';
import '../../../theme/app_tokens.dart';
import '../../../widgets/app_ui.dart';
import '../driver_today_trip_formatters.dart';
import '../driver_trip_contact.dart';
import '../driver_ux.dart';
import '../models/driver_booking.dart';

class _DriverTodayRouteEndpoint extends StatelessWidget {
  const _DriverTodayRouteEndpoint({
    required this.prefix,
    required this.location,
    required this.fallbackAddress,
    this.compact = false,
  });

  final String prefix;
  final DriverBookingLocation? location;
  final String fallbackAddress;
  final bool compact;

  static const _highlightColor = Color(0xFF006A60);

  @override
  Widget build(BuildContext context) {
    final resolved =
        location ??
        (fallbackAddress.trim().isNotEmpty
            ? DriverBookingLocation(address: fallbackAddress)
            : null);
    final nameTh = resolved?.nameTh?.trim();
    final name = resolved?.name?.trim();
    final displayName = (nameTh != null && nameTh.isNotEmpty)
        ? nameTh
        : (name != null && name.isNotEmpty
              ? name
              : (resolved != null
                    ? DriverTripContact.displayLabelFor(resolved)
                    : null));
    final hasStructuredName =
        (nameTh != null && nameTh.isNotEmpty) ||
        (name != null && name.isNotEmpty);
    final address =
        resolved?.secondaryAddress ??
        (hasStructuredName ? null : fallbackAddress.trim());
    final showAddress =
        address != null && address.isNotEmpty && address != displayName;
    final labelStyle = TextStyle(
      fontSize: compact ? 14 : 15,
      color: AppTokens.textSecondary,
      height: 1.35,
    );
    final nameStyle = TextStyle(
      fontSize: compact ? 14 : 15,
      fontWeight: FontWeight.w700,
      color: _highlightColor,
      height: 1.35,
    );

    if (displayName == null || displayName.isEmpty) {
      return Text(
        '$prefix - ${fallbackAddress.trim().isEmpty ? (Localizations.localeOf(context).languageCode == 'ko' ? '위치 정보 없음' : 'ไม่มีข้อมูลสถานที่') : fallbackAddress.trim()}',
        maxLines: 2,
        overflow: TextOverflow.ellipsis,
        style: labelStyle,
      );
    }

    if (!hasStructuredName) {
      return Text(
        '$prefix - $displayName',
        maxLines: 2,
        overflow: TextOverflow.ellipsis,
        style: nameStyle,
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text.rich(
          TextSpan(
            children: [
              TextSpan(text: '$prefix - ', style: labelStyle),
              TextSpan(text: displayName, style: nameStyle),
            ],
          ),
          maxLines: 2,
          overflow: TextOverflow.ellipsis,
        ),
        if (showAddress) ...[
          const SizedBox(height: 2),
          Text(
            address,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              fontSize: compact ? 13 : 14,
              height: 1.35,
              color: compact ? AppTokens.textSecondary : null,
            ),
          ),
        ],
      ],
    );
  }
}

class DriverTodayCurrentTripCard extends StatelessWidget {
  const DriverTodayCurrentTripCard({
    super.key,
    required this.booking,
    required this.onOpenPrimary,
    this.settlement,
  });

  final DriverBooking booking;
  final VoidCallback onOpenPrimary;
  final Map<String, dynamic>? settlement;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final guidanceKey = DriverUx.statusGuidanceKey(booking.status);
    final navigateLocation = DriverUx.navigateTargetLocation(booking);
    final canNavigate = DriverTripContact.hasNavigableLocation(
      navigateLocation,
    );
    final luggage = booking.luggage;
    int count(String key) => (luggage?[key] as num?)?.toInt() ?? 0;
    final pickup = booking.pickupLocation, drop = booking.destinationLocation;
    String place(DriverBookingLocation? location, String address) {
      final thai = location?.nameTh?.trim();
      if (thai != null && thai.isNotEmpty) return thai;
      return formatDriverRoutePlaceLabel(location, fallbackAddress: address);
    }

    final status = switch (booking.status) {
      'ON_ROUTE' =>
        (Localizations.localeOf(context).languageCode == 'ko'
            ? '픽업 이동 중'
            : 'กำลังไปรับลูกค้า'),
      'DRIVER_ARRIVED' =>
        (Localizations.localeOf(context).languageCode == 'ko'
            ? '픽업 장소 도착'
            : 'ถึงจุดรับแล้ว'),
      'PICKED_UP' =>
        (Localizations.localeOf(context).languageCode == 'ko'
            ? '목적지 이동 중'
            : 'กำลังเดินทางไปจุดส่ง'),
      'DRIVER_ASSIGNED' =>
        (Localizations.localeOf(context).languageCode == 'ko'
            ? '배정 완료'
            : 'ได้รับมอบหมายแล้ว'),
      _ => l10n.t(DriverUx.statusLabelKey(booking.status)),
    };
    return AppUi.surfaceCard(
      backgroundColor: Colors.white,
      padding: const EdgeInsets.all(AppTokens.spaceMd),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          RidePanel(
            service: status,
            time:
                '${booking.pickupDate}  ${booking.pickupTime.split(':').take(2).join(':')}',
            origin: place(pickup, booking.origin),
            destination: place(drop, booking.destination),
            vehicle: booking.vehicleTypeName,
            people: (Localizations.localeOf(context).languageCode == 'ko'
                ? '${booking.passengerCount}명'
                : '${booking.passengerCount} คน'),
            bags: luggage == null
                ? (Localizations.localeOf(context).languageCode == 'ko'
                      ? '미입력'
                      : 'ไม่ระบุ')
                : (Localizations.localeOf(context).languageCode == 'ko'
                      ? '${count('carriers20Inch') + count('carriers24InchPlus')}개'
                      : '${count('carriers20Inch') + count('carriers24InchPlus')} ใบ'),
            extra: [
              if (count('golfBags') > 0)
                (Localizations.localeOf(context).languageCode == 'ko'
                    ? '골프백 ${count('golfBags')}'
                    : 'ถุงกอล์ฟ ${count('golfBags')}'),
              if (booking.customerDisplayName != null)
                booking.customerDisplayName!,
              if (booking.nameSignRequested)
                l10n.t('driver_name_sign_required'),
            ].join(' · '),
            map: RoutePreview.coords(
              pickup?.latitude ?? booking.originLatitude,
              pickup?.longitude ?? booking.originLongitude,
              drop?.latitude ?? booking.destinationLatitude,
              drop?.longitude ?? booking.destinationLongitude,
            ),
            collection:
                booking.customerPaymentMethod == 'PAY_DRIVER_AT_DESTINATION' &&
                    booking.customerPaymentAmount != null
                ? baht(
                    booking.customerPaymentAmount,
                    booking.customerPaymentCurrency ?? booking.currency,
                  )
                : null,
          ),
          if (guidanceKey != null) ...[
            pad,
            Text(l10n.t(guidanceKey), style: const TextStyle(fontSize: 15)),
          ],
          if (booking.flightNumber != null) ...[
            const SizedBox(height: AppTokens.spaceSm),
            Text(
              '${l10n.t('driver_detail_flight_number')}: ${booking.flightNumber}',
              style: const TextStyle(
                color: AppTokens.textSecondary,
                fontSize: 13,
              ),
            ),
          ],
          const SizedBox(height: AppTokens.spaceSm),
          Text(
            booking.bookingNumber,
            style: const TextStyle(color: AppTokens.textMuted, fontSize: 12),
          ),
          const SizedBox(height: AppTokens.spaceMd),
          SizedBox(
            width: double.infinity,
            child: _QuickActionButton(
              icon: Icons.navigation_outlined,
              label: l10n.t('driver_quick_navigate'),
              enabled: canNavigate,
              onPressed: canNavigate
                  ? () =>
                        DriverTripContact.openMapsForLocation(navigateLocation)
                  : null,
            ),
          ),
          const SizedBox(height: AppTokens.spaceMd),
          SizedBox(
            height: 52,
            width: double.infinity,
            child: FilledButton(
              onPressed: onOpenPrimary,
              child: Text(
                l10n.t(
                  DriverUx.todayPrimaryCtaKey(booking, settlement: settlement),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class DriverTodayTripListTile extends StatelessWidget {
  const DriverTodayTripListTile({
    super.key,
    required this.booking,
    required this.onTap,
  });

  final DriverBooking booking;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return AppUi.surfaceCard(
      onTap: onTap,
      padding: const EdgeInsets.all(AppTokens.spaceMd),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Text(
                booking.pickupTime,
                style: Theme.of(
                  context,
                ).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
              ),
              const Spacer(),
              AppUi.statusBadge(
                l10n.t(DriverUx.statusLabelKey(booking.status)),
                tone: AppUi.toneForBookingStatus(booking.status),
              ),
            ],
          ),
          const SizedBox(height: 6),
          _RouteLine(
            origin: _DriverTodayRouteEndpoint(
              prefix: (Localizations.localeOf(context).languageCode == 'ko'
                  ? '출발지'
                  : 'จุดรับ'),
              location: booking.pickupLocation,
              fallbackAddress: booking.origin,
              compact: true,
            ),
            destination: _DriverTodayRouteEndpoint(
              prefix: (Localizations.localeOf(context).languageCode == 'ko'
                  ? '도착지'
                  : 'จุดส่ง'),
              location: booking.destinationLocation,
              fallbackAddress: booking.destination,
              compact: true,
            ),
            compact: true,
          ),
          if (booking.customerDisplayName != null) ...[
            const SizedBox(height: 6),
            Text(
              booking.customerDisplayName!,
              style: const TextStyle(color: AppTokens.textSecondary),
            ),
          ],
        ],
      ),
    );
  }
}

class _RouteLine extends StatelessWidget {
  const _RouteLine({
    required this.origin,
    required this.destination,
    this.compact = false,
  });

  final Widget origin;
  final Widget destination;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        origin,
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 2),
          child: Row(
            children: [
              const Icon(
                Icons.arrow_downward,
                size: 14,
                color: AppTokens.textMuted,
              ),
              const SizedBox(width: 4),
              Text(
                '→',
                style: TextStyle(
                  color: AppTokens.textMuted,
                  fontSize: compact ? 13 : 14,
                ),
              ),
            ],
          ),
        ),
        destination,
      ],
    );
  }
}

class _QuickActionButton extends StatelessWidget {
  const _QuickActionButton({
    required this.icon,
    required this.label,
    required this.enabled,
    this.onPressed,
  });

  final IconData icon;
  final String label;
  final bool enabled;
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      enabled: enabled,
      label: label,
      child: OutlinedButton(
        onPressed: enabled ? onPressed : null,
        style: OutlinedButton.styleFrom(
          padding: const EdgeInsets.symmetric(
            vertical: AppTokens.spaceSm,
            horizontal: 4,
          ),
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 20),
            const SizedBox(height: 4),
            Text(
              label,
              textAlign: TextAlign.center,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(fontSize: 11, height: 1.2),
            ),
          ],
        ),
      ),
    );
  }
}
