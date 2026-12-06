"""Drive the probe robot in a Gazebo scene and record a run (``orchados.sim_run/1``).

``corridor_path`` lays a boustrophedon path along the mid-lines between tree rows;
``pure_pursuit`` follows it. ``drive_gazebo`` runs ``gz sim`` headless, steers the
probe robot over ``/model/probe_robot/cmd_vel``, reads its true pose from
``/model/probe_robot/pose`` and contacts from ``/model/probe_robot/contact``, and
writes the run. It talks to Gazebo through the gz Python bindings
(``gz.transport13``, ``gz.msgs10``): in this interpreter when importable, else in a
small bridge process run by an interpreter that has them (the Ubuntu packages are
built for the system Python 3.12), else through ``gz topic`` subprocesses (slow).

With a scenario (``sim drive --scenario``) the run is that scenario's: its world by
default, its ``scenario_id``, its task time limit as a cap on run time, and its GNSS
and link conditions applied by ``conditions`` (``gnss-sim-v1``, ``ProbePolicy``):
the controller steers on the estimated position, the samples keep the true one.
"""

from __future__ import annotations

import json
import math
import os
import queue
import re
import shutil
import signal
import subprocess
import sys
import threading
import time
from pathlib import Path

import numpy as np

from ..hashing import hash_object
from . import GAZEBO_DIR, PROBE_MODEL, TREES_MODEL, WORLD_FILE
from .conditions import GnssModel, Policy, ProbePolicy, link_up, scenario_seed
from .run_log import RunEvent, RunSamples, SimRun, write_run
from .scene import SceneManifest, read_scene
from .sdf import CMD_TOPIC, CONTACT_TOPIC, MODELS_DIR, POSE_TOPIC

SAMPLE_DT_S = 0.1  # 10 Hz samples and commands
MAX_OMEGA = 1.2  # rad/s
SINGLE_ROW_OFFSET_M = 1.5
ROW_GAP_M = 2.0  # trees further apart than this across the rows are in different rows
LANE_MARGIN_M = 2.0  # corridors run this far beyond the outermost trees
CONTACT_GAP_S = 0.5  # a contact with the same thing after this pause is a new event


def gz_env(scene_dir: Path) -> dict[str, str]:
    """Environment for `gz sim` and `gz topic`: the scene's models on the resource path,
    a partition of its own so parallel runs do not hear each other."""
    env = dict(os.environ)
    models = str(Path(scene_dir).resolve() / GAZEBO_DIR / MODELS_DIR)
    old = env.get("GZ_SIM_RESOURCE_PATH")
    env["GZ_SIM_RESOURCE_PATH"] = models + (os.pathsep + old if old else "")
    env.setdefault("GZ_PARTITION", f"orchados_{os.getpid()}")
    env.setdefault("GZ_IP", "127.0.0.1")
    return env


_NUM = r"(-?[\d.eE+-]+)"


def _fields(block: str, part: str) -> dict[str, float]:
    m = re.search(part + r" \{([^}]*)\}", block)
    body = m.group(1) if m else ""
    return {k: float(v) for k, v in re.findall(r"\b([xyzw]): " + _NUM, body)}


def parse_pose(text: str, name: str = PROBE_MODEL) -> tuple[float, ...] | None:
    """(t_s, x, y, z, qx, qy, qz, qw) of the first pose of ``name`` in `gz topic -e` text
    (protobuf text format; zero fields are omitted, so they default to 0, qw to 1)."""
    for block in re.split(r"(?=^header \{)", text, flags=re.M):
        if f'name: "{name}"' not in block:
            continue
        stamp = _fields_raw(block, "stamp")
        t = stamp.get("sec", 0) + stamp.get("nsec", 0) * 1e-9
        p = _fields(block, "position")
        q = _fields(block, "orientation")
        return (
            t,
            p.get("x", 0.0),
            p.get("y", 0.0),
            p.get("z", 0.0),
            q.get("x", 0.0),
            q.get("y", 0.0),
            q.get("z", 0.0),
            q.get("w", 1.0) if q else 1.0,
        )
    return None


