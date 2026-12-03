"""`orchados-pipeline weather fetch|normals|load|update|backfill-hourly` (İP19, İP24;
docs/veri-modeli.md)."""

from __future__ import annotations

import argparse
from datetime import date
from pathlib import Path

from . import NORMAL_PERIOD_DEFAULT
from .db import TARGETS
from .sources import SOURCES, SYNTHETIC_SEED

# Exit status when --max-requests ran out before every month was cached; rerun to go on.
EXIT_INCOMPLETE = 3


def _point(text: str) -> tuple[float, float]:
    try:
        lat, lon = (float(x) for x in text.split(","))
    except ValueError as e:
        raise argparse.ArgumentTypeError(f"expected LAT,LON, got {text!r}") from e
    return lat, lon


def _day(text: str) -> date:
    try:
        return date.fromisoformat(text)
    except ValueError as e:
        raise argparse.ArgumentTypeError(f"expected YYYY-MM-DD, got {text!r}") from e


def _source_args(p: argparse.ArgumentParser, required: bool = True) -> None:
    p.add_argument("--source", choices=SOURCES, required=required, default=None)
    p.add_argument(
        "--seed", type=int, default=SYNTHETIC_SEED, help="synthetic source seed (default 19)"
    )
    p.add_argument(
        "--cache", help="era5_land download cache (default services/pipeline/.weather-cache)"
    )
    p.add_argument(
        "--max-requests",
        type=int,
        help=f"era5_land: at most this many CDS requests in this run (exit {EXIT_INCOMPLETE} "
        "when more are needed; rerun to continue from the cache)",
    )


def _points_args(p: argparse.ArgumentParser) -> None:
    g = p.add_mutually_exclusive_group(required=True)
    g.add_argument(
        "--points-from-db",
        action="store_true",
        help="the active parcels (private.weather_fetch_points) of --target",
    )
    g.add_argument(
        "--point", type=_point, action="append", metavar="LAT,LON", help="a point (repeatable)"
    )
    p.add_argument("--target", choices=TARGETS, help="database of --points-from-db")


def add_parser(sub) -> None:
    wp = sub.add_parser("weather", help="daily weather per grid cell (ERA5-Land or synthetic)")
    wsub = wp.add_subparsers(dest="weather_command", required=True)

    f = wsub.add_parser("fetch", help="derive daily rows and write a record_weather payload")
    _source_args(f)
    _points_args(f)
    f.add_argument("--from", dest="first", type=_day, required=True, help="first local day")
    f.add_argument("--to", dest="last", type=_day, required=True, help="last local day")
    f.add_argument("--out", required=True, help="payload JSON file")

    n = wsub.add_parser("normals", help="calendar-day normals (precipitation, chill) per cell")
    _source_args(n)
    _points_args(n)
    n.add_argument("--period", default=NORMAL_PERIOD_DEFAULT, help="YYYY-YYYY (default 1991-2020)")
    n.add_argument("--out", required=True, help="payload JSON file")

    ld = wsub.add_parser("load", help="record a payload with private.record_weather")
    ld.add_argument("payload", help="payload JSON file (weather fetch / normals)")
    ld.add_argument("--target", choices=TARGETS, required=True)
    ld.add_argument("--dry-run", action="store_true", help="run it and roll back")

    u = wsub.add_parser("update", help="fetch and record what every active parcel's cell lacks")
    u.add_argument("--target", choices=TARGETS, required=True)
    _source_args(u)
    u.add_argument("--dry-run", action="store_true", help="run it and roll back")
    u.add_argument("--skip-normals", action="store_true", help="do not compute missing normals")
    u.add_argument(
        "--period", default=NORMAL_PERIOD_DEFAULT, help="normal period (default 1991-2020)"
    )
    u.add_argument("--out", help="also write the payload to this JSON file")

    b = wsub.add_parser(
        "backfill-hourly",
        help="record the hourly rows of every active parcel's cell (İP24 replay), month by month",
    )
    b.add_argument("--target", choices=TARGETS, required=True)
    _source_args(b)
    b.add_argument(
        "--since", type=_day, required=True, help="first local day (kept: the last two years)"
    )
    b.add_argument("--until", type=_day, help="last local day (default: the latest available)")
    b.add_argument("--dry-run", action="store_true", help="run it and roll back")


def _source_kw(args) -> dict:
    kw = {"seed": args.seed}
    if args.cache:
        kw["cache_dir"] = Path(args.cache)
    if args.max_requests is not None:
        kw["max_requests"] = args.max_requests
    return kw


def _cells(args):
    from . import db as wdb
    from .sources import cells_for_points

    if args.points_from_db:
        if not args.target:
            raise SystemExit("--points-from-db needs --target local|remote")
        points = [(p["lat"], p["lon"]) for p in wdb.fetch_points(wdb.Psql(args.target))]
    else:
        points = args.point
    cells = cells_for_points(args.source, points)
    if not cells:
        raise SystemExit("no points to fetch")
    return cells


def run(args: argparse.Namespace) -> int:
    from . import payload as wp
    from .sources import Incomplete, make_source

    try:
        return _run(args, wp, make_source)
    except Incomplete as e:
        print(f"incomplete: {e}; rerun to continue from the cache")
        return EXIT_INCOMPLETE


def _run(args, wp, make_source) -> int:
    cmd = args.weather_command
    if cmd == "fetch":
        cells = _cells(args)
        source = make_source(args.source, **_source_kw(args))
        payload = wp.fetch_payload(source, cells, args.first, args.last)
        wp.write(payload, Path(args.out))
        print(f"{wp.summary(payload)} -> {args.out}")
        return 0
    if cmd == "normals":
        from .sources import NORMALS_VARIABLES

        cells = _cells(args)
        kw = _source_kw(args)
        if args.source == "era5_land":
            kw["variables"] = NORMALS_VARIABLES
        source = make_source(args.source, **kw)
        fetched_at = wp.now_iso()
        normals = wp.normals_for_cells(source, cells, args.period, fetched_at)
        source.elevations(cells)
        payload = wp.build(source, cells, [], normals, fetched_at)
        wp.write(payload, Path(args.out))
        print(f"{wp.summary(payload)} -> {args.out}")
        return 0
    if cmd == "load":
        from . import db as wdb

        payload = wp.read(Path(args.payload))
        res = wdb.record(wdb.Psql(args.target), payload, dry_run=args.dry_run)
        prefix = "dry run (rolled back): " if args.dry_run else "recorded: "
        print(prefix + (", ".join(f"{k} {v}" for k, v in res.items()) or "(no result)"))
        return 0
    if cmd == "update":
        from .update import update

        res = update(
            args.target,
            args.source,
            dry_run=args.dry_run,
            skip_normals=args.skip_normals,
            period=args.period,
            source_kw=_source_kw(args),
        )
        if args.out:
            wp.write(res.payload, Path(args.out))
        return 0
    if cmd == "backfill-hourly":
        from .update import backfill_hourly

        backfill_hourly(
            args.target,
            args.source,
            args.since,
            until=args.until,
            dry_run=args.dry_run,
            source_kw=_source_kw(args),
        )
        return 0
    raise SystemExit(f"unknown weather command {cmd}")
