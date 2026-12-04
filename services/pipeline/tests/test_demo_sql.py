"""SQL emission of the demo dataset: conflict targets, order, personas, row builders."""

from __future__ import annotations

import json
import math
import re

import pytest

from orchados_pipeline.demo import build as demo_build
from orchados_pipeline.demo import dataset, ids, sqlgen
from orchados_pipeline.demo import lidar as demo_lidar
from orchados_pipeline.demo.loader import insert_counts
from orchados_pipeline.lidar import crown, pruning, skeleton


@pytest.fixture(scope="module")
def generated():
    root, manifest = demo_build.build("test", log=lambda _m: None)  # reuses the cache
    ds = dataset.load()
    script = sqlgen.generate(ds, root, manifest, sqlgen.FALLBACK_METRICS)
    return ds, manifest, script, script.sql()


def _inserts(sql: str) -> list[str]:
    return re.findall(r"^insert into [^\n]+", sql, flags=re.M)


def test_every_insert_names_its_conflict_target(generated):
    _ds, _m, script, sql = generated
    statements = re.findall(r"^insert into .*?;$", sql, flags=re.M | re.S)
    assert statements and len(statements) == len(
        _inserts(sql)
    )  # the registry insert is inside DO, indented
    for st in statements:
        assert re.search(r"\non conflict \([a-z_, ]+\) do nothing;$", st), st[:120]
    assert "on conflict (org_id) do nothing" in sql
    assert " do update" not in sql


def test_steps_in_order(generated):
    _ds, _m, _script, sql = generated
    marks = re.findall(r"^-- step: (\w+)", sql, flags=re.M)
    assert marks == list(sqlgen.STEPS)
    pos = {s: sql.index(f"-- step: {s}") for s in sqlgen.STEPS}

    def step_of(table: str) -> str:
        i = sql.index(f"insert into {table} ")
        return max((p, s) for s, p in pos.items() if p < i)[1]

    assert step_of("auth.users") == "personas" and step_of("public.org") == "personas"
    assert step_of("public.calibration") == "acquisition"
    assert step_of("public.parcel") == "parcels" and step_of("public.session") == "sessions"
    assert step_of("public.tree") == "layout" and step_of("public.boundary") == "layout"
    assert step_of("public.asset") == "chain" and step_of("public.trunk_label") == "chain"
    assert step_of("public.finding") == "results" and step_of("public.measurement") == "results"
    assert (
        step_of("public.parcel_access") == "access" and step_of("private.owner_profile") == "access"
    )
    assert step_of("public.question") == "questions"
    # Findings before any parcel_access: finding_notify_critical finds no recipient.
    assert sql.index("insert into public.finding ") < sql.index("insert into public.parcel_access ")
    assert sql.index("private.demo_org") > sql.index("insert into public.question_reply ")


def test_no_delete_or_update_of_domain_rows(generated):
    _ds, _m, _script, sql = generated
    # The only updates: version 3's upgrade of the version 2 rows it changed.
    upgrade = sqlgen.robot_upgrade()
    assert sql.count(upgrade) == 1
    rest = sql.replace(upgrade, "")
    # Version 13: the spraying request's current prescription, set once while empty
    # (the two rows point at each other).
    rx = re.findall(
        r"^update public\.service_request set prescription_id = '[^']+'\n"
        r"where id = '[^']+' and prescription_id is null;$",
        rest,
        flags=re.M,
    )
    assert len(rx) == 1
    rest = rest.replace(rx[0], "")
    assert not re.search(r"^\s*(delete|update|truncate)\b", rest, flags=re.M | re.I)
    assert "status = 'published'" not in sql  # sessions are inserted published, never updated


def test_robot_upgrade_names_each_row_and_is_idempotent():
    """Each update names one row by id and changes it only while it still differs."""
    upgrade = sqlgen.robot_upgrade()
    updates = re.findall(r"^update .*?;$", upgrade, flags=re.M | re.S)
    (job,) = dataset.SERVICE_JOBS
    assert [re.match(r"update (\S+)", u).group(1) for u in updates] == [
        "public.service_type",
        "public.session",
        "public.operation",
        "public.service_request",
    ]
    for u, row in zip(
        updates,
        (sqlgen.SERVICE_TYPE_ID, job.id, job.operation_id, job.request_id),
        strict=True,
    ):
        assert f"where id = '{row}' and " in u and "is distinct from" in u
    # Version 2 wrote the v1 terms: the upgraded request names the robot addendum, as
    # a fresh load of version 3 does (verify checks it).
    terms = f"terms_version = '{dataset.SERVICE_TERMS_VERSION}'"
    assert terms in updates[3] and "terms_version is distinct from" in updates[3]
    assert not re.search(r"\b(delete|truncate|status)\b", upgrade, flags=re.I)


