"""Scenario matrix: the cartesian product of variation axes and tasks for one scene.

``generate(scene_dir, matrix)`` returns one scenario per combination (order:
season, ground state, time, obstacle set, GNSS, link pattern, task). Obstacles
are placed by seeded rejection sampling, the same for every combination that
shares the obstacle set and the task, so a dry and a wet scenario have the same
obstacles. Same scene + same matrix -> the same scenarios, byte for byte.
"""

from __future__ import annotations

import itertools
import json
import math
from pathlib import Path
from typing import Literal

import numpy as np
from pydantic import Field

from ..hashing import hash_object
from ..models import Model, read_model
from ..sim.materials import SurfaceState
from ..sim.scene import XY, SceneManifest, Season, read_scene
from . import CATALOG_FILE, DATA
from . import geometry as geo
from .models import (
    DEFAULT_SIZES,
    GnssMode,
    Obstacle,
    ObstacleKind,
    Scenario,
    Task,
    Variation,
    write_scenario,
)

MAX_TRIES = 200
TRUNK_CLEARANCE_M = 0.5  # obstacle footprint to trunk surface
OBSTACLE_GAP_M = 0.5  # between obstacle bounding circles
STATION_CLEARANCE_M = 2.0  # obstacle footprint to the station
DEFAULT_RTK_LOST_WINDOW_S = (300.0, 480.0)
# A day per season when a derived scene is asked for a season other than its own.
SEASON_DAY = {"winter": "01-15", "spring": "04-15", "summer": "07-15", "autumn": "10-15"}
# Big footprints first: they are the hardest to fit.
_PLACE_ORDER = sorted(DEFAULT_SIZES, key=lambda k: -math.hypot(*DEFAULT_SIZES[k][:2]))


class ObstacleSet(Model):
    name: str
    counts: dict[ObstacleKind, int] = Field(default_factory=dict)


class GnssOption(Model):
    mode: GnssMode
    window_s: tuple[float, float] | None = None


class Matrix(Model):
    schema_: Literal["orchados.sim_matrix/1"] = Field("orchados.sim_matrix/1", alias="schema")
    notes: list[str] = Field(default_factory=list)
    seed: int = 0
    seasons: list[Season] | None = None  # None: the scene's season
    surface_states: list[SurfaceState] = Field(default_factory=lambda: ["dry"])
    local_times: list[str] = Field(default_factory=lambda: ["09:00"])
    obstacle_sets: list[ObstacleSet] = Field(default_factory=lambda: [ObstacleSet(name="none")])
    gnss: list[GnssMode | GnssOption] = Field(default_factory=lambda: ["rtk_fixed"])
    link_drops: list[list[tuple[float, float]]] = Field(default_factory=lambda: [[]])
    tasks: list[Task]

    model_config = {"extra": "forbid", "populate_by_name": True}

    def size(self, n_seasons: int = 1) -> int:
        return (
            (len(self.seasons) if self.seasons else n_seasons)
            * len(self.surface_states)
            * len(self.local_times)
            * len(self.obstacle_sets)
            * len(self.gnss)
            * len(self.link_drops)
            * len(self.tasks)
        )


def default_matrix() -> Matrix:
    return Matrix.model_validate(json.loads((DATA / "matrix-default.json").read_text("utf-8")))


def load_matrix(path: Path | None) -> Matrix:
    return default_matrix() if path is None else read_model(Matrix, Path(path))


def check_season(scene: SceneManifest, season: str) -> None:
    """Scan scenes keep their season: the trees were scanned leafy or bare."""
    if scene.source.kind == "scan" and season != scene.season:
        raise ValueError(
            f"season {season!r} asked for a scan scene of season {scene.season!r}: "
            "only derived scenes can change season"
        )


def _scene_date(scene: SceneManifest) -> str:
    return scene.source.scan_date or scene.sun.time_utc[:10]


