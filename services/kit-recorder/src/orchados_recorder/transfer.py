"""Kayıtları aktar: copy the camera card's videos to the SSD, verify, delete.

The crew puts the camera in file-transfer mode (USB `2e1a:1005`); the card is
mounted read-only and never written. Files of sessions that have a
`camera_record.json` are copied to `sessions/<id>/video/`, hashed, read back
and re-hashed; `video/transfer.json` is the log. Once the camera is back in
control mode the recorder deletes the verified files through the SDK
(`pending_deletes`, `mark_deleted`). Videos shot by hand in a session whose
camera was skipped are matched to the session by their file name's start time
(docs/arayuzler.md "Kayıtları aktar").
"""

from __future__ import annotations

import hashlib
import json
import logging
import math
import os
import re
import shutil
import subprocess
import threading
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

from .camera import USB_PRODUCT_TRANSFER, USB_VENDOR, usb_camera_mode
from .protocol import Result, TransferError, TransferState
from .session import (
    CAMERA_RECORD_SCHEMA,
    load_camera_state,
    write_camera_record,
    write_json_atomic,
)

log = logging.getLogger(__name__)

TRANSFER_SCHEMA = "orchados.kit_video_transfer/1"
CARD_MOUNT = Path("/run/orchados/camera-card")
MODE_WAIT_S = 600
# The card's partition (and its /dev node) can come a moment after the disk:
# a failed mount is tried again for this long after the card first shows up.
MOUNT_RETRY_S = 10
MIN_FREE_AFTER_GIB = 20
MATCH_SLACK = timedelta(minutes=5)
PENDING_TTL_US = 30_000_000
CHUNK_BYTES = 4 << 20
_MIB = 1 << 20
VID_RE = re.compile(r"^VID_(\d{8})_(\d{6})_\d{2}_\d{3}\.insv$")
ACTIVE = (TransferState.WAITING_MODE, TransferState.COPYING, TransferState.VERIFYING)


# --- the card ------------------------------------------------------------------


def find_card_partition(
    sysfs_block: Path = Path("/sys/block"), dev: Path = Path("/dev")
) -> Path | None:
    """The `/dev/sdX1` of the disk whose USB parent is the camera in transfer mode
    (the whole disk if it has no partition). None until udev has made the node."""
    try:
        disks = sorted(sysfs_block.iterdir())
    except OSError:
        return None
    for disk in disks:
        if not disk.name.startswith("sd"):
            continue
        real = disk.resolve()
        for parent in real.parents:
            try:
                vendor = (parent / "idVendor").read_text().strip().lower()
                product = (parent / "idProduct").read_text().strip().lower()
            except OSError:
                continue
            if vendor == USB_VENDOR and product == USB_PRODUCT_TRANSFER:
                part = disk.name + "1"
                node = Path(dev) / (part if (real / part).exists() else disk.name)
                return node if node.exists() else None
            break
    return None


def real_mount(part: Path, mountpoint: Path) -> None:
    mountpoint.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        ["mount", "-t", "exfat", "-o", "ro,noexec,nosuid,nodev", str(part), str(mountpoint)],
        check=True,
        capture_output=True,
        timeout=60,
    )


def real_umount(mountpoint: Path) -> None:
    subprocess.run(["umount", str(mountpoint)], check=True, capture_output=True, timeout=60)


def card_index(card_root: Path) -> dict[str, Path]:
    """Every `VID_*.insv` on the card by file name (side files and MISC/ skipped)."""
    found: dict[str, Path] = {}
    for p in sorted(Path(card_root).rglob("VID_*.insv")):
        if "MISC" in p.relative_to(card_root).parts:
            continue
        if VID_RE.match(p.name):
            found[p.name] = p
    return found


def _camera_path(card_root: Path, p: Path) -> str:
    return "/" + p.relative_to(card_root).as_posix()


# --- planning ------------------------------------------------------------------


@dataclass(frozen=True)
class PlannedFile:
    session_id: str
    camera_path: str
    size: int


@dataclass(frozen=True)
class SessionWindow:
    session_id: str
    start_local: datetime  # camera local time
    stop_local: datetime


def _file_start(name: str) -> datetime | None:
    m = VID_RE.match(name)
    return datetime.strptime(m.group(1) + m.group(2), "%Y%m%d%H%M%S") if m else None


