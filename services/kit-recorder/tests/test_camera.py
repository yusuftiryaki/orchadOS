import sys
from pathlib import Path

import pytest

from orchados_recorder.camera import (
    SLOW_COMMANDS,
    CameraConfig,
    CameraInfo,
    CameraMonitor,
    HelperError,
    HelperLink,
    reply_data,
    usb_camera_mode,
)
from orchados_recorder.clock import FakeClock, Tracking
from orchados_recorder.fakes import FakeCameraHelper
from orchados_recorder.protocol import CameraState

FAKE_HELPER = Path(__file__).parent / "fake_helper.py"
S = 1_000_000


def _usb(tmp_path, vendor, product):
    d = tmp_path / "1-1"
    d.mkdir(parents=True)
    (d / "idVendor").write_text(vendor + "\n")
    (d / "idProduct").write_text(product + "\n")


def test_usb_mode_from_sysfs(tmp_path):
    assert usb_camera_mode(tmp_path / "none") == "absent"
    assert usb_camera_mode(tmp_path) == "absent"
    _usb(tmp_path, "2e1a", "0002")
    assert usb_camera_mode(tmp_path) == "control"
    (tmp_path / "1-1" / "idProduct").write_text("1005\n")
    assert usb_camera_mode(tmp_path) == "transfer"
    (tmp_path / "1-1" / "idVendor").write_text("1d6b\n")
    assert usb_camera_mode(tmp_path) == "absent"


def _link(**kw):
    return HelperLink([sys.executable, "-I", str(FAKE_HELPER)], **kw)


def test_helper_link_roundtrip():
    link = _link()
    try:
        assert link.call("connect") == {
            "model": "Insta360 X4 Air",
            "serial": "IAREA2312ABCD",
            "firmware": "1.0.0",
        }
        assert link.call("media_time") == {"media_ms": 1234}
        assert link.call("sync_time", utc_s=1, tz_offset_s=10800) == {}
        assert link.events() == ["battery_low"]
        assert link.events() == []
        with pytest.raises(HelperError, match="boom"):
            link.call("fail")
        assert link.alive()
    finally:
        link.close()


def test_reply_data_unwraps_the_envelope():
    assert reply_data("x", {"id": 1, "ok": True, "data": {"a": 1}}) == {"a": 1}
    assert reply_data("x", {"id": 1, "ok": True}) == {}
    with pytest.raises(HelperError, match="x: nope"):
        reply_data("x", {"id": 1, "ok": False, "error": "nope"})
    with pytest.raises(HelperError, match="malformed"):
        reply_data("x", {"id": 1, "ok": True, "data": [1]})


def test_list_waits_like_the_slow_commands():
    assert "list" in SLOW_COMMANDS


def test_monitor_over_a_real_helper_link():
    """The monitor and its commands through HelperLink and the helper's framing."""
    clock = FakeClock()
    mon = CameraMonitor(CameraConfig(), clock, _link, lambda: "control")
    try:
        step(clock, mon)  # connect, status, prepare
        assert mon.info() == CameraInfo("Insta360 X4 Air", "IAREA2312ABCD", "1.0.0")
        assert mon.last_serial == "IAREA2312ABCD"
        s = mon.status()
        assert s.storage_ok and s.free_bytes == 500_000_000_000 and s.battery_pct == 80
        assert s.on_adapter is False and s.recording is False
        assert mon.state() == CameraState.READY and mon.precheck_ok()
        mon.begin_recording()
        assert mon.state() == CameraState.RECORDING
        step(clock, mon, 1, n=2)
        pairs = mon.drain_pairs()
        assert len(pairs) == 2 and all(isinstance(p.media_ms, int) for p in pairs)
        files = mon.end_recording()
        assert files == [
            "/DCIM/Camera01/VID_20261221_101500_00_001.insv",
            "/DCIM/Camera01/VID_20261221_101500_10_001.insv",
        ]
        assert mon.list_files() == files
        assert mon.delete([files[0], "/DCIM/Camera01/x.insv"]) == (
            [files[0]],
            ["/DCIM/Camera01/x.insv"],
        )
        assert mon.list_files() == files[1:]
    finally:
        mon.close()


