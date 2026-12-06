"""``orchados-pipeline sim package``: one buyer-facing archive per parcel per scan
(docs/arayuzler.md "Simülasyon paketi", docs/simulasyon-sahneleri.md §3.1).

Layout (one folder per part; ``manifest.json`` lists every other file with its sha256):

    manifest.json        orchados.sim_package/1
    README.md            for the buyer: contents, frames and units, how to run, guesses
    CHANGELOG.md         this version's entry (and the superseded package, if any)
    world/               part 1: the scene folder of `sim export` (scene.json, materials,
                         gazebo/, usd/); validation.json here too (part 5) because
                         scene.json points at it
    sensor/              part 2 (optional, --include-raw, needs --georef): MCAP, raw
                         GNSS, PPK trajectory, panoramas
    ground_truth/        part 3: trees.json, labels.geojson, cloud_labelled.ply (+ .json)
    scenarios/           part 4: catalog.json, scenarios/<id>.json, worlds/<id>/world.sdf
    tools/               optional: the Docker build context of the runtime image

Privacy: owner identity never goes into a package; geographic coordinates only with
``--georef``. A scene exported with ``--georef`` is refused without it (its precise sun
angles locate the parcel), raw sensor data needs ``--georef`` (raw GNSS and the PPK
trajectory are coordinates by nature), database ids (session, parcel) are withheld,
and every text file is scanned before the manifest is written (``privacy_problems``).
``verify`` repeats the scan.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import tempfile
import zipfile
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal

from pydantic import Field

from .. import PIPELINE_NAME, __version__
from ..hashing import hash_object, sha256_file
from ..models import Model
from . import GAZEBO_DIR, MATERIALS_FILE, SCENE_FILE, USD_DIR, USD_FILE, WORLD_FILE
from .scene import SceneManifest, read_scene, write_scene

PACKAGE_SCHEMA = "orchados.sim_package/1"
METHOD = "sim-package-v1"
MANIFEST_FILE = "manifest.json"
README_FILE = "README.md"
CHANGELOG_FILE = "CHANGELOG.md"
WORLD_DIR = "world"
SENSOR_DIR = "sensor"
SCENARIOS_DIR = "scenarios"
TOOLS_DIR = "tools"
VALIDATION_FILE = "validation.json"
WITHHELD = "withheld"
PARTS = ("world", "sensor", "ground_truth", "scenarios", "validation")
_SEMVER = re.compile(r"^\d+\.\d+\.\d+$")

# Keys whose non-empty value is a geographic coordinate (allowed only with georef) and
# keys that would identify an owner, a person or an organisation (never allowed).
GEO_KEYS = frozenset(
    {"lat", "lon", "latitude", "longitude", "origin_lat", "origin_lon", "origin_height_m"}
)
IDENTITY_KEYS = frozenset(
    {
        "owner",
        "owner_id",
        "owner_name",
        "owner_phone",
        "phone",
        "email",
        "parcel_name",
        "org_id",
        "org_name",
        "lead_user_id",
        "crew_user_ids",
        "user_id",
    }
)
# Database ids: must read "withheld" (or be empty) in a package.
ID_KEYS = frozenset({"session_id", "parcel_id"})
_GEO_TEXT = re.compile(r"spherical_coordinates|latitude_deg|longitude_deg|geo:lat|geo:lon")
_TEXT_EXT = {".json", ".geojson", ".sdf", ".config", ".usda", ".md", ".yaml", ".yml", ".txt"}


class PackageError(ValueError):
    pass


class PackageFile(Model):
    path: str  # relative, POSIX
    sha256: str
    size: int


class Part(Model):
    present: bool
    path: str | None = None  # folder or file relative to the package root
    reason: str | None = None  # why absent, or what is partial
    files: int = 0
    notes: list[str] = Field(default_factory=list)


class Product(Model):
    product: str
    method: str
    version: str


class PackageScene(Model):
    scene_id: str
    kind: Literal["scan", "derived"]
    season: str
    scan_date: str | None = None
    method: str
    materials_version: str
    materials_calibrated: bool
    formats: list[str]
    surface_class: str
    ground_state: str | None = None
    trees: int
    validated: bool


class PackageManifest(Model):
    schema_: Literal["orchados.sim_package/1"] = Field(PACKAGE_SCHEMA, alias="schema")
    package_id: str  # first 16 hex of the hash of (scene_id, version, files)
    package_version: str  # semver of this scene's package line
    created_utc: str
    producer: dict
    georef: bool  # geographic coordinates inside (ground_truth/georef.json, scene georef)
    scene: PackageScene
    parts: dict[str, Part]
    products: list[Product]
    guesses: list[str]  # value sets that are estimates, not measurements
    empty_fields: list[str]  # ground truth fields that this package cannot fill
    quickstart: dict | None = None  # {scenario_id, name, reason}
    supersedes: dict | None = None  # {package_id, package_version} of the previous package
    files: list[PackageFile]

    model_config = {"extra": "forbid", "populate_by_name": True}


# --- helpers ----------------------------------------------------------------------


def _write_json(path: Path, body) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(body, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def _rel(path: Path, root: Path) -> str:
    return path.relative_to(root).as_posix()


def _files_under(root: Path) -> list[Path]:
    return sorted(p for p in root.rglob("*") if p.is_file())


def file_list(root: Path) -> list[PackageFile]:
    return [
        PackageFile(path=_rel(p, root), sha256=sha256_file(p), size=p.stat().st_size)
        for p in _files_under(root)
        if _rel(p, root) != MANIFEST_FILE
    ]


def package_id(scene_id: str, version: str, files: list[PackageFile]) -> str:
    body = {"scene_id": scene_id, "version": version, "files": [f.model_dump() for f in files]}
    return hash_object(body)[:16]


def _walk_json(obj, path: str = ""):
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield f"{path}.{k}" if path else k, k, v
            yield from _walk_json(v, f"{path}.{k}" if path else k)
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            yield from _walk_json(v, f"{path}[{i}]")


def _empty(v) -> bool:
    return v is None or v == "" or v == [] or v == {}


def privacy_problems(root: Path, georef: bool) -> list[str]:
    """Owner identity, unredacted database ids and (without georef) geographic
    coordinates in the package's files. Binary files are allowed only under sensor/
    (which needs georef)."""
    root = Path(root)
    out: list[str] = []
    for p in _files_under(root):
        rel = _rel(p, root)
        top = rel.split("/", 1)[0]
        ext = p.suffix.lower()
        if top == TOOLS_DIR:
            continue  # our own code and Dockerfile, no data
        if top == SENSOR_DIR and not georef:
            out.append(f"{rel}: raw sensor data in a package without --georef")
            continue
        if ext in (".json", ".geojson"):
            try:
                body = json.loads(p.read_text(encoding="utf-8"))
            except (OSError, ValueError) as e:
                out.append(f"{rel}: unreadable JSON ({e})")
                continue
            for where, key, val in _walk_json(body):
                if key in IDENTITY_KEYS and not _empty(val):
                    out.append(f"{rel}: {where} identifies a person or organisation")
                elif key in ID_KEYS and not _empty(val) and val != WITHHELD:
                    out.append(f"{rel}: {where} is a database id (must be {WITHHELD!r})")
                elif key in GEO_KEYS and not georef and not _empty(val):
                    out.append(f"{rel}: {where} is a geographic coordinate (no --georef)")
                elif key == "georef" and not georef and not _empty(val) and val is not False:
                    out.append(f"{rel}: {where} holds a georeference (no --georef)")
            if ext == ".geojson" and body.get("orchados:frame") is None and not georef:
                out.append(f"{rel}: GeoJSON without orchados:frame (WGS84 coordinates?)")
        elif ext in _TEXT_EXT and top != SENSOR_DIR and ext != ".md":
            text = p.read_text(encoding="utf-8", errors="replace")
            m = _GEO_TEXT.search(text)
            if m and not georef:
                out.append(f"{rel}: {m.group(0)} (geographic coordinates, no --georef)")
    return out


# --- parts ------------------------------------------------------------------------


def _copy_world(scene_dir: Path, scene: SceneManifest, pkg: Path) -> tuple[SceneManifest, bool]:
    """world/ = the scene folder (old validation cards left out), scene.json with the
    database ids withheld. Returns (sanitised scene, validation card present)."""
    world = pkg / WORLD_DIR

    def ignore(folder: str, names: list[str]) -> list[str]:
        if Path(folder).resolve() == scene_dir.resolve():
            return [n for n in names if n.startswith("validation-") and n.endswith(".json")]
        return [n for n in names if n == "__pycache__"]

    shutil.copytree(scene_dir, world, ignore=ignore)
    validated = bool(scene.validation) and (world / str(scene.validation)).is_file()
    if scene.validation and not validated:
        raise PackageError(f"scene.json points at {scene.validation}, which is missing")
    clean = scene.model_copy(
        update={
            "source": scene.source.model_copy(
                update={"session_id": WITHHELD, "parcel_id": WITHHELD}
            )
        }
    )
    write_scene(clean, world / SCENE_FILE)
    if validated:
        card_path = world / str(scene.validation)
        card = json.loads(card_path.read_text(encoding="utf-8"))
        if card.get("session_id"):
            card["session_id"] = WITHHELD
        _write_json(card_path, card)
    return clean, validated


def _quickstart(rows: list[dict], out: Path) -> dict | None:
    """The first dry, obstacle-free, RTK-fixed mowing scenario, else the first one."""
    from ..scenario.models import read_scenario

    for r in rows:
        s = read_scenario(out / r["file"])
        v = s.variation
        if (v.surface_state, v.gnss, s.task.name) == ("dry", "rtk_fixed", "mow") and not (
            v.obstacles
        ):
            return {
                "scenario_id": s.scenario_id,
                "name": s.name,
                "reason": "dry ground, no obstacles, RTK fixed, mowing (area coverage)",
            }
    if rows:
        return {"scenario_id": rows[0]["scenario_id"], "name": rows[0]["name"], "reason": "first"}
    return None


def _copy_scenarios(src: Path, scene: SceneManifest, pkg: Path) -> tuple[int, dict | None, dict]:
    """scenarios/ from a `scenario generate` folder: the catalog's files and worlds, the
    catalog's scene_dir rewritten to ../world. Returns (count, quickstart, versions)."""
    from ..scenario.models import read_scenario

    src = Path(src)
    cat_path = src / "catalog.json"
    if not cat_path.is_file():
        raise PackageError(f"{src}: no catalog.json (written by `scenario generate`)")
    cat = json.loads(cat_path.read_text(encoding="utf-8"))
    if cat.get("scene_id") != scene.scene_id:
        raise PackageError(
            f"{src} holds scenarios of scene {cat.get('scene_id')}, the package is "
            f"scene {scene.scene_id}"
        )
    out = pkg / SCENARIOS_DIR
    scoring, kinds = set(), set()
    for r in cat["scenarios"]:
        s = read_scenario(src / r["file"])
        if s.scene_id != scene.scene_id:
            raise PackageError(f"{r['file']}: scenario of scene {s.scene_id}")
        scoring.add(s.scoring_version)
        kinds.add(s.variation.gnss)
        for key in ("file", "world"):
            dst = out / r[key]
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src / r[key], dst)
    body = {
        **cat,
        "scene_dir": f"../{WORLD_DIR}",
        "note": "Run a world with GZ_SIM_RESOURCE_PATH=<package>/world/gazebo/models.",
    }
    _write_json(out / "catalog.json", body)
    return (
        len(cat["scenarios"]),
        _quickstart(cat["scenarios"], out),
        {
            "scoring": sorted(scoring),
            "gnss_modes": sorted(kinds),
        },
    )


