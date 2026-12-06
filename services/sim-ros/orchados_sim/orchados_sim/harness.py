"""The orchadOS harness node: ground truth, scenario conditions and the run record.

Started by ``scene.launch.py``. It

1. publishes ``/orchados/info`` (latched): scene, scenario, task, spawn pose, frame
   and the geodetic origin of the ``orchard`` frame;
2. adds Gazebo's PosePublisher system to the buyer's model once it exists
   (``/world/orchard/entity/system/add``) and bridges that pose topic to
   ``/orchados/truth/pose``: the simulator's world pose of the model, never the
   robot's odometry;
3. on every 10 Hz step of simulation time (from the pose stamps) applies the
   scenario's conditions with ``gnss-sim-v1`` and the link drops, publishes them for
   the robot's stack (``/orchados/gnss/fix``, ``/orchados/gnss/pose``,
   ``/orchados/gnss/quality``, ``/orchados/link``, ``/orchados/events``) and records
   the step on ``/orchados/harness/sample`` (true pose, estimate, quality, link,
   the robot's last velocity command and optional wheel speed and power);
4. turns contacts of the robot with trees and obstacles (``/orchados/truth/contacts``)
   and the robot's own events (``/orchados/robot/events``) into run events on
   ``/orchados/harness/event``;
5. ends the run at the scenario task's ``time_limit_s`` (or ``max_run_s``), when the
   robot reports ``task_complete``, or when no pose arrives; then exits, and the
   launch file stops the recorder.

The run file is made from the bag afterwards by
``orchados-pipeline sim run-from-bag``; this node does not import the pipeline.
"""

from __future__ import annotations

import json
import math
import os
import re
import shutil
import signal
import subprocess
import sys
import threading
import time

import rclpy
from geometry_msgs.msg import PoseStamped, PoseWithCovarianceStamped, Twist, TwistStamped
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from rclpy.qos import DurabilityPolicy, HistoryPolicy, QoSProfile, ReliabilityPolicy
from ros_gz_interfaces.msg import Contacts
from sensor_msgs.msg import NavSatFix, NavSatStatus
from std_msgs.msg import Bool, Float64, String

from . import __version__
from . import contract as c
from .gnss_sim import GnssModel, link_up, scenario_seed
from .scene_io import read_scenario, read_scene

LATCHED = QoSProfile(
    depth=1,
    history=HistoryPolicy.KEEP_LAST,
    durability=DurabilityPolicy.TRANSIENT_LOCAL,
    reliability=ReliabilityPolicy.RELIABLE,
)
RELIABLE = QoSProfile(depth=100, reliability=ReliabilityPolicy.RELIABLE)


def _stamp_s(stamp) -> float:
    return stamp.sec + stamp.nanosec * 1e-9


def _yaw(q) -> float:
    return math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z))


def gz_model_id(name: str, env: dict, timeout_s: float = 10.0) -> int | None:
    """Entity id of a model from `gz model -m <name>` ("Model: [429]")."""
    try:
        out = subprocess.run(
            ["gz", "model", "-m", name],
            env=env,
            capture_output=True,
            text=True,
            timeout=timeout_s,
        ).stdout
    except (OSError, subprocess.TimeoutExpired):
        return None
    m = re.search(r"Model: \[(\d+)\]", out)
    return int(m.group(1)) if m else None


POSE_PUBLISHER_XML = (
    "<publish_link_pose>false</publish_link_pose>"
    "<publish_collision_pose>false</publish_collision_pose>"
    "<publish_visual_pose>false</publish_visual_pose>"
    "<publish_sensor_pose>false</publish_sensor_pose>"
    "<publish_nested_model_pose>false</publish_nested_model_pose>"
    "<publish_model_pose>true</publish_model_pose>"
    "<use_pose_vector_msg>false</use_pose_vector_msg>"
    "<update_frequency>50</update_frequency>"
)


def add_pose_publisher(entity_id: int, world: str, env: dict) -> bool:
    req = (
        f"entity: {{id: {entity_id}}}, plugins: {{filename: "
        f'"gz-sim-pose-publisher-system", name: "gz::sim::systems::PosePublisher", '
        f'innerxml: "{POSE_PUBLISHER_XML}"}}'
    )
    try:
        r = subprocess.run(
            [
                "gz",
                "service",
                "-s",
                f"/world/{world}/entity/system/add",
                "--reqtype",
                "gz.msgs.EntityPlugin_V",
                "--reptype",
                "gz.msgs.Boolean",
                "--timeout",
                "5000",
                "--req",
                req,
            ],
            env=env,
            capture_output=True,
            text=True,
            timeout=20,
        )
    except (OSError, subprocess.TimeoutExpired):
        return False
    return "data: true" in r.stdout


