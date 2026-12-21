import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:orchados_field/features/gnss/fake_gnss_logger.dart';
import 'package:orchados_field/features/gnss/gnss_panel.dart';
import 'package:orchados_field/features/gnss/protocol/command_result.dart';
import 'package:orchados_field/features/gnss/protocol/gnss_command.dart';
import 'package:orchados_field/features/gnss/protocol/gnss_status.dart';
import 'package:orchados_field/features/transfer/video_transfer_screen.dart';

import '../support/test_app.dart';

const idleKit = KitStatus(
  cameraState: KitCamera.ready,
  cameraBatteryPct: 89,
  cameraFreeGib: 155,
);

Future<TestHarness> openTransfer(
  WidgetTester tester, {
  KitStatus? kit = idleKit,
}) async {
  tester.view.physicalSize = const Size(1080, 2400);
  tester.view.devicePixelRatio = 2.5;
  addTearDown(tester.view.reset);
  final h = TestHarness(kit: kit);
  await h.logger.connect();
  await tester.pumpWidget(h.wrap(const VideoTransferScreen()));
  await tester.pump();
  await tester.pump();
  return h;
}

/// Lets a status notification reach the screen.
Future<void> statusArrives(WidgetTester tester) async {
  await tester.pump();
  await tester.pump();
}

FilledButton startButton(WidgetTester tester) => tester.widget<FilledButton>(
  find.descendant(
    of: find.byKey(const Key('transfer-start')),
    matching: find.byType(FilledButton),
  ),
);

