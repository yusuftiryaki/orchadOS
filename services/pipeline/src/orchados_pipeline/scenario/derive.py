"""Derived orchards: procedural sessions drawn from distributions (docs/simulasyon-sahneleri.md §8).

``derive_session`` writes a session folder the scene exporter reads like a scan:
``lidar/cloud.ply`` + ``cloud.json`` (registration_method ``derived``),
``trees.json``, ``parcel.geojson`` (boundary 4 m outside the outermost trees,
entry on the boundary at the start of the first corridor) and ``derived.json``
(seed and distributions version; the exporter copies them into
``scene.json``'s source). ``derived_layout.json`` records what was drawn
(spacings, azimuth, terrace lines, ditch) for tests and for the reader.

Layout frame: ``u`` along the rows (azimuth clockwise from north), ``s`` across
them; tree (r, c) is at c * tree_spacing * u + r * row_spacing * s. Same seed and
same distributions -> byte-identical files.

``stats`` summarises real sessions into a new distributions file.
"""

from __future__ import annotations

import json
import math
import uuid
from pathlib import Path
from typing import Literal

import numpy as np
from pydantic import Field, model_validator

from ..geo import LocalFrame
from ..hashing import hash_object
from ..lidar.cloud import load_tree_positions, write_session_cloud
from ..lidar.models import CloudMeta
from ..lidar.synthetic import SIZE_PRESETS, make_tree, sample_tree
from ..models import Model, read_model, write_model
from . import DATA

ORIGIN = (37.0662, 37.3833, 850.0)  # Gaziantep; derived scenes have no real location
BOUNDARY_MARGIN_M = 4.0
GROUND_MARGIN_M = 2.0  # ground points beyond the boundary
DITCH_INSET_M = 1.0  # ditch centre line inside the boundary
TERRACE_RAMP_M = 0.4  # width of a terrace riser
DERIVED_FILE = "derived.json"
LAYOUT_FILE = "derived_layout.json"


class Uniform(Model):
    low: float
    high: float

    @model_validator(mode="after")
    def _order(self) -> Uniform:
        if self.high < self.low:
            raise ValueError(f"high {self.high} < low {self.low}")
        return self

    def draw(self, rng: np.random.Generator) -> float:
        return float(rng.uniform(self.low, self.high)) if self.high > self.low else self.low


class IntUniform(Model):
    low: int
    high: int

    @model_validator(mode="after")
    def _order(self) -> IntUniform:
        if self.high < self.low:
            raise ValueError(f"high {self.high} < low {self.low}")
        return self

    def draw(self, rng: np.random.Generator) -> int:
        return int(rng.integers(self.low, self.high + 1))


class Terraces(Model):
    probability: float = Field(ge=0, le=1)
    step_height_m: Uniform
    every_rows: IntUniform


class Ditch(Model):
    probability: float = Field(ge=0, le=1)
    depth_m: float = Field(gt=0)
    width_m: float = Field(gt=0)


class Distributions(Model):
    schema_: Literal["orchados.orchard_distributions/1"] = Field(
        "orchados.orchard_distributions/1", alias="schema"
    )
    version: str
    notes: list[str] = Field(default_factory=list)
    sources: list[str] = Field(default_factory=list)  # session ids behind measured values
    spacing_m: Uniform
    rows: IntUniform
    trees_per_row: IntUniform
    row_azimuth_deg: Uniform
    size_classes: dict[str, float]
    slope_pct: Uniform
    terraces: Terraces
    ditch: Ditch
    missing_tree_probability: float = Field(ge=0, lt=1)
    ground_density_per_m2: float = Field(40.0, gt=0)
    grass_height_m: float = Field(0.15, ge=0)

    model_config = {"extra": "forbid", "populate_by_name": True}

    @model_validator(mode="after")
    def _classes(self) -> Distributions:
        unknown = set(self.size_classes) - set(SIZE_PRESETS)
        if unknown:
            raise ValueError(f"size classes {sorted(unknown)} not in {sorted(SIZE_PRESETS)}")
        if sum(self.size_classes.values()) <= 0:
            raise ValueError("size class weights must sum to more than 0")
        return self

    def content_version(self) -> str:
        body = self.model_dump(mode="json", by_alias=True, exclude={"version", "notes"})
        return "distributions-" + hash_object(body)[:8]


