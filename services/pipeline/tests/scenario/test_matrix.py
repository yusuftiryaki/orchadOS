"""Scenario model, matrix generator and world variants (Task Q1)."""

from __future__ import annotations

import json
import math
import xml.etree.ElementTree as ET

import pytest

from orchados_pipeline.scenario.matrix import (
    Matrix,
    default_matrix,
    generate,
    write_scenarios,
)
from orchados_pipeline.scenario.models import DEFAULT_SIZES, Obstacle, Scenario, read_scenario
from orchados_pipeline.scenario.world import ground_height_at, write_variant
from orchados_pipeline.sim.scene import read_scene

from .conftest import SLOPE_X, make_scene_dir


def _inside(poly, x, y) -> bool:
    inside = False
    n = len(poly)
    for i in range(n):
        (x0, y0), (x1, y1) = poly[i], poly[(i + 1) % n]
        if (y0 > y) != (y1 > y) and x < x0 + (y - y0) * (x1 - x0) / (y1 - y0):
            inside = not inside
    return inside


def _corners(o: Obstacle):
    c, s = math.cos(math.radians(o.yaw_deg)), math.sin(math.radians(o.yaw_deg))
    hx, hy = o.size_m[0] / 2, o.size_m[1] / 2
    return [(o.x + c * dx - s * dy, o.y + s * dx + c * dy) for dx in (-hx, hx) for dy in (-hy, hy)]


def test_default_matrix_gives_200_unique_scenarios(scene_dir):
    scenarios = generate(scene_dir, default_matrix())
    assert len(scenarios) == 200
    assert len({s.scenario_id for s in scenarios}) == 200
    assert all(len(s.scenario_id) == 16 for s in scenarios)
    scene = read_scene(scene_dir)
    assert {s.scene_id for s in scenarios} == {scene.scene_id}
    assert {s.season for s in scenarios} == {"summer"}
    assert {s.scoring_version for s in scenarios} == {"scoring-v1"}
    # the scenario id is the hash of the rest: recomputing it gives the same value
    s0 = scenarios[0]
    assert Scenario.build(**s0.model_dump(exclude={"scenario_id"})).scenario_id == s0.scenario_id


def test_same_seed_same_list_other_seed_other_obstacles(scene_dir):
    m = default_matrix()
    a, b = generate(scene_dir, m), generate(scene_dir, m)
    assert [s.model_dump() for s in a] == [s.model_dump() for s in b]
    c = generate(scene_dir, m.model_copy(update={"seed": m.seed + 1}))
    pos = lambda ss: [(o.x, o.y) for s in ss for o in s.variation.obstacles]  # noqa: E731
    assert pos(a) and pos(a) != pos(c)


def test_obstacles_clear_of_trunks_station_and_each_other(scene_dir):
    scene = read_scene(scene_dir)
    for s in generate(scene_dir, default_matrix()):
        poly = s.task.polygon
        obs = s.variation.obstacles
        for o in obs:
            assert o.size_m == DEFAULT_SIZES[o.kind]
            for cx, cy in _corners(o):
                assert _inside(poly, cx, cy), (s.scenario_id, o)
            r_o = math.hypot(o.size_m[0], o.size_m[1]) / 2
            for t in scene.trees:
                d = math.hypot(o.x - t.x, o.y - t.y) - r_o
                assert d >= t.trunk.radius_m + 0.5 - 1e-9
            if s.task.station is not None:
                assert math.hypot(o.x - s.task.station[0], o.y - s.task.station[1]) - r_o >= 2.0
        for i, p in enumerate(obs):
            for q in obs[i + 1 :]:
                rp = math.hypot(*p.size_m[:2]) / 2
                rq = math.hypot(*q.size_m[:2]) / 2
                assert math.hypot(p.x - q.x, p.y - q.y) - rp - rq >= 0.5 - 1e-9