def _fields_raw(block: str, part: str) -> dict[str, int]:
    m = re.search(part + r" \{([^}]*)\}", block)
    return {k: int(v) for k, v in re.findall(r"\b(n?sec): (\d+)", m.group(1) if m else "")}


def read_model_pose(env: dict[str, str], timeout_s: float = 30) -> tuple[float, ...] | None:
    """One pose of the probe robot from its pose topic via `gz topic -e -n`."""
    import time

    end = time.monotonic() + timeout_s
    while time.monotonic() < end:
        try:
            out = subprocess.run(
                ["gz", "topic", "-e", "-t", POSE_TOPIC, "-n", "3"],
                env=env,
                capture_output=True,
                text=True,
                timeout=max(1.0, min(10.0, end - time.monotonic())),
            ).stdout
        except subprocess.TimeoutExpired:
            continue
        pose = parse_pose(out)
        if pose is not None:
            p = pose
            return p[1], p[2], p[3]
    return None


# --- path -----------------------------------------------------------------------


def _axes(scene: SceneManifest) -> tuple[np.ndarray, np.ndarray]:
    from .trees import row_azimuth

    az = scene.labels.row_azimuth_deg
    if az is None:
        az = row_azimuth(scene.trees)
    a = math.radians(90.0 if az is None else az)
    u = np.array([math.sin(a), math.cos(a)])  # along the rows (east, north)
    return u, np.array([-u[1], u[0]])  # and across them


def spawn_xy(scene: SceneManifest) -> tuple[float, float]:
    if scene.labels.entry is not None:
        return float(scene.labels.entry[0]), float(scene.labels.entry[1])
    return scene.extent.min_x + 1.0, scene.extent.min_y + 1.0


def corridor_path(scene: SceneManifest) -> list[tuple[float, float]]:
    """Waypoints along the mid-lines between adjacent tree rows (two ends per corridor),
    in boustrophedon order from the corridor end nearest the robot's spawn point. Rows
    are clusters of the trees across ``labels.row_azimuth_deg``; one row gives its two
    sides at 1.5 m."""
    if not scene.trees:
        return []
    u, v = _axes(scene)
    xy = np.array([[t.x, t.y] for t in scene.trees])
    s, c = xy @ u, xy @ v
    order = np.argsort(c)
    groups: list[list[int]] = [[int(order[0])]]
    for a, b in zip(order[:-1], order[1:], strict=True):
        if c[b] - c[a] > ROW_GAP_M:
            groups.append([])
        groups[-1].append(int(b))
    centres = [float(np.mean(c[g])) for g in groups]
    lanes: list[tuple[float, float, float]] = []  # (across, along from, along to)
    if len(groups) == 1:
        g = groups[0]
        lo, hi = float(s[g].min()) - LANE_MARGIN_M, float(s[g].max()) + LANE_MARGIN_M
        lanes = [
            (centres[0] - SINGLE_ROW_OFFSET_M, lo, hi),
            (centres[0] + SINGLE_ROW_OFFSET_M, lo, hi),
        ]
    else:
        for k in range(len(groups) - 1):
            g = groups[k] + groups[k + 1]
            lo, hi = float(s[g].min()) - LANE_MARGIN_M, float(s[g].max()) + LANE_MARGIN_M
            lanes.append(((centres[k] + centres[k + 1]) / 2, lo, hi))
    start = np.array(spawn_xy(scene))
    ss, cs = float(start @ u), float(start @ v)
    if abs(lanes[-1][0] - cs) < abs(lanes[0][0] - cs):
        lanes.reverse()
    forward = abs(lanes[0][1] - ss) <= abs(lanes[0][2] - ss)
    path: list[tuple[float, float]] = []
    for cc, lo, hi in lanes:
        a, b = (lo, hi) if forward else (hi, lo)
        for along in (a, b):
            p = along * u + cc * v
            path.append((round(float(p[0]), 4), round(float(p[1]), 4)))
        forward = not forward
    return path