def load_distributions(path: Path | None) -> Distributions:
    if path is None:
        text = (DATA / "distributions-v0.json").read_text("utf-8")
        return Distributions.model_validate(json.loads(text))
    return read_model(Distributions, Path(path))


# --- derive ------------------------------------------------------------------------


def _uuid(*key) -> str:
    return str(uuid.UUID(hash_object(list(key))[:32]))


class _Ground:
    """Ground height of the derived orchard: slope + terrace risers - ditch."""

    def __init__(self, grad, s_vec, lines, step, ditch_a, ditch_d, ditch):
        self.grad, self.s_vec, self.lines, self.step = grad, s_vec, lines, step
        self.ditch_a, self.ditch_d, self.ditch = ditch_a, ditch_d, ditch

    def __call__(self, xy: np.ndarray) -> np.ndarray:
        z = xy @ self.grad
        if self.lines:
            s = xy @ self.s_vec
            for line in self.lines:
                z = z + self.step * np.clip((s - line) / TERRACE_RAMP_M + 0.5, 0.0, 1.0)
        if self.ditch is not None:
            rel = xy - self.ditch_a
            off = np.abs(rel[:, 0] * self.ditch_d[1] - rel[:, 1] * self.ditch_d[0])
            half = self.ditch.width_m / 2
            prof = np.where(off < half, 0.5 * (1 + np.cos(np.pi * off / half)), 0.0)
            z = z - self.ditch.depth_m * prof
        return z


