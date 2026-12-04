"""Demo dataset invariants (docs/demo-turu.md §8): ids, people, seasons, structure."""

from __future__ import annotations

import json
import math
import re
import uuid
from collections import Counter

import numpy as np
import pytest

from orchados_pipeline.demo import dataset, ids, loader, sqlgen
from orchados_pipeline.demo.dataset import CLASSES_BY_SCAN, TODAY

UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
# E.164 numbers and Turkish mobile numbers written the usual ways.
PHONE = re.compile(r"\+\d{8,15}|\b0?5\d{2}[ -]?\d{3}[ -]?\d{2}[ -]?\d{2}\b")


@pytest.fixture(scope="module")
def ds():
    return dataset.load()


def test_fixed_ids_and_tour(ds):
    assert ids.ORG_ID == "de000000-0000-4000-8000-000000000001"
    assert [p.id for p in dataset.PARCELS] == [ids.PARCEL_A, ids.PARCEL_B]
    fixed = [v for v in ds.visits if not v.key.endswith(("VER25", "VER26")) and v.version == 1]
    assert {v.key: v.id for v in fixed} == {
        "A-INV25": "de200000-0000-4000-8000-000000000001",
        "A-SCN25": "de200000-0000-4000-8000-000000000002",
        "A-SCN26": "de200000-0000-4000-8000-000000000003",
        "B-INV26": "de200000-0000-4000-8000-000000000004",
        "B-SCN26": "de200000-0000-4000-8000-000000000005",
    }
    # Version 6: the winter visits' ids are derived (v6), not fixed.
    for key in ("A-WIN26", "A-PRN26"):
        assert ds.visit(key).id == ids.did("session", key, version=6)
    tour = ds.tour()
    assert tour["tree_id"] == ds.tree("A", "S3-6").id
    assert tour["session_id"] == ids.A_SCAN_2026 and tour["previous_session_id"] == ids.A_SCAN_2025
    assert tour["inventory_session_id"] == ids.A_INVENTORY and tour["parcel_id"] == ids.PARCEL_A
    # Version 2: B's mowing job (session, request).
    assert ids.B_MOWING_2026 == "de200000-0000-4000-8000-000000000006"
    assert ids.B_MOWING_2026_REQUEST == "de300000-0000-4000-8000-000000000001"
    assert tour["service_request_id"] == ids.B_MOWING_2026_REQUEST


def test_derived_ids_use_the_namespace():
    assert ids.did("tree", "A:S3-6") == str(uuid.uuid5(ids.NAMESPACE, "v1:tree:A:S3-6"))
    assert ids.did("tree", "A:S3-6", version=2) != ids.did("tree", "A:S3-6")


def test_personas():
    for pid, _role, local, name in ids.PERSONAS:
        assert pid.startswith("de900000-")
        assert ids.persona_email(local).endswith("@demo.orchados.invalid")
        assert name.startswith("Örnek")


def test_names_and_no_phones(ds):
    names = [p.name for p in dataset.PARCELS] + [n for *_x, n in ids.PERSONAS]
    assert all(n.startswith("Örnek") for n in names)
    text = json.dumps(
        [f.__dict__ for f in ds.findings()] + [q.__dict__ for q in dataset.QUESTIONS],
        ensure_ascii=False,
    )
    assert not PHONE.search(UUID.sub("", text)), "phone-like number in the dataset"


def test_scans_a_year_apart_in_summer(ds):
    a25, a26 = ds.visit("A-SCN25"), ds.visit("A-SCN26")
    days = (a26.start - a25.start).days
    assert 300 <= days <= 430  # portal previousYearVisit window
    for v in ds.summer_scans():
        assert v.start.month in (6, 7) and v.status == "published"
    for v in ds.scans():
        assert v.status == "published"
        assert v.published_at > v.end and v.published_at < TODAY
    for v in ds.visits:
        assert v.end < TODAY


