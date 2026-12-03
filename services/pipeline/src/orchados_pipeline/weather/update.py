"""`weather update`: bring every cell of the active parcels up to date.

For each cell of `private.weather_fetch_points()`:
- a new cell: from 1 October of the previous water year;
- otherwise from the earliest of: the first missing day after the last one held,
  the first gap, the last RECENT_DAYS days, and the preliminary days old enough to
  have been replaced by final data;
to the latest day the source has. Days that come out the same as the current row
are skipped by `private.record_weather`, so the update can run any number of
times. Cells without normals of the period also get them (unless skip_normals).

The hours of the same days (İP24, weather/hourly.py) go along, within the last two
years. A cell with no hourly rows yet (a new cell, or one from before İP24) catches
up: its hours go back to the start of the two-year window (hourly_catch_up). That
fetch reads the source month by month through its cache and within the CDS request
budget; when the budget runs out the cell's hours are left out of this run (its
daily rows are still written) so it is still "without hours" next time, and the
cached months make the next run go further. `weather backfill-hourly`
(backfill_hourly below) remains for loading a whole project's window at once.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta

from . import NORMAL_PERIOD_DEFAULT
from . import db as wdb
from . import hourly as wh
from . import payload as wp
from .derive import LOCAL_OFFSET, water_year_start
from .sources import (
    ERA5_LAND_LAG_DAYS,
    NORMALS_VARIABLES,
    Cell,
    Incomplete,
    cells_for_points,
    make_source,
)

RECENT_DAYS = 10
# Preliminary days older than this are fetched again: the final data may be out.
FINAL_RECHECK_DAYS = 60


def local_today() -> date:
    return (datetime.now(UTC) + LOCAL_OFFSET).date()


def latest_day(source_name: str, today: date) -> date:
    """The last local day the source is expected to have complete."""
    if source_name == "era5_land":
        return today - timedelta(days=ERA5_LAND_LAG_DAYS)
    return today - timedelta(days=1)


def plan_range(
    state: dict | None,
    today: date,
    latest: date,
    recent_days: int = RECENT_DAYS,
    final_recheck_days: int = FINAL_RECHECK_DAYS,
) -> tuple[date, date] | None:
    """(first, last) local days to fetch for one cell, or None when nothing to do."""
    last_day = state and state.get("last_day")
    if not state or not state.get("exists") or not last_day:
        start = date(water_year_start(today).year - 1, 10, 1)
    else:
        cands = [
            date.fromisoformat(last_day) + timedelta(days=1),
            latest - timedelta(days=recent_days - 1),
        ]
        if state.get("gap_from"):
            cands.append(date.fromisoformat(state["gap_from"]))
        old = [
            date.fromisoformat(d)
            for d in state.get("preliminary_days") or []
            if date.fromisoformat(d) <= today - timedelta(days=final_recheck_days)
        ]
        cands.extend(old[:1])
        start = min(cands)
    if start > latest:
        return None
    return start, latest


@dataclass
class UpdateResult:
    cells: int = 0
    payload: dict = field(default_factory=wp.empty)
    recorded: dict = field(default_factory=dict)
    normals_skipped: list[str] = field(default_factory=list)


def update(
    target: str,
    source_name: str,
    *,
    dry_run: bool = False,
    skip_normals: bool = False,
    period: str = NORMAL_PERIOD_DEFAULT,
    today: date | None = None,
    source_kw: dict | None = None,
    db: wdb.Psql | None = None,
    log: Callable[[str], None] = print,
) -> UpdateResult:
    today = today or local_today()
    db = db or wdb.Psql(target)
    kw = dict(source_kw or {})
    kw.setdefault("today", today)
    kw.setdefault("log", log)
    res = UpdateResult()
    points = wdb.fetch_points(db)
    cells: list[Cell] = cells_for_points(source_name, ((p["lat"], p["lon"]) for p in points))
    res.cells = len(cells)
    log(f"{len(points)} parcels, {len(cells)} {source_name} cells")
    if not cells:
        return res
    state = wdb.cell_state(db, source_name, cells, period)
    latest = latest_day(source_name, today)
    ranges = {}
    for c in cells:
        r = plan_range(state.get(c.key), today, latest)
        if r:
            ranges[c.key] = r
            log(f"cell {c.grid_lat},{c.grid_lon}: {r[0]} .. {r[1]}")
        else:
            log(f"cell {c.grid_lat},{c.grid_lon}: up to date")
    fetched_at = wp.now_iso()
    todo = [c for c in cells if c.key in ranges]
    source = make_source(source_name, **kw)
    daily = wp.daily_for_cells(source, todo, ranges, fetched_at) if todo else []
    fresh = {c.key for c in todo if not (state.get(c.key) or {}).get("has_hourly")}
    hourly_ranges = {
        k: r
        for k, r in ((k, wh.clip_range(*r, today)) for k, r in ranges.items() if k not in fresh)
        if r
    }
    hourly = wh.blocks_for_cells(source, todo, hourly_ranges, fetched_at) if todo else []
    hourly += hourly_catch_up(
        source, [c for c in todo if c.key in fresh], ranges, today, fetched_at, log
    )
    # cell rows carry the elevation; cells without new days have not been read yet
    unread = [c for c in cells if c.elevation_m is None]
    if unread:
        source.elevations(unread)

    normals: list[dict] = []
    need = [c for c in cells if not (state.get(c.key) or {}).get("has_normals")]
    if need and not skip_normals:
        nkw = dict(kw)
        if source_name == "era5_land":
            nkw["variables"] = NORMALS_VARIABLES
            if kw.get("max_requests") is not None:
                nkw["max_requests"] = max(0, kw["max_requests"] - getattr(source, "requests", 0))
        nsource = make_source(source_name, **nkw)
        try:
            normals = wp.normals_for_cells(nsource, need, period, fetched_at, log=log)
        except Incomplete as e:
            msg = f"normals {period} not complete yet ({e}); the next run continues"
            log(msg)
            res.normals_skipped.append(msg)
    res.payload = wp.build(source, cells, daily, normals, fetched_at, hourly)
    log(wp.summary(res.payload))
    res.recorded = wdb.record(db, res.payload, dry_run=dry_run)
    log(("dry run (rolled back): " if dry_run else "recorded: ") + _counts(res.recorded))
    return res


def hourly_catch_up(
    source,
    cells: list[Cell],
    ranges: dict[tuple, tuple[date, date]],
    today: date,
    fetched_at: str,
    log: Callable[[str], None] = print,
) -> list[dict]:
    """Blocks for cells without hourly rows: from the start of the two-year window
    (not only the days fetched for the daily rows) to the end of their range. An
    Incomplete source (the request budget) leaves them all out of this run."""
    spans = {}
    for c in cells:
        r = wh.clip_range(wh.retention_start(today), ranges[c.key][1], today)
        if r:
            spans[c.key] = r
            log(f"cell {c.grid_lat},{c.grid_lon}: hours from {r[0]} (no hourly rows yet)")
    if not spans:
        return []
    try:
        return wh.blocks_for_cells(source, cells, spans, fetched_at)
    except Incomplete as e:
        log(f"hours of the new cells not complete yet ({e}); the next run continues")
        return []


def _counts(r: dict) -> str:
    return ", ".join(f"{k} {v}" for k, v in r.items()) if r else "(no result)"


@dataclass
class BackfillResult:
    cells: int = 0
    months: int = 0
    recorded: dict = field(default_factory=dict)


def backfill_hourly(
    target: str,
    source_name: str,
    since: date,
    *,
    until: date | None = None,
    dry_run: bool = False,
    today: date | None = None,
    source_kw: dict | None = None,
    db: wdb.Psql | None = None,
    log: Callable[[str], None] = print,
) -> BackfillResult:
    """`weather backfill-hourly`: the hours of every active parcel's cell from `since`
    (not before the two-year window) to `until` (default: the latest day the source
    has), one calendar month per call and per transaction, so a run cut short (CDS
    request budget, Incomplete) keeps the months it recorded; rerun to go on.
    record_weather_hourly writes no hour it already has, so reruns are cheap in the
    database (the source is read again; ERA5-Land from its cache)."""
    today = today or local_today()
    db = db or wdb.Psql(target)
    kw = dict(source_kw or {})
    kw.setdefault("today", today)
    kw.setdefault("log", log)
    res = BackfillResult()
    points = wdb.fetch_points(db)
    cells: list[Cell] = cells_for_points(source_name, ((p["lat"], p["lon"]) for p in points))
    res.cells = len(cells)
    log(f"{len(points)} parcels, {len(cells)} {source_name} cells")
    last = min(until or latest_day(source_name, today), latest_day(source_name, today))
    span = wh.clip_range(since, last, today)
    if not cells or not span:
        log("nothing to backfill")
        return res
    source = make_source(source_name, **kw)
    for first, end in wh.months(*span):
        fetched_at = wp.now_iso()
        blocks = wh.blocks_for_cells(
            source, cells, {c.key: (first, end) for c in cells}, fetched_at
        )
        if not blocks:
            continue
        unread = [c for c in cells if c.elevation_m is None]
        if unread:
            source.elevations(unread)
        payload = wp.build(source, cells, [], [], fetched_at, blocks)
        got = wdb.record(db, payload, dry_run=dry_run)
        res.months += 1
        for k, v in got.items():
            if isinstance(v, int):
                res.recorded[k] = res.recorded.get(k, 0) + v
        log(f"{first:%Y-%m}: {wh.hours_in(blocks)} hours, " + _counts(got))
    log(("dry run (rolled back): " if dry_run else "recorded: ") + _counts(res.recorded))
    return res
