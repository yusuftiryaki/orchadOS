"""The validation card: how far a simulated run is from the field run it repeats.

Both runs are ``orchados.sim_run/1`` (docs/arayuzler.md "Simülasyon sahneleri"), in
the same frame (the scene's). Metrics (docs/simulasyon-sahneleri.md §7):

- ``path_rms_m``: RMS distance of the sim path (resampled every 0.1 m of arc
  length) to the field path (polyline); the field value is 0 by definition;
- ``slip_p50``: median of 1 - v_ground / v_wheel where v_wheel >= 0.2 m/s;
- ``energy_wh_per_m``: energy drawn / path length (only when both runs have power);
- ``jam_count``: jam starts;
- ``duration_s``.

``rel_diff`` is ``abs_diff / |field|``; 0 when both agree, None when the field value
is 0 and they do not.
"""

from __future__ import annotations

import hashlib
import math
from pathlib import Path
from typing import Literal

import numpy as np
from pydantic import Field

from ..models import Model, write_model
from ..sim.materials import SurfaceState
from ..sim.run_log import SimRun
from ..sim.scene import SceneManifest, read_scene, write_scene
from . import METHOD

VALIDATION_FILE = "validation.json"
RESAMPLE_M = 0.1
_SEG_M = 0.25  # the reference polyline is cut into pieces at most this long
_CELL_M = 0.5
MIN_WHEEL_MPS = 0.2


class Metric(Model):
    field: float | None
    sim: float | None
    abs_diff: float | None
    rel_diff: float | None


class ValidationCard(Model):
    schema_: Literal["orchados.sim_validation/1"] = Field(
        "orchados.sim_validation/1", alias="schema"
    )
    method: Literal["field-physics-v1"] = METHOD
    scene_id: str | None
    session_id: str | None
    field_run_id: str
    sim_run_id: str
    state: SurfaceState
    surface_classes: list[str]
    materials_version: str | None
    metrics: dict[str, Metric]
    notes: list[str] = Field(default_factory=list)

    model_config = {"extra": "forbid", "populate_by_name": True}


# --- path distance -------------------------------------------------------------------


def _resample(xy: np.ndarray, step: float) -> np.ndarray:
    d = np.hypot(*np.diff(xy, axis=0).T) if len(xy) > 1 else np.zeros(0)
    s = np.concatenate([[0.0], np.cumsum(d)])
    if s[-1] <= 0:
        return xy[:1]
    q = np.append(np.arange(0.0, s[-1], step), s[-1])
    return np.stack([np.interp(q, s, xy[:, 0]), np.interp(q, s, xy[:, 1])], axis=1)


