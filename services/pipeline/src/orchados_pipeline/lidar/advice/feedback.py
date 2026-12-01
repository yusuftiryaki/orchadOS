"""Answers from the viewer ("kestim" / "kesmedim") -> labelled candidates.

The pruner saw the proposal before answering, so these rows count half: a model fed
only with answers to its own proposals would learn from itself.
"""

from __future__ import annotations

from typing import Literal

from pydantic import Field

from ...models import Model as JsonModel
from ..skeleton import SkeletonReport
from .advise import AdviceReport
from .dataset import Row
from .wood import Wood, candidates

WEIGHT = 0.5


class FeedbackItem(JsonModel):
    tree_id: str
    suggestion_id: str
    node: int
    decision: Literal["cut", "kept"]
    reason: str | None = None


class Feedback(JsonModel):
    schema_: Literal["orchados.pruning_feedback/1"] = Field(
        "orchados.pruning_feedback/1", alias="schema"
    )
    session_id: str
    model_hash: str
    synthetic: bool
    items: list[FeedbackItem]


def rows(fb: Feedback, report: SkeletonReport, advice: AdviceReport, orchard: str) -> list[Row]:
    if not fb.session_id == report.session_id == advice.session_id:
        raise ValueError("the feedback, the skeleton and the advice are of different scans")
    if fb.model_hash != advice.model.model_hash:
        raise ValueError("the feedback answers another model's advice")
    shown = {x.id: x for a in advice.trees for x in a.suggestions}
    skeletons = {s.tree_id: s for s in report.skeletons}
    out = []
    for item in fb.items:
        x = shown.get(item.suggestion_id)
        if x is None or x.node != item.node or item.tree_id not in skeletons:
            raise ValueError(f"{item.suggestion_id}: not a suggestion of this advice")
        s = skeletons[item.tree_id]
        by_node = {s.nodes[c.node].id: c for c in candidates(Wood.from_skeleton(s))}
        out.append(
            Row(
                orchard,
                "feedback",
                fb.session_id,
                item.tree_id,
                item.node,
                "feedback",
                WEIGHT,
                int(item.decision == "cut"),
                by_node[item.node].features,
            )
        )
    return out
