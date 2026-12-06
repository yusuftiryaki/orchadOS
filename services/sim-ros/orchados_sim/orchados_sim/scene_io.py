"""Scene and scenario files, spawn pose and the run world, without ROS.

A scene folder (``orchados.sim_scene/1``) holds ``scene.json`` and ``gazebo/``
(``world.sdf``, ``models/``); ``scenario generate`` writes
``<out>/scenarios/<id>.json`` and ``<out>/worlds/<id>/world.sdf``. The formats are
in docs/arayuzler.md "Simülasyon sahneleri" and "Senaryo".

``prepare_run_world`` writes the world a buyer's robot runs in, in a folder of the
run's own, and never touches the scene:

- the scene's (or scenario's) world without the ``probe_robot`` include, so the
  buyer's robot is the only robot;
- a contact sensor on every tree link (collisions ``trunk`` and ``crown``) and on
  every obstacle link, all publishing on ``/orchados/contacts``: contacts come from
  the simulator for any robot model, without changing the buyer's model. The trees
  model is copied into ``<run>/models/orchard_trees`` (with absolute mesh paths),
  which goes first on ``GZ_SIM_RESOURCE_PATH``;
- optionally the IMU and sensors (rendering) systems, which buyer robots with IMUs,
  cameras or LiDARs need and the scene's world does not load, and a real time
  factor.
"""

from __future__ import annotations

import json
import math
import re
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from .contract import CONTACT_GZ_TOPIC, PROBE_MODEL, TREES_MODEL, WORLD_NAME

SCENE_FILE = "scene.json"
GAZEBO_DIR = "gazebo"
MODELS_DIR = "models"
WORLD_FILE = "world.sdf"
SPAWN_CLEARANCE_M = 0.05
CONTACT_SENSOR = "orchados_contact"
CONTACT_RATE_HZ = 50
_GROUND_URI = re.compile(r"^model://orchard_ground_(dry|wet)$")
EXTRA_SYSTEMS = {
    "imu": ("gz-sim-imu-system", "gz::sim::systems::Imu", ""),
    "sensors": (
        "gz-sim-sensors-system",
        "gz::sim::systems::Sensors",
        "<render_engine>ogre2</render_engine>",
    ),
}


def read_json(path: Path) -> dict:
    return json.loads(Path(path).read_text("utf-8"))


def read_scene(scene_dir: Path) -> dict:
    body = read_json(Path(scene_dir) / SCENE_FILE)
    if body.get("schema") != "orchados.sim_scene/1":
        raise ValueError(f"{scene_dir}/{SCENE_FILE}: not an orchados.sim_scene/1 manifest")
    return body


def read_scenario(path: Path, scene: dict | None = None) -> dict:
    body = read_json(path)
    if body.get("schema") != "orchados.sim_scenario/1":
        raise ValueError(f"{path}: not an orchados.sim_scenario/1 file")
    if scene is not None and body["scene_id"] != scene["scene_id"]:
        raise ValueError(
            f"scenario {body['scenario_id']} is for scene {body['scene_id']}, "
            f"not {scene['scene_id']}"
        )
    return body


def scenario_world(scenario_file: Path, scenario_id: str) -> Path:
    """``<out>/scenarios/<id>.json`` -> ``<out>/worlds/<id>/world.sdf``."""
    return Path(scenario_file).resolve().parent.parent / "worlds" / scenario_id / WORLD_FILE


def ground_state(scene: dict, world_file: Path) -> str:
    """State of the ground the world includes (``dry`` / ``wet``)."""
    root = ET.parse(world_file).getroot()
    for u in root.iter("uri"):
        m = _GROUND_URI.match((u.text or "").strip())
        if m:
            return m.group(1)
    return scene["ground"].get("state") or "dry"


# --- ground height ------------------------------------------------------------------


def _read_obj(path: Path) -> tuple[np.ndarray, np.ndarray]:
    verts, faces = [], []
    with open(path, encoding="utf-8") as f:
        for line in f:
            if line.startswith("v "):
                verts.append([float(v) for v in line.split()[1:4]])
            elif line.startswith("f "):
                idx = [int(tok.split("/")[0]) for tok in line.split()[1:]]
                for k in range(1, len(idx) - 1):
                    faces.append([idx[0], idx[k], idx[k + 1]])
    v = np.asarray(verts, dtype=float).reshape(-1, 3)
    fa = np.asarray(faces, dtype=np.int64).reshape(-1, 3)
    fa = np.where(fa < 0, fa + len(v), fa - 1)
    return v, fa


