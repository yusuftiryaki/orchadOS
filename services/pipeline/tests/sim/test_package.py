"""sim package: layout, manifest, checksums, verify failures, ground truth, privacy."""

from __future__ import annotations

import json
import shutil
import zipfile

import numpy as np
import pytest

from orchados_pipeline.cli import main
from orchados_pipeline.geo import LocalFrame
from orchados_pipeline.lidar.synthetic import make_plot, write_plot_session
from orchados_pipeline.scenario.matrix import generate, load_matrix, write_scenarios
from orchados_pipeline.sim.export import ExportParams, export_scene
from orchados_pipeline.sim.package import (
    MANIFEST_FILE,
    PACKAGE_SCHEMA,
    WITHHELD,
    PackageError,
    _finalise,
    build_package,
    file_list,
    privacy_problems,
    read_manifest,
    resolve_scenario,
    verify_package,
)
from orchados_pipeline.sim.scene import read_scene
from orchados_pipeline.sim.truth import read_labelled_ply

SIZES = [["productive", "young", "productive"], ["young", "productive", "young"]]
CREATED = "2026-12-06T00:00:00Z"
MATRIX = {
    "schema": "orchados.sim_matrix/1",
    "seed": 0,
    "seasons": None,
    "surface_states": ["dry", "wet"],
    "local_times": ["09:00"],
    "obstacle_sets": [{"name": "clear", "counts": {}}, {"name": "debris", "counts": {"rock": 1}}],
    "gnss": ["rtk_fixed"],
    "link_drops": [[[20, 30]]],
    "tasks": [{"kind": "area_coverage", "name": "mow", "tool_width_m": 0.5}],
}


def _parcel_geojson(session, meta) -> None:
    """Boundary 3 m around the trees, one no-go corner, an entry; lon/lat like a real
    parcel record (the package must turn them into local metres)."""
    frame = LocalFrame(meta["origin_lat"], meta["origin_lon"])
    trees = json.loads((session / "trees.json").read_text())
    e, n = frame.to_en([t["lat"] for t in trees], [t["lon"] for t in trees])
    x0, x1, y0, y1 = e.min() - 3, e.max() + 3, n.min() - 3, n.max() + 3

    def ll(x, y):
        lat, lon = frame.to_latlon(x, y)
        return [float(lon), float(lat)]

    ring = [ll(x0, y0), ll(x1, y0), ll(x1, y1), ll(x0, y1), ll(x0, y0)]
    nogo = [ll(x1 - 1, y1 - 1), ll(x1, y1 - 1), ll(x1, y1), ll(x1 - 1, y1), ll(x1 - 1, y1 - 1)]
    body = {
        "type": "FeatureCollection",
        "features": [
            {"type": "Feature", "properties": {"role": "boundary", "parcel_id": "p-secret"},
             "geometry": {"type": "Polygon", "coordinates": [ring]}},
            {"type": "Feature", "properties": {"role": "no_go"},
             "geometry": {"type": "Polygon", "coordinates": [nogo]}},
            {"type": "Feature", "properties": {"role": "entry"},
             "geometry": {"type": "Point", "coordinates": ll(x0, (y0 + y1) / 2)}},
        ],
    }  # fmt: skip
    (session / "parcel.geojson").write_text(json.dumps(body))


@pytest.fixture(scope="module")
def built(tmp_path_factory):
    root = tmp_path_factory.mktemp("pkg")
    plot = make_plot(SIZES, np.random.default_rng(21), leafy=True)
    session = write_plot_session(root / "session", plot)
    meta = json.loads((session / "lidar" / "cloud.json").read_text())
    _parcel_geojson(session, meta)
    scene_dir = root / "scene"
    export_scene(session, scene_dir, ExportParams())
    mpath = root / "matrix.json"
    mpath.write_text(json.dumps(MATRIX))
    scenarios = root / "scenarios"
    write_scenarios(scene_dir, generate(scene_dir, load_matrix(mpath)), scenarios)
    tools = root / "tools"
    tools.mkdir()
    (tools / "Dockerfile").write_text("FROM scratch\n")
    pkg = root / "pkg"
    m = build_package(
        scene_dir,
        pkg,
        scenarios_dir=scenarios,
        session_dir=session,
        tools_dir=tools,
        created_utc=CREATED,
    )
    return {
        "root": root,
        "session": session,
        "meta": meta,
        "scene": scene_dir,
        "scenarios": scenarios,
        "pkg": pkg,
        "manifest": m,
        "tools": tools,
    }


def _copy(built, tmp_path):
    dst = tmp_path / "copy"
    shutil.copytree(built["pkg"], dst)
    return dst


