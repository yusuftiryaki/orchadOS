"""Parcel A's pruning advice (dataset version 10, İP22): the committed link bundle of the
scan before the pruning, checked against the winter skeleton and loaded as an asset."""

from __future__ import annotations

import hashlib
import json

import pytest

from orchados_pipeline.demo import advice as demo_advice
from orchados_pipeline.demo import build as demo_build
from orchados_pipeline.demo import dataset, ids, sqlgen, winter
from orchados_pipeline.lidar.advice.web import LINK_SCHEMA


@pytest.fixture(scope="module")
def skeleton():
    ds = dataset.load()
    return winter.skeleton_report(ds.visit(winter.WINTER_BEFORE), demo_build.ANTENNA_HEIGHT_M)


@pytest.fixture(scope="module")
def body():
    return json.loads(demo_advice.ADVICE_FILE.read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def generated():
    root, manifest = demo_build.build("test", log=lambda _m: None)  # reuses the cache
    ds = dataset.load()
    return ds, manifest, sqlgen.generate(ds, root, manifest, sqlgen.FALLBACK_METRICS)


def test_committed_advice_matches_the_winter_skeleton(skeleton, body):
    assert body["schema"] == LINK_SCHEMA and body["synthetic"] is True
    assert demo_advice.problems(skeleton, body) == []


def test_problems_are_found(skeleton, body):
    other = {**body, "session_id": dataset.load().visit(winter.WINTER_AFTER).id}
    assert any("session" in p for p in demo_advice.problems(skeleton, other))
    stranger = {**body, "trees": [*body["trees"], {**body["trees"][0], "tree_id": "nope"}]}
    assert any("nope" in p for p in demo_advice.problems(skeleton, stranger))
    first = body["trees"][0]
    short = {**body, "trees": [{**first, "segments": first["segments"][:-1]}, *body["trees"][1:]]}
    assert any(first["tree_id"] in p for p in demo_advice.problems(skeleton, short))


def test_committed_advice_has_cuts(body):
    assert sum(1 for t in body["trees"] if t["cuts"]) >= 5


def test_sql_records_the_advice_asset(generated):
    ds, manifest, script = generated
    data = demo_advice.ADVICE_FILE.read_bytes()
    sha = hashlib.sha256(data).hexdigest()
    rows = [
        dict(zip(st.columns, r, strict=True))
        for st in script.steps["chain"]
        if st.table == "public.asset"
        for r in st.rows
    ]
    advice = [r for r in rows if r["kind"] == "pruning_advice"]
    assert len(advice) == 1
    (a,) = advice
    v = ds.visit(winter.WINTER_BEFORE)
    assert a["session_id"] == v.id and a["parcel_id"] == ids.PARCEL_A
    assert a["content_hash"] == sha and a["byte_size"] == len(data)
    keys = {f["sha256"]: f["key"] for f in manifest["files"]}
    assert keys[sha] == "A-advice"
    assert a["id"] == ids.did("asset", "A-advice", dataset.ADVICE_VERSION)
    assert a["mime_type"] == "application/json"
    assert a["uri"] == f"storage://media/org/{ids.ORG_ID}/parcel/{ids.PARCEL_A}/{sha}"
    assert a["position"].startswith("SRID=4326;POINT(") and a["position_uncertainty_m"] > 0
    (f,) = [f for f in manifest["files"] if f["kind"] == "pruning_advice"]
    assert (f["sha256"], f["session"]) == (sha, v.id)


def test_the_advice_came_with_version_10():
    assert dataset.ADVICE_VERSION == 10 <= dataset.DATASET_VERSION
