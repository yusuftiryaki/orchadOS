import hashlib
import json
import os
from datetime import datetime
from pathlib import Path

from orchados_recorder.clock import FakeClock
from orchados_recorder.fakes import FakeRig
from orchados_recorder.protocol import (
    Result,
    TransferError,
    TransferState,
)
from orchados_recorder.transfer import (
    SessionWindow,
    VideoTransfer,
    find_card_partition,
    match_manual,
    plan_transfer,
)

DIR = "/DCIM/Camera01/"
GIB = 1 << 30


def name(hhmmss, lens="00", part=1, day="20261221"):
    return f"VID_{day}_{hhmmss}_{lens}_{part:03d}.insv"


def put_card(card: Path, names: list[str], size=64) -> None:
    d = card / "DCIM" / "Camera01"
    d.mkdir(parents=True, exist_ok=True)
    for n in names:
        (d / n).write_bytes(n.encode() * size)


def make_session(
    ssd: Path,
    sid: str,
    files=None,
    start="2026-12-21T07:00:00.000Z",
    stop="2026-12-21T07:40:00.000Z",
    serial="IAREA2312ABCD",
):
    d = ssd / "sessions" / sid
    (d / "gnss").mkdir(parents=True, exist_ok=True)
    (d / "video").mkdir(exist_ok=True)
    (d / "gnss" / "session.json").write_text(
        json.dumps(
            {
                "session_id": sid,
                "start": {"utc": start},
                "stop": {"utc": stop},
                "clock_state_at_start": "pps",
            }
        )
    )
    if files is not None:
        (d / "video" / "camera_record.json").write_text(
            json.dumps(
                {
                    "schema": "orchados.kit_camera/1",
                    "session_id": sid,
                    "camera": {"serial": serial},
                    "files": files,
                    "source": "kit",
                }
            )
        )
    return d


def make(tmp_path, *, free=1000 * GIB, hook=None, usb="transfer", chunk=1 << 20, **kw):
    ssd, card = tmp_path / "ssd", tmp_path / "card"
    ssd.mkdir(exist_ok=True)
    card.mkdir(exist_ok=True)
    clock = FakeClock()
    mode = {"v": usb}
    t = VideoTransfer(
        ssd,
        lambda part, mp: None,
        lambda mp: None,
        card_finder=lambda: Path("/dev/fake1"),
        usb_mode=lambda: mode["v"],
        clock=clock,
        mount_point=card,
        free_bytes=lambda p: free,
        after_copy=hook,
        chunk_bytes=chunk,
        **kw,
    )
    return t, ssd, card, clock, mode


def drive(t, limit=50):
    seen = [t.state]
    for _ in range(limit):
        if t.state in (TransferState.DONE, TransferState.ERROR):
            break
        t.step()
        if seen[-1] != t.state:
            seen.append(t.state)
    return seen


def sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def transfer_doc(ssd, sid="S-1"):
    return json.loads((ssd / "sessions" / sid / "video" / "transfer.json").read_text())


# --- planning -----------------------------------------------------------------


def test_plan_kit_files(tmp_path):
    ssd, card = tmp_path / "ssd", tmp_path / "card"
    n1, n2 = name("070100"), name("070100", part=2)
    put_card(card, [n1, n2])
    (card / "DCIM/Camera01" / (n1[:-5] + ".lrv")).write_bytes(b"x")
    make_session(ssd, "S-1", files=[DIR + n1, DIR + n2, DIR + n1[:-5] + ".lrv"])
    plan = plan_transfer(ssd, card)
    assert [(p.session_id, p.camera_path) for p in plan] == [("S-1", DIR + n1), ("S-1", DIR + n2)]
    assert plan[0].size == len(n1.encode()) * 64


def test_manual_match_window():
    def at(h, m):
        return datetime(2026, 12, 21, h, m)

    s1 = SessionWindow("S-1", at(10, 0), at(10, 40))
    files = [name("095600"), name("095400"), name("100000", part=2)]
    out = match_manual([s1], files, {"CAM": "2026-12-20T00:00:00Z"}, "CAM")
    assert out == {"S-1": [name("095600"), name("100000", part=2)]}
    # no clock set for the serial: nothing is matched
    assert match_manual([s1], files, {"OTHER": "x"}, "CAM") == {}
    assert match_manual([s1], files, {}, None) == {}


