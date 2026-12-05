"""The Gazebo world of one scenario: the scene's world.sdf with the variation applied.

Changes against the scene's world: the ground include points at
``orchard_ground_<state>``, the ``sun`` light's direction is recomputed for the
scenario's date and local time, and each obstacle is appended as a static box
model ``obstacle_<id>`` standing on the ground. GNSS and link conditions are not
in the world: the harness that drives the robot applies them from the scenario.
The world still resolves its models with ``GZ_SIM_RESOURCE_PATH=<scene>/gazebo/models``.
"""

from __future__ import annotations

import math
import re
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path

import numpy as np

from ..sim import GAZEBO_DIR, GROUND_MODEL, SUN_LIGHT, WORLD_FILE, WORLD_NAME
from ..sim.scene import SceneManifest, read_scene
from ..sim.sun import solar_position, sun_direction
from .matrix import check_season
from .models import Obstacle, Scenario

LOCAL_TZ = timezone(timedelta(hours=3), "Europe/Istanbul")  # Türkiye: UTC+3 all year
DEFAULT_LAT, DEFAULT_LON = 37.07, 37.38  # Gaziantep, when the scene has no georeference
_GROUND_URI = re.compile(r"^model://orchard_ground_(dry|wet)$")
_COLORS = {
    "rock": "0.45 0.42 0.38 1",
    "clod": "0.40 0.30 0.20 1",
    "hose": "0.10 0.50 0.15 1",
    "tool": "0.70 0.10 0.10 1",
    "person": "0.90 0.60 0.20 1",
    "animal": "0.55 0.40 0.30 1",
    "vehicle": "0.20 0.25 0.60 1",
}


@lru_cache(maxsize=8)
def _read_obj(path: str, mtime: float) -> tuple[np.ndarray, np.ndarray]:
    verts, faces = [], []
    with open(path, encoding="utf-8") as f:
        for line in f:
            if line.startswith("v "):
                verts.append([float(v) for v in line.split()[1:4]])
            elif line.startswith("f "):
                idx = [int(tok.split("/")[0]) for tok in line.split()[1:]]
                for k in range(1, len(idx) - 1):  # fan-triangulate polygons
                    faces.append([idx[0], idx[k], idx[k + 1]])
    v = np.asarray(verts, dtype=float).reshape(-1, 3)
    fa = np.asarray(faces, dtype=np.int64).reshape(-1, 3)
    fa = np.where(fa < 0, fa + len(v), fa - 1)  # OBJ: 1-based, negative = from the end
    return v, fa


def ground_height_at(
    scene_dir: Path, scene: SceneManifest, state: str, x: float, y: float
) -> float:
    """Height of the ground mesh at (x, y); ``ground.z_min`` when the mesh is unusable."""
    path = Path(scene_dir) / scene.ground.meshes.get(state, "")  # type: ignore[call-overload]
    try:
        v, f = _read_obj(str(path), path.stat().st_mtime)
    except (OSError, ValueError, IndexError):
        return scene.ground.z_min
    if not len(f):
        return scene.ground.z_min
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
        return scene.ground.z_min
    i = hit[0]
    return float(l1[i] * a[i, 2] + l2[i] * b[i, 2] + l3[i] * c[i, 2])


def sun_for(scene: SceneManifest, date: str, local_time: str) -> tuple[float, float]:
    """(azimuth, elevation) for a local date and time at the scene (or Gaziantep)."""
    lat, lon = (
        (scene.georef.origin_lat, scene.georef.origin_lon)
        if scene.georef
        else (DEFAULT_LAT, DEFAULT_LON)
    )
    hh, mm = (int(v) for v in local_time.split(":"))
    t = datetime.fromisoformat(date).replace(hour=hh, minute=mm, tzinfo=LOCAL_TZ)
    return solar_position(t, lat, lon)


def _fmt(*vals: float) -> str:
    return " ".join(f"{v:.6g}" if abs(v) >= 1e-9 else "0" for v in vals)


def _sub(parent: ET.Element, tag: str, text: str | None = None, **attrib) -> ET.Element:
    el = ET.SubElement(parent, tag, attrib)
    if text is not None:
        el.text = text
    return el


