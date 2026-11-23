"""Visible clusters -> total clusters and fresh kg per tree and parcel (spec §5-§6).

ln(N + 1) = b0 + b1 ln(V4 + 1) + b2 ln(max(H, floor)), V4 = visible count scaled
to four sides, H = crown volume (lidar crown) when known, else the no-volume
coefficients. Tree quantiles come from the log-normal; the parcel total adds
the tree means and splits its error into an independent tree part and a part
shared by every tree (the calibration's own error), which does not shrink with
the number of trees.
"""

from __future__ import annotations

import json
import math
from importlib import resources
from pathlib import Path

from .. import PIPELINE_NAME, __version__
from ..lidar.models import LidarMeasurement, LidarReport
from ..models import CropSet, Producer, TreeList, read_model, write_model
from .detect import DETECTOR, DETECTOR_VERSION, detect_run
from .models import (
    METHOD,
    METHOD_VERSION,
    STAGE,
    ParcelYield,
    Quantiles,
    TreeYield,
    YieldModel,
    YieldParams,
    YieldReport,
)

Z90 = 1.2815515655446004  # standard normal 90th percentile
SIDES = 4


def load_model(path: Path | None) -> YieldModel:
    if path is None:
        text = resources.files(__package__).joinpath("default_model.json").read_text("utf-8")
    else:
        text = Path(path).read_text(encoding="utf-8")
    return YieldModel.model_validate(json.loads(text))


def scale_to_four(visible: int, n_sides: int) -> float:
    return visible * SIDES / n_sides if n_sides else 0.0


def predict(
    v4: float, volume_m3: float | None, model: YieldModel, params: YieldParams
) -> tuple[float, float]:
    """(mu, sigma) of ln(N + 1)."""
    if volume_m3 is not None and volume_m3 > 0:
        c = model.with_volume
        h = max(volume_m3, params.volume_floor_m3)
        return c.b0 + c.b1 * math.log(v4 + 1) + c.b2 * math.log(h), c.sigma
    c = model.without_volume
    return c.b0 + c.b1 * math.log(v4 + 1), c.sigma


def _q(values: tuple[float, float, float], digits: int) -> Quantiles:
    lo, mid, hi = (round(max(0.0, v), digits) for v in values)
    return Quantiles(p10=lo, p50=mid, p90=hi)


def tree_quantiles(mu: float, sigma: float, model: YieldModel) -> tuple[Quantiles, Quantiles]:
    clusters = tuple(math.exp(mu + z * sigma) - 1 for z in (-Z90, 0.0, Z90))
    sk = math.sqrt(sigma**2 + model.cluster_mass_rel_sigma**2)
    m = model.cluster_mass_kg
    kg = tuple(m * (math.exp(mu + z * sk) - 1) for z in (-Z90, 0.0, Z90))
    return _q(clusters, 1), _q(kg, 2)


def parcel_total(
    trees: list[TreeYield], mus_sigmas: list[tuple[float, float]], model: YieldModel
) -> ParcelYield:
    mean = var = 0.0
    for mu, sigma in mus_sigmas:
        mean += max(0.0, math.exp(mu + sigma**2 / 2) - 1)
        var += (math.exp(sigma**2) - 1) * math.exp(2 * mu + sigma**2)
    count_sys = model.count_systematic_rel
    kg_sys = math.sqrt(count_sys**2 + model.cluster_mass_rel_sigma**2)
    m = model.cluster_mass_kg
    sd_n = math.sqrt(var + (count_sys * mean) ** 2)
    mean_kg = m * mean
    sd_kg = math.sqrt(m * m * var + (kg_sys * mean_kg) ** 2)
    return ParcelYield(
        trees_total=len(trees),
        trees_estimated=sum(t.clusters is not None for t in trees),
        trees_without_crops=sum(t.status == "no_crops" for t in trees),
        clusters=_q((mean - Z90 * sd_n, mean, mean + Z90 * sd_n), 1),
        yield_kg_fresh=_q((mean_kg - Z90 * sd_kg, mean_kg, mean_kg + Z90 * sd_kg), 2),
        systematic_rel=round(kg_sys, 4),
    )


def crown_values(path: Path | None) -> tuple[dict[str, float], dict[str, float]]:
    """(volume m3, crown radius m) by tree id from a lidar crown report."""
    if path is None or not Path(path).is_file():
        return {}, {}
    rep = read_model(LidarReport, Path(path))
    vol, rad = {}, {}
    for r in rep.measurements:
        if r.value_numeric is None:
            continue
        if r.metric == "crown_volume":
            vol[r.tree_id] = float(r.value_numeric)
        elif r.metric == "crown_diameter":
            rad[r.tree_id] = float(r.value_numeric) / 2
    return vol, rad


