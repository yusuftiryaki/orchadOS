"""Derived orchard sessions from distributions (Task Q3)."""

from __future__ import annotations

import json

import numpy as np
import pytest

from orchados_pipeline.geo import LocalFrame
from orchados_pipeline.lidar.cloud import load_session_cloud, load_tree_positions
from orchados_pipeline.scenario.derive import (
    Distributions,
    derive_session,
    load_distributions,
    stats,
)


def _small(**update) -> Distributions:
    """distributions-v0 shrunk to a few small trees so the tests stay fast."""
    body = load_distributions(None).model_dump(mode="json", by_alias=True)
    body.update(
        {
            "rows": {"low": 2, "high": 3},
            "trees_per_row": {"low": 2, "high": 3},
            "size_classes": {"sapling": 0.5, "young": 0.5},
            "missing_tree_probability": 0.0,
        }
    )
    for k, v in update.items():
        body[k] = v
    return Distributions.model_validate(body)


def _xy(session):
    cloud = load_session_cloud(session)
    frame = LocalFrame(cloud.meta.origin_lat, cloud.meta.origin_lon)
    pos = load_tree_positions(session / "trees.json")
    e, n = frame.to_en([p.lat for p in pos], [p.lon for p in pos])
    return np.column_stack([e, n]), cloud


def test_default_distributions():
    d = load_distributions(None)
    assert d.version == "distributions-v0"
    assert any("guess" in n for n in d.notes)
    assert d.spacing_m.low == 7 and d.spacing_m.high == 10
    assert set(d.size_classes) == {"sapling", "young", "productive", "old"}
    assert sum(d.size_classes.values()) == pytest.approx(1.0)


def test_same_seed_identical_other_seed_different(tmp_path):
    d = _small()
    a = derive_session(tmp_path / "a", d, seed=3)
    b = derive_session(tmp_path / "b", d, seed=3)
    c = derive_session(tmp_path / "c", d, seed=4)
    for f in ("trees.json", "lidar/cloud.ply", "parcel.geojson"):
        assert (a / f).read_bytes() == (b / f).read_bytes(), f
    assert (a / "trees.json").read_bytes() != (c / "trees.json").read_bytes()


def test_session_layout_and_markers(tmp_path):
    d = _small()
    s = derive_session(tmp_path / "s", d, seed=11)
    assert json.loads((s / "derived.json").read_text()) == {
        "seed": 11,
        "distributions_version": "distributions-v0",
    }
    xy, cloud = _xy(s)
    assert cloud.meta.registration_method == "derived"
    assert cloud.meta.registration_version == "distributions-v0"
    layout = json.loads((s / "derived_layout.json").read_text())
    for key in ("row_spacing_m", "tree_spacing_m"):
        assert d.spacing_m.low <= layout[key] <= d.spacing_m.high
    # nearest neighbour of every tree is one of the two spacings, inside the range
    dist = np.hypot(*(xy[:, None, :] - xy[None, :, :]).transpose(2, 0, 1))
    np.fill_diagonal(dist, np.inf)
    nn = dist.min(axis=1)
    assert ((nn >= d.spacing_m.low - 1e-6) & (nn <= d.spacing_m.high + 1e-6)).all()
    assert len(xy) == layout["rows"] * layout["trees_per_row"]
    # parcel: boundary 4 m outside the outermost trees, entry on it
    gj = json.loads((s / "parcel.geojson").read_text())
    roles = {f["properties"]["role"]: f["geometry"] for f in gj["features"]}
    assert roles["boundary"]["type"] == "Polygon" and roles["entry"]["type"] == "Point"
    frame = LocalFrame(cloud.meta.origin_lat, cloud.meta.origin_lon)
    ring = np.array(roles["boundary"]["coordinates"][0])
    be, bn = frame.to_en(ring[:, 1], ring[:, 0])
    from orchados_pipeline.scenario.geometry import distance_to_edges, inside

    poly = list(zip(be.tolist(), bn.tolist(), strict=True))
    assert inside(poly, xy[:, 0], xy[:, 1]).all()
    assert distance_to_edges(poly, xy[:, 0], xy[:, 1]).min() == pytest.approx(4.0, abs=0.01)
    ee, en = frame.to_en(roles["entry"]["coordinates"][1], roles["entry"]["coordinates"][0])
    assert distance_to_edges(poly, np.array([ee]), np.array([en]))[0] == pytest.approx(0, abs=0.01)


