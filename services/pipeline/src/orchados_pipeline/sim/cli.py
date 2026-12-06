"""`orchados-pipeline sim export|demo-session|drive|package|run-from-bag`.

See docs/simulasyon-sahneleri.md.
"""

from __future__ import annotations

import argparse
from pathlib import Path


def add_parser(sub) -> None:
    sp = sub.add_parser("sim", help="orchard simulation scenes for Gazebo and Isaac Sim")
    ssub = sp.add_subparsers(dest="sim_command", required=True)

    e = ssub.add_parser("export", help="a scan session -> a scene folder (sim-scene-v1)")
    e.add_argument("session", help="session folder (lidar/cloud.ply + cloud.json, trees.json)")
    e.add_argument("--out", required=True, help="scene folder (new, or the same scene)")
    e.add_argument("--format", default="sdf", help="sdf, usd or sdf,usd (default sdf)")
    e.add_argument(
        "--surface",
        default="kirac_tasli",
        choices=("kirac_tasli", "surulmus", "otlu", "yol", "set_kenari"),
    )
    e.add_argument("--state", default="dry", choices=("dry", "wet"))
    e.add_argument("--cell", type=float, default=0.5, help="ground cell, m (default 0.5)")
    e.add_argument("--roughness-cell", type=float, help="finer cell with added roughness, m")
    e.add_argument("--materials", help="materials.json (default materials-v0)")
    e.add_argument("--parcel", help="parcel GeoJSON (default <session>/parcel.geojson)")
    e.add_argument("--skeleton", help="lidar skeleton.json (winter branches as crowns)")
    e.add_argument("--georef", action="store_true", help="write the geographic origin")
    e.add_argument("--time", help="sun time, ISO 8601 UTC")
    e.add_argument("--seed", type=int, default=0, help="seed of the added roughness")
    e.add_argument("--derived", action="store_true", help="a derived session (derived.json)")

    d = ssub.add_parser("demo-session", help="a session folder from the demo's synthetic scan")
    d.add_argument("dest")
    d.add_argument("--visit", help="demo visit key (default A-SCN26)")
    d.add_argument("--profile", default="test", choices=("test", "full"))
    d.add_argument("--workers", type=int, default=1)

    r = ssub.add_parser("drive", help="drive the probe robot in Gazebo and record a run")
    r.add_argument("scene", help="scene folder")
    r.add_argument("--out", required=True, help="run JSON (orchados.sim_run/1)")
    r.add_argument(
        "--world",
        help="world SDF (default: the scenario's world, else <scene>/gazebo/world.sdf)",
    )
    r.add_argument("--speed", type=float, default=0.5, help="m/s (default 0.5)")
    r.add_argument("--timeout", type=float, default=900.0, help="seconds of wall time")
    r.add_argument("--replay", help="run JSON whose commanded speeds to replay")
    r.add_argument(
        "--scenario",
        help="scenario JSON (scenarios/<id>.json): its world, time limit, GNSS and link conditions",
    )
    r.add_argument(
        "--gnss-policy",
        choices=("stop", "continue"),
        default="stop",
        help="with --scenario: hold while GNSS is not fixed (stop, default) or drive on",
    )
    r.add_argument(
        "--link-policy",
        choices=("stop", "continue"),
        default="stop",
        help="with --scenario: hold while the link is down (stop, default) or drive on",
    )

    k = ssub.add_parser(
        "package",
        help="one buyer package per scan (orchados.sim_package/1); also: package "
        "verify|info|scenario <pkg>",
        description="sim package <scene> --out <pkg.zip|dir> [...] writes a package; "
        "sim package verify <pkg> checks one (exit 1 on any problem); sim package info <pkg> "
        "prints its manifest summary; sim package scenario <pkg> [id|name|index] [--list] "
        "resolves a scenario. A scene folder named like a subcommand: write ./verify.",
    )
    k.add_argument(
        "target",
        nargs="+",
        help="<scene dir> | verify <pkg> | info <pkg> | scenario <pkg> [selector]",
    )
    k.add_argument("--out", help="package: a .zip file or a new folder")
    k.add_argument("--scenarios", help="`scenario generate` folder of this scene")
    k.add_argument("--session", help="session folder: ground truth and optional raw data")
    k.add_argument(
        "--include-raw",
        action="store_true",
        help="add the raw sensor recording (MCAP, GNSS, PPK, panoramas); needs --georef",
    )
    k.add_argument("--georef", action="store_true", help="allow geographic coordinates")
    k.add_argument("--tools", help="Docker build context to add as tools/ (deploy/sim/stage.sh)")
    k.add_argument("--version", default="1.0.0", help="package version, MAJOR.MINOR.PATCH")
    k.add_argument("--supersedes", help="the previous package of this scene (CHANGELOG)")
    k.add_argument("--change", action="append", default=[], help="CHANGELOG line (repeat)")
    k.add_argument("--list", action="store_true", help="scenario: list id and name")

    b = ssub.add_parser(
        "run-from-bag",
        help="a buyer robot's run (orchados_sim harness bag, MCAP) -> orchados.sim_run/1",
    )
    b.add_argument("bag", help="rosbag2 folder (or .mcap file) written by scene.launch.py")
    b.add_argument("--scene", required=True, help="scene folder the run was made in")
    b.add_argument(
        "--scenario", help="scenario JSON the run was made for (checked against the bag)"
    )
    b.add_argument("--out", required=True, help="run JSON (orchados.sim_run/1)")
    b.add_argument("--robot-model", help="robot_model of the run (default: the bag's robot name)")