def _newest(paths: list[Path]) -> Path | None:
    return max(paths, key=lambda p: p.stat().st_mtime) if paths else None


def _copy_sensor(session_dir: Path, pkg: Path) -> tuple[list[str], list[str]]:
    """sensor/ from a session: lidar/raw (MCAP + metadata, recording.json with ids
    withheld), gnss/gnss.ubx and events.csv, the newest PPK trajectory and panoramas of
    the processed root. Returns (what was copied, notes)."""
    out = pkg / SENSOR_DIR
    got, notes = [], []
    raw = session_dir / "lidar" / "raw"
    if raw.is_dir():
        for p in sorted(raw.rglob("*")):
            if not p.is_file():
                continue
            dst = out / "mcap" / p.relative_to(raw)
            dst.parent.mkdir(parents=True, exist_ok=True)
            if p.name == "recording.json":
                body = json.loads(p.read_text(encoding="utf-8"))
                for k in ID_KEYS:
                    if body.get(k):
                        body[k] = WITHHELD
                _write_json(dst, body)
            else:
                shutil.copy2(p, dst)
        got.append("mcap")
    for name in ("gnss.ubx", "events.csv"):
        p = session_dir / "gnss" / name
        if p.is_file():
            (out / "gnss").mkdir(parents=True, exist_ok=True)
            shutil.copy2(p, out / "gnss" / name)
            got.append(f"gnss/{name}")
    processed = session_dir.parent / f"{session_dir.name}.processed"
    if processed.is_dir():
        traj = _newest(list(processed.rglob("trajectory.json")))
        if traj is not None:
            (out / "ppk").mkdir(parents=True, exist_ok=True)
            shutil.copy2(traj, out / "ppk" / "trajectory.json")
            got.append("ppk/trajectory.json")
            notes.append(f"PPK trajectory from {traj.relative_to(processed).as_posix()}")
        panos = sorted(
            p
            for p in processed.rglob("*")
            if p.parent.name == "panoramas" and p.suffix.lower() in (".jpg", ".jpeg", ".png")
        )
        for p in panos:
            (out / "panoramas").mkdir(parents=True, exist_ok=True)
            shutil.copy2(p, out / "panoramas" / p.name)
        if panos:
            got.append(f"panoramas ({len(panos)})")
    if got:
        _write_json(
            out / "sensor.json",
            {
                "schema": "orchados.sim_sensor/1",
                "contents": got,
                "frames": {
                    "mcap": "ROS 2 bag (MCAP): LiDAR points, IMU, raw UBX; topic names in "
                    "mcap/recording.json (docs: 'lidar/raw/recording.json')",
                    "gnss": "u-blox UBX as logged; events.csv: the logger's events",
                    "ppk": "PPK trajectory, WGS84 (EPSG:4979), GPS time",
                    "panoramas": "equirectangular 360 degree images",
                },
                "notes": notes,
            },
        )
    return got, notes


