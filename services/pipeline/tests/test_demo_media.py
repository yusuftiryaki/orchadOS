"""Demo media: determinism, panorama convention, stamps, size budget, build time."""

from __future__ import annotations

import math
import time

import cv2
import numpy as np
import pytest

from orchados_pipeline.demo import build as demo_build
from orchados_pipeline.demo import closeups, dataset, render
from orchados_pipeline.demo import world as demo_world
from orchados_pipeline.demo.dataset import CAMERA_HEIGHT_M


@pytest.fixture(scope="module")
def fresh_build(tmp_path_factory):
    """The test profile built from scratch, timed."""
    out = tmp_path_factory.mktemp("demo") / "v1-test"
    t0 = time.monotonic()
    root, manifest = demo_build.build("test", out, force=True, log=lambda _m: None)
    return root, manifest, time.monotonic() - t0


def test_test_profile_builds_under_360_s(fresh_build):
    """Version 8: ~470 panoramas (A 2026 on the full grid) and two simulated LiDAR
    scans; under two minutes on four cores.

    The bound catches a build that doubles, not a slow runner: on GitHub's
    four-core runners the whole suite takes ~900 s on most runs and up to
    1,400 s on some, and this build then took 182-271 s (2-3 December 2026)."""
    _root, _manifest, seconds = fresh_build
    assert seconds < 360, f"test profile build took {seconds:.0f} s"


def test_test_profile_is_at_most_25_mb(fresh_build):
    _root, manifest, _s = fresh_build
    assert demo_build.total_bytes(manifest) <= 25_000_000


def test_full_profile_estimate_is_at_most_300_mb(fresh_build):
    """Scale the test profile's bytes per kind by the pixel ratio of the full profile.

    JPEG and WebP bytes grow slower than the pixel count, so this overestimates (the
    version 8 full build is ~230 MB; the workflow's limit is 300 MB)."""
    _root, manifest, _s = fresh_build
    test, full = render.PROFILES["test"], render.PROFILES["full"]
    ratio = {
        "panorama": full.full[0] * full.full[1] / (test.full[0] * test.full[1]),
        "preview": full.preview[0] * full.preview[1] / (test.preview[0] * test.preview[1]),
        "tree_crop": full.crop**2 / test.crop**2,
        "closeup": full.closeup[0] * full.closeup[1] / (test.closeup[0] * test.closeup[1]),
    }
    ratio["service_photo"] = ratio["closeup"]
    ratio["pruning_advice"] = 1.0  # the committed bundle, the same in every profile
    # A world cloud is 11 bytes per point: it grows with the point budget, not 0.75;
    # the summer scans' simulated LiDAR has its own (demo/world.py).
    ds = dataset.load()
    scans = {ds.visit(k).id for k in demo_world.WORLD_VISITS}

    def world_ratio(f: dict) -> float:
        pts = demo_world.SCAN_WORLD_PARAMS if f["session"] in scans else demo_world.WORLD_PARAMS
        return (pts["full"]["max_points"] / pts["test"]["max_points"]) ** (4 / 3)

    # Tree clouds (version 13): 9 bytes per point, at most the profile's budget a tree.
    tp = demo_world.TREE_CLOUDS_PARAMS

    def budget(k: str) -> int:
        return tp[k]["max_tree_points"] + tp[k]["max_context_points"]

    ratio["tree_clouds"] = (budget("full") / budget("test")) ** (4 / 3)
    estimate = sum(
        f["bytes"] * (world_ratio(f) if f["kind"] == "world_cloud" else ratio[f["kind"]]) ** 0.75
        for f in manifest["files"]
    )
    assert estimate <= 300_000_000, f"full profile estimate {estimate / 1e6:.0f} MB"


def test_build_is_deterministic(fresh_build, tmp_path):
    """A second build of one visit gives the same bytes on the same machine."""
    _root, manifest, _s = fresh_build
    _root2, again = demo_build.build(
        "test", tmp_path / "again", force=True, log=lambda _m: None, visits=("B-SCN26",)
    )
    first = {f["key"]: f["sha256"] for f in manifest["files"]}
    second = {f["key"]: f["sha256"] for f in again["files"]}
    b26 = {k for k in second if k.startswith("B26")}
    assert b26 and all(first[k] == second[k] for k in b26)
    assert again["closeups"] == manifest["closeups"]


def test_every_file_is_distinct_and_named(fresh_build):
    _root, manifest, _s = fresh_build
    shas = [f["sha256"] for f in manifest["files"]]
    keys = [f["key"] for f in manifest["files"]]
    assert len(set(shas)) == len(shas)
    assert len(set(keys)) == len(keys)
    assert manifest["dataset_sha256"] == demo_build.manifest_sha(manifest)


