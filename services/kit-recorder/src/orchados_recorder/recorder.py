"""The recorder core: commands, session files, health and the status message.

Pure Python over thin adapters (clock, receiver transport, LiDAR monitor, ros2
bag, SSD probe), so the whole behaviour runs on fakes in the tests. The
service calls `pump()` often (receiver bytes), `tick()` once a second (health,
status) and `handle_command()` for every BLE write. Not thread-safe: the
caller serialises the calls.

Behaviour: docs/arayuzler.md, "Kit kaydedicisi (Raspberry Pi)".
"""

from __future__ import annotations

import json
import logging
import re
import shutil
import threading
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from . import __version__
from .camera import CameraMonitor, HelperError
from .clock import ClockState, classify_clock, pps_anchor
from .gpstime import gps_ns_to_unix_ns, unix_ns_to_gps_ns
from .health import LiveHealth, Snapshot, precheck_failures
from .lidar import BagRecorder, LidarMonitor, LidarSample
from .protocol import (
    STATUS_LEN,
    Alert,
    CameraState,
    Check,
    Flag,
    LidarModeCode,
    LidarState,
    MarkEvent,
    PpsState,
    Result,
    RxConfig,
    StartSession,
    Status,
    StopSession,
    TransferVideo,
    check_names,
    decode_command,
    encode_status,
)
from .receiver import RECEIVER_INFO, Receiver, Transport
from .session import (
    CAMERA_RECORD_SCHEMA,
    Anchor,
    SessionWriter,
    TimeStamp,
    append_event_row,
    load_camera_state,
    load_last_serial,
    recover_open_sessions,
    save_camera_state,
    session_dir,
    write_camera_record,
    write_json_atomic,
)
from .ssd import SsdStatus, probe_ssd
from .standby import MotorControl
from .thresholds import (
    BAG_RESTART_MAX_S,
    BAG_RESTART_MIN_S,
    BAG_RESTART_RESET_S,
    LIDAR_RATE_WINDOW_S,
    LIDAR_SILENT_S,
    PPS_LOST_S,
    SSD_LOW_GIB,
    SSD_MIN_FREE_START_GIB,
    SSD_STOP_MIB,
)
from .transfer import VideoTransfer
from .ubx import NavPvt

log = logging.getLogger(__name__)

RECORDING_SCHEMA = "orchados.lidar_recording/1"
# After a write error the SSD error flag stays up at least this long.
SD_ERROR_HOLD_S = 5
_US = 1_000_000
PENDING_SCAN_S = 5
VID_RE = re.compile(r"^VID_(\d{8})_(\d{6})_\d{2}_\d{3}\.insv$")

RX_CONFIG_CODES = {
    "pending": RxConfig.PENDING,
    "ok": RxConfig.OK,
    "no_response": RxConfig.NO_RESPONSE,
    "nak": RxConfig.NAK,
    "invalid_settings": RxConfig.INVALID,
}
LIDAR_MODE_CODES = {
    "unknown": LidarModeCode.UNKNOWN,
    "ok": LidarModeCode.OK,
    "wrong": LidarModeCode.WRONG,
}


@dataclass
class Deps:
    clock: Any  # SystemClock or FakeClock
    transport: Transport
    lidar: LidarMonitor
    bag: BagRecorder
    ssd_mount: Path
    probe_ssd: Callable[..., SsdStatus] = probe_ssd
    # Called with every NAV-PVT and its receive time (Unix ns): the chrony feed.
    pvt_sink: Callable[[NavPvt, int], None] | None = None
    receiver_timeout_s: float = 1.0
    # None: the L2 is left alone ([lidar] standby = false).
    motor: MotorControl | None = None
    # None: the kit does not drive the camera (no helper, or [camera] enabled = false).
    camera: CameraMonitor | None = None
    # Runs a blocking job off the tick (the late stop); the tests run it inline.
    run_in_background: Callable[[Callable[[], None]], None] = lambda fn: threading.Thread(
        target=fn, name="recorder-background", daemon=True
    ).start()
    # Seconds before a failed late stop (or camera delete) is tried again.
    late_stop_retry_s: int = 30
    # "Kayıtları aktar": None leaves transfer_video unsupported.
    transfer: VideoTransfer | None = None


def files_since(files: list[str], start_local: datetime | None) -> list[str]:
    """The first recording on the card that began at or after `start_local` (minus
    5 s of slack), as every file with its `VID_YYYYMMDD_HHMMSS` prefix: both
    lenses and the continuation parts. Names carry the camera's local time."""
    if start_local is None:
        return []
    groups: dict[str, list[str]] = {}
    for f in files:
        m = VID_RE.match(Path(f).name)
        if m:
            groups.setdefault(m.group(1) + m.group(2), []).append(f)
    limit = start_local - timedelta(seconds=5)
    for key in sorted(groups):
        if datetime.strptime(key, "%Y%m%d%H%M%S") >= limit:
            return sorted(groups[key], key=lambda f: Path(f).name)
    return []


def _version_tuple(version: str) -> tuple[int, int, int]:
    parts = [int(p) if p.isdigit() else 0 for p in version.split(".")[:3]] + [0, 0, 0]
    return parts[0], parts[1], parts[2]


