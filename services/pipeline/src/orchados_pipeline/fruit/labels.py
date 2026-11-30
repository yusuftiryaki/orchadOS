"""Nut cluster labels made in CVAT (docs/verim-tahmini.md §4, "Etiketleme").

``yield labels export`` turns crops runs into a labelling batch for CVAT:
``images/`` (the crops, flat, unique names), ``annotations.zip`` (COCO 1.0, the
layout CVAT exports, optionally pre-labelled with the colour detector) and
``manifest.json`` (``orchados.label_batch/1``: which run, crop and tree each
image is). After labelling, CVAT's "Export annotations → COCO 1.0" zip goes to
``yield labels import``, which writes ``orchados.cluster_labels/1`` keyed by the
images' SHA-256 (media are content addressed). ``yield labels eval`` runs the
detector on the labelled crops and compares.

Labellers box every visible nut cluster in the whole image, the crop's tree and
its neighbours alike; the window is the estimator's business, not the label's.
Field images never enter the repository: batches live outside it.
"""

from __future__ import annotations

import io
import json
import zipfile
from pathlib import Path
from typing import Literal

import numpy as np
from pydantic import Field

from ..hashing import hash_object, sha256_bytes
from ..lidar.models import LidarReport
from ..models import CropRecord, CropSet, Model, read_model, write_model
from .detect import DETECTOR, DETECTOR_VERSION, detect_crop, read_image
from .evaluate import match_points
from .models import YieldParams

LABEL = "nut_cluster"
COCO_IN_ZIP = "annotations/instances_default.json"


class BatchImage(Model):
    file_name: str
    image_sha256: str
    width: int
    height: int
    run: str  # crops run folder the image came from, as given on export
    crop: CropRecord
    crown_radius_m: float | None = None


class LabelBatch(Model):
    schema_: Literal["orchados.label_batch/1"] = Field("orchados.label_batch/1", alias="schema")
    batch_id: str
    label: str = LABEL
    prelabel: str | None = None  # detector@version of the pre-labels, if any
    images: list[BatchImage]

    model_config = {"extra": "forbid", "populate_by_name": True}


class LabelledImage(Model):
    image_sha256: str
    file_name: str
    tree_id: str | None
    slot_code: str
    direction: str
    width: int
    height: int
    boxes: list[tuple[float, float, float, float]]  # x, y, w, h (top left, px)


class ClusterLabels(Model):
    schema_: Literal["orchados.cluster_labels/1"] = Field(
        "orchados.cluster_labels/1", alias="schema"
    )
    batch_id: str
    label: str = LABEL
    images: list[LabelledImage]

    model_config = {"extra": "forbid", "populate_by_name": True}


class LabelEval(Model):
    schema_: Literal["orchados.label_eval/1"] = Field("orchados.label_eval/1", alias="schema")
    batch_id: str
    detector: str
    detector_version: str
    n_images: int
    n_labels: int
    n_detections: int
    precision: float | None
    recall: float | None
    # Per image: (detections - labels) / labels; how far counts are off, not where.
    count_bias_rel: float | None

    model_config = {"extra": "forbid", "populate_by_name": True}


# --- export --------------------------------------------------------------------------


def _crown_radii(run: Path) -> dict[str, float]:
    path = run / "crown.json"
    if not path.is_file():
        return {}
    rep = read_model(LidarReport, path)
    return {
        r.tree_id: float(r.value_numeric) / 2
        for r in rep.measurements
        if r.metric == "crown_diameter" and r.value_numeric is not None
    }


def _sample(crops: list[tuple[Path, CropRecord]], limit: int | None, seed: int):
    if limit is None or limit >= len(crops):
        return crops
    # Spread over trees: shuffle trees, then take one side per tree in turn.
    g = np.random.default_rng(seed)
    by_tree: dict[str, list[tuple[Path, CropRecord]]] = {}
    for item in crops:
        by_tree.setdefault(f"{item[0]}|{item[1].tree_id or item[1].slot_code}", []).append(item)
    keys = sorted(by_tree)
    g.shuffle(keys)
    for k in keys:
        g.shuffle(by_tree[k])
    out: list[tuple[Path, CropRecord]] = []
    while len(out) < limit:
        for k in keys:
            if by_tree[k] and len(out) < limit:
                out.append(by_tree[k].pop())
    return sorted(out, key=lambda it: (str(it[0]), it[1].slot_code, it[1].direction))


