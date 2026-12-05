"""Gazebo (Harmonic, SDF 1.10) export of a scene: ``gazebo/world.sdf`` and models.

Names follow the contract in docs/arayuzler.md "Simülasyon sahneleri" and
``sim/__init__.py``: world ``orchard``; ground models ``orchard_ground_dry`` and
``orchard_ground_wet`` (same mesh, different friction; the world includes one);
trees ``orchard_trees`` (one static model, link ``tree_<tree_id>``, collisions
``trunk`` and ``crown``); robot ``probe_robot``; light ``sun``. Models are found
with ``GZ_SIM_RESOURCE_PATH=<scene>/gazebo/models``. Mesh URIs are relative to
their ``model.sdf``.

Friction: gz-physics' DART engine takes, for each contact, the smaller of the two
surfaces' coefficients (``mu`` and ``mu2`` separately; DART's
``ContactConstraint`` combines friction with ``min``). The probe robot's drive
wheels have mu = 1.0, so the ground's value governs as long as it is <= 1. Gazebo
applies only friction: rolling resistance and sinkage travel in ``scene.json`` and
``materials.json`` as information.
"""

from __future__ import annotations

import math
import xml.etree.ElementTree as ET
from pathlib import Path

from . import GAZEBO_DIR, GROUND_MODEL, PROBE_MODEL, SUN_LIGHT, TREES_MODEL, WORLD_FILE, WORLD_NAME
from .materials import Materials, SurfaceState
from .mesh import TriMesh, write_obj
from .scene import SceneManifest
from .sun import sun_direction

SDF_VERSION = "1.10"
MODELS_DIR = "models"
CMD_TOPIC = f"/model/{PROBE_MODEL}/cmd_vel"
POSE_TOPIC = f"/model/{PROBE_MODEL}/pose"
CONTACT_TOPIC = f"/model/{PROBE_MODEL}/contact"

# MARABA-I (maraba/ros2/src/robot_sim/gazebo/hoverbot.sdf).
ROBOT_MASS_KG = 15.0
CHASSIS_SIZE = (0.7, 0.5, 0.18)
WHEEL_RADIUS_M = 0.0825
WHEEL_SEPARATION_M = 0.5
WHEEL_WIDTH_M = 0.04
CASTER_RADIUS_M = 0.045
CASTER_MU = 0.05
WHEEL_MU = 1.0
PHYSICS_STEP_S = 0.001
# Split of the 15 kg over the links.
WHEEL_MASS_KG = 0.8
CASTER_MASS_KG = 0.2
CHASSIS_MASS_KG = ROBOT_MASS_KG - 2 * WHEEL_MASS_KG - 2 * CASTER_MASS_KG
CHASSIS_Z = 0.15  # chassis centre above the ground contact plane
CASTER_X = 0.28
# Casters sit this much above the drive wheels' contact plane: with all four touching a
# flat plane the robot would rest on its casters on uneven ground and lift its drive
# wheels (found on a synthetic scene: the robot stuck after its first turn).
CASTER_CLEARANCE_M = 0.01
SPAWN_CLEARANCE_M = 0.02

TRUNK_COLOR = (0.36, 0.25, 0.16)
CROWN_COLOR = (0.22, 0.45, 0.18)
GROUND_COLOR = (0.55, 0.45, 0.33)


def _f(x: float) -> str:
    s = f"{x:.6f}".rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


def _pose(*v: float) -> str:
    return " ".join(_f(x) for x in v)


def _sub(parent: ET.Element, tag: str, text: str | None = None, **attrs) -> ET.Element:
    el = ET.SubElement(parent, tag, {k: str(v) for k, v in attrs.items()})
    if text is not None:
        el.text = text
    return el


def _material(parent: ET.Element, rgb: tuple[float, float, float]) -> None:
    m = _sub(parent, "material")
    c = _pose(*rgb, 1.0)
    _sub(m, "ambient", c)
    _sub(m, "diffuse", c)
    _sub(m, "specular", "0.05 0.05 0.05 1")


def _friction(parent: ET.Element, mu: float, mu2: float) -> None:
    ode = _sub(_sub(_sub(parent, "surface"), "friction"), "ode")
    _sub(ode, "mu", _f(mu))
    _sub(ode, "mu2", _f(mu2))


