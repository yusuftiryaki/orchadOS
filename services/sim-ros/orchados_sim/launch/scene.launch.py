"""Put your own robot in an orchadOS scene or scenario and record a scorable run.

    ros2 launch orchados_sim scene.launch.py scene:=<scene dir> robot:=<urdf|xacro|sdf> \
        [scenario:=<out>/scenarios/<id>.json] [robot_name:=robot] [cmd_vel_topic:=/cmd_vel] \
        [bridge:=<ros_gz_bridge yaml>] [headless:=true] [bag:=<dir>] [out:=run.json] ...

What it does (README.md, docs/arayuzler.md "Simülasyon: kendi robotun"):

1. writes the run world (scene or scenario world without probe_robot, contact
   sensors on trees and obstacles) next to the bag, sets GZ_SIM_RESOURCE_PATH and
   starts ``gz sim`` on it;
2. spawns the robot at ``labels.entry`` (z from the ground mesh, yaw along the rows
   into the parcel), starts robot_state_publisher for URDF/xacro, bridges /clock,
   the contact topic and the buyer's own bridge config;
3. starts the harness (ground truth, conditions, run record) and ``ros2 bag record``
   (MCAP);
4. when the harness ends the run (task time limit, ``max_run_s``, or the robot's
   ``task_complete``), stops the recorder and, with ``out:=``, converts the bag
   with ``orchados-pipeline sim run-from-bag`` (command from ``$ORCHADOS_PIPELINE``,
   default ``orchados-pipeline``), then shuts everything down.
"""

from __future__ import annotations

import json
import os
import shlex
import shutil
import signal
import subprocess
import time
from pathlib import Path

from launch import LaunchDescription
from launch.actions import (
    DeclareLaunchArgument,
    EmitEvent,
    ExecuteProcess,
    LogInfo,
    OpaqueFunction,
    RegisterEventHandler,
)
from launch.event_handlers import OnProcessExit
from launch.events import Shutdown
from launch.events.matchers import matches_action
from launch.events.process import SignalProcess
from launch.substitutions import LaunchConfiguration
from launch_ros.actions import Node
from orchados_sim import contract as c
from orchados_sim import scene_io

ARGS = {
    "scene": ("", "scene folder (scene.json, gazebo/)"),
    "scenario": ("", "scenario file <out>/scenarios/<id>.json (its world and conditions)"),
    "world": ("", "world SDF (default: the scenario's world, else <scene>/gazebo/world.sdf)"),
    "robot": ("", "robot description: .urdf, .xacro / .urdf.xacro, .sdf or a model folder"),
    "robot_args": ("", "xacro arguments, e.g. 'use_lidar:=true prefix:=a/'"),
    "robot_name": ("robot", "Gazebo model name of the robot"),
    "cmd_vel_topic": ("/cmd_vel", "ROS topic of the robot's velocity commands (recorded)"),
    "bridge": ("", "ros_gz_bridge YAML for the robot's own Gazebo topics"),
    "robot_state_publisher": ("true", "start robot_state_publisher for URDF/xacro"),
    "headless": ("true", "server only (gz sim -s --headless-rendering)"),
    "systems": ("imu", "world systems to add: imu, sensors (rendering), comma separated"),
    "rtf": ("", "real time factor of the run world (0 = as fast as possible)"),
    "max_run_s": ("0", "stop earlier than the task's time_limit_s (run seconds); 0 = no"),
    "bag": ("", "bag folder to write (default ./orchados_run_<id>_<time>)"),
    "out": ("", "run JSON to write after the run (needs orchados-pipeline)"),
    "record_topics": ("", "more topics to record, comma separated"),
    "spawn_z_offset": ("0.05", "metres above the ground mesh at the entry"),
    "pose_timeout_s": ("180", "give up when no ground-truth pose arrives (wall seconds)"),
}


def _bool(v: str) -> bool:
    return v.strip().lower() in ("1", "true", "yes", "on")


def _robot_xml(robot: str, kind: str, xacro_args: str) -> str | None:
    if kind == "xacro":
        exe = shutil.which("xacro")
        if exe is None:
            raise RuntimeError("xacro not found (apt install ros-jazzy-xacro)")
        return subprocess.run(
            [exe, robot, *shlex.split(xacro_args)], check=True, capture_output=True, text=True
        ).stdout
    if kind == "urdf":
        return Path(robot).read_text("utf-8")
    return None