def derive_session(
    dest: Path,
    dist: Distributions,
    seed: int,
    leafy: bool = True,
    foliage_density_per_m2: float = 500.0,
) -> Path:
    """Write a derived session folder at dest; returns dest."""
    dest = Path(dest)
    rng = np.random.default_rng([seed & 0xFFFFFFFF, 0x0DE21FED])
    rows, per_row = dist.rows.draw(rng), dist.trees_per_row.draw(rng)
    rs, ts = dist.spacing_m.draw(rng), dist.spacing_m.draw(rng)
    az = dist.row_azimuth_deg.draw(rng) % 180.0
    a = math.radians(az)
    u_vec = np.array([math.sin(a), math.cos(a)])
    s_vec = np.array([math.cos(a), -math.sin(a)])
    slope_pct = dist.slope_pct.draw(rng)
    slope_dir = float(rng.uniform(0.0, 360.0))
    grad = (
        slope_pct
        / 100
        * np.array([math.sin(math.radians(slope_dir)), math.cos(math.radians(slope_dir))])
    )
    lines: list[float] = []
    step = 0.0
    terr_layout = None
    if rows > 1 and rng.uniform() < dist.terraces.probability:
        step = dist.terraces.step_height_m.draw(rng)
        every = dist.terraces.every_rows.draw(rng)
        lines = [(r + 0.5) * rs for r in range(rows - 1) if (r + 1) % every == 0]
        terr_layout = {"step_height_m": step, "every_rows": every, "lines_s_m": lines}
    u_lo, u_hi = -BOUNDARY_MARGIN_M, (per_row - 1) * ts + BOUNDARY_MARGIN_M
    s_lo, s_hi = -BOUNDARY_MARGIN_M, (rows - 1) * rs + BOUNDARY_MARGIN_M

    def to_xy(u, s):
        return np.outer(np.atleast_1d(u), u_vec) + np.outer(np.atleast_1d(s), s_vec)

    ditch_a = ditch_d = None
    ditch_layout = None
    ditch = dist.ditch if rng.uniform() < dist.ditch.probability else None
    if ditch is not None:
        side = ("start", "end", "first_row", "last_row")[int(rng.integers(0, 4))]
        if side in ("start", "end"):
            u = u_lo + DITCH_INSET_M if side == "start" else u_hi - DITCH_INSET_M
            p0, p1 = to_xy([u, u], [s_lo, s_hi])
        else:
            s = s_lo + DITCH_INSET_M if side == "first_row" else s_hi - DITCH_INSET_M
            p0, p1 = to_xy([u_lo, u_hi], [s, s])
        ditch_a, ditch_d = p0, (p1 - p0) / np.linalg.norm(p1 - p0)
        ditch_layout = {
            "side": side,
            "depth_m": ditch.depth_m,
            "width_m": ditch.width_m,
            "centre_line": [p0.tolist(), p1.tolist()],
        }
    ground = _Ground(grad, s_vec, lines, step, ditch_a, ditch_d, ditch)

    classes = sorted(dist.size_classes)
    w = np.array([dist.size_classes[c] for c in classes], dtype=float)
    w /= w.sum()
    frame = LocalFrame(ORIGIN[0], ORIGIN[1])
    pts, trees_rows, missing = [], [], []
    for r in range(rows):
        for c in range(per_row):
            code = f"S{r + 1}-{c + 1}"
            if rng.uniform() < dist.missing_tree_probability:
                missing.append(code)
                continue
            size = classes[int(rng.choice(len(classes), p=w))]
            tree = make_tree(SIZE_PRESETS[size], rng)
            xy = to_xy(c * ts, r * rs)[0]
            z0 = float(ground(xy[None, :])[0])
            local = sample_tree(tree, rng, leafy, density_per_m2=foliage_density_per_m2)
            pts.append(local + np.array([xy[0], xy[1], z0]))
            lat, lon = frame.to_latlon(xy[0], xy[1])
            trees_rows.append(
                {
                    "tree_id": f"t-r{r + 1}-p{c + 1}",
                    "slot_code": code,
                    "lat": round(float(lat), 10),
                    "lon": round(float(lon), 10),
                    "size_class": size,
                }
            )
    gu = (u_lo - GROUND_MARGIN_M, u_hi + GROUND_MARGIN_M)
    gs = (s_lo - GROUND_MARGIN_M, s_hi + GROUND_MARGIN_M)
    n = int(rng.poisson((gu[1] - gu[0]) * (gs[1] - gs[0]) * dist.ground_density_per_m2))
    gxy = to_xy(rng.uniform(*gu, n), rng.uniform(*gs, n))
    gz = ground(gxy) + np.abs(rng.normal(0, dist.grass_height_m / 2, n))
    pts.append(np.column_stack([gxy, gz]))

    meta = CloudMeta(
        session_id=_uuid("derived-session", seed, dist.version),
        parcel_id=_uuid("derived-parcel", seed, dist.version),
        origin_lat=ORIGIN[0],
        origin_lon=ORIGIN[1],
        origin_height_m=ORIGIN[2],
        registration_method="derived",
        registration_version=dist.version,
        point_sigma_m=0.015,
        sensor="synthetic",
    )
    write_session_cloud(dest, np.vstack(pts), meta)
    _write_json(dest / "trees.json", trees_rows)
    corners = to_xy([u_lo, u_hi, u_hi, u_lo], [s_lo, s_lo, s_hi, s_hi])
    entry = to_xy(u_lo, rs / 2 if rows > 1 else 0.0)[0]

    def lonlat(p):
        lat, lon = frame.to_latlon(p[0], p[1])
        return [round(float(lon), 10), round(float(lat), 10)]

    ring = [lonlat(p) for p in corners]
    _write_json(
        dest / "parcel.geojson",
        {
            "type": "FeatureCollection",
            "features": [
                {
                    "type": "Feature",
                    "properties": {"role": "boundary"},
                    "geometry": {"type": "Polygon", "coordinates": [ring + [ring[0]]]},
                },
                {
                    "type": "Feature",
                    "properties": {"role": "entry"},
                    "geometry": {"type": "Point", "coordinates": lonlat(entry)},
                },
            ],
        },
    )
    _write_json(dest / DERIVED_FILE, {"seed": seed, "distributions_version": dist.version})
    _write_json(
        dest / LAYOUT_FILE,
        {
            "schema": "orchados.derived_layout/1",
            "seed": seed,
            "distributions_version": dist.version,
            "leafy": leafy,
            "rows": rows,
            "trees_per_row": per_row,
            "row_spacing_m": rs,
            "tree_spacing_m": ts,
            "row_azimuth_deg": az,
            "frame": {"u": u_vec.tolist(), "s": s_vec.tolist()},
            "slope": {"pct": slope_pct, "direction_deg": slope_dir},
            "terraces": terr_layout,
            "ditch": ditch_layout,
            "missing": missing,
        },
    )
    return dest


