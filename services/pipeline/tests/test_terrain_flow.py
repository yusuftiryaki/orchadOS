"""The water-flow field (İP23, flow-v1) on synthetic grids: no network, no database."""

from __future__ import annotations

import numpy as np
import pytest

pytest.importorskip("rasterio")
from affine import Affine  # noqa: E402
from rasterio.warp import transform as warp  # noqa: E402
from test_terrain_indicators import CELL, N, plane, scene  # noqa: E402

from orchados_pipeline.terrain import grid  # noqa: E402
from orchados_pipeline.terrain.flow import build_field  # noqa: E402
from orchados_pipeline.terrain.params import FLOW  # noqa: E402

CRS = "EPSG:32637"
LEFT, TOP = 350000.0, 4080000.0
T15 = Affine(CELL, 0, LEFT, 0, -CELL, TOP)
SPAN = N * CELL


def ring_at(fx: float, fy: float) -> list[tuple[float, float]]:
    """A small square ring at fractions (east, north) of the window, as lon/lat."""
    x, y = LEFT + fx * SPAN, TOP - (1 - fy) * SPAN
    xs, ys = [x - 20, x + 20, x + 20, x - 20], [y - 20, y - 20, y + 20, y + 20]
    lon, lat = warp(CRS, "EPSG:4326", xs, ys)
    return list(zip(lon, lat, strict=True))


def field_of(surface, ring=None, **kw):
    return build_field(scene(surface, **kw), T15, CRS, ring or ring_at(0.5, 0.5), FLOW)


def test_field_shape():
    f = field_of(plane(3.0, 90.0))
    assert f["cols"] == f["rows"] == 67
    for k in ("dir", "speed", "acc"):
        assert len(f[k]) == 67 * 67
    w, s, e, n = f["bbox"]
    lat = (s + n) / 2
    assert (n - s) * 111_320 == pytest.approx(2000, rel=0.01)
    assert (e - w) * 111_320 * np.cos(np.radians(lat)) == pytest.approx(2000, rel=0.01)
    assert max(f["dir"]) <= 359 and min(f["dir"]) >= 0
    assert max(f["speed"]) <= 100 and max(f["acc"]) <= 100


def test_direction_follows_plane():
    f = field_of(plane(3.0, 315.0))
    d = np.array(f["dir"])
    # Skip the 1-cell rim, where the surface edge is an outlet.
    d = d.reshape(67, 67)[3:-3, 3:-3]
    err = np.abs((d - 315 + 180) % 360 - 180)
    assert err.max() <= 3
    s = np.array(f["speed"])
    assert s.min() > 0 and s.max() <= 100
    # 3 deg is 5.2 % -> 100 (capped).
    assert s.reshape(67, 67)[10:-10, 10:-10].min() == 100


def test_flat_uses_d8():
    # A nearly flat plane: below 0.05 degrees the direction is the D8 receiver's.
    f = field_of(plane(0.01, 90.0))
    d = np.array(f["dir"]).reshape(67, 67)[5:-5, 5:-5]
    assert (d != 0).any()
    # East-falling: D8 steps east (90) or a neighbouring compass step.
    err = np.abs((d - 90 + 180) % 360 - 180)
    assert err.max() <= 45
    assert np.array(f["speed"]).max() < 100


def test_valley_acc_high_on_thalweg():
    def valley(x, y):
        return 480.0 + 0.1 * np.abs(x - SPAN / 2) - 0.02 * (y - SPAN / 2)

    f = field_of(valley)
    acc = np.array(f["acc"]).reshape(67, 67)
    mid = 33
    thalweg = acc[20:60, mid - 1 : mid + 2].max(axis=1)
    slopes = acc[20:60, 5]
    assert thalweg.mean() > slopes.mean() + 20


def test_window_edge_clipped():
    # A ring at the north-west corner: part of the 2 km square lies outside the window.
    f = field_of(plane(3.0, 90.0), ring=ring_at(0.02, 0.98))
    speed = np.array(f["speed"]).reshape(67, 67)
    acc = np.array(f["acc"]).reshape(67, 67)
    dr = np.array(f["dir"]).reshape(67, 67)
    assert (speed[:20, :20] == 0).all() and (acc[:20, :20] == 0).all() and (dr[:20, :20] == 0).all()
    assert speed[-10:, -10:].max() > 0


def test_receiver_bearing():
    z = np.add.outer(np.arange(5.0)[::-1], np.zeros(5))  # high in the north, falls south
    rec = grid.flow_directions(z)
    b = grid.receiver_bearing(rec, z.shape)
    assert b[1, 2] == pytest.approx(180.0)


def test_cell_size_mismatch_is_a_value_error():
    with pytest.raises(ValueError):
        build_field(scene(plane(3.0, 90.0)), T15, CRS, ring_at(0.5, 0.5), {**FLOW, "cell_m": 20})
