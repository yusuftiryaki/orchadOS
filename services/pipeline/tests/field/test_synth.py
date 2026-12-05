import json
from collections import Counter

import numpy as np
from mcap.reader import make_reader

from orchados_pipeline.field.models import FieldTruth, load_robot, write_robot
from orchados_pipeline.field.synth import write_field_session
from orchados_pipeline.models import Trajectory, read_model

from .conftest import small_params


def test_profile_loads_by_name_and_by_path(tmp_path):
    r = load_robot("maraba-i")
    assert r.robot_model == "maraba-i"
    assert (r.mass_kg, r.wheel_radius_m, r.wheel_separation_m) == (15.0, 0.0825, 0.5)
    assert (r.drivetrain_efficiency, r.idle_power_w) == (0.6, 15.0)
    assert any("guess" in n for n in r.notes)
    p = write_robot(r.model_copy(update={"mass_kg": 20.0}), tmp_path / "heavy.json")
    assert load_robot(str(p)).mass_kg == 20.0
    try:
        load_robot("no-such-robot")
    except ValueError as exc:
        assert "maraba-i" in str(exc)
    else:
        raise AssertionError("unknown robot accepted")


def _topic_times(mcap_path):
    times: dict[str, list[int]] = {}
    with open(mcap_path, "rb") as f:
        r = make_reader(f)
        types = {}
        for schema, channel, message in r.iter_messages():
            times.setdefault(channel.topic, []).append(message.log_time)
            types[channel.topic] = schema.name
    return times, types


def test_session_topics_rates_and_truth(field_session):
    bag = field_session / "lidar/raw/bag/field_0.mcap"
    times, types = _topic_times(bag)
    assert types == {
        "/maraba/wheel_state": "sensor_msgs/msg/JointState",
        "/cmd_vel": "geometry_msgs/msg/Twist",
        "/battery_state": "sensor_msgs/msg/BatteryState",
        "/imu/data_raw": "sensor_msgs/msg/Imu",
        "/maraba/events": "std_msgs/msg/String",
    }
    for topic, hz in [
        ("/imu/data_raw", 100),
        ("/maraba/wheel_state", 50),
        ("/battery_state", 10),
        ("/cmd_vel", 10),
    ]:
        t = np.asarray(times[topic]) / 1e9
        rate = (len(t) - 1) / (t[-1] - t[0])
        assert abs(rate - hz) / hz < 0.1, (topic, rate)
    assert len(times["/maraba/events"]) == 2  # jam start and end

    truth = read_model(FieldTruth, field_session / "field_truth.json")
    assert {z.zone.surface for z in truth.zones} == {"kirac_tasli", "surulmus"}
    t = {z.zone.surface: z.truth for z in truth.zones}
    assert t["kirac_tasli"].slip_at_nominal == 0.03 and t["surulmus"].rolling_resistance == 0.15
    assert len(truth.jams) == 1 and truth.jams[0].duration_s == 5.0
    assert truth.jams[0].x > 20  # in the surulmus zone

    traj = read_model(
        Trajectory, field_session.parent / "field-run.processed/synthetic-ppk/trajectory.json"
    )
    assert traj.source == "rtklib_pos" and traj.ppk_status == "ppk"
    assert {p.quality for p in traj.points} == {"fix"}
    g = np.asarray([p.gps_time_ns for p in traj.points]) / 1e9
    assert abs(1 / np.median(np.diff(g)) - 5.0) < 0.01
    from orchados_pipeline.geo import LocalFrame

    frame = LocalFrame(*truth.origin[:2])
    e, n = frame.to_en([p.lat for p in traj.points], [p.lon for p in traj.points])
    assert e.min() > 0 and e.max() < 40 and n.min() > 0 and n.max() < 30

    zones = json.loads((field_session / "surfaces.geojson").read_text())
    assert Counter(f["properties"]["surface"] for f in zones["features"]) == {
        "kirac_tasli": 1,
        "surulmus": 1,
    }


def test_same_seed_same_bytes(tmp_path, robot):
    a = write_field_session(tmp_path / "a", small_params(), robot)
    b = write_field_session(tmp_path / "b", small_params(), robot)
    c = write_field_session(tmp_path / "c", small_params(seed=1), robot)
    bag = "lidar/raw/bag/field_0.mcap"
    assert (a / bag).read_bytes() == (b / bag).read_bytes()
    assert (a / bag).read_bytes() != (c / bag).read_bytes()
