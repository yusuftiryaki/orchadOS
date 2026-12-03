"""weather fetch|normals|load|update: commands, update planning and the SQL they send.

The database is a fake that answers the loader's SQL; nothing here needs Supabase.
"""

from __future__ import annotations

import json
import re
from datetime import date

import pytest

from orchados_pipeline.cli import main
from orchados_pipeline.weather import db as wdb
from orchados_pipeline.weather import payload as wp
from orchados_pipeline.weather import sources as ws
from orchados_pipeline.weather import update as wu
from orchados_pipeline.weather.cli import EXIT_INCOMPLETE

TODAY = date(2026, 11, 27)

# ---------------------------------------------------------------------------------------
# Planning
# ---------------------------------------------------------------------------------------


def test_plan_range_new_cell_starts_in_the_previous_water_year():
    latest = date(2026, 11, 26)
    assert wu.plan_range(None, TODAY, latest) == (date(2025, 10, 1), latest)
    assert wu.plan_range({"exists": True, "last_day": None}, TODAY, latest)[0] == date(2025, 10, 1)
    # in September the previous water year began two Octobers ago
    assert wu.plan_range(None, date(2026, 9, 30), latest)[0] == date(2024, 10, 1)


def test_plan_range_existing_cell():
    latest = date(2026, 11, 26)
    st = {"exists": True, "last_day": "2026-11-26", "gap_from": None, "preliminary_days": []}
    assert wu.plan_range(st, TODAY, latest) == (date(2026, 11, 17), latest)  # last 10 days
    st["last_day"] = "2026-11-01"
    assert wu.plan_range(st, TODAY, latest)[0] == date(2026, 11, 2)  # missing days
    st["gap_from"] = "2026-03-04"
    assert wu.plan_range(st, TODAY, latest)[0] == date(2026, 3, 4)
    st = {
        "exists": True,
        "last_day": "2026-11-26",
        "preliminary_days": ["2026-09-20", "2026-09-30", "2026-11-20"],
    }
    # preliminary days at least 60 days old may have become final
    assert wu.plan_range(st, TODAY, latest)[0] == date(2026, 9, 20)
    st["preliminary_days"] = ["2026-10-01"]
    assert wu.plan_range(st, TODAY, latest)[0] == date(2026, 11, 17)


def test_plan_range_nothing_to_do_and_latest_day():
    assert wu.latest_day("era5_land", TODAY) == date(2026, 11, 22)
    assert wu.latest_day("synthetic", TODAY) == date(2026, 11, 26)
    st = {"exists": True, "last_day": "2026-11-26"}
    assert wu.plan_range(st, TODAY, date(2026, 11, 26), recent_days=0) is None


# ---------------------------------------------------------------------------------------
# A fake database
# ---------------------------------------------------------------------------------------


class FakeDb:
    def __init__(self, points, state=None, missing: str | None = None):
        self.points = points
        self.state = state or []
        self.missing = missing
        self.recorded: list[tuple[dict, bool]] = []
        self.hourly: list[tuple[dict, bool]] = []
        self.sql: list[str] = []

    def json(self, sql):
        return json.loads(self.query(sql)[-1])

    def query(self, sql):
        self.sql.append(sql)
        if self.missing and self.missing in sql:
            raise wdb._explain(
                f"ERROR:  function {self.missing}(jsonb) does not exist\nLINE 2: select ..."
            )
        if "private.weather_fetch_points()" in sql:
            return [json.dumps(self.points)]
        if "public.weather_cell wc" in sql:
            return [json.dumps(self.state)]
        if "private.record_weather" in sql:
            dry = "rollback;" in sql
            out = []
            for fn, text in re.findall(
                r"private\.(record_weather(?:_hourly)?)\(\$wx\$(.*?)\$wx\$::jsonb", sql, re.S
            ):
                part = json.loads(text)
                if fn == "record_weather":
                    self.recorded.append((part, dry))
                    out.append(
                        {
                            "cells_inserted": len(part["cells"]),
                            "daily_inserted": len(part["daily"]),
                        }
                    )
                else:
                    self.hourly.append((part, dry))
                    out.append({"hourly_inserted": sum(len(b["t_c"]) for b in part["hourly"])})
            return [json.dumps(o) for o in out]
        raise AssertionError(sql)


POINTS = [
    {"parcel_id": "p1", "lat": 37.061, "lon": 37.383},
    {"parcel_id": "p2", "lat": 37.07, "lon": 37.39},  # same cell
    {"parcel_id": "p3", "lat": 37.25, "lon": 37.52},
]


