import 'dart:async';
import 'package:flutter/material.dart';
import '../services/admin_dispatch_api_service.dart';

class ArrivalWatch extends StatefulWidget {
  const ArrivalWatch({super.key, this.api = const AdminDispatchApiService()});
  final AdminDispatchApiService api;
  @override
  State<ArrivalWatch> createState() => _ArrivalWatchState();
}

class _ArrivalWatchState extends State<ArrivalWatch> {
  Timer? timer;
  List<String> rows = [];
  bool failed = false;
  @override
  void initState() {
    super.initState();
    refresh();
  }

  Future<void> refresh() async {
    try {
      final next = await widget.api.unreadArrivals();
      if (mounted)
        setState(() {
          rows = next;
          failed = false;
        });
    } catch (_) {
      if (mounted) setState(() => failed = true);
    }
    if (mounted) timer = Timer(const Duration(seconds: 30), refresh);
  }

  @override
  void dispose() {
    timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (rows.isEmpty && !failed) return const SizedBox.shrink();
    final ko = Localizations.localeOf(context).languageCode == 'ko';
    return Material(
      color: const Color(0xffffedc4),
      child: SafeArea(
        bottom: false,
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxHeight: 105),
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(10),
            child: Semantics(
              liveRegion: true,
              child: SelectableText(
                [
                  if (failed)
                    ko
                        ? '도착 알림 조회 지연 · 이전 결과일 수 있습니다'
                        : 'Arrival check unavailable · results may be stale',
                  if (rows.isNotEmpty)
                    ko
                        ? '고객 도착 · 기사 3분 이상 미열람 — 예약 조회 후 기사에게 연락하세요'
                        : 'Arrival unread for 3+ min · check booking and contact driver',
                  ...rows,
                ].join('  '),
                style: const TextStyle(
                  color: Color(0xff653600),
                  fontWeight: FontWeight.bold,
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
