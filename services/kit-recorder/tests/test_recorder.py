import csv
import json

from orchados_recorder.clock import Tracking
from orchados_recorder.fakes import FakeRig
from orchados_recorder.protocol import Alert, Check, Result
from orchados_recorder.ssd import SsdStatus

START = "01 07 03 53 2d 31 04 50 2d 31 32"  # start_session("S-1", "P-12"), seq 7


def qr_hex(text: str) -> str:
    return f"{len(text):02x}" + text.encode().hex()


def events(rig, session_id="S-1"):
    rows = (rig.ssd / "sessions" / session_id / "gnss/events.csv").read_text().splitlines()
    return [r.split(",") for r in rows[1:]]


def meta(rig, session_id="S-1"):
    return json.loads((rig.ssd / "sessions" / session_id / "gnss/session.json").read_text())


def u16(st, off):
    return int.from_bytes(st[off : off + 2], "little")


def test_idle_status_before_a_session(rig):
    st = rig.status()
    assert len(st) == 93 and st[0] == 1 and st[1] == 0 and st[51] == 1
    assert st[2] & 0x01 and st[2] & 0x08  # SSD present, clock locked to PPS
    assert st[2] & 0x20 and st[2] & 0x40  # gnssFixOK, position valid
    assert st[3] == 1 and st[4] == 1  # receiver ok, PPS locked
    assert st[52] == 1 and st[54] == 2 and st[55] == 0  # LiDAR streaming, PPS, pre-check ok
    assert st[20:22] == b"\x00\x00"  # battery not measured
    assert tuple(st[22:25]) == (0, 1, 0)
    assert int.from_bytes(st[31:39], "little") > 0  # GPS time
    assert int.from_bytes(st[59:63], "little") == 64_000
    assert u16(st, 63) == 200
    assert st[30] == 0xFF  # no command yet


def test_full_session_writes_files_and_status(rig):
    rig.cmd(START)
    assert rig.status()[30] == Result.OK and rig.status()[29] == 7 and rig.status()[1] == 1
    rig.cmd("03 08 02 " + qr_hex("OQ1:1476350122230:S-1"))
    assert rig.status()[30] == Result.OK
    rig.run(seconds=5)
    rig.cmd("02 09")
    st = rig.status()
    assert st[30] == Result.OK and st[1] == 0
    d = rig.ssd / "sessions/S-1"
    assert [r[2] for r in events(rig)] == ["session_start", "qr_sync", "session_stop"]
    start = events(rig)[0]
    assert start[3] == "parcel_id=P-12" and start[1] != "" and start[4] != "" and start[5] != ""
    assert (d / "gnss/gnss.ubx").stat().st_size > 0
    assert int.from_bytes(st[12:16], "little") == (d / "gnss/gnss.ubx").stat().st_size
    m = meta(rig)
    assert m["stop_reason"] == "command" and m["recorder"] == "kit-recorder"
    assert m["precheck_overrides"] == [] and m["clock_state_at_start"] == "pps"
    assert m["receiver"]["config_status"] == "ok" and m["receiver"]["port"] == "USB"
    rec = json.loads((d / "lidar/raw/recording.json").read_text())
    assert rec["schema"] == "orchados.lidar_recording/1"
    assert rec["session_id"] == "S-1" and rec["parcel_id"] == "P-12"
    assert rec["topics"] == {
        "points": "/unilidar/cloud",
        "imu": "/unilidar/imu",
        "ubx": "/orchados/gnss_ubx",
    }
    assert rec["segments"] == [{"file": "bag/bag_0.mcap", "bytes": 5 * 4096}]
    assert 5 * 64_000 <= rec["points_total"] <= 6 * 64_000
    assert rec["gaps"] == [] and rec["alerts"] == []
    assert rec["start_gps_ns"] and rec["stop_gps_ns"] > rec["start_gps_ns"]
    assert rec["clock_state_at_start"] == "pps" and rec["lidar_mode"] == "unknown"
    # Raw UBX goes to the bag too.
    assert b"".join(rig.lidar.published) == (d / "gnss/gnss.ubx").read_bytes()


def test_precheck_failure_blocks_start_unless_overridden(rig):
    rig.lidar.silent = True
    rig.run(seconds=4)
    assert rig.status()[55] & Check.LIDAR
    rig.cmd(START)
    assert rig.status()[30] == Result.PRECHECK_FAILED and rig.status()[1] == 0
    rig.cmd("01 08 03 53 2d 31 04 50 2d 31 32 01")
    assert rig.status()[30] == Result.OK
    assert rig.status()[57] == Check.LIDAR
    assert meta(rig)["precheck_overrides"] == ["lidar"]
    assert [r[2:4] for r in events(rig)][:2] == [
        ["session_start", "parcel_id=P-12"],
        ["precheck_override", "lidar"],
    ]


def test_receiver_cannot_be_overridden(rig):
    rig.receiver_sending = False
    rig.run(seconds=4)
    assert rig.status()[55] & Check.GNSS
    rig.cmd("01 08 03 53 2d 31 04 50 2d 31 32 07")
    assert rig.status()[30] == Result.PRECHECK_FAILED


