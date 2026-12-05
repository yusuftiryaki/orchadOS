"""`orchados-pipeline sim export|demo-session|drive` (docs/simulasyon-sahneleri.md)."""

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
    r.add_argument("--world", help="world SDF (default <scene>/gazebo/world.sdf)")
    r.add_argument("--speed", type=float, default=0.5, help="m/s (default 0.5)")
    r.add_argument("--timeout", type=float, default=900.0, help="seconds of wall time")
    r.add_argument("--replay", help="run JSON whose commanded speeds to replay")


def run(args: argparse.Namespace) -> int:
    cmd = args.sim_command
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
        from .drive import drive_gazebo

        replay = None
        if args.replay:
            from .run_log import read_run

            replay = read_run(Path(args.replay))
        run_ = drive_gazebo(
            Path(args.scene),
            Path(args.out),
            world=args.world and Path(args.world),
            v_mps=args.speed,
            timeout_s=args.timeout,
            replay=replay,
        )
        print(
            f"sim drive: {len(run_.samples.t_s)} samples, {run_.duration_s:.1f} s, "
            f"{run_.path_length_m():.1f} m, {len(run_.events)} events -> {args.out}"
        )
        return 0
    raise SystemExit(f"unknown sim command {cmd}")
