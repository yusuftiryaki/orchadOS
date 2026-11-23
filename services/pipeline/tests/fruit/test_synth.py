from __future__ import annotations

from pathlib import Path

from orchados_pipeline.fruit.models import YieldTruth
from orchados_pipeline.fruit.synth import SynthConfig, make_crops_run
from orchados_pipeline.hashing import sha256_bytes
from orchados_pipeline.lidar.models import LidarReport
from orchados_pipeline.models import CropSet, TreeList, read_model


def test_synth_is_deterministic(tmp_path: Path):
    cfg = SynthConfig(rows=1, trees_per_row=2, seed=5, size=256)
    make_crops_run(tmp_path / "a", cfg)
    make_crops_run(tmp_path / "b", cfg)
    for name in ("crops.json", "truth.json", "crown.json", "trees.json"):
        assert (tmp_path / "a" / name).read_bytes() == (tmp_path / "b" / name).read_bytes()


def test_crops_json_is_a_crop_set(small_run: Path):
    cset = read_model(CropSet, small_run / "crops.json")
    tlist = read_model(TreeList, small_run / "trees.json")
    assert len(tlist.trees) == 3
    assert len(cset.crops) == 12
    for t in tlist.trees:
        assert sorted(c.direction for c in cset.crops if c.tree_id == t.tree_id) == list("ENSW")
    for c in cset.crops:
        data = (small_run / c.image.path).read_bytes()
        assert sha256_bytes(data) == c.image.sha256
        assert c.image.width == c.image.height == 512
        assert 50 <= c.fov_deg <= 110 and c.pitch_deg < 0
    crown = read_model(LidarReport, small_run / "crown.json")
    assert {m.metric for m in crown.measurements} == {"crown_volume", "crown_diameter"}


def test_truth_is_consistent(small_run: Path):
    truth = read_model(YieldTruth, small_run / "truth.json")
    n = {t.tree_id: t.n_clusters for t in truth.trees}
    seen: dict[str, set[int]] = {t: set() for t in n}
    for c in truth.crops:
        ids = {v.cluster_id for v in c.visible}
        assert len(ids) == len(c.visible) <= n[c.tree_id]
        assert all(v.visible_frac >= 0.3 for v in c.visible)
        seen[c.tree_id] |= ids
    share = sum(len(s) for s in seen.values()) / sum(n.values())
    assert 0.3 <= share <= 0.8


def test_drop_crops(tmp_path: Path):
    truth = make_crops_run(
        tmp_path, SynthConfig(rows=1, trees_per_row=2, seed=5, size=256, drop_crops=3)
    )
    assert len(truth.crops) == 5
    assert len(read_model(CropSet, tmp_path / "crops.json").crops) == 5
