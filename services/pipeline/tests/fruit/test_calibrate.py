from __future__ import annotations

import math
from pathlib import Path

import numpy as np
import pytest

from orchados_pipeline.fruit.calibrate import ReferenceRow, calibrate, fit_count, read_reference
from orchados_pipeline.fruit.estimate import load_model
from orchados_pipeline.fruit.evaluate import evaluate
from orchados_pipeline.fruit.models import (
    CalibrationInfo,
    ParcelYield,
    Quantiles,
    TreeYield,
    YieldReport,
    YieldTruth,
)
from orchados_pipeline.models import Producer

PRODUCER = Producer(pipeline="test", version="0", params_hash="x", stage="test")


def _report(n: int, v4=None, volume=None) -> YieldReport:
    v4 = v4 if v4 is not None else [10.0 + 3 * i for i in range(n)]
    trees = [
        TreeYield(
            tree_id=f"t{i:02d}",
            slot_code=f"S1-{i + 1}",
            status="ok",
            sides=list("ENSW"),
            visible_count=int(v4[i]),
            visible_count_4=float(v4[i]),
            crown_volume_m3=None if volume is None else float(volume[i]),
            clusters=Quantiles(p10=1, p50=2 * v4[i], p90=3 * v4[i]),
            yield_kg_fresh=Quantiles(p10=0, p50=0.1 * v4[i], p90=0.2 * v4[i]),
            confidence=1.0,
        )
        for i in range(n)
    ]
    q = Quantiles(p10=0, p50=0, p90=0)
    return YieldReport(
        producer=PRODUCER,
        detector="color",
        detector_version="0.1.0",
        model_id="x",
        calibration=CalibrationInfo(status="synthetic", n_trees=0, inputs_sha256="x"),
        uncalibrated=True,
        trees=trees,
        parcel=ParcelYield(
            trees_total=n,
            trees_estimated=n,
            trees_without_crops=0,
            clusters=q,
            yield_kg_fresh=q,
            systematic_rel=0.3,
        ),
    )


def test_fit_recovers_coefficients():
    g = np.random.default_rng(0)
    v4 = g.uniform(2, 120, 60)
    vol = g.uniform(3, 40, 60)
    y = 0.3 + 1.1 * np.log(v4 + 1) + 0.25 * np.log(vol) + g.normal(0, 0.1, 60)
    with_volume, without = fit_count(v4, vol, np.exp(y) - 1)
    assert with_volume is not None
    assert abs(with_volume.b0 - 0.3) < 0.15
    assert abs(with_volume.b1 - 1.1) < 0.05 and abs(with_volume.b2 - 0.25) < 0.05
    assert abs(with_volume.sigma - 0.1) < 0.03
    assert without.b2 == 0 and without.sigma > with_volume.sigma


def test_fit_without_enough_volumes_keeps_none():
    v4 = np.arange(10, 20, dtype=float)
    vol = np.full(10, np.nan)
    vol[:3] = 5.0
    with_volume, _ = fit_count(v4, vol, 2 * v4)
    assert with_volume is None


def test_calibrate_unmatched_ids_fail():
    ref = [ReferenceRow(tree_id=f"t{i:02d}", cluster_count=30.0) for i in range(9)]
    ref.append(ReferenceRow(tree_id="t99", cluster_count=30.0))
    ref.append(ReferenceRow(tree_id="tXX", cluster_count=30.0))
    with pytest.raises(ValueError, match="t99, tXX"):
        calibrate([_report(10)], reference=ref, prior=load_model(None))


def test_calibrate_too_few_trees_fail():
    ref = [ReferenceRow(tree_id=f"t{i:02d}", cluster_count=30.0) for i in range(7)]
    with pytest.raises(ValueError, match="at least 8"):
        calibrate([_report(10)], reference=ref, prior=load_model(None))


def test_reference_mass_only_keeps_prior_counts():
    prior = load_model(None)
    rep = _report(10)
    ref = [
        ReferenceRow(tree_id=t.tree_id, harvest_kg_fresh=1.0 + 0.1 * i)
        for i, t in enumerate(rep.trees)
    ]
    model = calibrate([rep], reference=ref, prior=prior)
    assert model.without_volume == prior.without_volume
    assert model.with_volume == prior.with_volume
    assert model.cluster_mass_kg != prior.cluster_mass_kg and model.cluster_mass_kg > 0
    assert model.calibration.status == "field" and model.calibration.n_trees == 10


def test_field_counts_and_mass(tmp_path: Path):
    rep = _report(12)
    csv = tmp_path / "ref.csv"
    lines = ["tree_id,cluster_count,harvest_kg_fresh"]
    for t in rep.trees:
        n = 2.5 * t.visible_count_4
        lines.append(f"{t.tree_id},{n:.0f},{0.06 * n:.2f}")
    csv.write_text("\n".join(lines) + "\n")
    model = calibrate([rep], reference=read_reference(csv), prior=load_model(None))
    assert model.calibration.status == "field"
    assert abs(model.cluster_mass_kg - 0.06) < 0.002
    assert model.count_systematic_rel == round(model.without_volume.sigma / math.sqrt(12), 4)
    # ln(2.5 v + 1) ~ ln 2.5 + ln(v + 1) for v >> 1
    assert abs(model.without_volume.b1 - 1.0) < 0.1


def test_read_reference_rejects_other_header(tmp_path: Path):
    p = tmp_path / "ref.csv"
    p.write_text("tree,count\nx,1\n")
    with pytest.raises(ValueError, match="header"):
        read_reference(p)


def test_synthetic_truth_keeps_prior_mass_and_systematic():
    prior = load_model(None)
    rep = _report(10)
    truth = YieldTruth(
        seed=0,
        stage="blush",
        trees=[
            {
                "tree_id": t.tree_id,
                "slot_code": t.slot_code,
                "n_clusters": int(3 * t.visible_count),
                "crown_volume_m3": 10.0,
                "crown_diameter_m": 3.0,
            }
            for t in rep.trees
        ],
        crops=[],
    )
    model = calibrate([rep], truth=truth, prior=prior)
    assert model.calibration.status == "synthetic"
    assert model.cluster_mass_kg == prior.cluster_mass_kg
    assert model.count_systematic_rel == prior.count_systematic_rel


def test_eval_perfect_report():
    rep = _report(5)
    for t in rep.trees:
        t.clusters = Quantiles(p10=t.visible_count, p50=t.visible_count, p90=t.visible_count)
    total = sum(t.visible_count for t in rep.trees)
    rep.parcel.clusters = Quantiles(p10=total - 1, p50=total, p90=total + 1)
    truth = YieldTruth(
        seed=0,
        stage="blush",
        trees=[
            {
                "tree_id": t.tree_id,
                "slot_code": t.slot_code,
                "n_clusters": t.visible_count,
                "crown_volume_m3": 1.0,
                "crown_diameter_m": 1.0,
            }
            for t in rep.trees
        ],
        crops=[],
    )
    res = evaluate(rep, truth)
    assert res.count_mape == 0 and res.count_mae == 0 and res.log_r2 == 1.0
    assert res.parcel_err_rel == 0 and res.parcel_in_interval
