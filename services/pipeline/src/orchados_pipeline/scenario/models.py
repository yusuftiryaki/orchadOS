"""Scenario model: ``orchados.sim_scenario/1`` (docs/arayuzler.md "Senaryo").

A scenario names its scene (``scene_id``), the scene's season, one variation
(ground state, time of day, obstacles, GNSS and link conditions) and one task.
Every default is resolved from the scene when the scenario is generated, so a
scenario file is complete on its own. ``scenario_id`` is the hash of the rest.
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Literal

from pydantic import Field, field_validator, model_validator

from ..hashing import hash_object
from ..models import Model, read_model, write_model
from ..sim.materials import SurfaceState
from ..sim.scene import XY, Season
from . import SCENARIO_SCHEMA, SCORING_VERSION

ObstacleKind = Literal["rock", "clod", "hose", "tool", "person", "animal", "vehicle"]
GnssMode = Literal["rtk_fixed", "rtk_lost", "canopy_degraded"]
TaskKind = Literal["area_coverage", "per_tree", "go_to_tree", "return_to_station"]

# Box sizes (length x width x height, metres) per obstacle kind.
DEFAULT_SIZES: dict[str, tuple[float, float, float]] = {
    "rock": (0.3, 0.3, 0.3),
    "clod": (0.2, 0.2, 0.1),
    "hose": (3.0, 0.03, 0.03),
    "tool": (1.2, 0.1, 0.05),
    "person": (0.5, 0.3, 1.75),
    "animal": (1.0, 0.4, 0.8),
    "vehicle": (4.0, 1.8, 1.6),
}

_HHMM = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


class Obstacle(Model):
    id: str  # "<kind>_<n>"; Gazebo model "obstacle_<id>", contact "obstacle:<id>"
    kind: ObstacleKind
    x: float  # box centre, scene frame
    y: float
    yaw_deg: float  # counter-clockwise from east, like the run log's yaw
    size_m: tuple[float, float, float]

    @property
    def radius_m(self) -> float:
        """Radius of the footprint's bounding circle."""
        return (self.size_m[0] ** 2 + self.size_m[1] ** 2) ** 0.5 / 2


class Variation(Model):
    surface_state: SurfaceState
    local_time: str  # "HH:MM", Europe/Istanbul (UTC+3)
    date: str  # ISO date
    obstacle_set: str = "none"  # name of the matrix's obstacle set
    obstacles: list[Obstacle] = Field(default_factory=list)
    gnss: GnssMode = "rtk_fixed"
    gnss_window_s: tuple[float, float] | None = None  # when rtk_lost applies (run time)
    link_drops: list[tuple[float, float]] = Field(default_factory=list)  # LTE down, run time

    @field_validator("local_time")
    @classmethod
    def _hhmm(cls, v: str) -> str:
        if not _HHMM.match(v):
            raise ValueError(f"local_time must be HH:MM, got {v!r}")
        return v

    @field_validator("link_drops")
    @classmethod
    def _windows(cls, v: list[tuple[float, float]]) -> list[tuple[float, float]]:
        for t0, t1 in v:
            if not 0 <= t0 < t1:
                raise ValueError(f"link drop ({t0}, {t1}) must have 0 <= t0 < t1")
        return v


class Task(Model):
    kind: TaskKind
    name: str | None = None  # e.g. "mow", "spray"
    polygon: list[XY] | None = None  # default: labels.boundary, else the scene's extent
    tree_ids: list[str] | None = None  # per_tree; default: every tree
    target_tree: str | None = None  # go_to_tree; default: the tree farthest from the station
    station: XY | None = None  # default: labels.entry
    tool_width_m: float = Field(0.5, gt=0)
    time_limit_s: float = Field(3600.0, gt=0)


class Scenario(Model):
    schema_: Literal["orchados.sim_scenario/1"] = Field(SCENARIO_SCHEMA, alias="schema")
    scenario_id: str  # first 16 hex of the hash of every other field
    name: str | None = None
    scene_id: str
    scene_kind: Literal["scan", "derived"]
    season: Season
    variation: Variation
    task: Task
    scoring_version: str = SCORING_VERSION

    model_config = {"extra": "forbid", "populate_by_name": True}

    def content_id(self) -> str:
        body = self.model_dump(mode="json", by_alias=True, exclude={"scenario_id"})
        return hash_object(body)[:16]

    @classmethod
    def build(cls, **fields) -> Scenario:
        """A scenario whose scenario_id is computed from the other fields."""
        fields.pop("scenario_id", None)
        s = cls.model_validate({**fields, "scenario_id": "0" * 16})
        s.scenario_id = s.content_id()
        return s

    @model_validator(mode="after")
    def _id_shape(self) -> Scenario:
        if not re.fullmatch(r"[0-9a-f]{16}", self.scenario_id):
            raise ValueError("scenario_id must be 16 hex characters")
        return self


def read_scenario(path: Path) -> Scenario:
    s = read_model(Scenario, Path(path))
    if s.scenario_id != s.content_id():
        raise ValueError(f"{path}: scenario_id does not match its content (edited by hand?)")
    return s


def write_scenario(s: Scenario, path: Path) -> Path:
    return write_model(s, Path(path))
