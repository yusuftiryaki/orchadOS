"""The demo loader against the local Supabase stack (pnpm db:start && pnpm db:reset).

Checks that --dry-run and a refused --demo-only write nothing, loads the test
profile with --reset-local, reloads (registry shortcut, then forced through the SQL
path), verifies, reads media back as a temporary owner and through the public
mirror, and checks the personas through GoTrue's admin API. Skipped when the local
stack does not answer.
"""

from __future__ import annotations

import json
import shutil
import uuid
from pathlib import Path

import httpx
import pytest
from supabase_util import SKIP_REASON, local_env, service_role_key

from orchados_pipeline.demo import build as demo_build
from orchados_pipeline.demo import dataset, ids, loader, sqlgen
from orchados_pipeline.demo import lidar as demo_lidar
from orchados_pipeline.demo import satellite as demo_satellite
from orchados_pipeline.demo import weather as demo_weather
from orchados_pipeline.hashing import sha256_bytes
from orchados_pipeline.media import media_key
from orchados_pipeline.supabase import SupabaseClient

pytestmark = pytest.mark.supabase

ENV = local_env()
if ENV is None:
    pytest.skip(SKIP_REASON, allow_module_level=True)

ORG = ids.ORG_ID


def _admin(key: str) -> dict[str, str]:
    return {"apikey": key, "Authorization": f"Bearer {key}"}


def _quiet(_m: str) -> None:
    pass


def _demo_rows(db: loader.Psql) -> int:
    return int(
        db.query(
            f"select (select count(*) from public.org where id = '{ORG}') "
            f"+ (select count(*) from public.asset where org_id = '{ORG}') "
            f"+ (select count(*) from public.measurement where org_id = '{ORG}');"
        )[0]
    )


@pytest.fixture(scope="module")
def guards():
    """Before loading: a dry run and a refused --demo-only leave no demo rows."""
    db = loader.Psql("local")
    loader.reset_local(loader.api_env("local"), _quiet)
    dry = loader.load_demo("local", profile="test", dry_run=True, log=_quiet)
    after_dry = _demo_rows(db)
    with pytest.raises(loader.LoadError, match="--demo-only"):
        loader.load_demo("local", profile="test", demo_only=True, log=_quiet)
    return dry, after_dry, _demo_rows(db)


@pytest.fixture(scope="module")
def loaded(guards):
    logs: list[str] = []
    first = loader.load_demo("local", profile="test", reset=True, do_verify=True, log=logs.append)
    again: list[str] = []
    second = loader.load_demo("local", profile="test", do_verify=True, log=again.append)
    return first, second, again


def test_dry_run_and_demo_only_write_nothing(guards):
    dry, after_dry, after_demo_only = guards
    assert dry.inserted["public.asset"] > 0 and dry.uploaded == 0
    assert after_dry == 0 and after_demo_only == 0


def test_first_load_writes_rows_and_media(loaded):
    first, _second, _again = loaded
    assert first.inserted["public.asset"] > 0 and first.inserted["public.measurement"] > 0
    assert first.uploaded == first.files
    # Version 13: the spraying's prescription and label in the private bucket.
    assert first.documents == 2


def test_reload_is_a_no_op(loaded):
    _first, second, again = loaded
    assert sum(second.inserted.values()) == 0
    assert second.uploaded == 0 and second.mirrored == 0
    text = "\n".join(again)
    assert "already loaded" in text or "rows inserted: 0 (nothing new)" in text


def test_reload_through_the_sql_path_inserts_nothing(loaded):
    """With the registry shortcut off (loaded_at null) the whole SQL runs again."""
    db = loader.Psql("local")
    if not loader.state(db).registry:
        pytest.skip("private.demo_org does not exist yet (stream A)")
    db.run(f"update private.demo_org set loaded_at = null where org_id = '{ORG}';")
    logs: list[str] = []
    third = loader.load_demo("local", profile="test", do_verify=True, log=logs.append)
    assert "resuming a partial load with the same build" in logs
    assert third.inserted and all(n == 0 for n in third.inserted.values()), third.inserted
    assert third.uploaded == 0 and third.mirrored == 0
    assert loader.state(db).row["loaded_at"]


