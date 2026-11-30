"""The LiDAR lever arm from the kit's calibration record (lidar/calibration.py)."""

from __future__ import annotations

import json

import pytest

from orchados_pipeline.lidar.calibration import (
    CalibrationError,
    fetch_calibration,
    find_calibration,
    lever_arm_of,
    read_calibration_file,
    resolve_lever_arm,
)
from orchados_pipeline.lidar.frontend.fake import FakeFrontend
from orchados_pipeline.lidar.models import RegistrationParams
from orchados_pipeline.lidar.registration import RegistrationError, run
from orchados_pipeline.lidar.synth_moving import CALIBRATION_ID

from .conftest import link_session

DEFAULT = RegistrationParams().lever_arm_m


def _row(value, **extra):
    return {"id": "cal-1", "version": "v2", "extrinsics": {"lidar_to_antenna_m": value}, **extra}


# --- the record ------------------------------------------------------------------------


def test_lever_arm_of_a_record():
    assert lever_arm_of(_row([0.02, -0.01, 1.12])) == (0.02, -0.01, 1.12)
    assert lever_arm_of(_row([0, 0, 1])) == (0.0, 0.0, 1.0)


@pytest.mark.parametrize(
    "row",
    [
        {"id": "cal-1"},
        {"id": "cal-1", "extrinsics": None},
        {"id": "cal-1", "extrinsics": {"camera_to_antenna_m": [0, 0, 0.15]}},
    ],
)
def test_record_without_a_lever_arm(row):
    assert lever_arm_of(row) is None


@pytest.mark.parametrize(
    "value",
    [
        [0, 1.1],  # two numbers
        [0, 0, 1.1, 0],
        [0, 0, "1.1"],
        [0, 0, True],
        [0, 0, float("nan")],
        {"z": 1.1},
        [0, 0, 1100],  # millimetres
        [0, 0, 0.01],  # too short to be the kit
    ],
)
def test_malformed_lever_arm_is_an_error(value):
    with pytest.raises(CalibrationError, match="lidar_to_antenna_m"):
        lever_arm_of(_row(value))


def test_extrinsics_not_an_object():
    with pytest.raises(CalibrationError, match="extrinsics"):
        lever_arm_of({"id": "cal-1", "extrinsics": [0, 0, 1.1]})


def test_resolve_prefers_the_record():
    lever = resolve_lever_arm(_row([0.0, 0.05, 1.08]), DEFAULT)
    assert lever.value == (0.0, 0.05, 1.08)
    assert lever.source == "calibration"
    assert (lever.calibration_id, lever.calibration_version) == ("cal-1", "v2")
    assert lever.note is None


def test_resolve_falls_back_to_the_default_with_a_note():
    lever = resolve_lever_arm(None, DEFAULT)
    assert lever.value == DEFAULT and lever.source == "default"
    assert lever.calibration_id is None
    assert lever.note == "no calibration record; default lever arm (0, 0, 1.1) m"
    lever = resolve_lever_arm({"id": "cal-1", "extrinsics": {}}, DEFAULT)
    assert lever.source == "default" and lever.calibration_id == "cal-1"
    assert lever.note.startswith("calibration cal-1 has no extrinsics.lidar_to_antenna_m")


def test_calibration_file(tmp_path):
    path = tmp_path / "calibration.json"
    path.write_text(json.dumps(_row([0, 0, 1.1])))
    assert read_calibration_file(path)["id"] == "cal-1"
    path.write_text("{not json")
    with pytest.raises(CalibrationError):
        read_calibration_file(path)
    path.write_text(json.dumps({"extrinsics": {}}))
    with pytest.raises(CalibrationError, match="not a calibration record"):
        read_calibration_file(path)
    with pytest.raises(CalibrationError):
        read_calibration_file(tmp_path / "missing.json")


class FakeClient:
    def __init__(self, rows):
        self.rows = rows
        self.calls = []

    def select(self, table, params):
        self.calls.append((table, params))
        return [r for r in self.rows if f"eq.{r['id']}" == params["id"]]


def test_fetch_calibration():
    client = FakeClient([_row([0, 0, 1.1]), _row([0, 0, 1.2], id="cal-2")])
    assert fetch_calibration(client, "cal-2")["extrinsics"]["lidar_to_antenna_m"] == [0, 0, 1.2]
    table, params = client.calls[0]
    assert table == "calibration" and "extrinsics" in params["select"]
    with pytest.raises(CalibrationError, match="cal-9 not found"):
        fetch_calibration(client, "cal-9")