# --- README and CHANGELOG ---------------------------------------------------------


def _readme(m: PackageManifest) -> str:
    sc = m.scene
    p = m.parts
    q = m.quickstart
    yes = lambda part: "yes" if p[part].present else f"no: {p[part].reason}"  # noqa: E731
    lines = [
        f"# orchadOS orchard simulation package {m.package_id} (v{m.package_version})",
        "",
        f"One parcel, one scan: scene `{sc.scene_id}` ({sc.kind}, {sc.season}"
        + (f", scanned {sc.scan_date}" if sc.scan_date else "")
        + f", {sc.trees} trees). Built by {m.producer['pipeline']} {m.producer['version']} "
        f"({METHOD}) on {m.created_utc[:10]}.",
        "",
        "## Contents",
        "",
        "| Part | Folder | Present |",
        "| --- | --- | --- |",
        "| 1. Simulation world (Gazebo SDF 1.10"
        + (", OpenUSD" if "usd" in sc.formats else "")
        + f") | `{WORLD_DIR}/` | {yes('world')} |",
        f"| 2. Real sensor recording (ROS 2 MCAP, raw GNSS, PPK, panoramas) | `{SENSOR_DIR}/` "
        f"| {yes('sensor')} |",
        f"| 3. Ground truth (trees, rows, boundary, no-go, entry, surfaces, labelled cloud) "
        f"| `ground_truth/` | {yes('ground_truth')} |",
        f"| 4. Scenario set ({p['scenarios'].files and p['scenarios'].notes[0] or 'none'}) "
        f"and scoring | `{SCENARIOS_DIR}/` | {yes('scenarios')} |",
        f"| 5. Validation card (scene vs. a real robot run) | `{WORLD_DIR}/{VALIDATION_FILE}` "
        f"| {yes('validation')} |",
        "",
        f"`{MANIFEST_FILE}` (`{PACKAGE_SCHEMA}`) lists every file with its SHA-256 and size, "
        "the method and version of every product, and why a part is missing.",
        "",
        "## Frames and units",
        "",
        "- One local frame for everything: metres, x east, y north, z up, from the scan's "
        "origin. Gazebo world, USD stage, `scene.json`, `ground_truth/` and scenario files "
        "share it.",
        "- `ground_truth/labels.geojson` uses GeoJSON geometry types with **local metres**, "
        "not WGS84 longitude/latitude (`orchados:frame` says so).",
        "- Angles: `row_azimuth_deg` and sun azimuth clockwise from north; yaw in runs and "
        "obstacles counter-clockwise from east (radians in runs, degrees in scenarios).",
        "- Times: scenario `local_time` is Türkiye time (UTC+3); run times are seconds "
        "from the start of the run.",
    ]
    if m.georef:
        lines.append(
            "- This package is georeferenced: `ground_truth/georef.json` holds the frame's "
            "WGS84 origin; the sensor recording (if present) is in geographic coordinates."
        )
    else:
        lines.append(
            "- No geographic coordinates: the origin is withheld and the sun time is rounded "
            "to the hour and its angles to whole degrees."
        )
    lines += [
        "",
        "## Run a scenario (about 10 minutes)",
        "",
        "Needs Linux with Docker. Build the runtime image from this package (ROS 2 Jazzy, "
        "Gazebo Harmonic, our scene and scoring tools):",
        "",
        "```bash",
        f"docker build -t orchados-sim {TOOLS_DIR}/"
        if p.get("tools") and p["tools"].present
        else "# tools/ is not in this package: ask us for the image or its build folder",
        "mkdir -p out",
        'docker run --rm -v "$PWD":/pkg:ro -v "$PWD/out":/out orchados-sim quickstart',
        "```",
        "",
        "`quickstart` verifies the package, drives our probe robot (a MARABA-I-sized "
        "differential robot) headless through "
        + (f"scenario `{q['scenario_id']}` ({q['name']})" if q else "the first scenario")
        + " for at most 300 s of wall time and scores the run: `out/run-<id>.json` "
        "(`orchados.sim_run/1`) and `out/score-<id>.json` (`orchados.sim_score/1`). With "
        "the 300 s cap the coverage check fails: the cap ends the drive, not the robot "
        "(`--timeout 3600` for a full run).",
        "",
        "Other commands: `verify`, `list`, `drive <scenario> [--timeout S]`, "
        "`score <scenario> [run.json]`, `info`, `shell`. Without Docker: "
        "`GZ_SIM_RESOURCE_PATH=world/gazebo/models gz sim world/gazebo/world.sdf` "
        "(Gazebo Harmonic) opens the world; a scenario's world is "
        "`scenarios/worlds/<id>/world.sdf`.",
        "",
        "## Your own robot",
        "",
        "The image carries `orchados_sim`, a ROS 2 package that spawns your robot (URDF, "
        "xacro or SDF) at the entry point of the world or a scenario world, records ground "
        "truth from Gazebo, publishes the scenario's GNSS and link conditions as topics "
        "(`/orchados/gnss/fix`, `/orchados/link`, ...) and turns the recording into a scored "
        "run:",
        "",
        "```bash",
        'docker run --rm -v "$PWD":/pkg:ro -v "$PWD/out":/out -v /path/to/robot:/robot:ro \\',
        "    orchados-sim robot /robot/my_robot.urdf <scenario> -- \\",
        "    robot_name:=my_robot cmd_vel_topic:=/my_robot/cmd_vel",
        'docker run --rm -v "$PWD":/pkg:ro -v "$PWD/out":/out orchados-sim example',
        "```",
        "",
        "Your navigation stack runs alongside with `use_sim_time:=true` (in `shell`, or in an "
        "image built `FROM orchados-sim` with your workspace at `/opt/orchados/robot_ws`). "
        "`example` runs our example robot and controller on the same contract. Topics, "
        "frames and the stop-on-link-loss rule: `tools/orchados_sim/README.md`.",
        "",
        "## What is measured and what is a guess",
        "",
    ]
    lines += [f"- {g}" for g in m.guesses]
    lines += [
        "",
        "## Ground truth: what is empty in this package",
        "",
    ]
    lines += [f"- {e}" for e in m.empty_fields] or ["- nothing"]
    lines += [
        "",
        "Scene positions and sizes are measured from the scan by our scene export; they are "
        "not an independent survey. Labels in `cloud_labelled.ply` follow the scene geometry "
        "by a fixed rule (`truth-labels-v1`), not hand annotation.",
        "",
        "## Products and versions",
        "",
        "| Product | Method | Version |",
        "| --- | --- | --- |",
    ]
    lines += [f"| {x.product} | {x.method} | {x.version} |" for x in m.products]
    lines += ["", "See `CHANGELOG.md` for what changed against earlier packages of this scene.", ""]
    return "\n".join(lines)


