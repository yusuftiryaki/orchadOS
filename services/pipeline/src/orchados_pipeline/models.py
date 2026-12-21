"""Data models passed between stages. Each stage writes one of these as JSON."""

from __future__ import annotations

import json
from enum import StrEnum
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid")


def write_model(model: BaseModel, path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(model.model_dump_json(indent=2, by_alias=True) + "\n", encoding="utf-8")
    return path


def read_model[T: BaseModel](cls: type[T], path: Path) -> T:
    return cls.model_validate(json.loads(Path(path).read_text(encoding="utf-8")))


class Producer(Model):
    """Who made an output: pipeline name, version and parameter hash."""

    pipeline: str
    version: str
    params_hash: str
    stage: str


# --- session / ingest ------------------------------------------------------------


class SessionInfo(BaseModel):
    """Root session.json, written by the field app and completed by operations.

    See docs/arayuzler.md. Unknown keys are kept.
    """

    model_config = ConfigDict(extra="allow")

    session_id: str
    parcel_id: str
    org_id: str | None = None
    kind: str | None = None
    methodology_version: str | None = None
    rig_id: str | None = None
    calibration_id: str | None = None
    # Measured lens height above the ground; adjustable, recorded per visit. The kit's
    # default is 1.6 m (docs/tarama-kiti.md, owner 2026-11-20).
    camera_height_m: float = 1.6
    # How the scan was carried: walk (hand cart; backpack pole before 2026-11-20), atv,
    # robot; motorcycle is no longer offered but older sessions may still carry it.
    scan_platform: Literal["walk", "atv", "robot", "motorcycle"] | None = None
    # Rig calibration: azimuth of the panorama centre relative to travel direction.
    camera_yaw_offset_deg: float | None = None
    # Staff are referenced by user id only; names and phone numbers never go here.
    lead_user_id: str | None = None
    crew_user_ids: list[str] = Field(default_factory=list)
    app_version: str | None = None


class LoggerTimestamp(BaseModel):
    model_config = ConfigDict(extra="allow")

    esp_micros: int
    gps_time_ns: int | None = None
    utc: str | None = None


class LoggerSession(BaseModel):
    """gnss/session.json, written by the ESP32 GNSS logger (İP2) or the kit recorder.

    Unknown keys are kept. The kit recorder (Raspberry Pi) adds `recorder`
    ("kit-recorder"; absent means ESP32), `precheck_overrides` and
    `clock_state_at_start`, writes `receiver.port` "USB" with null bauds, and
    `stop_reason` "power_loss" with `stop` null (docs/arayuzler.md).
    """

    model_config = ConfigDict(extra="allow")

    format_version: int
    session_id: str
    parcel_id: str
    firmware_version: str
    receiver: dict
    gps_utc_leap_seconds: int
    start: LoggerTimestamp
    stop: LoggerTimestamp | None = None
    stop_reason: str | None = None
    gnss_bytes: int | None = None
    dropped_bytes: int | None = None


class FileRole(StrEnum):
    session_meta = "session_meta"
    logger_session = "logger_session"
    gnss_raw = "gnss_raw"
    gnss_events = "gnss_events"
    video = "video"
    base_obs = "base_obs"
    base_nav = "base_nav"
    extra = "extra"


class VideoInfo(Model):
    width: int
    height: int
    fps: float
    frame_count: int
    duration_s: float


class ManifestFile(Model):
    path: str
    role: FileRole
    size: int
    sha256: str
    video: VideoInfo | None = None


class Manifest(Model):
    schema_: Literal["orchados.manifest/1"] = Field("orchados.manifest/1", alias="schema")
    producer: Producer
    session: SessionInfo
    logger: LoggerSession | None = None
    files: list[ManifestFile]
    event_counts: dict[str, int]
    ubx_frame_counts: dict[str, int]
    warnings: list[str] = Field(default_factory=list)

    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    def by_role(self, role: FileRole) -> list[ManifestFile]:
        return [f for f in self.files if f.role == role]


# --- position --------------------------------------------------------------------


class SolutionQuality(StrEnum):
    fix = "fix"
    float = "float"
    dgps = "dgps"
    sbas = "sbas"
    ppp = "ppp"
    single = "single"


class PpkStatus(StrEnum):
    ppk = "ppk"
    no_ppk = "no_ppk"  # no base data, NAV-PVT used
    ppk_failed = "ppk_failed"  # base data present but RTKLIB gave no solution


class TrajectoryPoint(Model):
    gps_time_ns: int
    lat: float
    lon: float
    height_m: float  # ellipsoidal (WGS84)
    quality: SolutionQuality
    sd_n_m: float
    sd_e_m: float
    sd_u_m: float
    num_sv: int | None = None


class Trajectory(Model):
    producer: Producer
    source: Literal["rtklib_pos", "nav_pvt"]
    ppk_status: PpkStatus
    crs: str = "EPSG:4979"
    points: list[TrajectoryPoint]
    notes: list[str] = Field(default_factory=list)


# --- sync ------------------------------------------------------------------------


class QrObservation(Model):
    video: str
    frame_index: int
    camera_s: float
    gps_time_ms: int
    session_tag: str | None
    gps_time_ns_est: int
    cluster: Literal["start", "end"]
    inlier: bool = True


class QrSyncCheck(Model):
    """A qr_sync logger event compared with the QR value it carries and the video."""

    line: int  # line in events.csv
    payload: str
    qr_gps_time_ms: int | None  # decoded from the payload; None if not a time value
    event_gps_time_ns: int | None
    gps_time_derived: bool = False
    # event GPS time - QR value (ms): BLE latency plus the part of the refresh interval elapsed.
    event_minus_qr_ms: float | None = None
    # Nearest QR value read from the video minus the payload's value (ms).
    nearest_video_qr_ms: float | None = None
    warning: str | None = None


class ClockModel(Model):
    """gps_ns = offset_ns + camera_s * 1e9 * (1 + drift_ppm * 1e-6)."""

    producer: Producer
    method: Literal["qr_linear", "qr_offset_only", "manual", "camera_clock"]
    offset_ns: int
    drift_ppm: float
    residual_rms_ms: float | None
    n_start: int
    n_end: int
    # Usable scan window in camera time: after the start QR, before the end QR.
    scan_start_camera_s: float
    scan_end_camera_s: float
    observations: list[QrObservation] = Field(default_factory=list)
    qr_sync_events: int = 0
    qr_sync_checks: list[QrSyncCheck] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    # camera_clock only: start of every video part on the camera axis (rel path -> s)
    # and the number of clock pairs the fit used.
    part_starts_camera_s: dict[str, float] | None = None
    camera_pairs: int = 0

    def camera_to_gps_ns(self, camera_s: float) -> int:
        return self.offset_ns + round(camera_s * 1e9 * (1.0 + self.drift_ppm * 1e-6))


# --- frames ----------------------------------------------------------------------


class FrameCandidate(Model):
    video: str
    frame_index: int
    camera_s: float
    gps_time_ns: int
    lat: float
    lon: float
    height_m: float
    heading_deg: float
    along_track_m: float
    position_quality: SolutionQuality
    sd_h_m: float
    sharpness: float
    eligible: bool = True
    slice_index: int
    selected: bool = False


class FrameSelection(Model):
    producer: Producer
    slice_m: float
    median_sharpness: float
    candidates: list[FrameCandidate]
    empty_slices: list[int] = Field(default_factory=list)

    def selected(self) -> list[FrameCandidate]:
        return [c for c in self.candidates if c.selected]


# --- panoramas / crops -------------------------------------------------------------


class FileRef(Model):
    path: str  # relative to the run directory
    sha256: str
    size: int
    media_type: str
    width: int | None = None
    height: int | None = None


class Pose(Model):
    lat: float
    lon: float
    height_m: float
    heading_deg: float
    crs: str = "EPSG:4979"
    sd_h_m: float
    quality: SolutionQuality


class PanoramaRecord(Model):
    schema_: Literal["orchados.panorama/1"] = Field("orchados.panorama/1", alias="schema")
    panorama_id: str
    session_id: str
    gps_time_ns: int
    utc: str
    pose: Pose
    quality_score: float
    sharpness: float
    source_video: str
    source_video_sha256: str
    frame_index: int
    camera_s: float
    image: FileRef
    preview: FileRef
    producer: Producer

    model_config = ConfigDict(extra="forbid", populate_by_name=True)


class PanoramaSet(Model):
    producer: Producer
    panoramas: list[PanoramaRecord]
    sidecars: list[FileRef]


class Tree(BaseModel):
    model_config = ConfigDict(extra="allow")

    tree_id: str
    slot_code: str
    lat: float
    lon: float
    # From the database (public.slot); absent in hand-written trees files.
    position_uncertainty_m: float | None = None
    local_x_m: float | None = None
    local_y_m: float | None = None


class EmptySlot(BaseModel):
    """A slot with a position and no active tree (presence: possible new planting)."""

    model_config = ConfigDict(extra="allow")

    slot_code: str
    lat: float
    lon: float
    slot_id: str | None = None  # public.slot.id when read from the database


class TreeList(Model):
    """Tree positions a crops run used (<run>/trees.json).

    source = database: the parcel's active trees with a slot position, read
    with the ops user's token (trees_db.py); tree_id is public.tree.id.
    source = file: a trees.json given by hand or written by `synth`.
    """

    schema_: Literal["orchados.trees/1"] = Field("orchados.trees/1", alias="schema")
    source: Literal["file", "database"] = "file"
    session_id: str | None = None
    parcel_id: str | None = None
    session_kind: str | None = None  # public.session.kind
    trees: list[Tree]
    # Active trees whose slot has no position yet (before the inventory is done).
    unlocated_slots: list[str] = Field(default_factory=list)
    # Located slots without an active tree; they get crops for the presence check.
    empty_slots: list[EmptySlot] = Field(default_factory=list)
    # Bounding box of the parcel's newest boundary: west, south, east, north
    # (degrees). Origin of the 10 x 10 m cells; without it, the trees' box.
    boundary_bbox: tuple[float, float, float, float] | None = None

    model_config = ConfigDict(extra="forbid", populate_by_name=True)


class CropRecord(Model):
    schema_: Literal["orchados.tree_crop/1"] = Field("orchados.tree_crop/1", alias="schema")
    # A tree's crop; or (subject slot) a view of an empty slot, without a tree.
    subject: Literal["tree", "slot"] = "tree"
    tree_id: str | None = None
    slot_id: str | None = None
    slot_code: str
    direction: Literal["N", "E", "S", "W"]  # side of the tree the camera was on
    panorama_id: str
    panorama_sha256: str
    gps_time_ns: int
    distance_m: float
    azimuth_deg: float  # camera -> tree, from north, clockwise
    yaw_in_panorama_deg: float
    pitch_deg: float
    fov_deg: float
    score: float
    image: FileRef
    producer: Producer

    model_config = ConfigDict(extra="forbid", populate_by_name=True)


# Why a crops run has (or has no) crops; not an error either way.
CropStatus = Literal["ok", "no_tree_positions", "inventory_session"]


class CropSet(Model):
    producer: Producer
    crops: list[CropRecord]
    sidecars: list[FileRef]
    trees_without_crops: list[str] = Field(default_factory=list)
    status: CropStatus = "ok"
    trees_source: Literal["file", "database"] = "file"
    unlocated_slots: list[str] = Field(default_factory=list)
    # Views of the located empty slots (presence: possible new planting).
    slot_crops: list[CropRecord] = Field(default_factory=list)
    slot_sidecars: list[FileRef] = Field(default_factory=list)


# --- coverage ----------------------------------------------------------------------


class DirectionCoverage(Model):
    direction: Literal["N", "E", "S", "W"]
    # The view a crop is cut from: best score from this side in the crop range.
    crop_score: float
    crop_distance_m: float
    # crop_score >= CoverageParams.min_view_score
    sufficient: bool


class TreeCoverage(Model):
    tree_id: str
    slot_code: str
    lat: float
    lon: float
    # Sides with a crop, and the sides seen well enough to count (CoverageParams).
    directions: list[DirectionCoverage]
    crop_directions: list[str]
    sufficient_directions: list[str]
    best_crop_score: float | None
    # Largest angle between two sufficient views (tree -> camera bearings).
    view_spread_deg: float | None
    nearest_panorama_m: float | None
    covered: bool
    cell: tuple[int, int]


class CoverageCell(Model):
    """A 10 x 10 m cell with at least one uncovered tree."""

    cell: tuple[int, int]
    trees: int
    uncovered: int
    uncovered_slot_codes: list[str]
    blind_spot: bool
    # Corners of the cell (degrees).
    south: float
    west: float
    north: float
    east: float


class CoverageSummary(Model):
    active_trees: int
    covered_trees: int
    ratio: float
    threshold: float
    passed: bool
    missing_trees: int
    blind_spots: int
    # Below the threshold, or a blind spot: an extra visit is requested on upload.
    rescan_needed: bool


CoverageStatus = Literal["ok", "no_tree_positions"]


class CoverageFrame(Model):
    """Origin of the cells: south-west corner of the boundary's (else the trees') box."""

    source: Literal["boundary", "trees"]
    west: float
    south: float
    cell_m: float


class CoverageReport(Model):
    schema_: Literal["orchados.coverage/1"] = Field("orchados.coverage/1", alias="schema")
    producer: Producer
    session_id: str
    parcel_id: str
    session_kind: str | None = None
    status: CoverageStatus
    trees_source: Literal["file", "database"]
    rule: dict
    summary: CoverageSummary | None = None
    frame: CoverageFrame | None = None
    trees: list[TreeCoverage] = Field(default_factory=list)
    cells: list[CoverageCell] = Field(default_factory=list)
    unlocated_slots: list[str] = Field(default_factory=list)

    model_config = ConfigDict(extra="forbid", populate_by_name=True)


# --- presence ------------------------------------------------------------------------


class ViewSignal(Model):
    """The presence signal of one crop (presence.py)."""

    direction: Literal["N", "E", "S", "W"]
    crop_sha256: str
    score: float
    # Vegetation share of the boxes; None when a box falls outside the crop.
    upper_share: float | None = None
    whole_share: float | None = None
    sapling_share: float | None = None
    brightness: float | None = None
    state: Literal["present", "absent", "ambiguous", "unusable"]


class PresenceResult(Model):
    subject: Literal["tree", "slot"]
    tree_id: str | None = None
    slot_id: str | None = None
    slot_code: str
    # tree_visible: yes / no / unsure. For an empty slot, yes = possible new planting.
    value: Literal["yes", "no", "unsure"]
    reason: str
    views: list[ViewSignal]


class PresenceReport(Model):
    schema_: Literal["orchados.presence/1"] = Field("orchados.presence/1", alias="schema")
    producer: Producer
    method: str
    method_version: str
    session_id: str
    parcel_id: str
    month: int | None  # UTC month of the visit
    leafy: bool
    status: Literal["ok", "no_crops"]
    trees: list[PresenceResult] = Field(default_factory=list)
    slots: list[PresenceResult] = Field(default_factory=list)

    model_config = ConfigDict(extra="forbid", populate_by_name=True)
