"""Scenario conditions of the reference harness (sim/conditions.py), without Gazebo."""

from __future__ import annotations

import argparse
import json
import math

import numpy as np
import pytest

from orchados_pipeline.sim.conditions import (
    GnssModel,
    ProbePolicy,
    crown_discs,
    in_window,
    link_up,
    load_gnss_params,
    scenario_seed,
    under_canopy,
)
from orchados_pipeline.sim.drive import pure_pursuit
from orchados_pipeline.sim.run_log import RunEvent, RunSamples, SimRun, read_run, write_run

from .conftest import make_tiny_scene

P = load_gnss_params()


def _errors(model: GnssModel, ts, x=0.0, y=0.0):
    out = [model.step(float(t), x, y) for t in ts]
    e = np.array([[a - x, b - y] for a, b, _ in out])
    return e, [q for _, _, q in out]


def test_params_are_marked_as_guesses():
    assert P.version == "gnss-sim-v1"
    assert any("guess" in n for n in P.notes)


def test_seeded_determinism():
    ts = np.arange(0, 60, 0.1)
    a, _ = _errors(GnssModel("rtk_lost", P, 7, window=(10, 40)), ts)
    b, _ = _errors(GnssModel("rtk_lost", P, 7, window=(10, 40)), ts)
    c, _ = _errors(GnssModel("rtk_lost", P, 8, window=(10, 40)), ts)
    assert np.array_equal(a, b)
    assert not np.array_equal(a, c)
    assert scenario_seed("ffffffffffffffff") == 2**32 - 1


def test_rtk_fixed_sigma():
    e, q = _errors(GnssModel("rtk_fixed", P, 1), np.arange(0, 2000, 0.1))
    assert set(q) == {"fixed"}
    assert e.std(axis=0) == pytest.approx([P.fixed_sigma_m] * 2, rel=0.05)
    assert abs(e.mean()) < 0.002


def test_rtk_lost_window_boundaries_and_cap():
    m = GnssModel("rtk_lost", P, 3, window=(10.0, 400.0))
    ts = np.arange(0, 420, 0.1)
    e, q = _errors(m, ts)
    q = np.array(q)
    inside = (ts >= 10.0 - 1e-9) & (ts < 400.0 - 1e-9)
    assert (q[inside] == "float").all() and (q[~inside] == "fixed").all()
    assert in_window(10.0, (10.0, 20.0)) and not in_window(20.0, (10.0, 20.0))
    norm = np.hypot(*e.T)
    # Outside the window: centimetre noise.
    assert norm[~inside].max() < 6 * P.fixed_sigma_m
    # Inside: the bias grows at about the drift rate, never above the cap (+ white noise).
    first = (ts >= 10.0) & (ts < 15.0)
    assert np.median(norm[first]) < 1.0
    later = inside & (ts > 100)
    assert np.median(norm[later]) > 0.5
    assert norm[inside].max() < P.float_cap_m + 5 * P.float_sigma_m
    # The bias itself stays within the cap.
    assert float(np.linalg.norm(m._bias)) <= P.float_cap_m + 1e-9


def test_rtk_lost_without_window_is_fixed():
    _, q = _errors(GnssModel("rtk_lost", P, 3, window=None), np.arange(0, 10, 0.1))
    assert set(q) == {"fixed"}


def test_canopy_proximity():
    scene, _, _ = make_tiny_scene()  # t1 crown diameter 1.6 m at (4, 4); t2 without crown
    discs = crown_discs(scene, default_radius_m=2.0)
    assert discs.tolist() == [[4.0, 4.0, 0.8], [9.0, 4.0, 2.0]]
    assert under_canopy(discs, 4.5, 4.0)
    assert not under_canopy(discs, 4.0, 5.0)  # 1 m from t1: outside its 0.8 m crown
    assert under_canopy(discs, 9.0, 5.9)  # t2 by the default radius
    assert not under_canopy(discs, 6.5, 4.0)
    assert not under_canopy(np.empty((0, 3)), 0.0, 0.0)


def test_canopy_degraded_noise_and_multipath():
    scene, _, _ = make_tiny_scene()
    m = GnssModel("canopy_degraded", P, 11, discs=crown_discs(scene, 2.0))
    ts = np.arange(0, 3000, 0.1)
    e, q = _errors(m, ts, x=9.0, y=4.0)  # under t2
    assert set(q) == {"degraded"}
    norm = np.hypot(*e.T)
    assert np.median(norm) == pytest.approx(P.canopy_sigma_m * math.sqrt(2 * math.log(2)), rel=0.2)
    # Jumps: some samples sit about a jump away; jumps are rare.
    far = norm > P.multipath_jump_m * 0.6
    assert 0.0 < far.mean() < 0.3
    e2, q2 = _errors(m, np.arange(3000, 3010, 0.1), x=6.5, y=4.0)
    assert set(q2) == {"fixed"} and np.hypot(*e2.T).max() < 6 * P.fixed_sigma_m


