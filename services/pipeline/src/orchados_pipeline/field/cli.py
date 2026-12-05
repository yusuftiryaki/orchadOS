"""`orchados-pipeline field synth|extract|calibrate|validate` (simulasyon-sahneleri.md §6–7)."""

from __future__ import annotations

import argparse
from pathlib import Path

STATES = ("dry", "wet")


def add_parser(sub) -> None:
    fp = sub.add_parser("field", help="ground physics from MARABA-I field runs")
    fsub = fp.add_subparsers(dest="field_command", required=True)

    s = fsub.add_parser("synth", help="a synthetic field session with known physics")
    s.add_argument("dest", help="session folder to create")
    s.add_argument("--robot", default="maraba-i", help="bundled profile name or profile file")
    s.add_argument("--seed", type=int, default=0)
    s.add_argument("--width", type=float, default=40.0, help="parcel along x, m")
    s.add_argument("--height", type=float, default=30.0, help="parcel along y, m")
    s.add_argument("--jam", default="30,15", help="x,y of the jam (local m), or 'none'")
    s.add_argument(
        "--scan",
        action="store_true",
        help="also a scan of the bare parcel (cloud, trees.json, parcel.geojson) in the "
        "run's frame, so sim export can make the run's scene",
    )

    e = fsub.add_parser("extract", help="slip, rolling resistance, roughness and jams")
    e.add_argument("session", help="session folder (lidar/raw/bag*/ with the robot topics)")
    e.add_argument("--robot", default="maraba-i", help="bundled profile name or profile file")
    g = e.add_mutually_exclusive_group(required=True)
    g.add_argument("--surfaces", help="GeoJSON polygons (lon, lat) with properties.surface")
    g.add_argument("--surface", help="one surface class for the whole run")
    e.add_argument("--state", choices=STATES, required=True)
    e.add_argument("--trajectory", help="trajectory.json (default: newest under .processed)")
    e.add_argument("--out", required=True, help="field_physics.json")
    e.add_argument("--run-out", help="also write the run as orchados.sim_run/1")

    c = fsub.add_parser("calibrate", help="replace default materials with field values")
    c.add_argument("physics", nargs="+", help="field_physics.json files")
    c.add_argument("--base", help="materials.json to start from (default materials-v0)")
    c.add_argument("--min-segments", type=int, default=30)
    c.add_argument("--out", required=True, help="materials.json to write")

    v = fsub.add_parser("validate", help="validation card: field run vs simulated run")
    v.add_argument("--field", required=True, help="field run (orchados.sim_run/1)")
    v.add_argument("--sim", required=True, help="simulated run (orchados.sim_run/1)")
    v.add_argument(
        "--scene",
        help="scene folder or scene.json: the card goes to <scene>/validation.json and "
        "scene.json's validation field points at it",
    )
    v.add_argument("--state", choices=STATES, required=True)
    v.add_argument("--out", help="validation.json (required without --scene; else a copy)")


def _fmt(v) -> str:
    return "-" if v is None else f"{v:.4g}"


def run(args: argparse.Namespace) -> int:
    from ..models import write_model
    from .models import load_robot

    cmd = args.field_command
    if cmd == "synth":
        from .synth import SynthParams, write_field_session

        jam = None
        if args.jam.lower() != "none":
            jx, jy = (float(v) for v in args.jam.split(","))
            jam = (jx, jy)
        p = SynthParams(seed=args.seed, width_m=args.width, height_m=args.height, jam_xy=jam)
        dest = write_field_session(Path(args.dest), p, load_robot(args.robot), scan=args.scan)
        print(f"synthetic field session -> {dest}")
        return 0
    if cmd == "extract":
        from ..geo import LocalFrame
        from ..sim.run_log import write_run
        from .extract import FieldParams, extract, write_physics
        from .models import read_zones
        from .run import load_field_run, to_sim_run

        robot = load_robot(args.robot)
        traj = Path(args.trajectory) if args.trajectory else None
        fr = load_field_run(Path(args.session), robot, trajectory=traj)
        surfaces = (
            read_zones(Path(args.surfaces), LocalFrame(fr.origin[0], fr.origin[1]))
            if args.surfaces
            else args.surface
        )
        fp = extract(fr, robot, surfaces, args.state, FieldParams())
        write_physics(fp, Path(args.out))
        for w in fp.warnings:
            print(f"warning: {w}")
        skipped = ", ".join(f"{k} {v}" for k, v in fp.skipped.items() if v)
        print(f"segments: {fp.segments_used}/{fp.segments_total} used; skipped: {skipped or '-'}")
        for surf, c in fp.classes.items():
            print(
                f"{surf} ({fp.state}): n {c.n}, slip p50 {_fmt(c.slip_p50)}, "
                f"Crr p50 {_fmt(c.rolling_resistance_p50)}, "
                f"roughness p50 {_fmt(c.roughness_rms_m_p50)} m, "
                f"energy p50 {_fmt(c.energy_wh_per_m_p50)} Wh/m"
            )
        print(f"jams: {len(fp.jams)} -> {args.out}")
        if args.run_out:
            write_run(to_sim_run(fr, None), Path(args.run_out))
            print(f"run -> {args.run_out}")
        return 0
    if cmd == "calibrate":
        from ..sim.materials import load_materials, write_materials
        from .calibrate import calibrate
        from .extract import read_physics

        base = load_materials(Path(args.base) if args.base else None)
        physics = [read_physics(Path(p)) for p in args.physics]
        out = calibrate(base, physics, min_segments=args.min_segments)
        write_materials(out, Path(args.out))
        if out is base:
            print(f"nothing measured well enough; {base.version} unchanged -> {args.out}")
        else:
            for n in out.notes:
                print(n)
            print(f"{out.version} -> {args.out}")
        return 0
    if cmd == "validate":
        from ..sim.run_log import read_run
        from ..sim.scene import read_scene
        from .validate import attach_to_scene, validate

        if not args.scene and not args.out:
            print("field validate: give --scene, --out or both")
            return 2
        scene = read_scene(Path(args.scene)) if args.scene else None
        sim = read_run(Path(args.sim))
        if scene is not None and sim.scene_id not in (None, scene.scene_id):
            print(f"field validate: the sim run is from scene {sim.scene_id}, not {scene.scene_id}")
            return 2
        card = validate(read_run(Path(args.field)), sim, scene, args.state)
        if args.scene:
            print(f"validation card -> {attach_to_scene(card, Path(args.scene))}")
        if args.out:
            write_model(card, Path(args.out))
        for name, m in card.metrics.items():
            print(f"{name}: field {_fmt(m.field)}, sim {_fmt(m.sim)}, diff {_fmt(m.abs_diff)}")
        for n in card.notes:
            print(f"note: {n}")
        if args.out:
            print(f"-> {args.out}")
        return 0
    raise SystemExit(f"unknown field command {cmd}")