# --- the registration ------------------------------------------------------------------


def test_registration_uses_the_session_calibration(good_registration):
    session, truth, folder, report = good_registration
    assert report.metrics["lever_arm_source"] == "calibration"
    assert report.metrics["lever_arm_m"] == truth.lever_arm_m
    assert report.calibration_id == CALIBRATION_ID
    assert "lever_arm_default" not in report.reasons
    params = json.loads((folder / "params.json").read_text())
    assert params["lever_arm_m"] == truth.lever_arm_m
    cloud = json.loads((folder / "cloud.json").read_text())
    assert cloud["calibration_id"] == CALIBRATION_ID


def test_without_calibration_the_good_scan_goes_to_review(good_session, tmp_path):
    src, _ = good_session
    session = link_session(src, tmp_path / "s", calibration=False)
    folder, report = run(session, frontend=FakeFrontend())
    assert report.verdict == "review"
    assert report.reasons == ["lever_arm_default"]
    assert report.metrics["lever_arm_source"] == "default"
    assert report.metrics["lever_arm_m"] == list(DEFAULT)
    assert any("default lever arm" in n for n in report.notes)
    # session.json still names its calibration; the cloud keeps that id.
    assert report.calibration_id == CALIBRATION_ID


def test_given_calibration_replaces_the_session_one(small_ppk, tmp_path):
    src, _ = small_ppk
    session = link_session(src, tmp_path / "s")
    _, own = run(session, frontend=FakeFrontend())
    row = {"id": CALIBRATION_ID, "extrinsics": {"lidar_to_antenna_m": [0.0, 0.0, 1.15]}}
    folder, report = run(session, frontend=FakeFrontend(), calibration=row)
    assert report.metrics["lever_arm_m"] == [0.0, 0.0, 1.15]
    assert json.loads((folder / "params.json").read_text())["lever_arm_m"] == [0.0, 0.0, 1.15]
    # The lever arm is part of the parameters: another lever arm, another hash.
    assert report.params_hash != own.params_hash
    _, none = run(session, frontend=FakeFrontend(), calibration=None)
    assert none.metrics["lever_arm_source"] == "default"


def test_calibration_of_another_session_is_an_error(small_ppk, tmp_path):
    src, _ = small_ppk
    session = link_session(src, tmp_path / "s")
    row = {"id": "another", "extrinsics": {"lidar_to_antenna_m": [0, 0, 1.1]}}
    with pytest.raises(RegistrationError, match="session.json names calibration"):
        run(session, frontend=FakeFrontend(), calibration=row)


def test_malformed_calibration_is_an_error(small_ppk, tmp_path):
    src, _ = small_ppk
    session = link_session(src, tmp_path / "s")
    row = {"id": CALIBRATION_ID, "extrinsics": {"lidar_to_antenna_m": [0, 0, 1100]}}
    with pytest.raises(RegistrationError, match="lidar_to_antenna_m"):
        run(session, frontend=FakeFrontend(), calibration=row)


# --- finding the record by the session's kit and date ----------------------------------

ORG = "11111111-1111-4111-8111-111111111111"
SID = "22222222-2222-4222-8222-222222222222"
KIT1 = "33333333-3333-4333-8333-333333333331"
KIT2 = "33333333-3333-4333-8333-333333333332"


class Db:
    """A fake PostgREST client for the filters find_calibration uses."""

    def __init__(self, **tables):
        self.tables = tables
        self.calls: list[tuple[str, dict]] = []

    @staticmethod
    def _match(row, key, cond):
        if key == "or":  # (valid_to.is.null,valid_to.gt.T)
            return any(
                Db._match(row, c.split(".", 1)[0], c.split(".", 1)[1])
                for c in cond.strip("()").split(",")
            )
        op, _, value = cond.partition(".")
        have = row.get(key)
        if op == "eq":
            return have == value
        if op == "is":
            return have is None
        if op == "lte":
            return have is not None and have <= value
        if op == "gt":
            return have is not None and have > value
        raise AssertionError(cond)

    def select(self, table, params):
        self.calls.append((table, params))
        rows = [
            r
            for r in self.tables.get(table, [])
            if all(self._match(r, k, v) for k, v in params.items() if k not in ("select", "order"))
        ]
        if params.get("order", "").startswith("valid_from.desc"):
            rows.sort(key=lambda r: r["valid_from"], reverse=True)
        return rows


