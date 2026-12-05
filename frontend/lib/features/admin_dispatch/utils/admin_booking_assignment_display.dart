import '../../../l10n/app_localizations.dart';

bool adminBookingTripEnded(Map<String, dynamic> data) =>
    ['COMPLETED', 'SETTLEMENT_PENDING'].contains(data['status']);

/// Display only. Action eligibility must keep using activeAssignment.
Map<String, dynamic>? adminBookingDisplayAssignment(Map<String, dynamic> data) {
  final active = data['activeAssignment'];
  if (active is Map && active.isNotEmpty && active['isActive'] != false)
    return Map<String, dynamic>.from(active);
  final completed = data['completedAssignment'];
  if (adminBookingTripEnded(data) &&
      completed is Map &&
      completed['status'] == 'COMPLETED' &&
      completed['isActive'] == false) {
    return Map<String, dynamic>.from(completed);
  }
  return null;
}

String adminTripDriverText(AppLocalizations l, String key) {
  const texts = {
    'ko': {
      'driver': '운행 기사',
      'missing': '운행 기사 기록 확인 필요',
      'completedAt': '운행 완료 시각',
      'ended': '운행 완료 예약입니다. 운행 기사·차량은 아래 기록에서 확인하세요.',
    },
    'en': {
      'driver': 'Trip driver',
      'missing': 'Trip driver record needs review',
      'completedAt': 'Trip completed at',
      'ended': 'This trip has ended. See the driver and vehicle record below.',
    },
    'th': {
      'driver': 'คนขับที่ให้บริการ',
      'missing': 'โปรดตรวจสอบประวัติคนขับที่ให้บริการ',
      'completedAt': 'เวลาเสร็จสิ้นการเดินทาง',
      'ended': 'การเดินทางสิ้นสุดแล้ว ดูประวัติคนขับและรถด้านล่าง',
    },
    'ja': {
      'driver': '運行を担当したドライバー',
      'missing': '担当ドライバーの記録を確認してください',
      'completedAt': '運行完了日時',
      'ended': '運行は終了しています。担当ドライバーと車両は以下の記録をご確認ください。',
    },
    'zh': {
      'driver': '实际服务司机',
      'missing': '请核对服务司机记录',
      'completedAt': '行程完成时间',
      'ended': '行程已结束，请在下方记录中查看司机与车辆。',
    },
    'zh-TW': {
      'driver': '實際服務司機',
      'missing': '請核對服務司機紀錄',
      'completedAt': '行程完成時間',
      'ended': '行程已結束，請在下方紀錄中查看司機與車輛。',
    },
    'ru': {
      'driver': 'Водитель поездки',
      'missing': 'Требуется проверка записи о водителе',
      'completedAt': 'Время завершения поездки',
      'ended': 'Поездка завершена. Данные водителя и автомобиля указаны ниже.',
    },
  };
  return texts[l.languageCode]?[key] ?? texts['en']![key]!;
}

String adminBookingDriverName(Map<String, dynamic> data, AppLocalizations l) {
  final name =
      adminBookingDisplayAssignment(
        data,
      )?['driverDisplayName']?.toString().trim() ??
      '';
  return name.isNotEmpty
      ? name
      : adminBookingTripEnded(data)
      ? adminTripDriverText(l, 'missing')
      : l.t('admin_dispatch_unassigned');
}
