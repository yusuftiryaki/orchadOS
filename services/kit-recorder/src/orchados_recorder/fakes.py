"""A recorder wired to fakes: fake clock, receiver, LiDAR, ros2 bag and SSD.

Used by the tests and by `orchados-recorder fake-run` to write a synthetic
session without any hardware. Nothing here touches a device.
"""

from __future__ import annotations

import signal
import struct
import subprocess
import time
from pathlib import Path

from .camera import CameraConfig, CameraMonitor
from .clock import FakeClock
from .gpstime import unix_ns_to_gps_ns
from .lidar import BagRecorder, FakeLidarMonitor, LidarConfig
from .receiver import FakeTransport
from .recorder import Deps, Recorder
from .ssd import SsdStatus
from .transfer import VideoTransfer
from .ubx import CLASS_NAV, CLASS_RXM, ID_NAV_PVT, ID_RXM_RAWX, NavPvt, build_nav_pvt, frame

_WEEK_MS = 604_800_000
# Somewhere in an Antep pistachio orchard (synthetic).
LAT_E7 = 370_662_000
LON_E7 = 373_830_000
HEIGHT_MM = 892_340


def synthetic_nav_pvt(unix_ns: int) -> bytes:
    """A NAV-PVT frame for the given time: 3D fix, RTK fixed, valid position."""
    gps_ms = unix_ns_to_gps_ns(unix_ns) // 1_000_000
    t = time.gmtime(unix_ns // 1_000_000_000)
    pvt = NavPvt(
        i_tow_ms=gps_ms % _WEEK_MS,
        year=t.tm_year,
        month=t.tm_mon,
        day=t.tm_mday,
        hour=t.tm_hour,
        minute=t.tm_min,
        second=t.tm_sec,
        valid=0x07,
        t_acc_ns=20,
        nano=unix_ns % 1_000_000_000,
        fix_type=3,
        flags=0x01 | (2 << 6),
        num_sv=24,
        lon_e7=LON_E7,
        lat_e7=LAT_E7,
        height_mm=HEIGHT_MM,
        h_acc_mm=14,
    )
    return frame(CLASS_NAV, ID_NAV_PVT, build_nav_pvt(pvt))


def synthetic_rawx(unix_ns: int) -> bytes:
    """An RXM-RAWX frame without measurements (header only)."""
    gps_ns = unix_ns_to_gps_ns(unix_ns)
    week, tow_ns = divmod(gps_ns, _WEEK_MS * 1_000_000)
    payload = struct.pack("<dHbBBB2s", tow_ns / 1e9, week, 18, 0, 0x01, 1, b"\x00\x00")
    return frame(CLASS_RXM, ID_RXM_RAWX, payload)


class FakeBagProcess:
    """Stands in for `ros2 bag record`: creates the bag folder, stops on SIGINT."""

    def __init__(self, cmd: list[str]) -> None:
        self.cmd = cmd
        self.out_dir = Path(cmd[cmd.index("-o") + 1])
        self.out_dir.mkdir(parents=True, exist_ok=False)
        self.returncode: int | None = None

    def poll(self) -> int | None:
        return self.returncode

    def send_signal(self, sig: int) -> None:
        if sig == signal.SIGINT:
            self.returncode = 0

    def wait(self, timeout: float | None = None) -> int:
        if self.returncode is None:
            raise subprocess.TimeoutExpired(self.cmd, timeout)
        return self.returncode

    def kill(self) -> None:
        self.returncode = -9

    def die(self) -> None:
        self.returncode = 1


class FakePopen:
    def __init__(self) -> None:
        self.procs: list[FakeBagProcess] = []

    def __call__(self, cmd: list[str], **_kw) -> FakeBagProcess:
        self.procs.append(FakeBagProcess(cmd))
        return self.procs[-1]

    @property
    def current(self) -> FakeBagProcess | None:
        return self.procs[-1] if self.procs else None


class FakeRig:
    """A Recorder on fakes. `run(seconds)` drives it like the service does:
    ten pumps and one tick a second, the receiver sending one RAWX and five
    NAV-PVT a second, the LiDAR streaming and the bag growing."""

    def __init__(
        self,
        ssd: Path,
        *,
        clock: FakeClock | None = None,
        bag_bytes_per_s: int = 4096,
        version: str | None = None,
        ssd_status: SsdStatus | None = None,
        transport: FakeTransport | None = None,
        with_camera: bool = False,
    ) -> None:
        self.ssd = Path(ssd)
        self.ssd.mkdir(parents=True, exist_ok=True)
        self.clock = clock if clock is not None else FakeClock()
        self.transport = transport if transport is not None else FakeTransport()
        self.lidar = FakeLidarMonitor(self.clock)
        self.popen = FakePopen()
        self.bag = BagRecorder(LidarConfig(), popen=self.popen)
        self.ssd_status = ssd_status or SsdStatus(present=True, free_mib=400 * 1024, error=False)
        self.bag_bytes_per_s = bag_bytes_per_s
        self.receiver_sending = True
        self.camera_helper: FakeCameraHelper | None = None
        self.camera: CameraMonitor | None = None
        if with_camera:
            self.camera_helper = FakeCameraHelper(self.clock)
            self.camera = CameraMonitor(
                CameraConfig(),
                self.clock,
                self.camera_helper.new_link,
                self.camera_helper.usb_mode,
            )
        self.card = self.ssd.parent / "card"  # the camera card, mounted by a no-op
        self.card.mkdir(exist_ok=True)
        helper, cam = self.camera_helper, self.camera
        self.transfer = VideoTransfer(
            self.ssd,
            lambda part, mount_point: None,
            lambda mount_point: None,
            card_finder=lambda: Path("/dev/fake1"),
            usb_mode=helper.usb_mode if helper else (lambda: "absent"),
            clock=self.clock,
            mount_point=self.card,
            clock_set=cam.clock_set_serials if cam else None,
            serial=(lambda: cam.last_serial) if cam else None,
            free_bytes=lambda path: 1 << 50,
        )
        deps = Deps(
            clock=self.clock,
            transport=self.transport,
            lidar=self.lidar,
            bag=self.bag,
            ssd_mount=self.ssd,
            probe_ssd=self._probe,
            receiver_timeout_s=0.05,
            camera=self.camera,
            transfer=self.transfer,
            run_in_background=lambda fn: fn(),  # late stops run inline
        )
        self.recorder = Recorder(deps) if version is None else Recorder(deps, version=version)

    def _probe(self, mount: Path, *, write_test: bool = True) -> SsdStatus:
        return self.ssd_status

    def cmd(self, hex_text: str) -> None:
        self.recorder.handle_command(bytes.fromhex(hex_text.replace(" ", "")))

    def command(self, data: bytes) -> None:
        self.recorder.handle_command(data)

    def status(self) -> bytes:
        return self.recorder.status()

    def run(self, seconds: float) -> bytes:
        status = self.status()
        for _ in range(round(seconds)):
            for i in range(10):
                self.clock.advance_us(100_000)
                if self.receiver_sending and self.transport.connected:
                    now = self.clock.now_unix_ns()
                    if i == 0:
                        self.transport.feed(synthetic_rawx(now))
                    if i % 2 == 0:
                        self.transport.feed(synthetic_nav_pvt(now))
                self.recorder.pump()
                if self.camera is not None:
                    self.camera.step(self.clock.now_mono_us())
            self._grow_bag()
            status = self.recorder.tick()
        return status

    def _grow_bag(self) -> None:
        proc = self.popen.current
        if proc is None or proc.poll() is not None or self.lidar.silent:
            return
        with open(proc.out_dir / f"{proc.out_dir.name}_0.mcap", "ab") as f:
            f.write(bytes(self.bag_bytes_per_s))


class FakeCameraHelper:
    """In-process stand-in for `HelperLink` and the camera behind it.

    Replies are built in the helper's exact framing (`{"id", "ok", "data"}`,
    native/camera/orchados_camera.cpp) and unwrapped by the same
    `camera.reply_data` that `HelperLink.call` uses. `stop` and `list` give
    camera paths (`/DCIM/Camera01/VID_<local start>_00_001.insv`), named by the
    camera's local time (the fake clock plus the offset of the last
    `sync_time`). The media clock follows the fake clock while recording.
    `cost_us` makes a command take that long on the fake clock. `new_link` is
    the monitor's `link_factory`: it revives a killed helper. `usb_mode` is the
    monitor's `usb_mode`.
    """

    CAMERA_DIR = "/DCIM/Camera01/"

    def __init__(
        self,
        clock: FakeClock,
        *,
        battery_pct: int = 80,
        on_adapter: bool = False,
        free_bytes: int = 500_000_000_000,
        rtt_us: int = 2000,
    ) -> None:
        self.clock = clock
        self.battery_pct = battery_pct
        self.on_adapter = on_adapter
        self.free_bytes = free_bytes
        self.rtt_us = rtt_us
        self.mode = "control"  # "control" | "transfer" | "absent"
        self.recording = False
        self.files: list[str] = []
        self.calls: list[tuple[str, dict]] = []
        self.hang_next = False
        self.fail_commands: set[str] = set()  # these commands answer `ok: false`
        self.cost_us: dict[str, int] = {}  # fake time a command takes
        self.media_time_unix_ns: list[int] = []  # Unix time at each media_time request
        self.starts = 0
        self.tz_offset_s = 0
        self._alive = True
        self._pending_events: list[str] = []
        self._rec_mono_us = 0
        self._rec_unix_ns = 0
        self._take = 0
        self._id = 0

    # monitor-facing hooks
    def new_link(self) -> FakeCameraHelper:
        self._alive = True
        self.starts += 1
        return self

    def usb_mode(self) -> str:
        return self.mode

    # test controls
    def unplug(self) -> None:
        self.mode = "absent"

    def replug(self) -> None:
        self.mode = "control"

    def crash(self) -> None:
        self._alive = False

    def emit(self, event: str) -> None:
        """Queue a helper event. `capture_stopped` and `storage_full` end the
        recording; `battery_low` and `temperature_high` are warnings here (the
        SDK's meaning is unverified): the camera goes on recording."""
        if event in ("capture_stopped", "storage_full"):
            self.recording = False
        self._pending_events.append(event)

    def local_name(self, unix_ns: int, lens: str = "00", take: int = 1) -> str:
        """The camera path of a recording started at `unix_ns` (camera local time)."""
        t = time.gmtime(unix_ns // 1_000_000_000 + self.tz_offset_s)
        return f"{self.CAMERA_DIR}VID_{time.strftime('%Y%m%d_%H%M%S', t)}_{lens}_{take:03d}.insv"

    # HelperLink surface
    def alive(self) -> bool:
        return self._alive

    def events(self) -> list[str]:
        out, self._pending_events = self._pending_events, []
        return out

    def close(self) -> None:
        self._alive = False

    def call(self, cmd: str, **args) -> dict:
        from .camera import HelperError, reply_data

        if not self._alive:
            raise HelperError(f"{cmd}: helper exited")
        if self.hang_next:
            self.hang_next = False
            self._alive = False
            raise HelperError(f"{cmd}: no reply; helper killed")
        self._id += 1
        if self.mode != "control":
            msg = {"id": self._id, "ok": False, "error": "camera disconnected"}
            return reply_data(cmd, msg)
        self.calls.append((cmd, args))
        if cmd == "media_time":
            self.media_time_unix_ns.append(self.clock.now_unix_ns())
        if cmd in self.cost_us:
            self.clock.advance_us(self.cost_us[cmd])
        if cmd in self.fail_commands:
            msg = {"id": self._id, "ok": False, "error": f"{cmd} failed"}
        else:
            msg = {"id": self._id, "ok": True, "data": self._data(cmd, args)}
        return reply_data(cmd, msg)

    def _data(self, cmd: str, args: dict) -> dict:
        from .camera import HelperError

        if cmd == "connect":
            return {"model": "Insta360 X4 Air", "serial": "IAREA2312ABCD", "firmware": "1.0.0"}
        if cmd == "status":
            return {
                "recording": self.recording,
                "battery_pct": self.battery_pct,
                "on_adapter": self.on_adapter,
                "storage": "ok",
                "free_bytes": self.free_bytes,
            }
        if cmd == "prepare":
            return {"resolution": args.get("resolution", "7680_3840_30")}
        if cmd == "sync_time":
            self.tz_offset_s = int(args["tz_offset_s"])
            return {}
        if cmd == "start":
            self.recording = True
            self._rec_mono_us = self.clock.now_mono_us()
            self._rec_unix_ns = self.clock.now_unix_ns()
            return {}
        if cmd == "stop":
            if not self.recording:
                raise HelperError("stop: StopRecording returned no file")
            self.recording = False
            self._take += 1
            made = [
                self.local_name(self._rec_unix_ns, "00", self._take),
                self.local_name(self._rec_unix_ns, "10", self._take),
            ]
            self.files += made
            return {"files": made}
        if cmd == "media_time":
            self.clock.advance_us(self.rtt_us)
            ms = (self.clock.now_mono_us() - self._rec_mono_us) // 1000 if self.recording else 0
            return {"media_ms": ms}
        if cmd == "list":
            return {"files": list(self.files)}
        if cmd == "delete":
            gone = [f for f in args["files"] if f in self.files]
            self.files = [f for f in self.files if f not in gone]
            return {"deleted": gone, "failed": [f for f in args["files"] if f not in gone]}
        raise HelperError(f"{cmd}: unknown command {cmd}")
