"""The water-flow and terrain field (İP23, flow-v2) on synthetic grids: no network, no database."""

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
    for k in ("dir", "speed", "acc", "elev", "slope"):
        assert len(f[k]) == 67 * 67
        assert all(isinstance(v, int) for v in f[k])
    assert isinstance(f["elev_min_m"], float)
    assert min(f["elev"]) == 0 and max(f["elev"]) <= 20000
    assert 0 <= min(f["slope"]) and max(f["slope"]) <= 1000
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


def test_elevation_and_slope_follow_plane():
    # 3 deg falling east: about 5.24 % slope, elevation falls by ~1.57 m per 30 m to the east.
    f = field_of(plane(3.0, 90.0))
    elev = np.array(f["elev"]).reshape(67, 67)
    slope = np.array(f["slope"]).reshape(67, 67)
    inner = slope[5:-5, 5:-5]
    assert np.abs(inner - 52).max() <= 2
    # West is higher than east; north and south about equal (UTM grid north is ~1 degree off
    # true north here: 1.65 km apart that is ~1.5 m on this plane).
    assert elev[33, 5] - elev[33, 60] > 800
    assert abs(int(elev[5, 33]) - int(elev[60, 33])) <= 25
    # About 2000 m * tan(3 deg) = 105 m of relief over the square, in decimetres.
    assert 900 < elev.max() < 1200
    # The minimum is the lowest metres of the plane (base 480 m, centre of the window).
    assert 380 < f["elev_min_m"] < 480


def test_elevation_hides_pits():
    # A pit in a plane: the filled surface is drawn, so no cell is lower than its rim.
    def pitted(x, y):
        base = plane(2.0, 90.0)(x, y)
        r = np.hypot(x - SPAN / 2, y - SPAN / 2)
        return base - np.where(r < 60, 8.0, 0.0)

    e = np.array(field_of(pitted)["elev"]).reshape(67, 67)
    inner = e[2:-2, 2:-2]
    neighbours = np.stack(
        [
            e[2 + dr : 65 + dr, 2 + dc : 65 + dc]
            for dr in (-1, 0, 1)
            for dc in (-1, 0, 1)
            if dr or dc
        ]
    )
    # No cell lower than all of its neighbours: the pit is filled to its rim.
    assert not (inner < neighbours.min(axis=0)).any()
    # The unfilled surface has one there.
    assert pitted(SPAN / 2, SPAN / 2) < pitted(SPAN / 2 + 90, SPAN / 2)


def test_window_edge_takes_nearest_elevation():
    f = field_of(plane(3.0, 90.0), ring=ring_at(0.02, 0.98))
    elev = np.array(f["elev"]).reshape(67, 67)
    slope = np.array(f["slope"]).reshape(67, 67)
    # Outside the window: the nearest window cell's values, not zero.
    assert (slope[:20, :20] > 0).all()
    assert (elev[:20, :20] > 0).all()


def test_nan_cell_never_breaks_elevation(monkeypatch):
    # A no-data cell in the surface: the minimum skips it and it is never cast as NaN.
    real = grid.fill_depressions

    def with_hole(z):
        out = real(z).copy()
        out[out.shape[0] // 2, out.shape[1] // 2] = np.nan
        return out

    monkeypatch.setattr(grid, "fill_depressions", with_hole)
    f = field_of(plane(3.0, 90.0))
    assert np.isfinite(f["elev_min_m"])
    assert min(f["elev"]) == 0 and max(f["elev"]) <= 20000
    assert 900 < max(f["elev"]) < 1200
    assert all(isinstance(v, int) for v in f["elev"])


def test_all_nan_surface_is_a_value_error(monkeypatch):
    monkeypatch.setattr(grid, "fill_depressions", lambda z: np.full(np.shape(z), np.nan))
    with pytest.raises(ValueError, match="no elevation"):
        field_of(plane(3.0, 90.0))