def test_class_distribution(ds):
    c26 = Counter(ds.classes(ds.visit("A-SCN26")).values())
    c25 = Counter(ds.classes(ds.visit("A-SCN25")).values())
    assert len(ds.slots["A"]) == 72 and len(ds.trees["A"]) == 70
    assert 50 <= c26["healthy"] <= 56 and c26["attention"] == 9 and c26["problem"] == 5
    assert c26["dead"] == 1 and c26["absent"] == 1
    assert c25["healthy"] > c26["healthy"]
    assert ds.classes(ds.visit("A-SCN25"))["S3-6"] == "healthy"
    assert ds.classes(ds.visit("A-SCN26"))["S3-6"] == "problem"
    assert set(CLASSES_BY_SCAN) == {v.key for v in ds.scans()}
    assert [t.code for t in ds.trees["A"] if t.age_class == "sapling"] == ["S3-11"]


@pytest.mark.parametrize("parcel", ["A", "B"])
def test_tree_attributes(ds, parcel):
    trees = ds.trees[parcel]
    for t in trees:
        assert t.sex in ("female", "male") and t.graft in ("grafted", "ungrafted")
        assert t.age_class in ("sapling", "young", "productive", "old") and t.cultivar
        assert t.stem_form in ("single", "multi")
    females = sum(t.sex == "female" for t in trees)
    males = sum(t.sex == "male" for t in trees)
    assert 8 <= females / males <= 10
    assert any(t.graft == "ungrafted" for t in trees)


def test_fruit_load_alternate_bearing(ds):
    def mean(key):
        v = ds.visit(key)
        cls = ds.classes(v)
        vals = [
            dataset.tree_values(v, t, cls[t.code]).get("fruit_load_scale") for t in ds.trees["A"]
        ]
        return float(np.mean([x for x in vals if x is not None]))

    assert mean("A-SCN25") - mean("A-SCN26") >= 0.5


def test_no_out_of_season_metric(ds):
    m = sqlgen.FALLBACK_METRICS
    summer = set(sqlgen.portal_codes(m, "summer"))
    assert {"pest_sign_severity", "fruit_load_scale", "basal_sprout_level"} <= summer
    assert "pruning_status" not in summer and "harvest_complete" not in summer
    winter = set(sqlgen.portal_codes(m, "winter"))
    assert {"pruning_status", "dead_branch_scale", "frost_damage_scale"} <= winter
    assert "fruit_load_scale" not in winter and "pest_sign_severity" not in winter
    for v in ds.scans():
        cls = ds.classes(v)
        allowed = summer if v.season == "summer" else winter
        for t in ds.trees[v.parcel.key]:
            assert set(dataset.tree_values(v, t, cls[t.code])) <= allowed
    for v in ds.visits:
        if v.kind == "inventory":
            assert set(dataset.INVENTORY_CODES) <= summer


def test_findings_and_questions(ds):
    a26 = ds.findings("A-SCN26")
    assert (
        10 <= len(a26) <= 14
        and 4 <= len(ds.findings("A-SCN25")) <= 6
        and len(ds.findings("B-SCN26")) == 3
    )
    for f in ds.findings():
        assert f.description and f.recommendation
        assert (f.tree is None) != (f.zone is None)
    assert {f.kind for f in a26} >= {
        "dead_branch",
        "trunk_damage",
        "pest_sign",
        "missing_tree",
        "irrigation_leak",
    }
    s36 = next(f for f in a26 if f.tree == "S3-6")
    assert 2 <= len(s36.closeups) <= 3
    assert {q.author for q in dataset.QUESTIONS} == {ids.OWNER, ids.VIEWER}
    assert sum(q.tree == "S3-6" for q in dataset.QUESTIONS) == 1
    assert sum(q.finding is not None for q in dataset.QUESTIONS) == 1