def test_update_synthetic_with_fake_db():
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
            },
        ],
    )
    logs = []
    res = wu.update(
        "local", "synthetic", dry_run=True, period="2019-2020", today=TODAY, db=db, log=logs.append
    )
    assert res.cells == 2
    payload, dry = db.recorded[0]
    assert dry is True
    assert [(c["grid_lat"], c["grid_lon"]) for c in payload["cells"]] == [
        (37.1, 37.4),
        (37.3, 37.5),
    ]
    assert all(c["elevation_m"] == 850.0 for c in payload["cells"])
    new = [r for r in payload["daily"] if r["grid_lat"] == 37.1]
    old = [r for r in payload["daily"] if r["grid_lat"] == 37.3]
    assert new[0]["day"] == "2025-10-01" and new[-1]["day"] == "2026-11-26"
    assert old[0]["day"] == "2026-11-17" and old[-1]["day"] == "2026-11-26"
    # only the new cell lacks normals
    assert {(n["grid_lat"], n["period"]) for n in payload["normals"]} == {(37.1, "2019-2020")}
    assert len(payload["normals"]) == 366
    for r in payload["daily"]:
        assert r["method"] == "weather_daily" and r["dataset"] == ws.SYNTHETIC_DATASET
        assert r["fetched_at"] == payload["daily"][0]["fetched_at"]
    assert any("dry run" in m for m in logs)
    # the state query names both cells
    state_sql = next(s for s in db.sql if "public.weather_cell wc" in s)
    assert "(37.1::numeric, 37.4::numeric)" in state_sql and "'synthetic'" in state_sql


def test_update_is_repeatable_and_skips_normals():
    db = FakeDb(POINTS[:1])
    a = wu.update("local", "synthetic", skip_normals=True, today=TODAY, db=db, log=lambda _m: None)
    b = wu.update("local", "synthetic", skip_normals=True, today=TODAY, db=db, log=lambda _m: None)
    strip = (
        [{k: v for k, v in r.items() if k != "fetched_at"} for r in a.payload["daily"]],
        [{k: v for k, v in r.items() if k != "fetched_at"} for r in b.payload["daily"]],
    )
    assert strip[0] == strip[1]
    assert a.payload["normals"] == [] and db.recorded[0][1] is False


def test_update_without_parcels_does_nothing():
    db = FakeDb([])
    res = wu.update("local", "synthetic", today=TODAY, db=db, log=lambda _m: None)
    assert res.cells == 0 and db.recorded == []


def test_missing_function_is_explained():
    db = FakeDb(POINTS, missing="private.weather_fetch_points")
    with pytest.raises(wdb.MissingFunction, match="İP19-A"):
        wu.update("local", "synthetic", today=TODAY, db=db, log=lambda _m: None)
    e = wdb._explain('ERROR:  relation "public.weather_cell" does not exist')
    assert isinstance(e, wdb.MissingFunction)
    e = wdb._explain("ERROR:  invalid_input\nDETAIL:  daily[0].day")
    assert not isinstance(e, wdb.MissingFunction) and "invalid_input" in str(e)


def test_record_sql_commits_or_rolls_back():
    p = {"cells": [], "daily": [], "normals": []}
    assert "record_weather_hourly" not in wdb.record_sql(p, dry_run=False)
    assert wdb.record_sql(p, dry_run=False).strip().endswith("commit;")
    assert wdb.record_sql(p, dry_run=True).strip().endswith("rollback;")
    assert "private.record_weather($wx$" in wdb.record_sql(p, dry_run=True)


def test_remote_target_needs_url_and_password(monkeypatch):
    monkeypatch.delenv("WEATHER_DB_URL", raising=False)
    with pytest.raises(wdb.DbError, match="WEATHER_DB_URL"):
        wdb.Psql("remote")
    monkeypatch.setenv("WEATHER_DB_URL", "postgresql://postgres.ref@pooler.example:5432/postgres")
    monkeypatch.delenv("PGPASSWORD", raising=False)
    with pytest.raises(wdb.DbError, match="PGPASSWORD"):
        wdb.Psql("remote")
    with pytest.raises(wdb.DbError, match="unknown target"):
        wdb.Psql("pilot")


# ---------------------------------------------------------------------------------------
# Commands
# ---------------------------------------------------------------------------------------


