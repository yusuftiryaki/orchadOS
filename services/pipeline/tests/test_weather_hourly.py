"""Hourly rows for the replay (İP24): blocks, the two-year window, the SQL, update and
backfill-hourly with a fake database. Synthetic data only."""

from __future__ import annotations

import json
from datetime import UTC, date, datetime, timedelta

import numpy as np
import pytest
from test_weather_cli import POINTS, FakeDb

from orchados_pipeline.cli import main
from orchados_pipeline.weather import db as wdb
from orchados_pipeline.weather import hourly as wh
from orchados_pipeline.weather import payload as wp
from orchados_pipeline.weather import sources as ws
from orchados_pipeline.weather import update as wu
from orchados_pipeline.weather.derive import Hourly

TODAY = date(2026, 11, 27)
CELL = ws.Cell("synthetic", 37.1, 37.4)


def series(start: datetime, n: int, **kw) -> Hourly:
    return Hourly(start=start, t2m_c=np.arange(n, dtype=float), **kw)


def test_a_local_day_holds_its_instants_and_the_rain_ending_then():
    # The series starts one hour before local 00:00 of 1 March (21:00 UTC).
    start = datetime(2026, 2, 28, 20, tzinfo=UTC)
    n = 30
    tp = np.zeros(n)
    tp[1] = 5.0  # the hour ending 21:00 UTC = local 00:00 of 1 March
    h = series(start, n, tp_mm=tp, u10_ms=np.full(n, 1.234), v10_ms=np.full(n, -0.5))
    (b,) = wh.blocks(h, CELL, date(2026, 3, 1), date(2026, 3, 1), dataset="d", fetched_at="f")
    assert b["start_utc"] == "2026-02-28T21:00:00Z"
    assert len(b["t_c"]) == 24 and b["t_c"][0] == 1.0
    assert b["precip_mm"][0] == 5.0
    assert b["wind_u_ms"][0] == 1.23 and b["wind_v_ms"][0] == -0.5
    assert "dewpoint_c" not in b  # the source does not give it
    assert b["method"] == "weather_hourly" and b["method_version"] == wh.METHOD_VERSION
    assert (b["source"], b["grid_lat"], b["grid_lon"]) == ("synthetic", 37.1, 37.4)


def test_blocks_split_on_status_and_trim_missing_hours():
    start = datetime(2026, 2, 28, 21, tzinfo=UTC)
    pre = np.zeros(48, dtype=bool)
    pre[30:] = True
    t = np.arange(48, dtype=float)
    t[:2] = np.nan
    t[-1] = np.nan
    h = Hourly(start=start, t2m_c=t, preliminary=pre)
    bs = wh.blocks(h, CELL, date(2026, 3, 1), date(2026, 3, 2), dataset="d", fetched_at="f")
    assert [b["status"] for b in bs] == ["final", "preliminary"]
    assert bs[0]["start_utc"] == "2026-02-28T23:00:00Z" and len(bs[0]["t_c"]) == 28
    assert bs[1]["start_utc"] == "2026-03-02T03:00:00Z" and len(bs[1]["t_c"]) == 17
    assert wh.hours_in(bs) == 45


def test_hours_outside_the_series_are_left_out():
    h = series(datetime(2026, 3, 1, 9, tzinfo=UTC), 5)
    (b,) = wh.blocks(h, CELL, date(2026, 3, 1), date(2026, 3, 1), dataset="d", fetched_at="f")
    assert b["start_utc"] == "2026-03-01T09:00:00Z" and b["t_c"] == [0.0, 1.0, 2.0, 3.0, 4.0]


def test_retention_window_and_months():
    assert wh.retention_start(TODAY) == date(2024, 11, 26)
    assert wh.clip_range(date(2020, 1, 1), date(2025, 1, 5), TODAY) == (
        date(2024, 11, 26),
        date(2025, 1, 5),
    )
    assert wh.clip_range(date(2020, 1, 1), date(2021, 1, 1), TODAY) is None
    assert wh.months(date(2025, 11, 20), date(2026, 1, 3)) == [
        (date(2025, 11, 20), date(2025, 11, 30)),
        (date(2025, 12, 1), date(2025, 12, 31)),
        (date(2026, 1, 1), date(2026, 1, 3)),
    ]


