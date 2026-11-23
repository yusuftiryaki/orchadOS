from __future__ import annotations

import json
import math
from pathlib import Path

from orchados_pipeline.fruit.estimate import (
    Z90,
    estimate,
    load_model,
    parcel_total,
    predict,
    scale_to_four,
    tree_quantiles,
)
from orchados_pipeline.fruit.models import (
    CalibrationInfo,
    CountCoefficients,
    TreeYield,
    YieldParams,
    YieldReport,
)
from orchados_pipeline.models import CropSet, TreeList, read_model, write_model

PARAMS = YieldParams()


def _model(**kw):
    m = load_model(None).model_copy(deep=True)
    m.with_volume = CountCoefficients(b0=0.3, b1=1.1, b2=0.2, sigma=0.3)
    m.without_volume = CountCoefficients(b0=0.5, b1=1.1, sigma=0.35)
    return m.model_copy(update=kw)


def _tree(i: int, status="ok") -> TreeYield:
    return TreeYield(
        tree_id=f"t{i}",
        slot_code=f"S1-{i}",
        status=status,
        sides=[],
        visible_count=0,
        visible_count_4=0.0,
    )


def test_prediction_monotonic():
    m = _model()
    mus = [predict(v, 10.0, m, PARAMS)[0] for v in (0, 5, 20, 80)]
    assert mus == sorted(mus) and len(set(mus)) == 4
    assert predict(20, 30.0, m, PARAMS)[0] > predict(20, 10.0, m, PARAMS)[0]
    # Below the floor the volume no longer matters.
    assert predict(20, 0.1, m, PARAMS) == predict(20, 0.4, m, PARAMS)


def test_missing_side_scales_to_four():
    assert scale_to_four(30, 3) == 40
    assert scale_to_four(10, 1) == 40
    assert scale_to_four(0, 0) == 0


def test_missing_volume_uses_no_volume_model():
    m = _model()
    assert predict(10, None, m, PARAMS) == (0.5 + 1.1 * math.log(11), 0.35)
    assert predict(10, 0.0, m, PARAMS) == predict(10, None, m, PARAMS)


def test_zero_visible_gives_zero_not_nan():
    m = _model(without_volume=CountCoefficients(b0=0.0, b1=1.0, sigma=0.3))
    mu, sigma = predict(0, None, m, PARAMS)
    clusters, kg = tree_quantiles(mu, sigma, m)
    assert clusters.p50 == 0 and kg.p50 == 0 and clusters.p10 == 0
    p = parcel_total([_tree(1), _tree(2)], [(mu, sigma), (mu, sigma)], m)
    for q in (p.clusters, p.yield_kg_fresh):
        assert all(math.isfinite(v) and v >= 0 for v in (q.p10, q.p50, q.p90))
    empty = parcel_total([], [], m)
    assert empty.clusters.p50 == 0 and empty.yield_kg_fresh.p90 == 0


def test_parcel_interval_contains_mean_and_grows_with_systematic():
    trees = [_tree(i) for i in range(10)]
    ms = [(math.log(101), 0.3)] * 10
    low = parcel_total(trees, ms, _model(count_systematic_rel=0.05))
    high = parcel_total(trees, ms, _model(count_systematic_rel=0.4))
    for p in (low, high):
        assert p.yield_kg_fresh.p10 < p.yield_kg_fresh.p50 < p.yield_kg_fresh.p90
        assert p.clusters.p10 < p.clusters.p50 < p.clusters.p90
    width = lambda p: p.yield_kg_fresh.p90 - p.yield_kg_fresh.p10  # noqa: E731
    assert width(high) > width(low)
    assert high.systematic_rel > low.systematic_rel


def test_report_is_deterministic(small_run: Path, tmp_path: Path):
    estimate(small_run, out_dir=tmp_path / "a")
    estimate(small_run, out_dir=tmp_path / "b")
    for name in ("yield.json", "detections.json"):
        assert (tmp_path / "a" / name).read_bytes() == (tmp_path / "b" / name).read_bytes()


