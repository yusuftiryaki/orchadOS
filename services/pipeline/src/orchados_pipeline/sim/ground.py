"""Ground heightmap of a scene from a registered cloud (docs/simulasyon-sahneleri.md §3).

Each cell keeps the lowest point. Where the scanner never saw the ground (under
crowns, at unscanned edges) the lowest point is a trunk, branch or leaf, or there
is no point at all: such cells are "unseen" and take the height of the nearest
seen cell, so the mesh stays continuous and never spikes up to a crown.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from .scene import Extent

# Neighbourhoods (metres) of the spike test, smallest first: a cell whose minimum
# lies more than spike_m above the median of the seen minima around it is unseen.
# The large window catches a whole crown without ground under it (a 4 m disc).
SPIKE_WINDOWS_M = (2.5, 5.0, 10.0)


@dataclass
class Heightmap:
    """Heights at grid nodes: node (row j, col i) at (x0 + i*cell_m, y0 + j*cell_m)."""

    z: np.ndarray  # (ny, nx)
    x0: float
    y0: float
    cell_m: float

    @property
    def shape(self) -> tuple[int, int]:
        return self.z.shape  # type: ignore[return-value]

    @property
    def extent(self) -> Extent:
        ny, nx = self.z.shape
        return Extent(
            min_x=self.x0,
            min_y=self.y0,
            max_x=self.x0 + (nx - 1) * self.cell_m,
            max_y=self.y0 + (ny - 1) * self.cell_m,
        )

    def height_at(self, x, y) -> np.ndarray:
        """Bilinear height; points outside the grid take the nearest edge."""
        x = np.asarray(x, dtype=np.float64)
        y = np.asarray(y, dtype=np.float64)
        ny, nx = self.z.shape
        fx = np.clip((x - self.x0) / self.cell_m, 0, nx - 1)
        fy = np.clip((y - self.y0) / self.cell_m, 0, ny - 1)
        i0 = np.minimum(np.floor(fx).astype(np.int64), max(nx - 2, 0))
        j0 = np.minimum(np.floor(fy).astype(np.int64), max(ny - 2, 0))
        i1 = np.minimum(i0 + 1, nx - 1)
        j1 = np.minimum(j0 + 1, ny - 1)
        tx, ty = fx - i0, fy - j0
        z = self.z
        return (
            z[j0, i0] * (1 - tx) * (1 - ty)
            + z[j0, i1] * tx * (1 - ty)
            + z[j1, i0] * (1 - tx) * ty
            + z[j1, i1] * tx * ty
        )


def _nanmedian_filter(a: np.ndarray, size: int, rows: int = 64) -> np.ndarray:
    """Median of the finite values in a size x size window (NaN where none)."""
    from numpy.lib.stride_tricks import sliding_window_view

    h = size // 2
    pad = np.pad(a, h, mode="constant", constant_values=np.nan)
    out = np.empty_like(a)
    for r0 in range(0, a.shape[0], rows):
        r1 = min(r0 + rows, a.shape[0])
        win = sliding_window_view(pad[r0 : r1 + 2 * h], (size, size))
        flat = win.reshape(win.shape[0], win.shape[1], -1)
        with np.errstate(all="ignore"):
            import warnings

            with warnings.catch_warnings():
                warnings.simplefilter("ignore", RuntimeWarning)
                out[r0:r1] = np.nanmedian(flat, axis=2)
    return out


def heightmap_from_cloud(
    points: np.ndarray,
    cell_m: float = 0.5,
    extent: Extent | None = None,
    spike_m: float = 0.3,
    island_m2: float = 1.5,
) -> Heightmap:
    """Lowest point per cell, crown spikes and holes filled from the nearest seen cell,
    one 3 x 3 mean smoothing pass. Seen patches smaller than ``island_m2`` cut off from
    the rest of the seen ground count as unseen. Nodes are cell centres; the grid covers ``extent``
    (default: the cloud's horizontal bounding box)."""
    from scipy import ndimage

    pts = np.asarray(points, dtype=np.float64).reshape(-1, 3)
    if extent is None:
        if len(pts) == 0:
            raise ValueError("heightmap: empty cloud and no extent")
        extent = Extent(
            min_x=float(pts[:, 0].min()),
            min_y=float(pts[:, 1].min()),
            max_x=float(pts[:, 0].max()),
            max_y=float(pts[:, 1].max()),
        )
    x0, y0 = extent.min_x, extent.min_y
    nx = int(np.ceil((extent.max_x - x0) / cell_m - 1e-9)) + 1
    ny = int(np.ceil((extent.max_y - y0) / cell_m - 1e-9)) + 1
    nx, ny = max(nx, 2), max(ny, 2)
    i = np.rint((pts[:, 0] - x0) / cell_m).astype(np.int64)
    j = np.rint((pts[:, 1] - y0) / cell_m).astype(np.int64)
    inside = (i >= 0) & (i < nx) & (j >= 0) & (j < ny)
    zmin = np.full(ny * nx, np.inf)
    np.minimum.at(zmin, j[inside] * nx + i[inside], pts[inside, 2])
    z = zmin.reshape(ny, nx)
    z[~np.isfinite(z)] = np.nan
    if not np.isfinite(z).any():
        raise ValueError("heightmap: no point inside the extent")

    for w in SPIKE_WINDOWS_M:
        size = max(3, 2 * int(round(w / cell_m / 2)) + 1)
        med = _nanmedian_filter(z, size)
        with np.errstate(invalid="ignore"):
            spike = z - med > spike_m
        z[spike] = np.nan

    # Small islands of seen cells inside an unseen area are trunks or low branches
    # just under spike_m (a trunk whose base grass hides): drop them too.
    seen = np.isfinite(z)
    labels, n = ndimage.label(seen, structure=np.ones((3, 3)))
    if n > 1:
        sizes = np.bincount(labels.ravel())[1:]
        small = sizes < max(1.0, island_m2 / (cell_m * cell_m))
        small[np.argmax(sizes)] = False
        z[np.isin(labels, np.flatnonzero(small) + 1)] = np.nan

    unseen = ~np.isfinite(z)
    if unseen.all():
        raise ValueError("heightmap: every cell was rejected")
    if unseen.any():
        _, (jj, ii) = ndimage.distance_transform_edt(unseen, return_indices=True)
        z = z[jj, ii]
    z = ndimage.uniform_filter(z, size=3, mode="nearest")
    return Heightmap(z, float(x0), float(y0), float(cell_m))


def add_roughness(hm: Heightmap, rms_m: float, fine_cell_m: float, seed: int) -> Heightmap:
    """The heightmap on a finer grid with seeded small-scale roughness of RMS ``rms_m``
    (Gaussian noise low-passed by a 3 x 3 mean); deterministic for a seed."""
    from scipy import ndimage

    ny, nx = hm.z.shape
    fnx = int(round((nx - 1) * hm.cell_m / fine_cell_m)) + 1
    fny = int(round((ny - 1) * hm.cell_m / fine_cell_m)) + 1
    gx, gy = np.meshgrid(hm.x0 + np.arange(fnx) * fine_cell_m, hm.y0 + np.arange(fny) * fine_cell_m)
    base = hm.height_at(gx, gy)
    rng = np.random.default_rng(seed)
    noise = ndimage.uniform_filter(rng.normal(0.0, 1.0, base.shape), size=3, mode="wrap")
    noise -= noise.mean()
    rms = float(np.sqrt(np.mean(noise**2)))
    if rms > 0:
        noise *= rms_m / rms
    return Heightmap(base + noise, hm.x0, hm.y0, float(fine_cell_m))
