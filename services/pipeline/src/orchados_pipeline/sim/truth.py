"""Ground truth of a simulation package (``sim package``, docs/arayuzler.md
"Simülasyon paketi").

Everything is in the scene's local frame (metres, x east, y north, z up, from the
cloud's origin); geographic coordinates are written only with ``georef``. Files under
``ground_truth/``:

- ``trees.json`` (``orchados.sim_truth_trees/1``): per tree its scene position
  (trunk base fitted to the cloud by ``sim-scene-v1``), its inventory position (the
  session's ``trees.json``: triangulated survey, or the generator's position for a
  synthetic or derived session), row and place in the row, trunk diameter and height,
  crown diameter and height, and the LiDAR crown measurements when the session has
  ``crown.json``;
- ``labels.geojson``: boundary, no-go zones, entry point, row lines, surface classes
  and tree points as a GeoJSON FeatureCollection whose coordinates are local metres
  (not WGS84; ``orchados:frame`` says so);
- ``cloud_labelled.ply`` + ``cloud_labelled.json``: the session's registered cloud with
  a class (ground, trunk, crown, unlabelled) and a tree index per point. The labels
  come from the scene's geometry by a fixed rule (``truth-labels-v1``), not from hand
  annotation;
- ``georef.json``: the local frame's geographic origin, only with ``georef``.

What a field cannot hold for the session at hand is listed in ``empty_fields`` of the
result (copied into the package manifest).
"""

from __future__ import annotations

import json
import math
import re
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from ..geo import LocalFrame
from .ground import heightmap_from_cloud
from .scene import SceneManifest

TRUTH_DIR = "ground_truth"
TREES_FILE = "trees.json"
LABELS_FILE = "labels.geojson"
CLOUD_FILE = "cloud_labelled.ply"
CLOUD_META_FILE = "cloud_labelled.json"
GEOREF_FILE = "georef.json"
TRUTH_METHOD = "sim-truth-v1"
LABEL_METHOD = "truth-labels-v1"
FRAME = "scene_local_enu_m"
FRAME_TEXT = (
    "metres in the scene's local frame: x east, y north, z up, relative to the scan's "
    "origin; the same frame as world/scene.json and the Gazebo and USD scenes"
)

CLASSES = {0: "unlabelled", 1: "ground", 2: "trunk", 3: "crown"}
GROUND_BAND_M = 0.15  # |height above the ground surface| for ground points
TRUNK_MARGIN_M = 0.10  # beyond the fitted trunk radius
CROWN_MARGIN_M = 0.25  # beyond half the crown diameter
ROW_GAP_M = 2.0  # trees further apart than this across the rows are in different rows
_SLOT = re.compile(r"^[A-Za-z]*(\d+)-(\d+)$")


@dataclass
class TruthResult:
    files: list[str] = field(default_factory=list)  # relative to the package root
    empty_fields: list[str] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    products: list[dict] = field(default_factory=list)  # {product, method, version}


def _r(v: float, d: int = 4) -> float:
    return round(float(v), d)


def _axes(scene: SceneManifest) -> tuple[np.ndarray, np.ndarray]:
    az = scene.labels.row_azimuth_deg
    a = math.radians(90.0 if az is None else az)
    u = np.array([math.sin(a), math.cos(a)])  # along the rows (east, north)
    return u, np.array([-u[1], u[0]])


def tree_rows(scene: SceneManifest) -> tuple[list[tuple[int, int] | None], str]:
    """(row, place in row) per scene tree and how they were found: ``slot_code`` when
    every slot code reads ``<letters><row>-<place>`` (``S3-7``), else ``geometry``
    (trees grouped by their offset across the row azimuth, gaps over ROW_GAP_M split
    rows; places counted along the row), ``none`` without trees."""
    trees = scene.trees
    if not trees:
        return [], "none"
    parsed = [_SLOT.match(t.slot_code or "") for t in trees]
    if all(parsed):
        return [(int(m.group(1)), int(m.group(2))) for m in parsed], "slot_code"  # type: ignore[union-attr]
    u, v = _axes(scene)
    xy = np.array([[t.x, t.y] for t in trees])
    across, along = xy @ v, xy @ u
    order = np.argsort(across, kind="stable")
    row_of = np.zeros(len(trees), dtype=int)
    row = 1
    for k in range(1, len(order)):
        if across[order[k]] - across[order[k - 1]] > ROW_GAP_M:
            row += 1
        row_of[order[k]] = row
    row_of[order[0]] = 1
    out: list[tuple[int, int] | None] = [None] * len(trees)
    for r in range(1, row + 1):
        idx = np.flatnonzero(row_of == r)
        for place, i in enumerate(idx[np.argsort(along[idx], kind="stable")], start=1):
            out[i] = (r, place)
    return out, "geometry"


