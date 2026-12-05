from __future__ import annotations

import json
import xml.etree.ElementTree as ET

import numpy as np
import pytest

from orchados_pipeline.lidar.synthetic import make_plot, write_plot_session
from orchados_pipeline.sim import GROUND_MODEL, SCENE_FILE
from orchados_pipeline.sim.export import ExportParams, SceneExistsError, export_scene
from orchados_pipeline.sim.materials import default_materials, write_materials
from orchados_pipeline.sim.scene import read_scene
from orchados_pipeline.sim.sun import parse_utc, solar_position

SIZES = [["productive", "young", "productive"], ["young", "productive", "young"]]


@pytest.fixture(scope="module")
def session(tmp_path_factory):
    plot = make_plot(SIZES, np.random.default_rng(21), leafy=True)
    return write_plot_session(tmp_path_factory.mktemp("sim") / "session", plot)


def _ground_mu(scene_dir, state="dry") -> float:
    sdf = scene_dir / "gazebo" / "models" / GROUND_MODEL[state] / "model.sdf"
    return float(next(ET.parse(sdf).getroot().iter("mu")).text)


def test_export_synthetic_session(session, tmp_path):
    out = tmp_path / "scene"
    scene = export_scene(session, out, ExportParams())
    again = read_scene(out)
    assert again == scene
    assert scene.method == "sim-scene-v1"
    assert scene.source.kind == "scan"
    assert scene.source.registration_method == "synthetic"
    assert scene.georef is None
    assert set(scene.ground.meshes) == {"dry", "wet"}
    for rel in scene.ground.meshes.values():
        assert (out / rel).is_file()
    trees = json.loads((session / "trees.json").read_text())
    assert len(scene.trees) == len(trees)
    for t in scene.trees:
        assert t.crown is None or (out / t.crown.mesh).is_file()
    assert scene.materials_version == "materials-v0"
    assert scene.materials_calibrated is False
    assert (out / "materials.json").is_file()
    assert (out / "gazebo" / "world.sdf").is_file()
    assert scene.formats == ["sdf"]
    assert len(scene.scene_id) == 16
    assert scene.labels.row_azimuth_deg is not None
    # The scene's ground heights match the synthetic plane z = 0.02 e - 0.01 n.
    assert scene.ground.z_min == pytest.approx(-0.04 - 0.01 * 4, abs=0.15)

    # Same inputs and parameters: same scene_id, re-export allowed in place.
    assert export_scene(session, out, ExportParams()).scene_id == scene.scene_id
    # Different parameters into the same folder: refused (versioned outputs).
    with pytest.raises(SceneExistsError):
        export_scene(session, out, ExportParams(cell_m=0.25))
    other = export_scene(session, tmp_path / "scene-025", ExportParams(cell_m=0.25))
    assert other.scene_id != scene.scene_id


def test_export_wet_state_and_roughness(session, tmp_path):
    out = tmp_path / "wet"
    scene = export_scene(session, out, ExportParams(state="wet", roughness_cell_m=0.25))
    world = ET.parse(out / "gazebo" / "world.sdf").getroot()
    uris = [u.text for u in world.iter("uri")]
    assert "model://orchard_ground_wet" in uris
    assert scene.ground.state == "wet"  # the manifest names the included ground
    assert scene.ground.roughness_cell_m == 0.25
    wet_mu = default_materials().values("kirac_tasli", "wet").mu
    assert _ground_mu(out, "wet") == pytest.approx(wet_mu)


def test_export_with_calibrated_materials(session, tmp_path):
    m = default_materials()
    m.classes["otlu"].dry.mu = 0.9
    m.classes["otlu"].dry.mu2 = 0.9
    m.calibrated = True
    m.version = m.content_version()
    path = write_materials(m, tmp_path / "materials.json")
    out = tmp_path / "cal"
    scene = export_scene(session, out, ExportParams(surface="otlu"), materials_path=path)
    assert _ground_mu(out) == pytest.approx(0.9)
    assert scene.materials_calibrated is True
    assert scene.materials_version == m.version
    assert scene.ground.surface_class == "otlu"


def test_export_georef_flag(session, tmp_path):
    scene = export_scene(session, tmp_path / "geo", ExportParams(georef=True))
    meta = json.loads((session / "lidar" / "cloud.json").read_text())
    assert scene.georef is not None
    assert scene.georef.origin_lat == meta["origin_lat"]
    assert scene.georef.origin_lon == meta["origin_lon"]
    assert scene.georef.origin_height_m == meta["origin_height_m"]


