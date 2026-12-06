"""Scoring of runs against scenarios, scoring-v1 (Task Q2)."""

from __future__ import annotations

import numpy as np
import pytest

from orchados_pipeline.scenario.matrix import Matrix, generate
from orchados_pipeline.scenario.models import Obstacle, Scenario
from orchados_pipeline.scenario.score import (
    ScoreReport,
    compare,
    load_thresholds,
    score,
)
from orchados_pipeline.sim.run_log import RunEvent, RunSamples, SimRun
from orchados_pipeline.sim.scene import read_scene

from .conftest import make_scene_dir

RECT = [(0.0, 0.0), (10.0, 0.0), (10.0, 8.0), (0.0, 8.0)]


@pytest.fixture
def small_scene(tmp_path):
    # 10 x 8 m, one tree in the middle, entry on the west edge
    return make_scene_dir(
        tmp_path / "small", width=10, height=8, spacing=8, rows=1, cols=1, entry=(0.0, 4.0)
    )


def _scenario(scene_dir, kind="area_coverage", tool=0.5, drops=(), obstacles=None, **task):
    m = Matrix(link_drops=[list(drops)], tasks=[{"kind": kind, "tool_width_m": tool, **task}])
    (s,) = generate(scene_dir, m)
    if obstacles:
        v = s.variation.model_copy(update={"obstacles": obstacles})
        s = Scenario.build(**s.model_copy(update={"variation": v}).model_dump(by_alias=True))
    return s


def _densify(points, step=0.05):
    out = [np.asarray(points[0], dtype=float)]
    for a, b in zip(points, points[1:], strict=False):
        a, b = np.asarray(a, float), np.asarray(b, float)
        n = max(1, int(np.ceil(np.linalg.norm(b - a) / step)))
        for k in range(1, n + 1):
            out.append(a + (b - a) * k / n)
    return np.array(out)


def _run(xy, scene, v=0.5, events=(), power=None, speeds=None, run_id="r1", **kw):
    xy = np.asarray(xy, dtype=float)
    seg = np.r_[0.0, np.hypot(*np.diff(xy, axis=0).T)]
    if speeds is None:
        t = np.cumsum(seg / v)
    else:
        t = np.arange(len(xy)) * 0.1
    t = t + np.arange(len(t)) * 1e-9  # strictly increasing even when standing still
    samples = RunSamples(
        t_s=t.tolist(),
        x=xy[:, 0].tolist(),
        y=xy[:, 1].tolist(),
        v_ground_mps=None if speeds is None else list(speeds),
        power_w=None if power is None else [power] * len(t),
        **kw,
    )
    return SimRun(
        run_id=run_id,
        source="gazebo",
        robot_model="probe_robot",
        scene_id=scene.scene_id,
        samples=samples,
        events=list(events),
    )


def _lawnmower(spacing, x0=0.0, x1=10.0, y_max=8.0):
    pts, y, flip = [], spacing / 2, False
    while y < y_max:
        a, b = (x1, x0) if flip else (x0, x1)
        pts += [(a, y), (b, y)]
        y += spacing
        flip = not flip
    return _densify(pts)


def test_lawnmower_coverage(small_scene):
    scene = read_scene(small_scene)
    s = _scenario(small_scene, tool=0.5, polygon=RECT)
    full = score(s, scene, _run(_lawnmower(0.5), scene))
    assert full.metrics.coverage_ratio >= 0.97
    half = score(s, scene, _run(_lawnmower(1.0), scene))
    assert 0.45 <= half.metrics.coverage_ratio <= 0.55
    assert "coverage" in half.failures


def test_tool_off_does_not_cover(small_scene):
    scene = read_scene(small_scene)
    s = _scenario(small_scene, tool=0.5, polygon=RECT)
    xy = _lawnmower(0.5)
    r = score(s, scene, _run(xy, scene, tool_on=[False] * len(xy)))
    assert r.metrics.coverage_ratio == 0.0


def test_boundary_exits_counted_per_exit(small_scene):
    scene = read_scene(small_scene)
    s = _scenario(small_scene)
    # along y = 2, out of the east edge by 1 m, back, over to y = 6, out again by 1 m, back
    path = _densify([(5, 2), (11, 2), (9, 2), (9, 6), (11, 6), (5, 6)])
    r = score(s, scene, _run(path, scene))
    assert r.metrics.boundary_violations == 2
    assert r.metrics.max_overshoot_m == pytest.approx(1.0, abs=0.05)
    assert "boundary_violations" in r.failures


def test_entry_approach_is_not_a_violation(small_scene):
    scene = read_scene(small_scene)
    s = _scenario(small_scene)
    path = _densify([(-2, 4), (3, 4), (3, 2)])  # starts 2 m outside at the entry
    r = score(s, scene, _run(path, scene))
    assert r.metrics.boundary_violations == 0 and r.metrics.max_overshoot_m == 0.0