def test_terrace_steps_in_ground(tmp_path):
    d = _small(
        rows={"low": 3, "high": 3},
        slope_pct={"low": 0.0, "high": 0.0},
        terraces={
            "probability": 1.0,
            "step_height_m": {"low": 0.3, "high": 0.8},
            "every_rows": {"low": 1, "high": 1},
        },
        ditch={"probability": 0.0, "depth_m": 0.5, "width_m": 1.0},
    )
    s = derive_session(tmp_path / "t", d, seed=5, leafy=False)
    layout = json.loads((s / "derived_layout.json").read_text())
    terr = layout["terraces"]
    assert terr is not None and len(terr["lines_s_m"]) == 2
    h = terr["step_height_m"]
    assert 0.3 <= h <= 0.8
    xy, cloud = _xy(s)
    p = cloud.points
    u = np.array(layout["frame"]["u"])
    v = np.array(layout["frame"]["s"])
    # ground points only: away from every trunk
    far = np.hypot(*(p[:, None, :2] - xy[None, :, :]).transpose(2, 0, 1)).min(axis=1) > 2.0
    g = p[far]
    sc = g[:, :2] @ v
    for line in terr["lines_s_m"]:
        below = g[(sc > line - 0.8) & (sc < line - 0.3), 2]
        above = g[(sc > line + 0.3) & (sc < line + 0.8), 2]
        step = np.median(above) - np.median(below)
        assert 0.3 <= step <= 0.8
        assert step == pytest.approx(h, abs=0.1)
    assert u @ v == pytest.approx(0.0, abs=1e-9)


def test_ditch_lowers_one_side(tmp_path):
    d = _small(
        slope_pct={"low": 0.0, "high": 0.0},
        terraces={
            "probability": 0.0,
            "step_height_m": {"low": 0.3, "high": 0.8},
            "every_rows": {"low": 1, "high": 3},
        },
        ditch={"probability": 1.0, "depth_m": 0.5, "width_m": 1.0},
    )
    s = derive_session(tmp_path / "d", d, seed=2, leafy=False)
    layout = json.loads((s / "derived_layout.json").read_text())
    ditch = layout["ditch"]
    assert ditch is not None
    centre = np.array(ditch["centre_line"])  # two points of the ditch's centre line
    _, cloud = _xy(s)
    p = cloud.points
    a, b = centre
    dvec = (b - a) / np.linalg.norm(b - a)
    rel = p[:, :2] - a
    off = np.abs(rel[:, 0] * dvec[1] - rel[:, 1] * dvec[0])
    along = rel @ dvec
    on_line = (off < 0.1) & (along > 0) & (along < np.linalg.norm(b - a))
    near = (off > 1.5) & (off < 2.5) & (along > 0) & (along < np.linalg.norm(b - a))
    assert np.median(p[near, 2]) - np.median(p[on_line, 2]) == pytest.approx(0.5, abs=0.1)


def test_stats_from_derived_sessions(tmp_path):
    d = _small()
    sessions = [derive_session(tmp_path / f"s{i}", d, seed=20 + i) for i in range(3)]
    spacings = []
    for s in sessions:
        lay = json.loads((s / "derived_layout.json").read_text())
        spacings += [lay["row_spacing_m"], lay["tree_spacing_m"]]
    out = stats(sessions)
    assert out.version.startswith("distributions-") and out.version != "distributions-v0"
    mean = (out.spacing_m.low + out.spacing_m.high) / 2
    assert min(spacings) - 0.05 <= mean <= max(spacings) + 0.05
    assert 2 <= out.rows.low <= out.rows.high <= 3
    assert 0 <= out.row_azimuth_deg.low <= out.row_azimuth_deg.high < 180
    assert len(out.sources) == 3
    # no crown.json: size classes of the base distributions
    assert out.size_classes == load_distributions(None).size_classes


def test_stats_reads_size_classes_from_crown_json(tmp_path):
    d = _small()
    s = derive_session(tmp_path / "s", d, seed=1)
    lidar = tmp_path / "s.processed" / "lidar"
    lidar.mkdir(parents=True)
    meas = [
        {"tree_id": f"t{i}", "metric": "size_class", "value_category": c}
        for i, c in enumerate(["young", "young", "productive", "old"])
    ]
    (lidar / "crown.json").write_text(json.dumps({"measurements": meas}))
    out = stats([s])
    assert out.size_classes == {"sapling": 0.0, "young": 0.5, "productive": 0.25, "old": 0.25}
