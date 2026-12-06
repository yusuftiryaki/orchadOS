"""Example buyer controller: drives the scenario's task on the contract topics only.

It stands in for a buyer's nav stack to show the contract end to end. Inputs:

- ``/orchados/info`` (latched JSON): spawn pose (initial heading);
- ``/orchados/gnss/pose``: the degraded GNSS position in the ``orchard`` frame;
- ``/orchados/gnss/quality``, ``/orchados/link``: conditions;
- the robot's own wheel odometry (``odom_topic``), for heading changes only;
- ``scene.json`` and the scenario file, for planning (``example_plan``).

It never subscribes to ground truth. Behaviour: hold still while the link is down or
GNSS is not ``fixed`` (publishing a ``stop`` robot event when a hold starts), else
pure pursuit along the planned path; at the end report ``task_complete``. It also
publishes its wheel speed on ``/orchados/robot/wheel_speed_mps`` (optional contract
topic).
"""

from __future__ import annotations

import json
import math
import sys

import rclpy
from geometry_msgs.msg import PoseWithCovarianceStamped, Twist
from nav_msgs.msg import Odometry
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from rclpy.qos import DurabilityPolicy, QoSProfile, ReliabilityPolicy
from std_msgs.msg import Bool, Float64, String

from . import contract as c
from .example_plan import plan, pure_pursuit
from .scene_io import read_scenario, read_scene

LATCHED = QoSProfile(
    depth=1, durability=DurabilityPolicy.TRANSIENT_LOCAL, reliability=ReliabilityPolicy.RELIABLE
)


def _yaw(q) -> float:
    return math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z))


class ExampleController(Node):
    def __init__(self) -> None:
        super().__init__("example_controller")
        p = self.declare_parameter
        self.scene = read_scene(p("scene", "").value)
        scen = p("scenario", "").value
        self.scenario = read_scenario(scen, self.scene) if scen else None
        self.speed = float(p("speed", 0.4).value)
        cmd_topic = p("cmd_vel_topic", "/scout/cmd_vel").value
        odom_topic = p("odom_topic", "/scout/odom").value
        self.pub_cmd = self.create_publisher(Twist, cmd_topic, 10)
        self.pub_ev = self.create_publisher(String, c.TOPIC_ROBOT_EVENTS, 10)
        self.pub_wheel = self.create_publisher(Float64, c.TOPIC_WHEEL_SPEED, 10)
        self.create_subscription(String, c.TOPIC_INFO, self.on_info, LATCHED)
        self.create_subscription(PoseWithCovarianceStamped, c.TOPIC_LOCAL, self.on_gnss, 10)
        self.create_subscription(String, c.TOPIC_QUALITY, self.on_quality, 10)
        self.create_subscription(Bool, c.TOPIC_LINK, self.on_link, 10)
        self.create_subscription(Odometry, odom_topic, self.on_odom, 20)
        self.spawn_yaw: float | None = None
        self.odom_yaw0: float | None = None
        self.odom_yaw = 0.0
        self.est: tuple[float, float] | None = None
        self.quality = "fixed"
        self.link = True
        self.path: list | None = None
        self.idx = 0
        self.holding: str | None = None
        self.done_since: float | None = None
        self.reported = False
        self.create_timer(0.1, self.step)

    def on_info(self, msg: String) -> None:
        body = json.loads(msg.data)
        self.spawn_yaw = float((body.get("spawn") or {}).get("yaw", 0.0))

    def on_gnss(self, msg: PoseWithCovarianceStamped) -> None:
        self.est = (msg.pose.pose.position.x, msg.pose.pose.position.y)

    def on_quality(self, msg: String) -> None:
        self.quality = msg.data

    def on_link(self, msg: Bool) -> None:
        self.link = bool(msg.data)

    def on_odom(self, msg: Odometry) -> None:
        y = _yaw(msg.pose.pose.orientation)
        if self.odom_yaw0 is None:
            self.odom_yaw0 = y
        self.odom_yaw = y
        self.pub_wheel.publish(Float64(data=float(msg.twist.twist.linear.x)))

    def heading(self) -> float | None:
        if self.spawn_yaw is None or self.odom_yaw0 is None:
            return None
        return self.spawn_yaw + (self.odom_yaw - self.odom_yaw0)

    def event(self, body: dict) -> None:
        self.pub_ev.publish(String(data=c.dumps(body)))

    def send(self, v: float, w: float) -> None:
        m = Twist()
        m.linear.x, m.angular.z = float(v), float(w)
        self.pub_cmd.publish(m)

    def step(self) -> None:
        yaw = self.heading()
        if self.est is None or yaw is None or self.reported:
            self.send(0.0, 0.0)
            return
        if self.path is None:
            self.path = [self.est, *plan(self.scene, self.scenario, self.est)]
            self.get_logger().info(f"planned {len(self.path)} waypoints")
        reason = None
        if not self.link:
            reason = "link_lost"
        elif self.quality != "fixed":
            reason = f"gnss_{self.quality}"
        if reason is not None and reason != self.holding:
            self.event({"type": "stop", "data": {"reason": reason}})
        self.holding = reason
        if reason is not None:
            self.send(0.0, 0.0)
            return
        v, w, nxt = pure_pursuit(
            (self.est[0], self.est[1], yaw), self.path, self.idx, v_mps=self.speed
        )
        self.idx = nxt
        self.send(v, w)
        if self.idx >= len(self.path):
            now = self.get_clock().now().nanoseconds * 1e-9
            if self.done_since is None:
                self.done_since = now
                self.get_logger().info("path done")
            elif now - self.done_since > 1.0:
                self.event({"type": c.TASK_COMPLETE})
                self.reported = True


def main(argv=None) -> int:
    rclpy.init(args=argv if argv is not None else sys.argv)
    node = ExampleController()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, SystemExit, ExternalShutdownException):
        pass
    finally:
        node.destroy_node()
        if rclpy.ok():
            rclpy.shutdown()
    return 0


if __name__ == "__main__":
    sys.exit(main())
