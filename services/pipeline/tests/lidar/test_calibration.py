"""The LiDAR lever arm from the kit's calibration record (lidar/calibration.py)."""

from __future__ import annotations

import json

import pytest

from orchados_pipeline.lidar.calibration import (
    CalibrationError,
    fetch_calibration,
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
