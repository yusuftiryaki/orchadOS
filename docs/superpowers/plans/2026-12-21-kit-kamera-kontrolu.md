# Kit camera control and video transfer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The kit recorder (Raspberry Pi) drives the Insta360 X4 Air over USB: it starts and stops the 360° recording with the session, logs Pi↔camera clock pairs so the pipeline syncs the video without QR, and on a command from the field app copies the session videos from the camera card to the SSD, verifies them and deletes them from the card.

**Architecture:** A small C++ helper (`orchados-camera`) wraps Insta360 Camera SDK 2.1.8 and speaks JSON lines on stdin/stdout. The Python recorder runs it as a child process through `camera.py` (USB state from sysfs, a reader thread, a clock-pair queue) and moves video with `transfer.py` (card mount read-only, copy + sha256, verify, delete queue). The BLE status grows from 77 to 93 bytes and gains a `transfer_video` command. The pipeline gains a `camera_clock` sync method that fits the pairs and anchors each `.insv` part at its metadata first timestamp. The field app reads the new fields, skips QR when the kit camera records with a locked clock, and gets a "Kayıtları aktar" screen.

**Tech Stack:** Python 3.12 (kit-recorder, pipeline; pytest, uv), C++14 + Insta360 Camera SDK 2.1.8 aarch64 (`gcc-arm-11.2` package), Flutter/Dart (apps/field), Insta360 InsMetaData SDK 2.0.2 via `native/ins_meta_dump`.

**Spec:** `docs/superpowers/specs/2026-12-21-kit-kamera-kontrolu-design.md` (read it first; this plan argues from it).

## Global Constraints

- The Insta360 SDKs never go into the repo. The helper builds against an SDK directory given at install time (default `/opt/orchados/insta360-camera-sdk`); without it the camera feature is off and the recorder behaves as if no camera is attached.
- Camera USB ids: vendor `2e1a`; product `0002` = "Android ile kontrol" (SDK), `1005` = "Dosya aktarımı" (USB mass storage, exFAT card).
- Recording settings: `SetActiveSensor(SENSOR_DEVICE_ALL)`, `SetVideoSubMode(VIDEO_NORMAL)`, resolution named `7680_3840_30` picked from `GetSupportedVideoResolutions(FUNCTION_MODE_NORMAL_VIDEO)`; error if absent. `EnableAutoStopRecordAfterDisconnet(false)`.
- Camera clock: `sync_time` uses the Pi's UTC seconds and its local UTC offset in seconds (Turkey: 10800).
- Camera pre-check item `camera` = bit `0x20`; overridable mask becomes `0x27`. Passes when: control mode connected, card state ok, free ≥ 140 GB (`[camera] min_free_gb = 140`), battery ≥ 30 % (`[camera] min_battery_pct = 30`) or on adapter, not recording.
- Alert bit7 `0x80` = `camera` (camera not recording during a session that started with it).
- Clock pairs: one `media_time` query a second while recording; written immediately to `video/camera_clock.csv` with header `gps_time_ns,mono_us,rtt_us,media_ms`; `gps_time_ns` = Pi time at the midpoint of the query, empty when the clock is not locked.
- `video/camera_record.json` (`schema: orchados.kit_camera/1`) is written once, when the camera files are known; never rewritten.
- Transfer copies only files bound to a session; never `.lrv` or `MISC/*.pb`; deletes the video and its same-name `.lrv` only after the SSD copy re-reads to the same sha256; deletion only through the SDK in control mode. Manual-video matching window: file start within the session's `[start − 5 min, stop]`, nearest start wins; only if the kit has set that camera's clock before.
- Pipeline: pairs in the lowest 30 % of RTT are fitted (`sync.camera_rtt_quantile = 0.3`); camera_clock vs QR disagreement > 50 ms warns (`sync.camera_qr_max_diff_ms = 50`).
- No recording ever stops because BLE or USB dropped. Transfer never runs while recording; `start_session` is refused while a transfer runs.
- Docs (`docs/`) are Turkish; code, identifiers, comments and commits English. `docs/arayuzler.md` is updated before the components (Task 1).
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Cable pulled mid-recording, then plugged back:** the camera keeps recording, the recorder logs `camera_lost`/`camera_regained`, pairs resume, no alert storm, `stop` at the end still returns the files. Test in Task 4 (`test_camera_unplug_mid_session_resumes_pairs`).
2. **Helper process crashes or hangs (SDK fault):** LiDAR/GNSS recording continues; helper is restarted with backoff 2→60 s; a call that does not answer in 5 s counts as a crash. Test in Task 3 (`test_helper_hang_is_killed_and_restarted`).
3. **Transfer interrupted (cable out, camera switched back mid-copy):** the partial file on the SSD is removed, state `error`, a second `transfer_video` continues with the remaining files and skips verified ones. Test in Task 5 (`test_transfer_resumes_after_unplug`).
4. **Card holds files of no session (hand-shot outside any session, other camera):** never copied, never deleted. Test in Task 5 (`test_foreign_files_untouched`).
5. **SSD fills during transfer:** checked up front (remaining free − total to copy < 20 GiB → `ssd_full`) and per file; no partial file left. Test in Task 5 (`test_transfer_refuses_when_ssd_short`).

