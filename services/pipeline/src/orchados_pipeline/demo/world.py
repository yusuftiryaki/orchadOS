"""The 3D world of the demo's main visits (dataset version 5, İP17; a simulated
scan since version 8).

The demo has no real LiDAR recording; the kit's LiDAR is simulated on the very
primitives the panoramas are rendered from (render.visit_shapes: leaf clumps
with their gaps, trunks and limbs, stakes; flat ground z = 0): a Unitree L2 at
SENSOR_HEIGHT_M on the carrier, driven along the visit's scan route, sees all
around from EL_MIN_DEG below the horizon to EL_MAX_DEG above it, up to RANGE_M
away (scan_points). What it returns is what the real one would: dense where it
passed close, the far sides of the crowns thinner, leaves seen through gaps,
the ground near its feet missing. The real ``lidar world`` stage then thins
the cloud and colours it from the rendered panoramas, so the panorama -> 3D
transition is seamless. The crown measurements the 3D world draws are version
4's (lidar.py: the same drawn trees, measured tree by tree by the real crown
stage).

Frame: the cloud is in the parcel's local east/north/up frame with the parcel
origin (ParcelSpec.origin_lat/lon) as origin; origin_height_m is the antenna
height of the panorama poses minus CAMERA_HEIGHT_M, so the ground is at z = 0
and a panorama's camera stands at z = CAMERA_HEIGHT_M above its point, exactly
where render.render() put it (and pose.height_m - origin_height_m =
CAMERA_HEIGHT_M, 1.6 m since version 8, up to the poses' 5 cm noise).

Deterministic: every random choice is seeded from (SEED_VERSION, key).
"""

from __future__ import annotations

import math
from collections.abc import Callable
from dataclasses import dataclass

import numpy as np

from ..lidar.cloud import TreePosition
from ..lidar.models import CloudMeta
from ..lidar.trees import TreeClouds, TreeCloudsParams, build_tree_clouds
from ..lidar.world import View, World, WorldParams, build_world
from .dataset import CAMERA_HEIGHT_M, PRODUCER, PRODUCER_VERSION, Dataset, Visit, load, rng
from .render import (
    PROFILES,
    Profile,
    _angles,
    _draw,
    _leaves,
    fbm_tile,
    visit_shapes,
)

# Visits with a world cloud: the tour's main visit and the one before it (the
# tour's time travel).
WORLD_VISITS = ("A-SCN26", "A-SCN25")
# The world stage's report in the visit's run folder (sqlgen.world_clouds).
REPORT_FILE = "world.json"
NOISE_M = 0.01
# World stage per profile for the winter scans (demo/winter.py): ~4 MB (full)
# and ~400 KB (test) per cloud at 11 bytes per point.
WORLD_PARAMS = {
    "full": {"voxel_m": 0.1, "max_points": 360_000},
    "test": {"voxel_m": 0.45, "max_points": 36_000},
}


def world_params(profile: str) -> WorldParams:
    return WorldParams(**WORLD_PARAMS[profile])


# The kit's LiDAR (docs/tarama-kiti.md): 0.6 m above the ground, 360 degrees
# around, the ground from ~5.7 m (6 degrees below the horizon) to 80 degrees up,
# returns up to 30 m.
SENSOR_HEIGHT_M = 0.6
EL_MIN_DEG = -6.0
EL_MAX_DEG = 80.0
RANGE_M = 30.0
# Per profile: a scan every step_m along the route, its angular resolution
# (columns over 360 degrees) and the share of returns kept (the L2's rate at a
# walking pace gives far more than a parcel's world needs).
SCAN = {
    "full": {"step_m": 1.5, "width": 900, "keep": 0.14},
    "test": {"step_m": 6.0, "width": 240, "keep": 0.6},
}
# The world stage for the simulated scans: denser than version 5's (file ~9 MB
# full, ~400 KB test at 11 bytes per point).
SCAN_WORLD_PARAMS = {
    "full": {"voxel_m": 0.055, "max_points": 850_000},
    "test": {"voxel_m": 0.36, "max_points": 36_000},
}


def scan_world_params(profile: str) -> WorldParams:
    return WorldParams(**SCAN_WORLD_PARAMS[profile])


