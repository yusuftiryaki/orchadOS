"""Parcel statistics from pixel windows (numpy only)."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

# Sentinel-2 scene classification: vegetation, bare soil, unclassified are kept;
# clouds, shadows, snow, water, no data are not.
CLEAR_CLASSES = (4, 5, 7)
# A pixel belongs to the parcel when its centre lies inside and at least this far
# from the boundary (half a 10 m pixel and the geolocation error).
EDGE_M = 8.0
MIN_PIXELS = 30
MAX_CELLS = 5000


@dataclass(frozen=True)
class Window:
    """A north-up window in a metric projection: upper left corner and pixel size."""

    left: float
    top: float
    size_m: float
    rows: int
    cols: int

    def centres(self) -> tuple[np.ndarray, np.ndarray]:
        x = self.left + (np.arange(self.cols) + 0.5) * self.size_m
        y = self.top - (np.arange(self.rows) + 0.5) * self.size_m
        return np.meshgrid(x, y)


@dataclass(frozen=True)
class Stats:
    clear_fraction: float
    pixel_count: int
    ndvi_median: float
    ndvi_p10: float
    ndvi_p90: float
    # Projected centre and NDVI of each clear pixel: (n, 3).
    cells: np.ndarray


def inside_mask(window: Window, ring_xy: np.ndarray, edge_m: float = EDGE_M) -> np.ndarray:
    """Pixels whose centre is inside the ring and edge_m or more from it."""
    x, y = window.centres()
    inside = np.zeros(x.shape, dtype=bool)
    near = np.full(x.shape, np.inf)
    a = np.asarray(ring_xy, dtype=float)
    if len(a) > 1 and np.allclose(a[0], a[-1]):
        a = a[:-1]
    for (x0, y0), (x1, y1) in zip(a, np.roll(a, -1, axis=0), strict=True):
        crosses = (y0 > y) != (y1 > y)
        with np.errstate(divide="ignore", invalid="ignore"):
            at = (x1 - x0) * (y - y0) / (y1 - y0) + x0
        inside ^= crosses & (x < at)
        length2 = (x1 - x0) ** 2 + (y1 - y0) ** 2
        t = np.clip(((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / length2, 0, 1) if length2 else 0
        near = np.minimum(near, np.hypot(x - (x0 + t * (x1 - x0)), y - (y0 + t * (y1 - y0))))
    return inside & (near >= edge_m)


def ndvi(red: np.ndarray, nir: np.ndarray, offset_dn: int) -> tuple[np.ndarray, np.ndarray]:
    """(NDVI, valid). Digital number 0 is no data."""
    valid = (red > 0) & (nir > 0)
    r = np.clip((red.astype(float) - offset_dn) / 1e4, 1e-4, None)
    n = np.clip((nir.astype(float) - offset_dn) / 1e4, 1e-4, None)
    return (n - r) / (n + r), valid


def stats(
    window: Window,
    inside: np.ndarray,
    red: np.ndarray,
    nir: np.ndarray,
    scl: np.ndarray,
    offset_dn: int,
) -> Stats | None:
    """None when the parcel is too small or nothing of it is clear."""
    total = int(inside.sum())
    if total < MIN_PIXELS:
        return None
    index, valid = ndvi(red, nir, offset_dn)
    ok = inside & valid & np.isin(scl, CLEAR_CLASSES)
    n = int(ok.sum())
    if n == 0:
        return None
    values = index[ok]
    x, y = window.centres()
    cells = np.column_stack([x[ok], y[ok], values]) if n <= MAX_CELLS else np.empty((0, 3))
    p10, p50, p90 = np.percentile(values, [10, 50, 90])
    return Stats(n / total, n, float(p50), float(p10), float(p90), cells)
