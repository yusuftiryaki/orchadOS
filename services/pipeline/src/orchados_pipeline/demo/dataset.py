# ruff: noqa: E501 - Turkish texts of the dataset read better unwrapped
"""The demo dataset, version 5 (docs/demo-turu.md §8): parcels, slots, trees, visits,
their per-tree classes and values, findings, close-ups and questions (version 1),
the service layer (version 2: weed observations, the weed mowing catalogue row
and its season per fruit species, a done mowing job with proof photos), the
robot fleet (version 3: the mowing is done by the autonomous robot MARABA-I; the
catalogue row names it, the robot model can do the service, the done job carries
the model and the robot as its performer) and LiDAR crown measurements (version
4: tree height, crown diameter, crown volume and crown base of every tree present
in each scan, measured by the pipeline's crown stage from a synthetic cloud of
the drawn trees, demo/lidar.py), the 3D world (version 5, İP17: a world cloud
of parcel A's two scans, sampled from the rendered scene and coloured from its
panoramas by the pipeline's world stage, demo/world.py) and two winter scans of
parcel A (version 6, İP17 Faz 2b: leafless trees before and after pruning, with
the LiDAR skeleton and pruning stages' measurements and world clouds that carry
the branch skeleton and the cut wood, demo/winter.py).

Versions are cumulative: version 6 holds every row of versions 1 to 5 with the
same ids and the same media seeds, plus its own rows, whose ids carry their
version (ids.did). Loading version 2 onto a version 1 target only adds rows;
version 3 adds the robot model link and brings the four mutable rows of version
2 it changed up to date; version 4 only adds measurement rows, version 5 only
the world cloud assets and their files, version 6 only the two winter visits
with their rows and files (docs/demo-turu.md §10.3).

Pure and deterministic: every random choice is seeded from (SEED_VERSION, key)
(rng()). The renderer (render.py) draws what this module says, the SQL emitter
(sqlgen.py) writes the same facts as rows.

Season: the main periodic scans are in July (summer). The report card's pest and
fruit load rows come only from spring and summer metrics (pest_sign_*,
fruit_load_scale), pruning is a winter and harvest_complete a harvest metric
(public.metric_definition.valid_seasons; apps/web/src/lib/expert/season.ts).
The winter scans of version 6 (January and February 2026, winter in every
calendar of test-vectors/season.json) lie between the two summers, so A 2026
summer stays the newest visit.
"""

from __future__ import annotations

import hashlib
import math
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from functools import cached_property

import numpy as np

from ..geo import LocalFrame
from . import ids

DATASET_NAME = "orchados-demo"
DATASET_VERSION = 14
# Media and value seeds stay those of version 1, so the rows and files of version
# 1 come out the same in every later version (cumulative versions, §10.3).
SEED_VERSION = 1
# The version that introduced the service layer rows: their derived ids.
SERVICES_VERSION = 2
# The version that made the robot the performer of the service (IP15 robot fleet,
# owner decision of 2 November 2026). It adds no row with a derived id.
ROBOT_VERSION = 3
# The version that added the LiDAR crown measurements of the scans (IP16, owner
# display of 5 November 2026): their derived ids. Media do not change.
LIDAR_VERSION = 4
# The version that added the 3D world (İP17): the world cloud assets of parcel A's
# scans (world.py); their derived ids. Earlier media do not change.
WORLD_VERSION = 5
# The version that added parcel A's two winter scans (İP17 Faz 2b): the visits, all
# their rows (ids v6) and files; earlier rows and media do not change.
WINTER_VERSION = 6
# The version that added the demo parcels' synthetic weather (İP19-D, demo/weather.py):
# weather cells, daily rows and normals through private.record_weather. No org row,
# no derived id, no media.
WEATHER_VERSION = 7
# The version that made the demo look and walk like the real thing: every image
# re-rendered (leafy pistachio crowns, soil, horizon), the kit's camera height
# (1.6 m), the 2026 scan of parcel A on the full grid (docs/MVP.md, Modül 3) and
# the 3D worlds from a simulated scan of the kit's LiDAR (demo/world.py). A fresh
# start: a target with an older version is reset before loading it (loader).
LOOK_VERSION = 8
# The version that added the demo parcels' synthetic satellite observations (İP21,
# demo/satellite.py) through private.record_satellite. No derived id, no media; a target
# at version 8 gains the rows.
SATELLITE_VERSION = 9
# The version that added the worker's pruning advice of parcel A's winter scan before the
# pruning (İP22, demo/advice.py): one pruning_advice asset (its derived id) and its file,
# a committed bundle. Earlier rows and media do not change.
ADVICE_VERSION = 10
# The version that moved the demo parcels to a real place (owner decision of 2
# December 2026): parcel A lies on a real orchard its owner lent to the demo
# (Mestaatto, its surveyed boundary), parcel B 0.5 km from it. Real satellite
# observations are fetched for A (private.demo_parcel.real_location); the synthetic
# ones stay as the fallback. Every image is re-rendered (the sun and the rows turn
# with the place): a fresh start like version 8.
PLACE_VERSION = 11
# The version that added the hourly weather of the demo parcels' synthetic cell (İP24,
# replaying past weather on the map; demo/weather.py hourly blocks) through
# private.record_weather_hourly. No org row, no derived id, no media: a target at
# version 11 gains the rows.
HOURLY_WEATHER_VERSION = 12
# The version that added the multi-service fleet's other services (spraying, tree-base
# tillage, harvest helper; docs/superpowers/specs/2026-12-03-coklu-hizmet-design.md):
# their unpriced catalogue rows and seasons, the robot unit and station that did the
# jobs, and one done job of each (request, prescription and application record,
# mission and per-tree results, rental window), with proof photos; ids v13.
MULTI_SERVICE_VERSION = 13
# The version that added the tree clouds (single-tree 3D, spec
# docs/superpowers/specs/2026-12-04-tek-agac-design.md §3.3): one tree_clouds asset
# (its derived id) and its file per visit with a world cloud. Earlier rows and media
# do not change: a target at version 13 gains them.
TREE_CLOUDS_VERSION = 14
# Fruit species of the demo parcels (public.fruit_species): pistachio, the
# species the methodology covers.
DEMO_SPECIES = "antep_fistigi"
# Producer of every algorithmic row and file: pipeline name and version.
PRODUCER = "orchados-demo"
PRODUCER_VERSION = "1"
METHODOLOGY = "methodology-v0.1"
# The kit's camera height above the ground (docs/tarama-kiti.md, 20 November 2026).
CAMERA_HEIGHT_M = 1.6
# Today, for the "no future dates" rule.
TODAY = datetime(2026, 10, 28, tzinfo=UTC)

CLASSES = ("healthy", "attention", "problem", "dead", "absent")


def rng(key: str, version: int = SEED_VERSION) -> np.random.Generator:
    """Generator seeded from (seed version, key)."""
    digest = hashlib.sha256(f"{DATASET_NAME}:v{version}:{key}".encode()).digest()
    return np.random.default_rng(int.from_bytes(digest[:8], "little"))


def utc(text: str) -> datetime:
    return datetime.fromisoformat(text).replace(tzinfo=UTC)


# ---------------------------------------------------------------------------------------
# Geometry
# ---------------------------------------------------------------------------------------


@dataclass(frozen=True)
class ParcelSpec:
    key: str  # "A" | "B"
    id: str
    name: str
    village: str
    district: str
    origin_lat: float
    origin_lon: float
    row_azimuth_deg: float  # local x axis, clockwise from north
    rows: int
    positions: int
    row_spacing_m: float
    tree_spacing_m: float
    irrigation: str
    estimated_tree_count: int
    # Boundary in local metres (field survey), counter-clockwise.
    boundary: tuple[tuple[float, float], ...]

    @cached_property
    def frame(self) -> LocalFrame:
        return LocalFrame(self.origin_lat, self.origin_lon)

    def to_en(self, x: float, y: float) -> tuple[float, float]:
        """Local (x along rows, y across) -> east/north metres from the origin."""
        t = math.radians(self.row_azimuth_deg)
        return x * math.sin(t) - y * math.cos(t), x * math.cos(t) + y * math.sin(t)

    def to_latlon(self, x: float, y: float) -> tuple[float, float]:
        e, n = self.to_en(x, y)
        lat, lon = self.frame.to_latlon(e, n)
        return float(lat), float(lon)

    def slot_xy(self, row: int, pos: int) -> tuple[float, float]:
        return (
            self.tree_spacing_m / 2 + (pos - 1) * self.tree_spacing_m,
            self.row_spacing_m / 2 + (row - 1) * self.row_spacing_m,
        )

    @property
    def length_m(self) -> float:
        return self.positions * self.tree_spacing_m

    @property
    def width_m(self) -> float:
        return self.rows * self.row_spacing_m

    @property
    def area_m2(self) -> float:
        return self.length_m * self.width_m