def _write_json(path: Path, body) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(body, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


# --- stats -------------------------------------------------------------------------


def _session_xy(session: Path) -> tuple[np.ndarray, str]:
    pos = load_tree_positions(session / "trees.json")
    meta_path = session / "lidar" / "cloud.json"
    sid = session.name
    if meta_path.is_file():
        meta = json.loads(meta_path.read_text("utf-8"))
        frame = LocalFrame(meta["origin_lat"], meta["origin_lon"])
        sid = meta.get("session_id", sid)
    else:
        frame = LocalFrame(pos[0].lat, pos[0].lon)
    e, n = frame.to_en([p.lat for p in pos], [p.lon for p in pos])
    return np.column_stack([e, n]), sid


def layout_stats(xy: np.ndarray) -> dict:
    """Row azimuth, rows, trees per row, tree and row spacing of a tree grid."""
    if len(xy) < 3:
        raise ValueError("stats need at least 3 trees per session")
    d = xy[:, None, :] - xy[None, :, :]
    dist = np.hypot(d[..., 0], d[..., 1])
    np.fill_diagonal(dist, np.inf)
    nn = dist.argmin(axis=1)
    vec = xy[nn] - xy
    ang = np.arctan2(vec[:, 0], vec[:, 1])  # clockwise from north
    mean2 = np.angle(np.exp(2j * ang).mean())
    az = math.degrees(mean2 / 2) % 180.0
    a = math.radians(az)
    u_vec, s_vec = np.array([math.sin(a), math.cos(a)]), np.array([math.cos(a), -math.sin(a)])
    s = xy @ s_vec
    order = np.argsort(s)
    gap = 0.5 * float(dist.min(axis=1).min())
    rows: list[list[int]] = [[int(order[0])]]
    for i, j in zip(order[:-1], order[1:], strict=True):
        if s[j] - s[i] > gap:
            rows.append([])
        rows[-1].append(int(j))
    within = [np.diff(np.sort(xy[r] @ u_vec)) for r in rows if len(r) > 1]
    tree_spacing = float(np.median(np.concatenate(within))) if within else float("nan")
    centres = [float(np.mean(s[r])) for r in rows]
    row_spacing = float(np.median(np.diff(centres))) if len(rows) > 1 else float("nan")
    return {
        "row_azimuth_deg": az,
        "rows": len(rows),
        "trees_per_row": [len(r) for r in rows],
        "tree_spacing_m": tree_spacing,
        "row_spacing_m": row_spacing,
    }


def _size_counts(session: Path) -> dict[str, int]:
    crown = session.parent / f"{session.name}.processed" / "lidar" / "crown.json"
    if not crown.is_file():
        return {}
    out: dict[str, int] = {}
    for m in json.loads(crown.read_text("utf-8")).get("measurements", []):
        if m.get("metric") == "size_class" and m.get("value_category") in SIZE_PRESETS:
            out[m["value_category"]] = out.get(m["value_category"], 0) + 1
    return out


def stats(sessions: list[Path], base: Distributions | None = None) -> Distributions:
    """Distributions measured from sessions; what the trees cannot tell comes from base."""
    base = base or load_distributions(None)
    if not sessions:
        raise ValueError("stats need at least one session")
    spacings, rows, per_row, azs, ids = [], [], [], [], []
    counts: dict[str, int] = {}
    for session in map(Path, sessions):
        xy, sid = _session_xy(session)
        st = layout_stats(xy)
        spacings += [v for v in (st["tree_spacing_m"], st["row_spacing_m"]) if math.isfinite(v)]
        rows.append(st["rows"])
        per_row += st["trees_per_row"]
        azs.append(st["row_azimuth_deg"])
        ids.append(sid)
        for k, v in _size_counts(session).items():
            counts[k] = counts.get(k, 0) + v
    size_classes = base.size_classes
    if counts:
        total = sum(counts.values())
        size_classes = {k: counts.get(k, 0) / total for k in SIZE_PRESETS}
    out = base.model_copy(
        update={
            "sources": ids,
            "spacing_m": Uniform(low=round(min(spacings), 3), high=round(max(spacings), 3))
            if spacings
            else base.spacing_m,
            "rows": IntUniform(low=min(rows), high=max(rows)),
            "trees_per_row": IntUniform(low=min(per_row), high=max(per_row)),
            "row_azimuth_deg": Uniform(low=round(min(azs), 2), high=round(max(azs), 2)),
            "size_classes": size_classes,
            "notes": [
                f"Measured from {len(ids)} session(s): spacing, rows, trees per row, row azimuth"
                + (", size classes (crown.json)" if counts else "")
                + ".",
                f"Slope, terraces, ditch and missing trees from {base.version} (not measured).",
            ],
        }
    )
    out = Distributions.model_validate(out.model_dump(by_alias=True))
    out.version = out.content_version()
    return out


def write_distributions(dist: Distributions, path: Path) -> Path:
    return write_model(dist, Path(path))
