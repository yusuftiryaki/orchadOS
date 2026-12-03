"""Computes and records the terrain of every parcel that lacks the current version."""

from __future__ import annotations

from collections.abc import Callable

from . import payload as tp
from . import sources
from .flow import build_field
from .indicators import compute
from .params import FLOW, PARAMS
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
    """Computes the terrain and the flow field of the parcels that lack them.

    Returns the number of failures (a parcel whose grids cannot be loaded counts once; a failed
    terrain or flow computation counts once each). A failure never stops the other parcels.
    """
    from . import db as tdb

    conn = tdb.connect(target)
    terrain = {p["parcel_id"]: p for p in tdb.targets(conn)}
    flow = {p["parcel_id"]: p for p in tdb.flow_targets(conn)}
    order = [*terrain, *(k for k in flow if k not in terrain)]
    log(f"{len(terrain)} parcels, {len(flow)} flow fields")
    prefix = "dry run (rolled back)" if dry_run else "recorded"
    errors = 0
    for i, key in enumerate(order, 1):
        t, f = terrain.get(key), flow.get(key)
        boundary = (t or f)["boundary"]
        # No parcel id, name, coordinates or tile name in the log (public to collaborators):
        # a TerrainError message names only the source, a ValueError only its class.
        try:
            loaded = load(outer_ring(boundary), PARAMS)
        except (TerrainError, ValueError) as e:
            errors += 1
            log(f"error: parcel {i}: {e if isinstance(e, TerrainError) else type(e).__name__}")
            continue
        if t:
            try:
                row = summarize(
                    t["parcel_id"],
                    t["boundary_id"],
                    t["boundary"],
                    lambda *_, grids=loaded: grids,
                    lonlat,
                )
            except (TerrainError, ValueError) as e:
                errors += 1
                log(f"error: parcel {i}: {e if isinstance(e, TerrainError) else type(e).__name__}")
            else:
                done = tdb.record(conn, tp.build([row]), dry_run=dry_run)
                new, known = done.get("inserted", 0), done.get("skipped", 0)
                log(f"{prefix}: parcel {i}: {new} new, {known} known")
        if f:
            try:
                field = build_field(*loaded, outer_ring(f["boundary"]), FLOW)
            except (TerrainError, ValueError) as e:
                errors += 1
                log(
                    f"error: parcel {i}: flow: "
                    f"{e if isinstance(e, TerrainError) else type(e).__name__}"
                )
            else:
                item = tp.flow_summary(f, field, tp.now_iso())
                done = tdb.record_flow(conn, {"flows": [item]}, dry_run=dry_run)
                log(
                    f"{prefix}: parcel {i}: flow {done.get('inserted', 0)} new, "
                    f"{done.get('skipped', 0)} known"
                )
    return errors