def _wrap(a: float) -> float:
    return (a + math.pi) % (2 * math.pi) - math.pi


def pure_pursuit(
    pose: tuple[float, float, float],
    path: list[tuple[float, float]],
    lookahead_m: float = 1.0,
    v_mps: float = 0.5,
    index: int = 0,
    goal_tol_m: float = 0.25,
) -> tuple[float, float, int]:
    """(v, omega, index of the next waypoint) to follow ``path`` from ``pose`` (x, y,
    yaw counter-clockwise from east). ``index`` is the previous call's result: the
    search for the current segment starts there, so the robot never skips ahead to a
    neighbouring corridor. A target behind the robot turns it on the spot. At the last
    waypoint: (0, 0, len(path))."""
    n = len(path)
    if n == 0:
        return 0.0, 0.0, 0
    x, y, yaw = pose
    pts = np.asarray(path, dtype=np.float64)
    p = np.array([x, y])
    if n == 1 or index >= n:
        last = pts[-1]
        if index >= n or float(np.linalg.norm(last - p)) <= goal_tol_m:
            return 0.0, 0.0, n
    if float(np.linalg.norm(pts[-1] - p)) <= goal_tol_m and index >= n - 2:
        return 0.0, 0.0, n
    # Current segment: the closest one among the segment before index and the next two.
    lo = max(0, min(index, n - 1) - 1)
    best, seg, proj = math.inf, lo, pts[lo]
    for i in range(lo, min(n - 1, lo + 3)):
        a, b = pts[i], pts[i + 1]
        ab = b - a
        L2 = float(ab @ ab)
        t = 0.0 if L2 == 0 else float(np.clip((p - a) @ ab / L2, 0.0, 1.0))
        q = a + t * ab
        d = float(np.linalg.norm(p - q))
        if d < best - 1e-9:
            best, seg, proj = d, i, q
    # Lookahead point along the path from the projection.
    remaining = lookahead_m
    cur, i = proj, seg
    target = pts[-1]
    while i < n - 1:
        nxt = pts[i + 1]
        step = float(np.linalg.norm(nxt - cur))
        if step >= remaining:
            target = cur + (nxt - cur) * (remaining / step if step else 0.0)
            break
        remaining -= step
        cur, i = nxt, i + 1
    nxt_idx = seg + 1
    dx, dy = target - p
    xr = math.cos(yaw) * dx + math.sin(yaw) * dy
    yr = -math.sin(yaw) * dx + math.cos(yaw) * dy
    alpha = math.atan2(yr, xr)
    if abs(alpha) > math.pi / 2:
        return 0.0, math.copysign(MAX_OMEGA, alpha), nxt_idx
    L2 = xr * xr + yr * yr
    kappa = 2.0 * yr / L2 if L2 > 1e-12 else 0.0
    w = float(np.clip(v_mps * kappa, -MAX_OMEGA, MAX_OMEGA))
    return float(v_mps), w, nxt_idx


def yaw_of(qx: float, qy: float, qz: float, qw: float) -> float:
    """Yaw (counter-clockwise from east) of a quaternion."""
    return math.atan2(2 * (qw * qz + qx * qy), 1 - 2 * (qy * qy + qz * qz))


# --- Gazebo transport -------------------------------------------------------------

