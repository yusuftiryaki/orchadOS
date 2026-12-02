"""Pruning advice (lidar/advice): candidates, labels, model, advice, web bundle, feedback.

One small synthetic chain (2 orchards to learn from, one to advise on) runs once for the
module. What is asserted is that the chain holds together; the masters are rules, so
nothing here says how good advice on a real tree would be.
"""

from __future__ import annotations

import json

import numpy as np
import pytest

from orchados_pipeline import cli
from orchados_pipeline.lidar.advice import dataset, synth
from orchados_pipeline.lidar.advice.advise import AdviceParams, advise
from orchados_pipeline.lidar.advice.model import auc, chance_rate, hit_rate
from orchados_pipeline.lidar.advice.wood import FEATURES, Wood, candidates
from orchados_pipeline.lidar.pruning import Alignment, PruningCut, TreePruning
from orchados_pipeline.lidar.skeleton import SkeletonNode, TreeSkeleton
from orchados_pipeline.lidar.synthetic import SIZE_PRESETS, make_tree


def toy_skeleton() -> TreeSkeleton:
    """A trunk with two scaffolds; the first carries two side branches.

    nodes: 0-1 trunk, 2-5 scaffold A (east), 6-8 scaffold B (west),
    9-10 side branch on A at node 3 (up), 11-12 side branch on A at node 4 (inward).
    """
    nodes = [
        (0, (0, 0, 0), None, 0, 0),
        (1, (0, 0, 1), 0, 0, 0),
        (2, (0.5, 0, 1.4), 1, 1, 1),
        (3, (1.0, 0, 1.8), 2, 1, 1),
        (4, (1.5, 0, 2.2), 3, 1, 1),
        (5, (2.0, 0, 2.6), 4, 1, 1),
        (6, (-0.5, 0, 1.4), 1, 1, 2),
        (7, (-1.0, 0, 1.8), 6, 1, 2),
        (8, (-1.5, 0, 2.2), 7, 1, 2),
        (9, (1.0, 0.1, 2.3), 3, 2, 3),
        (10, (1.0, 0.2, 2.8), 9, 2, 3),
        (11, (1.0, 0.1, 2.5), 4, 2, 4),
        (12, (0.4, 0.1, 2.6), 11, 2, 4),
    ]
    return TreeSkeleton(
        tree_id="t",
        center_en=(0, 0),
        ground_z=0,
        n_points=1000,
        connected_share=1,
        nodes=[
            SkeletonNode(
                id=i, xyz=xyz, radius_m=0.03 if o < 2 else 0.015, parent=p, order=o, branch=b
            )
            for i, xyz, p, o, b in nodes
        ],
    )


def pruned(*nodes: int) -> TreePruning:
    cut = lambda n: PruningCut(  # noqa: E731
        node=n,
        xyz=(0, 0, 0),
        diameter_m=0.02,
        removed_volume_m3=0.001,
        removed_length_m=1,
        order=2,
        scaffold=0,
        removed_share=1,
    )
    return TreePruning(
        tree_id="t",
        alignment=Alignment(applied=True, shift_m=(0, 0, 0), yaw_deg=0),
        cuts=[cut(n) for n in nodes],
    )


def test_candidates_are_the_arms_of_forks():
    wood = Wood.from_skeleton(toy_skeleton())
    by = {c.node: c for c in candidates(wood)}
    # Scaffolds (2, 6), the side branches (9, 11) and A's own continuations (4, 5).
    assert set(by) == {2, 4, 5, 6, 9, 11}
    # At the trunk there is no in or out.
    assert by[11].value("inward") > 0.5 > 0 > by[5].value("inward") and by[6].value("inward") == 0
    assert by[2].value("tree_scaffolds") == 2
    assert by[9].value("elevation_deg") > 60 > by[6].value("elevation_deg")
    assert by[2].value("lowest_height_m") == pytest.approx(1.4)


def test_candidates_see_what_is_left_after_a_cut():
    wood = Wood.from_skeleton(toy_skeleton())
    gone = np.zeros(len(wood.pos), bool)
    gone[wood.subtree(11)] = True
    before = {c.node: c for c in candidates(wood)}
    after = {c.node: c for c in candidates(wood, gone)}
    assert 11 not in after
    assert after[9].value("clearance_m") > before[9].value("clearance_m")
    assert 12 not in after[2].nodes


