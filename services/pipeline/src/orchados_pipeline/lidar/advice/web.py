"""Bundles of the web viewer (docs/arayuzler.md, "Budama önerisi").

- the trial bundle (`orchados.pruning_advice_web/1`) of the ops screen;
- the link bundle (`orchados.pruning_advice_link/1`) of the worker page: only what the
  worker sees, no probabilities, reasons or model dump.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

from ..skeleton import SkeletonReport, TreeSkeleton
from .advise import AdviceReport, Suggestion, TreeAdvice
from .wood import Wood

SCHEMA = "orchados.pruning_advice_web/1"
LINK_SCHEMA = "orchados.pruning_advice_link/1"


@dataclass(frozen=True)
class _DrawnTree:
    skeleton: TreeSkeleton
    advice: TreeAdvice
    en: list[float]  # trunk foot, local frame (m)
    segments: list[list[int]]  # [x0,y0,z0,x1,y1,z1,r_mm,suggestion index|-1], mm from the foot
    cuts_mm: list[list[int]]  # per suggestion, mm from the foot


def _drawn(report: SkeletonReport, advice: AdviceReport, what: str) -> Iterator[_DrawnTree]:
    """Trees with ok advice as millimetre segments around their own trunk foot (e, n, up)."""
    if report.session_id != advice.session_id:
        raise ValueError("the skeleton and the advice are of different scans")
    if not advice.synthetic:
        raise ValueError(f"the {what} is for synthetic scans only")
    by_id = {a.tree_id: a for a in advice.trees}
    for s in report.skeletons:
        a = by_id[s.tree_id]
        if a.status != "ok":
            continue
        wood = Wood.from_skeleton(s)
        top = int((wood.parent < 0).argmax())
        root = wood.pos[top].copy()
        root[2] = 0.0  # tree frame height is above the ground already
        index = {n.id: i for i, n in enumerate(s.nodes)}
        owner = {index[n]: k for k, x in enumerate(a.suggestions) for n in x.nodes}
        pos = wood.pos - root
        mm = lambda v: [round(float(x) * 1000) for x in v]  # noqa: E731
        segments = [[0, 0, 0, *mm(pos[top]), round(float(wood.radius[top]) * 1000), -1]]
        for i, p in enumerate(wood.parent.tolist()):
            if p >= 0:
                segments.append(
                    [
                        *mm(pos[p]),
                        *mm(pos[i]),
                        round(float(wood.radius[i]) * 1000),
                        owner.get(i, -1),
                    ]
                )
        yield _DrawnTree(
            skeleton=s,
            advice=a,
            en=[
                round(s.center_en[0] + float(root[0]), 3),
                round(s.center_en[1] + float(root[1]), 3),
            ],
            segments=segments,
            cuts_mm=[
                [round((v - float(r)) * 1000) for v, r in zip(x.cut_xyz, root, strict=True)]
                for x in a.suggestions
            ],
        )


def _trial_suggestion(x: Suggestion, cut_mm: list[int]) -> dict:
    return {
        "id": x.id,
        "node": x.node,
        "cut_mm": cut_mm,
        "diameter_mm": round(x.diameter_m * 1000),
        "length_m": x.length_m,
        "volume_share": x.volume_share,
        "probability": x.probability,
        "reasons": x.reasons,
    }


def bundle(report: SkeletonReport, advice: AdviceReport, metrics: list[dict]) -> dict:
    """The trial bundle of the ops screen, with the model and its evaluation."""
    trees = [
        {
            "tree_id": t.skeleton.tree_id,
            "code": t.skeleton.slot_code or t.skeleton.tree_id,
            "en": t.en,
            "segments": t.segments,
            "suggestions": [
                _trial_suggestion(x, c)
                for x, c in zip(t.advice.suggestions, t.cuts_mm, strict=True)
            ],
        }
        for t in _drawn(report, advice, "web bundle")
    ]
    return {
        "schema": SCHEMA,
        "synthetic": True,
        "session_id": advice.session_id,
        "parcel_id": advice.parcel_id,
        "model": advice.model.model_dump(mode="json"),
        "evaluation": metrics,
        "trees": trees,
    }


def link_bundle(report: SkeletonReport, advice: AdviceReport) -> dict:
    """The worker's bundle: trunk feet, wood and cut points; nothing about why."""
    if report.cloud.registration_method != "synthetic":
        # The worker link is for synthetic scans only until the real-tree check (spec §1).
        raise ValueError("the link bundle is for synthetic scans only")
    trees = [
        {
            "tree_id": t.skeleton.tree_id,
            "code": t.skeleton.slot_code or t.skeleton.tree_id,
            "foot_en": t.en,
            "segments": t.segments,
            "cuts": [
                {"id": x.id, "cut_mm": c}
                for x, c in zip(t.advice.suggestions, t.cuts_mm, strict=True)
            ],
        }
        for t in _drawn(report, advice, "link bundle")
    ]
    return {
        "schema": LINK_SCHEMA,
        "synthetic": True,
        "parcel_id": advice.parcel_id,
        "session_id": advice.session_id,
        "method": {
            "method": advice.method,
            "method_version": advice.method_version,
            "model_sha256": advice.model.model_hash,
        },
        "origin": {"lat": report.cloud.origin_lat, "lon": report.cloud.origin_lon},
        "trees": trees,
    }


def write_link_bundle(body: dict, path: Path) -> str:
    """Write the bytes that are uploaded; returns their sha256 (hex)."""
    data = json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    raw = data.encode("utf-8")
    path.write_bytes(raw)
    return hashlib.sha256(raw).hexdigest()