def match_manual(
    sessions: list[SessionWindow],
    files: list[str],
    clock_set: Mapping[str, str],
    serial: str | None,
) -> dict[str, list[str]]:
    """Session id -> the file names shot by hand during it. A recording (both
    lenses, every part: they share the name's start time) belongs to the session
    whose window holds its start, up to 5 min before the session; with several
    the nearest session start wins. No match while the camera's clock was never
    set from the Pi or the camera's serial is unknown (nothing is guessed)."""
    if serial is None or serial not in clock_set:
        return {}
    groups: dict[datetime, list[str]] = {}
    for f in files:
        start = _file_start(Path(f).name)
        if start is not None:
            groups.setdefault(start, []).append(f)
    out: dict[str, list[str]] = {}
    for start, names in sorted(groups.items()):
        near = [s for s in sessions if s.start_local - MATCH_SLACK <= start <= s.stop_local]
        if near:
            best = min(near, key=lambda s: abs(start - s.start_local))
            out.setdefault(best.session_id, []).extend(sorted(names, key=lambda n: Path(n).name))
    return out


def _read_json(path: Path) -> dict | None:
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return doc if isinstance(doc, dict) else None


def _utc(text: object) -> datetime | None:
    if not isinstance(text, str):
        return None
    try:
        return (
            datetime.fromisoformat(text.replace("Z", "+00:00")).astimezone(UTC).replace(tzinfo=None)
        )
    except ValueError:
        return None


def _session_dirs(ssd_root: Path) -> list[Path]:
    try:
        return sorted(p for p in (Path(ssd_root) / "sessions").iterdir() if p.is_dir())
    except OSError:
        return []


def _windows(ssd_root: Path, utc_offset_s: int) -> list[SessionWindow]:
    """Sessions whose camera was skipped (no record, nothing pending)."""
    out = []
    for d in _session_dirs(ssd_root):
        video = d / "video"
        if (video / "camera_record.json").exists() or (video / "camera_pending.json").exists():
            continue
        meta = _read_json(d / "gnss" / "session.json")
        if meta is None:
            continue
        start = _utc((meta.get("start") or {}).get("utc"))
        stop = _utc((meta.get("stop") or {}).get("utc"))
        if start is None or stop is None:
            continue
        shift = timedelta(seconds=utc_offset_s)
        out.append(SessionWindow(d.name, start + shift, stop + shift))
    return out


def _bound_names(ssd_root: Path) -> set[str]:
    names: set[str] = set()
    for d in _session_dirs(ssd_root):
        rec = _read_json(d / "video" / "camera_record.json")
        if rec:
            names.update(Path(str(f)).name for f in rec.get("files", []))
    return names


def _verified_names(session_dir: Path) -> set[str]:
    doc = _read_json(session_dir / "video" / "transfer.json") or {}
    return {
        f["name"]
        for f in doc.get("files", [])
        if f.get("verified_at") and (session_dir / "video" / f["name"]).exists()
    }


def _plan(
    ssd_root: Path,
    card_root: Path,
    utc_offset_s: int,
    clock_set: Mapping[str, str],
    serial: str | None,
) -> tuple[list[PlannedFile], dict[str, list[str]], dict[str, Path]]:
    index = card_index(card_root)
    planned: list[PlannedFile] = []
    for d in _session_dirs(ssd_root):
        rec = _read_json(d / "video" / "camera_record.json")
        if not rec:
            continue
        done = _verified_names(d)
        for path in rec.get("files", []):
            n = Path(str(path)).name
            if n.endswith(".insv") and n not in done and n in index:
                planned.append(PlannedFile(d.name, str(path), index[n].stat().st_size))
    manual = match_manual(
        _windows(ssd_root, utc_offset_s),
        [n for n in index if n not in _bound_names(ssd_root)],
        clock_set,
        serial,
    )
    for sid, names in manual.items():
        for n in names:
            planned.append(
                PlannedFile(sid, _camera_path(card_root, index[n]), index[n].stat().st_size)
            )
    return planned, manual, index


def plan_transfer(
    ssd_root: Path,
    card_root: Path,
    *,
    utc_offset_s: int = 0,
    clock_set: Mapping[str, str] | None = None,
    serial: str | None = None,
) -> list[PlannedFile]:
    """What a transfer would copy: kit-recorded files not yet verified, plus the
    manual matches (continuation parts follow their first part)."""
    if clock_set is None:
        clock_set = load_camera_state(ssd_root)
    return _plan(ssd_root, card_root, utc_offset_s, clock_set, serial)[0]


