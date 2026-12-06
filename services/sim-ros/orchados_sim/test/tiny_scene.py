"""A hand-made 20 x 12 m scene folder for the package's own tests.

Follows the scene contract (docs/arayuzler.md "Simülasyon sahneleri"): scene.json,
gazebo/world.sdf including ``orchard_ground_dry``, ``orchard_trees`` (links
``tree_<id>`` with ``trunk`` collisions) and ``probe_robot``. Flat ground at z = 0;
two rows of three trees along x (row azimuth 90), entry west of them.
"""

from __future__ import annotations

import json
from pathlib import Path

SCENE_ID = "5151515151515151"


def _write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def _model(folder: Path, name: str, body: str) -> None:
    _write(
        folder / "model.config",
        f"<?xml version='1.0'?><model><name>{name}</name><sdf version='1.10'>model.sdf</sdf>"
        "</model>\n",
    )
    _write(
        folder / "model.sdf",
        f"<?xml version='1.0'?>\n<sdf version='1.10'><model name='{name}'>{body}</model></sdf>\n",
    )


def make_scene(root: Path) -> Path:
    trees = []
    for r, y in enumerate((3.0, 9.0)):
        for c, x in enumerate((6.0, 10.0, 14.0)):
            trees.append(
                {
                    "tree_id": f"r{r}c{c}",
                    "x": x,
                    "y": y,
                    "z": 0.0,
                    "trunk": {"radius_m": 0.12, "height_m": 1.5, "source": "default"},
                    "crown": None,
                }
            )
    scene = {
        "schema": "orchados.sim_scene/1",
        "scene_id": SCENE_ID,
        "season": "summer",
        "georef": None,
        "extent": {"min_x": 0.0, "min_y": 0.0, "max_x": 20.0, "max_y": 12.0},
        "ground": {
            "meshes": {"dry": "gazebo/models/orchard_ground_dry/meshes/ground.obj"},
            "cell_m": 20.0,
            "z_min": 0.0,
            "z_max": 0.0,
            "surface_class": "kirac_tasli",
            "state": "dry",
        },
        "trees": trees,
        "labels": {
            "boundary": [[0, 0], [20, 0], [20, 12], [0, 12]],
            "no_go": [],
            "entry": [2.0, 6.0],
            "row_azimuth_deg": 90.0,
        },
    }
    _write(root / "scene.json", json.dumps(scene, indent=2))
    gz = root / "gazebo"
    _write(
        gz / "models/orchard_ground_dry/meshes/ground.obj",
        "o ground\nv -5 -5 0\nv 25 -5 0\nv 25 17 0\nv -5 17 0\nf 1 2 3\nf 1 3 4\n",
    )
    _model(
        gz / "models/orchard_ground_dry",
        "orchard_ground_dry",
        # A box collision (top at z = 0); the OBJ above is only for the spawn height.
        "<static>true</static><link name='ground'><pose>10 6 -0.05 0 0 0</pose>"
        "<collision name='ground'><geometry><box><size>30 22 0.1</size></box></geometry>"
        "</collision></link>",
    )
    links = "".join(
        f"<link name='tree_{t['tree_id']}'><pose>{t['x']} {t['y']} 0 0 0 0</pose>"
        "<collision name='trunk'><pose>0 0 0.75 0 0 0</pose><geometry><cylinder>"
        "<radius>0.12</radius><length>1.5</length></cylinder></geometry></collision></link>"
        for t in trees
    )
    _model(gz / "models/orchard_trees", "orchard_trees", "<static>true</static>" + links)
    _model(gz / "models/probe_robot", "probe_robot", "<link name='chassis'/>")
    _write(
        gz / "world.sdf",
        """<?xml version="1.0"?>
<sdf version="1.10">
  <world name="orchard">
    <physics name="dart_1ms" type="dart"><max_step_size>0.001</max_step_size>
      <real_time_factor>1.0</real_time_factor></physics>
    <plugin filename="gz-sim-physics-system" name="gz::sim::systems::Physics"/>
    <plugin filename="gz-sim-user-commands-system" name="gz::sim::systems::UserCommands"/>
    <plugin filename="gz-sim-scene-broadcaster-system" name="gz::sim::systems::SceneBroadcaster"/>
    <plugin filename="gz-sim-contact-system" name="gz::sim::systems::Contact"/>
    <gravity>0 0 -9.81</gravity>
    <include><uri>model://orchard_ground_dry</uri></include>
    <include><uri>model://orchard_trees</uri></include>
    <include><uri>model://probe_robot</uri><name>probe_robot</name>
      <pose>2 6 0.1 0 0 0</pose></include>
  </world>
</sdf>
""",
    )
    return root


def make_scenario(path: Path, *, time_limit_s: float = 30.0) -> Path:
    body = {
        "schema": "orchados.sim_scenario/1",
        "scenario_id": "a1a1a1a1a1a1a1a1",
        "name": "tiny-link-rtk",
        "scene_id": SCENE_ID,
        "scene_kind": "scan",
        "season": "summer",
        "variation": {
            "surface_state": "dry",
            "local_time": "09:00",
            "date": "2026-06-21",
            "gnss": "rtk_lost",
            "gnss_window_s": [12.0, 15.0],
            "link_drops": [[5.0, 8.0]],
        },
        "task": {"kind": "area_coverage", "time_limit_s": time_limit_s, "tool_width_m": 0.5},
        "scoring_version": "scoring-v1",
    }
    _write(path, json.dumps(body, indent=2))
    return path
