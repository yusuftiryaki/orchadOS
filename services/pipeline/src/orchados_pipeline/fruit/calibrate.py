"""Fit the yield model to reference trees or synthetic truth (spec §7, ``yield calibrate``).

Reference trees (field): a CSV ``tree_id,cluster_count,harvest_kg_fresh`` with
hand counts from the pre-harvest visit and fresh weights from the harvest; either
value may be empty. The file is field data and never enters the repository.
Synthetic truth: truth.json of ``yield synth``; fits the counts only and keeps
the prior's mass and systematic errors (a synthetic fit says nothing about them).
"""

from __future__ import annotations

import csv
import math
from pathlib import Path

import numpy as np

from ..hashing import hash_object
from ..models import Model
from .estimate import predict
from .models import (
    CalibrationInfo,
    CountCoefficients,
    YieldModel,
    YieldParams,
    YieldReport,
    YieldTruth,
)

MIN_TREES = 8
HEADER = ["tree_id", "cluster_count", "harvest_kg_fresh"]


class ReferenceRow(Model):
    tree_id: str
    cluster_count: float | None = None
    harvest_kg_fresh: float | None = None


def read_reference(path: Path) -> list[ReferenceRow]:
    with Path(path).open(encoding="utf-8", newline="") as fh:
        reader = csv.reader(fh)
        header = next(reader, None)
        if header is None or [h.strip() for h in header] != HEADER:
            raise ValueError(f"{path}: header must be exactly {','.join(HEADER)}")
        rows = []
        for line in reader:
            if not line or not "".join(line).strip():
                continue
            tid, count, kg = (line + ["", "", ""])[:3]
            rows.append(
                ReferenceRow(
                    tree_id=tid.strip(),
                    cluster_count=float(count) if count.strip() else None,
                    harvest_kg_fresh=float(kg) if kg.strip() else None,
                )
            )
    return rows


def _lstsq(x: np.ndarray, y: np.ndarray) -> tuple[np.ndarray, float]:
    coef, *_ = np.linalg.lstsq(x, y, rcond=None)
    resid = y - x @ coef
    dof = max(1, len(y) - x.shape[1])
    return coef, float(math.sqrt(float(resid @ resid) / dof))


def fit_count(
    v4: np.ndarray, volume: np.ndarray, n: np.ndarray, volume_floor_m3: float = 0.5
) -> tuple[CountCoefficients | None, CountCoefficients]:
    """(with-volume fit or None, no-volume fit). volume is nan where unknown."""
    v4, volume, n = (np.asarray(a, dtype=float) for a in (v4, volume, n))
    y = np.log(n + 1)
    lv = np.log(v4 + 1)
    coef, sigma = _lstsq(np.column_stack([np.ones_like(lv), lv]), y)
    without = CountCoefficients(
        b0=round(float(coef[0]), 4), b1=round(float(coef[1]), 4), sigma=round(sigma, 4)
    )
    known = ~np.isnan(volume) & (volume > 0)
    with_volume = None
    if known.sum() >= MIN_TREES:
        h = np.log(np.maximum(volume[known], volume_floor_m3))
        x = np.column_stack([np.ones(known.sum()), lv[known], h])
        coef, sigma = _lstsq(x, y[known])
        with_volume = CountCoefficients(
            b0=round(float(coef[0]), 4),
            b1=round(float(coef[1]), 4),
            b2=round(float(coef[2]), 4),
            sigma=round(sigma, 4),
        )
    return with_volume, without


def calibrate(
    reports: list[YieldReport],
    *,
    truth: YieldTruth | None = None,
    reference: list[ReferenceRow] | None = None,
    prior: YieldModel,
    params: YieldParams | None = None,
) -> YieldModel:
    if (truth is None) == (reference is None):
        raise ValueError("give exactly one of truth or reference")
    params = params or YieldParams()
    estimated = {t.tree_id: t for r in reports for t in r.trees if t.clusters is not None}

    if truth is not None:
        rows = [
            ReferenceRow(tree_id=t.tree_id, cluster_count=float(t.n_clusters))
            for t in truth.trees
            if t.tree_id in estimated
        ]
    else:
        assert reference is not None
        unknown = sorted({r.tree_id for r in reference} - set(estimated))
        if unknown:
            raise ValueError(
                "reference trees not estimated in the given reports: " + ", ".join(unknown)
            )
        rows = list(reference)
    if len(rows) < MIN_TREES:
        raise ValueError(f"{len(rows)} matched trees; calibration needs at least {MIN_TREES}")
    rows.sort(key=lambda r: r.tree_id)

    def nan_if_none(v: float | None) -> float:
        return float("nan") if v is None else v

    model = prior.model_copy(deep=True)
    counted = [r for r in rows if r.cluster_count is not None]
    if len(counted) >= MIN_TREES:
        v4 = np.array([estimated[r.tree_id].visible_count_4 for r in counted])
        vol = np.array([nan_if_none(estimated[r.tree_id].crown_volume_m3) for r in counted])
        n = np.array([r.cluster_count for r in counted], dtype=float)
        with_volume, without = fit_count(v4, vol, n, params.volume_floor_m3)
        model.without_volume = without
        if with_volume is not None:
            model.with_volume = with_volume

    status = "synthetic" if truth is not None else "field"
    if status == "field":
        if len(counted) >= MIN_TREES:
            model.count_systematic_rel = round(
                model.without_volume.sigma / math.sqrt(len(counted)), 4
            )
        weighed = [r for r in rows if r.harvest_kg_fresh is not None]
        if len(weighed) >= MIN_TREES:
            n = []
            for r in weighed:
                if r.cluster_count is not None:
                    n.append(r.cluster_count)
                else:
                    t = estimated[r.tree_id]
                    mu, sigma = predict(t.visible_count_4, t.crown_volume_m3, model, params)
                    n.append(max(0.0, math.exp(mu + sigma**2 / 2) - 1))
            kg = np.array([r.harvest_kg_fresh for r in weighed], dtype=float)
            nn = np.array(n, dtype=float)
            if nn.sum() <= 0:
                raise ValueError("weighed reference trees have no clusters")
            model.cluster_mass_kg = round(float(kg.sum() / nn.sum()), 5)
            pos = nn > 0
            ratio = kg[pos] / nn[pos]
            if len(ratio) >= 2 and ratio.mean() > 0:
                rel = float(ratio.std(ddof=1) / ratio.mean() / math.sqrt(len(ratio)))
                model.cluster_mass_rel_sigma = round(rel, 4)

    model.calibration = CalibrationInfo(
        status=status,
        n_trees=len(rows),
        inputs_sha256=hash_object(
            {
                "rows": [r.model_dump(mode="json") for r in rows],
                "visible": [
                    [
                        r.tree_id,
                        estimated[r.tree_id].visible_count_4,
                        estimated[r.tree_id].crown_volume_m3,
                    ]
                    for r in rows
                ],
            }
        ),
    )
    return model
