"""Parcel A's pruning advice (dataset version 10, İP22): the worker's link bundle of the
winter scan before the pruning (orchados.pruning_advice_link/1, lidar/advice/web.py).

The bundle is committed (data/pruning-advice-a-before.json): the model needs xgboost
(the advice extra), which the demo build, the CI and the hosted loader do not install,
and a model trained on another CPU could give other bytes. ``demo advice`` regenerates
it: a model trained as ``lidar advice demo`` does (synthetic orchards 6, trees 25,
seed 1), the advice on ``winter.skeleton_report`` of the scan before the pruning, the
link bundle. The build checks the file against that skeleton (problems()) and adds it
unchanged.
"""

from __future__ import annotations

import tempfile
from pathlib import Path

from ..lidar.skeleton import SkeletonReport

ADVICE_FILE = Path(__file__).parent / "data" / "pruning-advice-a-before.json"
# The training run of `lidar advice demo` with its defaults.
ORCHARDS = 6
TREES = 25
SEED = 1


def problems(skeleton: SkeletonReport, body: dict) -> list[str]:
    """Why the bundle is not of this skeleton (empty: it is)."""
    out = []
    if body.get("session_id") != skeleton.session_id:
        out.append(
            f"bundle session {body.get('session_id')}, skeleton session {skeleton.session_id}"
        )
    by_id = {s.tree_id: s for s in skeleton.skeletons}
    for t in body.get("trees", []):
        s = by_id.get(t["tree_id"])
        if s is None:
            out.append(f"tree {t['tree_id']} is not in the skeleton")
            continue
        n = len(s.nodes)  # a segment per node: the trunk's from the foot, then one per fork
        if len(t["segments"]) != n:
            out.append(f"tree {t['tree_id']}: {len(t['segments'])} segments, {n} skeleton nodes")
    return out


def regenerate(workers: int = 1, log=print) -> Path:
    """Train, advise and write ADVICE_FILE (needs the advice extra)."""
    from ..lidar.advice.advise import advise
    from ..lidar.advice.chain import demo
    from ..lidar.advice.web import link_bundle, write_link_bundle
    from . import winter
    from .build import ANTENNA_HEIGHT_M
    from .dataset import WINTER_BEFORE, load

    with tempfile.TemporaryDirectory() as tmp:
        model, _ = demo(Path(tmp), ORCHARDS, TREES, SEED, workers, log=log)
    skel = winter.skeleton_report(load().visit(WINTER_BEFORE), ANTENNA_HEIGHT_M, workers)
    body = link_bundle(skel, advise(skel, model))
    found = problems(skel, body)
    if found:
        raise ValueError("; ".join(found))
    ADVICE_FILE.parent.mkdir(parents=True, exist_ok=True)
    sha = write_link_bundle(body, ADVICE_FILE)
    cuts = sum(len(t["cuts"]) for t in body["trees"])
    log(f"{ADVICE_FILE.name}: {len(body['trees'])} trees, {cuts} cuts, sha256 {sha}")
    return ADVICE_FILE
