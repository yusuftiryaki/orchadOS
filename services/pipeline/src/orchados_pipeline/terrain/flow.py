"""The terrain field of the map layers and the descent (docs/arazi-katmani.md 9a, flow-v2).

A 30 m grid of flow direction, speed and accumulation, elevation and slope over a square around
the parcel, from the same filled 30 m surface as the upslope area (GEM-15 2x2 mean, no-data
filled from GLO-30 plus the regional offset). Computed on the UTM grid, resampled by nearest
neighbour onto a regular lon/lat grid. Geometry from open elevation data, not a measurement.

Elevation is drawn from the filled surface, so a closed pit never shows on the owner's map
(docs/uzman-ajan-onerileri.md 10.8).
"""

from __future__ import annotations

import math

import numpy as np

from . import grid
from .indicators import Grids, _block_mean, _fill_nan

# Metres per degree of latitude (spherical; the square only has to be about square).
_M_PER_DEG = 111_320.0


def _surface30(g: Grids) -> np.ndarray:
    """The 30 m surface of indicators.compute: GEM filled from GLO plus the offset, 2x2 mean."""
    gem_raw = np.asarray(g.gem_dtm, dtype=float)
    glo_raw = np.asarray(g.glo, dtype=float)
    diff = gem_raw - glo_raw
    offset = float(np.nanmedian(diff)) if np.isfinite(diff).any() else 0.0
    glo = _fill_nan(glo_raw, gem_raw - offset)
    gem = np.where(np.isnan(gem_raw), glo + offset, gem_raw)
    glo30 = _fill_nan(g.glo30)
    return _block_mean(gem, 2, glo30.shape)


def _centroid(ring: list[tuple[float, float]]) -> tuple[float, float]:
    pts = ring[:-1] if len(ring) > 1 and tuple(ring[0]) == tuple(ring[-1]) else ring
    return (
        float(np.mean([p[0] for p in pts])),
        float(np.mean([p[1] for p in pts])),
    )


def build_field(grids: Grids, transform, crs: str, ring_lonlat, flow_params: dict) -> dict:
    """The field JSON {bbox, cols, rows, dir, speed, acc, elev, elev_min_m, slope}, row 0 = north.

    `transform` is the 15 m transform of `grids`. Cells of the lon/lat square outside the
    terrain window get speed 0, acc 0, dir 0, and the elevation and slope of the nearest window
    cell (no false contour along the window's edge). elev is decimetres above the square's
    lowest cell (0-20000), elev_min_m that cell in metres, slope percent x 10 (0-1000).
    """
    from rasterio.warp import transform as warp

    p = flow_params
    cell = float(p["cell_m"])
    if cell != 2 * float(grids.cell_m):
        raise ValueError(f"flow cell_m {cell:g} is not the 30 m grid ({2 * grids.cell_m:g} m)")
    size = float(p["size_m"])
    n = round(size / cell)

    # --- Values on the 30 m UTM grid.
    z = grid.fill_depressions(_surface30(grids))
    slope_deg, aspect = grid.horn(z, cell)
    rec, acc_cells = grid.flow_routing(z)
    d8 = grid.receiver_bearing(rec, z.shape)
    flat = slope_deg < float(p["flat_slope_deg"])
    bearing = np.where(flat, d8, aspect)
    direction = np.where(np.isnan(bearing), 0.0, bearing)
    dir30 = np.rint(direction).astype(int) % 360
    slope_pct = np.tan(np.radians(slope_deg)) * 100.0
    speed30 = np.minimum(100, np.rint(slope_pct * float(p["speed_per_pct"]))).astype(int)
    acc30 = np.minimum(100, np.rint(float(p["acc_scale"]) * np.log10(acc_cells))).astype(int)

    # --- The lon/lat square around the centroid.
    lon_c, lat_c = _centroid([(float(a), float(b)) for a, b in ring_lonlat])
    half_lat = size / 2 / _M_PER_DEG
    half_lon = size / 2 / (_M_PER_DEG * math.cos(math.radians(lat_c)))
    west, east = lon_c - half_lon, lon_c + half_lon
    south, north = lat_c - half_lat, lat_c + half_lat
    lons = west + (np.arange(n) + 0.5) * (east - west) / n
    lats = north - (np.arange(n) + 0.5) * (north - south) / n
    lon_g, lat_g = np.meshgrid(lons, lats)
    xs, ys = warp("EPSG:4326", crs, lon_g.ravel().tolist(), lat_g.ravel().tolist())

    # --- Nearest neighbour: the 30 m cell that contains each lon/lat cell centre.
    col = np.floor((np.asarray(xs) - transform.c) / cell).astype(int)
    row = np.floor((transform.f - np.asarray(ys)) / cell).astype(int)
    inside = (row >= 0) & (row < z.shape[0]) & (col >= 0) & (col < z.shape[1])
    r, c = np.where(inside, row, 0), np.where(inside, col, 0)

    def pick(a: np.ndarray) -> list[int]:
        return np.where(inside, a[r, c], 0).astype(int).tolist()

    # Elevation and slope: the nearest window cell, also outside the window.
    rn = np.clip(row, 0, z.shape[0] - 1)
    cn = np.clip(col, 0, z.shape[1] - 1)
    z_sq = z[rn, cn]
    if not np.isfinite(z_sq).any():
        raise ValueError("no elevation in the flow field square")
    # NaN cells (no data) sit at the square's lowest value: never a NaN cast.
    z_min = float(np.nanmin(z_sq))
    elev_dm = np.nan_to_num(np.rint((z_sq - z_min) * 10.0), nan=0.0)
    elev = np.clip(elev_dm, 0, 20000).astype(int)
    slope_pct_sq = np.nan_to_num(slope_pct[rn, cn], nan=0.0)
    slope10 = np.clip(np.rint(slope_pct_sq * 10.0), 0, 1000).astype(int)

    return {
        "bbox": [round(west, 6), round(south, 6), round(east, 6), round(north, 6)],
        "cols": n,
        "rows": n,
        "dir": pick(dir30),
        "speed": pick(speed30),
        "acc": pick(acc30),
        "elev": elev.tolist(),
        "elev_min_m": round(z_min, 1),
        "slope": slope10.tolist(),
    }
