"""End-to-end chain of the simulation scenes (plan Task I1), through the command line.

Without Gazebo: demo session -> scene (SDF, USD when usd-core is installed) -> 200
scenarios -> a hand-made corridor run -> score; synthetic field run -> physics ->
calibrated materials -> the run's scene with those materials -> validation card of the
field run against itself, written into the scene; derived session -> derived scene.

With Gazebo (``gazebo`` marker): the probe robot drives the demo scene and one scenario
variant (both scored), and replays the synthetic field run in the run's scene, which
``field validate --scene`` turns into the scene's validation card.
"""

from __future__ import annotations

import json
import shutil
import xml.etree.ElementTree as ET
from pathlib import Path

import numpy as np
import pytest

from orchados_pipeline.cli import main
from orchados_pipeline.scenario.models import read_scenario
from orchados_pipeline.scenario.score import ScoreReport
from orchados_pipeline.sim.materials import load_materials
from orchados_pipeline.sim.run_log import RunSamples, SimRun, read_run, write_run
from orchados_pipeline.sim.scene import read_scene

needs_gz = pytest.mark.skipif(shutil.which("gz") is None, reason="gz (Gazebo) not on PATH")

try:
    import pxr  # noqa: F401

    FORMATS = "sdf,usd"
except ImportError:
    FORMATS = "sdf"

# A small field run: three 28 m lanes over both zones (kirac_tasli west of x = 20 m,
# surulmus east of it), the jam on the middle lane; about 160 s.
FIELD_ARGS = ["--width", "30", "--height", "4", "--jam", "25,2", "--scan"]


def _ok(argv: list[str]) -> None:
    assert main(argv) == 0, argv


@pytest.fixture(scope="module")
def chain(tmp_path_factory) -> dict[str, Path]:
    w = tmp_path_factory.mktemp("chain")
    p = {k: w / k for k in ("demo", "scene", "scenarios", "field", "field_scene")}
    _ok(["sim", "demo-session", str(p["demo"]), "--workers", "4"])
    _ok(["sim", "export", str(p["demo"]), "--out", str(p["scene"]), "--format", FORMATS])
    _ok(["scenario", "generate", str(p["scene"]), "--out", str(p["scenarios"])])
    _ok(["field", "synth", str(p["field"]), *FIELD_ARGS])
    p["physics"] = w / "field_physics.json"
    p["field_run"] = w / "field_run.json"
    p["materials"] = w / "materials.json"
    extract = ["field", "extract", str(p["field"]), "--robot", "maraba-i", "--state", "dry"]
    extract += ["--surfaces", str(p["field"] / "surfaces.geojson"), "--out", str(p["physics"])]
    _ok([*extract, "--run-out", str(p["field_run"])])
    _ok(["field", "calibrate", str(p["physics"]), "--out", str(p["materials"])])
    export = ["sim", "export", str(p["field"]), "--out", str(p["field_scene"])]
    _ok([*export, "--surface", "surulmus", "--materials", str(p["materials"])])
    return p


def _catalog(chain) -> list[dict]:
    return json.loads((chain["scenarios"] / "catalog.json").read_text())["scenarios"]


def _pick(chain, **want) -> tuple[dict, object]:
    """First scenario whose variation and task match ``want``."""
    for row in _catalog(chain):
        s = read_scenario(chain["scenarios"] / row["file"])
        v = s.variation
        got = {
            "state": v.surface_state,
            "obstacles": v.obstacle_set,
            "gnss": v.gnss,
            "task": s.task.name,
        }
        if all(got[k] == val for k, val in want.items()):
            return row, s
    raise AssertionError(f"no scenario with {want}")


def test_demo_scene_scenarios_and_score(chain, tmp_path):
    from orchados_pipeline.sim.drive import corridor_path, spawn_xy

    scene = read_scene(chain["scene"])
    assert len(scene.trees) == 70 and scene.source.kind == "scan"
    assert scene.georef is None and scene.ground.state == "dry"
    assert (chain["scene"] / "gazebo" / "world.sdf").is_file()
    if "usd" in FORMATS:
        assert (chain["scene"] / "usd" / "scene.usda").is_file()
    rows = _catalog(chain)
    assert len(rows) == 200 and len({r["scenario_id"] for r in rows}) == 200
    row, scenario = _pick(chain, state="dry", obstacles="clear", gnss="rtk_fixed", task="mow")
    world = ET.parse(chain["scenarios"] / row["world"]).getroot()
    assert "model://orchard_ground_dry" in [u.text for u in world.iter("uri")]

    # A hand-made run: the corridor path at 0.5 m/s, sampled at 10 Hz, tool on.
    xy = np.array([spawn_xy(scene), *corridor_path(scene)])
    seg = np.hypot(*np.diff(xy, axis=0).T)
    s = np.r_[0.0, np.cumsum(seg)]
    q = np.arange(0.0, s[-1], 0.05)
    x, y = np.interp(q, s, xy[:, 0]), np.interp(q, s, xy[:, 1])
    run = SimRun(
        run_id="hand-made",
        source="gazebo",
        robot_model="probe_robot",
        scene_id=scene.scene_id,
        scenario_id=scenario.scenario_id,
        samples=RunSamples(
            t_s=(q / 0.5).tolist(),
            x=x.tolist(),
            y=y.tolist(),
            v_ground_mps=[0.5] * len(q),
            power_w=[40.0] * len(q),
            tool_on=[True] * len(q),
        ),
    )
    run_path = write_run(run, tmp_path / "run.json")
    report_path = tmp_path / "score.json"
    code = main(
        [
            "scenario",
            "score",
            str(chain["scenarios"] / row["file"]),
            str(run_path),
            "--scene",
            str(chain["scene"]),
            "--out",
            str(report_path),
        ]
    )
    report = ScoreReport.read(report_path)
    assert code == (0 if report.passed else 2)
    assert report.scenario_id == scenario.scenario_id and report.scene_id == scene.scene_id
    # The corridor path with a 0.5 m tool covers only the mid-lines of the corridors.
    assert 0.01 < report.metrics.coverage_ratio < 1.0
    assert "coverage" in report.failures
    assert not any(report.metrics.contacts.values())


