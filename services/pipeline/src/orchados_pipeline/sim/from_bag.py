"""A buyer robot's run from the orchados_sim harness bag: ``orchados.sim_run/1``.

``ros2 launch orchados_sim scene.launch.py`` (``services/sim-ros/orchados_sim``)
records an MCAP bag. The harness in it writes three ``std_msgs/String`` JSON
topics that hold everything the run file needs (docs/arayuzler.md "Simülasyon:
kendi robotun"):

- ``/orchados/harness/meta`` (latched; again at the end with ``end``): scene,
  scenario, robot name, conditions;
- ``/orchados/harness/sample``: one per 10 Hz step of simulation time: true pose
  from Gazebo (``x``, ``y``, ``z``, ``yaw``), the robot's last velocity command
  (``cmd_v``, ``cmd_w``), optional ``wheel_mps`` and ``power_w`` from the robot's
  contract topics, and with a scenario ``est_x``, ``est_y``, ``gnss_quality``,
  ``link``;
- ``/orchados/harness/event``: run events (``contact``, ``link_lost`` /
  ``link_restored``, ``gnss_degraded`` / ``gnss_restored`` and the robot's
  ``stop`` / ``estop`` / ``jam``), ``t_s`` in run seconds.

The columns are those ``sim drive`` writes, computed the same way: ``v_ground_mps``
from consecutive true positions, ``v_wheel_mps`` the wheel speed when the robot
published it at every step, else the commanded speed. The bag is read with the
``mcap`` reader, so this needs no ROS installation.
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import get_args

from mcap.reader import make_reader
from mcap_ros2.decoder import DecoderFactory

from ..hashing import hash_object
from .run_log import EventType, RunEvent, RunSamples, SimRun, write_run
from .scene import read_scene

TOPIC_META = "/orchados/harness/meta"
TOPIC_SAMPLE = "/orchados/harness/sample"
TOPIC_EVENT = "/orchados/harness/event"
CONTRACT = "orchados.sim_ros/1"
_EVENT_TYPES = set(get_args(EventType))


def bag_files(bag: Path) -> list[Path]:
    """The MCAP files of a bag: a .mcap file, or a rosbag2 folder's *.mcap in order."""
    bag = Path(bag)
    if bag.is_file():
        return [bag]
    files = sorted(bag.glob("*.mcap"))
    if not files:
        raise FileNotFoundError(f"{bag}: no .mcap file (record with -s mcap)")
    return files


def read_harness_topics(bag: Path) -> dict[str, list[dict]]:
    """topic -> JSON bodies in log-time order, for the three harness topics."""
    topics = (TOPIC_META, TOPIC_SAMPLE, TOPIC_EVENT)
    out: dict[str, list[tuple[int, dict]]] = {t: [] for t in topics}
    factory = DecoderFactory()
    for part in bag_files(bag):
        with open(part, "rb") as f:
            reader = make_reader(f, decoder_factories=[factory])
            for _schema, channel, message, msg in reader.iter_decoded_messages(topics=list(topics)):
                try:
                    body = json.loads(msg.data)
                except (AttributeError, ValueError):
                    continue
                if isinstance(body, dict):
                    out[channel.topic].append((message.log_time, body))
    return {t: [b for _, b in sorted(v, key=lambda p: p[0])] for t, v in out.items()}


def _column(samples: list[dict], key: str) -> list | None:
    if samples and all(key in s and s[key] is not None for s in samples):
        return [s[key] for s in samples]
    return None