def test_personas_have_empty_tokens_and_a_finite_ban(generated):
    _ds, _m, script, _sql = generated
    users = next(st for st in script.steps["personas"] if st.table == "auth.users")
    assert len(users.rows) == len(ids.PERSONAS)
    for row in users.rows:
        r = dict(zip(users.columns, row, strict=True))
        for c in sqlgen.TOKEN_COLUMNS:
            assert r[c] == "", c
        assert r["encrypted_password"] == "" and r["phone"] is None and r["email_confirmed_at"]
        assert (
            r["raw_app_meta_data"]["demo_persona"] is True and "demo" not in r["raw_app_meta_data"]
        )
        assert "2999-01-01" in r["banned_until"] and "infinity" not in r["banned_until"]
        assert r["email"].endswith("@demo.orchados.invalid")


def _rows(script, step: str, table: str) -> list[dict]:
    return [
        dict(zip(st.columns, r, strict=True))
        for st in script.steps[step]
        if st.table == table
        for r in st.rows
    ]


def test_no_viewer_invitation_and_billing_only_switches_services_on(generated):
    _ds, _m, script, sql = generated
    assert "viewer_invitation" not in sql
    assert "message_outbox" not in sql and "public.notification" not in sql
    (setting,) = _rows(script, "services", "public.org_billing_setting")
    assert setting["org_id"] == ids.ORG_ID and setting["services_enabled"] is True
    assert setting["accepts_signups"] is False and setting["allow_fake_payments"] is False
    assert sql.count("insert into public.org_billing_setting ") == 1