PARCEL_A = ParcelSpec(
    key="A",
    id=ids.PARCEL_A,
    name="Örnek Bahçe – Kuzey",
    village="Örnek Köyü",
    district="Şehitkamil",
    # Version 11: the tree block in the middle of a real orchard, Mestaatto, lent
    # to the demo by its owner (2 December 2026); its boundary below is the
    # owner's survey (docs/demo-turu.md §8.1). Rows along its long side.
    origin_lat=36.806569,
    origin_lon=37.799163,
    row_azimuth_deg=64.1,
    rows=6,
    positions=12,
    row_spacing_m=7.0,
    tree_spacing_m=6.0,
    irrigation="irrigated",
    estimated_tree_count=75,
    boundary=((-13.3, -8.4), (84.2, -7.2), (84.5, 49.3), (-12.2, 50.4)),
)
PARCEL_B = ParcelSpec(
    key="B",
    id=ids.PARCEL_B,
    name="Örnek Bahçe – Dere",
    village="Örnek Köyü",
    district="Şehitkamil",
    # Made up: where version 9 had it from A, 0.5 km south-east. Synthetic only.
    origin_lat=36.803659,
    origin_lon=37.803673,
    row_azimuth_deg=100.0,
    rows=4,
    positions=8,
    row_spacing_m=7.0,
    tree_spacing_m=6.0,
    irrigation="irrigated",
    estimated_tree_count=30,
    boundary=((0.0, 0.0), (48.0, 0.0), (48.0, 28.0), (24.0, 28.6), (0.0, 28.0)),
)
PARCELS = (PARCEL_A, PARCEL_B)


# ---------------------------------------------------------------------------------------
# Slots and trees
# ---------------------------------------------------------------------------------------


@dataclass
class Slot:
    parcel: ParcelSpec
    row: int
    pos: int

    @property
    def code(self) -> str:
        return f"S{self.row}-{self.pos}"

    @property
    def key(self) -> str:
        return f"{self.parcel.key}:{self.code}"

    @property
    def id(self) -> str:
        return ids.did("slot", self.key)

    @property
    def xy(self) -> tuple[float, float]:
        return self.parcel.slot_xy(self.row, self.pos)

    @property
    def latlon(self) -> tuple[float, float]:
        return self.parcel.to_latlon(*self.xy)


@dataclass
class Tree:
    slot: Slot
    sex: str
    graft: str
    age_class: str
    cultivar: str
    stem_form: str
    # Drawing: total height, crown radius, trunk lean (degrees, direction), jitter.
    height_m: float
    crown_r_m: float
    lean_deg: float
    lean_dir_deg: float
    dx: float
    dy: float

    @property
    def id(self) -> str:
        return ids.did("tree", self.slot.key)

    @property
    def code(self) -> str:
        return self.slot.code

    @property
    def xy(self) -> tuple[float, float]:
        x, y = self.slot.xy
        return x + self.dx, y + self.dy


# Parcel layouts. Codes not listed are female, grafted, productive, single stem.
LAYOUT = {
    "A": {
        "empty": {"S2-12", "S5-1"},
        "male": {"S1-6", "S2-3", "S2-10", "S3-8", "S4-5", "S5-11", "S6-7"},
        "ungrafted": {"S1-9", "S4-12", "S6-11"},
        "young": {"S1-12", "S2-1", "S3-1", "S4-1", "S5-2", "S6-1"},
        "old": {"S1-1", "S6-12"},
        "sapling": {"S3-11"},  # young replant, first seen at the inventory
        "multi": {"S4-12", "S2-5"},
    },
    "B": {
        "empty": {"S4-8"},
        "male": {"S1-4", "S2-8", "S4-2"},
        "ungrafted": {"S3-1", "S1-8"},
        "young": {"S4-1", "S4-3"},
        "old": set(),
        "sapling": set(),
        "multi": {"S3-1"},
    },
}


def _cultivar(code: str, sex: str, row: int, pos: int) -> str:
    if sex == "male":
        return "Erkek (tozlayıcı)"
    if (row + pos) % 5 == 0:
        return "Siirt"
    if (row * pos) % 7 == 0:
        return "Uzun"
    return "Kırmızı"


def make_trees(parcel: ParcelSpec) -> tuple[list[Slot], list[Tree]]:
    lay = LAYOUT[parcel.key]
    slots = [
        Slot(parcel, r, p)
        for r in range(1, parcel.rows + 1)
        for p in range(1, parcel.positions + 1)
    ]
    trees = []
    for s in slots:
        if s.code in lay["empty"]:
            continue
        g = rng(f"tree:{s.key}")
        sex = "male" if s.code in lay["male"] else "female"
        age = (
            "sapling"
            if s.code in lay["sapling"]
            else "young"
            if s.code in lay["young"]
            else "old"
            if s.code in lay["old"]
            else "productive"
        )
        height = {"sapling": 1.3, "young": 3.0, "productive": 4.3, "old": 4.9}[age]
        crown = {"sapling": 0.45, "young": 1.35, "productive": 2.0, "old": 2.3}[age]
        if sex == "male":
            height += 0.4
        trees.append(
            Tree(
                slot=s,
                sex=sex,
                graft="ungrafted" if s.code in lay["ungrafted"] else "grafted",
                age_class=age,
                cultivar=_cultivar(s.code, sex, s.row, s.pos),
                stem_form="multi" if s.code in lay["multi"] else "single",
                height_m=float(height * g.uniform(0.92, 1.08)),
                crown_r_m=float(crown * g.uniform(0.9, 1.1)),
                lean_deg=float(g.uniform(1.0, 7.0)),
                lean_dir_deg=float(g.uniform(0, 360)),
                dx=float(g.normal(0, 0.12)),
                dy=float(g.normal(0, 0.12)),
            )
        )
    return slots, trees


# ---------------------------------------------------------------------------------------
# Visits
# ---------------------------------------------------------------------------------------


@dataclass(frozen=True)
class Frame:
    """A camera stop along the scan path."""

    index: int
    x: float
    y: float
    heading_deg: float  # world, clockwise from north
    time: datetime
    quality: float
    # Uploaded image variants: ("full", "preview"), ("preview",) or () (coverage only).
    variants: tuple[str, ...]


