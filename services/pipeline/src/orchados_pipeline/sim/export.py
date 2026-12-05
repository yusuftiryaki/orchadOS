"""``orchados-pipeline sim export``: a scan session -> a scene folder (``sim-scene-v1``).

Inputs: the session's registered cloud (``lidar/cloud.ply`` + ``cloud.json``, or the
newest accepted registration run), ``trees.json``, optionally a parcel GeoJSON
(boundary, no-go zones, entry), a winter skeleton report and a materials file.
Outputs (docs/arayuzler.md "Simülasyon sahneleri"): ``scene.json``,
``materials.json``, ``gazebo/`` and, on request, ``usd/scene.usda``.

A scene folder holds one scene: re-exporting the same inputs with the same
parameters rewrites it (same ``scene_id``); anything else must go to a new folder,
so older scenes are never overwritten.
"""

from __future__ import annotations

import json
import time
from datetime import timedelta
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from .. import PIPELINE_NAME, __version__
from ..gpstime import gps_ns_to_utc
from ..hashing import hash_object, sha256_file
from ..lidar.cloud import load_session_cloud, load_tree_positions, resolve_cloud
from ..lidar.skeleton import SkeletonReport
from ..models import Producer, read_model
from . import GAZEBO_DIR, MATERIALS_FILE, SCENE_FILE
from .ground import Heightmap, add_roughness, heightmap_from_cloud
from .materials import SurfaceClass, SurfaceState, load_materials, write_materials
from .mesh import TriMesh, grid_mesh
from .scene import Extent, Georef, Ground, SceneManifest, SceneSource, Sun, read_scene, write_scene
from .sdf import write_gazebo
from .sun import parse_utc, solar_position
from .trees import TreeParams, build_trees, labels_from_geojson, row_azimuth, season_of

METHOD = "sim-scene-v1"
STAGE = "sim_export"
DEFAULT_TIME_UTC = "2026-06-15T09:00:00Z"
PARCEL_FILE = "parcel.geojson"
DERIVED_FILE = "derived.json"
SKELETON_REL = "lidar/skeleton.json"  # under <session>.processed/


class SceneExistsError(FileExistsError):
    pass


class ExportParams(BaseModel):
    """Parameters of a scene export; part of the scene_id."""

    model_config = ConfigDict(extra="forbid")

    cell_m: float = Field(0.5, gt=0)
    roughness_cell_m: float | None = Field(None, gt=0)
    surface: SurfaceClass = "kirac_tasli"
    state: SurfaceState = "dry"
    formats: list[Literal["sdf", "usd"]] = Field(default_factory=lambda: ["sdf"])
    georef: bool = False
    # Sun time: this, else the cloud's start time, else <scan date>T09:00:00Z, else
    # DEFAULT_TIME_UTC.
    time_utc: str | None = None
    seed: int = 0
    # Ground beyond the parcel boundary's bounding box (no boundary: the cloud's box).
    margin_m: float = Field(5.0, ge=0)
    tree: TreeParams = Field(default_factory=TreeParams)


def _sha(path: Path | None) -> str | None:
    return sha256_file(path) if path is not None and Path(path).is_file() else None


def _scan_date(session_dir: Path, gps_start_ns: int | None) -> tuple[str | None, str | None]:
    """(scan date, scan start ISO UTC) from the cloud, else gnss/session.json's start."""
    if gps_start_ns is not None:
        t = gps_ns_to_utc(gps_start_ns)
        return t.date().isoformat(), t.strftime("%Y-%m-%dT%H:%M:%SZ")
    gs = session_dir / "gnss" / "session.json"
    if gs.is_file():
        try:
            utc = (json.loads(gs.read_text(encoding="utf-8")).get("start") or {}).get("utc")
        except (OSError, ValueError):
            utc = None
        if utc:
            return parse_utc(utc).date().isoformat(), None
    return None, None


def _round_to_hour(time_utc: str) -> str:
    """ISO time rounded to the nearest whole hour, as ``YYYY-MM-DDTHH:00:00Z``."""
    t = parse_utc(time_utc) + timedelta(minutes=30)
    return t.replace(minute=0, second=0, microsecond=0).strftime("%Y-%m-%dT%H:00:00Z")


