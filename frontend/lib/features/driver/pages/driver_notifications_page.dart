import 'package:flutter/material.dart';

import '../../../l10n/app_localizations.dart';
import '../../../utils/user_facing_error.dart';
import '../../../theme/app_tokens.dart';
import '../../../widgets/app_ui.dart';
import '../driver_auth.dart';
import '../driver_ux.dart';
import '../pages/driver_booking_detail_page.dart';
import '../../driver_settlement/pages/driver_settlement_list_page.dart';
import '../../driver_settlement/services/driver_settlement_api_service.dart';
import '../../notification/services/notification_device_registration_service.dart';
import '../services/driver_api_service.dart';

class DriverNotificationsPage extends StatefulWidget {
  const DriverNotificationsPage({
    super.key,
    this.api,
    this.deviceRegistrationService,
    this.detailPageBuilder,
    this.showAppBar = true,
  });

  final DriverApiService? api;
  final NotificationDeviceRegistrationService? deviceRegistrationService;
  final Widget Function(String bookingNumber)? detailPageBuilder;
  final bool showAppBar;

  @override
  State<DriverNotificationsPage> createState() =>
      _DriverNotificationsPageState();
}

class _DriverNotificationsPageState extends State<DriverNotificationsPage> {
  late final DriverApiService _api = widget.api ?? DriverApiService();
  late final NotificationDeviceRegistrationService _deviceRegistration =
      widget.deviceRegistrationService ??
      NotificationDeviceRegistrationService();
  bool _loading = true;
  bool _markingAll = false;
  bool _enablingNotifications = false;
  String? _error;
  String? _pushStatus;
  List<dynamic> _items = [];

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
      final data = await _api.listNotifications();
      setState(() {
        _items = DriverUx.sortNotifications(
          data['items'] as List<dynamic>? ?? [],
        );
        _loading = false;
      });
    } catch (err) {
      if (driverIsAuthError(err) && mounted) {
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) driverHandleApiError(context, err);
        });
      }
      setState(() {
        _error = userFacingError(
          err,
          fallback: context.l10n.t('driver_load_failed'),
        );
        _loading = false;
      });
    }
  }

  Future<void> _markAll() async {
    if (_markingAll) return;
    setState(() => _markingAll = true);
    try {
      await _api.markAllNotificationsRead();
      await _load();
    } catch (err) {
      setState(
        () => _error = userFacingError(
          err,
          fallback: context.l10n.t('driver_action_failed'),
        ),
      );
    } finally {
      setState(() => _markingAll = false);
    }
  }

  Future<void> _markRead(int id) async {
    try {
      await _api.markNotificationRead(id);
      await _load();
    } catch (err) {
      setState(
        () => _error = userFacingError(
          err,
          fallback: context.l10n.t('ui_action_failed'),
        ),
      );
    }
  }

  Future<void> _enableNotifications() async {
    if (_enablingNotifications) return;
    setState(() {
      _enablingNotifications = true;
      _pushStatus = null;
    });
    final result = await _deviceRegistration.enableAuthenticated(
      accessTokenLoader: _api.getSavedToken,
    );
    setState(() {
      _pushStatus = _messageForPushResult(result);
      _enablingNotifications = false;
    });
  }

  String _messageForPushResult(NotificationDeviceRegistrationResult result) {
    switch (result.status) {
      case NotificationDeviceRegistrationStatus.registered:
        return context.l10n.t('driver_notification_enabled');
      case NotificationDeviceRegistrationStatus.permissionDenied:
        return context.l10n.t('driver_notification_denied');
      case NotificationDeviceRegistrationStatus.unsupported:
        return context.l10n.t('driver_notification_unsupported');
      case NotificationDeviceRegistrationStatus.configMissing:
        return context.l10n.t('driver_notification_unconfigured');
      case NotificationDeviceRegistrationStatus.failed:
        return context.l10n.t('driver_notification_failed');
    }
  }

  void _openTarget(Map<String, dynamic> item) {
    final payload = Map<String, dynamic>.from(item['payload'] as Map? ?? {});
    final bookingNumber = payload['bookingNumber'] as String?;
    final type = item['notificationType'] as String? ?? '';

    if (bookingNumber != null && bookingNumber.isNotEmpty) {
      if (type.contains('COMMISSION') ||
          type.contains('RECEIPT') ||
          type.contains('SETTLEMENT')) {
        Navigator.push(
          context,
          MaterialPageRoute(
            builder: (_) => DriverSettlementDetailPage(
              bookingNumber: bookingNumber,
              api: DriverSettlementApiService(),
            ),
          ),
        );
      } else {
        Navigator.push(
          context,
          MaterialPageRoute(builder: (_) => _buildDetailPage(bookingNumber)),
        );
      }
      return;
    }
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(context.l10n.t('driver_notification_no_target'))),
    );
  }

  String _typeBadgeLabel(Map<String, dynamic> item, AppLocalizations l10n) {
    if (item['notificationType'] == 'CUSTOMER_BOOKING_UPDATED')
      return (Localizations.localeOf(context).languageCode == 'ko'
          ? '예약 변경'
          : 'ลูกค้าแก้ไขการจอง');
    if (item['notificationType'] == 'CUSTOMER_GATE_ARRIVED')
      return (Localizations.localeOf(context).languageCode == 'ko'
          ? '고객 도착'
          : 'ลูกค้ามาถึงแล้ว');
    final payload = Map<String, dynamic>.from(item['payload'] as Map? ?? {});
    final type = item['notificationType'] as String? ?? '';
    final category = item['category'] as String? ?? '';
    final action = item['action'] as String? ?? '';
    final deepLink = item['deepLink'] as String? ?? '';
    final candidates = [
      type,
      category,
      action,
      deepLink,
      payload['type'] as String? ?? '',
      payload['category'] as String? ?? '',
      payload['action'] as String? ?? '',
      payload['deepLink'] as String? ?? '',
    ].map((value) => value.toUpperCase()).join(' ');

    if (candidates.contains('COMMISSION') ||
        candidates.contains('RECEIPT') ||
        candidates.contains('SETTLEMENT')) {
      return l10n.t('notification_type_settlement');
    }
    if (candidates.contains('PICKUP')) {
      return l10n.t('notification_type_pickup');
    }
    final bookingNumber = payload['bookingNumber'] as String?;
    if (bookingNumber != null && bookingNumber.isNotEmpty) {
      return l10n.t('notification_type_booking');
    }
    return l10n.t('notification_type_system');
  }

  Widget _buildDetailPage(String bookingNumber) {
    return widget.detailPageBuilder?.call(bookingNumber) ??
        DriverBookingDetailPage(
          bookingNumber: bookingNumber,
          api: _api,
          showStatusControl: true,
        );
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return Scaffold(
      appBar: widget.showAppBar
          ? AppBar(
              title: Text(l10n.t('driver_nav_notifications')),
              actions: [
                IconButton(onPressed: _load, icon: const Icon(Icons.refresh)),
                IconButton(
                  onPressed: _enablingNotifications
                      ? null
                      : _enableNotifications,
                  icon: const Icon(Icons.notifications_active_outlined),
                  tooltip: l10n.t('driver_notification_enable'),
                ),
                IconButton(
                  onPressed: _markingAll ? null : _markAll,
                  icon: const Icon(Icons.done_all),
                  tooltip: l10n.t('driver_mark_all_read'),
                ),
              ],
            )
          : null,
      body: _loading
          ? AppUi.loadingState()
          : _error != null
          ? AppUi.errorState(
              message: _error!,
              onRetry: _load,
              retryLabel: l10n.t('driver_retry'),
            )
          : Column(
              children: [
                if (_pushStatus != null)
                  Padding(
                    padding: const EdgeInsets.fromLTRB(
                      AppTokens.spaceMd,
                      AppTokens.spaceSm,
                      AppTokens.spaceMd,
                      0,
                    ),
                    child: AppUi.surfaceCard(
                      backgroundColor: AppTokens.infoLight,
                      padding: const EdgeInsets.all(AppTokens.spaceSm),
                      child: Row(
                        children: [
                          const Icon(
                            Icons.info_outline,
                            color: AppTokens.info,
                            size: 18,
                          ),
                          const SizedBox(width: AppTokens.spaceSm),
                          Expanded(child: Text(_pushStatus!)),
                        ],
                      ),
                    ),
                  ),
                Expanded(
                  child: _items.isEmpty
                      ? AppUi.emptyState(
                          title: l10n.t('driver_notifications_empty'),
                          icon: Icons.notifications_none_outlined,
                        )
                      : RefreshIndicator(
                          onRefresh: _load,
                          child: ListView.separated(
                            padding: AppUi.pagePadding(context),
                            itemCount: _items.length,
                            separatorBuilder: (context, index) =>
                                const SizedBox(height: AppTokens.spaceSm),
                            itemBuilder: (context, index) {
                              final item = Map<String, dynamic>.from(
                                _items[index] as Map,
                              );
                              final message = _driverMessage(context, item);
                              final read = item['read'] == true;
                              final payload = Map<String, dynamic>.from(
                                item['payload'] as Map? ?? {},
                              );
                              final bookingNumber =
                                  payload['bookingNumber'] as String?;
                              final createdAt =
                                  item['createdAt'] as String? ?? '';
                              return _NotificationCard(
                                title:
                                    message?.$1 ??
                                    item['title'] as String? ??
                                    l10n.t('driver_notification_default'),
                                body:
                                    message?.$2 ??
                                    item['body'] as String? ??
                                    '',
                                typeLabel: _typeBadgeLabel(item, l10n),
                                bookingNumber: bookingNumber,
                                createdAt: createdAt,
                                read: read,
                                markReadLabel: l10n.t(
                                  'driver_notification_mark_read',
                                ),
                                newBadgeLabel: l10n.t(
                                  'driver_notification_new',
                                ),
                                onMarkRead: read
                                    ? null
                                    : () => _markRead(
                                        item['notificationId'] as int,
                                      ),
                                onTap: () {
                                  if (!read) {
                                    _markRead(item['notificationId'] as int);
                                  }
                                  _openTarget(item);
                                },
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

class _NotificationCard extends StatelessWidget {
  const _NotificationCard({
    required this.title,
    required this.body,
    required this.typeLabel,
    required this.read,
    required this.onTap,
    required this.markReadLabel,
    required this.newBadgeLabel,
    this.bookingNumber,
    this.createdAt = '',
    this.onMarkRead,
  });

  final String title;
  final String body;
  final String typeLabel;
  final bool read;
  final VoidCallback onTap;
  final String markReadLabel;
  final String newBadgeLabel;
  final String? bookingNumber;
  final String createdAt;
  final VoidCallback? onMarkRead;

  @override
  Widget build(BuildContext context) {
    return AppUi.surfaceCard(
      onTap: onTap,
      backgroundColor: read ? AppTokens.surface : AppTokens.primaryLight,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: read
                  ? AppTokens.surfaceMuted
                  : AppTokens.primary.withValues(alpha: 0.12),
              borderRadius: AppTokens.borderRadiusSm,
            ),
            child: Icon(
              Icons.notifications_outlined,
              color: read ? AppTokens.textMuted : AppTokens.primary,
              size: 20,
            ),
          ),
          const SizedBox(width: AppTokens.spaceSm),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        title,
                        style: TextStyle(
                          fontWeight: read ? FontWeight.w600 : FontWeight.w800,
                          color: read
                              ? AppTokens.textPrimary
                              : AppTokens.primaryDark,
                        ),
                      ),
                    ),
                    if (!read)
                      AppUi.statusBadge(
                        newBadgeLabel,
                        tone: AppStatusTone.info,
                      ),
                  ],
                ),
                const SizedBox(height: 6),
                Wrap(
                  spacing: AppTokens.spaceXs,
                  runSpacing: AppTokens.spaceXs,
                  children: [
                    AppUi.statusBadge(typeLabel, tone: AppStatusTone.neutral),
                    if (bookingNumber != null && bookingNumber!.isNotEmpty)
                      Text(
                        bookingNumber!,
                        style: const TextStyle(
                          color: AppTokens.textMuted,
                          fontSize: 12,
                        ),
                      ),
                    if (createdAt.isNotEmpty)
                      Text(
                        createdAt,
                        style: const TextStyle(
                          color: AppTokens.textMuted,
                          fontSize: 12,
                        ),
                      ),
                  ],
                ),
                if (body.isNotEmpty) ...[
                  const SizedBox(height: 4),
                  Text(
                    body,
                    style: const TextStyle(
                      color: AppTokens.textSecondary,
                      fontSize: 13,
                    ),
                    maxLines: 3,
                    overflow: TextOverflow.ellipsis,
                  ),
                ],
              ],
            ),
          ),
          if (onMarkRead != null)
            IconButton(
              icon: const Icon(Icons.check_circle_outline),
              onPressed: onMarkRead,
              tooltip: markReadLabel,
            ),
        ],
      ),
    );
  }
}

