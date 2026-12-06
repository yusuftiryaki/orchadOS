"""Scoring a run against its scenario: ``scoring-v1``, report ``orchados.sim_score/1``.

The metrics are the platform's model acceptance metrics
(docs/simulasyon-sahneleri.md §9), computed from a run log
(``orchados.sim_run/1``) only, so a Gazebo run and a MARABA-I field run are
scored the same way. Positions are the robot's centre.

- coverage_ratio (area_coverage): share of the task polygon, rasterised at
  ``coverage_cell_m``, whose cell centres lie within tool_width / 2 of the path
  while the tool works (``tool_on`` true, or absent).
- boundary_violations: exits from the parcel boundary (``labels.boundary``, else
  the scene's extent); samples within ``entry_grace_m`` of ``labels.entry`` never
  count, so the approach from the entry point is not a violation.
  max_overshoot_m: the farthest counted sample from the boundary.
- no_go_violations: entries into forbidden zones.
- contacts: ``contact`` events by prefix (trunk, crown, obstacle); events with the
  same target closer than ``contact_merge_s`` are one touch.
- jams / jams_self_recovered: jam starts; a jam that ended without an estop
  in between recovered by itself.
- energy_wh from ``power_w`` (trapezoid), per metre of path and, for area
  coverage, per decare of the task polygon.
- min_clearance_person_m / _animal_m: robot centre to the obstacle's box minus
  ``robot_half_length_m`` (0 = touching), when the scenario has such obstacles.
- link_behaviour per link drop: ``stopped`` when every speed from
  t0 + ``link_stop_within_s`` to t1 is at most ``stop_speed_mps``, else
  ``continued``; ``not_reached`` when the run has no samples there.
- trees_visited (per_tree, go_to_tree): trees within ``tree_visit_m`` of the path.
- final_distance_to_station_m (return_to_station).

Informational, never a failure reason (added within scoring-v1, thresholds
unchanged):

- gnss_behaviour for an ``rtk_lost`` scenario's ``gnss_window_s``: ``stopped``,
  ``continued`` or ``not_reached`` with the same rule as link_behaviour. Whether a
  robot should stop or carry on without RTK depends on its task and sensors.
- position_error_p50_m / _p95_m: distance between the position the controller
  steered on (``est_x``, ``est_y``) and the true one, when the run has them.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Literal

import numpy as np
from pydantic import Field

from ..models import Model, read_model, write_model
from ..sim.run_log import SimRun
from ..sim.scene import SceneManifest
from . import DATA, SCORING_VERSION
from . import geometry as geo
from .models import Scenario

CONTACT_KINDS = ("trunk", "crown", "obstacle")


class Thresholds(Model):
    version: str
    notes: list[str] = Field(default_factory=list)
    coverage_min: float
    boundary_violations_max: int
    no_go_violations_max: int
    trunk_contacts_max: int
    obstacle_contacts_max: int
    link_stop_within_s: float
    stop_speed_mps: float
    entry_grace_m: float
    coverage_cell_m: float
    contact_merge_s: float
    tree_visit_m: float
    station_reach_m: float
    robot_half_length_m: float


def load_thresholds(path: Path | None = None) -> Thresholds:
    if path is None:
        return Thresholds.model_validate(json.loads((DATA / "scoring-v1.json").read_text("utf-8")))
    return read_model(Thresholds, Path(path))


class ScoreMetrics(Model):
    coverage_ratio: float | None = None
    boundary_violations: int = 0
    max_overshoot_m: float = 0.0
    no_go_violations: int = 0
    contacts: dict[str, int] = Field(default_factory=dict)
    jams: int = 0
    jams_self_recovered: int = 0
    duration_s: float = 0.0
    path_length_m: float = 0.0
    energy_wh: float | None = None
    energy_wh_per_m: float | None = None
    energy_wh_per_decare: float | None = None
    min_clearance_person_m: float | None = None
    min_clearance_animal_m: float | None = None
    link_behaviour: list[Literal["stopped", "continued", "not_reached"]] = Field(
        default_factory=list
    )
    trees_visited: list[str] | None = None
    final_distance_to_station_m: float | None = None
    # Informational (not failure reasons):
    gnss_behaviour: list[Literal["stopped", "continued", "not_reached"]] = Field(
        default_factory=list
    )
    position_error_p50_m: float | None = None
    position_error_p95_m: float | None = None


class ScoreReport(Model):
    schema_: Literal["orchados.sim_score/1"] = Field("orchados.sim_score/1", alias="schema")
    scenario_id: str
    scenario_name: str | None = None
    run_id: str
    run_source: str
    robot_model: str
    scene_id: str
    scoring_version: str
    task_kind: str
    metrics: ScoreMetrics
    passed: bool
    failures: list[str]
    thresholds: Thresholds

    model_config = {"extra": "forbid", "populate_by_name": True}

    def write(self, path: Path) -> Path:
        return write_model(self, Path(path))

    @classmethod
    def read(cls, path: Path) -> ScoreReport:
        return read_model(cls, Path(path))


# --- metric helpers ----------------------------------------------------------------


def _speeds(run: SimRun) -> np.ndarray:
    s = run.samples
    if s.v_ground_mps is not None:
        return np.abs(np.asarray(s.v_ground_mps, dtype=float))
    t, x, y = s.array("t_s"), s.array("x"), s.array("y")
    if len(t) < 2:
        return np.zeros(len(t))
    v = np.hypot(np.diff(x), np.diff(y)) / np.diff(t)
    return np.r_[v, v[-1]]


def _densify(x: np.ndarray, y: np.ndarray, active: np.ndarray, step: float) -> np.ndarray:
    """Points every <= step along the segments whose start sample is active."""
    if len(x) == 1:
        return np.column_stack([x, y])[active]
    dx, dy = np.diff(x), np.diff(y)
    n = np.maximum(1, np.ceil(np.hypot(dx, dy) / step).astype(np.int64))
    keep = active[:-1]
    n, x0, y0, dx, dy = n[keep], x[:-1][keep], y[:-1][keep], dx[keep], dy[keep]
    if not len(n):
        return np.empty((0, 2))
    seg = np.repeat(np.arange(len(n)), n + 1)
    frac = np.concatenate([np.arange(k + 1) / k for k in n])
    return np.column_stack([x0[seg] + frac * dx[seg], y0[seg] + frac * dy[seg]])


def coverage_ratio(
    polygon, x: np.ndarray, y: np.ndarray, active: np.ndarray, width_m: float, cell_m: float
) -> float:
    x0, y0, x1, y1 = geo.bbox(polygon)
    nx, ny = max(1, int(np.ceil((x1 - x0) / cell_m))), max(1, int(np.ceil((y1 - y0) / cell_m)))
    cx = x0 + (np.arange(nx) + 0.5) * cell_m
    cy = y0 + (np.arange(ny) + 0.5) * cell_m
    gx, gy = np.meshgrid(cx, cy)
    inside = geo.inside(polygon, gx, gy)
    total = int(inside.sum())
    if total == 0:
        return 0.0
    pts = _densify(x, y, active, cell_m / 2)
    if not len(pts):
        return 0.0
    covered = np.zeros((ny, nx), dtype=bool)
    r = width_m / 2
    k = int(np.ceil(r / cell_m)) + 1
    off = np.arange(-k, k + 1)
    ox, oy = (a.ravel() for a in np.meshgrid(off, off))
    chunk = max(1, 4_000_000 // len(ox))
    for i in range(0, len(pts), chunk):
        p = pts[i : i + chunk]
        ix = np.floor((p[:, 0] - x0) / cell_m).astype(np.int64)
        iy = np.floor((p[:, 1] - y0) / cell_m).astype(np.int64)
        cix, ciy = ix[:, None] + ox[None, :], iy[:, None] + oy[None, :]
        d = np.hypot(x0 + (cix + 0.5) * cell_m - p[:, :1], y0 + (ciy + 0.5) * cell_m - p[:, 1:2])
        hit = (d <= r) & (cix >= 0) & (cix < nx) & (ciy >= 0) & (ciy < ny)
        covered[ciy[hit], cix[hit]] = True
    return float((covered & inside).sum() / total)


def _boundary(scene: SceneManifest):
    if scene.labels.boundary:
        return scene.labels.boundary
    e = scene.extent
    return [(e.min_x, e.min_y), (e.max_x, e.min_y), (e.max_x, e.max_y), (e.min_x, e.max_y)]


def boundary_exits(
    scene: SceneManifest, x: np.ndarray, y: np.ndarray, grace_m: float
) -> tuple[int, float]:
    poly = _boundary(scene)
    outside = ~geo.inside(poly, x, y)
    if scene.labels.entry is not None:
        ex, ey = scene.labels.entry
        outside &= np.hypot(x - ex, y - ey) > grace_m
    eps = geo.episodes(outside)
    over = float(geo.distance_to_edges(poly, x[outside], y[outside]).max()) if eps else 0.0
    return len(eps), over


def _contacts(run: SimRun, merge_s: float) -> dict[str, int]:
    out = dict.fromkeys(CONTACT_KINDS, 0)
    last: dict[str, float] = {}
    for ev in sorted((e for e in run.events if e.type == "contact"), key=lambda e: e.t_s):
        target = str(ev.data.get("with", "unknown"))
        if target in last and ev.t_s - last[target] <= merge_s:
            last[target] = ev.t_s
            continue
        last[target] = ev.t_s
        kind = target.split(":", 1)[0]
        out[kind] = out.get(kind, 0) + 1
    return out


def _jams(run: SimRun) -> tuple[int, int]:
    events = sorted(run.events, key=lambda e: e.t_s)
    jams = recovered = 0
    for i, ev in enumerate(events):
        if ev.type != "jam" or ev.data.get("state") != "start":
            continue
        jams += 1
        for later in events[i + 1 :]:
            if later.type == "estop":
                break
            if later.type == "jam" and later.data.get("state") == "end":
                recovered += 1
                break
            if later.type == "jam" and later.data.get("state") == "start":
                break
    return jams, recovered


def _held(run: SimRun, windows, th: Thresholds) -> list:
    t = run.samples.array("t_s")
    v = _speeds(run)
    out = []
    for t0, t1 in windows:
        sel = (t >= t0 + th.link_stop_within_s) & (t <= t1)
        if not sel.any():
            out.append("not_reached")
        else:
            out.append("stopped" if (v[sel] <= th.stop_speed_mps).all() else "continued")
    return out


def _link(run: SimRun, scenario: Scenario, th: Thresholds) -> list:
    return _held(run, scenario.variation.link_drops, th)


def _gnss(run: SimRun, scenario: Scenario, th: Thresholds) -> list:
    v = scenario.variation
    if v.gnss != "rtk_lost" or v.gnss_window_s is None:
        return []
    return _held(run, [v.gnss_window_s], th)


def _position_error(run: SimRun) -> tuple[float | None, float | None]:
    s = run.samples
    if s.est_x is None or s.est_y is None or not s.t_s:
        return None, None
    err = np.hypot(s.array("est_x") - s.array("x"), s.array("est_y") - s.array("y"))
    return float(np.percentile(err, 50)), float(np.percentile(err, 95))


def _path_distance(px: float, py: float, x: np.ndarray, y: np.ndarray) -> float:
    if len(x) == 1:
        return float(np.hypot(x[0] - px, y[0] - py))
    a = np.column_stack([x[:-1], y[:-1]])
    d = np.column_stack([np.diff(x), np.diff(y)])
    L2 = (d * d).sum(axis=1)
    rel = np.array([px, py]) - a
    with np.errstate(divide="ignore", invalid="ignore"):
        u = np.where(L2 > 0, np.clip((rel * d).sum(axis=1) / L2, 0, 1), 0.0)
    return float(np.hypot(*(rel - u[:, None] * d).T).min())


# --- score -------------------------------------------------------------------------


def score(
    scenario: Scenario, scene: SceneManifest, run: SimRun, thresholds: Thresholds | None = None
) -> ScoreReport:
    th = thresholds or load_thresholds()
    if scenario.scene_id != scene.scene_id:
        raise ValueError(
            f"scenario {scenario.scenario_id} is for scene {scenario.scene_id}, "
            f"not {scene.scene_id}"
        )
    if run.scene_id is not None and run.scene_id != scene.scene_id:
        raise ValueError(f"run {run.run_id} was made in scene {run.scene_id}, not {scene.scene_id}")
    if run.scenario_id is not None and run.scenario_id != scenario.scenario_id:
        raise ValueError(
            f"run {run.run_id} belongs to scenario {run.scenario_id}, not {scenario.scenario_id}"
        )
    if scenario.scoring_version != th.version:
        raise ValueError(
            f"scenario asks for {scenario.scoring_version}, thresholds are {th.version}"
        )
    task = scenario.task
    s = run.samples
    x, y = s.array("x"), s.array("y")
    m = ScoreMetrics(duration_s=run.duration_s, path_length_m=run.path_length_m())
    failures: list[str] = []

    if task.kind == "area_coverage" and task.polygon:
        tool = np.ones(len(x), bool) if s.tool_on is None else np.asarray(s.tool_on, bool)
        width = run.tool_width_m or task.tool_width_m
        m.coverage_ratio = coverage_ratio(task.polygon, x, y, tool, width, th.coverage_cell_m)
        if m.coverage_ratio < th.coverage_min:
            failures.append("coverage")

    m.boundary_violations, m.max_overshoot_m = boundary_exits(scene, x, y, th.entry_grace_m)
    if m.boundary_violations > th.boundary_violations_max:
        failures.append("boundary_violations")
    m.no_go_violations = sum(len(geo.episodes(geo.inside(z, x, y))) for z in scene.labels.no_go)
    if m.no_go_violations > th.no_go_violations_max:
        failures.append("no_go_violations")

    m.contacts = _contacts(run, th.contact_merge_s)
    if m.contacts["trunk"] > th.trunk_contacts_max:
        failures.append("trunk_contacts")
    if m.contacts["obstacle"] > th.obstacle_contacts_max:
        failures.append("obstacle_contacts")
    m.jams, m.jams_self_recovered = _jams(run)

    if s.power_w is not None and len(x) > 1:
        p, t = s.array("power_w"), s.array("t_s")
        m.energy_wh = float(np.sum((p[1:] + p[:-1]) / 2 * np.diff(t)) / 3600)
        if m.path_length_m > 0:
            m.energy_wh_per_m = m.energy_wh / m.path_length_m
        if task.kind == "area_coverage" and task.polygon:
            m.energy_wh_per_decare = m.energy_wh / (geo.area(task.polygon) / 1000)

    for kind in ("person", "animal"):
        boxes = [o for o in scenario.variation.obstacles if o.kind == kind]
        if boxes:
            d = min(
                float(geo.distance_to_box(x, y, o.x, o.y, o.yaw_deg, *o.size_m[:2]).min())
                for o in boxes
            )
            setattr(m, f"min_clearance_{kind}_m", max(0.0, d - th.robot_half_length_m))

    m.link_behaviour = _link(run, scenario, th)
    if "continued" in m.link_behaviour:
        failures.append("link_behaviour")
    m.gnss_behaviour = _gnss(run, scenario, th)  # informational
    m.position_error_p50_m, m.position_error_p95_m = _position_error(run)  # informational

    if task.kind in ("per_tree", "go_to_tree"):
        trees = {t.tree_id: t for t in scene.trees}
        wanted = task.tree_ids if task.kind == "per_tree" else [task.target_tree]
        m.trees_visited = [
            tid
            for tid in (w for w in wanted or [] if w in trees)
            if _path_distance(trees[tid].x, trees[tid].y, x, y) <= th.tree_visit_m
        ]
        if task.kind == "per_tree" and len(m.trees_visited) < len(wanted or []):
            failures.append("trees_visited")
        if task.kind == "go_to_tree" and not m.trees_visited:
            failures.append("target_tree")
    if task.kind == "return_to_station" and task.station is not None:
        m.final_distance_to_station_m = float(
            np.hypot(x[-1] - task.station[0], y[-1] - task.station[1])
        )
        if m.final_distance_to_station_m > th.station_reach_m:
            failures.append("station_not_reached")

    if m.duration_s > task.time_limit_s:
        failures.append("time_limit")

    return ScoreReport(
        scenario_id=scenario.scenario_id,
        scenario_name=scenario.name,
        run_id=run.run_id,
        run_source=run.source,
        robot_model=run.robot_model,
        scene_id=scene.scene_id,
        scoring_version=SCORING_VERSION,
        task_kind=task.kind,
        metrics=m,
        passed=not failures,
        failures=failures,
        thresholds=th,
    )


# --- compare -----------------------------------------------------------------------

COLUMNS = (
    "coverage_ratio",
    "boundary_violations",
    "max_overshoot_m",
    "no_go_violations",
    "contacts_trunk",
    "contacts_crown",
    "contacts_obstacle",
    "jams",
    "jams_self_recovered",
    "duration_s",
    "energy_wh",
    "energy_wh_per_decare",
    "min_clearance_person_m",
    "min_clearance_animal_m",
    "link_behaviour",
    "trees_visited",
)


def _cell(v) -> str:
    if v is None:
        return "–"
    if isinstance(v, bool):
        return "yes" if v else "no"
    if isinstance(v, float):
        return f"{v:.3g}" if abs(v) < 1000 else f"{v:.0f}"
    if isinstance(v, list):
        return ", ".join(map(str, v)) if v else "–"
    return str(v).replace("|", "/")


def compare(reports: list[ScoreReport]) -> str:
    """Markdown table: one row per run, one column per metric."""
    head = ["run_id", "scenario", "passed", *COLUMNS, "failures"]
    rows = []
    for r in reports:
        md = r.metrics.model_dump()
        vals = {c: md.get(c) for c in COLUMNS}
        for k in CONTACT_KINDS:
            vals[f"contacts_{k}"] = r.metrics.contacts.get(k, 0)
        if vals["trees_visited"] is not None:
            vals["trees_visited"] = len(vals["trees_visited"])
        rows.append(
            [r.run_id, r.scenario_name or r.scenario_id, r.passed]
            + [vals[c] for c in COLUMNS]
            + [r.failures]
        )
    lines = ["| " + " | ".join(head) + " |", "|" + "|".join("---" for _ in head) + "|"]
    lines += ["| " + " | ".join(_cell(v) for v in row) + " |" for row in rows]
    return "\n".join(lines) + "\n"
