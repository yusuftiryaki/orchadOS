"""Satellite observations (İP21): scene choice, the reflectance offset, statistics."""

import json
from datetime import UTC, date, datetime

import numpy as np
import pytest

from orchados_pipeline.satellite import db, derive, scenes, update
from orchados_pipeline.satellite.raster import RasterError, window_of

RING = [(38.751, 37.271), (38.754, 37.271), (38.754, 37.274), (38.751, 37.274)]
FOOTPRINT = {
    "type": "Polygon",
    "coordinates": [[[38, 37], [39, 37], [39, 38], [38, 38], [38, 37]]],
}


def feature(day="2025-08-19", collection=scenes.C1, cloud=1.0, footprint=FOOTPRINT, **props):
    return {
        "id": f"{collection}_{day}_{cloud}",
        "collection": collection,
        "geometry": footprint,
        "properties": {"datetime": f"{day}T08:18:05Z", "eo:cloud_cover": cloud, **props},
        "assets": {b: {"href": f"https://x.example/{b}.tif"} for b in scenes.BANDS},
    }


def test_offset_of_known_and_ambiguous_files():
    assert scenes.offset_of(scenes.C1, {}) == 1000
    old = {"s2:processing_baseline": "02.14", "earthsearch:boa_offset_applied": False}
    assert scenes.offset_of(scenes.V0, old) == 0
    done = {"s2:processing_baseline": "05.09", "earthsearch:boa_offset_applied": True}
    assert scenes.offset_of(scenes.V0, done) == 0
    # The trap of summer 2022: baseline 04.00 without the flag.
    unknown = {"s2:processing_baseline": "04.00", "earthsearch:boa_offset_applied": False}
    assert scenes.offset_of(scenes.V0, unknown) is None
    assert scenes.offset_of(scenes.V0, {"s2:processing_baseline": "x"}) is None
    assert scenes.offset_of(scenes.V0, {}) is None


def test_search_box_does_not_give_the_parcel_away():
    box = scenes.search_box(RING)
    assert box == (38.75, 37.25, 39.0, 37.5)


def test_choose_one_scene_a_day_c1_first_and_covering():
    v0 = {"s2:processing_baseline": "05.00", "earthsearch:boa_offset_applied": True}
    away = {"type": "Polygon", "coordinates": [[[30, 37], [31, 37], [31, 38], [30, 38], [30, 37]]]}
    got = scenes.choose(
        [
            feature("2025-08-19", scenes.V0, 0.0, **v0),
            feature("2025-08-19", scenes.C1, 9.0),
            feature("2025-08-19", scenes.C1, 5.0),
            feature("2025-08-16", scenes.V0, 2.0, **v0),
            feature("2025-08-24", footprint=away),
            feature("2025-08-25", cloud=95.0),
            feature("2022-07-07", scenes.V0, 0.0, **{"s2:processing_baseline": "04.00"}),
        ],
        RING,
    )
    assert [(s.day.isoformat(), s.collection, s.cloud_cover, s.offset_dn) for s in got] == [
        ("2025-08-16", scenes.V0, 2.0, 0),
        ("2025-08-19", scenes.C1, 5.0, 1000),
    ]


def test_search_follows_pages_and_asks_only_for_the_cell():
    bodies = []

    def post(_url, body):
        bodies.append(body)
        if body["collections"] == [scenes.C1] and "token" not in body:
            return {
                "features": [feature()],
                "links": [{"rel": "next", "body": {**body, "token": "2"}}],
            }
        return {"features": [feature("2025-08-20")], "links": []}

    got = scenes.search(RING, date(2025, 8, 1), date(2025, 8, 31), post)
    assert len(got) == 3 and len(bodies) == 3
    assert all(b["bbox"] == [38.75, 37.25, 39.0, 37.5] for b in bodies)
    assert "38.751" not in json.dumps(bodies)
    with pytest.raises(scenes.SceneError):
        scenes.search(RING, date(2025, 8, 1), date(2025, 8, 2), lambda _u, _b: {"code": "500"})


