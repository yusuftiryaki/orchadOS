"""Ground physics of a field run per surface class: ``field-physics-v1``.

The run (``run.FieldRun``) is cut into segments of ``segment_s``. A segment is used
only when every input is there and the robot drives straight at a steady speed;
otherwise it is skipped with one reason, checked in this order:

- ``missing_data``: a wheel speed is missing;
- ``gnss``: no PPK fix (or no position) somewhere in the segment;
- ``slow``: mean wheel speed below ``min_wheel_mps`` (standing still, creeping);
- ``turning``: wheel yaw rate above ``max_yaw_rate``;
- ``accelerating``: wheel speed changes faster than ``steady_accel_mps2``;
- ``outside_zones``: the segment's midpoint is in no surface zone.

Nothing is divided by a speed below ``min_wheel_mps`` (wheel) or by a ground speed of
a high-slip segment. Per used segment (docs/simulasyon-sahneleri.md §6):

- slip = 1 - v_ground / v_wheel (v_ground from the PPK positions);
- traction force F = η (P - P_idle) / v_wheel;
- slope θ along the path from the trajectory height (line fit over ±1.5 s);
- rolling resistance Crr = (F - m a - m g sin θ) / (m g cos θ), only below 0.2 slip;
- above 0.2 slip the wheels spin: F / (m g cos θ) is the traction ratio (≈ mu);
- roughness: RMS of the vertical displacement from double-integrating the IMU's
  vertical acceleration, band-passed to ``rough_band_hz`` in the frequency domain
  (over each gap-free IMU block, at the IMU's own rate);
- energy per metre: P / v_ground (below 0.2 slip);
- pitch bias: IMU pitch - θ (mounting error of the IMU, or a slope the trajectory
  does not see).

Per class: medians (p50), p90 of slip, IQR of Crr. Jams come from the robot's jam
events and from detection (wheels above ``jam_wheel_mps``, ground below
``jam_ground_mps`` for ``jam_min_s``); a detected jam that overlaps an event is the
same jam and is reported once, as the event, starting when the ground stopped.
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Literal

import numpy as np
from pydantic import Field

from ..models import Model, read_model, write_model
from ..sim.materials import SurfaceClass, SurfaceState
from . import METHOD
from .models import RobotProfile, Zone, surface_at
from .run import FieldRun

G = 9.81
HIGH_SLIP = 0.2
SLOPE_WINDOW_S = 1.5  # half width of the height line fit
REASONS = ("missing_data", "gnss", "slow", "turning", "accelerating", "outside_zones")


class FieldParams(Model):
    segment_s: float = 1.0
    min_wheel_mps: float = 0.2
    max_yaw_rate: float = 0.2  # rad/s
    steady_accel_mps2: float = 0.15
    jam_wheel_mps: float = 0.3
    jam_ground_mps: float = 0.05
    jam_min_s: float = 2.0
    rough_band_hz: tuple[float, float] = (0.5, 15.0)


class ClassStats(Model):
    n: int  # used segments
    slip_p50: float | None
    slip_p90: float | None
    n_rolling: int  # segments behind the rolling resistance (power present, low slip)
    rolling_resistance_p50: float | None
    rolling_resistance_iqr: float | None
    n_roughness: int
    roughness_rms_m_p50: float | None
    energy_wh_per_m_p50: float | None
    n_high_slip: int
    traction_ratio_at_high_slip_p50: float | None  # segments with slip > 0.2
    pitch_bias_deg_p50: float | None


class Jam(Model):
    t_gps_ns: int
    x: float
    y: float
    duration_s: float
    source: Literal["event", "detected"]


class FieldPhysics(Model):
    schema_: Literal["orchados.field_physics/1"] = Field("orchados.field_physics/1", alias="schema")
    method: Literal["field-physics-v1"] = METHOD
    session_id: str
    robot_model: str
    state: SurfaceState
    origin: tuple[float, float, float]  # local frame of the jam positions
    params: FieldParams
    segments_total: int
    segments_used: int
    skipped: dict[str, int]
    classes: dict[SurfaceClass, ClassStats]
    jams: list[Jam]
    warnings: list[str] = Field(default_factory=list)

    model_config = {"extra": "forbid", "populate_by_name": True}


# --- roughness -----------------------------------------------------------------------


def _displacement(t_ns: np.ndarray, az: np.ndarray, band: tuple[float, float]):
    """Vertical displacement from acceleration, per gap-free block, in the frequency
    domain: X(f) = -A(f) / (2πf)² inside the band, 0 outside."""
    out = np.full(az.shape, np.nan)
    if len(t_ns) < 4:
        return out
    dt = np.diff(t_ns) / 1e9
    nominal = float(np.median(dt))
    breaks = np.flatnonzero(dt > 3 * nominal) + 1
    for block in np.split(np.arange(len(t_ns)), breaks):
        if len(block) * nominal < 2.0 / band[0]:
            continue  # too short to resolve the band's low end
        a = az[block] - az[block].mean()
        spec = np.fft.rfft(a)
        f = np.fft.rfftfreq(len(a), d=nominal)
        inband = (f >= band[0]) & (f <= band[1])
        h = np.zeros_like(f)
        h[inband] = -1.0 / (2 * np.pi * f[inband]) ** 2
        out[block] = np.fft.irfft(spec * h, len(a))
    return out


# --- segments ------------------------------------------------------------------------


def _fit_slope(u: np.ndarray, v: np.ndarray) -> float:
    ok = np.isfinite(u) & np.isfinite(v)
    if ok.sum() < 3:
        return math.nan
    uu, vv = u[ok], v[ok]
    du = uu - uu.mean()
    den = float((du * du).sum())
    if den <= 0:
        return math.nan
    return float((du * (vv - vv.mean())).sum() / den)


def segment_table(
    fr: FieldRun,
    robot: RobotProfile,
    surfaces: list[Zone] | str,
    p: FieldParams,
) -> dict[str, np.ndarray]:
    """One row per segment: times, place, surface, skip reason ("" = used), values."""
    n_grid = len(fr.t_gps_ns)
    t = fr.t_s
    dt = float(np.median(np.diff(t))) if n_grid > 1 else 0.1
    k = max(2, int(round(p.segment_s / dt)))
    n_seg = n_grid // k
    m, eta = robot.mass_kg, robot.drivetrain_efficiency
    v_wheel = fr.v_wheel
    yaw = fr.yaw_rate
    disp = _displacement(fr.imu_t_gps_ns, fr.imu_accel_z, p.rough_band_hz)
    imu_rate = (
        (len(fr.imu_t_gps_ns) - 1) / ((fr.imu_t_gps_ns[-1] - fr.imu_t_gps_ns[0]) / 1e9)
        if len(fr.imu_t_gps_ns) > 1
        else 0.0
    )
    half_w = int(round(SLOPE_WINDOW_S / dt))

    cols: dict[str, list] = {
        c: []
        for c in (
            "t0_s",
            "t_gps_ns",
            "x",
            "y",
            "surface",
            "reason",
            "v_wheel",
            "v_ground",
            "slip",
            "rolling_resistance",
            "traction_ratio",
            "roughness_rms_m",
            "energy_wh_per_m",
            "pitch_bias_deg",
        )
    }
    if isinstance(surfaces, str):
        seg_surface = None
    else:
        mid = np.arange(n_seg) * k + k // 2
        seg_surface = surface_at(surfaces, fr.x[mid], fr.y[mid]) if n_seg else []

    for s in range(n_seg):
        i0, i1 = s * k, (s + 1) * k
        sl = slice(i0, i1)
        im = i0 + k // 2
        surf = surfaces if isinstance(surfaces, str) else seg_surface[s]
        row = dict.fromkeys(cols, math.nan)
        row.update(
            t0_s=float(t[i0]),
            t_gps_ns=int(fr.t_gps_ns[i0]),
            x=float(fr.x[im]),
            y=float(fr.y[im]),
            surface=surf,
            reason="",
        )
        vw = v_wheel[sl]
        if not np.isfinite(vw).all():
            row["reason"] = "missing_data"
        elif not (
            fr.gnss_ok[sl].all()
            and np.isfinite(fr.x[sl]).all()
            and np.isfinite(fr.v_ground[sl]).all()
        ):
            row["reason"] = "gnss"
        elif float(vw.mean()) < p.min_wheel_mps:
            row["reason"] = "slow"
        elif float(np.abs(yaw[sl]).max()) > p.max_yaw_rate:
            row["reason"] = "turning"
        elif abs(_fit_slope(t[sl], vw)) > p.steady_accel_mps2:
            row["reason"] = "accelerating"
        elif surf is None:
            row["reason"] = "outside_zones"
        if row["reason"]:
            for c in cols:
                cols[c].append(row[c])
            continue

        v_w = float(vw.mean())  # >= min_wheel_mps
        v_g = float(fr.v_ground[sl].mean())
        slip = 1.0 - v_g / v_w
        row.update(v_wheel=v_w, v_ground=v_g, slip=slip)

        # Slope along the path: heights against the position along the heading.
        a, b = max(0, im - half_w), min(n_grid, im + half_w + 1)
        h = float(fr.heading[im])
        u = (fr.x[a:b] - fr.x[im]) * math.cos(h) + (fr.y[a:b] - fr.y[im]) * math.sin(h)
        grade = _fit_slope(u, fr.z[a:b])
        spread = float(np.nanmax(u) - np.nanmin(u)) if np.isfinite(u).any() else 0.0
        theta = math.atan(grade) if math.isfinite(grade) and spread >= 0.5 else math.nan

        pw = fr.power_w[sl]
        if np.isfinite(pw).all() and math.isfinite(theta):
            force = eta * (float(pw.mean()) - robot.idle_power_w) / v_w
            normal = m * G * math.cos(theta)
            if slip > HIGH_SLIP:
                row["traction_ratio"] = force / normal
            else:
                acc = _fit_slope(t[sl], vw)
                row["rolling_resistance"] = (force - m * acc - m * G * math.sin(theta)) / normal
                row["energy_wh_per_m"] = float(pw.mean()) / (3600.0 * v_g)

        ip = fr.pitch[sl]
        if np.isfinite(ip).all() and math.isfinite(theta):
            row["pitch_bias_deg"] = math.degrees(float(ip.mean()) - theta)

        if imu_rate > 0:
            t_lo, t_hi = int(fr.t_gps_ns[i0]), int(fr.t_gps_ns[i0]) + int(p.segment_s * 1e9)
            j0, j1 = np.searchsorted(fr.imu_t_gps_ns, [t_lo, t_hi])
            d = disp[j0:j1]
            if len(d) >= 0.8 * imu_rate * p.segment_s and np.isfinite(d).all():
                row["roughness_rms_m"] = float(np.sqrt(np.mean(d * d)))

        for c in cols:
            cols[c].append(row[c])

    out = {
        c: np.asarray(v, dtype=object if c in ("surface", "reason") else None)
        for c, v in cols.items()
    }
    out["used"] = np.asarray([r == "" for r in cols["reason"]], dtype=bool)
    return out


# --- statistics ----------------------------------------------------------------------


def _q(v: np.ndarray, q: float) -> float | None:
    v = v[np.isfinite(v)]
    return float(np.quantile(v, q)) if len(v) else None


def _class_stats(seg: dict[str, np.ndarray], mask: np.ndarray) -> ClassStats:
    def col(name):
        return np.asarray(seg[name][mask], dtype=float)

    slip, crr, rough = col("slip"), col("rolling_resistance"), col("roughness_rms_m")
    trac, energy, bias = col("traction_ratio"), col("energy_wh_per_m"), col("pitch_bias_deg")
    q1, q3 = _q(crr, 0.25), _q(crr, 0.75)
    return ClassStats(
        n=int(mask.sum()),
        slip_p50=_q(slip, 0.5),
        slip_p90=_q(slip, 0.9),
        n_rolling=int(np.isfinite(crr).sum()),
        rolling_resistance_p50=_q(crr, 0.5),
        rolling_resistance_iqr=None if q1 is None else q3 - q1,
        n_roughness=int(np.isfinite(rough).sum()),
        roughness_rms_m_p50=_q(rough, 0.5),
        energy_wh_per_m_p50=_q(energy, 0.5),
        n_high_slip=int(np.isfinite(trac).sum()),
        traction_ratio_at_high_slip_p50=_q(trac, 0.5),
        pitch_bias_deg_p50=_q(bias, 0.5),
    )


def _runs(mask: np.ndarray) -> list[tuple[int, int]]:
    """[start, end) index ranges where mask is true."""
    d = np.diff(np.concatenate([[0], mask.astype(np.int8), [0]]))
    return list(zip(np.flatnonzero(d == 1), np.flatnonzero(d == -1), strict=True))


def _jams(fr: FieldRun, p: FieldParams) -> list[Jam]:
    t = fr.t_s
    dt = float(np.median(np.diff(t))) if len(t) > 1 else 0.1

    def place(ts: float) -> tuple[float, float]:
        ok = np.isfinite(fr.x) & np.isfinite(fr.y)
        if not ok.any():
            return math.nan, math.nan
        return float(np.interp(ts, t[ok], fr.x[ok])), float(np.interp(ts, t[ok], fr.y[ok]))

    found: list[tuple[float, float, str]] = []  # (start s, end s, source)
    start = None
    for e in sorted((e for e in fr.events if e.type == "jam"), key=lambda e: e.t_s):
        state = e.data.get("state")
        if state == "start" and start is None:
            start = e.t_s
        elif state == "end" and start is not None:
            found.append((start, e.t_s, "event"))
            start = None
    if start is not None:
        found.append((start, float(t[-1]), "event"))

    vw, vg = fr.v_wheel, fr.v_ground
    ok = np.isfinite(vw) & np.isfinite(vg) & fr.gnss_ok
    stuck = np.zeros(len(t), dtype=bool)
    stuck[ok] = (vw[ok] > p.jam_wheel_mps) & (vg[ok] < p.jam_ground_mps)
    merged: list[list[int]] = []
    for a, b in _runs(stuck):
        if merged and (a - merged[-1][1]) * dt < 0.5:
            merged[-1][1] = b
        else:
            merged.append([a, b])
    for a, b in merged:
        ta, tb = float(t[a]), float(t[b - 1]) + dt
        if tb - ta < p.jam_min_s:
            continue
        # The robot reports a jam late (its monitor waits); a detected stop that
        # overlaps an event is the same jam: it starts when the ground stopped.
        for i, (e0, e1, src) in enumerate(found):
            if src == "event" and ta <= e1 + 2.0 and tb >= e0 - 2.0:
                found[i] = (min(e0, ta), max(e1, tb), "event")
                break
        else:
            found.append((ta, tb, "detected"))

    jams = []
    t0_ns = int(fr.t_gps_ns[0])
    for a, b, src in sorted(found):
        x, y = place(a)
        jams.append(
            Jam(
                t_gps_ns=t0_ns + int(round(a * 1e9)),
                x=x,
                y=y,
                duration_s=round(b - a, 3),
                source=src,
            )
        )
    return jams


def extract(
    fr: FieldRun,
    robot: RobotProfile,
    surfaces: list[Zone] | SurfaceClass,
    state: SurfaceState,
    p: FieldParams,
) -> FieldPhysics:
    """Per-class physics of the run; surfaces = zones in the run's frame, or one class."""
    seg = segment_table(fr, robot, surfaces, p)
    reasons = seg["reason"]
    skipped = {r: int(sum(1 for x in reasons if x == r)) for r in REASONS}
    used = seg["used"]
    classes: dict[str, ClassStats] = {}
    for surf in sorted({s for s, u in zip(seg["surface"], used, strict=True) if u}):
        mask = used & np.asarray([s == surf for s in seg["surface"]], dtype=bool)
        classes[surf] = _class_stats(seg, mask)
    return FieldPhysics(
        session_id=fr.session_id,
        robot_model=robot.robot_model,
        state=state,
        origin=fr.origin,
        params=p,
        segments_total=len(reasons),
        segments_used=int(used.sum()),
        skipped=skipped,
        classes=classes,
        jams=_jams(fr, p),
        warnings=list(fr.warnings),
    )


def write_physics(fp: FieldPhysics, path: Path) -> Path:
    return write_model(fp, Path(path))


def read_physics(path: Path) -> FieldPhysics:
    return read_model(FieldPhysics, Path(path))