def test_export_time_and_sun(session, tmp_path):
    scene = export_scene(session, tmp_path / "t", ExportParams(time_utc="2026-06-21T09:00:00Z"))
    assert scene.sun.time_utc == "2026-06-21T09:00:00Z"
    assert 60 < scene.sun.elevation_deg < 90
    default = export_scene(session, tmp_path / "d", ExportParams())
    assert default.sun.time_utc == "2026-06-15T09:00:00Z"


def test_sun_is_coarse_without_georef(session, tmp_path):
    t = "2026-06-21T09:41:27Z"
    coarse = export_scene(session, tmp_path / "c", ExportParams(time_utc=t))
    # Without --georef: the hour and whole degrees, which do not point at the parcel.
    assert coarse.georef is None and coarse.sun.time_utc == "2026-06-21T10:00:00Z"
    assert coarse.sun.azimuth_deg == int(coarse.sun.azimuth_deg)
    assert coarse.sun.elevation_deg == int(coarse.sun.elevation_deg)
    early = export_scene(session, tmp_path / "e", ExportParams(time_utc="2026-06-21T09:29:59Z"))
    assert early.sun.time_utc == "2026-06-21T09:00:00Z"
    # With --georef the exact time and 0.001 degree angles stay.
    fine = export_scene(session, tmp_path / "f", ExportParams(time_utc=t, georef=True))
    assert fine.sun.time_utc == t
    meta = json.loads((session / "lidar" / "cloud.json").read_text())
    az, el = solar_position(parse_utc(t), meta["origin_lat"], meta["origin_lon"])
    assert fine.sun.azimuth_deg == pytest.approx(az, abs=1e-3)
    assert fine.sun.elevation_deg == pytest.approx(el, abs=1e-3)


def test_export_derived_session(session, tmp_path):
    import shutil

    derived = tmp_path / "derived"
    shutil.copytree(session, derived)
    (derived / "derived.json").write_text(
        json.dumps({"seed": 7, "distributions_version": "distributions-v0"})
    )
    scene = export_scene(derived, tmp_path / "ds", ExportParams(), kind="derived")
    assert scene.source.kind == "derived"
    assert scene.source.derived_seed == 7
    assert scene.source.distributions_version == "distributions-v0"
    assert scene.validation is None


def test_export_usd_format(session, tmp_path):
    pytest.importorskip("pxr")
    out = tmp_path / "usd"
    scene = export_scene(session, out, ExportParams(formats=["sdf", "usd"]))
    assert scene.formats == ["sdf", "usd"]
    assert (out / "usd" / "scene.usda").is_file()


@pytest.fixture(scope="module")
def demo_session(tmp_path_factory):
    from orchados_pipeline.sim.demo_session import write_demo_session

    return write_demo_session(tmp_path_factory.mktemp("demo") / "a-scn26", workers=4)


def _inside(ring, x, y) -> bool:
    """Even-odd rule."""
    inside = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1], strict=True):
        if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
            inside = not inside
    return inside


def test_demo_session_exports(demo_session, tmp_path):
    for name in ("lidar/cloud.ply", "lidar/cloud.json", "trees.json", "parcel.geojson"):
        assert (demo_session / name).is_file()
    scene = export_scene(
        demo_session,
        tmp_path / "demo-scene",
        ExportParams(),
        parcel_geojson=demo_session / "parcel.geojson",
    )
    ring = scene.labels.boundary
    assert ring is not None and len(ring) == 4
    assert scene.labels.entry is not None
    assert len(scene.trees) == 70
    for t in scene.trees:
        assert _inside(ring, t.x, t.y), t.tree_id
    # Rows of parcel A run at 64.1 degrees from north.
    assert scene.labels.row_azimuth_deg == pytest.approx(64.1, abs=2.0)
    assert scene.source.scan_date == "2026-07-14"
    assert scene.season == "summer"
    # The demo's ground is flat at z = 0: the filled ground must stay there.
    assert abs(scene.ground.z_min) < 0.1 and abs(scene.ground.z_max) < 0.15
    assert sum(t.trunk.source == "cloud" for t in scene.trees) >= 60


def test_cli_sim_export(session, tmp_path):
    from orchados_pipeline.cli import main

    out = tmp_path / "cli"
    assert main(["sim", "export", str(session), "--out", str(out), "--cell", "0.5"]) == 0
    assert (out / SCENE_FILE).is_file()
    assert main(["sim", "export", str(session), "--out", str(out), "--cell", "1.0"]) != 0
