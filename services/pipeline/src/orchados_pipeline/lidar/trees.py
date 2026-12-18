"""Stage – lidar trees: one block of points per tree, for the 3D of a single tree
(spec docs/superpowers/specs/2026-12-04-tek-agac-design.md §3.1).

Writes ``trees.otc`` in the format of docs/arayuzler.md, "Ağaç bulutları", and a
small sidecar ``tree_clouds.json`` (header copy, file hash and size, producer) for
the upload step. Method ``lidar_trees``, versioned with METHOD_VERSION and the
hash of TreeCloudsParams.

The world stage (world.py) thins the whole parcel to one shuffled array; a
single tree needs its own points, denser, fetched alone. Steps:

1. Carrier: as the world stage (world.drop_carrier).
2. Thinning: one point per ``voxel_m`` voxel (the centroid of its points).
3. Trees: as the world stage (world.assign_trees: nearest inventory trunk within
   ``world.extract_radius_m``, above that tree's ground plane). A tree with more
   than ``max_tree_points`` points keeps a fixed-seed uniform subsample of them.
   Trees without a point get no block.
4. Context: the points of no tree, thinned again to ``context_voxel_m``; a
   tree's block carries those within ``crown radius + context_margin_m``
   (horizontally from the trunk; ``default_context_radius_m`` without a crown
   diameter in crown.json), at most ``max_context_points`` (fixed-seed subsample).
5. Colour: as the world stage (world.colour_points) over every point that is in
   some block, at once, so a tree's neighbours occlude it as in the world.
6. Blocks: the tree's points in a fixed-seed shuffled order (any prefix is a
   uniform subsample), then its context points (shuffled too). Positions are
   quantised to uint16 over the block's own bounding box. A block is two
   self-contained chunks (positions, then colours, each): chunk 0 the first
   quarter of the tree's points, chunk 1 the rest and the context, so a viewer
   can show chunk 0 before it fetches chunk 1.

H05: the file carries no time, no trajectory and no frame order.
"""

from __future__ import annotations

import json
import struct
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np
from pydantic import BaseModel, ConfigDict, Field

from .. import PIPELINE_NAME, __version__
from ..hashing import hash_object, sha256_bytes
from ..models import Producer
from .cloud import CloudError, TreePosition, load_session_cloud, load_tree_positions
from .models import CloudMeta
from .world import (
    NO_TREE,
    View,
    WorldParams,
    WorldReport,
    assign_trees,
    colour_points,
    default_panoramas,
    drop_carrier,
    panorama_records,
    quantize,
    views_from_records,
    voxel_centroids,
)

METHOD = "lidar_trees"
METHOD_VERSION = "0.1.1"  # 0.1.1: ground plane seeded from the low cells (one-sided scans)
STAGE = "lidar_trees"
SCHEMA = "orchados.tree_clouds/1"
MAGIC = b"OTC1"
TREES_FILE = "trees.otc"
TREES_META_FILE = "tree_clouds.json"
MEDIA_TYPE = "application/vnd.orchados.tree-clouds"
CROWN_FILE = "crown.json"


class TreeCloudsParams(BaseModel):
    """Parameters of the stage; their canonical hash is the header's params_hash."""

    model_config = ConfigDict(extra="forbid")

    voxel_m: float = 0.015
    max_tree_points: int = 60_000
    context_voxel_m: float = 0.04
    max_context_points: int = 15_000
    context_margin_m: float = 1.0
    default_context_radius_m: float = 2.5
    seed: int = 23
    # Carrier, tree assignment and colour (its voxel_m and max_points are not used
    # for thinning here; voxel_m sets the colour's splat footprint as in the world).
    world: WorldParams = Field(default_factory=WorldParams)

    def params_hash(self) -> str:
        return hash_object(self.model_dump(mode="json"))

    @classmethod
    def load(cls, path: Path | None) -> TreeCloudsParams:
        if path is None:
            return cls()
        return cls.model_validate(json.loads(Path(path).read_text(encoding="utf-8")))


@dataclass
class TreeBlock:
    tree_id: str
    position: np.ndarray  # (n, 3) uint16, tree points first, then context
    color: np.ndarray  # (n, 3) uint8
    point_count: int
    context_count: int
    qmin: list[float]
    qscale: list[float]
    trunk: tuple[float, float]
    ground_z: float
    context_radius_m: float