---

### Task 1: Contract and shared protocol vectors

**Files:**
- Modify: `docs/arayuzler.md` (sections "Oturum klasörü", "`gnss/events.csv`", "QR saat kodu", "Kit kaydedicisi (Raspberry Pi)": status table, pre-check table, alerts, new subsections "Kamera" and "Kayıtları aktar")
- Modify: `test-vectors/kit-protocol.json`
- Modify: `services/kit-recorder/src/orchados_recorder/protocol.py`
- Test: `services/kit-recorder/tests/test_protocol.py`, `services/kit-recorder/tests/test_protocol_vectors.py`

**Interfaces:**
- Produces (`protocol.py`): `STATUS_LEN = 93`; `Check.CAMERA = 0x20`; `OVERRIDABLE = LIDAR|LIDAR_MODE|CLOCK|CAMERA` (0x27); `Alert.CAMERA = 0x80`; `Result.BUSY = 11`; `OP_TRANSFER_VIDEO = 0x04`; `@dataclass(frozen=True) class TransferVideo: seq: int`; `Command = StartSession | StopSession | MarkEvent | TransferVideo`; `class CameraState(IntEnum): ABSENT=0, READY=1, RECORDING=2, TRANSFER_MODE=3, ERROR=4`; `class TransferState(IntEnum): NONE=0, WAITING_MODE=1, COPYING=2, VERIFYING=3, DONE=4, ERROR=5`; `class TransferError(IntEnum): NONE=0, MODE_TIMEOUT=1, COPY_FAILED=2, VERIFY_FAILED=3, SSD_FULL=4, MOUNT_FAILED=5`; new `Status` fields in this order after `clock_offset_us`: `camera_state: int = 0`, `camera_battery_pct: int = 255`, `camera_free_gib: int = 0`, `transfer_state: int = 0`, `transfer_error: int = 0`, `transfer_done_mib: int = 0`, `transfer_total_mib: int = 0`, `pending_delete: int = 0`.
- Wire offsets (write them into arayuzler.md): 77 u8 `camera_state`, 78 u8 `camera_battery_pct` (255 unknown), 79 u16 `camera_free_gib`, 81 u8 `transfer_state`, 82 u8 `transfer_error`, 83 u32 `transfer_done_mib`, 87 u32 `transfer_total_mib`, 91 u16 `pending_delete`. Struct suffix `"BBHBBIIH"`.
- New `events.csv` events (kit only): `camera_started` (payload empty), `camera_lost`, `camera_regained` (empty), `camera_stopped` (payload `capture_stopped|temperature_high|storage_full|battery_low|disconnected`), `camera_stop_failed` (empty), `camera_late_stop` (payload: comma-joined camera paths).
- `session_start` field event `data.camera`: `"kit"` or `"qr"`.

- [ ] **Step 1: Write the contract text in `docs/arayuzler.md`** (Turkish): the offsets above, the camera pre-check row and its pass condition, `camera` alert, result `busy` (11: a transfer is running; also returned by `transfer_video` while one runs), the `transfer_video` command (`04 seq`, no arguments; `already_recording` while recording, `sd_missing` without SSD), the new events, the files `video/camera_clock.csv`, `video/camera_record.json`, `video/camera_pending.json`, `video/transfer.json` with their fields as in spec §3 and §5, and in "QR saat kodu" one line: QR is only shown when the kit camera is skipped or the clock is not locked. Note that ESP32 decoders still accept ≥ 31 bytes and the field app accepts 77 (older kit) and 93.
- [ ] **Step 2: Add vectors to `test-vectors/kit-protocol.json`**: status "camera ready, idle" (`camera_state` 1, battery 89, free 155), status "transfer copying" (`transfer_state` 2, done 1024, total 16000, pending_delete 0), status "camera alert while recording" (alerts 0x80), command `transfer_video` seq 7 → hex `0407`, `start_session` with override mask `0x20` valid, mask `0x40` → `invalid_argument`. Update the existing 77-byte status vectors to 93 bytes with the new fields at their defaults (`camera_battery_pct` 255).
- [ ] **Step 3: Write failing tests**: `test_status_is_93_bytes`, `test_transfer_video_roundtrip` (`decode_command(bytes([0x04, 7])) == (TransferVideo(7), 7, Result.OK)`; `bytes([0x04, 7, 0])` → `MALFORMED`), `test_camera_override_allowed` (mask 0x20 OK, 0x40 `INVALID_ARGUMENT`), and the vectors test picks up the new cases.
- [ ] **Step 4: Run** `cd services/kit-recorder && uv run pytest tests/test_protocol.py tests/test_protocol_vectors.py -q` → FAIL.
- [ ] **Step 5: Implement** the `protocol.py` changes above; `encode_status` appends the 8 fields with saturation like the others.
- [ ] **Step 6: Run** the same command → PASS; then `uv run pytest -q` → the whole suite passes (fix any test that hard-codes 77).
- [ ] **Step 7: Commit** `docs: kit camera contract; kit-recorder: 93-byte status and transfer_video`.