def test_synthetic_blocks_agree_with_the_daily_rows():
    src = ws.SyntheticSource()
    cells = ws.cells_for_points("synthetic", [(37.06, 37.38)])
    first = last = date(2026, 4, 4)
    bs = wh.blocks_for_cells(src, cells, {cells[0].key: (first, last)}, "2026-04-05T04:30:00Z")
    (b,) = bs
    daily = wp.daily_for_cells(src, cells, {cells[0].key: (first, last)}, "x")[0]
    assert min(b["t_c"]) == daily["t_min_c"] and max(b["t_c"]) == daily["t_max_c"]
    # the day's rain: the 24 hours ending 01:00 .. 24:00 local; the block holds those
    # ending 00:00 .. 23:00, so it misses the last hour and has the one before.
    day_after = wh.blocks_for_cells(
        src, cells, {cells[0].key: (date(2026, 4, 5), date(2026, 4, 5))}, "x"
    )[0]
    rain = sum(b["precip_mm"][1:]) + day_after["precip_mm"][0]
    assert round(rain, 2) == daily["precip_mm"]
    assert all(len(b[k]) == 24 for k in ("dewpoint_c", "precip_mm", "wind_u_ms", "wind_v_ms"))


def test_record_sql_sends_hourly_to_its_own_function():
    p = wp.build(ws.SyntheticSource(), [CELL], [], [], "2026-11-27T04:30:00Z", [{"t_c": [1]}])
    sql = wdb.record_sql(p, dry_run=True)
    assert "private.record_weather($wx$" in sql
    assert "private.record_weather_hourly($wx$" in sql
    assert sql.index("record_weather($wx$") < sql.index("record_weather_hourly(")
    hourly = json.loads(sql.split("record_weather_hourly($wx$")[1].split("$wx$")[0])
    assert hourly["hourly"] == [{"t_c": [1]}] and "cells" not in hourly
    assert hourly["method_version"] and hourly["fetched_at"] == "2026-11-27T04:30:00Z"
    only = wdb.record_sql({"hourly": [{"t_c": [1]}]}, dry_run=False)
    assert "private.record_weather($wx$" not in only and only.strip().endswith("commit;")


def test_record_merges_the_counts():
    class Rows:
        def query(self, sql):
            return [
                '{"cells_inserted": 1, "daily_inserted": 2}',
                '{"cells_inserted": 0, "hourly_inserted": 5}',
            ]

    assert wdb.record(Rows(), {"hourly": [1]}) == {
        "cells_inserted": 1,
        "daily_inserted": 2,
        "hourly_inserted": 5,
    }


def test_update_writes_the_hours_of_the_fetched_days():
    db = FakeDb(
        POINTS[:1],
        state=[
            {
                "grid_lat": 37.1,
                "grid_lon": 37.4,
                "exists": True,
                "last_day": "2026-11-20",
                "preliminary_days": [],
                "has_normals": True,
                "has_hourly": True,
            }
        ],
    )
    res = wu.update("local", "synthetic", today=TODAY, db=db, log=lambda _m: None)
    blocks = res.payload["hourly"]
    assert len(blocks) == 1
    b = blocks[0]
    # 2026-11-17 .. 2026-11-26 local: 10 days from 21:00 UTC the day before
    assert b["start_utc"] == "2026-11-16T21:00:00Z" and len(b["t_c"]) == 240
    assert db.hourly and db.hourly[0][0]["hourly"] == blocks
    assert res.recorded["hourly_inserted"] == 240


def test_update_keeps_only_two_years_of_hours():
    db = FakeDb(
        POINTS[:1],
        state=[
            {
                "grid_lat": 37.1,
                "grid_lon": 37.4,
                "exists": True,
                "last_day": "2026-11-26",
                "gap_from": "2023-01-01",
                "preliminary_days": [],
                "has_normals": True,
                "has_hourly": True,
            }
        ],
    )
    res = wu.update("local", "synthetic", today=TODAY, db=db, log=lambda _m: None)
    assert res.payload["daily"][0]["day"] == "2023-01-01"
    # hours from the first day of the window (2024-11-26 local)
    assert res.payload["hourly"][0]["start_utc"] == "2024-11-25T21:00:00Z"