def test_service_layer_rows(generated):
    """docs/MVP.md Module 6: catalogue row, a done job of parcel B, robot notes."""
    _ds, manifest, script, sql = generated
    (st,) = [
        r for r in _rows(script, "services", "public.service_type") if r["code"] == "weed_mowing"
    ]
    assert st["org_id"] == ids.ORG_ID and st["code"] == "weed_mowing"
    # Version 3: the service names the robot, never another method.
    assert "otonom robotumuz MARABA-I" in st["description"] and "tırpan" not in sql
    (link,) = _rows(script, "services", "public.service_type_robot_model")
    assert (link["org_id"], link["service_type_id"], link["robot_model_id"]) == (
        ids.ORG_ID,
        st["id"],
        dataset.ROBOT_MODEL_ID,
    )
    assert "on conflict (service_type_id, robot_model_id) do nothing" in sql
    assert st["id"] == ids.did("service_type", "weed_mowing", version=2)
    # Unpriced: no price column, no price list (prices live in price_list_service_item).
    assert not {
        "price_per_donum_kurus",
        "minimum_fee_kurus",
        "vat_rate_bp",
        "price_is_draft",
    } & set(st)
    assert "insert into public.price_list" not in sql
    # The season per fruit species, for every species in the lookup.
    services = sql[sql.index("-- step: services") : sql.index("-- step: access")]
    season = services[services.index("insert into public.service_type_season") :]
    assert "from public.fruit_species f" in season and f"'{st['id']}'" in season
    assert "f.code, 3, 1, 6, 30," in season
    assert (st["season_start_month"], st["season_start_day"]) == (3, 1)
    assert (st["season_end_month"], st["season_end_day"]) == (6, 30)
    assert st["recommend_from_weed_height"] == "medium" and st["observation_max_age_days"] == 60

    (job,) = dataset.SERVICE_JOBS
    (req,) = [
        r for r in _rows(script, "services", "public.service_request") if r["id"] == job.request_id
    ]
    assert req["parcel_id"] == ids.PARCEL_B and req["status"] == "done"
    assert re.fullmatch(r"H-2026-\d{6}", req["number"])
    assert req["terms_version"] == "bakim-v2-taslak" and req["pricing_rule"] == "service-v1"
    assert req["id"] == ids.B_MOWING_2026_REQUEST
    assert req["robot_model_id"] == dataset.ROBOT_MODEL_ID
    # Unpriced at the request: the eight price and estimate columns all null.
    for c in (
        "price_list_id",
        "price_list_version",
        "price_per_donum_kurus",
        "minimum_fee_kurus",
        "vat_rate_bp",
        "estimate_subtotal_kurus",
        "estimate_vat_kurus",
        "estimate_total_kurus",
    ):
        assert req[c] is None, c
    assert req["quote_total_kurus"] == job.quote_total_kurus == 300000
    assert req["payment_amount_kurus"] == req["quote_total_kurus"]
    assert req["payment_received_on"] >= req["completed_on"] == req["scheduled_date"]
    assert "public.boundary" in req["area_m2"] and req["area_source"] == "boundary"
    assert req["session_id"] == job.id and req["operation_id"] == job.operation_id
    assert job.scheduled_date < job.completed_on or job.scheduled_date == job.completed_on
    assert job.completed_on < dataset.TODAY.date().isoformat()

    events = [
        e
        for e in _rows(script, "services", "public.service_request_event")
        if e["request_id"] == job.request_id
    ]
    assert [(e["from_status"], e["to_status"]) for e in events] == [
        (None, "requested"),
        ("requested", "scheduled"),
        ("scheduled", "done"),
    ]
    assert [e["created_at"] for e in events] == sorted(e["created_at"] for e in events)

    (op,) = [
        o for o in _rows(script, "services", "public.operation") if o["id"] == job.operation_id
    ]
    # Version 3: the robot did the job (internal truth, as
    # ops_complete_service_request records it by default for mowing).
    assert (op["kind"], op["performer"], op["session_id"]) == ("mowing", "robot", job.id)
    assert op["details"] == {
        "service_request_id": job.request_id,
        "service_request_number": req["number"],
        "service_code": "weed_mowing",
        "by": "orchados",
        "robot_model": "maraba_i",
    }

    sessions = _rows(script, "sessions", "public.session")
    (mow,) = [s for s in sessions if s["kind"] == "mowing"]
    assert mow["id"] == job.id and mow["status"] == "captured" and mow["performer"] == "robot"
    assert mow["published_at"] is None and mow["published_by"] is None

    assets = {a["id"]: a for a in _rows(script, "services", "public.asset")}
    links = [
        lk
        for lk in _rows(script, "services", "public.service_request_photo")
        if lk["request_id"] == job.request_id
    ]
    assert {lk["phase"] for lk in links} == {"before", "after"}
    files = {f["sha256"]: f for f in manifest["files"]}
    for lk in links:
        a = assets[lk["asset_id"]]
        assert a["kind"] == "photo" and a["session_id"] == job.id and a["tree_id"] is None
        assert (
            a["uri"]
            == f"storage://media/org/{ids.ORG_ID}/parcel/{ids.PARCEL_B}/" + a["content_hash"]
        )
        assert files[a["content_hash"]]["kind"] == "service_photo"
        assert (a["pipeline"], a["pipeline_version"]) == ("service-proof", "v1")
    assert {p["sha256"] for p in manifest["service_photos"]} == {
        a["content_hash"] for a in assets.values()
    }

    notes = _rows(script, "services", "public.parcel_robot_note")
    assert {(n["parcel_id"], n["slope"], n["stoniness"], n["lowest_branch_cm"]) for n in notes} == {
        (ids.PARCEL_A, "flat", "low", 60),
        (ids.PARCEL_B, "gentle", "medium", 45),
    }
    # Children after their parents within the step.
    order = [
        "public.org_billing_setting",
        "public.service_type",
        "public.service_type_robot_model",
        "public.asset",
        "public.operation",
        "public.service_request ",
        "public.service_request_event",
        "public.service_request_photo",
    ]
    pos = [services.index(f"insert into {t}") for t in order]
    assert pos == sorted(pos)


def test_weed_question_is_a_parcel_staff_answer(generated):
    _ds, _m, script, _sql = generated
    weed = sqlgen.FALLBACK_METRICS["weed_height"].id
    rows = [
        r
        for r in _rows(script, "results", "public.measurement")
        if r["metric_definition_id"] == weed
    ]
    by_session = {r["session_id"]: r for r in rows}
    assert set(by_session) == {ids.A_SCAN_2026, ids.B_SCAN_2026}
    a = by_session[ids.A_SCAN_2026]
    assert a["value_category"] == "tall" and a["tree_id"] is None
    assert (a["method"], a["method_version"], a["source"]) == (
        "field_question",
        "summer-v0.3",
        "staff",
    )
    assert by_session[ids.B_SCAN_2026]["value_category"] == "short"


