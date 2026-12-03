"""Computes and records the terrain of every parcel that lacks the current version."""

from __future__ import annotations

from collections.abc import Callable

from . import payload as tp
from . import sources
from .indicators import compute
from .params import PARAMS
from .sources import TerrainError

Log = Callable[[str], None]


def outer_ring(boundary: dict) -> list[tuple[float, float]]:
    if boundary.get("type") != "Polygon":
        raise ValueError(f"unexpected boundary type {boundary.get('type')}")
    ring = [(float(p[0]), float(p[1])) for p in boundary["coordinates"][0]]
    return ring[:-1] if ring[0] == ring[-1] else ring


def summarize(
    parcel_id: str,
    boundary_id: str,
    boundary: dict,
    load: Callable = sources.load,
    lonlat: Callable = sources.to_lonlat,
    params: dict = PARAMS,
) -> dict:
    grids, transform, crs = load(outer_ring(boundary), params)
    values, geometry = compute(grids, params)
    return tp.summary(
        parcel_id,
        boundary_id,
        values,
        lonlat(geometry, transform, crs),
        params,
        tp.now_iso(),
    )


def update(
    target: str,
    dry_run: bool = False,
    log: Log = print,
    load: Callable = sources.load,
    lonlat: Callable = sources.to_lonlat,
) -> int:
    """Returns the number of parcels that failed."""
    from . import db as tdb

    conn = tdb.connect(target)
    parcels = tdb.targets(conn)
    log(f"{len(parcels)} parcels")
    errors = 0
    for i, p in enumerate(parcels, 1):
        try:
            row = summarize(p["parcel_id"], p["boundary_id"], p["boundary"], load, lonlat)
        except (TerrainError, ValueError) as e:
            errors += 1
            # No parcel id, name, coordinates or tile name in the log (public to collaborators):
            # a TerrainError message names only the source, a ValueError only its class.
            log(f"error: parcel {i}: {e if isinstance(e, TerrainError) else type(e).__name__}")
            continue
        done = tdb.record(conn, tp.build([row]), dry_run=dry_run)
        prefix = "dry run (rolled back)" if dry_run else "recorded"
        log(f"{prefix}: parcel {i}: {done.get('inserted', 0)} new, {done.get('skipped', 0)} known")
    return errors