# Version 13 (single-tree 3D): the tree clouds of every visit with a world cloud
# (lidar trees, summer and winter), 70 trees each on parcel A. The stage's own budget
# (60 000 + 15 000 points, ~0.7 MB a tree) would add ~190 MB to the full build; the
# demo keeps ~110 KB a tree (~31 MB in all) and ~7 KB in the test profile.
TREES_REPORT_FILE = "tree_clouds.json"
TREE_CLOUDS_PARAMS = {
    "full": {
        "voxel_m": 0.02,
        "max_tree_points": 10_000,
        "context_voxel_m": 0.08,
        "max_context_points": 2_500,
    },
    "test": {
        "voxel_m": 0.12,
        "max_tree_points": 600,
        "context_voxel_m": 0.3,
        "max_context_points": 150,
    },
}


def tree_clouds_params(profile: str, world: WorldParams) -> TreeCloudsParams:
    """The profile's tree clouds parameters, coloured as the visit's world (its
    colour parameters, splat footprint included)."""
    return TreeCloudsParams(**TREE_CLOUDS_PARAMS[profile], world=world)


def tree_clouds(
    vc: VisitCloud,
    views: list[View],
    profile: str,
    world_p: WorldParams,
    radii: dict[str, float] | None = None,
) -> TreeClouds:
    """``lidar trees`` of a visit's cloud; radii: crown radius by tree id (crown.json)."""
    return build_tree_clouds(
        vc.points, vc.meta, vc.trees, views, tree_clouds_params(profile, world_p), radii
    )


def scan_route(visit: Visit, step_m: float) -> np.ndarray:
    """Sensor positions (parcel-local x, y) every step_m along the visit's route:
    its frames in driving order, the corridors joined at their ends."""
    pts = np.array([(f.x, f.y) for f in visit.frames], dtype=np.float64)
    if len(pts) < 2:
        return pts
    seg = np.diff(pts, axis=0)
    length = np.hypot(seg[:, 0], seg[:, 1])
    s = np.concatenate([[0.0], np.cumsum(length)])
    at = np.arange(0.0, s[-1] + 1e-9, step_m)
    return np.column_stack([np.interp(at, s, pts[:, 0]), np.interp(at, s, pts[:, 1])])


@dataclass
class _ScanScene:
    """What render._draw needs of a scene: the leaf sheet at its finest level
    (a laser beam is far thinner than a pixel), the bark."""

    profile: Profile
    leaves: list[np.ndarray]
    bark: np.ndarray


def _scan_scene(profile: str) -> _ScanScene:
    base = PROFILES[profile]
    fine = Profile(base.name, (1_000_000, 500_000), base.preview, base.crop, base.closeup, 0, 0, 0)
    return _ScanScene(fine, _leaves(), fbm_tile("bark", 256, 3, 8))


def scan_one(shapes, scene: _ScanScene, x: float, y: float, width: int, g) -> np.ndarray:
    """Returns of one 360-degree sweep from (x, y, SENSOR_HEIGHT_M), parcel-local."""
    W, H = width, width // 2
    off, el = _angles(W, H)
    cam = np.array([x, y, SENSOR_HEIGHT_M], np.float32)
    cphi, sphi = np.cos(off).astype(np.float32), np.sin(off).astype(np.float32)
    cel, sel = np.cos(el).astype(np.float32), np.sin(el).astype(np.float32)
    zbuf = np.full((H, W), np.inf, np.float32)
    img = np.zeros((H, W, 3), np.float32)
    sun = np.array([0.0, 0.0, 1.0], np.float32)
    for shape in shapes:
        sx, sy = shape.xy
        if math.hypot(sx - x, sy - y) > RANGE_M + 6:
            continue
        for prim in shape.prims:
            _draw(img, zbuf, prim, cam, 0.0, cphi, sphi, cel, sel, W, H, sun, scene)
    # The ground plane below the horizon.
    below = el < 0
    tg = np.full(H, np.inf, np.float32)
    tg[below] = SENSOR_HEIGHT_M / np.sin(-el[below])
    zbuf = np.minimum(zbuf, tg[:, None])
    band = (el >= math.radians(EL_MIN_DEG)) & (el <= math.radians(EL_MAX_DEG))
    t = zbuf[band]
    ce, se_ = cel[band][:, None], sel[band][:, None]
    dx = (ce * cphi[None, :]).ravel()
    dy = (-ce * sphi[None, :]).ravel()
    dz = np.broadcast_to(se_, t.shape).ravel()
    t = t.ravel()
    ok = np.isfinite(t) & (t <= RANGE_M)
    return np.column_stack(
        [x + t[ok] * dx[ok], y + t[ok] * dy[ok], SENSOR_HEIGHT_M + t[ok] * dz[ok]]
    )


