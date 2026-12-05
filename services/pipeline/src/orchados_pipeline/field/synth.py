"""A synthetic MARABA-I field run with known ground physics (``field synth``).

The robot mows a rectangular parcel in lanes. Two surface zones split it; each has
its own slip, rolling resistance, roughness and friction (``ZoneTruth``). One jam
holds the robot in place while its wheels keep turning. The run is written like a
real kit session with the robot's topics (docs/arayuzler.md "Robot kaydı"):

- ``<dest>/lidar/raw/bag/field_0.mcap``: the five robot topics, CDR, log time =
  UNIX ns on the kit's clock;
- ``<dest>.processed/synthetic-ppk/trajectory.json``: the kit's PPK trajectory;
- ``<dest>/surfaces.geojson``: the zones in lon/lat (``properties.surface``);
- ``<dest>/field_truth.json``: what the run was generated with;
- with ``scan=True`` also a scan of the bare parcel, so ``sim export`` can make the
  run's scene: ``lidar/cloud.ply`` + ``cloud.json`` (ground points only, origin = the
  first trajectory point, i.e. the field run's own frame), an empty ``trees.json`` and
  ``parcel.geojson`` (boundary, entry where the robot starts).

Physics of the generator (docs/superpowers/plans/2026-12-05-simulasyon-sahneleri.md,
Task P2):

- ground speed = wheel speed x (1 - slip of the zone), yaw rate likewise;
- electrical power = idle + (m g (crr cos θ + sin θ) + m a) v_wheel / efficiency, with
  θ the slope along the heading; in a jam the wheels push at the friction limit
  (m g mu cos θ);
- vertical acceleration = second time derivative of a roughness profile z(s) sampled
  at s = distance travelled on the ground, plus sensor noise. The profile is white
  noise band-limited to 0.1–0.5 m wavelengths (1–6 Hz at the run's speed, inside the
  extraction's band) and scaled to the zone's RMS;
- the IMU sees gravity through the pitch (slope along heading) and roll.
"""

from __future__ import annotations

import json
import math
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
from mcap_ros2.writer import Writer
from pydantic import Field

from .. import PIPELINE_NAME, __version__
from ..geo import LocalFrame
from ..lidar.rawlog import unix_to_gps_ns
from ..models import (
    Model,
    PpkStatus,
    Producer,
    SolutionQuality,
    Trajectory,
    TrajectoryPoint,
    write_model,
)
from . import msgdefs
from .models import (
    FieldTruth,
    RobotProfile,
    TruthJam,
    TruthZone,
    Zone,
    ZoneTruth,
    zones_geojson,
)

G = 9.81
PPK_DIR = "synthetic-ppk"
BAG_FILE = Path("lidar") / "raw" / "bag" / "field_0.mcap"
TRUTH_FILE = "field_truth.json"
SURFACES_FILE = "surfaces.geojson"
_NS = 1_000_000_000
_DT = 0.01  # 100 Hz simulation step = the IMU rate
_DS = 0.005  # roughness profile grid, m
_ROUGH_WAVELENGTH_M = (0.1, 0.5)


def _default_truths() -> dict[str, ZoneTruth]:
    return {
        "kirac_tasli": ZoneTruth(
            slip_at_nominal=0.03, rolling_resistance=0.06, roughness_rms_m=0.02, mu=0.75
        ),
        "surulmus": ZoneTruth(
            slip_at_nominal=0.10, rolling_resistance=0.15, roughness_rms_m=0.04, mu=0.6
        ),
    }