def test_ssd_cannot_be_overridden(rig):
    rig.ssd_status = SsdStatus(False, 0, False)
    rig.run(seconds=1)
    assert rig.status()[55] & Check.SSD and not rig.status()[2] & 0x01
    rig.cmd("01 08 03 53 2d 31 04 50 2d 31 32 07")
    assert rig.status()[30] == Result.SD_MISSING
    rig.ssd_status = SsdStatus(True, 10 * 1024, False)
    rig.cmd("01 09 03 53 2d 31 04 50 2d 31 32 07")
    assert rig.status()[30] == Result.SD_FULL
    rig.ssd_status = SsdStatus(True, 100 * 1024, True)
    rig.cmd("01 0a 03 53 2d 31 04 50 2d 31 32 07")
    assert rig.status()[30] == Result.SD_ERROR


def test_command_errors_are_reported(rig):
    rig.cmd("03 05 01 01 33")
    assert rig.status()[29] == 5 and rig.status()[30] == Result.NOT_RECORDING
    rig.cmd("02 06")
    assert rig.status()[30] == Result.NOT_RECORDING
    rig.cmd("09 0b")
    assert rig.status()[29] == 0x0B and rig.status()[30] == Result.UNKNOWN_OPCODE
    rig.cmd(START)
    rig.cmd("01 0c 03 53 2d 32 04 50 2d 31 32")
    assert rig.status()[30] == Result.ALREADY_RECORDING


def test_restart_same_session_id_is_rejected(rig, tmp_path):
    rig.cmd(START)
    rig.run(seconds=2)  # the power goes off here: never stopped
    again = FakeRig(rig.ssd)
    assert meta(again)["stop_reason"] == "power_loss" and meta(again)["stop"] is None
    assert not again.recorder.recording
    again.run(seconds=3)
    assert again.status()[1] == 0  # no session started by itself
    again.cmd(START)
    assert again.status()[30] == Result.SESSION_EXISTS
    again.cmd("01 08 03 53 2d 32 04 50 2d 31 32")
    assert again.status()[30] == Result.OK


def test_ssd_removed_mid_session_stops_with_sd_error(rig):
    rig.cmd(START)
    rig.run(seconds=2)
    rig.ssd_status = SsdStatus(False, 0, False)
    st = rig.run(seconds=1)
    assert st[1] == 0 and st[2] & 0x01 == 0
    assert meta(rig)["stop_reason"] == "sd_error"
    assert [r[2:4] for r in events(rig)][-2:] == [
        ["sd_error", "ssd_lost"],
        ["session_stop", "sd_error"],
    ]
    st = rig.run(seconds=2)  # the service keeps running
    assert st[1] == 0


def test_ssd_removed_row_is_best_effort(rig, monkeypatch):
    rig.cmd(START)
    rig.run(seconds=2)

    def gone(*_a, **_kw):
        raise OSError(5, "Input/output error")

    monkeypatch.setattr(rig.recorder.writer, "event", gone)
    rig.ssd_status = SsdStatus(False, 0, False)
    st = rig.run(seconds=1)
    assert st[1] == 0 and st[2] & 0x04  # stopped, SSD error flag
    assert meta(rig)["stop_reason"] == "sd_error"


def test_write_error_stops_with_sd_error(rig, monkeypatch):
    rig.cmd(START)
    rig.run(seconds=1)
    writer = rig.recorder.writer

    def broken(data):
        raise OSError(5, "Input/output error")

    monkeypatch.setattr(writer, "append_gnss", broken)
    st = rig.run(seconds=1)
    assert st[1] == 0 and st[2] & 0x04  # SSD error flag
    assert meta(rig)["stop_reason"] == "sd_error"
    assert [r[2:4] for r in events(rig)][-2:] == [
        ["sd_error", "gnss_write"],
        ["session_stop", "sd_error"],
    ]


def test_ssd_full_mid_session_stops_with_sd_full(rig):
    rig.cmd(START)
    rig.run(seconds=1)
    rig.ssd_status = SsdStatus(True, 100, False)
    st = rig.run(seconds=1)
    assert st[1] == 0
    assert meta(rig)["stop_reason"] == "sd_full"
    assert [r[2:4] for r in events(rig)][-2:] == [
        ["sd_error", "sd_full"],
        ["session_stop", "sd_full"],
    ]


def test_ble_disconnect_does_not_stop_recording(rig):
    # The recorder has no BLE state: no commands for 30 s change nothing.
    rig.cmd(START)
    rig.run(seconds=10)
    ubx = rig.ssd / "sessions/S-1/gnss/gnss.ubx"
    size = ubx.stat().st_size
    st = rig.run(seconds=20)
    assert st[1] == 1 and rig.recorder.recording
    assert ubx.stat().st_size > size
    assert st[56] == 0  # no alerts


# chrony on the receiver's USB time: converged (error 2.3 ms) or not (12.3 ms).
USB_LOCKED = Tracking("GNSS", 300, True, 0, 2000)
USB_UNCONVERGED = Tracking("GNSS", 300, True, 0, 12_000)


def test_unlocked_clock_events_have_empty_gps_time(rig):
    rig.clock.tracking_value = USB_UNCONVERGED
    rig.clock.pps_enabled = False
    rig.run(seconds=2)
    st = rig.status()
    assert st[54] == 0 and st[55] == Check.CLOCK and st[4] == 2  # unlocked, PPS lost
    assert int.from_bytes(st[31:39], "little") == 0 and not st[2] & 0x08
    rig.cmd(START)
    assert rig.status()[30] == Result.PRECHECK_FAILED
    rig.cmd("01 08 03 53 2d 31 04 50 2d 31 32 04")
    assert rig.status()[30] == Result.OK
    row = events(rig)[0]
    assert row[2] == "session_start" and row[1] == "" and row[4:] == ["", ""]
    assert meta(rig)["clock_state_at_start"] == "unlocked"
    assert meta(rig)["start"]["gps_time_ns"] is None
    st = rig.run(seconds=1)
    assert st[56] & Alert.CLOCK_UNLOCKED