def test_labels_follow_the_cuts():
    skips = dataset.Skips()
    out = {n: label for n, label, _ in dataset.label_tree(toy_skeleton(), pruned(9), skips)}
    # The branch that carries the cut one was kept.
    assert out == {2: 0, 4: 0, 5: 0, 6: 0, 9: 1, 11: 0}
    assert skips.unmatched_cuts == 0


def test_branches_inside_a_cut_are_no_decision():
    skips = dataset.Skips()
    out = {n: label for n, label, _ in dataset.label_tree(toy_skeleton(), pruned(2), skips)}
    assert out == {2: 1, 6: 0}
    assert skips.inside_cut == 4


def test_a_cut_found_in_two_pieces_is_one_decision():
    skips = dataset.Skips()
    out = {n: label for n, label, _ in dataset.label_tree(toy_skeleton(), pruned(2, 9), skips)}
    assert out == {2: 1, 6: 0}


def test_from_tree_keeps_the_wood():
    tree = make_tree(SIZE_PRESETS["productive"], np.random.default_rng(3))
    wood, base = Wood.from_tree(tree)
    assert set(base) == {b.id for b in tree.branches}
    assert (wood.parent < 0).sum() == 1
    assert wood.edge_volume.sum() == pytest.approx(tree.wood_volume(), rel=0.15)


@pytest.mark.parametrize("master", synth.MASTERS, ids=lambda m: m.key)
def test_masters_cut_whole_branches_and_leave_the_scaffolds(master):
    rng = np.random.default_rng(5)
    tree = make_tree(SIZE_PRESETS["old"], rng)
    after = synth.prune_as(tree, master, 4, rng)
    assert 1 <= len(after.pruned) <= 4
    assert all(c["order"] >= 2 for c in after.pruned)
    left = {b.id for b in after.branches}
    assert all(b.parent is None or b.parent in left for b in after.branches)
    assert sum(b.order == 1 for b in after.branches) == sum(b.order == 1 for b in tree.branches)
    assert after.wood_volume() >= (1 - synth.MAX_REMOVED_SHARE - 0.05) * tree.wood_volume()


def test_scores():
    y = np.array([0, 0, 1, 1])
    assert auc(y, np.array([0.1, 0.2, 0.3, 0.4])) == 1.0
    assert auc(y, np.zeros(4)) == 0.5
    f = np.zeros(len(FEATURES))
    rows = [dataset.Row("o", "p", "s", "t", i, "scan", 1.0, int(v), f) for i, v in enumerate(y)]
    assert hit_rate(rows, np.array([0.9, 0.1, 0.8, 0.2])) == 0.5
    assert chance_rate(rows) == 0.5


# --- the chain ------------------------------------------------------------------------


@pytest.fixture(scope="module")
def chain(tmp_path_factory):
    pytest.importorskip("xgboost", reason="advice extra not installed")
    from orchados_pipeline.lidar.advice import chain as c

    dest = tmp_path_factory.mktemp("advice")
    logs: list[str] = []
    real, c.write_orchard = c.write_orchard, lambda d, i, t, s: real(d, i, min(t, 6), s)
    try:
        model, report = c.demo(dest, orchards=2, trees=6, seed=3, workers=1, log=logs.append)
    finally:
        c.write_orchard = real
    return dest, model, report, logs


def skeleton_path(dest):
    return dest / "o2" / "before.processed" / "lidar" / "skeleton.json"


def test_chain_learns_and_advises(chain):
    dest, model, report, _ = chain
    rows = dataset.read_rows(dest / dataset.DATASET_FILE)
    assert sum(r.label for r in rows) >= 5 and {r.orchard for r in rows} == {"o0", "o1"}
    assert model.meta["synthetic"] and report.synthetic
    assert [e["left_out"] for e in model.meta["evaluation"]] == ["orchard", "pruner"]
    q = model.meta["label_quality"]
    assert 0 < q["labelled_right"] <= q["labelled_cuts"]
    skel = {s.tree_id: s for s in dataset.read_skeleton(skeleton_path(dest)).skeletons}
    shown = [(t, x) for t in report.trees for x in t.suggestions]
    assert shown
    for t in report.trees:
        # No suggestion inside another; not too much wood in all.
        seen: set[int] = set()
        for x in t.suggestions:
            assert seen.isdisjoint(x.nodes)
            seen |= set(x.nodes)
        assert sum(x.volume_share for x in t.suggestions) <= report.params.max_volume_share + 0.01
    for t, x in shown:
        node = {n.id: n for n in skel[t.tree_id].nodes}
        assert node[x.node].order >= 2 and x.node in x.nodes
        assert x.probability >= report.params.min_probability and x.reasons


