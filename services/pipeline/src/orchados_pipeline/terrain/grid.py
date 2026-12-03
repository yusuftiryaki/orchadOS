"""Grid algorithms of the terrain layer (numpy only).

All grids are north-up: row 0 is the northern edge, column 0 the western edge. Heights are
float metres. Neighbours are the eight cells around a cell (D8).
"""

from __future__ import annotations

import heapq
import math
from collections import deque

import numpy as np

COMPASS8 = ("N", "NE", "E", "SE", "S", "SW", "W", "NW")
# Height added per cell of distance to the nearest lower cell, to drain flats (metres).
FLAT_EPSILON_M = 1e-6

# D8 neighbours as (row offset, column offset) and their distance in cells.
_NB = ((-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1))
_NB_DIST = tuple(math.hypot(dr, dc) for dr, dc in _NB)


def horn(z: np.ndarray, cell_m: float) -> tuple[np.ndarray, np.ndarray]:
    """Slope and aspect in degrees (Horn 1981, 3x3; the edges repeat their outer cells).

    Aspect is the downslope direction, clockwise from north (row 0 = north).
    """
    zp = np.pad(np.asarray(z, dtype=float), 1, mode="edge")
    a, b, c = zp[:-2, :-2], zp[:-2, 1:-1], zp[:-2, 2:]
    d, f = zp[1:-1, :-2], zp[1:-1, 2:]
    g, h, i = zp[2:, :-2], zp[2:, 1:-1], zp[2:, 2:]
    dz_east = ((c + 2 * f + i) - (a + 2 * d + g)) / (8 * cell_m)
    dz_south = ((g + 2 * h + i) - (a + 2 * b + c)) / (8 * cell_m)
    slope = np.degrees(np.arctan(np.hypot(dz_east, dz_south)))
    # The downslope vector (east, north) is (-dz_east, -dz_north) = (-dz_east, dz_south).
    aspect = np.degrees(np.arctan2(-dz_east, dz_south)) % 360.0
    return slope, aspect


def disk_kernel(radius_m: float, cell_m: float) -> np.ndarray:
    """The cells whose centres lie within the radius of a cell centre (1.0 inside, 0.0 outside)."""
    r = int(math.floor(radius_m / cell_m))
    yy, xx = np.mgrid[-r : r + 1, -r : r + 1]
    return ((xx**2 + yy**2) * cell_m**2 <= radius_m**2 + 1e-9).astype(float)


def disk_mean(z: np.ndarray, radius_m: float, cell_m: float) -> np.ndarray:
    """Mean of z over a disk around every cell (FFT convolution).

    The input must be free of NaN. Near the edges only the part of the disk inside the grid
    counts (edge-normalised).
    """
    z = np.asarray(z, dtype=float)
    k = disk_kernel(radius_m, cell_m)
    r = k.shape[0] // 2
    shape = (z.shape[0] + k.shape[0] - 1, z.shape[1] + k.shape[1] - 1)
    fk = np.fft.rfft2(k, shape)

    def conv(a: np.ndarray) -> np.ndarray:
        full = np.fft.irfft2(np.fft.rfft2(a, shape) * fk, shape)
        return full[r : r + z.shape[0], r : r + z.shape[1]]

    return conv(z) / np.rint(conv(np.ones_like(z)))


def fill_depressions(z: np.ndarray) -> np.ndarray:
    """Fill closed depressions to their spill height (priority-flood, Barnes et al. 2014).

    Every edge cell is an outlet. Raised cells go through a plain queue instead of the heap
    (Priority-Flood+FIFO), which gives the same surface faster.
    """
    z = np.asarray(z, dtype=float)
    h, w = z.shape
    pw = w + 2
    # Padded flat arrays: the border ring is marked seen so it is never entered.
    filled = np.pad(z, 1, mode="constant", constant_values=np.inf).ravel().tolist()
    seen = np.pad(np.zeros((h, w), dtype=bool), 1, constant_values=True).ravel().tolist()
    offsets = [dr * pw + dc for dr, dc in _NB]

    heap: list[tuple[float, int]] = []
    for r in range(h):
        for c in range(w):
            if r in (0, h - 1) or c in (0, w - 1):
                i = (r + 1) * pw + c + 1
                seen[i] = True
                heap.append((filled[i], i))
    heapq.heapify(heap)
    pit: deque[int] = deque()

    while heap or pit:
        if pit:
            i = pit.popleft()
        else:
            _, i = heapq.heappop(heap)
        v = filled[i]
        for o in offsets:
            n = i + o
            if seen[n]:
                continue
            seen[n] = True
            if filled[n] <= v:
                filled[n] = v
                pit.append(n)
            else:
                heapq.heappush(heap, (filled[n], n))

    return np.asarray(filled).reshape(h + 2, pw)[1:-1, 1:-1].copy()


