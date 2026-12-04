"""lidar trees: one block of points per tree (docs/arayuzler.md, "Ağaç bulutları"),
synthetic data only.

tests/data/tree_clouds_sample.otc is the shared fixture of the format: the web
reader (apps/web/src/lib/world/tree-clouds.test.ts) reads the same bytes and checks
them against tests/data/tree_clouds_sample.json. Regenerate both after a deliberate
format change with REGEN_TREE_CLOUDS_SAMPLE=1 uv run pytest tests/test_lidar_trees.py.
"""

from __future__ import annotations

import json
import os
import struct
from pathlib import Path

import numpy as np
import pytest
from test_lidar_world import write_panoramas

from orchados_pipeline.cli import main
from orchados_pipeline.geo import LocalFrame
from orchados_pipeline.lidar.cloud import CloudError, TreePosition
from orchados_pipeline.lidar.models import CloudMeta
from orchados_pipeline.lidar.synthetic import make_plot, write_plot_session
from orchados_pipeline.lidar.trees import (
    MAGIC,
    SCHEMA,
    NearIndex,
    TreeCloudsParams,
    block_length,
    build_tree_clouds,
    chunk_counts,
    chunk_layout,
    decode_tree_chunk,
    encode_tree_clouds,
    read_tree_clouds,
)
from orchados_pipeline.lidar.world import NO_TREE, WorldParams, assign_trees, voxel_centroids

DATA = Path(__file__).parent / "data"
SAMPLE = DATA / "tree_clouds_sample.otc"
SAMPLE_EXPECTED = DATA / "tree_clouds_sample.json"
ORIGIN = (37.0662, 37.3833, 850.0)


def sample_meta() -> CloudMeta:
    return CloudMeta(
        session_id="00000000-0000-4000-8000-0000000000c1",
        parcel_id="00000000-0000-4000-8000-0000000000c2",
        origin_lat=ORIGIN[0],
        origin_lon=ORIGIN[1],
        origin_height_m=ORIGIN[2],
        registration_method="synthetic",
        registration_version="1",
    )


def _grid(lo, hi, step) -> np.ndarray:
    axes = [np.arange(a, b + 1e-9, step) for a, b in zip(lo, hi, strict=True)]
    return np.stack(np.meshgrid(*axes, indexing="ij"), axis=-1).reshape(-1, 3)


def sample_input():
    """Two small trees on flat ground and an inventory tree without points, on exact
    10 cm grids (one point per voxel, so the centroids are the points themselves)."""
    ground = _grid((-3.0, -3.0, 0.0), (7.0, 3.0, 0.0), 0.5)
    pts = [ground]
    for cx, r in ((0.0, 1.0), (4.0, 0.4)):
        box = _grid((cx - r, -r, 2.0 - r), (cx + r, r, 2.0 + r), 0.2)
        crown = box[((box - [cx, 0.0, 2.0]) ** 2).sum(1) <= r * r]
        trunk = _grid((cx, 0.0, 0.4), (cx, 0.0, 0.8), 0.2)  # below both crowns
        pts += [crown, trunk]
    frame = LocalFrame(ORIGIN[0], ORIGIN[1])
    trees = []
    for k, (e, n) in enumerate(((0.0, 0.0), (4.0, 0.0), (20.0, 20.0))):
        lat, lon = frame.to_latlon(e, n)
        trees.append(TreePosition(f"t-{k + 1}", f"S1-{k + 1}", float(lat), float(lon)))
    return np.vstack(pts), trees


def sample_params() -> TreeCloudsParams:
    return TreeCloudsParams(
        voxel_m=0.05, context_voxel_m=0.25, max_tree_points=80, max_context_points=40
    )


def sample_bytes() -> bytes:
    pts, trees = sample_input()
    tc = build_tree_clouds(pts, sample_meta(), trees, [], sample_params(), {"t-1": 1.0})
    return encode_tree_clouds(tc)


def _m(values) -> list[float]:
    return [round(float(x), 4) + 0.0 for x in values]  # + 0.0: no -0.0 in the JSON