def test_cli_fetch_and_normals_synthetic(tmp_path):
    out = tmp_path / "wx.json"
    rc = main(
        [
            "weather",
            "fetch",
            "--source",
            "synthetic",
            "--point",
            "37.06,37.38",
            "--point",
            "37.07,37.39",
            "--from",
            "2026-01-01",
            "--to",
            "2026-01-31",
            "--out",
            str(out),
        ]
    )
    assert rc == 0
    p = json.loads(out.read_text())
    assert set(p) == {"cells", "daily", "normals", "hourly"} | set(wp.DEFAULT_KEYS)
    assert p["method"] == "weather_daily" and p["dataset"] == ws.SYNTHETIC_DATASET
    assert len(p["cells"]) == 1 and len(p["daily"]) == 31 and p["normals"] == []
    cols = {
        "source", "grid_lat", "grid_lon", "day", "t_min_c", "t_max_c", "t_mean_c", "precip_mm",
        "et0_mm", "rh_mean_pct", "wind_mean_ms", "solar_mj_m2", "chill_hours", "chill_portions",
        "hours_count", "status", "dataset", "method", "method_version", "fetched_at",
    }  # fmt: skip
    assert set(p["daily"][0]) == cols

    nout = tmp_path / "n.json"
    rc = main(
        [
            "weather",
            "normals",
            "--source",
            "synthetic",
            "--point",
            "37.06,37.38",
            "--period",
            "2019-2020",
            "--out",
            str(nout),
        ]
    )
    assert rc == 0
    n = json.loads(nout.read_text())
    assert len(n["normals"]) == 366 and n["daily"] == []
    assert set(n["normals"][0]) == {
        "source", "grid_lat", "grid_lon", "period", "month_day", "precip_mm", "chill_hours",
        "chill_portions", "method_version", "fetched_at",
    }  # fmt: skip
    assert n["cells"][0]["elevation_m"] == 850.0


def test_cli_method_version_override(tmp_path, monkeypatch):
    monkeypatch.setenv("WEATHER_METHOD_VERSION", "test-9")
    out = tmp_path / "wx.json"
    main(
        ["weather", "fetch", "--source", "synthetic", "--point", "37,37"]
        + ["--from", "2026-01-01", "--to", "2026-01-01", "--out", str(out)]
    )
    assert json.loads(out.read_text())["daily"][0]["method_version"] == "test-9"


def test_cli_load_dry_run(tmp_path, monkeypatch, capsys):
    p = tmp_path / "wx.json"
    wp.write({"cells": [], "daily": [], "normals": []}, p)
    fake = FakeDb([])
    monkeypatch.setattr(wdb, "Psql", lambda target: fake)
    assert main(["weather", "load", str(p), "--target", "local", "--dry-run"]) == 0
    assert fake.recorded[0][1] is True
    assert "dry run (rolled back)" in capsys.readouterr().out


def test_read_keeps_the_top_level_defaults(tmp_path):
    p = tmp_path / "wx.json"
    p.write_text(
        json.dumps({"fetched_at": "2026-11-27T04:30:00Z", "method_version": "x", "daily": []})
    )
    got = wp.read(p)
    assert got == {
        "fetched_at": "2026-11-27T04:30:00Z",
        "method_version": "x",
        "cells": [],
        "daily": [],
        "normals": [],
        "hourly": [],
    }


def test_cli_load_rejects_a_non_payload(tmp_path):
    p = tmp_path / "x.json"
    p.write_text('{"cells": {}}')
    assert main(["weather", "load", str(p), "--target", "local"]) == 1


def test_cli_incomplete_exit_code(tmp_path, monkeypatch):
    class Out:
        name = "era5_land"
        dataset = "x"

        def hourly(self, *a):
            raise ws.Incomplete("request budget of 0 used up")

    monkeypatch.setattr(ws, "make_source", lambda *a, **k: Out())
    rc = main(
        ["weather", "fetch", "--source", "era5_land", "--point", "37,37", "--max-requests", "0"]
        + ["--from", "2026-01-01", "--to", "2026-01-02", "--out", str(tmp_path / "o.json")]
    )
    assert rc == EXIT_INCOMPLETE
    assert not (tmp_path / "o.json").exists()


def test_cli_rejects_bad_arguments(tmp_path):
    with pytest.raises(SystemExit):
        main(["weather", "fetch", "--source", "synthetic", "--point", "37"])
    with pytest.raises(SystemExit):
        main(
            ["weather", "fetch", "--source", "synthetic", "--points-from-db"]
            + ["--from", "2026-01-01", "--to", "2026-01-02", "--out", str(tmp_path / "o")]
        )
    rc = main(
        ["weather", "fetch", "--source", "synthetic", "--point", "37,37"]
        + ["--from", "2026-01-03", "--to", "2026-01-02", "--out", str(tmp_path / "o")]
    )
    assert rc == 1