def test_weed_question_needs_the_metric(generated):
    ds, manifest, _script, _sql = generated
    metrics = {k: v for k, v in sqlgen.FALLBACK_METRICS.items() if k != "weed_height"}
    root = demo_build.build_dir(demo_build.DEFAULT_ROOT, "test")
    with pytest.raises(ValueError, match="weed_height"):
        sqlgen.generate(ds, root, manifest, metrics)


def test_crop_poses_follow_the_interface(generated):
    """docs/arayuzler.md, "Asset pose alanı"; rows built by upload.py."""
    _ds, _m, script, _sql = generated
    assets = [st for st in script.steps["chain"] if st.table == "public.asset"]
    rows = [dict(zip(st.columns, r, strict=True)) for st in assets for r in st.rows]
    crops = [r for r in rows if r["kind"] == "tree_crop"]
    panos = [r for r in rows if r["kind"] == "panorama"]
    assert crops and panos
    pano_ids = {r["id"] for r in panos}
    for r in crops:
        p = r["pose"]
        assert set(p) == {
            "direction",
            "slot_code",
            "panorama_asset_id",
            "distance_m",
            "azimuth_deg",
            "yaw_in_panorama_deg",
            "pitch_deg",
            "fov_deg",
            "score",
        }
        assert p["direction"] in "NESW" and p["panorama_asset_id"] in pano_ids
        assert all(
            isinstance(p[k], float)
            for k in ("distance_m", "azimuth_deg", "pitch_deg", "fov_deg", "score")
        )
        assert r["tree_id"] and r["uri"].startswith(f"storage://media/org/{ids.ORG_ID}/parcel/")
        assert (
            r["pipeline"] == "orchados-demo"
            and r["pipeline_version"] == "1"
            and r["mime_type"] == "image/jpeg"
        )
    for r in panos:
        p = r["pose"]
        assert p["variant"] in ("full", "preview") and isinstance(p["gps_time_ns"], str)
        assert isinstance(p["width_px"], int) and p["quality"] == "fix"
        assert r["mime_type"] == "image/webp"
    by_session = {}
    for r in panos:
        by_session.setdefault(r["session_id"], []).append(r["pose"]["variant"])
    assert set(by_session[ids.A_SCAN_2026]) == {"full", "preview"}
    assert set(by_session[ids.A_SCAN_2025]) == {"preview"}


def test_captures_and_closeups(generated):
    ds, manifest, script, _sql = generated
    caps = [
        dict(zip(st.columns, r, strict=True))
        for st in script.steps["chain"]
        if st.table == "public.capture"
        for r in st.rows
    ]
    raw = [c for c in caps if c["kind"] in ("video_360", "gnss_raw")]
    assert raw and all(
        re.match(r"^station://orchados-demo/synthetic/[0-9a-f-]{36}/", c["uri"]) for c in raw
    )
    photos = [c for c in caps if c["kind"] == "photo"]
    featured = ds.tree("A", "S3-6").id
    assert sum(c["tree_id"] == featured for c in photos) >= 2
    assert {c["content_hash"] for c in photos} == {c["sha256"] for c in manifest["closeups"]}


def test_measurements_are_in_season_and_versioned(generated):
    ds, _m, script, _sql = generated
    season = {v.id: v.season for v in ds.visits}
    winter_methods = {
        "lidar_qsm": skeleton.METHOD_VERSION,
        "lidar_pruning": pruning.METHOD_VERSION,
    }
    rows = [
        dict(zip(st.columns, r, strict=True))
        for st in script.steps["results"]
        if st.table == "public.measurement"
        for r in st.rows
    ]
    by_id = {m.id: m for m in sqlgen.FALLBACK_METRICS.values()}
    for r in rows:
        m = by_id[r["metric_definition_id"]]
        assert season[r["session_id"]] in m.valid_seasons, (m.code, r["session_id"])
        if r["method"] in winter_methods:
            assert r["source"] == "algorithm" and season[r["session_id"]] == "winter"
            assert r["method_version"] == winter_methods[r["method"]]
            continue
        if m.code == "weed_height":
            assert r["method_version"] == dataset.FIELD_PROTOCOL["summer"]
            continue
        if m.code in demo_lidar.CODES:
            assert (r["source"], r["method"], r["method_version"]) == (
                "algorithm",
                "lidar_crown",
                crown.METHOD_VERSION,
            )
            continue
        assert r["method_version"] in (dataset.METHODOLOGY, dataset.PRODUCER_VERSION)
        if r["source"] == "algorithm":
            assert r["method"] == "orchados-demo" and m.code == "tree_visible"


