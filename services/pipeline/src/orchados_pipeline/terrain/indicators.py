"""Terrain indicators of one parcel from its grids (numpy only; docs/arazi-katmani.md §3-§4).

compute() returns the values JSON of public.terrain_summary (docs/veri-modeli.md "Arazi
katmanı (İP23)") and a GeoJSON FeatureCollection of flow lines and points.

Geometry coordinates are pixel coordinates of the 15 m grid: x = column, y = row, with the
cell (row r, column c) spanning [c, c + 1] x [r, r + 1], so its centre is [c + 0.5, r + 0.5].
The grid's affine transform maps them to the projection directly (transform * (x, y)).

Rules (terrain-v1):
- In-parcel indicators (slope, aspect, relief, pit) come from GEM. They are `too_small` below
  min_parcel_cells, else `unreliable` when the two sources disagree, when more than
  max_nan_share of the parcel's GEM cells are missing, or when GEM's canopy is suspect.
- Context indicators (TPI, upslope area) are computed for every parcel; they are `unreliable`
  when the sources disagree. Upslope area is `too_small` below min_parcel_cells, like the
  in-parcel indicators.
- Upslope area is compared on the 30 m grid (upslope_cell_m): GEM-15 as the mean of 2x2 cells
  against GLO-30's own grid. At 15 m GEM's micro-relief (field edges, roads) concentrates D8
  flow that bilinear GLO-30 cannot, so the two never agreed there. Flow lines and the runoff
  directions stay on the 15 m GEM grid.
- GEM no-data cells are filled with GLO-30 shifted by the regional offset before any terrain
  operation, so the hole does not become a step.
"""

from __future__ import annotations

import math
from collections import deque
from dataclasses import dataclass

import numpy as np

from . import grid

OK = "ok"
UNRELIABLE = "unreliable"
TOO_SMALL = "too_small"
# Flow lines are drawn this far around the parcel's bounding box.
FLOW_LINE_REACH_M = 500.0
# At most this many flow lines (each with up to two points): well under the 200 features.
MAX_FLOW_LINES = 40
# A cell belongs to a pit when filling raises it by more than this (metres).
PIT_EPS_M = 1e-6
# Two upslope areas both below this agree (zero against a sliver is agreement), hectares.
UPSLOPE_AGREE_FLOOR_HA = 0.5


@dataclass
class Grids:
    """The window around a parcel, north-up (row 0 = north), heights in metres (EGM96).

    gem_* and glo share the cell_m grid; glo30 is the grid of twice the cell size with the
    same upper left corner (30 m cell (r, c) covers the 15 m cells 2r..2r+1, 2c..2c+1).
    GEM cells without data are NaN; glo and glo30 should have none.
    """

    gem_dtm: np.ndarray
    gem_dsm: np.ndarray
    gem_p5: np.ndarray
    gem_p95: np.ndarray
    glo: np.ndarray
    glo30: np.ndarray
    parcel: np.ndarray
    parcel30: np.ndarray
    cell_m: float


def _num(x: float | None, digits: int = 3) -> float | None:
    if x is None or not math.isfinite(x):
        return None
    return round(float(x), digits)


def _mean(a: np.ndarray) -> float | None:
    return float(a.mean()) if a.size else None


def _circular_mean(deg: np.ndarray) -> float | None:
    if not deg.size:
        return None
    rad = np.radians(deg)
    return float(np.degrees(np.arctan2(np.sin(rad).mean(), np.cos(rad).mean())) % 360.0)


def _circular_diff(a: float, b: float) -> float:
    return abs((a - b + 180.0) % 360.0 - 180.0)


def _status(*, small: bool, unreliable: bool) -> str:
    if small:
        return TOO_SMALL
    return UNRELIABLE if unreliable else OK


def _fill_nan(a: np.ndarray, filler: np.ndarray | None = None) -> np.ndarray:
    a = np.asarray(a, dtype=float)
    if filler is not None:
        a = np.where(np.isnan(a), filler, a)
    if np.isnan(a).any():
        a = np.where(np.isnan(a), np.nanmedian(a) if (~np.isnan(a)).any() else 0.0, a)
    return a


def _block_mean(a: np.ndarray, k: int, shape: tuple[int, int]) -> np.ndarray:
    """The mean of k x k blocks of a from its upper left corner, cropped to shape."""
    h, w = shape
    return a[: h * k, : w * k].reshape(h, k, w, k).mean(axis=(1, 3))


