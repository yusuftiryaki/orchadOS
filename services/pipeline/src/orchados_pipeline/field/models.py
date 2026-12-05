"""Robot profile, surface zones and the truth of a synthetic field run."""

from __future__ import annotations

import json
from importlib import resources
from pathlib import Path
from typing import Literal

from pydantic import Field

from ..geo import LocalFrame
from ..models import Model, read_model, write_model
from ..sim.materials import SurfaceClass

XY = tuple[float, float]


class RobotProfile(Model):
    """What the physics extraction needs to know about the robot."""

    schema_: Literal["orchados.robot_profile/1"] = Field("orchados.robot_profile/1", alias="schema")
    robot_model: str
    mass_kg: float = Field(gt=0)
    wheel_radius_m: float = Field(gt=0)
    wheel_separation_m: float = Field(gt=0)
    # Mechanical power at the wheels / electrical power above idle.
    drivetrain_efficiency: float = Field(gt=0, le=1)
    idle_power_w: float = Field(ge=0)  # electronics, motors energised, wheels still
    notes: list[str] = Field(default_factory=list)

    model_config = {"extra": "forbid", "populate_by_name": True}


def bundled_robots() -> list[str]:
    folder = resources.files(__package__) / "robots"
    return sorted(
        p.name.removesuffix(".json") for p in folder.iterdir() if p.name.endswith(".json")
    )


def load_robot(name_or_path: str | Path) -> RobotProfile:
    """A bundled profile by name ("maraba-i") or a profile file."""
    p = Path(name_or_path)
    if p.suffix == ".json" and p.exists():
        return read_model(RobotProfile, p)
    res = resources.files(__package__) / "robots" / f"{name_or_path}.json"
    if not res.is_file():
        raise ValueError(
            f"unknown robot {name_or_path!r}: not a file and not one of {bundled_robots()}"
        )
    return RobotProfile.model_validate(json.loads(res.read_text(encoding="utf-8")))


def write_robot(robot: RobotProfile, path: Path) -> Path:
    return write_model(robot, Path(path))


class Zone(Model):
    """A surface class over a polygon in the local frame (metres, x east, y north)."""

    surface: SurfaceClass
    polygon: list[XY]

    def contains(self, x, y):
        """Even-odd rule; x and y are arrays (or scalars) of the same shape."""
        import numpy as np

        x = np.asarray(x, dtype=float)
        y = np.asarray(y, dtype=float)
        inside = np.zeros(np.broadcast(x, y).shape, dtype=bool)
        pts = self.polygon
        n = len(pts)
        for i in range(n):
            x1, y1 = pts[i]
            x2, y2 = pts[(i + 1) % n]
            if y1 == y2:
                continue
            crosses = (y1 > y) != (y2 > y)
            x_at = x1 + (y - y1) * (x2 - x1) / (y2 - y1)
            inside ^= crosses & (x < x_at)
        return inside


def surface_at(zones: list[Zone], x, y):
    """Surface class per point (first zone that contains it), None outside every zone."""
    import numpy as np

    x = np.asarray(x, dtype=float)
    out = np.full(x.shape, None, dtype=object)
    for z in zones:
        m = z.contains(x, y) & (out == None)  # noqa: E711 (object array)
        out[m] = z.surface
    return out


def read_zones(path: Path, frame: LocalFrame) -> list[Zone]:
    """GeoJSON FeatureCollection of Polygons in lon/lat with ``properties.surface``."""
    doc = json.loads(Path(path).read_text(encoding="utf-8"))
    zones = []
    for f in doc.get("features", []):
        geom = f.get("geometry") or {}
        if geom.get("type") != "Polygon":
            continue
        ring = geom["coordinates"][0]
        if len(ring) > 1 and ring[0] == ring[-1]:
            ring = ring[:-1]
        lon = [c[0] for c in ring]
        lat = [c[1] for c in ring]
        e, n = frame.to_en(lat, lon)
        zones.append(
            Zone(
                surface=f["properties"]["surface"],
                polygon=[(float(a), float(b)) for a, b in zip(e, n, strict=True)],
            )
        )
    return zones


def zones_geojson(zones: list[Zone], frame: LocalFrame) -> dict:
    feats = []
    for z in zones:
        xs = [p[0] for p in z.polygon] + [z.polygon[0][0]]
        ys = [p[1] for p in z.polygon] + [z.polygon[0][1]]
        lat, lon = frame.to_latlon(xs, ys)
        ring = [[round(float(a), 9), round(float(b), 9)] for a, b in zip(lon, lat, strict=True)]
        feats.append(
            {
                "type": "Feature",
                "properties": {"surface": z.surface},
                "geometry": {
                    "type": "Polygon",
                    "coordinates": [ring],
                },
            }
        )
    return {"type": "FeatureCollection", "features": feats}


class ZoneTruth(Model):
    slip_at_nominal: float  # 1 - v_ground / v_wheel while driving straight
    rolling_resistance: float  # force / normal load
    roughness_rms_m: float  # RMS of the vertical profile under the wheels
    mu: float  # traction force / normal load while the wheels spin (jam)


class TruthZone(Model):
    zone: Zone
    truth: ZoneTruth


class TruthJam(Model):
    x: float
    y: float
    t_gps_ns: int  # the ground stops here
    duration_s: float


class FieldTruth(Model):
    """What a synthetic field run was generated with (field_truth.json)."""

    schema_: Literal["orchados.field_truth/1"] = Field("orchados.field_truth/1", alias="schema")
    session_id: str
    robot_model: str
    origin: tuple[float, float, float]  # lat, lon, ellipsoidal height of the local frame
    zones: list[TruthZone]
    jams: list[TruthJam]
    gnss_gaps_s: list[tuple[float, float]] = Field(default_factory=list)
    missing_wheel_s: list[tuple[float, float]] = Field(default_factory=list)
    standstills_s: list[tuple[float, float]] = Field(default_factory=list)
    start_gps_ns: int
    duration_s: float

    model_config = {"extra": "forbid", "populate_by_name": True}