def _changelog(m: PackageManifest, changes: list[str]) -> str:
    lines = [
        "# Changelog",
        "",
        f"## {m.package_version} ({m.created_utc[:10]}), package {m.package_id}",
        "",
        f"- Scene {m.scene.scene_id} ({m.scene.kind}, {m.scene.season}), "
        f"materials {m.scene.materials_version}"
        + (" (calibrated)" if m.scene.materials_calibrated else " (estimates)"),
        "- Parts: " + ", ".join(f"{k} {'yes' if v.present else 'no'}" for k, v in m.parts.items()),
    ]
    if m.supersedes:
        lines.append(
            f"- Supersedes package {m.supersedes['package_id']} "
            f"(v{m.supersedes['package_version']})"
        )
        for c in m.supersedes.get("changed_products", []):
            lines.append(f"- Changed: {c}")
    lines += [f"- {c}" for c in changes]
    return "\n".join(lines) + "\n"


# --- build ------------------------------------------------------------------------


def _guesses(
    scene: SceneManifest, materials: dict, has_scenarios: bool, versions: dict
) -> list[str]:
    g = []
    if not scene.materials_calibrated:
        g.append(
            f"Ground physics ({scene.materials_version}): friction, rolling resistance, "
            "roughness and sinkage per surface class are estimates, not measured."
        )
    else:
        prov = materials.get("provenance") or {}
        measured = sorted(k for k, v in prov.items() if v.get("source") == "field")
        g.append(
            f"Ground physics ({scene.materials_version}): measured in the field: "
            + (", ".join(measured) or "none")
            + "; every other value is the materials-v0 estimate."
        )
    if has_scenarios:
        g.append(
            "GNSS conditions of the scenarios (gnss-sim-v1): RTK loss and canopy error values "
            "are starting guesses; no field run has recorded them yet."
        )
        g.append(
            f"Scoring thresholds ({', '.join(versions.get('scoring', [])) or 'scoring-v1'}): "
            "start values, not tuned on field runs."
        )
    if scene.source.kind == "derived":
        g.append(
            f"Derived orchard ({scene.source.distributions_version}, seed "
            f"{scene.source.derived_seed}): layout, tree sizes, slope and ditches are drawn "
            "from distributions; distributions-v0 is an estimate. A derived scene is never "
            "validated."
        )
    if scene.source.registration_method in ("synthetic", "derived"):
        g.append(
            f"The point cloud is {scene.source.registration_method} (not a real scan): the "
            "scene shows the method, not a real orchard."
        )
    g.append(
        "Validated against a real robot run: "
        + (
            "yes, see world/validation.json"
            if scene.validation
            else "no (no field run of this parcel has been compared)"
        )
        + "."
    )
    g.append(
        "Gazebo applies friction only; rolling resistance and sinkage are information in "
        "world/materials.json and the USD stage."
    )
    return g


