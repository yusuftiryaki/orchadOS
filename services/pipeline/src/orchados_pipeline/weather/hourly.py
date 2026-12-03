"""Hourly rows for the replay (İP24, docs/gecmisi-canlandirma.md).

`private.record_weather_hourly` takes columnar blocks in `hourly[]`: one cell, one
contiguous span of hours from `start_utc`, one status, value arrays

    {"source", "grid_lat", "grid_lon", "start_utc", "status",
     "t_c": [...], "dewpoint_c": [...], "precip_mm": [...],
     "wind_u_ms": [...], "wind_v_ms": [...],
     "dataset", "method", "method_version", "fetched_at"}

Value k belongs to `start_utc + k` hours: temperature, dewpoint and 10 m wind at
that instant, precipitation of the hour ending then (the ERA5-Land stamp, already
de-accumulated in `Hourly.tp_mm`). A local day (Europe/Istanbul, UTC+3) holds its
instants 00:00 .. 23:00. Only the last RETENTION_DAYS days are written.
"""

from __future__ import annotations

import math
from collections.abc import Iterable
from datetime import date, timedelta

import numpy as np

from .derive import Hourly, local_midnight_utc
from .sources import Cell

METHOD = "weather_hourly"
# Version of the hourly rows (units and rounding). Bump it when a change here
# changes any value.
METHOD_VERSION = "1.0.0"
# Two years (docs/gecmisi-canlandirma.md): the replay's suggestions look back as far.
RETENTION_DAYS = 731
# record_weather_hourly accepts at most this many hours in one block.
MAX_BLOCK_HOURS = 24000


def retention_start(today: date) -> date:
    """The first local day whose hours are kept."""
    return today - timedelta(days=RETENTION_DAYS)


def clip_range(first: date, last: date, today: date) -> tuple[date, date] | None:
    """first..last within the retention window, or None when nothing is left."""
    first = max(first, retention_start(today))
    return (first, last) if first <= last else None


def source_range(first: date, last: date):
    """UTC hours to ask the source for local days first..last: one hour before the
    first instant, so the first hour's precipitation has a predecessor to be
    de-accumulated from (ERA5-Land), to the day's last instant (23:00 local)."""
    start = local_midnight_utc(first) - timedelta(hours=1)
    end = local_midnight_utc(last + timedelta(days=1)) - timedelta(hours=1)
    return start, end


def _vals(arr, idx: np.ndarray, nd: int) -> list[float | None] | None:
    if arr is None:
        return None
    a = np.asarray(arr, dtype=float)
    out: list[float | None] = []
    for i in idx.tolist():
        x = float(a[i]) if 0 <= i < len(a) else math.nan
        if math.isfinite(x):
            v = round(x, nd)
            out.append(0.0 if v == 0 else v)
        else:
            out.append(None)
    return out


def blocks(
    h: Hourly,
    cell: Cell,
    first: date,
    last: date,
    *,
    dataset: str,
    fetched_at: str,
    method_version: str = METHOD_VERSION,
) -> list[dict]:
    """The blocks of local days first..last of one cell's series.

    A block is cut where the status (preliminary or final) changes and at
    MAX_BLOCK_HOURS; hours before the series and missing temperatures at a
    block's ends are left out (record_weather_hourly skips a null t_c anyway).
    """
    if last < first:
        return []
    t0 = local_midnight_utc(first)
    n = (last - first).days * 24 + 24
    i0 = h.index(t0)
    idx = np.arange(i0, i0 + n)
    t = _vals(h.t2m_c, idx, 2)
    td = _vals(h.d2m_c, idx, 2)
    tp = _vals(h.tp_mm, idx, 3)
    u = _vals(h.u10_ms, idx, 2)
    v = _vals(h.v10_ms, idx, 2)
    pre = h.preliminary
    status = [
        "preliminary" if (pre is not None and 0 <= i < len(pre) and bool(pre[i])) else "final"
        for i in idx.tolist()
    ]
    out: list[dict] = []
    k = 0
    while k < n:
        if t[k] is None:
            k += 1
            continue
        end = k
        while end + 1 < n and status[end + 1] == status[k] and end + 1 - k < MAX_BLOCK_HOURS:
            end += 1
        while t[end] is None:
            end -= 1
        sl = slice(k, end + 1)
        block = {
            **cell.ref(),
            "start_utc": (t0 + timedelta(hours=k)).isoformat().replace("+00:00", "Z"),
            "status": status[k],
            "t_c": t[sl],
        }
        for key, arr in (
            ("dewpoint_c", td),
            ("precip_mm", tp),
            ("wind_u_ms", u),
            ("wind_v_ms", v),
        ):
            if arr is not None:
                block[key] = arr[sl]
        block.update(
            {
                "dataset": dataset,
                "method": METHOD,
                "method_version": method_version,
                "fetched_at": fetched_at,
            }
        )
        out.append(block)
        k = end + 1
    return out


def blocks_for_cells(
    source,
    cells: list[Cell],
    ranges: dict[tuple, tuple[date, date]],
    fetched_at: str,
    method_version: str = METHOD_VERSION,
) -> list[dict]:
    """Blocks of each cell over its own (first, last) local days, one source call."""
    todo = [c for c in cells if c.key in ranges]
    if not todo:
        return []
    spans = [source_range(*ranges[c.key]) for c in todo]
    series = source.hourly(todo, min(s for s, _ in spans), max(e for _, e in spans))
    out: list[dict] = []
    for c in todo:
        first, last = ranges[c.key]
        out.extend(
            blocks(
                series[c.key],
                c,
                first,
                last,
                dataset=source.dataset,
                fetched_at=fetched_at,
                method_version=method_version,
            )
        )
    return out


def hours_in(blocks_: Iterable[dict]) -> int:
    """Hours with a temperature in the blocks (the rows record_weather_hourly considers)."""
    return sum(1 for b in blocks_ for x in b["t_c"] if x is not None)


def months(first: date, last: date) -> list[tuple[date, date]]:
    """first..last cut into calendar months (backfill loads one month at a time)."""
    out = []
    d = first
    while d <= last:
        nxt = date(d.year + (d.month == 12), d.month % 12 + 1, 1)
        out.append((d, min(last, nxt - timedelta(days=1))))
        d = nxt
    return out