_BRIDGE = r"""
import json, sys, threading
from gz.transport13 import Node
from gz.msgs10.contacts_pb2 import Contacts
from gz.msgs10.pose_pb2 import Pose
from gz.msgs10.twist_pb2 import Twist

cmd_topic, pose_topic, contact_topic, model = sys.argv[1:5]
lock = threading.Lock()
node = Node()
pub = node.advertise(cmd_topic, Twist)


def out(obj):
    with lock:
        sys.stdout.write(json.dumps(obj) + "\n")
        sys.stdout.flush()


def on_pose(msg):
    if msg.name and msg.name != model:
        return
    t = msg.header.stamp.sec + msg.header.stamp.nsec * 1e-9
    p, q = msg.position, msg.orientation
    out({"pose": [t, p.x, p.y, p.z, q.x, q.y, q.z, q.w]})


last = {}


def on_contact(msg):
    # Contacts come every physics step; pass each pair on at most every 0.1 s.
    for c in msg.contact:
        t = c.header.stamp.sec + c.header.stamp.nsec * 1e-9 if c.HasField("header") else None
        key = (c.collision1.name, c.collision2.name)
        if t is not None and t - last.get(key, -1e9) < 0.1:
            continue
        if t is not None:
            last[key] = t
        out({"contact": [t, c.collision1.name, c.collision2.name]})


node.subscribe(Pose, pose_topic, on_pose)
node.subscribe(Contacts, contact_topic, on_contact)
out({"ready": True})
for line in sys.stdin:
    cmd = json.loads(line)
    if cmd.get("quit"):
        break
    m = Twist()
    m.linear.x = float(cmd["v"])
    m.angular.z = float(cmd["w"])
    pub.publish(m)
"""


def _has_bindings(python: str) -> bool:
    try:
        r = subprocess.run(
            [python, "-I", "-c", "import gz.transport13, gz.msgs10.twist_pb2"],
            capture_output=True,
            timeout=30,
        )
    except (OSError, subprocess.TimeoutExpired):
        return False
    return r.returncode == 0


def bridge_python() -> str | None:
    """An interpreter with the gz Python bindings: this one, else python3.12 / python3."""
    try:
        import gz.msgs10.twist_pb2  # noqa: F401
        import gz.transport13  # noqa: F401

        return sys.executable
    except ImportError:
        pass
    for name in ("python3.12", "python3"):
        exe = shutil.which(name)
        if exe and _has_bindings(exe):
            return exe
    return None


class _Link:
    """Pose and contact stream from Gazebo plus a command sink."""

    def __init__(self, env: dict[str, str]):
        self.env = env
        self.events: queue.Queue = queue.Queue()
        self.procs: list[subprocess.Popen] = []
        python = bridge_python()
        if python is not None:
            self.mode = "bindings"
            p = subprocess.Popen(
                [python, "-I", "-c", _BRIDGE, CMD_TOPIC, POSE_TOPIC, CONTACT_TOPIC, PROBE_MODEL],
                env=env,
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                text=True,
                bufsize=1,
            )
            self.procs.append(p)
            threading.Thread(target=self._read_json, args=(p,), daemon=True).start()
            self._bridge = p
        else:
            self.mode = "gz-topic"
            self._bridge = None
            self._latest_cmd: tuple[float, float] | None = None
            for topic, kind in ((POSE_TOPIC, "pose"), (CONTACT_TOPIC, "contact")):
                p = subprocess.Popen(
                    ["gz", "topic", "-e", "-t", topic],
                    env=env,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.DEVNULL,
                    text=True,
                    bufsize=1,
                )
                self.procs.append(p)
                threading.Thread(target=self._read_text, args=(p, kind), daemon=True).start()
            self._stop = threading.Event()
            threading.Thread(target=self._publish_loop, daemon=True).start()

    def _read_json(self, p: subprocess.Popen) -> None:
        for line in p.stdout:  # type: ignore[union-attr]
            try:
                self.events.put(json.loads(line))
            except ValueError:
                continue

    def _read_text(self, p: subprocess.Popen, kind: str) -> None:
        buf: list[str] = []
        for line in p.stdout:  # type: ignore[union-attr]
            if line.startswith("header {") and buf:
                self._emit_text("".join(buf), kind)
                buf = []
            buf.append(line)
        if buf:
            self._emit_text("".join(buf), kind)

    def _emit_text(self, text: str, kind: str) -> None:
        if kind == "pose":
            pose = parse_pose(text)
            if pose is not None:
                self.events.put({"pose": list(pose)})
        else:
            names = re.findall(r'name: "([^"]+)"', text)
            cols = [n for n in names if n.count("::") >= 2]
            for a, b in zip(cols[0::2], cols[1::2], strict=False):
                self.events.put({"contact": [None, a, b]})

    def _publish_loop(self) -> None:
        while not self._stop.is_set():
            cmd = self._latest_cmd
            if cmd is not None:
                subprocess.run(
                    [
                        "gz",
                        "topic",
                        "-t",
                        CMD_TOPIC,
                        "-m",
                        "gz.msgs.Twist",
                        "-p",
                        f"linear: {{x: {cmd[0]}}}, angular: {{z: {cmd[1]}}}",
                    ],
                    env=self.env,
                    capture_output=True,
                    timeout=30,
                )
            else:
                time.sleep(0.05)

    def send(self, v: float, w: float) -> None:
        if self._bridge is not None:
            try:
                self._bridge.stdin.write(json.dumps({"v": v, "w": w}) + "\n")  # type: ignore[union-attr]
                self._bridge.stdin.flush()  # type: ignore[union-attr]
            except (BrokenPipeError, OSError):
                pass
        else:
            self._latest_cmd = (v, w)

    def close(self) -> None:
        if self._bridge is not None:
            try:
                self._bridge.stdin.write(json.dumps({"quit": True}) + "\n")  # type: ignore[union-attr]
                self._bridge.stdin.flush()  # type: ignore[union-attr]
            except (BrokenPipeError, OSError):
                pass
        else:
            self._stop.set()
        for p in self.procs:
            try:
                p.terminate()
                p.wait(timeout=5)
            except (OSError, subprocess.TimeoutExpired):
                p.kill()