def ground_height(scene_dir: Path, scene: dict, state: str, x: float, y: float) -> float:
    """Height of the scene's ground mesh at (x, y) (barycentric on the triangle that
    holds the point); ``ground.z_min`` when the mesh is unusable or the point is off
    it. Same rule as the pipeline's ``scenario.world.ground_height_at``."""
    g = scene["ground"]
    rel = g["meshes"].get(state) or next(iter(g["meshes"].values()))
    try:
        v, f = _read_obj(Path(scene_dir) / rel)
    except (OSError, ValueError, IndexError):
        return float(g["z_min"])
    if not len(f):
        return float(g["z_min"])
    a, b, c = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]
    det = (b[:, 1] - c[:, 1]) * (a[:, 0] - c[:, 0]) + (c[:, 0] - b[:, 0]) * (a[:, 1] - c[:, 1])
    ok = np.abs(det) > 1e-12
    with np.errstate(divide="ignore", invalid="ignore"):
        l1 = ((b[:, 1] - c[:, 1]) * (x - c[:, 0]) + (c[:, 0] - b[:, 0]) * (y - c[:, 1])) / det
        l2 = ((c[:, 1] - a[:, 1]) * (x - c[:, 0]) + (a[:, 0] - c[:, 0]) * (y - c[:, 1])) / det
    l3 = 1 - l1 - l2
    eps = -1e-9
    hit = np.flatnonzero(ok & (l1 >= eps) & (l2 >= eps) & (l3 >= eps))
    if not len(hit):
        return float(g["z_min"])
    i = hit[0]
    return float(l1[i] * a[i, 2] + l2[i] * b[i, 2] + l3[i] * c[i, 2])


# --- spawn pose ---------------------------------------------------------------------


def parcel_centre(scene: dict) -> tuple[float, float]:
    """Vertex mean of ``labels.boundary``, else the extent's centre."""
    ring = (scene.get("labels") or {}).get("boundary")
    if ring:
        pts = np.asarray(ring, dtype=float)
        return float(pts[:, 0].mean()), float(pts[:, 1].mean())
    e = scene["extent"]
    return (e["min_x"] + e["max_x"]) / 2, (e["min_y"] + e["max_y"]) / 2


@dataclass(frozen=True)
class SpawnPose:
    x: float
    y: float
    z: float
    yaw: float  # counter-clockwise from east

    def as_dict(self) -> dict:
        return {k: round(getattr(self, k), 4) for k in ("x", "y", "z", "yaw")}


def spawn_pose(
    scene_dir: Path, scene: dict, state: str, clearance_m: float = SPAWN_CLEARANCE_M
) -> SpawnPose:
    """Where the buyer's robot starts: ``labels.entry`` (else the extent's min corner
    + 1 m); z = ground mesh height there + ``clearance_m``; yaw along the tree rows
    (``labels.row_azimuth_deg``), in the direction that points into the parcel
    (towards ``parcel_centre``). Without a row azimuth: straight at the centre."""
    labels = scene.get("labels") or {}
    if labels.get("entry") is not None:
        x, y = (float(v) for v in labels["entry"])
    else:
        e = scene["extent"]
        x, y = e["min_x"] + 1.0, e["min_y"] + 1.0
    cx, cy = parcel_centre(scene)
    to_c = math.atan2(cy - y, cx - x)
    az = labels.get("row_azimuth_deg")
    if az is None:
        yaw = to_c
    else:
        yaw = math.radians(90.0 - float(az))
        if math.cos(yaw - to_c) < 0:
            yaw += math.pi
        yaw = (yaw + math.pi) % (2 * math.pi) - math.pi
    z = ground_height(scene_dir, scene, state, x, y) + clearance_m
    return SpawnPose(x, y, z, yaw)


# --- run world ----------------------------------------------------------------------


def _sub(parent: ET.Element, tag: str, text: str | None = None, **attrs) -> ET.Element:
    el = ET.SubElement(parent, tag, {k: str(v) for k, v in attrs.items()})
    if text is not None:
        el.text = text
    return el


def _add_contact_sensor(link: ET.Element) -> int:
    cols = [c.get("name") for c in link.findall("collision") if c.get("name")]
    if not cols:
        return 0
    s = _sub(link, "sensor", name=CONTACT_SENSOR, type="contact")
    _sub(s, "always_on", "true")
    _sub(s, "update_rate", str(CONTACT_RATE_HZ))
    c = _sub(s, "contact")
    for name in cols:
        _sub(c, "collision", name)
    _sub(c, "topic", CONTACT_GZ_TOPIC)
    return 1


