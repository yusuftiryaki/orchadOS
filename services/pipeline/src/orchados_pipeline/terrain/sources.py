"""Reads the GEM-15 and GLO-30 windows around a parcel onto one grid (docs/arazi-katmani.md §2).

rasterio is the extra `satellite` (uv sync --extra satellite); projections use rasterio.warp.
Only the blocks
under the window are read, through /vsicurl/; the requests carry tile URLs and byte ranges,
never the boundary. Tests inject `opener` and `geoid` and never touch the network.
"""

from __future__ import annotations

import math
import numbers
from contextlib import contextmanager

import numpy as np

from .indicators import Grids

GEM_BASE = "https://storage.googleapis.com/climate-and-sustainability/gem-15"
GLO_BASE = "https://copernicus-dem-30m.s3.eu-central-1.amazonaws.com"
EGM96_URL = "https://cdn.proj.org/us_nga_egm96_15.tif"
EGM08_URL = "https://cdn.proj.org/us_nga_egm08_25.tif"
GDAL_ENV = {
    "AWS_NO_SIGN_REQUEST": "YES",
    "GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR",
    "GDAL_HTTP_TIMEOUT": "40",
    "GDAL_HTTP_MAX_RETRY": "3",
    "GDAL_HTTP_RETRY_DELAY": "2",
    "CPL_VSIL_CURL_ALLOWED_EXTENSIONS": ".tif",
}
# Band numbers (1-based) of the GEM dsm file: dsm, p5, p50, p95, std.
DSM_BAND, P5_BAND, P95_BAND = 1, 2, 4


class TerrainError(RuntimeError):
    """The message names only the source (safe for CI logs); `url` keeps the tile for debugging."""

    def __init__(self, message: str, url: str | None = None):
        super().__init__(message)
        self.url = url


def _check_tile(lat: int, lon: int) -> None:
    if lat < 0 or lon < 0:
        raise TerrainError("unsupported tile")