def test_for_scenario_uses_scenario_seed_and_window(tmp_path):
    from orchados_pipeline.scenario.models import Scenario

    scene, _, _ = make_tiny_scene()
    s = _scenario(Scenario, scene, gnss="rtk_lost", window=(5.0, 9.0))
    m = GnssModel.for_scenario(s, scene)
    assert m.mode == "rtk_lost" and m.window == (5.0, 9.0) and len(m.discs) == 2
    assert m.quality(6.0, 0, 0) == "float" and m.quality(9.0, 0, 0) == "fixed"


def _scenario(Scenario, scene, gnss="rtk_fixed", window=None, drops=(), limit=60.0):
    return Scenario.build(
        scene_id=scene.scene_id,
        scene_kind="scan",
        season=scene.season,
        variation={
            "surface_state": "dry",
            "local_time": "09:00",
            "date": "2026-06-21",
            "gnss": gnss,
            "gnss_window_s": window,
            "link_drops": list(drops),
        },
        task={"kind": "area_coverage", "name": "mow", "time_limit_s": limit},
    )


# --- policy ------------------------------------------------------------------------


def _kinematic(policy: ProbePolicy, drops, gnss_window=None, t_end=40.0, dt=0.1):
    """Drive a straight 30 m path with pure pursuit; returns (t, speed) per step."""
    path = [(0.0, 0.0), (30.0, 0.0)]
    x, y, yaw, idx, v_now = 0.0, 0.0, 0.0, 0, 0.0
    ts, vs = [], []
    accel = 1.0  # m/s^2, deceleration of the drive
    for k in range(int(t_end / dt)):
        t = k * dt
        q = "float" if in_window(t, gnss_window) else "fixed"
        v, w, nxt = pure_pursuit((x, y, yaw), path, index=idx)
        cv, cw = policy.command(t, v, w, link_up(t, drops), q)
        if policy.holding is None:
            idx = nxt
        v_now += float(np.clip(cv - v_now, -accel * dt, accel * dt))
        x += v_now * math.cos(yaw) * dt
        yaw += cw * dt
        ts.append(t)
        vs.append(v_now)
    return np.array(ts), np.array(vs), x


def test_stop_policy_stops_within_a_second_and_resumes():
    pol = ProbePolicy()
    t, v, x_end = _kinematic(pol, drops=[(5.0, 12.0)])
    stopped = t[(t >= 5.0) & (v <= 0.05)]
    assert stopped.min() - 5.0 <= 1.0
    hold = (t >= 6.0) & (t < 12.0)
    assert (v[hold] <= 0.05).all()
    assert v[(t > 14.0) & (t < 20.0)].min() > 0.4  # resumed
    assert x_end > 10.0
    types = [(e.type, e.data.get("reason")) for e in pol.events]
    assert types == [("link_lost", None), ("stop", "link_lost"), ("link_restored", None)]
    assert pol.events[0].t_s == pytest.approx(5.0) and pol.events[2].t_s == pytest.approx(12.0)


def test_continue_policy_keeps_speed():
    pol = ProbePolicy(link_policy="continue", gnss_policy="continue")
    t, v, _ = _kinematic(pol, drops=[(5.0, 12.0)], gnss_window=(15.0, 20.0))
    assert v[(t >= 6.0) & (t < 20.0)].min() > 0.45
    kinds = [e.type for e in pol.events]
    assert kinds == ["link_lost", "link_restored", "gnss_degraded", "gnss_restored"]
    assert pol.events[2].data == {"quality": "float"}


def test_gnss_stop_policy_holds_while_not_fixed():
    pol = ProbePolicy(link_policy="continue")
    t, v, _ = _kinematic(pol, drops=[], gnss_window=(5.0, 10.0))
    assert (v[(t >= 6.0) & (t < 10.0)] <= 0.05).all()
    assert v[(t > 12.0) & (t < 20.0)].min() > 0.4
    assert ("stop", "gnss_float") in [(e.type, e.data.get("reason")) for e in pol.events]


def test_link_up():
    assert link_up(4.99, [(5.0, 6.0)]) and not link_up(5.0, [(5.0, 6.0)])
    assert link_up(6.0, [(5.0, 6.0)]) and link_up(1.0, [])


# --- run log -----------------------------------------------------------------------


def _run(**extra) -> SimRun:
    return SimRun(
        run_id="r",
        source="gazebo",
        robot_model="probe_robot",
        samples=RunSamples(t_s=[0.0, 0.1, 0.2], x=[0.0, 0.1, 0.2], y=[0.0] * 3, **extra),
        events=[RunEvent(t_s=0.1, type="gnss_degraded", data={"quality": "float"})]
        if extra
        else [],
    )


