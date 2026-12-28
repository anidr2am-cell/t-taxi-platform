import 'package:flutter/material.dart';
import '../../../l10n/app_localizations.dart';
import '../../driver_location/utils/driver_search.dart';
import '../services/admin_dispatch_api_service.dart';

// Invalidate open driver lists without retaining identities or private labels.
final directoryRevision = ValueNotifier<int>(0);

String directoryText(BuildContext context, String key) {
  const strings = {
    'search': [
      '기사번호·별칭·메신저 이름 검색',
      'ค้นหารหัสคนขับ ชื่อเล่น หรือชื่อในแชต',
      'Driver number, alias or chat name',
      '司机编号、别名或聊天昵称',
      '司機編號、別名或通訊暱稱',
      'ドライバー番号・別名・チャット名',
      'Номер, псевдоним или имя в чате',
    ],
    'alias': [
      '관리자 별칭',
      'ชื่อเล่นสำหรับแอดมิน',
      'Admin alias',
      '管理员别名',
      '管理員別名',
      '管理者用別名',
      'Псевдоним',
    ],
    'chat': [
      '메신저 표시 이름',
      'ชื่อที่แสดงในแชต',
      'Messenger display name',
      '聊天昵称',
      '通訊暱稱',
      'チャット表示名',
      'Имя в мессенджере',
    ],
    'only': [
      '관리자에게만 표시됩니다.',
      'แสดงเฉพาะแอดมิน',
      'Visible only to admins',
      '仅管理员可见',
      '僅管理員可見',
      '管理者のみ表示',
      'Видно только администраторам',
    ],
    'empty': [
      '일치하는 기사 없음',
      'ไม่พบคนขับ',
      'No matching drivers',
      '未找到司机',
      '找不到司機',
      '一致するドライバーなし',
      'Водителей нет',
    ],
    'saved': [
      '저장했습니다',
      'บันทึกแล้ว',
      'Saved',
      '已保存',
      '已儲存',
      '保存しました',
      'Сохранено',
    ],
    'save': ['저장', 'บันทึก', 'Save', '保存', '儲存', '保存', 'Сохранить'],
  };
  final index = [
    'ko',
    'th',
    'en',
    'zh',
    'zh-TW',
    'ja',
    'ru',
  ].indexOf(context.l10n.languageCode);
  return strings[key]![index < 0 ? 2 : index];
}

String driverLabel(Map row) => [
  if (row['driverId'] != null) driverCode(row['driverId']),
  row['adminAlias'],
  row['displayName'],
].whereType<String>().where((s) => s.trim().isNotEmpty).join(' · ');

Future<Map<String, dynamic>?> pickDriver(
  BuildContext context, {
  AdminDispatchApiService api = const AdminDispatchApiService(),
}) {
  var query = '';
  var data = api.directory();
  return showDialog<Map<String, dynamic>>(
    context: context,
    builder: (context) => StatefulBuilder(
      builder: (context, update) => AlertDialog(
        insetPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 24),
        content: SizedBox(
          width: 480,
          height: 460,
          child: Column(
            children: [
              TextField(
                autofocus: true,
                onChanged: (v) => update(() => query = v),
                decoration: InputDecoration(
                  prefixIcon: const Icon(Icons.search),
                  hintText: directoryText(context, 'search'),
                  hintMaxLines: 2,
                ),
              ),
              Expanded(
                child: FutureBuilder<List<Map<String, dynamic>>>(
                  future: data,
                  builder: (context, s) {
                    if (s.hasError)
                      return Center(
                        child: TextButton(
                          onPressed: () => update(() => data = api.directory()),
                          child: Text(context.l10n.t('admin_dispatch_retry')),
                        ),
                      );
                    if (!s.hasData)
                      return const Center(child: CircularProgressIndicator());
                    final rows = s.data!
                        .where((d) => matchesDriverSearch(d, query))
                        .toList();
                    if (rows.isEmpty)
                      return Center(
                        child: Text(directoryText(context, 'empty')),
                      );
                    return ListView.builder(
                      itemCount: rows.length,
                      itemBuilder: (context, i) {
                        final d = rows[i];
                        final chat = d['messengerName']?.toString() ?? '';
                        return ListTile(
                          leading: const CircleAvatar(backgroundColor: Color(0xffe2f6f2), child: Icon(Icons.local_taxi_outlined, color: Color(0xff00685f))),
                          contentPadding: EdgeInsets.zero,
                          title: Text(driverLabel(d)),
                          subtitle: chat.isEmpty ? null : Text(chat),
                          trailing: const Icon(Icons.chevron_right),
                          onTap: () => Navigator.pop(context, d),
                        );
                      },
                    );
                  },
                ),
              ),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: Text(MaterialLocalizations.of(context).cancelButtonLabel),
          ),
        ],
      ),
    ),
  );
}

class DriverLabelEditor extends StatefulWidget {
  const DriverLabelEditor({
    super.key,
    required this.driver,
    required this.api,
    required this.onSaved,
  });
  final Map<String, dynamic> driver;
  final AdminDispatchApiService api;
  final VoidCallback onSaved;
  @override
  State<DriverLabelEditor> createState() => _DriverLabelEditorState();
}

class _DriverLabelEditorState extends State<DriverLabelEditor> {
  late final alias = TextEditingController(text: widget.driver['adminAlias']);
  late final chat = TextEditingController(text: widget.driver['messengerName']);
  bool editing = false;
  bool busy = false, error = false;
  @override
  void dispose() {
    alias.dispose();
    chat.dispose();
    super.dispose();
  }

  Future<void> save() async {
    if (busy) return;
    setState(() {
      busy = true;
      error = false;
    });
    try {
      await widget.api.saveLabels(
        widget.driver['driverId'],
        alias.text.trim(),
        chat.text.trim(),
      );
      if (!mounted) return;
      editing = false;
      widget.onSaved();
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(directoryText(context, 'saved'))));
    } catch (_) {
      if (mounted) setState(() => error = true);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => !editing
      ? ListTile(
          key: const Key('editDriverLabel'),
          tileColor: const Color(0xffe2f6f2),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
          contentPadding: const EdgeInsets.symmetric(horizontal: 12),
          title: Text(
            [
              driverCode(widget.driver['driverId']),
              if (alias.text.isNotEmpty)
                alias.text
              else
                directoryText(context, 'alias'),
            ].join(' · '),
          ),
          subtitle: Text(
            [
              if (chat.text.isNotEmpty) chat.text,
              directoryText(context, 'only'),
            ].join(' · '),
          ),
          trailing: const Icon(Icons.edit_outlined),
          onTap: () => setState(() => editing = true),
        )
      : Card(
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  driverCode(widget.driver['driverId']),
                  style: Theme.of(context).textTheme.titleLarge,
                ),
                Text(directoryText(context, 'only')),
                const SizedBox(height: 12),
                TextField(
                  controller: alias,
                  enabled: !busy,
                  maxLength: 60,
                  decoration: InputDecoration(
                    labelText: directoryText(context, 'alias'),
                  ),
                ),
                TextField(
                  controller: chat,
                  enabled: !busy,
                  maxLength: 80,
                  decoration: InputDecoration(
                    labelText: directoryText(context, 'chat'),
                  ),
                ),
                if (error)
                  Text(
                    context.l10n.t('admin_dispatch_retry'),
                    style: TextStyle(
                      color: Theme.of(context).colorScheme.error,
                    ),
                  ),
                FilledButton.tonalIcon(
                  onPressed: busy ? null : save,
                  icon: const Icon(Icons.save_outlined),
                  label: Text(directoryText(context, 'save')),
                ),
              ],
            ),
          ),
        );
}
