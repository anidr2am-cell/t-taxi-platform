import '../../../l10n/app_localizations.dart';
import '../../driver/utils/driver_backend_datetime.dart';

String picketStaffLabel(AppLocalizations l, String key) {
  const labels = {
    'ko': ['피켓 직원 전달용', '관리자가 피켓 직원에게 직접 전달합니다. 기사 배정 후 복사할 수 있습니다.', '기사 배정 후 복사 가능', '재배정 사유를 입력해야 확인할 수 있습니다.', '현재 배정 기사'],
    'th': ['ข้อมูลสำหรับเจ้าหน้าที่ถือป้าย', 'ผู้ดูแลส่งข้อมูลให้เจ้าหน้าที่โดยตรง คัดลอกได้เมื่อมอบหมายคนขับแล้ว', 'กรุณามอบหมายคนขับก่อนคัดลอก', 'กรุณาระบุเหตุผลในการเปลี่ยนคนขับก่อนยืนยัน', 'คนขับที่มอบหมายอยู่'],
    'en': ['Picket staff briefing', 'The administrator instructs picket staff directly. Copy after assigning a driver.', 'Assign a driver before copying', 'Enter a reassignment reason to confirm.', 'Currently assigned driver'],
    'ja': ['ネームボード担当者への案内', '管理者が担当者へ直接連絡します。運転手の割当後にコピーできます。', '運転手の割当後にコピーできます', '再割当の理由を入力して確認してください。', '現在の担当運転手'],
    'zh': ['接机牌工作人员通知', '由管理员直接通知工作人员，分配司机后可复制。', '请先分配司机再复制', '请输入重新分配原因后确认。', '当前司机'],
    'zh-TW': ['接機牌工作人員通知', '由管理員直接通知工作人員，指派司機後可複製。', '請先指派司機再複製', '請輸入重新指派原因後確認。', '目前司機'],
    'ru': ['Информация сотруднику с табличкой', 'Администратор передаёт указания сотруднику. Копирование доступно после назначения водителя.', 'Сначала назначьте водителя', 'Укажите причину смены водителя для подтверждения.', 'Текущий водитель'],
  };
  final index = ['title', 'notice', 'unassigned', 'reason', 'current'].indexOf(key);
  return (labels[l.languageCode] ?? labels['en']!)[index];
}

bool bkkStaffPickup(Map<String,dynamic> d) =>
 d['serviceType'] is Map && d['serviceType']['code']=='AIRPORT_PICKUP' &&
 d['flight'] is Map && d['flight']['airportIata']=='BKK';

/// Admin-only allowlist: customer contact, financials and access links stay out.
String buildAdminPicketStaffMessage(Map<String, dynamic> detail, {String language = 'th'}) {
  Map<String, dynamic> map(dynamic v) => v is Map ? Map<String, dynamic>.from(v) : {};
  String text(dynamic v) => v is String ? v.trim().replaceAll(RegExp(r'[\r\n]+'), ' ') : '';
  final options = map(detail['options']), assignment = map(detail['activeAssignment']);
  if ((options['nameSign'] != true && !bkkStaffPickup(detail)) || assignment.isEmpty || assignment['isActive'] == false) return '';
  final thai = language == 'th';
  final missing = thai ? 'ยังไม่ระบุ — โปรดตรวจสอบกับผู้ดูแล' : '미등록 — 관리자 확인 필요';
  String value(dynamic v) => text(v).isEmpty ? missing : text(v);
  final vehicle = map(assignment['vehicle']);
  final pickup = formatBackendServiceDateTimeBangkok(text(detail['scheduledPickupAt']));
  final flight = map(detail['flight']);
  final arrival = formatBackendServiceDateTimeBangkok(text(flight['scheduledArrivalAt']));
  final type = text(vehicle['typeCode']);
  const thTypes = {'SEDAN': 'ซีดาน', 'SUV': 'เอสยูวี', 'VIP_SUV': 'เอสยูวี VIP', 'VAN': 'รถตู้', 'VIP_VAN': 'รถตู้ VIP'};
  return [
    if(bkkStaffPickup(detail)) thai ? 'ประตู 3 ชั้น 2 อาคารผู้โดยสารขาเข้า • เมื่อลูกค้ามาถึง กรุณาโทรแจ้งคนขับ' : '도착층(2층) 3번 게이트 • 고객 도착 시 기사에게 전화해 주세요.',
    thai ? '🪧 T-Rider · ข้อมูลสำหรับเจ้าหน้าที่ถือป้าย' : '🪧 T-Rider · 피켓 직원 전달용',
    '${thai ? 'เลขที่การจอง' : '예약번호'}: ${value(detail['bookingNumber'])}',
    '${thai ? 'ชื่อที่ต้องเขียนบนป้าย' : '피켓에 적을 고객명'}: ${value(text(options['nameSignText']).isEmpty && bkkStaffPickup(detail) ? map(detail['customer'])['name'] : options['nameSignText'])}',
    '${thai ? 'วันและเวลานัดรับ (ค.ศ. / เวลาไทย UTC+7)' : '픽업 날짜·시간 (서기 / 태국 UTC+7)'}: ${pickup ?? missing}',
    '${thai ? 'เที่ยวบิน' : '항공편'}: ${value(flight['flightNumber'])}',
    if (arrival != null) '${thai ? 'เที่ยวบินถึงตามตาราง (เวลาไทย)' : '항공편 예정 도착 (태국 시간)'}: $arrival',
    '${thai ? 'ชื่อคนขับ' : '운전기사 이름'}: ${value(assignment['driverDisplayName'])}',
    '${thai ? 'เบอร์โทรคนขับ' : '운전기사 연락처'}: ${value(assignment['driverPhone'])}',
    '${thai ? 'ประเภทรถ' : '차종'}: ${thai ? (thTypes[type] ?? (type.isEmpty ? missing : type)) : (type.isEmpty ? missing : type)}',
    '${thai ? 'ทะเบียนรถ' : '차량번호'}: ${value(vehicle['plateNumber'])}',
    thai ? 'ผู้ดูแลเป็นผู้สั่งงานเจ้าหน้าที่ถือป้ายโดยตรง ไม่ต้องรอให้คนขับยื่นคำขอ' : '관리자가 피켓 직원에게 직접 지시합니다. 기사의 피켓 신청을 기다리지 않습니다.',
  ].join('\n');
}
