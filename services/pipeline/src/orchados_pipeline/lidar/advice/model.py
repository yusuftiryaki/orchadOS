"""Gradient boosted trees: which candidate is cut, and how many per tree.

Evaluation leaves out whole orchards and whole pruners: rows of one tree, or trees
pruned by one hand, are not independent.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
from pydantic import BaseModel, ConfigDict

from ...hashing import hash_object
from . import METHOD, METHOD_VERSION
from .dataset import Row
from .wood import FEATURES

SCHEMA = "orchados.pruning_model/1"
MODEL_FILE = "model.json"
CUT_FILE = "cut.json"
COUNT_FILE = "count.json"
TREE_FEATURES = ("tree_height_m", "tree_crown_radius_m", "tree_length_m", "tree_scaffolds")


class ModelParams(BaseModel):
    model_config = ConfigDict(extra="forbid")

    rounds: int = 200
    max_depth: int = 4
    eta: float = 0.05
    subsample: float = 0.8
    colsample: float = 0.8
    min_child_weight: float = 5.0
    count_rounds: int = 60
    count_depth: int = 2
    seed: int = 1

    def params_hash(self) -> str:
        return hash_object(self.model_dump(mode="json"))


def xgboost():
    try:
        import xgboost as xgb
    except ImportError as e:
        raise SystemExit("needs the advice extra: uv sync --extra advice") from e
    return xgb


def _matrix(x: np.ndarray, names: Sequence[str], y=None, w=None):
    return xgboost().DMatrix(x, label=y, weight=w, feature_names=list(names))


def tree_table(rows: list[Row]) -> tuple[np.ndarray, np.ndarray]:
    """Tree features and number of cuts, one row per scanned tree."""
    groups: dict[tuple[str, str], list[Row]] = {}
    for r in rows:
        if r.source == "scan":
            groups.setdefault((r.session_id, r.tree_id), []).append(r)
    cols = [FEATURES.index(f) for f in TREE_FEATURES]
    x = np.array([g[0].features[cols] for g in groups.values()])
    return x, np.array([float(sum(r.label for r in g)) for g in groups.values()])


@dataclass
class Model:
    cut: Any
    count: Any
    meta: dict

    def probability(self, features: np.ndarray) -> np.ndarray:
        return self.cut.predict(_matrix(features, FEATURES))

    def contributions(self, features: np.ndarray) -> np.ndarray:
        """Log-odds share of each feature (SHAP), one row per candidate."""
        return self.cut.predict(_matrix(features, FEATURES), pred_contribs=True)[:, :-1]

    def expected_cuts(self, features: np.ndarray) -> float:
        cols = [FEATURES.index(f) for f in TREE_FEATURES]
        return float(self.count.predict(_matrix(features[None, cols], TREE_FEATURES))[0])

    def save(self, folder: Path) -> None:
        folder = Path(folder)
        folder.mkdir(parents=True, exist_ok=True)
        self.cut.save_model(folder / CUT_FILE)
        self.count.save_model(folder / COUNT_FILE)
        h = hashlib.sha256()
        for name in (CUT_FILE, COUNT_FILE):
            h.update((folder / name).read_bytes())
        self.meta["model_hash"] = h.hexdigest()
        (folder / MODEL_FILE).write_text(json.dumps(self.meta, indent=2) + "\n", encoding="utf-8")

    @classmethod
    def load(cls, folder: Path) -> Model:
        folder = Path(folder)
        meta = json.loads((folder / MODEL_FILE).read_text(encoding="utf-8"))
        if meta.get("schema") != SCHEMA or meta.get("features") != list(FEATURES):
            raise ValueError(f"{folder}: not a model of this version; train again")
        h = hashlib.sha256()
        for name in (CUT_FILE, COUNT_FILE):
            h.update((folder / name).read_bytes())
        if h.hexdigest() != meta["model_hash"]:
            raise ValueError(f"{folder}: the model files are not the ones in {MODEL_FILE}")
        xgb = xgboost()
        cut, count = xgb.Booster(), xgb.Booster()
        cut.load_model(folder / CUT_FILE)
        count.load_model(folder / COUNT_FILE)
        return cls(cut, count, meta)


def _fit_cut(rows: list[Row], p: ModelParams):
    x = np.array([r.features for r in rows])
    y = np.array([r.label for r in rows], float)
    w = np.array([r.weight for r in rows])
    return xgboost().train(
        {
            "objective": "binary:logistic",
            "max_depth": p.max_depth,
            "eta": p.eta,
            "subsample": p.subsample,
            "colsample_bytree": p.colsample,
            "min_child_weight": p.min_child_weight,
            "seed": p.seed,
            "nthread": 1,
        },
        _matrix(x, FEATURES, y, w),
        num_boost_round=p.rounds,
    )


def _fit_count(rows: list[Row], p: ModelParams):
    x, y = tree_table(rows)
    return xgboost().train(
        {
            "objective": "count:poisson",
            "max_depth": p.count_depth,
            "eta": 0.1,
            "seed": p.seed,
            "nthread": 1,
        },
        _matrix(x, TREE_FEATURES, y),
        num_boost_round=p.count_rounds,
    )


def auc(y: np.ndarray, s: np.ndarray) -> float | None:
    """Chance that a cut candidate scores higher than a kept one (ties count half)."""
    pos, neg = s[y == 1], np.sort(s[y == 0])
    if not len(pos) or not len(neg):
        return None
    below = np.searchsorted(neg, pos, "left")
    upto = np.searchsorted(neg, pos, "right")
    return float(((below + upto) / 2).mean() / len(neg))


def hit_rate(rows: list[Row], s: np.ndarray) -> float | None:
    """Of a tree's n cuts, the share among its n highest scores (all trees together)."""
    groups: dict[tuple[str, str], list[int]] = {}
    for i, r in enumerate(rows):
        groups.setdefault((r.session_id, r.tree_id), []).append(i)
    hits = cuts = 0
    for g in groups.values():
        n = sum(rows[i].label for i in g)
        top = sorted(g, key=lambda i: -s[i])[:n]
        hits += sum(rows[i].label for i in top)
        cuts += n
    return hits / cuts if cuts else None