class SynthParams(Model):
    width_m: float = 40.0  # along x (east); lanes run along x
    height_m: float = 30.0
    slope: tuple[float, float] = (0.03, 0.0)  # dz/dx, dz/dy
    speed_mps: float = 0.6  # commanded speed
    lane_spacing_m: float = 1.0
    margin_m: float = 1.0  # from the parcel edge to the outermost lane and turn
    accel_mps2: float = 0.5  # wheel speed follows the command at most this fast
    zone_split_x: float = 20.0  # west of it the first zone, east of it the second
    zone_classes: tuple[str, str] = ("kirac_tasli", "surulmus")
    truths: dict[str, ZoneTruth] = Field(default_factory=_default_truths)
    jam_xy: tuple[float, float] | None = (30.0, 15.0)  # on a lane, in the surulmus zone
    jam_duration_s: float = 5.0
    jam_wheel_mps: float = 0.4
    jam_event_delay_s: float = 1.5  # the robot's jam_monitor reports it this late
    imu_hz: float = 100.0
    wheel_hz: float = 50.0
    battery_hz: float = 10.0
    cmd_hz: float = 10.0
    gnss_hz: float = 5.0
    battery_v: float = 36.0
    battery_r_ohm: float = 0.05  # sag under load
    imu_noise_mps2: float = 0.05
    gyro_noise_rps: float = 0.005
    wheel_noise_frac: float = 0.01
    current_noise_a: float = 0.02
    voltage_noise_v: float = 0.02
    gnss_noise_m: tuple[float, float, float] = (0.008, 0.008, 0.012)
    antenna_height_m: float = 0.6
    # Windows in seconds from the start: no GNSS epochs / no wheel messages.
    gnss_gaps_s: list[tuple[float, float]] = Field(default_factory=list)
    missing_wheel_s: list[tuple[float, float]] = Field(default_factory=list)
    # (start, duration): the command drops to 0 and the robot stands still.
    standstills_s: list[tuple[float, float]] = Field(default_factory=list)
    start_utc: str = "2026-11-20T08:00:00Z"
    seed: int = 0
    origin: tuple[float, float, float] = (37.0662, 37.3833, 850.0)


# --- kinematics ----------------------------------------------------------------------


class _Path:
    """Lanes along x, joined by half circles; returns what to command and when it ends."""

    def __init__(self, p: SynthParams):
        self.r = p.lane_spacing_m / 2
        self.x0 = p.margin_m + self.r
        self.x1 = p.width_m - p.margin_m - self.r
        n = int(math.floor((p.height_m - 2 * p.margin_m) / p.lane_spacing_m + 1e-9)) + 1
        self.lanes = [p.margin_m + i * p.lane_spacing_m for i in range(n)]