def test_advice_is_repeatable_and_bounded(chain):
    from orchados_pipeline.lidar.advice.model import Model

    dest, _, report, _ = chain
    skel = dataset.read_skeleton(skeleton_path(dest))
    model = Model.load(dest / "model")
    assert advise(skel, model) == report
    assert not any(t.suggestions for t in advise(skel, model, AdviceParams(max_cuts=0)).trees)


def test_a_synthetic_model_refuses_a_real_scan(chain):
    from orchados_pipeline.lidar.advice.model import Model

    dest, *_ = chain
    skel = dataset.read_skeleton(skeleton_path(dest))
    skel.cloud.registration_method = "point_lio"
    with pytest.raises(ValueError, match="real scan"):
        advise(skel, Model.load(dest / "model"))


def test_a_changed_model_file_is_noticed(chain, tmp_path):
    import shutil

    from orchados_pipeline.lidar.advice.model import CUT_FILE, Model

    dest, *_ = chain
    copy = shutil.copytree(dest / "model", tmp_path / "model")
    (copy / CUT_FILE).write_text((copy / CUT_FILE).read_text() + " ")
    with pytest.raises(ValueError, match="not the ones"):
        Model.load(copy)


def test_web_bundle(chain):
    dest, _, report, _ = chain
    body = json.loads((dest / "advice-web.json").read_text())
    assert body["schema"] == "orchados.pruning_advice_web/1" and body["synthetic"] is True
    assert {t["tree_id"] for t in body["trees"]} == {
        t.tree_id for t in report.trees if t.status == "ok"
    }
    for t in body["trees"]:
        n = len(t["suggestions"])
        # The trunk starts at its own foot; every suggestion has wood to draw.
        assert t["segments"][0][:3] == [0, 0, 0]
        assert {s[7] for s in t["segments"]} - {-1} == set(range(n))


def _keys(value):
    if isinstance(value, dict):
        for k, v in value.items():
            yield k
            yield from _keys(v)
    elif isinstance(value, list):
        for v in value:
            yield from _keys(v)


def test_link_bundle_carries_only_what_the_worker_sees(chain):
    from orchados_pipeline.lidar.advice.web import LINK_SCHEMA, link_bundle

    dest, _, report, _ = chain
    skel = dataset.read_skeleton(skeleton_path(dest))
    body = link_bundle(skel, report)
    assert body["schema"] == LINK_SCHEMA == "orchados.pruning_advice_link/1"
    assert set(body) == {
        "schema",
        "synthetic",
        "parcel_id",
        "session_id",
        "method",
        "origin",
        "trees",
    }
    assert body["synthetic"] is True and body["session_id"] == report.session_id
    assert body["method"]["model_sha256"] == report.model.model_hash
    assert body["origin"] == {"lat": skel.cloud.origin_lat, "lon": skel.cloud.origin_lon}
    keys = set(_keys(body))
    assert not keys & {"probability", "reasons", "diameter_mm", "length_m", "volume_share"}
    ok = [t for t in report.trees if t.status == "ok"]
    assert len(body["trees"]) == len(ok)
    trial = {t["tree_id"]: t for t in json.loads((dest / "advice-web.json").read_text())["trees"]}
    for t in body["trees"]:
        w = trial[t["tree_id"]]
        assert t["code"] == w["code"]
        assert t["segments"] == w["segments"]
        assert t["foot_en"] == w["en"]
        assert [c["cut_mm"] for c in t["cuts"]] == [x["cut_mm"] for x in w["suggestions"]]
        assert [c["id"] for c in t["cuts"]] == [x["id"] for x in w["suggestions"]]


def test_link_bundle_bytes_are_repeatable(chain, tmp_path):
    import hashlib

    from orchados_pipeline.lidar.advice.web import link_bundle, write_link_bundle

    dest, _, report, _ = chain
    skel = dataset.read_skeleton(skeleton_path(dest))
    a = write_link_bundle(link_bundle(skel, report), tmp_path / "a.json")
    b = write_link_bundle(link_bundle(skel, report), tmp_path / "b.json")
    assert a == b == hashlib.sha256((tmp_path / "a.json").read_bytes()).hexdigest()