def test_manual_match_nearer_start_wins():
    def at(h, m):
        return datetime(2026, 12, 21, h, m)

    a = SessionWindow("A", at(10, 0), at(10, 40))
    b = SessionWindow("B", at(10, 15), at(10, 50))
    out = match_manual([a, b], [name("102000")], {"C": "t"}, "C")
    assert out == {"B": [name("102000")]}


def test_foreign_files_untouched(tmp_path):
    t, ssd, card, _clock, _m = make(tmp_path)
    make_session(ssd, "S-1")  # skipped camera: no record
    stray = name("120000")
    put_card(card, [stray])
    assert plan_transfer(ssd, card, clock_set={"C": "t"}, serial="C") == []
    t.begin()
    drive(t)
    assert t.pending_deletes() == {}
    assert (card / "DCIM/Camera01" / stray).exists()


def test_manual_session_gets_a_manual_record(tmp_path):
    t, ssd, card, clock, _m = make(tmp_path, clock_set={"C": "2026-12-20T10:00:00Z"}, serial="C")
    n = name("095800")  # clock offset is +3 h: session starts 10:00 local
    put_card(card, [n, name("095800", lens="10")])
    make_session(ssd, "S-1")
    t.begin()
    drive(t)
    assert t.state == TransferState.DONE
    rec = json.loads((ssd / "sessions/S-1/video/camera_record.json").read_text())
    assert rec["source"] == "manual"
    assert rec["match"]["clock_set_at"] == "2026-12-20T10:00:00Z"
    assert rec["match"]["file_start_local"] == "2026-12-21T09:58:00"
    assert rec["match"]["session_start_local"] == "2026-12-21T10:00:00"
    assert (ssd / "sessions/S-1/video" / n).exists()


def test_manual_never_rematches_a_bound_file(tmp_path):
    ssd, card = tmp_path / "ssd", tmp_path / "card"
    n = name("070500")
    put_card(card, [n])
    make_session(ssd, "S-1", files=[DIR + n])
    make_session(ssd, "S-2")  # skipped camera, window contains the file
    plan = plan_transfer(ssd, card, utc_offset_s=0, clock_set={"C": "t"}, serial="C")
    assert {p.session_id for p in plan} == {"S-1"}


def test_unsettled_kit_session_is_not_matched_by_hand(tmp_path):
    """A kit session's pending (power cut mid-session) waits for the late stop or
    list; its window never takes files as a manual match."""
    ssd, card = tmp_path / "ssd", tmp_path / "card"
    put_card(card, [name("100500")])
    d = make_session(ssd, "S-1")
    (d / "video" / "camera_pending.json").write_text(
        json.dumps({"session_id": "S-1", "camera_serial": "C", "start_unix_ns": 1})
    )
    assert plan_transfer(ssd, card, utc_offset_s=10800, clock_set={"C": "t"}, serial="C") == []


# --- copying ------------------------------------------------------------------


def one_session(tmp_path, **kw):
    t, ssd, card, clock, mode = make(tmp_path, **kw)
    names = [name("070100"), name("070100", part=2)]
    put_card(card, names, size=2000)
    make_session(ssd, "S-1", files=[DIR + n for n in names])
    return t, ssd, card, clock, mode, names


def test_copy_and_verify(tmp_path):
    t, ssd, card, _c, _m, names = one_session(tmp_path)
    assert t.begin() == Result.OK
    assert t.state == TransferState.WAITING_MODE
    seen = drive(t)
    assert seen == [
        TransferState.WAITING_MODE,
        TransferState.COPYING,
        TransferState.VERIFYING,
        TransferState.DONE,
    ]
    doc = transfer_doc(ssd)
    assert doc["schema"] == "orchados.kit_video_transfer/1"
    assert doc["session_id"] == "S-1"
    for f, n in zip(doc["files"], names, strict=True):
        dst = ssd / "sessions/S-1/video" / n
        assert f["name"] == n and f["camera_path"] == DIR + n
        assert f["bytes"] == dst.stat().st_size
        assert f["sha256"] == sha(dst) == sha(card / "DCIM/Camera01" / n)
        assert f["copied_at"] and f["verified_at"] and f["deleted_at"] is None
    assert t.done_mib == t.total_mib == 1
    assert t.error == TransferError.NONE
    assert set(t.pending_deletes()) == {DIR + n for n in names}


