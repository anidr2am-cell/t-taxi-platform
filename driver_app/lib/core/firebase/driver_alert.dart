import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'fcm_navigation_service.dart';

class DriverAlert {
  const DriverAlert(this.isGate, this.number);
  final bool isGate;
  final String? number;

  static DriverAlert? parse(Map<String, dynamic> data) {
    final type = data['notificationType'];
    final gate = type == 'CUSTOMER_GATE_ARRIVED' || type=='CUSTOMER_SIGN_ARRIVED';
    if (!gate &&
        type != driverCallAvailableNotificationType &&
        type != driverUrgentCallNewNotificationType) {
      return null;
    }
    final raw = data['bookingNumber'];
    return DriverAlert(
      gate,
      raw is String && RegExp(r'^TX\d{12}$').hasMatch(raw) ? raw : null,
    );
  }

  static Future<void> sound() async {
    try {
      await const MethodChannel(
        'com.trider.driver/alerts',
      ).invokeMethod<bool>('play');
    } on PlatformException {
      // The visual alert remains usable even if audio is unavailable.
    } on MissingPluginException {
      // No Android channel on other platforms.
    }
  }
}

class DriverAlertCard extends StatelessWidget {
  const DriverAlertCard({
    super.key,
    required this.alert,
    required this.open,
    required this.dismiss,
  });
  final DriverAlert alert;
  final VoidCallback open, dismiss;
  @override
  Widget build(BuildContext context) {
    final ko = Localizations.localeOf(context).languageCode == 'ko';
    final gate = alert.isGate;
    final title = gate
        ? (ko ? '고객이 미팅 장소에 도착했습니다' : 'ลูกค้าถึงจุดนัดพบแล้ว')
        : (ko ? '신규콜이 도착했습니다' : 'มีงานใหม่');
    final action = gate
        ? (alert.number == null
              ? (ko ? '내 운행 보기' : 'ดูงานของฉัน')
              : (ko ? '운행 상세 보기' : 'ดูรายละเอียดงาน'))
        : (ko ? '신규콜 보기' : 'ดูงานใหม่');
    const sea = Color(0xff006c67);
    return SafeArea(
      child: Align(
        alignment: Alignment.topCenter,
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: ConstrainedBox(
            constraints: BoxConstraints(
              maxWidth: 480,
              maxHeight: MediaQuery.sizeOf(context).height * .55,
            ),
            child: Material(
              elevation: 6,
              shadowColor: const Color(0x44113536),
              color: Colors.white,
              clipBehavior: Clip.antiAlias,
              borderRadius: BorderRadius.circular(20),
              child: Semantics(
                liveRegion: true,
                child: SingleChildScrollView(
                  child: InkWell(
                    onTap: open,
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Container(
                          height: 5,
                          color: gate ? const Color(0xffe9aa32) : sea,
                        ),
                        Padding(
                          padding: const EdgeInsets.fromLTRB(16, 12, 4, 8),
                          child: Row(
                            children: [
                              CircleAvatar(
                                backgroundColor: const Color(0xffe1f5ef),
                                foregroundColor: sea,
                                child: Icon(
                                  gate ? Icons.flight_land : Icons.local_taxi,
                                ),
                              ),
                              const SizedBox(width: 12),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      title,
                                      style: const TextStyle(
                                        fontSize: 20,
                                        fontWeight: FontWeight.w800,
                                        color: Color(0xff142932),
                                      ),
                                    ),
                                    if (gate)
                                      Text(
                                        ko
                                            ? '수완나품 공항 · BKK'
                                            : 'สนามบินสุวรรณภูมิ · BKK',
                                        style: const TextStyle(
                                          fontSize: 16,
                                          color: sea,
                                        ),
                                      ),
                                    if (alert.number != null)
                                      Text(
                                        alert.number!,
                                        style: const TextStyle(
                                          fontSize: 16,
                                          color: Color(0xff425861),
                                        ),
                                      ),
                                  ],
                                ),
                              ),
                              IconButton(
                                tooltip: MaterialLocalizations.of(
                                  context,
                                ).closeButtonTooltip,
                                onPressed: dismiss,
                                icon: const Icon(Icons.close),
                              ),
                            ],
                          ),
                        ),
                        Padding(
                          padding: const EdgeInsets.fromLTRB(16, 4, 16, 16),
                          child: SizedBox(
                            width: double.infinity,
                            child: FilledButton.icon(
                              onPressed: open,
                              style: FilledButton.styleFrom(
                                backgroundColor: sea,
                                foregroundColor: Colors.white,
                                minimumSize: const Size(0, 50),
                              ),
                              label: Text(
                                action,
                                style: const TextStyle(
                                  fontSize: 17,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                              icon: const Icon(Icons.arrow_forward),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