def coco(images: list[BatchImage], boxes: dict[str, list[tuple[float, float, float, float]]]):
    """COCO 1.0 in CVAT's shape; boxes keyed by file name."""
    anns = []
    for i, im in enumerate(images, start=1):
        for x, y, w, h in boxes.get(im.file_name, []):
            anns.append(
                {
                    "id": len(anns) + 1,
                    "image_id": i,
                    "category_id": 1,
                    "segmentation": [],
                    "area": round(w * h, 2),
                    "bbox": [round(x, 2), round(y, 2), round(w, 2), round(h, 2)],
                    "iscrowd": 0,
                    "attributes": {"occluded": False},
                }
            )
    return {
        "licenses": [{"name": "", "id": 0, "url": ""}],
        "info": {
            "contributor": "",
            "date_created": "",
            "description": "",
            "url": "",
            "version": "",
            "year": "",
        },
        "categories": [{"id": 1, "name": LABEL, "supercategory": ""}],
        "images": [
            {
                "id": i,
                "width": im.width,
                "height": im.height,
                "file_name": im.file_name,
                "license": 0,
                "flickr_url": "",
                "coco_url": "",
                "date_captured": 0,
            }
            for i, im in enumerate(images, start=1)
        ],
        "annotations": anns,
    }


def export_batch(
    runs: list[Path],
    out: Path,
    *,
    limit: int | None = None,
    seed: int = 0,
    prelabel: bool = False,
    params: YieldParams | None = None,
) -> LabelBatch:
    params = params or YieldParams()
    out = Path(out)
    if out.exists() and any(out.iterdir()):
        raise FileExistsError(f"{out} is not empty")
    crops: list[tuple[Path, CropRecord]] = []
    radii: dict[str, dict[str, float]] = {}
    for run in runs:
        run = Path(run)
        crops_json = run if run.is_file() else run / "crops.json"
        run = crops_json.parent
        cset = read_model(CropSet, crops_json)
        crops.extend((run, c) for c in cset.crops)
        radii[str(run)] = _crown_radii(run)
    picked = _sample(crops, limit, seed)

    (out / "images").mkdir(parents=True, exist_ok=True)
    images: list[BatchImage] = []
    pre: dict[str, list[tuple[float, float, float, float]]] = {}
    seen: set[str] = set()
    for run, crop in picked:
        data = (run / crop.image.path).read_bytes()
        sha = sha256_bytes(data)
        if sha in seen:
            continue  # the same crop given twice
        seen.add(sha)
        name = f"{sha[:12]}_{crop.slot_code}_{crop.direction}{Path(crop.image.path).suffix}"
        (out / "images" / name).write_bytes(data)
        img = read_image(out / "images" / name)
        radius = radii[str(run)].get(crop.tree_id or "")
        images.append(
            BatchImage(
                file_name=name,
                image_sha256=sha,
                width=img.shape[1],
                height=img.shape[0],
                run=str(run),
                crop=crop,
                crown_radius_m=radius,
            )
        )
        if prelabel:
            det = detect_crop(img, crop, radius or params.crown_width_m / 2, params)
            pre[name] = [_box(d.x, d.y, d.r_px) for d in det.detections]

    batch = LabelBatch(
        batch_id=hash_object(sorted(i.image_sha256 for i in images))[:16],
        prelabel=f"{DETECTOR}@{DETECTOR_VERSION}" if prelabel else None,
        images=images,
    )
    write_model(batch, out / "manifest.json")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        info = zipfile.ZipInfo(COCO_IN_ZIP, date_time=(1980, 1, 1, 0, 0, 0))
        z.writestr(info, json.dumps(coco(images, pre), indent=1))
    (out / "annotations.zip").write_bytes(buf.getvalue())
    return batch


