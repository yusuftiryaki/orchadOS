"""The demo parcels' synthetic weather (İP19-D, dataset version 7): cells, payload,
time stamps, the story the cards tell, the build and the SQL step."""

from __future__ import annotations

import json
import re
from datetime import date, datetime, timedelta

import pytest

from orchados_pipeline.demo import build as demo_build
from orchados_pipeline.demo import dataset, sqlgen
from orchados_pipeline.demo import weather as demo_weather
from orchados_pipeline.demo.loader import insert_counts
from orchados_pipeline.weather import METHOD_VERSION_DEFAULT
from orchados_pipeline.weather import payload as wpayload
from orchados_pipeline.weather.sources import SyntheticSource, cells_for_points

LATE = ("03-15", "05-15")  # weather-v1 late_frost_window
CHILL_END = "03-01"


@pytest.fixture(scope="module")
def built():
    root, manifest = demo_build.build("test", log=lambda _m: None)  # reuses the cache
    return root, manifest, demo_build.read_weather(root, manifest)


@pytest.fixture(scope="module")
def daily(built):
    return {r["day"]: r for r in built[2]["daily"]}


def test_one_synthetic_cell_from_the_parcels_centroids():
    cells = demo_weather.cells()
    assert [(c.source, c.grid_lat, c.grid_lon) for c in cells] == [("synthetic", 36.8, 37.8)]
    for p in dataset.PARCELS:
        lat, lon = demo_weather.centroid(p)
        # The centroid lies inside the parcel, near its middle (not the origin corner).
        clat, clon = p.to_latlon(p.length_m / 2, p.width_m / 2)
        assert abs(lat - clat) < 1e-4 and abs(lon - clon) < 1e-4
        assert cells_for_points("synthetic", [(lat, lon)])[0].key == cells[0].key


def test_range_follows_the_visits():
    ds = dataset.load()
    assert demo_weather.FIRST_DAY == date(2024, 10, 1)
    published = [v.published_at for v in ds.visits if v.published_at]
    assert demo_weather.LAST_DAY == max(published).date()
    earliest = min(published)
    assert demo_weather.FIRST_DAY <= date(earliest.year - (earliest.month < 10), 10, 1)
    # Clear of the web tests' synthetic fixture on the same cell, whose last two
    # days (2026-09-30, 2026-10-01) are preliminary: a final demo row would win.
    assert demo_weather.LAST_DAY < date(2026, 9, 30)


def test_card_periods_follow_the_portal():
    ds = dataset.load()
    got = {v.key: (str(a), str(b)) for v, a, b in demo_weather.card_periods(ds)}
    assert got == {
        "A-SCN25": ("2025-04-17", "2025-07-15"),  # first box: the last 90 days
        "A-WIN26": ("2025-07-16", "2026-01-20"),
        "A-PRN26": ("2026-01-21", "2026-02-24"),
        "A-SCN26": ("2026-02-25", "2026-07-14"),
        "B-SCN26": ("2026-04-18", "2026-07-16"),
    }
    assert set(demo_weather.STORY) <= set(got)


def test_payload_is_the_pipelines_synthetic_source():
    """The daily rows are weather fetch --source synthetic with the demo's seed;
    only the fetch time stamps differ (the next morning)."""
    cells = demo_weather.cells()
    p = demo_weather.payload(period="1991-1992")
    ref = wpayload.fetch_payload(
        SyntheticSource(demo_weather.SEED),
        cells,
        demo_weather.FIRST_DAY,
        demo_weather.LAST_DAY,
        "x",
    )
    assert p["dataset"] == SyntheticSource.dataset and p["method_version"] == METHOD_VERSION_DEFAULT
    assert p["cells"] == [{**cells[0].ref(), "resolution_deg": 0.1, "elevation_m": 850.0}]
    strip = ("fetched_at", "method_version")
    assert [{k: v for k, v in r.items() if k not in strip} for r in p["daily"]] == [
        {k: v for k, v in r.items() if k not in strip} for r in ref["daily"]
    ]
    days = [r["day"] for r in p["daily"]]
    n = (demo_weather.LAST_DAY - demo_weather.FIRST_DAY).days + 1
    assert len(days) == n and days[0] == "2024-10-01" and days[-1] == str(demo_weather.LAST_DAY)
    for r in p["daily"]:
        d = date.fromisoformat(r["day"])
        assert r["fetched_at"] == f"{d + timedelta(days=1)}T04:30:00+00:00"
        assert r["status"] == "final" and r["source"] == "synthetic"
    assert len(p["normals"]) == 366 and {n["period"] for n in p["normals"]} == {"1991-1992"}
    assert all(n["fetched_at"] == demo_weather.NORMALS_FETCHED_AT for n in p["normals"])


