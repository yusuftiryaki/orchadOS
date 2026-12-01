"""The whole chain on synthetic orchards: ``lidar advice demo``."""

from __future__ import annotations

import json
from dataclasses import asdict
from pathlib import Path

import numpy as np

from ...models import write_model
from .. import pruning as pruning_stage
from .. import skeleton as skeleton_stage
from ..cloud import extract_trees, load_session_cloud, load_tree_positions
from ..pruning import PruningReport
from ..skeleton import SkeletonReport
from .advise import ADVICE_FILE, AdviceReport, advise
from .dataset import DATASET_FILE, Row, from_reports, match_cuts, write_rows
from .model import Model, train
from .synth import write_orchard
from .web import bundle
from .wood import Wood, candidates

WEB_FILE = "advice-web.json"


def processed(session: Path) -> Path:
    return session.with_name(session.name + ".processed") / "lidar"


def measure(folder: Path, workers: int) -> tuple[SkeletonReport, PruningReport]:
    """The stages `lidar skeleton` (before) and `lidar pruning` (before -> after)."""
    before, after = folder / "before", folder / "after"
    trees = load_tree_positions(before / "trees.json")
    cb, ca = load_session_cloud(before), load_session_cloud(after)
    sp, pp = skeleton_stage.SkeletonParams(), pruning_stage.PruningParams()
    tb = extract_trees(cb, trees, radius_m=sp.tree_radius_m)
    ta = extract_trees(ca, trees, radius_m=pp.skeleton.tree_radius_m)
    skel = skeleton_stage.make_report(cb.meta, tb, sp, workers)
    prun = pruning_stage.make_report(cb.meta, ca.meta, tb, ta, pp, workers)
    write_model(skel, processed(before) / skeleton_stage.REPORT_FILE)
    write_model(prun, processed(after) / pruning_stage.REPORT_FILE)
    # The after scan is the newest winter scan: what next season's advice looks at.
    write_model(
        skeleton_stage.make_report(ca.meta, ta, sp, workers),
        processed(after) / skeleton_stage.REPORT_FILE,
    )
    return skel, prun


def label_quality(
    folder: Path, skel: SkeletonReport, prun: PruningReport, tol_m: float = 0.5
) -> dict:
    """Labelled cuts against the generator's: matched by the place of the cut."""
    truth = json.loads((folder / "after" / "lidar" / "truth.json").read_text(encoding="utf-8"))
    details = {d.tree_id: d for d in prun.details}
    found = right = true = 0
    for s in skel.skeletons:
        cuts = [np.array(c["cut_point"]) for c in truth[s.tree_id]["pruned"]]
        true += len(cuts)
        if not s.nodes or s.tree_id not in details:
            continue
        wood = Wood.from_skeleton(s)
        root = wood.pos[int((wood.parent < 0).argmax())]
        off = np.array([root[0], root[1], 0.0])
        matched, _ = match_cuts(wood, s, details[s.tree_id], candidates(wood))
        left = list(range(len(cuts)))
        for node in matched:
            found += 1
            fork = wood.pos[wood.parent[node]] - off
            near = [i for i in left if np.linalg.norm(cuts[i] - fork) <= tol_m]
            if near:
                left.remove(min(near, key=lambda i: float(np.linalg.norm(cuts[i] - fork))))
                right += 1
    return {"true_cuts": true, "labelled_cuts": found, "labelled_right": right}


def demo(
    dest: Path, orchards: int, trees: int, seed: int, workers: int, log=print
) -> tuple[Model, AdviceReport]:
    """Orchards 0..n-1 train; orchard n is new to the model and gets the advice."""
    dest = Path(dest)
    all_rows: list[Row] = []
    quality = {"true_cuts": 0, "labelled_cuts": 0, "labelled_right": 0}
    for i in range(orchards):
        folder = write_orchard(dest, i, trees, seed)
        info = json.loads((folder / "orchard.json").read_text(encoding="utf-8"))
        skel, prun = measure(folder, workers)
        rows, skips = from_reports(skel, prun, info["orchard"], info["pruner"])
        for k, v in label_quality(folder, skel, prun).items():
            quality[k] += v
        all_rows += rows
        cuts = sum(r.label for r in rows)
        log(
            f"{folder.name} ({info['pruner']}): {len(rows)} candidates, {cuts} cut; {asdict(skips)}"
        )
    write_rows(dest / DATASET_FILE, all_rows)
    model = train(all_rows, synthetic=True)
    model.meta["label_quality"] = quality
    model.save(dest / "model")
    for e in model.meta["evaluation"]:
        log(f"left out by {e['left_out']}: {e}")
    log(f"labels against the generator: {quality}")

    folder = write_orchard(dest, orchards, 12, seed)
    measure(folder, workers)
    # Before pruning: the advice can be compared with what the master then cut.
    path = processed(folder / "before") / skeleton_stage.REPORT_FILE
    skel = SkeletonReport.model_validate_json(path.read_text(encoding="utf-8"))
    report = advise(skel, model)
    write_model(report, path.with_name(ADVICE_FILE))
    out = dest / WEB_FILE
    out.write_text(
        json.dumps(bundle(skel, report, model.meta["evaluation"]), separators=(",", ":")) + "\n",
        encoding="utf-8",
    )
    n = sum(len(t.suggestions) for t in report.trees)
    log(f"{folder.name}: {n} suggestions on {len(report.trees)} trees -> {out}")
    return model, report
