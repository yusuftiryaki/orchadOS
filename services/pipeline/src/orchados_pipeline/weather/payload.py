"""The `private.record_weather(p_payload jsonb)` payload: cells[], daily[], normals[],
and the blocks of `private.record_weather_hourly` in hourly[] (İP24, weather/hourly.py).

Shape (docs/veri-modeli.md "Hava verisi (İP19)"; the contract names the three
arrays and the columns, this module fixes how rows point to their cell):

    {
      "cells":   [{"source", "grid_lat", "grid_lon", "resolution_deg", "elevation_m"}],
      "daily":   [{"source", "grid_lat", "grid_lon", "day", "t_min_c", "t_max_c",
                   "t_mean_c", "precip_mm", "et0_mm", "rh_mean_pct", "wind_mean_ms",
                   "solar_mj_m2", "chill_hours", "chill_portions", "hours_count",
                   "status", "dataset", "method", "method_version", "fetched_at"}],
      "normals": [{"source", "grid_lat", "grid_lon", "period", "month_day",
                   "precip_mm", "chill_hours", "chill_portions", "method_version",
                   "fetched_at"}]
    }

A daily or normal row names its cell by the cell's natural key (source, grid_lat,
grid_lon), the unique key of `weather_cell`; every such cell is also in cells[].
The cell polygon (`geom`) is not sent: it follows from the centre and
`resolution_deg`.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from datetime import UTC, date, datetime
from pathlib import Path

from . import METHOD, NORMAL_PERIOD_DEFAULT, method_version
from .derive import daily_rows, normals_from_daily, parse_period, required_range
from .sources import Cell, SourceError


def now_iso() -> str:
    return datetime.now(UTC).replace(microsecond=0).isoformat()


DEFAULT_KEYS = ("fetched_at", "dataset", "method", "method_version")


def empty() -> dict:
    return {"cells": [], "daily": [], "normals": [], "hourly": []}


def build(
    source,
    cells: list[Cell],
    daily: list[dict],
    normals: list[dict],
    fetched_at: str,
    hourly: list[dict] | None = None,
) -> dict:
    """A payload with the top-level defaults (fetched_at, dataset, method,
    method_version). Every row also carries its own values, so payloads can be
    merged and read without the defaults."""
    return {
        "fetched_at": fetched_at,
        "dataset": source.dataset,
        "method": METHOD,
        "method_version": method_version(),
        "cells": [c.row() for c in cells],
        "daily": daily,
        "normals": normals,
        "hourly": hourly or [],
    }


def daily_for_cells(
    source,
    cells: list[Cell],
    ranges: dict[tuple, tuple[date, date]],
    fetched_at: str,
) -> list[dict]:
    """Daily rows for each cell over its own (first, last) range, one source call."""
    if not cells:
        return []
    starts, ends = zip(*(required_range(*ranges[c.key]) for c in cells), strict=True)
    series = source.hourly(cells, min(starts), max(ends))
    out = []
    version = method_version()
    for c in cells:
        first, last = ranges[c.key]
        for r in daily_rows(
            series[c.key], first, last, lat_deg=c.grid_lat, elevation_m=c.elevation_m
        ):
            out.append(
                {
                    **c.ref(),
                    **r,
                    "dataset": source.dataset,
                    "method": METHOD,
                    "method_version": version,
                    "fetched_at": fetched_at,
                }
            )
    return out


def fetch_payload(
    source, cells: list[Cell], first: date, last: date, fetched_at: str | None = None
) -> dict:
    """`weather fetch`: daily rows for first..last of every cell.

    The source is asked from 1 November before `first` so the chill portions run
    from the season start; only first..last are written.
    """
    if last < first:
        raise SourceError(f"--from {first} is after --to {last}")
    fetched_at = fetched_at or now_iso()
    daily = daily_for_cells(source, cells, {c.key: (first, last) for c in cells}, fetched_at)
    return build(source, cells, daily, [], fetched_at)


def normals_for_cells(
    source,
    cells: list[Cell],
    period: str = NORMAL_PERIOD_DEFAULT,
    fetched_at: str | None = None,
    log: Callable[[str], None] = print,
) -> list[dict]:
    """`weather normals`: calendar-day means of precipitation and chill per cell.

    Hourly data from 1 November of the year before the period (chill season) to
    the end of the period, one year at a time to keep memory small.
    """
    y0, y1 = parse_period(period)
    fetched_at = fetched_at or now_iso()
    version = method_version()
    rows: dict[tuple, list[dict]] = {c.key: [] for c in cells}
    for year in range(y0, y1 + 1):
        # One chill season per call: 1 Nov (year-1) .. 31 Oct (year) is derived from
        # its own season start; the calendar year is assembled from two seasons.
        first, last = date(year, 1, 1), date(year, 12, 31)
        log(f"normals {period}: {year}")
        for part_first, part_last in ((first, date(year, 10, 31)), (date(year, 11, 1), last)):
            start, end = required_range(part_first, part_last)
            series = source.hourly(cells, start, end)
            for c in cells:
                rows[c.key].extend(
                    daily_rows(
                        series[c.key],
                        part_first,
                        part_last,
                        lat_deg=c.grid_lat,
                        elevation_m=c.elevation_m,
                    )
                )
    out = []
    for c in cells:
        days = {r["day"] for r in rows[c.key]}
        expected = (date(y1, 12, 31) - date(y0, 1, 1)).days + 1
        if len(days) < expected:
            raise SourceError(
                f"normals {period} for cell {c.grid_lat},{c.grid_lon}: {len(days)} of "
                f"{expected} days have data"
            )
        for n in normals_from_daily(rows[c.key], period):
            out.append(
                {
                    **c.ref(),
                    "period": period,
                    **n,
                    "method_version": version,
                    "fetched_at": fetched_at,
                }
            )
    return out


def write(payload: dict, path: Path) -> None:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n")


def read(path: Path) -> dict:
    data = json.loads(Path(path).read_text())
    if not isinstance(data, dict) or not all(isinstance(data.get(k, []), list) for k in empty()):
        raise SourceError(f"{path}: not a weather payload (cells[], daily[], normals[], hourly[])")
    out = {k: data[k] for k in DEFAULT_KEYS if k in data}
    out.update({k: data.get(k, []) for k in empty()})
    return out


def merge(*payloads: dict) -> dict:
    """One payload from several; cells de-duplicated by their key."""
    out = empty()
    seen = set()
    for p in payloads:
        for c in p.get("cells", []):
            k = (c["source"], c["grid_lat"], c["grid_lon"])
            if k not in seen:
                seen.add(k)
                out["cells"].append(c)
        out["daily"].extend(p.get("daily", []))
        out["normals"].extend(p.get("normals", []))
        out["hourly"].extend(p.get("hourly", []))
    return out


def summary(payload: dict) -> str:
    d = payload["daily"]
    days = sorted({r["day"] for r in d})
    prelim = sum(1 for r in d if r.get("status") == "preliminary")
    span = f"{days[0]} .. {days[-1]}" if days else "-"
    hours = sum(len(b["t_c"]) for b in payload.get("hourly") or [])
    return (
        f"{len(payload['cells'])} cells, {len(d)} daily rows ({span}, {prelim} preliminary), "
        f"{len(payload['normals'])} normal rows, {hours} hourly values"
    )