def test_layout_and_manifest(built):
    pkg, m = built["pkg"], built["manifest"]
    for rel in (
        MANIFEST_FILE,
        "README.md",
        "CHANGELOG.md",
        "world/scene.json",
        "world/materials.json",
        "world/gazebo/world.sdf",
        "world/gazebo/models/probe_robot/model.sdf",
        "scenarios/catalog.json",
        "ground_truth/trees.json",
        "ground_truth/labels.geojson",
        "ground_truth/cloud_labelled.ply",
        "ground_truth/cloud_labelled.json",
        "tools/Dockerfile",
    ):
        assert (pkg / rel).is_file(), rel
    body = json.loads((pkg / MANIFEST_FILE).read_text())
    assert body["schema"] == PACKAGE_SCHEMA
    assert read_manifest(pkg) == m
    assert set(m.parts) >= {"world", "sensor", "ground_truth", "scenarios", "validation"}
    assert m.parts["world"].present and m.parts["scenarios"].present
    assert m.parts["scenarios"].files == 4
    assert not m.parts["sensor"].present and "--include-raw" in m.parts["sensor"].reason
    assert not m.parts["validation"].present
    assert m.scene.kind == "scan" and m.scene.trees == 6 and not m.georef
    products = {p.product: p for p in m.products}
    assert products["scene"].method == "sim-scene-v1"
    assert products["gnss_model"].version == "gnss-sim-v1"
    assert products["materials"].version == "materials-v0"
    assert any("materials-v0" in g for g in m.guesses)
    assert any("gnss-sim-v1" in g for g in m.guesses)
    # Every file but the manifest is listed with the right hash and size.
    assert [f.model_dump() for f in m.files] == [f.model_dump() for f in file_list(pkg)]
    # The quickstart scenario: dry, no obstacles.
    s = json.loads(
        (pkg / "scenarios" / "scenarios" / f"{m.quickstart['scenario_id']}.json").read_text()
    )
    assert s["variation"]["surface_state"] == "dry" and not s["variation"]["obstacles"]
    sid, f = resolve_scenario(pkg, None)
    assert sid == m.quickstart["scenario_id"] and f.is_file()
    assert (
        resolve_scenario(pkg, "0")[0]
        == json.loads((pkg / "scenarios" / "catalog.json").read_text())["scenarios"][0][
            "scenario_id"
        ]
    )
    # Catalog points at the package's world, not at the build machine.
    cat = json.loads((pkg / "scenarios" / "catalog.json").read_text())
    assert cat["scene_dir"] == "../world"
    readme = (pkg / "README.md").read_text()
    assert m.package_id in readme and "docker build -t orchados-sim tools/" in readme
    assert m.package_id in (pkg / "CHANGELOG.md").read_text()


def test_verify_ok_folder_and_zip(built, tmp_path):
    problems, m = verify_package(built["pkg"])
    assert problems == [] and m is not None
    z1, z2 = tmp_path / "a.zip", tmp_path / "b.zip"
    kw = dict(
        scenarios_dir=built["scenarios"],
        session_dir=built["session"],
        tools_dir=built["tools"],
        created_utc=CREATED,
    )
    m1 = build_package(built["scene"], z1, **kw)
    m2 = build_package(built["scene"], z2, **kw)
    assert z1.read_bytes() == z2.read_bytes()  # deterministic archive
    assert m1.package_id == m2.package_id == built["manifest"].package_id
    names = zipfile.ZipFile(z1).namelist()
    assert all(n.startswith(f"orchados-sim-{m1.scene.scene_id}-v1.0.0/") for n in names)
    assert verify_package(z1)[0] == []
    assert not list(tmp_path.glob(".sim-package-*"))  # staging folder removed


def test_cli_verify_exit_codes(built, tmp_path, capsys):
    assert main(["sim", "package", "verify", str(built["pkg"])]) == 0
    assert "ok" in capsys.readouterr().out
    bad = _copy(built, tmp_path)
    (bad / "world" / "materials.json").write_text("{}\n")
    assert main(["sim", "package", "verify", str(bad)]) == 1
    assert "world/materials.json: size 3" in capsys.readouterr().out


def test_verify_tampered_file(built, tmp_path):
    bad = _copy(built, tmp_path)
    f = next((bad / "scenarios" / "scenarios").glob("*.json"))
    data = bytearray(f.read_bytes())
    data[10] ^= 1
    f.write_bytes(bytes(data))
    problems, _ = verify_package(bad)
    assert any("sha256 differs" in p and f.name in p for p in problems)