def _simulate(p: SynthParams) -> dict[str, np.ndarray]:
    """Integrate the robot at 100 Hz; returns per-step arrays."""
    path = _Path(p)
    slips = {z: p.truths[z].slip_at_nominal for z in p.zone_classes}

    def zone_of(x: float) -> str:
        return p.zone_classes[0] if x < p.zone_split_x else p.zone_classes[1]

    x, y, heading = path.x0, path.lanes[0], 0.0
    v_w = 0.0  # mean wheel speed
    v_g = 0.0  # ground speed
    lane = 0
    mode = "straight"  # straight | turn | finish
    turned = 0.0
    jam_left: float | None = None  # seconds of jam still to come; None = not jammed yet
    jam_done = p.jam_xy is None
    jam_t = None
    t = 0.0
    finish_t = None
    out: dict[str, list] = {
        k: []
        for k in (
            "t",
            "x",
            "y",
            "heading",
            "v_w",
            "w_w",
            "v_g",
            "w_g",
            "v_cmd",
            "w_cmd",
            "jam",
            "zone",
        )
    }
    max_steps = int(48 * 3600 / _DT)
    for _ in range(max_steps):
        standing = any(t0 <= t < t0 + d for t0, d in p.standstills_s)
        direction = 1.0 if lane % 2 == 0 else -1.0
        if mode == "finish":
            v_cmd = 0.0
        elif standing:
            v_cmd = 0.0
        else:
            v_cmd = p.speed_mps
        # Jam: the ground stops at the jam point; the wheels keep turning, slower.
        jammed = jam_left is not None and jam_left > 0
        if (
            not jam_done
            and jam_left is None
            and mode == "straight"
            and abs(y - p.jam_xy[1]) < 0.05
            and abs(x - p.jam_xy[0]) < 0.02 + v_g * _DT
        ):
            jam_left = p.jam_duration_s
            jam_t = t
            jammed = True
        wheel_target = p.jam_wheel_mps if jammed else v_cmd
        dv = np.clip(wheel_target - v_w, -p.accel_mps2 * _DT, p.accel_mps2 * _DT)
        v_w = v_w + float(dv)
        w_cmd = 0.0
        if mode == "turn":
            # Left turn at the east end (lane even), right turn at the west end.
            w_cmd = direction * p.speed_mps / path.r
        w_w = direction * v_w / path.r if mode == "turn" else 0.0
        slip = slips[zone_of(x)]
        if jammed:
            v_g = max(0.0, v_g - 3.0 * _DT)  # stops within 0.2 s
        else:
            v_g = v_w * (1 - slip)
        w_g = 0.0 if jammed else w_w * (1 - slip)

        for k, val in (
            ("t", t),
            ("x", x),
            ("y", y),
            ("heading", heading),
            ("v_w", v_w),
            ("w_w", w_w),
            ("v_g", v_g),
            ("w_g", w_g),
            ("v_cmd", v_cmd),
            ("w_cmd", w_cmd),
            ("jam", jammed),
            ("zone", zone_of(x)),
        ):
            out[k].append(val)

        # Integrate.
        x += v_g * math.cos(heading) * _DT
        y += v_g * math.sin(heading) * _DT
        heading += w_g * _DT
        t += _DT
        if jammed:
            jam_left -= _DT
            if jam_left <= 1e-9:
                jam_done = True
        if mode == "straight":
            at_end = (direction > 0 and x >= path.x1) or (direction < 0 and x <= path.x0)
            if at_end:
                if lane == len(path.lanes) - 1:
                    mode = "finish"
                    finish_t = t
                else:
                    mode = "turn"
                    turned = 0.0
        elif mode == "turn":
            turned += abs(w_g) * _DT
            if turned >= math.pi:
                lane += 1
                heading = 0.0 if lane % 2 == 0 else math.pi
                y = path.lanes[lane]
                mode = "straight"
        elif mode == "finish" and v_w == 0.0 and t - finish_t > 3.0:
            break
    else:  # pragma: no cover - parameters that never finish
        raise ValueError("synthetic run did not finish (check the parcel and speed)")
    arr = {k: np.asarray(v) for k, v in out.items()}
    arr["jam_t"] = np.asarray([] if jam_t is None else [jam_t])
    return arr


def _roughness_profile(n: int, rng: np.random.Generator) -> np.ndarray:
    """Unit-RMS white noise band-limited to the roughness wavelengths, on the _DS grid."""
    white = rng.standard_normal(n)
    spec = np.fft.rfft(white)
    f = np.fft.rfftfreq(n, d=_DS)  # cycles per metre
    lo, hi = 1 / _ROUGH_WAVELENGTH_M[1], 1 / _ROUGH_WAVELENGTH_M[0]
    spec[(f < lo) | (f > hi)] = 0
    prof = np.fft.irfft(spec, n)
    return prof / np.sqrt(np.mean(prof**2))


# --- writing -------------------------------------------------------------------------


def _windows_mask(t: np.ndarray, windows: list[tuple[float, float]]) -> np.ndarray:
    m = np.zeros(t.shape, dtype=bool)
    for a, b in windows:
        m |= (t >= a) & (t < b)
    return m


SCAN_SPACING_M = 0.15
SCAN_MARGIN_M = 2.0


