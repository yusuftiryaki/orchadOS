"""The LiDAR lever arm from the kit's calibration record (docs/arayuzler.md,
"Kayıtlı nokta bulutu", "Kalibrasyon ve kaldıraç kolu").

The lever arm is the antenna phase centre in the LiDAR body frame, metres. It lives in
the rig-level calibration row (public.calibration, sensor_id null) as
extrinsics.lidar_to_antenna_m = [x, y, z]. The sensor block is rigid (docs/tarama-kiti.md,
"Sensör bloğu ve taşıyıcı direk"), so the value changes only with a new calibration row.

Sources of the row, for lidar register / lidar process:
1. --calibration FILE: the row as JSON;
2. --calibration-from-db: the row whose id is session.json's calibration_id (ops user);
3. otherwise <session>/calibration.json when present.
Without a row, or with a row that has no lever arm, the registration uses the parameters'
lever arm and the verdict is at best review (reason lever_arm_default).
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

CALIBRATION_FILE = "calibration.json"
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
            "select": "id,rig_id,sensor_id,version,extrinsics,valid_from,valid_to",
        },
    )
    if not rows:
        raise CalibrationError(f"calibration {calibration_id} not found in the database")
    return rows[0]
