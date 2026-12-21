"""The Insta360 camera: a link to the orchados-camera helper and a monitor.

The helper (native/camera) links the closed-source SDK and speaks JSON lines on
stdin/stdout (docs/arayuzler.md "Kit kamerası"). `HelperLink` owns that process:
a request that does not come back in time kills it. `CameraMonitor` is polled
from `Recorder.tick`: it follows the USB mode, connects when the camera shows up
in control mode, keeps the status fresh and, while recording, collects pairs of
(GPS time, media time) that tie the video to the kit's clock.
"""

from __future__ import annotations

import json
import logging
import queue
import subprocess
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal

from .clock import classify_clock
from .gpstime import unix_ns_to_gps_ns
from .protocol import CameraState

log = logging.getLogger(__name__)
USB_VENDOR = "2e1a"
USB_PRODUCT_CONTROL = "0002"  # "Android ile kontrol"
USB_PRODUCT_TRANSFER = "1005"  # file-transfer (mass storage)
SLOW_COMMANDS = {"connect", "prepare", "stop", "list", "delete"}
# Helper events that mean the camera is no longer recording.
STOP_EVENTS = {"capture_stopped", "temperature_high", "storage_full", "battery_low"}
WORKER_PERIOD_S = 0.2
USB_CHECK_US = 2_000_000
BACKOFF_START_S = 2.0
BACKOFF_MAX_S = 60.0
BACKOFF_RESET_US = 60_000_000
# After an unexpected error in a worker step: wait this long before the next one.
ERROR_BACKOFF_S = 5.0
# A failed `prepare` while idle is tried again after this long.
PREPARE_RETRY_US = 30_000_000
# `begin_recording` waits at most this long for the worker's current step.
BEGIN_LOCK_WAIT_S = 1.0


def usb_camera_mode(
    sysfs: Path = Path("/sys/bus/usb/devices"),
) -> Literal["absent", "control", "transfer"]:
    """Read the camera's USB product id from sysfs (vendor 2e1a)."""
    mode: Literal["absent", "control", "transfer"] = "absent"
    try:
        entries = list(sysfs.iterdir())
    except OSError:
        return "absent"
    for entry in entries:
        try:
            vendor = (entry / "idVendor").read_text().strip().lower()
            product = (entry / "idProduct").read_text().strip().lower()
        except OSError:
            continue
        if vendor != USB_VENDOR:
            continue
        if product == USB_PRODUCT_CONTROL:
            return "control"
        if product == USB_PRODUCT_TRANSFER:
            mode = "transfer"
    return mode


class HelperError(RuntimeError):
    """The helper answered `ok: false`, hung, is gone, or sent a malformed reply."""


def reply_data(cmd: str, msg: dict) -> dict:
    """The `data` object of a helper reply (docs/arayuzler.md "Kamera yardımcısı").

    `{"id", "ok": true, "data": {...}}` -> the data (`{}` when absent);
    `{"id", "ok": false, "error": str}` -> HelperError.
    """
    if msg.get("ok") is not True:
        raise HelperError(f"{cmd}: {msg.get('error', 'failed')}")
    data = msg.get("data")
    if data is None:
        return {}
    if not isinstance(data, dict):
        raise HelperError(f"{cmd}: malformed reply (data is not an object)")
    return data