def test_helper_hang_is_killed():
    link = _link(timeout_s=0.3)
    with pytest.raises(HelperError, match="killed"):
        link.call("hang")
    assert not link.alive()
    with pytest.raises(HelperError):
        link.call("media_time")


def make(**helper_kw):
    clock = FakeClock()
    fake = FakeCameraHelper(clock, **helper_kw)
    mon = CameraMonitor(CameraConfig(), clock, fake.new_link, fake.usb_mode)
    return clock, fake, mon


def step(clock, mon, seconds=1.0, n=1):
    """Poll, then advance, n times; returns all events."""
    out = []
    for _ in range(n):
        mon.step(clock.now_mono_us())
        out += mon.poll(clock.now_mono_us())
        clock.advance_us(int(seconds * S))
    return out


def test_hang_backoff_doubles_and_restarts_the_link():
    clock, fake, mon = make()
    step(clock, mon, 5)  # t=0: connect + status; clock now t=5
    assert fake.starts == 1 and mon.state() == CameraState.READY
    fake.hang_next = True
    step(clock, mon, 1)  # t=5: status due -> hang -> link killed, retry at t=7
    assert mon.state() == CameraState.ABSENT
    step(clock, mon, 1)  # t=6: backing off
    assert fake.starts == 1
    step(clock, mon, 1)  # t=7: new link
    assert fake.starts == 2 and mon.state() == CameraState.READY
    fake.crash()
    step(clock, mon, 1)  # t=8: dead helper noticed, next attempt at t=12
    assert mon.state() == CameraState.ABSENT
    step(clock, mon, 1, n=3)  # t=9..11
    assert fake.starts == 2
    step(clock, mon, 1)  # t=12
    assert fake.starts == 3


def test_backoff_caps_and_resets():
    clock, fake, mon = make()
    step(clock, mon)
    for _ in range(8):
        fake.crash()
        step(clock, mon, 70)  # detect
        step(clock, mon, 70)  # reconnect (backoff <= 60 s)
        assert mon.state() == CameraState.READY
    assert mon._backoff_s <= 60
    # after 60 s alive the backoff is back to the start
    step(clock, mon, 5, n=13)
    assert mon._backoff_s == 2.0


def test_precheck_rules():
    clock, fake, mon = make(free_bytes=141_000_000_000, battery_pct=31)
    step(clock, mon)
    assert mon.precheck_ok()

    clock, fake, mon = make(free_bytes=139_000_000_000)
    step(clock, mon)
    assert not mon.precheck_ok()

    clock, fake, mon = make(battery_pct=20, on_adapter=True)
    step(clock, mon)
    assert mon.precheck_ok()

    clock, fake, mon = make(battery_pct=20, on_adapter=False)
    step(clock, mon)
    assert not mon.precheck_ok()

    clock, fake, mon = make()
    step(clock, mon)
    mon.begin_recording()
    step(clock, mon, 5, n=2)
    assert mon.state() == CameraState.RECORDING and not mon.precheck_ok()

    clock, fake, mon = make()
    fake.mode = "transfer"
    step(clock, mon)
    assert mon.state() == CameraState.TRANSFER_MODE and not mon.precheck_ok()


