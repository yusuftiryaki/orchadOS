import numpy as np
import pytest

pytest.importorskip("rasterio")

import rasterio  # noqa: E402
from rasterio.io import MemoryFile  # noqa: E402
from rasterio.transform import Affine, from_origin  # noqa: E402
from rasterio.warp import transform as warp  # noqa: E402

from orchados_pipeline.terrain import sources  # noqa: E402
from orchados_pipeline.terrain.params import PARAMS  # noqa: E402

SHIFT = -1.11
LON0, LAT0 = 38.0, 37.0


def plane(x, y):
    return 500.0 + 0.01 * (x - 400000.0) + 0.02 * (y - 4100000.0)


def _mem(arr, transform, crs):
    mf = MemoryFile()
    with mf.open(
        driver="GTiff",
        height=arr.shape[1],
        width=arr.shape[2],
        count=arr.shape[0],
        dtype="float32",
        crs=crs,
        transform=transform,
        nodata=None,
    ) as ds:
        ds.write(arr.astype("float32"))
    return mf


def _gem(x0, x1, y0, y1, bands):
    xs = np.arange(x0, x1, 15.0) + 7.5
    ys = np.arange(y1, y0, -15.0) - 7.5
    z = plane(xs[None, :], ys[:, None])
    arr = np.stack([z] * bands)
    return _mem(arr, from_origin(x0, y1, 15, 15), "EPSG:32637")


def _glo(lon0, lon1, lat0, lat1):
    px = 1 / 3600
    lons = np.arange(lon0, lon1, px) + px / 2
    lats = np.arange(lat1, lat0, -px) - px / 2
    gx, gy = np.meshgrid(lons, lats)
    xx, yy = warp("EPSG:4326", "EPSG:32637", gx.ravel().tolist(), gy.ravel().tolist())
    xx, yy = np.array(xx).reshape(gx.shape), np.array(yy).reshape(gx.shape)
    arr = (plane(xx, yy) - 3.7)[None]
    return _mem(arr, from_origin(lon0, lat1, px, px), "EPSG:4326")


@pytest.fixture
def fake():
    xs, ys = warp(
        "EPSG:4326",
        "EPSG:32637",
        [LON0 - 0.03, LON0, LON0 + 0.03],
        [LAT0 - 0.03, LAT0, LAT0 + 0.03],
    )
    split = float(np.floor(xs[1] / 15) * 15)
    x0, x1, y0, y1 = float(xs[0]) // 15 * 15, float(xs[2]) // 15 * 15 + 15, ys[0], ys[2]
    y0, y1 = y0 // 15 * 15, y1 // 15 * 15 + 15
    files = {
        ("dtm", 37): _gem(x0, split, y0, y1, 1),
        ("dtm", 38): _gem(split, x1, y0, y1, 1),
        ("dsm", 37): _gem(x0, split, y0, y1, 5),
        ("dsm", 38): _gem(split, x1, y0, y1, 5),
        ("glo", 37): _glo(LON0 - 0.03, LON0, LAT0 - 0.03, LAT0 + 0.03),
        ("glo", 38): _glo(LON0, LON0 + 0.03, LAT0 - 0.03, LAT0 + 0.03),
    }
    # The GEM tiles are split by UTM x here; both tiles are asked for since the window crosses
    # lon 38.0, and each tile name maps to its half.
    opened = []

    def opener(path):
        assert path.startswith("/vsicurl/")
        opened.append(path)
        if "copernicus" in path:
            key = ("glo", 37 if "E037" in path else 38)
        else:
            kind = "dtm" if "/dtm/" in path else "dsm"
            key = (kind, 37 if "/w37s37/" in path else 38)
        return files[key].open()

    opener.opened = opened
    opener.files = files
    return opener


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

    ring = [(LON0 - 0.001, LAT0), (LON0 + 0.001, LAT0), (LON0, LAT0 + 0.001)]
    with pytest.raises(sources.TerrainError, match="dtm"):
        sources.load(ring, PARAMS, opener=bad, geoid=lambda lon, lat: 0.0)


def test_load_mosaics_two_tiles_without_seam(fake):
    ring = [
        (LON0 - 0.004, LAT0 - 0.003),
        (LON0 + 0.004, LAT0 - 0.003),
        (LON0 + 0.004, LAT0 + 0.003),
        (LON0 - 0.004, LAT0 + 0.003),
    ]
    grids, t15, crs = sources.load(ring, PARAMS, opener=fake, geoid=lambda lon, lat: SHIFT)
    assert crs == "EPSG:32637"
    assert t15.a == 15 and t15.e == -15 and t15.c % 15 == 0 and t15.f % 15 == 0
    h, w = grids.gem_dtm.shape
    assert h % 2 == 0 and w % 2 == 0
    assert grids.glo30.shape == (h // 2, w // 2) == grids.parcel30.shape
    assert grids.parcel.sum() > 20 and grids.parcel30.sum() > 5
    p = grids.parcel
    for a in (grids.gem_dtm, grids.gem_dsm, grids.gem_p5, grids.gem_p95, grids.glo):
        assert not np.isnan(a[p]).any()
    rows, cols = np.nonzero(p)
    xs, ys = t15 @ (cols + 0.5, rows + 0.5)
    expect = plane(np.asarray(xs), np.asarray(ys))
    assert np.abs(grids.gem_dtm[p] - expect).max() < 0.01
    assert np.abs(grids.glo[p] - (expect - 3.7 + SHIFT)).max() < 0.2
    # Both tiles were read.
    assert any("/w38s37/" in o for o in fake.opened) and any("/w37s37/" in o for o in fake.opened)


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
    back = (bx, by)
    assert back == pytest.approx((420030.0, 4099955.0), abs=0.2)
    assert len(out["features"][1]["geometry"]["coordinates"]) == 2
    assert rasterio  # keep import used
