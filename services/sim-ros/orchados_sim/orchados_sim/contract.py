"""The topic contract between the orchadOS harness and a buyer's robot stack.

Everything here is plain Python (no rclpy), so it can be imported by tests and by
tools that only read bags. The contract is documented in README.md and in
docs/arayuzler.md "Simülasyon: kendi robotun".

Frames: ``orchard`` is the scene's local frame (metres, x east, y north, z up),
the same frame as ``scene.json``, the scenarios and the run file. Yaw is
counter-clockwise from east.
"""

from __future__ import annotations

import json
import math

CONTRACT_VERSION = "orchados.sim_ros/1"
FRAME = "orchard"
WORLD_NAME = "orchard"
TREES_MODEL = "orchard_trees"
PROBE_MODEL = "probe_robot"
SAMPLE_DT_S = 0.1  # harness step: 10 Hz on simulation time, like `sim drive`
CONTACT_GAP_S = 0.5  # a contact with the same thing after this pause is a new event
CONTACT_GZ_TOPIC = "/orchados/contacts"  # gz side, written into the run world

# Published by the harness for the robot's stack (the conditions of the scenario).
TOPIC_INFO = "/orchados/info"  # std_msgs/String JSON, transient local
TOPIC_FIX = "/orchados/gnss/fix"  # sensor_msgs/NavSatFix
TOPIC_LOCAL = "/orchados/gnss/pose"  # geometry_msgs/PoseWithCovarianceStamped, frame orchard
TOPIC_QUALITY = "/orchados/gnss/quality"  # std_msgs/String: fixed | float | degraded
TOPIC_LINK = "/orchados/link"  # std_msgs/Bool: true = link up
TOPIC_EVENTS = "/orchados/events"  # std_msgs/String JSON: condition events

# Optional, published by the robot's stack.
TOPIC_ROBOT_EVENTS = "/orchados/robot/events"  # std_msgs/String JSON
TOPIC_WHEEL_SPEED = "/orchados/robot/wheel_speed_mps"  # std_msgs/Float64
TOPIC_POWER = "/orchados/robot/power_w"  # std_msgs/Float64

# Recorded by the harness for the run file (read by `orchados-pipeline sim run-from-bag`).
TOPIC_TRUTH = "/orchados/truth/pose"  # geometry_msgs/PoseStamped, bridged from gz
TOPIC_CONTACTS = "/orchados/truth/contacts"  # ros_gz_interfaces/Contacts, bridged from gz
TOPIC_META = "/orchados/harness/meta"  # std_msgs/String JSON, transient local
TOPIC_SAMPLE = "/orchados/harness/sample"  # std_msgs/String JSON, one per 10 Hz step
TOPIC_RUN_EVENT = "/orchados/harness/event"  # std_msgs/String JSON, run events

# Robot event types the harness passes into the run (orchados.sim_run/1 EventType);
# "task_complete" ends the run instead.
ROBOT_EVENT_TYPES = ("stop", "estop", "jam")
TASK_COMPLETE = "task_complete"

# sensor_msgs/NavSatStatus.status per gnss-sim-v1 quality. NavSatStatus has no RTK
# levels; the exact quality is on TOPIC_QUALITY.
NAVSAT_STATUS = {"fixed": 2, "float": 0, "degraded": 0}  # GBAS_FIX, FIX, FIX
NAVSAT_SERVICE_GPS_GALILEO = 1 | 8

# WGS84
_A = 6378137.0
_F = 1 / 298.257223563
_E2 = _F * (2 - _F)
DEFAULT_ORIGIN = (37.07, 37.38, 0.0)  # Gaziantep, when the scene has no georeference


def scene_origin(scene: dict) -> tuple[float, float, float]:
    """(lat, lon, ellipsoidal height) of the scene frame's origin."""
    g = scene.get("georef") or {}
    if g.get("origin_lat") is not None and g.get("origin_lon") is not None:
        return (
            float(g["origin_lat"]),
            float(g["origin_lon"]),
            float(g.get("origin_height_m") or 0.0),
        )
    return DEFAULT_ORIGIN


def local_to_geodetic(
    x: float, y: float, z: float, origin: tuple[float, float, float]
) -> tuple[float, float, float]:
    """Local east/north/up metres -> (lat, lon, h) on the tangent plane at ``origin``
    (good to millimetres over a parcel)."""
    lat0, lon0, h0 = origin
    p = math.radians(lat0)
    s = math.sin(p)
    w = math.sqrt(1 - _E2 * s * s)
    rn = _A / w  # prime vertical radius
    rm = _A * (1 - _E2) / w**3  # meridian radius
    lat = lat0 + math.degrees(y / (rm + h0))
    lon = lon0 + math.degrees(x / ((rn + h0) * math.cos(p)))
    return lat, lon, h0 + z


def contact_label(name_a: str, name_b: str, robot_name: str) -> str | None:
    """``trunk:<id>`` / ``crown:<id>`` / ``obstacle:<id>`` for a contact between the
    robot and a tree or obstacle, from scoped collision names
    (``model::link::collision``); None for anything else. Same labels as the
    pipeline's ``sim drive``."""
    names = [name_a, name_b]
    robot = [n for n in names if n.split("::")[0] == robot_name]
    other = [n for n in names if n.split("::")[0] != robot_name]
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


class ConditionEdges:
    """Condition events at the edges of link and GNSS quality, exactly as the
    pipeline's ``ProbePolicy`` records them (it starts from link up, quality fixed):
    ``link_lost`` / ``link_restored``, ``gnss_degraded`` {"quality"} / ``gnss_restored``."""

    def __init__(self) -> None:
        self.link = True
        self.quality = "fixed"

    def update(self, t: float, link: bool, quality: str) -> list[dict]:
        ts = round(t, 3)
        out: list[dict] = []
        if link != self.link:
            out.append(event(ts, "link_restored" if link else "link_lost"))
            self.link = link
        if quality != self.quality:
            if quality == "fixed":
                out.append(event(ts, "gnss_restored"))
            else:
                out.append(event(ts, "gnss_degraded", {"quality": quality}))
            self.quality = quality
        return out


def event(t_s: float, type_: str, data: dict | None = None) -> dict:
    return {"t_s": t_s, "type": type_, "data": data or {}}


def dumps(obj) -> str:
    return json.dumps(obj, separators=(",", ":"), sort_keys=True)


def parse_robot_event(text: str) -> dict | None:
    """A robot event from TOPIC_ROBOT_EVENTS: ``{"type": ..., "data": {...}}`` or a
    bare type string. None when it is not one the harness understands."""
    text = text.strip()
    try:
        body = json.loads(text)
    except ValueError:
        body = {"type": text}
    if isinstance(body, str):
        body = {"type": body}
    if not isinstance(body, dict):
        return None
    kind = body.get("type")
    if kind not in (*ROBOT_EVENT_TYPES, TASK_COMPLETE):
        return None
    data = body.get("data") or {}
    return {"type": kind, "data": data if isinstance(data, dict) else {"value": data}}
