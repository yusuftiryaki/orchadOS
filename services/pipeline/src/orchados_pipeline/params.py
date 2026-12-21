"""Pipeline parameters. Every output carries the hash of these parameters."""

from __future__ import annotations

import json
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field

from .hashing import hash_object


class _Section(BaseModel):
    model_config = ConfigDict(extra="forbid")


class PositionParams(_Section):
    # Elevation mask and frequencies handed to rnx2rtkp.
    elevation_mask_deg: float = 15.0
    frequencies: str = "l1+l2"
    navsys: list[str] = Field(default_factory=lambda: ["gps", "glo", "gal", "bds"])
    ar_mode: str = "fix-and-hold"
    rinex_version: str = "3.04"
    # When PPK fails (no solutions), fall back to NAV-PVT instead of aborting.
    ppk_fallback: bool = True


class SyncParams(_Section):
    qr_search_s: float = 20.0
    qr_frame_stride: int = 1
    # The search windows are first read every qr_coarse_stride frames; only the
    # frames around a reading are then read every qr_frame_stride frames. A QR
    # is shown for seconds, so the coarse pass cannot miss it, and a window
    # without a QR (e.g. no end QR) costs a fifth of a full scan.
    qr_coarse_stride: int = 5
    # The phone refreshes the QR every qr_refresh_ms; the shown value is the
    # start of that interval, so half of it is added as the expected time.
    qr_refresh_ms: float = 100.0
    qr_display_latency_ms: float = 0.0
    min_pairs: int = 3
    outlier_mad_k: float = 5.0
    # qr_sync logger events: |event GPS time - QR value| above this is reported
    # (BLE latency is typically < 50 ms; a phone showing UTC is off by ~18 s).
    qr_event_max_diff_ms: float = 250.0
    # ... and a QR value no video reading comes within this distance of.
    qr_event_video_max_gap_s: float = 10.0
    # Escape hatch when no QR is readable: camera_s -> gps_ns = offset + camera_s * 1e9.
    manual_offset_ns: int | None = None
    # Kit-driven camera: clock pairs (video/camera_clock.csv) replace the QR codes.
    # Only the pairs in the lowest `camera_rtt_quantile` of round-trip time are fitted.
    camera_rtt_quantile: float = 0.3
    # When True the QR codes are read too and compared with the camera clock; a
    # difference above camera_qr_max_diff_ms (at mid-scan) is a warning. Off by
    # default: reading QR codes from 8K video is slow.
    camera_qr_compare: bool = False
    camera_qr_max_diff_ms: float = 50.0


class FrameParams(_Section):
    candidate_fps: float = 5.0
    slice_m: float = 3.5
    # Candidates sharper than this fraction of the median are eligible.
    min_relative_sharpness: float = 0.35
    # Sharpness is measured on a central horizontal band (sky and the pole are masked).
    band_top: float = 0.30
    band_bottom: float = 0.75
    sharpness_width: int = 1920
    heading_window_s: float = 1.0
    min_heading_baseline_m: float = 0.3
    max_trajectory_gap_s: float = 2.0
    # Azimuth of the equirectangular centre column relative to the direction of travel.
    camera_yaw_offset_deg: float = 0.0


class PanoramaParams(_Section):
    full_size: tuple[int, int] = (3840, 1920)
    preview_size: tuple[int, int] = (1920, 960)
    full_quality: int = 85
    preview_quality: int = 80


class Insta360Params(_Section):
    # Stitching of .insv recordings with the vendor Media SDK (insta360.py).
    # template | optflow | dynamicstitch | aistitch (MediaSDKTest -stitch_type).
    stitch_type: str = "optflow"
    output_size: tuple[int, int] = (3840, 1920)
    cuda: bool = True
    # Empty: the SDK's own models directory next to MediaSDKTest.
    model_root_dir: str = ""
    timeout_s: float = 7200.0
    # FlowState on, direction lock off (MediaSDKTest -enable_flowstate): the horizon
    # is levelled and the view follows the camera's yaw, smoothed, as heading_deg (the
    # direction of travel over +-heading_window_s) does. Off, the cart's roll and yaw
    # wobble stay in the image; on with direction lock, the view stays on one compass
    # direction and heading_deg no longer applies. docs/bulut-isleme.md, Studio export.
    flowstate: bool = True
    direction_lock: bool = False


class CropParams(_Section):
    size: int = 1024
    jpeg_quality: int = 90
    max_distance_m: float = 12.0
    min_distance_m: float = 1.0
    ideal_distance_m: float = 4.0
    distance_sigma_m: float = 3.0
    target_height_m: float = 1.5
    crown_width_m: float = 5.0
    min_fov_deg: float = 50.0
    max_fov_deg: float = 110.0


