import 'flight_guidance.dart';
import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../../l10n/app_localizations.dart';
import '../models/flight_lookup_models.dart';
import '../models/airport_shortcuts.dart';

const flightHelp = {
  'ko': [
    '항공권 시간 직접 입력',
    '출발지 현지 시각',
    '출발지 시간대',
    '태국 도착 일시',
    '도착 날짜',
    '시간을 확인해 주세요. 도착은 출발 이후여야 합니다.',
    '입력 내용 확인',
    '공식 운항표',
    '조회 자료가 없습니다. 결항을 뜻하지 않습니다. 항공권을 확인해 주세요.',
    '직접 입력',
    '최근 60분 항공편 조회 · 항공사별 미조회율',
    '자료 없음',
    '오류',
    '항공권 기준으로 입력하세요. 실제 운항 정보와 다를 수 있습니다.',
  ],
  'en': [
    'Enter ticket times',
    'Departure (local)',
    'Departure time zone',
    'Arrival in Thailand',
    'Arrival date',
    'Check the times. Arrival must follow departure.',
    'Review times',
    'Official schedules',
    'No data available. This does not mean the flight is cancelled. Check your ticket.',
    'Manual entry',
    'Flight lookups · no-result and error rate by airline, last 60 min',
    'No data',
    'Errors',
    'Use the times on your ticket. These are not live flight updates.',
  ],
  'ja': [
    '航空券の時刻を入力',
    '出発時刻（現地）',
    '出発地の時間帯',
    'タイ到着日時',
    '到着日',
    '到着が出発より後になるよう時刻をご確認ください。',
    '入力内容を確認',
    '公式時刻表',
    'データがありません。欠航を意味しません。航空券をご確認ください。',
    '手入力',
    '航空会社別の検索失敗率（直近60分）',
    '情報なし',
    'エラー',
    '航空券の時刻を入力してください。実際の運航状況とは異なる場合があります。',
  ],
  'zh': [
    '手动输入机票时间',
    '当地出发时间',
    '出发地时区',
    '抵达泰国时间',
    '抵达日期',
    '请确认抵达时间晚于出发时间。',
    '核对时间',
    '官方时刻表',
    '暂无数据，不代表航班取消。请核对机票。',
    '手动输入',
    '过去60分钟各航司查询失败率',
    '无数据',
    '错误',
    '请按机票填写，实际航班时间可能不同。',
  ],
  'zh-TW': [
    '手動輸入機票時間',
    '當地出發時間',
    '出發地時區',
    '抵達泰國時間',
    '抵達日期',
    '請確認抵達時間晚於出發時間。',
    '核對時間',
    '官方時刻表',
    '暫無資料，不代表航班取消。請核對機票。',
    '手動輸入',
    '過去60分鐘各航空公司查詢失敗率',
    '無資料',
    '錯誤',
    '請按機票填寫，實際航班時間可能不同。',
  ],
  'ru': [
    'Ввести время из билета',
    'Вылет (местное время)',
    'Часовой пояс вылета',
    'Прибытие в Таиланд',
    'Дата прибытия',
    'Проверьте время. Прилёт должен быть позже вылета.',
    'Проверить время',
    'Расписание аэропортов',
    'Нет данных. Это не означает отмену рейса. Проверьте билет.',
    'Введено вручную',
    'Доля неудачных запросов по авиакомпаниям за 60 мин',
    'Нет данных',
    'Ошибки',
    'Укажите время из билета. Фактическое время может отличаться.',
  ],
  'th': [
    'กรอกเวลาตามตั๋ว',
    'เวลาออกเดินทางท้องถิ่น',
    'เขตเวลาต้นทาง',
    'วันเวลาถึงไทย',
    'วันที่ถึงไทย',
    'ตรวจสอบเวลา ถึงไทยหลังเวลาออกเดินทางเท่านั้น',
    'ตรวจสอบเวลา',
    'ตารางบินทางการ',
    'ไม่พบข้อมูล ไม่ได้หมายถึงยกเลิกเที่ยวบิน โปรดตรวจสอบตั๋ว',
    'กรอกเอง',
    'อัตราค้นหาไม่สำเร็จตามสายการบินใน 60 นาที',
    'ไม่มีข้อมูล',
    'ข้อผิดพลาด',
    'กรอกเวลาตามตั๋ว เวลาบินจริงอาจแตกต่างกัน',
  ],
};
List<String> flightLabels(AppLocalizations l) =>
    flightHelp[l.languageCode] ?? flightHelp['en']!;

