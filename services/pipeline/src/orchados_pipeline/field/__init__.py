"""Field physics from MARABA-I recordings (docs/simulasyon-sahneleri.md §6–§7).

The robot's topics are recorded into the kit's session bag (docs/arayuzler.md
"Robot kaydı"). From them and the kit's PPK trajectory this package measures, per
surface class, wheel slip, rolling resistance, roughness and jams
(``field-physics-v1``), calibrates the scenes' materials and compares a field run
with a simulated one (validation card).

- models.py: robot profile, surface zones, synthetic truth;
- synth.py: a synthetic field session with known physics;
- run.py: the robot topics and the trajectory on one 10 Hz time base;
- extract.py: per-segment physics and per-class statistics;
- calibrate.py, validate.py: materials and the validation card.
"""

METHOD = "field-physics-v1"