def _package(args: argparse.Namespace) -> int:
    from .package import (
        PackageError,
        build_package,
        read_manifest,
        resolve_scenario,
        summary,
        verify_package,
    )

    t = args.target
    try:
        if t[0] in ("verify", "info", "scenario") and len(t) >= 2:
            pkg = Path(t[1])
            if t[0] == "verify":
                problems, m = verify_package(pkg)
                for p in problems:
                    print(f"FAIL {p}")
                if problems:
                    print(f"sim package verify: {len(problems)} problems in {pkg}")
                    return 1
                assert m is not None
                print(
                    f"sim package verify: ok, package {m.package_id} v{m.package_version}, "
                    f"{len(m.files)} files, checksums, schema, references and privacy"
                )
                return 0
            if t[0] == "info":
                print(summary(read_manifest(pkg)))
                return 0
            if args.list:
                import json

                cat = json.loads((pkg / "scenarios" / "catalog.json").read_text("utf-8"))
                for i, r in enumerate(cat["scenarios"]):
                    print(f"{i:4d}  {r['scenario_id']}  {r['name']}")
                return 0
            sid, f = resolve_scenario(pkg, t[2] if len(t) > 2 else None)
            print(f"{sid} {f}")
            return 0
        if len(t) != 1 or not args.out:
            raise SystemExit("usage: sim package <scene dir> --out <pkg.zip|dir> [options]")
        m = build_package(
            Path(t[0]),
            Path(args.out),
            scenarios_dir=args.scenarios and Path(args.scenarios),
            session_dir=args.session and Path(args.session),
            include_raw=args.include_raw,
            georef=args.georef,
            tools_dir=args.tools and Path(args.tools),
            version=args.version,
            supersedes=args.supersedes and Path(args.supersedes),
            changes=args.change,
            log=print,
        )
    except PackageError as e:
        print(f"error: {e}")
        return 2
    out = Path(args.out)
    size = out.stat().st_size if out.is_file() else sum(f.size for f in m.files)
    print(summary(m, size))
    print(f"sim package -> {out}")
    return 0


def run(args: argparse.Namespace) -> int:
    cmd = args.sim_command
    if cmd == "package":
        return _package(args)
    if cmd == "export":
        from .export import ExportParams, SceneExistsError, export_scene, summary_line

        formats = [f.strip() for f in args.format.split(",") if f.strip()]
        p = ExportParams(
            cell_m=args.cell,
            roughness_cell_m=args.roughness_cell,
            surface=args.surface,
            state=args.state,
            formats=formats,
            georef=args.georef,
            time_utc=args.time,
            seed=args.seed,
        )
        try:
            scene = export_scene(
                Path(args.session),
                Path(args.out),
                p,
                materials_path=args.materials and Path(args.materials),
                parcel_geojson=args.parcel and Path(args.parcel),
                skeleton_path=args.skeleton and Path(args.skeleton),
                kind="derived" if args.derived else "scan",
                log=print,
            )
        except SceneExistsError as e:
            print(f"error: {e}")
            return 2
        print(summary_line(scene, Path(args.out)))
        return 0
    if cmd == "demo-session":
        from .demo_session import write_demo_session

        dest = write_demo_session(Path(args.dest), args.visit, args.profile, args.workers)
        print(f"demo session -> {dest}")
        return 0
    if cmd == "drive":
        return _drive(args)
    if cmd == "run-from-bag":
        return _run_from_bag(args)
    raise SystemExit(f"unknown sim command {cmd}")