def test_partial_load_of_another_build_is_refused(loaded):
    db = loader.Psql("local")
    if not loader.state(db).registry:
        pytest.skip("private.demo_org does not exist yet (stream A)")
    row = loader.state(db).row
    db.run(
        "update private.demo_org set loaded_at = null, dataset_sha256 = repeat('0', 64) "
        f"where org_id = '{ORG}';"
    )
    try:
        with pytest.raises(loader.LoadError, match="reuse_build_run_id"):
            loader.load_demo("local", profile="test", log=_quiet)
    finally:
        db.run(
            f"update private.demo_org set loaded_at = {loader.lit(row['loaded_at'])}, "
            f"dataset_sha256 = {loader.lit(row['dataset_sha256'])} where org_id = '{ORG}';"
        )


def test_other_bytes_locally_are_reported_before_already_loaded(loaded, monkeypatch):
    """A local target with another profile's media gets the db:reset hint, even when
    the registry says loaded (here: the build is a different set of files)."""
    db = loader.Psql("local")
    if not loader.state(db).registry:
        pytest.skip("private.demo_org does not exist yet (stream A)")
    real = loader.check_manifest

    def fewer_files(manifest, profile, build):
        real(manifest, profile, build)
        manifest["files"] = manifest["files"][1:]

    monkeypatch.setattr(loader, "check_manifest", fewer_files)
    with pytest.raises(loader.LoadError, match="db:reset or --reset-local"):
        loader.load_demo("local", profile="test", log=_quiet)


def test_an_open_persona_is_locked_again_by_the_next_run(loaded):
    """A run killed after the upload leaves the ops persona open; the next one, with
    nothing left to upload, locks it again."""
    db = loader.Psql("local")
    db.run(
        "update auth.users set encrypted_password = extensions.crypt('x', "
        f"extensions.gen_salt('bf')), banned_until = null where id = '{ids.OPS}';"
    )
    report = loader.load_demo("local", profile="test", do_verify=True, log=_quiet)
    assert report.status.startswith("already loaded")
    rows = db.query(
        "select coalesce(encrypted_password, '') = '' and banned_until > now() "
        f"from auth.users where id = '{ids.OPS}';"
    )
    assert rows == ["t"]


def test_verify_passes(loaded):
    assert loader.verify(loader.Psql("local"), log=lambda _m: None) == []


def test_media_reads_back_as_an_owner(loaded):
    key = service_role_key()
    if not key:
        pytest.skip("no service role key")
    url, anon = ENV
    db = loader.Psql("local")
    rows = db.json(
        "select jsonb_agg(x)::text from ("
        f"(select parcel_id, content_hash from public.asset where session_id = '{ids.A_SCAN_2026}' "
        "and kind = 'panorama' order by id limit 1) union all "
        f"(select parcel_id, content_hash from public.capture where org_id = '{ORG}' "
        "and kind = 'photo' order by id limit 1)) x;"
    )
    assert len(rows) == 2
    email = f"demo-test-{uuid.uuid4().hex[:8]}@example.com"
    password = uuid.uuid4().hex
    r = httpx.post(
        f"{url}/auth/v1/admin/users",
        headers=_admin(key),
        json={"email": email, "password": password, "email_confirm": True},
        timeout=30,
    )
    r.raise_for_status()
    user_id = r.json()["id"]
    try:
        httpx.post(
            f"{url}/rest/v1/parcel_access",
            headers={**_admin(key), "Prefer": "return=minimal"},
            json={"org_id": ORG, "parcel_id": ids.PARCEL_A, "user_id": user_id, "role": "owner"},
            timeout=30,
        ).raise_for_status()
        with SupabaseClient(url, anon) as client:
            client.sign_in_with_password(email, password)
            for row in rows:
                k = media_key(ORG, row["parcel_id"], row["content_hash"])
                body = httpx.get(client.storage_signed_url("media", k), timeout=30).content
                assert sha256_bytes(body) == row["content_hash"]
        if loader.state(db).mirror:
            for row in rows:
                k = media_key(ORG, row["parcel_id"], row["content_hash"])
                body = httpx.get(
                    f"{url}/storage/v1/object/public/demo-media/{k}", timeout=30
                ).content
                assert sha256_bytes(body) == row["content_hash"]
    finally:
        httpx.delete(f"{url}/auth/v1/admin/users/{user_id}", headers=_admin(key), timeout=30)