def test_payload_has_the_hours_of_the_same_days():
    """Version 12 (İP24): one final block per cell, every hour of FIRST_DAY..LAST_DAY,
    the pipeline's hourly blocks of the same source and seed."""
    from orchados_pipeline.weather import hourly as whourly

    cells = demo_weather.cells()
    p = demo_weather.payload(period="1991-1992")
    (b,) = p["hourly"]
    n = (demo_weather.LAST_DAY - demo_weather.FIRST_DAY).days + 1
    assert b["start_utc"] == "2024-09-30T21:00:00Z" and len(b["t_c"]) == n * 24
    assert b["status"] == "final" and b["fetched_at"] == demo_weather.HOURLY_FETCHED_AT
    assert all(x is not None for x in b["t_c"])
    ref = whourly.blocks_for_cells(
        SyntheticSource(demo_weather.SEED),
        cells,
        {cells[0].key: (demo_weather.FIRST_DAY, demo_weather.LAST_DAY)},
        demo_weather.HOURLY_FETCHED_AT,
    )
    assert p["hourly"] == ref
    # the late frost of A's summer 2026 box is a frost hour the replay can show
    i0 = (date(2026, 3, 15) - demo_weather.FIRST_DAY).days * 24
    i1 = (date(2026, 5, 16) - demo_weather.FIRST_DAY).days * 24
    assert min(b["t_c"][i0:i1]) <= 0


def test_every_row_a_card_reads_was_fetched_before_its_publication(built, daily):
    """The cards read as of published_at: a row fetched later would be invisible."""
    _root, _m, payload = built
    ds = dataset.load()
    for v, first, last in demo_weather.card_periods(ds):
        start = min(first, date(last.year - (last.month < 10), 10, 1), date(2024, 11, 1))
        d = max(start, demo_weather.FIRST_DAY)
        while d <= last:
            fetched = datetime.fromisoformat(daily[str(d)]["fetched_at"])
            assert fetched <= v.published_at, (v.key, d)
            d += timedelta(days=1)
    first_pub = min(v.published_at for v, _a, _b in demo_weather.card_periods(ds))
    assert all(datetime.fromisoformat(n["fetched_at"]) <= first_pub for n in payload["normals"])


def _box(daily: dict, first: date, last: date) -> dict:
    """The summary counters the box draws from (docs/veri-modeli.md, weather-v1)."""
    rows = [daily[str(first + timedelta(days=i))] for i in range((last - first).days + 1)]
    late = [r for r in rows if LATE[0] <= r["day"][5:] <= LATE[1]]
    season = date(last.year - (last.month < 11), 11, 1)
    chill_to = min(last, date(season.year + 1, 3, 1) - timedelta(days=1))
    chill = [r for r in daily.values() if str(season) <= r["day"] <= str(chill_to)]
    return {
        "winter_nights": sum(1 for r in rows if r["t_min_c"] < 0 and r not in late),
        "late_nights": [(r["day"], r["t_min_c"]) for r in late if r["t_min_c"] < 0],
        "hot_days": sum(1 for r in rows if r["t_max_c"] >= 38),
        "chill_hours": sum(r["chill_hours"] for r in chill),
    }