def _box(x: float, y: float, r: float) -> tuple[float, float, float, float]:
    return (x - r, y - r, 2 * r, 2 * r)


# --- import --------------------------------------------------------------------------


def read_coco(path: Path) -> dict:
    """A COCO json, or a CVAT export zip holding annotations/*.json."""
    path = Path(path)
    if path.suffix.lower() == ".zip":
        with zipfile.ZipFile(path) as z:
            names = [
                n for n in z.namelist() if n.startswith("annotations/") and n.endswith(".json")
            ]
            if len(names) != 1:
                raise ValueError(f"{path}: expected one annotations/*.json, found {names}")
            return json.loads(z.read(names[0]))
    return json.loads(path.read_text(encoding="utf-8"))


def import_labels(coco_path: Path, batch: LabelBatch) -> ClusterLabels:
    data = read_coco(coco_path)
    cats = {c["id"]: c["name"] for c in data.get("categories", [])}
    if batch.label not in cats.values():
        raise ValueError(
            f"no '{batch.label}' label in {coco_path}; labels: {sorted(cats.values())}"
        )
    by_name = {Path(i.file_name).name: i for i in batch.images}
    images: dict[int, tuple[BatchImage, dict]] = {}
    unknown = []
    for im in data.get("images", []):
        b = by_name.get(Path(im["file_name"]).name)
        if b is None:
            unknown.append(im["file_name"])
            continue
        if (im.get("width"), im.get("height")) != (b.width, b.height):
            raise ValueError(f"{im['file_name']}: size differs from the batch image")
        images[im["id"]] = (b, im)
    if unknown:
        raise ValueError("images not in this batch: " + ", ".join(sorted(unknown)))
    boxes: dict[int, list[tuple[float, float, float, float]]] = {k: [] for k in images}
    for a in data.get("annotations", []):
        if cats.get(a["category_id"]) != batch.label or a["image_id"] not in images:
            continue
        x, y, w, h = (float(v) for v in a["bbox"])
        boxes[a["image_id"]].append((round(x, 2), round(y, 2), round(w, 2), round(h, 2)))
    out = []
    for k, (b, _) in sorted(images.items(), key=lambda kv: kv[1][0].file_name):
        out.append(
            LabelledImage(
                image_sha256=b.image_sha256,
                file_name=b.file_name,
                tree_id=b.crop.tree_id,
                slot_code=b.crop.slot_code,
                direction=b.crop.direction,
                width=b.width,
                height=b.height,
                boxes=sorted(boxes[k]),
            )
        )
    return ClusterLabels(batch_id=batch.batch_id, label=batch.label, images=out)


# --- eval ----------------------------------------------------------------------------


def evaluate_labels(
    labels: ClusterLabels, batch: LabelBatch, batch_dir: Path, params: YieldParams | None = None
) -> LabelEval:
    """Colour detector against labelled boxes, over whole images."""
    params = params or YieldParams()
    if labels.batch_id != batch.batch_id:
        raise ValueError("labels and manifest are from different batches")
    by_sha = {i.image_sha256: i for i in batch.images}
    tp = n_det = n_gt = 0
    biases = []
    for li in labels.images:
        b = by_sha[li.image_sha256]
        img = read_image(Path(batch_dir) / "images" / b.file_name)
        det = detect_crop(img, b.crop, b.crown_radius_m or params.crown_width_m / 2, params)
        gts = [(x + w / 2, y + h / 2) for x, y, w, h in li.boxes]
        tp += match_points(det.detections, gts, det.expected_r_px)
        nd = sum(d.n for d in det.detections)
        n_det += nd
        n_gt += len(gts)
        if gts:
            biases.append((nd - len(gts)) / len(gts))
    return LabelEval(
        batch_id=batch.batch_id,
        detector=DETECTOR,
        detector_version=DETECTOR_VERSION,
        n_images=len(labels.images),
        n_labels=n_gt,
        n_detections=n_det,
        precision=round(tp / n_det, 4) if n_det else None,
        recall=round(tp / n_gt, 4) if n_gt else None,
        count_bias_rel=round(float(np.mean(biases)), 4) if biases else None,
    )