def _row_lines(scene: SceneManifest, rows: list[tuple[int, int] | None]) -> list[dict]:
    u, v = _axes(scene)
    by_row: dict[int, list[int]] = {}
    for i, rp in enumerate(rows):
        if rp is not None:
            by_row.setdefault(rp[0], []).append(i)
    feats = []
    for r in sorted(by_row):
        idx = by_row[r]
        xy = np.array([[scene.trees[i].x, scene.trees[i].y] for i in idx])
        if len(xy) >= 2:
            # Least-squares line through the row's trees, ends at the outermost trees.
            c = xy.mean(0)
            _, _, vt = np.linalg.svd(xy - c)
            d = vt[0] if float(vt[0] @ u) >= 0 else -vt[0]
            s = (xy - c) @ d
            ends = [c + s.min() * d, c + s.max() * d]
        else:
            ends = [xy[0], xy[0]]
        ordered = sorted(idx, key=lambda i: rows[i][1])  # type: ignore[index]
        feats.append(
            {
                "type": "Feature",
                "properties": {
                    "role": "row",
                    "row": r,
                    "tree_ids": [scene.trees[i].tree_id for i in ordered],
                },
                "geometry": {
                    "type": "LineString",
                    "coordinates": [[_r(p[0]), _r(p[1])] for p in ends],
                },
            }
        )
    return feats


def _session_frame(session_dir: Path | None) -> tuple[LocalFrame | None, dict | None]:
    if session_dir is None:
        return None, None
    from ..lidar.cloud import resolve_cloud

    try:
        cloud_dir = resolve_cloud(session_dir, log=lambda _m: None)
    except (FileNotFoundError, ValueError):
        return None, None
    meta = json.loads((cloud_dir / "cloud.json").read_text(encoding="utf-8"))
    return LocalFrame(meta["origin_lat"], meta["origin_lon"]), meta


def _inventory_positions(session_dir: Path | None, frame: LocalFrame | None) -> dict[str, dict]:
    """tree_id -> local inventory position (x, y) and extra generator fields."""
    if session_dir is None or frame is None:
        return {}
    path = session_dir / "trees.json"
    if not path.is_file():
        return {}
    out = {}
    for t in json.loads(path.read_text(encoding="utf-8")):
        if t.get("lat") is None or t.get("lon") is None:
            continue
        e, n = frame.to_en(t["lat"], t["lon"])
        row = {"x": _r(e), "y": _r(n)}
        if t.get("size_class"):
            row["size_class"] = t["size_class"]
        out[t["tree_id"]] = row
    return out


def _crown_report(session_dir: Path | None) -> tuple[dict[str, dict], dict | None]:
    """tree_id -> {metric: value, ...} from <session>.processed/lidar/crown.json."""
    if session_dir is None:
        return {}, None
    path = session_dir.parent / f"{session_dir.name}.processed" / "lidar" / "crown.json"
    if not path.is_file():
        return {}, None
    body = json.loads(path.read_text(encoding="utf-8"))
    out: dict[str, dict] = {}
    for m in body.get("measurements", []):
        row = out.setdefault(m["tree_id"], {})
        val = m.get("value_numeric")
        row[m["metric"]] = {
            "value": m.get("value_category") if val is None else val,
            "unit": m.get("unit"),
            "uncertainty": m.get("uncertainty"),
        }
    for q in body.get("trees", []):
        out.setdefault(q["tree_id"], {})["_status"] = q.get("status")
    return out, {"method": body.get("method"), "version": body.get("method_version")}