def _check_out_dir(out_dir: Path, scene_id: str) -> None:
    if not out_dir.exists() or not any(out_dir.iterdir()):
        return
    existing = out_dir / SCENE_FILE
    if existing.is_file():
        try:
            old = read_scene(existing).scene_id
        except (ValueError, OSError):
            old = None
        if old == scene_id:
            return
        raise SceneExistsError(
            f"{out_dir} holds scene {old}, this export is {scene_id}: choose a new folder "
            "(scenes are versioned and never overwritten)"
        )
    raise SceneExistsError(f"{out_dir} is not empty and holds no {SCENE_FILE}")


def _mesh_of(hm: Heightmap) -> TriMesh:
    return grid_mesh(hm.z, hm.x0, hm.y0, hm.cell_m)


def export_scene(
    session_dir: Path,
    out_dir: Path,
    p: ExportParams,
    materials_path: Path | None = None,
    parcel_geojson: Path | None = None,
    skeleton_path: Path | None = None,
    kind: Literal["scan", "derived"] = "scan",
    log=None,
) -> SceneManifest:
    """Export one scene; see the module docstring. Returns the manifest written."""
    t0 = time.monotonic()
    session_dir, out_dir = Path(session_dir), Path(out_dir)
    log = log or (lambda _msg: None)
    cloud_dir = resolve_cloud(session_dir, log=log)
    cloud = load_session_cloud(session_dir, cloud_dir)
    trees_path = session_dir / "trees.json"
    positions = load_tree_positions(trees_path)
    if parcel_geojson is None and (session_dir / PARCEL_FILE).is_file():
        parcel_geojson = session_dir / PARCEL_FILE
    if skeleton_path is None:
        cand = session_dir.parent / f"{session_dir.name}.processed" / SKELETON_REL
        skeleton_path = cand if cand.is_file() else None
    derived = None
    if kind == "derived":
        dpath = session_dir / DERIVED_FILE
        if not dpath.is_file():
            raise FileNotFoundError(f"{dpath}: a derived scene needs {DERIVED_FILE}")
        derived = json.loads(dpath.read_text(encoding="utf-8"))
    materials = load_materials(materials_path)

    inputs = {
        "cloud": sha256_file(cloud_dir / "cloud.ply"),
        "cloud_meta": sha256_file(cloud_dir / "cloud.json"),
        "trees": sha256_file(trees_path),
        "parcel": _sha(parcel_geojson),
        "skeleton": _sha(skeleton_path),
        "derived": derived,
        "materials": materials.model_dump(mode="json", by_alias=True),
    }
    params = p.model_dump(mode="json")
    scene_id = hash_object({"method": METHOD, "kind": kind, "inputs": inputs, "params": params})[
        :16
    ]
    _check_out_dir(out_dir, scene_id)

    meta = cloud.meta
    frame = cloud.frame
    pts = cloud.points
    boundary = labels_from_geojson(parcel_geojson, frame, []).boundary if parcel_geojson else None
    if boundary:
        bx = [x for x, _ in boundary]
        by = [y for _, y in boundary]
        extent = Extent(
            min_x=min(bx) - p.margin_m,
            min_y=min(by) - p.margin_m,
            max_x=max(bx) + p.margin_m,
            max_y=max(by) + p.margin_m,
        )
    else:
        extent = Extent(
            min_x=float(pts[:, 0].min()),
            min_y=float(pts[:, 1].min()),
            max_x=float(pts[:, 0].max()),
            max_y=float(pts[:, 1].max()),
        )
    hm = heightmap_from_cloud(pts, cell_m=p.cell_m, extent=extent)
    extent = hm.extent
    ground_hm: dict[str, Heightmap] = {}
    for st in ("dry", "wet"):
        if p.roughness_cell_m:
            rms = materials.values(p.surface, st).roughness_rms_m
            ground_hm[st] = add_roughness(hm, rms, p.roughness_cell_m, p.seed)
        else:
            ground_hm[st] = hm
    ground = {st: _mesh_of(h) for st, h in ground_hm.items()}

    skeleton = read_model(SkeletonReport, skeleton_path) if skeleton_path else None
    trees, crowns = build_trees(pts, frame, positions, hm, p.tree, skeleton)
    labels = labels_from_geojson(parcel_geojson, frame, trees)
    labels.row_azimuth_deg = row_azimuth(trees)

    scan_date, scan_start = _scan_date(session_dir, meta.gps_time_start_ns)
    time_utc = p.time_utc or scan_start or (scan_date and f"{scan_date}T09:00:00Z")
    time_utc = time_utc or DEFAULT_TIME_UTC
    if not p.georef:
        # A precise time with precise sun angles would hint at the location.
        time_utc = _round_to_hour(time_utc)
    az, el = solar_position(parse_utc(time_utc), meta.origin_lat, meta.origin_lon)
    digits = 3 if p.georef else 0
    az, el = round(az, digits) % 360.0, round(el, digits)

    z_all = ground[p.state].vertices[:, 2]
    rel = {st: f"{GAZEBO_DIR}/models/orchard_ground_{st}/meshes/ground.obj" for st in ground}
    scene = SceneManifest(
        scene_id=scene_id,
        method=METHOD,
        producer=Producer(
            pipeline=PIPELINE_NAME,
            version=__version__,
            params_hash=hash_object(params),
            stage=STAGE,
        ),
        source=SceneSource(
            kind=kind,
            session_id=meta.session_id,
            parcel_id=meta.parcel_id,
            registration_method=meta.registration_method,
            scan_date=scan_date,
            derived_seed=derived.get("seed") if derived else None,
            distributions_version=derived.get("distributions_version") if derived else None,
        ),
        season=season_of(scan_date),
        georef=Georef(
            origin_lat=meta.origin_lat,
            origin_lon=meta.origin_lon,
            origin_height_m=meta.origin_height_m,
        )
        if p.georef
        else None,
        extent=extent,
        ground=Ground(
            meshes=rel,
            cell_m=p.cell_m,
            roughness_cell_m=p.roughness_cell_m,
            z_min=round(float(z_all.min()), 4),
            z_max=round(float(z_all.max()), 4),
            surface_class=p.surface,
            state=p.state,
        ),
        trees=trees,
        labels=labels,
        materials_version=materials.version,
        materials_calibrated=materials.calibrated,
        sun=Sun(time_utc=time_utc, azimuth_deg=az, elevation_deg=el),
        formats=list(p.formats),
    )

    out_dir.mkdir(parents=True, exist_ok=True)
    write_materials(materials, out_dir / MATERIALS_FILE)
    write_gazebo(out_dir, scene, ground, crowns, materials, state=p.state, ground_z=hm.height_at)
    if "usd" in p.formats:
        try:
            from .usd import write_usd
        except ImportError as e:  # pragma: no cover - depends on the extra
            raise RuntimeError("USD export needs the sim extra: uv sync --extra sim") from e
        try:
            write_usd(out_dir, scene, ground[p.state], crowns, materials, state=p.state)
        except ModuleNotFoundError as e:
            raise RuntimeError("USD export needs the sim extra: uv sync --extra sim") from e
    write_scene(scene, out_dir / SCENE_FILE)
    log(f"sim export: {time.monotonic() - t0:.1f} s")
    return scene


def summary_line(scene: SceneManifest, out_dir: Path) -> str:
    cloud = sum(t.trunk.source == "cloud" for t in scene.trees)
    crowns = sum(t.crown is not None for t in scene.trees)
    ny = round((scene.extent.max_y - scene.extent.min_y) / scene.ground.cell_m) + 1
    nx = round((scene.extent.max_x - scene.extent.min_x) / scene.ground.cell_m) + 1
    return (
        f"sim export: {len(scene.trees)} trees (trunks: {cloud} cloud, "
        f"{len(scene.trees) - cloud} default; {crowns} crowns), ground {nx} x {ny} cells "
        f"of {scene.ground.cell_m} m, formats {','.join(scene.formats)}, scene {scene.scene_id} "
        f"-> {out_dir}"
    )