def _measurements(t: TreeYield) -> list[LidarMeasurement]:
    assert t.clusters is not None and t.yield_kg_fresh is not None
    common = {
        "tree_id": t.tree_id,
        "slot_code": t.slot_code,
        "confidence": t.confidence,
        "method": METHOD,
        "method_version": METHOD_VERSION,
    }
    span = 2 * Z90
    return [
        LidarMeasurement(
            metric="visible_cluster_count",
            value_numeric=float(t.visible_count),
            unit="count",
            uncertainty=round(math.sqrt(max(t.visible_count, 1)), 2),
            **common,
        ),
        LidarMeasurement(
            metric="cluster_count_estimate",
            value_numeric=t.clusters.p50,
            unit="count",
            uncertainty=round((t.clusters.p90 - t.clusters.p10) / span, 2),
            **common,
        ),
        LidarMeasurement(
            metric="yield_estimate_kg",
            value_numeric=t.yield_kg_fresh.p50,
            unit="kg",
            uncertainty=round((t.yield_kg_fresh.p90 - t.yield_kg_fresh.p10) / span, 3),
            **common,
        ),
    ]


def _resolve_run(path: Path) -> tuple[Path, Path]:
    path = Path(path)
    if path.is_file():
        return path.parent, path
    return path, path / "crops.json"


def estimate(
    run: Path,
    *,
    crown_path: Path | None = None,
    model_path: Path | None = None,
    params_path: Path | None = None,
    out_dir: Path | None = None,
    session_id: str | None = None,
    parcel_id: str | None = None,
) -> YieldReport:
    run_dir, crops_json = _resolve_run(run)
    params = YieldParams.load(params_path)
    model = load_model(model_path)
    cset = read_model(CropSet, crops_json)
    trees_json = run_dir / "trees.json"
    tlist = read_model(TreeList, trees_json) if trees_json.is_file() else None
    session_id = session_id or (tlist.session_id if tlist else None)
    parcel_id = parcel_id or (tlist.parcel_id if tlist else None)
    if crown_path is None and (run_dir / "crown.json").is_file():
        crown_path = run_dir / "crown.json"
    volumes, radii = crown_values(crown_path)

    producer = Producer(
        pipeline=PIPELINE_NAME, version=__version__, params_hash=params.params_hash(), stage=STAGE
    )
    dets = detect_run(run_dir, cset, radii, params, producer)

    slots: dict[str, str] = {}
    if tlist is not None:
        slots.update({t.tree_id: t.slot_code for t in tlist.trees})
    for c in cset.crops:
        if c.tree_id:
            slots.setdefault(c.tree_id, c.slot_code)
    for tree_id in cset.trees_without_crops:
        slots.setdefault(tree_id, "")

    per_tree: dict[str, dict[str, int]] = {}
    for c in dets.crops:
        per_tree.setdefault(c.tree_id, {})[c.direction] = c.count

    trees: list[TreeYield] = []
    mus: list[tuple[float, float]] = []
    rows: list[LidarMeasurement] = []
    for tree_id, slot in sorted(slots.items(), key=lambda kv: (kv[1], kv[0])):
        sides = per_tree.get(tree_id, {})
        volume = volumes.get(tree_id)
        visible = sum(sides.values())
        v4 = scale_to_four(visible, len(sides))
        t = TreeYield(
            tree_id=tree_id,
            slot_code=slot,
            status="no_crops" if not sides else ("one_side" if len(sides) == 1 else "ok"),
            sides=sorted(sides),
            visible_count=visible,
            visible_count_4=round(v4, 2),
            crown_volume_m3=volume,
        )
        if sides:
            mu, sigma = predict(v4, volume, model, params)
            t.clusters, t.yield_kg_fresh = tree_quantiles(mu, sigma, model)
            t.confidence = params.one_side_confidence if t.status == "one_side" else 1.0
            mus.append((mu, sigma))
            rows.extend(_measurements(t))
        trees.append(t)

    report = YieldReport(
        producer=producer,
        detector=DETECTOR,
        detector_version=DETECTOR_VERSION,
        model_id=model.model_id,
        calibration=model.calibration,
        uncalibrated=model.calibration.status != "field",
        session_id=session_id,
        parcel_id=parcel_id,
        trees=trees,
        parcel=parcel_total(trees, mus, model),
        measurements=rows,
    )
    out = Path(out_dir) if out_dir else run_dir / "yield"
    write_model(report, out / "yield.json")
    write_model(dets, out / "detections.json")
    return report


def summary_line(rep: YieldReport) -> str:
    p = rep.parcel
    kg = p.yield_kg_fresh
    flag = " (uncalibrated model: not for owners)" if rep.uncalibrated else ""
    return (
        f"yield ({rep.method} {rep.method_version}, {rep.detector} {rep.detector_version}, "
        f"model {rep.model_id}){flag}: trees estimated {p.trees_estimated} of {p.trees_total}, "
        f"without crops {p.trees_without_crops}; clusters p50 {p.clusters.p50:g}; fresh kg "
        f"p10 {kg.p10:g} / p50 {kg.p50:g} / p90 {kg.p90:g}"
    )