def _flat_distance(filled: np.ndarray) -> np.ndarray:
    """Distance in cells from every flat cell to the nearest cell that can drain.

    A flat cell is an interior cell with no strictly lower neighbour. Cells that drain (with a
    lower neighbour, or on the edge, which is an outlet) have distance 0. The distance grows
    through cells of the same height (8-connected breadth-first search).
    """
    h, w = filled.shape
    zp = np.pad(filled, 1, mode="constant", constant_values=np.inf)
    lower = np.zeros((h, w), dtype=bool)
    for dr, dc in _NB:
        lower |= zp[1 + dr : 1 + dr + h, 1 + dc : 1 + dc + w] < filled
    edge = np.zeros((h, w), dtype=bool)
    edge[0, :] = edge[-1, :] = edge[:, 0] = edge[:, -1] = True
    flat = ~lower & ~edge
    dist = np.zeros((h, w), dtype=float)
    if not flat.any():
        return dist

    fp = np.pad(flat, 1, constant_values=False)
    near_flat = np.zeros((h, w), dtype=bool)
    for dr, dc in _NB:
        near_flat |= fp[1 + dr : 1 + dr + h, 1 + dc : 1 + dc + w]
    seeds = np.flatnonzero(near_flat & ~flat)

    zf = filled.ravel().tolist()
    todo = flat.ravel().tolist()
    d = [0] * (h * w)
    queue = deque(seeds.tolist())
    while queue:
        i = queue.popleft()
        r, c = divmod(i, w)
        for dr, dc in _NB:
            rr, cc = r + dr, c + dc
            if 0 <= rr < h and 0 <= cc < w:
                n = rr * w + cc
                if todo[n] and zf[n] == zf[i]:
                    todo[n] = False
                    d[n] = d[i] + 1
                    queue.append(n)
    return np.asarray(d, dtype=float).reshape(h, w)


def _receivers(filled: np.ndarray, dist: np.ndarray) -> np.ndarray:
    h, w = filled.shape
    zp = np.pad(filled, 1, mode="constant", constant_values=np.inf)
    dp = np.pad(dist, 1, mode="constant", constant_values=np.inf)
    flat = dist > 0
    drops = []
    for (dr, dc), length in zip(_NB, _NB_DIST, strict=True):
        zn = zp[1 + dr : 1 + dr + h, 1 + dc : 1 + dc + w]
        dn = dp[1 + dr : 1 + dr + h, 1 + dc : 1 + dc + w]
        drop = (filled - zn) / length
        # A flat cell drains only through cells of its own height that are nearer an outlet.
        flat_drop = np.where(zn == filled, (dist - dn) * FLAT_EPSILON_M / length, -np.inf)
        drops.append(np.where(flat, flat_drop, drop))
    stacked = np.stack(drops)
    best = np.argmax(stacked, axis=0)
    has = np.take_along_axis(stacked, best[None], axis=0)[0] > 0
    rows, cols = np.mgrid[0:h, 0:w]
    dr = np.array([o[0] for o in _NB])[best]
    dc = np.array([o[1] for o in _NB])[best]
    rec = (rows + dr) * w + cols + dc
    return np.where(has, rec, -1).ravel()


def flow_directions(filled: np.ndarray) -> np.ndarray:
    """D8 receiver of every cell as a flat index into the grid, -1 for a cell that does not drain.

    The steepest drop wins (diagonals over their longer distance). Flats drain towards the
    nearest lower cell: FLAT_EPSILON_M times the distance in cells to it is added before the
    drops are compared, among the cells of the flat only.
    """
    filled = np.asarray(filled, dtype=float)
    return _receivers(filled, _flat_distance(filled))


def receiver_bearing(rec: np.ndarray, shape: tuple[int, int]) -> np.ndarray:
    """Bearing of every cell towards its D8 receiver (degrees clockwise from north, row 0 = north).

    `rec` is a flat receiver index grid as flow_directions returns it; a cell that does not
    drain (-1) gets NaN.
    """
    h, w = shape
    rows, cols = np.divmod(np.arange(h * w), w)
    has = rec >= 0
    rr, rc = np.divmod(np.where(has, rec, 0), w)
    # East is +column, north is -row.
    bearing = np.degrees(np.arctan2(rc - cols, rows - rr)) % 360.0
    return np.where(has, bearing, np.nan).reshape(shape)


def flow_routing(filled: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """D8 receivers (as flow_directions) and flow accumulation (as flow_accumulation) together."""
    filled = np.asarray(filled, dtype=float)
    dist = _flat_distance(filled)
    rec = _receivers(filled, dist)
    # A receiver is lower, or as high and nearer the outlet: descending (height, distance)
    # visits every donor before its receiver.
    order = np.lexsort((-dist.ravel(), -filled.ravel())).tolist()
    rec_list = rec.tolist()
    acc = [1.0] * filled.size
    for i in order:
        j = rec_list[i]
        if j >= 0:
            acc[j] += acc[i]
    return rec, np.asarray(acc).reshape(filled.shape)


def flow_accumulation(filled: np.ndarray) -> np.ndarray:
    """D8 flow accumulation on a filled surface: the number of cells draining through each cell,
    the cell itself included. Flats drain as in flow_directions.
    """
    return flow_routing(filled)[1]


def compass8(deg: float) -> str:
    """Eight-point compass name of a bearing in degrees clockwise from north (45° sectors)."""
    return COMPASS8[int(((deg % 360.0) + 22.5) // 45.0) % 8]