class HelperLink:
    """The helper process. One request at a time; replies matched by id."""

    def __init__(
        self,
        argv: list[str],
        timeout_s: float = 5.0,
        slow_timeout_s: float = 15.0,
        popen=subprocess.Popen,
    ) -> None:
        self.timeout_s = timeout_s
        self.slow_timeout_s = slow_timeout_s
        self._proc = popen(
            argv,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=None,  # the SDK's own log goes to the journal
            text=True,
            bufsize=1,
        )
        self._replies: queue.Queue[dict | None] = queue.Queue()
        self._events: queue.Queue[str] = queue.Queue()
        self._next_id = 0
        self._lock = threading.Lock()
        self._thread = threading.Thread(target=self._read, daemon=True)
        self._thread.start()

    def _read(self) -> None:
        try:
            for line in self._proc.stdout:
                try:
                    msg = json.loads(line)
                except ValueError:
                    continue
                if not isinstance(msg, dict):
                    continue
                if "event" in msg:
                    self._events.put(str(msg["event"]))
                else:
                    self._replies.put(msg)
        except (OSError, ValueError):
            pass
        finally:
            self._replies.put(None)

    def call(self, cmd: str, **args) -> dict:
        timeout = self.slow_timeout_s if cmd in SLOW_COMMANDS else self.timeout_s
        with self._lock:
            self._next_id += 1
            rid = self._next_id
            line = json.dumps({"id": rid, "cmd": cmd, **args}) + "\n"
            try:
                self._proc.stdin.write(line)
                self._proc.stdin.flush()
            except (OSError, ValueError) as exc:
                self.close()
                raise HelperError(f"{cmd}: helper is gone ({exc})") from exc
            deadline = time.monotonic() + timeout
            while True:
                try:
                    msg = self._replies.get(timeout=max(0.0, deadline - time.monotonic()))
                except queue.Empty:
                    self.close()
                    raise HelperError(f"{cmd}: no reply in {timeout:g} s; helper killed") from None
                if msg is None:
                    self._replies.put(None)
                    raise HelperError(f"{cmd}: helper exited")
                if msg.get("id") != rid:
                    continue  # a late reply to an earlier request
                return reply_data(cmd, msg)

    def events(self) -> list[str]:
        out = []
        while True:
            try:
                out.append(self._events.get_nowait())
            except queue.Empty:
                return out

    def alive(self) -> bool:
        return self._proc.poll() is None

    def close(self) -> None:
        proc = self._proc
        if proc.poll() is None:
            try:
                proc.stdin.close()
            except (OSError, ValueError):
                pass
            try:
                proc.wait(timeout=0.2)
            except subprocess.TimeoutExpired:
                proc.kill()
                try:
                    proc.wait(timeout=2)
                except subprocess.TimeoutExpired:
                    pass


@dataclass
class CameraConfig:
    enabled: bool = True
    helper: Path = Path("/opt/orchados/camera/orchados-camera")
    min_free_gb: int = 140
    min_battery_pct: int = 30
    pair_interval_s: float = 1.0
    status_interval_s: float = 5.0


@dataclass(frozen=True)
class CameraInfo:
    model: str
    serial: str
    firmware: str


@dataclass(frozen=True)
class CameraStatus:
    recording: bool
    battery_pct: int | None
    on_adapter: bool | None
    storage_ok: bool
    free_bytes: int | None


@dataclass(frozen=True)
class ClockPair:
    """The kit's GPS time and the camera's media time, read one round trip apart."""

    gps_time_ns: int | None  # None while the kit's clock is unlocked
    mono_us: int  # midpoint of the round trip
    rtt_us: int
    media_ms: int