def contact_label(name_a: str, name_b: str) -> str | None:
    """``trunk:<id>`` / ``crown:<id>`` / ``obstacle:<id>`` for a contact of the robot,
    from the scoped collision names (``model::link::collision``); None for the ground
    or a contact that does not involve the robot."""
    names = [name_a, name_b]
    robot = [n for n in names if n.split("::")[0] == PROBE_MODEL]
    other = [n for n in names if n.split("::")[0] != PROBE_MODEL]
    if not robot or not other:
        return None
    parts = other[0].split("::")
    model = parts[0]
    if model == TREES_MODEL and len(parts) >= 3 and parts[1].startswith("tree_"):
        kind = parts[-1] if parts[-1] in ("trunk", "crown") else "trunk"
        return f"{kind}:{parts[1][len('tree_') :]}"
    if model.startswith("obstacle_"):
        return f"obstacle:{model[len('obstacle_') :]}"
    return None


def _replay_commands(run: SimRun) -> list[tuple[float, float, float]]:
    """(t from start, v, omega) of a run: v from v_wheel_mps (else v_ground_mps, else the
    path), omega from the yaw rate (else the heading of the path)."""
    smp = run.samples
    t = smp.array("t_s")
    t = t - t[0]
    x, y = smp.array("x"), smp.array("y")
    if smp.v_wheel_mps is not None:
        v = smp.array("v_wheel_mps")
    elif smp.v_ground_mps is not None:
        v = smp.array("v_ground_mps")
    else:
        v = np.r_[np.hypot(np.diff(x), np.diff(y)) / np.diff(t), 0.0]
    if smp.yaw_rad is not None:
        yaw = np.unwrap(smp.array("yaw_rad"))
    else:
        yaw = np.unwrap(np.r_[np.arctan2(np.diff(y), np.diff(x)), 0.0])
        yaw[-1] = yaw[-2] if len(yaw) > 1 else 0.0
    w = np.r_[np.diff(yaw) / np.diff(t), 0.0] if len(t) > 1 else np.zeros(1)
    return [(float(a), float(b), float(c)) for a, b, c in zip(t, v, w, strict=True)]


def scenario_world(scenario_file: Path, scenario_id: str) -> Path:
    """The world ``scenario generate`` wrote next to a scenario file:
    ``<out>/scenarios/<id>.json`` -> ``<out>/worlds/<id>/world.sdf``."""
    return Path(scenario_file).resolve().parent.parent / "worlds" / scenario_id / WORLD_FILE


