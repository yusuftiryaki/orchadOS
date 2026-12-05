"""Shared simulation contracts: materials, scene manifest, run log."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from orchados_pipeline.models import Producer
from orchados_pipeline.sim.materials import (
    PROPERTIES,
    SURFACE_CLASSES,
    SURFACE_STATES,
    Provenance,
    default_materials,
    load_materials,
    write_materials,
)
from orchados_pipeline.sim.run_log import RunEvent, RunSamples, SimRun, read_run, write_run
from orchados_pipeline.sim.scene import (
    Extent,
    Ground,
    Labels,
    SceneManifest,
    SceneSource,
    SceneTree,
    Sun,
    Trunk,
    read_scene,
    write_scene,
)


def test_default_materials_cover_every_class_and_state():
    m = default_materials()
    assert m.version == "materials-v0" and not m.calibrated
    assert set(m.classes) == set(SURFACE_CLASSES)
    for c in SURFACE_CLASSES:
        for s in SURFACE_STATES:
            v = m.values(c, s)
            assert all(getattr(v, p) >= 0 for p in PROPERTIES)
            assert m.source_of(c, s, "mu").source == "default"
    # wet ground grips less than dry ground
    assert all(m.values(c, "wet").mu < m.values(c, "dry").mu for c in SURFACE_CLASSES)


def test_materials_round_trip_and_content_version(tmp_path):
    m = default_materials()
    p = write_materials(m, tmp_path / "materials.json")
    back = load_materials(p)
    assert back == m and back.content_version() == m.content_version()
    assert load_materials(None) == m
    m2 = m.model_copy(deep=True)
    m2.classes["otlu"].dry.rolling_resistance = 0.2
    m2.provenance["otlu.dry.rolling_resistance"] = Provenance(source="field", n=40, runs=["s1"])
    assert m2.content_version() != m.content_version()
    assert m2.content_version().startswith("materials-")


def test_materials_reject_unknown_class():
    body = default_materials().model_dump(mode="json", by_alias=True)
    body["classes"]["asfalt"] = body["classes"]["yol"]
    with pytest.raises(ValidationError):
        type(default_materials()).model_validate(body)


def _scene() -> SceneManifest:
    return SceneManifest(
        scene_id="abc",
        method="sim-scene-v1",
        producer=Producer(pipeline="orchados-pipeline", version="0", params_hash="x", stage="sim"),
        source=SceneSource(
            kind="scan", session_id="s", parcel_id="p", registration_method="synthetic"
        ),
        season="summer",
        extent=Extent(min_x=0, min_y=0, max_x=10, max_y=8),
        ground=Ground(
            meshes={"dry": "gazebo/models/orchard_ground_dry/meshes/ground.obj"},
            cell_m=0.5,
            z_min=0,
            z_max=1,
            surface_class="kirac_tasli",
        ),
        trees=[
            SceneTree(
                tree_id="t1",
                slot_code="S1-1",
                x=2,
                y=2,
                z=0.1,
                trunk=Trunk(radius_m=0.08, height_m=0.6, source="default"),
                crown=None,
            )
        ],
        labels=Labels(boundary=[(0, 0), (10, 0), (10, 8), (0, 8)], entry=(0, 4)),
        materials_version="materials-v0",
        materials_calibrated=False,
        sun=Sun(time_utc="2026-06-15T09:00:00Z", azimuth_deg=120, elevation_deg=55),
        formats=["sdf"],
    )


def test_scene_round_trip(tmp_path):
    s = _scene()
    write_scene(s, tmp_path / "scene.json")
    assert read_scene(tmp_path) == s
    assert read_scene(tmp_path / "scene.json").georef is None


def _run(**over) -> SimRun:
    samples = RunSamples(t_s=[0, 1, 2], x=[0, 3, 3], y=[0, 0, 4], power_w=[10, 20, 20])
    return SimRun(run_id="r", source="gazebo", robot_model="probe_robot", samples=samples, **over)


def test_run_round_trip_and_path_length(tmp_path):
    r = _run(events=[RunEvent(t_s=1.5, type="contact", data={"with": "trunk:t1"})])
    back = read_run(write_run(r, tmp_path / "run.json"))
    assert back == r
    assert back.duration_s == 2 and back.path_length_m() == pytest.approx(7)
    with pytest.raises(KeyError):
        back.samples.array("v_wheel_mps")


def test_run_rejects_ragged_and_non_increasing_samples():
    with pytest.raises(ValidationError):
        RunSamples(t_s=[0, 1], x=[0, 1, 2], y=[0, 1])
    with pytest.raises(ValidationError):
        RunSamples(t_s=[0, 1, 1], x=[0, 1, 2], y=[0, 1, 2])