def _component(mask: np.ndarray, start: tuple[int, int]) -> list[tuple[int, int]]:
    """The 8-connected cells of mask reachable from start."""
    h, w = mask.shape
    seen = {start}
    queue = deque([start])
    while queue:
        r, c = queue.popleft()
        for dr in (-1, 0, 1):
            for dc in (-1, 0, 1):
                n = (r + dr, c + dc)
                if 0 <= n[0] < h and 0 <= n[1] < w and n not in seen and mask[n]:
                    seen.add(n)
                    queue.append(n)
    return sorted(seen)


class _Flow:
    """D8 flow on one filled surface, with tracing along the receivers."""

    def __init__(self, filled: np.ndarray):
        self.h, self.w = filled.shape
        rec, acc = grid.flow_routing(filled)
        self.rec = rec.tolist()
        self.acc = acc.ravel().tolist()
        self.acc_grid = acc

    def donors(self, i: int) -> list[int]:
        r, c = divmod(i, self.w)
        out = []
        for dr in (-1, 0, 1):
            for dc in (-1, 0, 1):
                rr, cc = r + dr, c + dc
                if (dr or dc) and 0 <= rr < self.h and 0 <= cc < self.w:
                    n = rr * self.w + cc
                    if self.rec[n] == i:
                        out.append(n)
        return out

    def upstream(self, i: int, min_acc: float, inside) -> list[int]:
        """The main stem above i (largest donor first), head first and i last."""
        path = [i]
        while True:
            ds = [d for d in self.donors(path[-1]) if self.acc[d] >= min_acc]
            if not ds:
                break
            d = max(ds, key=lambda n: (self.acc[n], -n))
            if not inside(d):
                break
            path.append(d)
        return path[::-1]

    def downstream(self, i: int, inside, stop: set[int] | None = None) -> list[int]:
        """The cells below i (i excluded) until an outlet, the box edge or a cell of stop."""
        path = []
        j = self.rec[i]
        while j >= 0 and inside(j):
            path.append(j)
            if stop is not None and j in stop:
                break
            j = self.rec[j]
        return path


def _crossings(path: list[int], in_parcel: set[int]) -> tuple[int | None, int | None]:
    """Indices of the first parcel cell entered from outside and of the last one left."""
    idx = [k for k, i in enumerate(path) if i in in_parcel]
    if not idx:
        return None, None
    first, last = idx[0], idx[-1]
    return (first if first > 0 else None), (last if last < len(path) - 1 else None)


