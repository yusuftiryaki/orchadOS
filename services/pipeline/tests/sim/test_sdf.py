from __future__ import annotations

import os
import shutil
import subprocess
import time
import xml.etree.ElementTree as ET
from datetime import UTC, datetime
from pathlib import Path

import pytest

from orchados_pipeline.sim import GROUND_MODEL, PROBE_MODEL, TREES_MODEL
from orchados_pipeline.sim.materials import default_materials
from orchados_pipeline.sim.sdf import write_gazebo
from orchados_pipeline.sim.sun import solar_position

from .conftest import make_tiny_scene

needs_gz = pytest.mark.skipif(shutil.which("gz") is None, reason="gz (Gazebo) not on PATH")


def test_solar_position_known_value():
    # Reference: pvlib 0.16.1 solarposition.get_solarposition(method="nrel_numpy"),
    # geometric elevation (no refraction): azimuth 150.7812, elevation 74.7052.
    az, el = solar_position(datetime(2026, 6, 21, 9, 0, tzinfo=UTC), 37.07, 37.38)
    assert az == pytest.approx(150.7812, abs=1.0)
    assert el == pytest.approx(74.7052, abs=1.0)
    # pvlib, same method: 2026-12-21 06:30 UTC -> azimuth 137.8203, elevation 16.344.
    az, el = solar_position(datetime(2026, 12, 21, 6, 30, tzinfo=UTC), 37.07, 37.38)
    assert az == pytest.approx(137.8203, abs=1.0)
    assert el == pytest.approx(16.344, abs=1.0)


def _models(world: Path) -> Path:
    return world.parent / "models"


def test_world_structure(tmp_path):
    scene, ground, crowns = make_tiny_scene()
    mats = default_materials()
    world = write_gazebo(tmp_path, scene, ground, crowns, mats)
    assert world == tmp_path / "gazebo" / "world.sdf"
    root = ET.parse(world).getroot()
    assert root.get("version") == "1.10"
    w = root.find("world")
    assert w.get("name") == "orchard"
    uris = [i.findtext("uri") for i in w.findall("include")]
    assert uris.count("model://orchard_ground_dry") == 1
    assert "model://orchard_ground_wet" not in uris
    assert f"model://{TREES_MODEL}" in uris and f"model://{PROBE_MODEL}" in uris
    assert w.find("physics").get("type") == "dart"
    assert float(w.find("physics").findtext("max_step_size")) == 0.001
    sun = [lt for lt in w.findall("light") if lt.get("name") == "sun"]
    assert len(sun) == 1 and sun[0].get("type") == "directional"
    d = [float(v) for v in sun[0].findtext("direction").split()]
    assert d[2] < 0  # the sun shines down
    plugins = {p.get("filename") for p in w.findall("plugin")}
    assert {
        "gz-sim-physics-system",
        "gz-sim-user-commands-system",
        "gz-sim-scene-broadcaster-system",
        "gz-sim-contact-system",
    } <= plugins

    models = _models(world)
    for name in (*GROUND_MODEL.values(), TREES_MODEL, PROBE_MODEL):
        assert (models / name / "model.config").is_file()
        ET.parse(models / name / "model.config")
        sdf = models / name / "model.sdf"
        mroot = ET.parse(sdf).getroot()
        for uri in mroot.iter("uri"):
            assert (sdf.parent / uri.text).is_file(), (name, uri.text)

    trees = ET.parse(models / TREES_MODEL / "model.sdf").getroot().find("model")
    assert trees.findtext("static") == "true"
    links = {lk.get("name"): lk for lk in trees.findall("link")}
    assert set(links) == {"tree_t1", "tree_t2"}
    assert {c.get("name") for c in links["tree_t1"].findall("collision")} == {"trunk", "crown"}
    assert {c.get("name") for c in links["tree_t2"].findall("collision")} == {"trunk"}

    for state in ("dry", "wet"):
        g = ET.parse(models / GROUND_MODEL[state] / "model.sdf").getroot()
        mu = float(next(g.iter("mu")).text)
        mu2 = float(next(g.iter("mu2")).text)
        want = mats.values("kirac_tasli", state)
        assert mu == pytest.approx(want.mu) and mu2 == pytest.approx(want.mu2)