def test_clock_lock_lost_and_regained_mid_session(rig):
    rig.cmd(START)
    rig.run(seconds=1)
    rig.clock.pps_enabled = False
    rig.run(seconds=3)
    rig.clock.pps_enabled = True
    rig.run(seconds=2)
    kinds = [r[2] for r in events(rig)]
    assert kinds[1:3] == ["pps_lost", "pps_regained"]


def test_usb_clock_is_locked_without_anchor(rig):
    rig.clock.tracking_value = USB_LOCKED
    rig.clock.pps_enabled = False  # no PPS wire
    rig.run(seconds=2)
    st = rig.status()
    assert st[54] == 1 and st[55] & Check.CLOCK == 0 and st[2] & 0x08
    assert int.from_bytes(st[31:39], "little") != 0
    rig.cmd(START)
    assert rig.status()[30] == Result.OK
    row = events(rig)[0]
    assert row[2] == "session_start" and row[1] != "" and row[4:] == ["", ""]
    assert meta(rig)["clock_state_at_start"] == "usb"
    assert meta(rig)["start"]["gps_time_ns"] is not None
    st = rig.run(seconds=1)
    assert not st[56] & Alert.CLOCK_UNLOCKED
    # The lock drops (chrony's error grows) and comes back.
    rig.clock.tracking_value = USB_UNCONVERGED
    st = rig.run(seconds=2)
    assert st[56] & Alert.CLOCK_UNLOCKED
    rig.clock.tracking_value = USB_LOCKED
    rig.run(seconds=2)
    kinds = [r[2] for r in events(rig)]
    assert kinds[1:3] == ["pps_lost", "pps_regained"]


def test_status_reports_lidar_gap(rig):
    rig.cmd(START)
    rig.run(seconds=3)
    rig.lidar.silent = True
    st = rig.run(seconds=5)
    assert st[52] == 2 and st[56] & Alert.LIDAR_SILENT
    rig.lidar.silent = False
    st = rig.run(seconds=3)
    assert u16(st, 65) == 1 and u16(st, 67) >= 5
    assert st[52] == 1 and not st[56] & Alert.LIDAR_SILENT
    kinds = [r[2] for r in events(rig)]
    assert kinds.index("lidar_lost") < kinds.index("lidar_regained")
    rig.cmd("02 09")
    st = rig.status()
    assert u16(st, 65) == 1  # kept after the stop for the summary
    rec = json.loads((rig.ssd / "sessions/S-1/lidar/raw/recording.json").read_text())
    assert len(rec["gaps"]) == 1 and rec["gaps"][0]["start_gps_ns"] is not None
    assert {a["type"] for a in rec["alerts"]} >= {"lidar_silent"}


def test_dead_bag_is_reported(rig):
    rig.cmd(START)
    rig.run(seconds=2)
    rig.popen.current.die()
    st = rig.run(seconds=1)
    assert st[56] & Alert.LIDAR_NOT_WRITTEN and st[1] == 1
    assert ["sd_error", "lidar_write"] in [r[2:4] for r in events(rig)]


def test_receiver_unplugged_mid_session(rig):
    rig.cmd(START)
    rig.run(seconds=2)
    rig.transport.disconnect()
    st = rig.run(seconds=5)
    assert st[1] == 1 and st[56] & Alert.GNSS_SILENT
    rig.transport.reconnect()
    st = rig.run(seconds=2)
    assert not st[56] & Alert.GNSS_SILENT and st[3] == 1
    kinds = [r[2] for r in events(rig)]
    assert kinds.index("gnss_lost") < kinds.index("gnss_regained")
    valsets = [w for w in rig.transport.written if w[2:4] == b"\x06\x8a"]
    assert len(valsets) == 2  # configured again after the reconnect


def test_wrong_lidar_mode_blocks_start(rig):
    rig.lidar.mode_value = "wrong"
    rig.cmd(START)
    st = rig.status()
    assert st[30] == Result.PRECHECK_FAILED and st[53] == 2 and st[55] & Check.LIDAR_MODE
    rig.cmd("01 08 03 53 2d 31 04 50 2d 31 32 02")
    assert rig.status()[30] == Result.OK and rig.status()[57] == Check.LIDAR_MODE


def test_open_session_is_recovered_when_the_ssd_appears_later(tmp_path):
    # Boot: the SSD is mounted after the service started (fstab nofail).
    first = FakeRig(tmp_path / "ssd")
    first.run(seconds=3)
    first.cmd(START)
    first.run(seconds=2)  # the power goes off here
    rig = FakeRig(tmp_path / "ssd", ssd_status=SsdStatus(False, 0, False))
    rig.run(seconds=2)
    assert meta(rig)["stop_reason"] is None  # not looked at: the SSD is not there
    rig.ssd_status = SsdStatus(True, 400 * 1024, False)
    rig.run(seconds=1)
    assert meta(rig)["stop_reason"] == "power_loss" and meta(rig)["stop"] is None
    rig.run(seconds=2)
    rig.cmd(START)
    assert rig.status()[30] == Result.SESSION_EXISTS