def test_sizes_match_the_profile(fresh_build):
    root, manifest, _s = fresh_build
    p = render.PROFILES["test"]
    want = {
        "panorama": p.full,
        "preview": p.preview,
        "tree_crop": (p.crop, p.crop),
        "closeup": p.closeup,
        "service_photo": p.closeup,
    }
    proof = [f for f in manifest["files"] if f["kind"] == "service_photo"]
    clouds = ("world_cloud", "tree_clouds", "pruning_advice")
    images = [f for f in manifest["files"] if f["kind"] not in clouds]
    for f in images[::25] + proof:
        img = cv2.imread(str(root / "files" / f["sha256"]), cv2.IMREAD_COLOR)
        assert (img.shape[1], img.shape[0]) == want[f["kind"]] == (f["width"], f["height"])


def _one_tree_scene(theta_deg: float, dist: float = 6.0):
    """The B scan's scene with a single healthy tree at world azimuth theta from (10, 10)."""
    ds = dataset.load()
    v = ds.visit("B-SCN26")
    scene = render.make_scene(ds, v, render.PROFILES["test"])
    tree = ds.trees["B"][5]
    p = v.parcel
    phi = math.radians(theta_deg - p.row_azimuth_deg)
    x, y = 10 + dist * math.cos(phi), 10 - dist * math.sin(phi)
    tree.dx, tree.dy = x - tree.slot.xy[0], y - tree.slot.xy[1]
    scene.shapes = [render.tree_shape(tree, "healthy", {}, v.key)]
    return scene, tree