def test_start_outside_far_from_entry_is_a_violation(small_scene):
    scene = read_scene(small_scene)
    s = _scenario(small_scene)
    path = _densify([(5, -2), (5, 3)])
    assert score(s, scene, _run(path, scene)).metrics.boundary_violations == 1


def test_no_go_violation(tmp_path):
    d = make_scene_dir(
        tmp_path / "ng",
        width=10,
        height=8,
        rows=1,
        cols=1,
        no_go=[[(6, 1), (8, 1), (8, 3), (6, 3)]],
    )
    scene = read_scene(d)
    s = _scenario(d)
    r = score(s, scene, _run(_densify([(1, 2), (9, 2), (9, 6), (1, 6)]), scene))
    assert r.metrics.no_go_violations == 1 and "no_go_violations" in r.failures


def test_trunk_contacts_fail(small_scene):
    scene = read_scene(small_scene)
    s = _scenario(small_scene)
    ev = [
        RunEvent(t_s=1.0, type="contact", data={"with": "trunk:t-r1-p1"}),
        RunEvent(t_s=1.2, type="contact", data={"with": "trunk:t-r1-p1"}),  # same touch
        RunEvent(t_s=6.0, type="contact", data={"with": "trunk:t-r1-p1"}),
        RunEvent(t_s=3.0, type="contact", data={"with": "crown:t-r1-p1"}),
    ]
    r = score(s, scene, _run(_densify([(1, 2), (9, 2)]), scene, events=ev))
    assert r.metrics.contacts["trunk"] == 2
    assert r.metrics.contacts["crown"] == 1
    assert r.metrics.contacts["obstacle"] == 0
    assert r.passed is False and "trunk_contacts" in r.failures


def test_jams_and_recovery(small_scene):
    scene = read_scene(small_scene)
    s = _scenario(small_scene)
    ev = [
        RunEvent(t_s=1.0, type="jam", data={"state": "start"}),
        RunEvent(t_s=2.0, type="jam", data={"state": "end"}),
        RunEvent(t_s=4.0, type="jam", data={"state": "start"}),
        RunEvent(t_s=5.0, type="estop"),
        RunEvent(t_s=6.0, type="jam", data={"state": "end"}),
        RunEvent(t_s=10.0, type="jam", data={"state": "start"}),  # never ends
    ]
    r = score(s, scene, _run(_densify([(1, 2), (9, 2)]), scene, events=ev))
    assert r.metrics.jams == 3 and r.metrics.jams_self_recovered == 1


def test_energy(small_scene):
    scene = read_scene(small_scene)
    s = _scenario(small_scene, polygon=RECT)
    run = _run(_densify([(1, 2), (9, 2)]), scene, v=0.5, power=100.0)  # 16 s at 100 W
    r = score(s, scene, run)
    assert r.metrics.duration_s == pytest.approx(16.0, abs=0.01)
    assert r.metrics.energy_wh == pytest.approx(100 * 16 / 3600, rel=1e-3)
    assert r.metrics.energy_wh_per_decare == pytest.approx(r.metrics.energy_wh / 0.08, rel=1e-6)
    assert r.metrics.energy_wh_per_m == pytest.approx(r.metrics.energy_wh / 8.0, rel=1e-3)


def test_link_drop_behaviour(small_scene):
    scene = read_scene(small_scene)
    s = _scenario(small_scene, drops=[(10.0, 30.0)])
    n = 400  # 40 s at 10 Hz

    def run_stopping_after(delay):
        speeds = [0.0 if 10.0 + delay <= i * 0.1 <= 30.0 else 0.3 for i in range(n)]
        x = 1 + np.cumsum([0.0] + [v * 0.1 for v in speeds[:-1]])
        return _run(np.column_stack([np.minimum(x, 9), np.full(n, 2.0)]), scene, speeds=speeds)

    ok = score(s, scene, run_stopping_after(1.0))
    assert ok.metrics.link_behaviour == ["stopped"]
    late = score(s, scene, run_stopping_after(5.0))
    assert late.metrics.link_behaviour == ["continued"]
    assert "link_behaviour" in late.failures and "link_behaviour" not in ok.failures


def test_link_drop_after_the_run(small_scene):
    scene = read_scene(small_scene)
    s = _scenario(small_scene, drops=[(100.0, 130.0)])
    r = score(s, scene, _run(_densify([(1, 2), (2, 2)]), scene))
    assert r.metrics.link_behaviour == ["not_reached"]


