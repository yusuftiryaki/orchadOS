import math
import warnings

import numpy as np
import pytest

from orchados_pipeline.field.extract import (
    FieldParams,
    FieldPhysics,
    extract,
    read_physics,
    segment_table,
    write_physics,
)
from orchados_pipeline.field.models import FieldTruth, read_zones
from orchados_pipeline.field.run import load_field_run, to_sim_run
from orchados_pipeline.field.synth import write_field_session
from orchados_pipeline.geo import LocalFrame
from orchados_pipeline.models import read_model

from .conftest import small_params


def _zones(session, fr):
    return read_zones(session / "surfaces.geojson", LocalFrame(fr.origin[0], fr.origin[1]))


@pytest.fixture(scope="module")
def default_run(field_session, robot):
    return load_field_run(field_session, robot)


@pytest.fixture(scope="module")
def default_physics(field_session, robot, default_run):
    return extract(default_run, robot, _zones(field_session, default_run), "dry", FieldParams())


def _in_truth_frame(origin, x, y, truth):
    lat, lon = LocalFrame(origin[0], origin[1]).to_latlon(x, y)
    e, n = LocalFrame(truth.origin[0], truth.origin[1]).to_en(lat, lon)
    return float(e), float(n)


def _finite_or_none(fp: FieldPhysics):
    for stats in fp.classes.values():
        for k, v in stats.model_dump().items():
            if isinstance(v, float):
                assert math.isfinite(v), k


def test_field_run_is_aligned_at_10_hz(default_run, field_session):
    fr = default_run
    dt = np.diff(fr.t_gps_ns) / 1e9
    assert np.allclose(dt, 0.1)
    n = len(fr.t_gps_ns)
    for col in ("x", "y", "z", "v_ground", "v_wheel_left", "power_w", "accel_z", "pitch"):
        assert len(getattr(fr, col)) == n
    assert fr.gnss_ok.mean() > 0.99
    assert fr.warnings == []
    assert [e.type for e in fr.events] == ["jam", "jam"]
    assert fr.session_id == "field-run"
    # The run's frame starts at the first trajectory point (antenna height included).
    truth = read_model(FieldTruth, field_session / "field_truth.json")
    assert fr.origin[:2] == pytest.approx(truth.origin[:2], abs=1e-4)
    assert abs(fr.x[0]) < 0.1 and abs(fr.y[0]) < 0.1
    assert np.nanmax(fr.x) - np.nanmin(fr.x) < 40


def test_per_zone_values_match_truth(default_physics, field_session):
    fp = default_physics
    truth = read_model(FieldTruth, field_session / "field_truth.json")
    assert fp.method == "field-physics-v1" and fp.robot_model == "maraba-i"
    assert fp.segments_used > 1000
    for tz in truth.zones:
        c = fp.classes[tz.zone.surface]
        t = tz.truth
        assert abs(c.slip_p50 - t.slip_at_nominal) < 0.02, (tz.zone.surface, c.slip_p50)
        assert abs(c.rolling_resistance_p50 - t.rolling_resistance) < 0.2 * t.rolling_resistance
        assert abs(c.roughness_rms_m_p50 - t.roughness_rms_m) < 0.3 * t.roughness_rms_m
        assert abs(c.pitch_bias_deg_p50) < 1.0
        assert c.energy_wh_per_m_p50 > 0
    # The jam's spinning wheels give the friction limit of the surulmus zone.
    s = fp.classes["surulmus"]
    assert s.n_high_slip >= 1 and abs(s.traction_ratio_at_high_slip_p50 - 0.6) < 0.1
    _finite_or_none(fp)


def test_jam_reported_once_near_truth(default_physics, field_session):
    truth = read_model(FieldTruth, field_session / "field_truth.json")
    jams = default_physics.jams
    assert len(jams) == 1
    j, tj = jams[0], truth.jams[0]
    x, y = _in_truth_frame(default_physics.origin, j.x, j.y, truth)
    assert math.hypot(x - tj.x, y - tj.y) < 2.0
    assert j.source == "event" and abs(j.duration_s - tj.duration_s) < 1.0