def _date_for(scene: SceneManifest, season: str) -> str:
    date = _scene_date(scene)
    return date if season == scene.season else f"{date[:4]}-{SEASON_DAY[season]}"


def _gnss(option: GnssMode | GnssOption) -> tuple[str, tuple[float, float] | None]:
    if isinstance(option, GnssOption):
        mode, window = option.mode, option.window_s
    else:
        mode, window = option, None
    if mode == "rtk_lost" and window is None:
        window = DEFAULT_RTK_LOST_WINDOW_S
    return mode, window


def resolve_task(scene: SceneManifest, spec: Task) -> Task:
    """The task with every default filled in from the scene."""
    if spec.polygon is not None:
        polygon = [(float(x), float(y)) for x, y in spec.polygon]
    elif scene.labels.boundary:
        polygon = [(float(x), float(y)) for x, y in scene.labels.boundary]
    else:
        e = scene.extent
        polygon = [(e.min_x, e.min_y), (e.max_x, e.min_y), (e.max_x, e.max_y), (e.min_x, e.max_y)]
    station: XY | None = spec.station or scene.labels.entry
    if station is None and spec.kind in ("go_to_tree", "return_to_station"):
        station = (scene.extent.min_x + 1.0, scene.extent.min_y + 1.0)
    ids = [t.tree_id for t in scene.trees]
    tree_ids, target = spec.tree_ids, spec.target_tree
    for tid in (tree_ids or []) + ([target] if target else []):
        if tid not in ids:
            raise ValueError(f"task names tree {tid!r}, which is not in the scene")
    if spec.kind == "per_tree" and tree_ids is None:
        tree_ids = ids
    if spec.kind == "go_to_tree" and target is None:
        if not scene.trees:
            raise ValueError("go_to_tree needs a scene with trees")
        sx, sy = station  # type: ignore[misc]
        target = max(scene.trees, key=lambda t: (math.hypot(t.x - sx, t.y - sy), t.tree_id)).tree_id
    return spec.model_copy(
        update={"polygon": polygon, "station": station, "tree_ids": tree_ids, "target_tree": target}
    )


def _rng(seed: int, set_name: str, task_index: int) -> np.random.Generator:
    key = int(hash_object([seed, set_name, task_index])[:16], 16)
    return np.random.default_rng([seed & 0xFFFFFFFF, key, task_index])


def place_obstacles(
    scene: SceneManifest, task: Task, obstacle_set: ObstacleSet, rng: np.random.Generator
) -> list[Obstacle]:
    """Rejection sampling inside the task polygon, clear of trunks, station and each other."""
    poly = task.polygon
    assert poly is not None
    x0, y0, x1, y1 = geo.bbox(poly)
    trunks = np.array([(t.x, t.y, t.trunk.radius_m) for t in scene.trees]).reshape(-1, 3)
    # Keep the station clear; without one, where the scene exporter spawns the robot.
    spawn = task.station or (scene.extent.min_x + 1.0, scene.extent.min_y + 1.0)
    placed: list[Obstacle] = []
    for kind in _PLACE_ORDER:
        for i in range(obstacle_set.counts.get(kind, 0)):  # type: ignore[call-overload]
            size = DEFAULT_SIZES[kind]
            oid = f"{kind}_{i + 1}"
            for _ in range(MAX_TRIES):
                x, y = float(rng.uniform(x0, x1)), float(rng.uniform(y0, y1))
                yaw = float(rng.uniform(0.0, 360.0))
                cand = Obstacle(
                    id=oid,
                    kind=kind,
                    x=round(x, 3),
                    y=round(y, 3),
                    yaw_deg=round(yaw, 1),
                    size_m=size,
                )
                if _fits(cand, poly, trunks, spawn, placed):
                    placed.append(cand)
                    break
            else:
                raise ValueError(
                    f"obstacle set {obstacle_set.name!r}: no place for {oid} after "
                    f"{MAX_TRIES} tries (task polygon too small or too crowded)"
                )
    return sorted(placed, key=lambda o: (o.kind, int(o.id.rsplit("_", 1)[1])))