def _surfaces(
    scene: SceneManifest, session_dir: Path | None, frame: LocalFrame | None
) -> tuple[list[dict], str]:
    """Surface-class polygons: the session's surfaces.geojson (field runs), else one
    polygon (the boundary, else the scene extent) with the scene's single class."""
    path = session_dir / "surfaces.geojson" if session_dir is not None else None
    if path is not None and path.is_file() and frame is not None:
        feats = []
        body = json.loads(path.read_text(encoding="utf-8"))
        for f in body.get("features", []):
            geom = f.get("geometry") or {}
            surface = (f.get("properties") or {}).get("surface")
            if geom.get("type") != "Polygon" or not surface:
                continue
            ring = np.asarray(geom["coordinates"][0], dtype=float)
            e, n = frame.to_en(ring[:, 1], ring[:, 0])
            feats.append(
                {
                    "type": "Feature",
                    "properties": {"role": "surface", "surface": surface, "source": "session"},
                    "geometry": {
                        "type": "Polygon",
                        "coordinates": [[[_r(a), _r(b)] for a, b in zip(e, n, strict=True)]],
                    },
                }
            )
        if feats:
            return feats, "session"
    if scene.labels.boundary:
        ring = [list(p) for p in scene.labels.boundary]
    else:
        ex = scene.extent
        ring = [
            [ex.min_x, ex.min_y],
            [ex.max_x, ex.min_y],
            [ex.max_x, ex.max_y],
            [ex.min_x, ex.max_y],
        ]
    ring = ring + ring[:1]
    return [
        {
            "type": "Feature",
            "properties": {
                "role": "surface",
                "surface": scene.ground.surface_class,
                "state": scene.ground.state,
                "source": "scene_default",
            },
            "geometry": {"type": "Polygon", "coordinates": [[[_r(a), _r(b)] for a, b in ring]]},
        }
    ], "scene_default"