def test_session_that_could_not_be_closed_is_closed_when_the_ssd_returns(rig, monkeypatch):
    rig.cmd(START)
    rig.run(seconds=2)
    writer = rig.recorder.writer

    def gone(*_a, **_kw):
        raise OSError(5, "Input/output error")

    for name in ("event", "close", "write_recording_json"):
        monkeypatch.setattr(writer, name, gone)
    rig.ssd_status = SsdStatus(False, 0, False)
    rig.run(seconds=1)
    assert not rig.recorder.recording and meta(rig)["stop_reason"] is None
    rig.ssd_status = SsdStatus(True, 400 * 1024, False)
    rig.run(seconds=1)
    assert meta(rig)["stop_reason"] == "sd_error"


def test_stop_time_is_taken_before_the_bag_is_stopped(rig, monkeypatch):
    # ros2 bag may take up to ~15 s to close its last segment.
    rig.cmd(START)
    rig.run(seconds=2)
    stop_bag = rig.bag.stop

    def slow_stop(*a, **kw):
        rig.clock.advance_us(12_000_000)
        stop_bag(*a, **kw)

    monkeypatch.setattr(rig.bag, "stop", slow_stop)
    before = rig.clock.now_mono_us()
    rig.cmd("02 09")
    assert meta(rig)["stop"]["esp_micros"] == before
    assert events(rig)[-1][0] == str(before)
    rec = json.loads((rig.ssd / "sessions/S-1/lidar/raw/recording.json").read_text())
    assert rec["stop_gps_ns"] == meta(rig)["stop"]["gps_time_ns"]


def test_receiver_not_ready_at_start_is_configured_later(tmp_path):
    from orchados_recorder.receiver import FakeTransport

    rig = FakeRig(tmp_path / "ssd", transport=FakeTransport(respond_to_valset=None))
    rig.run(seconds=3)
    st = rig.status()
    assert st[3] == 2 and st[55] & Check.GNSS  # no_response; cannot be overridden
    rig.transport.respond_to_valset = "ack"
    st = rig.run(seconds=6)
    assert st[3] == 1 and not st[55] & Check.GNSS
    rig.cmd(START)
    assert rig.status()[30] == Result.OK
    assert meta(rig)["receiver"]["config_status"] == "ok"


def test_bytes_lost_to_a_reconfiguration_are_dropped_bytes(rig):
    rig.cmd(START)
    rig.run(seconds=2)
    rig.transport.disconnect()
    rig.run(seconds=1)
    rig.transport.reconnect()
    st = rig.run(seconds=2)
    dropped = int.from_bytes(st[25:29], "little")
    assert dropped > 0 and st[2] & 0x10  # data dropped in this session
    rig.cmd("02 09")
    assert meta(rig)["dropped_bytes"] == dropped
    assert int.from_bytes(rig.status()[25:29], "little") == dropped  # kept for the summary
    rig.cmd("01 0a 03 53 2d 32 04 50 2d 31 32")
    st = rig.status()
    assert int.from_bytes(st[25:29], "little") == 0 and not st[2] & 0x10


def test_dead_bag_is_restarted_into_a_new_folder(rig):
    rig.cmd(START)
    rig.run(seconds=3)
    rig.popen.current.die()
    st = rig.run(seconds=1)
    assert st[56] & Alert.LIDAR_NOT_WRITTEN and len(rig.popen.procs) == 1
    st = rig.run(seconds=3)  # first restart after 2 s
    assert len(rig.popen.procs) == 2
    assert rig.popen.current.out_dir == rig.ssd / "sessions/S-1/lidar/raw/bag.1"
    st = rig.run(seconds=2)
    assert st[1] == 1 and not st[56] & Alert.LIDAR_NOT_WRITTEN
    kinds = [r[2:4] for r in events(rig)]
    death = kinds.index(["sd_error", "lidar_write"])
    assert kinds[death + 1] == ["lidar_bag_restart", "bag.1"]
    # Dies again at once: logged again, the next try waits longer (4 s).
    rig.popen.current.die()
    rig.run(seconds=3)
    assert len(rig.popen.procs) == 2
    rig.run(seconds=2)
    assert len(rig.popen.procs) == 3
    assert rig.popen.current.out_dir.name == "bag.2"
    assert [r[2:4] for r in events(rig)].count(["sd_error", "lidar_write"]) == 2
    rig.run(seconds=2)
    rig.cmd("02 09")
    rec = json.loads((rig.ssd / "sessions/S-1/lidar/raw/recording.json").read_text())
    assert [s["file"] for s in rec["segments"]] == [
        "bag/bag_0.mcap",
        "bag.1/bag.1_0.mcap",
        "bag.2/bag.2_0.mcap",
    ]
    total = sum(s["bytes"] for s in rec["segments"])
    assert int.from_bytes(rig.status()[69:73], "little") == total >> 20


def test_bag_that_never_started_is_retried(rig, monkeypatch):
    real = rig.popen.__call__
    calls = []

    def flaky(cmd, **kw):
        calls.append(cmd)
        if len(calls) == 1:
            raise FileNotFoundError("ros2")
        return real(cmd, **kw)

    rig.bag.popen = flaky
    rig.cmd(START)
    assert rig.status()[30] == Result.OK
    rig.run(seconds=4)
    assert len(calls) == 2 and rig.bag.alive()
    assert rig.popen.current.out_dir.name == "bag"
    assert ["lidar_bag_restart", "bag"] in [r[2:4] for r in events(rig)]


