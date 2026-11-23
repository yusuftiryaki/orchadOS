from __future__ import annotations

from pathlib import Path

import pytest

from orchados_pipeline.fruit.synth import SynthConfig, make_crops_run


@pytest.fixture(scope="session")
def small_run(tmp_path_factory) -> Path:
    """1 x 3 blush plot (seed 3): 12 crops."""
    dest = tmp_path_factory.mktemp("yield") / "small"
    make_crops_run(dest, SynthConfig(rows=1, trees_per_row=3, seed=3, stage="blush"))
    return dest
