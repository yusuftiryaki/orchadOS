from __future__ import annotations

import math
import shutil

import numpy as np
import pytest

from orchados_pipeline.sim.drive import corridor_path, pure_pursuit, yaw_of
from orchados_pipeline.sim.scene import SceneTree, Trunk

from .conftest import make_tiny_scene

needs_gz = pytest.mark.skipif(shutil.which("gz") is None, reason="gz (Gazebo) not on PATH")


def _grid_scene(rows: int, cols: int, spacing: float, azimuth: float, entry):
    scene, _, _ = make_tiny_scene()
    a = math.radians(azimuth)
    u = np.array([math.sin(a), math.cos(a)])  # along the rows
    v = np.array([-u[1], u[0]])  # across
    trees = []
    for r in range(rows):
        for c in range(cols):
            p = 20 + c * spacing * u + r * spacing * v
            trees.append(
                SceneTree(
                    tree_id=f"r{r}c{c}",
                    slot_code=None,
                    x=float(p[0]),
                    y=float(p[1]),
                    z=0.0,
                    trunk=Trunk(radius_m=0.1, height_m=0.6, source="default"),
                    crown=None,
                )
            )
    labels = scene.labels.model_copy(update={"row_azimuth_deg": azimuth, "entry": entry})
    return scene.model_copy(update={"trees": trees, "labels": labels}), u, v


@pytest.mark.parametrize("azimuth", [90.0, 30.0])
def test_corridor_path_between_rows(azimuth):
    scene, u, v = _grid_scene(4, 4, 8.0, azimuth, entry=(0.0, 0.0))
    path = corridor_path(scene)
    rows_c = sorted({round(float(np.dot([t.x, t.y], v)), 6) for t in scene.trees})
    assert len(path) == 2 * 3  # three corridors, two ends each
    lanes = []
    for x, y in path:
        c = float(np.dot([x, y], v))
        off = min(abs(c - rc) for rc in rows_c)
        assert off == pytest.approx(4.0, abs=0.01)
        lanes.append(round(c, 2))
    # Each corridor's two ends follow each other; directions alternate (boustrophedon).
    assert lanes[0] == lanes[1] and lanes[2] == lanes[3] and lanes[4] == lanes[5]
    assert len({lanes[0], lanes[2], lanes[4]}) == 3
    s = [float(np.dot(p, u)) for p in path]
    assert (s[1] - s[0]) * (s[3] - s[2]) < 0 and (s[3] - s[2]) * (s[5] - s[4]) < 0
    # The first waypoint is the corridor end nearest the entry.
    ends = [path[0], path[1], path[-1], path[-2]]
    d = [math.hypot(x, y) for x, y in ends]
    assert d[0] == min(d)


def test_corridor_path_two_rows_and_single_row():
    scene, u, v = _grid_scene(2, 4, 8.0, 90.0, entry=(0.0, 0.0))
    path = corridor_path(scene)
    assert len(path) == 2
    assert {round(y, 3) for _, y in path} == {round(20 + 4.0, 3)}  # mid-line, 4 m off both rows
    scene, u, v = _grid_scene(1, 4, 8.0, 90.0, entry=(0.0, 0.0))
    path = corridor_path(scene)
    assert len(path) == 4
    assert {round(y, 3) for _, y in path} == {round(20 - 1.5, 3), round(20 + 1.5, 3)}


def test_pure_pursuit_heads_to_path():
    path = [(0.0, 0.0), (20.0, 0.0)]
    # Left of a path along +x, heading along it: turn right (clockwise, omega < 0).
    v, w, idx = pure_pursuit((5.0, 1.0, 0.0), path, lookahead_m=1.0, v_mps=0.5)
    assert w < 0 and abs(v) == pytest.approx(0.5) and idx == 1
    v, w, _ = pure_pursuit((5.0, -1.0, 0.0), path)
    assert w > 0
    v, w, _ = pure_pursuit((5.0, 0.0, 0.0), path)
    assert w == pytest.approx(0.0, abs=1e-9) and v == pytest.approx(0.5)
    # Facing away: turn on the spot.
    v, w, _ = pure_pursuit((5.0, 0.0, math.pi), path)
    assert v == 0.0 and abs(w) > 0
    # At the end: stop and report the path done.
    v, w, idx = pure_pursuit((20.0, 0.0, 0.0), path)
    assert (v, w, idx) == (0.0, 0.0, 2)


