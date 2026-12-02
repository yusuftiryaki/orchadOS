"""`orchados-pipeline satellite fetch|load|update` (İP21, docs/uydu-izleme.md)."""

from __future__ import annotations

import argparse
import json
from datetime import date
from pathlib import Path

TARGETS = ("local", "remote")


def add_parser(sub) -> None:
    sp = sub.add_parser("satellite", help="NDVI of parcels from Sentinel-2 scenes")
    ssub = sp.add_subparsers(dest="satellite_command", required=True)

    f = ssub.add_parser("fetch", help="a boundary's scenes as a record_satellite payload")
    f.add_argument("--boundary", required=True, help="GeoJSON Polygon (lon, lat)")
    f.add_argument("--parcel-id", required=True, help="uuid written to the payload")
    f.add_argument("--from", dest="first", type=date.fromisoformat, required=True)
    f.add_argument("--to", dest="last", type=date.fromisoformat, required=True)
    f.add_argument("--out", required=True, help="payload JSON file")

    ld = ssub.add_parser("load", help="record a payload with private.record_satellite")
    ld.add_argument("payload")
    ld.add_argument("--target", choices=TARGETS, required=True)
    ld.add_argument("--dry-run", action="store_true", help="run it and roll back")

    u = ssub.add_parser("update", help="fetch and record what every active parcel lacks")
    u.add_argument("--target", choices=TARGETS, required=True)
    u.add_argument("--dry-run", action="store_true", help="run it and roll back")


def run(args: argparse.Namespace) -> int:
    from . import payload as sp

    cmd = args.satellite_command
    if cmd == "fetch":
        from .update import fetch, outer_ring

        boundary = json.loads(Path(args.boundary).read_text(encoding="utf-8"))
        res = fetch(args.parcel_id, outer_ring(boundary), args.first, args.last)
        sp.write(sp.build(res.observations), Path(args.out))
        print(f"{res.scenes} scenes, {len(res.observations)} observations -> {args.out}")
        return 1 if res.failed and not res.observations else 0
    if cmd == "load":
        from . import db as sdb

        done = sdb.record(sdb.connect(args.target), sp.read(Path(args.payload)), args.dry_run)
        prefix = "dry run (rolled back): " if args.dry_run else "recorded: "
        print(prefix + (", ".join(f"{k} {v}" for k, v in done.items()) or "(no result)"))
        return 0
    if cmd == "update":
        from .update import update

        return 1 if update(args.target, dry_run=args.dry_run) else 0
    raise SystemExit(f"unknown satellite command {cmd}")
