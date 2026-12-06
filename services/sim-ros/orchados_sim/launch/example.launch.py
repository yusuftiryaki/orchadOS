"""The example buyer robot (orchard_scout) and its controller in a scene or scenario.

    ros2 launch orchados_sim example.launch.py scene:=<scene dir> \
        [scenario:=<out>/scenarios/<id>.json] [out:=run.json] [max_run_s:=0] [headless:=true]

Includes scene.launch.py with robot:=robots/orchard_scout/orchard_scout.urdf.xacro,
robot_name:=orchard_scout, cmd_vel_topic:=/scout/cmd_vel and the robot's bridge
config, and starts example_controller, which drives the task on the contract topics.
"""

from pathlib import Path

from ament_index_python.packages import get_package_share_directory
from launch import LaunchDescription
from launch.actions import DeclareLaunchArgument, IncludeLaunchDescription
from launch.launch_description_sources import PythonLaunchDescriptionSource
from launch.substitutions import LaunchConfiguration
from launch_ros.actions import Node

PASS = {
    "scene": "",
    "scenario": "",
    "world": "",
    "bag": "",
    "out": "",
    "max_run_s": "0",
    "headless": "true",
    "rtf": "",
    "speed": "0.4",
}


def generate_launch_description() -> LaunchDescription:
    share = Path(get_package_share_directory("orchados_sim"))
    cfg = {k: LaunchConfiguration(k) for k in PASS}
    scene = IncludeLaunchDescription(
        PythonLaunchDescriptionSource(str(share / "launch" / "scene.launch.py")),
        launch_arguments={
            "scene": cfg["scene"],
            "scenario": cfg["scenario"],
            "world": cfg["world"],
            "bag": cfg["bag"],
            "out": cfg["out"],
            "max_run_s": cfg["max_run_s"],
            "headless": cfg["headless"],
            "rtf": cfg["rtf"],
            "robot": str(share / "robots" / "orchard_scout" / "orchard_scout.urdf.xacro"),
            "robot_name": "orchard_scout",
            "cmd_vel_topic": "/scout/cmd_vel",
            "bridge": str(share / "config" / "orchard_scout_bridge.yaml"),
        }.items(),
    )
    controller = Node(
        package="orchados_sim",
        executable="example_controller",
        parameters=[
            {
                "scene": cfg["scene"],
                "scenario": cfg["scenario"],
                "speed": cfg["speed"],
                "cmd_vel_topic": "/scout/cmd_vel",
                "odom_topic": "/scout/odom",
                "use_sim_time": True,
            }
        ],
        output="screen",
    )
    return LaunchDescription(
        [DeclareLaunchArgument(k, default_value=v) for k, v in PASS.items()] + [scene, controller]
    )
