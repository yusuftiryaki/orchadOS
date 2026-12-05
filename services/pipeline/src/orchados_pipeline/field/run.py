"""A field run on one 10 Hz time base: the robot's topics and the kit's trajectory.

The robot's topics are in the session's MCAP (``lidar/raw/bag*/``, docs/arayuzler.md
"Robot kaydı"); their log times are the kit's GNSS-disciplined clock as UNIX ns
and are turned into GPS ns like the LiDAR's (``lidar/rawlog.py``). The ground
truth of motion is the kit's PPK trajectory (``<session>.processed/*/trajectory.json``),
never the robot's own GNSS.

Every column is resampled onto a 10 Hz grid over the time both the bag and the
trajectory cover. A grid time whose neighbouring source samples are further apart
than ``MAX_GAP_S`` gets NaN: gaps stay gaps and are never bridged.

Conventions: positions in the run's local frame (``origin``; metres, x east, y north,
z up from the origin's ellipsoidal height); ``heading`` counter-clockwise from east;
``pitch`` nose up positive, ``roll`` left side up positive (radians); ``power_w``
electrical power drawn from the pack.
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
from mcap.reader import make_reader
from mcap_ros2.decoder import DecoderFactory

from ..geo import LocalFrame
from ..lidar import ros2msg
from ..lidar.rawlog import RAW_DIR, bag_dirs, mcap_files, unix_to_gps_ns
from ..models import SolutionQuality, Trajectory, read_model
from ..sim.run_log import RunEvent, RunSamples, SimRun
from . import msgdefs
from .models import RobotProfile

GRID_HZ = 10.0
MAX_GAP_S = 0.5  # source samples further apart than this leave a gap
CMD_HOLD_S = 1.0  # a velocity command holds this long
SPEED_WINDOW_S = 1.0  # ground speed and heading over +-0.5 s
_NS = 1_000_000_000
_EVENT_TYPES = {"jam", "estop", "stop", "link_lost", "link_restored"}


@dataclass
class FieldRun:
    session_id: str
    robot_model: str
    origin: tuple[float, float, float]  # lat, lon, ellipsoidal height of the local frame
    t_gps_ns: np.ndarray
    x: np.ndarray
    y: np.ndarray
    z: np.ndarray
    v_ground: np.ndarray
    heading: np.ndarray
    v_wheel_left: np.ndarray
    v_wheel_right: np.ndarray
    cmd_v: np.ndarray
    cmd_w: np.ndarray
    power_w: np.ndarray
    accel_z: np.ndarray  # gravity removed; 0.1 s means (anti-aliased) of the IMU
    pitch: np.ndarray
    roll: np.ndarray
    gnss_ok: np.ndarray  # PPK fix around this time
    events: list[RunEvent] = field(default_factory=list)  # t_s from t_gps_ns[0]
    # The IMU's vertical acceleration at its own rate, for the roughness spectrum.
    imu_t_gps_ns: np.ndarray = field(default_factory=lambda: np.zeros(0, dtype=np.int64))
    imu_accel_z: np.ndarray = field(default_factory=lambda: np.zeros(0))
    warnings: list[str] = field(default_factory=list)

    @property
    def t_s(self) -> np.ndarray:
        return (self.t_gps_ns - self.t_gps_ns[0]) / 1e9

    @property
    def v_wheel(self) -> np.ndarray:
        return (self.v_wheel_left + self.v_wheel_right) / 2

    wheel_separation_m: float = 0.5

    @property
    def yaw_rate(self) -> np.ndarray:
        """From the wheels (rad/s, counter-clockwise positive); NaN where they are."""
        return (self.v_wheel_right - self.v_wheel_left) / self.wheel_separation_m


# --- reading the bag -----------------------------------------------------------------


def _session_id(session_dir: Path) -> str:
    try:
        body = json.loads((session_dir / "session.json").read_text(encoding="utf-8"))
        if isinstance(body, dict) and body.get("session_id"):
            return str(body["session_id"])
    except (OSError, ValueError):
        pass
    return session_dir.name


def _read_bag(session_dir: Path, topics: dict[str, str]) -> dict[str, list]:
    """role -> list of (log unix ns, decoded message); IMU decoded by hand (fast)."""
    by_topic = {t: role for role, t in topics.items()}
    out: dict[str, list] = {role: [] for role in topics}
    factory = DecoderFactory()
    decoders: dict[int, object] = {}
    for bag in bag_dirs(session_dir / RAW_DIR):
        for part in mcap_files(bag):
            with open(part, "rb") as f:
                reader = make_reader(f)
                for schema, channel, message in reader.iter_messages(topics=list(by_topic)):
                    role = by_topic[channel.topic]
                    if role == "imu":
                        _, _q, gyro, acc = ros2msg.decode_imu(message.data)
                        out[role].append((message.log_time, (gyro, acc)))
                        continue
                    dec = decoders.get(schema.id)
                    if dec is None:
                        dec = factory.decoder_for(channel.message_encoding, schema)
                        decoders[schema.id] = dec
                    out[role].append((message.log_time, dec(message.data)))
    for role in out:
        out[role].sort(key=lambda m: m[0])
    return out


def _newest_trajectory(session_dir: Path) -> Path | None:
    processed = session_dir.parent / f"{session_dir.name}.processed"
    found = sorted(processed.glob("*/trajectory.json"), key=lambda p: p.stat().st_mtime)
    return found[-1] if found else None


# --- resampling ----------------------------------------------------------------------


def _resample(t_src: np.ndarray, v_src: np.ndarray, t_grid: np.ndarray, max_gap: float):
    """Linear interpolation; NaN where the bracketing source samples are > max_gap apart
    (or the grid time is outside the source)."""
    out = np.full(t_grid.shape, np.nan)
    if len(t_src) == 0:
        return out
    if len(t_src) == 1:
        near = np.abs(t_grid - t_src[0]) <= max_gap / 2
        out[near] = v_src[0]
        return out
    j = np.searchsorted(t_src, t_grid, side="right")
    inside = (j > 0) & (j < len(t_src))
    exact_end = t_grid == t_src[-1]
    j = np.clip(j, 1, len(t_src) - 1)
    t0, t1 = t_src[j - 1], t_src[j]
    ok = (inside | exact_end) & (t1 - t0 <= max_gap)
    w = np.where(t1 > t0, (t_grid - t0) / np.where(t1 > t0, t1 - t0, 1.0), 0.0)
    val = v_src[j - 1] + w * (v_src[j] - v_src[j - 1])
    out[ok] = val[ok]
    return out


def _hold(t_src: np.ndarray, v_src: np.ndarray, t_grid: np.ndarray, max_age: float):
    """Last value at or before each grid time, NaN when older than max_age."""
    out = np.full(t_grid.shape, np.nan)
    if len(t_src) == 0:
        return out
    j = np.searchsorted(t_src, t_grid, side="right") - 1
    ok = j >= 0
    jj = np.clip(j, 0, len(t_src) - 1)
    ok &= (t_grid - t_src[jj]) <= max_age
    out[ok] = v_src[jj][ok]
    return out


def _moving_mean(v: np.ndarray, n: int) -> np.ndarray:
    if n <= 1 or len(v) == 0:
        return v.copy()
    k = np.ones(n) / n
    pad = n // 2
    vp = np.pad(v, (pad, n - 1 - pad), mode="edge")
    return np.convolve(vp, k, mode="valid")


# --- loading -------------------------------------------------------------------------


def load_field_run(
    session_dir: Path,
    robot: RobotProfile,
    trajectory: Path | None = None,
    topics: dict[str, str] | None = None,
    origin: tuple[float, float, float] | None = None,
) -> FieldRun:
    """The session's robot topics and PPK trajectory on one 10 Hz grid.

    topics: role -> topic name overrides (roles ``wheel``, ``cmd``, ``battery``,
    ``imu``, ``events``; defaults in docs/arayuzler.md "Robot kaydı"). A topic without
    messages gives NaN columns and a warning. origin: the local frame (lat, lon, h);
    default the first trajectory point.
    """
    session_dir = Path(session_dir)
    warnings: list[str] = []
    names = {role: t for role, (t, _) in msgdefs.TOPICS.items()}
    names.update(topics or {})
    traj_path = trajectory or _newest_trajectory(session_dir)
    if traj_path is None:
        raise FileNotFoundError(f"no trajectory.json under {session_dir.name}.processed/")
    traj = read_model(Trajectory, Path(traj_path))
    if not traj.points:
        raise ValueError(f"{traj_path}: empty trajectory")
    msgs = _read_bag(session_dir, names)
    for role, items in msgs.items():
        if not items:
            warnings.append(f"no messages on {names[role]} ({role}); its columns are NaN")
    stamped = [items[0][0] for items in msgs.values() if items]
    if not stamped:
        raise ValueError(f"{session_dir}: no robot topics in lidar/raw/bag*/")
    # One leap-second offset for the run (a run across a leap second is off by 1 s).
    first_unix = min(stamped)
    offset = unix_to_gps_ns(first_unix) - first_unix

    def gps_s(items) -> np.ndarray:
        return np.asarray([m[0] + offset for m in items], dtype=np.int64)

    p0 = traj.points[0]
    if origin is None:
        origin = (p0.lat, p0.lon, p0.height_m)
    frame = LocalFrame(origin[0], origin[1])
    tg = np.asarray([p.gps_time_ns for p in traj.points], dtype=np.int64)
    te, tn = frame.to_en([p.lat for p in traj.points], [p.lon for p in traj.points])
    tu = np.asarray([p.height_m for p in traj.points]) - origin[2]
    fixed = np.asarray([p.quality == SolutionQuality.fix for p in traj.points], dtype=float)

    bag_start = min(int(gps_s(items)[0]) for items in msgs.values() if items)
    bag_end = max(int(gps_s(items)[-1]) for items in msgs.values() if items)
    start, end = max(bag_start, int(tg[0])), min(bag_end, int(tg[-1]))
    if end <= start:
        raise ValueError(f"{session_dir}: the bag and the trajectory do not overlap in time")
    step = int(round(_NS / GRID_HZ))
    t_grid_ns = np.arange(start, end + 1, step, dtype=np.int64)
    ref = t_grid_ns[0]
    tq = (t_grid_ns - ref) / 1e9  # seconds, float-safe

    def rel(t_ns: np.ndarray) -> np.ndarray:
        return (t_ns - ref) / 1e9

    # Trajectory.
    tt = rel(tg)
    x = _resample(tt, te, tq, MAX_GAP_S)
    y = _resample(tt, tn, tq, MAX_GAP_S)
    z = _resample(tt, tu, tq, MAX_GAP_S)
    fix_q = _resample(tt, fixed, tq, MAX_GAP_S)
    gnss_ok = np.isfinite(x) & (fix_q == 1.0)
    half = SPEED_WINDOW_S / 2
    xa, xb = _resample(tt, te, tq - half, MAX_GAP_S), _resample(tt, te, tq + half, MAX_GAP_S)
    ya, yb = _resample(tt, tn, tq - half, MAX_GAP_S), _resample(tt, tn, tq + half, MAX_GAP_S)
    dx, dy = xb - xa, yb - ya
    v_ground = np.hypot(dx, dy) / SPEED_WINDOW_S
    heading = np.full(tq.shape, np.nan)
    moving = np.isfinite(v_ground) & (v_ground > 0.05)
    heading[moving] = np.arctan2(dy[moving], dx[moving])
    last = 0.0
    for i in range(len(heading)):  # hold the last heading while still
        if math.isnan(heading[i]):
            heading[i] = last
        else:
            last = heading[i]

    # Wheels.
    wl = np.full(tq.shape, np.nan)
    wr = np.full(tq.shape, np.nan)
    if msgs["wheel"]:
        tw = rel(gps_s(msgs["wheel"]))
        left, right = [], []
        for _, m in msgs["wheel"]:
            vel = dict(zip(m.name, m.velocity, strict=False))
            left.append(vel.get(msgdefs.WHEEL_NAMES[0], math.nan))
            right.append(vel.get(msgdefs.WHEEL_NAMES[1], math.nan))
        r = robot.wheel_radius_m
        wl = _resample(tw, np.asarray(left) * r, tq, MAX_GAP_S)
        wr = _resample(tw, np.asarray(right) * r, tq, MAX_GAP_S)

    # Command.
    cmd_v = np.full(tq.shape, np.nan)
    cmd_w = np.full(tq.shape, np.nan)
    if msgs["cmd"]:
        tc = rel(gps_s(msgs["cmd"]))
        cmd_v = _hold(tc, np.asarray([m.linear.x for _, m in msgs["cmd"]]), tq, CMD_HOLD_S)
        cmd_w = _hold(tc, np.asarray([m.angular.z for _, m in msgs["cmd"]]), tq, CMD_HOLD_S)

    # Battery: P = V x (-I) (ROS current is negative while discharging).
    power = np.full(tq.shape, np.nan)
    if msgs["battery"]:
        tb = rel(gps_s(msgs["battery"]))
        pw = np.asarray([float(m.voltage) * -float(m.current) for _, m in msgs["battery"]])
        power = _resample(tb, pw, tq, MAX_GAP_S)

    # IMU: attitude from 1 s means of the specific force, vertical acceleration at rate.
    pitch = np.full(tq.shape, np.nan)
    roll = np.full(tq.shape, np.nan)
    accel_z = np.full(tq.shape, np.nan)
    imu_t = np.zeros(0, dtype=np.int64)
    imu_az = np.zeros(0)
    if msgs["imu"]:
        ti_ns = gps_s(msgs["imu"])
        ti = rel(ti_ns)
        acc = np.asarray([m[1][1] for m in msgs["imu"]])
        rate = (len(ti) - 1) / (ti[-1] - ti[0]) if len(ti) > 1 else GRID_HZ
        n1 = max(1, int(round(rate)))
        fx, fy, fz = (_moving_mean(acc[:, k], n1) for k in range(3))
        pitch = _resample(ti, np.arctan2(fx, fz), tq, MAX_GAP_S)
        roll = _resample(ti, np.arctan2(fy, fz), tq, MAX_GAP_S)
        az = acc[:, 2] - fz  # gravity (and the slow part) removed
        imu_t, imu_az = ti_ns, az
        nb = max(1, int(round(rate / GRID_HZ)))
        accel_z = _resample(ti, _moving_mean(az, nb), tq, MAX_GAP_S)

    events: list[RunEvent] = []
    for log_ns, m in msgs["events"]:
        try:
            body = json.loads(m.data)
        except (ValueError, AttributeError):
            warnings.append(f"event not JSON: {getattr(m, 'data', m)!r}")
            continue
        kind = body.get("type") if isinstance(body, dict) else None
        if kind not in _EVENT_TYPES:
            warnings.append(f"unknown event type {kind!r}")
            continue
        data = {k: v for k, v in body.items() if k != "type" and v is not None}
        events.append(RunEvent(t_s=(log_ns + offset - ref) / 1e9, type=kind, data=data))

    return FieldRun(
        session_id=_session_id(session_dir),
        robot_model=robot.robot_model,
        origin=(float(origin[0]), float(origin[1]), float(origin[2])),
        t_gps_ns=t_grid_ns,
        x=x,
        y=y,
        z=z,
        v_ground=v_ground,
        heading=heading,
        v_wheel_left=wl,
        v_wheel_right=wr,
        cmd_v=cmd_v,
        cmd_w=cmd_w,
        power_w=power,
        accel_z=accel_z,
        pitch=pitch,
        roll=roll,
        gnss_ok=gnss_ok,
        events=events,
        imu_t_gps_ns=imu_t,
        imu_accel_z=imu_az,
        warnings=warnings,
        wheel_separation_m=robot.wheel_separation_m,
    )


# --- SimRun --------------------------------------------------------------------------


def _filled(t: np.ndarray, v: np.ndarray) -> tuple[list[float] | None, int]:
    """Column with its NaNs interpolated; None when nothing is finite."""
    ok = np.isfinite(v)
    if not ok.any():
        return None, 0
    if ok.all():
        return v.tolist(), 0
    return np.interp(t, t[ok], v[ok]).tolist(), int((~ok).sum())


def to_sim_run(fr: FieldRun, frame_origin: tuple[float, float, float] | None) -> SimRun:
    """The field run as ``orchados.sim_run/1`` (source "field") in the frame of
    frame_origin (lat, lon, h; a scene's georeference), or the run's own frame.

    Rows without a position (GNSS gaps) are left out; other gaps are interpolated and
    counted in ``notes``.
    """
    x, y, z = fr.x, fr.y, fr.z
    if frame_origin is not None and tuple(frame_origin) != tuple(fr.origin):
        lat, lon = LocalFrame(fr.origin[0], fr.origin[1]).to_latlon(x, y)
        x, y = LocalFrame(frame_origin[0], frame_origin[1]).to_en(lat, lon)
        z = z + fr.origin[2] - frame_origin[2]
    keep = np.isfinite(x) & np.isfinite(y)
    t = fr.t_s[keep]
    notes = [f"field run of session {fr.session_id}, 10 Hz, kit PPK positions"]
    if (~keep).any():
        notes.append(f"{int((~keep).sum())} samples without a position left out")
    cols = {}
    for name, col in (
        ("z", z),
        ("yaw_rad", fr.heading),
        ("v_ground_mps", fr.v_ground),
        ("v_wheel_mps", fr.v_wheel),
        ("power_w", fr.power_w),
        ("accel_z_mps2", fr.accel_z),
    ):
        vals, n_filled = _filled(t, np.asarray(col, dtype=float)[keep])
        cols[name] = vals
        if n_filled:
            notes.append(f"{name}: {n_filled} missing samples interpolated")
    t0 = float(t[0]) if len(t) else 0.0
    events = [e.model_copy(update={"t_s": e.t_s - t0}) for e in fr.events]
    return SimRun(
        run_id=f"field-{fr.session_id}",
        source="field",
        robot_model=fr.robot_model,
        session_id=fr.session_id,
        samples=RunSamples(
            t_s=(t - t0).tolist(),
            x=np.asarray(x)[keep].tolist(),
            y=np.asarray(y)[keep].tolist(),
            **cols,
        ),
        events=events,
        notes=notes,
    )