def test_versions_are_cumulative():
    """Version 2 adds the service layer, version 3 the robot, version 4 the LiDAR crown
    measurements, version 5 the 3D world, version 6 the winter scans, version 7 the
    synthetic weather (no org row, no derived id); earlier rows keep their ids and
    seeds. Version 8 re-renders the media and is a fresh start (loader); version 9 adds the
    synthetic satellite observations on top of it, version 10 parcel A's pruning advice;
    version 11 moves the parcels and is a fresh start again; version 12 adds the hourly
    weather (no org row, no derived id); version 13 the other services' rows (ids v13),
    version 14 the tree clouds (ids v14)."""
    assert dataset.DATASET_VERSION == dataset.TREE_CLOUDS_VERSION == 14
    assert dataset.MULTI_SERVICE_VERSION == 13
    assert dataset.HOURLY_WEATHER_VERSION == 12
    assert dataset.PLACE_VERSION == 11 and dataset.SEED_VERSION == 1
    assert dataset.SATELLITE_VERSION == 9 and dataset.ADVICE_VERSION == 10
    assert dataset.LOOK_VERSION == 8 and loader.FRESH_START_VERSION == dataset.PLACE_VERSION
    assert dataset.SERVICES_VERSION == 2 and dataset.ROBOT_VERSION == 3
    assert dataset.LIDAR_VERSION == 4 and dataset.WORLD_VERSION == 5
    assert dataset.WINTER_VERSION == 6 and dataset.WEATHER_VERSION == 7
    ds = dataset.load()
    assert {v.key for v in ds.visits if v.version == 6} == {"A-WIN26", "A-PRN26"}
    assert all(v.version == 1 for v in ds.visits if v.key not in ("A-WIN26", "A-PRN26"))
    assert sqlgen.SERVICE_TYPE_ID == ids.did("service_type", "weed_mowing", version=2)


def test_the_robot_does_the_mowing():
    """Owner decision of 2 November 2026: the service is presented as done by the
    autonomous robot MARABA-I and never names another method."""
    description = dataset.SERVICE_TYPE["description"]
    assert "otonom robotumuz MARABA-I" in description
    assert "tırpan" not in description.lower()
    assert dataset.ROBOT_MODEL_CODE == "maraba_i"
    for job in dataset.SERVICE_JOBS:
        assert job.performer == "robot" and job.robot_model_id == dataset.ROBOT_MODEL_ID


def test_service_catalogue_is_unpriced():
    """Prices live in the price list (price_list_service_item); the demo has none."""
    assert not {
        "price_per_donum_kurus",
        "minimum_fee_kurus",
        "vat_rate_bp",
        "price_is_draft",
    } & set(dataset.SERVICE_TYPE)
    assert dataset.SERVICE_SEASON == (3, 1, 6, 30)
    t = dataset.SERVICE_TYPE
    assert (t["season_start_month"], t["season_start_day"]) == dataset.SERVICE_SEASON[:2]
    assert (t["season_end_month"], t["season_end_day"]) == dataset.SERVICE_SEASON[2:]
    assert dataset.DEMO_SPECIES == "antep_fistigi"


def test_service_job_timeline(ds):
    """Requested in season after B's inventory, done before B's scan, paid after."""
    (job,) = dataset.SERVICE_JOBS
    inv, scan = ds.visit("B-INV26"), ds.visit("B-SCN26")
    t = dataset.SERVICE_TYPE
    day = job.requested_at.date()
    assert (t["season_start_month"], t["season_start_day"]) <= (day.month, day.day)
    assert (day.month, day.day) <= (t["season_end_month"], t["season_end_day"])
    assert inv.published_at < job.requested_at < job.scheduled_at < job.work_start < job.done_at
    assert job.done_at < scan.start
    assert job.scheduled_date == job.completed_on == job.work_start.date().isoformat()
    assert job.completed_on <= job.payment_on < TODAY.date().isoformat()
    # H37: within the withdrawal period only on the owner's early-performance request.
    assert job.early_performance or (job.work_start - job.requested_at).days >= 15
    assert all(job.work_start <= p.time <= job.done_at for p in job.photos)
    assert [p.phase for p in job.photos] == ["before", "after"]
    # Unpriced: ops entered the amount (3.000 TL, VAT included) when scheduling.
    assert job.quote_total_kurus == 300000
    assert (job.id, job.request_id) == (ids.B_MOWING_2026, ids.B_MOWING_2026_REQUEST)
    assert ds.tour()["service_request_id"] == ids.B_MOWING_2026_REQUEST
    assert dataset.WEED_HEIGHTS["B-SCN26"] == "short" and dataset.WEED_HEIGHTS["A-SCN26"] == "tall"