def _write_xml(root: ET.Element, path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    ET.indent(root, space="  ")
    path.write_text(
        '<?xml version="1.0"?>\n' + ET.tostring(root, encoding="unicode") + "\n", "utf-8"
    )
    return path


def _model_config(folder: Path, name: str, description: str) -> None:
    root = ET.Element("model")
    _sub(root, "name", name)
    _sub(root, "version", "1.0")
    _sub(root, "sdf", "model.sdf", version=SDF_VERSION)
    _sub(root, "description", description)
    _write_xml(root, folder / "model.config")


def _inertial(link: ET.Element, mass: float, ixx: float, iyy: float, izz: float) -> None:
    ine = _sub(link, "inertial")
    _sub(ine, "mass", _f(mass))
    i = _sub(ine, "inertia")
    for tag, v in (("ixx", ixx), ("iyy", iyy), ("izz", izz)):
        _sub(i, tag, f"{v:.6g}")
    for tag in ("ixy", "ixz", "iyz"):
        _sub(i, tag, "0")


def _ground_model(models: Path, state: str, mesh: TriMesh, mats: Materials, surface: str) -> Path:
    name = GROUND_MODEL[state]
    folder = models / name
    write_obj(mesh, folder / "meshes" / "ground.obj", name="ground", color=GROUND_COLOR)
    v = mats.values(surface, state)
    root = ET.Element("sdf", version=SDF_VERSION)
    model = _sub(root, "model", name=name)
    _sub(model, "static", "true")
    link = _sub(model, "link", name="ground")
    col = _sub(link, "collision", name="ground")
    _sub(_sub(_sub(col, "geometry"), "mesh"), "uri", "meshes/ground.obj")
    _friction(col, v.mu, v.mu2)
    vis = _sub(link, "visual", name="ground")
    _sub(_sub(_sub(vis, "geometry"), "mesh"), "uri", "meshes/ground.obj")
    _material(vis, GROUND_COLOR)
    _model_config(
        folder,
        name,
        f"orchadOS ground, surface {surface}, {state}: mu {v.mu}, mu2 {v.mu2} "
        f"({mats.version}); rolling resistance {v.rolling_resistance} and sinkage "
        f"{v.sinkage_m} m are not applied by Gazebo",
    )
    return _write_xml(root, folder / "model.sdf")


def _trees_model(models: Path, scene: SceneManifest, crowns: dict[str, TriMesh]) -> Path:
    folder = models / TREES_MODEL
    root = ET.Element("sdf", version=SDF_VERSION)
    model = _sub(root, "model", name=TREES_MODEL)
    _sub(model, "static", "true")
    for t in scene.trees:
        link = _sub(model, "link", name=f"tree_{t.tree_id}")
        _sub(link, "pose", _pose(t.x, t.y, t.z, 0, 0, 0))
        h = t.trunk.height_m
        for tag in ("collision", "visual"):
            el = _sub(link, tag, name="trunk")
            _sub(el, "pose", _pose(0, 0, h / 2, 0, 0, 0))
            cyl = _sub(_sub(el, "geometry"), "cylinder")
            _sub(cyl, "radius", _f(t.trunk.radius_m))
            _sub(cyl, "length", _f(h))
            if tag == "visual":
                _material(el, TRUNK_COLOR)
        mesh = crowns.get(t.tree_id)
        if t.crown is not None and mesh is not None:
            rel = f"meshes/tree_{t.tree_id}.obj"
            write_obj(mesh, folder / rel, name=f"tree_{t.tree_id}", color=CROWN_COLOR)
            for tag in ("collision", "visual"):
                el = _sub(link, tag, name="crown")
                _sub(_sub(_sub(el, "geometry"), "mesh"), "uri", rel)
                if tag == "visual":
                    _material(el, CROWN_COLOR)
    _model_config(folder, TREES_MODEL, f"orchadOS trees of scene {scene.scene_id}")
    return _write_xml(root, folder / "model.sdf")


def _probe_model(models: Path) -> Path:
    folder = models / PROBE_MODEL
    root = ET.Element("sdf", version=SDF_VERSION)
    model = _sub(root, "model", name=PROBE_MODEL)
    lx, ly, lz = CHASSIS_SIZE

    chassis = _sub(model, "link", name="chassis")
    _sub(chassis, "pose", _pose(0, 0, CHASSIS_Z, 0, 0, 0))
    m = CHASSIS_MASS_KG
    _inertial(
        chassis, m, m / 12 * (ly**2 + lz**2), m / 12 * (lx**2 + lz**2), m / 12 * (lx**2 + ly**2)
    )
    for tag in ("collision", "visual"):
        el = _sub(chassis, tag, name="chassis")
        _sub(_sub(_sub(el, "geometry"), "box"), "size", _pose(lx, ly, lz))
        if tag == "visual":
            _material(el, (0.85, 0.45, 0.1))
    sensor = _sub(chassis, "sensor", name="contact", type="contact")
    _sub(sensor, "always_on", "true")
    _sub(sensor, "update_rate", "50")
    c = _sub(sensor, "contact")
    _sub(c, "collision", "chassis")
    _sub(c, "topic", CONTACT_TOPIC)

    r, w, mw = WHEEL_RADIUS_M, WHEEL_WIDTH_M, WHEEL_MASS_KG
    i_axis = mw * r * r / 2
    i_other = mw * (3 * r * r + w * w) / 12
    for side, y in (("left", WHEEL_SEPARATION_M / 2), ("right", -WHEEL_SEPARATION_M / 2)):
        link = _sub(model, "link", name=f"wheel_{side}")
        _sub(link, "pose", _pose(0, y, r, -math.pi / 2, 0, 0))
        _inertial(link, mw, i_other, i_other, i_axis)
        for tag in ("collision", "visual"):
            el = _sub(link, tag, name=f"wheel_{side}")
            cyl = _sub(_sub(el, "geometry"), "cylinder")
            _sub(cyl, "radius", _f(r))
            _sub(cyl, "length", _f(w))
            if tag == "collision":
                _friction(el, WHEEL_MU, WHEEL_MU)
            else:
                _material(el, (0.1, 0.1, 0.1))
        j = _sub(model, "joint", name=f"wheel_{side}_joint", type="revolute")
        _sub(j, "parent", "chassis")
        _sub(j, "child", f"wheel_{side}")
        axis = _sub(j, "axis")
        _sub(axis, "xyz", "0 0 1")
        lim = _sub(axis, "limit")
        _sub(lim, "lower", "-1e16")
        _sub(lim, "upper", "1e16")

    rc, mc = CASTER_RADIUS_M, CASTER_MASS_KG
    for name, x in (("caster_front", CASTER_X), ("caster_rear", -CASTER_X)):
        link = _sub(model, "link", name=name)
        _sub(link, "pose", _pose(x, 0, rc + CASTER_CLEARANCE_M, 0, 0, 0))
        ic = 2 / 5 * mc * rc * rc
        _inertial(link, mc, ic, ic, ic)
        for tag in ("collision", "visual"):
            el = _sub(link, tag, name=name)
            _sub(_sub(_sub(el, "geometry"), "sphere"), "radius", _f(rc))
            if tag == "collision":
                _friction(el, CASTER_MU, CASTER_MU)
        j = _sub(model, "joint", name=f"{name}_joint", type="fixed")
        _sub(j, "parent", "chassis")
        _sub(j, "child", name)

    dd = _sub(
        model, "plugin", filename="gz-sim-diff-drive-system", name="gz::sim::systems::DiffDrive"
    )
    _sub(dd, "left_joint", "wheel_left_joint")
    _sub(dd, "right_joint", "wheel_right_joint")
    _sub(dd, "wheel_separation", _f(WHEEL_SEPARATION_M))
    _sub(dd, "wheel_radius", _f(WHEEL_RADIUS_M))
    _sub(dd, "topic", CMD_TOPIC)
    _sub(dd, "odom_publish_frequency", "10")
    pp = _sub(
        model,
        "plugin",
        filename="gz-sim-pose-publisher-system",
        name="gz::sim::systems::PosePublisher",
    )
    _sub(pp, "publish_link_pose", "false")
    _sub(pp, "publish_collision_pose", "false")
    _sub(pp, "publish_visual_pose", "false")
    _sub(pp, "publish_sensor_pose", "false")
    _sub(pp, "publish_nested_model_pose", "false")
    _sub(pp, "publish_model_pose", "true")
    _sub(pp, "use_pose_vector_msg", "false")
    _sub(pp, "update_frequency", "20")
    _model_config(
        folder,
        PROBE_MODEL,
        "Simple differential robot with MARABA-I's mass and wheel geometry, for testing "
        "scenes (not MARABA-I's own simulation model)",
    )
    return _write_xml(root, folder / "model.sdf")


def spawn_pose(scene: SceneManifest, ground_z) -> tuple[float, float, float, float]:
    """(x, y, z, yaw) of the probe robot: the entry label (else the extent's min corner
    + 1 m), on the ground, heading along the rows (yaw counter-clockwise from east)."""
    if scene.labels.entry is not None:
        x, y = scene.labels.entry
    else:
        x, y = scene.extent.min_x + 1.0, scene.extent.min_y + 1.0
    az = scene.labels.row_azimuth_deg
    yaw = math.radians(90.0 - az) if az is not None else 0.0
    return float(x), float(y), float(ground_z(x, y)) + SPAWN_CLEARANCE_M, yaw


def _mesh_height(mesh: TriMesh):
    """Height of a ground grid mesh at (x, y): the nearest vertex's (good to a cell)."""
    import numpy as np

    v = mesh.vertices

    def at(x: float, y: float) -> float:
        k = int(np.argmin((v[:, 0] - x) ** 2 + (v[:, 1] - y) ** 2))
        return float(v[k, 2])

    return at


def write_gazebo(
    scene_dir: Path,
    scene: SceneManifest,
    ground: dict[str, TriMesh],
    crowns: dict[str, TriMesh],
    materials: Materials,
    state: SurfaceState = "dry",
    ground_z=None,
) -> Path:
    """Write gazebo/world.sdf and the four model folders; return the world path.

    ``ground`` maps state -> mesh (normally the same mesh); ``state`` is the ground the
    world includes. ``ground_z(x, y)`` gives the spawn height (default: the nearest
    vertex of the ground mesh)."""
    gz_dir = Path(scene_dir) / GAZEBO_DIR
    models = gz_dir / MODELS_DIR
    surface = scene.ground.surface_class
    for st in ("dry", "wet"):
        _ground_model(models, st, ground.get(st, ground[state]), materials, surface)
    _trees_model(models, scene, crowns)
    _probe_model(models)

    root = ET.Element("sdf", version=SDF_VERSION)
    world = _sub(root, "world", name=WORLD_NAME)
    phys = _sub(world, "physics", name="dart_1ms", type="dart")
    _sub(phys, "max_step_size", _f(PHYSICS_STEP_S))
    _sub(phys, "real_time_factor", "1.0")
    for fname, cls in (
        ("gz-sim-physics-system", "gz::sim::systems::Physics"),
        ("gz-sim-user-commands-system", "gz::sim::systems::UserCommands"),
        ("gz-sim-scene-broadcaster-system", "gz::sim::systems::SceneBroadcaster"),
        ("gz-sim-contact-system", "gz::sim::systems::Contact"),
    ):
        _sub(world, "plugin", filename=fname, name=cls)
    _sub(world, "gravity", "0 0 -9.81")
    scn = _sub(world, "scene")
    _sub(scn, "ambient", "0.4 0.4 0.4 1")
    _sub(scn, "background", "0.7 0.8 0.95 1")
    _sub(scn, "shadows", "true")

    light = _sub(world, "light", name=SUN_LIGHT, type="directional")
    _sub(light, "cast_shadows", "true")
    _sub(light, "pose", _pose(0, 0, 100, 0, 0, 0))
    _sub(light, "diffuse", "0.9 0.9 0.85 1")
    _sub(light, "specular", "0.2 0.2 0.2 1")
    d = sun_direction(scene.sun.azimuth_deg, scene.sun.elevation_deg)
    _sub(light, "direction", _pose(*d))

    inc = _sub(world, "include")
    _sub(inc, "uri", f"model://{GROUND_MODEL[state]}")
    inc = _sub(world, "include")
    _sub(inc, "uri", f"model://{TREES_MODEL}")
    x, y, z, yaw = spawn_pose(scene, ground_z or _mesh_height(ground[state]))
    inc = _sub(world, "include")
    _sub(inc, "uri", f"model://{PROBE_MODEL}")
    _sub(inc, "name", PROBE_MODEL)
    _sub(inc, "pose", _pose(x, y, z, 0, 0, yaw))
    return _write_xml(root, gz_dir / WORLD_FILE)
