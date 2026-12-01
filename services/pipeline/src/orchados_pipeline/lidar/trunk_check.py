"""Stage – lidar trunk-check: inventory trunk positions against trunks found in the cloud.

Research tool for the question in docs/3d-dunya.md §9.6 ("konum denetimi"): can the
registered cloud check, or one day replace, the office triangulation of the trunks?
Nothing here is written to the database; the report is for people.

1. Trunk candidates come from the cloud alone, with the registration's own search
   (registration.trunk_candidates, spec 2026-11-18 §5.11) in a lower band: the cloud
   is thinned the same way (points near the ground at 0.25 m, up to 2.5 m above it at
   5 cm), points ``trunk_band_m`` above the local ground are binned, thin vertical
   clusters are trunks, their centre is a fitted circle. The inventory is not used to
   find them. The ground is the lowest point of each ``ground_cell_m`` cell; where the
   LiDAR never saw the ground near a trunk it is the trunk's lowest point instead, and
   the band moves up by that much (check on the first real scans).
2. Each inventory tree is checked for being in the scan at all: at least
   ``scanned_min_points`` thinned points within ``scanned_radius_m`` horizontally.
   A tree outside the scanned area is ``not_scanned``, never ``missing``.
3. Matching is one to one, greedy by increasing distance, up to ``max_match_m``.
   Unmatched scanned trees are ``missing`` (no trunk found near them: a wrong
   inventory position, a dead or removed tree, a trunk hidden by grass); unmatched
   candidates are ``extra`` (a tree missing from the inventory, a post, a pole, a
   neighbour's tree).
4. Statistics over matched trees: horizontal distance (median, p95, max, share
   within ``target_m``, the triangulation target of 0.5 m), the systematic offset
   (median east and north offset, inventory minus cloud) and the distances left
   once that offset is removed. A large systematic part with a small remainder
   points at a shared cause (GNSS frame, lever arm, a heading bias of one pass);
   a large remainder points at the clicks or at individual panoramas.

Offsets are inventory minus cloud: a positive east offset means the inventory
position lies east of the trunk the cloud shows.
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Literal

import numpy as np
from pydantic import BaseModel, ConfigDict, Field

from .. import PIPELINE_NAME, __version__
from ..hashing import hash_object
from ..models import Model, Producer, write_model
from .cloud import load_session_cloud, load_tree_positions, nearest_trunk, tree_centers
from .models import RegistrationParams
from .registration import _Thinned, trunk_candidates

METHOD = "lidar_trunk_check"
METHOD_VERSION = "0.1.0"
STAGE = "lidar_trunk_check"
REPORT_FILE = "trunk_check.json"
GEOJSON_FILE = "trunk_check.geojson"

Status = Literal["matched", "missing", "not_scanned"]


class TrunkCheckParams(BaseModel):
    """Parameters of the trunk check; their canonical hash is Producer.params_hash."""

    model_config = ConfigDict(extra="forbid")

    # Trunk search (registration.trunk_candidates). The band is lower than the
    # registration's 0.5-1.5 m: pistachio scaffolds and leafy skirts start at 0.45-0.9 m,
    # and in that band a leafy synthetic plot gives no trunk at all; at 0.25-0.6 m the
    # trunk centre is found within a few centimetres in both seasons (LiDAR at 0.6 m sees
    # a trunk 3-4 m away from about 0.2-0.3 m up; docs/tarama-kiti.md).
    ground_cell_m: float = 1.0
    trunk_band_m: tuple[float, float] = (0.25, 0.6)
    trunk_cell_m: float = 0.3
    trunk_max_width_m: float = 0.9
    trunk_min_points: int = 15
    # Matching.
    max_match_m: float = 1.5
    # The triangulation target (docs/lidar-olcumleri.md §3: 95 % of trees under 0.5 m).
    target_m: float = 0.5
    # A tree is in the scan when this many thinned points lie this close to it.
    scanned_radius_m: float = 2.0
    scanned_min_points: int = 30
    # Unmatched candidates this close to an inventory tree are counted apart.
    extra_near_m: float = 5.0

    def params_hash(self) -> str:
        return hash_object(self.model_dump(mode="json"))

    def registration_params(self) -> RegistrationParams:
        return RegistrationParams().model_copy(
            update={
                "ground_cell_m": self.ground_cell_m,
                "trunk_band_m": self.trunk_band_m,
                "trunk_cell_m": self.trunk_cell_m,
                "trunk_max_width_m": self.trunk_max_width_m,
                "trunk_min_points": self.trunk_min_points,
            }
        )

    @classmethod
    def load(cls, path: Path | None) -> TrunkCheckParams:
        if path is None:
            return cls()
        return cls.model_validate(json.loads(Path(path).read_text(encoding="utf-8")))


class TrunkCheckTree(Model):
    """One inventory tree. Lengths in metres, east/north in the cloud frame."""

    tree_id: str
    slot_code: str | None = None
    status: Status
    inventory_en: tuple[float, float]
    scan_points: int
    # Matched trunk (status matched) or the nearest candidate (missing), if any.
    candidate_en: tuple[float, float] | None = None
    # Inventory minus candidate, and its length.
    offset_en: tuple[float, float] | None = None
    distance_m: float | None = None


class TrunkCheckExtra(Model):
    """A trunk candidate no inventory tree took."""

    candidate_en: tuple[float, float]
    lat: float
    lon: float
    nearest_tree_id: str | None = None
    nearest_slot_code: str | None = None
    nearest_distance_m: float | None = None


class TrunkCheckStats(Model):
    inventory_trees: int
    scanned_trees: int
    candidates: int
    matched: int
    missing: int
    not_scanned: int
    extra: int
    # Extra candidates within extra_near_m of an inventory tree.
    extra_near_inventory: int
    # matched / scanned trees; None without scanned trees.
    match_rate: float | None = None
    distance_median_m: float | None = None
    distance_p95_m: float | None = None
    distance_max_m: float | None = None
    # Share of matched trees with distance <= target_m.
    within_target: float | None = None
    # Median offset (inventory minus cloud): the systematic part.
    offset_median_en: tuple[float, float] | None = None
    # Distances once the median offset is removed.
    residual_median_m: float | None = None
    residual_p95_m: float | None = None
    residual_within_target: float | None = None


class TrunkCheckReport(Model):
    """<out>/trunk_check.json."""

    schema_: Literal["orchados.lidar_trunk_check/1"] = Field(
        "orchados.lidar_trunk_check/1", alias="schema"
    )
    producer: Producer
    method: str
    method_version: str
    session_id: str
    parcel_id: str
    run_id: str | None = None
    origin_lat: float
    origin_lon: float
    target_m: float
    max_match_m: float
    stats: TrunkCheckStats
    trees: list[TrunkCheckTree] = Field(default_factory=list)
    extras: list[TrunkCheckExtra] = Field(default_factory=list)

    model_config = ConfigDict(extra="forbid", populate_by_name=True)


def thin_for_trunks(points: np.ndarray, ground_cell_m: float, chunk: int = 2_000_000) -> np.ndarray:
    """The registration's thinned copy of the cloud (the input of trunk_candidates)."""
    thin = _Thinned(ground_cell_m)
    pts = np.asarray(points, dtype=np.float64).reshape(-1, 3)
    for i in range(0, len(pts), chunk):
        thin.add(pts[i : i + chunk])
    return thin.points()