def test_winter_scans_lie_between_the_summers(ds):
    """Version 6: two winter scans of parcel A, January and February 2026: A 2026 summer
    stays the newest visit of the parcel and the tour's visit."""
    w1, w2 = ds.visit("A-WIN26"), ds.visit("A-PRN26")
    a25, a26 = ds.visit("A-SCN25"), ds.visit("A-SCN26")
    assert a25.start < w1.start < w2.start < a26.start
    assert (w1.season, w2.season) == ("winter", "winter")
    assert [v.key for v in ds.winter_scans()] == ["A-WIN26", "A-PRN26"]
    assert max(v.start for v in ds.visits if v.parcel.key == "A") == a26.start
    assert ds.tour()["session_id"] == a26.id and ds.tour()["previous_session_id"] == a25.id
    # The aisles of the 2025 summer scan (time travel keeps the spot); previews only.
    assert w1.aisles == a25.aisles and not w1.full_variants and not w2.full_variants
    # The portal's year-before window still finds A 2025 for A 2026 (300-430 days),
    # and a winter visit is not in it.
    assert not 300 <= (a26.start - w2.start).days <= 430


def test_pruning_plan(ds):
    """Most productive and old trees get 2-4 cuts, some none; the expert's pruning
    status follows: not done before the pruning, done or partial after it."""
    trees = ds.trees["A"]
    cuts = {t.code: dataset.pruning_cuts(t) for t in trees}
    grown = [t for t in trees if t.age_class in ("productive", "old")]
    assert sum(cuts[t.code] >= 2 for t in grown) >= 0.75 * len(grown)
    assert 3 <= sum(cuts[t.code] == 0 for t in grown) <= 15
    assert cuts["S4-3"] == 0 and cuts["S3-11"] == 0
    assert all(c <= 4 for c in cuts.values())
    w1, w2 = ds.visit("A-WIN26"), ds.visit("A-PRN26")
    for t in trees:
        before = dataset.tree_values(w1, t, ds.classes(w1)[t.code])
        after = dataset.tree_values(w2, t, ds.classes(w2)[t.code])
        assert before["pruning_status"] == "not_done"
        assert after["pruning_status"] == dataset.pruning_status(cuts[t.code])
    assert ds.classes(w1)["S3-6"] == "healthy" and ds.classes(w1)["S4-3"] == "problem"
    assert all(c != "absent" for c in ds.classes(w2).values())


def test_the_2026_scan_of_a_walks_the_full_grid(ds):
    """Version 8 (docs/MVP.md, Modül 3): every aisle along the rows, then every cross
    corridor between the tree columns, a frame every ~3.5 m, ends included; crossings
    already photographed from an aisle are not taken twice; 4K on four aisles."""
    v = ds.visit("A-SCN26")
    p = v.parcel
    assert len(v.aisles) == p.rows + 1 and len(v.cross) == p.positions + 1
    frames = v.frames
    assert 240 <= len(frames) <= 270
    # Both directions: headings along the rows and across them.
    rel = [(f.heading_deg - p.row_azimuth_deg) % 180 for f in frames]
    assert sum(min(r, 180 - r) < 10 for r in rel) > 120
    assert sum(abs(r - 90) < 10 for r in rel) > 80
    steps = [
        math.hypot(a.x - b.x, a.y - b.y)
        for a, b in zip(frames, frames[1:], strict=False)
        if abs(a.y - b.y) < 1.5
    ]
    assert 2.5 < float(np.median(steps)) < 4.5
    # No two frames at the same spot.
    pts = np.array([(f.x, f.y) for f in frames])
    d = np.hypot(*(pts[:, None, :] - pts[None, :, :]).transpose(2, 0, 1))
    d[np.diag_indices(len(pts))] = np.inf
    assert d.min() > 0.5
    full = [f for f in frames if "full" in f.variants]
    assert 40 <= len(full) <= 48 and all("preview" in f.variants for f in frames)
    assert dataset.CAMERA_HEIGHT_M == 1.6


