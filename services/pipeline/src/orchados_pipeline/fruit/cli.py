"""orchados-pipeline yield <command>: yield estimation from tree crops (docs/verim-tahmini.md)."""

from __future__ import annotations

import argparse
from pathlib import Path


def add_parser(sub) -> None:
    yp = sub.add_parser("yield", help="nut cluster counts and yield estimate from tree crops")
    ysub = yp.add_subparsers(dest="yield_command", required=True)

    s = ysub.add_parser("synth", help="synthetic crops run with nut cluster truth")
    s.add_argument("dest", help="folder to write (crops.json, crops/, trees.json, crown.json, ...)")
    s.add_argument("--rows", type=int, default=2)
    s.add_argument("--trees-per-row", type=int, default=6)
    s.add_argument("--stage", choices=["green", "blush", "red"], default="blush")
    s.add_argument("--seed", type=int, default=0)
    s.add_argument("--size", type=int, default=512, help="crop size, px")
    s.add_argument("--drop-crops", type=int, default=0, help="leave this many crops out")

    e = ysub.add_parser("estimate", help="detect clusters and estimate clusters and fresh kg")
    e.add_argument("run", help="crops run folder (with crops.json) or a crops.json")
    e.add_argument("--crown", help="crown.json of lidar crown (default: <run>/crown.json)")
    e.add_argument("--model", help="model.json (default: the packaged synthetic prior)")
    e.add_argument("--params", help="JSON file overriding the stage's default parameters")
    e.add_argument("--out", help="output folder (default: <run>/yield)")
    e.add_argument("--session-id")
    e.add_argument("--parcel-id")

    c = ysub.add_parser("calibrate", help="fit the model to reference trees or synthetic truth")
    c.add_argument("reports", nargs="+", help="yield.json files of the scans")
    src = c.add_mutually_exclusive_group(required=True)
    src.add_argument("--truth", help="truth.json of yield synth")
    src.add_argument("--reference", help="CSV tree_id,cluster_count,harvest_kg_fresh")
    c.add_argument("--prior", help="model to start from (default: the packaged prior)")
    c.add_argument("--params", help="parameters the reports were made with")
    c.add_argument("--out", required=True, help="model.json to write")

    v = ysub.add_parser("eval", help="compare a yield report with synthetic truth")
    v.add_argument("report", help="yield.json")
    v.add_argument("truth", help="truth.json")
    v.add_argument("--detections", help="detections.json (default: next to yield.json, if present)")

    lb = ysub.add_parser("labels", help="labelling batches for CVAT and their labels")
    lsub = lb.add_subparsers(dest="labels_command", required=True)
    le = lsub.add_parser("export", help="crops runs -> CVAT batch (images, COCO zip, manifest)")
    le.add_argument("runs", nargs="+", help="crops run folders (or crops.json files)")
    le.add_argument("--out", required=True, help="empty folder for the batch (outside the repo)")
    le.add_argument("--limit", type=int, help="at most this many crops, spread over trees")
    le.add_argument("--seed", type=int, default=0)
    le.add_argument("--prelabel", action="store_true", help="pre-label with the colour detector")
    li = lsub.add_parser("import", help="CVAT COCO 1.0 export -> cluster labels")
    li.add_argument("coco", help="CVAT export zip (COCO 1.0) or a COCO json")
    li.add_argument("--batch", required=True, help="the batch folder (with manifest.json)")
    li.add_argument("--out", help="labels file (default: <batch>/labels.json)")
    lv = lsub.add_parser("eval", help="colour detector against the batch's labels")
    lv.add_argument("batch", help="the batch folder (manifest.json, images/, labels.json)")
    lv.add_argument("--labels", help="labels file (default: <batch>/labels.json)")