def match(
    inventory: np.ndarray, candidates: np.ndarray, max_m: float
) -> list[tuple[int, int, float]]:
    """One-to-one (inventory index, candidate index, distance), greedy by distance."""
    inv = np.asarray(inventory, dtype=np.float64).reshape(-1, 2)
    cand = np.asarray(candidates, dtype=np.float64).reshape(-1, 2)
    if len(inv) == 0 or len(cand) == 0:
        return []
    d = np.linalg.norm(inv[:, None, :] - cand[None, :, :], axis=2)
    ii, cc = np.nonzero(d <= max_m)
    order = np.lexsort((cc, ii, d[ii, cc]))
    used_i: set[int] = set()
    used_c: set[int] = set()
    out = []
    for k in order:
        i, c = int(ii[k]), int(cc[k])
        if i in used_i or c in used_c:
            continue
        used_i.add(i)
        used_c.add(c)
        out.append((i, c, float(d[i, c])))
    return out


def _r(x: float | None, nd: int = 3) -> float | None:
    return None if x is None else round(float(x), nd)


def _en(v) -> tuple[float, float]:
    return (round(float(v[0]), 3), round(float(v[1]), 3))


def scan_counts(thinned: np.ndarray, centers: np.ndarray, radius_m: float) -> np.ndarray:
    """Thinned points per inventory tree within radius_m horizontally (nearest tree only)."""
    if len(centers) == 0 or len(thinned) == 0:
        return np.zeros(len(centers), dtype=np.int64)
    owner, dist = nearest_trunk(thinned[:, :2], centers)
    near = dist <= radius_m
    return np.bincount(owner[near], minlength=len(centers))


