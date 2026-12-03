"""Demo satellite rows (İP21, dataset version 9): deterministic, coarse, synthetic."""

from datetime import date

from orchados_pipeline.demo import dataset, satellite, sqlgen
from orchados_pipeline.demo.loader import insert_counts


def test_payload_is_the_same_every_time_and_says_synthetic():
    p = satellite.payload()
    assert p == satellite.payload()
    obs = p["observations"]
    assert len(obs) == 2 * 5 and {o["source"] for o in obs} == {"synthetic"}
    assert all(o["cell_size_m"] == 10 and o["pixel_count"] == len(o["cells"]) for o in obs)
    assert all(o["ndvi_p10"] <= o["ndvi_median"] <= o["ndvi_p90"] for o in obs)
    newest = max(v.published_at for v in dataset.load().visits if v.published_at).date()
    assert all(date.fromisoformat(o["observed_at"][:10]) < newest for o in obs)


def test_spring_is_above_summer_and_patchy():
    for parcel in dataset.PARCELS:
        summer = satellite.observation(parcel, satellite.SUMMER[0])
        spring = satellite.observation(parcel, satellite.SPRING[1])
        rise = [c[2] - summer["ndvi_median"] for c in spring["cells"]]
        assert min(rise) < 0.10 < 0.15 < max(rise)


def test_the_step_comes_after_the_registry():
    steps = sqlgen.STEPS
    assert steps.index("satellite") > steps.index("registry")


def test_insert_counts_read_the_record_satellite_result():
    out = f'{sqlgen.SATELLITE_MARK}{{"inserted": 10, "skipped": 0}}\n'
    assert insert_counts(out) == {"public.satellite_observation": 10}


def test_verify_accepts_real_weed_layer_on_the_real_place():
    from orchados_pipeline.demo.verify import weed_problems

    cells = [[37.0, 36.0, 1], [37.0, 36.0, 2], [37.0, 36.0, 3]]
    real_a = {"source": "sentinel2_l2a", "cells": cells}
    synthetic = {"source": "synthetic", "cells": cells}
    assert weed_problems({"weed_layers": {"A": real_a, "B": synthetic}}) == []
    found = weed_problems({"weed_layers": {"A": synthetic, "B": real_a}})
    assert found == ["weed layer B: sentinel2_l2a, levels [1, 2, 3]"]