def test_verify_mismatch(tmp_path):
    def corrupt(path: Path):
        with open(path, "r+b") as f:
            f.write(b"\x00\x00")

    t, ssd, _card, _c, _m, names = one_session(tmp_path, hook=corrupt)
    t.begin()
    drive(t)
    assert t.state == TransferState.ERROR and t.error == TransferError.VERIFY_FAILED
    assert t.pending_deletes() == {}
    assert not (ssd / "sessions/S-1/video" / names[0]).exists()
    doc = transfer_doc(ssd)
    assert all(f["verified_at"] is None for f in doc["files"])


def test_transfer_resumes_after_unplug(tmp_path):
    calls = {"n": 0}
    holder = {}

    def unplug(path_name, done):
        calls["n"] += 1
        if path_name.endswith("_002.insv") and done > 0:
            holder["mode"]["v"] = "absent"

    t, ssd, card, _c, mode, names = one_session(tmp_path, chunk=1000, progress=unplug)
    holder["mode"] = mode
    t.begin()
    drive(t)
    assert t.state == TransferState.ERROR and t.error == TransferError.COPY_FAILED
    video = ssd / "sessions/S-1/video"
    assert (video / names[0]).exists() and not (video / names[1]).exists()
    assert not list(video.glob("*.part"))
    mode["v"] = "transfer"
    copies = []
    t._progress = lambda n, d: copies.append(n)
    assert t.begin() == Result.OK
    drive(t)
    assert t.state == TransferState.DONE
    assert set(copies) == {names[1]}
    assert (video / names[1]).exists()


def test_transfer_refuses_when_ssd_short(tmp_path):
    t, ssd, _card, _c, _m, names = one_session(tmp_path, free=10 * GIB)
    t.begin()
    drive(t)
    assert t.state == TransferState.ERROR and t.error == TransferError.SSD_FULL
    assert not (ssd / "sessions/S-1/video" / names[0]).exists()


def test_mode_timeout(tmp_path):
    t, _ssd, _card, clock, _m, _n = one_session(tmp_path, usb="control")
    t.begin()
    t.step()
    assert t.state == TransferState.WAITING_MODE
    clock.advance_us(601 * 1_000_000)
    t.step()
    assert t.state == TransferState.ERROR and t.error == TransferError.MODE_TIMEOUT


def test_mount_failure(tmp_path):
    t, _ssd, _card, clock, _m, _n = one_session(tmp_path)

    def bad(part, mp):
        raise OSError("no")

    t._mount = bad
    t.begin()
    drive(t)
    assert t.state == TransferState.WAITING_MODE  # retried while the card settles
    clock.advance_us(9_000_000)
    drive(t)
    assert t.state == TransferState.WAITING_MODE
    clock.advance_us(2_000_000)
    drive(t)
    assert t.error == TransferError.MOUNT_FAILED


def test_mount_retried_while_the_card_settles(tmp_path):
    t, ssd, _card, clock, _m, names = one_session(tmp_path)
    tries = []

    def late(part, mp):  # udev has not made the partition's node yet
        tries.append(part)
        if len(tries) < 3:
            raise OSError("mount: wrong fs type")

    t._mount = late
    t.begin()
    for _ in range(5):
        t.step()
        clock.advance_us(1_000_000)
    drive(t)
    assert t.state == TransferState.DONE and len(tries) == 3
    assert (ssd / "sessions/S-1/video" / names[0]).exists()


def test_begin_busy_and_idle_states(tmp_path):
    t, *_ = one_session(tmp_path)
    assert t.begin() == Result.OK
    assert t.begin() == Result.BUSY


