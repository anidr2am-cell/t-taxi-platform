import 'package:flutter/material.dart';
import '../../../l10n/app_localizations.dart';

class AdminScheduleText {
  static const _text = {
    'ko': [
      '출발 시각 미확인',
      '항공편 출발 (출발 공항 현지 시간)',
      '항공편이 있으면 출발 공항 현지 출발일, 없으면 태국 현지 픽업일 기준입니다. 출발 시각 미확인 예약은 별도 목록에서 확인하세요.',
      "출발 시각 조회·확인",
      "출발 공항 현지 출발일 (YYYY-MM-DD)",
      "항공편 조회",
      "확인한 출발 시각 저장",
      "조회하지 못했습니다. 날짜·편명을 확인하고 다시 시도하세요.",
      "항공편 출발 정보만 저장합니다. 픽업·배정·요금은 변경하지 않습니다.",
    ],
    'en': [
      'Departure time missing',
      'Flight departure (departure airport local time)',
      'Flights use the departure airport local date; other trips use the Thailand pickup date. Check unresolved flights in the separate list.',
      "Find and confirm departure",
      "Departure airport local date (YYYY-MM-DD)",
      "Find flight",
      "Save verified departure",
      "Unable to find the departure. Check the date and flight number and retry.",
      "Only flight departure information is saved. Pickup, assignment and fare stay unchanged.",
    ],
    'th': [
      'ยังไม่มีเวลาเที่ยวบินออก',
      'เที่ยวบินออก (เวลาท้องถิ่นสนามบินต้นทาง)',
      'มีเที่ยวบิน: ใช้วันออกตามเวลาท้องถิ่นสนามบินต้นทาง ไม่มีเที่ยวบิน: ใช้วันรับตามเวลาไทย ตรวจสอบเที่ยวบินที่ยังไม่มีเวลาออกในรายการแยก',
      "ค้นหาและยืนยันเวลาออก",
      "วันออกตามเวลาท้องถิ่นสนามบินต้นทาง (YYYY-MM-DD)",
      "ค้นหาเที่ยวบิน",
      "บันทึกเวลาออกที่ตรวจสอบแล้ว",
      "ค้นหาไม่สำเร็จ โปรดตรวจสอบวันและหมายเลขเที่ยวบินแล้วลองอีกครั้ง",
      "บันทึกเฉพาะข้อมูลเวลาออก ไม่เปลี่ยนเวลารับ คนขับ หรือค่าโดยสาร",
    ],
    'ja': [
      '出発時刻未確認',
      '航空便出発（出発空港の現地時刻）',
      '航空便がある場合は出発空港の現地出発日、ない場合はタイの迎車日を使用します。出発時刻未確認の予約は別一覧で確認してください。',
      "出発時刻を照会・確認",
      "出発空港の現地出発日 (YYYY-MM-DD)",
      "航空便を検索",
      "確認した出発時刻を保存",
      "照会できませんでした。日付と便名を確認して再試行してください。",
      "航空便出発情報のみ保存します。迎車・配車・料金は変更しません。",
    ],
    'zh': [
      '起飞时间未确认',
      '航班起飞（出发机场当地时间）',
      '有航班时按出发机场当地起飞日期，无航班时按泰国接送日期。起飞时间未确认的预订请查看单独列表。',
      "查询并确认起飞时间",
      "出发机场当地出发日期 (YYYY-MM-DD)",
      "查询航班",
      "保存已确认的起飞时间",
      "查询失败。请核对日期和航班号后重试。",
      "仅保存航班起飞信息，不更改接送时间、司机安排或费用。",
    ],
    'zh-TW': [
      '起飛時間未確認',
      '航班起飛（出發機場當地時間）',
      '有航班時依出發機場當地起飛日期，無航班時依泰國接送日期。起飛時間未確認的預訂請查看獨立清單。',
      "查詢並確認起飛時間",
      "出發機場當地出發日期 (YYYY-MM-DD)",
      "查詢航班",
      "儲存已確認的起飛時間",
      "查詢失敗。請核對日期和航班號後重試。",
      "僅儲存航班起飛資訊，不變更接送時間、司機安排或費用。",
    ],
    'ru': [
      'Время вылета не указано',
      'Вылет (местное время аэропорта отправления)',
      'Для рейсов используется местная дата вылета, для остальных поездок — дата подачи по времени Таиланда. Рейсы без времени вылета показаны отдельно.',
      "Найти и подтвердить вылет",
      "Местная дата вылета (YYYY-MM-DD)",
      "Найти рейс",
      "Сохранить подтверждённый вылет",
      "Не удалось найти вылет. Проверьте дату и номер рейса и повторите.",
      "Сохраняется только время вылета. Подача, водитель и тариф не меняются.",
    ],
  };
  static String text(AppLocalizations l10n, int index) =>
      (_text[l10n.languageCode] ?? _text['en']!)[index];
}

class AdminFlightDepartureLabel extends StatelessWidget {
  const AdminFlightDepartureLabel({
    super.key,
    required this.item,
    required this.l10n,
  });
  final Map<String, dynamic> item;
  final AppLocalizations l10n;
  @override
  Widget build(BuildContext context) {
    final schedule = item['adminSchedule'];
    if (schedule is! Map || schedule['basis'] != 'FLIGHT_DEPARTURE')
      return const SizedBox.shrink();
    final local = schedule['localAt'] as String?;
    return Padding(
      padding: const EdgeInsets.only(bottom: 4),
      child: Text(
        local == null
            ? AdminScheduleText.text(l10n, 0)
            : '${AdminScheduleText.text(l10n, 1)}: ${local.replaceFirst('T', ' ').substring(0, 16)} ${schedule['airportCode'] ?? ''}',
        style: TextStyle(
          fontWeight: FontWeight.w700,
          color: local == null ? Colors.deepOrange : null,
        ),
      ),
    );
  }
}