const officialSchedules = {
  'ICN': 'https://www.airport.kr/ap_ko/870/subview.do',
  'PUS':
      'https://www.airport.co.kr/gimhae/cms/frCon/index.do?CONTENTS_NO=2&MENU_ID=120',
};

FlightSearchResult? ticketFlight(
  String number,
  String departureDate,
  String departureTime,
  String offset,
  String arrivalDate,
  String arrivalTime,
  String airport,
) {
  String formatTime(String value) => RegExp(r'^[0-9]{4}$').hasMatch(value)
      ? '${value.substring(0, 2)}:${value.substring(2)}'
      : value;
  departureTime = formatTime(departureTime);
  arrivalTime = formatTime(arrivalTime);
  final local = '${departureDate}T$departureTime:00$offset';
  final arrival = '${arrivalDate}T$arrivalTime:00+07:00';
  DateTime? parse(String date, String time, String iso) {
    final day = DateTime.tryParse('${date}T00:00:00Z');
    if (day == null ||
        day.toIso8601String().split('T').first != date ||
        !RegExp(r'^([01]\d|2[0-3]):[0-5]\d$').hasMatch(time)) {
      return null;
    }
    return DateTime.tryParse(iso)?.toUtc();
  }

  final start = parse(departureDate, departureTime, local),
      end = parse(arrivalDate, arrivalTime, arrival);
  if (start == null ||
      end == null ||
      !end.isAfter(start) ||
      !offsets.contains(offset)) {
    return null;
  }
  return FlightSearchResult(
    flightNumber: number.trim().toUpperCase(),
    status: 'MANUAL',
    departure: FlightEndpointInfo(
      scheduledAt: start.toIso8601String(),
      scheduledLocal: local,
    ),
    arrival: FlightEndpointInfo(
      airportCode: airport,
      scheduledAt: end.toIso8601String(),
      scheduledLocal: arrival,
    ),
  );
}

String _two(int n) => n.toString().padLeft(2, '0');
final offsets = [
  for (final n in [
    540,
    480,
    420,
    for (int i = -720; i <= 840; i += 60)
      if (![540, 480, 420].contains(i)) i,
    -570,
    -210,
    -150,
    210,
    270,
    330,
    345,
    390,
    525,
    570,
    630,
    765,
    825,
  ])
    "${n < 0 ? '-' : '+'}${_two(n.abs() ~/ 60)}:${_two(n.abs() % 60)}",
];

class TicketEntry extends StatelessWidget {
  const TicketEntry({
    super.key,
    required this.number,
    required this.date,
    required this.airport,
    required this.onResult,
    this.searchAlternate,
  });
  final VoidCallback? searchAlternate;
  final String number, date;
  final String? airport;
  final ValueChanged<FlightSearchResult> onResult;
  @override
  Widget build(BuildContext context) {
    final l = flightLabels(context.l10n);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (searchAlternate != null &&
            showAlternate(number, date, airport)) ...[
          Text(
            alternateHint[context.l10n.languageCode] ?? alternateHint['en']!,
          ),
          if (searchAlternate != null)
            OutlinedButton.icon(
              onPressed: searchAlternate,
              icon: const Icon(Icons.search),
              label: Text('BX545 · ' + context.l10n.t("flight_lookup_search")),
            ),
        ],
        Wrap(
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            Text(l[7]),
            for (final e in {...officialSchedules, ...intlSchedules}.entries)
              TextButton.icon(
                onPressed: () async {
                  try {
                    if (await launchUrl(
                      Uri.parse(e.value),
                      webOnlyWindowName: '_blank',
                    )) {
                      return;
                    }
                  } catch (_) {}
                  if (context.mounted) {
                    ScaffoldMessenger.of(
                      context,
                    ).showSnackBar(SnackBar(content: SelectableText(e.value)));
                  }
                },
                icon: const Icon(Icons.open_in_new, size: 16),
                label: Text(e.key),
              ),
          ],
        ),
        OutlinedButton.icon(
          key: const Key('ticket_entry'),
          onPressed: () async {
            final result = await showDialog<FlightSearchResult>(
              context: context,
              builder: (_) => _TicketDialog(this),
            );
            if (context.mounted && result != null) onResult(result);
          },
          icon: const Icon(Icons.edit_calendar),
          label: Text(l[0]),
        ),
      ],
    );
  }
}