def test_impossible_obstacle_set_raises_with_its_name(tmp_path):
    small = make_scene_dir(tmp_path / "small", width=10, height=8, rows=1, cols=1, entry=None)
    m = Matrix(
        obstacle_sets=[{"name": "car_park", "counts": {"vehicle": 100}}],
        tasks=[{"kind": "area_coverage"}],
    )
    with pytest.raises(ValueError, match="car_park"):
        generate(small, m)


def test_tasks_resolved_from_scene(scene_dir):
    scene = read_scene(scene_dir)
    by_kind = {}
    for s in generate(scene_dir, default_matrix()):
        by_kind.setdefault(s.task.kind, s.task)
    assert set(by_kind) == {"area_coverage", "per_tree", "go_to_tree", "return_to_station"}
    assert by_kind["area_coverage"].polygon == [tuple(p) for p in scene.labels.boundary]
    assert by_kind["per_tree"].tree_ids == [t.tree_id for t in scene.trees]
    assert by_kind["return_to_station"].station == scene.labels.entry
    # go_to_tree defaults to the tree farthest from the station
    assert by_kind["go_to_tree"].target_tree == "t-r2-p3"


def test_polygon_falls_back_to_extent(tmp_path):
    d = make_scene_dir(tmp_path / "nob", boundary=False)
    m = Matrix(tasks=[{"kind": "area_coverage"}])
    (s,) = generate(d, m)
    assert s.task.polygon == [(0.0, 0.0), (24.0, 0.0), (24.0, 16.0), (0.0, 16.0)]


def test_scan_scene_refuses_other_season(scene_dir):
    with pytest.raises(ValueError, match="season"):
        generate(scene_dir, Matrix(seasons=["winter"], tasks=[{"kind": "area_coverage"}]))
    # the scene's own season is fine
    assert generate(scene_dir, Matrix(seasons=["summer"], tasks=[{"kind": "area_coverage"}]))


def test_derived_scene_allows_seasons(tmp_path):
    d = make_scene_dir(tmp_path / "derived", kind="derived")
    ss = generate(d, Matrix(seasons=["winter", "summer"], tasks=[{"kind": "area_coverage"}]))
    assert [s.season for s in ss] == ["winter", "summer"]
    assert ss[0].scene_kind == "derived"
    assert ss[0].variation.date.startswith("2026-01")


def test_variant_uses_manifest_ground_state(scene_dir, tmp_path):
    from orchados_pipeline.sim.scene import write_scene

    m = Matrix(
        surface_states=["wet"],
        obstacle_sets=[{"name": "clear", "counts": {}}],
        tasks=[{"kind": "area_coverage"}],
    )
    (s,) = generate(scene_dir, m)
    scene = read_scene(scene_dir)
    assert scene.ground.state is None  # older manifest: state parsed from the include
    old = write_variant(scene_dir, s, tmp_path / "old")
    assert "scenario ground: wet (scene: dry)" in old.read_text()
    world = ET.parse(old).getroot().find("world")
    # Manifest with the state that world.sdf includes: same result.
    write_scene(
        scene.model_copy(update={"ground": scene.ground.model_copy(update={"state": "dry"})}),
        scene_dir / "scene.json",
    )
    world2 = ET.parse(write_variant(scene_dir, s, tmp_path / "new")).getroot().find("world")
    assert ET.tostring(world2) == ET.tostring(world)
    # A manifest that disagrees with world.sdf is refused.
    write_scene(
        scene.model_copy(update={"ground": scene.ground.model_copy(update={"state": "wet"})}),
        scene_dir / "scene.json",
    )
    with pytest.raises(ValueError, match="ground state"):
        write_variant(scene_dir, s, tmp_path / "bad")