### Task 2: The `orchados-camera` helper

**Files:**
- Create: `services/kit-recorder/native/camera/orchados_camera.cpp`, `services/kit-recorder/native/camera/build.sh`, `services/kit-recorder/native/camera/README.md`
- Create: `services/kit-recorder/setup/99-orchados-camera.rules`
- Modify: `services/kit-recorder/setup/install.sh` (build step), `services/kit-recorder/tests/test_setup_files.py`

**Interfaces:**
- Produces: binary `/opt/orchados/camera/orchados-camera` with `lib/libCameraSDK.so` beside it (rpath `$ORIGIN/lib`). Protocol, one JSON object per line:
  - request `{"id": int, "cmd": str, ...}`; reply `{"id": int, "ok": true, "data": {...}}` or `{"id": int, "ok": false, "error": str}`; unsolicited `{"event": "capture_stopped"|"temperature_high"|"storage_full"|"battery_low"|"disconnected"}`.
  - `connect` → `{model, serial, firmware}`; error `"no camera"` when none.
  - `status` → `{recording: bool, battery_pct: int|null, on_adapter: bool|null, storage: "ok"|..., free_bytes: int|null}`.
  - `prepare` (`resolution` default `"7680_3840_30"`) → `{resolution}`; error names the failing SDK call.
  - `sync_time` (`utc_s`, `tz_offset_s`) → `{}`.
  - `start` → `{}`; `stop` → `{files: [str]}` (all parts, camera paths like `/DCIM/Camera01/VID_..._00_001.insv`).
  - `media_time` → `{media_ms: int}`.
  - `list` → `{files: [str]}`; `delete` (`files: [str]`) → `{deleted: [str], failed: [str]}`.
- udev rule: `SUBSYSTEM=="usb", ATTR{idVendor}=="2e1a", ATTR{idProduct}=="0002", MODE="0660", GROUP="plugdev"`.