def test_begin_recording_order_and_clock_set():
    clock, fake, mon = make()
    step(clock, mon)
    assert [c for c, _ in fake.calls] == ["connect", "status", "prepare"]  # idle: prepared
    fake.calls.clear()
    mon.begin_recording()
    assert [c for c, _ in fake.calls] == ["sync_time", "start"]
    args = dict(fake.calls)["sync_time"]
    assert args["tz_offset_s"] == clock.utc_offset_s() == 10800
    assert args["utc_s"] == clock.now_unix_ns() // 1_000_000_000
    assert list(mon.clock_set_serials) == ["IAREA2312ABCD"]
    assert mon.clock_set_serials["IAREA2312ABCD"].startswith("2026-10-18T09:15:0")
    assert mon.state() == CameraState.RECORDING
    # camera paths named by the camera's local time (UTC 09:15:0x + 3 h)
    assert mon.end_recording() == [
        f"/DCIM/Camera01/VID_20261018_1215{t}_{lens}_001.insv"
        for t in [mon.clock_set_serials["IAREA2312ABCD"][17:19]]
        for lens in ("00", "10")
    ]
    assert mon.state() == CameraState.READY


def test_pairs_once_a_second():
    clock, fake, mon = make(rtt_us=2000)
    step(clock, mon)
    mon.begin_recording()
    step(clock, mon, 1, n=3)
    pairs = mon.drain_pairs()
    assert len(pairs) == 3 and mon.drain_pairs() == []
    assert all(p.rtt_us == 2000 and p.gps_time_ns is not None for p in pairs)
    assert abs(pairs[1].media_ms - pairs[0].media_ms - 1000) <= 5

    clock.tracking_value = Tracking("", 0, False)  # unlocked
    step(clock, mon, 1)
    assert mon.drain_pairs()[0].gps_time_ns is None


def test_camera_unplug_events():
    clock, fake, mon = make()
    step(clock, mon)
    mon.begin_recording()
    step(clock, mon, 2)
    fake.unplug()
    assert ("camera_lost", "") in step(clock, mon, 2)
    assert mon.state() == CameraState.ABSENT
    assert step(clock, mon, 2) == []  # reported once
    fake.replug()
    ev = step(clock, mon, 2, n=2)
    assert ("camera_regained", "") in ev
    assert mon.state() == CameraState.READY or mon.state() == CameraState.RECORDING
    fake.emit("capture_stopped")
    assert ("camera_stopped", "capture_stopped") in step(clock, mon, 1)


def test_missing_helper_binary_is_error_state():
    clock = FakeClock()

    def factory():
        raise FileNotFoundError("orchados-camera")

    mon = CameraMonitor(CameraConfig(), clock, factory, lambda: "control")
    step(clock, mon)
    assert mon.state() == CameraState.ERROR


def test_list_and_delete():
    clock, fake, mon = make()
    step(clock, mon)
    mon.begin_recording()
    mon.end_recording()
    files = mon.list_files()
    assert len(files) == 2
    assert mon.delete([files[0], "nope.insv"]) == ([files[0]], ["nope.insv"])
    assert mon.list_files() == [files[1]]


@pytest.mark.parametrize(
    "name", ["capture_stopped", "temperature_high", "storage_full", "battery_low"]
)
def test_self_stop_events_map_to_camera_stopped(name):
    clock, fake, mon = make()
    step(clock, mon)
    mon.begin_recording()
    fake.emit(name)
    assert step(clock, mon, 1) == [("camera_stopped", name)]
    assert step(clock, mon, 6, n=2) == []  # the status read does not repeat it


def test_event_and_status_drop_report_once():
    clock, fake, mon = make()
    step(clock, mon)
    mon.begin_recording()
    fake.emit("temperature_high")
    fake.recording = False
    ev = step(clock, mon, 6, n=3)
    assert ev == [("camera_stopped", "temperature_high")]


def test_silent_status_drop_is_reported_once():
    clock, fake, mon = make()
    step(clock, mon)
    mon.begin_recording()
    step(clock, mon, 1)
    fake.recording = False  # the camera stopped without telling us
    ev = step(clock, mon, 6, n=3)
    assert ev == [("camera_stopped", "capture_stopped")]


def test_disconnected_event_is_a_loss():
    clock, fake, mon = make()
    step(clock, mon)
    mon.begin_recording()
    fake.emit("disconnected")
    assert ("camera_lost", "") in step(clock, mon, 1)


def test_poll_never_calls_the_helper():
    clock, fake, mon = make()
    assert mon.poll(clock.now_mono_us()) == []
    assert fake.calls == [] and fake.starts == 0


