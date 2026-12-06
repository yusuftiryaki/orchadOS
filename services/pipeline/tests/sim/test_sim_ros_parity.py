"""The ROS package orchados_sim (services/sim-ros/orchados_sim) against the pipeline.

The package's pure modules (no rclpy) copy or mirror pipeline logic so the ROS side
needs no orchados_pipeline import. These tests fail when the two drift apart:
gnss-sim-v1 (parameters and error sequences), condition events, contact labels,
ground height, the corridor plan of the example controller, and the run world the
launch file writes.
"""

from __future__ import annotations

import json
import math
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

import numpy as np
import pytest

from orchados_pipeline.sim import PROBE_MODEL
from orchados_pipeline.sim.conditions import GnssModel, ProbePolicy, link_up, load_gnss_params
from orchados_pipeline.sim.drive import contact_label, corridor_path
from orchados_pipeline.sim.materials import default_materials
from orchados_pipeline.sim.scene import write_scene
from orchados_pipeline.sim.sdf import write_gazebo

from .conftest import make_tiny_scene

SIM_ROS = Path(__file__).resolve().parents[4] / "services" / "sim-ros" / "orchados_sim"
if not (SIM_ROS / "orchados_sim" / "gnss_sim.py").is_file():
    pytest.skip("services/sim-ros/orchados_sim not in this checkout", allow_module_level=True)
sys.path.insert(0, str(SIM_ROS))

from orchados_sim import contract, example_plan, gnss_sim, scene_io  # noqa: E402


def _scene_dict(scene) -> dict:
    return json.loads(scene.model_dump_json(by_alias=True))


@pytest.fixture
def tiny_dir(tmp_path):
    scene, ground, crowns = make_tiny_scene()
    d = tmp_path / "scene"
    write_scene(scene, d / "scene.json")
    write_gazebo(d, scene, ground, crowns, default_materials())
    return scene, d


def test_gnss_params_are_the_same():
    ours = json.loads((SIM_ROS / "orchados_sim" / "data" / "gnss-sim-v1.json").read_text())
    assert ours == load_gnss_params().model_dump()
    assert gnss_sim.GNSS_SIM_VERSION == "gnss-sim-v1"


@pytest.mark.parametrize("mode", ["rtk_fixed", "rtk_lost", "canopy_degraded"])
def test_gnss_model_sequences_are_identical(mode, tiny_scene):
    scene, _, _ = tiny_scene
    p_pipe = load_gnss_params()
    p_ros = gnss_sim.load_gnss_params()
    discs = np.array([[t.x, t.y, 1.5] for t in scene.trees])
    a = GnssModel(mode, p_pipe, 1234, window=(3.0, 9.0), discs=discs)
    b = gnss_sim.GnssModel(mode, p_ros, 1234, window=(3.0, 9.0), discs=discs)
    rng = np.random.default_rng(5)
    t = 0.0
    for _ in range(400):
        t += float(rng.choice([0.1, 0.1, 0.1, 0.25, 0.0]))
        x, y = float(rng.uniform(0, 12)), float(rng.uniform(0, 8))
        assert a.step(t, x, y) == b.step(t, x, y)


def test_gnss_model_for_scenario_reads_the_same_inputs(tiny_scene):
    scene, _, _ = tiny_scene
    scen = {
        "scenario_id": "0123456789abcdef",
        "variation": {"gnss": "canopy_degraded", "gnss_window_s": None, "link_drops": []},
    }
    ros = gnss_sim.GnssModel.for_scenario(scen, _scene_dict(scene)["trees"])
    from orchados_pipeline.sim.conditions import crown_discs, scenario_seed

    assert gnss_sim.scenario_seed("0123456789abcdef") == scenario_seed("0123456789abcdef")
    np.testing.assert_array_equal(
        ros.discs, crown_discs(scene, load_gnss_params().default_crown_radius_m)
    )


def test_condition_events_match_probe_policy():
    drops = [(1.0, 2.0), (4.0, 4.5)]
    qualities = ["fixed"] * 20 + ["float"] * 15 + ["degraded"] * 5 + ["fixed"] * 20
    pol = ProbePolicy(link_policy="continue", gnss_policy="continue")
    edges = contract.ConditionEdges()
    ours = []
    for k, q in enumerate(qualities):
        t = k * 0.1
        assert gnss_sim.link_up(t, drops) == link_up(t, drops)
        pol.command(t, 0.5, 0.0, link_up(t, drops), q)
        ours += edges.update(t, link_up(t, drops), q)
    theirs = [e.model_dump() for e in pol.events]
    assert ours == theirs and len(ours) == 7


@pytest.mark.parametrize(
    "a, b",
    [
        ("probe_robot::chassis::chassis", "orchard_trees::tree_t1::trunk"),
        ("orchard_trees::tree_t1::crown", "probe_robot::chassis::chassis"),
        ("probe_robot::chassis::chassis", "obstacle_rock_1::link::collision"),
        ("probe_robot::chassis::chassis", "orchard_ground_dry::ground::ground"),
        ("orchard_trees::tree_t1::trunk", "other::x::y"),
    ],
)
def test_contact_labels_match_sim_drive(a, b):
    assert contract.contact_label(a, b, PROBE_MODEL) == contact_label(a, b)


def test_local_to_geodetic_matches_the_pipeline_frame():
    from orchados_pipeline.geo import LocalFrame

    origin = (37.07, 37.38, 850.0)
    lat, lon, h = contract.local_to_geodetic(40.0, -25.0, 1.0, origin)
    f = LocalFrame(origin[0], origin[1])
    e, n = f.to_en(lat, lon)
    assert e == pytest.approx(40.0, abs=0.02) and n == pytest.approx(-25.0, abs=0.02)
    assert h == pytest.approx(851.0)


