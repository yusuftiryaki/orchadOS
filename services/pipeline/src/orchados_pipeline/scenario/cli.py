"""`orchados-pipeline scenario generate|score|compare|derive|stats`.

Scenarios and scoring: docs/simulasyon-sahneleri.md §8–§9.
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path


def add_parser(sub) -> None:
    sp = sub.add_parser("scenario", help="task scenarios, scoring and derived orchard scenes")
    ssub = sp.add_subparsers(dest="scenario_command", required=True)

    g = ssub.add_parser("generate", help="scenarios and their Gazebo worlds for one scene")
    g.add_argument("scene", help="scene folder (scene.json, gazebo/world.sdf)")
    g.add_argument("--matrix", help="matrix JSON (default: the bundled 200-scenario matrix)")
    g.add_argument("--out", required=True, help="output folder (catalog.json, scenarios/, worlds/)")

    s = ssub.add_parser("score", help="score a run (orchados.sim_run/1) against its scenario")
    s.add_argument("scenario", help="scenario JSON")
    s.add_argument("run", help="run JSON")
    s.add_argument("--scene", required=True, help="scene folder or scene.json")
    s.add_argument("--out", help="score report JSON (orchados.sim_score/1)")
    s.add_argument("--thresholds", help="thresholds JSON (default: scoring-v1)")

    c = ssub.add_parser("compare", help="Markdown table of score reports, one row per run")
    c.add_argument("reports", nargs="+", help="score report JSON files")
    c.add_argument("--out", help="write the table here (default: print)")

    d = ssub.add_parser("derive", help="a procedural orchard session from distributions")
    d.add_argument("dest", help="new session folder")
    d.add_argument("--seed", type=int, required=True)
    d.add_argument("--distributions", help="distributions JSON (default: distributions-v0)")
    d.add_argument("--winter", action="store_true", help="leafless trees")

    st = ssub.add_parser("stats", help="distributions measured from session folders")
    st.add_argument("sessions", nargs="+", help="session folders (trees.json)")
    st.add_argument("--out", required=True, help="distributions JSON")
    st.add_argument("--base", help="distributions for what trees cannot tell (default: v0)")


def _generate(args) -> int:
    from .matrix import generate, load_matrix, write_scenarios

    out = Path(args.out)
    t0 = time.perf_counter()
    scenarios = generate(Path(args.scene), load_matrix(args.matrix and Path(args.matrix)))
    catalog = out / "catalog.json"
    if catalog.is_file() and scenarios:
        old = json.loads(catalog.read_text("utf-8")).get("scene_id")
        if old != scenarios[0].scene_id:
            raise SystemExit(f"{out} holds scenarios of scene {old}; choose a new folder")
    write_scenarios(Path(args.scene), scenarios, out)
    print(f"{len(scenarios)} scenarios -> {out} ({time.perf_counter() - t0:.1f} s)")
    return 0


def _score(args) -> int:
    from ..sim.run_log import read_run
    from ..sim.scene import read_scene
    from .models import read_scenario
    from .score import load_thresholds, score

    th = load_thresholds(args.thresholds and Path(args.thresholds))
    rep = score(
        read_scenario(Path(args.scenario)),
        read_scene(Path(args.scene)),
        read_run(Path(args.run)),
        th,
    )
    if args.out:
        rep.write(Path(args.out))
    m = rep.metrics
    parts = [f"{rep.scenario_name or rep.scenario_id}: {'PASS' if rep.passed else 'FAIL'}"]
    if m.coverage_ratio is not None:
        parts.append(f"coverage {m.coverage_ratio:.3f}")
    parts.append(f"boundary exits {m.boundary_violations}")
    parts.append("contacts " + ", ".join(f"{k} {v}" for k, v in m.contacts.items()))
    parts.append(f"{m.duration_s:.0f} s")
    if rep.failures:
        parts.append("failures: " + ", ".join(rep.failures))
    print("; ".join(parts))
    return 0 if rep.passed else 2


def _compare(args) -> int:
    from .score import ScoreReport, compare

    table = compare([ScoreReport.read(Path(p)) for p in args.reports])
    if args.out:
        Path(args.out).write_text(table, encoding="utf-8")
        print(f"{len(args.reports)} runs -> {args.out}")
    else:
        print(table, end="")
    return 0


def _derive(args) -> int:
    from .derive import derive_session, load_distributions

    dest = Path(args.dest)
    if dest.exists() and any(dest.iterdir()):
        raise SystemExit(f"{dest} is not empty; derived sessions go into a new folder")
    dist = load_distributions(args.distributions and Path(args.distributions))
    derive_session(dest, dist, args.seed, leafy=not args.winter)
    lay = json.loads((dest / "derived_layout.json").read_text("utf-8"))
    n = len(json.loads((dest / "trees.json").read_text("utf-8")))
    print(
        f"{n} trees in {lay['rows']} rows, spacing {lay['row_spacing_m']:.1f} x "
        f"{lay['tree_spacing_m']:.1f} m, azimuth {lay['row_azimuth_deg']:.0f} deg, "
        f"terraces {'yes' if lay['terraces'] else 'no'}, ditch {'yes' if lay['ditch'] else 'no'} "
        f"({dist.version}, seed {args.seed}) -> {dest}"
    )
    return 0


def _stats(args) -> int:
    from .derive import load_distributions, stats, write_distributions

    base = load_distributions(args.base and Path(args.base))
    out = stats([Path(s) for s in args.sessions], base)
    write_distributions(out, Path(args.out))
    print(f"{out.version} from {len(out.sources)} sessions -> {args.out}")
    return 0


def run(args: argparse.Namespace) -> int:
    cmd = args.scenario_command
    handlers = {
        "generate": _generate,
        "score": _score,
        "compare": _compare,
        "derive": _derive,
        "stats": _stats,
    }
    if cmd not in handlers:
        raise SystemExit(f"unknown scenario command {cmd}")
    return handlers[cmd](args)