def drive_gazebo(
    scene_dir: Path,
    out: Path,
    world: Path | None = None,
    v_mps: float = 0.5,
    timeout_s: float = 900,
    replay: SimRun | None = None,
    log=None,
    scenario=None,
    gnss_policy: Policy = "stop",
    link_policy: Policy = "stop",
    gnss_model: GnssModel | None = None,
) -> SimRun:
    """Drive the probe robot (corridor path with pure pursuit, or a replayed run's
    commands) and write the run to ``out``. ``timeout_s`` bounds the wall time.

    ``scenario`` (a ``Scenario`` of this scene) sets the run's ``scenario_id``, caps
    the run time at the task's ``time_limit_s`` and applies its GNSS and link
    conditions with ``gnss_policy`` and ``link_policy`` (module ``conditions``);
    ``world`` must then be given (the CLI defaults it to the scenario's world).
    ``gnss_model`` overrides the scenario's ``gnss-sim-v1`` model (tests)."""
    log = log or (lambda _m: None)
    scene_dir = Path(scene_dir)
    scene = read_scene(scene_dir)
    world = Path(world) if world else scene_dir / GAZEBO_DIR / WORLD_FILE
    if scenario is not None:
        if replay is not None:
            raise ValueError("a replay cannot be combined with a scenario")
        if scenario.scene_id != scene.scene_id:
            raise ValueError(
                f"scenario {scenario.scenario_id} is for scene {scenario.scene_id}, "
                f"not {scene.scene_id}"
            )
        gnss = gnss_model or GnssModel.for_scenario(scenario, scene)
        policy: ProbePolicy | None = ProbePolicy(link_policy=link_policy, gnss_policy=gnss_policy)
        drops = list(scenario.variation.link_drops)
        time_cap = float(scenario.task.time_limit_s)
    else:
        gnss, policy, drops, time_cap = None, None, [], math.inf
    if shutil.which("gz") is None:
        raise RuntimeError("gz (Gazebo Harmonic) is not on PATH")
    env = gz_env(scene_dir)
    server = subprocess.Popen(
        ["gz", "sim", "-s", "-r", "--headless-rendering", str(world)],
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
    )
    link = _Link(env)
    path = corridor_path(scene) if replay is None else []
    commands = _replay_commands(replay) if replay is not None else []
    t_rows: list[float] = []
    cols: dict[str, list[float]] = {k: [] for k in ("x", "y", "z", "yaw", "vg", "vw")}
    est_x: list[float] = []
    est_y: list[float] = []
    quality: list[str] = []
    capped = False
    events: list[RunEvent] = []
    last_contact: dict[str, float] = {}
    t0: float | None = None
    t_last_sample = -math.inf
    t_sim = 0.0
    idx, cmd_v, cmd_w = 0, 0.0, 0.0
    deadline = time.monotonic() + timeout_s
    done = False
    try:
        while time.monotonic() < deadline and not done:
            if server.poll() is not None:
                raise RuntimeError(f"gz sim exited with code {server.returncode}")
            try:
                ev = link.events.get(timeout=1.0)
            except queue.Empty:
                continue
            if "contact" in ev:
                t_c, a, b = ev["contact"]
                label = contact_label(a, b)
                tc = t_sim if t_c is None else float(t_c)
                if label is not None and t0 is not None:
                    if tc - last_contact.get(label, -math.inf) > CONTACT_GAP_S:
                        events.append(
                            RunEvent(t_s=round(tc - t0, 3), type="contact", data={"with": label})
                        )
                    last_contact[label] = tc
                continue
            if "pose" not in ev:
                continue
            t, x, y, z, qx, qy, qz, qw = ev["pose"]
            t_sim = float(t)
            if t0 is None:
                t0 = t_sim
            if t_sim - t_last_sample < SAMPLE_DT_S - 1e-6:
                continue
            t_run = t_sim - t0
            if t_run > time_cap + 1e-9:
                capped = done = True
                break
            yaw = yaw_of(qx, qy, qz, qw)
            if t_rows:
                dt = t_sim - t0 - t_rows[-1]
                vg = math.hypot(x - cols["x"][-1], y - cols["y"][-1]) / dt if dt > 0 else 0.0
            else:
                vg = 0.0
            t_last_sample = t_sim
            if gnss is not None and policy is not None:
                # The controller sees the GNSS estimate; heading stays true (IMU).
                ex, ey, q = gnss.step(t_run, x, y)
                est_x.append(round(ex, 5))
                est_y.append(round(ey, 5))
                quality.append(q)
                if not t_rows:
                    path = [(ex, ey), *path]
                v_pp, w_pp, nxt = pure_pursuit((ex, ey, yaw), path, v_mps=v_mps, index=idx)
                cmd_v, cmd_w = policy.command(t_run, v_pp, w_pp, link_up(t_run, drops), q)
                if policy.holding is None:  # a held robot keeps its place on the path
                    idx = nxt
                    done = idx >= len(path)
            elif replay is None:
                if not t_rows:
                    # Drive from where the robot stands straight to the first corridor.
                    path = [(x, y), *path]
                cmd_v, cmd_w, idx = pure_pursuit((x, y, yaw), path, v_mps=v_mps, index=idx)
                done = idx >= len(path)
            else:
                k = int(np.searchsorted([c[0] for c in commands], t_sim - t0, side="right")) - 1
                if k >= len(commands) - 1:
                    cmd_v, cmd_w, done = 0.0, 0.0, True
                else:
                    _, cmd_v, cmd_w = commands[max(k, 0)]
            link.send(cmd_v, cmd_w)
            t_rows.append(round(t_sim - t0, 4))
            for key, val in (("x", x), ("y", y), ("z", z), ("yaw", yaw), ("vg", vg), ("vw", cmd_v)):
                cols[key].append(round(float(val), 5))
        link.send(0.0, 0.0)
        if capped:
            log(f"sim drive: stopped at the task's time limit ({time_cap:.0f} s run time)")
        elif not done:
            log(f"sim drive: stopped by the {timeout_s:.0f} s timeout")
    finally:
        link.close()
        try:
            os.killpg(server.pid, signal.SIGTERM)
            server.wait(timeout=20)
        except (OSError, subprocess.TimeoutExpired):
            os.killpg(server.pid, signal.SIGKILL)
    if not t_rows:
        raise RuntimeError("no pose from the probe robot (did the world load?)")
    notes = [f"transport: {link.mode}", f"completed: {done and not capped}"]
    if replay is not None:
        notes.append(f"replay of run {replay.run_id}")
    if scenario is not None and gnss is not None:
        notes.append(f"scenario {scenario.scenario_id}: gnss {gnss.mode}, link drops {drops}")
        notes.append(
            f"conditions: {gnss.p.version} seed {scenario_seed(scenario.scenario_id)}; "
            f"policies gnss {gnss_policy}, link {link_policy}"
        )
        if capped:
            notes.append(f"stopped at the task time limit {time_cap:g} s")
    if policy is not None:
        events.extend(policy.events)
        events.sort(key=lambda e: e.t_s)
    run = SimRun(
        run_id=hash_object({"scene": scene.scene_id, "t": time.time_ns(), "pid": os.getpid()})[:16],
        source="gazebo",
        robot_model=PROBE_MODEL,
        scene_id=scene.scene_id,
        scenario_id=scenario.scenario_id if scenario is not None else None,
        samples=RunSamples(
            t_s=t_rows,
            x=cols["x"],
            y=cols["y"],
            z=cols["z"],
            yaw_rad=cols["yaw"],
            v_ground_mps=cols["vg"],
            v_wheel_mps=cols["vw"],
            est_x=est_x if gnss is not None else None,
            est_y=est_y if gnss is not None else None,
            gnss_quality=quality if gnss is not None else None,  # type: ignore[arg-type]
        ),
        events=events,
        notes=notes,
    )
    write_run(run, Path(out))
    return run