def obstacle_model(o: Obstacle, z_ground: float) -> ET.Element:
    m = ET.Element("model", {"name": f"obstacle_{o.id}"})
    _sub(m, "static", "true")
    _sub(m, "pose", _fmt(o.x, o.y, z_ground + o.size_m[2] / 2, 0, 0, math.radians(o.yaw_deg)))
    link = _sub(m, "link", name="link")
    for tag, name in (("collision", "collision"), ("visual", "visual")):
        el = _sub(link, tag, name=name)
        box = _sub(_sub(el, "geometry"), "box")
        _sub(box, "size", _fmt(*o.size_m))
        if tag == "visual":
            mat = _sub(el, "material")
            _sub(mat, "ambient", _COLORS[o.kind])
            _sub(mat, "diffuse", _COLORS[o.kind])
    return m


def _ground_includes(world: ET.Element) -> list[ET.Element]:
    return [u for u in world.iter("uri") if u.text and _GROUND_URI.match(u.text.strip())]


def scene_ground_state(scene: SceneManifest, world: ET.Element) -> str:
    """State of the ground the scene's world includes: ``scene.ground.state`` when the
    manifest has it, else parsed from the include URI (scenes written before the field).
    A manifest state that disagrees with the world's include is refused."""
    includes = _ground_includes(world)
    if len(includes) != 1:
        raise ValueError(f"world.sdf has {len(includes)} ground includes, expected 1")
    m = _GROUND_URI.match(includes[0].text.strip())  # type: ignore[union-attr]
    parsed = m.group(1)  # type: ignore[union-attr]
    if scene.ground.state is not None and scene.ground.state != parsed:
        raise ValueError(
            f"scene.json says ground state {scene.ground.state!r}, "
            f"world.sdf includes {GROUND_MODEL[parsed]}"  # type: ignore[index]
        )
    return scene.ground.state or parsed


def write_variant(scene_dir: Path, scenario: Scenario, out_dir: Path) -> Path:
    scene_dir = Path(scene_dir)
    scene = read_scene(scene_dir)
    if scenario.scene_id != scene.scene_id:
        raise ValueError(
            f"scenario {scenario.scenario_id} is for scene {scenario.scene_id}, "
            f"not {scene.scene_id}"
        )
    check_season(scene, scenario.season)
    parser = ET.XMLParser(target=ET.TreeBuilder(insert_comments=True))
    tree = ET.parse(scene_dir / GAZEBO_DIR / WORLD_FILE, parser)
    world = tree.getroot().find("world")
    if world is None or world.get("name") != WORLD_NAME:
        raise ValueError(f"{scene_dir / GAZEBO_DIR / WORLD_FILE}: no world named {WORLD_NAME!r}")
    scene_state = scene_ground_state(scene, world)
    state = scenario.variation.surface_state
    uri = _ground_includes(world)[0]
    uri.text = f"model://{GROUND_MODEL[state]}"
    if state != scene_state:
        world.append(ET.Comment(f" scenario ground: {state} (scene: {scene_state}) "))
    sun = world.find(f"light[@name='{SUN_LIGHT}']")
    if sun is not None:
        az, el = sun_for(scene, scenario.variation.date, scenario.variation.local_time)
        d = sun.find("direction")
        if d is None:
            d = _sub(sun, "direction")
        d.text = _fmt(*sun_direction(az, el))
        if el <= 0:  # night: keep the light, switch it off
            for tag, text in (("intensity", "0"), ("cast_shadows", "false")):
                e = sun.find(tag)
                (e if e is not None else _sub(sun, tag)).text = text
        sun.append(ET.Comment(f" scenario sun: azimuth {az:.1f} deg, elevation {el:.1f} deg "))
    for o in scenario.variation.obstacles:
        world.append(obstacle_model(o, ground_height_at(scene_dir, scene, state, o.x, o.y)))
    ET.indent(tree, space="  ")
    out = Path(out_dir) / WORLD_FILE
    out.parent.mkdir(parents=True, exist_ok=True)
    tree.write(out, encoding="utf-8", xml_declaration=True)
    return out