- [ ] **Step 1: Write failing setup-file tests** in `test_setup_files.py`: `test_camera_udev_rule` (the rule file has vendor `2e1a`, product `0002`, `MODE="0660"`), `test_install_builds_camera_helper_when_sdk_present` (install.sh references `native/camera/build.sh` and `ORCHADOS_CAMERA_SDK` with default `/opt/orchados/insta360-camera-sdk`, and skips with a log line when the directory is missing).
- [ ] **Step 2: Run** `uv run pytest tests/test_setup_files.py -q` → FAIL.
- [ ] **Step 3: Write `orchados_camera.cpp`.** Start from the call sequence verified on the kit on 2026-12-21 (`DeviceDiscovery::GetAvailableDevices`, `Camera::Open`, the four settings calls in Global Constraints, `StartRecording`, `StopRecording().OriginUrls()`, `GetCameraMediaTime`, `SyncLocalTimeToCamera`, `GetCameraFilesList`, `DeleteCameraFile`, notification setters). Single thread for requests; notifications write through the same stdout mutex. Flush after each line. Exit 0 on stdin EOF after `Close()`.
- [ ] **Step 4: Write `build.sh <sdk-dir> [out-dir]`**: checks `include/camera/camera.h` and the ELF machine of `lib/libCameraSDK.so` against `uname -m` (refuse a mismatch), `g++ -std=c++14 -O2 -Wall`, copies the library, prints the out path.
- [ ] **Step 5: Hook into `install.sh`** after the recorder venv: if `${ORCHADOS_CAMERA_SDK:-/opt/orchados/insta360-camera-sdk}` exists, run build.sh into `/opt/orchados/camera`, install the udev rule, `udevadm control --reload`; else log "camera SDK not found; camera control off". Idempotent.
- [ ] **Step 6: Run** `uv run pytest tests/test_setup_files.py -q` → PASS.
- [ ] **Step 7: Build and smoke-test on the Pi** (SDK already at `~/camera-sdk/CameraSDK-2.1.8-*-gcc-arm-11.2-*`; copy it to `/opt/orchados/insta360-camera-sdk` with the owner's OK, it is a system path). Camera in control mode: `printf '{"id":1,"cmd":"connect"}\n{"id":2,"cmd":"status"}\n{"id":3,"cmd":"media_time"}\n' | /opt/orchados/camera/orchados-camera` → three `"ok": true` lines with model `Insta360 X4 Air`. Do not run `start` here.
- [ ] **Step 8: Commit** `kit-recorder: orchados-camera helper over the Insta360 Camera SDK`.

### Task 3: `camera.py`: helper link and camera monitor

**Files:**
- Create: `services/kit-recorder/src/orchados_recorder/camera.py`
- Modify: `services/kit-recorder/src/orchados_recorder/fakes.py` (fake helper), `services/kit-recorder/src/orchados_recorder/config.py` (`[camera]`), `services/kit-recorder/config/recorder.toml`
- Test: `services/kit-recorder/tests/test_camera.py`, `services/kit-recorder/tests/test_config.py`

**Interfaces:**
- Produces:
  - `def usb_camera_mode(sysfs: Path = Path("/sys/bus/usb/devices")) -> Literal["absent", "control", "transfer"]`.
  - `class HelperError(RuntimeError)`.
  - `class HelperLink`: `__init__(self, argv: list[str], timeout_s: float = 5.0, popen=subprocess.Popen)`; `call(self, cmd: str, **args) -> dict` (raises `HelperError` on `ok: false`, on timeout kills the process); `events(self) -> list[str]` (drains unsolicited events); `alive(self) -> bool`; `close(self) -> None`.
  - `@dataclass(frozen=True) class CameraInfo: model: str; serial: str; firmware: str`.
  - `@dataclass(frozen=True) class CameraStatus: recording: bool; battery_pct: int | None; on_adapter: bool | None; storage_ok: bool; free_bytes: int | None`.
  - `@dataclass(frozen=True) class ClockPair: gps_time_ns: int | None; mono_us: int; rtt_us: int; media_ms: int`.
  - `class CameraMonitor`: `__init__(self, config: CameraConfig, clock, link_factory: Callable[[], HelperLink], usb_mode: Callable[[], str] = usb_camera_mode)`; `poll(self, now_mono_us: int) -> list[tuple[str, str]]` (called from `Recorder.tick`; returns `(event_type, payload)` pairs for `events.csv`: `camera_lost`, `camera_regained`, `camera_stopped`); `state(self) -> CameraState`; `info(self) -> CameraInfo | None`; `status(self) -> CameraStatus | None`; `precheck_ok(self) -> bool`; `begin_recording(self) -> None` (prepare → sync_time → start; raises `HelperError`); `end_recording(self) -> list[str]` (stop; raises `HelperError`); `drain_pairs(self) -> list[ClockPair]`; `list_files(self) -> list[str]`; `delete(self, files: list[str]) -> tuple[list[str], list[str]]`; `clock_set_serials` property (serials whose clock this process set, persisted by Task 4).
  - `@dataclass class CameraConfig: enabled: bool = True; helper: Path = Path("/opt/orchados/camera/orchados-camera"); min_free_gb: int = 140; min_battery_pct: int = 30; pair_interval_s: float = 1.0; status_interval_s: float = 5.0`.
- Consumes: `CameraState` from Task 1; the helper protocol from Task 2.

- [ ] **Step 1: Write a fake helper** in `fakes.py`: `class FakeCameraHelper` (in-process object with the same `call`/`events`/`alive`/`close` surface as `HelperLink`, state: connected, recording, media clock advancing with the fake clock, battery, free bytes, files, `hang_next`, `crash`, `unplug()`/`replug()`), so recorder tests need no subprocess. Also a tiny script `tests/fake_helper.py` speaking the real JSON-lines protocol for `HelperLink` tests.
- [ ] **Step 2: Write failing tests** in `test_camera.py`:
  - `test_usb_mode_from_sysfs` (tmp tree with `idVendor`=`2e1a`, `idProduct`=`0002` → `"control"`, `1005` → `"transfer"`, none → `"absent"`).
  - `test_helper_link_roundtrip` (spawn `python -I tests/fake_helper.py`; `call("connect")["model"] == "Insta360 X4 Air"`).
  - `test_helper_hang_is_killed_and_restarted` (fake script sleeps on `status`; `call` raises `HelperError` after `timeout_s=0.5`; `alive()` false; the monitor's next poll after 2 s backoff creates a new link; backoff doubles to 60 s max and resets after 60 s alive).
  - `test_precheck_rules` (control + ok + free 141e9 + battery 31 → True; free 139e9 → False; battery 20 on adapter → True; battery 20 not on adapter → False; recording → False; transfer mode → False).
  - `test_begin_recording_order` (fake records calls: `prepare`, `sync_time` with `tz_offset_s` = the clock's local offset, `start`).
  - `test_pairs_once_a_second` (recording, 3 s of polls → 3 pairs; `rtt_us` from the clock around the call; `gps_time_ns` None while the fake clock is unlocked).
  - `test_camera_unplug_events` (unplug while recording → `camera_lost`; replug → `camera_regained`; helper event `capture_stopped` → `("camera_stopped", "capture_stopped")`).
  - `test_config_camera_section` in `test_config.py` (keys `enabled`, `helper`, `min_free_gb`, `min_battery_pct`; unknown key refused).
- [ ] **Step 3: Run** `uv run pytest tests/test_camera.py tests/test_config.py -q` → FAIL.
- [ ] **Step 4: Implement** `camera.py` and the `[camera]` config (extend `_SCHEMA`, `Config.camera: CameraConfig`, defaults in `config/recorder.toml`). `HelperLink` reads stdout on a daemon thread into a queue (replies by id, events separately). `poll` does: USB mode every 2 s, connect when control mode appears, status every 5 s, a pair every second while recording.
- [ ] **Step 5: Run** the same command → PASS.
- [ ] **Step 6: Commit** `kit-recorder: camera monitor and helper link`.

### Task 4: Recorder integration (pre-check, start, pairs, stop, late stop)

**Files:**
- Modify: `services/kit-recorder/src/orchados_recorder/recorder.py`, `health.py`, `session.py`, `cli.py`, `fakes.py` (`FakeRig` gets a camera)
- Test: `services/kit-recorder/tests/test_recorder.py`, `services/kit-recorder/tests/test_health.py`

**Interfaces:**
- Consumes: `CameraMonitor` (Task 3), Task 1 protocol.
- Produces: `Deps.camera: CameraMonitor | None = None`; `Snapshot.camera_ok: bool | None` (None: no camera monitor → item not evaluated, passes); `SessionWriter.video_dir -> Path` (`<session>/video/`, created on demand); `SessionWriter.append_camera_pair(pair: ClockPair) -> None` (writes the header on first use, line-buffered + periodic fsync with the gnss file); `write_camera_record(dir: Path, doc: dict) -> None` (atomic, refuses to overwrite); `CAMERA_RECORD_SCHEMA = "orchados.kit_camera/1"`; state file `<ssd>/kit-camera-state.json` (`{"clock_set": {serial: iso_time}}`) written atomically when `sync_time` succeeds; Task 5 reads it. (Not under `<ssd>/camera/`: that folder holds hand-copied clips.)

- [ ] **Step 1: Write failing tests** in `test_recorder.py` (use `FakeRig` with the fake camera):
  - `test_camera_precheck_fails_without_camera` (no camera, start without override → `PRECHECK_FAILED`, `precheck_fail & 0x20`).
  - `test_camera_skipped_starts_without_camera` (override 0x20 → OK; no `video/camera_clock.csv`; `gnss/session.json` `precheck_overrides` contains `"camera"`).
  - `test_start_starts_camera` (camera ready → OK; fake saw `prepare, sync_time, start`; `events.csv` has `camera_started`; status `camera_state` 2).
  - `test_camera_start_failure_refuses_session` (fake `start` errors → `PRECHECK_FAILED`, no session folder, camera bit set).
  - `test_pairs_written` (10 s recording → 10 rows in `video/camera_clock.csv`, header exact).
  - `test_camera_unplug_mid_session_resumes_pairs` (unplug 3 s, replug; `camera_lost`, `camera_regained` in events; rows resume; `alerts & 0x80` only while the fake reports not recording; recording never stopped by the recorder).
  - `test_camera_stopped_alert` (helper event `temperature_high` + status recording false → `camera_stopped,temperature_high`, alert 0x80 stays until session end).
  - `test_stop_writes_camera_record` (stop → `video/camera_record.json` with `schema`, `session_id`, `camera.serial`, `settings.resolution == "7680_3840_30"`, `settings.lens == "pano"`, `files` from the fake, `start_command_gps_ns`, `stop_command_gps_ns`, `clock_state_at_start`, `source == "kit"`, `late_stop == false`).
  - `test_stop_failure_writes_pending_then_late_stop` (camera unplugged at stop → session closes `command`, `camera_stop_failed` event, `video/camera_pending.json` exists, no record; replug while idle and fake still recording → recorder calls `stop`, writes record with `late_stop: true`, removes pending, appends `camera_late_stop` to that session's `events.csv`).
  - `test_start_refused_while_transfer_runs` (stub transfer busy → `BUSY`).
  - In `test_health.py`: `test_camera_check_in_precheck` (`camera_ok=False` → `Check.CAMERA`; `None` → not failing).
- [ ] **Step 2: Run** `uv run pytest tests/test_recorder.py tests/test_health.py -q` → FAIL.
- [ ] **Step 3: Implement.** `_start`: evaluate with the camera, then after the session folder exists and before `bag.start`, call `camera.begin_recording()` unless `CAMERA` is in overrides; on `HelperError` remove the just-created session folder (`writer.abandon()`) and return `PRECHECK_FAILED` with the camera bit set in `precheck_fail`. `tick`: `camera.poll()` events go to `_event`; pairs go to `append_camera_pair`; status fields from `camera.state()/status()`. `_stop`: `end_recording()` before closing the writer; on error write pending + `camera_stop_failed`. Late stop handled in `tick` while idle: pending files found under `<ssd>/sessions/*/video/camera_pending.json` with the same serial. `cli.cmd_run` builds the `CameraMonitor` when `[camera] enabled` and the helper exists.
- [ ] **Step 4: Run** the same command → PASS; then `uv run pytest -q` → PASS.
- [ ] **Step 5: Commit** `kit-recorder: start and stop the kit camera with the session, log clock pairs`.

### Task 5: `transfer.py`: "Kayıtları aktar"

**Files:**
- Create: `services/kit-recorder/src/orchados_recorder/transfer.py`
- Modify: `services/kit-recorder/src/orchados_recorder/recorder.py` (command dispatch, status fields, delete queue on reconnect)
- Test: `services/kit-recorder/tests/test_transfer.py`

**Interfaces:**
- Consumes: `CameraMonitor.list_files/delete/state`, `usb_camera_mode`, `TransferState`, `TransferError`, `<ssd>/kit-camera-state.json` (Task 4), `camera_record.json`.
- Produces:
  - `def find_card_partition(sysfs_block: Path = Path("/sys/block")) -> Path | None` (the `/dev/sdX1` whose USB parent is `2e1a:1005`).
  - `@dataclass(frozen=True) class PlannedFile: session_id: str; camera_path: str; size: int`.
  - `def plan_transfer(ssd_root: Path, card_root: Path) -> list[PlannedFile]` (kit-recorded files from `camera_record.json` not yet verified in `transfer.json`, plus manual matches per spec §5; continuation parts `_00_002…` follow their first part).
  - `def match_manual(sessions: list[SessionWindow], files: list[str], clock_set: dict[str, str], serial: str | None) -> dict[str, list[str]]`; `@dataclass(frozen=True) class SessionWindow: session_id: str; start_local: datetime; stop_local: datetime`. File start time parsed from `VID_YYYYMMDD_HHMMSS_00_NNN.insv` (camera local time).
  - `class VideoTransfer`: `__init__(self, ssd_root: Path, mount: Callable[[Path, Path], None], umount: Callable[[Path], None], card_finder=find_card_partition, usb_mode=usb_camera_mode, clock=...)`; `begin(self) -> Result` (`OK`, `BUSY`, `SD_MISSING`); `step(self) -> None` (called from the tick; does at most ~1 s of copying per call or runs on its own worker thread, implementer's choice, but state reads must be thread-safe); `state`, `error`, `done_mib`, `total_mib`; `pending_deletes(self) -> dict[str, list[str]]` (camera path → session); `mark_deleted(self, deleted: list[str]) -> None`.
  - `transfer.json` per session: `{"schema": "orchados.kit_video_transfer/1", "files": [{"name", "camera_path", "bytes", "sha256", "copied_at", "verified_at", "deleted_at"}]}` (rewritten atomically as files progress; this file is the transfer log, `camera_record.json` stays immutable).
  - For manual sessions the transfer writes `video/camera_record.json` with `source: "manual"`, `match: {file_start_local, session_start_local, session_stop_local, clock_set_at}`.
- Mount: `mount -t exfat -o ro,noexec,nosuid,nodev <part> /run/orchados/camera-card`; umount after `done` or `error`.

- [ ] **Step 1: Write failing tests** in `test_transfer.py` (tmp dirs as card and SSD; fake mount = no-op on an existing folder; fake camera for deletes):
  - `test_plan_kit_files` (record lists two parts → both planned; `.lrv` not planned).
  - `test_manual_match_window` (session 10:00–10:40; files at 09:56 → matched, 09:54 → not, 10:20 → matched to the nearer start when two sessions overlap; no `clock_set` for the serial → nothing matched).
  - `test_foreign_files_untouched` (a file at 12:00 with no session → not planned, never in `pending_deletes`).
  - `test_copy_and_verify` (files copied to `sessions/<id>/video/<name>`, `transfer.json` has matching sha256 and `verified_at`; status goes 1→2→3→4; `done_mib == total_mib`).
  - `test_verify_mismatch` (corrupt the SSD copy between copy and verify via a hook → `VERIFY_FAILED`, file not in pending deletes, copy removed).
  - `test_transfer_resumes_after_unplug` (card folder vanishes mid-file → partial removed, `COPY_FAILED`; `begin()` again → only the remaining file copied).
  - `test_transfer_refuses_when_ssd_short` (free − total < 20 GiB → `SSD_FULL` before any copy).
  - `test_mode_timeout` (no transfer-mode card for 600 s → `MODE_TIMEOUT`).
  - `test_delete_after_return_to_control` (after `done`, camera appears in control mode → `delete` called with the video and its `.lrv`, `deleted_at` set; delete failure keeps the item; `pending_delete` count in status).
  - `test_transfer_refused_while_recording` and `test_transfer_busy` (`ALREADY_RECORDING`, `BUSY`).
- [ ] **Step 2: Run** `uv run pytest tests/test_transfer.py -q` → FAIL.
- [ ] **Step 3: Implement** `transfer.py` and the recorder wiring (`TransferVideo` → `transfer.begin()`; tick drives `step()`; on camera `READY` with pending deletes call `camera.delete`).
- [ ] **Step 4: Run** `uv run pytest -q` → PASS.
- [ ] **Step 5: Commit** `kit-recorder: copy session videos from the camera card to the SSD on command`.

### Task 6: Pipeline `camera_clock` sync

**Files:**
- Create: `services/pipeline/src/orchados_pipeline/insv_meta.py`
- Modify: `services/pipeline/src/orchados_pipeline/sync.py`, `models.py` (`ClockModel`), `video.py` (`layout_parts`), `frames.py`, `params.py` (`SyncParams`), `services/pipeline/README.md`
- Test: `services/pipeline/tests/test_sync_camera_clock.py`

**Interfaces:**
- Produces:
  - `def first_timestamp_ms(path: Path) -> float | None` in `insv_meta.py`: runs `ins_meta_dump` (path from env `ORCHADOS_INSV_META`, else `native/ins_meta_dump/build/ins_meta_dump`), skips non-JSON lines (the SDK logs a line first), returns `first_timestamp_ms / 1000` (the field is µs despite its name; measured 2026-12-21); None when the tool or file is missing.
  - `def fit_camera_clock(pairs: list[tuple[int, int, int]], rtt_quantile: float) -> ClockFit` (pairs `(gps_time_ns, rtt_us, media_ms)`; reuses `fit_clock` with `camera_s = media_ms / 1000`).
  - `ClockModel.method` literal gains `"camera_clock"`; new optional fields `part_starts_camera_s: dict[str, float] | None = None`, `camera_pairs: int = 0`.
  - `layout_parts(session_dir, files, starts: dict[str, float] | None = None)`: with `starts`, each part's `start_camera_s` is `starts[rel]`; otherwise back to back as today.
  - `SyncParams`: `camera_rtt_quantile: float = 0.3`, `camera_qr_max_diff_ms: float = 50.0`.
- Camera time axis for `camera_clock`: `camera_s = (media_ms − first_ts_ms_of_part1) / 1000`; part k starts at `(first_ts_ms_k − first_ts_ms_1)/1000`; `offset_ns` = fitted GPS at `media = first_ts_ms_1`; `scan_start_camera_s = 0`, `scan_end_camera_s` = end of the last part.

- [ ] **Step 1: Write failing tests** with synthetic data (no SDK: monkeypatch `first_timestamp_ms`):
  - `test_fit_uses_low_rtt_pairs` (100 pairs on a line with drift −11 ppm, 30 % with 2 ms RTT and exact, the rest with 30 ms RTT and +15 ms bias → residual < 1 ms, drift within 1 ppm).
  - `test_camera_clock_preferred_over_qr` (session with `video/camera_clock.csv` and meta → `method == "camera_clock"`, QR scan not called).
  - `test_falls_back_to_qr` (no csv / all `gps_time_ns` empty / meta None → QR path as today).
  - `test_parts_with_gap` (two parts, second first_ts 2.5 s after the end of the first → `part_starts_camera_s` reflects the gap; frames for part 2 map to the right GPS time; a warning mentions the > 50 ms difference from back-to-back layout).
  - `test_camera_vs_qr_warning` (both present, 80 ms apart → warning; 20 ms → none).
  - `test_insv_meta_skips_log_line` (fake tool printing `V3Reader::ReadHeader: ...` then JSON → value parsed).
- [ ] **Step 2: Run** `cd services/pipeline && uv run pytest tests/test_sync_camera_clock.py -q` → FAIL.
- [ ] **Step 3: Implement**; `frames.compute_selection` passes `clock.part_starts_camera_s` to `layout_parts`.
- [ ] **Step 4: Run** `uv run pytest -q` → PASS (existing QR tests unchanged).
- [ ] **Step 5: Commit** `pipeline: camera_clock sync from the kit's clock pairs`.

### Task 7: Field app

**Files:**
- Modify: `apps/field/lib/features/gnss/protocol/gnss_status.dart`, `gnss_command.dart`, `command_result.dart`, `fake_gnss_logger.dart`, `gnss_logger.dart`, `ble_gnss_logger.dart`
- Modify: `apps/field/lib/features/checklist/precheck_screen.dart`, `apps/field/lib/features/session/session_controller.dart`, `session_screen.dart`, `kit_alert_bell.dart`
- Create: `apps/field/lib/features/transfer/video_transfer_screen.dart`
- Test: `apps/field/test/unit/kit_protocol_vectors_test.dart`, `gnss_protocol_test.dart`, `apps/field/test/widget/kit_precheck_test.dart`, `session_screen_test.dart`, new `apps/field/test/widget/video_transfer_test.dart`

**Interfaces:**
- Consumes: Task 1 wire format and vectors.
- Produces: `KitCheck.camera(0x20, 'camera', 'Kamera')`, `overridableMask = 0x27`; `KitAlert.camera(0x80, 'Kamera kaydetmiyor')`; `CommandResult.busy(11, 'Aktarım sürüyor')`; `KitStatus` fields `cameraState` (enum `KitCamera { absent, ready, recording, transferMode, error }`), `cameraBatteryPct` (null for 255), `cameraFreeGib`, `transferState` (enum `KitTransfer { none, waitingMode, copying, verifying, done, error }`), `transferError`, `transferDoneMib`, `transferTotalMib`, `pendingDelete`; decoder accepts 77 bytes (fields at defaults: camera absent) and 93; `final class TransferVideo extends GnssCommand` (op 0x04); `GnssLogger.transferVideo() -> Future<CommandResult>`.
- Session rule: `bool usesKitCamera(KitStatus k)` = kit present, `camera` not in `overrides`, and `clock` not in `overrides` at start. When true: no QR buttons; the boundary/coverage step unlocks without `startQrShown`; stop button active without `endQrShown`; `session_start` data gets `camera: 'kit'`, else `'qr'`.

- [ ] **Step 1: Write failing tests**: vectors test runs the new cases; `gnss_protocol_test`: `transferVideo` encodes `[0x04, seq]`, 77-byte status decodes with `cameraState == KitCamera.absent`; `kit_precheck_test`: camera row shows "Kontrol kipinde, 155 GB boş, pil %89", failing row offers "Atla", the manual "Kamera kayıtta" switch is hidden when a kit recorder is connected (kept for ESP32); `session_screen_test`: with kit camera no QR buttons and stop enabled, with camera overridden the QR flow as today, with clock overridden QR shown; `video_transfer_test`: waiting-mode text "Kamerada USB kipi olarak Dosya aktarımı'nı seçin", progress "1,0 / 15,6 GB", done text "Kamerayı yeniden Android ile kontrol kipine alın", power note "Aktarım ~30 dk sürer; kiti şarja takılıyken çalıştırın", button disabled while recording.
- [ ] **Step 2: Run** in the `mobile` devcontainer or CI: `cd apps/field && flutter test` → FAIL (there is no Flutter on the dev laptop; push the branch and use the CI job, or open the devcontainer).
- [ ] **Step 3: Implement**; the transfer screen is reached from the kit panel (`gnss_panel.dart`) with a "Kayıtları aktar" button visible when a kit recorder is connected and not recording. `visit_log.equipment.camera_serial` stays as today (the serial is in `video/camera_record.json`; no BLE field for it).
- [ ] **Step 4: Run** `flutter analyze && flutter test` → PASS.
- [ ] **Step 5: Commit** `field: kit camera pre-check, QR only as fallback, video transfer screen`.

### Task 8: Docs and on-kit verification

**Files:**
- Modify: `services/kit-recorder/README.md` (camera section: SDK copy, build, udev, config, transfer), `docs/tarama-kiti.md` ("Zaman senkronizasyonu" step 3, "Sahadan merkeze iş akışı"), `docs/kullanim-kilavuzu.md` (saha personeli: QR only when the camera is skipped; "Kayıtları aktar"), `docs/plan.md` (progress line), `CLAUDE.md` (kit-recorder command table: `orchados-camera` smoke test line)

- [ ] **Step 1: Write the docs** (Turkish) for the behaviour built in Tasks 1–7.
- [ ] **Step 2: Deploy to the Pi** (`git archive HEAD services/kit-recorder | ssh orchados-kit 'tar -x -C ~/orchadOS'`, then `sudo setup/install.sh --skip-lidar-driver`) **only after the owner says yes**: it changes the running service.
- [ ] **Step 3: Run the on-kit checks with the owner** (camera in control mode, external power): (a) 10-minute session from the phone with QR also shown → `camera_record.json`, ~600 rows in `camera_clock.csv`; (b) pull the camera cable for 10 s mid-session and plug back → recording continues, `camera_lost/regained`; (c) power-cycle the camera while idle → reconnects in control mode; (d) "Kayıtları aktar" → files on the SSD, sha256 verified, deleted from the card after switching back; (e) pipeline on that session: `camera_clock` vs QR ≤ 50 ms, which pins the meaning of `first_timestamp`. Record the numbers in `services/kit-recorder/README.md`.
- [ ] **Step 4: Commit** `docs: kit camera control and video transfer`.
