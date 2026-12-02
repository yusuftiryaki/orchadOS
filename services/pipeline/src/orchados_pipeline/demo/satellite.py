"""Synthetic satellite observations of the demo parcels (İP21; docs/uydu-izleme.md §5,
dataset version 9).

Three clear scenes of summer 2025 (the base) and two of spring 2026 per parcel, on the
10 m grid of the real source, recorded with `private.record_satellite` after the
registry step (the function takes synthetic rows for registered demo orgs only). They
feed the weed layer of the descent and the 3D world; no real scene lies behind them.
Parcel B's place is made up, so real pixels there would show another field: it has
only these. Parcel A lies on a real orchard since version 11: the daily satellite
loader adds its real observations, and the weed layer shows them once there are
some (public.parcel_weed_layer); these stay as the fallback (a fresh load, the tests).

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
    """Centres (local metres) of the 10 m cells, aligned east/north like the real
    source's pixels, whose centre lies 2 m or more inside the parcel's rectangle."""
    e0, n0 = parcel.to_en(0, 0)
    e1, n1 = parcel.to_en(1, 0)
    e2, n2 = parcel.to_en(0, 1)
    ux, uy = (e1 - e0, n1 - n0), (e2 - e0, n2 - n0)
    ends = [parcel.to_en(x, y) for x in (0, parcel.length_m) for y in (0, parcel.width_m)]
    out = []
    first = [math.floor(min(c[k] for c in ends) / CELL_M) for k in (0, 1)]
    last = [math.ceil(max(c[k] for c in ends) / CELL_M) for k in (0, 1)]
    for row in range(first[1], last[1]):
        for col in range(first[0], last[0]):
            de = (col + 0.5) * CELL_M - e0
            dn = (row + 0.5) * CELL_M - n0
            x, y = de * ux[0] + dn * ux[1], de * uy[0] + dn * uy[1]
            if 2 <= x <= parcel.length_m - 2 and 2 <= y <= parcel.width_m - 2:
                out.append((float(x), float(y)))
    return out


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