def test_parcel_a_lies_on_its_real_place():
    """Version 11 (owner decision of 2 December 2026): parcel A's boundary is the owner's
    survey of Mestaatto, within centimetres; the tree block lies inside it; B is made up,
    0.5 km away."""
    from orchados_pipeline.geo import LocalFrame

    survey = [
        (36.80644864439667, 37.79906967816035),
        (36.80684258663574, 37.80004732665955),
        (36.80730127008958, 37.79977375446728),
        (36.80692913816769, 37.79879351184286),
    ]
    a, b = dataset.PARCEL_A, dataset.PARCEL_B
    frame = LocalFrame(*survey[0])
    for (x, y), (lat, lon) in zip(a.boundary, survey, strict=True):
        e0, n0 = frame.to_en(lat, lon)
        e1, n1 = frame.to_en(*a.to_latlon(x, y))
        assert math.hypot(float(e1 - e0), float(n1 - n0)) < 0.1
    xs, ys = [p[0] for p in a.boundary], [p[1] for p in a.boundary]
    assert max(xs[0], xs[3]) < 0 and min(xs[1], xs[2]) > a.length_m
    assert max(ys[0], ys[1]) < 0 and min(ys[2], ys[3]) > a.width_m
    e, n = LocalFrame(a.origin_lat, a.origin_lon).to_en(b.origin_lat, b.origin_lon)
    assert 450 < math.hypot(float(e), float(n)) < 560


def test_multi_service_jobs_hang_together():
    """Version 13 (docs/demo-turu.md §8.2): the other services' jobs are done, unpriced,
    inside their seasons, after the withdrawal period unless early performance was
    asked, the rental inside 07.00-19.00, the prescription valid on the job day, and the
    harvest helper after the spraying's pre-harvest interval."""
    from datetime import date, timedelta

    jobs = {j.service.code: j for j in dataset.ROBOT_JOBS}
    assert set(jobs) == {"spraying", "tree_tillage", "harvest_helper"}
    numbers = [j.number for j in dataset.ALL_SERVICE_JOBS]
    assert numbers == [f"H-2026-{n:06d}" for n in range(1, len(numbers) + 1)]
    for j in dataset.ROBOT_JOBS:
        assert j.version == dataset.MULTI_SERVICE_VERSION and j.robot_model_id is None
        assert j.requested_at < j.scheduled_at < j.mission.dispatched_at
        assert j.mission.dispatched_at <= j.mission.accepted_at < j.mission.finished_at
        assert j.mission.finished_at <= j.done_at
        assert {p.phase for p in j.photos} == {"before", "after"}
        sm, sd, em, ed = j.service.season
        md = (j.requested_at.month, j.requested_at.day)
        assert (
            (sm, sd) <= md <= (em, ed) if (sm, sd) <= (em, ed) else md >= (sm, sd) or md <= (em, ed)
        )
        day = date.fromisoformat(j.scheduled_date)
        earliest = j.requested_at.date() + timedelta(days=1 if j.early_performance else 15)
        assert day >= earliest
    rental = jobs["harvest_helper"]
    start, end = rental.rental
    assert (start + timedelta(hours=3)).hour >= 7 and (end + timedelta(hours=3)).hour <= 19
    params = dict(rental.params)
    assert params["date"] == rental.scheduled_date
    assert (params["start"], params["end"]) == ("07:00", "13:00")
    spray = jobs["spraying"]
    x = spray.prescription
    assert "ÖRNEK" in x.product_name and x.registration_no.startswith("DEMO")
    prescribed = date.fromisoformat(x.prescribed_on)
    assert prescribed + timedelta(days=x.valid_days) >= date.fromisoformat(spray.completed_on)
    assert x.submitted_at < x.reviewed_at < x.received_at < x.prepared_at
    assert x.prepared_at < spray.mission.accepted_at < x.returned_at
    phi_end = spray.mission.finished_at + timedelta(days=x.phi_days)
    assert phi_end < start
    till = jobs["tree_tillage"]
    assert dict(till.params)["excluded_rows"] == (2, 3, 4)
    assert [c for c, _r in till.mission.skipped] == ["S1-5"]
    assert {r for _c, r in till.mission.skipped} <= {"obstacle", "trunk_not_found", "soil_hard"}


def test_multi_service_catalogue_is_unpriced_and_robotless():
    """The other services' cards: unpriced, no robot model (MARABA-I mows)."""
    assert [c.code for c in dataset.CATALOG] == [
        "weed_mowing",
        "spraying",
        "tree_tillage",
        "harvest_helper",
    ]
    for c in dataset.CATALOG[1:]:
        assert c.row["param_schema"]["schema"] == "orchados.params/1"
        assert c.row["recommend_from_weed_height"] is None
        assert c.season == (
            c.row["season_start_month"],
            c.row["season_start_day"],
            c.row["season_end_month"],
            c.row["season_end_day"],
        )
        assert "MARABA" not in c.row["description"]
