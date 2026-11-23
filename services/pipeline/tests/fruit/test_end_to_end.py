from __future__ import annotations

import json
from pathlib import Path

from orchados_pipeline.cli import main
from orchados_pipeline.fruit.estimate import load_model


def test_default_model_is_the_synthetic_prior():
    m = load_model(None)
    assert m.calibration.status == "synthetic" and m.calibration.n_trees >= 40
    assert m.cluster_mass_kg == 0.05 and m.dry_fraction is None


def test_end_to_end_synthetic(tmp_path: Path, capsys):
    run = tmp_path / "scan"
    assert main(["yield", "synth", str(run), "--seed", "1", "--stage", "blush"]) == 0
    assert main(["yield", "estimate", str(run)]) == 0
    out = capsys.readouterr().out
    assert "uncalibrated model" in out
    report = run / "yield" / "yield.json"
    assert main(["yield", "eval", str(report), str(run / "truth.json")]) == 0
    res = json.loads((run / "yield" / "eval.json").read_text())
    assert res["n_trees"] == 12
    assert abs(res["parcel_err_rel"]) <= 0.25
    assert res["parcel_in_interval"]
    assert res["log_r2"] >= 0.6
    assert res["detection_precision"] >= 0.8

    # Calibrating on the scan's own truth writes a model the estimate accepts.
    model = tmp_path / "model.json"
    args = ["yield", "calibrate", str(report), "--truth", str(run / "truth.json")]
    assert main([*args, "--out", str(model)]) == 0
    assert (
        main(
            ["yield", "estimate", str(run), "--model", str(model), "--out", str(tmp_path / "again")]
        )
        == 0
    )
    again = json.loads((tmp_path / "again" / "yield.json").read_text())
    assert again["calibration"]["status"] == "synthetic" and again["uncalibrated"]
