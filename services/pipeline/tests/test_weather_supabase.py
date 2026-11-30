"""The weather payload against the local database's private.record_weather (İP19-A).

Read-only or rolled back: every write runs inside a transaction that ends in
rollback, so the database stays as `pnpm db:reset` left it. Skipped when the local
stack does not answer or the weather migration (İP19-A) is not applied.
"""

from __future__ import annotations

import json
from datetime import date

import pytest

from orchados_pipeline.weather import db as wdb
from orchados_pipeline.weather import payload as wp
from orchados_pipeline.weather import sources as ws

pytestmark = pytest.mark.supabase


def _db() -> wdb.Psql:
    try:
        db = wdb.Psql("local")
        db.query("select 1;")
    except (wdb.DbError, OSError) as e:
        pytest.skip(f"local Supabase not reachable (pnpm db:start && pnpm db:reset): {e}")
    have = db.json(
        "select json_build_object("
        "'record', to_regprocedure('private.record_weather(jsonb)') is not null, "
        "'points', to_regprocedure('private.weather_fetch_points()') is not null)::text;"
    )
    if not (have["record"] and have["points"]):
        pytest.skip(
            "private.record_weather / private.weather_fetch_points missing: the İP19-A "
            "migration is not applied to the local database"
        )
    return db


def _payload() -> dict:
    # a cell far from any seed parcel, synthetic source
    cells = ws.cells_for_points("synthetic", [(10.02, 10.03)])
    src = ws.SyntheticSource()
    p = wp.fetch_payload(src, cells, date(2026, 1, 1), date(2026, 1, 5), "2026-01-06T00:00:00Z")
    p["normals"] = [
        {
            **cells[0].ref(),
            "period": "1991-2020",
            "month_day": md,
            "precip_mm": 1.5,
            "chill_hours": 10.0,
            "chill_portions": 0.6,
            "method_version": "test",
            "fetched_at": "2026-01-06T00:00:00Z",
        }
        for md in ("01-01", "02-29")
    ]
    return p


def test_record_weather_accepts_the_payload_and_skips_repeats():
    db = _db()
    p = _payload()
    q = wdb._quote(p)
    rows = db.query(
        "begin;\n"
        f"select private.record_weather({q})::text;\n"
        f"select private.record_weather({q})::text;\n"
        "rollback;\n"
    )
    first, second = (json.loads(r) for r in rows if r.startswith("{"))
    assert first.get("cells_inserted") == 1
    assert first.get("daily_inserted") == len(p["daily"])
    assert first.get("normals_inserted") == 2
    assert second.get("daily_inserted") == 0
    assert second.get("daily_skipped") == len(p["daily"])


def test_record_weather_dry_run_leaves_nothing():
    db = _db()
    p = _payload()
    res = wdb.record(db, p, dry_run=True)
    assert res.get("daily_inserted") == len(p["daily"])
    left = db.query(
        "select count(*) from public.weather_cell where source = 'synthetic' "
        "and round(grid_lat::numeric, 4) = 10.0 and round(grid_lon::numeric, 4) = 10.0;"
    )
    assert left == ["0"]


def test_weather_fetch_points_shape():
    db = _db()
    for pt in wdb.fetch_points(db):
        assert -90 <= pt["lat"] <= 90 and -180 <= pt["lon"] <= 180 and pt["parcel_id"]