def expected_of(data: bytes) -> dict:
    f = read_tree_clouds(data)
    out = []
    for e in f.header["trees"]:
        b = f.block(e["tree_id"])
        tree = b.position[: b.point_count]
        out.append(
            {
                "tree_id": e["tree_id"],
                "point_count": b.point_count,
                "context_count": b.context_count,
                "first_position": _m(b.position[0]),
                "first_color": [int(x) for x in b.color[0]],
                "first_context_position": _m(b.position[b.point_count]),
                "tree_min": _m(tree.min(0)),
                "tree_max": _m(tree.max(0)),
            }
        )
    return {"byte_size": len(data), "trees": out}


def test_shared_sample_is_what_the_writer_writes():
    data = sample_bytes()
    if os.environ.get("REGEN_TREE_CLOUDS_SAMPLE"):
        SAMPLE.write_bytes(data)
        SAMPLE_EXPECTED.write_text(json.dumps(expected_of(data), indent=2) + "\n")
    assert SAMPLE.read_bytes() == data
    assert json.loads(SAMPLE_EXPECTED.read_text()) == expected_of(data)


def test_sample_layout():
    data = SAMPLE.read_bytes()
    assert data[:4] == MAGIC
    (hlen,) = struct.unpack("<I", data[4:8])
    h = json.loads(data[8 : 8 + hlen])
    assert h["schema"] == SCHEMA and h["method"] == "lidar_trees"
    assert h["voxel_m"] == 0.05 and h["context_voxel_m"] == 0.25 and h["colorized"] is False
    # The tree without points has no block; the blocks follow the header, 4-byte
    # aligned and contiguous, to the end of the file.
    assert [t["tree_id"] for t in h["trees"]] == ["t-1", "t-2"]
    off = (8 + hlen + 3) & ~3
    assert set(data[8 + hlen : off]) <= {0}
    for t in h["trees"]:
        assert t["offset"] == off and off % 4 == 0
        assert t["byte_length"] == block_length(t["point_count"], t["context_count"])
        # Two chunks back to back: the first quarter of the tree, then the rest and
        # the context.
        c0, c1 = t["chunks"]
        assert c0["offset"] == off and c1["offset"] == off + c0["byte_length"]
        assert c0["count"] == -(-t["point_count"] // 4)
        assert c0["count"] + c1["count"] == t["point_count"] + t["context_count"]
        for c in (c0, c1):
            assert c["offset"] % 4 == 0 and c["byte_length"] == chunk_layout(c["count"])[1]
        off += t["byte_length"]
    assert off == len(data)
    t1, t2 = h["trees"]
    # t-1: capped at 80 tree points; context radius crown radius + 1 m; t-2 the default.
    assert t1["point_count"] == 80 and t1["context_count"] == 40
    assert 0 < t2["point_count"] < 80
    assert t1["context_radius_m"] == 2.0 and t2["context_radius_m"] == 2.5
    assert t1["trunk"] == [0.0, 0.0] and t2["trunk"] == [4.0, 0.0]
    assert abs(t1["ground_z"]) < 1e-6


def test_no_time_fields_in_the_header():
    h = read_tree_clouds(SAMPLE.read_bytes()).header
    text = json.dumps(h).lower()
    for word in ("time", "gps", "stamp", "utc", "trajectory", "frame_index"):
        assert word not in text


def test_blocks_hold_the_tree_then_its_context():
    pts, trees = sample_input()
    f = read_tree_clouds(SAMPLE.read_bytes())
    for e in f.header["trees"]:
        b = f.block(e["tree_id"])
        i = int(e["tree_id"][2:]) - 1
        cx = (0.0, 4.0)[i]
        tree, ctx = b.position[: b.point_count], b.position[b.point_count :]
        # Tree points above the ground, within the tree; context on the ground within
        # the radius (quantisation error far below a millimetre).
        assert (tree[:, 2] > 0.3).all() and (np.abs(tree[:, 0] - cx) <= 1.0 + 1e-3).all()
        assert len(np.unique(np.round(tree, 3), axis=0)) == len(tree)
        assert (np.abs(ctx[:, 2]) < 1e-3).all()
        d = np.hypot(ctx[:, 0] - cx, ctx[:, 1])
        assert (d <= e["context_radius_m"] + 1e-3).all()
        # Every decoded point is one of the input points.
        near = np.abs(b.position[:, None, :] - pts[None, :, :]).max(2).min(1)
        assert near.max() < 1e-3


def test_first_chunk_decodes_on_its_own():
    f = read_tree_clouds(SAMPLE.read_bytes())
    for e in f.header["trees"]:
        whole = f.block(e["tree_id"])
        c0, c1 = e["chunks"]
        # A range request for chunk 0 alone: its bytes and nothing else.
        alone = f.data[c0["offset"] : c0["offset"] + c0["byte_length"]]
        pos, rgb = decode_tree_chunk(e, 0, alone, base=c0["offset"])
        assert len(pos) == c0["count"] <= e["point_count"]
        assert np.array_equal(pos, whole.position[: c0["count"]])
        assert np.array_equal(rgb, whole.color[: c0["count"]])
        rest = f.data[c1["offset"] : c1["offset"] + c1["byte_length"]]
        pos1, rgb1 = decode_tree_chunk(e, 1, rest, base=c1["offset"])
        assert np.array_equal(np.vstack([pos, pos1]), whole.position)
        assert np.array_equal(np.vstack([rgb, rgb1]), whole.color)
        with pytest.raises(CloudError, match="chunk 1 range"):
            decode_tree_chunk(e, 1, alone, base=c0["offset"])


def test_chunk_counts_of_small_trees():
    assert chunk_counts(1, 5) == (1, 5)
    assert chunk_counts(3, 0) == (3, 0)
    assert chunk_counts(4, 2) == (1, 5)
    assert chunk_counts(9, 1) == (3, 7)
    assert chunk_counts(80, 40) == (20, 100)
    # A block of a three-point tree: chunk 0 all of it, chunk 1 only context.
    plot = make_plot([["sapling"]], np.random.default_rng(1), leafy=True)
    tc = build_tree_clouds(
        plot.points, plot.meta, plot.positions, [], TreeCloudsParams(max_tree_points=3)
    )
    f = read_tree_clouds(encode_tree_clouds(tc))
    (e,) = f.header["trees"]
    assert e["point_count"] == 3 and [c["count"] for c in e["chunks"]] == [3, e["context_count"]]
    assert np.array_equal(f.block(e["tree_id"]).color, tc.blocks[0].color)


def test_context_search_matches_a_full_scan():
    rng = np.random.default_rng(11)
    xy = np.round(rng.uniform(-20, 20, size=(20_000, 2)), 2)  # ties and points on the circle
    index = NearIndex(xy)
    cases = [(0.0, 0.0, 2.5), (3.0, -4.0, 5.0), (19.9, 19.9, 1.0), (50, 50, 3), (0, 0, 0.5)]
    for cx, cy, r in cases:
        scan = np.flatnonzero(((xy - (cx, cy)) ** 2).sum(1) <= r * r)
        assert np.array_equal(index.within((cx, cy), r), scan)
    # The stage's output equals the full-scan method's on a synthetic plot.
    plot = make_plot([["young", "productive"]], np.random.default_rng(8), leafy=True)
    p = TreeCloudsParams(voxel_m=0.08, context_voxel_m=0.2, max_context_points=500)
    new = build_tree_clouds(plot.points, plot.meta, plot.positions, [], p)

    def scan_within(self, center, radius):
        return np.flatnonzero(((self.xy - center) ** 2).sum(1) <= radius * radius)

    orig = NearIndex.within
    try:
        NearIndex.within = scan_within
        old = build_tree_clouds(plot.points, plot.meta, plot.positions, [], p)
    finally:
        NearIndex.within = orig
    assert encode_tree_clouds(new) == encode_tree_clouds(old)
    assert any(b.context_count for b in new.blocks)


def test_tree_order_is_shuffled_and_capped():
    plot = make_plot([["productive"]], np.random.default_rng(4), leafy=True)
    p = TreeCloudsParams(voxel_m=0.05, max_tree_points=3000)
    tc = build_tree_clouds(plot.points, plot.meta, plot.positions, [], p)
    (block,) = tc.blocks
    assert block.point_count == 3000 and tc.stats["capped_trees"] == 1
    z = block.position[: block.point_count, 2].astype(float)
    # A shuffled prefix: the first tenth spans the tree's height like the whole.
    assert abs(np.median(z[:300]) - np.median(z)) < 0.1 * (z.max() - z.min())
    assert not (np.diff(z) >= 0).all()


def test_tree_points_follow_the_world_assignment():
    plot = make_plot([["young", "sapling"]], np.random.default_rng(6), leafy=True)
    p = TreeCloudsParams(voxel_m=0.08, max_tree_points=10**6)
    tc = build_tree_clouds(plot.points, plot.meta, plot.positions, [], p)
    pts = voxel_centroids(plot.points, 0.08)
    tree = assign_trees(pts, plot.meta, plot.positions, WorldParams())[0]
    counts = {t.tree_id: int((tree == i).sum()) for i, t in enumerate(plot.positions)}
    assert {b.tree_id: b.point_count for b in tc.blocks} == counts
    assert (tree == NO_TREE).any()


def test_same_input_same_bytes():
    assert sample_bytes() == sample_bytes()


def test_reader_refuses_other_files():
    data = SAMPLE.read_bytes()
    with pytest.raises(CloudError, match="magic"):
        read_tree_clouds(b"OWC1" + data[4:])
    (hlen,) = struct.unpack("<I", data[4:8])
    h = json.loads(data[8 : 8 + hlen])
    h["schema"] = "orchados.tree_clouds/2"
    text = json.dumps(h).encode()
    with pytest.raises(CloudError, match="unknown tree clouds schema"):
        read_tree_clouds(MAGIC + struct.pack("<I", len(text)) + text)
    with pytest.raises(CloudError, match="no block"):
        read_tree_clouds(data).block("t-3")


def test_command_writes_coloured_tree_clouds(tmp_path, capsys):
    plot = make_plot([["young"]], np.random.default_rng(5), leafy=True)
    session = write_plot_session(tmp_path / "s", plot)
    run = tmp_path / "s.processed" / "v0.1.0_abc"
    write_panoramas(run, plot.meta, [(0.0, 4.0, 2.0, 90.0), (0.0, -4.0, 2.0, 270.0)], (10, 200, 30))
    params = tmp_path / "params.json"
    params.write_text(json.dumps({"voxel_m": 0.06}))
    assert main(["lidar", "trees", str(session), "--params", str(params)]) == 0
    assert "coloured from 2/2 panoramas" in capsys.readouterr().out
    out = tmp_path / "s.processed" / "lidar"
    side = json.loads((out / "tree_clouds.json").read_text())
    data = (out / "trees.otc").read_bytes()
    assert side["byte_size"] == len(data) and side["media_type"].endswith("tree-clouds")
    f = read_tree_clouds(data)
    assert side["header"] == f.header and f.header["colorized"] is True
    b = f.block(plot.positions[0].tree_id)
    assert (b.color == [10, 200, 30]).all(axis=1).mean() > 0.9
    # Without an inventory there are no trees to cut out.
    (session / "trees.json").unlink()
    assert main(["lidar", "trees", str(session)]) != 0
    assert "no inventory" in capsys.readouterr().err


def test_crown_report_sets_the_context_radius(tmp_path):
    plot = make_plot([["young"]], np.random.default_rng(5), leafy=True)
    session = write_plot_session(tmp_path / "s", plot)
    tid = plot.positions[0].tree_id
    crown = tmp_path / "crown.json"
    crown.write_text(
        json.dumps(
            {
                "session_id": plot.meta.session_id,
                "details": [{"tree_id": tid, "crown_diameter_m": 4.0}],
            }
        )
    )
    p = tmp_path / "p.json"
    p.write_text(json.dumps({"voxel_m": 0.1}))
    assert main(["lidar", "trees", str(session), "--params", str(p), "--crown", str(crown)]) == 0
    side = json.loads((tmp_path / "s.processed" / "lidar" / "tree_clouds.json").read_text())
    assert side["header"]["trees"][0]["context_radius_m"] == 3.0
    crown.write_text(json.dumps({"session_id": "other", "details": []}))
    assert main(["lidar", "trees", str(session), "--crown", str(crown)]) != 0
