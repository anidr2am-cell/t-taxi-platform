import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;

import '../../../l10n/app_localizations.dart';
import '../../booking/utils/thailand_pickup_datetime.dart';
import '../services/admin_dispatch_api_service.dart';

class VehicleMediaEditor extends StatefulWidget {
  const VehicleMediaEditor({
    super.key,
    required this.api,
    required this.driverId,
    required this.vehicleId,
    required this.plate,
    required this.expiresOn,
    required this.media,
    this.pickFiles,
  });

  final AdminDispatchApiService api;
  final int driverId, vehicleId;
  final String plate;
  final String? expiresOn;
  final List<dynamic> media;
  final Future<List<PlatformFile>?> Function(bool certificate)? pickFiles;

  @override
  State<VehicleMediaEditor> createState() => _VehicleMediaEditorState();
}

class _VehicleMediaEditorState extends State<VehicleMediaEditor> {
  final photos = <PlatformFile>[];
  PlatformFile? certificate;
  String? expiry;
  bool busy = false, replace = false;
  String? error;
  int get existing => widget.media
      .where(
        (f) =>
            f['category'] == 'DRIVER_VEHICLE_PHOTO' && f['available'] == true,
      )
      .length;

  Future<void> pick(bool insurance) async {
    final extensions = ['jpg', 'jpeg', 'png', 'webp', if (insurance) 'pdf'];
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final selected = widget.pickFiles != null
          ? await widget.pickFiles!(insurance)
          : (await FilePicker.platform.pickFiles(
              type: FileType.custom,
              allowedExtensions: extensions,
              allowMultiple: !insurance,
              withData: true,
            ))?.files;
      if (!mounted || selected == null || selected.isEmpty) return;
      final batch = [
        ...photos,
        if (!insurance && certificate != null) certificate!,
        ...selected,
      ];
      if (selected.any(
            (f) =>
                f.bytes == null ||
                f.size == 0 ||
                f.size > 10 * 1024 * 1024 ||
                !extensions.contains(f.extension?.toLowerCase()),
          ) ||
          batch.fold<int>(0, (n, f) => n + f.size) > 42 * 1024 * 1024 ||
          (!insurance && photos.length + selected.length > 6)) {
        setState(() => error = 'media_limits');
        return;
      }
      setState(() {
        if (insurance) {
          certificate = selected.single;
          expiry = null;
        } else {
          photos.addAll(selected);
        }
      });
    } catch (_) {
      if (mounted) setState(() => error = 'media_invalid');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> chooseDate() async {
    final picked = await showDatePicker(
      context: context,
      initialDate:
          DateTime.tryParse(expiry ?? widget.expiresOn ?? '') ??
          ThailandPickupDateTime.thailandNow(),
      firstDate: DateTime(1900),
      lastDate: DateTime(2100, 12, 31),
    );
    if (mounted && picked != null) {
      setState(() => expiry = picked.toIso8601String().split('T').first);
    }
  }

  Future<void> save() async {
    if (busy) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      http.MultipartFile part(String key, PlatformFile f, int index) =>
          http.MultipartFile.fromBytes(
            key,
            f.bytes!,
            filename: 'media-$index.${f.extension!.toLowerCase()}',
          );
      final result = await widget.api.uploadVehicleMedia(
        widget.driverId,
        widget.vehicleId,
        fields: {
          'plate': widget.plate,
          'version': widget.media.map((f) => f['fileId']).join(','),
          if (photos.isNotEmpty) 'mode': replace ? 'replace' : 'append',
          if (certificate != null) ...{
            'expiresOn': expiry!,
            'previousExpiry': widget.expiresOn ?? '',
          },
        },
        files: [
          for (final (i, file) in photos.indexed)
            part('vehiclePhotos', file, i),
          if (certificate != null)
            part('insuranceCertificate', certificate!, 0),
        ],
      );
      if (mounted) Navigator.of(context).pop(result);
    } catch (e) {
      if (!mounted) return;
      final code = e is AdminDispatchApiException ? e.errorCode : null;
      setState(() {
        busy = false;
        error = switch (code) {
          '409' => 'media_changed',
          '413' => 'media_limits',
          '400' => 'media_invalid',
          _ => 'media_failed',
        };
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = context.l10n.t;
    final overflow =
        photos.isNotEmpty && !replace && photos.length + existing > 6;
    final ready =
        !busy &&
        !overflow &&
        (photos.isNotEmpty || certificate != null) &&
        (certificate == null || expiry != null);
    Widget preview(PlatformFile f, VoidCallback remove) => Row(
      children: [
        if (f.extension?.toLowerCase() == 'pdf')
          const Icon(Icons.picture_as_pdf)
        else
          Image.memory(
            f.bytes!,
            width: 58,
            height: 58,
            cacheWidth: 180,
            fit: BoxFit.contain,
            errorBuilder: (_, e, s) => const Icon(Icons.broken_image_outlined),
          ),
        const SizedBox(width: 8),
        Expanded(
          child: Text(f.name, maxLines: 2, overflow: TextOverflow.ellipsis),
        ),
        IconButton(
          onPressed: busy ? null : remove,
          tooltip: MaterialLocalizations.of(context).deleteButtonTooltip,
          icon: const Icon(Icons.close),
        ),
      ],
    );
    return PopScope(
      canPop: !busy,
      child: AlertDialog(
        insetPadding: const EdgeInsets.all(12),
        title: Text('${t('media_edit')} · ${widget.plate}'),
        content: SizedBox(
          width: 440,
          child: SingleChildScrollView(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(t('media_limits')),
                const SizedBox(height: 12),
                Text(
                  '${t('admin_vehicle_photo')}  ·  $existing → ${(replace ? 0 : existing) + photos.length} / 6',
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                if (existing > 0)
                  CheckboxListTile(
                    contentPadding: EdgeInsets.zero,
                    value: replace,
                    onChanged: busy
                        ? null
                        : (v) => setState(() => replace = v!),
                    title: Text(t('media_replace')),
                  ),
                OutlinedButton.icon(
                  onPressed: busy ? null : () => pick(false),
                  icon: const Icon(Icons.add_photo_alternate_outlined),
                  label: Text(t('media_photos')),
                ),
                for (final f in photos)
                  preview(f, () => setState(() => photos.remove(f))),
                if (overflow)
                  Text(
                    t('media_overflow'),
                    style: TextStyle(
                      color: Theme.of(context).colorScheme.error,
                    ),
                  ),
                const Divider(height: 28),
                Text(
                  t('admin_vehicle_insurance_certificate'),
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                OutlinedButton.icon(
                  onPressed: busy ? null : () => pick(true),
                  icon: const Icon(Icons.upload_file),
                  label: Text(t('media_cert')),
                ),
                if (certificate != null) ...[
                  preview(
                    certificate!,
                    () => setState(() {
                      certificate = null;
                      expiry = null;
                    }),
                  ),
                  Text(t('admin_vehicle_insurance_help')),
                  OutlinedButton.icon(
                    onPressed: busy ? null : chooseDate,
                    icon: const Icon(Icons.event),
                    label: Text(expiry ?? t('media_date')),
                  ),
                ],
                if (error != null)
                  Text(
                    t(error!),
                    style: TextStyle(
                      color: Theme.of(context).colorScheme.error,
                    ),
                  ),
                if (busy) const LinearProgressIndicator(),
              ],
            ),
          ),
        ),
        actions: [
          TextButton(
            onPressed: busy ? null : () => Navigator.pop(context),
            child: Text(MaterialLocalizations.of(context).cancelButtonLabel),
          ),
          FilledButton(
            onPressed: ready ? save : null,
            child: Text(t('media_save')),
          ),
        ],
      ),
    );
  }
}
