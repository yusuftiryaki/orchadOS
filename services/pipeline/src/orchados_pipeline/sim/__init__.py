"""Orchard simulation scenes (docs/simulasyon-sahneleri.md).

Shared contracts live here so the scene exporter, the scenario and scoring tools
and the field-physics tools agree on one format each:

- materials.py: surface classes and their physics values (``orchados.sim_materials/1``);
- scene.py: the scene manifest ``scene.json`` (``orchados.sim_scene/1``);
- run_log.py: a robot run in a scene or in the field (``orchados.sim_run/1``).

Formats are described in docs/arayuzler.md, "Simülasyon sahneleri".
"""

SCENE_FILE = "scene.json"
MATERIALS_FILE = "materials.json"
GAZEBO_DIR = "gazebo"
USD_DIR = "usd"
WORLD_FILE = "world.sdf"
USD_FILE = "scene.usda"

# Names inside the Gazebo export that other tools rely on (docs/arayuzler.md).
WORLD_NAME = "orchard"
GROUND_MODEL = {"dry": "orchard_ground_dry", "wet": "orchard_ground_wet"}
TREES_MODEL = "orchard_trees"
PROBE_MODEL = "probe_robot"
SUN_LIGHT = "sun"