def test_begin_without_ssd(tmp_path):
    t, ssd, *_ = make(tmp_path)
    ssd.rmdir()
    assert t.begin() == Result.SD_MISSING


def test_find_card_partition(tmp_path):
    dev = tmp_path / "devices/usb1/1-1"
    blk = dev / "host0/target/block/sdb"
    (blk / "sdb1").mkdir(parents=True)
    (dev / "idVendor").write_text("2e1a\n")
    (dev / "idProduct").write_text("1005\n")
    other = tmp_path / "devices/usb1/1-2/host0/block/sda"
    (other / "sda1").mkdir(parents=True)
    (tmp_path / "devices/usb1/1-2/idVendor").write_text("0781\n")
    (tmp_path / "devices/usb1/1-2/idProduct").write_text("5581\n")
    sys_block = tmp_path / "block"
    sys_block.mkdir()
    os.symlink(blk, sys_block / "sdb")
    os.symlink(other, sys_block / "sda")
    nodes = tmp_path / "dev"
    nodes.mkdir()
    assert find_card_partition(sys_block, nodes) is None  # no device node yet
    (nodes / "sdb").touch()
    assert find_card_partition(sys_block, nodes) is None  # the partition's node is coming
    (nodes / "sdb1").touch()
    assert find_card_partition(sys_block, nodes) == nodes / "sdb1"
    (blk / "sdb1").rmdir()  # no partition table: the whole disk
    assert find_card_partition(sys_block, nodes) == nodes / "sdb"
    (dev / "idProduct").write_text("1004\n")
    assert find_card_partition(sys_block, nodes) is None


# --- the recorder -------------------------------------------------------------

START_CMD = "01 07 03 53 2d 31 04 50 2d 31 32"  # start_session("S-1", "P-12"), seq 7


def rig_with_session(tmp_path):
    rig = FakeRig(tmp_path / "ssd", with_camera=True)
    rig.run(seconds=3)
    names = [name("070100"), name("070100", part=2)]
    put_card(rig.card, names, size=2000)
    make_session(rig.ssd, "S-1", files=[DIR + n for n in names])
    rig.camera_helper.files = [DIR + n for n in names] + [DIR + n[:-5] + ".lrv" for n in names]
    return rig, names


def transfer_cmd(seq=7):
    return bytes([0x04, seq])


class Fields:
    def __init__(self, st: bytes) -> None:
        self.transfer_state = st[81]
        self.transfer_error = st[82]
        self.transfer_done_mib = int.from_bytes(st[83:87], "little")
        self.transfer_total_mib = int.from_bytes(st[87:91], "little")
        self.pending_delete = int.from_bytes(st[91:93], "little")


def status_fields(rig):
    return Fields(rig.status())


def test_transfer_refused_while_recording(tmp_path):
    rig = FakeRig(tmp_path / "ssd")
    rig.run(seconds=3)
    rig.cmd(START_CMD)
    rig.run(seconds=1)
    rig.command(transfer_cmd())
    assert rig.recorder.last_cmd_result == Result.ALREADY_RECORDING


def test_transfer_busy_and_start_refused_while_transfer_runs(tmp_path):
    rig, _names = rig_with_session(tmp_path)
    rig.camera_helper.mode = "absent"
    rig.command(transfer_cmd())
    assert rig.recorder.last_cmd_result == Result.OK
    rig.command(transfer_cmd(8))
    assert rig.recorder.last_cmd_result == Result.BUSY
    rig.cmd(START_CMD)
    assert rig.recorder.last_cmd_result == Result.BUSY
    assert status_fields(rig).transfer_state == TransferState.WAITING_MODE


def test_transfer_without_ssd(tmp_path):
    from orchados_recorder.ssd import SsdStatus

    rig = FakeRig(
        tmp_path / "ssd",
        with_camera=True,
        ssd_status=SsdStatus(present=False, free_mib=0, error=False),
    )
    rig.run(seconds=3)
    rig.command(transfer_cmd())
    assert rig.recorder.last_cmd_result == Result.SD_MISSING