def test_measurement_rows(small_run: Path, tmp_path: Path):
    rep = estimate(small_run, out_dir=tmp_path)
    est = [t for t in rep.trees if t.clusters is not None]
    assert len(rep.measurements) == 3 * len(est)
    by = {(r.tree_id, r.metric): r for r in rep.measurements}
    for t in est:
        vis = by[(t.tree_id, "visible_cluster_count")]
        assert vis.unit == "count" and vis.value_numeric == t.visible_count
        assert vis.uncertainty == round(math.sqrt(max(t.visible_count, 1)), 2)
        n = by[(t.tree_id, "cluster_count_estimate")]
        assert n.value_numeric == t.clusters.p50
        assert n.uncertainty == round((t.clusters.p90 - t.clusters.p10) / (2 * Z90), 2)
        kg = by[(t.tree_id, "yield_estimate_kg")]
        assert kg.unit == "kg" and kg.method == "yield_estimate"
    assert rep.session_id and rep.parcel_id  # from trees.json


def test_uncalibrated_flag(small_run: Path, tmp_path: Path):
    rep = estimate(small_run, out_dir=tmp_path / "a")
    assert rep.uncalibrated and rep.calibration.status == "synthetic"
    field = load_model(None).model_copy(
        update={"calibration": CalibrationInfo(status="field", n_trees=30, inputs_sha256="x")}
    )
    path = tmp_path / "field.json"
    write_model(field, path)
    rep = estimate(small_run, model_path=path, out_dir=tmp_path / "b")
    assert not rep.uncalibrated
    assert rep.model_id == field.model_id != load_model(None).model_id


def _copy_run(src: Path, dst: Path) -> Path:
    import shutil

    shutil.copytree(src, dst)
    return dst


def test_tree_without_crops_is_listed_not_estimated(small_run: Path, tmp_path: Path):
    run = _copy_run(small_run, tmp_path / "run")
    cset = read_model(CropSet, run / "crops.json")
    gone = cset.crops[0].tree_id
    cset.crops = [c for c in cset.crops if c.tree_id != gone]
    cset.trees_without_crops = [gone]
    write_model(cset, run / "crops.json")
    cset2 = read_model(CropSet, run / "crops.json")
    one = cset2.crops[0].tree_id
    cset2.crops = [c for c in cset2.crops if c.tree_id != one or c.direction == "N"]
    write_model(cset2, run / "crops.json")

    rep = estimate(run)
    by = {t.tree_id: t for t in rep.trees}
    assert by[gone].status == "no_crops" and by[gone].clusters is None
    assert by[one].status == "one_side" and by[one].confidence == 0.5
    assert by[one].visible_count_4 == by[one].visible_count * 4
    assert rep.parcel.trees_total == 3
    assert rep.parcel.trees_estimated == 2 and rep.parcel.trees_without_crops == 1
    assert not any(r.tree_id == gone for r in rep.measurements)


def test_empty_crops_run_writes_empty_report(small_run: Path, tmp_path: Path):
    run = tmp_path / "run"
    run.mkdir()
    cset = read_model(CropSet, small_run / "crops.json")
    write_model(
        cset.model_copy(update={"crops": [], "status": "no_tree_positions"}), run / "crops.json"
    )
    rep = estimate(run)
    assert rep.trees == [] and rep.parcel.trees_total == 0
    assert rep.parcel.yield_kg_fresh.p50 == 0
    data = json.loads((run / "yield" / "yield.json").read_text())
    assert data["schema"] == "orchados.yield_estimate/1"
    assert read_model(YieldReport, run / "yield" / "yield.json") == rep


def test_crown_missing_some_trees(small_run: Path, tmp_path: Path):
    run = _copy_run(small_run, tmp_path / "run")
    from orchados_pipeline.lidar.models import LidarReport

    crown = read_model(LidarReport, run / "crown.json")
    first = read_model(TreeList, run / "trees.json").trees[0].tree_id
    crown.measurements = [m for m in crown.measurements if m.tree_id != first]
    write_model(crown, run / "crown.json")
    rep = estimate(run)
    by = {t.tree_id: t for t in rep.trees}
    assert by[first].crown_volume_m3 is None and by[first].clusters is not None
    assert all(t.crown_volume_m3 is not None for t in rep.trees if t.tree_id != first)