def drive_options(args: argparse.Namespace):
    """(world, scenario) of `sim drive` from its arguments; SystemExit on a bad mix."""
    scenario, world = None, args.world and Path(args.world)
    if not args.scenario:
        if args.gnss_policy != "stop" or args.link_policy != "stop":
            raise SystemExit("error: --gnss-policy and --link-policy need --scenario")
        return world, None
    if args.replay:
        raise SystemExit(
            "error: --replay and --scenario cannot be combined (a replay sends recorded "
            "commands open loop; there is no controller to apply the conditions to)"
        )
    from ..scenario.models import read_scenario
    from .drive import scenario_world

    scenario = read_scenario(Path(args.scenario))
    if world is None:
        world = scenario_world(Path(args.scenario), scenario.scenario_id)
        if not world.is_file():
            raise SystemExit(
                f"error: {world} not found (written by `scenario generate`); give --world"
            )
    return world, scenario


def _drive(args: argparse.Namespace) -> int:
    from .drive import drive_gazebo

    world, scenario = drive_options(args)
    replay = None
    if args.replay:
        from .run_log import read_run

        replay = read_run(Path(args.replay))
    try:
        run_ = drive_gazebo(
            Path(args.scene),
            Path(args.out),
            world=world,
            v_mps=args.speed,
            timeout_s=args.timeout,
            replay=replay,
            scenario=scenario,
            gnss_policy=args.gnss_policy,
            link_policy=args.link_policy,
            log=print if scenario is not None else None,
        )
    except ValueError as e:
        raise SystemExit(f"error: {e}") from e
    print(
        f"sim drive: {len(run_.samples.t_s)} samples, {run_.duration_s:.1f} s, "
        f"{run_.path_length_m():.1f} m, {len(run_.events)} events -> {args.out}"
    )
    if scenario is not None:
        print("sim drive: " + summary(run_))
    return 0


def _run_from_bag(args: argparse.Namespace) -> int:
    from .from_bag import run_from_bag

    scenario = None
    if args.scenario:
        from ..scenario.models import read_scenario

        scenario = read_scenario(Path(args.scenario))
    try:
        run_ = run_from_bag(
            Path(args.bag),
            Path(args.scene),
            Path(args.out),
            scenario=scenario,
            robot_model=args.robot_model,
        )
    except (ValueError, FileNotFoundError) as e:
        raise SystemExit(f"error: {e}") from e
    print(
        f"sim run-from-bag: {len(run_.samples.t_s)} samples, {run_.duration_s:.1f} s, "
        f"{run_.path_length_m():.1f} m, {len(run_.events)} events -> {args.out}"
    )
    if run_.scenario_id is not None:
        print("sim run-from-bag: " + summary(run_))
    return 0


def summary(run) -> str:
    """One line on how the run met its conditions: link and GNSS events, holds and the
    estimate's error against the truth."""
    import numpy as np

    kinds = [e.type for e in run.events]
    parts = [
        f"scenario {run.scenario_id}",
        f"link_lost {kinds.count('link_lost')}",
        f"gnss_degraded {kinds.count('gnss_degraded')}",
        f"holds {kinds.count('stop')}",
    ]
    s = run.samples
    if s.est_x is not None and s.est_y is not None and len(s.t_s):
        err = np.hypot(s.array("est_x") - s.array("x"), s.array("est_y") - s.array("y"))
        p50, p95 = np.percentile(err, [50, 95])
        parts.append(f"position error p50 {p50:.3f} m, p95 {p95:.3f} m")
    return ", ".join(parts)