_SCAN_STATE: dict = {}


def _scan_job(job: tuple) -> np.ndarray:
    visit_key, profile, batch = job
    st = _SCAN_STATE
    if st.get("key") != (visit_key, profile):
        ds = load()
        visit = ds.visit(visit_key)
        st.clear()
        st.update(
            key=(visit_key, profile),
            shapes=visit_shapes(ds, visit, PROFILES[profile].clumps_m2),
            scene=_scan_scene(profile),
        )
    sc = SCAN[profile]
    out = []
    for i, x, y in batch:
        g = rng(f"scan:{visit_key}:{i}")
        pts = scan_one(st["shapes"], st["scene"], x, y, sc["width"], g)
        keep = g.random(len(pts)) < sc["keep"]
        out.append(pts[keep])
    return np.vstack(out) if out else np.zeros((0, 3))


def scan_points(ds: Dataset, visit: Visit, profile: str, workers: int = 1) -> np.ndarray:
    """The simulated LiDAR returns of the visit's route, parcel-local, with the
    registration's noise; deterministic (seeded per sweep)."""
    import multiprocessing as mp

    route = scan_route(visit, SCAN[profile]["step_m"])
    items = [(i, float(x), float(y)) for i, (x, y) in enumerate(route)]
    batches = [items[k : k + 8] for k in range(0, len(items), 8)]
    jobs = [(visit.key, profile, b) for b in batches]
    if workers <= 1 or len(jobs) <= 1:
        parts = [_scan_job(j) for j in jobs]
        _SCAN_STATE.clear()
    else:
        with mp.get_context("spawn").Pool(workers) as pool:
            parts = pool.map(_scan_job, jobs, chunksize=1)
    pts = np.vstack(parts) if parts else np.zeros((0, 3))
    g = rng(f"scan-noise:{visit.key}")
    return pts + g.normal(0, NOISE_M, pts.shape)


def to_en(visit: Visit, local: np.ndarray) -> np.ndarray:
    """Parcel-local points -> east/north/up from the parcel origin (ParcelSpec.to_en)."""
    t = math.radians(visit.parcel.row_azimuth_deg)
    x, y = local[:, 0], local[:, 1]
    return np.column_stack(
        [x * math.sin(t) - y * math.cos(t), x * math.cos(t) + y * math.sin(t), local[:, 2]]
    )


def cloud_meta(visit: Visit, antenna_height_m: float) -> CloudMeta:
    """No capture times: nothing of the cloud's time reaches the world file anyway."""
    return CloudMeta(
        session_id=visit.id,
        parcel_id=visit.parcel.id,
        origin_lat=visit.parcel.origin_lat,
        origin_lon=visit.parcel.origin_lon,
        origin_height_m=round(antenna_height_m - CAMERA_HEIGHT_M, 3),
        registration_method="synthetic",
        registration_version=f"{PRODUCER}/{PRODUCER_VERSION}",
        point_sigma_m=NOISE_M,
        sensor="synthetic",
    )


def tree_positions(ds: Dataset, visit: Visit) -> list[TreePosition]:
    p = visit.parcel
    return [TreePosition(t.id, t.code, *p.to_latlon(*t.xy)) for t in ds.trees[p.key]]


@dataclass
class VisitCloud:
    points: np.ndarray  # east/north/up, cloud frame
    meta: CloudMeta
    trees: list[TreePosition]


def visit_cloud(
    ds: Dataset, visit: Visit, antenna_height_m: float, profile: str = "test", workers: int = 1
) -> VisitCloud:
    return VisitCloud(
        to_en(visit, scan_points(ds, visit, profile, workers)),
        cloud_meta(visit, antenna_height_m),
        tree_positions(ds, visit),
    )


def camera_view(visit: Visit, x: float, y: float, heading_deg: float, load: Callable) -> View:
    """Where render.render() put the camera: (x, y, CAMERA_HEIGHT_M) parcel-local."""
    e, n = visit.parcel.to_en(x, y)
    return View(np.array([e, n, CAMERA_HEIGHT_M]), heading_deg, load)


def world(vc: VisitCloud, views: list[View], profile: str) -> World:
    return build_world(vc.points, vc.meta, vc.trees, views, scan_world_params(profile))
