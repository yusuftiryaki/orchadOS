"""End to end in Gazebo: example.launch.py with the example robot on a tiny scenario.

Skipped unless rclpy, rosbag2_py, ``gz`` and the installed orchados_sim package
(``colcon build`` + ``source install/setup.bash``) are available. Runs a 20 s
scenario (link drop 5-8 s, RTK lost 12-15 s) in real time and checks the bag: the
harness recorded samples and events, the conditions were delivered, the robot
moved and held still while the link was down (true speed from the harness samples).
"""

from __future__ import annotations

import json
import math
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

rclpy = pytest.importorskip("rclpy")
rosbag2_py = pytest.importorskip("rosbag2_py")
if shutil.which("gz") is None or shutil.which("ros2") is None:
    pytest.skip("gz (Gazebo Harmonic) or ros2 not on PATH", allow_module_level=True)
try:
    from ament_index_python.packages import get_package_share_directory

    get_package_share_directory("orchados_sim")
except Exception:  # noqa: BLE001
    pytest.skip("orchados_sim is not installed (colcon build)", allow_module_level=True)

from rclpy.serialization import deserialize_message  # noqa: E402
from std_msgs.msg import String  # noqa: E402
from tiny_scene import make_scenario, make_scene  # noqa: E402


def read_bag(bag: Path, topics: set[str]) -> dict[str, list]:
    reader = rosbag2_py.SequentialReader()
    reader.open(
        rosbag2_py.StorageOptions(uri=str(bag), storage_id="mcap"),
        rosbag2_py.ConverterOptions("", ""),
    )
    out: dict[str, list] = {t: [] for t in topics}
    while reader.has_next():
        topic, data, _t = reader.read_next()
        if topic in topics:
            out[topic].append(json.loads(deserialize_message(data, String).data))
    return out


def test_example_robot_in_a_tiny_scenario(tmp_path):
    scene = make_scene(tmp_path / "scene")
    scenario = make_scenario(tmp_path / "scenario.json", time_limit_s=20.0)
    bag = tmp_path / "bag"
    env = dict(os.environ, GZ_PARTITION=f"orchados_test_{os.getpid()}", GZ_IP="127.0.0.1")
    cmd = [
        "ros2",
        "launch",
        "orchados_sim",
        "example.launch.py",
        f"scene:={scene}",
        f"scenario:={scenario}",
        f"bag:={bag}",
        f"world:={scene / 'gazebo' / 'world.sdf'}",
    ]
    r = subprocess.run(cmd, env=env, capture_output=True, text=True, timeout=240)
    log = r.stdout + r.stderr
    assert r.returncode == 0, log[-3000:]
    assert "run ended (time_limit_s)" in log, log[-3000:]
    data = read_bag(
        bag, {"/orchados/harness/sample", "/orchados/harness/event", "/orchados/harness/meta"}
    )
    samples = data["/orchados/harness/sample"]
    assert 150 <= len(samples) <= 205
    assert data["/orchados/harness/meta"][-1]["end"] == "time_limit_s"
    kinds = [e["type"] for e in data["/orchados/harness/event"]]
    for k in ("link_lost", "link_restored", "gnss_degraded", "gnss_restored", "stop"):
        assert k in kinds, kinds
    t = [s["t_s"] for s in samples]
    x = [s["x"] for s in samples]
    y = [s["y"] for s in samples]
    # t_s is rounded to 0.1 ms; the condition used the unrounded run time, so a sample
    # right at a window edge may be on either side of it.
    assert all(s["link"] is False for s in samples if 5.01 <= s["t_s"] < 7.99)
    assert all(s["gnss_quality"] == "float" for s in samples if 12.01 <= s["t_s"] < 14.99)

    def dist(t0: float, t1: float) -> float:
        idx = [i for i, ti in enumerate(t) if t0 <= ti <= t1]
        return math.hypot(x[idx[-1]] - x[idx[0]], y[idx[-1]] - y[idx[0]])

    assert dist(0.5, 4.5) > 0.8  # drove before the drop
    assert dist(7.0, 8.0) < 0.05  # held while the link was down (from 2 s after its start)
    assert dist(9.0, 11.5) > 0.5  # resumed
