import json
import math

import numpy as np
import pytest

from orchados_pipeline.cli import main
from orchados_pipeline.field.calibrate import calibrate
from orchados_pipeline.field.extract import FieldParams, extract
from orchados_pipeline.field.models import read_zones
from orchados_pipeline.field.run import load_field_run, to_sim_run
from orchados_pipeline.field.validate import ValidationCard, validate
from orchados_pipeline.geo import LocalFrame
from orchados_pipeline.models import Producer
from orchados_pipeline.sim.materials import default_materials, load_materials
from orchados_pipeline.sim.run_log import RunSamples, SimRun, read_run
from orchados_pipeline.sim.scene import Extent, Ground, Labels, SceneManifest, SceneSource, Sun


@pytest.fixture(scope="module")
def field_run(field_session, robot):
    return load_field_run(field_session, robot)


@pytest.fixture(scope="module")
def physics(field_session, robot, field_run):
    zones = read_zones(field_session / "surfaces.geojson", LocalFrame(*field_run.origin[:2]))
    return extract(field_run, robot, zones, "dry", FieldParams())


def test_calibrate_replaces_measured_values(physics):
    base = default_materials()
    cal = calibrate(base, [physics])
    v = cal.values("surulmus", "dry")
    assert abs(v.rolling_resistance - 0.15) < 0.2 * 0.15
    assert abs(cal.values("kirac_tasli", "dry").rolling_resistance - 0.06) < 0.2 * 0.06
    assert abs(v.roughness_rms_m - 0.04) < 0.3 * 0.04
    src = cal.source_of("surulmus", "dry", "rolling_resistance")
    assert src.source == "field" and src.method == "field-physics-v1"
    assert src.runs == ["field-run"] and src.n >= 30
    # One jam gives too few high-slip segments for friction: mu stays the default.
    assert v.mu == base.values("surulmus", "dry").mu
    assert cal.source_of("surulmus", "dry", "mu").source == "default"
    # Classes and states without data keep defaults and default provenance.
    assert cal.values("otlu", "dry") == base.values("otlu", "dry")
    assert cal.values("surulmus", "wet") == base.values("surulmus", "wet")
    assert cal.source_of("otlu", "dry", "rolling_resistance").source == "default"
    assert cal.calibrated and cal.version != base.version
    assert cal.version.startswith("materials-") and cal.version == cal.content_version()
    assert any("default" in n for n in cal.notes)


def test_calibrate_needs_enough_segments(physics):
    base = default_materials()
    assert calibrate(base, [physics], min_segments=100_000) == base


def test_friction_from_high_slip_segments(physics):
    many = physics.model_copy(deep=True)
    many.classes["surulmus"].n_high_slip = 12
    cal = calibrate(default_materials(), [many])
    v = cal.values("surulmus", "dry")
    assert v.mu == pytest.approx(physics.classes["surulmus"].traction_ratio_at_high_slip_p50)
    assert v.mu2 == v.mu
    assert cal.source_of("surulmus", "dry", "mu").source == "field"


def _shifted(run: SimRun, d: float) -> SimRun:
    """The same run d metres to the left of its heading."""
    yaw = run.samples.array("yaw_rad")
    x = run.samples.array("x") - d * np.sin(yaw)
    y = run.samples.array("y") + d * np.cos(yaw)
    samples = run.samples.model_copy(update={"x": x.tolist(), "y": y.tolist()})
    return run.model_copy(update={"samples": samples, "run_id": "shifted", "source": "gazebo"})


def _scene() -> SceneManifest:
    return SceneManifest(
        scene_id="scene-1",
        method="sim-scene-v1",
        producer=Producer(pipeline="orchados-pipeline", version="0", params_hash="x", stage="sim"),
        source=SceneSource(
            kind="scan", session_id="field-run", parcel_id="p", registration_method="synthetic"
        ),
        season="autumn",
        extent=Extent(min_x=0, min_y=0, max_x=40, max_y=30),
        ground=Ground(meshes={"dry": "g.obj"}, cell_m=0.5, z_min=0, z_max=1, surface_class="otlu"),
        trees=[],
        labels=Labels(),
        materials_version="materials-abcd1234",
        materials_calibrated=True,
        sun=Sun(time_utc="2026-11-20T09:00:00Z", azimuth_deg=150, elevation_deg=30),
        formats=["sdf"],
    )


def test_validation_against_itself_and_a_shifted_copy(field_run):
    run = to_sim_run(field_run, None)
    card = validate(run, run, _scene(), "dry")
    assert isinstance(card, ValidationCard)
    assert card.scene_id == "scene-1" and card.session_id == "field-run"
    assert card.surface_classes == ["otlu"] and card.materials_version == "materials-abcd1234"
    assert set(card.metrics) == {
        "path_rms_m",
        "slip_p50",
        "energy_wh_per_m",
        "jam_count",
        "duration_s",
    }
    assert card.metrics["path_rms_m"].sim == 0
    assert card.metrics["jam_count"].field == 1
    for name, m in card.metrics.items():
        assert m.abs_diff == 0 and m.rel_diff in (0, None), name

    shifted = validate(run, _shifted(run, 0.3), None, "dry")
    assert shifted.metrics["path_rms_m"].sim == pytest.approx(0.3, abs=0.02)
    assert shifted.scene_id is None


