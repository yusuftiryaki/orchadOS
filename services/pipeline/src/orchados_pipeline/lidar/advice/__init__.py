"""Pruning advice (research, İP22; docs/budama-onerisi.md).

Learns from before/after winter scans which branches were cut and proposes
branches to cut on a new winter skeleton:

- wood.py      a tree's skeleton as arrays; pruning candidates and their features
- synth.py     synthetic orchards pruned by simulated masters (known truth)
- dataset.py   skeleton.json + pruning.json -> labelled candidates (dataset.csv)
- model.py     gradient boosted trees, grouped evaluation, the saved model
- advise.py    skeleton.json + model -> pruning-advice.json
- web.py       the trial bundle of the web viewer and its AR view
- feedback.py  answers given in the viewer -> labelled candidates

Trained on synthetic trees this shows that the chain works, not how to prune: the
masters are rules over the same features the model sees. A model trained on
synthetic data refuses real scans.
"""

METHOD = "lidar_pruning_advice"
METHOD_VERSION = "0.1.0"
