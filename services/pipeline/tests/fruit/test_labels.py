from __future__ import annotations

import json
import zipfile
from pathlib import Path

import pytest

from orchados_pipeline.cli import main
from orchados_pipeline.fruit.labels import (
    COCO_IN_ZIP,
    ClusterLabels,
    LabelBatch,
    coco,
    evaluate_labels,
    export_batch,
    import_labels,
    read_coco,
)
from orchados_pipeline.fruit.models import YieldTruth
from orchados_pipeline.hashing import sha256_bytes
from orchados_pipeline.models import read_model


def _cvat_export(batch: LabelBatch, boxes, path: Path) -> Path:
    """A zip shaped like CVAT's 'Export annotations -> COCO 1.0'."""
    with zipfile.ZipFile(path, "w") as z:
        z.writestr(COCO_IN_ZIP, json.dumps(coco(batch.images, boxes)))
    return path


def _truth_boxes(batch: LabelBatch, truth: YieldTruth):
    """Boxes a careful labeller would draw: the crop tree's visible clusters."""
    by_key = {(c.tree_id, c.direction): c for c in truth.crops}
    out = {}
    for im in batch.images:
        t = by_key[(im.crop.tree_id, im.crop.direction)]
        out[im.file_name] = [
            (v.x - v.r_px, v.y - v.r_px, 2 * v.r_px, 2 * v.r_px) for v in t.visible
        ]
    return out


def test_export_batch(small_run: Path, tmp_path: Path):
    batch = export_batch([small_run], tmp_path / "b", limit=5, seed=1, prelabel=True)
    assert len(batch.images) == 5
    assert len({i.crop.tree_id for i in batch.images}) == 3  # spread over the trees
    for im in batch.images:
        data = (tmp_path / "b" / "images" / im.file_name).read_bytes()
        assert sha256_bytes(data) == im.image_sha256
        assert im.crown_radius_m is not None
    doc = read_coco(tmp_path / "b" / "annotations.zip")
    assert [c["name"] for c in doc["categories"]] == ["nut_cluster"]
    assert len(doc["images"]) == 5 and doc["annotations"]
    assert batch.prelabel == "color@0.1.0"
    # Same input, same batch.
    again = export_batch([small_run], tmp_path / "c", limit=5, seed=1, prelabel=True)
    assert again.batch_id == batch.batch_id
    assert (tmp_path / "b" / "annotations.zip").read_bytes() == (
        tmp_path / "c" / "annotations.zip"
    ).read_bytes()


def test_export_refuses_non_empty_folder(small_run: Path, tmp_path: Path):
    (tmp_path / "x").mkdir()
    (tmp_path / "x" / "f").write_text("x")
    with pytest.raises(FileExistsError):
        export_batch([small_run], tmp_path / "x")


def test_import_and_eval(small_run: Path, tmp_path: Path):
    batch = export_batch([small_run], tmp_path / "b")
    truth = read_model(YieldTruth, small_run / "truth.json")
    boxes = _truth_boxes(batch, truth)
    labels = import_labels(_cvat_export(batch, boxes, tmp_path / "cvat.zip"), batch)
    assert labels.batch_id == batch.batch_id
    assert len(labels.images) == 12
    assert sum(len(i.boxes) for i in labels.images) == sum(len(b) for b in boxes.values())
    res = evaluate_labels(labels, batch, tmp_path / "b")
    # Whole images: neighbour clusters are detected but not labelled here.
    assert res.recall is not None and res.recall >= 0.7
    assert res.n_labels == sum(len(b) for b in boxes.values())


def test_import_rejects_foreign_images(small_run: Path, tmp_path: Path):
    batch = export_batch([small_run], tmp_path / "b", limit=2)
    other = batch.images[0].model_copy(update={"file_name": "someone_else.jpg"})
    path = tmp_path / "cvat.json"
    path.write_text(json.dumps(coco([other], {})))
    with pytest.raises(ValueError, match="not in this batch"):
        import_labels(path, batch)


def test_image_without_boxes_counts_as_zero_clusters(small_run: Path, tmp_path: Path):
    batch = export_batch([small_run], tmp_path / "b", limit=2)
    labels = import_labels(_cvat_export(batch, {}, tmp_path / "cvat.zip"), batch)
    assert [len(i.boxes) for i in labels.images] == [0, 0]


def test_labels_cli(small_run: Path, tmp_path: Path):
    b = tmp_path / "batch"
    assert main(["yield", "labels", "export", str(small_run), "--out", str(b), "--limit", "4"]) == 0
    batch = read_model(LabelBatch, b / "manifest.json")
    truth = read_model(YieldTruth, small_run / "truth.json")
    zp = _cvat_export(batch, _truth_boxes(batch, truth), tmp_path / "cvat.zip")
    assert main(["yield", "labels", "import", str(zp), "--batch", str(b)]) == 0
    assert len(read_model(ClusterLabels, b / "labels.json").images) == 4
    assert main(["yield", "labels", "eval", str(b)]) == 0
    assert json.loads((b / "label_eval.json").read_text())["n_images"] == 4