def test_gnss_behaviour_and_position_error_are_informational(small_scene):
    scene = read_scene(small_scene)
    m = Matrix(
        gnss=[{"mode": "rtk_lost", "window_s": (10.0, 20.0)}],
        tasks=[{"kind": "go_to_tree", "tool_width_m": 0.5}],
    )
    (s,) = generate(small_scene, m)
    n = 400
    speeds = [0.3] * n  # drives on through the window
    x = 1 + np.cumsum([0.0] + [v * 0.1 for v in speeds[:-1]])
    xy = np.column_stack([np.minimum(x, 9), np.full(n, 2.0)])
    err = np.where((np.arange(n) * 0.1 >= 10) & (np.arange(n) * 0.1 < 20), 1.0, 0.0)
    run = _run(
        xy,
        scene,
        speeds=speeds,
        est_x=(xy[:, 0] + err).tolist(),
        est_y=xy[:, 1].tolist(),
        gnss_quality=["float" if e else "fixed" for e in err],
    )
    r = score(s, scene, run)
    assert r.metrics.gnss_behaviour == ["continued"]
    assert r.metrics.position_error_p50_m == pytest.approx(0.0)
    assert r.metrics.position_error_p95_m == pytest.approx(1.0)
    assert not any("gnss" in f or "position" in f for f in r.failures)
    # Without the columns or an rtk_lost window: nothing to report.
    plain = score(_scenario(small_scene), scene, _run(_densify([(1, 2), (2, 2)]), scene))
    assert plain.metrics.gnss_behaviour == [] and plain.metrics.position_error_p95_m is None


def test_clearance_to_person(small_scene):
    scene = read_scene(small_scene)
    person = Obstacle(
        id="person_1", kind="person", x=8.0, y=2.0, yaw_deg=0.0, size_m=(0.5, 0.3, 1.75)
    )
    s = _scenario(small_scene, obstacles=[person])
    r = score(s, scene, _run(_densify([(1, 2), (6.75, 2)]), scene))
    # robot centre stops 1.0 m from the box face (8 - 0.25 - 6.75), minus the 0.35 m half-length
    assert r.metrics.min_clearance_person_m == pytest.approx(0.65, abs=0.01)
    assert r.metrics.min_clearance_animal_m is None


def test_trees_visited(tmp_path):
    d = make_scene_dir(tmp_path / "t", width=24, height=8, spacing=8, rows=1, cols=3)
    scene = read_scene(d)
    s = _scenario(d, kind="per_tree")
    r = score(s, scene, _run(_densify([(1, 3), (13, 3)]), scene))  # passes t1 and t2 at 1 m
    assert r.metrics.trees_visited == ["t-r1-p1", "t-r1-p2"]
    assert "trees_visited" in r.failures
    g = _scenario(d, kind="go_to_tree", target_tree="t-r1-p2")
    assert "target_tree" not in score(g, scene, _run(_densify([(1, 3), (12, 3)]), scene)).failures


def test_return_to_station(small_scene):
    scene = read_scene(small_scene)
    s = _scenario(small_scene, kind="return_to_station")
    good = score(s, scene, _run(_densify([(6, 4), (0.5, 4)]), scene))
    assert good.metrics.final_distance_to_station_m == pytest.approx(0.5)
    assert good.passed, good.failures
    bad = score(s, scene, _run(_densify([(6, 4), (3, 4)]), scene))
    assert "station_not_reached" in bad.failures


def test_time_limit(small_scene):
    scene = read_scene(small_scene)
    s = _scenario(small_scene, time_limit_s=10)
    r = score(s, scene, _run(_densify([(1, 2), (9, 2)]), scene, v=0.5))
    assert "time_limit" in r.failures


def test_scene_mismatch_refused(small_scene, tmp_path):
    scene = read_scene(small_scene)
    s = _scenario(small_scene)
    run = _run(_densify([(1, 2), (9, 2)]), scene)
    other = scene.model_copy(update={"scene_id": "other"})
    with pytest.raises(ValueError, match="scene"):
        score(s, other, run)
    with pytest.raises(ValueError, match="scenario"):
        score(s, scene, run.model_copy(update={"scenario_id": "ffffffffffffffff"}))


def test_thresholds_file():
    t = load_thresholds()
    assert t.version == "scoring-v1"
    assert t.coverage_min == 0.95 and t.entry_grace_m == 3.0 and t.coverage_cell_m == 0.05


def test_report_round_trip_and_compare(small_scene, tmp_path):
    scene = read_scene(small_scene)
    s = _scenario(small_scene, polygon=RECT)
    a = score(s, scene, _run(_lawnmower(0.5), scene, run_id="v1"))
    b = score(s, scene, _run(_lawnmower(1.0), scene, run_id="v2"))
    p = tmp_path / "a.json"
    a.write(p)
    assert ScoreReport.read(p) == a
    table = compare([a, b])
    lines = table.strip().splitlines()
    assert lines[0].startswith("| run_id") and set(lines[1]) <= set("|-: ")
    assert len(lines) == 4 and "v1" in lines[2] and "v2" in lines[3]
    assert "coverage_ratio" in lines[0] and "contacts_trunk" in lines[0]
