"""skeleton.json + a trained model -> pruning-advice.json (proposals, not decisions)."""

from __future__ import annotations

from typing import Literal

import numpy as np
from pydantic import BaseModel, ConfigDict, Field

from ... import PIPELINE_NAME, __version__
from ...hashing import hash_object
from ...models import Model as JsonModel
from ...models import Producer
from ..skeleton import SkeletonReport, TreeSkeleton
from . import METHOD, METHOD_VERSION
from .model import Model
from .wood import FEATURES, Candidate, Wood, candidates

STAGE = "lidar_pruning_advice"
ADVICE_FILE = "pruning-advice.json"

Reason = Literal["crowded", "inward", "upright", "low", "similar"]
# Features whose push towards "cut" is named, and when the name is true of the branch.
REASONS: dict[str, tuple[tuple[str, ...], object]] = {
    "crowded": (
        ("clearance_m", "crowding"),
        lambda c: c.value("crowding") > 0.6 or c.value("clearance_m") < 0.12,
    ),
    "inward": (("inward", "axis_distance_m"), lambda c: c.value("inward") > 0.25),
    "upright": (("elevation_deg", "fork_angle_deg"), lambda c: c.value("elevation_deg") > 55),
    "low": (
        ("lowest_height_m", "tip_height_m", "base_height_m", "base_height_rel"),
        lambda c: c.value("lowest_height_m") < 1.5,
    ),
}


class AdviceParams(BaseModel):
    model_config = ConfigDict(extra="forbid")

    min_probability: float = 0.1
    max_cuts: int = 6
    max_volume_share: float = 0.25
    # Never propose an arm of the trunk: an expert's decision.
    min_order: int = 2
    min_reason: float = 0.1  # log-odds

    def params_hash(self) -> str:
        return hash_object(self.model_dump(mode="json"))


class Suggestion(JsonModel):
    id: str  # "<tree_id>#<node>": stable for one skeleton
    rank: int
    node: int  # first node of the proposed arm (skeleton.json numbering)
    nodes: list[int]  # all wood that goes with it
    cut_xyz: tuple[float, float, float]  # the fork, tree frame
    diameter_m: float
    length_m: float
    volume_share: float
    probability: float
    reasons: list[Reason]


class TreeAdvice(JsonModel):
    tree_id: str
    slot_code: str | None = None
    status: Literal["ok", "not_measured"]
    expected_cuts: float | None = None
    suggestions: list[Suggestion] = Field(default_factory=list)


class ModelRef(JsonModel):
    method: str
    method_version: str
    model_hash: str
    synthetic: bool


class AdviceReport(JsonModel):
    schema_: Literal["orchados.pruning_advice/1"] = Field(
        "orchados.pruning_advice/1", alias="schema"
    )
    producer: Producer
    method: str
    method_version: str
    session_id: str
    parcel_id: str
    # From a synthetic scan or a model trained on one: never shown as advice.
    synthetic: bool
    model: ModelRef
    params: AdviceParams
    trees: list[TreeAdvice]

    model_config = ConfigDict(extra="forbid", populate_by_name=True)


def reasons(c: Candidate, contrib: np.ndarray, min_reason: float) -> list[str]:
    push = {
        name: float(sum(contrib[FEATURES.index(f)] for f in names))
        for name, (names, holds) in REASONS.items()
        if holds(c)
    }
    named = sorted((k for k, v in push.items() if v >= min_reason), key=lambda k: -push[k])
    return named[:2] or ["similar"]


def advise_tree(s: TreeSkeleton, model: Model, p: AdviceParams) -> TreeAdvice:
    out = TreeAdvice(tree_id=s.tree_id, slot_code=s.slot_code, status="not_measured")
    wood = Wood.from_skeleton(s)
    start = candidates(wood)
    if not start:
        return out
    out.status = "ok"
    expected = model.expected_cuts(start[0].features)
    out.expected_cuts = round(expected, 2)
    gone = np.zeros(len(wood.pos), bool)
    total = float(wood.edge_volume.sum())
    for rank in range(1, min(p.max_cuts, max(0, round(expected))) + 1):
        # What is left is looked at again: a cut opens the space around it.
        left = float(wood.edge_volume[gone].sum())
        cands = [
            c
            for c in candidates(wood, gone)
            if c.value("order") >= p.min_order
            and left + float(wood.edge_volume[c.nodes].sum()) <= p.max_volume_share * total
        ]
        if not cands:
            break
        x = np.array([c.features for c in cands])
        prob = model.probability(x)
        i = int(np.argmax(prob))
        if prob[i] < p.min_probability:
            break
        c = cands[i]
        node = s.nodes[c.node].id
        out.suggestions.append(
            Suggestion(
                id=f"{s.tree_id}#{node}",
                rank=rank,
                node=node,
                nodes=[s.nodes[int(n)].id for n in c.nodes],
                cut_xyz=tuple(round(float(v), 3) for v in wood.pos[wood.parent[c.node]]),
                diameter_m=round(float(2 * wood.radius[c.node]), 4),
                length_m=round(c.value("subtree_length_m"), 2),
                volume_share=round(float(wood.edge_volume[c.nodes].sum()) / max(total, 1e-9), 4),
                probability=round(float(prob[i]), 3),
                reasons=reasons(c, model.contributions(x[i : i + 1])[0], p.min_reason),
            )
        )
        gone[c.nodes] = True
    return out


def advise(report: SkeletonReport, model: Model, p: AdviceParams | None = None) -> AdviceReport:
    p = p or AdviceParams()
    scan_synthetic = report.cloud.registration_method == "synthetic"
    if model.meta["synthetic"] and not scan_synthetic:
        raise ValueError("a model trained on synthetic trees does not advise on a real scan")
    ok = {t.tree_id for t in report.trees if t.status == "ok"}
    return AdviceReport(
        producer=Producer(
            pipeline=PIPELINE_NAME, version=__version__, params_hash=p.params_hash(), stage=STAGE
        ),
        method=METHOD,
        method_version=METHOD_VERSION,
        session_id=report.session_id,
        parcel_id=report.parcel_id,
        synthetic=scan_synthetic or model.meta["synthetic"],
        model=ModelRef(
            method=model.meta["method"],
            method_version=model.meta["method_version"],
            model_hash=model.meta["model_hash"],
            synthetic=model.meta["synthetic"],
        ),
        params=p,
        trees=[
            advise_tree(s, model, p)
            if s.tree_id in ok and s.nodes
            else TreeAdvice(tree_id=s.tree_id, slot_code=s.slot_code, status="not_measured")
            for s in report.skeletons
        ],
    )


def read_advice(text: str) -> AdviceReport:
    return AdviceReport.model_validate_json(text)
