"""Hand-made scene folders for the scenario tests.

A scene folder holds scene.json (the shared SceneManifest model) and a minimal
Gazebo export that follows the naming contract of docs/arayuzler.md
"Simülasyon sahneleri". Nothing here imports the scene exporter (Track S).
"""

from __future__ import annotations

from pathlib import Path

import pytest

from orchados_pipeline.models import Producer
from orchados_pipeline.sim import GAZEBO_DIR, GROUND_MODEL, PROBE_MODEL, TREES_MODEL, WORLD_FILE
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
    write_scene,
)

SLOPE_X = 0.02  # ground z = SLOPE_X * x in the fixture's ground mesh


def _ground_obj(path: Path, width: float, height: float, cell: float = 1.0) -> None:
    nx, ny = int(round(width / cell)) + 1, int(round(height / cell)) + 1
    lines = ["o ground"]
    for j in range(ny):
        for i in range(nx):
            x, y = i * cell, j * cell
            lines.append(f"v {x:.6f} {y:.6f} {SLOPE_X * x:.6f}")
    for j in range(ny - 1):
        for i in range(nx - 1):
            a = j * nx + i + 1
            b, c, d = a + 1, a + nx + 1, a + nx
            lines += [f"f {a} {b} {c}", f"f {a} {c} {d}"]
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def _model(folder: Path, name: str, body: str) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "model.config").write_text(
        f"<?xml version='1.0'?>\n<model><name>{name}</name><sdf version='1.10'>model.sdf"
        "</sdf></model>\n",
        encoding="utf-8",
    )
    (folder / "model.sdf").write_text(
        f"<?xml version='1.0'?>\n<sdf version='1.10'><model name='{name}'>{body}</model></sdf>\n",
        encoding="utf-8",
    )


WORLD_SDF = """<?xml version="1.0"?>
<sdf version="1.10">
  <world name="orchard">
    <physics name="dart_1ms" type="dart"><max_step_size>0.001</max_step_size></physics>
    <light type="directional" name="sun">
      <cast_shadows>true</cast_shadows>
      <direction>0.3 0.3 -0.9</direction>
    </light>
    <include><uri>model://{ground}</uri></include>
    <include><uri>model://orchard_trees</uri></include>
    <include><uri>model://probe_robot</uri><pose>1 1 0.1 0 0 0</pose></include>
  </world>
</sdf>
"""


def make_scene_dir(
    root: Path,
    *,
    width: float = 24.0,
    height: float = 16.0,
    spacing: float = 8.0,
    rows: int = 2,
    cols: int = 3,
    season: str = "summer",
    kind: str = "scan",
    state: str = "dry",
    boundary: bool = True,
    entry: tuple[float, float] | None = (0.0, 8.0),
    no_go: list | None = None,
) -> Path:
    """Scene folder: trees on a grid starting at (spacing/2, spacing/2), boundary = extent."""
    root.mkdir(parents=True, exist_ok=True)
    trees = []
    for r in range(rows):
        for c in range(cols):
            x, y = spacing / 2 + c * spacing, spacing / 2 + r * spacing
            tid = f"t-r{r + 1}-p{c + 1}"
            trees.append(
                SceneTree(
                    tree_id=tid,
                    slot_code=f"S{r + 1}-{c + 1}",
                    x=x,
                    y=y,
                    z=SLOPE_X * x,
                    trunk=Trunk(radius_m=0.1, height_m=0.7, source="cloud"),
                    crown=Crown(
                        mesh=f"crowns/{tid}.obj", diameter_m=4.0, height_m=4.2, kind="hull"
                    ),
                )
            )
    ring = [(0.0, 0.0), (width, 0.0), (width, height), (0.0, height)]
    scene = SceneManifest(
        scene_id="fixture0000000001",
        method="sim-scene-v1",
        producer=Producer(
            pipeline="orchados-pipeline", version="test", params_hash="0", stage="sim_export"
        ),
        source=SceneSource(
            kind=kind,
            session_id="00000000-0000-4000-8000-0000000000a1",
            parcel_id="00000000-0000-4000-8000-0000000000b1",
            registration_method="synthetic",
            scan_date="2026-07-10",
            derived_seed=7 if kind == "derived" else None,
            distributions_version="distributions-v0" if kind == "derived" else None,
        ),
        season=season,
        extent=Extent(min_x=0.0, min_y=0.0, max_x=width, max_y=height),
        ground=Ground(
            meshes={
                "dry": f"{GAZEBO_DIR}/models/{GROUND_MODEL['dry']}/meshes/ground.obj",
                "wet": f"{GAZEBO_DIR}/models/{GROUND_MODEL['wet']}/meshes/ground.obj",
            },
            cell_m=1.0,
            z_min=0.0,
            z_max=SLOPE_X * width,
            surface_class="kirac_tasli",
        ),
        trees=trees,
        labels=Labels(
            boundary=ring if boundary else None,
            no_go=no_go or [],
            entry=entry,
            row_azimuth_deg=90.0,
        ),
        materials_version="materials-v0",
        materials_calibrated=False,
        sun=Sun(time_utc="2026-07-10T06:00:00Z", azimuth_deg=95.0, elevation_deg=40.0),
        formats=["sdf"],
    )
    write_scene(scene, root / "scene.json")
    gz = root / GAZEBO_DIR
    for name in GROUND_MODEL.values():
        _ground_obj(gz / "models" / name / "meshes" / "ground.obj", width, height)
        _model(
            gz / "models" / name,
            name,
            "<static>true</static><link name='link'><collision name='collision'><geometry>"
            "<mesh><uri>meshes/ground.obj</uri></mesh></geometry></collision></link>",
        )
    _model(gz / "models" / TREES_MODEL, TREES_MODEL, "<static>true</static>")
    _model(gz / "models" / PROBE_MODEL, PROBE_MODEL, "<link name='chassis'/>")
    (gz / WORLD_FILE).write_text(WORLD_SDF.format(ground=GROUND_MODEL[state]), encoding="utf-8")
    return root


@pytest.fixture
def scene_dir(tmp_path: Path) -> Path:
    return make_scene_dir(tmp_path / "scene")