class SentCommands(list):
    def __call__(self, spin):
        self.append("start" if spin else "stop")


def _with_motor(rig):
    from orchados_recorder.standby import MotorControl

    sent = SentCommands()
    rig.recorder.deps.motor = MotorControl(sent, rig.clock.now_mono_us())
    return sent


def test_tick_puts_an_idle_lidar_in_standby(rig):
    sent = _with_motor(rig)
    rig.run(1)
    assert sent == ["stop"]


def test_a_connected_phone_keeps_the_lidar_spinning(rig):
    sent = _with_motor(rig)
    rig.recorder.set_connected(True)
    rig.run(30)
    assert sent == []


def test_start_session_on_a_waiting_lidar_fails_the_precheck_and_spins_it(rig):
    sent = _with_motor(rig)
    rig.lidar.silent = True
    rig.run(10)
    rig.cmd("01 07 03 53 2d 31 04 50 2d 31 32")
    assert rig.recorder.last_cmd_result == 10 and not rig.recorder.recording
    rig.run(1)
    assert sent == ["start"]


def test_recording_is_never_interrupted_by_standby(rig):
    sent = _with_motor(rig)
    rig.recorder.set_connected(True)
    rig.run(3)
    rig.cmd("01 07 03 53 2d 31 04 50 2d 31 32")
    assert rig.recorder.recording
    rig.recorder.set_connected(False)
    rig.run(200)
    assert rig.recorder.recording and sent == []


def test_set_connected_without_a_motor_is_harmless(rig):
    rig.recorder.set_connected(True)
    rig.run(2)


# --- the kit camera ----------------------------------------------------------

START_NO_CAMERA = START + " 20"  # override mask: camera
CLOCK_HEADER = "gps_time_ns,mono_us,rtt_us,media_ms"


def camera_rig(tmp_path, **kw):
    r = FakeRig(tmp_path / "ssd", with_camera=True, **kw)
    r.run(seconds=3)  # the monitor connects and reads the status
    return r


def session_path(rig, name, session_id="S-1"):
    return rig.ssd / "sessions" / session_id / name


def event_types(rig, session_id="S-1"):
    return [e[2] for e in events(rig, session_id)]


def record(rig, session_id="S-1"):
    return json.loads(session_path(rig, "video/camera_record.json", session_id).read_text())


def test_camera_precheck_fails_without_camera(tmp_path):
    rig = camera_rig(tmp_path)
    rig.camera_helper.unplug()
    rig.run(seconds=3)
    assert rig.status()[55] & 0x20
    rig.cmd(START)
    assert rig.status()[30] == Result.PRECHECK_FAILED
    assert not (rig.ssd / "sessions" / "S-1").exists()


def test_camera_skipped_starts_without_camera(tmp_path):
    rig = camera_rig(tmp_path)
    rig.camera_helper.unplug()
    rig.run(seconds=3)
    rig.cmd(START_NO_CAMERA)
    assert rig.status()[30] == Result.OK
    rig.run(seconds=5)
    assert not session_path(rig, "video/camera_clock.csv").exists()
    assert meta(rig)["precheck_overrides"] == ["camera"]
    assert rig.status()[56] & 0x80  # the skipped item's alert stays up
    rig.cmd("02 09")
    assert not session_path(rig, "video/camera_record.json").exists()


def test_start_starts_camera(tmp_path):
    rig = camera_rig(tmp_path)
    rig.camera_helper.calls.clear()
    rig.cmd(START)
    assert rig.status()[30] == Result.OK
    assert [c for c, _ in rig.camera_helper.calls] == ["sync_time", "start"]
    assert "camera_started" in event_types(rig)
    rig.run(seconds=2)
    assert rig.status()[77] == 2
    assert not rig.status()[56] & 0x80


def test_camera_start_failure_refuses_session(tmp_path):
    rig = camera_rig(tmp_path)
    rig.camera_helper.fail_commands = {"start"}
    rig.cmd(START)
    assert rig.status()[30] == Result.PRECHECK_FAILED
    assert rig.status()[55] & 0x20
    assert not (rig.ssd / "sessions" / "S-1").exists()
    assert not rig.recorder.recording


def test_pairs_written(tmp_path):
    rig = camera_rig(tmp_path)
    rig.cmd(START)
    rig.run(seconds=10)
    lines = session_path(rig, "video/camera_clock.csv").read_text().splitlines()
    assert lines[0] == CLOCK_HEADER
    rows = [r.split(",") for r in lines[1:]]
    assert len(rows) == 10
    assert all(r[0] and int(r[2]) == 2000 for r in rows)
    assert int(rows[3][3]) - int(rows[2][3]) in range(990, 1011)


def test_camera_unplug_mid_session_resumes_pairs(tmp_path):
    rig = camera_rig(tmp_path)
    rig.cmd(START)
    rig.run(seconds=3)
    n_before = len(session_path(rig, "video/camera_clock.csv").read_text().splitlines())
    rig.camera_helper.unplug()
    st = rig.run(seconds=3)
    assert st[56] & 0x80
    rig.camera_helper.replug()
    st = rig.run(seconds=6)
    assert not st[56] & 0x80  # the fake kept recording
    types = event_types(rig)
    assert "camera_lost" in types and "camera_regained" in types
    assert "camera_stopped" not in types
    assert len(session_path(rig, "video/camera_clock.csv").read_text().splitlines()) > n_before + 3
    assert rig.camera_helper.recording  # never stopped by the recorder