class Recorder:
    def __init__(self, deps: Deps, version: str = __version__) -> None:
        self.deps = deps
        self.version = version
        self.clock = deps.clock
        self.receiver = Receiver(
            deps.transport, self._on_gnss_bytes, self._on_pvt, clock=deps.clock
        )

        self.writer: SessionWriter | None = None
        self.health: LiveHealth | None = None
        self.last_cmd_seq = 0
        self.last_cmd_result = int(Result.NONE)

        self.clock_state = ClockState.UNLOCKED
        self.clock_offset_us = 0
        self.pps_state = PpsState.NEVER_SEEN
        self.anchor: Anchor | None = None
        self.ssd = SsdStatus(present=False, free_mib=0, error=False)
        self._write_error_us: int | None = None
        self.precheck_fail = Check(0)

        self._lidar_window: deque[tuple[int, int, int, int]] = deque()  # start, end, pts, imu
        self._lidar_prev_us: int = deps.clock.now_mono_us()
        self.lidar_last_mono_us: int | None = None
        self.lidar_pps = 0.0
        self.imu_hz = 0.0

        # The last session's figures stay in the status after the stop (summary).
        self.overrides = Check(0)
        self.alerts = Alert(0)
        self.session_gnss_bytes = 0
        # Receiver bytes lost to a reconfiguration in this session (not in gnss.ubx).
        self.session_dropped_bytes = 0
        self._discarded_at_start = 0
        self.bag_bytes = 0
        self.gap_count = 0
        self.longest_gap_s = 0
        self._points_total = 0
        self._imu_total = 0
        self._session_locked = False
        self._session_meta: dict = {}
        # ros2 bag supervision: when the process (re)started, the next restart
        # time while it is dead, and how many restarts in a row came too soon.
        self._bag_started_us = 0
        self._bag_retry_us: int | None = None
        self._bag_quick_deaths = 0

        # The kit camera in this session: started with it, stopped by itself, and
        # the late stop of an earlier session whose camera would not stop.
        self._camera_session = False
        self._camera_stopped = False
        self._camera_meta: dict = {}
        self._camera_events: list[dict] = []
        self._late_job: dict | None = None
        self._late_result: tuple[list[str] | None, Exception | None] | None = None
        self._late_retry_us = 0
        self._pending_scan_us = 0
        # Transfer and camera deletes run off the tick (one job of each at a time).
        self._transfer_busy = False
        self._delete_busy = False
        self._delete_retry_us = 0
        self._saved_serial: str | None = None

        # Sessions this process stopped but could not close (SSD gone): their
        # stop_reason, written when the SSD is back.
        self._unclosed: dict[str, str] = {}

        self.receiver.configure(timeout_s=deps.receiver_timeout_s)
        self.deps.lidar.apply_mode()
        self._evaluate(write_test=True)

    # --- state ---------------------------------------------------------------

    @property
    def recording(self) -> bool:
        return self.writer is not None

    @property
    def session_id(self) -> str | None:
        return self.writer.session_id if self.writer else None

    def _now(self) -> TimeStamp:
        mono = self.clock.now_mono_us()
        gps = None
        if self.clock_state.locked:
            gps = unix_ns_to_gps_ns(self.clock.now_unix_ns())
        return TimeStamp(mono, gps)

    def _eval_clock(self) -> None:
        tracking = self.clock.tracking()
        pps = self.clock.pps_assert()
        now_unix = self.clock.now_unix_ns()
        now_mono = self.clock.now_mono_us()
        age_s = (now_unix - pps[0]) / 1e9 if pps else None
        self.clock_state = classify_clock(tracking, age_s)
        self.clock_offset_us = tracking.offset_us if tracking else 0
        if self.deps.camera is not None:
            # The camera's clock pairs use this state (no chronyc per pair).
            self.deps.camera.set_clock_locked(self.clock_state.locked)
        if pps is None:
            self.pps_state = PpsState.NEVER_SEEN
        elif age_s < PPS_LOST_S:
            self.pps_state = PpsState.LOCKED
        else:
            self.pps_state = PpsState.LOST
        if self.clock_state == ClockState.PPS:
            self.anchor = pps_anchor(pps[0], now_unix, now_mono)
        else:
            self.anchor = None

    def _add_lidar(self, s: LidarSample) -> None:
        start = min(self._lidar_prev_us, s.mono_us)
        self._lidar_prev_us = s.mono_us
        self._lidar_window.append((start, s.mono_us, s.points, s.imu_messages))
        horizon = s.mono_us - LIDAR_RATE_WINDOW_S * _US
        while self._lidar_window and self._lidar_window[0][1] <= horizon:
            self._lidar_window.popleft()
        if s.points > 0:
            self.lidar_last_mono_us = s.mono_us
        if self._lidar_window:
            begin = max(self._lidar_window[0][0], horizon)
            span_s = max((s.mono_us - begin) / _US, 1e-3)
            self.lidar_pps = sum(w[2] for w in self._lidar_window) / span_s
            self.imu_hz = sum(w[3] for w in self._lidar_window) / span_s
        if self.recording:
            self._points_total += s.points
            self._imu_total += s.imu_messages

    def _probe(self, write_test: bool) -> None:
        was_present = self.ssd.present
        self.ssd = self.deps.probe_ssd(self.deps.ssd_mount, write_test=write_test)
        if self.ssd.present and not was_present and self.deps.camera is not None:
            for serial, when in load_camera_state(self.deps.ssd_mount).items():
                self.deps.camera.clock_set_serials.setdefault(serial, when)
            if self.deps.camera.last_serial is None:
                self.deps.camera.last_serial = load_last_serial(self.deps.ssd_mount)
                self._saved_serial = self.deps.camera.last_serial
        if self.ssd.present and not was_present and not self.recording:
            # At start and whenever the SSD comes (back): the mount may come
            # after the service (fstab nofail), so this is not done only once.
            self._recover()
        if (
            write_test
            and self._write_error_us is not None
            and self.ssd.present
            and not self.ssd.error
            and self.clock.now_mono_us() - self._write_error_us >= SD_ERROR_HOLD_S * _US
        ):
            self._write_error_us = None

    def _recover(self) -> None:
        """Close the sessions left open on the SSD (power_loss, or the reason of a
        stop whose files could not be written)."""
        try:
            closed = recover_open_sessions(self.deps.ssd_mount, reasons=self._unclosed)
        except OSError as exc:
            log.warning("cannot look for open sessions: %s", exc)
            return
        for sid in closed:
            reason = self._unclosed.pop(sid, "power_loss")
            log.warning("session %s was left open; closed as %s", sid, reason)

    def _snapshot(self) -> Snapshot:
        now = self._now()
        return Snapshot(
            mono_us=now.mono_us,
            lidar_pps=self.lidar_pps,
            imu_hz=self.imu_hz,
            lidar_last_mono_us=self.lidar_last_mono_us,
            lidar_mode=self.deps.lidar.mode(),
            gnss_last_mono_us=self.receiver.last_rx_mono_us,
            rx_config=self.receiver.config_status,
            clock=self.clock_state,
            ssd=self.ssd,
            bag_bytes=self.bag_bytes if self.recording else 0,
            bag_alive=self.deps.bag.alive(),
            gps_ns=now.gps_ns,
            camera_ok=self.deps.camera.precheck_ok() if self.deps.camera is not None else None,
        )

    def _evaluate(self, write_test: bool) -> Snapshot:
        self._eval_clock()
        self._probe(write_test)
        snap = self._snapshot()
        self.precheck_fail = precheck_failures(snap)
        return snap

    # --- the service's loop --------------------------------------------------

    def pump(self) -> None:
        """Read the receiver; while recording its bytes go to gnss.ubx and the bag."""
        self.receiver.poll()
        self._count_dropped()

    def _count_dropped(self) -> None:
        if self.recording:
            self.session_dropped_bytes = self.receiver.discarded_bytes - self._discarded_at_start

    def tick(self) -> bytes:
        """Once a second: health, events, fsync; returns the status message."""
        self.receiver.retry_configure(timeout_s=self.deps.receiver_timeout_s)
        self.receiver.poll()
        self._count_dropped()
        sample = self.deps.lidar.drain()
        self._add_lidar(sample)
        if self.deps.motor is not None:
            self.deps.motor.update(sample, self.recording)
        if self.recording:
            self.bag_bytes = self.deps.bag.written_bytes(self.writer.lidar_dir)
        snap = self._evaluate(write_test=not self.recording)
        camera = self.deps.camera
        if (
            camera is not None
            and self.ssd.present
            and not self.recording
            and camera.last_serial is not None
            and camera.last_serial != self._saved_serial
        ):
            self._save_camera_state()
        if self.deps.transfer is not None:
            self._tick_transfer(snap)
        if self.recording:
            self._tick_recording(snap)
        elif self.deps.camera is not None:
            self._tick_camera_idle(snap)
        return self.status()

    def _tick_recording(self, snap: Snapshot) -> None:
        if not self.ssd.present or self.ssd.error:
            log.error("SSD gone or failing while recording; stopping")
            self._abort("ssd_lost")
            return
        if self.ssd.free_mib < SSD_STOP_MIB:
            log.error("SSD full; stopping")
            self._event("sd_error", "sd_full")
            self._stop("sd_full")
            return

        self.alerts, events = self.health.update(snap)
        self.gap_count = self.health.gap_count
        self.longest_gap_s = self.health.longest_gap_s
        # pps_lost / pps_regained: the clock's lock (PPS or USB time), docs/arayuzler.md.
        locked = self.clock_state.locked
        if locked != self._session_locked:
            self._session_locked = locked
            events.append(("pps_regained" if locked else "pps_lost", ""))
        if self._camera_session:
            events += self._camera_events_now()
        elif Check.CAMERA in self.overrides:  # a skipped item's alert stays up
            self.alerts |= Alert.CAMERA
        for event_type, payload in events:
            if not self._event(event_type, payload):
                return
        if self._camera_session:
            try:
                for pair in self.deps.camera.drain_pairs():
                    self.writer.append_camera_pair(pair)
            except OSError as exc:
                self._fail("camera_write", exc)
                return
        if not self._supervise_bag(snap.mono_us):
            return
        try:
            self.writer.maybe_fsync(snap.mono_us)
        except OSError as exc:
            self._fail("gnss_write", exc)

    def _tick_transfer(self, snap: Snapshot) -> None:
        """Hand the transfer's next unit of work, and the camera deletes that follow
        it, to a worker: the tick never waits for file copying or the helper."""
        transfer, camera = self.deps.transfer, self.deps.camera
        if transfer.active:
            if not self.ssd.present:
                transfer.request_abort()
            if not self._transfer_busy:
                self._transfer_busy = True
                self.deps.run_in_background(self._transfer_work)
            return
        if (
            camera is None
            or self._delete_busy
            or self.recording
            or snap.mono_us < self._delete_retry_us
            or camera.state() != CameraState.READY
            or not self.ssd.present
            or not transfer.pending_deletes()
        ):
            return
        self._delete_busy = True
        self.deps.run_in_background(self._delete_work)

    def _transfer_work(self) -> None:
        try:
            self.deps.transfer.step(budget_s=0.5)
        except Exception:
            log.exception("transfer step failed")
        finally:
            self._transfer_busy = False

    def _delete_work(self) -> None:
        """Delete the verified files (and their .lrv previews) from the camera.

        A file the camera no longer lists is gone from the card (deleted by hand):
        it is only marked, not sent to `delete`. An empty listing counts as a
        failed `list` and is tried again later."""
        camera, transfer = self.deps.camera, self.deps.transfer
        try:
            pending = transfer.pending_deletes()
            listed = set(camera.list_files())
            if pending and not listed:
                # Never read "all gone" from an empty listing: a busy camera or
                # an SDK quirk would leave every file on the card unmarked.
                raise HelperError("list: empty listing while deletes are pending")
            by_name = {Path(f).name: f for f in listed}
            gone = [p for p in pending if p not in listed and Path(p).name not in by_name]
            resolved = {
                p: p if p in listed else by_name[Path(p).name] for p in pending if p not in gone
            }
            wanted = list(resolved.values())
            for path in [*wanted, *gone]:
                stem = Path(path).with_suffix("")
                preview = stem.name.replace("VID_", "LRV_", 1).replace("_00_", "_01_", 1)
                for lrv in (f"{stem}.lrv", f"{stem.with_name(preview)}.lrv"):
                    if lrv in listed and lrv not in wanted:
                        wanted.append(lrv)
            deleted, failed = camera.delete(wanted) if wanted else ([], [])
            transfer.mark_deleted(gone + [p for p, r in resolved.items() if r in deleted])
            if failed:
                log.warning("the camera could not delete %d files", len(failed))
                self._delete_retry_us = self.clock.now_mono_us() + self.deps.late_stop_retry_s * _US
        except HelperError as exc:
            log.warning("camera delete failed: %s", exc)
            self._delete_retry_us = self.clock.now_mono_us() + self.deps.late_stop_retry_s * _US
        finally:
            self._delete_busy = False

    def _camera_events_now(self) -> list[tuple[str, str]]:
        """The monitor's events for the session; also sets the camera alert."""
        camera = self.deps.camera
        events = camera.poll(self.clock.now_mono_us())
        for event_type, payload in events:
            if event_type == "camera_stopped":
                self._camera_stopped = True
            self._camera_events.append(
                {"type": event_type, "payload": payload, "mono_us": self.clock.now_mono_us()}
            )
        if self._camera_stopped or camera.state() != CameraState.RECORDING:
            self.alerts |= Alert.CAMERA
        return events

    def _tick_camera_idle(self, snap: Snapshot) -> None:
        """No session: drop what the monitor queued and settle the sessions whose
        camera would not stop (docs/arayuzler.md, camera_pending.json).

        Camera recording and the newest pending of its serial never saw it idle:
        stop it (late stop). Camera idle: mark every pending of its serial as
        seen idle (a later recording is not ours) and find the files by `list`.
        """
        camera = self.deps.camera
        camera.poll(snap.mono_us)
        camera.drain_pairs()
        self._finish_late_stop()
        info = camera.info()
        state = camera.state()
        if (
            self._late_job is not None
            or snap.mono_us < self._late_retry_us
            or snap.mono_us < self._pending_scan_us
            or state not in (CameraState.RECORDING, CameraState.READY)
            or info is None
            or not self.ssd.present
        ):
            return
        self._pending_scan_us = snap.mono_us + PENDING_SCAN_S * _US
        pendings = self._pendings(info.serial)
        if not pendings:
            return
        job = {"info": info, "resolution": camera.resolution, "stop": self._now()}
        if state == CameraState.RECORDING:
            path, pending = pendings[0]
            if pending.get("seen_idle"):
                return
            job.update(kind="stop", items=[(path, pending)])
            log.warning("camera is still recording session %s; stopping it", pending["session_id"])
            work = self._late_stop_work
        else:
            for path, pending in pendings:
                pending["seen_idle"] = True
                try:
                    write_json_atomic(path, pending)
                except OSError as exc:
                    log.warning("cannot update %s: %s", path, exc)
            job.update(kind="list", items=pendings)
            log.warning("camera is idle; finding the files of %d unstopped sessions", len(pendings))
            work = self._late_list_work
        self._late_job = job
        self.deps.run_in_background(work)
        self._finish_late_stop()

    def _pendings(self, serial: str) -> list[tuple[Path, dict]]:
        """The pending files of this camera, newest session first."""
        found = []
        sessions = Path(self.deps.ssd_mount) / "sessions"
        for path in sessions.glob("*/video/camera_pending.json"):
            try:
                pending = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue
            if (path.parent / "camera_record.json").exists():
                # Settled already; the pending outlived it (a crash in between).
                try:
                    path.unlink()
                except OSError as exc:
                    log.warning("cannot remove %s: %s", path, exc)
                continue
            if isinstance(pending, dict) and pending.get("camera_serial") == serial:
                pending.setdefault("session_id", path.parent.parent.name)
                found.append((path, pending))
        found.sort(key=lambda item: self._pending_start_unix_ns(item[1]) or 0, reverse=True)
        return found

    @staticmethod
    def _pending_start_unix_ns(pending: dict) -> int | None:
        """The session's camera start, Unix ns: `start_unix_ns`, or from the GPS
        time in pendings written before that field."""
        unix_ns = pending.get("start_unix_ns")
        if isinstance(unix_ns, int):
            return unix_ns
        gps_ns = pending.get("start_gps_ns")
        return gps_ns_to_unix_ns(gps_ns) if isinstance(gps_ns, int) else None

    def _late_stop_work(self) -> None:
        """Off the tick: the stop command can take seconds."""
        try:
            self._late_result = (self.deps.camera.end_recording(), None)
        except HelperError as exc:
            self._late_result = (None, exc)

    def _late_list_work(self) -> None:
        try:
            files = self.deps.camera.list_files()
            if not files:  # never settle a session from an empty listing
                raise HelperError("list: empty listing")
            self._late_result = (files, None)
        except HelperError as exc:
            self._late_result = (None, exc)

    def _finish_late_stop(self) -> None:
        job, result = self._late_job, self._late_result
        if job is None or result is None:
            return
        self._late_job, self._late_result = None, None
        files, error = result
        if error is not None:
            log.error("late camera %s failed: %s", job["kind"], error)
            self._late_retry_us = self.clock.now_mono_us() + self.deps.late_stop_retry_s * _US
            return
        for path, pending in job["items"]:
            if job["kind"] == "stop":
                self._write_late_record(job, path, pending, files)
            else:
                start = self._local_time(self._pending_start_unix_ns(pending))
                self._write_late_record(job, path, pending, files_since(files, start))

    def _local_time(self, unix_ns: int | None) -> datetime | None:
        """The camera's local time (the Pi sets it) of a Unix time."""
        if unix_ns is None:
            return None
        utc = datetime.fromtimestamp(unix_ns / 1e9, UTC).replace(tzinfo=None)
        return utc + timedelta(seconds=self.clock.utc_offset_s())

    def _write_late_record(self, job: dict, path: Path, pending: dict, files: list[str]) -> None:
        late = job["kind"] == "stop"
        session = path.parent.parent
        try:
            meta = json.loads((session / "gnss" / "session.json").read_text(encoding="utf-8"))
            clock_state = meta.get("clock_state_at_start", "unlocked")
        except (OSError, ValueError):
            clock_state = "unlocked"
        doc = self._camera_record(
            pending.get("session_id", session.name),
            job["info"],
            job["resolution"],
            files,
            pending.get("start_gps_ns"),
            job["stop"].gps_ns if late else None,
            clock_state,
            pending.get("events", []),
        )
        doc.update(stop_failed=True, late_stop=late, resolved_by="stop" if late else "list")
        try:
            write_camera_record(path.parent, doc)
            if late:
                append_event_row(
                    session / "gnss" / "events.csv",
                    "camera_late_stop",
                    ",".join(files),
                    job["stop"],
                    self.anchor,
                )
            path.unlink()
        except OSError as exc:
            log.error("cannot write the camera record for %s: %s", session.name, exc)
            return
        log.warning(
            "camera record of %s settled by %s: %d files",
            session.name,
            doc["resolved_by"],
            len(files),
        )

    @staticmethod
    def _camera_record(
        session_id, info, resolution, files, start_gps_ns, stop_gps_ns, clock_state, events
    ) -> dict:
        return {
            "schema": CAMERA_RECORD_SCHEMA,
            "session_id": session_id,
            "camera": {"model": info.model, "serial": info.serial, "firmware": info.firmware},
            "settings": {"resolution": resolution, "lens": "pano"},
            "start_command_gps_ns": start_gps_ns,
            "stop_command_gps_ns": stop_gps_ns,
            "files": list(files),
            "events": events,
            "clock_state_at_start": clock_state,
            "stop_failed": False,
            "late_stop": False,
            "source": "kit",
        }

    def _save_camera_state(self) -> None:
        try:
            camera = self.deps.camera
            save_camera_state(self.deps.ssd_mount, camera.clock_set_serials, camera.last_serial)
            self._saved_serial = camera.last_serial
        except OSError as exc:
            log.warning("cannot write the camera state file: %s", exc)

    def _supervise_bag(self, now_us: int) -> bool:
        """Restart a dead `ros2 bag` with a growing wait (a new folder each time:
        bag.1/, bag.2/, ...). False if the session stopped (events.csv failed)."""
        bag = self.deps.bag
        if bag.alive():
            return True
        if self._bag_retry_us is None:  # just found dead
            if now_us - self._bag_started_us >= BAG_RESTART_RESET_S * _US:
                self._bag_quick_deaths = 0
            wait_s = min(BAG_RESTART_MAX_S, BAG_RESTART_MIN_S * 2**self._bag_quick_deaths)
            self._bag_quick_deaths += 1
            self._bag_retry_us = now_us + wait_s * _US
            log.error("ros2 bag is not running; restarting it in %s s", wait_s)
            return True
        if now_us < self._bag_retry_us:
            return True
        self._bag_retry_us = None
        self._bag_started_us = now_us
        try:
            name = bag.restart(self.writer.lidar_dir)
        except OSError as exc:
            log.error("cannot restart ros2 bag: %s", exc)
            return True
        log.warning("ros2 bag restarted into lidar/raw/%s/", name)
        return self._event("lidar_bag_restart", name)

    # --- receiver callbacks --------------------------------------------------

    def _on_gnss_bytes(self, data: bytes) -> None:
        if self.writer is None:
            return
        try:
            self.writer.append_gnss(data)
        except OSError as exc:
            self._fail("gnss_write", exc)
            return
        self.session_gnss_bytes = self.writer.gnss_bytes
        try:
            self.deps.lidar.publish_ubx(data)
        except Exception as exc:  # the bag copy must never stop gnss.ubx
            log.warning("cannot publish UBX to the bag: %s", exc)

    def set_connected(self, connected: bool) -> None:
        """Whether the phone is connected (subscribed to the status)."""
        if self.deps.motor is not None:
            self.deps.motor.set_connected(connected, self.clock.now_mono_us())

    def _on_pvt(self, pvt: NavPvt, rx_unix_ns: int) -> None:
        if self.deps.pvt_sink is not None:
            try:
                self.deps.pvt_sink(pvt, rx_unix_ns)
            except Exception as exc:
                log.debug("pvt sink failed: %s", exc)

    # --- commands ------------------------------------------------------------

    def handle_command(self, data: bytes) -> None:
        cmd, seq, result = decode_command(bytes(data))
        self.last_cmd_seq = seq if seq is not None else 0
        if result == Result.OK:
            if isinstance(cmd, StartSession):
                result = self._start(cmd)
            elif isinstance(cmd, StopSession):
                result = self._stop_command()
            elif isinstance(cmd, MarkEvent):
                result = self._mark(cmd)
            elif isinstance(cmd, TransferVideo):
                result = self._transfer_command()
        self.last_cmd_result = int(result)
        log.info("command %s seq %s -> %s", type(cmd).__name__, seq, Result(result).name)

    def _transfer_command(self) -> Result:
        if self.deps.transfer is None:
            return Result.UNKNOWN_OPCODE
        if self.recording:
            return Result.ALREADY_RECORDING
        if not self.ssd.present:
            return Result.SD_MISSING
        if self._delete_busy:
            return Result.BUSY
        return self.deps.transfer.begin()

    def _start(self, cmd: StartSession) -> Result:
        if self.recording:
            return Result.ALREADY_RECORDING
        if self.deps.transfer is not None and self.deps.transfer.active:
            return Result.BUSY
        if self.deps.motor is not None:
            self.deps.motor.request(self.clock.now_mono_us())
        self.deps.lidar.apply_mode()
        snap = self._evaluate(write_test=True)
        if not self.ssd.present:
            return Result.SD_MISSING
        if self.ssd.free_mib < SSD_MIN_FREE_START_GIB * 1024:
            return Result.SD_FULL
        if self.ssd.error:
            return Result.SD_ERROR
        failing = precheck_failures(snap)
        if failing & ~Check(cmd.override_mask):
            return Result.PRECHECK_FAILED
        camera_skipped = Check.CAMERA in Check(cmd.override_mask) & failing
        if self.deps.camera is not None and not camera_skipped:
            # A camera delete or late stop/list holds the helper: try again shortly.
            self._finish_late_stop()
            if self._delete_busy or self._late_job is not None:
                return Result.BUSY
        if session_dir(self.deps.ssd_mount, cmd.session_id).exists():
            return Result.SESSION_EXISTS

        overrides = Check(cmd.override_mask) & failing
        start = self._now()
        receiver = dict(RECEIVER_INFO, config_status=self.receiver.config_status)
        try:
            writer = SessionWriter.create(
                self.deps.ssd_mount,
                cmd.session_id,
                cmd.parcel_id,
                receiver=receiver,
                recorder_version=self.version,
                overrides=check_names(overrides),
                clock_state=self.clock_state.value,
                start=start,
                anchor=self.anchor,
            )
        except FileExistsError:
            return Result.SESSION_EXISTS
        except OSError as exc:
            log.error("cannot create the session: %s", exc)
            self._write_error_us = start.mono_us
            return Result.SD_ERROR

        camera_started = False
        if self.deps.camera is not None and Check.CAMERA not in overrides:
            camera_start = self._now()
            camera_start_unix_ns = self.clock.now_unix_ns()
            try:
                self.deps.camera.begin_recording()
            except HelperError as exc:
                log.error("cannot start the camera: %s; the session is not opened", exc)
                writer.abandon()
                shutil.rmtree(writer.dir, ignore_errors=True)
                self.precheck_fail |= Check.CAMERA
                return Result.PRECHECK_FAILED
            finally:
                self._save_camera_state()
            self.deps.camera.drain_pairs()  # none from an earlier recording
            camera_started = True
            self._camera_meta = {
                "info": self.deps.camera.info(),
                "resolution": self.deps.camera.resolution,
                "start_gps_ns": camera_start.gps_ns,
                "start_unix_ns": camera_start_unix_ns,
            }
            # Until camera_record.json is written: a power cut or a crash leaves
            # this, and the late stop or `list` settles it (docs/arayuzler.md).
            try:
                self._write_pending(writer, [])
            except OSError as exc:
                log.error("cannot write camera_pending.json: %s", exc)

        self.writer = writer
        self._camera_session = camera_started
        self._camera_stopped = False
        self._camera_events = []
        self.health = LiveHealth(start.mono_us)
        self.overrides = overrides
        self.alerts = Alert(0)
        self.session_gnss_bytes = 0
        self.session_dropped_bytes = 0
        self._discarded_at_start = self.receiver.discarded_bytes
        self.bag_bytes = 0
        self.gap_count = 0
        self.longest_gap_s = 0
        self._points_total = 0
        self._imu_total = 0
        self._session_locked = self.clock_state.locked
        self._session_meta = {
            "session_id": cmd.session_id,
            "parcel_id": cmd.parcel_id,
            "start_gps_ns": start.gps_ns,
            "clock_state_at_start": self.clock_state.value,
            "precheck_overrides": check_names(overrides),
            "lidar_mode": self.deps.lidar.mode(),
        }
        self._bag_started_us = start.mono_us
        self._bag_retry_us = None
        self._bag_quick_deaths = 0
        if camera_started:
            self._event("camera_started", "")
        try:
            self.deps.bag.start(writer.lidar_dir)
        except OSError as exc:
            # GNSS still records; the missing bag shows as lidar_not_written and
            # is tried again from the tick.
            log.error("cannot start ros2 bag: %s", exc)
        log.info("session %s started (overrides: %s)", cmd.session_id, check_names(overrides))
        return Result.OK

    def stop_session(self, reason: str) -> bool:
        """Close the open session (the service is stopping); False if there was
        none or its files could not be written."""
        return self._stop(reason)

    def _stop_command(self) -> Result:
        if not self.recording:
            return Result.NOT_RECORDING
        return Result.OK if self._stop("command") else Result.SD_ERROR

    def _mark(self, cmd: MarkEvent) -> Result:
        if not self.recording:
            return Result.NOT_RECORDING
        return Result.OK if self._event(cmd.kind, cmd.payload) else Result.SD_ERROR

    # --- writing -------------------------------------------------------------

    def _event(self, event_type: str, payload: str) -> bool:
        try:
            self.writer.event(event_type, payload, self._now(), self.anchor)
            return True
        except OSError as exc:
            self._fail("events_write", exc)
            return False

    def _fail(self, what: str, exc: Exception) -> None:
        """A write failed: sd_error (best effort), then stop with sd_error."""
        log.error("write failed (%s): %s; stopping", what, exc)
        self._abort(what)

    def _abort(self, what: str) -> None:
        """An sd_error row (best effort: the SSD may be gone), then stop with sd_error."""
        self._write_error_us = self.clock.now_mono_us()
        if self.writer is None:
            return
        try:
            self.writer.event("sd_error", what, self._now(), self.anchor)
        except (OSError, ValueError):  # ValueError: the file is already closed
            pass
        self._stop("sd_error")

    def _stop(self, reason: str) -> bool:
        writer, health = self.writer, self.health
        if writer is None:
            return False
        self._count_dropped()
        self.writer = None
        ok = True
        # The stop time is now: closing the bag's last segment can take ~15 s.
        stop = self._now()
        if self._camera_session:
            ok = self._stop_camera(writer, stop) and ok
        self._camera_session = False
        try:
            self.deps.bag.stop()
        except Exception as exc:
            log.error("cannot stop ros2 bag: %s", exc)
        health.finish(stop.mono_us, stop.gps_ns)
        self.gap_count = health.gap_count
        self.longest_gap_s = health.longest_gap_s
        self.bag_bytes = self.deps.bag.written_bytes(writer.lidar_dir)
        meta = self._session_meta
        doc = {
            "schema": RECORDING_SCHEMA,
            "session_id": meta["session_id"],
            "parcel_id": meta["parcel_id"],
            "recorder_version": self.version,
            "start_gps_ns": meta["start_gps_ns"],
            "stop_gps_ns": stop.gps_ns,
            "clock_state_at_start": meta["clock_state_at_start"],
            "precheck_overrides": meta["precheck_overrides"],
            "lidar_mode": meta["lidar_mode"],
            "topics": {
                "points": self.deps.bag.config.points_topic,
                "imu": self.deps.bag.config.imu_topic,
                "ubx": self.deps.bag.config.ubx_topic,
            },
            "robot_topics": list(self.deps.bag.config.robot_topics),
            "segments": self.deps.bag.segments(writer.lidar_dir),
            "points_total": self._points_total,
            "imu_messages_total": self._imu_total,
            "gaps": health.gaps,
            "alerts": health.alert_log,
        }
        try:
            writer.write_recording_json(doc)
        except OSError as exc:
            log.error("cannot write recording.json: %s", exc)
            ok = False
        try:
            writer.close(
                stop,
                reason,
                gnss_bytes=writer.gnss_bytes,
                dropped_bytes=self.session_dropped_bytes,
                anchor=self.anchor,
            )
        except OSError as exc:
            log.error("cannot close the session cleanly: %s", exc)
            ok = False
        if not ok:
            self._write_error_us = stop.mono_us
            self._unclosed[writer.session_id] = reason
        self.health = None
        self.overrides = Check(0)
        self.alerts = Alert(0)
        log.info("session %s stopped: %s", writer.session_id, reason)
        return ok

    def _stop_camera(self, writer: SessionWriter, stop: TimeStamp) -> bool:
        """Stop the camera and write camera_record.json. A camera that does not
        answer leaves camera_pending.json and the session still closes (True);
        False only when the files cannot be written."""
        camera, meta = self.deps.camera, self._camera_meta
        try:
            files = camera.end_recording()
        except HelperError as exc:
            log.error("cannot stop the camera: %s; it is stopped when it is back", exc)
            try:
                writer.event("camera_stop_failed", "", stop, self.anchor)
                self._write_pending(writer, self._camera_events)
            except OSError as write_exc:
                log.error("cannot write camera_pending.json: %s", write_exc)
                return False
            return True
        try:
            for pair in camera.drain_pairs():
                writer.append_camera_pair(pair)
            doc = self._camera_record(
                writer.session_id,
                meta["info"],
                meta["resolution"],
                files,
                meta["start_gps_ns"],
                stop.gps_ns,
                self._session_meta["clock_state_at_start"],
                self._camera_events,
            )
            write_camera_record(writer.video_dir, doc)
        except OSError as exc:
            log.error("cannot write camera_record.json: %s", exc)
            return False
        try:
            (writer.video_dir / "camera_pending.json").unlink(missing_ok=True)
        except OSError as exc:  # the record exists: the idle scan drops it later
            log.warning("cannot remove camera_pending.json: %s", exc)
        return True

    def _write_pending(self, writer: SessionWriter, events: list[dict]) -> None:
        meta = self._camera_meta
        info = meta["info"]
        write_json_atomic(
            writer.video_dir / "camera_pending.json",
            {
                "session_id": writer.session_id,
                "start_gps_ns": meta["start_gps_ns"],
                "start_unix_ns": meta["start_unix_ns"],
                "camera_serial": info.serial if info is not None else "",
                "seen_idle": False,
                "events": events,
            },
        )

    # --- status --------------------------------------------------------------

    def _camera_status_fields(self) -> dict:
        camera = self.deps.camera
        if camera is None:
            return {}
        s = camera.status()
        fields = {"camera_state": int(camera.state())}
        if s is not None:
            if s.battery_pct is not None:
                fields["camera_battery_pct"] = min(max(int(s.battery_pct), 0), 100)
            if s.free_bytes is not None:
                fields["camera_free_gib"] = min(s.free_bytes >> 30, 0xFFFF)
        return fields

    def _transfer_status_fields(self) -> dict:
        t = self.deps.transfer
        if t is None:
            return {}
        return {
            "transfer_state": int(t.state),
            "transfer_error": int(t.error),
            "transfer_done_mib": t.done_mib,
            "transfer_total_mib": t.total_mib,
            "pending_delete": min(len(t.pending_deletes()), 0xFFFF) if self.ssd.present else 0,
        }

    def status(self) -> bytes:
        pvt = self.receiver.last_pvt
        locked = self.clock_state.locked
        sd_error = self.ssd.error or self._write_error_us is not None
        flags = Flag(0)
        if self.ssd.present:
            flags |= Flag.SD_PRESENT
            if self.ssd.free_mib < SSD_LOW_GIB * 1024:
                flags |= Flag.SD_LOW_SPACE
        if sd_error:
            flags |= Flag.SD_ERROR
        if self.session_dropped_bytes:
            flags |= Flag.DATA_DROPPED
        if locked:
            flags |= Flag.TIME_MAPPED
        if pvt is not None and pvt.gnss_fix_ok:
            flags |= Flag.GNSS_FIX_OK
        position = pvt is not None and pvt.position_valid
        if position:
            flags |= Flag.POSITION_VALID

        now_mono = self.clock.now_mono_us()
        if self.lidar_last_mono_us is None:
            lidar_state = LidarState.NEVER_SEEN
        elif now_mono - self.lidar_last_mono_us > LIDAR_SILENT_S * _US:
            lidar_state = LidarState.LOST
        else:
            lidar_state = LidarState.STREAMING

        s = Status(
            recording=self.recording,
            flags=int(flags),
            rx_config=int(RX_CONFIG_CODES.get(self.receiver.config_status, RxConfig.PENDING)),
            pps_state=int(self.pps_state),
            fix_type=pvt.fix_type if pvt else 0,
            carr_soln=pvt.carr_soln if pvt else 0,
            num_sv=pvt.num_sv if pvt else 0,
            h_acc_mm=pvt.h_acc_mm if pvt else 0xFFFFFFFF,
            bytes_written=self.session_gnss_bytes,
            sd_free_mib=self.ssd.free_mib,
            battery_mv=0,
            fw=_version_tuple(self.version),
            dropped_bytes=self.session_dropped_bytes,
            last_cmd_seq=self.last_cmd_seq,
            last_cmd_result=self.last_cmd_result,
            gps_time_ns=unix_ns_to_gps_ns(self.clock.now_unix_ns()) if locked else 0,
            lat_e7=pvt.lat_e7 if position else 0,
            lon_e7=pvt.lon_e7 if position else 0,
            height_mm=pvt.height_mm if position else 0,
            lidar_state=int(lidar_state),
            lidar_mode=int(LIDAR_MODE_CODES.get(self.deps.lidar.mode(), LidarModeCode.UNKNOWN)),
            clock_state=self.clock_state.code,
            precheck_fail=int(self.precheck_fail),
            alerts=int(self.alerts) if self.recording else 0,
            overrides=int(self.overrides) if self.recording else 0,
            lidar_points_per_s=round(self.lidar_pps),
            imu_hz=round(self.imu_hz),
            lidar_gap_count=self.gap_count,
            lidar_longest_gap_s=self.longest_gap_s,
            lidar_written_mib=self.bag_bytes >> 20,
            clock_offset_us=self.clock_offset_us,
            **self._camera_status_fields(),
            **self._transfer_status_fields(),
        )
        out = encode_status(s)
        assert len(out) == STATUS_LEN
        return out
