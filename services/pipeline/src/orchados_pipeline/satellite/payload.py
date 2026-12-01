"""record_satellite payloads."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

from . import METHOD, METHOD_VERSION, SOURCE
from .derive import Stats
from .scenes import Scene


def now_iso() -> str:
    return datetime.now(UTC).replace(microsecond=0).isoformat()


def observation(
    parcel_id: str,
    scene: Scene,
    stats: Stats,
    cells: list[list[float]],
    cell_size_m: float,
    fetched_at: str,
) -> dict:
    return {
        "parcel_id": parcel_id,
        "source": SOURCE,
        "scene_id": scene.id,
        "observed_at": scene.observed_at.isoformat(),
        "clear_fraction": round(stats.clear_fraction, 4),
        "pixel_count": stats.pixel_count,
        "ndvi_median": round(stats.ndvi_median, 4),
        "ndvi_p10": round(stats.ndvi_p10, 4),
        "ndvi_p90": round(stats.ndvi_p90, 4),
        "cell_size_m": cell_size_m,
        "cells": cells,
        "method": METHOD,
        "method_version": METHOD_VERSION,
        "fetched_at": fetched_at,
    }


def build(observations: list[dict]) -> dict:
    return {"observations": observations}


def write(payload: dict, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def read(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))