def test_personas_are_locked(loaded):
    personas = ", ".join(f"'{p[0]}'" for p in ids.PERSONAS)
    rows = loader.Psql("local").query(
        "select coalesce(encrypted_password, '') = '' and banned_until > now() "
        "and num_nulls(confirmation_token, recovery_token, email_change, email_change_token_new, "
        "email_change_token_current, phone_change, phone_change_token, reauthentication_token) = 0 "
        "and phone is null and not (raw_app_meta_data ? 'demo') "
        f"from auth.users where id in ({personas});"
    )
    assert rows == ["t"] * len(ids.PERSONAS)


def test_gotrue_admin_reads_the_personas(loaded):
    key = service_role_key()
    if not key:
        pytest.skip("no service role key")
    url = ENV[0]
    r = httpx.get(
        f"{url}/auth/v1/admin/users",
        params={"page": 1, "per_page": 1000},
        headers=_admin(key),
        timeout=30,
    )
    assert r.status_code == 200, r.text
    listed = {u["id"] for u in r.json()["users"]}
    for pid, *_ in ids.PERSONAS:
        assert pid in listed
        one = httpx.get(f"{url}/auth/v1/admin/users/{pid}", headers=_admin(key), timeout=30)
        assert one.status_code == 200, one.text


def test_no_notifications(loaded):
    rows = loader.Psql("local").query(
        f"select count(*) from public.notification where org_id = '{ORG}';"
    )
    assert rows == ["0"]


def test_registry_and_enable_disable(loaded):
    db = loader.Psql("local")
    st = loader.state(db)
    if not st.registry:
        pytest.skip("private.demo_org does not exist yet (stream A)")
    assert st.row and st.row["loaded_at"] and st.row["dataset_version"] == dataset.DATASET_VERSION
    tour = json.loads(
        db.query(f"select tour::text from private.demo_org where org_id = '{ORG}';")[0]
    )
    assert tour["session_id"] == ids.A_SCAN_2026 and tour["parcel_id"] == ids.PARCEL_A
    assert tour["service_request_id"] == ids.B_MOWING_2026_REQUEST
    enabled = f"select enabled from private.demo_org where org_id = '{ORG}';"
    loader.enable(db, log=lambda _m: None)
    assert db.query(enabled) == ["t"]
    loader.disable(db, log=lambda _m: None)
    assert db.query(enabled) == ["f"]