def _lidar_rows(script) -> list[dict]:
    codes = {sqlgen.FALLBACK_METRICS[c].id: c for c in demo_lidar.CODES}
    return [
        {**r, "code": codes[r["metric_definition_id"]]}
        for r in _rows(script, "results", "public.measurement")
        if r["metric_definition_id"] in codes
    ]


def test_lidar_crown_measurements(generated):
    """Version 4: the crown stage's four values for every tree present in each scan."""
    ds, _m, script, _sql = generated
    rows = _lidar_rows(script)
    params_hash = crown.CrownParams().params_hash()
    for r in rows:
        assert r["id"] == ids.did(
            "measurement",
            f"{next(v.key for v in ds.scans() if v.id == r['session_id'])}:"
            f"{next(t.code for p in 'AB' for t in ds.trees[p] if t.id == r['tree_id'])}:"
            f"{r['code']}",
            version=dataset.LIDAR_VERSION,
        )
        assert r["params_hash"] == params_hash and r["recorded_by"] == ids.OPS
        assert r["unit"] == ("m3" if r["code"] == "crown_volume" else "m")
        assert r["uncertainty"] > 0 and 0 < r["confidence"] <= 1
        assert r["value_numeric"] > 0
        assert "value_scale" not in r and "value_category" not in r
    for v in ds.summer_scans():
        mine = [r for r in rows if r["session_id"] == v.id]
        assert all(r["measured_at"] == v.start for r in mine)
        present = {t.id for t in demo_lidar.present_trees(ds, v)}
        by_code = {c: {r["tree_id"] for r in mine if r["code"] == c} for c in demo_lidar.CODES}
        # Every present tree has its height; a bare dead tree (A 2026, S4-3) seen
        # from one aisle is one-sided for the crown stage and gets nothing else.
        # The 2026 scan of A walks the full grid (version 8): it sees the dead tree's
        # bare limbs on every side, and whether the stage finds a crown in them is
        # its own call.
        assert by_code["tree_height"] == present
        dead = {ds.tree(v.parcel.key, c).id for c, k in ds.classes(v).items() if k == "dead"}
        for c in ("crown_diameter", "crown_volume", "crown_base_height"):
            if v.cross:
                assert present - dead <= by_code[c] <= present, (v.key, c)
            else:
                assert by_code[c] == present - dead, (v.key, c)
    # The absent tree has no measurement.
    cut = ds.tree("A", "S6-2").id
    assert not [r for r in rows if r["tree_id"] == cut and r["session_id"] == ids.A_SCAN_2026]
    # Not part of any assessment (algorithm rows, the expert does not sign them).
    linked = {
        r["measurement_id"] for r in _rows(script, "results", "public.assessment_measurement")
    }
    assert not linked & {r["id"] for r in rows}


def test_lidar_values_fit_the_drawn_trees(generated):
    """Plausible per size class, the crown base under the top, a tree's values a
    year apart within a few centimetres when the tree looked the same."""
    ds, _m, script, _sql = generated
    vals: dict[tuple[str, str], dict[str, float]] = {}
    for r in _lidar_rows(script):
        vals.setdefault((r["session_id"], r["tree_id"]), {})[r["code"]] = r["value_numeric"]
    a = ds.parcel("A")
    for (_sid, tid), v in vals.items():
        t = next(t for p in "AB" for t in ds.trees[p] if t.id == tid)
        h = v["tree_height"]
        lo, hi = {
            "sapling": (0.8, 1.6),
            "young": (2.2, 3.8),
            "productive": (3.2, 5.0),
            "old": (4.0, 5.6),
        }[t.age_class]
        assert lo <= h <= hi, (t.code, t.age_class, h)
        if "crown_diameter" in v:
            assert 0 < v["crown_base_height"] < h
            assert 0.4 <= v["crown_diameter"] <= 2 * a.tree_spacing_m / 2
            assert v["crown_volume"] < math.pi / 6 * v["crown_diameter"] ** 2 * h * 1.5
    same = 0
    for t in ds.trees["A"]:
        if (
            dataset.tree_class("A-SCN25", t.code)
            == dataset.tree_class("A-SCN26", t.code)
            == "healthy"
        ):
            v25, v26 = vals[(ids.A_SCAN_2025, t.id)], vals[(ids.A_SCAN_2026, t.id)]
            assert abs(v25["tree_height"] - v26["tree_height"]) < 0.15, t.code
            assert abs(v25["crown_diameter"] - v26["crown_diameter"]) < 0.3, t.code
            same += 1
    assert same > 40