def test_link_bundle_refuses_real_advice(chain):
    from orchados_pipeline.lidar.advice.web import link_bundle

    dest, _, report, _ = chain
    skel = dataset.read_skeleton(skeleton_path(dest))
    with pytest.raises(ValueError, match="synthetic"):
        link_bundle(skel, report.model_copy(update={"synthetic": False}))
    with pytest.raises(ValueError, match="different scans"):
        link_bundle(skel, report.model_copy(update={"session_id": "other"}))
    real_cloud = skel.cloud.model_copy(update={"registration_method": "point_lio+gtsam_ppk"})
    with pytest.raises(ValueError, match="synthetic scans only"):
        link_bundle(skel.model_copy(update={"cloud": real_cloud}), report)


def test_cli_web_link(chain, tmp_path):
    from orchados_pipeline.lidar.advice.web import LINK_SCHEMA

    dest, *_ = chain
    folder = skeleton_path(dest).parent
    out = tmp_path / "link.json"
    cmd = ["lidar", "advice", "web", str(folder / "skeleton.json")]
    cmd += [str(folder / "pruning-advice.json"), "--link", "--out", str(out)]
    assert cli.main(cmd) == 0
    assert json.loads(out.read_text(encoding="utf-8"))["schema"] == LINK_SCHEMA


def test_feedback_becomes_training_rows(chain, tmp_path, capsys):
    dest, model, report, _ = chain
    items = [
        {
            "tree_id": t.tree_id,
            "suggestion_id": x.id,
            "node": x.node,
            "decision": "cut" if i % 2 == 0 else "kept",
        }
        for i, (t, x) in enumerate((t, x) for t in report.trees for x in t.suggestions)
    ]
    body = {
        "schema": "orchados.pruning_feedback/1",
        "session_id": report.session_id,
        "model_hash": model.meta["model_hash"],
        "synthetic": True,
        "items": items,
    }
    fb = tmp_path / "feedback.json"
    fb.write_text(json.dumps(body))
    folder = skeleton_path(dest).parent
    args = [str(fb), str(folder / "skeleton.json"), str(folder / "pruning-advice.json")]
    out = tmp_path / "fb.csv"
    cmd = ["lidar", "advice", "feedback", *args, "--orchard", "o2", "--out", str(out)]
    assert cli.main(cmd) == 0
    rows = dataset.read_rows(out)
    assert len(rows) == len(items) and all(r.source == "feedback" for r in rows)
    assert all(r.weight < 1 for r in rows)

    # Trained together with the scans: the loop closes.
    again = tmp_path / "model"
    cmd = ["lidar", "advice", "train", str(dest / "dataset.csv"), str(out), "--out", str(again)]
    assert cli.main(cmd) == 0
    meta = json.loads((again / "model.json").read_text())
    assert meta["feedback_rows"] == len(items) and meta["synthetic"]

    body["model_hash"] = "other"
    fb.write_text(json.dumps(body))
    assert cli.main(["lidar", "advice", "feedback", *args, "--orchard", "o2", "--out", "x"]) != 0
    assert "another model" in capsys.readouterr().err


def test_stages_one_by_one_give_the_same_dataset(chain, tmp_path):
    dest, *_ = chain
    for i, master in enumerate(("opener", "lifter")):
        o = dest / f"o{i}"
        cmd = ["lidar", "advice", "dataset"]
        cmd += [str(o / "before.processed/lidar/skeleton.json")]
        cmd += [str(o / "after.processed/lidar/pruning.json")]
        cmd += ["--orchard", f"o{i}", "--pruner", master, "--out", str(tmp_path / f"{i}.csv")]
        assert cli.main(cmd) == 0
    whole = dataset.read_rows(dest / "dataset.csv")
    parts = [r for i in (0, 1) for r in dataset.read_rows(tmp_path / f"{i}.csv")]
    assert [(r.tree_id, r.node, r.label) for r in parts] == [
        (r.tree_id, r.node, r.label) for r in whole
    ]


# --- link bundle upload (advice/upload.py) ----------------------------------------------

