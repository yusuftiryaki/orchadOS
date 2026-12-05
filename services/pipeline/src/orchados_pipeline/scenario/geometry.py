"""Plane geometry on small polygons and paths (numpy only)."""

from __future__ import annotations

from collections.abc import Sequence

import numpy as np

Ring = Sequence[tuple[float, float]]


def _ring(poly: Ring) -> np.ndarray:
    p = np.asarray(poly, dtype=float)
    if len(p) > 1 and np.allclose(p[0], p[-1]):
        p = p[:-1]
    if len(p) < 3:
        raise ValueError("a polygon needs at least 3 vertices")
    return p


def inside(poly: Ring, x: np.ndarray, y: np.ndarray) -> np.ndarray:
    """Even-odd point-in-polygon test for arrays of points."""
    p = _ring(poly)
    x, y = np.asarray(x, dtype=float), np.asarray(y, dtype=float)
    out = np.zeros(np.broadcast(x, y).shape, dtype=bool)
    for (x0, y0), (x1, y1) in zip(p, np.roll(p, -1, axis=0), strict=True):
        if y0 == y1:
            continue
        crosses = (y0 > y) != (y1 > y)
        xc = x0 + (y - y0) * (x1 - x0) / (y1 - y0)
        out ^= crosses & (x < xc)
    return out


def distance_to_edges(poly: Ring, x: np.ndarray, y: np.ndarray) -> np.ndarray:
    """Distance from each point to the polygon's outline."""
    p = _ring(poly)
    x, y = np.asarray(x, dtype=float), np.asarray(y, dtype=float)
    best = np.full(np.broadcast(x, y).shape, np.inf)
    for a, b in zip(p, np.roll(p, -1, axis=0), strict=True):
        best = np.minimum(best, distance_to_segment(a, b, x, y))
    return best


def distance_to_segment(a, b, x: np.ndarray, y: np.ndarray) -> np.ndarray:
    ax, ay = a
    dx, dy = b[0] - ax, b[1] - ay
    L2 = dx * dx + dy * dy
    t = np.zeros_like(x) if L2 == 0 else np.clip(((x - ax) * dx + (y - ay) * dy) / L2, 0, 1)
    return np.hypot(x - (ax + t * dx), y - (ay + t * dy))


def area(poly: Ring) -> float:
    p = _ring(poly)
    x, y = p[:, 0], p[:, 1]
    return float(abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))) / 2)


def centroid(poly: Ring) -> tuple[float, float]:
    p = _ring(poly)
    return float(p[:, 0].mean()), float(p[:, 1].mean())


def bbox(poly: Ring) -> tuple[float, float, float, float]:
    p = _ring(poly)
    return float(p[:, 0].min()), float(p[:, 1].min()), float(p[:, 0].max()), float(p[:, 1].max())


def box_corners(x: float, y: float, yaw_deg: float, length: float, width: float) -> np.ndarray:
    """Corners (4, 2) of a box footprint centred at (x, y), yaw counter-clockwise from east."""
    c, s = np.cos(np.radians(yaw_deg)), np.sin(np.radians(yaw_deg))
    hx, hy = length / 2, width / 2
    local = np.array([[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]])
    return local @ np.array([[c, s], [-s, c]]) + [x, y]


def distance_to_box(
    x: np.ndarray, y: np.ndarray, cx: float, cy: float, yaw_deg: float, length: float, width: float
) -> np.ndarray:
    """Distance from points to a box footprint (0 inside)."""
    c, s = np.cos(np.radians(yaw_deg)), np.sin(np.radians(yaw_deg))
    dx, dy = np.asarray(x, dtype=float) - cx, np.asarray(y, dtype=float) - cy
    u, v = c * dx + s * dy, -s * dx + c * dy
    ou = np.maximum(np.abs(u) - length / 2, 0)
    ov = np.maximum(np.abs(v) - width / 2, 0)
    return np.hypot(ou, ov)


def episodes(mask: np.ndarray) -> list[tuple[int, int]]:
    """Maximal runs of True as (start, end) index pairs, end exclusive."""
    m = np.concatenate([[False], np.asarray(mask, dtype=bool), [False]])
    d = np.diff(m.astype(np.int8))
    starts, ends = np.flatnonzero(d == 1), np.flatnonzero(d == -1)
    return list(zip(starts.tolist(), ends.tolist(), strict=True))
