"""The trial bundle of the web viewer (docs/arayuzler.md, "Budama önerisi")."""

from __future__ import annotations

from ..skeleton import SkeletonReport
from .advise import AdviceReport
from .wood import Wood

SCHEMA = "orchados.pruning_advice_web/1"


def bundle(report: SkeletonReport, advice: AdviceReport, metrics: list[dict]) -> dict:
    """Trees as millimetre segments around their own trunk foot (east, north, up)."""
    if report.session_id != advice.session_id:
        raise ValueError("the skeleton and the advice are of different scans")
    if not advice.synthetic:
        raise ValueError("the web bundle is for synthetic scans only")
    by_id = {a.tree_id: a for a in advice.trees}
    trees = []
    for s in report.skeletons:
        a = by_id[s.tree_id]
        if a.status != "ok":
            continue
        wood = Wood.from_skeleton(s)
        root = wood.pos[int((wood.parent < 0).argmax())].copy()
        root[2] = 0.0  # tree frame height is above the ground already
        index = {n.id: i for i, n in enumerate(s.nodes)}
        owner = {index[n]: k for k, x in enumerate(a.suggestions) for n in x.nodes}
        pos = wood.pos - root
        mm = lambda v: [round(float(x) * 1000) for x in v]  # noqa: E731
        segments = [
            [
                0,
                0,
                0,
                *mm(pos[int((wood.parent < 0).argmax())]),
                round(float(wood.radius[int((wood.parent < 0).argmax())]) * 1000),
                -1,
            ]
        ]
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
        trees.append(
            {
                "tree_id": s.tree_id,
                "code": s.slot_code or s.tree_id,
                "en": [
                    round(s.center_en[0] + float(root[0]), 3),
                    round(s.center_en[1] + float(root[1]), 3),
                ],
                "segments": segments,
                "suggestions": [
                    {
                        "id": x.id,
                        "node": x.node,
                        "cut_mm": [
                            round((v - float(r)) * 1000)
                            for v, r in zip(x.cut_xyz, root, strict=True)
                        ],
                        "diameter_mm": round(x.diameter_m * 1000),
                        "length_m": x.length_m,
                        "volume_share": x.volume_share,
                        "probability": x.probability,
                        "reasons": x.reasons,
                    }
                    for x in a.suggestions
                ],
            }
        )
    return {
        "schema": SCHEMA,
        "synthetic": True,
        "session_id": advice.session_id,
        "parcel_id": advice.parcel_id,
        "model": advice.model.model_dump(mode="json"),
        "evaluation": metrics,
        "trees": trees,
    }