def test_wet_scene_includes_wet_ground(tmp_path):
    scene, ground, crowns = make_tiny_scene()
    world = write_gazebo(tmp_path, scene, ground, crowns, default_materials(), state="wet")
    uris = [u.text for u in ET.parse(world).getroot().find("world").iter("uri")]
    assert "model://orchard_ground_wet" in uris and "model://orchard_ground_dry" not in uris


def test_probe_robot_constants(tmp_path):
    scene, ground, crowns = make_tiny_scene()
    world = write_gazebo(tmp_path, scene, ground, crowns, default_materials())
    m = ET.parse(_models(world) / PROBE_MODEL / "model.sdf").getroot().find("model")
    assert m.get("name") == PROBE_MODEL
    mass = sum(float(lk.find("inertial").findtext("mass")) for lk in m.findall("link"))
    assert mass == pytest.approx(15.0)
    plugins = {p.get("filename"): p for p in m.findall("plugin")}
    dd = plugins["gz-sim-diff-drive-system"]
    assert float(dd.findtext("wheel_radius")) == pytest.approx(0.0825)
    assert float(dd.findtext("wheel_separation")) == pytest.approx(0.5)
    assert dd.findtext("topic") == "/model/probe_robot/cmd_vel"
    assert "gz-sim-pose-publisher-system" in plugins
    radii = {
        lk.get("name"): float(lk.find("collision/geometry/cylinder/radius").text)
        for lk in m.findall("link")
        if lk.find("collision/geometry/cylinder") is not None
    }
    assert radii == {"wheel_left": 0.0825, "wheel_right": 0.0825}
    # The robot starts at the entry label, on the ground.
    inc = [
        i
        for i in ET.parse(world).getroot().find("world").findall("include")
        if i.findtext("uri") == f"model://{PROBE_MODEL}"
    ][0]
    x, y, z, *_ = (float(v) for v in inc.findtext("pose").split())
    assert (x, y) == pytest.approx((1.0, 4.0))
    assert z == pytest.approx(0.02 + 0.02, abs=0.02)


@pytest.mark.gazebo
@needs_gz
def test_gazebo_loads_world_and_robot_moves(tmp_path):
    from orchados_pipeline.sim.drive import gz_env, read_model_pose

    scene, ground, crowns = make_tiny_scene()
    world = write_gazebo(tmp_path, scene, ground, crowns, default_materials())
    env = gz_env(tmp_path)
    server = subprocess.Popen(
        ["gz", "sim", "-s", "-r", "--headless-rendering", str(world)],
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
    )
    try:
        start = read_model_pose(env, timeout_s=60)
        assert start is not None, "no pose from the probe robot"
        t_end = time.monotonic() + 4.0
        while time.monotonic() < t_end:
            subprocess.run(
                [
                    "gz",
                    "topic",
                    "-t",
                    "/model/probe_robot/cmd_vel",
                    "-m",
                    "gz.msgs.Twist",
                    "-p",
                    "linear: {x: 0.5}",
                ],
                env=env,
                check=True,
                timeout=10,
            )
            time.sleep(0.2)
        time.sleep(2.0)
        end = read_model_pose(env, timeout_s=20)
        assert end is not None
        moved = ((end[0] - start[0]) ** 2 + (end[1] - start[1]) ** 2) ** 0.5
        assert moved >= 1.0, (start, end)
    finally:
        os.killpg(server.pid, 15)
        server.wait(timeout=20)


def test_parse_pose_text():
    from orchados_pipeline.sim.drive import parse_pose

    text = """header {
  stamp {
    sec: 12
    nsec: 50000000
  }
  data {
    key: "child_frame_id"
    value: "probe_robot"
  }
}
name: "probe_robot"
position {
  x: 0.9975
  y: 4
}
orientation {
  y: -0.0099
  w: 0.99995
}
"""
    t, x, y, z, qx, qy, qz, qw = parse_pose(text)
    assert t == pytest.approx(12.05)
    assert (x, y, z) == pytest.approx((0.9975, 4.0, 0.0))
    assert (qx, qy, qz, qw) == pytest.approx((0.0, -0.0099, 0.0, 0.99995))
    assert parse_pose(text, "other") is None