def _pieces(xy: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """The polyline as segments no longer than _SEG_M (start points, end points)."""
    if len(xy) == 1:
        return xy.copy(), xy.copy()
    starts, ends = [], []
    for a, b in zip(xy[:-1], xy[1:], strict=True):
        n = max(1, int(math.ceil(float(np.hypot(*(b - a))) / _SEG_M)))
        f = np.linspace(0.0, 1.0, n + 1)[:, None]
        pts = a + f * (b - a)
        starts.append(pts[:-1])
        ends.append(pts[1:])
    return np.concatenate(starts), np.concatenate(ends)


def _point_segment(p: np.ndarray, a: np.ndarray, b: np.ndarray) -> np.ndarray:
    ab = b - a
    den = (ab * ab).sum(axis=1)
    t = np.where(den > 0, ((p - a) * ab).sum(axis=1) / np.where(den > 0, den, 1.0), 0.0)
    t = np.clip(t, 0.0, 1.0)
    q = a + t[:, None] * ab
    return np.hypot(*(p - q).T)


def path_rms(ref_xy: np.ndarray, xy: np.ndarray) -> float:
    """RMS distance of xy (resampled by arc length) to the polyline ref_xy."""
    pts = _resample(np.asarray(xy, dtype=float), RESAMPLE_M)
    a, b = _pieces(np.asarray(ref_xy, dtype=float))
    mid = (a + b) / 2
    cells = np.floor(mid / _CELL_M).astype(np.int64)
    index: dict[tuple[int, int], np.ndarray] = {}
    order = np.lexsort((cells[:, 1], cells[:, 0]))
    keys, starts = np.unique(cells[order], axis=0, return_index=True)
    bounds = np.append(starts, len(order))
    for k, s0, s1 in zip(keys, bounds[:-1], bounds[1:], strict=True):
        index[(int(k[0]), int(k[1]))] = order[s0:s1]
    span = int(np.abs(np.floor(np.concatenate([pts, mid]) / _CELL_M)).max()) * 2 + 2
    dist = np.empty(len(pts))
    for i, p in enumerate(pts):
        cx, cy = (int(v) for v in np.floor(p / _CELL_M))
        best = math.inf
        for r in range(span + 1):
            ring = (
                [(cx + dx, cy + dy) for dx in range(-r, r + 1) for dy in (-r, r)]
                + [(cx + dx, cy + dy) for dx in (-r, r) for dy in range(-r + 1, r)]
                if r
                else [(cx, cy)]
            )
            cand = [index[c] for c in ring if c in index]
            if cand:
                idx = np.concatenate(cand)
                d = _point_segment(p[None, :], a[idx], b[idx]).min()
                best = min(best, float(d))
            # Unvisited pieces have midpoints at least r cells away.
            if best <= r * _CELL_M - _SEG_M / 2:
                break
        dist[i] = best
    return round(float(np.sqrt(np.mean(dist**2))), 6)


# --- run metrics ---------------------------------------------------------------------


def _slip_p50(run: SimRun) -> float | None:
    s = run.samples
    if s.v_ground_mps is None or s.v_wheel_mps is None:
        return None
    vg, vw = s.array("v_ground_mps"), s.array("v_wheel_mps")
    ok = np.isfinite(vg) & np.isfinite(vw) & (vw >= MIN_WHEEL_MPS)
    if not ok.any():
        return None
    return float(np.median(1.0 - vg[ok] / vw[ok]))


def _energy_wh_per_m(run: SimRun) -> float | None:
    if run.samples.power_w is None:
        return None
    length = run.path_length_m()
    if length <= 0:
        return None
    t, pw = run.samples.array("t_s"), run.samples.array("power_w")
    wh = float(np.sum((pw[1:] + pw[:-1]) / 2 * np.diff(t))) / 3600.0
    return wh / length


def _jam_count(run: SimRun) -> int:
    return sum(1 for e in run.events if e.type == "jam" and e.data.get("state") != "end")


def _metric(field: float | None, sim: float | None) -> Metric:
    if field is None or sim is None:
        return Metric(field=field, sim=sim, abs_diff=None, rel_diff=None)
    diff = abs(sim - field)
    rel = 0.0 if diff == 0 else (diff / abs(field) if field != 0 else None)
    return Metric(field=field, sim=sim, abs_diff=diff, rel_diff=rel)


def validate(
    field: SimRun, sim: SimRun, scene: SceneManifest | None, state: SurfaceState
) -> ValidationCard:
    notes: list[str] = []
    fxy = np.stack([field.samples.array("x"), field.samples.array("y")], axis=1)
    sxy = np.stack([sim.samples.array("x"), sim.samples.array("y")], axis=1)
    metrics = {"path_rms_m": _metric(0.0, path_rms(fxy, sxy))}
    fs, ss = _slip_p50(field), _slip_p50(sim)
    if fs is not None and ss is not None:
        metrics["slip_p50"] = _metric(fs, ss)
    else:
        notes.append("slip not compared: a run lacks v_ground_mps or v_wheel_mps")
    fe, se = _energy_wh_per_m(field), _energy_wh_per_m(sim)
    if fe is not None and se is not None:
        metrics["energy_wh_per_m"] = _metric(fe, se)
    else:
        notes.append("energy not compared: a run has no power_w")
    metrics["jam_count"] = _metric(float(_jam_count(field)), float(_jam_count(sim)))
    metrics["duration_s"] = _metric(field.duration_s, sim.duration_s)
    if scene is not None and scene.source.session_id != field.session_id:
        notes.append(
            f"the scene was made from session {scene.source.session_id}, "
            f"the field run is session {field.session_id}"
        )
    return ValidationCard(
        scene_id=scene.scene_id if scene is not None else sim.scene_id,
        session_id=field.session_id,
        field_run_id=field.run_id,
        sim_run_id=sim.run_id,
        state=state,
        surface_classes=[scene.ground.surface_class] if scene is not None else [],
        materials_version=scene.materials_version if scene is not None else None,
        metrics=metrics,
        notes=notes,
    )


def attach_to_scene(card: ValidationCard, scene_dir: Path) -> Path:
    """Write the card as ``<scene>/validation.json`` and point ``scene.json`` at it.

    The rest of scene.json is kept and the scene_id does not change (the card is
    about the scene, not one of its inputs). A card for another scene is refused.
    An earlier, different card is kept as ``validation-<hash8>.json`` (outputs are
    never deleted).
    """
    scene_dir = Path(scene_dir)
    if scene_dir.name == "scene.json":
        scene_dir = scene_dir.parent
    scene = read_scene(scene_dir)
    if card.scene_id is not None and card.scene_id != scene.scene_id:
        raise ValueError(f"the validation card is for scene {card.scene_id}, not {scene.scene_id}")
    out = scene_dir / VALIDATION_FILE
    if out.exists():
        old = out.read_bytes()
        new = (card.model_dump_json(indent=2, by_alias=True) + "\n").encode()
        if old != new:
            digest = hashlib.sha256(old).hexdigest()[:8]
            out.rename(scene_dir / f"validation-{digest}.json")
    write_model(card, out)
    if scene.validation != VALIDATION_FILE:
        write_scene(
            scene.model_copy(update={"validation": VALIDATION_FILE}), scene_dir / "scene.json"
        )
    return out