def _labels(args: argparse.Namespace) -> int:
    from ..models import read_model, write_model
    from .labels import ClusterLabels, LabelBatch, evaluate_labels, export_batch, import_labels

    cmd = args.labels_command
    if cmd == "export":
        batch = export_batch(
            [Path(r) for r in args.runs],
            Path(args.out),
            limit=args.limit,
            seed=args.seed,
            prelabel=args.prelabel,
        )
        print(
            f"{args.out}: batch {batch.batch_id}, {len(batch.images)} images"
            + (f", pre-labelled with {batch.prelabel}" if batch.prelabel else "")
        )
        return 0
    batch_dir = Path(args.batch)
    batch = read_model(LabelBatch, batch_dir / "manifest.json")
    if cmd == "import":
        labels = import_labels(Path(args.coco), batch)
        out = Path(args.out) if args.out else batch_dir / "labels.json"
        write_model(labels, out)
        n = sum(len(i.boxes) for i in labels.images)
        print(f"{out}: {len(labels.images)} images, {n} boxes")
        return 0
    labels_path = Path(args.labels) if args.labels else batch_dir / "labels.json"
    res = evaluate_labels(read_model(ClusterLabels, labels_path), batch, batch_dir)
    write_model(res, batch_dir / "label_eval.json")
    for k, val in res.model_dump(exclude={"schema_"}).items():
        print(f"{k}: {val}")
    return 0


def run(args: argparse.Namespace) -> int:
    from ..models import read_model, write_model
    from .models import YieldParams, YieldReport, YieldTruth

    cmd = args.yield_command
    if cmd == "labels":
        return _labels(args)
    if cmd == "synth":
        from .synth import SynthConfig, make_crops_run

        truth = make_crops_run(
            Path(args.dest),
            SynthConfig(
                rows=args.rows,
                trees_per_row=args.trees_per_row,
                stage=args.stage,
                seed=args.seed,
                size=args.size,
                drop_crops=args.drop_crops,
            ),
        )
        n = sum(t.n_clusters for t in truth.trees)
        print(f"{args.dest}: {len(truth.trees)} trees, {n} clusters, {len(truth.crops)} crops")
        return 0
    if cmd == "estimate":
        from .estimate import estimate, summary_line

        rep = estimate(
            Path(args.run),
            crown_path=args.crown and Path(args.crown),
            model_path=args.model and Path(args.model),
            params_path=args.params and Path(args.params),
            out_dir=args.out and Path(args.out),
            session_id=args.session_id,
            parcel_id=args.parcel_id,
        )
        print(summary_line(rep))
        return 0
    if cmd == "calibrate":
        from .calibrate import calibrate, read_reference
        from .estimate import load_model

        model = calibrate(
            [read_model(YieldReport, Path(p)) for p in args.reports],
            truth=read_model(YieldTruth, Path(args.truth)) if args.truth else None,
            reference=read_reference(Path(args.reference)) if args.reference else None,
            prior=load_model(args.prior and Path(args.prior)),
            params=YieldParams.load(args.params and Path(args.params)),
        )
        write_model(model, Path(args.out))
        c = model.calibration
        print(
            f"{args.out}: model {model.model_id}, {c.status}, {c.n_trees} trees; "
            f"sigma {model.without_volume.sigma:g} (no volume), {model.with_volume.sigma:g} "
            f"(volume); cluster mass {model.cluster_mass_kg:g} kg"
        )
        return 0
    if cmd == "eval":
        from .evaluate import evaluate
        from .models import DetectionSet

        report_path = Path(args.report)
        det_path = (
            Path(args.detections) if args.detections else report_path.parent / "detections.json"
        )
        dets = read_model(DetectionSet, det_path) if det_path.is_file() else None
        res = evaluate(
            read_model(YieldReport, report_path), read_model(YieldTruth, Path(args.truth)), dets
        )
        write_model(res, report_path.parent / "eval.json")
        for k, val in res.model_dump(exclude={"schema_"}).items():
            print(f"{k}: {val}")
        return 0
    raise SystemExit(f"unknown yield command {cmd}")
