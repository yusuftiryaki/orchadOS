"""Pure parts of orchados_sim (no rclpy, no Gazebo): numpy and pytest are enough.

The same modules are checked against the orchadOS pipeline in
services/pipeline/tests/sim/test_sim_ros_parity.py.
"""

from __future__ import annotations

import math
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from orchados_sim import contract, example_plan, gnss_sim, scene_io  # noqa: E402
from tiny_scene import make_scenario, make_scene  # noqa: E402


@pytest.fixture
def scene_dir(tmp_path):
    return make_scene(tmp_path / "scene")


def test_spawn_pose_at_entry_facing_the_parcel(scene_dir):
    scene = scene_io.read_scene(scene_dir)
    sp = scene_io.spawn_pose(scene_dir, scene, "dry")
    assert (sp.x, sp.y) == (2.0, 6.0)
    assert sp.z == pytest.approx(0.05)
    assert sp.yaw == pytest.approx(0.0)


def test_run_world(scene_dir, tmp_path):
    rw = scene_io.prepare_run_world(scene_dir, scene_dir / "gazebo/world.sdf", tmp_path / "r")
    assert rw.removed_probe and rw.contact_sensors == 6
    world = ET.parse(rw.world).getroot().find("world")
    assert "probe_robot" not in ET.tostring(world, encoding="unicode").split("<!--")[0]
    assert any(p.get("filename") == "gz-sim-imu-system" for p in world.findall("plugin"))


def test_gnss_model_modes():
    p = gnss_sim.load_gnss_params()
    m = gnss_sim.GnssModel("rtk_lost", p, 7, window=(1.0, 2.0))
    qs = [m.step(k * 0.1, 0.0, 0.0)[2] for k in range(30)]
    assert qs[:10] == ["fixed"] * 10 and qs[10:20] == ["float"] * 10 and qs[20] == "fixed"
    with pytest.raises(ValueError):
        gnss_sim.GnssModel("jammed", p, 1)


def test_scenario_and_plan(scene_dir, tmp_path):
    scene = scene_io.read_scene(scene_dir)
    sc = scene_io.read_scenario(make_scenario(tmp_path / "s.json"), scene)
    lanes = example_plan.corridors(scene)
    assert len(lanes) == 1 and lanes[0][0] == pytest.approx(6.0)  # across = y
    path = example_plan.plan(scene, sc, (2.0, 6.0))
    assert path[0] == (4.0, 6.0) and path[-1] == (16.0, 6.0)
    v, w, _ = example_plan.pure_pursuit((2.0, 6.0, 0.0), [(2.0, 6.0), *path])
    assert v > 0 and abs(w) < 0.1
    with pytest.raises(ValueError):
        scene_io.read_scenario(tmp_path / "s.json", {**scene, "scene_id": "other"})


def test_geodetic_and_labels():
    lat, lon, _ = contract.local_to_geodetic(0.0, 111.0, 0.0, (0.0, 0.0, 0.0))
    assert lat == pytest.approx(0.001, rel=0.01) and lon == 0.0
    lat, lon, _ = contract.local_to_geodetic(100.0, 0.0, 0.0, (60.0, 10.0, 0.0))
    assert (lon - 10.0) * 111320 * math.cos(math.radians(60)) == pytest.approx(100.0, rel=0.01)
    assert (
        contract.contact_label("bot::base::c", "orchard_trees::tree_r0c1::trunk", "bot")
        == "trunk:r0c1"
    )
    assert contract.contact_label("bot::base::c", "bot::wheel::c", "bot") is None