@dataclass
class TreeClouds:
    header: dict[str, Any]  # without the trees' offsets (encode_tree_clouds adds them)
    blocks: list[TreeBlock]
    stats: dict[str, Any] = field(default_factory=dict)


def _r(x: float, nd: int = 4) -> float:
    return round(float(x), nd)


def crown_radii(crown_path: Path | None, session_id: str) -> dict[str, float]:
    """tree_id -> crown radius (m) from crown.json (lidar crown) when it is this
    session's; {} without one."""
    if crown_path is None or not Path(crown_path).is_file():
        return {}
    try:
        body = json.loads(Path(crown_path).read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise CloudError(f"{crown_path}: not a crown report: {exc}") from exc
    if not isinstance(body, dict) or body.get("session_id") != session_id:
        raise CloudError(f"{crown_path} is not of session {session_id}")
    out = {}
    for d in body.get("details") or []:
        dia = d.get("crown_diameter_m")
        if isinstance(dia, (int, float)) and dia > 0:
            out[d["tree_id"]] = float(dia) / 2
    return out


def _shuffled(idx: np.ndarray, cap: int, seed: tuple[int, ...]) -> np.ndarray:
    """At most cap of idx (fixed-seed uniform subsample), in a fixed-seed shuffled order."""
    g = np.random.default_rng(list(seed))
    if len(idx) > cap:
        idx = np.sort(g.choice(idx, size=cap, replace=False))
    return idx[g.permutation(len(idx))]


class NearIndex:
    """Points of a horizontal plane bucketed in square cells (sorted by column, then
    row), for the points within a radius of a centre without scanning them all: one
    contiguous run of cells per column of the radius's square, then the exact
    distance."""

    def __init__(self, xy: np.ndarray, cell_m: float = 1.0):
        self.xy = np.asarray(xy, dtype=np.float64).reshape(-1, 2)
        self.cell = float(cell_m)
        if len(self.xy):
            ij = np.floor(self.xy / self.cell).astype(np.int64)
            self.lo = ij.min(0)
            ij -= self.lo
            self.rows = int(ij[:, 1].max()) + 1
            key = ij[:, 0] * self.rows + ij[:, 1]
            self.order = np.argsort(key, kind="stable")
            self.keys = key[self.order]
            self.cols = int(ij[:, 0].max()) + 1

    def within(self, center, radius: float) -> np.ndarray:
        """Indices (ascending) of the points at most radius from center,
        as np.flatnonzero(((xy - center) ** 2).sum(1) <= radius**2)."""
        if not len(self.xy):
            return np.zeros(0, dtype=np.int64)
        c = np.array([float(center[0]), float(center[1])])
        pad = radius * (1 + 1e-9) + 1e-9  # a little wider; the distance below is exact
        i0, j0 = np.floor((c - pad) / self.cell).astype(np.int64) - self.lo
        i1, j1 = np.floor((c + pad) / self.cell).astype(np.int64) - self.lo
        i0, i1 = max(int(i0), 0), min(int(i1), self.cols - 1)
        j0, j1 = max(int(j0), 0), min(int(j1), self.rows - 1)
        if i0 > i1 or j0 > j1:
            return np.zeros(0, dtype=np.int64)
        cols = np.arange(i0, i1 + 1) * self.rows
        starts = np.searchsorted(self.keys, cols + j0, side="left")
        stops = np.searchsorted(self.keys, cols + j1, side="right")
        cand = np.concatenate([self.order[a:b] for a, b in zip(starts, stops, strict=True)])
        d = ((self.xy[cand] - c) ** 2).sum(1)
        return np.sort(cand[d <= radius * radius])


def build_tree_clouds(
    points: np.ndarray,
    meta: CloudMeta,
    trees: list[TreePosition],
    views: list[View],
    p: TreeCloudsParams,
    radii: dict[str, float] | None = None,
    log: Callable[[str], None] = lambda _m: None,
) -> TreeClouds:
    """The tree clouds of a registered cloud (all steps; deterministic).

    radii: crown radius per tree id (crown_radii); trees without one take
    default_context_radius_m as their context radius.
    """
    radii = radii or {}
    w = p.world
    n_in = len(np.asarray(points).reshape(-1, 3))
    pts, views = drop_carrier(points, views, w)
    n_carrier = n_in - len(pts)
    pts = voxel_centroids(pts, p.voxel_m)
    tree, centers, planes = assign_trees(pts, meta, trees, w)
    ctx = voxel_centroids(pts[tree == NO_TREE], p.context_voxel_m)
    ctx_index = NearIndex(ctx[:, :2])
    tree_idx = np.flatnonzero(tree != NO_TREE)
    order = tree_idx[np.argsort(tree[tree_idx], kind="stable")]
    starts = np.searchsorted(tree[order], np.arange(len(trees) + 1))
    chosen: list[tuple[int, np.ndarray, np.ndarray, float]] = []
    for i, t in enumerate(trees):
        own = order[starts[i] : starts[i + 1]]
        if len(own) == 0:
            continue
        own = _shuffled(own, p.max_tree_points, (p.seed, i))
        radius = (
            radii[t.tree_id] + p.context_margin_m
            if t.tree_id in radii
            else p.default_context_radius_m
        )
        near = ctx_index.within(centers[i], radius)
        near = _shuffled(near, p.max_context_points, (p.seed, i, 1))
        chosen.append((i, own, near, radius))
    # Colour every point of some block at once (the world stage's rule over them).
    used_t = np.unique(np.concatenate([c[1] for c in chosen])) if chosen else np.zeros(0, int)
    used_c = np.unique(np.concatenate([c[2] for c in chosen])) if chosen else np.zeros(0, int)
    all_pts = np.vstack([pts[used_t], ctx[used_c]]) if chosen else np.zeros((0, 3))
    color, colorized, seen_n, n_used = colour_points(all_pts, views, w)
    col_t, col_c = color[: len(used_t)], color[len(used_t) :]
    blocks = []
    for i, own, near, radius in chosen:
        t = trees[i]
        xyz = np.vstack([pts[own], ctx[near]])
        rgb = np.vstack([col_t[np.searchsorted(used_t, own)], col_c[np.searchsorted(used_c, near)]])
        q, qmin, qscale = quantize(xyz)
        g0 = planes[i, 0]
        blocks.append(
            TreeBlock(
                tree_id=t.tree_id,
                position=q,
                color=rgb.astype(np.uint8),
                point_count=len(own),
                context_count=len(near),
                qmin=qmin,
                qscale=qscale,
                trunk=(_r(centers[i, 0]), _r(centers[i, 1])),
                ground_z=_r(g0) if np.isfinite(g0) else _r(float(xyz[:, 2].min())),
                context_radius_m=_r(radius, 3),
            )
        )
    header = {
        "schema": SCHEMA,
        "session_id": meta.session_id,
        "parcel_id": meta.parcel_id,
        "origin_lat": meta.origin_lat,
        "origin_lon": meta.origin_lon,
        "origin_height_m": meta.origin_height_m,
        "voxel_m": p.voxel_m,
        "context_voxel_m": p.context_voxel_m,
        "colorized": colorized,
        "method": METHOD,
        "method_version": METHOD_VERSION,
        "params_hash": p.params_hash(),
        "registration_method": meta.registration_method,
        "registration_version": meta.registration_version,
        "trees": [],
    }
    stats = {
        "input_points": n_in,
        "carrier_points": n_carrier,
        "voxel_points": len(pts),
        "inventory_trees": len(trees),
        "trees": len(blocks),
        "tree_points": int(sum(b.point_count for b in blocks)),
        "context_points": int(sum(b.context_count for b in blocks)),
        "capped_trees": int((np.diff(starts) > p.max_tree_points).sum()),
        "panoramas": len(views),
        "panoramas_used": n_used,
        "seen_points": seen_n,
    }
    log(
        f"trees: {len(blocks)}/{len(trees)} trees, {stats['tree_points']} tree and "
        f"{stats['context_points']} context points"
    )
    return TreeClouds(header, blocks, stats)


# --- file -------------------------------------------------------------------------------


def _align4(n: int) -> int:
    return (n + 3) & ~3


def chunk_layout(n: int) -> tuple[int, int]:
    """(colour offset within the chunk, chunk length) of a chunk of n points."""
    color_at = _align4(6 * n)
    return color_at, color_at + _align4(3 * n)


def chunk_counts(point_count: int, context_count: int) -> tuple[int, int]:
    """Points of a block's two chunks: chunk 0 is the first quarter of the tree's
    points (rounded up; all of them under 4), chunk 1 the rest and the context."""
    c0 = point_count if point_count < 4 else -(-point_count // 4)
    return c0, point_count - c0 + context_count


def block_length(point_count: int, context_count: int) -> int:
    """Bytes of a tree's block (its two chunks back to back)."""
    return sum(chunk_layout(c)[1] for c in chunk_counts(point_count, context_count))


def encode_tree_clouds(tc: TreeClouds) -> bytes:
    """The bytes of trees.otc (docs/arayuzler.md, "Ağaç bulutları")."""
    header = dict(tc.header)
    hlen = 0
    for _ in range(8):
        off = _align4(8 + hlen)
        entries = []
        for b in tc.blocks:
            chunks = []
            at = off
            for c in chunk_counts(b.point_count, b.context_count):
                length = chunk_layout(c)[1]
                chunks.append({"offset": at, "byte_length": length, "count": c})
                at += length
            entries.append(
                {
                    "tree_id": b.tree_id,
                    "offset": off,
                    "byte_length": at - off,
                    "point_count": b.point_count,
                    "context_count": b.context_count,
                    "chunks": chunks,
                    "quantization": {"min": b.qmin, "scale": b.qscale},
                    "trunk": list(b.trunk),
                    "ground_z": b.ground_z,
                    "context_radius_m": b.context_radius_m,
                }
            )
            off = at
        header["trees"] = entries
        text = json.dumps(header, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        if len(text) == hlen:
            break
        hlen = len(text)
    else:  # pragma: no cover - the offsets settle after two rounds
        raise RuntimeError("tree clouds header length does not settle")
    out = bytearray(MAGIC + struct.pack("<I", hlen) + text)
    for b, e in zip(tc.blocks, header["trees"], strict=True):
        out += b"\0" * (e["offset"] - len(out))
        start = 0
        for ch in e["chunks"]:
            c = ch["count"]
            color_at, length = chunk_layout(c)
            chunk = bytearray(length)
            chunk[: 6 * c] = b.position[start : start + c].astype("<u2").tobytes()
            chunk[color_at : color_at + 3 * c] = b.color[start : start + c].astype("u1").tobytes()
            out += chunk
            start += c
    tc.header = header
    return bytes(out)


def decode_tree_chunk(
    entry: dict[str, Any], k: int, data: bytes, base: int = 0
) -> tuple[np.ndarray, np.ndarray]:
    """Chunk k of a tree's block: (positions in metres (n, 3), colours (n, 3) uint8).

    data holds the file from offset base (0 for the whole file, the chunk's offset
    for a ranged fetch of the chunk alone)."""
    chunks = entry.get("chunks")
    if not isinstance(chunks, list) or len(chunks) != 2 or k not in (0, 1):
        raise CloudError(f"tree {entry.get('tree_id')}: bad chunks")
    ch = chunks[k]
    c = int(ch["count"])
    color_at, need = chunk_layout(c)
    at = int(ch["offset"]) - base
    if int(ch["offset"]) % 4 or int(ch["byte_length"]) != need or at < 0 or at + need > len(data):
        raise CloudError(f"tree {entry.get('tree_id')}: bad chunk {k} range")
    q = np.frombuffer(data, dtype="<u2", count=3 * c, offset=at).reshape(c, 3)
    rgb = np.frombuffer(data, dtype="u1", count=3 * c, offset=at + color_at).reshape(c, 3)
    qm = entry["quantization"]
    return np.array(qm["min"]) + q.astype(np.float64) * np.array(qm["scale"]), rgb


@dataclass
class TreeCloudBlock:
    """A decoded block: positions in metres (cloud frame), tree points first."""

    tree_id: str
    position: np.ndarray  # (n, 3) float64
    color: np.ndarray  # (n, 3) uint8
    point_count: int
    context_count: int


@dataclass
class TreeCloudsFile:
    header: dict[str, Any]
    data: bytes

    def entry(self, tree_id: str) -> dict[str, Any] | None:
        return next((t for t in self.header["trees"] if t["tree_id"] == tree_id), None)

    def block(self, tree_id: str) -> TreeCloudBlock:
        """The whole block (both chunks)."""
        e = self.entry(tree_id)
        if e is None:
            raise CloudError(f"tree {tree_id} has no block")
        pc, cc = int(e["point_count"]), int(e["context_count"])
        off, length = int(e["offset"]), int(e["byte_length"])
        chunks = e.get("chunks") or []
        counts = [int(ch.get("count", -1)) for ch in chunks]
        if (
            off % 4
            or length != block_length(pc, cc)
            or counts != list(chunk_counts(pc, cc))
            or chunks[0]["offset"] != off
            or chunks[1]["offset"] != off + chunks[0]["byte_length"]
            or off + length > len(self.data)
        ):
            raise CloudError(f"tree {tree_id}: bad block range")
        parts = [decode_tree_chunk(e, k, self.data) for k in (0, 1)]
        return TreeCloudBlock(
            tree_id,
            np.vstack([p[0] for p in parts]),
            np.vstack([p[1] for p in parts]),
            pc,
            cc,
        )


def read_tree_clouds(source: Path | bytes) -> TreeCloudsFile:
    """Read trees.otc (a path or its bytes): the header; blocks decode on demand."""
    data = source if isinstance(source, bytes) else Path(source).read_bytes()
    if data[:4] != MAGIC:
        raise CloudError("not a tree clouds file (magic)")
    (hlen,) = struct.unpack("<I", data[4:8])
    header = json.loads(data[8 : 8 + hlen].decode("utf-8"))
    if header.get("schema") != SCHEMA:
        raise CloudError(f"unknown tree clouds schema {header.get('schema')!r}")
    return TreeCloudsFile(header, data)


# --- the stage --------------------------------------------------------------------------


class TreeCloudsReport(WorldReport):
    """tree_clouds.json: the header of trees.otc, its hash and size, producer and counts."""

    file: str = TREES_FILE
    media_type: str = MEDIA_TYPE


def write_tree_clouds(
    tc: TreeClouds, out_dir: Path, origin_sigma_m: float, run_id: str | None = None
) -> TreeCloudsReport:
    data = encode_tree_clouds(tc)
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / TREES_FILE).write_bytes(data)
    report = tree_clouds_report(tc, data, origin_sigma_m, run_id)
    (out_dir / TREES_META_FILE).write_text(
        report.model_dump_json(indent=2) + "\n", encoding="utf-8"
    )
    return report


def tree_clouds_report(
    tc: TreeClouds,
    data: bytes,
    origin_sigma_m: float,
    run_id: str | None = None,
    producer: Producer | None = None,
) -> TreeCloudsReport:
    """The sidecar of encoded bytes (encode_tree_clouds has filled the header)."""
    return TreeCloudsReport(
        sha256=sha256_bytes(data),
        byte_size=len(data),
        producer=producer
        or Producer(
            pipeline=PIPELINE_NAME,
            version=__version__,
            params_hash=tc.header["params_hash"],
            stage=STAGE,
        ),
        origin_sigma_m=origin_sigma_m,
        run_id=run_id,
        header=tc.header,
        stats=tc.stats,
    )


def run(
    session_dir: Path,
    trees_path: Path,
    out_dir: Path,
    params_path: Path | None = None,
    panoramas: Path | None = None,
    log: Callable[[str], None] = lambda _m: None,
    cloud_dir: Path | None = None,
    processed_root: Path | None = None,
    crown: Path | None = None,
) -> TreeCloudsReport:
    """crown: crown.json for the context radii (default: <out_dir>/crown.json if present).
    panoramas, cloud_dir, processed_root: as world.run."""
    p = TreeCloudsParams.load(params_path)
    if not Path(trees_path).is_file():
        raise CloudError(f"{trees_path}: no inventory; the tree clouds need the trees")
    cloud = load_session_cloud(Path(session_dir), cloud_dir)
    trees = load_tree_positions(Path(trees_path))
    source = Path(panoramas) if panoramas else default_panoramas(Path(session_dir), processed_root)
    views: list[View] = []
    if source is not None:
        recs, base = panorama_records(source)
        views = views_from_records(recs, base, cloud.meta, p.world)
    crown_path = crown if crown is not None else Path(out_dir) / CROWN_FILE
    radii = crown_radii(crown_path, cloud.meta.session_id)
    tc = build_tree_clouds(cloud.points, cloud.meta, trees, views, p, radii, log)
    return write_tree_clouds(tc, Path(out_dir), cloud.meta.point_sigma_m, cloud.meta.run_id)


def summary_line(report: TreeCloudsReport) -> str:
    s = report.stats
    colour = (
        f"coloured from {s['panoramas_used']}/{s['panoramas']} panoramas"
        if report.header["colorized"]
        else "grey (no panoramas)"
    )
    capped = f" ({s['capped_trees']} capped)" if s["capped_trees"] else ""
    return (
        f"trees: {s['trees']}/{s['inventory_trees']} trees{capped}, {s['tree_points']} tree "
        f"and {s['context_points']} context points, {colour}; {TREES_FILE} "
        f"{report.byte_size / 1e6:.1f} MB"
    )