def test_error_clears_when_the_camera_goes_away():
    clock = FakeClock()
    mode = ["control"]

    def factory():
        raise FileNotFoundError("orchados-camera")

    mon = CameraMonitor(CameraConfig(), clock, factory, lambda: mode[0])
    step(clock, mon)
    assert mon.state() == CameraState.ERROR
    mode[0] = "absent"
    step(clock, mon, 2, n=2)
    assert mon.state() == CameraState.ABSENT


def test_worker_thread_runs_and_stops():
    import threading
    import time

    from orchados_recorder import camera as cam_mod

    cam_mod.WORKER_PERIOD_S, old = 0.01, cam_mod.WORKER_PERIOD_S
    try:
        clock, fake, mon = make()
        mon.start()
        deadline = time.monotonic() + 3
        while mon.state() != CameraState.READY and time.monotonic() < deadline:
            time.sleep(0.01)
        assert mon.state() == CameraState.READY
        mon.close()
        assert not any(t.name == "camera-monitor" for t in threading.enumerate())
    finally:
        cam_mod.WORKER_PERIOD_S = old


def test_status_read_right_after_start_is_not_a_stop():
    clock, fake, mon = make()
    step(clock, mon, 6)  # the next status read is due
    mon.begin_recording()
    fake.recording = False  # the camera has not reported "recording" yet
    assert step(clock, mon, 1, n=3) == []  # no status read in the grace period
    fake.recording = True
    assert step(clock, mon, 6, n=2) == []
    assert mon.state() == CameraState.RECORDING


class SlowTrackingClock(FakeClock):
    """`tracking()` costs 20 ms, like a `chronyc` fork on the Pi."""

    def __init__(self, **kw):
        super().__init__(**kw)
        self.tracking_calls = 0

    def tracking(self):
        self.tracking_calls += 1
        self.advance_us(20_000)
        return super().tracking()


def test_pair_gps_time_is_the_midpoint_of_the_query():
    from orchados_recorder.gpstime import unix_ns_to_gps_ns

    for fed in (True, False):
        clock = SlowTrackingClock()
        fake = FakeCameraHelper(clock, rtt_us=2000)
        mon = CameraMonitor(CameraConfig(), clock, fake.new_link, fake.usb_mode)
        if fed:  # the recorder hands over its once-a-second clock state
            mon.set_clock_locked(True)
        step(clock, mon)
        mon.begin_recording()
        calls_before = clock.tracking_calls
        step(clock, mon, 1, n=3)
        pairs = mon.drain_pairs()
        assert len(pairs) == 3
        for pair, entry_unix_ns in zip(pairs, fake.media_time_unix_ns, strict=True):
            assert pair.rtt_us == 2000
            assert pair.gps_time_ns == unix_ns_to_gps_ns(entry_unix_ns + 1_000_000)
        if fed:
            assert clock.tracking_calls == calls_before == 0

    mon.set_clock_locked(False)
    step(clock, mon, 1)
    assert mon.drain_pairs()[0].gps_time_ns is None


def test_malformed_reply_drops_the_link_not_the_worker():
    clock, fake, mon = make()
    step(clock, mon)
    mon.begin_recording()
    real = fake._data
    fake._data = lambda cmd, args: {} if cmd == "media_time" else real(cmd, args)
    assert ("camera_lost", "") in step(clock, mon, 1)  # KeyError is not raised
    fake._data = real
    ev = step(clock, mon, 3, n=2)
    assert ("camera_regained", "") in ev
    assert mon.state() == CameraState.RECORDING