def test_out_of_season_code_is_refused(generated):
    ds, manifest, _script, _sql = generated
    metrics = dict(sqlgen.FALLBACK_METRICS)
    fruit = metrics["fruit_load_scale"]
    metrics["fruit_load_scale"] = sqlgen.Metric(
        fruit.id, fruit.code, fruit.value_type, ("harvest",), "shown", ("tree",)
    )
    root = demo_build.build_dir(demo_build.DEFAULT_ROOT, "test")
    with pytest.raises(ValueError, match="fruit_load_scale"):
        sqlgen.generate(ds, root, manifest, metrics)


def test_insert_counts_parse():
    out = (
        "@insert public.tree\nINSERT 0 3\n@insert public.slot\nINSERT 0 0\nSET\n"
        "@insert public.tree\nINSERT 0 2\n"
    )
    assert insert_counts(out) == {"public.tree": 5, "public.slot": 0}


def test_no_phone_numbers_or_real_addresses_in_the_sql(generated):
    _ds, _m, _script, sql = generated
    text = re.sub(
        r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{64}", "", sql
    )
    assert not re.search(r"\+\d{8,15}|\b0?5\d{2}[ -]?\d{3}[ -]?\d{2}[ -]?\d{2}\b", text)
    emails = set(re.findall(r"[\w.+-]+@[\w.-]+", text))
    assert emails and all(e.endswith("@demo.orchados.invalid") for e in emails)


def test_parcels_are_pistachio(generated):
    _ds, _m, script, _sql = generated
    parcels = _rows(script, "parcels", "public.parcel")
    assert {p["id"]: p["species"] for p in parcels} == {
        ids.PARCEL_A: "antep_fistigi",
        ids.PARCEL_B: "antep_fistigi",
    }


def test_service_rows_carry_version_2_ids(generated):
    """Rows added by dataset version 2 derive their ids with v2; version 1 rows keep v1."""
    _ds, _m, script, _sql = generated
    (job,) = dataset.SERVICE_JOBS
    ops = _rows(script, "services", "public.operation")
    assert ops[0]["id"] == ids.did("operation", job.key, version=2)
    events = _rows(script, "services", "public.service_request_event")
    assert [e["id"] for e in events][:3] == [
        ids.did("service_request_event", f"{job.key}:{n}", version=2) for n in range(3)
    ]
    mowing = [a for a in _rows(script, "services", "public.asset") if a["session_id"] == job.id]
    assert {a["id"] for a in mowing} == {
        ids.did("asset", p.key(job), version=2) for p in job.photos
    }
    # Version 13: the other services' rows derive their ids with v13.
    for j in dataset.ROBOT_JOBS:
        assert ids.did("operation", j.key, version=13) in {o["id"] for o in ops}
        assert ids.did("robot_mission", j.key, version=13) in {
            m["id"] for m in _rows(script, "services", "public.robot_mission")
        }


def test_world_clouds(generated):
    """Version 5 (İP17 3D world): a world_cloud asset per LiDAR visit as lidar upload
    records it (no time); ids derived with v5."""
    from orchados_pipeline.demo import winter as demo_winter
    from orchados_pipeline.demo import world as demo_world

    ds, manifest, script, _sql = generated
    assets = [r for r in _rows(script, "chain", "public.asset") if r["kind"] == "world_cloud"]
    worlds = {r["visit"]: r["world"] for r in manifest["runs"] if "world" in r}
    assert set(worlds) == set(demo_world.WORLD_VISITS) | set(demo_winter.WINTER_VISITS)
    keys = {f["sha256"]: f["key"] for f in manifest["files"]}
    assert {a["session_id"] for a in assets} == {ds.visit(k).id for k in worlds}
    version = {ds.visit(k).id: 5 if k in demo_world.WORLD_VISITS else 6 for k in worlds}
    for a in assets:
        assert a["id"] == ids.did(
            "asset", keys[a["content_hash"]], version=version[a["session_id"]]
        )
        assert a["mime_type"] == "application/vnd.orchados.world-cloud"
        assert a["uri"] == (
            f"storage://media/org/{ids.ORG_ID}/parcel/{ids.PARCEL_A}/{a['content_hash']}"
        )
        assert set(a["pose"]) == {"schema", "point_count", "crs"}
        assert a["pose"]["crs"] == "local_enu" and a["pose"]["point_count"] > 20_000
        assert a["position"].startswith("SRID=4326;POINT(") and a["position_uncertainty_m"] > 0
        assert a["tree_id"] is None and a["pipeline"] == "orchados-demo"


