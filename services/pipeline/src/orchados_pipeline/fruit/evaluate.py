"""Compare a yield report (and its detections) with synthetic truth (``yield eval``)."""

from __future__ import annotations

import math
from typing import Literal

import numpy as np
from pydantic import Field

from ..models import Model
from .models import (
    CropDetections,
    Detection,
    DetectionSet,
    TruthCrop,
    YieldReport,
    YieldTruth,
)

# A detection matches a visible truth cluster within this many expected radii.
MATCH_RADII = 1.5


class EvalResult(Model):
    schema_: Literal["orchados.yield_eval/1"] = Field("orchados.yield_eval/1", alias="schema")
    n_trees: int
    count_mae: float
    count_mape: float | None
    count_bias_rel: float | None
    log_r2: float | None
    parcel_true: int
    parcel_p10: float
    parcel_p50: float
    parcel_p90: float
    parcel_err_rel: float | None
    parcel_in_interval: bool
    detection_precision: float | None = None
    detection_recall: float | None = None

    model_config = {"extra": "forbid", "populate_by_name": True}


def match_points(
    dets: list[Detection], gts: list[tuple[float, float]], expected_r_px: float
) -> int:
    """True positives: greedy nearest matching of detections to reference points.

    A detection may match a point within MATCH_RADII expected radii (or its own
    radius plus one expected radius, for large merged blobs). A blob counting for
    n clusters can match up to n points; each point matches once.
    """
    used = [False] * len(gts)
    tp = 0
    for d in dets:
        reach = max(MATCH_RADII * expected_r_px, d.r_px + expected_r_px)
        cands = sorted(
            (dist, k)
            for k, (gx, gy) in enumerate(gts)
            if not used[k] and (dist := math.hypot(gx - d.x, gy - d.y)) <= reach
        )
        for _, k in cands[: d.n]:
            used[k] = True
            tp += 1
    return tp


def match_crop(det: CropDetections, truth: TruthCrop, centre_x: float) -> tuple[int, int, int]:
    """(true positives, in-window detections, in-window truth clusters) of one crop."""
    gt = [(t.x, t.y) for t in truth.visible if abs(t.x - centre_x) <= det.window_half_px]
    inside = [d for d in det.detections if d.in_window]
    return match_points(inside, gt, det.expected_r_px), sum(d.n for d in inside), len(gt)


def detection_scores(dets: DetectionSet, truth: YieldTruth) -> tuple[float | None, float | None]:
    by_key = {(c.tree_id, c.direction): c for c in truth.crops}
    tp = n_det = n_gt = 0
    for c in dets.crops:
        t = by_key.get((c.tree_id, c.direction))
        if t is None:
            continue
        a, b, g = match_crop(c, t, (c.image_size - 1) / 2)
        tp, n_det, n_gt = tp + a, n_det + b, n_gt + g
    precision = tp / n_det if n_det else None
    recall = tp / n_gt if n_gt else None
    return precision, recall


def evaluate(
    report: YieldReport, truth: YieldTruth, detections: DetectionSet | None = None
) -> EvalResult:
    true_n = {t.tree_id: t.n_clusters for t in truth.trees}
    est, act = [], []
    for t in report.trees:
        if t.clusters is None or t.tree_id not in true_n:
            continue
        est.append(t.clusters.p50)
        act.append(float(true_n[t.tree_id]))
    e, a = np.array(est), np.array(act)
    n = len(e)
    mae = float(np.mean(np.abs(e - a))) if n else 0.0
    pos = a > 0
    mape = float(np.mean(np.abs(e[pos] - a[pos]) / a[pos])) if pos.any() else None
    bias = float((e.sum() - a.sum()) / a.sum()) if n and a.sum() > 0 else None
    r2 = None
    if n >= 3:
        le, la = np.log(e + 1), np.log(a + 1)
        ss_tot = float(np.sum((la - la.mean()) ** 2))
        if ss_tot > 0:
            r2 = 1.0 - float(np.sum((la - le) ** 2)) / ss_tot
    parcel_true = int(sum(true_n[t.tree_id] for t in report.trees if t.tree_id in true_n))
    q = report.parcel.clusters
    err = (q.p50 - parcel_true) / parcel_true if parcel_true else None
    precision = recall = None
    if detections is not None:
        precision, recall = detection_scores(detections, truth)
    return EvalResult(
        n_trees=n,
        count_mae=round(mae, 3),
        count_mape=None if mape is None else round(mape, 4),
        count_bias_rel=None if bias is None else round(bias, 4),
        log_r2=None if r2 is None else round(r2, 4),
        parcel_true=parcel_true,
        parcel_p10=q.p10,
        parcel_p50=q.p50,
        parcel_p90=q.p90,
        parcel_err_rel=None if err is None else round(err, 4),
        parcel_in_interval=q.p10 <= parcel_true <= q.p90,
        detection_precision=None if precision is None else round(precision, 4),
        detection_recall=None if recall is None else round(recall, 4),
    )
