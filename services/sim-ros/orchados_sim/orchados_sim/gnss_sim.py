"""``gnss-sim-v1``: the GNSS error model of orchadOS scenarios, without ROS.

This is a copy of ``GnssModel`` in the orchadOS pipeline
(``services/pipeline/src/orchados_pipeline/sim/conditions.py``), kept here so this
package needs nothing but numpy. The pipeline's test suite
(``tests/sim/test_sim_ros_parity.py``) runs both with the same seeds and fails if
they ever differ, and checks that ``data/gnss-sim-v1.json`` equals the pipeline's.

The position a robot's stack sees = ground truth + an error that depends on the
scenario's GNSS mode, the run time and where the robot stands:

- ``rtk_fixed``: white noise ``fixed_sigma_m`` per axis, quality ``fixed``.
- ``rtk_lost`` inside the scenario's ``gnss_window_s`` [t0, t1): quality ``float``;
  a bias moving at ``float_drift_mps`` in a slowly turning direction, clipped to
  ``float_cap_m``, plus white noise ``float_sigma_m``. Outside the window as
  rtk_fixed.
- ``canopy_degraded`` while within a crown radius of a trunk: quality ``degraded``,
  white noise ``canopy_sigma_m`` plus multipath jumps. Elsewhere as rtk_fixed.

Seeded from the scenario id, so the error sequence is reproducible for the same
sequence of (time, position) steps.
"""

from __future__ import annotations

import json
import math
from importlib.resources import files
from pathlib import Path

import numpy as np

GNSS_SIM_VERSION = "gnss-sim-v1"
_PARAM_KEYS = (
    "fixed_sigma_m",
    "float_sigma_m",
    "float_drift_mps",
    "float_drift_turn_rad_per_sqrt_s",
    "float_cap_m",
    "canopy_sigma_m",
    "default_crown_radius_m",
    "multipath_rate_per_s",
    "multipath_jump_m",
    "multipath_duration_s",
)


class GnssParams:
    def __init__(self, body: dict):
        self.version = str(body["version"])
        self.notes = list(body.get("notes", []))
        for k in _PARAM_KEYS:
            v = float(body[k])
            if v < 0:
                raise ValueError(f"{k} must be >= 0")
            setattr(self, k, v)


def load_gnss_params(path: Path | None = None) -> GnssParams:
    if path is None:
        text = (files(__package__) / "data" / f"{GNSS_SIM_VERSION}.json").read_text("utf-8")
    else:
        text = Path(path).read_text("utf-8")
    return GnssParams(json.loads(text))


def scenario_seed(scenario_id: str) -> int:
    """A 32-bit seed from a scenario id (16 hex characters)."""
    return int(scenario_id, 16) % (2**32)


def crown_discs(trees: list[dict], default_radius_m: float) -> np.ndarray:
    """(n, 3) array of (x, y, radius) per tree of ``scene.json``."""
    rows = [
        (
            float(t["x"]),
            float(t["y"]),
            float(t["crown"]["diameter_m"]) / 2 if t.get("crown") else default_radius_m,
        )
        for t in trees
    ]
    return np.asarray(rows, dtype=float).reshape(-1, 3)


def under_canopy(discs: np.ndarray, x: float, y: float) -> bool:
    if not len(discs):
        return False
    d = np.hypot(discs[:, 0] - x, discs[:, 1] - y)
    return bool((d <= discs[:, 2]).any())


def in_window(t: float, window) -> bool:
    return window is not None and window[0] <= t < window[1]


def link_up(t: float, drops) -> bool:
    """False inside any drop window [t0, t1)."""
    return not any(t0 <= t < t1 for t0, t1 in drops)


class GnssModel:
    """``step(t, x, y)`` -> (est_x, est_y, quality); ``t`` non-decreasing run time."""

    def __init__(self, mode: str, params: GnssParams, seed: int, window=None, discs=None):
        if mode not in ("rtk_fixed", "rtk_lost", "canopy_degraded"):
            raise ValueError(f"unknown GNSS mode {mode!r}")
        self.mode = mode
        self.p = params
        self.window = tuple(window) if window is not None else None
        self.discs = np.empty((0, 3)) if discs is None else discs
        self.rng = np.random.default_rng(seed)
        self._t: float | None = None
        self._bias = np.zeros(2)
        self._heading = 0.0
        self._was_float = False
        self._jump = np.zeros(2)
        self._jump_until = -math.inf

    @classmethod
    def for_scenario(cls, scenario: dict, trees: list[dict], params: GnssParams | None = None):
        p = params or load_gnss_params()
        v = scenario["variation"]
        return cls(
            v.get("gnss", "rtk_fixed"),
            p,
            scenario_seed(scenario["scenario_id"]),
            window=v.get("gnss_window_s"),
            discs=crown_discs(trees, p.default_crown_radius_m),
        )

    def quality(self, t: float, x: float, y: float) -> str:
        if self.mode == "rtk_lost" and in_window(t, self.window):
            return "float"
        if self.mode == "canopy_degraded" and under_canopy(self.discs, x, y):
            return "degraded"
        return "fixed"

    def step(self, t: float, x: float, y: float) -> tuple[float, float, str]:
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

    def sigma_m(self, quality: str) -> float:
        """1-sigma horizontal error per axis to put in a covariance (white noise part;
        for ``float`` the bias cap is added, for ``degraded`` the multipath jump)."""
        if quality == "float":
            return self.p.float_sigma_m + self.p.float_cap_m
        if quality == "degraded":
            return self.p.canopy_sigma_m + self.p.multipath_jump_m
        return self.p.fixed_sigma_m
