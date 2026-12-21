import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/providers.dart';
import '../../core/ui/widgets.dart';
import '../gnss/gnss_logger.dart';
import '../gnss/protocol/command_result.dart';
import '../gnss/protocol/gnss_status.dart';

/// "1,0 / 15,6 GB" from MiB counters (GiB, one decimal, decimal comma).
String transferProgressLabel(int doneMib, int totalMib) {
  String gib(int mib) => (mib / 1024).toStringAsFixed(1).replaceAll('.', ',');
  return '${gib(doneMib)} / ${gib(totalMib)} GB';
}

/// Turkish reason for a failed transfer (`transfer_error`).
String transferErrorLabel(int code) => switch (code) {
  1 => 'Kamera Dosya aktarımı kipine alınmadı, süre doldu.',
  2 => 'Kopyalama yarım kaldı. Kablo çekilmiş olabilir.',
  3 => 'Kopyalar doğrulanamadı.',
  4 => "SSD'de yer yok. Önce yer açın.",
  5 => 'Kamera kartı bağlanamadı.',
  _ => 'Aktarım başarısız.',
};

/// "Kayıtları aktar": copies the session videos from the camera card to the
/// kit's SSD (docs/arayuzler.md, "Kamera"). Walks the crew through the
/// camera's USB mode, shows progress and reminds them to put the camera back
/// in control mode. The kit does the work; the screen follows the status.
class VideoTransferScreen extends ConsumerStatefulWidget {
  const VideoTransferScreen({super.key});

  @override
  ConsumerState<VideoTransferScreen> createState() =>
      _VideoTransferScreenState();
}

class _VideoTransferScreenState extends ConsumerState<VideoTransferScreen> {
  bool _starting = false;

  // Copy progress at the first sample of this transfer, for the time left.
  int? _rateStartMib;
  DateTime? _rateStartAt;

  Future<void> _start() async {
    setState(() => _starting = true);
    _rateStartMib = null;
    _rateStartAt = null;
    final result = await ref.read(gnssLoggerProvider).transferVideo();
    if (!mounted) return;
    setState(() => _starting = false);
    if (!result.isOk) {
      showError(context, switch (result) {
        CommandResult.busy => 'Aktarım zaten sürüyor',
        CommandResult.alreadyRecording => 'Kayıt sürerken aktarım yapılamaz',
        _ => 'Aktarım başlamadı: ${result.message}',
      });
    }
  }

  /// "yaklaşık 12 dk kaldı", once there are 10 s of copy progress to go on.
  String? _remaining(KitStatus kit, DateTime at) {
    if (kit.transferState != KitTransfer.copying) return null;
    final startMib = _rateStartMib ??= kit.transferDoneMib;
    final startAt = _rateStartAt ??= at;
    final seconds = at.difference(startAt).inSeconds;
    final copied = kit.transferDoneMib - startMib;
    if (seconds < 10 || copied <= 0) return null;
    final left = kit.transferTotalMib - kit.transferDoneMib;
    final minutes = (left / (copied / seconds) / 60).ceil();
    return 'yaklaşık ${minutes < 1 ? 1 : minutes} dk kaldı';
  }

