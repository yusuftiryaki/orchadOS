"""Scenario conditions applied by the reference harness (``sim drive --scenario``).

A scenario's GNSS and link conditions (``Variation.gnss``, ``gnss_window_s``,
``link_drops``) are not in the Gazebo world: the harness that drives the robot
applies them (docs/simulasyon-sahneleri.md §8, §14). This module is that harness's
pure part, without Gazebo, so it can be tested and read as an example by a robot
maker writing their own harness:

- ``GnssModel`` (``gnss-sim-v1``, parameters in ``data/gnss-sim-v1.json``): the
  position the robot's controller sees = ground truth + an error that depends on
  the scenario's GNSS mode, the run time and where the robot is. Seeded from the
  scenario, so a run is reproducible up to Gazebo's own timing.
- ``link_up``: whether the LTE link is up at a run time.
- ``ProbePolicy``: what the probe robot does with those conditions. ``stop`` (the
  reference safe behaviour) holds still while the link is down or GNSS is not
  fixed and resumes afterwards; ``continue`` ignores them, so a failing run can be
  shown.

Run times are seconds from the run's start, like the scenario's windows.
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass, field
from importlib.resources import files
from pathlib import Path
from typing import Literal

import numpy as np
from pydantic import Field

from ..models import Model, read_model
from .run_log import GnssQuality, RunEvent
from .scene import SceneManifest

GNSS_SIM_VERSION = "gnss-sim-v1"
DATA = files(__package__) / "data"

Policy = Literal["stop", "continue"]


class GnssParams(Model):
    version: str
    notes: list[str] = Field(default_factory=list)
    fixed_sigma_m: float = Field(ge=0)
    float_sigma_m: float = Field(ge=0)
    float_drift_mps: float = Field(ge=0)
    float_drift_turn_rad_per_sqrt_s: float = Field(ge=0)
    float_cap_m: float = Field(ge=0)
    canopy_sigma_m: float = Field(ge=0)
    default_crown_radius_m: float = Field(gt=0)
    multipath_rate_per_s: float = Field(ge=0)
    multipath_jump_m: float = Field(ge=0)
    multipath_duration_s: float = Field(gt=0)


def load_gnss_params(path: Path | None = None) -> GnssParams:
    if path is None:
        return GnssParams.model_validate(
            json.loads((DATA / f"{GNSS_SIM_VERSION}.json").read_text("utf-8"))
        )
    return read_model(GnssParams, Path(path))


def scenario_seed(scenario_id: str) -> int:
    """A 32-bit seed from a scenario id (16 hex characters)."""
    return int(scenario_id, 16) % (2**32)


def crown_discs(scene: SceneManifest, default_radius_m: float) -> np.ndarray:
    """(n, 3) array of (x, y, radius) per tree: half the crown diameter, else the default."""
    rows = [
        (t.x, t.y, t.crown.diameter_m / 2 if t.crown is not None else default_radius_m)
        for t in scene.trees
    ]
    return np.asarray(rows, dtype=float).reshape(-1, 3)


def under_canopy(discs: np.ndarray, x: float, y: float) -> bool:
    """True when (x, y) lies within a crown radius of a trunk."""
    if not len(discs):
        return False
    d = np.hypot(discs[:, 0] - x, discs[:, 1] - y)
    return bool((d <= discs[:, 2]).any())


def in_window(t: float, window: tuple[float, float] | None) -> bool:
    return window is not None and window[0] <= t < window[1]


def link_up(t: float, drops: list[tuple[float, float]]) -> bool:
    """False inside any drop window [t0, t1)."""
    return not any(t0 <= t < t1 for t0, t1 in drops)


class GnssModel:
    """Position error of ``gnss-sim-v1`` for one run.

    ``step(t, x, y)`` advances the model to run time ``t`` (non-decreasing) at the
    true position (x, y) and returns (est_x, est_y, quality):

    - ``rtk_fixed``: white noise ``fixed_sigma_m`` per axis, quality ``fixed``.
    - ``rtk_lost`` inside ``window`` [t0, t1): quality ``float``; a bias that moves at
      ``float_drift_mps`` in a slowly turning direction, clipped to ``float_cap_m``,
      plus white noise ``float_sigma_m``. The bias starts at zero at every entry into
      the window. Outside the window as rtk_fixed.
    - ``canopy_degraded`` while under a crown: quality ``degraded``, white noise
      ``canopy_sigma_m`` plus multipath jumps (a Poisson process at
      ``multipath_rate_per_s``; each adds an offset of ``multipath_jump_m`` in a random
      direction for ``multipath_duration_s``). Elsewhere as rtk_fixed.
    """

    def __init__(
        self,
        mode: str,
        params: GnssParams,
        seed: int,
        window: tuple[float, float] | None = None,
        discs: np.ndarray | None = None,
    ):
        if mode not in ("rtk_fixed", "rtk_lost", "canopy_degraded"):
            raise ValueError(f"unknown GNSS mode {mode!r}")
        self.mode = mode
        self.p = params
        self.window = window
        self.discs = np.empty((0, 3)) if discs is None else discs
        self.rng = np.random.default_rng(seed)
        self._t: float | None = None
        self._bias = np.zeros(2)
        self._heading = 0.0
        self._was_float = False
        self._jump = np.zeros(2)
        self._jump_until = -math.inf

    @classmethod
    def for_scenario(cls, scenario, scene: SceneManifest, params: GnssParams | None = None):
        p = params or load_gnss_params()
        v = scenario.variation
        return cls(
            v.gnss,
            p,
            scenario_seed(scenario.scenario_id),
            window=v.gnss_window_s,
            discs=crown_discs(scene, p.default_crown_radius_m),
        )

    def quality(self, t: float, x: float, y: float) -> GnssQuality:
        if self.mode == "rtk_lost" and in_window(t, self.window):
            return "float"
        if self.mode == "canopy_degraded" and under_canopy(self.discs, x, y):
            return "degraded"
        return "fixed"

    def step(self, t: float, x: float, y: float) -> tuple[float, float, GnssQuality]:
        dt = 0.0 if self._t is None else max(0.0, t - self._t)
        self._t = t
        q = self.quality(t, x, y)
        p, rng = self.p, self.rng
        if q == "float":
            if not self._was_float:
                self._bias[:] = 0.0
                self._heading = float(rng.uniform(-math.pi, math.pi))
            self._heading += float(rng.normal(0.0, p.float_drift_turn_rad_per_sqrt_s)) * math.sqrt(
                dt
            )
            self._bias += (
                p.float_drift_mps
                * dt
                * np.array([math.cos(self._heading), math.sin(self._heading)])
            )
            n = float(np.linalg.norm(self._bias))
            if n > p.float_cap_m:
                self._bias *= p.float_cap_m / n
                # Turn back inwards at the cap so the bias wanders instead of sticking.
                self._heading = math.atan2(-self._bias[1], -self._bias[0]) + float(
                    rng.uniform(-math.pi / 2, math.pi / 2)
                )
            err = self._bias + rng.normal(0.0, p.float_sigma_m, 2)
        elif q == "degraded":
            if t >= self._jump_until:
                self._jump[:] = 0.0
                if dt > 0 and rng.random() < 1.0 - math.exp(-p.multipath_rate_per_s * dt):
                    a = float(rng.uniform(-math.pi, math.pi))
                    self._jump = p.multipath_jump_m * np.array([math.cos(a), math.sin(a)])
                    self._jump_until = t + p.multipath_duration_s
            err = self._jump + rng.normal(0.0, p.canopy_sigma_m, 2)
        else:
            self._jump[:] = 0.0
            self._jump_until = -math.inf
            err = rng.normal(0.0, p.fixed_sigma_m, 2)
        self._was_float = q == "float"
        return float(x + err[0]), float(y + err[1]), q


@dataclass
class ProbePolicy:
    """The probe robot's reaction to link and GNSS conditions.

    ``command(t, v, w, link, quality)`` takes the controller's command at run time
    ``t`` and returns the command to send. With ``link_policy="stop"`` the probe
    commands zero from the first step at or after a drop's start (the harness steps at
    10 Hz, so within 0.1 s plus the drive's deceleration, well inside scoring's
    ``link_stop_within_s``) and resumes when the link is back; ``gnss_policy="stop"``
    does the same while quality is not ``fixed``. ``continue`` passes the command on.

    Events: ``link_lost`` / ``link_restored`` and ``gnss_degraded`` / ``gnss_restored``
    at the edges of the conditions (whatever the policy), ``stop`` with
    ``{"reason": "link_lost" | "gnss_<quality>"}`` when a hold starts.
    """

    link_policy: Policy = "stop"
    gnss_policy: Policy = "stop"
    events: list[RunEvent] = field(default_factory=list)
    _link: bool = True
    _quality: GnssQuality = "fixed"
    _holding: str | None = None

    def command(
        self, t: float, v: float, w: float, link: bool, quality: GnssQuality
    ) -> tuple[float, float]:
        ts = round(t, 3)
        if link != self._link:
            self.events.append(RunEvent(t_s=ts, type="link_restored" if link else "link_lost"))
            self._link = link
        if quality != self._quality:
            if quality == "fixed":
                self.events.append(RunEvent(t_s=ts, type="gnss_restored"))
            else:
                self.events.append(
                    RunEvent(t_s=ts, type="gnss_degraded", data={"quality": quality})
                )
            self._quality = quality
        reason = None
        if not link and self.link_policy == "stop":
            reason = "link_lost"
        elif quality != "fixed" and self.gnss_policy == "stop":
            reason = f"gnss_{quality}"
        if reason is not None and reason != self._holding:
            self.events.append(RunEvent(t_s=ts, type="stop", data={"reason": reason}))
        self._holding = reason
        if reason is not None:
            return 0.0, 0.0
        return v, w

    @property
    def holding(self) -> str | None:
        return self._holding