def check(
    points: np.ndarray,
    frame,
    trees,
    p: TrunkCheckParams,
    *,
    session_id: str,
    parcel_id: str,
    run_id: str | None = None,
) -> TrunkCheckReport:
    thinned = thin_for_trunks(points, p.ground_cell_m)
    cands = trunk_candidates(thinned, p.registration_params())
    centers = tree_centers(frame, trees) if trees else np.zeros((0, 2))
    counts = scan_counts(thinned, centers, p.scanned_radius_m)
    scanned = counts >= p.scanned_min_points

    pairs = match(centers[scanned], cands, p.max_match_m)
    scanned_idx = np.flatnonzero(scanned)
    by_tree = {int(scanned_idx[i]): (c, d) for i, c, d in pairs}
    taken = {c for _i, c, _d in pairs}

    rows: list[TrunkCheckTree] = []
    offsets = []
    for i, t in enumerate(trees):
        inv = centers[i]
        row = TrunkCheckTree(
            tree_id=t.tree_id,
            slot_code=t.slot_code,
            status="not_scanned",
            inventory_en=_en(inv),
            scan_points=int(counts[i]),
        )
        if i in by_tree:
            c, d = by_tree[i]
            off = inv - cands[c]
            offsets.append(off)
            row.status = "matched"
            row.candidate_en = _en(cands[c])
            row.offset_en = _en(off)
            row.distance_m = _r(d)
        elif scanned[i]:
            row.status = "missing"
            free = [c for c in range(len(cands)) if c not in taken]
            if free:
                dd = np.linalg.norm(cands[free] - inv, axis=1)
                k = int(np.argmin(dd))
                row.candidate_en = _en(cands[free[k]])
                row.offset_en = _en(inv - cands[free[k]])
                row.distance_m = _r(dd[k])
        rows.append(row)

    extras: list[TrunkCheckExtra] = []
    for c in range(len(cands)):
        if c in taken:
            continue
        e, n = cands[c]
        lat, lon = frame.to_latlon(e, n)
        extra = TrunkCheckExtra(candidate_en=_en(cands[c]), lat=float(lat), lon=float(lon))
        if len(centers):
            dd = np.linalg.norm(centers - cands[c], axis=1)
            k = int(np.argmin(dd))
            extra.nearest_tree_id = trees[k].tree_id
            extra.nearest_slot_code = trees[k].slot_code
            extra.nearest_distance_m = _r(dd[k])
        extras.append(extra)

    stats = _stats(rows, extras, len(cands), np.array(offsets).reshape(-1, 2), p)
    return TrunkCheckReport(
        producer=Producer(
            pipeline=PIPELINE_NAME, version=__version__, params_hash=p.params_hash(), stage=STAGE
        ),
        method=METHOD,
        method_version=METHOD_VERSION,
        session_id=session_id,
        parcel_id=parcel_id,
        run_id=run_id,
        origin_lat=frame.lat0,
        origin_lon=frame.lon0,
        target_m=p.target_m,
        max_match_m=p.max_match_m,
        stats=stats,
        trees=rows,
        extras=extras,
    )


def _stats(
    rows: list[TrunkCheckTree],
    extras: list[TrunkCheckExtra],
    n_cands: int,
    offsets: np.ndarray,
    p: TrunkCheckParams,
) -> TrunkCheckStats:
    status = [r.status for r in rows]
    scanned = sum(1 for s in status if s != "not_scanned")
    matched = status.count("matched")
    s = TrunkCheckStats(
        inventory_trees=len(rows),
        scanned_trees=scanned,
        candidates=n_cands,
        matched=matched,
        missing=status.count("missing"),
        not_scanned=status.count("not_scanned"),
        extra=len(extras),
        extra_near_inventory=sum(
            1
            for x in extras
            if x.nearest_distance_m is not None and x.nearest_distance_m <= p.extra_near_m
        ),
        match_rate=_r(matched / scanned, 4) if scanned else None,
    )
    if len(offsets):
        dist = np.linalg.norm(offsets, axis=1)
        bias = np.median(offsets, axis=0)
        resid = np.linalg.norm(offsets - bias, axis=1)
        s.distance_median_m = _r(np.median(dist))
        s.distance_p95_m = _r(np.percentile(dist, 95))
        s.distance_max_m = _r(dist.max())
        s.within_target = _r(np.mean(dist <= p.target_m), 4)
        s.offset_median_en = _en(bias)
        s.residual_median_m = _r(np.median(resid))
        s.residual_p95_m = _r(np.percentile(resid, 95))
        s.residual_within_target = _r(np.mean(resid <= p.target_m), 4)
    return s


