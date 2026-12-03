"""Database access for the weather loader: psql, the same path as the demo loader.

- local:  docker exec -i supabase_db_orchados psql -U postgres -d postgres
- remote: psql "$WEATHER_DB_URL" with $PGPASSWORD (session pooler, port 5432)

The writing function `private.record_weather` has no grant to any API role; the
loader connects to the database directly, so no JWT or demo claim is involved.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
from urllib.parse import urlparse

from .sources import Cell

CONTAINER = os.environ.get("WEATHER_DB_CONTAINER", "supabase_db_orchados")
TARGETS = ("local", "remote")
MIGRATION_HINT = (
    "a weather migration (İP19-A, or İP24 weather_hourly) is not applied to this database; "
    "locally: pnpm db:reset"
)


class DbError(RuntimeError):
    pass


class MissingFunction(DbError):
    pass


_MISSING = re.compile(
    r'(function (private|public)\.\w+\(.*?\) does not exist|relation "(public\.)?weather_\w+" '
    r"does not exist|schema \"private\" does not exist)"
)


def _explain(stderr: str) -> DbError:
    err = stderr.strip()
    m = _MISSING.search(err)
    if m:
        return MissingFunction(f"{m.group(1)}: {MIGRATION_HINT}")
    return DbError("psql failed: " + " | ".join(err.splitlines()[-6:]))


class Psql:
    def __init__(self, target: str):
        if target == "local":
            if shutil.which("docker") is None:
                raise DbError("docker is not installed; start the local stack with pnpm db:start")
            self.base = [
                "docker",
                "exec",
                "-i",
                CONTAINER,
                "psql",
                "-U",
                "postgres",
                "-d",
                "postgres",
            ]
        elif target == "remote":
            url = os.environ.get("WEATHER_DB_URL")
            if not url:
                raise DbError("WEATHER_DB_URL is not set (session pooler address, port 5432)")
            if not os.environ.get("PGPASSWORD") and not urlparse(url).password:
                raise DbError("PGPASSWORD is not set (the project's database password)")
            if shutil.which("psql") is None:
                raise DbError("psql is not installed")
            self.base = ["psql", url]
        else:
            raise DbError(f"unknown target {target!r} (local or remote)")
        self.target = target

    def query(self, sql: str) -> list[str]:
        args = self.base + ["-X", "-q", "-At", "-v", "ON_ERROR_STOP=1"]
        res = subprocess.run(args, input=sql, capture_output=True, text=True)
        if res.returncode != 0:
            raise _explain(res.stderr)
        return [line for line in res.stdout.splitlines() if line.strip()]

    def json(self, sql: str):
        rows = self.query(sql)
        return json.loads(rows[-1]) if rows else None


def _quote(payload: dict) -> str:
    text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    tag = "$wx$"
    if tag in text:
        raise DbError("payload contains the quoting tag")
    return f"{tag}{text}{tag}::jsonb"


DEFAULTS = ("fetched_at", "dataset", "method", "method_version")


def record_sql(payload: dict, dry_run: bool) -> str:
    """One transaction; --dry-run rolls it back (the functions' results are still shown).

    cells[], daily[] and normals[] go to private.record_weather; hourly[] (İP24), when
    there is any, to private.record_weather_hourly in the same transaction, after
    the cells exist."""
    end = "rollback" if dry_run else "commit"
    hourly = payload.get("hourly") or []
    daily = {k: v for k, v in payload.items() if k != "hourly"}
    sql = "begin;\n"
    if daily.get("cells") or daily.get("daily") or daily.get("normals") or not hourly:
        sql += f"select private.record_weather({_quote(daily)})::text;\n"
    if hourly:
        part = {k: payload[k] for k in DEFAULTS if k in payload}
        part["hourly"] = hourly
        sql += f"select private.record_weather_hourly({_quote(part)})::text;\n"
    return sql + f"{end};\n"


def record(db: Psql, payload: dict, dry_run: bool = False) -> dict:
    """The functions' counts, merged (cells_inserted of both summed)."""
    rows = db.query(record_sql(payload, dry_run))
    out: dict = {}
    for line in rows:
        if line.startswith("{"):
            for k, v in json.loads(line).items():
                out[k] = out.get(k, 0) + v if isinstance(v, int) and k in out else v
    return out


def fetch_points(db: Psql) -> list[dict]:
    rows = db.json(
        "select coalesce(json_agg(json_build_object('parcel_id', parcel_id, 'lat', lat, "
        "'lon', lon) order by parcel_id), '[]'::json)::text "
        "from private.weather_fetch_points();"
    )
    return [r for r in rows or [] if r.get("lat") is not None and r.get("lon") is not None]


def cell_state_sql(source: str, cells: list[Cell], period: str) -> str:
    values = ", ".join(f"({c.grid_lat}::numeric, {c.grid_lon}::numeric)" for c in cells)
    src = source.replace("'", "''")
    per = period.replace("'", "''")
    return f"""
with c(glat, glon) as (values {values}),
cell as (
  select c.glat, c.glon, wc.id
  from c
  left join public.weather_cell wc
    on wc.source = '{src}'
   and wc.grid_lat = c.glat::numeric(9, 6)
   and wc.grid_lon = c.glon::numeric(9, 6)
),
d as (
  select cell.glat, cell.glon, wd.day, bool_or(wd.status = 'final') as has_final
  from cell join public.weather_daily wd on wd.weather_cell_id = cell.id
  group by cell.glat, cell.glon, wd.day
)
select coalesce(json_agg(json_build_object(
  'grid_lat', cell.glat,
  'grid_lon', cell.glon,
  'exists', cell.id is not null,
  'first_day', (select min(day) from d where d.glat = cell.glat and d.glon = cell.glon),
  'last_day', (select max(day) from d where d.glat = cell.glat and d.glon = cell.glon),
  'gap_from', (
    select min(g.day)::date
    from generate_series(
      (select min(day) from d where d.glat = cell.glat and d.glon = cell.glon),
      (select max(day) from d where d.glat = cell.glat and d.glon = cell.glon),
      interval '1 day') g(day)
    where not exists (
      select 1 from d where d.glat = cell.glat and d.glon = cell.glon and d.day = g.day::date)),
  'preliminary_days', (
    select coalesce(json_agg(day order by day), '[]'::json)
    from d where d.glat = cell.glat and d.glon = cell.glon and not d.has_final),
  'has_normals', exists (
    select 1 from public.weather_normal n
    where n.weather_cell_id = cell.id and n.period = '{per}'),
  'has_hourly', exists (
    select 1 from public.weather_hourly h where h.weather_cell_id = cell.id)
)), '[]'::json)::text
from cell;
"""


def cell_state(db: Psql, source: str, cells: list[Cell], period: str) -> dict[tuple, dict]:
    if not cells:
        return {}
    rows = db.json(cell_state_sql(source, cells, period)) or []
    out = {}
    for r in rows:
        out[(source, round(float(r["grid_lat"]), 6), round(float(r["grid_lon"]), 6))] = r
    return out