  @override
  Widget build(BuildContext context) {
    final conn =
        ref.watch(gnssConnectionProvider).value ?? GnssConnection.disconnected;
    final sample =
        ref.watch(gnssStatusProvider).value ??
        ref.read(gnssLoggerProvider).lastStatus;
    final status = sample?.status;
    final kit = status?.kit;
    final connected = conn == GnssConnection.connected && kit != null;
    final recording =
        (status?.recording ?? false) || kit?.cameraState == KitCamera.recording;
    final state = kit?.transferState ?? KitTransfer.none;

    return Scaffold(
      appBar: AppBar(title: const Text('Kayıtları aktar')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          const Card(
            key: Key('transfer-power-note'),
            child: ListTile(
              leading: Icon(Icons.battery_charging_full, size: 36),
              title: Text(
                'Aktarım 30–60 dk sürer; kiti şarja takılıyken çalıştırın',
                style: TextStyle(fontSize: 18),
              ),
            ),
          ),
          if (!connected)
            const _Note(
              key: Key('transfer-disconnected'),
              icon: Icons.bluetooth_disabled,
              text: 'Kaydedici bağlı değil',
            )
          else ...[
            if (recording && !state.running)
              const _Note(
                key: Key('transfer-recording'),
                icon: Icons.fiber_manual_record,
                text: 'Kayıt sürerken aktarım yapılamaz',
              ),
            ..._body(kit, sample!.receivedAt),
            const SizedBox(height: 16),
            if (!state.running)
              BigButton(
                key: const Key('transfer-start'),
                icon: Icons.move_to_inbox,
                label: switch (state) {
                  KitTransfer.error => 'Yeniden dene',
                  KitTransfer.done => 'Yeniden aktar',
                  _ => 'Aktarımı başlat',
                },
                busy: _starting,
                onPressed: recording || _starting ? null : _start,
              ),
          ],
        ],
      ),
    );
  }

  List<Widget> _body(KitStatus kit, DateTime at) {
    switch (kit.transferState) {
      case KitTransfer.none:
        return [
          const _Note(
            icon: Icons.info_outline,
            text:
                'Kameradaki videolar kite alınır, doğrulanır ve sonra '
                'kameradan silinir.',
          ),
          if (kit.pendingDelete > 0) _pendingNote(kit.pendingDelete),
        ];
      case KitTransfer.waitingMode:
        return const [
          _Note(
            key: Key('transfer-waiting'),
            icon: Icons.usb,
            text: "Kamerada USB kipi olarak Dosya aktarımı'nı seçin",
          ),
          _Note(
            icon: Icons.info_outline,
            text:
                'Kamera son seçilen USB kipini hatırlar; kablo çıkarılıp '
                'takılınca sormaz. Kipi kameranın ekranından değiştirin.',
          ),
          LinearProgressIndicator(),
        ];
      case KitTransfer.copying:
      case KitTransfer.verifying:
        final copying = kit.transferState == KitTransfer.copying;
        final remaining = _remaining(kit, at);
        return [
          _Note(
            key: const Key('transfer-copying'),
            icon: copying ? Icons.file_copy : Icons.fact_check,
            text: copying ? 'Videolar kopyalanıyor' : 'Kopyalar doğrulanıyor',
          ),
          LinearProgressIndicator(
            key: const Key('transfer-bar'),
            value: kit.transferTotalMib == 0
                ? null
                : (kit.transferDoneMib / kit.transferTotalMib).clamp(0.0, 1.0),
            minHeight: 12,
          ),
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Text(
              transferProgressLabel(kit.transferDoneMib, kit.transferTotalMib),
              key: const Key('transfer-progress'),
              style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w600),
            ),
          ),
          if (remaining != null)
            Text(
              remaining,
              key: const Key('transfer-eta'),
              style: const TextStyle(fontSize: 18),
            ),
        ];
      case KitTransfer.done:
        return [
          const _Note(
            key: Key('transfer-done'),
            icon: Icons.check_circle,
            text: 'Kamerayı yeniden Android ile kontrol kipine alın',
            color: Colors.green,
          ),
          if (kit.pendingDelete > 0) _pendingNote(kit.pendingDelete),
        ];
      case KitTransfer.error:
        return [
          _Note(
            key: const Key('transfer-error'),
            icon: Icons.error,
            text: transferErrorLabel(kit.transferError),
            color: Colors.red,
          ),
        ];
    }
  }

  Widget _pendingNote(int n) => _Note(
    key: const Key('transfer-pending'),
    icon: Icons.delete_outline,
    text:
        '$n doğrulanmış dosya, kamera kontrol kipine dönünce kameradan '
        'silinecek.',
  );
}

class _Note extends StatelessWidget {
  const _Note({super.key, required this.icon, required this.text, this.color});

  final IconData icon;
  final String text;
  final Color? color;

  @override
  Widget build(BuildContext context) => Card(
    child: ListTile(
      leading: Icon(icon, size: 36, color: color),
      title: Text(text, style: const TextStyle(fontSize: 18)),
    ),
  );
}