def test_tree_clouds(generated):
    """Version 14 (single-tree 3D): a tree_clouds asset per visit with a world cloud as
    lidar upload records it (no time); ids derived with v14."""
    ds, manifest, script, _sql = generated
    assets = [r for r in _rows(script, "chain", "public.asset") if r["kind"] == "tree_clouds"]
    runs = {r["visit"]: r["tree_clouds"] for r in manifest["runs"] if "tree_clouds" in r}
    worlds = {r["visit"] for r in manifest["runs"] if "world" in r}
    assert set(runs) == worlds and len(assets) == len(runs)
    keys = {f["sha256"]: f["key"] for f in manifest["files"]}
    assert {a["session_id"] for a in assets} == {ds.visit(k).id for k in runs}
    for a in assets:
        assert a["id"] == ids.did("asset", keys[a["content_hash"]], version=14)
        assert a["mime_type"] == "application/vnd.orchados.tree-clouds"
        assert a["uri"] == (
            f"storage://media/org/{ids.ORG_ID}/parcel/{ids.PARCEL_A}/{a['content_hash']}"
        )
        assert a["pose"] == {
            "schema": "orchados.tree_clouds/1",
            "tree_count": a["pose"]["tree_count"],
            "crs": "local_enu",
        }
        assert a["pose"]["tree_count"] > 40
        assert a["tree_id"] is None and a["pipeline"] == "orchados-demo"
        assert "time" not in json.dumps(a["pose"])


def test_winter_visits(generated):
    """Version 6: parcel A's two winter scans with v6 ids for every row of theirs; the
    expert's winter codes on each tree, an assessment per tree, one crop per tree; the
    skeleton stage's values on both, the pruning stage's on the scan after it."""
    import json

    from orchados_pipeline.demo import winter as demo_winter

    ds, manifest, script, _sql = generated
    root = demo_build.build_dir(demo_build.DEFAULT_ROOT, "test")
    winter = {v.id: v for v in ds.winter_scans()}
    sessions = {r["id"]: r for r in _rows(script, "sessions", "public.session")}
    for sid, v in winter.items():
        r = sessions[sid]
        assert (r["status"], r["kind"], r["planned_date"]) == ("published", "periodic_scan", v.day)
    # The rows a published scan has (their v6 ids: crops, assessments, LiDAR below).
    for step, table in (
        ("chain", "public.asset"),
        ("chain", "public.capture"),
        ("results", "public.measurement"),
        ("results", "public.assessment"),
    ):
        rows = [r for r in _rows(script, step, table) if r.get("session_id") in winter]
        assert rows, table
    crops = [
        r
        for r in _rows(script, "chain", "public.asset")
        if r["session_id"] in winter and r["kind"] == "tree_crop"
    ]
    for sid in winter:
        mine = [c["tree_id"] for c in crops if c["session_id"] == sid]
        assert sorted(mine) == sorted(t.id for t in ds.trees["A"])  # one per tree
    keys = {f["sha256"]: f["key"] for f in manifest["files"]}
    for c in crops:
        assert c["id"] == ids.did("asset", keys[c["content_hash"]], version=6)
    assessments = [
        r for r in _rows(script, "results", "public.assessment") if r["session_id"] in winter
    ]
    assert len(assessments) == 2 * len(ds.trees["A"])
    for a in assessments:
        v = winter[a["session_id"]]
        code = next(t.code for t in ds.trees["A"] if t.id == a["tree_id"])
        assert a["id"] == ids.did("assessment", f"{v.key}:{code}", version=6)
    rows = [r for r in _rows(script, "results", "public.measurement") if r["session_id"] in winter]
    by_id = {m.id: m.code for m in sqlgen.FALLBACK_METRICS.values()}
    expert = {
        (r["session_id"], by_id[r["metric_definition_id"]]) for r in rows if r["source"] == "expert"
    }
    for sid in winter:
        assert {c for s_, c in expert if s_ == sid} == {
            "basal_sprout_level",
            "dead_branch_scale",
            "dieback_pattern",
            "frost_damage_scale",
            "pruning_status",
            "trunk_base_scale",
        }
    lidar = [r for r in rows if r["method"] in ("lidar_qsm", "lidar_pruning")]
    for sid, v in winter.items():
        mine = [r for r in lidar if r["session_id"] == sid]
        report = json.loads((root / "runs" / v.key / "skeleton.json").read_text())
        ok = {q["tree_id"] for q in report["trees"] if q["status"] == "ok"}
        sc = {
            r["tree_id"]
            for r in mine
            if by_id[r["metric_definition_id"]] == "scaffold_branch_count"
        }
        assert sc == ok and len(ok) >= 0.9 * len(ds.trees["A"])
        codes = {by_id[r["metric_definition_id"]] for r in mine}
        pr = {"pruning_cut_count", "pruning_status", "pruned_wood_volume", "pruned_wood_fraction"}
        if v.key == demo_winter.WINTER_AFTER:
            assert pr <= codes
        else:
            assert not pr & codes
        for r in mine:
            code = by_id[r["metric_definition_id"]]
            t = next(t for t in ds.trees["A"] if t.id == r["tree_id"])
            assert r["id"] == ids.did("measurement", f"lidar:{v.key}:{t.code}:{code}", version=6)
            assert r["recorded_by"] == ids.OPS and r["measured_at"] == v.start
    # Not part of any assessment.
    linked = {
        r["measurement_id"] for r in _rows(script, "results", "public.assessment_measurement")
    }
    assert not linked & {r["id"] for r in lidar}


