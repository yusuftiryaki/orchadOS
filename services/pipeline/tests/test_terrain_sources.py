import re

import numpy as np
import pytest

pytest.importorskip("rasterio")

from rasterio.io import MemoryFile  # noqa: E402
from rasterio.transform import Affine, from_origin  # noqa: E402
from rasterio.warp import transform as warp  # noqa: E402

from orchados_pipeline.terrain import sources  # noqa: E402
from orchados_pipeline.terrain.params import PARAMS  # noqa: E402

SHIFT = -1.11
# A parcel straddling the lon 38.0 tile edge, at lat 37.5: with the 3 km margin the window
# stays inside the lat 37 row, so the tiles are exactly (37, 37) and (37, 38).
LON0, LAT0 = 38.0, 37.5
RING = [
    (LON0 - 0.004, LAT0 - 0.003),
    (LON0 + 0.004, LAT0 - 0.003),
    (LON0 + 0.004, LAT0 + 0.003),
    (LON0 - 0.004, LAT0 + 0.003),
]
HALF = 0.04  # degrees: the fake tiles cover the window (3 km is about 0.03 degrees)
SENTINEL = -9999.0


def plane(x, y):
    """The height in EPSG:32637 coordinates."""
    return 500.0 + 0.01 * (x - 400000.0) + 0.02 * (y - 4150000.0)


def _mem(arr, transform, crs, nodata=None):
    mf = MemoryFile()
    with mf.open(
        driver="GTiff",
        height=arr.shape[1],
        width=arr.shape[2],
        count=arr.shape[0],
        dtype="float32",
        crs=crs,
        transform=transform,
        nodata=nodata,
    ) as ds:
        ds.write(arr.astype("float32"))
    return mf


def _utm37(crs, xs, ys):
    gx, gy = np.meshgrid(xs, ys)
    x, y = warp(crs, "EPSG:32637", gx.ravel().tolist(), gy.ravel().tolist())
    return np.array(x).reshape(gx.shape), np.array(y).reshape(gx.shape)


def _gem(x0, x1, y0, y1, bands, crs="EPSG:32637", nodata=None, hole=None):
    """A tile with the plane. `hole` = (row0, row1, col0, col1) filled with the nodata value."""
    xs = np.arange(x0, x1, 15.0) + 7.5
    ys = np.arange(y1, y0, -15.0) - 7.5
    xx, yy = _utm37(crs, xs, ys)
    z = plane(xx, yy)
    if hole:
        r0, r1, c0, c1 = hole
        z[r0:r1, c0:c1] = nodata
    return _mem(np.stack([z] * bands), from_origin(x0, y1, 15, 15), crs, nodata)


def _glo(lon0, lon1, lat0, lat1):
    px = 1 / 3600
    lons = np.arange(lon0, lon1, px) + px / 2
    lats = np.arange(lat1, lat0, -px) - px / 2
    xx, yy = _utm37("EPSG:4326", lons, lats)
    return _mem((plane(xx, yy) - 3.7)[None], from_origin(lon0, lat1, px, px), "EPSG:4326")