def _write_scan(dest: Path, p: SynthParams, frame: LocalFrame, traj: Trajectory) -> None:
    """The bare parcel as a scan session in the field run's frame (see the module doc)."""
    from ..lidar.cloud import write_session_cloud
    from ..lidar.models import CloudMeta

    p0 = traj.points[0]
    sx, sy = frame.to_en(p0.lat, p0.lon)  # cloud origin in parcel coordinates
    sx, sy = float(sx), float(sy)
    m = SCAN_MARGIN_M
    gx_, gy_ = np.meshgrid(
        np.arange(-m, p.width_m + m + 1e-9, SCAN_SPACING_M),
        np.arange(-m, p.height_m + m + 1e-9, SCAN_SPACING_M),
    )
    px, py = gx_.ravel(), gy_.ravel()
    rng = np.random.default_rng(p.seed + 1)
    pz = p.slope[0] * px + p.slope[1] * py + rng.normal(0, 0.01, px.size)
    pts = np.column_stack([px - sx, py - sy, pz]).astype(np.float64)
    meta = CloudMeta(
        session_id=dest.name,
        parcel_id=f"{dest.name}-parcel",
        origin_lat=p0.lat,
        origin_lon=p0.lon,
        origin_height_m=p.origin[2],
        gps_time_start_ns=traj.points[0].gps_time_ns,
        gps_time_end_ns=traj.points[-1].gps_time_ns,
        registration_method="synthetic",
        registration_version="field-synth",
        point_sigma_m=0.01,
        sensor="synthetic",
    )
    write_session_cloud(dest, pts, meta)
    (dest / "trees.json").write_text("[]\n", encoding="utf-8")
    path = _Path(p)

    def lonlat(x: float, y: float) -> list[float]:
        lat, lon = frame.to_latlon(x, y)
        return [round(float(lon), 10), round(float(lat), 10)]

    ring = [
        lonlat(x, y) for x, y in ((0, 0), (p.width_m, 0), (p.width_m, p.height_m), (0, p.height_m))
    ]
    parcel = {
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
                "geometry": {"type": "Point", "coordinates": lonlat(path.x0, path.lanes[0])},
            },
        ],
    }
    (dest / "parcel.geojson").write_text(json.dumps(parcel, indent=2) + "\n", encoding="utf-8")