def test_jam_detected_without_events(field_session, robot):
    fr = load_field_run(field_session, robot, topics={"events": "/not/recorded"})
    assert fr.events == [] and any("events" in w for w in fr.warnings)
    fp = extract(fr, robot, _zones(field_session, fr), "dry", FieldParams())
    truth = read_model(FieldTruth, field_session / "field_truth.json")
    assert len(fp.jams) == 1 and fp.jams[0].source == "detected"
    x, y = _in_truth_frame(fp.origin, fp.jams[0].x, fp.jams[0].y, truth)
    assert math.hypot(x - truth.jams[0].x, y - truth.jams[0].y) < 2.0


def test_gaps_are_skipped_without_nan(tmp_path, robot):
    s = write_field_session(
        tmp_path / "gaps",
        small_params(gnss_gaps_s=[(100.0, 120.0)], missing_wheel_s=[(200.0, 210.0)]),
        robot,
    )
    fr = load_field_run(s, robot)
    assert not fr.gnss_ok[(fr.t_s > 101) & (fr.t_s < 119)].any()
    assert np.isnan(fr.v_wheel_left[(fr.t_s > 201) & (fr.t_s < 209)]).all()
    fp = extract(fr, robot, _zones(s, fr), "dry", FieldParams())
    assert fp.skipped["gnss"] >= 18
    assert fp.skipped["missing_data"] >= 8
    seg = segment_table(fr, robot, _zones(s, fr), FieldParams())
    used = seg["used"]
    t0 = seg["t0_s"]
    assert not used[(t0 > 99.5) & (t0 < 120)].any()
    assert not used[(t0 > 199.5) & (t0 < 210)].any()
    _finite_or_none(fp)


def test_missing_battery_topic_keeps_slip(field_session, robot):
    fr = load_field_run(field_session, robot, topics={"battery": "/not/recorded"})
    assert np.isnan(fr.power_w).all() and any("battery" in w for w in fr.warnings)
    fp = extract(fr, robot, _zones(field_session, fr), "dry", FieldParams())
    c = fp.classes["kirac_tasli"]
    assert abs(c.slip_p50 - 0.03) < 0.02
    assert c.rolling_resistance_p50 is None and c.energy_wh_per_m_p50 is None
    _finite_or_none(fp)


def test_standing_still_gives_no_segments(tmp_path, robot):
    s = write_field_session(tmp_path / "still", small_params(standstills_s=[(100.0, 120.0)]), robot)
    fr = load_field_run(s, robot)
    with warnings.catch_warnings():
        warnings.simplefilter("error")  # no division or empty-slice warnings
        seg = segment_table(fr, robot, _zones(s, fr), FieldParams())
        fp = extract(fr, robot, _zones(s, fr), "dry", FieldParams())
    t0 = seg["t0_s"]
    window = (t0 > 101) & (t0 < 219)
    assert window.sum() >= 115
    assert not seg["used"][window].any()
    assert fp.skipped["slow"] >= 115
    assert fp.jams == [] or all(abs(j.duration_s) < 30 for j in fp.jams)


def test_single_surface_and_round_trip(tmp_path, default_run, robot):
    fp = extract(default_run, robot, "otlu", "wet", FieldParams())
    assert set(fp.classes) == {"otlu"} and fp.state == "wet"
    p = write_physics(fp, tmp_path / "field_physics.json")
    assert read_physics(p) == fp


def test_to_sim_run(default_run):
    run = to_sim_run(default_run, None)
    assert run.source == "field" and run.robot_model == "maraba-i"
    assert run.session_id == "field-run"
    assert len(run.samples.t_s) == len(default_run.t_gps_ns)
    assert run.samples.t_s[0] == 0.0
    assert [e.type for e in run.events] == ["jam", "jam"]
    # Another origin 10 m east: x shifts by -10 m.
    lat, lon = LocalFrame(*default_run.origin[:2]).to_latlon(10.0, 0.0)
    moved = to_sim_run(default_run, (float(lat), float(lon), default_run.origin[2]))
    k = len(run.samples.x) // 2
    assert moved.samples.x[k] == pytest.approx(run.samples.x[k] - 10.0, abs=1e-3)
    assert moved.samples.y[k] == pytest.approx(run.samples.y[k], abs=1e-3)