def square(side=200.0):
    return np.array([[0.0, 0.0], [side, 0.0], [side, side], [0.0, side]])


def test_inside_mask_leaves_the_edge_out():
    w = window_of(square())
    assert (w.rows, w.cols, w.left, w.top) == (20, 20, 0, 200)
    m = derive.inside_mask(w, square())
    # Centres 5 m from the edge are out (EDGE_M 8 m), 15 m are in.
    assert m.sum() == 18 * 18 and not m[0].any() and m[1, 1]
    closed = np.vstack([square(), square()[:1]])
    assert (derive.inside_mask(w, closed) == m).all()


def arrays(red=2000, nir=3000, scl=5):
    shape = (20, 20)
    return (
        np.full(shape, red, np.uint16),
        np.full(shape, nir, np.uint16),
        np.full(shape, scl, np.uint8),
    )


def test_stats_offset_and_clear_mask():
    w = window_of(square())
    m = derive.inside_mask(w, square())
    red, nir, scl = arrays()
    s = derive.stats(w, m, red, nir, scl, 1000)
    assert s.clear_fraction == 1 and s.pixel_count == 324
    assert s.ndvi_median == pytest.approx((0.2 - 0.1) / (0.2 + 0.1))
    assert derive.stats(w, m, red, nir, scl, 0).ndvi_median == pytest.approx(0.2)
    scl[:, :10] = 9
    half = derive.stats(w, m, red, nir, scl, 1000)
    assert half.clear_fraction == pytest.approx(0.5) and len(half.cells) == 162
    # No data is not a dark pixel.
    red[:] = 0
    assert derive.stats(w, m, red, nir, scl, 1000) is None


def test_small_parcel_has_no_statistics():
    w = window_of(square(50))
    red, nir, scl = (a[: w.rows, : w.cols] for a in arrays())
    assert derive.stats(w, derive.inside_mask(w, square(50)), red, nir, scl, 0) is None


def test_fetch_keeps_clear_scenes_and_counts_unreadable_ones():
    w = window_of(square())
    s = derive.stats(w, derive.inside_mask(w, square()), *arrays(), 1000)
    cloudy = derive.Stats(0.2, 60, 0.1, 0.0, 0.2, np.empty((0, 3)))

    def read(scene, _ring):
        if scene.day == date(2025, 8, 17):
            raise RasterError("gone")
        return (cloudy if scene.day == date(2025, 8, 18) else s), "EPSG:32637"

    res = update.fetch(
        "c0000000-0000-4000-8000-000000000001",
        RING,
        date(2025, 8, 1),
        date(2025, 8, 31),
        log=lambda _m: None,
        find=lambda *_a: [feature(f"2025-08-{d}") for d in (16, 17, 18)],
        read=read,
        lonlat=lambda cells, _crs: [[38.75, 37.27, 0.3]] * len(cells),
    )
    assert (res.scenes, len(res.observations), res.failed) == (3, 1, 1)
    row = res.observations[0]
    assert row["observed_at"].startswith("2025-08-16") and row["pixel_count"] == 324
    assert row["source"] == "sentinel2_l2a" and row["method_version"] == "0.1.0"


def test_first_day_reaches_the_previous_summer():
    today = date(2026, 11, 30)
    assert update.first_day(None, today) < date(2025, 8, 1)
    assert update.first_day("2026-11-20T08:20:00+00:00", today) == date(2026, 11, 10)


def test_outer_ring_and_record_sql():
    closed = [*RING, RING[0]]
    assert update.outer_ring({"type": "Polygon", "coordinates": [closed]}) == RING
    with pytest.raises(ValueError):
        update.outer_ring({"type": "Point", "coordinates": [1, 2]})
    assert "rollback" in db.record_sql({"observations": []}, True)
    assert "commit" in db.record_sql({"observations": []}, False)
    with pytest.raises(db.DbError):
        db.record_sql({"observations": ["$sat$"]}, False)


def test_scene_times_are_utc():
    s = scenes.scene_of(feature())
    assert s.observed_at == datetime(2025, 8, 19, 8, 18, 5, tzinfo=UTC)
