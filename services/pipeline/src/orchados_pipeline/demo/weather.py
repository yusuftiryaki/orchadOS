"""Synthetic weather of the demo parcels (İP19-D; docs/demo-turu.md §8.2, dataset version 7).

The weather pipeline's own `synthetic` source (weather/sources.py, default seed) and
payload builder (weather/payload.py) make the rows; nothing here generates weather.
`private.weather_fetch_points()` leaves the demo org's parcels out (a real
`era5_land` fetch would outrank the synthetic rows in the demo card), so the demo
computes its parcels' cells itself, with the pipeline's grid snapping
(`cells_for_points`), from the centroid of each parcel's boundary, as
`private.parcel_weather_cell` does.

The build writes the payload as `weather.json` (manifest key `weather`); the loader
records it with `private.record_weather` in the same transaction as the rest of
the demo SQL (sqlgen.weather). The weather tables are not tied to an org, so
`--reset-local` (testing.purge_org) leaves them; a reload relies on record_weather
writing no row whose values the current row already has.

Rows and their time stamps:

- daily rows from 1 October of the water year of the earliest visit to the newest
  publication day of the demo visits; the visits are fixed in the past, nothing is
  shifted to the load day, so the build stays the same whenever it is made
- every daily row was "fetched" the morning after its day (`fetched_at` = day + 1,
  04:30 UTC) and every normal before the first day: the cards read the weather
  as of the visit's `published_at` (docs/veri-modeli.md, "Geçerli satır ve yayın
  anı"), so a row stamped with the load time would be invisible in every card
- 1991-2020 normals of the same source (precipitation and chill per calendar day)
- version 12 (İP24): the hours of the same days, one final block per cell
  (weather/hourly.py), all "fetched" the morning after LAST_DAY (the replay reads
  the valid rows of now, not as of a visit)

The seed (SEED) draws what the demo cards should show at the parcels' cell
(metodoloji 9.1; checked by tests/test_demo_weather.py): frost nights and chill
hours in the winter scans' boxes, late frost nights in March in the box of A's
summer 2026 scan (the period since the February scan covers the spring; the demo
has no spring visit), and days of 38 °C and more in the summer boxes. No
adjustment of the generated series is needed. The default seed did so at the cell
of versions 7 to 9; at the cell of version 11 (36.8, 37.8) it draws no late frost,
seed 0 does.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta

from ..weather import METHOD_VERSION_DEFAULT, NORMAL_PERIOD_DEFAULT
from ..weather import hourly as whourly
from ..weather import payload as wpayload
from ..weather.sources import Cell, SyntheticSource, cells_for_points
from .dataset import PARCELS, Dataset, ParcelSpec, Visit

SOURCE = "synthetic"
# Version 11: seed 0 tells the story at the new cell (docstring).
SEED = 0
# 1 October of the water year of the earliest published visit (A's inventory, June
# 2025): every card's water year sum starts there.
FIRST_DAY = date(2024, 10, 1)


def _last_day() -> date:
    """The newest publication day of the demo visits (B's scan, 2026-07-20).

    Every card reads the weather as of its visit's publication, so no later day is
    ever shown; stopping there keeps the build independent of the build day and
    clear of the web tests' synthetic fixture on the same cell
    (apps/web/tests/integration/weather-fixture.ts: 2025-10-01..2026-10-01, fetched
    2026-10-02, the last two days preliminary; a final demo row on those days would
    outrank them).
    """
    from .dataset import load

    return max(v.published_at for v in load().visits if v.published_at).date()


LAST_DAY = _last_day()
NORMAL_PERIOD = NORMAL_PERIOD_DEFAULT
FETCH_TIME = time(4, 30, tzinfo=UTC)
# The visit kinds that get a weather box (apps/web/src/lib/weather/data.ts
# WEATHER_VISIT_KINDS) and the days of the box without a previous visit
# (weather-v1 first_visit_days).
CARD_KINDS = ("periodic_scan", "verification")
FIRST_VISIT_DAYS = 90
FILE = "weather.json"


def fetched_at(day: date) -> str:
    """The synthetic fetch time of a day's row: the next morning."""
    return datetime.combine(day + timedelta(days=1), FETCH_TIME).isoformat()


NORMALS_FETCHED_AT = fetched_at(FIRST_DAY - timedelta(days=1))
# Every hour of the demo was "fetched" the morning after the last day.
HOURLY_FETCHED_AT = fetched_at(LAST_DAY)


def centroid(parcel: ParcelSpec) -> tuple[float, float]:
    """(lat, lon) of the centroid of the parcel's boundary polygon (local metres)."""
    pts = list(parcel.boundary)
    a = cx = cy = 0.0
    for (x0, y0), (x1, y1) in zip(pts, pts[1:] + pts[:1], strict=True):
        c = x0 * y1 - x1 * y0
        a += c
        cx += (x0 + x1) * c
        cy += (y0 + y1) * c
    a /= 2
    return parcel.to_latlon(cx / (6 * a), cy / (6 * a))


def cells() -> list[Cell]:
    """The synthetic grid cells of the demo parcels (one: both lie in the same cell)."""
    return cells_for_points(SOURCE, [centroid(p) for p in PARCELS])


def payload(period: str = NORMAL_PERIOD, log=lambda _m: None) -> dict:
    """The record_weather payload: cells, daily rows FIRST_DAY..LAST_DAY, normals; and the
    hourly blocks of the same days for record_weather_hourly (version 12)."""
    source = SyntheticSource(SEED)
    cs = cells()
    daily = wpayload.daily_for_cells(
        source, cs, {c.key: (FIRST_DAY, LAST_DAY) for c in cs}, NORMALS_FETCHED_AT
    )
    for r in daily:
        r["fetched_at"] = fetched_at(date.fromisoformat(r["day"]))
        r["method_version"] = METHOD_VERSION_DEFAULT
    log(f"weather: normals {period} for {len(cs)} cell(s)")
    normals = wpayload.normals_for_cells(
        source, cs, period, NORMALS_FETCHED_AT, log=lambda _m: None
    )
    for n in normals:
        n["method_version"] = METHOD_VERSION_DEFAULT
    hourly = whourly.blocks_for_cells(
        source, cs, {c.key: (FIRST_DAY, LAST_DAY) for c in cs}, HOURLY_FETCHED_AT
    )
    source.elevations(cs)
    out = wpayload.build(source, cs, daily, normals, NORMALS_FETCHED_AT, hourly)
    out["method_version"] = METHOD_VERSION_DEFAULT
    return out


# ---------------------------------------------------------------------------------------
# The cards' periods (as the portal computes them; used by verify and the tests)
# ---------------------------------------------------------------------------------------


def visit_day(v: Visit) -> date:
    """The visit's day in Turkey (UTC+3, no DST)."""
    return (v.start + timedelta(hours=3)).date()


def card_periods(ds: Dataset) -> list[tuple[Visit, date, date]]:
    """(visit, from, to) of each published visit's weather box: from the day after the
    previous published visit (scan or verification) of the parcel, else the last
    FIRST_VISIT_DAYS days, to the visit's day (apps/web/src/lib/weather/period.ts)."""
    out = []
    for p in PARCELS:
        visits = sorted(
            (
                v
                for v in ds.visits
                if v.parcel.key == p.key and v.kind in CARD_KINDS and v.published_at
            ),
            key=lambda v: v.start,
        )
        prev = None
        for v in visits:
            day = visit_day(v)
            first = (
                visit_day(prev) + timedelta(days=1)
                if prev
                else day - timedelta(days=FIRST_VISIT_DAYS - 1)
            )
            out.append((v, first, day))
            prev = v
    return out


# What each card must show (metodoloji 9.1; verify and tests): frost nights and
# chill hours in winter, a late frost night in the box covering the spring, hot days
# in summer. visit key -> expectations.
STORY = {
    "A-SCN25": ("hot",),
    "A-WIN26": ("winter_frost", "chill", "hot"),
    "A-PRN26": ("winter_frost", "chill"),
    "A-SCN26": ("late_frost", "hot"),
    "B-SCN26": ("hot",),
}
