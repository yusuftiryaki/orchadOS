"""Fetches the clear scenes the parcels lack and records them."""

from __future__ import annotations

from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta

from . import payload as sp
from .raster import PIXEL_M, RasterError, read_scene, to_lonlat
from .scenes import Ring, Scene, choose, search

# A first fetch reaches back far enough to hold the previous summer (the base).
FIRST_DAYS = 500
# Scenes of the last days are asked for again: the catalogue may list them late.
OVERLAP_DAYS = 10
MIN_CLEAR = 0.5
WORKERS = 8
Log = Callable[[str], None]


@dataclass(frozen=True)
class Result:
    parcel_id: str
    scenes: int
    observations: list[dict]
    failed: int


def outer_ring(boundary: dict) -> Ring:
    if boundary.get("type") != "Polygon":
        raise ValueError(f"unexpected boundary type {boundary.get('type')}")
    ring = [(float(p[0]), float(p[1])) for p in boundary["coordinates"][0]]
    return ring[:-1] if ring[0] == ring[-1] else ring


def first_day(last_observed_at: str | None, today: date) -> date:
    if not last_observed_at:
        return today - timedelta(days=FIRST_DAYS)
    return datetime.fromisoformat(last_observed_at).date() - timedelta(days=OVERLAP_DAYS)


def fetch(
    parcel_id: str,
    ring: Ring,
    first: date,
    last: date,
    log: Log = print,
    find: Callable[[Ring, date, date], list[dict]] = search,
    read: Callable[[Scene, Ring], tuple | None] = read_scene,
    lonlat: Callable = to_lonlat,
) -> Result:
    scenes = choose(find(ring, first, last), ring)
    fetched_at = sp.now_iso()

    def one(scene: Scene) -> dict | None:
        got = read(scene, ring)
        if got is None or got[0].clear_fraction < MIN_CLEAR:
            return None
        stats, crs = got
        return sp.observation(
            parcel_id, scene, stats, lonlat(stats.cells, crs), PIXEL_M, fetched_at
        )

    observations: list[dict] = []
    failed = 0
    with ThreadPoolExecutor(WORKERS) as pool:
        for future in [pool.submit(one, s) for s in scenes]:
            try:
                row = future.result()
            except RasterError as e:
                failed += 1
                log(f"skipped: {e}")
                continue
            if row:
                observations.append(row)
    return Result(parcel_id, len(scenes), observations, failed)


def update(target: str, dry_run: bool = False, today: date | None = None, log: Log = print) -> int:
    """Returns the number of parcels whose fetch failed."""
    from . import db as sdb
    from .scenes import SceneError

    today = today or datetime.now(UTC).date()
    conn = sdb.connect(target)
    parcels = sdb.targets(conn)
    log(f"{len(parcels)} parcels")
    errors = 0
    for i, p in enumerate(parcels, 1):
        try:
            ring = outer_ring(p["boundary"])
            res = fetch(p["parcel_id"], ring, first_day(p["last_observed_at"], today), today, log)
            # Nothing usable out of many scenes: the files could not be read.
            if res.failed and not res.observations:
                raise RasterError(f"{res.failed} of {res.scenes} scenes could not be read")
        except (SceneError, RasterError, ValueError) as e:
            errors += 1
            log(f"error: parcel {i}: {e}")
            continue
        done = sdb.record(conn, sp.build(res.observations), dry_run=dry_run)
        prefix = "dry run (rolled back)" if dry_run else "recorded"
        log(
            f"{prefix}: parcel {i}: {res.scenes} scenes, {done.get('inserted', 0)} new, "
            f"{done.get('skipped', 0)} known, {res.failed} unreadable"
        )
    return errors