def geojson(report: TrunkCheckReport, frame) -> dict:
    """Inventory points, candidates and the offset lines, for QGIS or a web map."""

    def lonlat(en) -> list[float]:
        lat, lon = frame.to_latlon(en[0], en[1])
        return [round(float(lon), 8), round(float(lat), 8)]

    feats = []
    for t in report.trees:
        props = {
            "kind": "inventory",
            "tree_id": t.tree_id,
            "slot_code": t.slot_code,
            "status": t.status,
            "distance_m": t.distance_m,
        }
        feats.append(
            {
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": lonlat(t.inventory_en)},
                "properties": props,
            }
        )
        if t.status == "matched" and t.candidate_en is not None:
            feats.append(
                {
                    "type": "Feature",
                    "geometry": {"type": "Point", "coordinates": lonlat(t.candidate_en)},
                    "properties": {"kind": "candidate", "tree_id": t.tree_id, "matched": True},
                }
            )
            feats.append(
                {
                    "type": "Feature",
                    "geometry": {
                        "type": "LineString",
                        "coordinates": [lonlat(t.inventory_en), lonlat(t.candidate_en)],
                    },
                    "properties": {
                        "kind": "offset",
                        "tree_id": t.tree_id,
                        "distance_m": t.distance_m,
                    },
                }
            )
    for x in report.extras:
        feats.append(
            {
                "type": "Feature",
                "geometry": {
                    "type": "Point",
                    "coordinates": [round(x.lon, 8), round(x.lat, 8)],
                },
                "properties": {
                    "kind": "candidate",
                    "matched": False,
                    "nearest_slot_code": x.nearest_slot_code,
                    "nearest_distance_m": x.nearest_distance_m,
                },
            }
        )
    return {"type": "FeatureCollection", "features": feats}


def run(
    session_dir: Path,
    trees_path: Path,
    out_dir: Path,
    params_path: Path | None = None,
    cloud_dir: Path | None = None,
) -> TrunkCheckReport:
    p = TrunkCheckParams.load(params_path)
    cloud = load_session_cloud(Path(session_dir), cloud_dir)
    trees = load_tree_positions(Path(trees_path))
    report = check(
        cloud.points,
        cloud.frame,
        trees,
        p,
        session_id=cloud.meta.session_id,
        parcel_id=cloud.meta.parcel_id,
        run_id=cloud.meta.run_id,
    )
    out_dir = Path(out_dir)
    write_model(report, out_dir / REPORT_FILE)
    (out_dir / GEOJSON_FILE).write_text(
        json.dumps(geojson(report, cloud.frame), indent=1) + "\n", encoding="utf-8"
    )
    return report


def summary_line(report: TrunkCheckReport) -> str:
    s = report.stats

    def m(x: float | None) -> str:
        return "-" if x is None else f"{x:.2f} m"

    def pct(x: float | None) -> str:
        return "-" if x is None else f"{x * 100:.0f}%"

    parts = [
        f"trunk-check: {s.inventory_trees} trees, {s.scanned_trees} scanned, "
        f"{s.candidates} trunks in the cloud",
        f"matched {s.matched} ({pct(s.match_rate)}), missing {s.missing}, "
        f"extra {s.extra} ({s.extra_near_inventory} near the inventory)",
    ]
    if s.matched:
        de, dn = s.offset_median_en or (math.nan, math.nan)
        parts.append(
            f"distance median {m(s.distance_median_m)}, p95 {m(s.distance_p95_m)}, "
            f"<= {report.target_m:g} m {pct(s.within_target)}"
        )
        parts.append(
            f"systematic offset E {de:+.2f} N {dn:+.2f} m; after it p95 "
            f"{m(s.residual_p95_m)}, <= {report.target_m:g} m {pct(s.residual_within_target)}"
        )
    return "; ".join(parts)