class CameraMonitor:
    """Follows the camera on a worker thread; `poll` never touches the helper.

    The worker calls `step(now_mono_us)` every 0.2 s (tests call it directly).
    Helper I/O is serialized through one lock, shared with the synchronous
    commands (`begin_recording`, `end_recording`, `list_files`, `delete`).
    """

    def __init__(
        self,
        config: CameraConfig,
        clock,
        link_factory: Callable[[], HelperLink],
        usb_mode: Callable[[], str] = usb_camera_mode,
    ) -> None:
        self.config = config
        self.clock = clock
        self._link_factory = link_factory
        self._usb_mode = usb_mode
        self._link: HelperLink | None = None
        self._connected = False
        self._connected_at = 0
        self._mode = "absent"
        self._last_usb: int | None = None
        self._last_status: int | None = None
        self._last_pair: int | None = None
        self._next_attempt = 0
        self._backoff_s = BACKOFF_START_S
        self._error = False
        self._lost = False
        self._recording = False
        self._info: CameraInfo | None = None
        self._status: CameraStatus | None = None
        self._pairs: list[ClockPair] = []
        # Set by the recorder from its clock evaluation; None: evaluated here.
        self._clock_locked: bool | None = None
        self.clock_set_serials: dict[str, str] = {}
        # The serial of the last camera connected; kept while it is in transfer mode.
        self.last_serial: str | None = None
        self.resolution = "7680_3840_30"  # what `prepare` last confirmed
        # `prepare` (both lenses, 8K) runs on the worker while the camera is idle:
        # after connecting and after each recording, so a start is only
        # sync_time + start and fits the app's 3 s wait.
        self._prepared = False
        self._prepare_retry_at = 0
        # A status read since the last start, stop or stop event showed the
        # camera idle: only then is `prepare` sent (it changes the settings).
        self._idle_confirmed = False
        self._io = threading.RLock()  # the link and the connection fields
        self._state_lock = threading.Lock()  # queued events and pairs
        self._events: list[tuple[str, str]] = []
        self._thread: threading.Thread | None = None
        self._stop = threading.Event()

    # -- worker --------------------------------------------------------------

    def start(self) -> None:
        if self._thread is not None or not self.config.enabled:
            return
        self._stop.clear()
        self._thread = threading.Thread(target=self._run, name="camera-monitor", daemon=True)
        self._thread.start()

    def _run(self) -> None:
        """The worker never dies: an unexpected error is logged, then it waits."""
        while not self._stop.wait(WORKER_PERIOD_S):
            try:
                self.step(self.clock.now_mono_us())
            except Exception:
                log.exception("camera monitor step failed; next try in %g s", ERROR_BACKOFF_S)
                self._stop.wait(ERROR_BACKOFF_S)

    def close(self) -> None:
        self._stop.set()
        if self._thread is not None:
            self._thread.join(timeout=20)
            self._thread = None
        with self._io:
            if self._link is not None:
                self._link.close()

    # -- state ---------------------------------------------------------------

    def state(self) -> CameraState:
        if not self.config.enabled:
            return CameraState.ABSENT
        if self._mode == "transfer":
            return CameraState.TRANSFER_MODE
        if self._error:
            return CameraState.ERROR
        if self._connected:
            return CameraState.RECORDING if self._recording else CameraState.READY
        return CameraState.ABSENT

    def info(self) -> CameraInfo | None:
        return self._info

    def status(self) -> CameraStatus | None:
        return self._status

    def precheck_ok(self) -> bool:
        """Control mode, idle and prepared, enough card space and battery (or on
        the adapter)."""
        s = self._status
        if self.state() != CameraState.READY or s is None or not s.storage_ok:
            return False
        if not self._prepared:
            return False
        if s.free_bytes is None or s.free_bytes < self.config.min_free_gb * 1_000_000_000:
            return False
        if s.on_adapter:
            return True
        return s.battery_pct is not None and s.battery_pct >= self.config.min_battery_pct

    # -- polling -------------------------------------------------------------

    def poll(self, now_mono_us: int) -> list[tuple[str, str]]:
        """Return and clear the queued events. Never calls the helper."""
        with self._state_lock:
            out, self._events = self._events, []
        return out

    def step(self, now_mono_us: int) -> None:
        """One round of helper I/O; queues events for `poll`."""
        if not self.config.enabled:
            return
        with self._io:
            events: list[tuple[str, str]] = []
            try:
                self._step(events, now_mono_us)
            except Exception:
                # A malformed reply or a bug: treat it like a helper fault.
                log.exception("camera monitor step failed; dropping the helper")
                self._fail(events, now_mono_us)
        if events:
            with self._state_lock:
                self._events += events

    def _step(self, events: list[tuple[str, str]], now_mono_us: int) -> None:
        if self._connected and self._link is not None and not self._link.alive():
            self._fail(events, now_mono_us)
        if self._last_usb is None or now_mono_us - self._last_usb >= USB_CHECK_US:
            self._last_usb = now_mono_us
            self._mode = self._usb_mode()
            if self._mode != "control":
                self._error = False
                if self._connected:
                    self._drop(events)
        if self._mode == "control" and not self._connected and now_mono_us >= self._next_attempt:
            self._connect(events, now_mono_us)
        if self._connected:
            self._service(events, now_mono_us)

    def _schedule_retry(self, now: int) -> None:
        self._next_attempt = now + int(self._backoff_s * 1_000_000)
        self._backoff_s = min(self._backoff_s * 2, BACKOFF_MAX_S)

    def _drop(self, events: list[tuple[str, str]]) -> None:
        if self._link is not None:
            self._link.close()
        self._link = None
        self._connected = False
        self._prepared = False
        self._info = None
        self._status = None
        if self._recording and not self._lost:
            self._lost = True
            events.append(("camera_lost", ""))

    def _fail(self, events: list[tuple[str, str]], now: int) -> None:
        self._drop(events)
        self._schedule_retry(now)

    def _connect(self, events: list[tuple[str, str]], now: int) -> None:
        try:
            link = self._link_factory()
        except OSError:
            self._error = True
            self._schedule_retry(now)
            return
        self._link = link
        try:
            reply = link.call("connect")
            self._info = CameraInfo(
                model=str(reply.get("model", "")),
                serial=str(reply.get("serial", "")),
                firmware=str(reply.get("firmware", "")),
            )
        except HelperError:
            self._error = False
            link.close()
            self._link = None
            self._schedule_retry(now)
            return
        self._error = False
        self._connected = True
        self._prepared = False
        self._idle_confirmed = False
        self._prepare_retry_at = 0
        self.last_serial = self._info.serial or self.last_serial
        self._connected_at = now
        self._last_status = None
        self._last_pair = None
        if self._lost:
            self._lost = False
            events.append(("camera_regained", ""))

    def _service(self, events: list[tuple[str, str]], now: int) -> None:
        cfg = self.config
        try:
            for name in self._link.events():
                if name in STOP_EVENTS:
                    # The status read decides whether it really stopped.
                    self._idle_confirmed = False
                    if self._recording:
                        self._recording = False
                        self._prepared = False
                        events.append(("camera_stopped", name))
                elif name == "disconnected":
                    raise HelperError("camera disconnected")
            if self._last_status is None or now - self._last_status >= cfg.status_interval_s * 1e6:
                self._last_status = now
                was_recording = self._recording
                self._read_status()
                if was_recording and not self._recording:
                    events.append(("camera_stopped", "capture_stopped"))
            if self._recording and (
                self._last_pair is None or now - self._last_pair >= cfg.pair_interval_s * 1e6
            ):
                self._last_pair = now
                pair = self._read_pair()
                with self._state_lock:
                    self._pairs.append(pair)
            if (
                self._idle_confirmed
                and not self._recording
                and not self._prepared
                and now >= self._prepare_retry_at
            ):
                self._prepare(now)
        except HelperError:
            self._fail(events, now)
            return
        if now - self._connected_at >= BACKOFF_RESET_US:
            self._backoff_s = BACKOFF_START_S

    def _read_status(self) -> None:
        r = self._link.call("status")
        self._status = CameraStatus(
            recording=bool(r.get("recording", False)),
            battery_pct=r.get("battery_pct"),
            on_adapter=r.get("on_adapter"),
            storage_ok=r.get("storage") == "ok",
            free_bytes=r.get("free_bytes"),
        )
        if self._recording != self._status.recording:
            self._prepared = False  # a recording began or ended: prepare again when idle
        self._recording = self._status.recording
        self._idle_confirmed = not self._status.recording

    def _prepare(self, now: int) -> None:
        """Both lenses, normal video, 8K. A refusal is tried again later; a hang
        kills the helper and the next step reconnects."""
        try:
            prepared = self._link.call("prepare")
        except HelperError as exc:
            log.warning("camera prepare failed: %s; trying again later", exc)
            self._prepare_retry_at = now + PREPARE_RETRY_US
            return
        self.resolution = str(prepared.get("resolution", self.resolution))
        self._prepared = True

    def set_clock_locked(self, locked: bool) -> None:
        """The recorder's once-a-second clock state (PPS or USB time locked)."""
        self._clock_locked = locked

    def _read_pair(self) -> ClockPair:
        """One media_time query between two tight reads of the Pi's clocks.

        Nothing else runs inside the window (no chronyc): the GPS time is the
        Unix time at the window's midpoint, `rtt_us` the window itself.
        """
        locked = self._clock_locked
        if locked is None:  # no recorder feeding it: decide before the window
            locked = self._clock_locked_now()
        clock = self.clock
        t0 = clock.now_mono_us()
        u0 = clock.now_unix_ns()
        r = self._link.call("media_time")
        u1 = clock.now_unix_ns()
        t1 = clock.now_mono_us()
        media_ms = int(r["media_ms"])
        gps = unix_ns_to_gps_ns((u0 + u1) // 2) if locked else None
        return ClockPair(gps, (t0 + t1) // 2, t1 - t0, media_ms)

    def _clock_locked_now(self) -> bool:
        pps = self.clock.pps_assert()
        age_s = (self.clock.now_unix_ns() - pps[0]) / 1e9 if pps else None
        return classify_clock(self.clock.tracking(), age_s).locked

    # -- commands ------------------------------------------------------------

    def _need_link(self) -> HelperLink:
        if not self._connected or self._link is None:
            raise HelperError("camera not connected")
        return self._link

    def begin_recording(self) -> None:
        """sync_time -> start, on a camera the worker has prepared. HelperError if
        it is not prepared, or if the worker holds the helper for more than
        BEGIN_LOCK_WAIT_S (a hung call): the start must fit the app's 3 s."""
        if not self._io.acquire(timeout=BEGIN_LOCK_WAIT_S):
            raise HelperError("camera busy (the helper did not come free)")
        try:
            self._begin_recording()
        finally:
            self._io.release()

    def _begin_recording(self) -> None:
        link = self._need_link()
        if not self._prepared:
            raise HelperError("camera not prepared (both lenses, 8K)")
        utc_s = self.clock.now_unix_ns() // 1_000_000_000
        link.call("sync_time", utc_s=utc_s, tz_offset_s=self.clock.utc_offset_s())
        if self._info is not None:
            self.clock_set_serials[self._info.serial] = datetime.fromtimestamp(
                utc_s, UTC
            ).isoformat()
        link.call("start")
        self._recording = True
        self._idle_confirmed = False
        self._prepared = False  # used up: prepared again after the stop
        self._last_pair = None
        # The camera may take a moment to report "recording": the first status
        # read comes a full interval later, not at once (it would read as a stop).
        self._last_status = self.clock.now_mono_us()

    def end_recording(self) -> list[str]:
        with self._io:
            files = self._need_link().call("stop").get("files", [])
            self._recording = False
            self._prepared = False
            self._idle_confirmed = False
            self._last_status = None  # read it at once: then prepare
        return [str(f) for f in files]

    def drain_pairs(self) -> list[ClockPair]:
        with self._state_lock:
            pairs, self._pairs = self._pairs, []
        return pairs

    def list_files(self) -> list[str]:
        with self._io:
            return [str(f) for f in self._need_link().call("list").get("files", [])]

    def delete(self, files: list[str]) -> tuple[list[str], list[str]]:
        with self._io:
            r = self._need_link().call("delete", files=files)
        return list(r.get("deleted", [])), list(r.get("failed", []))