def test_delete_after_return_to_control(tmp_path):
    rig, names = rig_with_session(tmp_path)
    rig.camera_helper.mode = "transfer"
    rig.run(seconds=3)
    rig.command(transfer_cmd())
    rig.run(seconds=4)
    st = status_fields(rig)
    assert st.transfer_state == TransferState.DONE
    assert st.pending_delete == 2
    assert st.transfer_done_mib == st.transfer_total_mib
    assert rig.camera_helper.files  # nothing deleted while in transfer mode
    rig.camera_helper.mode = "control"
    rig.run(seconds=40)
    assert rig.camera_helper.files == []
    deletes = [a["files"] for c, a in rig.camera_helper.calls if c == "delete"]
    assert sorted(deletes[0]) == sorted(
        [DIR + n for n in names] + [DIR + n[:-5] + ".lrv" for n in names]
    )
    doc = transfer_doc(rig.ssd)
    assert all(f["deleted_at"] for f in doc["files"])
    assert status_fields(rig).pending_delete == 0
    assert (rig.card / "DCIM/Camera01" / names[0]).exists()  # the card is never written


def test_delete_failure_keeps_the_item(tmp_path):
    rig, names = rig_with_session(tmp_path)
    rig.camera_helper.mode = "transfer"
    rig.run(seconds=3)
    rig.command(transfer_cmd())
    rig.run(seconds=4)
    rig.camera_helper.fail_commands = {"delete"}
    rig.camera_helper.mode = "control"
    rig.run(seconds=40)
    assert status_fields(rig).pending_delete == 2
    assert all(f["deleted_at"] is None for f in transfer_doc(rig.ssd)["files"])
    rig.camera_helper.fail_commands = set()
    rig.run(seconds=40)
    assert status_fields(rig).pending_delete == 0


def test_tick_does_not_copy_or_wait_for_the_worker(tmp_path):
    rig, _names = rig_with_session(tmp_path)
    rig.camera_helper.mode = "transfer"
    rig.run(seconds=3)
    jobs = []
    rig.recorder.deps.run_in_background = jobs.append
    rig.command(transfer_cmd())
    rig.run(seconds=3)  # ticks only queue the work
    assert status_fields(rig).transfer_state == TransferState.WAITING_MODE
    assert len(jobs) == 1  # one job at a time
    assert not (rig.ssd / "sessions/S-1/video/transfer.json").exists()
    jobs.pop()()  # the worker runs: now the copy proceeds
    assert status_fields(rig).transfer_state == TransferState.DONE
    assert transfer_doc(rig.ssd)["files"]


def test_real_preview_name_is_deleted_with_the_video(tmp_path):
    rig = FakeRig(tmp_path / "ssd", with_camera=True)
    rig.run(seconds=3)
    n = "VID_20261221_152459_00_010.insv"
    put_card(rig.card, [n])
    make_session(rig.ssd, "S-1", files=[DIR + n])
    rig.camera_helper.files = [DIR + n, DIR + "LRV_20261221_152459_01_010.lrv", DIR + "other.insv"]
    rig.camera_helper.mode = "transfer"
    rig.run(seconds=3)
    rig.command(transfer_cmd())
    rig.run(seconds=4)
    rig.camera_helper.mode = "control"
    rig.run(seconds=40)
    assert rig.camera_helper.files == [DIR + "other.insv"]


def test_pending_file_gone_from_the_camera_clears(tmp_path):
    rig, names = rig_with_session(tmp_path)
    rig.camera_helper.mode = "transfer"
    rig.run(seconds=3)
    rig.command(transfer_cmd())
    rig.run(seconds=4)
    assert status_fields(rig).pending_delete == 2
    # deleted by hand on the camera; another recording is still listed
    rig.camera_helper.files = [DIR + name("120000")]
    rig.camera_helper.mode = "control"
    rig.run(seconds=40)
    assert status_fields(rig).pending_delete == 0
    assert all(f["deleted_at"] for f in transfer_doc(rig.ssd)["files"])
    assert not [c for c, _ in rig.camera_helper.calls if c == "delete"]