class _TicketDialog extends StatefulWidget {
  const _TicketDialog(this.input);
  final TicketEntry input;
  @override
  State<_TicketDialog> createState() => _TicketState();
}

class _TicketState extends State<_TicketDialog> {
  String? zone;
  late String? airport = widget.input.airport;
  late String arrival = widget.input.date;
  String dep = '', arr = '';
  bool error = false;
  @override
  Widget build(BuildContext context) {
    final l = flightLabels(context.l10n), i = widget.input;
    Widget clock(String title, ValueChanged<String> set) => TextField(
      key: ValueKey(title),
      onChanged: set,
      keyboardType: TextInputType.datetime,
      decoration: InputDecoration(
        labelText: title,
        hintText: 'HH:mm',
        floatingLabelBehavior: FloatingLabelBehavior.always,
      ),
    );
    return AlertDialog(
      scrollable: true,
      title: Text('${i.number} · ${l[0]}'),
      content: SizedBox(
        width: 380,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(l[13]),
            const SizedBox(height: 14),
            Text(i.date),
            clock(l[1], (s) => dep = s.trim()),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              isExpanded: true,
              decoration: InputDecoration(labelText: l[2]),
              items: [
                for (final z in offsets)
                  DropdownMenuItem(
                    value: z,
                    child: Text(
                      'UTC$z${z == "+09:00"
                          ? " · KR / JP"
                          : z == "+08:00"
                          ? " · TW"
                          : ""}',
                    ),
                  ),
              ],
              onChanged: (z) => zone = z,
            ),
            const SizedBox(height: 12),
            if (i.airport == null)
              DropdownButtonFormField<String>(
                decoration: const InputDecoration(
                  prefixIcon: Icon(Icons.flight_land),
                ),
                isExpanded: true,
                items: [
                  for (final a in AirportShortcuts.all)
                    DropdownMenuItem(
                      value: a.code,
                      child: Text(
                        a.displayName,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                ],
                onChanged: (code) => setState(() => airport = code),
              ),
            Text('${l[3]} · ${airport ?? ""} (UTC+07:00)'),
            TextButton(
              onPressed: () async {
                final d = DateTime.parse(i.date);
                final day = await showDatePicker(
                  context: context,
                  initialDate: DateTime.parse(arrival),
                  firstDate: d.subtract(const Duration(days: 1)),
                  lastDate: d.add(const Duration(days: 3)),
                );
                if (day != null && mounted) {
                  setState(
                    () => arrival = day.toIso8601String().substring(0, 10),
                  );
                }
              },
              child: Text('${l[4]} · $arrival'),
            ),
            clock(l[3], (s) => arr = s.trim()),
            if (error)
              Text(
                l[5],
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: Text(MaterialLocalizations.of(context).cancelButtonLabel),
        ),
        FilledButton(
          onPressed: () {
            final result = ticketFlight(
              i.number,
              i.date,
              dep,
              zone ?? '',
              arrival,
              arr,
              airport ?? '',
            );
            if (result == null || airport == null) {
              setState(() => error = true);
              return;
            }
            Navigator.pop(context, result);
          },
          child: Text(l[6]),
        ),
      ],
    );
  }
}