def run_from_bag(
    bag: Path,
    scene_dir: Path,
    out: Path,
    scenario=None,
    robot_model: str | None = None,
) -> SimRun:
    """Make the run file of a harness bag and write it to ``out``.

    ``scene_dir``: the scene the run was made in (its ``scene_id`` must match the
    bag's); ``scenario``: a ``Scenario`` whose id must match the bag's, or None to
    take the bag's (or none)."""
    scene = read_scene(Path(scene_dir))
    data = read_harness_topics(Path(bag))
    metas = data[TOPIC_META]
    meta: dict = {}
    for m in metas:
        meta.update(m)
    if meta.get("contract") not in (None, CONTRACT):
        raise ValueError(f"bag was written for {meta.get('contract')}, this reads {CONTRACT}")
    if meta.get("scene_id") not in (None, scene.scene_id):
        raise ValueError(f"bag was recorded in scene {meta['scene_id']}, not {scene.scene_id}")
    scenario_id = meta.get("scenario_id")
    if scenario is not None:
        if scenario.scene_id != scene.scene_id:
            raise ValueError(
                f"scenario {scenario.scenario_id} is for scene {scenario.scene_id}, "
                f"not {scene.scene_id}"
            )
        if scenario_id is not None and scenario_id != scenario.scenario_id:
            raise ValueError(
                f"bag was recorded for scenario {scenario_id}, not {scenario.scenario_id}"
            )
        scenario_id = scenario.scenario_id

    samples: list[dict] = []
    for s in sorted(data[TOPIC_SAMPLE], key=lambda s: float(s["t_s"])):
        if not all(math.isfinite(float(s.get(k, math.nan))) for k in ("t_s", "x", "y")):
            continue
        if samples and float(s["t_s"]) <= float(samples[-1]["t_s"]):
            continue
        samples.append(s)
    if not samples:
        raise ValueError(f"{bag}: no harness samples (did the robot spawn and the run start?)")

    t = [round(float(s["t_s"]), 4) for s in samples]
    x = [float(s["x"]) for s in samples]
    y = [float(s["y"]) for s in samples]
    vg = [0.0]
    for i in range(1, len(t)):
        dt = t[i] - t[i - 1]
        vg.append(round(math.hypot(x[i] - x[i - 1], y[i] - y[i - 1]) / dt, 5) if dt > 0 else 0.0)
    wheel = _column(samples, "wheel_mps")
    notes = [
        f"transport: ros2 bag ({meta.get('cmd_vel_type') or 'cmd_vel'} on "
        f"{meta.get('cmd_vel_topic')}), harness orchados_sim {meta.get('harness_version')}",
        f"completed: {meta.get('end') == 'task_complete'} (end: {meta.get('end', 'unknown')})",
    ]
    if wheel is None:
        wheel = _column(samples, "cmd_v")
        notes.append("v_wheel_mps: commanded speed (no wheel speed at every step)")
    else:
        notes.append("v_wheel_mps: the robot's /orchados/robot/wheel_speed_mps")
    if meta.get("robot_file"):
        notes.append(f"robot: {meta.get('robot_kind')} {Path(meta['robot_file']).name}")
    gnss = meta.get("gnss")
    if scenario_id is not None and gnss:
        notes.append(
            f"scenario {scenario_id}: gnss {gnss.get('mode')}, link drops {meta.get('link_drops')}"
        )
        notes.append(
            f"conditions: {gnss.get('version')} seed {gnss.get('seed')}; "
            "policies: the robot's own stack"
        )
    if meta.get("end") in ("time_limit_s", "max_run_s"):
        notes.append(f"stopped at {meta['end']} {meta.get('time_cap_s')} s")

    events = []
    for e in data[TOPIC_EVENT]:
        if e.get("type") in _EVENT_TYPES and e.get("t_s") is not None:
            events.append(RunEvent(t_s=float(e["t_s"]), type=e["type"], data=e.get("data") or {}))
    events.sort(key=lambda e: e.t_s)

    est_x, est_y = _column(samples, "est_x"), _column(samples, "est_y")
    quality = _column(samples, "gnss_quality")
    if est_x is None or est_y is None or quality is None:
        est_x = est_y = quality = None
    run = SimRun(
        run_id=hash_object(
            {
                "scene": scene.scene_id,
                "scenario": scenario_id,
                "t0": meta.get("t0_sim_s"),
                "bag": meta.get("bag"),
                "first": samples[0],
                "last": samples[-1],
                "n": len(samples),
            }
        )[:16],
        source="gazebo",
        robot_model=robot_model or meta.get("robot_name") or "robot",
        scene_id=scene.scene_id,
        scenario_id=scenario_id,
        samples=RunSamples(
            t_s=t,
            x=[round(v, 5) for v in x],
            y=[round(v, 5) for v in y],
            z=_column(samples, "z"),
            yaw_rad=_column(samples, "yaw"),
            v_ground_mps=vg,
            v_wheel_mps=wheel,
            power_w=_column(samples, "power_w"),
            est_x=est_x,
            est_y=est_y,
            gnss_quality=quality,
        ),
        events=events,
        notes=notes,
    )
    write_run(run, Path(out))
    return run
