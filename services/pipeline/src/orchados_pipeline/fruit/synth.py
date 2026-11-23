"""Synthetic summer crops with nut clusters and their truth (docs/verim-tahmini.md §8).

Writes a folder that looks like a crops run (crops.json + crops/*.jpg, the
``crops`` stage's contract) plus trees.json, crown.json (lidar crown report
shape) and truth.json. A crown is a cloud of leaf-clump spheres inside an
ellipsoid; a nut cluster is three small spheres hanging one under the other.
Each crop is a pinhole view with the crops stage's geometry, drawn by splatting
every sphere into a z-buffer with an id buffer, so the truth knows which
clusters are in front.

Validates counting, the window, the side correction, the model and the
calibration; it does not carry the colour, texture or light of real images.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal

import numpy as np
from pydantic import Field

from .. import PIPELINE_NAME, __version__
from ..crops import DIRECTIONS
from ..geo import LocalFrame, bearing_deg
from ..imaging import write_image
from ..lidar.models import LidarMeasurement, LidarReport, TreeQuality
from ..models import CropRecord, CropSet, Model, Producer, Tree, TreeList, write_model
from ..params import CropParams
from .models import TruthCluster, TruthCrop, TruthTree, YieldTruth

SESSION_ID = "00000000-0000-4000-8000-0000000000f1"
PARCEL_ID = "00000000-0000-4000-8000-0000000000f2"
ORIGIN = (37.06, 37.38)  # Gaziantep; any origin works

# Share of a cluster's own area that must be in front for it to count as visible.
VISIBLE_FRAC = 0.3

LEAF = (0.21, 0.40, 0.15)  # RGB, the demo renderer's healthy foliage
BARK = (0.36, 0.30, 0.25)
SKY = (0.70, 0.80, 0.92)
SOIL = (0.50, 0.47, 0.42)
NUT = {
    "green": (0.62, 0.70, 0.40),
    "blush": (0.90, 0.66, 0.55),
    "red": (0.82, 0.40, 0.38),
}
SUN = np.array([0.35, -0.45, 0.82])
AMBIENT, DIFFUSE = 0.5, 0.6

# Sphere kinds in the id buffer: clusters use their cluster id (>= 0).
NONE, LEAVES, WOOD = -1, -2, -3


class SynthConfig(Model):
    rows: int = 2
    trees_per_row: int = 6
    row_spacing_m: float = 8.0
    tree_spacing_m: float = 7.0
    size: int = 512
    stage: Literal["green", "blush", "red"] = "blush"
    seed: int = 0
    camera_height_m: float = 2.0
    distance_range_m: tuple[float, float] = (3.0, 4.0)
    # Leaf clumps per square metre of crown surface (sets how many clusters hide).
    leaf_density: float = 11.0
    # Clusters per square metre of crown surface at full load.
    clusters_per_m2: float = 6.0
    # This many crops (seeded) are left out, to exercise trees seen from fewer sides.
    drop_crops: int = Field(0, ge=0)


@dataclass
class SynthTree:
    index: int
    tree_id: str
    slot_code: str
    e: float
    n: float
    radius_m: float  # horizontal crown radius
    vradius_m: float  # vertical crown radius
    centre_z: float
    load: float
    # spheres: (x, y, z, r, kind, colour index); clusters keep their spheres together.
    leaf: np.ndarray = field(default_factory=lambda: np.zeros((0, 4)))
    leaf_tint: np.ndarray = field(default_factory=lambda: np.zeros((0, 3)))
    wood: np.ndarray = field(default_factory=lambda: np.zeros((0, 4)))
    clusters: np.ndarray = field(default_factory=lambda: np.zeros((0, 3)))  # centres
    cluster_ids: list[int] = field(default_factory=list)

    @property
    def volume_m3(self) -> float:
        return 4.0 / 3.0 * math.pi * self.radius_m**2 * self.vradius_m

    @property
    def surface_m2(self) -> float:
        # Knud Thomsen's approximation of an ellipsoid's surface.
        a = b = self.radius_m
        c = self.vradius_m
        p = 1.6075
        return 4 * math.pi * (((a * b) ** p + (a * c) ** p + (b * c) ** p) / 3) ** (1 / p)


CLUSTER_SPHERE_R = 0.035
CLUSTER_SPHERE_STEP = 0.04


def _unit(rng: np.random.Generator, n: int) -> np.ndarray:
    u = rng.normal(size=(n, 3))
    return u / (np.linalg.norm(u, axis=1, keepdims=True) + 1e-12)


def make_trees(cfg: SynthConfig) -> list[SynthTree]:
    trees: list[SynthTree] = []
    next_cluster = 0
    for row in range(cfg.rows):
        for col in range(cfg.trees_per_row):
            i = row * cfg.trees_per_row + col
            g = np.random.default_rng([cfg.seed, i])
            radius = float(g.uniform(1.0, 2.2))
            vradius = radius * 0.75
            trunk_h = float(g.uniform(0.7, 1.1))
            load = float(g.uniform(0.0, 0.1) if i % 6 == 3 else g.uniform(0.2, 1.0))
            t = SynthTree(
                index=i,
                tree_id=f"00000000-0000-4000-8000-{i + 1:012d}",
                slot_code=f"S{row + 1}-{col + 1}",
                e=col * cfg.tree_spacing_m,
                n=row * cfg.row_spacing_m,
                radius_m=radius,
                vradius_m=vradius,
                centre_z=trunk_h + vradius,
                load=load,
            )
            centre = np.array([t.e, t.n, t.centre_z])
            scale = np.array([radius, radius, vradius])

            n_leaf = int(cfg.leaf_density * t.surface_m2)
            u = _unit(g, n_leaf)
            rho = g.uniform(0.45, 0.97, n_leaf)[:, None]
            t.leaf = np.hstack([centre + u * rho * scale, g.uniform(0.18, 0.30, (n_leaf, 1))])
            t.leaf_tint = g.uniform(0.88, 1.12, (n_leaf, 3))

            zs = np.linspace(0.0, t.centre_z, max(2, int(t.centre_z / 0.15)))
            t.wood = np.column_stack(
                [np.full_like(zs, t.e), np.full_like(zs, t.n), zs, np.full_like(zs, 0.10)]
            )

            n_cl = int(g.poisson(load * cfg.clusters_per_m2 * t.surface_m2))
            u = _unit(g, n_cl)
            # Clusters hang on the outer, lower crown more often.
            down = g.random(n_cl) < 0.7
            u[down, 2] = -np.abs(u[down, 2])
            u /= np.linalg.norm(u, axis=1, keepdims=True) + 1e-12
            outer = g.random(n_cl) < 0.75
            rho = np.where(outer, g.uniform(0.85, 1.02, n_cl), g.uniform(0.3, 0.85, n_cl))
            t.clusters = centre + u * rho[:, None] * scale
            t.cluster_ids = list(range(next_cluster, next_cluster + n_cl))
            next_cluster += n_cl
            trees.append(t)
    return trees


@dataclass
class Camera:
    pos: np.ndarray
    right: np.ndarray
    down: np.ndarray
    fwd: np.ndarray
    f: float
    c: float
    size: int

    def to_cam(self, p: np.ndarray) -> np.ndarray:
        v = p - self.pos
        return np.column_stack([v @ self.right, v @ self.down, v @ self.fwd])


def view(
    tree: SynthTree, direction: str, distance: float, cfg: SynthConfig, crop_params: CropParams
) -> tuple[Camera, dict]:
    """Camera on `direction` side of the tree, looking at it like the crops stage."""
    off = {"N": (0, 1), "E": (1, 0), "S": (0, -1), "W": (-1, 0)}[direction]
    pos = np.array([tree.e + off[0] * distance, tree.n + off[1] * distance, cfg.camera_height_m])
    fh = np.array([-off[0], -off[1], 0.0], dtype=float)
    up = np.array([0.0, 0.0, 1.0])
    pitch = math.atan2(crop_params.target_height_m - cfg.camera_height_m, distance)
    half = math.degrees(math.atan2(crop_params.crown_width_m / 2, distance))
    fov = min(max(2 * half * 1.2, crop_params.min_fov_deg), crop_params.max_fov_deg)
    right = np.cross(fh, up)
    fwd = math.cos(pitch) * fh + math.sin(pitch) * up
    down = -(math.cos(pitch) * up - math.sin(pitch) * fh)
    f = (cfg.size / 2) / math.tan(math.radians(fov) / 2)
    cam = Camera(pos, right, down, fwd, f, (cfg.size - 1) / 2, cfg.size)
    geom = {
        "distance_m": distance,
        "azimuth_deg": bearing_deg(-off[0], -off[1]),
        "pitch_deg": math.degrees(pitch),
        "fov_deg": fov,
    }
    return cam, geom


class Frame:
    def __init__(self, size: int):
        self.z = np.full((size, size), np.inf)
        self.id = np.full((size, size), NONE, dtype=np.int64)
        self.rgb = np.zeros((size, size, 3))

    def splat(self, cam: Camera, pc: np.ndarray, r: float, colour, ident: int, sun_c) -> None:
        x, y, z = pc
        if z < r + 0.05:
            return
        rho = cam.f * r / z
        u = cam.c + cam.f * x / z
        v = cam.c + cam.f * y / z
        u0, u1 = max(0, int(u - rho)), min(cam.size - 1, int(u + rho) + 1)
        v0, v1 = max(0, int(v - rho)), min(cam.size - 1, int(v + rho) + 1)
        if u0 > u1 or v0 > v1:
            return
        uu, vv = np.meshgrid(np.arange(u0, u1 + 1), np.arange(v0, v1 + 1))
        du, dv = (uu - u) / max(rho, 1e-6), (vv - v) / max(rho, 1e-6)
        q = du * du + dv * dv
        inside = q < 1.0
        if not inside.any():
            return
        nz = np.sqrt(np.clip(1.0 - q, 0.0, 1.0))
        depth = z - r * nz
        zb = self.z[v0 : v1 + 1, u0 : u1 + 1]
        front = inside & (depth < zb)
        if not front.any():
            return
        shade = AMBIENT + DIFFUSE * np.clip(du * sun_c[0] + dv * sun_c[1] - nz * sun_c[2], 0.0, 1.0)
        zb[front] = depth[front]
        self.id[v0 : v1 + 1, u0 : u1 + 1][front] = ident
        self.rgb[v0 : v1 + 1, u0 : u1 + 1][front] = shade[front][:, None] * np.asarray(colour)


def _background(cam: Camera, size: int, rng: np.random.Generator) -> np.ndarray:
    v = np.arange(size, dtype=float)
    # Elevation of each row's ray (column centre), from the camera's pitch.
    pitch = math.asin(float(cam.fwd[2]))
    elev = pitch - np.arctan((v - cam.c) / cam.f)
    sky = elev > 0
    img = np.empty((size, size, 3))
    img[sky] = np.asarray(SKY)
    img[~sky] = np.asarray(SOIL)
    img *= rng.uniform(0.93, 1.07, (size, size, 1))
    return img


def render(
    trees: list[SynthTree], cam: Camera, stage: str, rng: np.random.Generator
) -> tuple[np.ndarray, Frame]:
    fr = Frame(cam.size)
    sun = SUN / np.linalg.norm(SUN)
    sun_c = np.array([sun @ cam.right, sun @ cam.down, sun @ cam.fwd])
    nut = NUT[stage]
    for t in trees:
        # Trees behind the camera or far away do not show (crop range 12 m).
        rel = np.array([t.e, t.n, 0.0]) - cam.pos
        rel[2] = 0.0
        if rel @ cam.fwd < -t.radius_m or np.linalg.norm(rel) > 14.0:
            continue
        for p, r in zip(cam.to_cam(t.wood[:, :3]), t.wood[:, 3], strict=True):
            fr.splat(cam, p, float(r), BARK, WOOD, sun_c)
        tints = t.leaf_tint
        for p, r, tint in zip(cam.to_cam(t.leaf[:, :3]), t.leaf[:, 3], tints, strict=True):
            fr.splat(cam, p, float(r), np.asarray(LEAF) * tint, LEAVES, sun_c)
        for k, cid in enumerate(t.cluster_ids):
            for j in range(3):
                p = t.clusters[k] - np.array([0.0, 0.0, j * CLUSTER_SPHERE_STEP])
                pc = cam.to_cam(p[None, :])[0]
                fr.splat(cam, pc, CLUSTER_SPHERE_R, nut, cid, sun_c)
    img = _background(cam, cam.size, rng)
    hit = fr.id != NONE
    img[hit] = fr.rgb[hit]
    img = np.clip(img + rng.normal(0.0, 0.02, img.shape), 0.0, 1.0)
    bgr = (img[..., ::-1] * 255.0 + 0.5).astype(np.uint8)
    return bgr, fr


def _cluster_disc_area(cam: Camera, centre: np.ndarray) -> tuple[float, float, float, float]:
    """(u, v, r_px of the whole cluster, own area in px) of a cluster seen alone."""
    pts = centre - np.array([[0.0, 0.0, j * CLUSTER_SPHERE_STEP] for j in range(3)])
    pc = cam.to_cam(pts)
    if (pc[:, 2] < 0.1).any():
        return 0.0, 0.0, 0.0, 0.0
    us = cam.c + cam.f * pc[:, 0] / pc[:, 2]
    vs = cam.c + cam.f * pc[:, 1] / pc[:, 2]
    rs = cam.f * CLUSTER_SPHERE_R / pc[:, 2]
    u0, u1 = int(math.floor((us - rs).min())), int(math.ceil((us + rs).max()))
    v0, v1 = int(math.floor((vs - rs).min())), int(math.ceil((vs + rs).max()))
    uu, vv = np.meshgrid(np.arange(u0, u1 + 1), np.arange(v0, v1 + 1))
    m = np.zeros(uu.shape, dtype=bool)
    for u, v, r in zip(us, vs, rs, strict=True):
        m |= (uu - u) ** 2 + (vv - v) ** 2 < r * r
    # Pixels inside the image only.
    m &= (uu >= 0) & (uu < cam.size) & (vv >= 0) & (vv < cam.size)
    r_cluster = cam.f * 0.06 / float(pc[:, 2].mean())
    return float(us.mean()), float(vs.mean()), r_cluster, float(m.sum())


def truth_of_crop(t: SynthTree, cam: Camera, fr: Frame) -> list[TruthCluster]:
    out: list[TruthCluster] = []
    ids, counts = np.unique(fr.id[fr.id >= 0], return_counts=True)
    shown = dict(zip(ids.tolist(), counts.tolist(), strict=True))
    for k, cid in enumerate(t.cluster_ids):
        if cid not in shown:
            continue
        u, v, r_px, area = _cluster_disc_area(cam, t.clusters[k])
        if area <= 0:
            continue
        frac = min(1.0, shown[cid] / area)
        if frac >= VISIBLE_FRAC:
            out.append(
                TruthCluster(
                    cluster_id=cid,
                    x=round(u, 2),
                    y=round(v, 2),
                    r_px=round(r_px, 2),
                    visible_frac=round(frac, 3),
                )
            )
    return out


def make_crops_run(dest: Path, cfg: SynthConfig | None = None) -> YieldTruth:
    cfg = cfg or SynthConfig()
    dest = Path(dest)
    dest.mkdir(parents=True, exist_ok=True)
    trees = make_trees(cfg)
    frame = LocalFrame(*ORIGIN)
    crop_params = CropParams()
    producer = Producer(
        pipeline=PIPELINE_NAME, version=__version__, params_hash="synthetic", stage="yield_synth"
    )

    jobs = [(t, d) for t in trees for d in DIRECTIONS]
    if cfg.drop_crops:
        g = np.random.default_rng([cfg.seed, 10_000])
        drop = set(g.choice(len(jobs), size=min(cfg.drop_crops, len(jobs)), replace=False))
        jobs = [j for k, j in enumerate(jobs) if k not in drop]

    crops: list[CropRecord] = []
    truth_crops: list[TruthCrop] = []
    for t, d in jobs:
        g = np.random.default_rng([cfg.seed, t.index, DIRECTIONS.index(d), 1])
        lo, hi = cfg.distance_range_m
        distance = max(float(g.uniform(lo, hi)), t.radius_m + 0.8)
        cam, geom = view(t, d, distance, cfg, crop_params)
        bgr, fr = render(trees, cam, cfg.stage, g)
        rel = f"crops/{t.slot_code}-{d}.jpg"
        ref = write_image(bgr, dest, rel, 90)
        crops.append(
            CropRecord(
                tree_id=t.tree_id,
                slot_code=t.slot_code,
                direction=d,
                panorama_id=f"synthetic-{t.slot_code}-{d}",
                panorama_sha256="0" * 64,
                gps_time_ns=0,
                distance_m=round(geom["distance_m"], 3),
                azimuth_deg=round(geom["azimuth_deg"], 3),
                yaw_in_panorama_deg=0.0,
                pitch_deg=round(geom["pitch_deg"], 3),
                fov_deg=round(geom["fov_deg"], 3),
                score=1.0,
                image=ref,
                producer=producer,
            )
        )
        truth_crops.append(
            TruthCrop(tree_id=t.tree_id, direction=d, image=rel, visible=truth_of_crop(t, cam, fr))
        )

    write_model(CropSet(producer=producer, crops=crops, sidecars=[]), dest / "crops.json")
    tlist = TreeList(
        session_id=SESSION_ID,
        parcel_id=PARCEL_ID,
        trees=[
            Tree(
                tree_id=t.tree_id,
                slot_code=t.slot_code,
                lat=round(float(frame.to_latlon(t.e, t.n)[0]), 8),
                lon=round(float(frame.to_latlon(t.e, t.n)[1]), 8),
                local_x_m=t.e,
                local_y_m=t.n,
            )
            for t in trees
        ],
    )
    write_model(tlist, dest / "trees.json")
    write_model(_crown_report(trees, producer), dest / "crown.json")
    truth = YieldTruth(
        seed=cfg.seed,
        stage=cfg.stage,
        trees=[
            TruthTree(
                tree_id=t.tree_id,
                slot_code=t.slot_code,
                n_clusters=len(t.cluster_ids),
                crown_volume_m3=round(t.volume_m3, 3),
                crown_diameter_m=round(2 * t.radius_m, 3),
            )
            for t in trees
        ],
        crops=truth_crops,
    )
    write_model(truth, dest / "truth.json")
    return truth


def _crown_report(trees: list[SynthTree], producer: Producer) -> LidarReport:
    rows: list[LidarMeasurement] = []
    for t in trees:
        vol, diam = round(t.volume_m3, 3), round(2 * t.radius_m, 3)
        for metric, value, unit in (("crown_volume", vol, "m3"), ("crown_diameter", diam, "m")):
            rows.append(
                LidarMeasurement(
                    tree_id=t.tree_id,
                    slot_code=t.slot_code,
                    metric=metric,
                    value_numeric=value,
                    unit=unit,
                    uncertainty=round(0.05 * value, 3),
                    confidence=1.0,
                    method="synthetic",
                    method_version="0",
                )
            )
    return LidarReport(
        producer=producer,
        method="synthetic",
        method_version="0",
        session_id=SESSION_ID,
        parcel_id=PARCEL_ID,
        trees=[
            TreeQuality(
                tree_id=t.tree_id,
                slot_code=t.slot_code,
                n_points=0,
                sector_coverage=1.0,
                status="ok",
            )
            for t in trees
        ],
        measurements=rows,
    )
