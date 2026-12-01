"""lidar trunk-check: inventory trunk positions against trunks found in the cloud."""

from __future__ import annotations

import json
from dataclasses import replace

import numpy as np
import pytest

from orchados_pipeline.cli import main
from orchados_pipeline.geo import LocalFrame
from orchados_pipeline.lidar.cloud import TreePosition
from orchados_pipeline.lidar.synthetic import make_plot
from orchados_pipeline.lidar.trunk_check import (
    TrunkCheckParams,
    TrunkCheckReport,
    check,
    match,
    summary_line,
)

ROWS = [
    ["productive", "young", "productive", "old"],
    ["sapling", "productive", "", "young"],
    ["old", "productive", "productive", "young"],
]
P = TrunkCheckParams()


def _frame(plot) -> LocalFrame:
    return LocalFrame(plot.meta.origin_lat, plot.meta.origin_lon)


def _shifted(plot, de: float, dn: float, error_m: float = 0.0, seed: int = 0):
    """Inventory = true trunk + (de, dn) + N(0, error_m) per axis."""
    frame = _frame(plot)
    rng = np.random.default_rng(seed)
    out = []
    for p in plot.positions:
        e, n, _z = plot.true_centers[p.tree_id]
        lat, lon = frame.to_latlon(
            e + de + rng.normal(0, error_m) if error_m else e + de,
            n + dn + rng.normal(0, error_m) if error_m else n + dn,
        )
        out.append(replace(p, lat=float(lat), lon=float(lon)))
    return out


def _check(plot, trees, params: TrunkCheckParams = P) -> TrunkCheckReport:
    return check(plot.points, _frame(plot), trees, params, session_id="s", parcel_id="p")


@pytest.mark.parametrize("leafy", [True, False])
def test_every_trunk_is_found_in_both_seasons(leafy):
    plot = make_plot(ROWS, np.random.default_rng(1), leafy=leafy)
    report = _check(plot, _shifted(plot, 0.0, 0.0))
    s = report.stats
    assert (s.inventory_trees, s.scanned_trees, s.matched, s.missing, s.extra) == (11, 11, 11, 0, 0)
    assert s.candidates == 11
    assert s.match_rate == 1.0
    assert s.distance_median_m < 0.02
    assert s.distance_max_m < 0.25
    assert s.within_target == 1.0


def test_registration_band_finds_no_trunk_under_a_leafy_skirt():
    # Why trunk-check searches lower than the registration (0.5-1.5 m).
    plot = make_plot(ROWS, np.random.default_rng(1), leafy=True)
    report = _check(plot, plot.positions, TrunkCheckParams(trunk_band_m=(0.5, 1.5)))
    assert report.stats.candidates == 0
    assert report.stats.missing == 11


def test_systematic_offset_is_separated_from_the_scatter():
    plot = make_plot(ROWS, np.random.default_rng(2), leafy=True)
    report = _check(plot, _shifted(plot, 0.4, -0.25, error_m=0.1, seed=3))
    s = report.stats
    assert s.matched == 11
    de, dn = s.offset_median_en
    assert de == pytest.approx(0.4, abs=0.08)
    assert dn == pytest.approx(-0.25, abs=0.08)
    assert s.distance_median_m > 0.35
    assert s.residual_median_m < 0.2
    assert s.residual_median_m < s.distance_median_m
    row = next(t for t in report.trees if t.tree_id == "t-r1-p1")
    assert row.status == "matched"
    # Inventory minus cloud.
    assert row.offset_en[0] == pytest.approx(row.inventory_en[0] - row.candidate_en[0], abs=1e-3)


def test_missing_not_scanned_and_extra():
    plot = make_plot(ROWS, np.random.default_rng(4), leafy=True)
    frame = _frame(plot)
    trees = _shifted(plot, 0.0, 0.0)
    # The empty slot S2-3 (16, 8): scanned ground, no trunk.
    lat, lon = frame.to_latlon(16.0, 8.0)
    trees.append(TreePosition("ghost", "S2-3", float(lat), float(lon)))
    # Far outside the scan.
    lat, lon = frame.to_latlon(200.0, 200.0)
    trees.append(TreePosition("outside", "S9-9", float(lat), float(lon)))
    # A real tree the inventory does not know.
    trees = [t for t in trees if t.tree_id != "t-r3-p2"]
    report = _check(plot, trees)
    by_id = {t.tree_id: t for t in report.trees}
    assert by_id["ghost"].status == "missing"
    assert by_id["ghost"].scan_points >= P.scanned_min_points
    assert by_id["outside"].status == "not_scanned"
    assert by_id["outside"].distance_m is None
    s = report.stats
    assert (s.matched, s.missing, s.not_scanned, s.extra) == (10, 1, 1, 1)
    assert s.match_rate == pytest.approx(10 / 11, abs=1e-4)
    (extra,) = report.extras
    assert extra.candidate_en == pytest.approx(plot.true_centers["t-r3-p2"][:2], abs=0.05)
    assert extra.nearest_distance_m == pytest.approx(8.0, abs=0.1)
    assert s.extra_near_inventory == 0  # 8 m: a neighbour, not "near"


def test_match_is_one_to_one_and_closest_first():
    inv = np.array([[0.0, 0.0], [0.5, 0.0], [10.0, 0.0]])
    cand = np.array([[0.45, 0.0], [0.1, 0.0], [20.0, 0.0]])
    pairs = sorted(match(inv, cand, 1.0))
    assert [(i, c) for i, c, _ in pairs] == [(0, 1), (1, 0)]
    assert match(inv, np.zeros((0, 2)), 1.0) == []


def test_cli_writes_report_and_geojson(tmp_path, capsys):
    sess = tmp_path / "s"
    assert main(["lidar", "synth", str(sess), "--rows", "young,productive", "--seed", "3"]) == 0
    capsys.readouterr()
    assert main(["lidar", "trunk-check", str(sess)]) == 0
    line = capsys.readouterr().out
    assert "trunk-check: 2 trees, 2 scanned, 2 trunks in the cloud" in line
    out = tmp_path / "s.processed" / "lidar"
    body = json.loads((out / "trunk_check.json").read_text())
    assert body["schema"] == "orchados.lidar_trunk_check/1"
    assert body["method"] == "lidar_trunk_check"
    assert body["stats"]["matched"] == 2
    report = TrunkCheckReport.model_validate(body)
    assert summary_line(report) in line
    geo = json.loads((out / "trunk_check.geojson").read_text())
    kinds = sorted(f["properties"]["kind"] for f in geo["features"])
    assert kinds == ["candidate", "candidate", "inventory", "inventory", "offset", "offset"]
    lon, lat = geo["features"][0]["geometry"]["coordinates"]
    assert 37.0 < lat < 37.1 and 37.3 < lon < 37.4


def test_cli_params_file(tmp_path, capsys):
    sess = tmp_path / "s"
    assert main(["lidar", "synth", str(sess), "--rows", "young,productive", "--seed", "3"]) == 0
    params = tmp_path / "p.json"
    params.write_text(json.dumps({"trunk_band_m": [0.5, 1.5]}))
    assert main(["lidar", "trunk-check", str(sess), "--params", str(params)]) == 0
    body = json.loads((tmp_path / "s.processed/lidar/trunk_check.json").read_text())
    assert body["producer"]["params_hash"] != TrunkCheckParams().params_hash()
    assert body["stats"]["candidates"] == 0