def _ament_shares() -> list[str]:
    """<prefix>/share of every ROS package prefix: package:// mesh URIs of a URDF
    become model:// when Gazebo loads it, and resolve through these."""
    out = []
    for prefix in os.environ.get("AMENT_PREFIX_PATH", "").split(os.pathsep):
        share = Path(prefix) / "share"
        if prefix and share.is_dir():
            out.append(str(share))
    return out


def _converter(bag: Path, scene: Path, scenario: str, out: str) -> list[str] | None:
    base = shlex.split(os.environ.get("ORCHADOS_PIPELINE", "orchados-pipeline"))
    if not base or shutil.which(base[0]) is None:
        return None
    cmd = [*base, "sim", "run-from-bag", str(bag), "--scene", str(scene), "--out", out]
    if scenario:
        cmd += ["--scenario", scenario]
    return cmd


def _setup(context, *_a, **_k):
    get = lambda k: LaunchConfiguration(k).perform(context)  # noqa: E731
    scene_arg, robot = get("scene"), get("robot")
    if not scene_arg or not robot:
        raise RuntimeError("scene:=<scene dir> and robot:=<urdf|xacro|sdf> are required")
    scene_dir = Path(scene_arg).expanduser().resolve()
    scene = scene_io.read_scene(scene_dir)
    scenario_file = get("scenario")
    scenario = None
    if scenario_file:
        scenario_file = str(Path(scenario_file).expanduser().resolve())
        scenario = scene_io.read_scenario(Path(scenario_file), scene)
    world_arg = get("world")
    if world_arg:
        world = Path(world_arg).expanduser().resolve()
    elif scenario is not None:
        world = scene_io.scenario_world(Path(scenario_file), scenario["scenario_id"])
        if not world.is_file():
            raise RuntimeError(f"{world} not found (written by `scenario generate`); give world:=")
    else:
        world = scene_dir / scene_io.GAZEBO_DIR / scene_io.WORLD_FILE
    robot_path = str(Path(robot).expanduser().resolve())
    kind = scene_io.robot_kind(robot_path)
    if kind == "sdf" and Path(robot_path).is_dir():
        robot_path = str(Path(robot_path) / "model.sdf")
    robot_name = get("robot_name")

    stamp = time.strftime("%Y%m%d-%H%M%S")
    tag = scenario["scenario_id"] if scenario else scene["scene_id"]
    bag = Path(get("bag") or f"orchados_run_{tag}_{stamp}").expanduser().resolve()
    if bag.exists():
        raise RuntimeError(f"{bag} exists; choose a new bag:=")
    run_dir = bag.with_name(bag.name + "-world")
    systems = tuple(s.strip() for s in get("systems").split(",") if s.strip())
    rtf = float(get("rtf")) if get("rtf") else None
    rw = scene_io.prepare_run_world(scene_dir, world, run_dir, systems, rtf)
    state = scene_io.ground_state(scene, rw.world)
    spawn = scene_io.spawn_pose(scene_dir, scene, state, float(get("spawn_z_offset")))

    old = os.environ.get("GZ_SIM_RESOURCE_PATH")
    res = [str(p) for p in rw.resource_path] + _ament_shares() + ([old] if old else [])
    env = {"GZ_SIM_RESOURCE_PATH": os.pathsep.join(res)}
    os.environ.update(env)  # for the harness's gz calls and the nodes below

    gz_cmd = ["gz", "sim", "-r"]
    if _bool(get("headless")):
        gz_cmd += ["-s", "--headless-rendering"]
    gz_cmd.append(str(rw.world))
    gz = ExecuteProcess(cmd=gz_cmd, additional_env=env, output="screen", name="gz_sim")

    actions = [
        LogInfo(
            msg=f"orchados_sim: world {rw.world} ({rw.contact_sensors} contact sensors), "
            f"robot {robot_name} ({kind}) at x {spawn.x:.2f} y {spawn.y:.2f} z {spawn.z:.2f} "
            f"yaw {spawn.yaw:.3f}, bag {bag}"
        ),
        gz,
        Node(
            package="ros_gz_bridge",
            executable="parameter_bridge",
            name="orchados_bridge",
            arguments=[
                "/clock@rosgraph_msgs/msg/Clock[gz.msgs.Clock",
                f"{c.CONTACT_GZ_TOPIC}@ros_gz_interfaces/msg/Contacts[gz.msgs.Contacts",
            ],
            remappings=[(c.CONTACT_GZ_TOPIC, c.TOPIC_CONTACTS)],
            output="log",
        ),
    ]
    if get("bridge"):
        actions.append(
            Node(
                package="ros_gz_bridge",
                executable="parameter_bridge",
                name="robot_bridge",
                parameters=[
                    {"config_file": str(Path(get("bridge")).expanduser().resolve())},
                    {"use_sim_time": True},
                ],
                output="log",
            )
        )
    xml = _robot_xml(robot_path, kind, get("robot_args"))
    spawn_args = [
        "-world",
        c.WORLD_NAME,
        "-name",
        robot_name,
        "-x",
        f"{spawn.x}",
        "-y",
        f"{spawn.y}",
        "-z",
        f"{spawn.z}",
        "-Y",
        f"{spawn.yaw}",
    ]
    if xml is not None:
        spawn_args += ["-string", xml]
        if _bool(get("robot_state_publisher")):
            actions.append(
                Node(
                    package="robot_state_publisher",
                    executable="robot_state_publisher",
                    parameters=[{"robot_description": xml, "use_sim_time": True}],
                    output="log",
                )
            )
    else:
        spawn_args += ["-file", robot_path]
    actions.append(
        Node(package="ros_gz_sim", executable="create", arguments=spawn_args, output="screen")
    )

    meta = {
        "robot_file": robot_path,
        "robot_kind": kind,
        "world": str(world),
        "run_world": str(rw.world),
        "bag": str(bag),
    }
    harness = Node(
        package="orchados_sim",
        executable="harness",
        name="orchados_harness",
        parameters=[
            {
                "scene": str(scene_dir),
                "scenario": scenario_file or "",
                "robot_name": robot_name,
                "cmd_vel_topic": get("cmd_vel_topic"),
                "max_run_s": float(get("max_run_s") or 0),
                "pose_timeout_s": float(get("pose_timeout_s")),
                "spawn": json.dumps(spawn.as_dict()),
                "meta": json.dumps(meta),
                "wait_for_recorder": True,
            }
        ],
        output="screen",
    )
    # /clock is not recorded (1 kHz; samples carry simulation time); add it with
    # record_topics:=/clock when wanted.
    topics = [
        c.TOPIC_INFO,
        c.TOPIC_META,
        c.TOPIC_SAMPLE,
        c.TOPIC_RUN_EVENT,
        c.TOPIC_EVENTS,
        c.TOPIC_LINK,
        c.TOPIC_FIX,
        c.TOPIC_LOCAL,
        c.TOPIC_QUALITY,
        c.TOPIC_TRUTH,
        c.TOPIC_ROBOT_EVENTS,
        c.TOPIC_WHEEL_SPEED,
        c.TOPIC_POWER,
        get("cmd_vel_topic"),
        *[t.strip() for t in get("record_topics").split(",") if t.strip()],
    ]
    recorder = ExecuteProcess(
        cmd=["ros2", "bag", "record", "-s", "mcap", "-o", str(bag), *dict.fromkeys(topics)],
        output="log",
        name="recorder",
        sigterm_timeout="20",
    )
    actions += [recorder, harness]

    out = get("out")
    convert = _converter(bag, scene_dir, scenario_file or "", out) if out else None
    after_bag: list = []
    if convert is not None:
        conv = ExecuteProcess(cmd=convert, output="screen", name="run_from_bag")
        after_bag = [
            conv,
            RegisterEventHandler(
                OnProcessExit(target_action=conv, on_exit=[EmitEvent(event=Shutdown())])
            ),
        ]
    else:
        hint = shlex.join(
            [
                "orchados-pipeline",
                "sim",
                "run-from-bag",
                str(bag),
                "--scene",
                str(scene_dir),
                *(["--scenario", scenario_file] if scenario_file else []),
                "--out",
                out or "run.json",
            ]
        )
        after_bag = [
            LogInfo(msg=f"orchados_sim: bag written; make the run file with:\n  {hint}"),
            EmitEvent(event=Shutdown()),
        ]
    actions += [
        RegisterEventHandler(
            OnProcessExit(
                target_action=harness,
                on_exit=[
                    LogInfo(msg="orchados_sim: run ended, stopping the recorder"),
                    EmitEvent(
                        event=SignalProcess(
                            signal_number=signal.SIGINT, process_matcher=matches_action(recorder)
                        )
                    ),
                ],
            )
        ),
        RegisterEventHandler(OnProcessExit(target_action=recorder, on_exit=after_bag)),
        RegisterEventHandler(
            OnProcessExit(
                target_action=gz,
                on_exit=[LogInfo(msg="orchados_sim: gz sim exited"), EmitEvent(event=Shutdown())],
            )
        ),
    ]
    return actions


def generate_launch_description() -> LaunchDescription:
    return LaunchDescription(
        [DeclareLaunchArgument(k, default_value=v, description=d) for k, (v, d) in ARGS.items()]
        + [OpaqueFunction(function=_setup)]
    )