def _products(scene: SceneManifest, versions: dict, has_scenarios: bool) -> list[Product]:
    pr = [
        Product(product="package", method=METHOD, version=__version__),
        Product(product="scene", method=scene.method, version=scene.producer.version),
        Product(product="materials", method="sim_materials", version=scene.materials_version),
        Product(
            product="point_cloud",
            method=scene.source.registration_method,
            version="-",
        ),
    ]
    if has_scenarios:
        from .conditions import GNSS_SIM_VERSION

        pr.append(Product(product="scenarios", method="scenario generate", version=__version__))
        pr.append(Product(product="gnss_model", method="gnss-sim", version=GNSS_SIM_VERSION))
        for s in versions.get("scoring", []):
            pr.append(Product(product="scoring", method="scenario score", version=s))
    if scene.source.kind == "derived" and scene.source.distributions_version:
        pr.append(
            Product(
                product="distributions",
                method="scenario derive",
                version=scene.source.distributions_version,
            )
        )
    if scene.validation:
        pr.append(Product(product="validation", method="field-physics-v1", version="1"))
    return pr


def _prepare_out(out: Path) -> tuple[Path, Path | None]:
    """(folder to build in, zip path or None)."""
    if out.suffix.lower() == ".zip":
        if out.exists():
            raise PackageError(f"{out} exists; packages are never overwritten")
        out.parent.mkdir(parents=True, exist_ok=True)
        stage = Path(tempfile.mkdtemp(prefix=".sim-package-", dir=out.parent))
        return stage, out
    if out.exists() and any(out.iterdir()):
        raise PackageError(f"{out} is not empty; packages are never overwritten")
    out.mkdir(parents=True, exist_ok=True)
    return out, None