def test_run_log_round_trip_with_and_without_gnss_columns(tmp_path):
    with_cols = _run(est_x=[0.01, 0.12, 0.5], est_y=[0.0, 0.0, 0.3], gnss_quality=["fixed"] * 3)
    back = read_run(write_run(with_cols, tmp_path / "a.json"))
    assert back == with_cols
    plain = _run()
    back = read_run(write_run(plain, tmp_path / "b.json"))
    assert back.samples.est_x is None and back.samples.gnss_quality is None
    with pytest.raises(ValueError):
        _run(est_x=[0.0], est_y=[0.0, 0.0, 0.0])
    with pytest.raises(ValueError):
        _run(gnss_quality=["fixed", "lost", "fixed"])


def test_old_run_json_still_loads(tmp_path):
    old = {
        "schema": "orchados.sim_run/1",
        "run_id": "old",
        "source": "field",
        "robot_model": "maraba-i",
        "samples": {"t_s": [0.0, 1.0], "x": [0.0, 1.0], "y": [0.0, 0.0], "power_w": [5, 6]},
        "events": [{"t_s": 0.5, "type": "link_lost", "data": {}}],
        "notes": [],
    }
    p = tmp_path / "old.json"
    p.write_text(json.dumps(old))
    run = read_run(p)
    assert run.samples.est_x is None and run.events[0].type == "link_lost"


# --- CLI ---------------------------------------------------------------------------


def _args(**kw):
    base = {
        "world": None,
        "scenario": None,
        "replay": None,
        "gnss_policy": "stop",
        "link_policy": "stop",
    }
    return argparse.Namespace(**{**base, **kw})


def test_cli_drive_options(tmp_path):
    from orchados_pipeline.scenario.models import Scenario, write_scenario
    from orchados_pipeline.sim.cli import drive_options

    assert drive_options(_args()) == (None, None)
    with pytest.raises(SystemExit, match="need --scenario"):
        drive_options(_args(link_policy="continue"))
    scene, _, _ = make_tiny_scene()
    s = _scenario(Scenario, scene, drops=[(1.0, 2.0)])
    f = write_scenario(s, tmp_path / "out" / "scenarios" / f"{s.scenario_id}.json")
    with pytest.raises(SystemExit, match="cannot be combined"):
        drive_options(_args(scenario=str(f), replay="run.json"))
    with pytest.raises(SystemExit, match="give --world"):
        drive_options(_args(scenario=str(f)))
    world = tmp_path / "out" / "worlds" / s.scenario_id / "world.sdf"
    world.parent.mkdir(parents=True)
    world.write_text("<sdf/>")
    w, got = drive_options(_args(scenario=str(f)))
    assert w == world.resolve() and got.scenario_id == s.scenario_id
    w, _ = drive_options(_args(scenario=str(f), world="other.sdf"))
    assert str(w) == "other.sdf"


def test_cli_parses_drive_flags():
    from orchados_pipeline.sim.cli import add_parser

    parser = argparse.ArgumentParser()
    add_parser(parser.add_subparsers(dest="command"))
    a = parser.parse_args(
        [
            "sim",
            "drive",
            "s",
            "--out",
            "r.json",
            "--scenario",
            "x.json",
            "--link-policy",
            "continue",
        ]
    )
    assert (a.scenario, a.link_policy, a.gnss_policy) == ("x.json", "continue", "stop")


def test_drive_rejects_replay_with_scenario_and_wrong_scene(tmp_path):
    from orchados_pipeline.scenario.models import Scenario
    from orchados_pipeline.sim.drive import drive_gazebo
    from orchados_pipeline.sim.scene import write_scene

    scene, _, _ = make_tiny_scene()
    write_scene(scene, tmp_path / "scene")
    s = _scenario(Scenario, scene)
    with pytest.raises(ValueError, match="replay"):
        drive_gazebo(tmp_path / "scene", tmp_path / "r.json", scenario=s, replay=_run())
    other = scene.model_copy(update={"scene_id": "fedcba9876543210"})
    s2 = _scenario(Scenario, other)
    with pytest.raises(ValueError, match="is for scene"):
        drive_gazebo(tmp_path / "scene", tmp_path / "r.json", scenario=s2)


def test_cli_summary_line():
    from orchados_pipeline.sim.cli import summary

    run = _run(est_x=[0.0, 0.1, 0.2], est_y=[0.0, 0.0, 0.0], gnss_quality=["fixed"] * 3)
    run.scenario_id = "0" * 16
    line = summary(run)
    assert "gnss_degraded 1" in line and "p95 0.000 m" in line