def test_ground_height_matches_scenario_world(tiny_dir):
    from orchados_pipeline.scenario.world import ground_height_at

    scene, d = tiny_dir
    sd = _scene_dict(scene)
    for x, y in [(1.0, 4.0), (6.3, 2.2), (11.9, 7.9), (50.0, 50.0)]:
        assert scene_io.ground_height(d, sd, "dry", x, y) == pytest.approx(
            ground_height_at(d, scene, "dry", x, y)
        )


def test_spawn_pose_faces_into_the_parcel(tiny_dir):
    scene, d = tiny_dir
    sd = scene_io.read_scene(d)
    sp = scene_io.spawn_pose(d, sd, "dry")
    assert (sp.x, sp.y) == (1.0, 4.0)
    assert sp.yaw == pytest.approx(0.0)  # rows run east-west; the centre is east
    assert sp.z == pytest.approx(scene_io.ground_height(d, sd, "dry", 1.0, 4.0) + 0.05)
    sd["labels"]["entry"] = [11.0, 4.0]
    assert abs(scene_io.spawn_pose(d, sd, "dry").yaw) == pytest.approx(math.pi)
    sd["labels"]["row_azimuth_deg"] = None
    sd["labels"]["entry"] = [6.0, 0.0]
    assert scene_io.spawn_pose(d, sd, "dry").yaw == pytest.approx(math.pi / 2)


def test_run_world_removes_the_probe_and_adds_contact_sensors(tiny_dir, tmp_path):
    from orchados_pipeline.scenario.models import Obstacle, Scenario, Task, Variation
    from orchados_pipeline.scenario.world import write_variant

    scene, d = tiny_dir
    sc = Scenario.build(
        scene_id=scene.scene_id,
        scene_kind="scan",
        season=scene.season,
        variation=Variation(
            surface_state="wet",
            local_time="09:00",
            date="2026-06-21",
            obstacles=[
                Obstacle(id="rock_1", kind="rock", x=6.0, y=6.0, yaw_deg=0, size_m=(0.3, 0.3, 0.3))
            ],
        ),
        task=Task(kind="area_coverage"),
    )
    variant = write_variant(d, sc, tmp_path / "worlds" / sc.scenario_id)
    rw = scene_io.prepare_run_world(
        d, variant, tmp_path / "run", ("imu", "sensors"), real_time_factor=0
    )
    assert rw.removed_probe
    root = ET.parse(rw.world).getroot()
    world = root.find("world")
    assert not any("probe_robot" in (u.text or "") for u in world.iter("uri"))
    assert world.find("physics/real_time_factor").text == "0"
    plugins = {p.get("filename") for p in world.findall("plugin")}
    assert {"gz-sim-imu-system", "gz-sim-sensors-system", "gz-sim-contact-system"} <= plugins
    rock = world.find("model[@name='obstacle_rock_1']/link/sensor")
    assert rock is not None and rock.find("contact/topic").text == contract.CONTACT_GZ_TOPIC
    assert scene_io.ground_state(_scene_dict(scene), rw.world) == "wet"
    # trees: one sensor per tree link listing its collisions, absolute mesh paths
    trees = ET.parse(tmp_path / "run" / "models" / "orchard_trees" / "model.sdf").getroot()
    links = trees.findall("model/link")
    assert rw.contact_sensors == len(links) + 1 == len(scene.trees) + 1
    t1 = trees.find("model/link[@name='tree_t1']")
    cols = [c.text for c in t1.findall("sensor/contact/collision")]
    assert cols == ["trunk", "crown"]
    for u in trees.iter("uri"):
        assert Path(u.text).is_absolute() and Path(u.text).is_file()
    assert rw.resource_path[0] == (tmp_path / "run" / "models").resolve()
    # the scene itself is untouched
    assert "orchados_contact" not in (d / "gazebo/models/orchard_trees/model.sdf").read_text()


def test_example_plan_corridors_match_sim_drive(tiny_scene):
    from orchados_pipeline.sim.scene import SceneTree, Trunk

    scene, _, _ = tiny_scene
    trees = [
        SceneTree(
            tree_id=f"r{r}c{c}",
            slot_code=None,
            x=10.0 + c * 6.0,
            y=10.0 + r * 5.0,
            z=0.0,
            trunk=Trunk(radius_m=0.1, height_m=0.6, source="default"),
            crown=None,
        )
        for r in range(3)
        for c in range(4)
    ]
    labels = scene.labels.model_copy(update={"entry": (2.0, 3.0)})
    scene = scene.model_copy(update={"trees": trees, "labels": labels})
    ours = example_plan.boustrophedon(_scene_dict(scene), (2.0, 3.0))
    assert ours == corridor_path(scene)
    path = example_plan.to_tree(_scene_dict(scene), (2.0, 3.0), "r2c3")
    end = np.array(path[-1])
    assert np.hypot(*(end - [28.0, 20.0])) == pytest.approx(1.0, abs=1e-3)


def test_robot_kind_and_events():
    assert scene_io.robot_kind("a/robot.urdf.xacro") == "xacro"
    assert scene_io.robot_kind("a/robot.urdf") == "urdf"
    assert scene_io.robot_kind("a/model.sdf") == "sdf"
    with pytest.raises(ValueError):
        scene_io.robot_kind("a/robot.dae")
    assert contract.parse_robot_event('{"type": "stop", "data": {"reason": "x"}}') == {
        "type": "stop",
        "data": {"reason": "x"},
    }
    assert contract.parse_robot_event("task_complete") == {"type": "task_complete", "data": {}}
    assert contract.parse_robot_event('{"type": "dance"}') is None