def _make_fake(gem37_crs="EPSG:32637", dtm38_hole=False):
    """Fake opener serving the tiles (37, 37) and (37, 38) keyed on the (lat, lon) in the URL.

    The tile edge is the meridian 38.0 (a slanted line in UTM 37); each GEM tile reaches 60 m
    over it so no sliver is left. GLO tiles are cut exactly at lon 38.0.
    """
    ex, _ = warp("EPSG:4326", "EPSG:32637", [LON0] * 2, [LAT0 - HALF, LAT0 + HALF])
    xw, xe = warp("EPSG:4326", "EPSG:32637", [LON0 - HALF, LON0 + HALF], [LAT0, LAT0])[0]
    _, ys = warp("EPSG:4326", "EPSG:32637", [LON0] * 2, [LAT0 - HALF, LAT0 + HALF])
    y0, y1 = ys[0] // 15 * 15 - 15, ys[1] // 15 * 15 + 30
    x0, x1 = xw // 15 * 15 - 15, xe // 15 * 15 + 30
    lo, hi = min(ex) // 15 * 15 - 60, max(ex) // 15 * 15 + 75
    # The west tile may sit in another UTM zone (bilinear path); its grid is in that zone.
    if gem37_crs != "EPSG:32637":
        # Pad: a rotated grid needs a larger rectangle to cover the same area.
        wx0, wy0 = warp("EPSG:32637", gem37_crs, [x0 - 600], [y0 - 600])
        wx1, wy1 = warp("EPSG:32637", gem37_crs, [hi + 600], [y1 + 600])
        w_ext = (
            wx0[0] // 15 * 15,
            wx1[0] // 15 * 15 + 15,
            wy0[0] // 15 * 15,
            wy1[0] // 15 * 15 + 15,
        )
    else:
        w_ext = (x0, hi, y0, y1)
    # Hole: a block of sentinel values inside the east tile but away from the parcel.
    hole = None
    if dtm38_hole:
        rows = round((y1 - y0) / 15)
        hole = (rows // 2 - 15, rows // 2 + 15, 60, 100)
    files = {
        ("dtm", 37): _gem(*w_ext[:2], *w_ext[2:], 1, crs=gem37_crs),
        ("dsm", 37): _gem(*w_ext[:2], *w_ext[2:], 5, crs=gem37_crs),
        ("dtm", 38): _gem(lo, x1, y0, y1, 1, nodata=SENTINEL if dtm38_hole else None, hole=hole),
        ("dsm", 38): _gem(lo, x1, y0, y1, 5),
        ("glo", 37): _glo(LON0 - HALF, LON0, LAT0 - HALF, LAT0 + HALF),
        ("glo", 38): _glo(LON0, LON0 + HALF, LAT0 - HALF, LAT0 + HALF),
    }
    opened = []

    def opener(path):
        assert path.startswith("/vsicurl/")
        opened.append(path[len("/vsicurl/") :])
        if "copernicus" in path:
            m = re.search(r"_N(\d+)_00_E(\d+)_00_DEM\.tif$", path)
            key = ("glo", int(m.group(2)))
            assert int(m.group(1)) == 37, path
        else:
            m = re.search(r"/w(\d+)s(\d+)/(dtm|dsm)/zall/mosaic\.tif$", path)
            key = (m.group(3), int(m.group(1)))
            assert int(m.group(2)) == 37, path
        return files[key].open()

    opener.opened = opened
    return opener


EXPECTED_URLS = {
    sources.gem_url("dtm", 37, 37),
    sources.gem_url("dsm", 37, 37),
    sources.glo_url(37, 37),
    sources.gem_url("dtm", 37, 38),
    sources.gem_url("dsm", 37, 38),
    sources.glo_url(37, 38),
}


def _check_parcel(grids, t15, tol_gem=0.01):
    p = grids.parcel
    assert p.sum() > 20 and grids.parcel30.sum() > 5
    for a in (grids.gem_dtm, grids.gem_dsm, grids.gem_p5, grids.gem_p95, grids.glo):
        assert not np.isnan(a[p]).any()
    rows, cols = np.nonzero(p)
    xs, ys = t15 @ (cols + 0.5, rows + 0.5)
    expect = plane(np.asarray(xs), np.asarray(ys))
    assert np.abs(grids.gem_dtm[p] - expect).max() < tol_gem
    assert np.abs(grids.gem_dsm[p] - expect).max() < tol_gem
    assert np.abs(grids.glo[p] - (expect - 3.7 + SHIFT)).max() < 0.2
    # The seam: columns on both sides of lon 38.0 are inside the parcel.
    lon = np.asarray(warp("EPSG:32637", "EPSG:4326", list(xs), list(ys))[0])
    assert (lon < LON0).any() and (lon > LON0).any()


def test_urls():
    assert sources.gem_url("dtm", 36, 37).endswith("/p30_p30/w37s36/dtm/zall/mosaic.tif")
    assert "N36_00_E037_00_DEM" in sources.glo_url(36, 37)


def test_unsupported_tile():
    with pytest.raises(sources.TerrainError):
        sources.gem_url("dtm", -1, 37)
    with pytest.raises(sources.TerrainError):
        sources.tiles_for((37.0, -1.5, 37.5, -0.5))


def test_tiles_for_edge_window():
    assert sources.tiles_for((37.9, 36.2, 38.1, 36.4)) == [(36, 37), (36, 38)]
    assert sources.tiles_for((37.2, 36.2, 37.9, 36.4)) == [(36, 37)]


def test_open_failure_names_url():
    def bad(path):
        raise OSError("nope")

    with pytest.raises(sources.TerrainError, match="dtm"):
        sources.load(RING, PARAMS, opener=bad, geoid=lambda lon, lat: 0.0)


def test_read_failure_names_url():
    class Boom:
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        @property
        def crs(self):
            raise RuntimeError("HTTP timeout")

    with pytest.raises(sources.TerrainError, match="GEM-15 dtm tile could not be read") as e:
        sources.load(RING, PARAMS, opener=lambda path: Boom(), geoid=lambda lon, lat: 0.0)
    # The tile name (a coarse location) stays out of the message, in `url` only.
    assert "w37s37" not in str(e.value)
    assert e.value.url.endswith("w37s37/dtm/zall/mosaic.tif")


def test_load_mosaics_two_tiles_without_seam():
    fake = _make_fake()
    grids, t15, crs = sources.load(RING, PARAMS, opener=fake, geoid=lambda lon, lat: SHIFT)
    assert crs == "EPSG:32637"
    assert t15.a == 15 and t15.e == -15 and t15.c % 15 == 0 and t15.f % 15 == 0
    h, w = grids.gem_dtm.shape
    assert h % 2 == 0 and w % 2 == 0
    assert grids.glo30.shape == (h // 2, w // 2) == grids.parcel30.shape
    assert set(fake.opened) == EXPECTED_URLS and len(fake.opened) == 6
    _check_parcel(grids, t15)


def test_load_other_utm_zone_tile_and_nodata_sentinel():
    # The west GEM tile is in EPSG:32636 (bilinear path); the east dtm tile has a block of
    # -9999 declared as nodata, away from the parcel.
    fake = _make_fake(gem37_crs="EPSG:32636", dtm38_hole=True)
    grids, t15, _ = sources.load(RING, PARAMS, opener=fake, geoid=lambda lon, lat: SHIFT)
    assert set(fake.opened) == EXPECTED_URLS
    _check_parcel(grids, t15, tol_gem=0.15)
    finite = grids.gem_dtm[np.isfinite(grids.gem_dtm)]
    assert finite.min() > 0  # no sentinel (or sentinel-blended value) anywhere in the window
    assert np.isnan(grids.gem_dtm).any()  # the hole stays a hole


def test_to_lonlat_roundtrip():
    t = Affine(15, 0, 420000, 0, -15, 4100000)
    fc = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {},
                "geometry": {"type": "Point", "coordinates": [2.0, 3.0]},
            },
            {
                "type": "Feature",
                "properties": {},
                "geometry": {"type": "LineString", "coordinates": [[0.5, 0.5], [1.5, 0.5]]},
            },
        ],
    }
    out = sources.to_lonlat(fc, t, "EPSG:32637")
    lon, lat = out["features"][0]["geometry"]["coordinates"]
    (bx,), (by,) = warp("EPSG:4326", "EPSG:32637", [lon], [lat])
    assert (bx, by) == pytest.approx((420030.0, 4099955.0), abs=0.2)
    assert len(out["features"][1]["geometry"]["coordinates"]) == 2