# --- the transfer --------------------------------------------------------------


def _now_iso() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def _drop_cache(fd: int) -> None:
    """Forget the file's cached pages, so the next read comes from the disk."""
    advise = getattr(os, "posix_fadvise", None)
    if advise is None:
        return
    try:
        advise(fd, 0, 0, os.POSIX_FADV_DONTNEED)
    except OSError:
        pass


def _sha256_file(path: Path, chunk: int = CHUNK_BYTES) -> tuple[str, int]:
    h, n = hashlib.sha256(), 0
    with open(path, "rb") as f:
        _drop_cache(f.fileno())
        while block := f.read(chunk):
            h.update(block)
            n += len(block)
    return h.hexdigest(), n


class VideoTransfer:
    """State machine behind `transfer_video`. `step()` does one unit of work (a
    file) and is meant for a worker thread; the counters are safe to read from
    any thread."""

    def __init__(
        self,
        ssd_root: Path,
        mount: Callable[[Path, Path], None],
        umount: Callable[[Path], None],
        card_finder: Callable[[], Path | None] = find_card_partition,
        usb_mode: Callable[[], str] = usb_camera_mode,
        clock=None,
        *,
        mount_point: Path = CARD_MOUNT,
        clock_set: Mapping[str, str] | None = None,
        serial: str | Callable[[], str | None] | None = None,
        free_bytes: Callable[[Path], int] = lambda p: shutil.disk_usage(p).free,
        after_copy: Callable[[Path], None] | None = None,
        progress: Callable[[str, int], None] | None = None,
        chunk_bytes: int = CHUNK_BYTES,
    ) -> None:
        self.ssd_root = Path(ssd_root)
        self._mount = mount
        self._umount = umount
        self._card_finder = card_finder
        self._usb_mode = usb_mode
        self._clock = clock
        self._mount_point = Path(mount_point)
        self._clock_set = clock_set
        self._serial = serial
        self._free_bytes = free_bytes
        self._after_copy = after_copy
        self._progress = progress
        self._chunk = chunk_bytes
        self._lock = threading.Lock()
        self._state = TransferState.NONE
        self._error = TransferError.NONE
        self._done_bytes = 0
        self._total_bytes = 0
        self._deadline_us = 0
        self._queue: list[PlannedFile] = []
        self._copied: list[PlannedFile] = []
        self._card: dict[str, Path] = {}
        self._mounted = False
        self._abort = False
        self._pending: dict[str, str] | None = None
        self._pending_at = 0
        self._card_seen_us: int | None = None

    # -- state (any thread) ------------------------------------------------------

    @property
    def state(self) -> TransferState:
        return self._state

    @property
    def error(self) -> TransferError:
        return self._error

    @property
    def active(self) -> bool:
        return self._state in ACTIVE

    @property
    def done_mib(self) -> int:
        return math.ceil(self._done_bytes / _MIB)

    @property
    def total_mib(self) -> int:
        return math.ceil(self._total_bytes / _MIB)

    def _now_us(self) -> int:
        return self._clock.now_mono_us() if self._clock is not None else time.monotonic_ns() // 1000

    def _offset(self) -> int:
        return self._clock.utc_offset_s() if self._clock is not None else 0

    def _serial_now(self) -> str | None:
        return self._serial() if callable(self._serial) else self._serial

    def _clock_set_now(self) -> Mapping[str, str]:
        if self._clock_set is not None:
            return self._clock_set
        return load_camera_state(self.ssd_root)

    # -- commands ------------------------------------------------------------------

    def request_abort(self) -> None:
        """The SSD is gone: fail the running transfer at its next step."""
        self._abort = True

    def begin(self) -> Result:
        with self._lock:
            if self._state in ACTIVE:
                return Result.BUSY
            if not self.ssd_root.is_dir():
                return Result.SD_MISSING
            self._abort = False
            if os.path.ismount(self._mount_point):
                self._mounted = True  # left over from a crash
                self._unmount()
            self._state = TransferState.WAITING_MODE
            self._error = TransferError.NONE
            self._done_bytes = self._total_bytes = 0
            self._queue, self._copied = [], []
            self._card_seen_us = None
            self._deadline_us = self._now_us() + MODE_WAIT_S * 1_000_000
        return Result.OK

    def step(self, budget_s: float = 0.0) -> None:
        """One unit of work, then more while `budget_s` of wall time is left."""
        end = time.monotonic() + budget_s
        while self.active:
            progressed = self._advance()
            if not progressed or time.monotonic() >= end:
                break

    def _advance(self) -> bool:
        if self._abort:
            self._fail(TransferError.COPY_FAILED)
            return False
        try:
            if self._state == TransferState.WAITING_MODE:
                return self._wait_for_card()
            if self._state == TransferState.COPYING:
                return self._copy_next()
            if self._state == TransferState.VERIFYING:
                return self._verify_next()
        except OSError as exc:
            log.error("transfer failed: %s", exc)
            self._fail(TransferError.COPY_FAILED)
            return False
        return False

    def _fail(self, error: TransferError) -> None:
        self._unmount()
        self._error = error
        self._state = TransferState.ERROR
        log.error("transfer failed: %s", error.name)

    def _unmount(self) -> None:
        if not self._mounted:
            return
        self._mounted = False
        try:
            self._umount(self._mount_point)
        except Exception as exc:
            log.warning("cannot unmount the camera card: %s", exc)

    # -- phases -------------------------------------------------------------------

    def _wait_for_card(self) -> bool:
        part = self._card_finder() if self._usb_mode() == "transfer" else None
        if part is None:
            if self._now_us() > self._deadline_us:
                self._fail(TransferError.MODE_TIMEOUT)
            return False
        now = self._now_us()
        if self._card_seen_us is None:
            self._card_seen_us = now
        try:
            self._mount(part, self._mount_point)
        except Exception as exc:
            if now - self._card_seen_us < MOUNT_RETRY_S * 1_000_000:
                log.warning("cannot mount the camera card %s yet: %s; trying again", part, exc)
                return False
            log.error("cannot mount the camera card %s: %s", part, exc)
            self._fail(TransferError.MOUNT_FAILED)
            return False
        self._mounted = True
        serial = self._serial_now()
        clock_set = self._clock_set_now()
        planned, manual, index = _plan(
            self.ssd_root, self._mount_point, self._offset(), clock_set, serial
        )
        total = sum(p.size for p in planned)
        if self._free_bytes(self.ssd_root) - total < MIN_FREE_AFTER_GIB << 30:
            self._fail(TransferError.SSD_FULL)
            return False
        self._write_manual_records(manual, index, serial, clock_set)
        self._card = index
        self._total_bytes = total
        # A copy an earlier run finished but did not verify only needs verifying.
        self._queue = []
        for p in planned:
            if self._already_copied(p):
                self._copied.append(p)
                self._done_bytes += p.size
            else:
                self._queue.append(p)
        self._state = TransferState.COPYING
        return True

    def _write_manual_records(
        self,
        manual: dict[str, list[str]],
        index: dict[str, Path],
        serial: str | None,
        clock_set: Mapping[str, str],
    ) -> None:
        windows = {w.session_id: w for w in _windows(self.ssd_root, self._offset())}
        for sid, names in manual.items():
            (self.ssd_root / "sessions" / sid / "video").mkdir(exist_ok=True)
            w = windows[sid]
            meta = _read_json(self.ssd_root / "sessions" / sid / "gnss" / "session.json") or {}
            first = min(
                (s for n in names if (s := _file_start(n)) is not None),
                default=None,
            )
            doc = {
                "schema": CAMERA_RECORD_SCHEMA,
                "session_id": sid,
                "camera": {"model": None, "serial": serial, "firmware": None},
                "settings": {"resolution": None, "lens": "pano"},
                "start_command_gps_ns": None,
                "stop_command_gps_ns": None,
                "files": [_camera_path(self._mount_point, index[n]) for n in names],
                "events": [],
                "clock_state_at_start": meta.get("clock_state_at_start", "unlocked"),
                "stop_failed": False,
                "late_stop": False,
                "source": "manual",
                "match": {
                    "file_start_local": first.isoformat() if first else None,
                    "session_start_local": w.start_local.isoformat(),
                    "session_stop_local": w.stop_local.isoformat(),
                    "clock_set_at": clock_set.get(serial) if serial else None,
                },
            }
            write_camera_record(self.ssd_root / "sessions" / sid / "video", doc)

    def _already_copied(self, p: PlannedFile) -> bool:
        name = Path(p.camera_path).name
        dst = self.ssd_root / "sessions" / p.session_id / "video" / name
        entry = next((f for f in self._doc(p.session_id)["files"] if f.get("name") == name), None)
        try:
            return entry is not None and entry["bytes"] == p.size == dst.stat().st_size
        except OSError:
            return False

    def _doc(self, sid: str) -> dict:
        path = self.ssd_root / "sessions" / sid / "video" / "transfer.json"
        doc = _read_json(path) or {}
        doc.setdefault("schema", TRANSFER_SCHEMA)
        doc["session_id"] = sid
        doc.setdefault("files", [])
        return doc

    def _save_doc(self, sid: str, doc: dict) -> None:
        write_json_atomic(self.ssd_root / "sessions" / sid / "video" / "transfer.json", doc)

    def _copy_next(self) -> bool:
        if not self._queue:
            self._state = TransferState.VERIFYING
            return True
        p = self._queue.pop(0)
        name = Path(p.camera_path).name
        src = self._card[name]
        video = self.ssd_root / "sessions" / p.session_id / "video"
        video.mkdir(exist_ok=True)  # a vanished SSD fails here (COPY_FAILED)
        part = video / (name + ".part")
        h = hashlib.sha256()
        n = 0
        try:
            with open(src, "rb") as fi, open(part, "wb") as fo:
                while block := fi.read(self._chunk):
                    fo.write(block)
                    h.update(block)
                    n += len(block)
                    self._done_bytes += len(block)
                    if self._progress is not None:
                        self._progress(name, n)
                    if self._usb_mode() != "transfer":
                        raise OSError("the camera card went away")
                fo.flush()
                os.fsync(fo.fileno())
                _drop_cache(fo.fileno())
            if n != src.stat().st_size:
                raise OSError("the file changed while it was copied")
            os.replace(part, video / name)
        except OSError:
            part.unlink(missing_ok=True)
            raise
        doc = self._doc(p.session_id)
        doc["files"] = [f for f in doc["files"] if f.get("name") != name] + [
            {
                "name": name,
                "camera_path": p.camera_path,
                "bytes": n,
                "sha256": h.hexdigest(),
                "copied_at": _now_iso(),
                "verified_at": None,
                "deleted_at": None,
            }
        ]
        self._save_doc(p.session_id, doc)
        self._copied.append(p)
        return True

    def _verify_next(self) -> bool:
        if not self._copied:
            self._unmount()
            self._done_bytes = self._total_bytes
            self._pending = None
            self._state = TransferState.DONE
            return True
        p = self._copied.pop(0)
        name = Path(p.camera_path).name
        dst = self.ssd_root / "sessions" / p.session_id / "video" / name
        if self._after_copy is not None:
            self._after_copy(dst)
        doc = self._doc(p.session_id)
        entry = next(f for f in doc["files"] if f["name"] == name)
        digest, n = _sha256_file(dst, self._chunk)
        if digest != entry["sha256"] or n != entry["bytes"]:
            dst.unlink(missing_ok=True)
            doc["files"] = [f for f in doc["files"] if f["name"] != name]
            self._save_doc(p.session_id, doc)
            self._fail(TransferError.VERIFY_FAILED)
            return False
        entry["verified_at"] = _now_iso()
        self._save_doc(p.session_id, doc)
        return True

    # -- deletion on the camera -----------------------------------------------------

    def pending_deletes(self) -> dict[str, str]:
        """Camera path -> session id of every verified file still on the camera."""
        now = self._now_us()
        with self._lock:
            if self._pending is not None and now - self._pending_at < PENDING_TTL_US:
                return dict(self._pending)
        found: dict[str, str] = {}
        for d in _session_dirs(self.ssd_root):
            doc = _read_json(d / "video" / "transfer.json") or {}
            for f in doc.get("files", []):
                if (
                    f.get("verified_at")
                    and not f.get("deleted_at")
                    and (d / "video" / str(f.get("name"))).exists()
                ):
                    found[str(f["camera_path"])] = d.name
        with self._lock:
            self._pending, self._pending_at = found, now
            return dict(found)

    def mark_deleted(self, deleted: list[str]) -> None:
        by_session: dict[str, set[str]] = {}
        for path, sid in self.pending_deletes().items():
            if path in deleted:
                by_session.setdefault(sid, set()).add(path)
        for sid, paths in by_session.items():
            doc = self._doc(sid)
            for f in doc["files"]:
                if f.get("camera_path") in paths and not f.get("deleted_at"):
                    f["deleted_at"] = _now_iso()
            self._save_doc(sid, doc)
        with self._lock:
            self._pending = None