@dataclass
class Visit:
    key: str  # A-INV25, A-SCN25, A-SCN26, B-INV26, B-SCN26, A-VER25, B-VER26
    id: str
    parcel: ParcelSpec
    kind: str  # inventory | periodic_scan | verification
    status: str
    day: str  # planned date
    start: datetime
    end: datetime
    published_at: datetime | None
    aisles: tuple[float, ...] = ()  # local y of the driven aisles
    step_m: float = 8.0
    full_variants: bool = False
    # The grid scan (docs/MVP.md, Modül 3): after the aisles along the rows, the
    # cross corridors (local x), then nothing more (the edges are the first and
    # last of each). Frames spread evenly over a corridor, ends included.
    cross: tuple[float, ...] = ()
    # Frames with a full (4K) image when full_variants: those on these aisles,
    # every full_step-th along each; None: all frames.
    full_aisles: tuple[float, ...] | None = None
    full_step: int = 1
    uploaded: frozenset[int] | None = None  # frame indices with a preview; None: all
    weather: dict = field(default_factory=dict)
    # Dataset version that brought the visit: the version of its derived row ids.
    version: int = 1

    @property
    def year(self) -> int:
        return self.start.year

    @property
    def season(self) -> str:
        return SEASON_OF_MONTH[self.start.month]

    def did(self, kind: str, key: str) -> str:
        """Id of a row of this visit (ids.did with the visit's version)."""
        return ids.did(kind, key, self.version)

    @cached_property
    def frames(self) -> list[Frame]:
        if not self.aisles:
            return []
        g = rng(f"frames:{self.parcel.key}:{self.kind}")  # same path in both years
        gy = rng(f"frames:{self.key}")
        p = self.parcel
        out: list[Frame] = []
        t = self.start + timedelta(minutes=8)

        def stops(length: float) -> np.ndarray:
            if self.cross:
                return np.linspace(0.0, length, int(round(length / self.step_m)) + 1)
            return np.arange(0.0, length + 0.01, self.step_m)

        # (fixed coordinate, along x?) per corridor, in driving order.
        corridors = [(y, True) for y in self.aisles] + [(x, False) for x in self.cross]
        along_pts: list[tuple[float, float]] = []
        for a, (fixed, along) in enumerate(corridors):
            run = stops(p.length_m if along else p.width_m)
            order = run if a % 2 == 0 else run[::-1]
            base = p.row_azimuth_deg + (0.0 if along else 90.0)
            heading = base + (0.0 if a % 2 == 0 else 180.0)
            for k, pos in enumerate(order):
                x, y = (float(pos), fixed) if along else (fixed, float(pos))
                if not along and any(math.hypot(x - ax, y - ay) < 1.2 for ax, ay in along_pts):
                    continue  # a crossing already photographed from the aisle
                jx, jy = g.normal(0, 0.25), g.normal(0, 0.15)
                # A year apart the crew walks nearly the same line.
                jx += gy.normal(0, 0.3)
                jy += gy.normal(0, 0.2)
                if not along:
                    jx, jy = jy, jx
                n = len(out)
                if self.uploaded is not None and n not in self.uploaded:
                    variants: tuple[str, ...] = ()
                elif not self.full_variants:
                    variants = ("preview",)
                elif self.full_aisles is None or (
                    along and fixed in self.full_aisles and k % self.full_step == 0
                ):
                    variants = ("full", "preview")
                else:
                    variants = ("preview",)
                out.append(
                    Frame(
                        index=n,
                        x=float(x + jx),
                        y=float(y + jy),
                        heading_deg=float((heading + gy.normal(0, 1.5)) % 360.0),
                        time=t,
                        quality=float(np.clip(0.86 + g.normal(0, 0.05), 0.7, 0.98)),
                        variants=variants,
                    )
                )
                if along:
                    along_pts.append((x, y))
                t += timedelta(seconds=int(self.step_m * 1.8 + gy.integers(0, 6)))
            t += timedelta(seconds=40)
        return out


