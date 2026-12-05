"""Synthetic field sessions shared by the field tests (generated once per run)."""

import pytest

from orchados_pipeline.field.models import load_robot
from orchados_pipeline.field.synth import SynthParams, write_field_session


@pytest.fixture(scope="session")
def robot():
    return load_robot("maraba-i")


@pytest.fixture(scope="session")
def field_session(tmp_path_factory, robot):
    """The default synthetic run: 40 x 30 m, two zones, one jam."""
    dest = tmp_path_factory.mktemp("field") / "field-run"
    return write_field_session(dest, SynthParams(), robot)


def small_params(**changes) -> SynthParams:
    """A 40 x 8 m run (7 lanes, jam on lane 3) for tests that edit the run."""
    base = dict(height_m=8.0, jam_xy=(30.0, 4.0))
    base.update(changes)
    return SynthParams(**base)
