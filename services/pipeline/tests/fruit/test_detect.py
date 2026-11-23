from __future__ import annotations

from pathlib import Path

import numpy as np
import pytest

from orchados_pipeline.fruit.detect import detect_run, expected_radius_px
from orchados_pipeline.fruit.evaluate import detection_scores
from orchados_pipeline.fruit.models import YieldParams, YieldTruth
from orchados_pipeline.fruit.synth import SynthConfig, make_crops_run
from orchados_pipeline.models import CropSet, Producer, read_model

PRODUCER = Producer(pipeline="test", version="0", params_hash="x", stage="test")


def _detect(run: Path):
    truth = read_model(YieldTruth, run / "truth.json")
    cset = read_model(CropSet, run / "crops.json")
    radii = {t.tree_id: t.crown_diameter_m / 2 for t in truth.trees}
    return truth, cset, detect_run(run, cset, radii, YieldParams(), PRODUCER)


@pytest.mark.parametrize("stage", ["blush", "red"])
def test_detect_precision_recall(tmp_path: Path, stage: str):
    make_crops_run(tmp_path, SynthConfig(rows=1, trees_per_row=3, seed=3, stage=stage))
    truth, _, dets = _detect(tmp_path)
    precision, recall = detection_scores(dets, truth)
    assert precision is not None and precision >= 0.8
    assert recall is not None and recall >= 0.7


def test_detect_green_runs(tmp_path: Path):
    # Green hulls are the hard case (spec §4): no accuracy promise, only that it runs.
    make_crops_run(tmp_path, SynthConfig(rows=1, trees_per_row=2, seed=3, stage="green"))
    truth, _, dets = _detect(tmp_path)
    precision, recall = detection_scores(dets, truth)
    assert recall is not None and 0.0 < recall <= 1.0


def test_neighbour_clusters_outside_window(tmp_path: Path):
    # Close planting: in the N/S crops the row neighbours' crowns enter the crop edges.
    make_crops_run(tmp_path, SynthConfig(rows=1, trees_per_row=3, seed=4, tree_spacing_m=4.5))
    truth, cset, dets = _detect(tmp_path)
    outside = [d for c in dets.crops for d in c.detections if not d.in_window]
    assert outside, "expected detections on neighbour trees at the crop edges"
    for c in dets.crops:
        centre = (c.image_size - 1) / 2
        assert c.count == sum(d.n for d in c.detections if abs(d.x - centre) <= c.window_half_px)
        assert all(abs(d.x - centre) > c.window_half_px for d in c.detections if not d.in_window)


def test_expected_radius_scales_with_distance(small_run: Path):
    crop = read_model(CropSet, small_run / "crops.json").crops[0]
    near = expected_radius_px(crop, 512, 0.06, 1.5, 0.5)
    far = expected_radius_px(
        crop.model_copy(update={"distance_m": crop.distance_m * 2}), 512, 0.06, 1.5, 0.5
    )
    assert far < near
    assert np.isclose(expected_radius_px(crop, 1024, 0.06, 1.5, 0.5), 2 * near)
