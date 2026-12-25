import '../../driver_location/utils/driver_search.dart';
import '../../driver/utils/driver_backend_datetime.dart';
import 'package:flutter/material.dart';
import '../../../l10n/app_localizations.dart';
import '../../../theme/app_tokens.dart';
import '../../../widgets/app_ui.dart';
import '../utils/admin_booking_assignment_display.dart';

class AdminBookingDriverSection extends StatelessWidget {
  const AdminBookingDriverSection({
    super.key,
    required this.detail,
    required this.l10n,
  });
  final Map<String, dynamic> detail;
  final AppLocalizations l10n;
  @override
  Widget build(BuildContext context) {
    final assignment = adminBookingDisplayAssignment(detail);
    final historical = assignment?['isActive'] == false;
    final ended = adminBookingTripEnded(detail);
    final vehicle = assignment?['vehicle'] is Map
        ? Map<String, dynamic>.from(assignment!['vehicle'] as Map)
        : null;
    String text(dynamic s) => s?.toString().trim() ?? '';
    String value(dynamic s) => text(s).isEmpty ? '-' : text(s);
    return AppUi.adminDetailSection(
      context: context,
      title: l10n.t('admin_detail_driver_vehicle'),
      backgroundColor: assignment == null ? AppTokens.warningLight : null,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            ended
                ? adminTripDriverText(l10n, 'driver')
                : l10n.t('admin_dispatch_assigned_driver'),
            style: const TextStyle(fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: AppTokens.spaceSm),
          if (assignment == null)
            AppUi.summaryRow(
              label: l10n.t('admin_dispatch_assignment'),
              value: ended
                  ? adminTripDriverText(l10n, 'missing')
                  : l10n.t('admin_dispatch_unassigned'),
            )
          else ...[
            AppUi.summaryRow(
              label: l10n.t('name'),
              value: text(assignment['driverDisplayName']).isEmpty
                  ? adminTripDriverText(l10n, 'missing')
                  : text(assignment['driverDisplayName']),
            ),
            if(assignment['driverId']!=null)Text([driverCode(assignment['driverId']),if((detail['adminAlias']??'')!='')detail['adminAlias']].join(' · ')),
            if (!historical && assignment['driverStatus'] != null)
              AppUi.summaryRow(
                label: l10n.t('status'),
                value: value(assignment['driverStatus']),
              ),
            if (vehicle != null) ...[
              AppUi.summaryRow(
                label: l10n.t('airport_meeting_vehicle_type'),
                value: value(
                  text(vehicle['typeName']).isNotEmpty
                      ? vehicle['typeName']
                      : vehicle['typeCode'],
                ),
              ),
              if (text(vehicle['modelName']).isNotEmpty)
                AppUi.summaryRow(
                  label: l10n.t('driver_application_vehicle_model'),
                  value: text(vehicle['modelName']),
                ),
              AppUi.summaryRow(
                label: l10n.t('airport_meeting_vehicle_plate'),
                value: value(vehicle['plateNumber']),
              ),
            ],
            if (assignment['assignedAt'] != null)
              AppUi.summaryRow(
                label: l10n.t('admin_ui_assigned_at'),
                value: historical
                    ? formatBackendServiceDateTimeBangkok(
                            value(assignment['assignedAt']),
                          ) ??
                          '-'
                    : value(assignment['assignedAt']),
              ),
            if (historical && assignment['completedAt'] != null)
              AppUi.summaryRow(
                label: adminTripDriverText(l10n, 'completedAt'),
                value:
                    formatBackendServiceDateTimeBangkok(
                      value(assignment['completedAt']),
                    ) ??
                    '-',
              ),
            AppUi.summaryRow(
              label: l10n.t('admin_dispatch_assignment'),
              value: historical
                  ? l10n.t('booking_trip_completed')
                  : value(assignment['status']),
            ),
          ],
        ],
      ),
    );
  }
}