def _trees_overlay(models_dir: Path, out_models: Path) -> int:
    src = Path(models_dir) / TREES_MODEL
    tree = ET.parse(src / "model.sdf")
    model = tree.getroot().find("model")
    if model is None:
        raise ValueError(f"{src}/model.sdf has no model")
    n = 0
    for el in model.iter("uri"):
        text = (el.text or "").strip()
        if text and "://" not in text and not text.startswith("/"):
            el.text = str((src / text).resolve())
    for link in model.findall("link"):
        n += _add_contact_sensor(link)
    dst = out_models / TREES_MODEL
    dst.mkdir(parents=True, exist_ok=True)
    ET.indent(tree, space="  ")
    tree.write(dst / "model.sdf", encoding="utf-8", xml_declaration=True)
    (dst / "model.config").write_text((src / "model.config").read_text("utf-8"), "utf-8")
    return n


@dataclass(frozen=True)
class RunWorld:
    world: Path
    resource_path: list[Path]  # GZ_SIM_RESOURCE_PATH entries, in order
    contact_sensors: int
    removed_probe: bool


def prepare_run_world(
    scene_dir: Path,
    world_file: Path,
    out_dir: Path,
    systems: tuple[str, ...] = ("imu",),
    real_time_factor: float | None = None,
) -> RunWorld:
    """Write ``<out_dir>/world.sdf`` and ``<out_dir>/models/orchard_trees`` (see the
    module docstring). ``systems``: names from ``EXTRA_SYSTEMS`` to add when the
    world lacks them. ``real_time_factor``: 0 runs as fast as possible."""
    scene_dir = Path(scene_dir).resolve()
    out_dir = Path(out_dir).resolve()
    models = scene_dir / GAZEBO_DIR / MODELS_DIR
    tree = ET.parse(world_file, ET.XMLParser(target=ET.TreeBuilder(insert_comments=True)))
    world = tree.getroot().find("world")
    if world is None or world.get("name") != WORLD_NAME:
        raise ValueError(f"{world_file}: no world named {WORLD_NAME!r}")
    removed = False
    for inc in list(world.findall("include")):
        uri = (inc.findtext("uri") or "").strip()
        name = (inc.findtext("name") or "").strip()
        if uri == f"model://{PROBE_MODEL}" or name == PROBE_MODEL:
            world.remove(inc)
            removed = True
    n = 0
    for model in world.findall("model"):
        if (model.get("name") or "").startswith("obstacle_"):
            for link in model.findall("link"):
                n += _add_contact_sensor(link)
    have = {p.get("filename") for p in world.findall("plugin")}
    for key in systems:
        fname, cls, inner = EXTRA_SYSTEMS[key]
        if fname not in have:
            p = _sub(world, "plugin", filename=fname, name=cls)
            if inner:
                p.append(ET.fromstring(inner))
    if real_time_factor is not None:
        for phys in world.findall("physics") or [_sub(world, "physics", name="default")]:
            rtf = phys.find("real_time_factor")
            if rtf is None:
                rtf = _sub(phys, "real_time_factor")
            rtf.text = f"{real_time_factor:g}"
    world.append(ET.Comment(" prepared by orchados_sim: probe_robot removed, contact sensors "))
    out_models = out_dir / MODELS_DIR
    n += _trees_overlay(models, out_models)
    out_dir.mkdir(parents=True, exist_ok=True)
    ET.indent(tree, space="  ")
    out = out_dir / WORLD_FILE
    tree.write(out, encoding="utf-8", xml_declaration=True)
    return RunWorld(out, [out_models, models], n, removed)


def robot_kind(path: str) -> str:
    """``xacro``, ``urdf`` or ``sdf`` from a robot file's name (``.urdf.xacro`` and
    ``.xacro`` are xacro; ``.sdf`` and ``model.sdf`` folders are SDF)."""
    p = Path(path)
    name = p.name.lower()
    if p.is_dir():
        if (p / "model.sdf").is_file():
            return "sdf"
        raise ValueError(f"{path}: a folder without model.sdf")
    if name.endswith(".xacro"):
        return "xacro"
    if name.endswith(".urdf"):
        return "urdf"
    if name.endswith(".sdf") or name.endswith(".world"):
        return "sdf"
    raise ValueError(f"{path}: robot must be .urdf, .xacro, .urdf.xacro or .sdf")