void main() {
  testWidgets('power note is always shown; the button starts the transfer', (
    tester,
  ) async {
    final h = await openTransfer(tester);
    expect(
      find.text('Aktarım 30–60 dk sürer; kiti şarja takılıyken çalıştırın'),
      findsOneWidget,
    );
    expect(startButton(tester).onPressed, isNotNull);
    await tester.tap(find.byKey(const Key('transfer-start')));
    await settle(tester);
    expect(h.logger.receivedCommands.single, isA<TransferVideo>());
    expect(
      find.text("Kamerada USB kipi olarak Dosya aktarımı'nı seçin"),
      findsOneWidget,
    );
    // The camera remembers its last USB mode: replugging does not ask.
    expect(find.textContaining('çıkarıp takın'), findsNothing);
    expect(
      find.textContaining('son seçilen USB kipini hatırlar'),
      findsOneWidget,
    );
    // Running: no second start.
    expect(find.byKey(const Key('transfer-start')), findsNothing);
    await h.dispose(tester);
  });

  testWidgets('progress in GB while copying, then verifying', (tester) async {
    final h = await openTransfer(tester);
    h.logger.kit = idleKit.copyWith(
      cameraState: KitCamera.transferMode,
      transferState: KitTransfer.copying,
      transferDoneMib: 1024,
      transferTotalMib: 16000,
    );
    await statusArrives(tester);
    expect(find.text('1,0 / 15,6 GB'), findsOneWidget);
    expect(find.text('Videolar kopyalanıyor'), findsOneWidget);
    final bar = tester.widget<LinearProgressIndicator>(
      find.byKey(const Key('transfer-bar')),
    );
    expect(bar.value, closeTo(0.064, 0.001));

    h.logger.kit = idleKit.copyWith(
      cameraState: KitCamera.transferMode,
      transferState: KitTransfer.verifying,
      transferDoneMib: 16000,
      transferTotalMib: 16000,
    );
    await statusArrives(tester);
    expect(find.text('Kopyalar doğrulanıyor'), findsOneWidget);
    expect(find.text('15,6 / 15,6 GB'), findsOneWidget);
    await h.dispose(tester);
  });

  testWidgets('time left appears once there is progress to go on', (
    tester,
  ) async {
    final h = await openTransfer(tester);
    h.logger.kit = idleKit.copyWith(
      cameraState: KitCamera.transferMode,
      transferState: KitTransfer.copying,
      transferDoneMib: 0,
      transferTotalMib: 6000,
    );
    await statusArrives(tester);
    expect(find.byKey(const Key('transfer-eta')), findsNothing);
    // 1000 MiB in 20 s: 5000 MiB left at 50 MiB/s is 100 s, shown as 2 dk.
    h.clock.advance(const Duration(seconds: 20));
    h.logger.kit = idleKit.copyWith(
      cameraState: KitCamera.transferMode,
      transferState: KitTransfer.copying,
      transferDoneMib: 1000,
      transferTotalMib: 6000,
    );
    await statusArrives(tester);
    expect(find.text('yaklaşık 2 dk kaldı'), findsOneWidget);
    await h.dispose(tester);
  });

  testWidgets('done reminds the crew to put the camera back', (tester) async {
    final h = await openTransfer(tester);
    h.logger.kit = idleKit.copyWith(
      transferState: KitTransfer.done,
      transferDoneMib: 16000,
      transferTotalMib: 16000,
      pendingDelete: 3,
    );
    await statusArrives(tester);
    expect(
      find.text('Kamerayı yeniden Android ile kontrol kipine alın'),
      findsOneWidget,
    );
    expect(find.byKey(const Key('transfer-pending')), findsOneWidget);
    await h.dispose(tester);
  });

  testWidgets('error names the reason and offers a retry', (tester) async {
    final h = await openTransfer(tester);
    h.logger.kit = idleKit.copyWith(
      transferState: KitTransfer.error,
      transferError: 4,
    );
    await statusArrives(tester);
    expect(find.text("SSD'de yer yok. Önce yer açın."), findsOneWidget);
    expect(find.text('Yeniden dene'), findsOneWidget);
    expect(startButton(tester).onPressed, isNotNull);
    await h.dispose(tester);
  });

  testWidgets('the button is disabled while recording', (tester) async {
    final h = await openTransfer(tester);
    h.logger.status = FakeGnssLogger.healthyStatus.copyWith(
      recording: true,
      batteryMv: 0,
    );
    await statusArrives(tester);
    expect(find.byKey(const Key('transfer-recording')), findsOneWidget);
    expect(startButton(tester).onPressed, isNull);
    await h.dispose(tester);
  });

  testWidgets('a refused start shows the reason', (tester) async {
    final h = await openTransfer(tester);
    h.logger.nextResult = CommandResult.sdMissing;
    await tester.tap(find.byKey(const Key('transfer-start')));
    await settle(tester);
    expect(
      find.text('Aktarım başlamadı: SD kart takılı değil'),
      findsOneWidget,
    );
    await h.dispose(tester);
  });

  testWidgets('kit panel offers "Kayıtları aktar" when not recording', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1080, 2400);
    tester.view.devicePixelRatio = 2.5;
    addTearDown(tester.view.reset);
    final h = TestHarness(kit: idleKit);
    await h.logger.connect();
    await tester.pumpWidget(
      h.wrap(const Scaffold(body: SingleChildScrollView(child: GnssPanel()))),
    );
    await tester.pump();
    await tester.pump();
    expect(find.byKey(const Key('gnss-panel-camera')), findsOneWidget);
    await tapVisible(tester, find.byKey(const Key('gnss-panel-transfer')));
    await tester.pumpAndSettle();
    expect(find.byType(VideoTransferScreen), findsOneWidget);
    await h.dispose(tester);
  });

  testWidgets('no transfer button for the ESP32 or while recording', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1080, 2400);
    tester.view.devicePixelRatio = 2.5;
    addTearDown(tester.view.reset);
    final h = TestHarness();
    await h.logger.connect();
    await tester.pumpWidget(
      h.wrap(const Scaffold(body: SingleChildScrollView(child: GnssPanel()))),
    );
    await tester.pump();
    await tester.pump();
    expect(find.byKey(const Key('gnss-panel-transfer')), findsNothing);

    h.logger.kit = idleKit;
    h.logger.status = h.logger.status.copyWith(recording: true);
    await tester.pump();
    await tester.pump();
    expect(find.byKey(const Key('gnss-panel-transfer')), findsNothing);
    await h.dispose(tester);
  });
}
