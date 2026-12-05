"""Task scenarios, scoring and derived scenes for the orchard simulation scenes.

docs/simulasyon-sahneleri.md §8–§9. A scenario is one scene x one variation x one
task (``orchados.sim_scenario/1``); ``matrix`` multiplies the axes, ``world``
writes the Gazebo world of a scenario, ``score`` scores a run
(``orchados.sim_run/1``) against its scenario (``scoring-v1``) and ``derive``
makes procedural orchard sessions from distributions (``distributions-v0``).
"""

from importlib.resources import files

SCENARIO_SCHEMA = "orchados.sim_scenario/1"
SCORING_VERSION = "scoring-v1"
CATALOG_FILE = "catalog.json"

DATA = files(__package__) / "data"
