"""`orchados-pipeline terrain compute|load|update` (İP23, docs/arazi-katmani.md)."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

TARGETS = ("local", "remote")


def add_parser(sub) -> None:
    tp = sub.add_parser("terrain", help="terrain layer of parcels from GEM-15 and GLO-30")
    tsub = tp.add_subparsers(dest="terrain_command", required=True)

    c = tsub.add_parser("compute", help="a boundary's terrain as a record_terrain payload")
    c.add_argument("--boundary", required=True, help="GeoJSON Polygon (lon, lat)")
    c.add_argument("--parcel-id", required=True, help="uuid written to the payload")
    c.add_argument("--boundary-id", required=True, help="uuid of the boundary version")
    c.add_argument("--out", required=True, help="payload JSON file")

    ld = tsub.add_parser("load", help="record a payload with private.record_terrain")
    ld.add_argument("payload")
    ld.add_argument("--target", choices=TARGETS, required=True)
    ld.add_argument("--dry-run", action="store_true", help="run it and roll back")

    u = tsub.add_parser("update", help="compute and record what every active parcel lacks")
    u.add_argument("--target", choices=TARGETS, required=True)
    u.add_argument("--dry-run", action="store_true", help="run it and roll back")


def run(args: argparse.Namespace) -> int:
    from . import payload as tp

    cmd = args.terrain_command
    if cmd == "compute":
        from .update import summarize

        boundary = json.loads(Path(args.boundary).read_text(encoding="utf-8"))
        row = summarize(args.parcel_id, args.boundary_id, boundary)
        tp.write(tp.build([row]), Path(args.out))
        print(f"{len(row['geometry']['features'])} features -> {args.out}")
        return 0
    if cmd == "load":
        from . import db as tdb

        done = tdb.record(tdb.connect(args.target), tp.read(Path(args.payload)), args.dry_run)
        prefix = "dry run (rolled back): " if args.dry_run else "recorded: "
        print(prefix + (", ".join(f"{k} {v}" for k, v in done.items()) or "(no result)"))
        return 0
    if cmd == "update":
        from .update import update

        return 1 if update(args.target, dry_run=args.dry_run) else 0
    raise SystemExit(f"unknown terrain command {cmd}")