(String, String)? _driverMessage(
  BuildContext context,
  Map<String, dynamic> item,
) {
  final ko = Localizations.localeOf(context).languageCode == 'ko';
  final type = item['notificationType'];
  if(type=='CUSTOMER_GATE_ARRIVED' && item['payload'] is Map && item['payload']['gate']=='3'){
    return ko?('고객 3번 게이트 도착','피켓 미팅 장소입니다. 관리자와 픽업을 조율하세요.'):('ลูกค้าถึงประตู 3 แล้ว','ลูกค้าอยู่ที่จุดนัดพบป้ายชื่อ โปรดประสานงานกับผู้ดูแล');
  }
  if (!ko &&
      (type == 'CUSTOMER_GATE_ARRIVED' || type == 'CUSTOMER_BOOKING_UPDATED') &&
      RegExp('[ก-๛]').hasMatch(item['body']?.toString() ?? ''))
    return null;
  return switch (type) {
    'DRIVER_CALL_AVAILABLE' =>
      ko
          ? ('신규콜 도착', '운행 정보를 확인하고 수락하세요.')
          : ('มีงานใหม่', 'เปิดดูรายละเอียดก่อนรับงาน'),
    'DRIVER_URGENT_CALL_NEW' =>
      ko
          ? ('긴급콜 도착', '가장 빠른 도착 시간을 알려주세요.')
          : ('มีงานด่วน', 'โปรดแจ้งเวลาที่ไปถึงได้เร็วที่สุด'),
    'DRIVER_ASSIGNED' =>
      ko
          ? ('배차 완료', '픽업 시간과 장소를 확인하세요.')
          : ('ได้รับงานแล้ว', 'เปิดดูเวลาและจุดรับผู้โดยสาร'),
    'DRIVER_REASSIGNED' =>
      ko
          ? ('기사 재배정', '내 운행 목록을 확인하세요.')
          : ('มีการเปลี่ยนคนขับ', 'โปรดตรวจสอบงานของฉัน'),
    'ADMIN_RELEASED' =>
      ko
          ? ('배정 취소', '자세한 내용은 고객센터에 문의하세요.')
          : ('ผู้ดูแลยกเลิกการมอบหมายงาน', 'สอบถามรายละเอียดได้ที่ศูนย์บริการ'),
    'BOOKING_CANCELLED' =>
      ko
          ? ('예약 취소', '운행 목록을 확인하세요.')
          : ('ยกเลิกการจองแล้ว', 'โปรดตรวจสอบรายการงาน'),
    'BOOKING_NO_SHOW' =>
      ko
          ? ('고객 노쇼 처리', '운행 상세를 확인하세요.')
          : ('บันทึกว่าลูกค้าไม่มาตามนัดแล้ว', 'ตรวจสอบรายละเอียดงาน'),
    'COMMISSION_REQUIRED' || 'COMMISSION_PAYMENT_REQUIRED' =>
      ko
          ? ('수수료 납부 안내', '송금할 금액을 확인하세요.')
          : ('กรุณาชำระค่าคอมมิชชัน', 'ตรวจสอบยอดที่ต้องโอน'),
    'SETTLEMENT_REJECTED' =>
      ko
          ? ('정산 반려', '정산 상세에서 사유를 확인하세요.')
          : (
              'ไม่อนุมัติการชำระเงิน',
              'โปรดตรวจสอบเหตุผลในรายละเอียดการชำระเงิน',
            ),
    'SETTLEMENT_APPROVED' =>
      ko
          ? ('정산 승인', '정산 상세를 확인하세요.')
          : ('อนุมัติการชำระเงินแล้ว', 'ตรวจสอบรายละเอียดการชำระเงิน'),
    'FLIGHT_DELAYED' =>
      ko
          ? ('항공편 지연', '픽업 시간을 확인하세요.')
          : ('เที่ยวบินล่าช้า', 'โปรดตรวจสอบเวลารับลูกค้า'),
    'FLIGHT_CANCELLED' =>
      ko
          ? ('항공편 취소', '관리자에게 문의하세요.')
          : ('เที่ยวบินถูกยกเลิก', 'โปรดติดต่อผู้ดูแล'),
    'FLIGHT_LANDED' =>
      ko
          ? ('항공편 도착', '미팅 장소를 확인하세요.')
          : ('เที่ยวบินลงจอดแล้ว', 'โปรดตรวจสอบจุดนัดพบ'),
    'CUSTOMER_GATE_ARRIVED' =>
      ko
          ? (
              '고객 7번 게이트 도착',
              '고객이 수완나품 공항 입국장 7번 게이트 밖에서 기다리고 있습니다. 관리자와 픽업 장소를 확인하세요.',
            )
          : (
              'ลูกค้าถึงประตู 7 แล้ว',
              'ลูกค้ารออยู่ด้านนอกประตู 7 ชั้นผู้โดยสารขาเข้า สนามบินสุวรรณภูมิ โปรดประสานจุดรับกับผู้ดูแล',
            ),
    'CUSTOMER_BOOKING_UPDATED' =>
      ko
          ? ('예약 변경 안내', '운행 변경 전 관리자에게 변경 내용을 확인하세요.')
          : (
              'ลูกค้าอัปเดตข้อมูลการจอง',
              'โปรดตรวจสอบรายละเอียดกับผู้ดูแลก่อนเปลี่ยนแผนการเดินทาง',
            ),
    _ => null,
  };
}