def chance_rate(rows: list[Row]) -> float | None:
    """The hit rate of picking at random."""
    groups: dict[tuple[str, str], list[int]] = {}
    for r in rows:
        groups.setdefault((r.session_id, r.tree_id), []).append(r.label)
    cuts = sum(sum(g) for g in groups.values())
    return sum(sum(g) ** 2 / len(g) for g in groups.values()) / cuts if cuts else None


def _round(v: float | None) -> float | None:
    return None if v is None else round(v, 4)


def cross_validate(rows: list[Row], by: str, p: ModelParams) -> dict | None:
    """Scores of scanned rows by models that never saw their orchard (or pruner)."""
    scan = [r for r in rows if r.source == "scan"]
    groups = sorted({getattr(r, by) for r in scan})
    if len(groups) < 2:
        return None
    s = np.zeros(len(scan))
    for g in groups:
        train = [r for r in scan if getattr(r, by) != g]
        if not any(r.label for r in train):
            return None
        test = [i for i, r in enumerate(scan) if getattr(r, by) == g]
        x = np.array([scan[i].features for i in test])
        s[test] = _fit_cut(train, p).predict(_matrix(x, FEATURES))
    y = np.array([r.label for r in scan])
    crowd = np.array([r.features[FEATURES.index("crowding")] for r in scan])
    return {
        "left_out": by,
        "groups": len(groups),
        "candidates": len(scan),
        "cuts": int(y.sum()),
        "auc": _round(auc(y, s)),
        "hit_rate": _round(hit_rate(scan, s)),
        "hit_rate_crowding_rule": _round(hit_rate(scan, crowd)),
        "hit_rate_chance": _round(chance_rate(scan)),
        "brier": _round(float(((s - y) ** 2).mean())),
        "brier_base_rate": _round(float(((y.mean() - y) ** 2).mean())),
    }


def train(rows: list[Row], synthetic: bool, p: ModelParams | None = None) -> Model:
    p = p or ModelParams()
    if not any(r.label and r.source == "scan" for r in rows):
        raise ValueError("no cut branch in the dataset")
    meta = {
        "schema": SCHEMA,
        "method": METHOD,
        "method_version": METHOD_VERSION,
        "features": list(FEATURES),
        "params": p.model_dump(mode="json"),
        "params_hash": p.params_hash(),
        "synthetic": synthetic,
        "orchards": sorted({r.orchard for r in rows}),
        "pruners": sorted({r.pruner for r in rows if r.source == "scan"}),
        "candidates": len(rows),
        "cuts": sum(r.label for r in rows),
        "feedback_rows": sum(r.source == "feedback" for r in rows),
        "evaluation": [
            e for e in (cross_validate(rows, by, p) for by in ("orchard", "pruner")) if e
        ],
    }
    return Model(_fit_cut(rows, p), _fit_count(rows, p), meta)
