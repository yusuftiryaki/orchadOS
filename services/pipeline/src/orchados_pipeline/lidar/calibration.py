"""The LiDAR lever arm from the kit's calibration record (docs/arayuzler.md,
"Kayıtlı nokta bulutu", "Kalibrasyon ve kaldıraç kolu").

The lever arm is the antenna phase centre in the LiDAR body frame, metres. It lives in
the rig-level calibration row (public.calibration, sensor_id null) as
extrinsics.lidar_to_antenna_m = [x, y, z]. The sensor block is rigid (docs/tarama-kiti.md,
"Sensör bloğu ve taşıyıcı direk"), so the value changes only with a new calibration row.

Sources of the row, for lidar register / lidar process:
1. --calibration FILE: the row as JSON;
2. --calibration-from-db: from the database (ops user): the row whose id is session.json's
   calibration_id; without one, the kit's rig-level row valid at the session's start
   (find_calibration);
3. otherwise <session>/calibration.json when present.
Without a row, or with a row that has no lever arm, the registration uses the parameters'
lever arm and the verdict is at best review (reason lever_arm_default).
"""

from __future__ import annotations

import json
import math
import re
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal

CALIBRATION_FILE = "calibration.json"
CALIBRATION_COLUMNS = "id,rig_id,sensor_id,version,extrinsics,valid_from,valid_to"
_UUID = re.compile(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")
LEVER_ARM_KEY = "lidar_to_antenna_m"
# A lever arm outside this length is a unit or typing mistake, not a kit (antenna ~1.1 m
# above the LiDAR on the sensor block).
MIN_LEVER_ARM_M = 0.05
MAX_LEVER_ARM_M = 5.0


class CalibrationError(ValueError):
    pass


@dataclass(frozen=True)
class LeverArm:
    value: tuple[float, float, float]
    source: Literal["calibration", "default"]
    calibration_id: str | None = None
    calibration_version: str | None = None
    note: str | None = None


def lever_arm_of(row: dict[str, Any]) -> tuple[float, float, float] | None:
    """extrinsics.lidar_to_antenna_m of a calibration row; None when the row has none.
    Raises CalibrationError when the value is malformed."""
    ext = row.get("extrinsics")
    if ext is None:
        return None
    if not isinstance(ext, dict):
        raise CalibrationError(f"calibration {row.get('id')}: extrinsics is not an object")
    value = ext.get(LEVER_ARM_KEY)
    if value is None:
        return None
    if (
        not isinstance(value, list)
        or len(value) != 3
        or any(isinstance(v, bool) or not isinstance(v, int | float) for v in value)
        or not all(math.isfinite(v) for v in value)
    ):
        raise CalibrationError(
            f"calibration {row.get('id')}: {LEVER_ARM_KEY} must be three numbers (m), got {value!r}"
        )
    length = math.sqrt(sum(v * v for v in value))
    if not MIN_LEVER_ARM_M <= length <= MAX_LEVER_ARM_M:
        raise CalibrationError(
            f"calibration {row.get('id')}: {LEVER_ARM_KEY} is {length:.3f} m long, "
            f"outside {MIN_LEVER_ARM_M}-{MAX_LEVER_ARM_M} m"
        )
    return float(value[0]), float(value[1]), float(value[2])


def resolve_lever_arm(row: dict[str, Any] | None, default: tuple[float, float, float]) -> LeverArm:
    """The lever arm to register with: the row's, else the default (with a note)."""
    if row is not None:
        value = lever_arm_of(row)
        cid, version = row.get("id"), row.get("version")
        if value is not None:
            return LeverArm(value, "calibration", cid, version)
        note = f"calibration {cid} has no extrinsics.{LEVER_ARM_KEY}"
    else:
        cid, version, note = None, None, "no calibration record"
    d = tuple(float(v) for v in default)
    return LeverArm(
        (d[0], d[1], d[2]),
        "default",
        cid,
        version,
        f"{note}; default lever arm ({d[0]:g}, {d[1]:g}, {d[2]:g}) m",
    )


def read_calibration_file(path: Path) -> dict[str, Any]:
    """A calibration row written as JSON (the public.calibration columns)."""
    try:
        row = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise CalibrationError(f"{path}: {exc}") from exc
    if not isinstance(row, dict) or not isinstance(row.get("id"), str) or not row["id"]:
        raise CalibrationError(f"{path}: not a calibration record (an object with an id)")
    return row


def session_calibration_file(session_dir: Path) -> dict[str, Any] | None:
    """<session>/calibration.json, None when there is none."""
    path = Path(session_dir) / CALIBRATION_FILE
    return read_calibration_file(path) if path.is_file() else None


def fetch_calibration(client, calibration_id: str) -> dict[str, Any]:
    """The calibration row from the database (the signed-in ops user; row level security
    applies). Raises CalibrationError when it does not exist or is not visible."""
    rows = client.select(
        "calibration",
        {
            "id": f"eq.{calibration_id}",
            "select": CALIBRATION_COLUMNS,
        },
    )
    if not rows:
        raise CalibrationError(f"calibration {calibration_id} not found in the database")
    return rows[0]


# --- finding the record by the session's kit and date ----------------------------------


def _is_uuid(value: object) -> bool:
    return isinstance(value, str) and bool(_UUID.match(value))


def _parse_time(value: object) -> datetime | None:
    if not isinstance(value, str) or not value:
        return None
    try:
        t = datetime.fromisoformat(value)
    except ValueError:
        return None
    return t if t.tzinfo else t.replace(tzinfo=UTC)


def _iso(t: datetime) -> str:
    return t.astimezone(UTC).isoformat().replace("+00:00", "Z")


def recorder_start(session_dir: Path) -> datetime | None:
    """The recording's start (gnss/session.json start.utc), None when unknown."""
    try:
        logger = json.loads((Path(session_dir) / "gnss" / "session.json").read_text("utf-8"))
    except (OSError, ValueError):
        return None
    start = logger.get("start") if isinstance(logger, dict) else None
    return _parse_time(start.get("utc")) if isinstance(start, dict) else None


def _rig(client, org_id: str, ref: str) -> dict[str, Any]:
    key = "id" if _is_uuid(ref) else "name"
    rows = client.select("rig", {key: f"eq.{ref}", "org_id": f"eq.{org_id}", "select": "id,name"})
    if not rows:
        raise CalibrationError(f"kit {ref} not found in the database (public.rig)")
    return rows[0]


def find_calibration(
    client, session_dir: Path, info: dict[str, Any]
) -> tuple[dict[str, Any] | None, str]:
    """The kit's rig-level calibration row valid at the session's start, for a session.json
    (info) that names no calibration_id. Returns (row, message); row is None when no record
    can be chosen, and the message says why (the registration then uses the default lever
    arm and goes to review).

    The kit: session.json rig_id (public.rig id or name), else public.session.rig_id, else
    the organisation's only kit. The time: gnss/session.json start.utc, else
    public.session.started_at. The record: rig-level (sensor_id null) with
    valid_from <= time < valid_to (open end when valid_to is null); when several are valid
    at once, the newest valid_from. Raises CalibrationError when a named kit does not
    exist or the two kit references disagree."""
    sid = info.get("session_id")
    db: dict[str, Any] = {}
    if _is_uuid(sid):
        rows = client.select(
            "session", {"id": f"eq.{sid}", "select": "id,org_id,rig_id,started_at"}
        )
        db = rows[0] if rows else {}
    org_id = db.get("org_id") or info.get("org_id")
    if not org_id:
        return None, f"session {sid} is not in the database and session.json names no org_id"

    ref = info.get("rig_id")
    if ref:
        rig = _rig(client, org_id, str(ref))
        if db.get("rig_id") and db["rig_id"] != rig["id"]:
            raise CalibrationError(
                f"session.json names kit {ref}, the session in the database kit {db['rig_id']}"
            )
    elif db.get("rig_id"):
        rig = _rig(client, org_id, db["rig_id"])
    else:
        rigs = client.select("rig", {"org_id": f"eq.{org_id}", "select": "id,name"})
        if len(rigs) != 1:
            return None, (
                f"the organisation has {len(rigs)} kits and the session names none (rig_id)"
            )
        rig = rigs[0]
    kit = rig.get("name") or rig["id"]

    t = recorder_start(session_dir) or _parse_time(db.get("started_at"))
    if t is None:
        return None, f"session {sid}: start time unknown (gnss/session.json, public.session)"
    at = _iso(t)
    rows = client.select(
        "calibration",
        {
            "rig_id": f"eq.{rig['id']}",
            "sensor_id": "is.null",
            "valid_from": f"lte.{at}",
            "or": f"(valid_to.is.null,valid_to.gt.{at})",
            "order": "valid_from.desc,id",
            "select": CALIBRATION_COLUMNS,
        },
    )
    if not rows:
        return None, f"kit {kit} has no rig-level calibration valid at {at}"
    row = rows[0]
    message = f"calibration {row['id']} ({row.get('version')}) of kit {kit}, valid at {at}"
    if len(rows) > 1:
        message += f"; {len(rows)} records valid at once, the newest valid_from taken"
    return row, message
