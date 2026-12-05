from __future__ import annotations

import json
import math

import numpy as np
import pytest

from orchados_pipeline.lidar.cloud import RegisteredCloud, TreePosition, extract_trees
from orchados_pipeline.lidar.synthetic import make_plot
from orchados_pipeline.sim.ground import heightmap_from_cloud
from orchados_pipeline.sim.trees import TreeParams, build_trees, labels_from_geojson, season_of

SIZES = [["productive", "young", "productive"], ["young", "productive", "sapling"]]


@pytest.fixture(scope="module")
def plot():
    return make_plot(SIZES, np.random.default_rng(11), leafy=True, position_error_m=0.3)


def _build(points, plot, skeleton=None):
    hm = heightmap_from_cloud(points, cell_m=0.5)
    return build_trees(points, plot.meta_frame, plot.positions, hm, TreeParams(), skeleton)


@pytest.fixture(autouse=True)
def _frame(plot):
    from orchados_pipeline.geo import LocalFrame

    plot.meta_frame = LocalFrame(plot.meta.origin_lat, plot.meta.origin_lon)


def test_trunks_found_in_cloud(plot):
    trees, _ = _build(plot.points, plot)
    assert len(trees) == len(plot.positions)
    inv = {p.tree_id: plot.meta_frame.to_en(p.lat, p.lon) for p in plot.positions}
    for t in trees:
        assert t.trunk.source == "cloud", t.tree_id
        ex, ey, ez = plot.true_centers[t.tree_id]
        err = math.hypot(t.x - ex, t.y - ey)
        inv_err = math.hypot(inv[t.tree_id][0] - ex, inv[t.tree_id][1] - ey)
        assert err < 0.1, (t.tree_id, err)
        assert err <= inv_err
        assert abs(t.z - ez) < 0.1
        true_r = plot.trees[t.tree_id].truth()["trunk_diameter_m"] / 2
        assert abs(t.trunk.radius_m - true_r) < 0.05


def test_missing_trunk_falls_back_to_default(plot):
    ex, ey, _ = plot.true_centers["t-r2-p3"]  # the sapling
    pts = plot.points
    keep = np.hypot(pts[:, 0] - ex, pts[:, 1] - ey) > 1.0
    trees, crowns = _build(pts[keep], plot)
    by_id = {t.tree_id: t for t in trees}
    lost = by_id["t-r2-p3"]
    assert lost.trunk.source == "default"
    assert lost.trunk.radius_m == pytest.approx(0.08)
    assert lost.crown is None
    assert "t-r2-p3" not in crowns
    inv = plot.meta_frame.to_en(plot.positions[-1].lat, plot.positions[-1].lon)
    assert (lost.x, lost.y) == pytest.approx((float(inv[0]), float(inv[1])), abs=1e-3)
    for tid, t in by_id.items():
        if tid != "t-r2-p3":
            assert t.trunk.source == "cloud"
            assert t.crown is not None


def test_crown_hull_matches_truth(plot):
    trees, crowns = _build(plot.points, plot)
    cloud = RegisteredCloud(plot.points, plot.meta)
    tree_pts = {tc.tree_id: tc for tc in extract_trees(cloud, plot.positions, radius_m=4.0)}
    for t in trees:
        truth = plot.trees[t.tree_id].truth()
        assert t.crown is not None and t.crown.kind == "hull"
        assert abs(t.crown.diameter_m - truth["crown_diameter_m"]) < 0.4, t.tree_id
        assert abs(t.crown.height_m - truth["height_m"]) < 0.3, t.tree_id
        mesh = crowns[t.tree_id]
        # Crown mesh is tree-local (trunk base at the origin); back to the scene frame.
        v = mesh.vertices + np.array([t.x, t.y, t.z])
        own = plot.points[np.hypot(plot.points[:, 0] - t.x, plot.points[:, 1] - t.y) < 4.0]
        lo, hi = own.min(0) - 0.05, own.max(0) + 0.05
        assert (v >= lo).all() and (v <= hi).all()
        assert tree_pts[t.tree_id].n_points > 0


