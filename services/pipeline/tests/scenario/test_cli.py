"""`orchados-pipeline scenario ...` round trip on the fixture scene (Task Q4)."""

from __future__ import annotations

import json

import numpy as np

from orchados_pipeline.cli import main
from orchados_pipeline.scenario.models import read_scenario
from orchados_pipeline.sim.run_log import RunSamples, SimRun, write_run
from orchados_pipeline.sim.scene import read_scene

from .test_derive import _small


def test_cli_round_trip(scene_dir, tmp_path, capsys):
    out = tmp_path / "scenarios"
    assert main(["scenario", "generate", str(scene_dir), "--out", str(out)]) == 0
    assert "200 scenarios" in capsys.readouterr().out
    catalog = json.loads((out / "catalog.json").read_text())
    assert len(catalog["scenarios"]) == 200
    assert len(list((out / "scenarios").glob("*.json"))) == 200
    assert len(list((out / "worlds").glob("*/world.sdf"))) == 200

    row = next(r for r in catalog["scenarios"] if r["name"].endswith("-return"))
    scenario = read_scenario(out / row["file"])
    scene = read_scene(scene_dir)
    sx, sy = scenario.task.station
    xs = np.linspace(12.0, sx + 0.3, 200)
    run = SimRun(
        run_id="run-1",
        source="gazebo",
        robot_model="probe_robot",
        scene_id=scene.scene_id,
        scenario_id=scenario.scenario_id,
        samples=RunSamples(t_s=(np.arange(200) * 0.5).tolist(), x=xs.tolist(), y=[sy] * 200),
    )
    run_path = write_run(run, tmp_path / "run.json")
    score_path = tmp_path / "score.json"
    rc = main(
        [
            "scenario",
            "score",
            str(out / row["file"]),
            str(run_path),
            "--scene",
            str(scene_dir),
            "--out",
            str(score_path),
        ]
    )
    text = capsys.readouterr().out
    assert rc == 0, text
    body = json.loads(score_path.read_text())
    assert body["schema"] == "orchados.sim_score/1" and body["run_id"] == "run-1"
    assert ("PASS" in text) == body["passed"]

    table = tmp_path / "table.md"
    assert main(["scenario", "compare", str(score_path), str(score_path), "--out", str(table)]) == 0
    assert table.read_text().count("run-1") == 2


def test_cli_score_reports_failure_with_exit_code(scene_dir, tmp_path, capsys):
    out = tmp_path / "s"
    m = tmp_path / "m.json"
    m.write_text(json.dumps({"tasks": [{"kind": "return_to_station"}]}))
    assert (
        main(["scenario", "generate", str(scene_dir), "--matrix", str(m), "--out", str(out)]) == 0
    )
    row = json.loads((out / "catalog.json").read_text())["scenarios"][0]
    run = SimRun(
        run_id="far",
        source="gazebo",
        robot_model="probe_robot",
        samples=RunSamples(t_s=[0.0, 1.0], x=[12.0, 12.0], y=[8.0, 8.5]),
    )
    rp = write_run(run, tmp_path / "run.json")
    capsys.readouterr()
    rc = main(["scenario", "score", str(out / row["file"]), str(rp), "--scene", str(scene_dir)])
    text = capsys.readouterr().out
    assert rc == 2 and "FAIL" in text and "station_not_reached" in text


def test_cli_derive_and_stats(tmp_path, capsys):
    dist = tmp_path / "small.json"
    dist.write_text(_small().model_dump_json(by_alias=True))
    dest = tmp_path / "derived"
    assert main(["scenario", "derive", str(dest), "--seed", "4", "--distributions", str(dist)]) == 0
    assert json.loads((dest / "derived.json").read_text())["seed"] == 4
    assert (dest / "lidar" / "cloud.ply").is_file()
    dest2 = tmp_path / "derived2"
    assert (
        main(
            [
                "scenario",
                "derive",
                str(dest2),
                "--seed",
                "5",
                "--distributions",
                str(dist),
                "--winter",
            ]
        )
        == 0
    )
    assert json.loads((dest2 / "derived_layout.json").read_text())["leafy"] is False
    outd = tmp_path / "measured.json"
    assert main(["scenario", "stats", str(dest), str(dest2), "--out", str(outd)]) == 0
    assert json.loads(outd.read_text())["version"].startswith("distributions-")
