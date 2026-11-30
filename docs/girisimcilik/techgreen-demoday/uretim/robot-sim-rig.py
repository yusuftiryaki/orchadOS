"""DemoDay recording rig for MARABA-I (not a test, not part of the maraba repo).
Copy maraba's ros2/src/robot_sim/test/ to a scratch folder, put this file in it
as test_demo_orchard_web.py and run it with pytest inside the maraba dev image
(see ../README.md). It runs the orchard_grid scan of test_orchard_stack.py on a
3 x 5 tree orchard with the web page on port 18080 and the kit plugged in, writes
DEMO_RUN_DIR/ready when the kit is READY, and waits for robot-sim.mjs to start
the mission from the page; the result goes to DEMO_RUN_DIR/result.json."""

import json
import os
import subprocess
import time

import pytest

pytest.importorskip("rclpy", reason="ROS 2 not sourced")

import rclpy                                            # noqa: E402

from robot_kit import fake_kit, hw, manifest            # noqa: E402
from conftest import KitStack, SiteKitNav2Stack         # noqa: E402
from test_mission_coverage import lonlat                # noqa: E402
import test_orchard_stack as orchard                    # noqa: E402

RUN_DIR = os.environ.get("DEMO_RUN_DIR", "/tmp/demo-run")
ROWS, PER_ROW, SPACING, TRUNK, PAD = 3, 5, 5.0, 0.15, 3.0
TREES = [(4.0 + i * SPACING, -2.5 + j * SPACING) for j in range(ROWS) for i in range(PER_ROW)]


def site():
    xs, ys = [t[0] for t in TREES], [t[1] for t in TREES]
    corners = [(min(xs) - PAD, min(ys) - PAD), (max(xs) + PAD, min(ys) - PAD),
               (max(xs) + PAD, max(ys) + PAD), (min(xs) - PAD, max(ys) + PAD)]
    ring = [lonlat(*c) for c in corners] + [lonlat(*corners[0])]
    features = [{"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [ring]},
                 "properties": {"kind": "area", "name": "bahce"}}]
    for k, (x, y) in enumerate(TREES):
        features.append({"type": "Feature",
                         "geometry": {"type": "Point", "coordinates": lonlat(x, y)},
                         "properties": {"kind": "poi", "name": f"S{k // PER_ROW + 1}-{k % PER_ROW + 1}",
                                        "label": "ağaç", "radius_m": TRUNK}})
    return features


class WebKitStack(SiteKitNav2Stack):
    def launch_args(self):
        return tuple("use_web:=true" if a == "use_web:=false" else a
                     for a in super().launch_args()) + ("web_port:=18080",)


def test_demo(ros, tmp_path, ntrip_caster):
    centers = [v for t in TREES for v in t]
    stack = WebKitStack(str(tmp_path), site(),
                        "-p", f"obstacle_centers:={centers}",
                        "-p", f"obstacle_radii:={[TRUNK] * len(TREES)}",
                        ntrip_file=ntrip_caster, camera_shim=KitStack.FAKE_CAMERA)
    runner = subprocess.Popen(
        ["ros2", "run", "robot_missions", "mission_runner", "--ros-args",
         "-p", f"site_file:={stack.site_file}",
         "-p", f"state_file:={tmp_path / 'mission_state.json'}"],
        stdout=open(tmp_path / "runner.log", "w"), stderr=subprocess.STDOUT,
        start_new_session=True)
    stack._procs.append(runner)
    watcher = orchard.Watcher()
    try:
        watcher.wait_until(lambda: watcher.status is not None and watcher.kit is not None,
                           60.0, "the runner and kit_manager")
        time.sleep(float(os.environ.get("DEMO_PLUG_DELAY", "0")))
        hw.write_fake(stack.kit_dir, True, manifest.encode(fake_kit.variant("v1")))
        watcher.wait_until(lambda: watcher.kit["state"] == "READY"
                           and watcher.kit["gps_source"] == "kit"
                           and watcher.camera and watcher.camera.get("connected")
                           and watcher.oracle and watcher.oracle["solution"] == "rtk_fixed",
                           90.0, "the kit ready")
        open(os.path.join(RUN_DIR, "ready"), "w").write(json.dumps(watcher.kit))
        watcher.wait_until(lambda: watcher.status["state"] in ("RUNNING", "PLANNING"),
                           600.0, "the page to start the mission")
        start = time.monotonic()
        watcher.wait_until(lambda: watcher.status["state"] in ("DONE", "FAILED", "PAUSED"),
                           3000.0, "the scan to finish")
        result = {"state": watcher.status, "seconds": time.monotonic() - start,
                  "collided": watcher.collided, "trees": len(TREES),
                  "sides": [sorted(orchard.sides_seen(t, watcher.track)) for t in TREES]}
        open(os.path.join(RUN_DIR, "result.json"), "w").write(json.dumps(result, ensure_ascii=False))
        time.sleep(15.0)
    finally:
        watcher.destroy_node()