def test_verify_missing_world_model(built, tmp_path):
    bad = _copy(built, tmp_path)
    shutil.rmtree(bad / "world" / "gazebo" / "models" / "orchard_trees")
    problems, _ = verify_package(bad)
    assert any("listed but missing" in p for p in problems)
    # Even with a consistent manifest (a package built without the model), the world's
    # include and every scenario world fail the reference check.
    m = read_manifest(bad)
    m.files = file_list(bad)
    _finalise(bad, m, [])
    problems, _ = verify_package(bad)
    refs = [p for p in problems if "model://orchard_trees not found" in p]
    assert any(p.startswith("world/gazebo/world.sdf") for p in refs)
    assert sum(p.startswith("scenarios/worlds/") for p in refs) == 4
    assert not any("listed but missing" in p or "sha256" in p for p in problems)


def test_verify_missing_scenario_world_and_extra_file(built, tmp_path):
    bad = _copy(built, tmp_path)
    w = next((bad / "scenarios" / "worlds").glob("*/world.sdf"))
    w.unlink()
    (bad / "world" / "notes.txt").write_text("hi\n")
    problems, _ = verify_package(bad)
    assert any("in the catalog, missing" in p for p in problems)
    assert any("notes.txt: not in the manifest" in p for p in problems)


def test_no_coordinates_or_identity_without_georef(built):
    pkg, meta = built["pkg"], built["meta"]
    assert privacy_problems(pkg, georef=False) == []
    lat, lon = f"{meta['origin_lat']:.4f}", f"{meta['origin_lon']:.4f}"
    trees = json.loads((built["session"] / "trees.json").read_text())
    needles = {lat, lon} | {f"{t['lat']:.5f}" for t in trees} | {"p-secret"}
    needles |= {meta["session_id"], meta["parcel_id"]}
    for p in pkg.rglob("*"):
        if p.is_file() and p.suffix in (".json", ".geojson", ".sdf", ".md", ".config"):
            text = p.read_text(encoding="utf-8")
            for s in needles:
                assert s not in text, f"{s} in {p.relative_to(pkg)}"
    scene = read_scene(pkg / "world")
    assert scene.georef is None
    assert scene.source.session_id == WITHHELD and scene.source.parcel_id == WITHHELD
    assert not (pkg / "ground_truth" / "georef.json").exists()


def test_privacy_scan_catches_coordinates_and_identity(built, tmp_path):
    bad = _copy(built, tmp_path)
    (bad / "world" / "extra.json").write_text(json.dumps({"a": {"lat": 36.8, "lon": 37.8}}))
    (bad / "ground_truth" / "who.json").write_text(json.dumps({"owner_name": "X"}))
    (bad / "ground_truth" / "wgs.geojson").write_text(
        json.dumps({"type": "FeatureCollection", "features": []})
    )
    problems = privacy_problems(bad, georef=False)
    assert any("a.lat is a geographic coordinate" in p for p in problems)
    assert any("owner_name identifies" in p for p in problems)
    assert any("wgs.geojson: GeoJSON without orchados:frame" in p for p in problems)
    # Identity stays forbidden with georef; coordinates do not.
    with_georef = privacy_problems(bad, georef=True)
    assert any("owner_name" in p for p in with_georef)
    assert not any("geographic coordinate" in p for p in with_georef)
    assert any("geographic coordinate" in p for p in verify_package(bad)[0])


def test_georef_scene_refused_without_georef(built, tmp_path):
    scene_g = tmp_path / "scene_g"
    export_scene(built["session"], scene_g, ExportParams(georef=True))
    with pytest.raises(PackageError, match="exported with --georef"):
        build_package(scene_g, tmp_path / "p1")
    assert not (tmp_path / "p1").exists() or not any((tmp_path / "p1").iterdir())
    m = build_package(scene_g, tmp_path / "p2", session_dir=built["session"], georef=True)
    assert m.georef
    g = json.loads((tmp_path / "p2" / "ground_truth" / "georef.json").read_text())
    assert g["origin_lat"] == pytest.approx(built["meta"]["origin_lat"])
    assert verify_package(tmp_path / "p2")[0] == []


