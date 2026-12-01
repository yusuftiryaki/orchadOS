"""Synthetic satellite observations of the demo parcels (İP21; docs/uydu-izleme.md §5,
dataset version 9).

Three clear scenes of summer 2025 (the base) and two of spring 2026 per parcel, on the
10 m grid of the real source, recorded with `private.record_satellite` after the
registry step (the function takes synthetic rows for registered demo orgs only). They
feed the weed layer of the descent and the 3D world; no real scene lies behind them:
the demo parcels' location is made up, so real pixels there would show another field.

The dates are fixed in the past and end before the newest published visit. A reload
records nothing (the function skips known scenes).
"""

from __future__ import annotations

import math
from datetime import date, datetime, time, timedelta

from ..satellite import METHOD_VERSION, SYNTHETIC
from .dataset import PARCELS, ParcelSpec

CELL_M = 10.0
METHOD = "synthetic_ndvi"
SUMMER = (date(2025, 7, 10), date(2025, 7, 25), date(2025, 8, 14))
SPRING = (date(2026, 4, 28), date(2026, 5, 13))
SUMMER_NDVI = 0.19
UTC_TIME = time(8, 20)


def weeds(parcel: ParcelSpec, x: float, y: float) -> float:
    """NDVI the weeds add at a point of the parcel (0 to about 0.22): thick along one
    long edge and in one patch, thin elsewhere."""
    edge = math.exp(-y / 9.0)
    px, py = 0.68 * parcel.length_m, 0.62 * parcel.width_m
    patch = math.exp(-((x - px) ** 2 + (y - py) ** 2) / (2 * 11.0**2))
    return 0.03 + 0.14 * edge + 0.15 * patch


def grid(parcel: ParcelSpec) -> list[tuple[float, float]]:
    """Centres of the 10 m cells that fit in the parcel (local metres), centred."""
    cols = max(1, int(parcel.length_m // CELL_M))
    rows = max(1, int(parcel.width_m // CELL_M))
    x0 = (parcel.length_m - cols * CELL_M) / 2 + CELL_M / 2
    y0 = (parcel.width_m - rows * CELL_M) / 2 + CELL_M / 2
    return [(x0 + c * CELL_M, y0 + r * CELL_M) for r in range(rows) for c in range(cols)]


def observation(parcel: ParcelSpec, day: date) -> dict:
    share = {SPRING[0]: 0.85, SPRING[1]: 1.0}.get(day, 0.0)
    cells = []
    values = []
    for x, y in grid(parcel):
        # A small fixed ripple, so the summer is not perfectly flat.
        ripple = 0.006 * math.sin(0.31 * x + 0.17 * y + day.toordinal())
        value = round(SUMMER_NDVI + ripple + share * weeds(parcel, x, y), 3)
        lat, lon = parcel.to_latlon(x, y)
        cells.append([round(lon, 6), round(lat, 6), value])
        values.append(value)
    values.sort()
    at = lambda q: values[round(q * (len(values) - 1))]  # noqa: E731
    seen = datetime.combine(day, UTC_TIME)
    return {
        "parcel_id": parcel.id,
        "source": SYNTHETIC,
        "scene_id": f"DEMO_{parcel.key}_{day.isoformat()}",
        "observed_at": seen.isoformat() + "Z",
        "clear_fraction": 1,
        "pixel_count": len(cells),
        "ndvi_median": at(0.5),
        "ndvi_p10": at(0.1),
        "ndvi_p90": at(0.9),
        "cell_size_m": CELL_M,
        "cells": cells,
        "method": METHOD,
        "method_version": METHOD_VERSION,
        "fetched_at": (seen + timedelta(days=1)).isoformat() + "Z",
    }


def payload() -> dict:
    return {"observations": [observation(p, d) for p in PARCELS for d in (*SUMMER, *SPRING)]}