def test_validation_without_power_skips_energy(field_run):
    run = to_sim_run(field_run, None)
    sim = run.model_copy(
        update={"samples": run.samples.model_copy(update={"power_w": None}), "source": "gazebo"}
    )
    card = validate(run, sim, None, "wet")
    assert "energy_wh_per_m" not in card.metrics and card.state == "wet"
    assert any("power" in n for n in card.notes)


def test_validation_of_tiny_runs():
    a = SimRun(
        run_id="a",
        source="field",
        robot_model="maraba-i",
        samples=RunSamples(t_s=[0, 1, 2], x=[0, 1, 2], y=[0, 0, 0]),
    )
    b = a.model_copy(update={"source": "gazebo", "run_id": "b"})
    card = validate(a, b, None, "dry")
    assert card.metrics["path_rms_m"].sim == 0
    assert card.metrics["duration_s"].field == 2
    assert "slip_p50" not in card.metrics


def test_cli_chain(tmp_path, capsys):
    session = tmp_path / "cli-run"
    assert main(["field", "synth", str(session), "--height", "8", "--jam", "30,4"]) == 0
    phys = tmp_path / "field_physics.json"
    run_out = tmp_path / "field_run.json"
    args = ["field", "extract", str(session), "--robot", "maraba-i", "--state", "dry"]
    args += ["--surfaces", str(session / "surfaces.geojson"), "--out", str(phys)]
    assert main([*args, "--run-out", str(run_out)]) == 0
    body = json.loads(phys.read_text())
    assert body["schema"] == "orchados.field_physics/1" and body["segments_used"] > 100
    mats = tmp_path / "materials.json"
    assert main(["field", "calibrate", str(phys), "--out", str(mats)]) == 0
    cal = load_materials(mats)
    assert cal.calibrated
    assert cal.source_of("surulmus", "dry", "rolling_resistance").source == "field"
    run = read_run(run_out)
    assert run.source == "field" and math.isfinite(run.path_length_m())
    card = tmp_path / "validation.json"
    assert (
        main(
            [
                "field",
                "validate",
                "--field",
                str(run_out),
                "--sim",
                str(run_out),
                "--state",
                "dry",
                "--out",
                str(card),
            ]
        )
        == 0
    )
    assert json.loads(card.read_text())["schema"] == "orchados.sim_validation/1"
    out = capsys.readouterr().out
    assert "surulmus" in out and "path_rms_m" in out


def test_validate_writes_card_into_scene(field_run, tmp_path, capsys):
    from orchados_pipeline.sim.run_log import write_run
    from orchados_pipeline.sim.scene import read_scene, write_scene

    scene_dir = tmp_path / "scene"
    write_scene(_scene(), scene_dir / "scene.json")
    before = json.loads((scene_dir / "scene.json").read_text())
    run = to_sim_run(field_run, None)
    field = write_run(run, tmp_path / "field_run.json")
    sim = write_run(
        run.model_copy(update={"run_id": "sim-1", "source": "gazebo", "scene_id": "scene-1"}),
        tmp_path / "sim_run.json",
    )
    args = ["field", "validate", "--field", str(field), "--sim", str(sim), "--state", "dry"]
    assert main([*args, "--scene", str(scene_dir)]) == 0
    assert "validation card ->" in capsys.readouterr().out
    card = ValidationCard.model_validate_json((scene_dir / "validation.json").read_text())
    assert card.scene_id == "scene-1" and card.sim_run_id == "sim-1"
    scene = read_scene(scene_dir)
    assert scene.validation == "validation.json" and scene.scene_id == "scene-1"
    after = json.loads((scene_dir / "scene.json").read_text())
    assert {k: v for k, v in after.items() if k != "validation"} == {
        k: v for k, v in before.items() if k != "validation"
    }
    # Same card again: nothing archived. A different card keeps the old one.
    assert main([*args, "--scene", str(scene_dir / "scene.json")]) == 0
    assert sorted(p.name for p in scene_dir.iterdir()) == ["scene.json", "validation.json"]
    assert main([*args, "--scene", str(scene_dir), "--state", "wet"]) == 0
    archived = sorted(scene_dir.glob("validation-*.json"))
    assert len(archived) == 1 and json.loads(archived[0].read_text())["state"] == "dry"
    assert json.loads((scene_dir / "validation.json").read_text())["state"] == "wet"


def test_validate_refuses_run_from_another_scene(field_run, tmp_path, capsys):
    from orchados_pipeline.sim.run_log import write_run
    from orchados_pipeline.sim.scene import write_scene

    write_scene(_scene(), tmp_path / "scene" / "scene.json")
    run = to_sim_run(field_run, None)
    field = write_run(run, tmp_path / "field_run.json")
    sim = write_run(run.model_copy(update={"scene_id": "other"}), tmp_path / "sim_run.json")
    args = ["field", "validate", "--field", str(field), "--sim", str(sim), "--state", "dry"]
    assert main([*args, "--scene", str(tmp_path / "scene")]) == 2
    assert not (tmp_path / "scene" / "validation.json").exists()
    assert (
        main(["field", "validate", "--field", str(field), "--sim", str(sim), "--state", "dry"]) == 2
    )