def write_zip(src: Path, zip_path: Path, root_name: str) -> Path:
    """Deterministic zip: sorted entries under root_name/, fixed timestamps."""
    tmp = zip_path.with_suffix(".zip.part")
    with zipfile.ZipFile(tmp, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        for p in _files_under(src):
            info = zipfile.ZipInfo(f"{root_name}/{_rel(p, src)}", date_time=(1980, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            with open(p, "rb") as f, z.open(info, "w") as w:
                shutil.copyfileobj(f, w, 1 << 20)
    os.replace(tmp, zip_path)
    return zip_path


def build_package(
    scene_dir: Path,
    out: Path,
    scenarios_dir: Path | None = None,
    session_dir: Path | None = None,
    include_raw: bool = False,
    georef: bool = False,
    tools_dir: Path | None = None,
    version: str = "1.0.0",
    supersedes: Path | None = None,
    changes: list[str] | None = None,
    created_utc: str | None = None,
    log=None,
) -> PackageManifest:
    """Write one package (folder, or zip when ``out`` ends in .zip); see the module."""
    from .truth import build_truth

    log = log or (lambda _m: None)
    scene_dir, out = Path(scene_dir), Path(out)
    if not _SEMVER.match(version):
        raise PackageError(f"--version {version!r}: expected MAJOR.MINOR.PATCH")
    scene = read_scene(scene_dir)
    if scene.georef is not None and not georef:
        raise PackageError(
            "the scene was exported with --georef (origin and precise sun angles locate the "
            "parcel): export it again without --georef, or package with --georef"
        )
    if include_raw and not georef:
        raise PackageError(
            "--include-raw needs --georef: raw GNSS, the PPK trajectory and the MCAP are "
            "geographic coordinates by nature"
        )
    if include_raw and session_dir is None:
        raise PackageError("--include-raw needs --session (the raw data is in the session)")
    prev = None
    if supersedes is not None:
        prev = read_manifest(Path(supersedes))
        if prev.scene.scene_id != scene.scene_id and scene.source.kind == "scan":
            log(f"sim package: supersedes a package of scene {prev.scene.scene_id}")
    stage, zip_path = _prepare_out(out)
    try:
        clean, validated = _copy_world(scene_dir, scene, stage)
        log(f"sim package: world <- {scene_dir}")
        materials = json.loads((stage / WORLD_DIR / MATERIALS_FILE).read_text("utf-8"))
        parts: dict[str, Part] = {}
        parts["world"] = Part(
            present=True,
            path=f"{WORLD_DIR}/",
            files=len(_files_under(stage / WORLD_DIR)),
            notes=[f"formats {','.join(scene.formats)}"],
        )
        n_sc, quick, versions = 0, None, {}
        if scenarios_dir is not None:
            n_sc, quick, versions = _copy_scenarios(Path(scenarios_dir), scene, stage)
            parts["scenarios"] = Part(
                present=True,
                path=f"{SCENARIOS_DIR}/",
                files=n_sc,
                notes=[f"{n_sc} scenarios with worlds"],
            )
            log(f"sim package: {n_sc} scenarios <- {scenarios_dir}")
        else:
            parts["scenarios"] = Part(present=False, reason="not given (--scenarios)")
        truth = build_truth(stage, clean, session_dir and Path(session_dir), georef, log)
        parts["ground_truth"] = Part(
            present=True,
            path="ground_truth/",
            files=len(truth.files),
            reason=None if session_dir else "scene only: no session, no labelled cloud",
            notes=truth.notes,
        )
        if include_raw:
            got, notes = _copy_sensor(Path(session_dir), stage)  # type: ignore[arg-type]
            parts["sensor"] = (
                Part(
                    present=True,
                    path=f"{SENSOR_DIR}/",
                    files=len(_files_under(stage / SENSOR_DIR)),
                    notes=got + notes,
                )
                if got
                else Part(present=False, reason="the session has no raw recording")
            )
        elif scene.source.kind == "derived":
            parts["sensor"] = Part(present=False, reason="derived scene: there is no recording")
        else:
            parts["sensor"] = Part(present=False, reason="not requested (--include-raw)")
        parts["validation"] = (
            Part(present=True, path=f"{WORLD_DIR}/{VALIDATION_FILE}", files=1)
            if validated
            else Part(
                present=False,
                reason="derived scene: never validated"
                if scene.source.kind == "derived"
                else "no field run of this parcel compared yet (field validate)",
            )
        )
        if tools_dir is not None:
            tools_dir = Path(tools_dir)
            if not (tools_dir / "Dockerfile").is_file():
                raise PackageError(f"{tools_dir}: no Dockerfile (deploy/sim/stage.sh writes it)")
            shutil.copytree(tools_dir, stage / TOOLS_DIR)
            parts["tools"] = Part(
                present=True,
                path=f"{TOOLS_DIR}/",
                files=len(_files_under(stage / TOOLS_DIR)),
                notes=["Docker build context of the runtime image (orchados-sim)"],
            )
        else:
            parts["tools"] = Part(present=False, reason="not given (--tools)")
        products = _products(clean, versions, n_sc > 0) + [Product(**p) for p in truth.products]
        sup = None
        if prev is not None:
            old = {(x.product, x.method): x.version for x in prev.products}
            changed = [
                f"{x.product} {old[(x.product, x.method)]} -> {x.version}"
                for x in products
                if (x.product, x.method) in old and old[(x.product, x.method)] != x.version
            ]
            if prev.scene.scene_id != scene.scene_id:
                changed.insert(0, f"scene {prev.scene.scene_id} -> {scene.scene_id}")
            sup = {
                "package_id": prev.package_id,
                "package_version": prev.package_version,
                "changed_products": changed,
            }
        created = created_utc or datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
        m = PackageManifest(
            package_id="0" * 16,
            package_version=version,
            created_utc=created,
            producer={"pipeline": PIPELINE_NAME, "version": __version__, "stage": "sim_package"},
            georef=georef,
            scene=PackageScene(
                scene_id=scene.scene_id,
                kind=scene.source.kind,
                season=scene.season,
                scan_date=scene.source.scan_date,
                method=scene.method,
                materials_version=scene.materials_version,
                materials_calibrated=scene.materials_calibrated,
                formats=list(scene.formats),
                surface_class=scene.ground.surface_class,
                ground_state=scene.ground.state,
                trees=len(scene.trees),
                validated=validated,
            ),
            parts=parts,
            products=products,
            guesses=_guesses(clean, materials, n_sc > 0, versions),
            empty_fields=truth.empty_fields,
            quickstart=quick,
            supersedes=sup,
            files=[],
        )
        (stage / README_FILE).write_text(_readme(m), encoding="utf-8")
        (stage / CHANGELOG_FILE).write_text(_changelog(m, changes or []), encoding="utf-8")
        problems = privacy_problems(stage, georef)
        if problems:
            raise PackageError("privacy check failed:\n  " + "\n  ".join(problems))
        # The id covers every file but README and CHANGELOG, which print it.
        m.files = file_list(stage)
        _finalise(stage, m, changes or [])
        if zip_path is not None:
            write_zip(stage, zip_path, f"orchados-sim-{scene.scene_id}-v{version}")
            log(f"sim package: {zip_path}")
    except BaseException:
        shutil.rmtree(stage, ignore_errors=True)
        raise
    if zip_path is not None:
        shutil.rmtree(stage, ignore_errors=True)
    return m


def _id_files(files: list[PackageFile]) -> list[PackageFile]:
    """Files that make up the package id: all but README and CHANGELOG (they print it)."""
    return [f for f in files if f.path not in (README_FILE, CHANGELOG_FILE)]


def _finalise(stage: Path, m: PackageManifest, changes: list[str]) -> None:
    m.package_id = package_id(m.scene.scene_id, m.package_version, _id_files(m.files))
    (stage / README_FILE).write_text(_readme(m), encoding="utf-8")
    (stage / CHANGELOG_FILE).write_text(_changelog(m, changes), encoding="utf-8")
    m.files = file_list(stage)
    _write_json(stage / MANIFEST_FILE, m.model_dump(mode="json", by_alias=True))


# --- reading and verifying --------------------------------------------------------


class _Opened:
    """A package folder, or a zip extracted to a temporary folder."""

    def __init__(self, path: Path):
        self.path = Path(path)
        self._tmp: tempfile.TemporaryDirectory | None = None

    def __enter__(self) -> Path:
        if self.path.is_dir():
            return self.path
        if not zipfile.is_zipfile(self.path):
            raise PackageError(f"{self.path}: neither a package folder nor a zip")
        self._tmp = tempfile.TemporaryDirectory(prefix="sim-package-")
        root = Path(self._tmp.name)
        with zipfile.ZipFile(self.path) as z:
            for name in z.namelist():
                target = (root / name).resolve()
                if not str(target).startswith(str(root.resolve()) + os.sep):
                    raise PackageError(f"{self.path}: unsafe path in zip: {name}")
            z.extractall(root)
        if (root / MANIFEST_FILE).is_file():
            return root
        subs = [p for p in root.iterdir() if p.is_dir()]
        if len(subs) == 1 and (subs[0] / MANIFEST_FILE).is_file():
            return subs[0]
        raise PackageError(f"{self.path}: no {MANIFEST_FILE} at the top of the zip")

    def __exit__(self, *exc) -> None:
        if self._tmp is not None:
            self._tmp.cleanup()


def open_package(path: Path) -> _Opened:
    return _Opened(path)


def read_manifest(path: Path) -> PackageManifest:
    """manifest.json of a package folder, a zip, or the manifest file itself."""
    path = Path(path)
    if path.is_file() and path.name == MANIFEST_FILE:
        return PackageManifest.model_validate_json(path.read_text(encoding="utf-8"))
    with open_package(path) as root:
        return PackageManifest.model_validate_json(
            (root / MANIFEST_FILE).read_text(encoding="utf-8")
        )


_MODEL_URI = re.compile(r"^model://([^/]+)(/.*)?$")


def _sdf_problems(sdf: Path, root: Path, models: Path) -> list[str]:
    """model:// includes that do not resolve to a model under models/, mesh URIs of the
    file that do not exist."""
    import xml.etree.ElementTree as ET

    rel = _rel(sdf, root)
    try:
        tree = ET.parse(sdf)
    except (ET.ParseError, OSError) as e:
        return [f"{rel}: not readable SDF ({e})"]
    out = []
    for uri in tree.getroot().iter("uri"):
        text = (uri.text or "").strip()
        m = _MODEL_URI.match(text)
        if m:
            target = models / m.group(1) / (m.group(2) or "").lstrip("/")
            if m.group(2):
                ok = target.is_file()
            else:
                ok = (target / "model.config").is_file() and (target / "model.sdf").is_file()
            if not ok:
                out.append(f"{rel}: {text} not found under {_rel(models, root)}/")
        elif text and "://" not in text:
            if not (sdf.parent / text).is_file():
                out.append(f"{rel}: {text} not found")
    return out


def verify_package(path: Path) -> tuple[list[str], PackageManifest | None]:
    """Problems found (empty: the package is sound) and the manifest when readable."""
    from ..scenario.models import read_scenario
    from .truth import CLOUD_FILE, CLOUD_META_FILE, TREES_FILE, TRUTH_DIR, read_labelled_ply

    problems: list[str] = []
    with open_package(Path(path)) as root:
        mpath = root / MANIFEST_FILE
        if not mpath.is_file():
            return [f"no {MANIFEST_FILE}"], None
        try:
            m = PackageManifest.model_validate_json(mpath.read_text(encoding="utf-8"))
        except ValueError as e:
            return [f"{MANIFEST_FILE}: not {PACKAGE_SCHEMA}: {e}"], None
        listed = {f.path: f for f in m.files}
        for f in m.files:
            p = root / f.path
            if not p.is_file():
                problems.append(f"{f.path}: listed but missing")
            elif p.stat().st_size != f.size:
                problems.append(f"{f.path}: size {p.stat().st_size}, manifest {f.size}")
            elif sha256_file(p) != f.sha256:
                problems.append(f"{f.path}: sha256 differs from the manifest")
        for p in _files_under(root):
            r = _rel(p, root)
            if r != MANIFEST_FILE and r not in listed:
                problems.append(f"{r}: not in the manifest")
        if package_id(m.scene.scene_id, m.package_version, _id_files(m.files)) != m.package_id:
            problems.append("package_id does not match the file list")
        for name, part in m.parts.items():
            if part.present and part.path and not (root / part.path).exists():
                problems.append(f"part {name}: {part.path} missing")
        for name in PARTS:
            if name not in m.parts:
                problems.append(f"part {name}: not described in the manifest")

        # World.
        world = root / WORLD_DIR
        models = world / GAZEBO_DIR / "models"
        try:
            scene = read_scene(world)
        except (OSError, ValueError) as e:
            problems.append(f"{WORLD_DIR}/{SCENE_FILE}: {e}")
            scene = None
        if scene is not None:
            if scene.scene_id != m.scene.scene_id:
                problems.append(f"scene_id {scene.scene_id}, manifest {m.scene.scene_id}")
            refs = list(scene.ground.meshes.values()) + [
                t.crown.mesh for t in scene.trees if t.crown is not None
            ]
            for r in refs:
                if not (world / r).is_file():
                    problems.append(f"{WORLD_DIR}/{r}: referenced by scene.json, missing")
            if scene.validation and not (world / scene.validation).is_file():
                problems.append(f"{WORLD_DIR}/{scene.validation}: referenced, missing")
            if "usd" in scene.formats:
                usd = world / USD_DIR / USD_FILE
                if not usd.is_file():
                    problems.append(f"{_rel(usd, root)}: missing (formats has usd)")
                else:
                    text = usd.read_text(encoding="utf-8", errors="replace")
                    for ref in set(re.findall(r"@([^@\s]+)@", text)):
                        if "://" not in ref and not (usd.parent / ref).is_file():
                            problems.append(f"{_rel(usd, root)}: asset {ref} missing")
        wsdf = world / GAZEBO_DIR / WORLD_FILE
        if wsdf.is_file():
            problems += _sdf_problems(wsdf, root, models)
        else:
            problems.append(f"{_rel(wsdf, root)}: missing")
        if models.is_dir():
            for msdf in sorted(models.glob("*/model.sdf")):
                problems += _sdf_problems(msdf, root, models)

        # Scenarios.
        sc_dir = root / SCENARIOS_DIR
        if m.parts.get("scenarios") and m.parts["scenarios"].present:
            cat_path = sc_dir / "catalog.json"
            try:
                cat = json.loads(cat_path.read_text(encoding="utf-8"))
            except (OSError, ValueError) as e:
                problems.append(f"{SCENARIOS_DIR}/catalog.json: {e}")
                cat = {"scenarios": []}
            if cat.get("schema") != "orchados.sim_catalog/1":
                problems.append(f"{SCENARIOS_DIR}/catalog.json: schema {cat.get('schema')}")
            if cat.get("scene_id") != m.scene.scene_id:
                problems.append(f"{SCENARIOS_DIR}/catalog.json: scene {cat.get('scene_id')}")
            if len(cat.get("scenarios", [])) != m.parts["scenarios"].files:
                problems.append(
                    f"{SCENARIOS_DIR}/catalog.json: {len(cat['scenarios'])} scenarios, "
                    f"manifest {m.parts['scenarios'].files}"
                )
            for row in cat.get("scenarios", []):
                f, w = sc_dir / row["file"], sc_dir / row["world"]
                if not f.is_file():
                    problems.append(f"{SCENARIOS_DIR}/{row['file']}: in the catalog, missing")
                else:
                    try:
                        s = read_scenario(f)
                        if s.scene_id != m.scene.scene_id:
                            problems.append(f"{_rel(f, root)}: scene {s.scene_id}")
                    except (OSError, ValueError) as e:
                        problems.append(f"{_rel(f, root)}: {str(e).splitlines()[0]}")
                if not w.is_file():
                    problems.append(f"{SCENARIOS_DIR}/{row['world']}: in the catalog, missing")
                else:
                    problems += _sdf_problems(w, root, models)

        # Ground truth.
        gt = root / TRUTH_DIR
        tpath = gt / TREES_FILE
        n_trees = None
        if tpath.is_file():
            body = json.loads(tpath.read_text(encoding="utf-8"))
            if body.get("schema") != "orchados.sim_truth_trees/1":
                problems.append(f"{_rel(tpath, root)}: schema {body.get('schema')}")
            if body.get("scene_id") != m.scene.scene_id:
                problems.append(f"{_rel(tpath, root)}: scene {body.get('scene_id')}")
            n_trees = len(body.get("trees", []))
        elif m.parts["ground_truth"].present:
            problems.append(f"{_rel(tpath, root)}: missing")
        cpath = gt / CLOUD_FILE
        if cpath.is_file():
            try:
                data = read_labelled_ply(cpath)
                meta = json.loads((gt / CLOUD_META_FILE).read_text(encoding="utf-8"))
                if meta.get("points") != len(data):
                    problems.append(f"{_rel(cpath, root)}: {len(data)} points, json {meta}")
                if n_trees is not None and len(data) and int(data["tree_index"].max()) >= n_trees:
                    problems.append(f"{_rel(cpath, root)}: tree_index beyond trees.json")
            except (OSError, ValueError, KeyError) as e:
                problems.append(f"{_rel(cpath, root)}: {e}")

        problems += privacy_problems(root, m.georef)
    return problems, m


def resolve_scenario(pkg: Path, selector: str | None) -> tuple[str, Path]:
    """(scenario_id, file) for a scenario id, name, catalog index or None (quickstart)."""
    pkg = Path(pkg)
    m = read_manifest(pkg)
    cat = json.loads((pkg / SCENARIOS_DIR / "catalog.json").read_text(encoding="utf-8"))
    rows = cat["scenarios"]
    if not rows:
        raise PackageError("the package has no scenarios")
    if not selector:
        sid = (m.quickstart or {}).get("scenario_id") or rows[0]["scenario_id"]
        row = next(r for r in rows if r["scenario_id"] == sid)
    elif selector.isdigit() and int(selector) < len(rows):
        row = rows[int(selector)]
    else:
        hits = [r for r in rows if selector in (r["scenario_id"], r["name"])]
        if not hits:
            raise PackageError(f"no scenario {selector!r} (ids, names: `list`)")
        row = hits[0]
    return row["scenario_id"], (pkg / SCENARIOS_DIR / row["file"]).resolve()


def summary(m: PackageManifest, size_bytes: int | None = None) -> str:
    lines = [
        f"package {m.package_id} v{m.package_version} ({PACKAGE_SCHEMA}), scene "
        f"{m.scene.scene_id} ({m.scene.kind}, {m.scene.season}, {m.scene.trees} trees), "
        f"georef {'yes' if m.georef else 'no'}"
        + (f", {size_bytes / 1e6:.1f} MB" if size_bytes is not None else ""),
    ]
    for k, p in m.parts.items():
        lines.append(
            f"  {k:12s} "
            + (f"yes  {p.path} ({p.files} files)" if p.present else f"no   {p.reason}")
        )
    if m.quickstart:
        lines.append(f"  quickstart   {m.quickstart['scenario_id']} {m.quickstart['name']}")
    return "\n".join(lines)
