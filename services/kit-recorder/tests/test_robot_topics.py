"""The robot's topics (docs/arayuzler.md "Robot kaydı") in the session bag."""

import json

import pytest

from orchados_recorder.config import Config, load
from orchados_recorder.lidar import DEFAULT_ROBOT_TOPICS, BagRecorder, LidarConfig

START = "01 07 03 53 2d 31 04 50 2d 31 32"  # start_session("S-1", "P-12"), seq 7
LIDAR_TOPICS = ["/unilidar/cloud", "/unilidar/imu", "/orchados/gnss_ubx"]
ROBOT_TOPICS = [
    "/maraba/wheel_state",
    "/cmd_vel",
    "/battery_state",
    "/imu/data_raw",
    "/maraba/events",
]


def test_default_config_records_the_five_robot_topics(tmp_path):
    p = tmp_path / "recorder.toml"
    p.write_text("")
    c = load(p)
    assert c.lidar.robot_topics == ROBOT_TOPICS
    assert list(DEFAULT_ROBOT_TOPICS) == ROBOT_TOPICS
    assert Config().lidar.robot_topics == ROBOT_TOPICS


def test_bag_command_lists_lidar_then_robot_topics(tmp_path):
    cmd = BagRecorder(LidarConfig()).command(tmp_path)
    assert cmd[-8:] == LIDAR_TOPICS + ROBOT_TOPICS


def test_empty_robot_list_records_only_lidar_topics(tmp_path):
    p = tmp_path / "recorder.toml"
    p.write_text("[robot]\ntopics = []\n")
    c = load(p)
    assert c.lidar.robot_topics == []
    cmd = BagRecorder(c.lidar).command(tmp_path)
    assert cmd[-3:] == LIDAR_TOPICS
    assert not set(ROBOT_TOPICS) & set(cmd)


def test_robot_topics_from_config(tmp_path):
    p = tmp_path / "recorder.toml"
    p.write_text('[robot]\ntopics = ["/wheels", "/cmd_vel"]\n')
    cmd = BagRecorder(load(p).lidar).command(tmp_path)
    assert cmd[-5:] == LIDAR_TOPICS + ["/wheels", "/cmd_vel"]


@pytest.mark.parametrize(
    "text",
    ['[robot]\ntopics = "/cmd_vel"\n', "[robot]\ntopics = [1, 2]\n", "[robot]\ntopic = []\n"],
)
def test_bad_robot_topics_are_refused(tmp_path, text):
    p = tmp_path / "recorder.toml"
    p.write_text(text)
    with pytest.raises(ValueError):
        load(p)


def test_recording_json_lists_robot_topics(rig):
    rig.cmd(START)
    rig.run(seconds=5)
    rig.cmd("02 09")
    rec = json.loads((rig.ssd / "sessions/S-1/lidar/raw/recording.json").read_text())
    assert rec["robot_topics"] == ROBOT_TOPICS
    # The lidar topics keep their own keys; robot topics never mix into them.
    assert set(rec["topics"]) == {"points", "imu", "ubx"}