def test_variant_world(scene_dir, tmp_path):
    m = Matrix(
        surface_states=["wet"],
        obstacle_sets=[{"name": "mixed", "counts": {"rock": 2, "person": 1}}],
        tasks=[{"kind": "area_coverage"}],
    )
    (s,) = generate(scene_dir, m)
    out = write_variant(scene_dir, s, tmp_path / "variant")
    root = ET.parse(out).getroot()
    world = root.find("world")
    assert world.get("name") == "orchard"
    uris = [u.text for u in world.iter("uri")]
    assert "model://orchard_ground_wet" in uris and "model://orchard_ground_dry" not in uris
    obstacles = [m for m in world.findall("model") if m.get("name").startswith("obstacle_")]
    assert len(obstacles) == 3
    assert {m.get("name") for m in obstacles} == {f"obstacle_{o.id}" for o in s.variation.obstacles}
    for mdl, o in zip(obstacles, s.variation.obstacles, strict=True):
        assert mdl.find("static").text == "true"
        x, y, z = (float(v) for v in mdl.find("pose").text.split()[:3])
        assert (x, y) == pytest.approx((o.x, o.y))
        # standing on the ground mesh (z = SLOPE_X * x), centre half its height above
        assert z == pytest.approx(SLOPE_X * o.x + o.size_m[2] / 2, abs=1e-3)
    sun = world.find("light[@name='sun']")
    d = [float(v) for v in sun.find("direction").text.split()]
    assert d != [0.3, 0.3, -0.9] and d[2] < 0  # recomputed, morning sun above the horizon
    # 09:00 local in July: sun in the east, light travels west (negative x)
    assert d[0] < 0


def test_sun_differs_between_morning_and_evening(scene_dir, tmp_path):
    m = Matrix(local_times=["09:00", "17:00"], tasks=[{"kind": "area_coverage"}])
    a, b = generate(scene_dir, m)
    da = ET.parse(write_variant(scene_dir, a, tmp_path / "a")).getroot()
    db = ET.parse(write_variant(scene_dir, b, tmp_path / "b")).getroot()
    xa = float(da.find(".//light[@name='sun']/direction").text.split()[0])
    xb = float(db.find(".//light[@name='sun']/direction").text.split()[0])
    assert xa < 0 < xb  # morning light goes west, evening light goes east


def test_ground_height_fallback_without_mesh(scene_dir):
    scene = read_scene(scene_dir)
    assert ground_height_at(scene_dir, scene, "dry", 10.0, 5.0) == pytest.approx(0.2, abs=1e-6)
    (scene_dir / scene.ground.meshes["dry"]).unlink()
    assert ground_height_at(scene_dir, scene, "dry", 10.0, 5.0) == scene.ground.z_min


def test_write_scenarios_catalog(scene_dir, tmp_path):
    m = Matrix(
        surface_states=["dry", "wet"],
        obstacle_sets=[{"name": "rocks", "counts": {"rock": 1}}],
        tasks=[{"kind": "area_coverage"}],
    )
    ss = generate(scene_dir, m)
    out = tmp_path / "out"
    catalog = write_scenarios(scene_dir, ss, out)
    body = json.loads(catalog.read_text())
    assert body["scene_id"] == ss[0].scene_id and len(body["scenarios"]) == 2
    for row, s in zip(body["scenarios"], ss, strict=True):
        assert row["scenario_id"] == s.scenario_id
        assert read_scenario(out / row["file"]) == s
        assert (out / row["world"]).is_file()


def test_solar_position_at_solstice_noon():
    from datetime import UTC, datetime

    from orchados_pipeline.sim.sun import solar_position

    # Solar noon at 37.38 E on 2026-06-21 is about 09:32 UTC (12:00 - 4 min/deg x 37.38 deg,
    # equation of time about -1.8 min); the noon elevation is 90 - 37.07 + 23.44 = 76.37 deg.
    az, el = solar_position(datetime(2026, 6, 21, 9, 32, tzinfo=UTC), 37.07, 37.38)
    assert el == pytest.approx(76.37, abs=0.3)
    assert az == pytest.approx(180.0, abs=3.0)
    az_m, el_m = solar_position(datetime(2026, 6, 21, 5, 0, tzinfo=UTC), 37.07, 37.38)
    assert 60 < az_m < 100 and 20 < el_m < 50  # 08:00 local: low in the east-north-east