class CoverageParams(_Section):
    """Coverage quality gate (docs/metodoloji.md, section 10)."""

    # A view is sufficient when its crop score (crops.view_score: closeness to the
    # ideal distance x panorama quality) is at least this; 0.2 is about 0.2-7.8 m
    # at quality 1.
    min_view_score: float = 0.2
    # A tree is covered when its sufficient views come from at least this many
    # sides (N, E, S, W) ...
    min_directions: int = 2
    # ... and two of them look at it from directions this far apart (tree ->
    # camera bearings), i.e. from opposite faces. Oblique views from one straight
    # aisle span at most 2 acos(lateral offset / 7.8 m): 118 degrees for a 4 m
    # offset (8 m rows), so they never count as two sides.
    min_view_spread_deg: float = 150.0
    # Share of the active trees that must be covered for the parcel to pass; an
    # inventory needs more, since a tree it misses stays missing in every later
    # visit (methodology v0.1).
    parcel_threshold: float = 0.95
    inventory_threshold: float = 0.98
    # Blind spots: 10 x 10 m cells (docs/arayuzler.md, "Yakın plan listesi") with
    # at least this many uncovered trees, making at least this share of the cell.
    # Where trees stand wider apart than `wide_spacing_m` (median distance to the
    # nearest tree) a 10 m cell holds one or two trees, so the cells are
    # `wide_cell_m` instead.
    cell_m: float = 10.0
    wide_spacing_m: float = 8.0
    wide_cell_m: float = 20.0
    blind_spot_min_trees: int = 2
    blind_spot_min_share: float = 0.5


class PresenceParams(_Section):
    """Tree present / missing signal on the crops (presence.py, method crop_greenness)."""

    # Months (UTC) with leaves; outside them greenness says nothing: unsure.
    leafy_months: list[int] = Field(default_factory=lambda: [4, 5, 6, 7, 8, 9, 10])
    # Vegetation pixel: excess green of the chromaticity (2g - r - b) above this,
    # brightest channel at least min_brightness.
    exg_min: float = 0.10
    min_brightness: int = 40
    # Boxes at the tree (heights above the ground, half width), metres.
    upper_box_m: tuple[float, float] = (2.5, 4.0)
    whole_box_m: tuple[float, float] = (0.5, 4.0)
    box_half_width_m: float = 1.5
    # A view: present when the upper box is this green; absent when the whole box
    # is at most this green; usable from this crop score and box brightness.
    present_min_share: float = 0.25
    absent_max_share: float = 0.03
    min_view_score: float = 0.2
    min_mean_brightness: float = 35.0
    max_mean_brightness: float = 245.0
    # "no" needs absent views from this many different sides (and none present).
    min_absent_views: int = 2
    # Empty slots: a sapling box; "yes" (possible new planting) when green in this
    # many views.
    sapling_box_m: tuple[float, float] = (0.2, 2.0)
    sapling_half_width_m: float = 1.0
    planted_min_share: float = 0.10
    min_planted_views: int = 2


class BoundaryParams(_Section):
    # Corners not positioned from a fixed PPK solution (phone or logger position)
    # get at least this uncertainty and are flagged in the report.
    fallback_min_uncertainty_m: float = 5.0
    # Trajectory gaps longer than this are not interpolated over.
    trajectory_max_gap_s: float = 2.0
    # A logger corner row matches a phone corner event with the same number
    # within this time; the logger's NAV-PVT epoch must be this close to it.
    logger_match_max_dt_s: float = 10.0
    logger_nav_pvt_max_dt_s: float = 1.0


class PipelineParams(_Section):
    position: PositionParams = Field(default_factory=PositionParams)
    sync: SyncParams = Field(default_factory=SyncParams)
    frames: FrameParams = Field(default_factory=FrameParams)
    panoramas: PanoramaParams = Field(default_factory=PanoramaParams)
    insta360: Insta360Params = Field(default_factory=Insta360Params)
    crops: CropParams = Field(default_factory=CropParams)
    coverage: CoverageParams = Field(default_factory=CoverageParams)
    presence: PresenceParams = Field(default_factory=PresenceParams)
    boundary: BoundaryParams = Field(default_factory=BoundaryParams)

    def params_hash(self) -> str:
        return hash_object(self.model_dump(mode="json"))

    @classmethod
    def load(cls, path: Path | None) -> PipelineParams:
        if path is None:
            return cls()
        return cls.model_validate(json.loads(Path(path).read_text(encoding="utf-8")))