ADV_SESSION = "11111111-1111-4111-8111-111111111111"
ADV_PARCEL = "22222222-2222-4222-8222-222222222222"
DEMO_ORG = "de000000-0000-4000-8000-000000000001"


def link_body(session=ADV_SESSION, parcel=ADV_PARCEL) -> dict:
    from orchados_pipeline.lidar.advice.web import LINK_SCHEMA

    return {
        "schema": LINK_SCHEMA,
        "synthetic": True,
        "parcel_id": parcel,
        "session_id": session,
        "method": {"method": "m", "method_version": "0.1.0", "model_sha256": "ab" * 32},
        "origin": {"lat": 37.0662, "lon": 37.3833},
        "trees": [
            {"tree_id": "t1", "code": "S1-1", "foot_en": [1.0, 2.0], "segments": [], "cuts": []}
        ],
    }


class FakeAdviceCatalog:
    def __init__(self, session=ADV_SESSION, parcel=ADV_PARCEL, org=DEMO_ORG):
        from orchados_pipeline.upload import SessionRow

        self.row = SessionRow(id=session, org_id=org, parcel_id=parcel, status="processed")
        self.rows: list[dict] = []

    def session(self, session_id):
        assert session_id == self.row.id
        return self.row

    def pruning_advices(self, session_id):
        return {r["content_hash"] for r in self.rows if r["session_id"] == session_id}

    def insert_asset(self, row):
        self.rows.append(row)
        return str(len(self.rows))


def write_body(tmp_path, body) -> tuple[object, str]:
    from orchados_pipeline.lidar.advice.web import write_link_bundle

    path = tmp_path / "link.json"
    return path, write_link_bundle(body, path)


def test_advice_upload_object_then_row(tmp_path):
    from orchados_pipeline.lidar.advice.upload import upload_advice
    from orchados_pipeline.media import LocalMediaStore

    path, sha = write_body(tmp_path, link_body())
    cat, store = FakeAdviceCatalog(), LocalMediaStore(tmp_path / "bucket")
    assert upload_advice(path, ADV_SESSION, cat, store, log=lambda _m: None) is True
    key = f"org/{DEMO_ORG}/parcel/{ADV_PARCEL}/{sha}"
    assert (tmp_path / "bucket" / key).read_bytes() == path.read_bytes()
    (row,) = cat.rows
    assert row["uri"] == f"storage://media/{key}" and row["content_hash"] == sha
    assert row["byte_size"] == path.stat().st_size and row["session_id"] == ADV_SESSION


def test_advice_upload_is_idempotent(tmp_path):
    from orchados_pipeline.lidar.advice.upload import upload_advice
    from orchados_pipeline.media import LocalMediaStore

    path, _ = write_body(tmp_path, link_body())
    cat, store = FakeAdviceCatalog(), LocalMediaStore(tmp_path / "bucket")
    assert upload_advice(path, ADV_SESSION, cat, store, log=lambda _m: None) is True
    assert upload_advice(path, ADV_SESSION, cat, store, log=lambda _m: None) is False
    assert len(cat.rows) == 1


def test_advice_upload_refuses_other_session(tmp_path):
    from orchados_pipeline.lidar.advice.upload import upload_advice
    from orchados_pipeline.lidar.upload import LidarUploadError
    from orchados_pipeline.media import LocalMediaStore

    path, _ = write_body(tmp_path, link_body())
    cat, store = FakeAdviceCatalog(session=ADV_PARCEL), LocalMediaStore(tmp_path / "bucket")
    with pytest.raises(LidarUploadError, match="is for session"):
        upload_advice(path, ADV_PARCEL, cat, store, log=lambda _m: None)
    assert cat.rows == [] and not (tmp_path / "bucket").exists()


def test_advice_upload_refuses_other_parcel(tmp_path):
    from orchados_pipeline.lidar.advice.upload import upload_advice
    from orchados_pipeline.lidar.upload import LidarUploadError
    from orchados_pipeline.media import LocalMediaStore

    path, _ = write_body(tmp_path, link_body(parcel=ADV_SESSION))
    cat, store = FakeAdviceCatalog(), LocalMediaStore(tmp_path / "bucket")
    with pytest.raises(LidarUploadError, match="parcel"):
        upload_advice(path, ADV_SESSION, cat, store, log=lambda _m: None)
    assert cat.rows == [] and not (tmp_path / "bucket").exists()