@pytest.mark.parametrize("theta", [10.0, 100.0, 235.0])
@pytest.mark.parametrize("heading", [0.0, 80.0, 300.0])
def test_tree_lands_at_its_bearing(theta, heading):
    """Centre column faces the heading, azimuth grows to the right (pipeline convention)."""
    scene, tree = _one_tree_scene(theta)
    img = render.render(scene, 10.0, 10.0, heading, "T")
    h, w = img.shape[:2]
    yaw = (theta - heading + 180) % 360 - 180
    col = int((yaw / 360 + 0.5) * w)
    crown_z = tree.height_m - 1.6 * tree.crown_r_m + tree.crown_r_m * 0.75
    el = math.degrees(math.atan2(crown_z - CAMERA_HEIGHT_M, 6.0))
    row = int((0.5 - el / 180) * h)
    patch = img[row - 3 : row + 4, [(col + d) % w for d in range(-3, 4)]].reshape(-1, 3).astype(int)
    b, g, r = patch.mean(axis=0)
    assert g > r and g > b, f"no crown at column {col} (BGR {b:.0f}, {g:.0f}, {r:.0f})"
    # Half a turn away there is no tree.
    far = img[row, (col + w // 2) % w].astype(int)
    assert not (far[1] > far[2] + 10 and far[1] > far[0] + 10)


def test_nadir_stamp():
    scene, _tree = _one_tree_scene(45.0)
    img = render.render(scene, 10.0, 10.0, 0.0, "A26-P00")
    h = img.shape[0]
    disc = img[int(h * (0.5 + 75 / 180)) :]
    assert disc.mean() < 90  # dark disc
    text_rows = img[int(h * (0.5 + 76 / 180)) : int(h * (0.5 + 80 / 180))]
    assert (text_rows > 220).all(axis=2).sum() > 50  # white letters


def test_corner_stamp_differs_by_key():
    base = np.full((256, 256, 3), 120, np.uint8)
    a, b = render.corner_stamp(base, "A26-S1-1-N"), render.corner_stamp(base, "A26-S1-2-N")
    assert not np.array_equal(a, b)
    assert (a[-40:, :] > 220).any()


@pytest.mark.parametrize("kind", closeups.KINDS)
def test_closeups(kind):
    img = closeups.render_closeup(kind, f"T-{kind}", (400, 300))
    assert img.shape == (300, 400, 3)
    again = closeups.render_closeup(kind, f"T-{kind}", (400, 300))
    assert np.array_equal(img, again)
    assert kind in closeups.SHOT_CODE


def test_service_photos_show_the_same_spot_before_and_after():
    """Same view (trees, horizon) from the job, different grass; deterministic."""
    size = (400, 300)
    before = closeups.render_service_photo("grass_tall", "JOB", "JOB-BEFORE", size)
    after = closeups.render_service_photo("grass_mowed", "JOB", "JOB-AFTER", size)
    assert before.shape == after.shape == (300, 400, 3)
    assert np.array_equal(
        before, closeups.render_service_photo("grass_tall", "JOB", "JOB-BEFORE", size)
    )
    sky = slice(0, 60)
    assert np.abs(before[sky].astype(int) - after[sky].astype(int)).mean() < 6
    # Tall grass covers the ground with blades: far more fine detail near the camera.
    ground = slice(200, 260)

    def edges(img):
        return cv2.Laplacian(cv2.cvtColor(img[ground], cv2.COLOR_BGR2GRAY), cv2.CV_32F).var()

    assert edges(before) > 1.5 * edges(after)
    with pytest.raises(ValueError):
        closeups.render_service_photo("snow", "JOB", "K", size)


def test_build_has_the_proof_photos(fresh_build):
    _root, manifest, _s = fresh_build
    photos = manifest["service_photos"]
    assert {p["phase"] for p in photos} == {"before", "after"}
    kinds = {f["sha256"]: f["kind"] for f in manifest["files"]}
    assert all(kinds[p["sha256"]] == "service_photo" for p in photos)


def test_sun_is_up_in_the_morning_of_july():
    az, el = render.sun_position(dataset.utc("2026-07-14 06:30"), 37.14, 37.56)
    assert 60 < az < 110 and 30 < el < 50


def test_world_clouds(fresh_build):
    """Version 5: parcel A's scans carry a world cloud within the test budget, coloured
    from their panoramas, in the parcel's frame, with the visit's trees and no time."""
    from orchados_pipeline.demo.build import ANTENNA_HEIGHT_M
    from orchados_pipeline.lidar.world import NO_TREE, read_world

    root, manifest, _s = fresh_build
    ds = dataset.load()
    worlds = {r["visit"]: r["world"] for r in manifest["runs"] if "world" in r}
    assert set(worlds) == set(demo_world.WORLD_VISITS) | {"A-WIN26", "A-PRN26"}
    worlds = {k: w for k, w in worlds.items() if k in demo_world.WORLD_VISITS}
    files = {f["sha256"]: f for f in manifest["files"]}
    for key, info in worlds.items():
        v = ds.visit(key)
        f = files[info["sha256"]]
        assert f["kind"] == "world_cloud" and f["session"] == v.id and f["parcel"] == v.parcel.id
        assert f["bytes"] <= 410_000
        w = read_world(root / "files" / info["sha256"])
        h = w.header
        assert h["session_id"] == v.id and h["parcel_id"] == v.parcel.id
        assert (h["origin_lat"], h["origin_lon"]) == (v.parcel.origin_lat, v.parcel.origin_lon)
        assert h["origin_height_m"] == pytest.approx(ANTENNA_HEIGHT_M - CAMERA_HEIGHT_M)
        assert h["colorized"] and h["point_count"] == info["point_count"] > 30_000
        assert [t["tree_id"] for t in h["trees"]] == [t.id for t in ds.trees["A"]]
        assert not any(k in json_text(h) for k in ("time", "gps", "utc"))
        assert info["seen_points"] > 0.3 * h["point_count"]
        # The ground at z = 0 (cameras 1.6 m above it), green crowns, brown soil.
        ground = w.tree == NO_TREE
        assert abs(float(np.median(w.position[ground, 2]))) < 0.05
        crown = (w.tree != NO_TREE) & (w.position[:, 2] > 2.0)
        r, g, b = w.color[crown].astype(float).mean(0)
        assert g > r and g > b
        r, g, b = w.color[ground].astype(float).mean(0)
        assert r > b


def test_tree_clouds(fresh_build):
    """Version 13: every visit with a world cloud carries its tree clouds: one block
    per tree with points, in the world cloud's frame, coloured like it, no time; the
    summer scans' context radii from their crown reports."""
    import json

    from orchados_pipeline.lidar.trees import read_tree_clouds

    root, manifest, _s = fresh_build
    ds = dataset.load()
    runs = {r["visit"]: r for r in manifest["runs"]}
    trees = {r["visit"]: r["tree_clouds"] for r in manifest["runs"] if "tree_clouds" in r}
    assert set(trees) == {k for k, r in runs.items() if "world" in r}
    files = {f["sha256"]: f for f in manifest["files"]}
    ids_a = [t.id for t in ds.trees["A"]]
    for key, info in trees.items():
        v = ds.visit(key)
        f = files[info["sha256"]]
        assert f["kind"] == "tree_clouds" and f["session"] == v.id and f["parcel"] == v.parcel.id
        assert f["mime"] == "application/vnd.orchados.tree-clouds"
        assert f["bytes"] <= 70 * 9 * 750 + 50_000
        tc = read_tree_clouds(root / "files" / info["sha256"])
        h = tc.header
        assert h["session_id"] == v.id and h["colorized"] is True
        world = files[runs[key]["world"]["sha256"]]
        assert world["session"] == v.id
        assert not any(k in json_text(h) for k in ("time", "gps", "utc"))
        got = [t["tree_id"] for t in h["trees"]]
        assert got == [t for t in ids_a if t in set(got)] and len(got) == info["trees"] > 40
        side = json.loads((root / "runs" / key / demo_world.TREES_REPORT_FILE).read_text())
        assert side["sha256"] == info["sha256"] and side["header"] == h
        radii = {t["context_radius_m"] for t in h["trees"]}
        if v.season == "summer":
            assert len(radii) > 5  # crown radius + 1 m, tree by tree
        else:
            assert radii == {2.5}
        for t in h["trees"][:: max(1, len(got) // 6)]:
            b = tc.block(t["tree_id"])
            assert 0 < b.point_count <= 600 and b.context_count <= 150
            x, y = t["trunk"]
            tree = b.position[: b.point_count]
            assert (np.hypot(tree[:, 0] - x, tree[:, 1] - y) < 5.01).all()
            ctx = b.position[b.point_count :]
            d = np.hypot(ctx[:, 0] - x, ctx[:, 1] - y)
            assert (d <= t["context_radius_m"] + 0.01).all()
            assert (tree[:, 2] > t["ground_z"]).mean() > 0.95


def test_winter_world_clouds(fresh_build):
    """Version 6: the winter scans' clouds carry the skeleton of the trees the skeleton
    stage measured, the one after the pruning also the cut wood and the cuts; the
    pruned trees are the ones the gardener pruned."""
    import json

    from orchados_pipeline.lidar.world import NO_TREE, read_world

    root, manifest, _s = fresh_build
    ds = dataset.load()
    runs = {r["visit"]: r for r in manifest["runs"]}
    files = {f["sha256"]: f for f in manifest["files"]}
    index = {t.id: i for i, t in enumerate(ds.trees["A"])}
    for key in ("A-WIN26", "A-PRN26"):
        v, info = ds.visit(key), runs[key]["world"]
        f = files[info["sha256"]]
        assert f["kind"] == "world_cloud" and f["session"] == v.id and f["bytes"] <= 720_000
        w = read_world(root / "files" / info["sha256"])
        h = w.header
        assert h["session_id"] == v.id and h["colorized"] and h["point_count"] > 20_000
        assert not any(k in json_text(h) for k in ("time", "gps", "utc"))
        sk = json.loads((root / "runs" / key / "skeleton.json").read_text())
        assert h["skeleton"]["params_hash"] == sk["producer"]["params_hash"]
        ok = {index[q["tree_id"]] for q in sk["trees"] if q["status"] == "ok"}
        standing = w.segment_kind == 0
        assert set(np.unique(w.segment_tree[standing]).tolist()) == ok
        assert h["segment_count"] == info["segments"] > 10_000
        # Bare wood: no green, brown-grey bark on the tree points. From the kit's
        # camera height (1.6 m) the thinnest twigs are seen against the sky, so the
        # average leans grey rather than brown.
        r, g, b = w.color[w.tree != NO_TREE].astype(float).mean(0)
        assert r >= b - 6 and g < r + 20
        if key == "A-WIN26":
            assert h["skeleton"]["pruning"] is None and h["cut_count"] == 0
            assert not (w.segment_kind == 1).any()
            continue
        pr = json.loads((root / "runs" / key / "pruning.json").read_text())
        assert h["skeleton"]["pruning"]["before_session_id"] == ds.visit("A-WIN26").id
        assert h["cut_count"] == info["cuts"] > 50 and (w.segment_kind == 1).sum() > 500
        pruned = {t.code for t in ds.trees["A"] if dataset.pruning_cuts(t)}
        cut_trees = {ds.trees["A"][i].code for i in np.unique(w.cut_tree).tolist()}
        assert len(cut_trees & pruned) >= 0.9 * len(cut_trees) and len(cut_trees) > 30
        assert (
            sum(
                len(d["cuts"])
                for d in pr["details"]
                if any(q["tree_id"] == d["tree_id"] and q["status"] == "ok" for q in pr["trees"])
            )
            == h["cut_count"]
        )


def json_text(obj) -> str:
    import json

    return json.dumps(obj).lower()