def test_pure_pursuit_follows_a_path_in_a_kinematic_sim():
    path = [(0.0, 0.0), (10.0, 0.0), (10.0, 4.0), (0.0, 4.0)]
    x, y, yaw, idx, dt = -1.0, 0.5, 0.0, 0, 0.1
    worst = 0.0
    for _ in range(2000):
        v, w, idx = pure_pursuit((x, y, yaw), path, index=idx)
        if idx >= len(path):
            break
        x += v * math.cos(yaw) * dt
        y += v * math.sin(yaw) * dt
        yaw += w * dt
        if 1.0 < x < 9.0 and y < 2.0:
            worst = max(worst, abs(y))
    assert idx == len(path)
    assert math.hypot(x - 0.0, y - 4.0) < 0.3
    assert worst < 0.2


def test_yaw_of_quaternion():
    half = math.radians(30) / 2
    assert yaw_of(0, 0, math.sin(half), math.cos(half)) == pytest.approx(math.radians(30))


@pytest.mark.gazebo
@needs_gz
def test_drive_demo_scene(tmp_path):
    from orchados_pipeline.lidar.synthetic import make_plot, write_plot_session
    from orchados_pipeline.sim.drive import drive_gazebo
    from orchados_pipeline.sim.export import ExportParams, export_scene
    from orchados_pipeline.sim.run_log import read_run

    plot = make_plot(
        [["productive", "young", "productive"], ["young", "productive", "young"]],
        np.random.default_rng(3),
        leafy=True,
    )
    session = write_plot_session(tmp_path / "session", plot)
    scene = export_scene(session, tmp_path / "scene", ExportParams())
    out = tmp_path / "run.json"
    run = drive_gazebo(tmp_path / "scene", out, timeout_s=300)
    again = read_run(out)
    assert again.run_id == run.run_id
    assert run.source == "gazebo" and run.robot_model == "probe_robot"
    assert run.scene_id == scene.scene_id
    assert len(run.samples.t_s) >= 100
    assert run.path_length_m() >= 10.0
    # The robot drove the corridor: it ended near the corridor's far end.
    path = corridor_path(scene)
    end = (run.samples.x[-1], run.samples.y[-1])
    assert math.hypot(end[0] - path[-1][0], end[1] - path[-1][1]) < 1.0
    assert not [e for e in run.events if e.type == "contact"]


def test_replay_commands_from_a_run():
    from orchados_pipeline.sim.drive import _replay_commands
    from orchados_pipeline.sim.run_log import RunSamples, SimRun

    t = [0.0, 1.0, 2.0, 3.0]
    run = SimRun(
        run_id="r",
        source="field",
        robot_model="maraba-i",
        samples=RunSamples(
            t_s=t,
            x=[0.0, 0.5, 1.0, 1.5],
            y=[0.0] * 4,
            yaw_rad=[0.0, 0.1, 0.2, 0.3],
            v_wheel_mps=[0.5] * 4,
        ),
    )
    cmds = _replay_commands(run)
    assert [c[0] for c in cmds] == t
    assert all(c[1] == pytest.approx(0.5) for c in cmds)
    assert all(c[2] == pytest.approx(0.1) for c in cmds[:-1])


def test_contact_label():
    from orchados_pipeline.sim.drive import contact_label

    robot = "probe_robot::chassis::chassis"
    assert contact_label(robot, "orchard_trees::tree_t-r1-p2::trunk") == "trunk:t-r1-p2"
    assert contact_label("orchard_trees::tree_t1::crown", robot) == "crown:t1"
    assert contact_label(robot, "obstacle_o3::link::box") == "obstacle:o3"
    assert contact_label(robot, "orchard_ground_dry::ground::ground") is None
    assert contact_label("a::b::c", "orchard_trees::tree_t1::crown") is None