def test_multi_service_rows(generated):
    """Version 13: three catalogue rows with schemas, the robot unit at its station,
    one done job of each with its mission (made by the database's own functions),
    the spraying's prescription chain and its documents."""
    _ds, manifest, script, sql = generated
    types = {r["code"]: r for r in _rows(script, "services", "public.service_type")}
    assert set(types) == {"weed_mowing", "spraying", "tree_tillage", "harvest_helper"}
    assert types["harvest_helper"]["work_mode"] == "hourly_rental"
    assert "::jsonb" in types["tree_tillage"]["param_schema"]
    (link,) = _rows(script, "services", "public.service_type_robot_model")
    assert link["service_type_id"] == types["weed_mowing"]["id"]
    (robot,) = _rows(script, "services", "public.robot")
    assert robot["auth_user_id"] == ids.ROBOT and robot["robot_model_id"] == dataset.ROBOT_MODEL_ID
    (station,) = _rows(script, "services", "public.station")
    assert station["chemical_storage"] and robot["home_station_id"] == station["id"]
    users = {u["id"]: u for u in _rows(script, "personas", "auth.users")}
    assert users[ids.ROBOT]["raw_app_meta_data"]["robot"] is True
    assert "robot" not in users[ids.OPS]["raw_app_meta_data"]
    assert ids.ROBOT not in {m["user_id"] for m in _rows(script, "personas", "public.membership")}
    missions = {
        m["service_request_id"]: m for m in _rows(script, "services", "public.robot_mission")
    }
    reqs = {r["id"]: r for r in _rows(script, "services", "public.service_request")}
    for j in dataset.ROBOT_JOBS:
        m, r = missions[j.request_id], reqs[j.request_id]
        assert m["status"] == "done" and m["robot_id"] == robot["id"]
        assert "private.robot_site(" in m["site"]
        assert r["robot_model_id"] is None and "private.service_params_check(" in r["params"]
        assert r["status"] == "done" and r["payment_amount_kurus"] == r["quote_total_kurus"] > 0
    till = next(j for j in dataset.ROBOT_JOBS if j.service.work_mode == "per_tree")
    assert "private.service_trees(" in missions[till.request_id]["mission"]
    rental = next(j for j in dataset.ROBOT_JOBS if j.rental)
    assert reqs[rental.request_id]["price_unit"] == "hour"
    assert reqs[rental.request_id]["rental_start"] == rental.rental[0]
    services = sql[sql.index("-- step: services") : sql.index("-- step: weather")]
    for t in ("prescription", "chemical_stock", "spray_preparation", "spray_application"):
        assert f"insert into public.{t} (" in services
    assert "from private.spray_tanks(" in services
    docs = manifest["service_documents"]
    assert {d["kind"] for d in docs} == {"prescription", "label"}
    for d in docs:
        assert d["path"] == f"{ids.ORG_ID}/{ids.PARCEL_A}/{d['sha256']}.jpg"
        assert f"'{d['path']}'" in services
    # The documents are not media: no asset row, no mirror.
    assert not {d["sha256"] for d in docs} & {f["sha256"] for f in manifest["files"]}