def write_field_session(
    dest: Path, p: SynthParams, robot: RobotProfile, scan: bool = False
) -> Path:
    """Write the synthetic session at dest; returns dest. ``scan``: also the bare
    parcel as a scan session (cloud, empty trees.json, parcel.geojson)."""
    dest = Path(dest)
    rng = np.random.default_rng(p.seed)
    frame = LocalFrame(p.origin[0], p.origin[1])
    zx = p.zone_split_x
    zones = [
        Zone(
            surface=p.zone_classes[0],
            polygon=[(0.0, 0.0), (zx, 0.0), (zx, p.height_m), (0.0, p.height_m)],
        ),
        Zone(
            surface=p.zone_classes[1],
            polygon=[(zx, 0.0), (p.width_m, 0.0), (p.width_m, p.height_m), (zx, p.height_m)],
        ),
    ]
    sim = _simulate(p)
    t = sim["t"]
    n = len(t)
    heading = sim["heading"]
    v_g, v_w, w_g, w_w = sim["v_g"], sim["v_w"], sim["w_g"], sim["w_w"]
    rough = np.asarray([p.truths[z].roughness_rms_m for z in sim["zone"]])
    crr = np.asarray([p.truths[z].rolling_resistance for z in sim["zone"]])
    mu = np.asarray([p.truths[z].mu for z in sim["zone"]])

    # Ground and body height.
    s = np.concatenate([[0.0], np.cumsum(v_g[:-1] * _DT)])
    prof = _roughness_profile(int(math.ceil(s[-1] / _DS)) + 8, rng)
    z_rough = rough * np.interp(s / _DS, np.arange(len(prof)), prof)
    gx, gy = p.slope
    z_ground = gx * sim["x"] + gy * sim["y"]
    z_body = z_ground + z_rough
    a_vert = np.zeros(n)
    a_vert[1:-1] = (z_body[2:] - 2 * z_body[1:-1] + z_body[:-2]) / _DT**2

    # Attitude from the slope; acceleration along the path.
    along = gx * np.cos(heading) + gy * np.sin(heading)
    left = -gx * np.sin(heading) + gy * np.cos(heading)
    pitch = np.arctan(along)  # nose up positive
    roll = np.arctan(left)  # left side up positive
    a_g = np.gradient(v_g, _DT)

    # Power: rolling resistance + grade + inertia, or the friction limit in a jam.
    m = robot.mass_kg
    force = m * G * (crr * np.cos(pitch) + np.sin(pitch)) + m * a_g
    force = np.where(sim["jam"], m * G * mu * np.cos(pitch), force)
    power = robot.idle_power_w + np.maximum(force * v_w, 0.0) / robot.drivetrain_efficiency

    # IMU specific force in the body frame (x forward, y left, z up).
    f_x = G * np.sin(pitch) + a_g + rng.normal(0, p.imu_noise_mps2, n)
    f_y = v_g * w_g + G * np.sin(roll) + rng.normal(0, p.imu_noise_mps2, n)
    f_z = G * np.cos(pitch) * np.cos(roll) + a_vert + rng.normal(0, p.imu_noise_mps2, n)
    gyro = np.stack(
        [
            rng.normal(0, p.gyro_noise_rps, n),
            rng.normal(0, p.gyro_noise_rps, n),
            w_g + rng.normal(0, p.gyro_noise_rps, n),
        ],
        axis=1,
    )

    half = robot.wheel_separation_m / 2
    v_left = (v_w - w_w * half) * (1 + rng.normal(0, p.wheel_noise_frac, n))
    v_right = (v_w + w_w * half) * (1 + rng.normal(0, p.wheel_noise_frac, n))

    current = power / p.battery_v  # discharge current, A (positive here)
    voltage = p.battery_v - p.battery_r_ohm * current + rng.normal(0, p.voltage_noise_v, n)
    current_meas = current + rng.normal(0, p.current_noise_a, n)

    start_unix_ns = (
        int(datetime.fromisoformat(p.start_utc.replace("Z", "+00:00")).astimezone(UTC).timestamp())
        * _NS
    )
    step_ns = int(round(_DT * _NS))
    unix_ns = start_unix_ns + np.arange(n, dtype=np.int64) * step_ns

    def every(hz: float) -> np.ndarray:
        k = max(1, int(round(1 / (hz * _DT))))
        return np.arange(0, n, k)

    wheel_idx = every(p.wheel_hz)
    wheel_idx = wheel_idx[~_windows_mask(t[wheel_idx], p.missing_wheel_s)]

    # --- MCAP --------------------------------------------------------------------------
    bag = dest / BAG_FILE
    bag.parent.mkdir(parents=True, exist_ok=True)
    messages: list[tuple[int, int, str, dict]] = []  # (log ns, order, role, message)
    for i in every(p.imu_hz):
        messages.append(
            (
                int(unix_ns[i]),
                3,
                "imu",
                {
                    "header": msgdefs.header(unix_ns[i], "imu_link"),
                    "orientation": {"x": 0.0, "y": 0.0, "z": 0.0, "w": 0.0},
                    "orientation_covariance": [-1.0] + [0.0] * 8,  # no orientation (raw)
                    "angular_velocity": dict(zip("xyz", map(float, gyro[i]), strict=True)),
                    "angular_velocity_covariance": [0.0] * 9,
                    "linear_acceleration": {
                        "x": float(f_x[i]),
                        "y": float(f_y[i]),
                        "z": float(f_z[i]),
                    },
                    "linear_acceleration_covariance": [0.0] * 9,
                },
            )
        )
    r = robot.wheel_radius_m
    for i in wheel_idx:
        messages.append(
            (
                int(unix_ns[i]),
                0,
                "wheel",
                {
                    "header": msgdefs.header(unix_ns[i], "base_link"),
                    "name": list(msgdefs.WHEEL_NAMES),
                    "position": [],
                    "velocity": [float(v_left[i] / r), float(v_right[i] / r)],
                    "effort": [],  # no per-wheel current (docs/simulasyon-sahneleri.md §13/4)
                },
            )
        )
    for i in every(p.battery_hz):
        messages.append(
            (
                int(unix_ns[i]),
                2,
                "battery",
                {
                    "header": msgdefs.header(unix_ns[i], "battery"),
                    "voltage": float(voltage[i]),
                    "temperature": float("nan"),
                    "current": float(-current_meas[i]),  # ROS: negative while discharging
                    "charge": float("nan"),
                    "capacity": float("nan"),
                    "design_capacity": float("nan"),
                    "percentage": float("nan"),
                    "power_supply_status": 2,  # discharging
                    "power_supply_health": 0,
                    "power_supply_technology": 2,  # Li-ion
                    "present": True,
                    "cell_voltage": [],
                    "cell_temperature": [],
                    "location": "",
                    "serial_number": "",
                },
            )
        )
    for i in every(p.cmd_hz):
        messages.append(
            (
                int(unix_ns[i]),
                1,
                "cmd",
                {
                    "linear": {"x": float(sim["v_cmd"][i]), "y": 0.0, "z": 0.0},
                    "angular": {"x": 0.0, "y": 0.0, "z": float(sim["w_cmd"][i])},
                },
            )
        )
    jams: list[TruthJam] = []
    for jt in sim["jam_t"]:
        k = int(round(jt / _DT))
        jams.append(
            TruthJam(
                x=float(sim["x"][k]),
                y=float(sim["y"][k]),
                t_gps_ns=unix_to_gps_ns(int(unix_ns[k])),
                duration_s=p.jam_duration_s,
            )
        )
        k_start = min(n - 1, k + int(round(p.jam_event_delay_s / _DT)))
        k_end = min(n - 1, k + int(round(p.jam_duration_s / _DT)))
        for kk, state in ((k_start, "start"), (k_end, "end")):
            body = {"type": "jam", "state": state, "reason": "wheels turning, no progress"}
            messages.append((int(unix_ns[kk]), 4, "events", {"data": json.dumps(body)}))
    messages.sort(key=lambda m: (m[0], m[1]))

    with open(bag, "wb") as f:
        w = Writer(f)
        schemas = {
            role: w.register_msgdef(mtype, msgdefs.MSGDEFS[mtype])
            for role, (_, mtype) in msgdefs.TOPICS.items()
        }
        seq: dict[str, int] = {}
        for log_ns, _order, role, msg in messages:
            topic = msgdefs.TOPICS[role][0]
            w.write_message(
                topic,
                schemas[role],
                msg,
                log_time=log_ns,
                publish_time=log_ns,
                sequence=seq.get(role, 0),
            )
            seq[role] = seq.get(role, 0) + 1
        w.finish()

    # --- trajectory ----------------------------------------------------------------------
    gi = every(p.gnss_hz)
    gi = gi[~_windows_mask(t[gi], p.gnss_gaps_s)]
    noise = rng.normal(0, p.gnss_noise_m, (len(gi), 3))
    ex = sim["x"][gi] + noise[:, 0]
    ny = sim["y"][gi] + noise[:, 1]
    up = z_body[gi] + p.antenna_height_m + noise[:, 2]
    lat, lon = frame.to_latlon(ex, ny)
    traj = Trajectory(
        producer=Producer(
            pipeline=PIPELINE_NAME, version=__version__, params_hash="synthetic", stage="position"
        ),
        source="rtklib_pos",
        ppk_status=PpkStatus.ppk,
        points=[
            TrajectoryPoint(
                gps_time_ns=unix_to_gps_ns(int(unix_ns[i])),
                lat=float(la),
                lon=float(lo),
                height_m=p.origin[2] + float(u),
                quality=SolutionQuality.fix,
                sd_n_m=0.01,
                sd_e_m=0.01,
                sd_u_m=0.01,
                num_sv=24,
            )
            for i, la, lo, u in zip(gi, lat, lon, up, strict=True)
        ],
        notes=["synthetic trajectory (field synth)"],
    )
    write_model(traj, dest.parent / f"{dest.name}.processed" / PPK_DIR / "trajectory.json")

    (dest / SURFACES_FILE).write_text(
        json.dumps(zones_geojson(zones, frame), indent=2) + "\n", encoding="utf-8"
    )
    truth = FieldTruth(
        session_id=dest.name,
        robot_model=robot.robot_model,
        origin=p.origin,
        zones=[TruthZone(zone=z, truth=p.truths[z.surface]) for z in zones],
        jams=jams,
        gnss_gaps_s=p.gnss_gaps_s,
        missing_wheel_s=p.missing_wheel_s,
        standstills_s=p.standstills_s,
        start_gps_ns=unix_to_gps_ns(start_unix_ns),
        duration_s=float(t[-1]),
    )
    write_model(truth, dest / TRUTH_FILE)
    if scan:
        _write_scan(dest, p, frame, traj)
    return dest
