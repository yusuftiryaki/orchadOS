"""record_terrain payloads."""

from __future__ import annotations

import copy
import json
from datetime import UTC, datetime
from pathlib import Path

from . import METHOD, METHOD_VERSION, SOURCE


def now_iso() -> str:
    return datetime.now(UTC).replace(microsecond=0).isoformat()


def summary(
    parcel_id: str,
    boundary_id: str,
    values: dict,
    geometry: dict,
    params: dict,
    computed_at: str,
) -> dict:
    return {
        "parcel_id": parcel_id,
        "boundary_id": boundary_id,
        "source": SOURCE,
        "values": values,
        "geometry": geometry,
        "method": METHOD,
        "method_version": METHOD_VERSION,
        "params": copy.deepcopy(params),
        "computed_at": computed_at,
    }


def build(summaries: list[dict]) -> dict:
    return {"summaries": summaries}


def write(payload: dict, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def read(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))
