"""A session folder from the demo dataset's synthetic scan, for ``sim export``.

``write_demo_session`` writes what ``sim export`` reads: ``lidar/cloud.ply`` +
``cloud.json`` (the demo's simulated kit scan of a visit, demo/world.py),
``trees.json`` (the parcel's inventory) and ``parcel.geojson`` (the parcel's
surveyed boundary and an entry point on it). Default: parcel A's main summer scan.
"""

from __future__ import annotations

import json
from pathlib import Path

DEFAULT_VISIT = "A-SCN26"


def _entry_xy(boundary: tuple[tuple[float, float], ...]) -> tuple[float, float]:
    """Parcel-local entry: where the first aisle (local y = 0) crosses the boundary edge
    with the smallest x (the rows' start side)."""
    best = None
    pts = list(boundary)
    for (x1, y1), (x2, y2) in zip(pts, pts[1:] + pts[:1], strict=True):
        if (y1 - 0.0) * (y2 - 0.0) > 0 or y1 == y2:
            continue
        x = x1 + (0.0 - y1) * (x2 - x1) / (y2 - y1)
        if best is None or x < best:
            best = x
    return (best if best is not None else pts[0][0], 0.0)


def write_demo_session(
    dest: Path, visit_key: str | None = None, profile: str = "test", workers: int = 1
) -> Path:
    from ..demo import winter, world
    from ..demo.build import ANTENNA_HEIGHT_M
    from ..demo.dataset import load
    from ..gpstime import utc_to_gps_ns
    from ..lidar.cloud import write_session_cloud

    dest = Path(dest)
    ds = load()
    visit = ds.visit(visit_key or DEFAULT_VISIT)
    if visit.key in winter.WINTER_VISITS:
        vc = winter.visit_cloud(visit, ANTENNA_HEIGHT_M)
    elif visit.key in world.WORLD_VISITS:
        vc = world.visit_cloud(ds, visit, ANTENNA_HEIGHT_M, profile, workers)
    else:
        known = ", ".join((*world.WORLD_VISITS, *winter.WINTER_VISITS))
        raise ValueError(f"visit {visit.key} has no scan; one of {known}")
    meta = vc.meta.model_copy(
        update={
            "gps_time_start_ns": utc_to_gps_ns(visit.start),
            "gps_time_end_ns": utc_to_gps_ns(visit.end),
        }
    )
    write_session_cloud(dest, vc.points, meta)
    (dest / "trees.json").write_text(
        json.dumps(
            [
                {"tree_id": t.tree_id, "slot_code": t.slot_code, "lat": t.lat, "lon": t.lon}
                for t in vc.trees
            ],
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    parcel = visit.parcel

    def lonlat(x: float, y: float) -> list[float]:
        lat, lon = parcel.to_latlon(x, y)
        return [round(lon, 8), round(lat, 8)]

    ring = [lonlat(x, y) for x, y in parcel.boundary]
    body = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {"role": "boundary", "parcel_id": parcel.id},
                "geometry": {"type": "Polygon", "coordinates": [ring + ring[:1]]},
            },
            {
                "type": "Feature",
                "properties": {"role": "entry"},
                "geometry": {"type": "Point", "coordinates": lonlat(*_entry_xy(parcel.boundary))},
            },
        ],
    }
    (dest / "parcel.geojson").write_text(json.dumps(body, indent=2) + "\n", encoding="utf-8")
    return dest
