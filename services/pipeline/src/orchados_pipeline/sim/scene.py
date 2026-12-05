"""The scene manifest ``scene.json``, ``orchados.sim_scene/1`` (docs/arayuzler.md).

Everything is in the scene's local frame: metres, x east, y north, z up, from the
cloud's origin. The georeference (origin latitude, longitude and height) is in the
manifest only when the export asked for it (``--georef``); scenes for others go
without it (docs/simulasyon-sahneleri.md §13, question 6).
"""

from __future__ import annotations

from pathlib import Path
from typing import Literal

from pydantic import Field

from ..models import Model, Producer, read_model, write_model
from .materials import SurfaceClass, SurfaceState

Season = Literal["winter", "spring", "summer", "autumn"]
XY = tuple[float, float]


class SceneSource(Model):
    kind: Literal["scan", "derived"]  # derived: procedural, from distributions; no validation
    session_id: str
    parcel_id: str
    registration_method: str  # of the cloud the scene was made from ("synthetic" included)
    scan_date: str | None = None  # ISO date of the scan, when known
    derived_seed: int | None = None  # derived scenes only
    distributions_version: str | None = None  # derived scenes only


class Georef(Model):
    origin_lat: float
    origin_lon: float
    origin_height_m: float  # ellipsoidal (WGS84), like the cloud


class Extent(Model):
    min_x: float
    min_y: float
    max_x: float
    max_y: float


class Ground(Model):
    meshes: dict[SurfaceState, str]  # state -> mesh path relative to the scene folder
    cell_m: float  # heightmap cell
    roughness_cell_m: float | None = None  # finer cell of the added roughness, if any
    z_min: float
    z_max: float
    surface_class: SurfaceClass  # one class for the whole ground (v1)
    # state of the ground model world.sdf includes; None in scenes written before the
    # field existed (readers then parse the include URI)
    state: SurfaceState | None = None


class Trunk(Model):
    radius_m: float
    height_m: float  # up to the crown base
    source: Literal["cloud", "default"]  # fitted to the cloud, or the default radius


class Crown(Model):
    mesh: str  # convex hull mesh, relative to the scene folder
    diameter_m: float
    height_m: float  # top of the crown above the trunk base
    kind: Literal["hull", "branches"]  # leafy hull, or winter branch cylinders


class SceneTree(Model):
    tree_id: str
    slot_code: str | None
    x: float  # trunk base
    y: float
    z: float
    trunk: Trunk
    crown: Crown | None  # None: too few points for a crown


class Labels(Model):
    boundary: list[XY] | None = None  # parcel boundary ring
    no_go: list[list[XY]] = Field(default_factory=list)  # forbidden zones
    entry: XY | None = None  # where a robot enters the parcel
    row_azimuth_deg: float | None = None  # tree rows, clockwise from north, 0–180


class Sun(Model):
    time_utc: str  # ISO 8601
    azimuth_deg: float  # clockwise from north
    elevation_deg: float


class SceneManifest(Model):
    schema_: Literal["orchados.sim_scene/1"] = Field("orchados.sim_scene/1", alias="schema")
    scene_id: str  # hash of the inputs and parameters
    method: str  # "sim-scene-v1"
    producer: Producer
    source: SceneSource
    season: Season
    georef: Georef | None = None
    extent: Extent
    ground: Ground
    trees: list[SceneTree]
    labels: Labels
    materials_version: str  # Materials.version written next to the scene
    materials_calibrated: bool
    sun: Sun
    formats: list[Literal["sdf", "usd"]]
    validation: str | None = None  # validation.json relative to the scene folder, if any

    model_config = {"extra": "forbid", "populate_by_name": True}


def read_scene(path: Path) -> SceneManifest:
    """scene.json, or the scene.json inside a scene folder."""
    path = Path(path)
    if path.is_dir():
        path = path / "scene.json"
    return read_model(SceneManifest, path)


def write_scene(scene: SceneManifest, path: Path) -> Path:
    return write_model(scene, Path(path))