def test_camera_stopped_alert(tmp_path):
    rig = camera_rig(tmp_path)
    rig.cmd(START)
    rig.run(seconds=2)
    rig.camera_helper.emit("temperature_high")
    rig.camera_helper.recording = False
    rig.run(seconds=2)
    assert ["camera_stopped", "temperature_high"] in [e[2:4] for e in events(rig)]
    assert rig.status()[56] & 0x80
    rig.run(seconds=12)  # status reads agree; the alert stays until the end
    assert rig.status()[56] & 0x80
    rig.cmd("02 09")
    assert not rig.status()[56] & 0x80


def test_stop_writes_camera_record(tmp_path):
    rig = camera_rig(tmp_path)
    rig.cmd(START)
    rig.run(seconds=4)
    rig.cmd("02 09")
    assert rig.status()[30] == Result.OK
    doc = record(rig)
    assert doc["schema"] == "orchados.kit_camera/1"
    assert doc["session_id"] == "S-1"
    assert doc["camera"] == {
        "model": "Insta360 X4 Air",
        "serial": "IAREA2312ABCD",
        "firmware": "1.0.0",
    }
    assert doc["settings"] == {"resolution": "7680_3840_30", "lens": "pano"}
    start = rig.camera_helper._rec_unix_ns
    assert doc["files"] == [
        rig.camera_helper.local_name(start, "00"),
        rig.camera_helper.local_name(start, "10"),
    ]
    assert doc["files"][0].startswith("/DCIM/Camera01/VID_20261018_1215")
    assert doc["start_command_gps_ns"] and doc["stop_command_gps_ns"]
    assert doc["stop_command_gps_ns"] > doc["start_command_gps_ns"]
    assert doc["clock_state_at_start"] == "pps"
    assert doc["source"] == "kit" and doc["late_stop"] is False
    assert doc["stop_failed"] is False
    assert not session_path(rig, "video/camera_pending.json").exists()


def test_stop_failure_writes_pending_then_late_stop(tmp_path):
    rig = camera_rig(tmp_path)
    rig.cmd(START)
    rig.run(seconds=3)
    rig.camera_helper.unplug()
    rig.run(seconds=3)
    rig.cmd("02 09")
    assert rig.status()[30] == Result.OK
    assert "camera_stop_failed" in event_types(rig)
    pending = json.loads(session_path(rig, "video/camera_pending.json").read_text())
    assert pending["session_id"] == "S-1" and pending["camera_serial"] == "IAREA2312ABCD"
    assert pending["start_gps_ns"]
    assert not session_path(rig, "video/camera_record.json").exists()

    rig.camera_helper.replug()
    st = rig.run(seconds=4)
    assert not rig.camera_helper.recording
    doc = record(rig)
    assert doc["late_stop"] is True and doc["files"]
    assert doc["stop_failed"] is True and doc["resolved_by"] == "stop"
    assert [e["type"] for e in doc["events"]] == ["camera_lost"]
    assert doc["stop_command_gps_ns"] > doc["start_command_gps_ns"]
    assert not session_path(rig, "video/camera_pending.json").exists()
    rows = list(csv.reader(session_path(rig, "gnss/events.csv").read_text().splitlines()))
    late = [r for r in rows if r[2] == "camera_late_stop"]
    assert len(late) == 1 and late[0][3] == ",".join(doc["files"])
    assert st[77] == 1  # ready again


def test_clock_set_state_file(tmp_path):
    rig = camera_rig(tmp_path)
    rig.cmd(START)
    state = json.loads((rig.ssd / "kit-camera-state.json").read_text())
    assert list(state["clock_set"]) == ["IAREA2312ABCD"]
    assert state["clock_set"]["IAREA2312ABCD"].startswith("2026-")


def write_pending(rig, session_id, start_gps_ns, **extra):
    d = rig.ssd / "sessions" / session_id
    (d / "gnss").mkdir(parents=True)
    (d / "video").mkdir()
    (d / "gnss/events.csv").write_text("esp_micros,gps_time_ns,event_type,payload\n")
    doc = {
        "session_id": session_id,
        "start_gps_ns": start_gps_ns,
        "camera_serial": "IAREA2312ABCD",
        "seen_idle": False,
        "events": [{"type": "camera_lost", "payload": "", "mono_us": 5}],
    }
    (d / "video/camera_pending.json").write_text(json.dumps(doc | extra))


def local_name(rig, gps_ns, plus_s, lens="00", part=1):
    from datetime import UTC, datetime, timedelta

    from orchados_recorder.gpstime import gps_ns_to_unix_ns

    t = datetime.fromtimestamp(gps_ns_to_unix_ns(gps_ns) / 1e9, UTC).replace(tzinfo=None)
    t += timedelta(seconds=10800 + plus_s)
    return f"VID_{t:%Y%m%d_%H%M%S}_{lens}_{part:03d}.insv"