def test_empty_listing_never_marks_deletes(tmp_path):
    rig, names = rig_with_session(tmp_path)
    rig.camera_helper.mode = "transfer"
    rig.run(seconds=3)
    rig.command(transfer_cmd())
    rig.run(seconds=4)
    on_card = list(rig.camera_helper.files)
    rig.camera_helper.files = []  # a transient empty listing (busy camera)
    rig.camera_helper.mode = "control"
    rig.run(seconds=40)
    assert status_fields(rig).pending_delete == 2
    assert all(f["deleted_at"] is None for f in transfer_doc(rig.ssd)["files"])
    assert "list" in [c for c, _ in rig.camera_helper.calls]
    rig.camera_helper.files = on_card  # the next listing is right
    rig.run(seconds=40)
    assert status_fields(rig).pending_delete == 0
    assert rig.camera_helper.files == []


def test_fadvise_dontneed_on_the_copy_and_the_verify_read(tmp_path, monkeypatch):
    calls = []
    monkeypatch.setattr(
        os, "posix_fadvise", lambda fd, off, ln, adv: calls.append(adv), raising=False
    )
    t, _ssd, _card, _c, _m, _names = one_session(tmp_path)
    t.begin()
    drive(t)
    assert t.state == TransferState.DONE
    # write + read-back for each of the two files
    assert calls.count(os.POSIX_FADV_DONTNEED) == 4


def manual_rig(tmp_path, serial_known=True):
    rig = FakeRig(tmp_path / "ssd", with_camera=True)
    rig.run(seconds=3)  # the monitor connects: last_serial is remembered
    rig.camera.clock_set_serials["IAREA2312ABCD"] = "2026-12-20T10:00:00Z"
    if not serial_known:
        rig.camera.last_serial = None
    make_session(rig.ssd, "S-2")  # camera skipped; 07:00Z-07:40Z = 10:00 local
    put_card(rig.card, [name("095800"), name("095800", lens="10")])
    rig.camera_helper.mode = "transfer"  # the monitor drops its info
    rig.run(seconds=4)
    assert rig.camera.info() is None
    rig.command(transfer_cmd())
    rig.run(seconds=4)
    return rig


def test_manual_match_uses_the_remembered_serial_in_transfer_mode(tmp_path):
    rig = manual_rig(tmp_path)
    assert status_fields(rig).transfer_state == TransferState.DONE
    rec = json.loads((rig.ssd / "sessions/S-2/video/camera_record.json").read_text())
    assert rec["source"] == "manual" and rec["camera"]["serial"] == "IAREA2312ABCD"
    assert len(rec["files"]) == 2


def test_no_manual_match_without_a_known_serial(tmp_path):
    rig = manual_rig(tmp_path, serial_known=False)
    assert status_fields(rig).transfer_state == TransferState.DONE
    assert not (rig.ssd / "sessions/S-2/video/camera_record.json").exists()


def test_last_serial_is_persisted_and_seeded(tmp_path):
    rig = FakeRig(tmp_path / "ssd", with_camera=True)
    rig.run(seconds=4)
    state = json.loads((rig.ssd / "kit-camera-state.json").read_text())
    assert state["last_serial"] == "IAREA2312ABCD"
    rig2 = FakeRig(tmp_path / "ssd", with_camera=True)  # a restart: seeded before connecting
    assert rig2.camera.last_serial == "IAREA2312ABCD"


def test_ssd_vanishing_fails_the_transfer(tmp_path):
    from orchados_recorder.ssd import SsdStatus

    rig, _names = rig_with_session(tmp_path)
    rig.camera_helper.mode = "absent"
    rig.command(transfer_cmd())
    rig.ssd_status = SsdStatus(present=False, free_mib=0, error=False)
    rig.run(seconds=3)
    st = status_fields(rig)
    assert st.transfer_state == TransferState.ERROR
    assert st.transfer_error == TransferError.COPY_FAILED


def test_begin_is_busy_while_a_delete_runs(tmp_path):
    rig, _names = rig_with_session(tmp_path)
    rig.recorder._delete_busy = True
    rig.command(transfer_cmd())
    assert rig.recorder.last_cmd_result == Result.BUSY