def _cal(cid, valid_from, valid_to=None, rig=KIT1, sensor=None):
    return {
        "id": cid,
        "org_id": ORG,
        "rig_id": rig,
        "sensor_id": sensor,
        "version": cid,
        "extrinsics": {"lidar_to_antenna_m": [0.0, 0.0, 1.1]},
        "valid_from": valid_from,
        "valid_to": valid_to,
    }


def _session_dir(tmp_path, start="2026-11-21T09:30:00.000Z"):
    (tmp_path / "gnss").mkdir(parents=True, exist_ok=True)
    (tmp_path / "gnss" / "session.json").write_text(
        json.dumps({"start": {"utc": start}} if start else {"start": None})
    )
    return tmp_path


def _db(**over):
    tables = {
        "session": [{"id": SID, "org_id": ORG, "rig_id": None, "started_at": None}],
        "rig": [{"id": KIT1, "org_id": ORG, "name": "kit-01"}],
        "calibration": [
            _cal("v1", "2026-10-01T00:00:00Z", "2026-11-15T00:00:00Z"),
            _cal("v2", "2026-11-15T00:00:00Z"),
            _cal("cam", "2026-11-15T00:00:00Z", sensor="cam-1"),
        ],
    }
    tables.update(over)
    return Db(**tables)


def test_find_takes_the_record_valid_at_the_session_start(tmp_path):
    row, msg = find_calibration(_db(), _session_dir(tmp_path), {"session_id": SID})
    assert row["id"] == "v2"
    assert msg == "calibration v2 (v2) of kit kit-01, valid at 2026-11-21T09:30:00Z"


def test_find_uses_the_date_not_the_newest(tmp_path):
    session = _session_dir(tmp_path, "2026-11-01T08:00:00Z")
    row, _ = find_calibration(_db(), session, {"session_id": SID})
    assert row["id"] == "v1"  # v2 starts later; valid_to is exclusive
    other = tmp_path / "b"
    other.mkdir()
    row, _ = find_calibration(
        _db(), _session_dir(other, "2026-11-15T00:00:00Z"), {"session_id": SID}
    )
    assert row["id"] == "v2"


def test_find_overlapping_records_take_the_newest(tmp_path):
    cals = [_cal("v1", "2026-10-01T00:00:00Z"), _cal("v2", "2026-11-15T00:00:00Z")]
    row, msg = find_calibration(_db(calibration=cals), _session_dir(tmp_path), {"session_id": SID})
    assert row["id"] == "v2"
    assert "2 records valid at once" in msg


def test_find_kit_by_name_or_id_from_session_json(tmp_path):
    rigs = [
        {"id": KIT1, "org_id": ORG, "name": "kit-01"},
        {"id": KIT2, "org_id": ORG, "name": "kit-02"},
    ]
    cals = [_cal("a", "2026-11-01T00:00:00Z"), _cal("b", "2026-11-01T00:00:00Z", rig=KIT2)]
    session = _session_dir(tmp_path)
    for ref, want in (("kit-02", "b"), (KIT1, "a")):
        row, _ = find_calibration(
            _db(rig=rigs, calibration=cals), session, {"session_id": SID, "rig_id": ref}
        )
        assert row["id"] == want
    # Two kits and no reference: no guess.
    row, msg = find_calibration(_db(rig=rigs, calibration=cals), session, {"session_id": SID})
    assert row is None
    assert msg == "the organisation has 2 kits and the session names none (rig_id)"


def test_find_kit_from_the_database_session(tmp_path):
    rigs = [
        {"id": KIT1, "org_id": ORG, "name": "kit-01"},
        {"id": KIT2, "org_id": ORG, "name": "kit-02"},
    ]
    cals = [_cal("a", "2026-11-01T00:00:00Z"), _cal("b", "2026-11-01T00:00:00Z", rig=KIT2)]
    sessions = [{"id": SID, "org_id": ORG, "rig_id": KIT2, "started_at": None}]
    db = _db(rig=rigs, calibration=cals, session=sessions)
    row, _ = find_calibration(db, _session_dir(tmp_path), {"session_id": SID})
    assert row["id"] == "b"
    with pytest.raises(CalibrationError, match="session.json names kit kit-01"):
        find_calibration(db, _session_dir(tmp_path), {"session_id": SID, "rig_id": "kit-01"})


def test_find_unknown_kit_is_an_error(tmp_path):
    with pytest.raises(CalibrationError, match="kit kit-09 not found"):
        find_calibration(_db(), _session_dir(tmp_path), {"session_id": SID, "rig_id": "kit-09"})