def _other_build(tmp: Path, key: str) -> tuple[Path, str, str]:
    """A copy of the loaded test build in which one file has other bytes, as a build
    on a runner with another CPU has (rendering is not bit-identical across CPUs)."""
    src = demo_build.build_dir(demo_build.DEFAULT_ROOT, "test")
    out = tmp / "other-build"
    shutil.copytree(src, out)
    manifest = json.loads((out / "manifest.json").read_text(encoding="utf-8"))
    f = next(f for f in manifest["files"] if f["key"] == key)
    old = f["sha256"]
    data = (out / "files" / old).read_bytes() + b"\0"
    new = sha256_bytes(data)
    (out / "files" / old).unlink()
    (out / "files" / new).write_bytes(data)
    f["sha256"], f["bytes"] = new, len(data)
    for p in manifest["service_photos"]:
        if p["sha256"] == old:
            p["sha256"], p["bytes"] = new, len(data)
    manifest["dataset_sha256"] = demo_build.manifest_sha(manifest)
    (out / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    return out, old, new


@pytest.mark.skipif(
    dataset.DATASET_VERSION - 1 < loader.FRESH_START_VERSION,
    reason="version 8 is a fresh start: no upgrade from an older version (§10.3, §10.6)",
)
def test_hosted_upgrade_keeps_the_bytes_of_the_loaded_build(loaded, tmp_path, monkeypatch):
    """docs/demo-turu.md §10.3: a hosted project loaded at an older dataset version by a
    build with other bytes is upgraded; its rows keep their stored media, this build's
    copies are not uploaded, and verify passes. Locally the same build is refused."""
    db = loader.Psql("local")
    st = loader.state(db)
    if not st.registry:
        pytest.skip("private.demo_org does not exist yet (stream A)")
    if shutil.which("psql") is None:
        pytest.skip("psql is not installed (the remote target uses it)")
    key = "B26M-AFTER"
    other, old, new = _other_build(tmp_path, key)
    with pytest.raises(loader.LoadError, match="db:reset or --reset-local"):
        loader.load_demo("local", profile="test", build_dir=other, log=_quiet)

    status = loader.local_status()
    monkeypatch.setenv("DEMO_DB_URL", status["DB_URL"])
    monkeypatch.setenv("SUPABASE_URL", status["API_URL"])
    monkeypatch.setenv("SUPABASE_ANON_KEY", status["ANON_KEY"])
    older = dataset.DATASET_VERSION - 1
    db.run(f"update private.demo_org set dataset_version = {older} where org_id = '{ORG}';")
    logs: list[str] = []
    report = loader.load_demo(
        "remote", profile="test", build_dir=other, do_verify=True, log=logs.append
    )
    note = f"loaded at dataset version {older} by another build: 1 "
    assert any(m.startswith(note) for m in logs)
    assert report.superseded == 1 and report.uploaded == 0 and report.mirrored == 0
    assert loader.state(db).row["dataset_version"] == dataset.DATASET_VERSION
    stored = db.query(
        f"select content_hash from public.asset where id = '{ids.did('asset', key, 2)}';"
    )
    assert stored == [old]
    assert db.query(f"select count(*) from storage.objects where name like '%/{new}';") == ["0"]
    # Now registered at this version: the shortcut, not another byte comparison.
    again = loader.load_demo("remote", profile="test", build_dir=other, log=_quiet)
    assert again.status.startswith("already loaded")
    # A rerun through the SQL path after verify failed is not stuck on those bytes.
    link = (
        "delete from public.service_type_robot_model "
        f"where service_type_id = '{sqlgen.SERVICE_TYPE_ID}';"
    )
    db.run(link)
    logs.clear()
    third = loader.load_demo(
        "remote", profile="test", build_dir=other, do_verify=True, log=logs.append
    )
    assert "registered as loaded but verify fails: loading again" in logs
    assert third.inserted.get("public.service_type_robot_model") == 1
    assert third.superseded == 1 and third.uploaded == 0


def _lidar_rows(db: loader.Psql) -> int:
    return int(
        db.query(
            f"select count(*) from public.measurement where org_id = '{ORG}' "
            "and source = 'algorithm' and method = 'lidar_crown';"
        )[0]
    )


@pytest.mark.skipif(
    3 < loader.FRESH_START_VERSION,
    reason="version 8 is a fresh start: no upgrade from an older version (§10.3, §10.6)",
)
def test_upgrade_from_version_3_adds_the_lidar_rows(loaded, monkeypatch):
    """docs/demo-turu.md §10.3: a target loaded at version 3 (no LiDAR rows) gains the
    crown measurements of version 4 without a reset, as a hosted project does; then a
    rerun adds nothing. Measurements are insert-only: the rows come with new ids."""
    db = loader.Psql("local")
    if not loader.state(db).registry:
        pytest.skip("private.demo_org does not exist yet (stream A)")
    root, manifest = demo_build.build("test", log=_quiet)
    expected = sum(
        1
        for v in dataset.load().summer_scans()
        for m in json.loads((root / "runs" / v.key / "crown.json").read_text("utf-8"))[
            "measurements"
        ]
        if m["metric"] in demo_lidar.CODES and m["value_numeric"] is not None
    )
    # Version 3: the same load without the LiDAR rows, registered at version 3.
    with monkeypatch.context() as m:
        m.setattr(sqlgen, "lidar_measurements", lambda _ctx: None)
        loader.load_demo("local", profile="test", reset=True, log=_quiet)
    assert _lidar_rows(db) == 0
    db.run(f"update private.demo_org set dataset_version = 3 where org_id = '{ORG}';")

    logs: list[str] = []
    upgrade = loader.load_demo("local", profile="test", do_verify=True, log=logs.append)
    inserted = {t: n for t, n in upgrade.inserted.items() if n}
    assert inserted == {"public.measurement": expected}, inserted
    assert upgrade.uploaded == 0
    assert _lidar_rows(db) == expected > 0
    assert loader.state(db).row["dataset_version"] == dataset.DATASET_VERSION
    assert any(line.startswith("verify: ok") for line in logs)

    # The featured tree's card values as the owner reads them (RLS).
    featured = dataset.load().tree(*dataset.FEATURED).id
    claims = json.dumps({"sub": ids.OWNER, "role": "authenticated"})
    rows = db.query(
        "begin;\n"
        f"select set_config('request.jwt.claims', '{claims}', true);\n"
        "set local role authenticated;\n"
        "select d.code || '=' || m.value_numeric from public.measurement m "
        "join public.metric_definition d on d.id = m.metric_definition_id "
        f"where m.session_id = '{ids.A_SCAN_2026}' and m.tree_id = '{featured}' "
        "and m.method = 'lidar_crown' order by d.code;\n"
        "rollback;"
    )
    assert [r.split("=")[0] for r in rows if "=" in r] == sorted(demo_lidar.CODES)

    again = loader.load_demo("local", profile="test", log=_quiet)
    assert again.status.startswith("already loaded")
    db.run(f"update private.demo_org set loaded_at = null where org_id = '{ORG}';")
    rerun = loader.load_demo("local", profile="test", do_verify=True, log=_quiet)
    assert all(n == 0 for n in rerun.inserted.values()), rerun.inserted


def _owner_summary(db: loader.Psql, key: str) -> dict:
    """parcel_weather_summary of a visit's box as the owner reads it (RLS)."""
    v, first, last = next(c for c in demo_weather.card_periods(dataset.load()) if c[0].key == key)
    claims = json.dumps({"sub": ids.OWNER, "role": "authenticated"})
    rows = db.query(
        "begin;\n"
        f"select set_config('request.jwt.claims', '{claims}', true);\n"
        "set local role authenticated;\n"
        f"select public.parcel_weather_summary('{v.parcel.id}', '{first}', '{last}', "
        f"'{v.published_at.isoformat()}')::text;\n"
        "rollback;"
    )
    return json.loads([r for r in rows if r.startswith('{"')][-1])  # after the claims


def test_weather_boxes_tell_the_demo_story(loaded):
    """Version 7: the owner reads synthetic weather for the cards (metodoloji 9.1)."""
    db = loader.Psql("local")
    a26 = _owner_summary(db, "A-SCN26")
    assert a26["source"] == "synthetic" and a26["coverage"]["ratio"] == 1
    assert a26["frost"]["late_nights"] and a26["heat"]["hot_days"] > 0
    assert a26["precip"]["water_year_normal_mm"] and a26["chill"]["season_complete"]
    win = _owner_summary(db, "A-WIN26")
    assert win["frost"]["winter_nights"] > 0 and win["chill"]["hours"] > 0
    assert 90 <= win["chill"]["hours_ratio_pct"] <= 120
    assert _owner_summary(db, "B-SCN26")["heat"]["hot_days"] > 0


@pytest.mark.skipif(
    6 < loader.FRESH_START_VERSION,
    reason="version 8 is a fresh start: no upgrade from an older version (§10.3, §10.6)",
)
def test_upgrade_from_version_6_records_only_the_weather(loaded):
    """docs/demo-turu.md §10.3: a target at version 6 (no weather) gains the weather
    through record_weather and nothing else; a reload records none of it again. The
    weather tables are not the demo org's: --reset-local leaves them, the local test
    helper testing.purge_weather removes them."""
    db = loader.Psql("local")
    if not loader.state(db).registry:
        pytest.skip("private.demo_org does not exist yet (stream A)")
    _root, manifest = demo_build.build("test", log=_quiet)
    db.run("select * from testing.purge_weather('synthetic');")
    db.run(f"update private.demo_org set dataset_version = 6 where org_id = '{ORG}';")
    logs: list[str] = []
    upgrade = loader.load_demo("local", profile="test", do_verify=True, log=logs.append)
    inserted = {t: n for t, n in upgrade.inserted.items() if n}
    w = manifest["weather"]
    assert inserted == {
        "public.weather_cell": 1,
        "public.weather_daily": w["daily"],
        "public.weather_normal": w["normals"],
    }, inserted
    assert upgrade.uploaded == 0
    assert loader.state(db).row["dataset_version"] == dataset.DATASET_VERSION
    assert any(line.startswith("verify: ok") for line in logs)
    # --reset-local keeps the weather; the reload records none of it again.
    again = loader.load_demo("local", profile="test", reset=True, do_verify=True, log=_quiet)
    assert {t: again.inserted.get(t) for t in sqlgen.WEATHER_COUNTS} == dict.fromkeys(
        sqlgen.WEATHER_COUNTS, 0
    )


@pytest.mark.skipif(
    8 < loader.FRESH_START_VERSION,
    reason="version 11 is a fresh start: no upgrade from version 8 (§10.3, §10.6)",
)
def test_upgrade_from_version_8_records_only_the_satellite_rows(loaded):
    """docs/demo-turu.md §10.3: a target at version 8 gains the synthetic satellite
    observations and nothing else; the weed layers are readable; a reload adds none."""
    db = loader.Psql("local")
    if not loader.state(db).registry:
        pytest.skip("private.demo_org does not exist yet (stream A)")
    db.run(
        "begin; set local session_replication_role = replica; "
        f"delete from public.satellite_observation where org_id = '{ORG}'; commit;"
    )
    db.run(f"update private.demo_org set dataset_version = 8 where org_id = '{ORG}';")
    logs: list[str] = []
    upgrade = loader.load_demo("local", profile="test", do_verify=True, log=logs.append)
    inserted = {t: n for t, n in upgrade.inserted.items() if n}
    assert inserted == {
        "public.satellite_observation": len(demo_satellite.payload()["observations"])
    }, inserted
    assert upgrade.uploaded == 0
    assert loader.state(db).row["dataset_version"] == dataset.DATASET_VERSION
    assert any(line.startswith("verify: ok") for line in logs)


def test_an_older_version_is_reset_first(loaded, monkeypatch):
    """docs/demo-turu.md §10.3, §10.6: version 8 cannot be added on top of an older
    one; the load says how to reset (locally --reset-local, hosted demo reset) and
    writes nothing; after a reset it loads."""
    db = loader.Psql("local")
    if not loader.state(db).registry:
        pytest.skip("private.demo_org does not exist yet (stream A)")
    older = loader.FRESH_START_VERSION - 1
    db.run(f"update private.demo_org set dataset_version = {older} where org_id = '{ORG}';")
    with pytest.raises(loader.LoadError, match=r"reset first \(load --reset-local\)"):
        loader.load_demo("local", profile="test", log=_quiet)
    if shutil.which("psql") is not None:
        status = loader.local_status()
        monkeypatch.setenv("DEMO_DB_URL", status["DB_URL"])
        monkeypatch.setenv("SUPABASE_URL", status["API_URL"])
        monkeypatch.setenv("SUPABASE_ANON_KEY", status["ANON_KEY"])
        with pytest.raises(loader.LoadError, match="demo reset --target remote"):
            loader.load_demo("remote", profile="test", log=_quiet)
    assert loader.state(db).row["dataset_version"] == older
    report = loader.load_demo("local", profile="test", reset=True, do_verify=True, log=_quiet)
    assert report.uploaded > 0
    assert loader.state(db).row["dataset_version"] == dataset.DATASET_VERSION


def test_parcel_a_lies_on_a_real_place(loaded):
    """Version 11 (docs/uydu-izleme.md §5): A gets real satellite observations, B does
    not; until there are some, A's weed layer is the synthetic one."""
    db = loader.Psql("local")
    rows = db.query(
        "select parcel_id::text || ':' || real_location::text from private.demo_parcel "
        f"where org_id = '{ORG}' order by sort_order;"
    )
    assert rows == [f"{ids.PARCEL_A}:true", f"{ids.PARCEL_B}:false"]
    targets = db.query(
        "select parcel_id::text from private.satellite_targets() "
        f"where parcel_id in ('{ids.PARCEL_A}', '{ids.PARCEL_B}');"
    )
    assert targets == [ids.PARCEL_A]
    src = db.query(
        f"select distinct source from public.satellite_observation where org_id = '{ORG}';"
    )
    assert src == ["synthetic"]