def test_worker_thread_survives_any_exception(monkeypatch, caplog):
    import time

    from orchados_recorder import camera as cam_mod

    monkeypatch.setattr(cam_mod, "WORKER_PERIOD_S", 0.01)
    monkeypatch.setattr(cam_mod, "ERROR_BACKOFF_S", 0.01)
    clock, fake, mon = make()
    real_step, failures = mon.step, [2]

    def flaky(now):
        if failures[0]:
            failures[0] -= 1
            raise RuntimeError("unexpected")
        real_step(now)

    mon.step = flaky
    mon.start()
    try:
        deadline = time.monotonic() + 3
        while mon.state() != CameraState.READY and time.monotonic() < deadline:
            time.sleep(0.01)
        assert mon.state() == CameraState.READY
        assert mon._thread.is_alive()
        assert "unexpected" in caplog.text
    finally:
        mon.close()


def test_prepared_again_after_each_stop():
    clock, fake, mon = make()
    step(clock, mon)
    mon.begin_recording()
    step(clock, mon, 1, n=2)
    assert "prepare" not in [c for c, _ in fake.calls[3:]]  # never while recording
    mon.end_recording()
    assert not mon.precheck_ok()  # not prepared yet
    fake.calls.clear()
    step(clock, mon)
    assert [c for c, _ in fake.calls] == ["status", "prepare"]  # idle confirmed first
    assert mon.precheck_ok()


def test_no_prepare_while_the_camera_records():
    clock, fake, mon = make()
    fake.recording = True  # a recording the kit did not start (or a late stop)
    step(clock, mon, 1, n=3)
    assert "prepare" not in [c for c, _ in fake.calls]
    fake.recording = False
    step(clock, mon, 5, n=2)
    assert "prepare" in [c for c, _ in fake.calls]


def test_unprepared_camera_fails_the_precheck_and_the_start():
    from orchados_recorder.camera import PREPARE_RETRY_US

    clock, fake, mon = make()
    fake.fail_commands = {"prepare"}
    step(clock, mon)
    assert mon.state() == CameraState.READY and not mon.precheck_ok()
    fake.calls.clear()
    with pytest.raises(HelperError, match="not prepared"):
        mon.begin_recording()
    assert fake.calls == []  # nothing sent, the camera does not record
    fake.fail_commands = set()
    step(clock, mon, 1)
    assert not mon.precheck_ok()  # retried only after a while
    clock.advance_us(PREPARE_RETRY_US)
    step(clock, mon, 1)
    assert mon.precheck_ok()


def test_begin_recording_does_not_wait_long_for_the_worker(monkeypatch):
    import threading
    import time

    from orchados_recorder import camera as cam_mod

    monkeypatch.setattr(cam_mod, "BEGIN_LOCK_WAIT_S", 0.05)
    clock, fake, mon = make()
    step(clock, mon)
    held, release = threading.Event(), threading.Event()

    def worker():  # a worker step stuck in the helper
        with mon._io:
            held.set()
            release.wait(5)

    t = threading.Thread(target=worker)
    t.start()
    held.wait(1)
    t0 = time.monotonic()
    try:
        with pytest.raises(HelperError, match="busy"):
            mon.begin_recording()
        assert time.monotonic() - t0 < 1
    finally:
        release.set()
        t.join()


def test_no_prepare_after_a_warning_event_while_still_recording():
    """battery_low (and maybe temperature_high) can be a warning: the camera
    goes on recording. prepare waits for a status read that shows it idle."""
    clock, fake, mon = make()
    step(clock, mon)
    mon.begin_recording()
    fake.calls.clear()
    fake.emit("battery_low")
    assert fake.recording  # the fake keeps recording on a warning
    step(clock, mon, 1, n=8)
    assert "prepare" not in [c for c, _ in fake.calls]
    assert mon.state() == CameraState.RECORDING  # the status read says so
    fake.recording = False
    step(clock, mon, 1, n=6)
    assert "prepare" in [c for c, _ in fake.calls]
    assert mon.precheck_ok()


def test_fake_stops_on_capture_stopped_only():
    clock, fake, mon = make()
    step(clock, mon)
    mon.begin_recording()
    for name in ("battery_low", "temperature_high"):
        fake.emit(name)
        assert fake.recording
    fake.emit("capture_stopped")
    assert not fake.recording
