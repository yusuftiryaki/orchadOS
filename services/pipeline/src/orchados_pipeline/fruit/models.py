"""Models of the yield estimation stage (docs/verim-tahmini.md).

yield is a Python keyword, hence the package name ``fruit``; the CLI group and
the method are still called yield / yield_estimate.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Literal

from pydantic import Field

from ..hashing import hash_object
from ..lidar.models import LidarMeasurement
from ..models import Model, Producer

METHOD = "yield_estimate"
METHOD_VERSION = "0.1.0"
STAGE = "yield_estimate"

TreeStatus = Literal["ok", "one_side", "no_crops"]


class YieldParams(Model):
    """Parameters of detection and aggregation. Every report carries their hash."""

    # Radius of a nut cluster (a cluster is ~10-14 cm across), metres.
    cluster_radius_m: float = 0.06
    # Crown width assumed when crown.json has no diameter for the tree (crops default).
    crown_width_m: float = 5.0
    # Visible clusters sit this many crown radii in front of the trunk (cluster size).
    front_frac: float = 0.5
    # Trees below this crown volume use it in the model (log of a tiny crown).
    volume_floor_m3: float = 0.5
    # Confidence of a tree seen from one side only.
    one_side_confidence: float = 0.5

    # --- colour detector (tuned on synthetic crops; unknown on real images) ---
    # A pixel is hull-coloured when red-ish: a* >= a_min (OpenCV Lab, 128 = neutral) ...
    hull_a_min: float = 135.0
    # ... or light yellow-green: L* >= l_min and b* >= b_min, with a* >= green_a_min
    # (foliage is darker and more green, i.e. lower a*).
    hull_l_min: float = 125.0
    hull_b_min: float = 150.0
    hull_green_a_min: float = 104.0
    # Blobs smaller than this share of a cluster's expected area are dropped.
    min_area_frac: float = 0.1
    # Area of one cluster in a merged blob, as a share of its expected disc area.
    fill_frac: float = 0.9
    # Blobs worth more clusters than this are background (soil, a wall), not fruit.
    max_clusters_per_blob: int = 12

    def params_hash(self) -> str:
        return hash_object(self.model_dump(mode="json"))

    @classmethod
    def load(cls, path: Path | None) -> YieldParams:
        if path is None:
            return cls()
        return cls.model_validate(json.loads(Path(path).read_text(encoding="utf-8")))


class Quantiles(Model):
    p10: float
    p50: float
    p90: float


class CountCoefficients(Model):
    """ln(N + 1) = b0 + b1 ln(V4 + 1) + b2 ln(max(H, floor)); sigma: residual sd."""

    b0: float
    b1: float
    b2: float = 0.0
    sigma: float


class CalibrationInfo(Model):
    status: Literal["synthetic", "field"]
    n_trees: int
    inputs_sha256: str


class YieldModel(Model):
    schema_: Literal["orchados.yield_model/1"] = Field("orchados.yield_model/1", alias="schema")
    with_volume: CountCoefficients
    without_volume: CountCoefficients
    # Mean fresh mass of one cluster (kg) and the relative error of that mean.
    cluster_mass_kg: float = 0.05
    cluster_mass_rel_sigma: float = 0.17
    # Relative error shared by every tree of a parcel (calibration error of the counts).
    count_systematic_rel: float = 0.25
    # Dry in-shell kg per fresh kg; unknown until weighed (spec §6).
    dry_fraction: float | None = None
    calibration: CalibrationInfo

    model_config = {"extra": "forbid", "populate_by_name": True}

    @property
    def model_id(self) -> str:
        return hash_object(self.model_dump(mode="json", by_alias=True))[:16]


class Detection(Model):
    x: float
    y: float
    r_px: float
    score: float
    n: int = 1  # clusters this blob counts for (touching clusters merge into one blob)
    in_window: bool = False


class CropDetections(Model):
    tree_id: str
    slot_code: str
    direction: Literal["N", "E", "S", "W"]
    image: str
    image_size: int  # width of the square crop, px; the window is centred on it
    expected_r_px: float
    window_half_px: float
    detections: list[Detection]
    count: int  # sum of n over in-window detections


class DetectionSet(Model):
    schema_: Literal["orchados.yield_detections/1"] = Field(
        "orchados.yield_detections/1", alias="schema"
    )
    producer: Producer
    detector: str
    detector_version: str
    crops: list[CropDetections]

    model_config = {"extra": "forbid", "populate_by_name": True}


class TreeYield(Model):
    tree_id: str
    slot_code: str
    status: TreeStatus
    sides: list[str]
    visible_count: int
    visible_count_4: float
    crown_volume_m3: float | None = None
    clusters: Quantiles | None = None
    yield_kg_fresh: Quantiles | None = None
    confidence: float | None = None


class ParcelYield(Model):
    trees_total: int
    trees_estimated: int
    trees_without_crops: int
    clusters: Quantiles
    yield_kg_fresh: Quantiles
    systematic_rel: float


class YieldReport(Model):
    schema_: Literal["orchados.yield_estimate/1"] = Field(
        "orchados.yield_estimate/1", alias="schema"
    )
    producer: Producer
    method: str = METHOD
    method_version: str = METHOD_VERSION
    detector: str
    detector_version: str
    model_id: str
    calibration: CalibrationInfo
    uncalibrated: bool
    session_id: str | None = None
    parcel_id: str | None = None
    trees: list[TreeYield]
    parcel: ParcelYield
    measurements: list[LidarMeasurement] = Field(default_factory=list)

    model_config = {"extra": "forbid", "populate_by_name": True}


# --- synthetic truth ------------------------------------------------------------------


class TruthCluster(Model):
    cluster_id: int
    x: float
    y: float
    r_px: float
    visible_frac: float


class TruthCrop(Model):
    tree_id: str
    direction: Literal["N", "E", "S", "W"]
    image: str
    # Clusters of the crop's tree with at least VISIBLE_FRAC of their area in front.
    visible: list[TruthCluster]


class TruthTree(Model):
    tree_id: str
    slot_code: str
    n_clusters: int
    crown_volume_m3: float
    crown_diameter_m: float


class YieldTruth(Model):
    schema_: Literal["orchados.yield_truth/1"] = Field("orchados.yield_truth/1", alias="schema")
    seed: int
    stage: str
    trees: list[TruthTree]
    crops: list[TruthCrop]

    model_config = {"extra": "forbid", "populate_by_name": True}