def find_pose_topic(name: str, env: dict) -> str | None:
    """The PosePublisher topic of a model: ``/model/<name>/pose``, or
    ``/world/<world>/model/<name>/pose`` when the system was added at run time."""
    try:
        out = subprocess.run(
            ["gz", "topic", "-l"], env=env, capture_output=True, text=True, timeout=10
        ).stdout
    except (OSError, subprocess.TimeoutExpired):
        return None
    pat = re.compile(r"^(/world/[^/]+)?/model/" + re.escape(name) + r"/pose$")
    hits = [t.strip() for t in out.splitlines() if pat.match(t.strip())]
    return sorted(hits, key=len)[0] if hits else None


class Harness(Node):
    def __init__(self) -> None:
        super().__init__("orchados_harness")
        p = self.declare_parameter
        self.scene_dir = p("scene", "").value
        self.scenario_file = p("scenario", "").value
        self.robot_name = p("robot_name", "robot").value
        self.cmd_topic = p("cmd_vel_topic", "/cmd_vel").value
        self.max_run_s = float(p("max_run_s", 0.0).value)
        self.wait_recorder = bool(p("wait_for_recorder", True).value)
        self.pose_timeout_s = float(p("pose_timeout_s", 180.0).value)
        self.world_name = p("world_name", c.WORLD_NAME).value
        self.spawn = json.loads(p("spawn", "{}").value or "{}")
        self.extra_meta = json.loads(p("meta", "{}").value or "{}")
        if not self.scene_dir:
            raise SystemExit("orchados_harness: parameter 'scene' is required")
        self.scene = read_scene(self.scene_dir)
        self.scenario = (
            read_scenario(self.scenario_file, self.scene) if self.scenario_file else None
        )
        if self.scenario is not None:
            v = self.scenario["variation"]
            self.gnss = GnssModel.for_scenario(self.scenario, self.scene["trees"])
            self.drops = [tuple(d) for d in v.get("link_drops", [])]
            limit = float(self.scenario["task"]["time_limit_s"])
        else:
            self.gnss = None
            self.drops = []
            limit = math.inf
        self.time_cap = min(limit, self.max_run_s) if self.max_run_s > 0 else limit
        self.capped_by = (
            "max_run_s" if self.max_run_s > 0 and self.max_run_s < limit else "time_limit_s"
        )
        if not math.isfinite(self.time_cap):
            raise SystemExit("orchados_harness: without a scenario, give max_run_s > 0")
        self.origin = c.scene_origin(self.scene)
        self.edges = c.ConditionEdges()

        self.pub_info = self.create_publisher(String, c.TOPIC_INFO, LATCHED)
        self.pub_meta = self.create_publisher(String, c.TOPIC_META, LATCHED)
        self.pub_fix = self.create_publisher(NavSatFix, c.TOPIC_FIX, 10)
        self.pub_local = self.create_publisher(PoseWithCovarianceStamped, c.TOPIC_LOCAL, 10)
        self.pub_quality = self.create_publisher(String, c.TOPIC_QUALITY, 10)
        self.pub_link = self.create_publisher(Bool, c.TOPIC_LINK, 10)
        self.pub_events = self.create_publisher(String, c.TOPIC_EVENTS, RELIABLE)
        self.pub_sample = self.create_publisher(String, c.TOPIC_SAMPLE, RELIABLE)
        self.pub_run_event = self.create_publisher(String, c.TOPIC_RUN_EVENT, RELIABLE)

        self.create_subscription(PoseStamped, c.TOPIC_TRUTH, self.on_pose, 50)
        self.create_subscription(Contacts, c.TOPIC_CONTACTS, self.on_contacts, 50)
        self.create_subscription(String, c.TOPIC_ROBOT_EVENTS, self.on_robot_event, RELIABLE)
        self.create_subscription(Float64, c.TOPIC_WHEEL_SPEED, self.on_wheel, 10)
        self.create_subscription(Float64, c.TOPIC_POWER, self.on_power, 10)
        self.cmd_sub = None
        self.cmd_type = None
        self.cmd = (0.0, 0.0)
        self.wheel: float | None = None
        self.power: float | None = None

        self.t0: float | None = None
        self.t_now: float | None = None
        self.t_last_sample = -math.inf
        self.n_samples = 0
        self.last_contact: dict[str, float] = {}
        self.finished: str | None = None
        self.wall_start = time.monotonic()
        self.bridge: subprocess.Popen | None = None
        self.pose_topic: str | None = None

        self.publish_info()
        self.create_timer(1.0, self.housekeeping)
        threading.Thread(target=self.attach_pose, daemon=True).start()
        self.get_logger().info(
            f"harness {__version__}: robot {self.robot_name}, "
            + (
                f"scenario {self.scenario['scenario_id']} ({self.scenario.get('name')}), "
                if self.scenario
                else "no scenario, "
            )
            + f"run time cap {self.time_cap:g} s ({self.capped_by})"
        )

    # --- setup ------------------------------------------------------------------

    def info_body(self) -> dict:
        body = {
            "contract": c.CONTRACT_VERSION,
            "frame": c.FRAME,
            "scene_id": self.scene["scene_id"],
            "scenario_id": self.scenario["scenario_id"] if self.scenario else None,
            "scenario_name": self.scenario.get("name") if self.scenario else None,
            "robot_name": self.robot_name,
            "spawn": self.spawn,
            "origin": {"lat": self.origin[0], "lon": self.origin[1], "h": self.origin[2]},
            "time_cap_s": self.time_cap,
            "task": self.scenario["task"] if self.scenario else None,
            "entry": (self.scene.get("labels") or {}).get("entry"),
            "row_azimuth_deg": (self.scene.get("labels") or {}).get("row_azimuth_deg"),
        }
        return body

    def publish_info(self) -> None:
        self.pub_info.publish(String(data=c.dumps(self.info_body())))

    def attach_pose(self) -> None:
        """Add PosePublisher to the robot model and bridge its topic."""
        env = dict(os.environ)
        log = self.get_logger()
        entity = None
        while entity is None and rclpy.ok() and self.finished is None:
            entity = gz_model_id(self.robot_name, env)
            if entity is None:
                time.sleep(1.0)
        if entity is None:
            return
        topic = find_pose_topic(self.robot_name, env)
        if topic is None:
            ok = add_pose_publisher(entity, self.world_name, env)
            for _ in range(20):
                topic = find_pose_topic(self.robot_name, env)
                if topic:
                    break
                time.sleep(0.5)
            log.info(f"PosePublisher added to model {self.robot_name} [{entity}]: {ok}")
        if topic is None:
            log.error(f"no pose topic for model {self.robot_name}; is it spawned?")
            return
        self.pose_topic = topic
        exe = shutil.which("ros2")
        cmd = [
            exe or "ros2",
            "run",
            "ros_gz_bridge",
            "parameter_bridge",
            f"{topic}@geometry_msgs/msg/PoseStamped[gz.msgs.Pose",
            "--ros-args",
            "-r",
            f"{topic}:={c.TOPIC_TRUTH}",
            "-r",
            "__node:=orchados_truth_bridge",
        ]
        self.bridge = subprocess.Popen(cmd, env=env, start_new_session=True)
        log.info(f"ground truth: gz {topic} -> {c.TOPIC_TRUTH}")

    def housekeeping(self) -> None:
        if self.finished:
            return
        if self.cmd_sub is None:
            self.try_cmd_subscription()
        if self.t0 is None and time.monotonic() - self.wall_start > self.pose_timeout_s:
            self.get_logger().error(
                f"no ground-truth pose of {self.robot_name} within {self.pose_timeout_s:g} s"
            )
            self.finish("no_pose")

    def try_cmd_subscription(self, force: bool = False) -> None:
        types = dict(self.get_topic_names_and_types()).get(self.cmd_topic, [])
        if "geometry_msgs/msg/TwistStamped" in types:
            self.cmd_type = "TwistStamped"
            self.cmd_sub = self.create_subscription(
                TwistStamped, self.cmd_topic, self.on_cmd_stamped, 10
            )
        elif "geometry_msgs/msg/Twist" in types or force:
            self.cmd_type = "Twist"
            self.cmd_sub = self.create_subscription(Twist, self.cmd_topic, self.on_cmd, 10)
        if self.cmd_sub is not None:
            self.get_logger().info(f"velocity commands: {self.cmd_topic} ({self.cmd_type})")

    # --- inputs -----------------------------------------------------------------

    def on_cmd(self, msg: Twist) -> None:
        self.cmd = (msg.linear.x, msg.angular.z)

    def on_cmd_stamped(self, msg: TwistStamped) -> None:
        self.cmd = (msg.twist.linear.x, msg.twist.angular.z)

    def on_wheel(self, msg: Float64) -> None:
        self.wheel = float(msg.data)

    def on_power(self, msg: Float64) -> None:
        self.power = float(msg.data)

    def run_time(self) -> float | None:
        if self.t0 is None or self.t_now is None:
            return None
        return self.t_now - self.t0

    def on_robot_event(self, msg: String) -> None:
        ev = c.parse_robot_event(msg.data)
        t = self.run_time()
        if ev is None or t is None or self.finished:
            return
        if ev["type"] == c.TASK_COMPLETE:
            self.get_logger().info(f"robot reported task_complete at {t:.1f} s")
            self.finish("task_complete")
            return
        self.publish_run_event(c.event(round(t, 3), ev["type"], ev["data"]))

    def on_contacts(self, msg: Contacts) -> None:
        if self.t0 is None or self.finished:
            return
        tc = _stamp_s(msg.header.stamp)
        if tc <= 0 and self.t_now is not None:
            tc = self.t_now
        for ct in msg.contacts:
            label = c.contact_label(ct.collision1.name, ct.collision2.name, self.robot_name)
            if label is None:
                continue
            if tc - self.last_contact.get(label, -math.inf) > c.CONTACT_GAP_S:
                self.publish_run_event(c.event(round(tc - self.t0, 3), "contact", {"with": label}))
            self.last_contact[label] = tc

    def publish_run_event(self, ev: dict) -> None:
        self.pub_run_event.publish(String(data=c.dumps(ev)))

    def on_pose(self, msg: PoseStamped) -> None:
        if self.finished:
            return
        t_sim = _stamp_s(msg.header.stamp)
        self.t_now = t_sim
        if self.t0 is None:
            if self.wait_recorder and self.count_subscribers(c.TOPIC_SAMPLE) == 0:
                if time.monotonic() - self.wall_start < 60:
                    return
                self.get_logger().warning("no recorder on the sample topic; starting anyway")
            self.t0 = t_sim
            self.publish_meta()
            self.get_logger().info(f"run started at simulation time {t_sim:.3f} s")
        if t_sim - self.t_last_sample < c.SAMPLE_DT_S - 1e-6:
            return
        t_run = t_sim - self.t0
        if t_run > self.time_cap + 1e-9:
            self.finish(self.capped_by)
            return
        self.t_last_sample = t_sim
        pos, q = msg.pose.position, msg.pose.orientation
        x, y, z, yaw = pos.x, pos.y, pos.z, _yaw(q)
        sample = {
            "t_s": round(t_run, 4),
            "t_sim": round(t_sim, 4),
            "x": round(x, 5),
            "y": round(y, 5),
            "z": round(z, 5),
            "yaw": round(yaw, 5),
            "cmd_v": round(self.cmd[0], 5),
            "cmd_w": round(self.cmd[1], 5),
        }
        if self.wheel is not None:
            sample["wheel_mps"] = round(self.wheel, 5)
        if self.power is not None:
            sample["power_w"] = round(self.power, 3)
        link = link_up(t_run, self.drops)
        quality = "fixed"
        if self.gnss is not None:
            ex, ey, quality = self.gnss.step(t_run, x, y)
            sample.update(est_x=round(ex, 5), est_y=round(ey, 5), gnss_quality=quality)
            self.publish_gnss(msg.header.stamp, ex, ey, z, quality)
            sample["link"] = link
            self.pub_link.publish(Bool(data=link))
            for ev in self.edges.update(t_run, link, quality):
                text = c.dumps(ev)
                self.pub_events.publish(String(data=text))
                self.pub_run_event.publish(String(data=text))
        else:
            # Without a scenario: perfect GNSS from ground truth, link always up.
            self.publish_gnss(msg.header.stamp, x, y, z, "fixed")
            self.pub_link.publish(Bool(data=True))
        self.pub_sample.publish(String(data=c.dumps(sample)))
        self.n_samples += 1

    def publish_gnss(self, stamp, ex: float, ey: float, z: float, quality: str) -> None:
        sigma = self.gnss.sigma_m(quality) if self.gnss is not None else 0.02
        var = sigma * sigma
        lat, lon, h = c.local_to_geodetic(ex, ey, z, self.origin)
        fix = NavSatFix()
        fix.header.stamp = stamp
        fix.header.frame_id = "gnss"
        fix.status.status = c.NAVSAT_STATUS[quality]
        fix.status.service = NavSatStatus.SERVICE_GPS | NavSatStatus.SERVICE_GALILEO
        fix.latitude, fix.longitude, fix.altitude = lat, lon, h
        fix.position_covariance = [var, 0.0, 0.0, 0.0, var, 0.0, 0.0, 0.0, 4 * var]
        fix.position_covariance_type = NavSatFix.COVARIANCE_TYPE_DIAGONAL_KNOWN
        self.pub_fix.publish(fix)
        local = PoseWithCovarianceStamped()
        local.header.stamp = stamp
        local.header.frame_id = c.FRAME
        local.pose.pose.position.x = ex
        local.pose.pose.position.y = ey
        local.pose.pose.position.z = z
        local.pose.pose.orientation.w = 1.0
        cov = [0.0] * 36
        cov[0] = cov[7] = var
        cov[14] = 4 * var
        cov[21] = cov[28] = cov[35] = 1e6  # orientation unknown: GNSS gives position only
        local.pose.covariance = cov
        self.pub_local.publish(local)
        self.pub_quality.publish(String(data=quality))

    # --- end --------------------------------------------------------------------

    def publish_meta(self, end: str | None = None) -> None:
        body = {
            **self.info_body(),
            "harness_version": __version__,
            "scenario_file": self.scenario_file or None,
            "t0_sim_s": self.t0,
            "cmd_vel_topic": self.cmd_topic,
            "cmd_vel_type": self.cmd_type,
            "pose_topic": self.pose_topic,
            "link_drops": [list(d) for d in self.drops],
            "gnss": (
                {
                    "version": self.gnss.p.version,
                    "mode": self.gnss.mode,
                    "window_s": list(self.gnss.window) if self.gnss.window else None,
                    "seed": scenario_seed(self.scenario["scenario_id"]),
                }
                if self.gnss is not None
                else None
            ),
            **self.extra_meta,
        }
        if end is not None:
            body.update(
                end=end,
                samples=self.n_samples,
                run_time_s=self.run_time(),
                wall_s=round(time.monotonic() - self.wall_start, 1),
            )
        self.pub_meta.publish(String(data=c.dumps(body)))

    def finish(self, reason: str) -> None:
        if self.finished:
            return
        self.finished = reason
        self.get_logger().info(
            f"run ended ({reason}): {self.n_samples} samples, run time {self.run_time() or 0:.1f} s"
        )
        self.publish_meta(end=reason)
        # Let the recorder take the last messages, then leave; the launch file stops
        # the recorder and Gazebo when this process exits.
        self.create_timer(1.0, self._exit)

    def _exit(self) -> None:
        raise SystemExit(
            0 if self.finished in ("time_limit_s", "max_run_s", "task_complete") else 3
        )

    def close(self) -> None:
        if self.bridge is not None and self.bridge.poll() is None:
            try:
                os.killpg(self.bridge.pid, signal.SIGINT)
                self.bridge.wait(timeout=5)
            except (OSError, subprocess.TimeoutExpired):
                os.killpg(self.bridge.pid, signal.SIGKILL)


def main(argv=None) -> int:
    rclpy.init(args=argv if argv is not None else sys.argv)
    node = Harness()
    code = 0
    try:
        rclpy.spin(node)
    except SystemExit as e:
        code = int(e.code or 0)
    except (KeyboardInterrupt, ExternalShutdownException):
        node.finish("interrupted")
        code = 130
    finally:
        node.close()
        node.destroy_node()
        if rclpy.ok():
            rclpy.shutdown()
    return code


if __name__ == "__main__":
    sys.exit(main())
