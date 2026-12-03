"""Terrain indicators of one parcel (İP23, terrain-v1) on synthetic grids.

The scene is a north-up 15 m grid (row 0 = north); heights are functions of the cell centre
in metres, x to the east and y to the north. GLO is the same surface, GEM is GLO + 3.7 m
(the regional offset seen near Gaziantep).
"""

from __future__ import annotations

import json
import math

import numpy as np
import pytest

from orchados_pipeline.terrain import grid
from orchados_pipeline.terrain.indicators import Grids, compute
from orchados_pipeline.terrain.params import PARAMS

N = 400
CELL = 15.0
OFFSET = 3.7
MID = N // 2


def block(r0: int, c0: int, size: int) -> tuple[int, int, int, int]:
    """A square parcel as (row0, col0, row1, col1) in 15 m cells, end exclusive."""
    return (r0, c0, r0 + size, c0 + size)


CENTRE7 = block(MID - 3, MID - 3, 7)


def scene(surface, parcel=CENTRE7, n: int = N, texture: float = 0.5) -> Grids:
    """Grids for a surface f(x_east_m, y_north_m) with the parcel as a block of 15 m cells."""
    rows, cols = np.mgrid[0:n, 0:n]
    x, y = (cols + 0.5) * CELL, (n - rows - 0.5) * CELL
    glo = surface(x, y)
    r30, c30 = np.mgrid[0 : n // 2, 0 : n // 2]
    x30, y30 = (c30 + 0.5) * 2 * CELL, (n - (r30 + 0.5) * 2) * CELL
    glo30 = surface(x30, y30)
    r0, c0, r1, c1 = parcel
    mask = np.zeros((n, n), dtype=bool)
    mask[r0:r1, c0:c1] = True
    # A 30 m cell belongs to the parcel when its centre lies inside the block.
    rc30, cc30 = (r30 + 0.5) * 2, (c30 + 0.5) * 2
    mask30 = (rc30 > r0) & (rc30 < r1) & (cc30 > c0) & (cc30 < c1)
    gem = glo + OFFSET
    return Grids(
        gem_dtm=gem.copy(),
        gem_dsm=gem + 0.1,
        gem_p5=gem + 0.1 - texture / 2,
        gem_p95=gem + 0.1 + texture / 2,
        glo=glo,
        glo30=glo30,
        parcel=mask,
        parcel30=mask30,
        cell_m=CELL,
    )


def plane(slope_deg: float, facing_deg: float, base: float = 480.0):
    """A plane falling at slope_deg towards the bearing facing_deg (clockwise from north)."""
    t = math.tan(math.radians(slope_deg))
    ux, uy = math.sin(math.radians(facing_deg)), math.cos(math.radians(facing_deg))
    return lambda x, y: base - t * (x * ux + y * uy - N * CELL / 2 * (ux + uy))


def test_values_are_plain_json_with_the_task1_keys():
    values, geometry = compute(scene(plane(1.6, 315)), PARAMS)
    assert set(values) == {
        "cells", "cells_glo", "area_ha", "regional_offset_m", "elevation_m",
        "relief_p5_p95_m", "slope_deg", "aspect_deg", "tpi_150_m", "tpi_500_m",
        "upslope_area_ha", "lower_share_1km", "upslope_ratio", "pit", "runoff", "canopy",
        "slope_class", "direction", "relative_position", "tpi_low", "pit_reported",
        "runoff_path",
    }  # fmt: skip
    assert set(values["slope_deg"]) == {"gem", "glo", "p90", "status"}
    assert set(values["pit"]) == {"depth_m", "area_m2", "status"}
    assert set(values["canopy"]) == {"dsm_minus_dtm_m", "texture_m", "data_suspect"}
    assert values["cells"] == 49
    assert values["area_ha"] == pytest.approx(49 * 225 / 1e4)
    json.dumps(values)
    json.dumps(geometry)
    assert geometry["type"] == "FeatureCollection"
    assert len(geometry["features"]) <= 200
    kinds = {f["properties"]["kind"] for f in geometry["features"]}
    assert {"low_point", "high_point"} <= kinds
    assert kinds <= {"flow_line", "entry", "exit", "low_point", "high_point", "pit"}


def test_gentle_agreeing_parcel():
    values, _ = compute(scene(plane(1.6, 315)), PARAMS)
    assert values["slope_deg"]["status"] == "ok"
    assert values["slope_deg"]["gem"] == pytest.approx(1.6, abs=0.01)
    assert values["slope_deg"]["glo"] == pytest.approx(1.6, abs=0.01)
    assert values["slope_class"] == "gentle"
    assert values["direction"] == "NW"
    assert values["aspect_deg"]["status"] == "ok"
    assert values["relief_p5_p95_m"]["status"] == "ok"
    assert values["regional_offset_m"] == pytest.approx(3.7, abs=0.01)
    assert values["elevation_m"]["gem"] - values["elevation_m"]["glo"] == pytest.approx(3.7)
    assert values["canopy"]["data_suspect"] is False
    assert values["relative_position"] == "mid"
    assert values["tpi_low"] is False


def test_canopy_bump_makes_slope_unreliable():
    g = scene(plane(1.6, 315))
    g.gem_dtm[g.parcel] += 2.0
    g.gem_dsm[g.parcel] += 2.0
    g.gem_p5[g.parcel] = g.gem_dsm[g.parcel] - 1.35
    g.gem_p95[g.parcel] = g.gem_dsm[g.parcel] + 1.35
    values, _ = compute(g, PARAMS)
    assert values["canopy"]["texture_m"] == pytest.approx(2.7)
    assert values["canopy"]["data_suspect"] is True
    assert values["slope_deg"]["glo"] == pytest.approx(1.6, abs=0.01)
    assert abs(values["slope_deg"]["gem"] - values["slope_deg"]["glo"]) > 1.0
    assert values["slope_deg"]["status"] == "unreliable"
    assert values["relief_p5_p95_m"]["status"] == "unreliable"
    assert values["pit"]["status"] == "unreliable"


def test_canopy_texture_alone_is_not_suspect():
    # Texture without a bump against the regional offset: GEM is not suspected.
    values, _ = compute(scene(plane(1.6, 315), texture=2.7), PARAMS)
    assert values["canopy"]["data_suspect"] is False
    assert values["slope_deg"]["status"] == "ok"


def test_small_parcel_too_small():
    values, _ = compute(scene(plane(1.6, 315), parcel=block(MID - 2, MID - 2, 4)), PARAMS)
    assert values["cells"] == 16
    assert values["slope_deg"]["status"] == "too_small"
    assert values["aspect_deg"]["status"] == "too_small"
    assert values["relief_p5_p95_m"]["status"] == "too_small"
    assert values["pit"]["status"] == "too_small"
    assert isinstance(values["tpi_500_m"]["gem"], float)
    assert values["tpi_500_m"]["status"] == "ok"
    assert isinstance(values["lower_share_1km"], float)


def test_flat_parcel_has_no_direction():
    values, _ = compute(scene(plane(0.2, 135)), PARAMS)
    assert values["slope_deg"]["status"] == "ok"
    assert values["slope_class"] == "flat"
    assert values["direction"] is None


def test_gem_nan_share():
    g = scene(plane(1.6, 315))
    rows, cols = np.nonzero(g.parcel)
    gone = (rows[:15], cols[:15])  # 15 of 49 cells, 31 %
    for a in (g.gem_dtm, g.gem_dsm, g.gem_p5, g.gem_p95):
        a[gone] = np.nan
    values, _ = compute(g, PARAMS)
    assert values["slope_deg"]["status"] == "unreliable"
    assert values["pit"]["status"] == "unreliable"
    # GLO fills the hole, so the surface stays the plane.
    assert values["slope_deg"]["gem"] == pytest.approx(1.6, abs=0.05)
    assert values["canopy"]["data_suspect"] is False


def with_gem_of(g: Grids, other: Grids) -> Grids:
    """g with the GEM grids of other (GLO stays g's)."""
    for name in ("gem_dtm", "gem_dsm", "gem_p5", "gem_p95"):
        setattr(g, name, getattr(other, name))
    return g


def test_aspect_agreement_only_above_1deg():
    # GEM faces NW, GLO NE: 90° apart. Above 1° the directions must agree; below, they are
    # not compared.
    for slope, status in ((1.6, "unreliable"), (0.8, "ok")):
        g = with_gem_of(scene(plane(slope, 45)), scene(plane(slope, 315)))
        values, _ = compute(g, PARAMS)
        assert values["slope_deg"]["status"] == "ok"
        assert values["aspect_deg"]["gem"] == pytest.approx(315, abs=1)
        assert values["aspect_deg"]["glo"] == pytest.approx(45, abs=1)
        assert values["aspect_deg"]["status"] == status, slope


def test_a_few_nan_cells_keep_the_parcel_ok():
    g = scene(plane(1.6, 315))
    g.gem_dtm[MID, MID] = np.nan
    values, _ = compute(g, PARAMS)
    assert values["slope_deg"]["status"] == "ok"


def valley(parcel=CENTRE7, rim_m: float = 240.0):
    """A valley coming from the north to the parcel centre, turning south-east there.

    The ground falls towards the channel (5 %) and along it (2 %). Beyond rim_m from the
    parcel centre the ground falls away, which closes the catchment (~10 ha at 240 m).
    """
    r0, c0, r1, c1 = parcel
    cr, cc = (r0 + r1 - 1) / 2, (c0 + c1 - 1) / 2  # centre cell (row, col)
    cx, cy = (cc + 0.5) * CELL, (N - cr - 0.5) * CELL
    s2 = math.sqrt(0.5)

    def f(x, y):
        dx, dy = x - cx, y - cy
        # Upstream leg: x = cx, y > cy; t grows downstream (metres along the channel).
        up_t = -np.clip(dy, 0, None)
        up_d = np.where(dy >= 0, np.abs(dx), np.inf)
        # Downstream leg: towards the south-east from the centre.
        along = dx * s2 - dy * s2
        down_t = np.clip(along, 0, None)
        down_d = np.where(along >= 0, np.abs(dx * s2 + dy * s2), np.inf)
        corner = np.hypot(dx, dy)
        d = np.minimum(np.minimum(up_d, down_d), corner)
        t = np.where(up_d <= down_d, up_t, down_t)
        t = np.where(np.minimum(up_d, down_d) > corner, 0.0, t)
        z = 500.0 - 0.02 * t + 0.05 * d
        # The rim: beyond 240 m from the centre (except downstream) the ground falls away.
        r = np.hypot(dx, dy)
        z -= 0.2 * np.clip(r - rim_m, 0, None) * (along < 0.7 * r)
        return z

    return f


def test_runoff_path_from_upslope_valley():
    values, geometry = compute(scene(valley()), PARAMS)
    assert values["upslope_area_ha"]["status"] == "ok"
    assert values["upslope_area_ha"]["gem"] == pytest.approx(10, rel=0.5)
    assert values["runoff_path"] is True
    assert values["runoff"] == {"in": "N", "out": "SE"}
    kinds = [f["properties"]["kind"] for f in geometry["features"]]
    assert "flow_line" in kinds and "entry" in kinds and "exit" in kinds


def ridge(rows_above: int):
    """Ground falling at 1.6° both ways from an east-west ridge rows_above 15 m rows north of
    the parcel's upper edge."""
    t = math.tan(math.radians(1.6))
    y_ridge = (N - CENTRE7[0] + rows_above) * CELL
    return lambda x, y: 480.0 - t * np.abs(y - y_ridge)


def test_plane_sheet_flow_sets_runoff_path():
    # On a long uniform slope D8 gathers a 30 m strip whose accumulation grows with the uphill
    # length inside the window (~1.5 km here): sheet flow alone opens the owner's sentence.
    values, _ = compute(scene(plane(1.6, 315)), PARAMS)
    up = values["upslope_area_ha"]
    assert up["status"] == "ok"
    assert up["gem"] == pytest.approx(8.28, abs=0.1)
    assert up["glo"] == pytest.approx(8.28, abs=0.1)
    assert values["runoff"] == {"in": "SE", "out": "NW"}
    assert values["runoff_path"] is True


def test_no_runoff_path_below_a_ridge():
    # GEM's ridge is 45 m above the parcel, GLO's 300 m: water enters from the north, but from
    # a sliver of ground. Zero against under 0.5 ha counts as agreement.
    values, _ = compute(with_gem_of(scene(ridge(21)), scene(ridge(3))), PARAMS)
    up = values["upslope_area_ha"]
    assert up["gem"] == 0
    assert 0 < up["glo"] < 0.5
    assert up["status"] == "ok"
    assert values["runoff"] is not None
    assert values["runoff_path"] is False


def upslope_15m(z: np.ndarray, mask: np.ndarray) -> float:
    """The old 15 m upslope area (ha) of a surface, for comparison."""
    acc = grid.flow_accumulation(grid.fill_depressions(z))
    return (float(acc[mask].max()) - int(mask.sum())) * CELL * CELL / 1e4


def test_upslope_agreement_at_30m():
    # GLO is a plane falling south. GEM adds a ditch with a berm below it, across the slope
    # north of the parcel (one 15 m row each, aligned to the 30 m grid): the ditch takes the
    # flow of 40 columns to the parcel's column. The pair averages out over 2x2 cells.
    g = scene(plane(1.6, 180))
    ditch, c_a, c_b = 170, 160, 200
    depth = np.linspace(0.25, 0.40, c_b - c_a)
    g.gem_dtm[ditch, c_a:c_b] -= depth
    g.gem_dtm[ditch + 1, c_a:c_b] += depth
    # At 15 m the two sources would disagree by far more than 2x.
    up15_gem, up15_glo = upslope_15m(g.gem_dtm, g.parcel), upslope_15m(g.glo, g.parcel)
    assert up15_gem > 10 * up15_glo
    values, geometry = compute(g, PARAMS)
    up = values["upslope_area_ha"]
    assert up["status"] == "ok"
    assert up["gem"] == pytest.approx(up["glo"], rel=0.05)
    assert min(up["gem"], up["glo"]) >= PARAMS["runoff_min_upslope_ha"]
    assert values["upslope_ratio"] == pytest.approx(up["gem"] / values["area_ha"], rel=1e-3)
    # The flow line stays on 15 m GEM: it comes down the ditch's outlet column.
    assert values["runoff"] == {"in": "N", "out": "S"}
    assert values["runoff_path"] is True
    lines = [f for f in geometry["features"] if f["properties"]["kind"] == "flow_line"]
    assert max(f["properties"]["accumulation_ha"] for f in lines) > 10 * up["gem"]


def test_upslope_disagreement_is_unreliable():
    # GLO sees the whole valley (~10 ha); GEM's rim closes much nearer the parcel.
    g = with_gem_of(scene(valley()), scene(valley(rim_m=120.0)))
    values, _ = compute(g, PARAMS)
    up = values["upslope_area_ha"]
    assert up["glo"] > PARAMS["agree_upslope_ratio"] * up["gem"]
    assert up["status"] == "unreliable"
    assert values["runoff"] is not None
    assert values["runoff_path"] is False


def test_upslope_of_a_small_parcel_is_too_small():
    values, _ = compute(scene(valley(), parcel=block(MID - 2, MID - 2, 4)), PARAMS)
    assert isinstance(values["upslope_area_ha"]["gem"], float)
    assert values["upslope_area_ha"]["status"] == "too_small"
    assert values["runoff_path"] is False


def pit_scene(glo_depth: float) -> Grids:
    g = scene(lambda x, y: np.full_like(x, 480.0))
    pit = (slice(MID - 1, MID + 1), slice(MID - 1, MID + 1))  # 2x2 cells = 900 m²
    for a in (g.gem_dtm, g.gem_dsm, g.gem_p5, g.gem_p95):
        a[pit] -= 1.5
    g.glo[pit] -= glo_depth
    g.glo30[MID // 2 - 1 : MID // 2 + 1, MID // 2 - 1 : MID // 2 + 1] -= glo_depth
    return g


def test_pit_reported_only_when_glo_confirms():
    values, geometry = compute(pit_scene(0.8), PARAMS)
    assert values["pit"]["status"] == "ok"
    assert values["pit"]["depth_m"] == pytest.approx(1.5)
    assert values["pit"]["area_m2"] == pytest.approx(900)
    assert values["pit_reported"] is True
    assert [f for f in geometry["features"] if f["properties"]["kind"] == "pit"]

    values, geometry = compute(pit_scene(0.0), PARAMS)
    assert values["pit"]["depth_m"] == pytest.approx(1.5)
    assert values["pit_reported"] is False
    assert not [f for f in geometry["features"] if f["properties"]["kind"] == "pit"]


def test_relative_position_and_tpi_low():
    def basin(x, y):
        z = np.full_like(x, 500.0)
        r0, c0, r1, c1 = CENTRE7
        inside = (x > c0 * CELL) & (x < c1 * CELL) & (y > (N - r1) * CELL) & (y < (N - r0) * CELL)
        return z - 4.0 * inside

    values, _ = compute(scene(basin), PARAMS)
    assert values["tpi_500_m"]["gem"] <= -3
    assert values["tpi_500_m"]["status"] == "ok"
    assert values["tpi_low"] is True
    assert values["lower_share_1km"] < 0.2
    assert values["relative_position"] == "low"


def test_geometry_points_are_in_pixel_coordinates_of_the_parcel():
    _, geometry = compute(scene(plane(1.6, 315)), PARAMS)
    points = {f["properties"]["kind"]: f["geometry"]["coordinates"] for f in geometry["features"]}
    r0, c0, r1, c1 = CENTRE7
    # Falling to the NW: the low point is the NW corner cell, the high point the SE one.
    assert points["low_point"] == [c0 + 0.5, r0 + 0.5]
    assert points["high_point"] == [c1 - 0.5, r1 - 0.5]


def test_parcel_without_cells_gives_an_empty_row():
    # A sliver whose boundary holds no cell centre: no numbers, nothing for the owner.
    g = scene(plane(1.6, 315), n=120)
    g.parcel[:] = False
    g.parcel30[:] = False
    values, geometry = compute(g, PARAMS)
    assert values["cells"] == 0
    assert values["slope_deg"] == {"gem": None, "glo": None, "p90": None, "status": "too_small"}
    assert values["upslope_area_ha"]["gem"] is None
    assert values["runoff_path"] is False
    assert geometry == {"type": "FeatureCollection", "features": []}
    json.dumps(values)