def test_hand_stopped_camera_is_resolved_by_list(tmp_path):
    rig = camera_rig(tmp_path)
    rig.cmd(START)
    rig.run(seconds=3)
    rig.camera_helper.unplug()
    rig.run(seconds=3)
    rig.cmd("02 09")
    start = json.loads(session_path(rig, "video/camera_pending.json").read_text())["start_gps_ns"]
    names = [
        local_name(rig, start, -600),  # an earlier recording
        local_name(rig, start, 3),
        local_name(rig, start, 3, "10"),
        local_name(rig, start, 3, part=2),
        local_name(rig, start, 3, "10", 2),
        local_name(rig, start, 900),  # a later one
    ]
    rig.camera_helper.files = names
    rig.camera_helper.recording = False  # the crew stopped it by hand
    rig.camera_helper.replug()
    rig.run(seconds=8)
    doc = record(rig)
    assert doc["files"] == sorted(names[1:5])
    assert doc["stop_failed"] is True and doc["late_stop"] is False
    assert doc["resolved_by"] == "list" and doc["stop_command_gps_ns"] is None
    assert [e["type"] for e in doc["events"]] == ["camera_lost"]
    assert not session_path(rig, "video/camera_pending.json").exists()
    assert "camera_late_stop" not in event_types(rig)


def test_manual_recording_after_idle_is_not_stopped(tmp_path):
    rig = camera_rig(tmp_path)
    write_pending(rig, "S-1", 1_450_000_000_000_000_000)
    rig.camera_helper.recording = False
    rig.camera_helper.fail_commands = {"list"}  # resolution fails; seen_idle stays
    rig.run(seconds=8)
    pending = json.loads(session_path(rig, "video/camera_pending.json").read_text())
    assert pending["seen_idle"] is True
    rig.camera_helper.recording = True  # a crew's manual recording
    rig.run(seconds=40)
    assert rig.camera_helper.recording
    assert not any(c == "stop" for c, _ in rig.camera_helper.calls)


def test_two_pendings_latest_is_stopped_older_is_listed(tmp_path):
    rig = camera_rig(tmp_path)
    write_pending(rig, "S-1", 1_450_000_000_000_000_000)
    write_pending(rig, "S-2", 1_450_000_100_000_000_000)
    rig.camera_helper.recording = True
    rig.run(seconds=8)
    assert not rig.camera_helper.recording
    new = record(rig, "S-2")
    assert new["late_stop"] is True and new["resolved_by"] == "stop" and new["files"]
    old = record(rig, "S-1")  # idle afterwards: found by list, nothing matches
    assert old["files"] == [] and old["resolved_by"] == "list" and old["late_stop"] is False
    for sid in ("S-1", "S-2"):
        assert not session_path(rig, "video/camera_pending.json", sid).exists()


def test_clock_pairs_use_the_recorders_clock_state(tmp_path):
    """No chronyc inside the media_time window: gps_time_ns is its midpoint."""
    from orchados_recorder.clock import FakeClock
    from orchados_recorder.gpstime import unix_ns_to_gps_ns

    class SlowTracking(FakeClock):
        def tracking(self):
            self.advance_us(20_000)
            return super().tracking()

    rig = camera_rig(tmp_path, clock=SlowTracking())
    rig.cmd(START)
    rig.camera_helper.media_time_unix_ns.clear()
    rig.run(seconds=5)
    lines = session_path(rig, "video/camera_clock.csv").read_text().splitlines()[1:]
    rows = [[int(v) for v in r.split(",")] for r in lines]
    entries = rig.camera_helper.media_time_unix_ns[-len(rows) :]
    assert len(rows) >= 4
    for (gps, _mono, rtt, _media), entry in zip(rows, entries, strict=True):
        assert rtt == 2000
        assert gps == unix_ns_to_gps_ns(entry + 1_000_000)


def test_start_fits_the_apps_wait_even_with_a_slow_prepare(tmp_path):
    """prepare (up to 8 s on the camera) runs while idle; start only sync_time + start."""
    rig = FakeRig(tmp_path / "ssd", with_camera=True)
    rig.camera_helper.cost_us = {"prepare": 8_000_000, "sync_time": 50_000, "start": 60_000}
    rig.run(seconds=3)
    t0 = rig.clock.now_mono_us()
    rig.cmd(START)
    assert rig.status()[30] == Result.OK
    assert rig.clock.now_mono_us() - t0 < 3_000_000
    n = len(rig.camera_helper.calls)
    rig.cmd("02 09")
    rig.run(seconds=2)  # prepared again while idle
    assert "prepare" in [c for c, _ in rig.camera_helper.calls[n:]]


def test_start_is_busy_while_a_camera_job_runs(tmp_path):
    rig = camera_rig(tmp_path)
    rig.recorder._delete_busy = True
    rig.cmd(START)
    assert rig.status()[30] == Result.BUSY
    assert not rig.recorder.recording
    # the camera bit in the mask, but the camera passes: it is used, so busy
    rig.cmd(START_NO_CAMERA)
    assert rig.status()[30] == Result.BUSY
    rig.camera_helper.unplug()
    rig.run(seconds=3)
    rig.cmd(START_NO_CAMERA)  # the camera really skipped: nothing waits for it
    assert rig.status()[30] == Result.OK
    rig.cmd("02 09")
    rig.camera_helper.replug()
    rig.run(seconds=3)
    rig.recorder._delete_busy = False
    rig.recorder._late_job = {"kind": "list", "items": []}
    rig.cmd(START.replace("53 2d 31", "53 2d 32"))
    assert rig.status()[30] == Result.BUSY


