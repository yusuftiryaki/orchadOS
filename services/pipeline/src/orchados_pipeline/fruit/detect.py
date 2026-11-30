"""Nut cluster detection in tree crops (docs/verim-tahmini.md §4).

A detector takes one crop and returns cluster centres, radii and scores. The
expected cluster size in pixels follows from the crop geometry (focal length
from the field of view, distance to the tree), so near and far crops are counted
with the same rule. Only detections within the tree's window (crown radius at
the tree's distance) count for the tree; neighbours at the crop edges do not.

``color`` (0.1.0) is the phase 1 baseline: Lab thresholds for hull colours,
morphology, connected components, and merged blobs split by area. Its thresholds
are tuned on synthetic crops; its accuracy on real images is unknown.
"""

from __future__ import annotations

import math
from pathlib import Path

import cv2
import numpy as np

from ..models import CropRecord, CropSet, Producer
from .models import CropDetections, Detection, DetectionSet, YieldParams

DETECTOR = "color"
DETECTOR_VERSION = "0.1.0"


def focal_px(crop: CropRecord, size: int) -> float:
    return (size / 2) / math.tan(math.radians(crop.fov_deg) / 2)


def expected_radius_px(
    crop: CropRecord, size: int, cluster_radius_m: float, crown_radius_m: float, front_frac: float
) -> float:
    """Pixel radius of a cluster on the crown's near side.

    Visible clusters hang on the outer crown, closer to the camera than the
    trunk: the distance used is the trunk distance less front_frac crown radii
    (at least half the trunk distance).
    """
    d = crop.distance_m
    d_front = max(d - front_frac * crown_radius_m, 0.5 * d, 1e-6)
    return focal_px(crop, size) * cluster_radius_m / d_front


def window_half_px(crop: CropRecord, size: int, crown_radius_m: float) -> float:
    return focal_px(crop, size) * crown_radius_m / max(crop.distance_m, 1e-6)


def hull_mask(img_bgr: np.ndarray, params: YieldParams) -> np.ndarray:
    lab = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2LAB).astype(np.float32)
    lum, a, b = lab[..., 0], lab[..., 1], lab[..., 2]
    red = a >= params.hull_a_min
    light = (lum >= params.hull_l_min) & (b >= params.hull_b_min) & (a >= params.hull_green_a_min)
    return (red | light).astype(np.uint8)


def detect_color(img_bgr: np.ndarray, r_px: float, params: YieldParams) -> list[Detection]:
    mask = hull_mask(img_bgr, params)
    k = max(1, int(round(r_px / 3)))
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * k + 1, 2 * k + 1))
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, kernel)
    if k > 1:
        small = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
        mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, small)
    n, labels, stats, centroids = cv2.connectedComponentsWithStats(mask, connectivity=8)
    disc = math.pi * r_px * r_px
    out: list[Detection] = []
    for i in range(1, n):
        area = float(stats[i, cv2.CC_STAT_AREA])
        if area < params.min_area_frac * disc:
            continue
        count = max(1, int(round(area / (params.fill_frac * disc))))
        if count > params.max_clusters_per_blob:
            continue  # soil, a wall, a truck: not a cluster
        cx, cy = centroids[i]
        out.append(
            Detection(
                x=round(float(cx), 2),
                y=round(float(cy), 2),
                r_px=round(math.sqrt(area / math.pi), 2),
                score=round(min(1.0, area / disc), 3),
                n=count,
            )
        )
    out.sort(key=lambda d: (d.y, d.x))
    return out


def read_image(path: Path) -> np.ndarray:
    img = cv2.imread(str(path), cv2.IMREAD_COLOR)
    if img is None:
        raise FileNotFoundError(f"crop image missing or unreadable: {path}")
    return img


def detect_crop(
    img: np.ndarray, crop: CropRecord, crown_radius_m: float, params: YieldParams
) -> CropDetections:
    """Detections of one crop; in_window marks those within the tree's window."""
    size = img.shape[1]
    r_px = expected_radius_px(
        crop, size, params.cluster_radius_m, crown_radius_m, params.front_frac
    )
    half = window_half_px(crop, size, crown_radius_m)
    cx = (size - 1) / 2
    dets = detect_color(img, r_px, params)
    for d in dets:
        d.in_window = abs(d.x - cx) <= half
    return CropDetections(
        tree_id=crop.tree_id or "",
        slot_code=crop.slot_code,
        direction=crop.direction,
        image=crop.image.path,
        image_size=size,
        expected_r_px=round(r_px, 3),
        window_half_px=round(half, 2),
        detections=dets,
        count=sum(d.n for d in dets if d.in_window),
    )


def detect_run(
    run_dir: Path,
    cset: CropSet,
    crown_radius_m: dict[str, float],
    params: YieldParams,
    producer: Producer,
) -> DetectionSet:
    rows = [
        detect_crop(
            read_image(Path(run_dir) / crop.image.path),
            crop,
            crown_radius_m.get(crop.tree_id or "", params.crown_width_m / 2),
            params,
        )
        for crop in sorted(cset.crops, key=lambda c: (c.slot_code, c.direction))
    ]
    return DetectionSet(
        producer=producer, detector=DETECTOR, detector_version=DETECTOR_VERSION, crops=rows
    )
