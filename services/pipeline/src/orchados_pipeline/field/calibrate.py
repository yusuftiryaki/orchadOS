"""Replace default surface values with values measured in the field.

``calibrate(base, physics)`` pools ``field_physics.json`` files per surface class and
state. A value is replaced only when enough segments stand behind it:

- ``rolling_resistance`` and ``roughness_rms_m``: at least ``min_segments`` segments;
- ``mu`` and ``mu2``: the traction ratio of high-slip segments (wheels spinning), at
  least ``MIN_HIGH_SLIP`` of them; otherwise friction stays as it was.

Pooling is the median of the runs' medians weighted by their segment counts (a
single run gives its own median). Every replaced value gets a ``field`` provenance
with the segment count, the runs and the method. The result is a new materials
version (``materials-<hash8>``); the old file is not changed.
"""

from __future__ import annotations

from collections import defaultdict

import numpy as np

from ..sim.materials import PROPERTIES, Materials, Provenance
from . import METHOD
from .extract import FieldPhysics

MIN_HIGH_SLIP = 10


def _weighted_median(values: list[float], weights: list[int]) -> float:
    order = np.argsort(values)
    v = np.asarray(values, dtype=float)[order]
    w = np.asarray(weights, dtype=float)[order]
    c = np.cumsum(w)
    return float(v[np.searchsorted(c, c[-1] / 2)])


def calibrate(base: Materials, physics: list[FieldPhysics], min_segments: int = 30) -> Materials:
    """base with the measured values of physics replaced; base itself when none is."""
    # (class, state, property) -> [(value, n, session)]
    pooled: dict[tuple[str, str, str], list[tuple[float, int, str]]] = defaultdict(list)
    robots = sorted({fp.robot_model for fp in physics})
    for fp in physics:
        for surf, c in fp.classes.items():
            for prop, value, n in (
                ("rolling_resistance", c.rolling_resistance_p50, c.n_rolling),
                ("roughness_rms_m", c.roughness_rms_m_p50, c.n_roughness),
                ("mu", c.traction_ratio_at_high_slip_p50, c.n_high_slip),
            ):
                if value is not None and n > 0:
                    pooled[(surf, fp.state, prop)].append((value, n, fp.session_id))

    classes = base.model_dump(mode="python")["classes"]
    provenance = dict(base.provenance)
    replaced: list[str] = []
    for (surf, state, prop), items in sorted(pooled.items()):
        n = sum(i[1] for i in items)
        need = MIN_HIGH_SLIP if prop == "mu" else min_segments
        if n < need or surf not in classes:
            continue
        value = _weighted_median([i[0] for i in items], [i[1] for i in items])
        runs = sorted({i[2] for i in items})
        targets = ("mu", "mu2") if prop == "mu" else (prop,)
        for t in targets:
            classes[surf][state][t] = max(value, 1e-6) if t.startswith("mu") else max(value, 0.0)
            provenance[f"{surf}.{state}.{t}"] = Provenance(
                source="field", n=n, runs=runs, method=METHOD
            )
            replaced.append(f"{surf}.{state}.{t}")
    if not replaced:
        return base

    out = Materials(
        version=base.version,
        calibrated=True,
        classes=classes,
        provenance=provenance,
        notes=[],
    )
    defaults = []
    for surf in out.classes:
        for state in ("dry", "wet"):
            props = [p for p in PROPERTIES if out.source_of(surf, state, p).source == "default"]
            if len(props) == len(PROPERTIES):
                defaults.append(f"{surf}.{state}.*")
            elif props:
                defaults.append(f"{surf}.{state}.{{{','.join(props)}}}")
    out.notes = [
        f"calibrated from {len(physics)} field run(s) ({METHOD}), base {base.version}",
        f"measured with {', '.join(robots)}: values hold for this wheel and load "
        "(docs/simulasyon-sahneleri.md §6)",
        "replaced: " + ", ".join(replaced),
        "still default (not measured): " + (", ".join(defaults) or "none"),
    ]
    out.version = out.content_version()
    return out