def test_unprepared_camera_falls_back_like_a_failed_start(tmp_path):
    rig = FakeRig(tmp_path / "ssd", with_camera=True)
    rig.camera_helper.fail_commands = {"prepare"}
    rig.run(seconds=3)
    assert rig.status()[55] & 0x20  # the camera row fails
    rig.cmd(START)
    assert rig.status()[30] == Result.PRECHECK_FAILED
    rig.cmd(START_NO_CAMERA)  # skipped: QR
    assert rig.status()[30] == Result.OK
    assert "start" not in [c for c, _ in rig.camera_helper.calls]


# --- power cut or crash mid-session (camera_pending.json from the start) -----


def test_pending_written_at_start_and_removed_at_stop(tmp_path):
    rig = camera_rig(tmp_path)
    t0 = rig.clock.now_unix_ns()
    rig.cmd(START)
    pending = json.loads(session_path(rig, "video/camera_pending.json").read_text())
    assert pending["session_id"] == "S-1" and pending["camera_serial"] == "IAREA2312ABCD"
    assert pending["start_gps_ns"] and pending["seen_idle"] is False
    assert t0 <= pending["start_unix_ns"] <= rig.clock.now_unix_ns()
    rig.run(seconds=2)
    rig.cmd("02 09")
    assert record(rig)["source"] == "kit"
    assert not session_path(rig, "video/camera_pending.json").exists()


def _restart(rig, tmp_path, recording):
    """The power came back: a new recorder on the same SSD and clock; the camera
    kept its state (still recording, or stopped by the crew)."""
    old = rig.camera_helper
    rig2 = FakeRig(rig.ssd, clock=rig.clock, with_camera=True)
    new = rig2.camera_helper
    new.recording = recording
    new._rec_unix_ns, new._rec_mono_us, new.tz_offset_s = (
        old._rec_unix_ns,
        old._rec_mono_us,
        old.tz_offset_s,
    )
    if not recording:  # the crew stopped it by hand: the files are on the card
        start = old._rec_unix_ns
        new.files = [
            new.local_name(start - 600 * 10**9),  # an earlier recording
            new.local_name(start, "00"),
            new.local_name(start, "10"),
        ]
    return rig2


def test_power_cut_mid_session_late_stops_the_camera(tmp_path):
    rig = camera_rig(tmp_path)
    rig.cmd(START)
    rig.run(seconds=3)
    rig2 = _restart(rig, tmp_path, recording=True)  # no stop ever came
    rig2.run(seconds=8)
    assert meta(rig2)["stop_reason"] == "power_loss"
    assert not rig2.camera_helper.recording  # the kit stopped it
    doc = record(rig2)
    assert doc["late_stop"] is True and doc["resolved_by"] == "stop"
    assert doc["files"] and doc["start_command_gps_ns"]
    assert not session_path(rig2, "video/camera_pending.json").exists()
    assert "camera_late_stop" in event_types(rig2)

    # ... and the transfer binds the video to the session
    card = rig2.card / "DCIM" / "Camera01"
    card.mkdir(parents=True)
    for f in doc["files"]:
        (card / f.rsplit("/", 1)[1]).write_bytes(b"x" * 100)
    rig2.camera_helper.mode = "transfer"
    rig2.run(seconds=3)
    rig2.command(bytes([0x04, 9]))
    rig2.run(seconds=4)
    copied = json.loads(session_path(rig2, "video/transfer.json").read_text())["files"]
    assert sorted(f["camera_path"] for f in copied) == sorted(doc["files"])


def test_crash_with_unlocked_clock_resolves_by_list_from_unix_time(tmp_path):
    rig = camera_rig(tmp_path)
    rig.clock.tracking_value = Tracking("", 0, False)  # unlocked
    rig.run(seconds=2)
    rig.cmd(START + " 04")  # clock skipped, camera on
    assert rig.status()[30] == Result.OK
    pending = json.loads(session_path(rig, "video/camera_pending.json").read_text())
    assert pending["start_gps_ns"] is None and pending["start_unix_ns"]
    rig.run(seconds=3)
    rig2 = _restart(rig, tmp_path, recording=False)
    rig2.run(seconds=8)
    doc = record(rig2)
    assert doc["resolved_by"] == "list" and doc["late_stop"] is False
    assert doc["files"] == sorted(rig2.camera_helper.files[1:])
    assert not session_path(rig2, "video/camera_pending.json").exists()


def test_pending_of_a_recorded_session_is_dropped(tmp_path):
    """camera_record.json written but the pending not removed (crash between)."""
    rig = camera_rig(tmp_path)
    rig.cmd(START)
    rig.run(seconds=2)
    pending = session_path(rig, "video/camera_pending.json").read_text()
    rig.cmd("02 09")
    session_path(rig, "video/camera_pending.json").write_text(pending)
    rig.camera_helper.recording = True  # a manual recording; must not be stopped
    rig.run(seconds=8)
    assert rig.camera_helper.recording
    assert not session_path(rig, "video/camera_pending.json").exists()


def test_empty_listing_does_not_settle_a_pending(tmp_path):
    rig = camera_rig(tmp_path)
    start = 1_450_000_000_000_000_000
    write_pending(rig, "S-1", start)
    rig.camera_helper.files = []  # a transient empty listing
    rig.run(seconds=8)
    assert not session_path(rig, "video/camera_record.json").exists()
    assert session_path(rig, "video/camera_pending.json").exists()
    rig.camera_helper.files = ["/DCIM/Camera01/" + local_name(rig, start, 3)]
    rig.run(seconds=40)
    assert record(rig)["files"] == rig.camera_helper.files