def test_update_catches_up_the_hours_of_a_cell_without_any():
    db = FakeDb(
        POINTS,
        state=[
            {"grid_lat": 37.1, "grid_lon": 37.4, "exists": False},
            {
                "grid_lat": 37.3,
                "grid_lon": 37.5,
                "exists": True,
                "last_day": "2026-11-20",
                "preliminary_days": [],
                "has_normals": True,
                "has_hourly": True,
            },
        ],
    )
    logs: list[str] = []
    res = wu.update("local", "synthetic", today=TODAY, db=db, log=logs.append)
    by_cell: dict[tuple, list[dict]] = {}
    for b in res.payload["hourly"]:
        by_cell.setdefault((b["grid_lat"], b["grid_lon"]), []).append(b)
    # the new cell: the whole two-year window (from 2024-11-26 local), not only the
    # daily range from 2025-10-01
    new = by_cell[(37.1, 37.4)]
    assert new[0]["start_utc"] == "2024-11-25T21:00:00Z"
    assert sum(len(b["t_c"]) for b in new) == 731 * 24
    # the cell with hours: only the days fetched for the daily rows
    old = by_cell[(37.3, 37.5)]
    assert old[0]["start_utc"] == "2026-11-16T21:00:00Z"
    assert sum(len(b["t_c"]) for b in old) == 10 * 24
    assert any("no hourly rows yet" in m for m in logs)
    # the state query asks whether a cell has hours
    assert "public.weather_hourly h" in next(s for s in db.sql if "public.weather_cell wc" in s)


def test_catch_up_out_of_budget_leaves_the_cell_for_the_next_run():
    class Budget:
        dataset = "x"

        def hourly(self, cells, start, end):
            raise ws.Incomplete("request budget of 0 used up")

    logs: list[str] = []
    out = wu.hourly_catch_up(
        Budget(),
        [CELL],
        {CELL.key: (date(2026, 11, 1), date(2026, 11, 26))},
        TODAY,
        "2026-11-27T00:00:00Z",
        logs.append,
    )
    assert out == []
    assert any("next run continues" in m for m in logs)


def test_backfill_hourly_month_by_month():
    db = FakeDb(POINTS)
    logs: list[str] = []
    res = wu.backfill_hourly(
        "local",
        "synthetic",
        date(2026, 10, 15),
        until=date(2026, 11, 2),
        today=TODAY,
        db=db,
        log=logs.append,
    )
    assert res.cells == 2 and res.months == 2
    # record_weather only writes the cells: no daily rows, no normals
    assert db.recorded and all(not p["daily"] and not p["normals"] for p, _ in db.recorded)
    assert len(db.hourly) == 2
    first = db.hourly[0][0]["hourly"]
    assert {(b["grid_lat"], b["grid_lon"]) for b in first} == {(37.1, 37.4), (37.3, 37.5)}
    assert first[0]["start_utc"] == "2026-10-14T21:00:00Z" and len(first[0]["t_c"]) == 17 * 24
    assert len(db.hourly[1][0]["hourly"][0]["t_c"]) == 2 * 24
    assert res.recorded["hourly_inserted"] == 2 * 19 * 24
    assert any(m.startswith("2026-10:") for m in logs)


def test_backfill_hourly_before_the_window_and_after_latest():
    db = FakeDb(POINTS[:1])
    res = wu.backfill_hourly(
        "local",
        "synthetic",
        date(2020, 1, 1),
        until=date(2030, 1, 1),
        today=TODAY,
        db=db,
        log=lambda _m: None,
    )
    blocks = [b for p, _ in db.hourly for b in p["hourly"]]
    assert blocks[0]["start_utc"] == "2024-11-25T21:00:00Z"
    last = datetime.fromisoformat(blocks[-1]["start_utc"].replace("Z", "+00:00"))
    end = last + timedelta(hours=len(blocks[-1]["t_c"]) - 1)
    assert end == datetime(2026, 11, 26, 20, tzinfo=UTC)  # 23:00 local of the latest day
    assert res.months == 25


def test_cli_backfill_hourly(monkeypatch, capsys):
    fake = FakeDb(POINTS[:1])
    monkeypatch.setattr(wdb, "Psql", lambda target: fake)
    monkeypatch.setattr(wu, "local_today", lambda: TODAY)
    rc = main(
        ["weather", "backfill-hourly", "--target", "local", "--source", "synthetic"]
        + ["--since", "2026-11-01", "--dry-run"]
    )
    assert rc == 0
    assert fake.hourly and all(dry for _, dry in fake.hourly)
    assert "dry run (rolled back)" in capsys.readouterr().out
    with pytest.raises(SystemExit):
        main(["weather", "backfill-hourly", "--target", "local", "--source", "synthetic"])