def test_one_bad_tree_never_fails_export(plot):
    # An inventory tree far outside the cloud: default trunk, no crown, no exception.
    lat, lon = plot.meta_frame.to_latlon(200.0, 200.0)
    extra = TreePosition("t-ghost", None, float(lat), float(lon))
    hm = heightmap_from_cloud(plot.points, cell_m=0.5)
    trees, _ = build_trees(plot.points, plot.meta_frame, [*plot.positions, extra], hm, TreeParams())
    ghost = trees[-1]
    assert ghost.trunk.source == "default" and ghost.crown is None


def test_skeleton_gives_branch_crown():
    from orchados_pipeline.lidar.skeleton import SkeletonParams, make_report

    p = make_plot([["productive"]], np.random.default_rng(5), leafy=False, position_error_m=0.05)
    cloud = RegisteredCloud(p.points, p.meta)
    report = make_report(p.meta, extract_trees(cloud, p.positions), SkeletonParams())
    from orchados_pipeline.geo import LocalFrame

    frame = LocalFrame(p.meta.origin_lat, p.meta.origin_lon)
    hm = heightmap_from_cloud(p.points, cell_m=0.5)
    trees, crowns = build_trees(p.points, frame, p.positions, hm, TreeParams(), report)
    t = trees[0]
    assert t.crown is not None and t.crown.kind == "branches"
    truth = p.trees[t.tree_id].truth()
    assert abs(t.crown.height_m - truth["skeleton_height_m"]) < 0.5
    assert len(crowns[t.tree_id].faces) > 0


def test_labels_from_geojson(tmp_path, plot):
    frame = plot.meta_frame
    ring = [(-5.0, -5.0), (25.0, -5.0), (25.0, 13.0), (-5.0, 13.0)]
    nogo = [(10.0, 2.0), (12.0, 2.0), (12.0, 4.0)]
    entry = (-5.0, 4.0)

    def ll(pts):
        out = []
        for e, n in pts:
            lat, lon = frame.to_latlon(e, n)
            out.append([float(lon), float(lat)])
        return out

    body = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {"role": "boundary"},
                "geometry": {"type": "Polygon", "coordinates": [ll(ring + ring[:1])]},
            },
            {
                "type": "Feature",
                "properties": {"role": "no_go"},
                "geometry": {"type": "Polygon", "coordinates": [ll(nogo + nogo[:1])]},
            },
            {
                "type": "Feature",
                "properties": {"role": "entry"},
                "geometry": {"type": "Point", "coordinates": ll([entry])[0]},
            },
        ],
    }
    path = tmp_path / "parcel.geojson"
    path.write_text(json.dumps(body))
    # Rows along east: 5 m between trees in a row, 8 m between rows.
    from orchados_pipeline.sim.scene import SceneTree, Trunk

    trees = [
        SceneTree(
            tree_id=f"r{r}p{c}",
            slot_code=None,
            x=5.0 * c,
            y=8.0 * r,
            z=0.0,
            trunk=Trunk(radius_m=0.1, height_m=0.6, source="default"),
            crown=None,
        )
        for r in range(3)
        for c in range(4)
    ]
    labels = labels_from_geojson(path, frame, trees)
    assert labels.boundary is not None and len(labels.boundary) == 4
    for got, want in zip(labels.boundary, ring, strict=True):
        assert got == pytest.approx(want, abs=0.01)
    assert len(labels.no_go) == 1
    for got, want in zip(labels.no_go[0], nogo, strict=True):
        assert got == pytest.approx(want, abs=0.01)
    assert labels.entry == pytest.approx(entry, abs=0.01)
    assert labels.row_azimuth_deg == pytest.approx(90.0, abs=2.0)

    none = labels_from_geojson(None, frame, trees[:2])
    assert none.boundary is None and none.entry is None and none.row_azimuth_deg is None


def test_season_of():
    assert season_of("2026-01-10") == "winter"
    assert season_of("2026-12-01") == "winter"
    assert season_of("2026-04-01") == "spring"
    assert season_of("2026-07-01") == "summer"
    assert season_of("2026-10-01") == "autumn"
    assert season_of(None) == "summer"
