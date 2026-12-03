"""Grid algorithms of the terrain layer (İP23, terrain-v1) on synthetic surfaces."""

from __future__ import annotations

import math

import numpy as np
import pytest

from orchados_pipeline.terrain import grid
from orchados_pipeline.terrain.params import PARAMS


def test_params_carry_version_and_calibration():
    assert PARAMS["version"] == "terrain-v1"
    assert PARAMS["calibrated"] is False
    assert PARAMS["cell_m"] == 15
    assert PARAMS["slope_class_pct"] == [2, 5, 10]


def test_horn_plane_slope_and_aspect():
    # Falls 1 m per 15 m cell towards the west and towards the north (row 0 = north).
    rows, cols = np.mgrid[0:30, 0:30]
    z = (rows + cols).astype(float)
    slope, aspect = grid.horn(z, 15.0)
    inner = (slice(2, -2), slice(2, -2))
    assert slope[inner] == pytest.approx(math.degrees(math.atan(math.sqrt(2) / 15)), abs=0.01)
    assert aspect[inner] == pytest.approx(315.0, abs=0.5)


def test_horn_aspect_cardinal_directions():
    rows, cols = np.mgrid[0:20, 0:20].astype(float)
    inner = (slice(2, -2), slice(2, -2))
    for z, expected in [(rows, 0.0), (-cols, 90.0), (-rows, 180.0), (cols, 270.0)]:
        _, aspect = grid.horn(z, 15.0)
        assert aspect[inner] == pytest.approx(expected, abs=0.01)


def test_disk_mean_constant():
    z = np.full((60, 80), 7.0)
    out = grid.disk_mean(z, 150.0, 15.0)
    assert out.shape == z.shape
    assert np.allclose(out, 7.0)


def test_disk_mean_is_the_mean_of_the_disk():
    rng = np.random.default_rng(1)
    z = rng.normal(size=(40, 40))
    out = grid.disk_mean(z, 45.0, 15.0)  # radius 3 cells
    rr, cc = np.mgrid[-3:4, -3:4]
    disk = rr**2 + cc**2 <= 9
    assert out[20, 20] == pytest.approx(z[17:24, 17:24][disk].mean(), abs=1e-9)
    # At a corner only the part of the disk inside the grid counts.
    assert out[0, 0] == pytest.approx(z[0:4, 0:4][disk[3:, 3:]].mean(), abs=1e-9)


def test_fill_depressions_bowl():
    # A level plane with a 3 m deep cone; the spill height is the plane itself.
    rows, cols = np.mgrid[0:41, 0:41].astype(float)
    plane = np.full(rows.shape, 480.0)
    r = np.hypot(rows - 20, cols - 20)
    z = plane - 3.0 * np.clip(1 - r / 6, 0, None)
    filled = grid.fill_depressions(z)
    assert np.all(filled >= z)
    assert (filled - z).max() == pytest.approx(3.0, abs=0.01)
    # Nothing outside the bowl changes; inside it fills to the spill height.
    assert np.array_equal(filled[r > 7], z[r > 7])
    assert np.all(filled[r < 6] == 480.0)


def test_fill_depressions_on_a_slope_fills_to_the_downhill_rim():
    rows, cols = np.mgrid[0:41, 0:41].astype(float)
    z = 0.1 * rows
    z[20, 20] -= 1.0
    filled = grid.fill_depressions(z)
    # Heights grow southwards: the pit spills over its northern neighbour.
    assert filled[20, 20] == pytest.approx(z[19, 20], abs=1e-12)
    assert np.count_nonzero(filled != z) == 1


def test_flow_accumulation_valley():
    h, w = 61, 41
    rows, cols = np.mgrid[0:h, 0:w].astype(float)
    z = 0.5 * np.abs(cols - w // 2) + 0.2 * (h - rows)
    acc = grid.flow_accumulation(grid.fill_depressions(z))
    assert acc.min() >= 1
    assert acc[h - 1, w // 2] == pytest.approx(h * w, rel=0.01)


def test_flow_accumulation_drains_flats_to_the_nearest_lower_cell():
    # A flat basin inside a higher rim whose only way out is a notch in the east edge.
    z = np.full((21, 21), 10.0)
    z[0, :] = z[-1, :] = z[:, 0] = z[:, -1] = 12.0
    z[10, 20] = 9.0
    filled = grid.fill_depressions(z)
    assert np.array_equal(filled, z)
    acc = grid.flow_accumulation(filled)
    assert acc[10, 20] == 21 * 21
    # Along the middle row the flat drains east, one cell after another.
    assert np.all(np.diff(acc[10, 1:20]) > 0)


def test_flow_directions_never_point_uphill_and_stay_in_the_grid():
    rng = np.random.default_rng(3)
    z = rng.normal(size=(50, 50)).cumsum(axis=0)
    filled = grid.fill_depressions(z)
    rec = grid.flow_directions(filled)
    flat = filled.ravel()
    has = rec >= 0
    assert np.all(flat[rec[has]] <= flat[has])
    assert np.all(rec[has] < z.size)


@pytest.mark.parametrize(
    ("deg", "name"),
    [(0, "N"), (44, "NE"), (135, "SE"), (337.6, "N"), (292.6, "NW"), (292.4, "W"), (-45, "NW")],
)
def test_compass8(deg, name):
    assert grid.compass8(deg) == name