def gem_url(kind: str, lat: int, lon: int) -> str:
    _check_tile(lat, lon)
    if kind not in ("dtm", "dsm"):
        raise TerrainError(f"unknown GEM kind {kind}")
    g_lat, g_lon = 10 * (lat // 10), 10 * (lon // 10)
    return f"{GEM_BASE}/p{g_lat}_p{g_lon}/w{lon}s{lat}/{kind}/zall/mosaic.tif"


def glo_url(lat: int, lon: int) -> str:
    _check_tile(lat, lon)
    name = f"Copernicus_DSM_COG_10_N{lat:02d}_00_E{lon:03d}_00_DEM"
    return f"{GLO_BASE}/{name}/{name}.tif"


def tiles_for(bounds_lonlat: tuple[float, float, float, float]) -> list[tuple[int, int]]:
    """The 1 degree tiles (lat, lon of the south-west corner) a window touches."""
    west, south, east, north = bounds_lonlat
    lats = range(math.floor(south), max(math.ceil(north) - 1, math.floor(south)) + 1)
    lons = range(math.floor(west), max(math.ceil(east) - 1, math.floor(west)) + 1)
    tiles = [(lat, lon) for lat in lats for lon in lons]
    for lat, lon in tiles:
        _check_tile(lat, lon)
    return tiles


def _deps():
    try:
        import rasterio
        from rasterio.transform import Affine
    except ImportError as e:
        raise TerrainError("rasterio is missing: uv sync --extra satellite") from e
    return rasterio, Affine


@contextmanager
def _open(opener, url: str, source: str):
    """Opens a tile; any error while opening or reading it becomes TerrainError naming the
    source only (a tile name is a coarse location); the URL stays in `url`."""
    try:
        with opener("/vsicurl/" + url) as ds:
            yield ds
    except TerrainError:
        raise
    except Exception as e:  # rasterio.errors.RasterioIOError, WarpOperationError, ...
        raise TerrainError(f"{source} tile could not be read", url=url) from e


def sample_geoid(lon: float, lat: float) -> float:
    """N08 - N96 at the point: adds to a GLO-30 (EGM2008) height to give EGM96."""
    rasterio, _ = _deps()
    vals = []
    with rasterio.Env(**GDAL_ENV):
        for url in (EGM96_URL, EGM08_URL):
            try:
                with rasterio.open("/vsicurl/" + url) as ds:
                    vals.append(float(next(ds.sample([(lon, lat)]))[0]))
            except Exception as e:
                raise TerrainError("geoid grid could not be read", url=url) from e
    return vals[1] - vals[0]


def _utm_crs(lon: float) -> str:
    zone = int(math.floor((lon + 180.0) / 6.0)) + 1
    return f"EPSG:{32600 + zone}"


def _reproject(ds, band, dst, transform, crs, resampling) -> None:
    """Reprojects one band into dst (NaN where the source has no data) when dst is NaN."""
    from rasterio.warp import reproject

    tmp = np.full(dst.shape, np.nan, dtype=np.float32)
    reproject(
        source=band,
        destination=tmp,
        src_transform=ds.transform,
        src_crs=ds.crs,
        src_nodata=ds.nodata,
        dst_transform=transform,
        dst_crs=crs,
        dst_nodata=np.nan,
        resampling=resampling,
    )
    fill = np.isnan(dst) & np.isfinite(tmp)
    dst[fill] = tmp[fill]


def load(ring_lonlat, params: dict, opener=None, geoid=sample_geoid):
    """The grids of the parcel's window, the 15 m transform and its CRS string."""
    rasterio, Affine = _deps()
    from rasterio.enums import Resampling
    from rasterio.features import rasterize
    from rasterio.warp import transform as warp

    opener = opener or rasterio.open
    ring = np.asarray(ring_lonlat, dtype=float)
    lon_c, lat_c = float(ring[:, 0].mean()), float(ring[:, 1].mean())
    crs = _utm_crs(lon_c)
    x, y = warp("EPSG:4326", crs, ring[:, 0].tolist(), ring[:, 1].tolist())
    cell = float(params["cell_m"])
    margin = float(params["window_margin_m"])

    left = math.floor((min(x) - margin) / cell) * cell
    right = math.ceil((max(x) + margin) / cell) * cell
    bottom = math.floor((min(y) - margin) / cell) * cell
    top = math.ceil((max(y) + margin) / cell) * cell
    width = round((right - left) / cell)
    height = round((top - bottom) / cell)
    width += width % 2
    height += height % 2
    t15 = Affine(cell, 0.0, left, 0.0, -cell, top)
    t30 = Affine(2 * cell, 0.0, left, 0.0, -2 * cell, top)

    bottom, right = top - height * cell, left + width * cell
    cx, cy = warp(crs, "EPSG:4326", [left, right, left, right], [bottom, bottom, top, top])
    tiles = tiles_for((min(cx), min(cy), max(cx), max(cy)))

    shape15, shape30 = (height, width), (height // 2, width // 2)
    gem = {k: np.full(shape15, np.nan, dtype=np.float32) for k in ("dtm", "dsm", "p5", "p95")}
    glo = np.full(shape15, np.nan, dtype=np.float32)
    glo30 = np.full(shape30, np.nan, dtype=np.float32)

    with rasterio.Env(**GDAL_ENV):
        for lat, lon in tiles:
            for kind in ("dtm", "dsm"):
                with _open(opener, gem_url(kind, lat, lon), f"GEM-15 {kind}") as ds:
                    same = ds.crs is not None and ds.crs.to_string() == crs
                    res = Resampling.nearest if same else Resampling.bilinear
                    if kind == "dtm":
                        _reproject(ds, rasterio.band(ds, 1), gem["dtm"], t15, crs, res)
                    else:
                        for key, b in (("dsm", DSM_BAND), ("p5", P5_BAND), ("p95", P95_BAND)):
                            _reproject(ds, rasterio.band(ds, b), gem[key], t15, crs, res)
            with _open(opener, glo_url(lat, lon), "GLO-30") as ds:
                bil = Resampling.bilinear
                _reproject(ds, rasterio.band(ds, 1), glo, t15, crs, bil)
                _reproject(ds, rasterio.band(ds, 1), glo30, t30, crs, bil)

    shift = np.float32(geoid(lon_c, lat_c))
    glo += shift
    glo30 += shift

    shapes = [({"type": "Polygon", "coordinates": [list(zip(x, y, strict=True))]}, 1)]
    parcel = rasterize(shapes, out_shape=shape15, transform=t15, all_touched=False, dtype="uint8")
    parcel30 = rasterize(shapes, out_shape=shape30, transform=t30, all_touched=False, dtype="uint8")

    grids = Grids(
        gem_dtm=gem["dtm"].astype(float),
        gem_dsm=gem["dsm"].astype(float),
        gem_p5=gem["p5"].astype(float),
        gem_p95=gem["p95"].astype(float),
        glo=glo.astype(float),
        glo30=glo30.astype(float),
        parcel=parcel.astype(bool),
        parcel30=parcel30.astype(bool),
        cell_m=cell,
    )
    return grids, t15, crs


def to_lonlat(fc: dict, transform, crs: str) -> dict:
    """Grid (pixel) coordinates of the geometry to lon/lat, 6 decimals."""
    from rasterio.warp import transform as warp

    def conv(c):
        if c and isinstance(c[0], numbers.Real):
            px, py = transform @ (c[0], c[1])
            (lon,), (lat,) = warp(crs, "EPSG:4326", [px], [py])
            return [round(lon, 6), round(lat, 6)]
        return [conv(i) for i in c]

    feats = []
    for f in fc["features"]:
        g = dict(f["geometry"])
        g["coordinates"] = conv(g["coordinates"])
        feats.append({**f, "geometry": g})
    return {**fc, "features": feats}
