"""Synthetic orchards pruned by simulated masters.

Every orchard is scanned twice in winter (before and after) and pruned by one
master. A master scores the candidate branches of the true tree with its own
taste plus noise and cuts the best few; the pipeline never sees the scores, only
the two point clouds. The masters are rules over the features the model also
uses, so a model's skill here says nothing about real pruning.
"""

from __future__ import annotations

import json
import uuid
from dataclasses import dataclass, replace
from pathlib import Path

import numpy as np

from ..synthetic import SyntheticPlot, SyntheticTree, make_plot, write_plot_session
from .wood import Candidate, Wood, candidates

ORCHARD_FILE = "orchard.json"
SIZES = ("young", "productive", "productive", "old")
SPACING_M = 8.0
# Cuts a master usually makes per tree, by size.
CUTS = {"young": 1.5, "productive": 3.0, "old": 4.0}
# Share of the trees left alone this winter.
UNPRUNED_SHARE = 0.1
MAX_REMOVED_SHARE = 0.3
MIN_DIAMETER_M = 0.014
MIN_SUBTREE_M = 0.7


@dataclass(frozen=True)
class Master:
    """Taste of a pruner: weights of the (scaled) features below, and noise."""

    key: str
    crowded: float
    inward: float
    upright: float
    low: float
    noise: float = 0.35


MASTERS = (
    Master("opener", crowded=1.6, inward=1.0, upright=0.2, low=0.2),
    Master("lifter", crowded=0.9, inward=0.3, upright=0.0, low=1.7),
    Master("cleaner", crowded=1.1, inward=0.4, upright=1.4, low=0.2),
)


def score(c: Candidate, m: Master) -> float:
    s = m.crowded * (c.value("crowding") - 0.8) / 0.8
    s += m.inward * c.value("inward")
    s += m.upright * (c.value("elevation_deg") - 45) / 25
    s += m.low * (1.4 - c.value("lowest_height_m")) / 0.6
    return s


def cuttable(c: Candidate) -> bool:
    """Scaffold branches carry the tree, and nobody walks up to it for a twig."""
    return (
        c.value("order") >= 2
        and c.value("base_diameter_m") >= MIN_DIAMETER_M
        and c.value("subtree_length_m") >= MIN_SUBTREE_M
    )


def prune_as(tree: SyntheticTree, m: Master, n_cuts: int, rng: np.random.Generator):
    """The tree after a master's cuts (whole branches); ``pruned`` lists them."""
    wood, base = Wood.from_tree(tree)
    branch_of = {node: b for b, node in base.items()}
    gone = np.zeros(len(wood.pos), bool)
    noise = {b: float(rng.normal(0, m.noise)) for b in wood.bases}
    cuts, total = [], float(wood.edge_volume.sum())
    for _ in range(n_cuts):
        # Whole branches only: never the parent's own continuation.
        best = max(
            (c for c in candidates(wood, gone) if c.node in branch_of and cuttable(c)),
            key=lambda c: score(c, m) + noise[c.node],
            default=None,
        )
        if best is None:
            break
        vol = float(wood.edge_volume[best.nodes].sum())
        if float(wood.edge_volume[gone].sum()) + vol > MAX_REMOVED_SHARE * total:
            break
        b = next(x for x in tree.branches if x.id == branch_of[best.node])
        cuts.append(
            {
                "branch_id": b.id,
                "order": b.order,
                "cut_point": [float(v) for v in b.nodes[0]],
                "cut_diameter_m": float(2 * b.radii[0]),
                "removed_wood_volume_m3": vol,
                "removed_length_m": float(wood.edge_length[best.nodes].sum()),
            }
        )
        gone[best.nodes] = True
    removed = {c["branch_id"] for c in cuts}
    for c in cuts:
        removed |= tree.descendants(c["branch_id"])
    return replace(
        tree,
        branches=[b for b in tree.branches if b.id not in removed],
        pruned=list(tree.pruned) + cuts,
    )


def _uuid(*key) -> str:
    return str(uuid.uuid5(uuid.NAMESPACE_URL, "orchados-synthetic/" + "/".join(map(str, key))))


def make_orchard(
    index: int, trees: int, seed: int
) -> tuple[SyntheticPlot, SyntheticPlot, Master, dict[str, str]]:
    """The scans before and after, the master, and each tree's size."""
    rng = np.random.default_rng([seed, index])
    master = MASTERS[index % len(MASTERS)]
    cols = min(5, trees)
    flat = [SIZES[int(rng.integers(len(SIZES)))] for _ in range(trees)]
    rows = [flat[i : i + cols] for i in range(0, trees, cols)]
    common = dict(
        leafy=False,
        spacing_m=SPACING_M,
        slope=(0.0, 0.0),
        ground_density_per_m2=30.0,
        origin=(37.05 + 0.01 * index, 37.38, 800.0),
        parcel_id=_uuid(seed, index, "parcel"),
    )
    before = make_plot(rows, rng, session_id=_uuid(seed, index, "before"), **common)
    size = {f"t-r{r + 1}-p{c + 1}": s for r, row in enumerate(rows) for c, s in enumerate(row)}
    after_trees = {}
    for tid, t in before.trees.items():
        n = 0
        if rng.uniform() >= UNPRUNED_SHARE:
            n = max(1, round(float(rng.normal(CUTS[size[tid]], 0.7))))
        after_trees[tid] = prune_as(t, master, n, rng)
    after = make_plot(
        rows,
        rng,
        trees_override=after_trees,
        session_id=_uuid(seed, index, "after"),
        **common,
    )
    # One inventory for both visits, as from the database. Tree ids are the plot's;
    # the orchard makes them unique.
    after.positions = before.positions
    return before, after, master, size


def write_orchard(dest: Path, index: int, trees: int, seed: int) -> Path:
    """<dest>/o<index>/{before,after} session folders and orchard.json."""
    before, after, master, _ = make_orchard(index, trees, seed)
    folder = Path(dest) / f"o{index}"
    write_plot_session(folder / "before", before)
    write_plot_session(folder / "after", after)
    (folder / ORCHARD_FILE).write_text(
        json.dumps(
            {"orchard": f"o{index}", "pruner": master.key, "synthetic": True, "seed": seed},
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    return folder