def compute(g: Grids, params: dict) -> tuple[dict, dict]:
    """The terrain-v1 values JSON and the GeoJSON (pixel coordinates) of one parcel."""
    p = params
    cell = float(g.cell_m)
    cell_area = cell * cell
    mask = np.asarray(g.parcel, dtype=bool)
    mask30 = np.asarray(g.parcel30, dtype=bool)
    cells = int(mask.sum())
    cells_glo = int(mask30.sum())
    area_ha = cells * cell_area / 1e4
    small = cells < p["min_parcel_cells"]

    # --- Sources: GEM no-data filled from GLO, shifted by the regional offset.
    gem_raw = np.asarray(g.gem_dtm, dtype=float)
    glo_raw = np.asarray(g.glo, dtype=float)
    diff = gem_raw - glo_raw
    offset = float(np.nanmedian(diff)) if np.isfinite(diff).any() else 0.0
    glo = _fill_nan(glo_raw, gem_raw - offset)
    gem_nan = np.isnan(gem_raw)
    gem = np.where(gem_nan, glo + offset, gem_raw)
    glo30 = _fill_nan(g.glo30)
    nan_share = float(gem_nan[mask].mean()) if cells else 1.0
    too_much_nan = nan_share > p["max_nan_share"]

    gem_in, glo_in = gem[mask], glo[mask]
    elev_gem, elev_glo = _mean(gem_in), _mean(glo_in)

    # --- Canopy in the data: a bump against the regional offset, with texture.
    with np.errstate(invalid="ignore"):
        dsm_dtm = (np.asarray(g.gem_dsm, float) - gem_raw)[mask]
        texture = (np.asarray(g.gem_p95, float) - np.asarray(g.gem_p5, float))[mask]
        dev = diff[mask]
    dsm_dtm, texture, dev = (a[np.isfinite(a)] for a in (dsm_dtm, texture, dev))
    dsm_dtm_m = float(np.median(dsm_dtm)) if dsm_dtm.size else None
    texture_m = float(texture.mean()) if texture.size else None
    dev_m = float(dev.mean()) - offset if dev.size else None
    suspect = bool(
        dev_m is not None
        and texture_m is not None
        and abs(dev_m) > p["canopy_offset_dev_m"]
        and texture_m >= p["canopy_texture_m"]
    )
    # In-parcel GEM values are unreliable for these reasons, whatever the agreement.
    gem_doubt = too_much_nan or suspect

    # --- Slope and aspect: GEM on 15 m, GLO-30 on its own 30 m grid.
    slope_gem, aspect_gem = grid.horn(gem, cell)
    slope_30, aspect_30 = grid.horn(glo30, 2 * cell)
    s_gem, s_glo = _mean(slope_gem[mask]), _mean(slope_30[mask30])
    s_p90 = float(np.percentile(slope_gem[mask], 90)) if cells else None
    a_gem, a_glo = _circular_mean(aspect_gem[mask]), _circular_mean(aspect_30[mask30])
    slope_agree = s_gem is not None and s_glo is not None
    slope_agree = slope_agree and abs(s_gem - s_glo) <= p["agree_slope_deg"]
    aspect_agree = a_gem is not None and a_glo is not None
    if aspect_agree and s_gem >= 1.0 and s_glo >= 1.0:
        aspect_agree = _circular_diff(a_gem, a_glo) <= p["agree_aspect_deg"]

    # --- Relief: p95 - p5 inside the parcel, both on 15 m.
    def relief(a: np.ndarray) -> float | None:
        return float(np.percentile(a, 95) - np.percentile(a, 5)) if a.size else None

    rel_gem, rel_glo = relief(gem_in), relief(glo_in)
    rel_agree = rel_gem is not None and abs(rel_gem - rel_glo) <= p["agree_relief_m"]

    # --- Relative position: TPI on 15 m for both, lower share for GEM.
    tpi = {}
    for radius in p["tpi_radii_m"]:
        t_gem = t_glo = None
        if cells:
            t_gem = elev_gem - float(grid.disk_mean(gem, radius, cell)[mask].mean())
            t_glo = elev_glo - float(grid.disk_mean(glo, radius, cell)[mask].mean())
        agree = t_gem is not None and abs(t_gem - t_glo) <= p["agree_tpi_m"]
        tpi[f"tpi_{int(radius)}_m"] = {
            "gem": _num(t_gem),
            "glo": _num(t_glo),
            "status": OK if agree else UNRELIABLE,
        }
    tpi_wide = tpi[f"tpi_{int(max(p['tpi_radii_m']))}_m"]["gem"]

    rows, cols = np.nonzero(mask)
    lower_share = None
    if cells:
        cr, cc = float(rows.mean()), float(cols.mean())
        rr, cc_grid = np.ogrid[0 : gem.shape[0], 0 : gem.shape[1]]
        radius_cells = p["lower_share_radius_m"] / cell
        disk = (rr - cr) ** 2 + (cc_grid - cc) ** 2 <= radius_cells**2
        lower_share = float((gem[disk] < elev_gem).mean())

    # --- Water: priority-flood and D8 on GEM (15 m: flow lines, runoff, pit) and GLO (pit).
    filled_gem = grid.fill_depressions(gem)
    filled_glo = grid.fill_depressions(glo)
    flow = _Flow(filled_gem)

    # Upslope area of both sources on the 30 m grid: GEM's 2x2 mean against GLO-30's own.
    up_cell = float(p["upslope_cell_m"])
    if up_cell != 2 * cell:
        raise ValueError(f"upslope_cell_m {up_cell:g} is not the GLO-30 grid ({2 * cell:g} m)")
    gem30 = _block_mean(gem, 2, glo30.shape)

    def upslope(z30: np.ndarray) -> float | None:
        if not cells_glo:
            return None
        acc = grid.flow_accumulation(grid.fill_depressions(z30))
        return max(0.0, float(acc[mask30].max()) - cells_glo) * up_cell**2 / 1e4

    up_gem, up_glo = upslope(gem30), upslope(glo30)
    up_agree = up_gem is not None and up_glo is not None
    if up_agree:
        lo, hi = sorted((up_gem, up_glo))
        up_agree = hi < UPSLOPE_AGREE_FLOOR_HA or hi <= p["agree_upslope_ratio"] * lo
    up_least = min(up_gem, up_glo) if up_agree else None
    up_ratio = up_gem / area_ha if up_gem is not None and area_ha else None

    # --- Pit: the deepest fill in the parcel and its depression; GLO must confirm.
    depth = filled_gem - gem
    pit_depth, pit_area, pit_cell, glo_pit_depth = 0.0, 0.0, None, 0.0
    if cells and depth[mask].max() > PIT_EPS_M:
        k = int(np.argmax(depth[mask]))
        pit_cell = (int(rows[k]), int(cols[k]))
        comp = _component(depth > PIT_EPS_M, pit_cell)
        pit_depth = float(depth[pit_cell])
        pit_area = len(comp) * cell_area
        # GLO's depression at the same place, one cell of tolerance around GEM's.
        glo_depth = filled_glo - glo
        near = np.zeros_like(mask)
        for r, c in comp:
            near[max(r - 1, 0) : r + 2, max(c - 1, 0) : c + 2] = True
        glo_pit_depth = float(glo_depth[near].max())
    pit_status = _status(small=small, unreliable=gem_doubt)
    pit_reported = bool(
        pit_status == OK
        and pit_depth >= p["sink_min_depth_m"]
        and pit_area >= p["sink_min_area_m2"]
        and glo_pit_depth >= p["sink_glo_min_depth_m"]
    )

    # --- Flow lines through the parcel and the runoff path.
    w = gem.shape[1]
    in_parcel = set(np.flatnonzero(mask.ravel()).tolist())
    features: list[dict] = []
    runoff = None
    if cells:
        reach = int(math.ceil(FLOW_LINE_REACH_M / cell))
        r_lo, r_hi = int(rows.min()) - reach, int(rows.max()) + reach
        c_lo, c_hi = int(cols.min()) - reach, int(cols.max()) + reach

        def in_box(i: int) -> bool:
            r, c = divmod(i, w)
            return r_lo <= r <= r_hi and c_lo <= c <= c_hi

        centroid = (float(cols.mean()) + 0.5, float(rows.mean()) + 0.5)

        def xy(i: int) -> list[float]:
            r, c = divmod(i, w)
            return [c + 0.5, r + 0.5]

        def between(a: int, b: int) -> list[float]:
            (xa, ya), (xb, yb) = xy(a), xy(b)
            return [(xa + xb) / 2, (ya + yb) / 2]

        def bearing(pt: list[float]) -> str:
            dx, dy = pt[0] - centroid[0], pt[1] - centroid[1]
            return grid.compass8(math.degrees(math.atan2(dx, -dy)))

        # The largest flow through the parcel: its main stem from the head, untrimmed.
        exit_cell = max(in_parcel, key=lambda i: (flow.acc[i], -i))
        stem = flow.upstream(exit_cell, 0.0, in_box) + flow.downstream(exit_cell, in_box)
        k_in, k_out = _crossings(stem, in_parcel)
        if k_in is not None and k_out is not None:
            runoff = {
                "in": bearing(between(stem[k_in - 1], stem[k_in])),
                "out": bearing(between(stem[k_out], stem[k_out + 1])),
            }

        # Drawn lines: every flow of at least flow_line_min_ha leaving the parcel, then the
        # tributaries that join them inside it.
        min_acc = p["flow_line_min_ha"] * 1e4 / cell_area
        big = [i for i in in_parcel if flow.acc[i] >= min_acc]
        exits = [i for i in big if flow.rec[i] < 0 or flow.rec[i] not in in_parcel]
        lines: list[list[int]] = []
        drawn: set[int] = set()
        for i in sorted(exits, key=lambda i: (-flow.acc[i], i)):
            line = flow.upstream(i, min_acc, in_box) + flow.downstream(i, in_box)
            lines.append(line)
            drawn.update(line)
        for i in sorted(big, key=lambda i: (-flow.acc[i], i)):
            if i in drawn:
                continue
            line = flow.upstream(i, min_acc, in_box) + flow.downstream(i, in_box, stop=drawn)
            lines.append(line)
            drawn.update(line)
        for n, line in enumerate(lines[:MAX_FLOW_LINES]):
            last_in = max(k for k, i in enumerate(line) if i in in_parcel)
            features.append(
                {
                    "type": "Feature",
                    "geometry": {"type": "LineString", "coordinates": [xy(i) for i in line]},
                    "properties": {
                        "kind": "flow_line",
                        "line": n,
                        "accumulation_ha": _num(flow.acc[line[last_in]] * cell_area / 1e4, 2),
                    },
                }
            )
            k_in, k_out = _crossings(line, in_parcel)
            for kind, k in (("entry", k_in), ("exit", k_out)):
                if k is not None:
                    a, b = (line[k - 1], line[k]) if kind == "entry" else (line[k], line[k + 1])
                    features.append(_point(kind, between(a, b), line=n))

        low = int(np.argmin(gem_in))
        high = int(np.argmax(gem_in))
        for kind, k in (("low_point", low), ("high_point", high)):
            r, c = int(rows[k]), int(cols[k])
            features.append(_point(kind, [c + 0.5, r + 0.5], elevation_m=_num(gem[r, c])))
        if pit_reported and pit_cell is not None:
            r, c = pit_cell
            features.append(
                _point("pit", [c + 0.5, r + 0.5], depth_m=_num(pit_depth), area_m2=_num(pit_area))
            )

    up_status = _status(small=small, unreliable=not up_agree)
    runoff_path = bool(
        runoff is not None
        and up_status == OK
        and up_least is not None
        and (
            up_least >= p["runoff_min_upslope_ha"]
            or up_least >= p["runoff_min_upslope_ratio"] * area_ha
        )
    )

    # --- Classes (descriptive; the owner sees them only through parcel_terrain's conditions).
    slope_class = direction = None
    if s_gem is not None:
        pct = math.tan(math.radians(s_gem)) * 100
        b1, b2, b3 = p["slope_class_pct"]
        slope_class = (
            "flat" if pct < b1 else "gentle" if pct < b2 else "moderate" if pct < b3 else "steep"
        )
        if s_gem >= p["flat_slope_deg"] and a_gem is not None:
            direction = grid.compass8(a_gem)
    relative_position = None
    if lower_share is not None:
        relative_position = (
            "low"
            if lower_share <= p["position_low_share"]
            else "high"
            if lower_share >= p["position_high_share"]
            else "mid"
        )

    values = {
        "cells": cells,
        "cells_glo": cells_glo,
        "area_ha": _num(area_ha, 4),
        "regional_offset_m": _num(offset),
        "elevation_m": {"gem": _num(elev_gem), "glo": _num(elev_glo)},
        "relief_p5_p95_m": {
            "gem": _num(rel_gem),
            "glo": _num(rel_glo),
            "status": _status(small=small, unreliable=gem_doubt or not rel_agree),
        },
        "slope_deg": {
            "gem": _num(s_gem),
            "glo": _num(s_glo),
            "p90": _num(s_p90),
            "status": _status(small=small, unreliable=gem_doubt or not slope_agree),
        },
        "aspect_deg": {
            "gem": _num(a_gem, 1),
            "glo": _num(a_glo, 1),
            "status": _status(small=small, unreliable=gem_doubt or not aspect_agree),
        },
        **tpi,
        "upslope_area_ha": {"gem": _num(up_gem, 4), "glo": _num(up_glo, 4), "status": up_status},
        "lower_share_1km": _num(lower_share, 4),
        "upslope_ratio": _num(up_ratio, 4),
        "pit": {"depth_m": _num(pit_depth), "area_m2": _num(pit_area, 1), "status": pit_status},
        "runoff": runoff,
        "canopy": {
            "dsm_minus_dtm_m": _num(dsm_dtm_m),
            "texture_m": _num(texture_m),
            "data_suspect": suspect,
        },
        "slope_class": slope_class,
        "direction": direction,
        "relative_position": relative_position,
        "tpi_low": bool(tpi_wide is not None and tpi_wide <= p["tpi_low_m"]),
        "pit_reported": pit_reported,
        "runoff_path": runoff_path,
    }
    return values, {"type": "FeatureCollection", "features": features}


def _point(kind: str, xy: list[float], **props) -> dict:
    return {
        "type": "Feature",
        "geometry": {"type": "Point", "coordinates": xy},
        "properties": {"kind": kind, **props},
    }