def test_field_calibration_follows_into_the_scene(chain):
    cal = load_materials(chain["materials"])
    assert cal.calibrated
    assert cal.source_of("surulmus", "dry", "rolling_resistance").source == "field"
    scene = read_scene(chain["field_scene"])
    assert scene.materials_calibrated and scene.materials_version == cal.version
    assert scene.ground.surface_class == "surulmus" and scene.trees == []
    assert scene.source.session_id == chain["field"].name
    used = load_materials(chain["field_scene"] / "materials.json")
    assert used.values("surulmus", "dry") == cal.values("surulmus", "dry")
    sdf = ET.parse(chain["field_scene"] / "gazebo/models/orchard_ground_dry/model.sdf")
    mu = float(next(sdf.getroot().iter("mu")).text)
    assert mu == pytest.approx(cal.values("surulmus", "dry").mu)
    # The scene is in the field run's frame: the robot starts at the entry.
    run = read_run(chain["field_run"])
    assert scene.labels.entry == pytest.approx((run.samples.x[0], run.samples.y[0]), abs=0.05)


def test_field_run_validated_against_itself_into_a_scene(chain, tmp_path):
    scene_dir = tmp_path / "field_scene"
    shutil.copytree(chain["field_scene"], scene_dir)
    before = read_scene(scene_dir)
    args = ["field", "validate", "--field", str(chain["field_run"]), "--sim"]
    _ok([*args, str(chain["field_run"]), "--scene", str(scene_dir), "--state", "dry"])
    after = read_scene(scene_dir)
    assert after.validation == "validation.json" and after.scene_id == before.scene_id
    card = json.loads((scene_dir / "validation.json").read_text())
    assert card["scene_id"] == before.scene_id
    assert all(m["abs_diff"] == 0 for m in card["metrics"].values())


def test_derived_session_becomes_a_derived_scene(tmp_path):
    session, scene_dir = tmp_path / "derived", tmp_path / "derived_scene"
    _ok(["scenario", "derive", str(session), "--seed", "1"])
    _ok(["sim", "export", str(session), "--out", str(scene_dir), "--derived"])
    scene = read_scene(scene_dir)
    assert scene.source.kind == "derived" and scene.source.derived_seed == 1
    assert scene.source.distributions_version == "distributions-v0"
    assert len(scene.trees) > 0


@needs_gz
@pytest.mark.gazebo
def test_gazebo_demo_scene_and_variant_are_driven_and_scored(chain, tmp_path):
    scene = read_scene(chain["scene"])
    row, scenario = _pick(chain, state="dry", obstacles="clear", gnss="rtk_fixed", task="mow")
    run = tmp_path / "demo_run.json"
    _ok(["sim", "drive", str(chain["scene"]), "--out", str(run), "--timeout", "150"])
    r = read_run(run)
    assert r.scene_id == scene.scene_id and len(r.samples.t_s) > 100
    assert r.path_length_m() > 5.0
    report = tmp_path / "demo_score.json"
    score = ["scenario", "score", str(chain["scenarios"] / row["file"]), str(run)]
    assert main([*score, "--scene", str(chain["scene"]), "--out", str(report)]) in (0, 2)
    assert ScoreReport.read(report).metrics.coverage_ratio > 0

    vrow, variant = _pick(chain, state="wet", obstacles="debris", gnss="rtk_fixed", task="mow")
    vrun = tmp_path / "variant_run.json"
    world = chain["scenarios"] / vrow["world"]
    drive = ["sim", "drive", str(chain["scene"]), "--world", str(world), "--out", str(vrun)]
    _ok([*drive, "--timeout", "150"])
    assert len(read_run(vrun).samples.t_s) > 100
    vreport = tmp_path / "variant_score.json"
    score = ["scenario", "score", str(chain["scenarios"] / vrow["file"]), str(vrun)]
    assert main([*score, "--scene", str(chain["scene"]), "--out", str(vreport)]) in (0, 2)
    assert ScoreReport.read(vreport).scenario_id == variant.scenario_id


@needs_gz
@pytest.mark.gazebo
def test_gazebo_replay_of_the_field_run_gives_a_validation_card(chain, tmp_path):
    scene_dir = tmp_path / "field_scene"
    shutil.copytree(chain["field_scene"], scene_dir)
    sim = tmp_path / "replay.json"
    drive = ["sim", "drive", str(scene_dir), "--out", str(sim), "--replay"]
    _ok([*drive, str(chain["field_run"]), "--timeout", "400"])
    field, replay = read_run(chain["field_run"]), read_run(sim)
    assert any("completed: True" in n for n in replay.notes)
    assert replay.duration_s == pytest.approx(field.duration_s, abs=1.0)
    args = ["field", "validate", "--field", str(chain["field_run"]), "--sim", str(sim)]
    _ok([*args, "--scene", str(scene_dir), "--state", "dry"])
    assert read_scene(scene_dir).validation == "validation.json"
    card = json.loads((scene_dir / "validation.json").read_text())
    assert card["sim_run_id"] == replay.run_id and card["field_run_id"] == field.run_id
    # Open-loop replay of the wheel commands: no slip in the sim, so the paths drift
    # apart in the turns; the card reports it, it is not a pass/fail gate.
    assert 0 <= card["metrics"]["path_rms_m"]["sim"] < 5.0
    assert card["metrics"]["jam_count"]["field"] == 1
