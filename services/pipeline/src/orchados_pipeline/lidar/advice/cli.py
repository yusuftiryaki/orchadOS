"""``orchados-pipeline lidar advice ...``; heavy imports wait until a command runs."""

from __future__ import annotations

import argparse
import json
from pathlib import Path


def add_parsers(sub) -> None:
    d = sub.add_parser("demo", help="the whole chain on synthetic orchards (needs --extra advice)")
    d.add_argument("dest")
    d.add_argument("--orchards", type=int, default=6, help="orchards to learn from (default 6)")
    d.add_argument("--trees", type=int, default=25, help="trees per orchard (default 25)")
    d.add_argument("--seed", type=int, default=1)
    d.add_argument("--workers", type=int, default=1)

    s = sub.add_parser("synth", help="one synthetic orchard: scans before and after pruning")
    s.add_argument("dest")
    s.add_argument("--index", type=int, default=0, help="orchard number (also picks the master)")
    s.add_argument("--trees", type=int, default=25)
    s.add_argument("--seed", type=int, default=1)

    ds = sub.add_parser("dataset", help="skeleton.json before + pruning.json -> dataset.csv")
    ds.add_argument("skeleton", help="skeleton.json of the scan before pruning")
    ds.add_argument("pruning", help="pruning.json of the scan after pruning")
    ds.add_argument("--orchard", required=True, help="orchard key (groups of the evaluation)")
    ds.add_argument("--pruner", required=True, help="key of who pruned, not a name")
    ds.add_argument("--out", required=True)

    t = sub.add_parser("train", help="dataset.csv ... -> model folder, with its evaluation")
    t.add_argument("datasets", nargs="+")
    t.add_argument("--out", required=True)
    t.add_argument(
        "--real",
        action="store_true",
        help="every dataset is from real scans (otherwise the model is marked synthetic and "
        "refuses real scans)",
    )

    a = sub.add_parser("advise", help="skeleton.json + model -> pruning-advice.json")
    a.add_argument("skeleton")
    a.add_argument("--model", required=True)
    a.add_argument("--out", help="default: pruning-advice.json next to the skeleton")

    w = sub.add_parser(
        "web", help="trial bundle of the web viewer, or with --link the worker's (synthetic only)"
    )
    w.add_argument("skeleton")
    w.add_argument("advice")
    w.add_argument("--model", help="model folder (trial bundle; not used with --link)")
    w.add_argument(
        "--link",
        action="store_true",
        help="write the worker's link bundle (orchados.pruning_advice_link/1)",
    )
    w.add_argument("--out", required=True)

    u = sub.add_parser(
        "upload", help="link bundle -> media bucket and a pruning_advice asset (ops user)"
    )
    u.add_argument("bundle", help="link bundle written by `web --link`")
    u.add_argument("--session-id", required=True)

    f = sub.add_parser("feedback", help="answers from the web viewer -> dataset.csv")
    f.add_argument("feedback")
    f.add_argument("skeleton")
    f.add_argument("advice")
    f.add_argument("--orchard", required=True)
    f.add_argument("--out", required=True)


def run(args: argparse.Namespace) -> int:
    cmd = args.advice_command
    if cmd == "demo":
        from .chain import demo

        demo(Path(args.dest), args.orchards, args.trees, args.seed, args.workers)
        return 0
    if cmd == "synth":
        from .synth import write_orchard

        print(write_orchard(Path(args.dest), args.index, args.trees, args.seed))
        return 0

    if cmd == "upload":
        from .upload import run as upload_run

        return upload_run(Path(args.bundle), args.session_id)

    from ...models import write_model
    from . import dataset

    if cmd == "dataset":
        rows, skips = dataset.from_reports(
            dataset.read_skeleton(Path(args.skeleton)),
            dataset.read_pruning(Path(args.pruning)),
            args.orchard,
            args.pruner,
        )
        dataset.write_rows(Path(args.out), rows)
        print(f"{args.out}: {len(rows)} candidates, {sum(r.label for r in rows)} cut; {skips}")
        return 0
    if cmd == "train":
        from .model import train

        rows = [r for path in args.datasets for r in dataset.read_rows(Path(path))]
        model = train(rows, synthetic=not args.real)
        model.save(Path(args.out))
        print(json.dumps(model.meta["evaluation"], indent=2))
        return 0

    from .advise import ADVICE_FILE, advise, read_advice

    skel = dataset.read_skeleton(Path(args.skeleton))
    if cmd == "advise":
        from .model import Model

        report = advise(skel, Model.load(Path(args.model)))
        out = Path(args.out) if args.out else Path(args.skeleton).with_name(ADVICE_FILE)
        write_model(report, out)
        n = sum(len(t.suggestions) for t in report.trees)
        print(f"{out}: {n} suggestions on {len(report.trees)} trees")
        return 0
    advice = read_advice(Path(args.advice).read_text(encoding="utf-8"))
    if cmd == "web" and args.link:
        from .web import link_bundle, write_link_bundle

        body = link_bundle(skel, advice)
        digest = write_link_bundle(body, Path(args.out))
        print(f"{args.out}: {len(body['trees'])} trees, sha256 {digest}")
        return 0
    if cmd == "web":
        from .model import Model
        from .web import bundle

        if not args.model:
            raise ValueError("--model is required without --link")

        body = bundle(skel, advice, Model.load(Path(args.model)).meta["evaluation"])
        Path(args.out).write_text(json.dumps(body, separators=(",", ":")) + "\n", "utf-8")
        print(f"{args.out}: {len(body['trees'])} trees")
        return 0
    from .feedback import Feedback
    from .feedback import rows as feedback_rows

    fb = Feedback.model_validate_json(Path(args.feedback).read_text(encoding="utf-8"))
    rows = feedback_rows(fb, skel, advice, args.orchard)
    dataset.write_rows(Path(args.out), rows)
    print(f"{args.out}: {len(rows)} answers, {sum(r.label for r in rows)} cut")
    return 0
