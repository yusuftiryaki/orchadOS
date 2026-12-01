"""A parcel's pixels from the scene files (cloud-optimised GeoTIFF over HTTPS).

rasterio is the extra `satellite` (uv sync --extra satellite): the other pipeline
commands do not need GDAL. Only the blocks under the parcel are read.
"""

from __future__ import annotations

import math

import numpy as np

from .derive import Stats, Window, inside_mask, stats
from .scenes import Ring, Scene

PIXEL_M = 10.0
GDAL_ENV = {
    "AWS_NO_SIGN_REQUEST": "YES",
    "GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR",
    "GDAL_HTTP_TIMEOUT": "40",
    "GDAL_HTTP_MAX_RETRY": "3",
    "GDAL_HTTP_RETRY_DELAY": "2",
    "CPL_VSIL_CURL_ALLOWED_EXTENSIONS": ".tif",
}


class RasterError(RuntimeError):
    pass


def _rasterio():
    try:
        import rasterio
    except ImportError as e:
        raise RasterError("rasterio is missing: uv sync --extra satellite") from e
    return rasterio


def window_of(ring_xy: np.ndarray, pixel_m: float = PIXEL_M) -> Window:
    """The 20 m aligned window around the ring (20 m: the classification's grid)."""
    grid = 2 * pixel_m
    left = math.floor(ring_xy[:, 0].min() / grid) * grid
    right = math.ceil(ring_xy[:, 0].max() / grid) * grid
    bottom = math.floor(ring_xy[:, 1].min() / grid) * grid
    top = math.ceil(ring_xy[:, 1].max() / grid) * grid
    return Window(
        left, top, pixel_m, round((top - bottom) / pixel_m), round((right - left) / pixel_m)
    )


def read_scene(scene: Scene, ring: Ring) -> tuple[Stats, str] | None:
    """(statistics, the scene's CRS), or None when nothing is usable."""
    rasterio = _rasterio()
    from rasterio.enums import Resampling
    from rasterio.errors import RasterioError
    from rasterio.warp import transform
    from rasterio.windows import from_bounds

    try:
        with rasterio.Env(**GDAL_ENV):
            bands = {}
            crs = window = ring_xy = None
            for name in ("red", "nir", "scl"):
                with rasterio.open(scene.hrefs[name]) as src:
                    if window is None:
                        crs = src.crs
                        xs, ys = transform(
                            "EPSG:4326", crs, [p[0] for p in ring], [p[1] for p in ring]
                        )
                        ring_xy = np.column_stack([xs, ys])
                        window = window_of(ring_xy)
                    right = window.left + window.cols * window.size_m
                    bottom = window.top - window.rows * window.size_m
                    bands[name] = src.read(
                        1,
                        window=from_bounds(window.left, bottom, right, window.top, src.transform),
                        out_shape=(window.rows, window.cols),
                        resampling=Resampling.nearest,
                        boundless=True,
                        fill_value=0,
                    )
    except RasterioError as e:
        raise RasterError(f"{scene.id}: {type(e).__name__}") from e
    result = stats(
        window,
        inside_mask(window, ring_xy),
        bands["red"],
        bands["nir"],
        bands["scl"],
        scene.offset_dn,
    )
    return None if result is None else (result, crs.to_string())


def to_lonlat(cells: np.ndarray, crs: str) -> list[list[float]]:
    """[[lon, lat, ndvi], ...] rounded to about 10 cm and 0.001."""
    if len(cells) == 0:
        return []
    _rasterio()
    from rasterio.warp import transform

    lon, lat = transform(crs, "EPSG:4326", cells[:, 0].tolist(), cells[:, 1].tolist())
    return [
        [round(x, 6), round(y, 6), round(float(v), 3)]
        for x, y, v in zip(lon, lat, cells[:, 2], strict=True)
    ]
