"""ROS 2 message definitions of the robot's topics (docs/arayuzler.md "Robot kaydı").

Written into the MCAP schemas so any ROS 2 tool (and mcap-ros2-support) can decode
the synthetic bags exactly like the kit's real ones.
"""

from __future__ import annotations

from ..lidar import ros2msg

JOINT_STATE = "sensor_msgs/msg/JointState"
TWIST = "geometry_msgs/msg/Twist"
BATTERY_STATE = "sensor_msgs/msg/BatteryState"
IMU = ros2msg.IMU
STRING = "std_msgs/msg/String"

_SEP = "=" * 80 + "\n"
_HEADER = (
    _SEP
    + "MSG: std_msgs/Header\nbuiltin_interfaces/Time stamp\nstring frame_id\n"
    + _SEP
    + "MSG: builtin_interfaces/Time\nint32 sec\nuint32 nanosec\n"
)
_VECTOR3 = _SEP + "MSG: geometry_msgs/Vector3\nfloat64 x\nfloat64 y\nfloat64 z\n"

MSGDEFS = {
    JOINT_STATE: (
        "std_msgs/Header header\nstring[] name\nfloat64[] position\nfloat64[] velocity\n"
        "float64[] effort\n" + _HEADER
    ),
    TWIST: "geometry_msgs/Vector3 linear\ngeometry_msgs/Vector3 angular\n" + _VECTOR3,
    BATTERY_STATE: (
        "std_msgs/Header header\nfloat32 voltage\nfloat32 temperature\nfloat32 current\n"
        "float32 charge\nfloat32 capacity\nfloat32 design_capacity\nfloat32 percentage\n"
        "uint8 power_supply_status\nuint8 power_supply_health\nuint8 power_supply_technology\n"
        "bool present\nfloat32[] cell_voltage\nfloat32[] cell_temperature\nstring location\n"
        "string serial_number\n" + _HEADER
    ),
    IMU: ros2msg.MSGDEFS[ros2msg.IMU],
    STRING: "string data\n",
}

# Role -> (default topic, message type). The roles are what run.py reads.
TOPICS: dict[str, tuple[str, str]] = {
    "wheel": ("/maraba/wheel_state", JOINT_STATE),
    "cmd": ("/cmd_vel", TWIST),
    "battery": ("/battery_state", BATTERY_STATE),
    "imu": ("/imu/data_raw", IMU),
    "events": ("/maraba/events", STRING),
}
WHEEL_NAMES = ("wheel_left", "wheel_right")


def header(stamp_ns: int, frame_id: str) -> dict:
    sec, nsec = divmod(int(stamp_ns), 1_000_000_000)
    return {"stamp": {"sec": sec, "nanosec": nsec}, "frame_id": frame_id}