def _fits(o: Obstacle, poly, trunks: np.ndarray, station, placed: list[Obstacle]) -> bool:
    corners = geo.box_corners(o.x, o.y, o.yaw_deg, o.size_m[0], o.size_m[1])
    if not geo.inside(poly, corners[:, 0], corners[:, 1]).all():
        return False
    r = o.radius_m
    if len(trunks):
        d = np.hypot(trunks[:, 0] - o.x, trunks[:, 1] - o.y) - r - trunks[:, 2]
        if (d < TRUNK_CLEARANCE_M).any():
            return False
    if station is not None and math.hypot(o.x - station[0], o.y - station[1]) - r < (
        STATION_CLEARANCE_M
    ):
        return False
    return all(math.hypot(o.x - p.x, o.y - p.y) - r - p.radius_m >= OBSTACLE_GAP_M for p in placed)


def _name(season, state, time, oset, gnss, drops, task: Task, ti: int) -> str:
    link = "link_ok" if not drops else f"link_drop{len(drops)}"
    return "-".join(
        [season, state, time.replace(":", ""), oset, gnss, link, task.name or f"{task.kind}{ti}"]
    )


def generate(scene_dir: Path, m: Matrix) -> list[Scenario]:
    scene = read_scene(Path(scene_dir))
    seasons = m.seasons or [scene.season]
    for s in seasons:
        check_season(scene, s)
    tasks = [resolve_task(scene, t) for t in m.tasks]
    placements: dict[tuple[str, int], list[Obstacle]] = {}
    out: list[Scenario] = []
    for season, state, time, oset, gnss, drops, (ti, task) in itertools.product(
        seasons,
        m.surface_states,
        m.local_times,
        m.obstacle_sets,
        m.gnss,
        m.link_drops,
        list(enumerate(tasks)),
    ):
        key = (oset.name, ti)
        if key not in placements:
            placements[key] = place_obstacles(scene, task, oset, _rng(m.seed, oset.name, ti))
        mode, window = _gnss(gnss)
        variation = Variation(
            surface_state=state,
            local_time=time,
            date=_date_for(scene, season),
            obstacle_set=oset.name,
            obstacles=placements[key],
            gnss=mode,  # type: ignore[arg-type]
            gnss_window_s=window,
            link_drops=drops,
        )
        out.append(
            Scenario.build(
                name=_name(season, state, time, oset.name, mode, drops, task, ti),
                scene_id=scene.scene_id,
                scene_kind=scene.source.kind,
                season=season,
                variation=variation,
                task=task,
            )
        )
    return out


def write_scenarios(scene_dir: Path, scenarios: list[Scenario], out_dir: Path) -> Path:
    """scenarios/<id>.json, worlds/<id>/world.sdf and catalog.json under out_dir."""
    from .world import write_variant

    out_dir = Path(out_dir)
    rows = []
    for s in scenarios:
        f = write_scenario(s, out_dir / "scenarios" / f"{s.scenario_id}.json")
        w = write_variant(scene_dir, s, out_dir / "worlds" / s.scenario_id)
        rows.append(
            {
                "scenario_id": s.scenario_id,
                "name": s.name,
                "file": f.relative_to(out_dir).as_posix(),
                "world": w.relative_to(out_dir).as_posix(),
            }
        )
    body = {
        "schema": "orchados.sim_catalog/1",
        "scene_id": scenarios[0].scene_id if scenarios else None,
        "scene_dir": str(Path(scene_dir).resolve()),
        "note": "Run a world with GZ_SIM_RESOURCE_PATH=<scene_dir>/gazebo/models.",
        "scenarios": rows,
    }
    path = out_dir / CATALOG_FILE
    path.write_text(json.dumps(body, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return path
