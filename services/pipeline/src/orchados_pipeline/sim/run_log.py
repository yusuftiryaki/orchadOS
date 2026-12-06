"""A robot run, simulated or in the field: ``orchados.sim_run/1`` (docs/arayuzler.md).

Scoring (``orchados-pipeline scenario score``) and validation
(``orchados-pipeline field validate``) both read this one format, so a Gazebo run
and a MARABA-I field run are compared like for like.

Samples are columnar and share one time base ``t_s`` (seconds from the run's
start, increasing). Positions are in the scene's local frame (metres, x east,
y north); ``yaw_rad`` is counter-clockwise from east. Optional columns are
absent (None) or as long as ``t_s``.

``x``, ``y`` are always the true position (simulation ground truth, PPK in the
field). A harness that applies a scenario's GNSS conditions writes the position
its controller saw as ``est_x``, ``est_y`` and the fix quality as
``gnss_quality`` (``fixed``, ``float``, ``degraded``). These columns and the
``gnss_degraded`` / ``gnss_restored`` events were added to ``orchados.sim_run/1``
without a schema change: older run files load unchanged.
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Literal

import numpy as np
from pydantic import Field, model_validator

from ..models import Model, read_model, write_model

EventType = Literal[
    "contact",  # data: {"with": "trunk:<tree_id>" | "crown:<tree_id>" | "obstacle:<id>"}
    "jam",  # data: {"state": "start" | "end"}
    "estop",
    "link_lost",
    "link_restored",
    "stop",  # the robot stack decided to stop; data: {"reason": ...}
    "gnss_degraded",  # fix quality left "fixed"; data: {"quality": "float" | "degraded"}
    "gnss_restored",  # fix quality back to "fixed"
]
GnssQuality = Literal["fixed", "float", "degraded"]


class RunEvent(Model):
    t_s: float
    type: EventType
    data: dict = Field(default_factory=dict)


class RunSamples(Model):
    t_s: list[float]
    x: list[float]
    y: list[float]
    z: list[float] | None = None
    yaw_rad: list[float] | None = None
    v_ground_mps: list[float] | None = None  # true (sim) or PPK (field) ground speed
    v_wheel_mps: list[float] | None = None  # mean of the wheel speeds x wheel radius
    power_w: list[float] | None = None  # electrical power drawn
    accel_z_mps2: list[float] | None = None  # vertical acceleration, gravity removed
    tool_on: list[bool] | None = None  # cutting head / sprayer working
    est_x: list[float] | None = None  # position the controller steered on (GNSS estimate)
    est_y: list[float] | None = None
    gnss_quality: list[GnssQuality] | None = None

    @model_validator(mode="after")
    def _same_length(self) -> RunSamples:
        n = len(self.t_s)
        for name in type(self).model_fields:
            col = getattr(self, name)
            if col is not None and len(col) != n:
                raise ValueError(f"samples.{name}: {len(col)} values, t_s has {n}")
        if n and any(b <= a for a, b in zip(self.t_s, self.t_s[1:], strict=False)):
            raise ValueError("samples.t_s must increase strictly")
        return self

    def array(self, name: str) -> np.ndarray:
        col = getattr(self, name)
        if col is None:
            raise KeyError(f"samples.{name} is not in this run")
        return np.asarray(col, dtype=float)


class SimRun(Model):
    schema_: Literal["orchados.sim_run/1"] = Field("orchados.sim_run/1", alias="schema")
    run_id: str
    source: Literal["gazebo", "isaac", "field", "other"]
    robot_model: str  # e.g. "maraba-i" or "probe_robot"
    scene_id: str | None = None
    scenario_id: str | None = None
    session_id: str | None = None  # field runs: the scan session
    tool_width_m: float | None = None
    samples: RunSamples
    events: list[RunEvent] = Field(default_factory=list)
    notes: list[str] = Field(default_factory=list)

    model_config = {"extra": "forbid", "populate_by_name": True}

    @property
    def duration_s(self) -> float:
        t = self.samples.t_s
        return t[-1] - t[0] if len(t) > 1 else 0.0

    def path_length_m(self) -> float:
        x, y = self.samples.array("x"), self.samples.array("y")
        return float(np.hypot(np.diff(x), np.diff(y)).sum())


def read_run(path: Path) -> SimRun:
    return read_model(SimRun, Path(path))


def write_run(run: SimRun, path: Path) -> Path:
    for v in run.samples.t_s:
        if not math.isfinite(v):
            raise ValueError("samples.t_s has a non-finite value")
    return write_model(run, Path(path))
