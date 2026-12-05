from __future__ import annotations

import numpy as np
import pytest

from orchados_pipeline import PIPELINE_NAME, __version__
from orchados_pipeline.models import Producer
from orchados_pipeline.sim.mesh import convex_hull, grid_mesh
from orchados_pipeline.sim.scene import (
    Crown,
    Extent,
    Ground,
    Labels,
    SceneManifest,
    SceneSource,
    SceneTree,
    Sun,
    Trunk,
)


def make_tiny_scene():
    """A hand-made 12 x 8 m scene: two trees (t2 without crown), a gentle slope."""
    z = np.fromfunction(lambda j, i: 0.01 * i, (17, 25))
    ground = grid_mesh(z, 0.0, 0.0, 0.5)
    rng = np.random.default_rng(0)
    blob = rng.normal(0, 1, (200, 3)) * [0.8, 0.8, 0.5] + [0, 0, 1.6]
    crowns = {"t1": convex_hull(blob)}
    mesh_dir = "gazebo/models/orchard_trees/meshes"
    trees = [
        SceneTree(
            tree_id="t1",
            slot_code="S1-1",
            x=4.0,
            y=4.0,
            z=0.08,
            trunk=Trunk(radius_m=0.1, height_m=0.7, source="cloud"),
            crown=Crown(mesh=f"{mesh_dir}/tree_t1.obj", diameter_m=1.6, height_m=2.5, kind="hull"),
        ),
        SceneTree(
            tree_id="t2",
            slot_code="S1-2",
            x=9.0,
            y=4.0,
            z=0.18,
            trunk=Trunk(radius_m=0.08, height_m=0.6, source="default"),
            crown=None,
        ),
    ]
    scene = SceneManifest(
        scene_id="0123456789abcdef",
        method="sim-scene-v1",
        producer=Producer(pipeline=PIPELINE_NAME, version=__version__, params_hash="x", stage="t"),
        source=SceneSource(
            kind="scan", session_id="s", parcel_id="p", registration_method="synthetic"
        ),
        season="summer",
        extent=Extent(min_x=0.0, min_y=0.0, max_x=12.0, max_y=8.0),
        ground=Ground(
            meshes={
                "dry": "gazebo/models/orchard_ground_dry/meshes/ground.obj",
                "wet": "gazebo/models/orchard_ground_wet/meshes/ground.obj",
            },
            cell_m=0.5,
            z_min=0.0,
            z_max=0.24,
            surface_class="kirac_tasli",
        ),
        trees=trees,
        labels=Labels(entry=(1.0, 4.0), row_azimuth_deg=90.0),
        materials_version="materials-v0",
        materials_calibrated=False,
        sun=Sun(time_utc="2026-06-21T09:00:00Z", azimuth_deg=150.78, elevation_deg=74.7),
        formats=["sdf"],
    )
    return scene, {"dry": ground, "wet": ground}, crowns


@pytest.fixture
def tiny_scene():
    return make_tiny_scene()
