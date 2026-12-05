"""Drive the probe robot in a Gazebo scene and record a run (``orchados.sim_run/1``)."""

from __future__ import annotations

import os
import re
import subprocess
from pathlib import Path

from . import GAZEBO_DIR, PROBE_MODEL
from .sdf import MODELS_DIR, POSE_TOPIC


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