def _write_json(path: Path, body) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(body, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def label_points(
    points: np.ndarray, scene: SceneManifest
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """(class (N,) uint8, tree index (N,) int32 into scene.trees or -1, height above
    the ground surface (N,)) by ``truth-labels-v1``:

    - the ground surface is rebuilt from the cloud as ``sim export`` built it (lowest
      point per scene cell, gaps filled, smoothed);
    - ground: within GROUND_BAND_M of the surface;
    - trunk: above the band, up to the tree's trunk height, within its fitted radius
      plus TRUNK_MARGIN_M of the nearest trunk;
    - crown: above the band, within half the crown diameter plus CROWN_MARGIN_M of the
      nearest trunk (trees with a crown in the scene);
    - everything else (grass tufts beyond the band, noise, other objects): unlabelled.
    """
    from scipy.spatial import cKDTree

    pts = np.asarray(points, dtype=np.float64).reshape(-1, 3)
    cls = np.zeros(len(pts), dtype=np.uint8)
    tid = np.full(len(pts), -1, dtype=np.int32)
    if not len(pts):
        return cls, tid, np.zeros(0)
    hm = heightmap_from_cloud(pts, cell_m=scene.ground.cell_m, extent=scene.extent)
    h = pts[:, 2] - hm.height_at(pts[:, 0], pts[:, 1])
    cls[np.abs(h) <= GROUND_BAND_M] = 1
    if scene.trees:
        xy = np.array([[t.x, t.y] for t in scene.trees])
        dist, owner = cKDTree(xy).query(pts[:, :2])
        r_trunk = np.array([t.trunk.radius_m + TRUNK_MARGIN_M for t in scene.trees])
        h_trunk = np.array([t.trunk.height_m for t in scene.trees])
        r_crown = np.array(
            [(t.crown.diameter_m / 2 + CROWN_MARGIN_M) if t.crown else 0.0 for t in scene.trees]
        )
        above = h > GROUND_BAND_M
        trunk = above & (dist <= r_trunk[owner]) & (h <= h_trunk[owner])
        crown = above & ~trunk & (dist <= r_crown[owner])
        cls[trunk], cls[crown] = 2, 3
        tid[trunk | crown] = owner[trunk | crown]
    return cls, tid, h


def write_labelled_ply(
    path: Path, points: np.ndarray, cls: np.ndarray, tid: np.ndarray, intensity=None
) -> Path:
    """Binary little-endian PLY: float x, y, z (local metres), optional float
    intensity, uchar class, int tree_index."""
    pts = np.asarray(points, dtype=np.float64).reshape(-1, 3)
    fields = [("x", "<f4"), ("y", "<f4"), ("z", "<f4")]
    if intensity is not None:
        fields.append(("intensity", "<f4"))
    fields += [("class", "u1"), ("tree_index", "<i4")]
    arr = np.empty(len(pts), dtype=np.dtype(fields))
    arr["x"], arr["y"], arr["z"] = pts[:, 0], pts[:, 1], pts[:, 2]
    if intensity is not None:
        arr["intensity"] = np.asarray(intensity, dtype=np.float32)
    arr["class"], arr["tree_index"] = cls, tid
    header = [
        "ply",
        "format binary_little_endian 1.0",
        f"comment orchados {LABEL_METHOD}; frame {FRAME}; classes "
        + " ".join(f"{k}={v}" for k, v in CLASSES.items()),
        "comment tree_index: index into ground_truth/trees.json trees (-1: none)",
        f"element vertex {len(pts)}",
        "property float x",
        "property float y",
        "property float z",
    ]
    if intensity is not None:
        header.append("property float intensity")
    header += ["property uchar class", "property int tree_index", "end_header"]
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "wb") as f:
        f.write(("\n".join(header) + "\n").encode("ascii"))
        f.write(arr.tobytes())
    return path


def read_labelled_ply(path: Path) -> np.ndarray:
    """The structured array of a cloud_labelled.ply (tests, verify)."""
    with open(path, "rb") as f:
        props, count = [], 0
        types = {"float": "<f4", "uchar": "u1", "int": "<i4"}
        while True:
            line = f.readline()
            if not line:
                raise ValueError(f"{path}: no end_header")
            w = line.decode("ascii").split()
            if w[:2] == ["element", "vertex"]:
                count = int(w[2])
            elif w and w[0] == "property":
                props.append((w[2], types[w[1]]))
            elif w == ["end_header"]:
                break
        dt = np.dtype(props)
        data = np.frombuffer(f.read(), dtype=dt)
    if len(data) != count:
        raise ValueError(f"{path}: {len(data)} points, header says {count}")
    return data


def build_truth(
    pkg_dir: Path,
    scene: SceneManifest,
    session_dir: Path | None,
    georef: bool = False,
    log=None,
) -> TruthResult:
    """Write ground_truth/ under pkg_dir for the (sanitised) scene; see the module."""
    log = log or (lambda _m: None)
    res = TruthResult()
    out = Path(pkg_dir) / TRUTH_DIR
    frame, cloud_meta = _session_frame(session_dir)
    if session_dir is not None and frame is None:
        res.notes.append(f"session {session_dir.name}: no registered cloud; truth from the scene")
    inventory = _inventory_positions(session_dir, frame)
    crowns, crown_method = _crown_report(session_dir)
    rows, row_source = tree_rows(scene)
    derived = scene.source.kind == "derived"

    trees = []
    for i, t in enumerate(scene.trees):
        inv = inventory.get(t.tree_id)
        lc = crowns.get(t.tree_id)
        rp = rows[i] if rows else None
        trees.append(
            {
                "index": i,
                "tree_id": t.tree_id,
                "slot_code": t.slot_code,
                "row": rp[0] if rp else None,
                "place_in_row": rp[1] if rp else None,
                "position_m": {"x": t.x, "y": t.y, "z": t.z},
                "inventory_position_m": {"x": inv["x"], "y": inv["y"]} if inv else None,
                "size_class": inv.get("size_class") if inv else None,
                "trunk": {
                    "diameter_m": _r(2 * t.trunk.radius_m),
                    "height_m": t.trunk.height_m,
                    "measured": t.trunk.source == "cloud",
                    "lean_deg": None,
                },
                "crown": None
                if t.crown is None
                else {
                    "diameter_m": t.crown.diameter_m,
                    "height_m": t.crown.height_m,
                    "kind": t.crown.kind,
                    "mesh": f"world/{t.crown.mesh}",
                },
                "lidar_crown": lc,
            }
        )
    position_source = (
        "generator (derived session: the layout the trees were drawn at)"
        if derived
        else "session trees.json: inventory (triangulated survey; for a synthetic session the "
        "generator's position)"
    )
    body = {
        "schema": "orchados.sim_truth_trees/1",
        "method": TRUTH_METHOD,
        "scene_id": scene.scene_id,
        "scene_kind": scene.source.kind,
        "frame": FRAME,
        "frame_text": FRAME_TEXT,
        "fields": {
            "position_m": "trunk base fitted to the cloud by the scene export "
            "(sim-scene-v1); default radius and the inventory position when not found",
            "inventory_position_m": position_source,
            "trunk.diameter_m": "2 x the fitted trunk radius; measured false: default value",
            "trunk.height_m": "trunk base to crown base",
            "trunk.lean_deg": "not measured (always null in this version)",
            "crown": "scene crown: hull of the crown points (summer) or winter branches; "
            "null with too few points",
            "lidar_crown": "LiDAR crown metrics of the session's crown.json, if any",
            "row": f"row number ({row_source})",
        },
        "row_source": row_source,
        "trees": trees,
    }
    _write_json(out / TREES_FILE, body)
    res.files.append(f"{TRUTH_DIR}/{TREES_FILE}")
    res.products.append({"product": "ground_truth", "method": TRUTH_METHOD, "version": "1"})
    if crown_method:
        res.products.append(
            {
                "product": "lidar_crown",
                "method": crown_method["method"],
                "version": crown_method["version"],
            }
        )

    # Labels.
    feats: list[dict] = []
    lab = scene.labels
    if lab.boundary:
        ring = [list(p) for p in lab.boundary] + [list(lab.boundary[0])]
        feats.append(
            {
                "type": "Feature",
                "properties": {"role": "boundary"},
                "geometry": {"type": "Polygon", "coordinates": [ring]},
            }
        )
    for k, z in enumerate(lab.no_go):
        ring = [list(p) for p in z] + [list(z[0])]
        feats.append(
            {
                "type": "Feature",
                "properties": {"role": "no_go", "index": k},
                "geometry": {"type": "Polygon", "coordinates": [ring]},
            }
        )
    if lab.entry:
        feats.append(
            {
                "type": "Feature",
                "properties": {"role": "entry"},
                "geometry": {"type": "Point", "coordinates": list(lab.entry)},
            }
        )
    feats += _row_lines(scene, rows)
    surf, surf_source = _surfaces(scene, session_dir, frame)
    feats += surf
    for tr in trees:
        feats.append(
            {
                "type": "Feature",
                "properties": {
                    "role": "tree",
                    "tree_id": tr["tree_id"],
                    "index": tr["index"],
                    "row": tr["row"],
                    "trunk_diameter_m": tr["trunk"]["diameter_m"],
                },
                "geometry": {
                    "type": "Point",
                    "coordinates": [tr["position_m"]["x"], tr["position_m"]["y"]],
                },
            }
        )
    _write_json(
        out / LABELS_FILE,
        {
            "type": "FeatureCollection",
            "orchados:schema": "orchados.sim_truth_labels/1",
            "orchados:frame": FRAME,
            "orchados:frame_text": FRAME_TEXT + ". Coordinates are NOT WGS84 longitude/latitude.",
            "orchados:row_azimuth_deg": lab.row_azimuth_deg,
            "features": feats,
        },
    )
    res.files.append(f"{TRUTH_DIR}/{LABELS_FILE}")

    # Labelled cloud.
    if frame is not None and session_dir is not None:
        from ..lidar.cloud import load_session_cloud, resolve_cloud

        cloud = load_session_cloud(session_dir, resolve_cloud(session_dir, log=lambda _m: None))
        cls, tid, _h = label_points(cloud.points, scene)
        write_labelled_ply(out / CLOUD_FILE, cloud.points, cls, tid, cloud.intensity)
        counts = {CLASSES[k]: int((cls == k).sum()) for k in CLASSES}
        _write_json(
            out / CLOUD_META_FILE,
            {
                "schema": "orchados.sim_truth_cloud/1",
                "method": LABEL_METHOD,
                "scene_id": scene.scene_id,
                "frame": FRAME,
                "file": CLOUD_FILE,
                "points": len(cls),
                "attributes": {
                    "x, y, z": "float32, metres, local frame",
                    "intensity": "float32, as registered" if cloud.intensity is not None else None,
                    "class": {str(k): v for k, v in CLASSES.items()},
                    "tree_index": "int32: index into trees.json trees, -1 for none",
                },
                "class_counts": counts,
                "rule": {
                    "ground_band_m": GROUND_BAND_M,
                    "trunk_margin_m": TRUNK_MARGIN_M,
                    "crown_margin_m": CROWN_MARGIN_M,
                },
                "registration": {
                    "method": cloud_meta.get("registration_method") if cloud_meta else None,
                    "version": cloud_meta.get("registration_version") if cloud_meta else None,
                    "point_sigma_m": cloud_meta.get("point_sigma_m") if cloud_meta else None,
                },
                "note": "Labels follow the scene's geometry by a fixed rule; they are not "
                "hand-annotated.",
            },
        )
        res.files += [f"{TRUTH_DIR}/{CLOUD_FILE}", f"{TRUTH_DIR}/{CLOUD_META_FILE}"]
        res.products.append({"product": "cloud_labels", "method": LABEL_METHOD, "version": "1"})
        log(f"sim package: labelled cloud {len(cls)} points " + str(counts))
    else:
        res.empty_fields.append(
            "ground_truth/cloud_labelled.ply: no session given (--session), no labelled cloud"
        )

    if georef:
        origin = None
        if scene.georef is not None:
            origin = scene.georef.model_dump()
        elif cloud_meta is not None:
            origin = {
                "origin_lat": cloud_meta["origin_lat"],
                "origin_lon": cloud_meta["origin_lon"],
                "origin_height_m": cloud_meta["origin_height_m"],
            }
        if origin is not None:
            _write_json(
                out / GEOREF_FILE,
                {
                    "schema": "orchados.sim_truth_georef/1",
                    "frame": FRAME,
                    "datum": "WGS84, ellipsoidal height",
                    "projection": "local tangent plane (east/north) at the origin",
                    **origin,
                },
            )
            res.files.append(f"{TRUTH_DIR}/{GEOREF_FILE}")
        else:
            res.notes.append("--georef: neither the scene nor the session has an origin")

    # What stays empty for this session.
    empty = res.empty_fields
    empty.append("trees[].trunk.lean_deg: not measured (vertical trunks in sim-scene-v1)")
    n_default = sum(not t["trunk"]["measured"] for t in trees)
    if n_default:
        empty.append(f"trees[].trunk: {n_default} trees with the default diameter (not found)")
    n_nocrown = sum(t["crown"] is None for t in trees)
    if n_nocrown:
        empty.append(f"trees[].crown: null for {n_nocrown} trees (too few points)")
    if not crowns:
        empty.append("trees[].lidar_crown: null (the session has no lidar crown.json)")
    if not inventory:
        empty.append("trees[].inventory_position_m: null (no session trees.json)")
    if row_source == "geometry":
        empty.append("rows: from the tree geometry (slot codes do not name rows)")
    if not lab.no_go:
        empty.append("labels no_go: none in the parcel record")
    if lab.entry is None:
        empty.append("labels entry: none in the parcel record")
    if lab.boundary is None:
        empty.append("labels boundary: none (the scene extent is used)")
    if surf_source == "scene_default":
        empty.append(
            f"surfaces: one class for the whole ground ({scene.ground.surface_class}, "
            "the export's --surface), not surveyed"
        )
    if derived:
        empty.append(
            "derived scene: positions and sizes are drawn from distributions-v0 (estimates), "
            "not measured in any orchard"
        )
    return res
