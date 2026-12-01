"""Sentinel-2 L2A scenes from the public Earth Search catalogue (STAC, no account).

Two collections hold the archive: `sentinel-2-c1-l2a` (reprocessed, complete for
most years but nearly empty in 2022) and `sentinel-2-l2a`. A day's scene is taken
from the first when it has it, else from the second.

Reflectance offset. Since processing baseline 04.00 ESA adds 1000 to the digital
numbers. `sentinel-2-c1-l2a` files keep it; `sentinel-2-l2a` files with
`earthsearch:boa_offset_applied` true have had it removed. Files of baseline 04.00
and later without that flag are ambiguous (in summer 2022 they turn out to have
been corrected already, and subtracting again moved NDVI by 0.09): they are
left out rather than guessed.

Privacy: the search box is the 0.25° cell around the parcel, never the parcel;
scenes that do not cover the parcel are dropped here.
"""

from __future__ import annotations

import math
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, datetime

SEARCH_URL = "https://earth-search.aws.element84.com/v1/search"
C1 = "sentinel-2-c1-l2a"
V0 = "sentinel-2-l2a"
COLLECTIONS = (C1, V0)
OFFSET_DN = 1000
OFFSET_BASELINE = 4.0
SNAP_DEG = 0.25
PAGE = 40
MAX_CLOUD = 80.0
BANDS = ("red", "nir", "scl")

Ring = list[tuple[float, float]]


class SceneError(RuntimeError):
    pass


@dataclass(frozen=True)
class Scene:
    id: str
    collection: str
    observed_at: datetime
    cloud_cover: float
    offset_dn: int
    hrefs: dict[str, str]

    @property
    def day(self) -> date:
        return self.observed_at.date()


def search_box(ring: Ring, snap: float = SNAP_DEG) -> tuple[float, float, float, float]:
    """The snapped box that holds the ring (west, south, east, north)."""
    xs = [p[0] for p in ring]
    ys = [p[1] for p in ring]
    return (
        math.floor(min(xs) / snap) * snap,
        math.floor(min(ys) / snap) * snap,
        math.ceil(max(xs) / snap) * snap,
        math.ceil(max(ys) / snap) * snap,
    )


def offset_of(collection: str, properties: dict) -> int | None:
    """Digital numbers to subtract; None when it cannot be told."""
    if collection == C1:
        return OFFSET_DN
    try:
        baseline = float(properties.get("s2:processing_baseline") or 0)
    except ValueError:
        return None
    if properties.get("earthsearch:boa_offset_applied") is True:
        return 0
    return 0 if 0 < baseline < OFFSET_BASELINE else None


def point_in_ring(x: float, y: float, ring: Ring) -> bool:
    inside = False
    for (x0, y0), (x1, y1) in zip(ring, ring[1:] + ring[:1], strict=True):
        if (y0 > y) != (y1 > y) and x < (x1 - x0) * (y - y0) / (y1 - y0) + x0:
            inside = not inside
    return inside


def covers(footprint: dict | None, ring: Ring) -> bool:
    """Every corner of the parcel lies in the scene's footprint."""
    if not footprint:
        return False
    kind, coords = footprint.get("type"), footprint.get("coordinates") or []
    polygons = coords if kind == "MultiPolygon" else [coords] if kind == "Polygon" else []
    outers = [[(p[0], p[1]) for p in poly[0]] for poly in polygons if poly]
    return any(all(point_in_ring(x, y, outer) for x, y in ring) for outer in outers)


def scene_of(feature: dict) -> Scene | None:
    """A usable scene, or None (missing file, unknown offset)."""
    props = feature.get("properties") or {}
    collection = feature.get("collection") or ""
    offset = offset_of(collection, props)
    assets = feature.get("assets") or {}
    if offset is None or any(b not in assets for b in BANDS):
        return None
    return Scene(
        id=feature["id"],
        collection=collection,
        observed_at=datetime.fromisoformat(props["datetime"].replace("Z", "+00:00")),
        cloud_cover=float(props.get("eo:cloud_cover", 100.0)),
        offset_dn=offset,
        hrefs={b: assets[b]["href"] for b in BANDS},
    )


def choose(features: list[dict], ring: Ring, max_cloud: float = MAX_CLOUD) -> list[Scene]:
    """One scene per day that covers the parcel, oldest first: C1 before V0, then
    the less cloudy one."""
    best: dict[date, Scene] = {}
    for f in features:
        if not covers(f.get("geometry"), ring):
            continue
        s = scene_of(f)
        if s is None or s.cloud_cover > max_cloud:
            continue
        key = (COLLECTIONS.index(s.collection), s.cloud_cover, s.id)
        cur = best.get(s.day)
        if cur is None or key < (COLLECTIONS.index(cur.collection), cur.cloud_cover, cur.id):
            best[s.day] = s
    return [best[d] for d in sorted(best)]


def search(
    ring: Ring,
    first: date,
    last: date,
    post: Callable[[str, dict], dict] | None = None,
) -> list[dict]:
    """Catalogue entries of both collections in [first, last] (day by day, UTC)."""
    post = post or _post
    out: list[dict] = []
    for collection in COLLECTIONS:
        body: dict = {
            "collections": [collection],
            "bbox": list(search_box(ring)),
            "datetime": f"{first.isoformat()}T00:00:00Z/{last.isoformat()}T23:59:59Z",
            "limit": PAGE,
        }
        url = SEARCH_URL
        while True:
            page = post(url, body)
            features = page.get("features")
            if features is None:
                raise SceneError(f"unexpected search answer: {str(page)[:200]}")
            out.extend(features)
            link = next((x for x in page.get("links", []) if x.get("rel") == "next"), None)
            if not link or not features:
                break
            body = link.get("body") or body
    return out


def _post(url: str, body: dict, attempts: int = 5) -> dict:
    import httpx

    error = ""
    for i in range(attempts):
        try:
            res = httpx.post(url, json=body, timeout=90)
            if res.status_code == 200:
                return res.json()
            error = f"HTTP {res.status_code}"
        except (httpx.HTTPError, ValueError) as e:
            error = type(e).__name__
        if i + 1 < attempts:
            time.sleep(2 * (i + 1))
    raise SceneError(f"scene search failed: {error}")
