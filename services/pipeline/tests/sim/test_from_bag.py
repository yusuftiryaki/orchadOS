"""`sim run-from-bag`: a synthetic orchados_sim harness bag -> orchados.sim_run/1.

The bag is written here with the mcap writer, exactly as the harness's topics look
in a ``ros2 bag record -s mcap`` bag (std_msgs/String JSON); no ROS is needed.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
import pytest
from mcap_ros2.writer import Writer

from orchados_pipeline.cli import main
from orchados_pipeline.scenario.models import Scenario, Task, Variation, write_scenario
from orchados_pipeline.scenario.score import score
from orchados_pipeline.sim.from_bag import (
    TOPIC_EVENT,
    TOPIC_META,
    TOPIC_SAMPLE,
    read_harness_topics,
    run_from_bag,
)
from orchados_pipeline.sim.run_log import read_run
from orchados_pipeline.sim.scene import write_scene

from .conftest import make_tiny_scene

STRING = "std_msgs/msg/String"


def write_bag(folder: Path, messages: list[tuple[int, str, dict]], split: bool = False) -> Path:
    """A rosbag2-style folder with one (or two) MCAP files of String JSON messages."""
    folder.mkdir(parents=True)
    parts = (
        [messages]
        if not split
        else [messages[: len(messages) // 2], messages[len(messages) // 2 :]]
    )
    for k, part in enumerate(parts):
        with open(folder / f"{folder.name}_{k}.mcap", "wb") as f:
            w = Writer(f)
            schema = w.register_msgdef(STRING, "string data\n")
            for i, (log_ns, topic, body) in enumerate(part):
                w.write_message(
                    topic,
                    schema,
                    {"data": json.dumps(body)},
                    log_time=log_ns,
                    publish_time=log_ns,
                    sequence=i,
                )
            w.finish()
    (folder / "metadata.yaml").write_text("rosbag2_bagfile_information: {}\n", "utf-8")
    return folder


def scene_folder(tmp_path: Path):
    scene, _, _ = make_tiny_scene()
    d = tmp_path / "scene"
    d.mkdir()
    write_scene(scene, d / "scene.json")
    return scene, d


def make_scenario(scene) -> Scenario:
    return Scenario.build(
        name="tiny-link-rtk-go_to_tree",
        scene_id=scene.scene_id,
        scene_kind="scan",
        season=scene.season,
        variation=Variation(
            surface_state="dry",
            local_time="09:00",
            date="2026-06-21",
            gnss="rtk_lost",
            gnss_window_s=(5.0, 7.0),
            link_drops=[(2.0, 4.0)],
        ),
        task=Task(kind="go_to_tree", target_tree="t1", time_limit_s=20.0),
    )


def harness_messages(scene, scenario: Scenario | None, *, wheel=True, robot="scout"):
    """A 10 s run: from the entry (1, 4) east at 0.3 m/s towards t1 (4, 4), holding
    while the link is down (2-4 s) and while RTK is lost (5-7 s)."""
    rng = np.random.default_rng(0)
    t0_ns = 1_000_000_000_000
    meta = {
        "contract": "orchados.sim_ros/1",
        "scene_id": scene.scene_id,
        "scenario_id": scenario.scenario_id if scenario else None,
        "robot_name": robot,
        "robot_file": "/robots/scout.urdf.xacro",
        "robot_kind": "xacro",
        "harness_version": "0.1.0",
        "cmd_vel_topic": "/scout/cmd_vel",
        "cmd_vel_type": "Twist",
        "t0_sim_s": 5.0,
        "time_cap_s": 20.0,
        "link_drops": [[2.0, 4.0]],
        "gnss": {"version": "gnss-sim-v1", "mode": "rtk_lost", "window_s": [5, 7], "seed": 1},
        "bag": "/runs/b1",
    }
    msgs: list[tuple[int, str, dict]] = [(t0_ns, TOPIC_META, meta)]
    x = 1.0
    for k in range(101):
        t = round(k * 0.1, 4)
        held = 2.0 <= t < 4.0 or 5.0 <= t < 7.0
        v = 0.0 if held else 0.3
        quality = "float" if 5.0 <= t < 7.0 else "fixed"
        s = {"t_s": t, "t_sim": 5.0 + t, "x": round(x, 5), "y": 4.0, "z": 0.05, "yaw": 0.0}
        s.update(cmd_v=v, cmd_w=0.0)
        if wheel or k > 10:
            s["wheel_mps"] = v * 0.98
        if scenario is not None:
            sigma = 0.3 if quality == "float" else 0.02
            ex, ey = x + rng.normal(0, sigma), 4.0 + rng.normal(0, sigma)
            s.update(est_x=ex, est_y=ey, gnss_quality=quality, link=not (2.0 <= t < 4.0))
        msgs.append((t0_ns + int(t * 1e9) + 1, TOPIC_SAMPLE, s))
        x += v * 0.1
    events = [
        {"t_s": 2.0, "type": "link_lost", "data": {}},
        {"t_s": 2.0, "type": "stop", "data": {"reason": "link_lost"}},
        {"t_s": 4.0, "type": "link_restored", "data": {}},
        {"t_s": 5.0, "type": "gnss_degraded", "data": {"quality": "float"}},
        {"t_s": 7.0, "type": "gnss_restored", "data": {}},
        {"t_s": 8.2, "type": "contact", "data": {"with": "crown:t1"}},
        {"t_s": 8.3, "type": "not_a_run_event", "data": {}},
    ]
    for e in events:
        msgs.append((t0_ns + int(e["t_s"] * 1e9) + 2, TOPIC_EVENT, e))
    # An out-of-order duplicate sample (dropped) and the end meta.
    msgs.append((t0_ns + int(11e9), TOPIC_SAMPLE, {"t_s": 3.0, "x": 9.0, "y": 9.0}))
    msgs.append((t0_ns + int(11e9) + 5, TOPIC_META, {**meta, "end": "task_complete"}))
    return msgs


def test_run_from_bag_columns_events_and_score(tmp_path):
    scene, d = scene_folder(tmp_path)
    sc = make_scenario(scene)
    bag = write_bag(tmp_path / "bag", harness_messages(scene, sc), split=True)
    run = run_from_bag(bag, d, tmp_path / "run.json", scenario=sc)
    again = read_run(tmp_path / "run.json")
    assert again == run
    s = run.samples
    assert len(s.t_s) == 101 and s.t_s[0] == 0.0 and s.t_s[-1] == 10.0
    assert run.source == "gazebo" and run.robot_model == "scout"
    assert run.scene_id == scene.scene_id and run.scenario_id == sc.scenario_id
    # v_ground from the true positions, like `sim drive`
    assert s.v_ground_mps[0] == 0.0
    assert s.v_ground_mps[1] == pytest.approx(0.3, abs=1e-3)
    assert s.v_ground_mps[30] == pytest.approx(0.0, abs=1e-6)
    assert s.v_wheel_mps[1] == pytest.approx(0.294)  # the robot's wheel speed
    assert s.gnss_quality[60] == "float" and s.gnss_quality[0] == "fixed"
    assert s.est_x is not None and s.z is not None and s.yaw_rad is not None
    assert s.power_w is None
    assert [e.type for e in run.events] == [
        "link_lost",
        "stop",
        "link_restored",
        "gnss_degraded",
        "gnss_restored",
        "contact",
    ]
    assert any("completed: True" in n for n in run.notes)

    rep = score(sc, scene, run)
    assert rep.metrics.link_behaviour == ["stopped"]
    assert rep.metrics.gnss_behaviour == ["stopped"]
    assert rep.metrics.trees_visited == ["t1"]
    assert rep.metrics.contacts["crown"] == 1 and rep.metrics.contacts["trunk"] == 0
    assert rep.metrics.position_error_p50_m is not None
    assert rep.passed, rep.failures


def test_commanded_speed_without_wheel_speed_at_every_step(tmp_path):
    scene, d = scene_folder(tmp_path)
    bag = write_bag(tmp_path / "bag", harness_messages(scene, None, wheel=False))
    run = run_from_bag(bag, d, tmp_path / "run.json", robot_model="my-robot")
    assert run.robot_model == "my-robot"
    assert run.scenario_id is None
    assert run.samples.v_wheel_mps[1] == pytest.approx(0.3)  # cmd_v
    assert run.samples.est_x is None and run.samples.gnss_quality is None
    assert any("commanded speed" in n for n in run.notes)


def test_single_mcap_file_and_cli(tmp_path, capsys):
    scene, d = scene_folder(tmp_path)
    sc = make_scenario(scene)
    sc_file = write_scenario(sc, tmp_path / "scenarios" / f"{sc.scenario_id}.json")
    bag = write_bag(tmp_path / "bag", harness_messages(scene, sc))
    (mcap,) = bag.glob("*.mcap")
    out = tmp_path / "run.json"
    args = ["sim", "run-from-bag", str(mcap), "--scene", str(d), "--scenario", str(sc_file)]
    assert main([*args, "--out", str(out)]) == 0
    text = capsys.readouterr().out
    assert "101 samples" in text and "link_lost 1" in text
    assert read_run(out).scenario_id == sc.scenario_id
    # and `scenario score` grades it unchanged
    code = main(["scenario", "score", str(sc_file), str(out), "--scene", str(d)])
    assert code == 0


def test_mismatches_are_refused(tmp_path):
    scene, d = scene_folder(tmp_path)
    sc = make_scenario(scene)
    bag = write_bag(tmp_path / "bag", harness_messages(scene, sc))
    other = Scenario.build(
        **{**sc.model_dump(by_alias=True, exclude={"scenario_id"}), "name": "other"}
    )
    with pytest.raises(ValueError, match="recorded for scenario"):
        run_from_bag(bag, d, tmp_path / "r.json", scenario=other)
    wrong = scene.model_copy(update={"scene_id": "ffffffffffffffff"})
    d2 = tmp_path / "scene2"
    d2.mkdir()
    write_scene(wrong, d2 / "scene.json")
    with pytest.raises(ValueError, match="recorded in scene"):
        run_from_bag(bag, d2, tmp_path / "r.json")
    empty = write_bag(tmp_path / "empty", [(1, TOPIC_META, {"scene_id": scene.scene_id})])
    with pytest.raises(ValueError, match="no harness samples"):
        run_from_bag(empty, d, tmp_path / "r.json")
    with pytest.raises(FileNotFoundError):
        run_from_bag(tmp_path / "scene", d, tmp_path / "r.json")


def test_read_harness_topics_skips_non_json(tmp_path):
    bag = write_bag(
        tmp_path / "bag",
        [(1, TOPIC_SAMPLE, {"t_s": 0.0, "x": 0.0, "y": 0.0}), (2, TOPIC_EVENT, {"t_s": 1})],
    )
    data = read_harness_topics(bag)
    assert len(data[TOPIC_SAMPLE]) == 1 and len(data[TOPIC_EVENT]) == 1
    assert data[TOPIC_META] == []
    assert math.isfinite(data[TOPIC_SAMPLE][0]["t_s"])