def test_find_start_from_the_database_session(tmp_path):
    sessions = [
        {"id": SID, "org_id": ORG, "rig_id": None, "started_at": "2026-11-01T08:00:00+00:00"}
    ]
    row, _ = find_calibration(
        _db(session=sessions), _session_dir(tmp_path, None), {"session_id": SID}
    )
    assert row["id"] == "v1"
    row, msg = find_calibration(_db(), tmp_path, {"session_id": SID})
    assert row is None
    assert "start time unknown" in msg


def test_find_without_a_valid_record(tmp_path):
    row, msg = find_calibration(
        _db(), _session_dir(tmp_path, "2026-09-01T00:00:00Z"), {"session_id": SID}
    )
    assert row is None
    assert msg == "kit kit-01 has no rig-level calibration valid at 2026-09-01T00:00:00Z"


def test_find_session_not_in_the_database(tmp_path):
    session = _session_dir(tmp_path)
    row, msg = find_calibration(_db(session=[]), session, {"session_id": SID})
    assert row is None
    assert "names no org_id" in msg
    row, _ = find_calibration(_db(session=[]), session, {"session_id": SID, "org_id": ORG})
    assert row["id"] == "v2"
    # A session id that is not a UUID is not looked up (PostgREST would refuse it).
    db = _db()
    find_calibration(db, session, {"session_id": "S-1", "org_id": ORG})
    assert all(table != "session" for table, _ in db.calls)


# --- against the local Supabase ---------------------------------------------------------


@pytest.mark.supabase
def test_find_calibration_against_local_supabase(supabase_env, test_sessions, tmp_path):
    import uuid

    from supabase_util import ORG, PARCEL, client

    seed_rig = "d2000000-0000-4000-8000-000000000001"  # "Kit 1 pole", the org's only kit
    seed_cal = "d3000000-0000-4000-8000-000000000001"  # v1 from 2026-10-01, no lever arm
    ops = client(supabase_env, "ops")
    sid = str(uuid.uuid4())
    test_sessions.append(sid)
    ops.insert(
        "session",
        [
            {
                "id": sid,
                "org_id": ORG,
                "parcel_id": PARCEL,
                "kind": "periodic_scan",
                "status": "captured",
                "started_at": "2026-11-20T08:00:00Z",
            }
        ],
    )
    info = {"session_id": sid}

    # The seed record: found by the org's only kit and the date, but has no lever arm.
    row, msg = find_calibration(ops, _session_dir(tmp_path / "a"), info)
    assert row["id"] == seed_cal
    assert msg == f"calibration {seed_cal} (v1) of kit Kit 1 pole, valid at 2026-11-21T09:30:00Z"
    assert resolve_lever_arm(row, DEFAULT).source == "default"

    new_cal = str(uuid.uuid4())
    ops.insert(
        "calibration",
        [
            {
                "id": new_cal,
                "org_id": ORG,
                "rig_id": seed_rig,
                "sensor_id": None,
                "version": f"test-{new_cal[:8]}",
                "extrinsics": {"lidar_to_antenna_m": [0.01, -0.02, 1.07]},
                "valid_from": "2026-11-21T00:00:00Z",
            }
        ],
    )
    try:
        # Both open-ended records are valid after the new one starts: the newest wins.
        row, msg = find_calibration(ops, _session_dir(tmp_path / "a"), info)
        assert row["id"] == new_cal and "2 records valid at once" in msg
        assert resolve_lever_arm(row, DEFAULT).value == (0.01, -0.02, 1.07)
        # By the kit's name; the start from the database session (before the new record).
        row, _ = find_calibration(
            ops, _session_dir(tmp_path / "b", None), {**info, "rig_id": "Kit 1 pole"}
        )
        assert row["id"] == seed_cal
        # The new record ends at the session's start: valid_to is exclusive.
        ops.update("calibration", {"id": f"eq.{new_cal}"}, {"valid_to": "2026-11-21T09:30:00Z"})
        row, msg = find_calibration(ops, _session_dir(tmp_path / "a"), info)
        assert row["id"] == seed_cal and "at once" not in msg
        with pytest.raises(CalibrationError, match="kit kit-09 not found"):
            find_calibration(ops, _session_dir(tmp_path / "a"), {**info, "rig_id": "kit-09"})
    finally:
        r = ops.http.delete(
            f"{ops.url}/rest/v1/calibration", params={"id": f"eq.{new_cal}"}, headers=ops._headers()
        )
        assert r.status_code < 300, r.text