def test_include_raw_needs_georef_and_withholds_ids(built, tmp_path):
    with pytest.raises(PackageError, match="needs --georef"):
        build_package(
            built["scene"], tmp_path / "p", session_dir=built["session"], include_raw=True
        )
    # A session copy with a (fake, tiny) raw recording.
    sess = tmp_path / "session"
    shutil.copytree(built["session"], sess)
    raw = sess / "lidar" / "raw"
    (raw / "bag").mkdir(parents=True)
    (raw / "bag" / "bag_0.mcap").write_bytes(b"\x89MCAP0\r\n" + b"\0" * 32)
    (raw / "recording.json").write_text(
        json.dumps(
            {"schema": "orchados.lidar_recording/1", "session_id": "s-1", "parcel_id": "p-1"}
        )
    )
    (sess / "gnss").mkdir()
    (sess / "gnss" / "gnss.ubx").write_bytes(b"\xb5b" + b"\0" * 16)
    (sess / "session.json").write_text(json.dumps({"session_id": "s-1", "org_id": "o-1"}))
    m = build_package(
        built["scene"], tmp_path / "praw", session_dir=sess, include_raw=True, georef=True
    )
    pkg = tmp_path / "praw"
    assert m.parts["sensor"].present
    assert (pkg / "sensor" / "mcap" / "bag" / "bag_0.mcap").is_file()
    assert (pkg / "sensor" / "gnss" / "gnss.ubx").is_file()
    rec = json.loads((pkg / "sensor" / "mcap" / "recording.json").read_text())
    assert rec["session_id"] == WITHHELD and rec["parcel_id"] == WITHHELD
    assert not list(pkg.rglob("session.json"))  # root session.json (org, staff) never copied
    assert verify_package(pkg)[0] == []


def test_ground_truth_contents(built):
    gt = built["pkg"] / "ground_truth"
    trees = json.loads((gt / "trees.json").read_text())
    assert trees["schema"] == "orchados.sim_truth_trees/1"
    assert trees["frame"] == "scene_local_enu_m" and trees["row_source"] == "slot_code"
    assert len(trees["trees"]) == 6
    for t in trees["trees"]:
        assert "lat" not in json.dumps(t)
        inv, pos = t["inventory_position_m"], t["position_m"]
        assert np.hypot(inv["x"] - pos["x"], inv["y"] - pos["y"]) < 0.3
        assert t["trunk"]["diameter_m"] > 0 and t["row"] in (1, 2)
    labels = json.loads((gt / "labels.geojson").read_text())
    roles = [f["properties"]["role"] for f in labels["features"]]
    assert roles.count("boundary") == 1 and roles.count("no_go") == 1
    assert roles.count("entry") == 1 and roles.count("row") == 2 and roles.count("tree") == 6
    assert roles.count("surface") == 1
    bx = labels["features"][0]["geometry"]["coordinates"][0]
    assert all(abs(x) < 100 and abs(y) < 100 for x, y in bx)  # local metres, not degrees
    data = read_labelled_ply(gt / "cloud_labelled.ply")
    meta = json.loads((gt / "cloud_labelled.json").read_text())
    assert meta["points"] == len(data)
    for k in (1, 2, 3):
        assert (data["class"] == k).sum() > 0
    assert (data["tree_index"][data["class"] == 1] == -1).all()
    owned = data["tree_index"][np.isin(data["class"], (2, 3))]
    assert (owned >= 0).all() and owned.max() < 6
    # Trunk points sit near their tree's trunk.
    tr = data[data["class"] == 2]
    xy = np.array([[t["position_m"]["x"], t["position_m"]["y"]] for t in trees["trees"]])
    d = np.hypot(tr["x"] - xy[tr["tree_index"], 0], tr["y"] - xy[tr["tree_index"], 1])
    assert np.percentile(d, 95) < 0.5
    m = built["manifest"]
    assert any("lean_deg" in e for e in m.empty_fields)
    assert any("lidar_crown" in e for e in m.empty_fields)


def test_refusals(built, tmp_path):
    with pytest.raises(PackageError, match="not empty"):
        build_package(built["scene"], built["pkg"])
    other = tmp_path / "other"
    shutil.copytree(built["scenarios"], other)
    cat = json.loads((other / "catalog.json").read_text())
    cat["scene_id"] = "ffffffffffffffff"
    (other / "catalog.json").write_text(json.dumps(cat))
    with pytest.raises(PackageError, match="scenarios of scene"):
        build_package(built["scene"], tmp_path / "x", scenarios_dir=other)
    with pytest.raises(PackageError, match="MAJOR.MINOR.PATCH"):
        build_package(built["scene"], tmp_path / "y", version="1.0")


def test_scene_only_package_and_supersedes(built, tmp_path):
    m = build_package(
        built["scene"],
        tmp_path / "v2",
        version="1.1.0",
        supersedes=built["pkg"],
        changes=["scene only"],
        created_utc=CREATED,
    )
    assert not m.parts["scenarios"].present and m.quickstart is None
    assert any("cloud_labelled" in e for e in m.empty_fields)
    assert m.supersedes["package_id"] == built["manifest"].package_id
    log = (tmp_path / "v2" / "CHANGELOG.md").read_text()
    assert "## 1.1.0" in log and "Supersedes package" in log and "scene only" in log
    assert verify_package(tmp_path / "v2")[0] == []