def _visits() -> list[Visit]:
    A, B = PARCEL_A, PARCEL_B
    # Inventory: every aisle, a frame every 2 m (coverage from both sides, as the
    # pipeline's dense frames); ~16 / ~8 previews kept.
    a_all = tuple(float(y) for y in np.arange(0.0, A.width_m + 0.01, A.row_spacing_m))
    b_all = tuple(float(y) for y in np.arange(0.0, B.width_m + 0.01, B.row_spacing_m))
    a_pos = int(A.length_m // 2) + 1  # frames per aisle
    b_pos = int(B.length_m // 2) + 1

    # Driving order reverses on odd aisles: keep the same x on every aisle.
    def keep(aisles, positions, per_aisle):
        return frozenset(
            a * per_aisle + (p if a % 2 == 0 else per_aisle - 1 - p)
            for a in aisles
            for p in positions
        )

    a_keep = keep((0, 2, 4, 6), (4, 12, 20, 28), a_pos)
    b_keep = keep((1, 3), (0, 8, 16, 24), b_pos)
    clear = {"sky": "clear", "temp_c": 31, "wind": "light"}
    return [
        Visit(
            "A-INV25",
            ids.A_INVENTORY,
            A,
            "inventory",
            "published",
            "2025-06-10",
            utc("2025-06-10 05:40"),
            utc("2025-06-10 08:10"),
            utc("2025-06-16 14:20"),
            aisles=a_all,
            step_m=2.0,
            uploaded=a_keep,
            weather={**clear, "temp_c": 27},
        ),
        Visit(
            "A-VER25",
            ids.did("session", "A-VER25"),
            A,
            "verification",
            "captured",
            "2025-06-12",
            utc("2025-06-12 06:00"),
            utc("2025-06-12 06:40"),
            None,
            weather={**clear, "temp_c": 26},
        ),
        Visit(
            "A-SCN25",
            ids.A_SCAN_2025,
            A,
            "periodic_scan",
            "published",
            "2025-07-15",
            utc("2025-07-15 05:30"),
            utc("2025-07-15 07:45"),
            utc("2025-07-19 15:10"),
            aisles=(0.0, 14.0, 28.0, 42.0),
            weather=clear,
        ),
        Visit(
            "A-SCN26",
            ids.A_SCAN_2026,
            A,
            "periodic_scan",
            "published",
            "2026-07-14",
            utc("2026-07-14 05:35"),
            utc("2026-07-14 07:55"),
            utc("2026-07-18 16:05"),
            # The full grid (dataset version 8): every aisle along the rows, every
            # cross corridor between the tree columns, a frame every ~3.5 m;
            # 4K images on the four aisles of the earlier scans, every 7 m.
            aisles=tuple(float(y) for y in np.arange(0.0, A.width_m + 0.01, A.row_spacing_m)),
            cross=tuple(float(x) for x in np.arange(0.0, A.length_m + 0.01, A.tree_spacing_m)),
            step_m=3.5,
            full_variants=True,
            full_aisles=(0.0, 14.0, 28.0, 42.0),
            full_step=2,
            weather={**clear, "temp_c": 33},
        ),
        Visit(
            "B-INV26",
            ids.B_INVENTORY,
            B,
            "inventory",
            "published",
            "2026-06-09",
            utc("2026-06-09 05:50"),
            utc("2026-06-09 07:20"),
            utc("2026-06-13 11:30"),
            aisles=b_all,
            step_m=2.0,
            uploaded=b_keep,
            weather={**clear, "temp_c": 28},
        ),
        Visit(
            "B-VER26",
            ids.did("session", "B-VER26"),
            B,
            "verification",
            "captured",
            "2026-06-11",
            utc("2026-06-11 06:10"),
            utc("2026-06-11 06:30"),
            None,
            weather={**clear, "temp_c": 27},
        ),
        Visit(
            "B-SCN26",
            ids.B_SCAN_2026,
            B,
            "periodic_scan",
            "published",
            "2026-07-16",
            utc("2026-07-16 05:40"),
            utc("2026-07-16 06:50"),
            utc("2026-07-20 12:45"),
            aisles=(7.0, 21.0),
            step_m=7.0,
            weather={**clear, "temp_c": 32},
        ),
        # Version 6: parcel A in winter, leafless, before and after the pruning
        # (demo/winter.py). The same aisles as the summer scans; previews only.
        Visit(
            "A-WIN26",
            ids.did("session", "A-WIN26", WINTER_VERSION),
            A,
            "periodic_scan",
            "published",
            "2026-01-20",
            utc("2026-01-20 07:40"),
            utc("2026-01-20 09:50"),
            utc("2026-01-23 14:30"),
            aisles=(0.0, 14.0, 28.0, 42.0),
            weather={"sky": "clear", "temp_c": 4, "wind": "light"},
            version=WINTER_VERSION,
        ),
        Visit(
            "A-PRN26",
            ids.did("session", "A-PRN26", WINTER_VERSION),
            A,
            "periodic_scan",
            "published",
            "2026-02-24",
            utc("2026-02-24 07:30"),
            utc("2026-02-24 09:35"),
            utc("2026-02-27 11:15"),
            aisles=(0.0, 14.0, 28.0, 42.0),
            weather={"sky": "partly_cloudy", "temp_c": 8, "wind": "light"},
            version=WINTER_VERSION,
        ),
    ]


# ---------------------------------------------------------------------------------------
# Classes and values per visit
# ---------------------------------------------------------------------------------------

# Class of a tree in a periodic scan; trees not listed are healthy.
CLASSES_BY_SCAN = {
    "A-SCN25": {
        "problem": {"S4-3", "S5-8"},
        "attention": {"S2-9", "S4-10", "S5-4", "S6-5", "S1-7"},
    },
    "A-SCN26": {
        "dead": {"S4-3"},
        "problem": {"S3-6", "S5-8", "S2-9", "S6-5", "S1-7"},
        "attention": {"S5-4", "S4-10", "S1-11", "S2-6", "S3-2", "S4-8", "S5-10", "S6-9", "S1-3"},
        "absent": {"S6-2"},
    },
    "B-SCN26": {"problem": {"S2-5"}, "attention": {"S3-3", "S1-6"}},
    # Version 6, winter 2026: S4-3 is half dry (dead by the summer), S3-6 still
    # healthy (its dry branches come in the spring); the pruning changes no class.
    "A-WIN26": {
        "problem": {"S4-3", "S5-8"},
        "attention": {"S2-9", "S6-5", "S1-7"},
    },
    "A-PRN26": {
        "problem": {"S4-3", "S5-8"},
        "attention": {"S2-9", "S6-5", "S1-7"},
    },
}
FEATURED = ("A", "S3-6")
# Winter visits (version 6): before and after the pruning.
WINTER_BEFORE, WINTER_AFTER = "A-WIN26", "A-PRN26"

PEST = {
    "A-SCN25": {"marked": set(), "mild": {"S4-10", "S2-6"}},
    "A-SCN26": {"marked": {"S4-10"}, "mild": {"S1-11", "S2-6", "S3-2", "S5-10"}},
    "B-SCN26": {"marked": set(), "mild": {"S3-3"}},
}
SPROUTS_DENSE = {"S2-9", "S4-12", "S6-5"}
GUMMOSIS = {"S2-9"}


def tree_class(visit_key: str, code: str) -> str:
    for cls, codes in CLASSES_BY_SCAN.get(visit_key, {}).items():
        if code in codes:
            return cls
    return "healthy"


def tree_values(visit: Visit, tree: Tree, cls: str) -> dict[str, object]:
    """Expert values of one tree in a periodic scan, by metric code.

    An absent tree gets none (nothing to judge); a male tree no fruit load. Winter
    scans get the winter codes (winter_values).
    """
    if cls == "absent":
        return {}
    if visit.season == "winter":
        return winter_values(visit, tree, cls)
    g = rng(f"values:{visit.key}:{tree.code}")
    step = {"healthy": 0, "attention": 1, "problem": 2, "dead": 3}[cls]
    dead_branch = step if step else int(g.random() < 0.12)
    crown = step if step else int(g.random() < 0.1)
    if tree.age_class == "sapling":
        dead_branch = crown = 0
    v: dict[str, object] = {
        "dead_branch_scale": dead_branch,
        "crown_density_scale": crown,
        "trunk_base_scale": (
            (2 if visit.year == 2026 else 1)
            if tree.code in GUMMOSIS
            else 1
            if cls == "dead" or g.random() < 0.06
            else 0
        ),
        "dieback_pattern": {
            "healthy": "none",
            "attention": "tip_dieback",
            "problem": "one_sided",
            "dead": "top_down",
        }[cls],
        "dried_leaves_attached": cls in ("problem", "dead"),
        "basal_sprout_level": (
            "dense"
            if tree.code in SPROUTS_DENSE or tree.graft == "ungrafted"
            else "few"
            if g.random() < 0.2
            else "none"
        ),
    }
    pest = PEST.get(visit.key, {})
    severity = (
        "marked"
        if tree.code in pest.get("marked", ())
        else "mild"
        if tree.code in pest.get("mild", ())
        else "none"
    )
    v["pest_sign_severity"] = severity
    if severity != "none":
        v["pest_sign_type"] = "psylla"
    if tree.sex == "female":
        if tree.age_class == "sapling" or cls == "dead":
            fruit = 0
        elif visit.year == 2025:  # "on" year
            fruit = {
                "healthy": int(g.choice([2, 3], p=[0.45, 0.55])),
                "attention": 2,
                "problem": 1,
            }[cls]
        else:  # "off" year: alternate bearing
            fruit = {
                "healthy": int(g.choice([1, 2], p=[0.35, 0.65])),
                "attention": 1,
                "problem": int(g.integers(0, 2)),
            }[cls]
        if tree.age_class == "young" and fruit > 1:
            fruit -= 1
        v["fruit_load_scale"] = fruit
    return v


def pruning_cuts(tree: Tree) -> int:
    """Branches the gardener cut on the tree between the winter scans (version 6).

    Productive and old trees get 2 to 4 thinning cuts, young trees at most one,
    the sapling, the dying S4-3 and about one in eight of the others none.
    """
    if tree.slot.parcel.key != "A" or tree.age_class == "sapling" or tree.code == "S4-3":
        return 0
    g = rng(f"pruning:{tree.slot.key}")
    if g.random() < 0.12:
        return 0
    if tree.age_class == "young":
        return int(g.integers(0, 2))
    return int(g.integers(2, 5))


def pruning_status(cuts: int) -> str:
    """The expert's pruning_status after the pruning (methodology 4.3)."""
    return "done" if cuts >= 3 else "partial" if cuts else "not_done"


def winter_values(visit: Visit, tree: Tree, cls: str) -> dict[str, object]:
    """Expert values of one tree in a winter scan (the codes valid in winter that the
    report card reads, sqlgen.portal_codes): no leaves, no fruit, no pests; pruning
    not done before the pruning visit."""
    g = rng(f"values:{visit.key}:{tree.code}")
    step = {"healthy": 0, "attention": 1, "problem": 2, "dead": 3}[cls]
    dead_branch = step if step else int(g.random() < 0.08)
    if tree.age_class == "sapling":
        dead_branch = 0
    cuts = pruning_cuts(tree) if visit.key == WINTER_AFTER else 0
    return {
        "dead_branch_scale": dead_branch,
        "trunk_base_scale": (
            (2 if visit.year == 2026 else 1)
            if tree.code in GUMMOSIS
            else 1
            if cls == "dead" or g.random() < 0.06
            else 0
        ),
        "dieback_pattern": {
            "healthy": "none",
            "attention": "tip_dieback",
            "problem": "one_sided",
            "dead": "top_down",
        }[cls],
        "basal_sprout_level": (
            "dense"
            if tree.code in SPROUTS_DENSE or tree.graft == "ungrafted"
            else "few"
            if g.random() < 0.2
            else "none"
        ),
        "frost_damage_scale": 0,
        "pruning_status": pruning_status(cuts),
    }


# Inventory: the expert's first observations (inventory report, "ilk gözlemler").
INVENTORY_CODES = (
    "dieback_pattern",
    "dried_leaves_attached",
    "basal_sprout_level",
    "trunk_base_scale",
)


def inventory_values(visit: Visit, tree: Tree) -> dict[str, object]:
    g = rng(f"inventory:{visit.key}:{tree.code}")
    weak = tree.code in ("S4-3", "S5-8") and visit.parcel.key == "A"
    return {
        "dieback_pattern": "tip_dieback" if weak else "none",
        "dried_leaves_attached": False,
        "basal_sprout_level": "dense"
        if tree.graft == "ungrafted"
        else "few"
        if g.random() < 0.15
        else "none",
        "trunk_base_scale": 1 if tree.code in GUMMOSIS else 0,
    }


# ---------------------------------------------------------------------------------------
# Findings, close-ups, questions
# ---------------------------------------------------------------------------------------


@dataclass(frozen=True)
class Finding:
    visit: str
    key: str  # unique within the visit: slot code or a parcel-level name
    kind: str
    severity: str
    description: str
    recommendation: str
    tree: str | None = None  # slot code
    zone: str | None = None  # zone key
    closeups: tuple[str, ...] = ()  # macro scene kinds (closeups.py)

    @property
    def id(self) -> str:
        return ids.did("finding", f"{self.visit}:{self.key}")


FINDINGS = (
    # A, summer 2026
    Finding(
        "A-SCN26",
        "S3-6",
        "dead_branch",
        "medium",
        "S3-6: tacın kuzey yarısında %25–30 kuru dal; yapraklar dalda kurumuş. Geçen yaz ağaç sağlıklıydı.",
        "Kuru dallar kış budamasında sağlam dokuya kadar alınsın; kesik yerleri macunlansın. "
        "İlkbaharda yeni sürgünler yakın planla kontrol edilecek.",
        tree="S3-6",
        closeups=("dry_twig", "leaflets_dry", "leaflets"),
    ),
    Finding(
        "A-SCN26",
        "S5-8",
        "dead_branch",
        "medium",
        "S5-8: tacın güneybatısında kuru dallar, bir yılda belirgin artış.",
        "Kış budamasında kuru dallar alınsın; sulama hattında bu ağaca su gidip gitmediği kontrol edilsin.",
        tree="S5-8",
        closeups=("dry_twig", "leaflets_dry"),
    ),
    Finding(
        "A-SCN26",
        "S2-9",
        "trunk_damage",
        "medium",
        "S2-9: gövde dibinde yara ve zamk akıntısı; çevresinde yoğun dip sürgünü.",
        "Yara çevresi temizlenip kurutulsun, dip sürgünleri alınsın; gövde dibinde su birikmemesine dikkat edilsin.",
        tree="S2-9",
        closeups=("bark_gum", "bark"),
    ),
    Finding(
        "A-SCN26",
        "S6-5",
        "canopy_dieback",
        "medium",
        "S6-5: tacın tek yanında kuruma ve seyrelme.",
        "Bir sonraki ziyarette yakından bakılsın; kök boğazı ve sulama kontrol edilsin.",
        tree="S6-5",
        closeups=("leaflets_dry", "dry_twig"),
    ),
    Finding(
        "A-SCN26",
        "S1-7",
        "dead_branch",
        "low",
        "S1-7: alt dallarda tek tük kuru dal.",
        "Kış budamasında alınsın.",
        tree="S1-7",
    ),
    Finding(
        "A-SCN26",
        "S4-3",
        "dead_tree",
        "high",
        "S4-3: ağaçta canlı yaprak ve sürgün yok; geçen yıl tacın yarısı kuruydu.",
        "Söküm ve aynı yere yeni dikim değerlendirilsin; çevredeki ağaçlara geçen bir hastalık belirtisi görülmedi.",
        tree="S4-3",
        closeups=("dry_twig", "bark"),
    ),
    Finding(
        "A-SCN26",
        "S6-2",
        "missing_tree",
        "high",
        "S6-2: envanterde ve geçen yaz kayıtlı ağaç bu ziyarette yerinde görülmedi; yerde kesim izi var.",
        "Ağacın ne zaman ve neden kesildiğini bahçıvanınıza sorun; yeni dikim istenirse envantere eklenir.",
        tree="S6-2",
    ),
    Finding(
        "A-SCN26",
        "S4-10",
        "pest_sign",
        "medium",
        "S4-10: yapraklarda yapışkanlık, siyah is ve psil belirtisi; tacın tamamında.",
        "Bölgedeki uyarı sistemine göre psil mücadelesi bahçıvanla planlansın; komşu ağaçlar izlensin.",
        tree="S4-10",
        closeups=("psyllid", "leaflets"),
    ),
    Finding(
        "A-SCN26",
        "S1-11",
        "pest_sign",
        "low",
        "S1-11: birkaç yaprakta hafif psil belirtisi.",
        "Şimdilik izlenmesi yeterli; bir sonraki ziyarette yeniden bakılacak.",
        tree="S1-11",
        closeups=("psyllid", "leaflets"),
    ),
    Finding(
        "A-SCN26",
        "S5-4",
        "other",
        "low",
        "S5-4: yapraklarda genel sararma; taç seyrelmeye başlamış.",
        "Toprak nemi ve gübreleme bahçıvanla gözden geçirilsin; gerekirse yaprak analizi yapılsın.",
        tree="S5-4",
        closeups=("leaflets_yellow", "leaflets"),
    ),
    Finding(
        "A-SCN26",
        "S1-3",
        "other",
        "low",
        "S1-3: salkımların bir kısmı boş; meyve tutumu düşük.",
        "Var-yok yılı etkisi olabilir; tozlayıcı erkek ağaçların çiçeklenmesi gelecek bahar izlensin.",
        tree="S1-3",
        closeups=("empty_cluster", "leaflets"),
    ),
    Finding(
        "A-SCN26",
        "irrigation",
        "irrigation_leak",
        "low",
        "Güney kenardaki ana sulama hattında, S1-4 hizasında sızıntı ve ıslak toprak.",
        "Bağlantı parçası bahçıvan tarafından değiştirilsin; sızıntı sürerse ilk sıradaki ağaçlar fazla su alır.",
        zone="irrigation_line",
    ),
    Finding(
        "A-SCN26",
        "weeds",
        "other",
        "low",
        "Kuzey kenarda (5. ve 6. sıra arası) diz boyunu geçen kuru ot; hasatta yangın riski.",
        "Hasattan önce biçilsin ya da sürülsün.",
        zone="north_strip",
    ),
    # A, summer 2025
    Finding(
        "A-SCN25",
        "S4-3",
        "dead_branch",
        "medium",
        "S4-3: tacın yarısına yakın kuru dal.",
        "Kış budamasında kuru dallar alınsın; ağaç gelecek yıl yakından izlensin.",
        tree="S4-3",
    ),
    Finding(
        "A-SCN25",
        "S5-8",
        "dead_branch",
        "medium",
        "S5-8: tacın güneybatısında kuru dallar.",
        "Kış budamasında alınsın.",
        tree="S5-8",
    ),
    Finding(
        "A-SCN25",
        "S2-9",
        "trunk_damage",
        "low",
        "S2-9: gövde dibinde küçük yara, hafif zamklanma.",
        "Yara izlenmeli; çapa ile gövdeye zarar verilmemeli.",
        tree="S2-9",
    ),
    Finding(
        "A-SCN25",
        "S4-10",
        "pest_sign",
        "low",
        "S4-10: birkaç yaprakta hafif psil belirtisi.",
        "İzlenmesi yeterli.",
        tree="S4-10",
    ),
    Finding(
        "A-SCN25",
        "weeds",
        "other",
        "low",
        "Kuzey kenarda yabancı ot.",
        "Temmuz sonuna kadar biçilsin.",
        zone="north_strip",
    ),
    # B, summer 2026
    Finding(
        "B-SCN26",
        "S2-5",
        "dead_branch",
        "medium",
        "S2-5: tacın batı yanında kuru dallar.",
        "Kış budamasında kuru dallar alınsın.",
        tree="S2-5",
        closeups=("dry_twig", "leaflets_dry"),
    ),
    Finding(
        "B-SCN26",
        "S3-3",
        "pest_sign",
        "low",
        "S3-3: yapraklarda hafif psil belirtisi.",
        "İzlenmesi yeterli; bir sonraki ziyarette yeniden bakılacak.",
        tree="S3-3",
        closeups=("psyllid",),
    ),
    Finding(
        "B-SCN26",
        "irrigation",
        "irrigation_leak",
        "low",
        "Kuyu çıkışında vanada damlama.",
        "Vananın contası değiştirilsin.",
        zone="well",
    ),
)

# (key, parcel, kind, name, local geometry: point (x, y) or line ((x, y), ...))
ZONES = (
    ("gate", "A", "gate", "Ana kapı", (-0.3, 21.0)),
    ("well", "A", "well", "Kuyu", (74.0, 39.0)),
    ("irrigation_line", "A", "irrigation_line", "Ana sulama hattı", ((1.0, 1.2), (71.0, 1.2))),
    ("north_strip", "A", "other", "Kuzey kenar şeridi", ((1.0, 41.0), (71.0, 41.0))),
    ("gate", "B", "gate", "Kapı", (0.0, 14.0)),
    ("well", "B", "well", "Kuyu", (49.5, 26.0)),
)


@dataclass(frozen=True)
class Question:
    key: str
    parcel: str
    author: str  # persona id
    body: str
    reply: str
    tree: str | None = None
    finding: str | None = None  # Finding id key "visit:key"


QUESTIONS = (
    Question(
        "q-s3-6",
        "A",
        ids.OWNER,
        "S3-6'daki kuru dallar geçen yaz yoktu. Ağacı kaybetme riskimiz var mı, budamayı beklemeli miyiz?",
        "Fotoğraflarda kuruma tacın kuzey yarısında ve dal uçlarından başlıyor; gövde ve kök boğazı sağlam görünüyor. "
        "Ağacı kaybetme riski şu an düşük. Kuru dalları kış budamasında almak yeterli; ilkbaharda yeni sürgünlere "
        "yakın planla yeniden bakacağız.",
        tree="S3-6",
    ),
    Question(
        "q-irrigation",
        "A",
        ids.VIEWER,
        "Sulama hattındaki sızıntı ağaçlara zarar verir mi? Ne kadar sürede onarılmalı?",
        "Sızıntı ilk sıradaki birkaç ağacın dibinde sürekli ıslaklık yapıyor; uzun sürerse kök boğazında çürüme "
        "riskini artırır. Bağlantı parçasının bir iki hafta içinde değiştirilmesini öneririz. Bir sonraki ziyarette "
        "bu bölgeyi ayrıca kontrol edeceğiz.",
        finding="A-SCN26:irrigation",
    ),
)

# Verification visit items: (slot code, reasons, tree present, note)
VERIFICATION = {
    "A-VER25": (
        ("S2-12", ("empty_slot",), False, "Yer boş; dikim izi yok."),
        ("S5-1", ("empty_slot",), False, "Yer boş."),
        ("S3-11", ("possible_sapling",), True, "Yeni dikilmiş fidan, aşılı."),
        ("S4-12", ("unsure", "multi_stem"), True, "Çok gövdeli, aşısız ağaç."),
    ),
    "B-VER26": (("S4-8", ("empty_slot",), False, "Yer boş."),),
}
UNSURE_LABELS = {("A", "S4-12")}


# ---------------------------------------------------------------------------------------
# Service layer: weed mowing (docs/MVP.md Module 6, IP15)
# ---------------------------------------------------------------------------------------

# The field question "Bahçede yabani ot ne boyda?" (weed_height, parcel subject),
# answered once in spring and summer visits; by visit key. A's tall weeds match the
# north strip finding; B was mowed three weeks before its scan.
WEED_HEIGHTS = {"A-SCN26": "tall", "B-SCN26": "short"}
# Field protocol of the question by season (apps/field closeup_protocol.dart).
FIELD_PROTOCOL = {"spring": "spring-v0.2", "summer": "summer-v0.3"}
# Months of the visits in this dataset; season.ts: June-July summer, January and
# February winter (every calendar of test-vectors/season.json).
SEASON_OF_MONTH = {1: "winter", 2: "winter", 6: "summer", 7: "summer"}
FIELD_QUESTION_METHOD = "field_question"

# The demo org's catalogue row, as the migrations seed it for other orgs
# (20261106100100_service_layer.sql skips demo orgs; the description as
# 20261107100000_robot_fleet.sql has it: the service is presented as done by the
# autonomous robot MARABA-I). No price: prices live in the versioned price list
# (price_list_service_item) and the demo org has none, so the portal shows "Fiyat
# teklifle bildirilir" and ops enters the amount of a job.
SERVICE_TYPE = {
    "code": "weed_mowing",
    "name": "Yabani ot biçme",
    "description": "orchadOS ot biçme hizmeti: parseldeki yabani otları otonom robotumuz "
    "MARABA-I biçer. Öncesi ve sonrası fotoğrafları parsel kaydına eklenir.",
    "operation_kind": "mowing",
    "season_start_month": 3,
    "season_start_day": 1,
    "season_end_month": 6,
    "season_end_day": 30,
    "recommend_from_weed_height": "medium",
    "observation_max_age_days": 60,
    "sort_order": 10,
}
# Season window of the service per fruit species (public.service_type_season), as
# the migration seeds it: 1 March - 30 June for every species in public.fruit_species.
SERVICE_SEASON = (3, 1, 6, 30)
# Service terms the owner accepted (20261107200000_legal_text_service_terms_v2.sql).
SERVICE_TERMS_VERSION = "bakim-v2-taslak"
PRICING_RULE = "service-v1"
# The robot model that does the mowing (public.robot_model, a global lookup seeded
# by 20261107100000_robot_fleet.sql; not demo data): linked to the demo org's
# catalogue row (public.service_type_robot_model) and chosen on the done job.
ROBOT_MODEL_ID = "91600000-0000-4000-8000-000000000001"
ROBOT_MODEL_CODE = "maraba_i"


@dataclass(frozen=True)
class CatalogService:
    """A row of the demo org's catalogue (public.service_type) and its season per
    fruit species (public.service_type_season), with the version of its derived id."""

    row: dict
    season: tuple[int, int, int, int]
    version: int

    @property
    def code(self) -> str:
        return self.row["code"]

    @property
    def id(self) -> str:
        return ids.did("service_type", self.code, self.version)

    @property
    def operation_kind(self) -> str:
        return self.row["operation_kind"]

    @property
    def work_mode(self) -> str:
        return self.row.get("work_mode", "area_coverage")


MOWING = CatalogService(SERVICE_TYPE, SERVICE_SEASON, SERVICES_VERSION)

# Version 13: the multi-service fleet's other services (docs/superpowers/specs/
# 2026-12-03-coklu-hizmet-design.md §5.1-5.2), as supabase/sim/multi-service.sql
# defines them for the simulation, with the demo's own words and seasons (the
# agronomist's advice, docs/uzman-ajan-onerileri.md "Demo turu: çok hizmetli örnek
# işler"). Unpriced like mowing; no robot model is linked (MARABA-I mows; the
# simulation models are never on a hosted project), so the cards carry no robot badge.
PARAMS_SCHEMA = "orchados.params/1"
SPRAYING = CatalogService(
    {
        "code": "spraying",
        "name": "İlaçlama",
        "description": "Robot, sizin ziraat mühendisinizin yazdığı e-reçetedeki ürünü "
        "reçetedeki doz ve su miktarıyla bahçenize uygular. Reçeteyi siz getirirsiniz; biz "
        "reçete yazmaz, ilaç önermeyiz. Uygulamanın kaydını (ürün, miktar, saat) ve hasattan "
        "önce bekleme süresini talep sayfasında görürsünüz.",
        "operation_kind": "spraying",
        "season_start_month": 2,
        "season_start_day": 15,
        "season_end_month": 11,
        "season_end_day": 15,
        "recommend_from_weed_height": None,
        "observation_max_age_days": 60,
        "sort_order": 20,
        "work_mode": "area_coverage",
        "param_schema": {"schema": PARAMS_SCHEMA, "version": 1, "fields": []},
        "notice_name": "ilaçlama",
        "rental_min_minutes": None,
        "rental_step_minutes": None,
    },
    (2, 15, 11, 15),
    MULTI_SERVICE_VERSION,
)
TILLAGE = CatalogService(
    {
        "code": "tree_tillage",
        "name": "Ağaç dibi toprak işleme",
        "description": "Robot, ağaçlarınızın dibini gövdenin çevresinde seçtiğiniz genişlik "
        "ve derinlikte frezeyle işler. Yaklaşamadığı ağacı atlar ve nedenini yazar; hangi "
        "ağaçların işlendiğini talep sayfasında görürsünüz.",
        "operation_kind": "tillage",
        "season_start_month": 10,
        "season_start_day": 1,
        "season_end_month": 5,
        "season_end_day": 15,
        "recommend_from_weed_height": None,
        "observation_max_age_days": 60,
        "sort_order": 30,
        "work_mode": "per_tree",
        "param_schema": {
            "schema": PARAMS_SCHEMA,
            "version": 1,
            "fields": [
                {
                    "key": "radius_m",
                    "type": "number",
                    "label": "Gövdeden yarıçap",
                    "unit": "m",
                    "optional": True,
                    "min": 0.3,
                    "max": 1.5,
                    "step": 0.1,
                    "help": "Boş bırakırsanız aparatın varsayılanı.",
                },
                {
                    "key": "depth_cm",
                    "type": "number",
                    "label": "Derinlik",
                    "unit": "cm",
                    "optional": True,
                    "min": 5,
                    "max": 20,
                    "step": 1,
                },
                {
                    "key": "excluded_rows",
                    "type": "row_list",
                    "label": "İşlenmeyecek sıralar",
                    "optional": True,
                },
            ],
        },
        "notice_name": "ağaç dibi toprak işleme",
        "rental_min_minutes": None,
        "rental_step_minutes": None,
    },
    (10, 1, 5, 15),
    MULTI_SERVICE_VERSION,
)
HARVEST_HELPER = CatalogService(
    {
        "code": "harvest_helper",
        "name": "Hasat yardımcısı",
        "description": "Seçtiğiniz gün ve saatlerde kumandalı bir taşıyıcı robot bahçenize "
        "gelir, dolan çuvalları ağaçların arasından yükleme yerine taşır. Robot fıstık "
        "toplamaz; kumandayı sizin ekibiniz kullanır. Ücret kiralanan saate göredir.",
        "operation_kind": "harvest",
        "season_start_month": 8,
        "season_start_day": 5,
        "season_end_month": 9,
        "season_end_day": 30,
        "recommend_from_weed_height": None,
        "observation_max_age_days": 60,
        "sort_order": 40,
        "work_mode": "hourly_rental",
        "param_schema": {
            "schema": PARAMS_SCHEMA,
            "version": 1,
            "fields": [
                {"key": "date", "type": "date", "label": "Tarih"},
                {"key": "start", "type": "time", "label": "Başlangıç", "step": 30},
                {"key": "end", "type": "time", "label": "Bitiş", "step": 30},
                {
                    "key": "operator_name",
                    "type": "text",
                    "label": "Kumandayı kullanacak kişi",
                    "optional": True,
                    "max_length": 80,
                },
            ],
        },
        "notice_name": "hasat yardımcısı",
        "rental_min_minutes": 120,
        "rental_step_minutes": 30,
    },
    (8, 5, 9, 30),
    MULTI_SERVICE_VERSION,
)
CATALOG = (MOWING, SPRAYING, TILLAGE, HARVEST_HELPER)
# Session kind of a job by its operation (fleet_commit, ops_schedule_service_request).
JOB_SESSION_KIND = {"mowing": "mowing", "tillage": "tillage", "spraying": "spraying"}

# Version 13: the robot unit and the station of the demo org's jobs. The robot is a
# MARABA-I unit (the one robot model every project has; robot_model is a global
# lookup and the simulation models never reach a hosted project); the owner never
# reads robots, only the job record. Its Auth user is the robot persona (ids.ROBOT).
ROBOT_NAME = "Örnek robot"
STATION_NAME = "Örnek istasyon (ilaç depolu)"
# The sprayer's tank (as the simulation's 200 L tank; the mission carries it).
TANK_L = 200.0


@dataclass(frozen=True)
class ServicePhoto:
    phase: str  # before | after
    scene: str  # closeups.SERVICE_SCENES
    time: datetime

    def key(self, job: ServiceJob) -> str:
        return f"{job.short}-{self.phase.upper()}"


@dataclass(frozen=True)
class RobotMission:
    """Version 13: the robot's order of a job as robot_dispatch snapshots it and
    robot_finish_order closes it (done). The site and the mission body are made in SQL
    by the database's own functions (robot_site, service_trees, the boundary's point);
    `result` is order_result's result for coverage and rental missions; per_tree
    missions report every tree done except `skipped` (slot code -> reason)."""

    dispatched_at: datetime
    accepted_at: datetime
    finished_at: datetime
    result: dict = field(default_factory=dict)
    skipped: tuple[tuple[str, str], ...] = ()
    tree_radius_m: float = 1.0


@dataclass(frozen=True)
class Prescription:
    """Version 13: the owner's e-prescription of a spraying (synthetic product and
    registration number; the agronomist's values, docs/uzman-ajan-onerileri.md §12),
    ops' approval, the product received at the station, the tanks prepared on the job
    day and the unopened rest returned to the owner."""

    product_name: str
    registration_no: str
    dose_per_donum: float
    dose_unit: str
    water_l_per_donum: float
    target_pest: str
    phi_days: int
    rei_hours: int
    prescribed_on: str
    valid_days: int
    submitted_at: datetime
    reviewed_at: datetime
    received_at: datetime  # at the station, with its label photo
    received_qty: float  # one bottle, in dose_unit
    prepared_at: datetime  # the tanks, on the job day
    returned_at: datetime  # the rest of the bottle, to the owner


@dataclass(frozen=True)
class ServiceJob:
    """A done robot job: request, schedule, the robot's day, proof photos, payment.

    Version 2: B's weed mowing in the 2026 season, after B's inventory and before its
    July scan; the request needs the walked boundary's area. The service was not
    priced, so the request froze no estimate and ops entered the amount when
    scheduling. The owner asked for an early job inside the 14-day withdrawal period
    (H37), so the day is nine days after the request. The owner chose MARABA-I (the
    service's only model) and the robot did the job (version 3): the operation and
    the job session record the robot as the performer, as
    ops_complete_service_request does by default for mowing.

    Version 13: one done job of each other service, unpriced the same way, with the
    robot's mission (spraying also its prescription chain, the rental its window);
    no robot model on the request (none is linked to these services).
    """

    key: str
    short: str  # stamp prefix of its photos
    parcel: ParcelSpec
    number: str
    requested_at: datetime
    preferred_window: str
    customer_note: str | None
    early_performance: bool
    scheduled_at: datetime  # ops confirmed the amount and the day
    scheduled_date: str
    work_start: datetime  # the job day at 08:00 Turkey time (ops_complete_service_request)
    done_at: datetime  # ops closed the job
    completed_on: str
    payment_on: str
    payment_method: str
    # The amount ops entered when scheduling (VAT included): the service had no
    # price in a published price list, so the request froze no estimate.
    quote_total_kurus: int
    photos: tuple[ServicePhoto, ...]
    # Fixed ids (docs/demo-turu.md §8.1): the job's session (media are filed under
    # it) and the request (the guided tour and the tests open its page).
    id: str
    request_id: str
    # Version 3: the robot model the owner chose and who did the job (internal).
    robot_model_id: str | None = ROBOT_MODEL_ID
    performer: str = "robot"
    # Version 13: the catalogue row, the version of the job's derived ids, the
    # request's parameters (as service_params_check normalizes them), the rental
    # window, the robot's mission and the spraying's prescription.
    service: CatalogService = MOWING
    version: int = SERVICES_VERSION
    params: tuple[tuple[str, object], ...] = ()
    rental: tuple[datetime, datetime] | None = None
    mission: RobotMission | None = None
    prescription: Prescription | None = None

    @property
    def operation_id(self) -> str:
        return ids.did("operation", self.key, self.version)

    @property
    def season_year(self) -> int:
        return self.requested_at.year

    @property
    def session_kind(self) -> str:
        return JOB_SESSION_KIND.get(self.service.operation_kind, "manual_entry")

    @property
    def param_dict(self) -> dict:
        return dict(self.params)

    @property
    def mission_id(self) -> str:
        return ids.did("robot_mission", self.key, self.version)


SERVICE_JOBS = (
    ServiceJob(
        key="B-MOW26",
        short="B26M",
        parcel=PARCEL_B,
        number="H-2026-000001",
        requested_at=utc("2026-06-15 07:20"),
        preferred_window="asap",
        customer_note="Otlar dizi geçti; hasattan önce biçilmesini istiyoruz.",
        early_performance=True,
        scheduled_at=utc("2026-06-16 08:05"),
        scheduled_date="2026-06-24",
        work_start=utc("2026-06-24 05:00"),
        done_at=utc("2026-06-24 15:30"),
        completed_on="2026-06-24",
        payment_on="2026-06-26",
        payment_method="transfer",
        quote_total_kurus=300000,
        photos=(
            ServicePhoto("before", "grass_tall", utc("2026-06-24 05:12")),
            ServicePhoto("after", "grass_mowed", utc("2026-06-24 08:41")),
        ),
        id=ids.B_MOWING_2026,
        request_id=ids.B_MOWING_2026_REQUEST,
    ),
)

# Version 13: one done job of each other service (the agronomist's dates and values,
# docs/uzman-ajan-onerileri.md §12; synthetic, uncalibrated, no real product). The
# order of the season: A's spraying against psyllid after its July scan (the owner's
# own agronomist prescribed it; the demo never claims orchadOS recommended it), A's
# harvest helper once the pre-harvest interval is over, B's tree-base tillage after
# the first autumn rain (one row; the owner excluded the others).
ROBOT_JOBS = (
    ServiceJob(
        key="A-SPR26",
        short="A26S",
        parcel=PARCEL_A,
        number="H-2026-000002",
        requested_at=utc("2026-07-17 16:40"),
        preferred_window="asap",
        customer_note="Ziraat mühendisimizin reçetesi ektedir; sabah erken uygulanmasını istiyoruz.",
        early_performance=True,
        scheduled_at=utc("2026-07-19 07:30"),
        scheduled_date="2026-07-21",
        work_start=utc("2026-07-21 05:00"),
        done_at=utc("2026-07-21 10:15"),
        completed_on="2026-07-21",
        payment_on="2026-07-24",
        payment_method="transfer",
        quote_total_kurus=420000,
        photos=(
            ServicePhoto("before", "spray_before", utc("2026-07-21 02:52")),
            ServicePhoto("after", "spray_after", utc("2026-07-21 06:41")),
        ),
        id=ids.A_SPRAYING_2026,
        request_id=ids.A_SPRAYING_2026_REQUEST,
        robot_model_id=None,
        service=SPRAYING,
        version=MULTI_SERVICE_VERSION,
        mission=RobotMission(
            dispatched_at=utc("2026-07-21 02:40"),
            accepted_at=utc("2026-07-21 03:00"),
            finished_at=utc("2026-07-21 06:30"),
            # 548 L of the 560 L mix (three tanks, two refills).
            result={"applied_mix_l": 548, "refills": 2},
        ),
        prescription=Prescription(
            product_name="ÖRNEK-İNSEKTİSİT 10 EC",
            registration_no="DEMO-0000",
            dose_per_donum=50.0,
            dose_unit="ml",
            water_l_per_donum=100.0,
            target_pest="Antep fıstığı psili (Agonoscena pistaciae)",
            phi_days=21,
            rei_hours=24,
            prescribed_on="2026-07-17",
            valid_days=30,
            submitted_at=utc("2026-07-17 16:45"),
            reviewed_at=utc("2026-07-18 07:10"),
            received_at=utc("2026-07-18 14:20"),
            received_qty=1000.0,
            prepared_at=utc("2026-07-21 02:15"),
            returned_at=utc("2026-07-24 09:00"),
        ),
    ),
    ServiceJob(
        key="A-HRV26",
        short="A26H",
        parcel=PARCEL_A,
        number="H-2026-000003",
        requested_at=utc("2026-08-12 18:05"),
        preferred_window="flexible",
        customer_note=None,
        early_performance=False,
        scheduled_at=utc("2026-09-01 15:00"),
        scheduled_date="2026-09-02",
        work_start=utc("2026-09-02 05:00"),
        done_at=utc("2026-09-02 12:20"),
        completed_on="2026-09-02",
        payment_on="2026-09-04",
        payment_method="transfer",
        # Six hours; ops entered the amount (unpriced service).
        quote_total_kurus=540000,
        photos=(
            ServicePhoto("before", "harvest_before", utc("2026-09-02 03:58")),
            ServicePhoto("after", "harvest_after", utc("2026-09-02 10:05")),
        ),
        id=ids.A_HARVEST_2026,
        request_id=ids.A_HARVEST_2026_REQUEST,
        robot_model_id=None,
        service=HARVEST_HELPER,
        version=MULTI_SERVICE_VERSION,
        params=(("date", "2026-09-02"), ("start", "07:00"), ("end", "13:00")),
        # 07.00-13.00 Turkey time.
        rental=(utc("2026-09-02 04:00"), utc("2026-09-02 10:00")),
        mission=RobotMission(
            dispatched_at=utc("2026-09-02 03:10"),
            accepted_at=utc("2026-09-02 03:12"),
            finished_at=utc("2026-09-02 10:25"),
            result={"remote_min": 95, "distance_m": 1900, "stops": 78},
        ),
    ),
    ServiceJob(
        key="B-TIL26",
        short="B26T",
        parcel=PARCEL_B,
        number="H-2026-000004",
        requested_at=utc("2026-10-05 09:30"),
        preferred_window="flexible",
        customer_note="Yalnız dereye bakan ilk sıra işlensin.",
        early_performance=False,
        scheduled_at=utc("2026-10-19 08:00"),
        scheduled_date="2026-10-22",
        work_start=utc("2026-10-22 05:00"),
        done_at=utc("2026-10-22 08:10"),
        completed_on="2026-10-22",
        payment_on="2026-10-26",
        payment_method="transfer",
        quote_total_kurus=96000,
        photos=(
            ServicePhoto("before", "till_before", utc("2026-10-22 05:52")),
            ServicePhoto("after", "till_after", utc("2026-10-22 06:51")),
        ),
        id=ids.B_TILLAGE_2026,
        request_id=ids.B_TILLAGE_2026_REQUEST,
        robot_model_id=None,
        service=TILLAGE,
        version=MULTI_SERVICE_VERSION,
        params=(("radius_m", 1.0), ("depth_cm", 10), ("excluded_rows", (2, 3, 4))),
        mission=RobotMission(
            dispatched_at=utc("2026-10-22 05:40"),
            accepted_at=utc("2026-10-22 05:55"),
            finished_at=utc("2026-10-22 06:45"),
            skipped=(("S1-5", "obstacle"),),
        ),
    ),
)
ALL_SERVICE_JOBS = SERVICE_JOBS + ROBOT_JOBS

# Robot suitability notes per parcel (staff only): slope, stoniness, lowest branch.
ROBOT_NOTES = {
    "A": ("flat", "low", 60, "Sıralar düz, koridorlar geniş; kuzey kenarda ot yoğun."),
    "B": ("gentle", "medium", 45, "Dereye doğru hafif eğim; kuyu çevresinde taş var."),
}


# ---------------------------------------------------------------------------------------
# The dataset
# ---------------------------------------------------------------------------------------


@dataclass
class Dataset:
    version: int
    slots: dict[str, list[Slot]]
    trees: dict[str, list[Tree]]
    visits: list[Visit]

    def visit(self, key: str) -> Visit:
        return next(v for v in self.visits if v.key == key)

    def parcel(self, key: str) -> ParcelSpec:
        return PARCEL_A if key == "A" else PARCEL_B

    def tree(self, parcel: str, code: str) -> Tree:
        return next(t for t in self.trees[parcel] if t.code == code)

    def scans(self) -> list[Visit]:
        return [v for v in self.visits if v.kind == "periodic_scan"]

    def summer_scans(self) -> list[Visit]:
        """The leafy scans: crown measurements, fruit, pests (versions 1 to 5)."""
        return [v for v in self.scans() if v.season == "summer"]

    def winter_scans(self) -> list[Visit]:
        """Parcel A's winter scans before and after the pruning (version 6)."""
        return [v for v in self.scans() if v.season == "winter"]

    def findings(self, visit_key: str | None = None) -> list[Finding]:
        return [f for f in FINDINGS if visit_key is None or f.visit == visit_key]

    def classes(self, visit: Visit) -> dict[str, str]:
        """slot code -> class of each active tree in a periodic scan."""
        return {t.code: tree_class(visit.key, t.code) for t in self.trees[visit.parcel.key]}

    def tour(self) -> dict[str, str]:
        return {
            "parcel_id": ids.PARCEL_A,
            "tree_id": self.tree(*FEATURED).id,
            "session_id": ids.A_SCAN_2026,
            "previous_session_id": ids.A_SCAN_2025,
            "inventory_session_id": ids.A_INVENTORY,
            # Version 2: the done mowing job of parcel B (guided tour, hizmet-sonuc).
            "service_request_id": SERVICE_JOBS[0].request_id,
        }


def load(version: int = DATASET_VERSION) -> Dataset:
    if version != DATASET_VERSION:
        raise ValueError(f"unknown demo dataset version {version}")
    slots, trees = {}, {}
    for p in PARCELS:
        slots[p.key], trees[p.key] = make_trees(p)
    return Dataset(version=version, slots=slots, trees=trees, visits=_visits())