def test_the_cards_tell_the_demo_story(daily):
    """metodoloji 9.1: winter boxes with frost nights and chill hours, the box that
    covers the spring with late frost nights, summer boxes with 38 °C days."""
    ds = dataset.load()
    boxes = {v.key: _box(daily, a, b) for v, a, b in demo_weather.card_periods(ds)}
    for key, wants in demo_weather.STORY.items():
        b = boxes[key]
        for want in wants:
            ok = {
                "winter_frost": b["winter_nights"] > 0,
                "chill": b["chill_hours"] > 0,
                "late_frost": len(b["late_nights"]) > 0,
                "hot": b["hot_days"] > 0,
            }[want]
            assert ok, (key, want, b)
    # A few late frost nights in March, not a frozen spring.
    assert 1 <= len(boxes["A-SCN26"]["late_nights"]) <= 8
    assert all(day < "2026-04-15" for day, _t in boxes["A-SCN26"]["late_nights"])
    assert boxes["A-WIN26"]["chill_hours"] > 500 and boxes["A-PRN26"]["winter_nights"] >= 10


def test_build_carries_the_payload(built):
    root, manifest, payload = built
    w = manifest["weather"]
    assert w["file"] == "weather.json" and w["source"] == "synthetic"
    assert (w["cells"], w["daily"], w["normals"]) == (
        1,
        (demo_weather.LAST_DAY - demo_weather.FIRST_DAY).days + 1,
        366,
    )
    assert {n["period"] for n in payload["normals"]} == {"1991-2020"}
    assert demo_build.weather_ok(root, manifest)
    assert demo_build.weather_ok(root, {**manifest, "weather": {**w, "sha256": "0" * 64}}) is False
    without = {k: v for k, v in manifest.items() if k != "weather"}
    assert demo_build.weather_ok(root, without) is False


def test_sql_records_the_payload_in_the_weather_step(built):
    root, manifest, payload = built
    script = sqlgen.generate(dataset.load(), root, manifest, sqlgen.FALLBACK_METRICS)
    sql = script.sql()
    step = sql[sql.index("-- step: weather") : sql.index("-- step: access")]
    assert step.count("private.record_weather(") == 3  # the guard, its message and the call
    assert "to_regprocedure('private.record_weather(jsonb)') is null" in step
    m = re.search(r"select private\.record_weather\('(.*?)'::jsonb\)::text", step, flags=re.S)
    daily = {k: v for k, v in payload.items() if k != "hourly"}
    assert m and json.loads(m.group(1).replace("''", "'")) == daily
    assert f"\\echo {sqlgen.WEATHER_MARK}:demo_weather_result" in step
    # Version 12: the hours through record_weather_hourly, after the cells.
    assert "to_regprocedure('private.record_weather_hourly(jsonb)') is null" in step
    h = re.search(
        r"select private\.record_weather_hourly\('(.*?)'::jsonb\)::text", step, flags=re.S
    )
    assert h and json.loads(h.group(1).replace("''", "'"))["hourly"] == payload["hourly"]
    assert step.index("record_weather_hourly('") > m.start()
    assert step.rstrip().endswith(f"\\echo {sqlgen.HOURLY_MARK}:demo_hourly_result")
    assert "insert into" not in step  # not org rows: record_weather is the one path
    # Nothing else records weather.
    assert sql.count("select private.record_weather(") == 1
    assert sql.count("select private.record_weather_hourly(") == 1


def test_insert_counts_read_the_record_weather_result():
    out = (
        "@insert public.org\nINSERT 0 1\n"
        f"{sqlgen.WEATHER_MARK}"
        '{"cells_inserted": 1, "daily_inserted": 658, "daily_skipped": 0, '
        '"normals_inserted": 366, "normals_skipped": 0}\n'
        f"{sqlgen.HOURLY_MARK}"
        '{"cells_inserted": 0, "hourly_inserted": 15792, "hourly_skipped": 0}\n'
    )
    assert insert_counts(out) == {
        "public.org": 1,
        "public.weather_cell": 1,
        "public.weather_daily": 658,
        "public.weather_normal": 366,
        "public.weather_hourly": 15792,
    }
