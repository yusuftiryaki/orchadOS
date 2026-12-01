"""Labelled candidates of a pruned orchard: skeleton.json before + pruning.json.

Every cut the two scans show is matched with the candidate whose wood is most like
the wood it removed (overlap of at least MATCH_MIN by length): that candidate is
labelled cut. Candidates that lost next to nothing, or lost wood only to such a cut
further up, are labelled kept. Left out: branches inside a cut branch (not a decision
of their own), branches that lost wood no candidate explains, trees that were not
pruned and trees that could not be compared.
"""

from __future__ import annotations

import csv
import json
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from ..pruning import PruningReport, TreePruning
from ..skeleton import SkeletonReport, TreeSkeleton
from .wood import FEATURES, Candidate, Wood, candidates

DATASET_FILE = "dataset.csv"
MATCH_MIN = 0.5
KEPT_SHARE = 0.1
META = ("orchard", "pruner", "session_id", "tree_id", "node", "source", "weight", "label")


@dataclass
class Row:
    orchard: str
    pruner: str
    session_id: str
    tree_id: str
    node: int
    source: str  # scan | feedback
    weight: float
    label: int
    features: np.ndarray


@dataclass
class Skips:
    """Why wood is not in the dataset."""

    not_pruned: int = 0
    not_compared: int = 0
    unmatched_cuts: int = 0
    ambiguous: int = 0
    inside_cut: int = 0
    notes: list[str] = field(default_factory=list)


def match_cuts(
    wood: Wood, skeleton: TreeSkeleton, pruning: TreePruning, cands: list[Candidate]
) -> tuple[dict[int, np.ndarray], list[np.ndarray]]:
    """Cut candidates (node -> the wood gone with it) and the wood of unmatched cuts."""
    index = {n.id: i for i, n in enumerate(skeleton.nodes)}
    length = wood.edge_length
    matched: dict[int, np.ndarray] = {}
    unmatched = []
    for cut in pruning.cuts:
        gone = np.zeros(len(wood.pos), bool)
        gone[wood.subtree(index[cut.node])] = True
        best, best_iou = None, 0.0
        for c in cands:
            own = np.zeros(len(wood.pos), bool)
            own[c.nodes] = True
            iou = float(length[own & gone].sum() / max(length[own | gone].sum(), 1e-9))
            if iou > best_iou:
                best, best_iou = c, iou
        if best is None or best_iou < MATCH_MIN:
            unmatched.append(gone)
            continue
        gone[best.nodes] = True
        matched[best.node] = gone | matched.get(best.node, False)
    return matched, unmatched


def label_tree(
    skeleton: TreeSkeleton, pruning: TreePruning, skips: Skips
) -> list[tuple[int, int, np.ndarray]]:
    """(node id, label, features) of one pruned tree's candidates."""
    wood = Wood.from_skeleton(skeleton)
    cands = candidates(wood)
    matched, unmatched = match_cuts(wood, skeleton, pruning, cands)
    skips.unmatched_cuts += len(unmatched)
    explained = np.zeros(len(wood.pos), bool)
    for gone in matched.values():
        explained |= gone
    unexplained = np.zeros(len(wood.pos), bool)
    for gone in unmatched:
        unexplained |= gone & ~explained
    out = []
    for c in cands:
        node = skeleton.nodes[c.node].id
        if c.node in matched:
            inside = any(
                c.node != n and gone[c.node] and n in wood.ancestors(c.node)
                for n, gone in matched.items()
            )
            if inside:
                skips.inside_cut += 1
            else:
                out.append((node, 1, c.features))
            continue
        if explained[c.node]:
            skips.inside_cut += 1
            continue
        length = wood.edge_length[c.nodes]
        if float(length[unexplained[c.nodes]].sum()) > KEPT_SHARE * float(length.sum()):
            skips.ambiguous += 1
            continue
        out.append((node, 0, c.features))
    return out


def from_reports(
    before: SkeletonReport, pruning: PruningReport, orchard: str, pruner: str
) -> tuple[list[Row], Skips]:
    if pruning.before_session_id != before.session_id:
        raise ValueError(
            f"pruning.json compares with {pruning.before_session_id}, "
            f"the skeleton is of {before.session_id}"
        )
    skips = Skips()
    ok = {t.tree_id for t in pruning.trees if t.status == "ok"}
    details = {d.tree_id: d for d in pruning.details}
    rows = []
    for s in before.skeletons:
        d = details.get(s.tree_id)
        aligned = d is not None and d.alignment is not None and d.alignment.applied
        if not aligned or s.tree_id not in ok or not s.nodes:
            skips.not_compared += 1
            continue
        if not d.cuts:
            skips.not_pruned += 1
            continue
        for node, label, f in label_tree(s, d, skips):
            rows.append(
                Row(orchard, pruner, before.session_id, s.tree_id, node, "scan", 1.0, label, f)
            )
    return rows, skips


def read_skeleton(path: Path) -> SkeletonReport:
    return SkeletonReport.model_validate_json(Path(path).read_text(encoding="utf-8"))


def read_pruning(path: Path) -> PruningReport:
    return PruningReport.model_validate_json(Path(path).read_text(encoding="utf-8"))


def read_orchard(folder: Path) -> dict:
    """orchard.json: {orchard, pruner, synthetic}; an orchard without one is real."""
    path = Path(folder) / "orchard.json"
    if not path.exists():
        return {"orchard": Path(folder).name, "pruner": "unknown", "synthetic": False}
    return json.loads(path.read_text(encoding="utf-8"))


def write_rows(path: Path, rows: list[Row]) -> Path:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow([*META, *FEATURES])
        for r in rows:
            w.writerow([getattr(r, m) for m in META] + [f"{v:.5g}" for v in r.features.tolist()])
    return path


def read_rows(path: Path) -> list[Row]:
    with Path(path).open(newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        if tuple(reader.fieldnames or ()) != (*META, *FEATURES):
            raise ValueError(f"{path}: columns are not this version's; build the dataset again")
        return [
            Row(
                d["orchard"],
                d["pruner"],
                d["session_id"],
                d["tree_id"],
                int(d["node"]),
                d["source"],
                float(d["weight"]),
                int(d["label"]),
                np.array([float(d[k]) for k in FEATURES]),
            )
            for d in reader
        ]