def test_advice_upload_refuses_a_real_org(tmp_path):
    from orchados_pipeline.lidar.advice.upload import upload_advice
    from orchados_pipeline.lidar.upload import LidarUploadError
    from orchados_pipeline.media import LocalMediaStore

    path, _ = write_body(tmp_path, link_body())
    cat, store = FakeAdviceCatalog(org="o"), LocalMediaStore(tmp_path / "bucket")
    with pytest.raises(LidarUploadError, match="demo only"):
        upload_advice(path, ADV_SESSION, cat, store, log=lambda _m: None)
    assert cat.rows == [] and not (tmp_path / "bucket").exists()


def test_advice_upload_refuses_wrong_schema_or_real(tmp_path):
    from orchados_pipeline.lidar.advice.upload import upload_advice
    from orchados_pipeline.lidar.upload import LidarUploadError
    from orchados_pipeline.media import LocalMediaStore

    store = LocalMediaStore(tmp_path / "bucket")
    for change, match in (
        ({"schema": "orchados.pruning_advice_web/1"}, "schema"),
        ({"synthetic": False}, "synthetic"),
        ({"trees": None}, "missing"),
        ({"origin": {"lat": 1}}, "missing"),
        ({"method": {}}, "missing"),
    ):
        path, _ = write_body(tmp_path, link_body() | change)
        with pytest.raises(LidarUploadError, match=match):
            upload_advice(path, ADV_SESSION, FakeAdviceCatalog(), store, log=lambda _m: None)


def test_advice_asset_row_fields():
    from orchados_pipeline.lidar.advice import METHOD_VERSION
    from orchados_pipeline.lidar.advice.upload import advice_asset_row

    row = advice_asset_row(
        link_body(), "cd" * 32, 123, "o", ADV_PARCEL, ADV_SESSION, origin_sigma_m=0.02
    )
    assert row["kind"] == "pruning_advice" and row["tree_id"] is None
    assert row["mime_type"] == "application/json"
    assert row["uri"] == f"storage://media/org/o/parcel/{ADV_PARCEL}/{'cd' * 32}"
    assert row["pose"] == {
        "schema": "orchados.pruning_advice_link/1",
        "tree_count": 1,
        "crs": "local_enu",
    }
    assert row["position"] == "SRID=4326;POINT(37.3833 37.0662)"
    assert row["position_uncertainty_m"] == 0.02
    # asset_check: no position without its uncertainty, which the bundle does not carry.
    bare = advice_asset_row(link_body(), "cd" * 32, 123, "o", ADV_PARCEL, ADV_SESSION)
    assert bare["position"] is None and bare["position_uncertainty_m"] is None
    assert row["pipeline"] == "lidar_pruning_advice"
    assert row["pipeline_version"] == METHOD_VERSION
    assert row["params_hash"] == "ab" * 32
    assert row["content_hash"] == "cd" * 32 and row["byte_size"] == 123
    assert "time" not in json.dumps(row)


@pytest.mark.supabase
def test_advice_upload_against_local_supabase_refuses_a_real_org(
    supabase_env, test_sessions, tmp_path, capsys
):
    # The seed org is a real org: until real gardens are validated
    # (docs/budama-onerisi.md §7) nothing is uploaded or recorded. The demo
    # org's advice is loaded by `demo load` (tests/test_demo_advice.py).
    import uuid

    from supabase_util import ORG, PARCEL, client, creds

    from orchados_pipeline.lidar.advice.upload import run as upload_run

    ops = client(supabase_env, "ops")
    session_id = str(uuid.uuid4())
    test_sessions.append(session_id)
    ops.insert(
        "session",
        [
            {
                "id": session_id,
                "org_id": ORG,
                "parcel_id": PARCEL,
                "kind": "periodic_scan",
                "status": "captured",
                "started_at": "2026-11-20T08:00:00Z",
            }
        ],
    )
    path, _ = write_body(tmp_path, link_body(session=session_id, parcel=PARCEL))
    assert upload_run(path, session_id, env=creds(supabase_env)) == 1
    assert "demo only" in capsys.readouterr().err
    rows = ops.select(
        "asset",
        {"session_id": f"eq.{session_id}", "kind": "eq.pruning_advice", "select": "id"},
    )
    assert rows == []
    ops.close()
