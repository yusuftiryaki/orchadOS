"""orchados-pipeline lidar <command>: LiDAR measurements from a registered cloud.

Each measuring module exposes ``run(session_dir, trees_path, out_dir, params_path)``
returning its report (written to out_dir) and ``summary_line(report)``.
"""

from __future__ import annotations

import argparse
from importlib import import_module
from pathlib import Path

import numpy as np

from .synthetic import SIZE_PRESETS, make_plot, prune, write_plot_session

# Session id of the synthetic scan written by synth --pruned-copy.
PRUNED_SESSION_ID = "00000000-0000-4000-8000-0000000000a2"


def default_out(session_dir: Path) -> Path:
    session_dir = Path(session_dir)
    return session_dir.parent / f"{session_dir.name}.processed" / "lidar"


def add_parser(sub) -> None:
    lp = sub.add_parser("lidar", help="LiDAR measurements from a registered point cloud")
    lsub = lp.add_subparsers(dest="lidar_command", required=True)

    def measuring(name: str, help_: str):
        p = lsub.add_parser(name, help=help_)
        p.add_argument("session", help="session folder with lidar/cloud.ply + cloud.json")
        p.add_argument("--trees", help="trees JSON (default: <session>/trees.json)")
        p.add_argument("--out", help="output folder (default: <session>.processed/lidar)")
        p.add_argument("--params", help="JSON file overriding the stage's default parameters")
        p.add_argument(
            "--cloud",
            help="folder with cloud.ply + cloud.json (default: <session>/lidar/, else the "
            "newest registration under <session>.processed/lidar/registration/ that was not "
            "rejected)",
        )
        return p

    measuring("crown", "crown diameter, tree height, crown volume, size class proposal")
    measuring("skeleton", "winter branch skeleton: scaffold branches, wood volume (research)")
    measuring(
        "trunk-check",
        "inventory trunk positions against trunks found in the cloud (trunk_check.json, "
        "trunk_check.geojson; research)",
    )
    wd = measuring(
        "world", "coloured, thinned cloud of the portal's 3D world (world.owc + world.json)"
    )
    wd.add_argument(
        "--panoramas",
        help="panoramas of the scan: a run folder, its panoramas.json or a folder of "
        "pano-*.json sidecars (default: the only run under <session>.processed with "
        "panoramas; none: grey by height)",
    )
    wd.add_argument(
        "--skeleton",
        help="the scan's skeleton.json (lidar skeleton): writes the branch skeleton "
        "(default: <session>.processed/lidar/skeleton.json if present)",
    )
    wd.add_argument(
        "--pruning",
        help="pruning.json with this scan as the scan after pruning: writes the cut wood "
        "and the cuts (default: <session>.processed/lidar/pruning.json if present)",
    )
    wd.add_argument(
        "--before-skeleton",
        help="skeleton.json of the scan before pruning (default: looked up by its session "
        "id among the sessions next to this one)",
    )
    wd.add_argument(
        "--no-skeleton",
        action="store_true",
        help="leave the skeleton and pruning out even if the reports are there",
    )

    tr = measuring(
        "trees",
        "one block of points per tree for the 3D of a single tree (trees.otc + tree_clouds.json)",
    )
    tr.add_argument(
        "--panoramas",
        help="panoramas of the scan for the colours (as for world; default: the only run "
        "under <session>.processed with panoramas; none: grey by height)",
    )
    tr.add_argument(
        "--crown",
        help="crown.json (lidar crown) for the context radius around each tree "
        "(default: <out>/crown.json if present; without it 2.5 m)",
    )

    def registering(name: str, help_: str):
        p = lsub.add_parser(name, help=help_)
        p.add_argument("session", help="session folder with lidar/raw (kit recorder)")
        p.add_argument(
            "--frontend",
            choices=["point_lio", "fake"],
            help="LIO front end (default: the parameters' frontend, point_lio); fake: "
            "synthetic sessions only",
        )
        p.add_argument(
            "--out", help="registration root (default: <session>.processed/lidar/registration)"
        )
        p.add_argument("--params", help="JSON file overriding the registration parameters")
        p.add_argument(
            "--trajectory",
            help="the position stage's trajectory.json to fuse with (default: the newest "
            "under the processed root, a PPK one first; else NAV-PVT of gnss/gnss.ubx)",
        )
        p.add_argument(
            "--processed-root",
            help="the camera pipeline's output root, where trajectory.json and "
            "panoramas.json are looked up (default: <session>.processed; also moves the "
            "default --out to <root>/lidar/registration)",
        )
        p.add_argument(
            "--keep-frontend-scans",
            action="store_true",
            help="keep the front end's keyframe scans (frontend/scans/, GBs per session; "
            "removed by default once the cloud is written)",
        )
        cal = p.add_mutually_exclusive_group()
        cal.add_argument(
            "--calibration",
            help="the kit's calibration record as JSON, for the lever arm "
            "(extrinsics.lidar_to_antenna_m; default: <session>/calibration.json when present)",
        )
        cal.add_argument(
            "--calibration-from-db",
            action="store_true",
            help="read the calibration record from the database (env: as for upload): the one "
            "named by session.json's calibration_id, else the kit's rig-level record valid at "
            "the session's start; when none can be chosen, the default lever arm",
        )
        return p

    registering(
        "register",
        "raw kit LiDAR (lidar/raw MCAP) + GNSS trajectory -> registered cloud, quality "
        "report and verdict (accepted_auto, review, rejected_auto)",
    )
    pc = registering(
        "process",
        "register, then (unless rejected) crown, world and trees in the run folder, then "
        "upload; "
        "a session without LiDAR data is skipped",
    )
    pc.add_argument("--trees", help="trees JSON (default: <session>/trees.json)")
    pc.add_argument(
        "--panoramas",
        help="panoramas of the scan for the world's colours: a run folder, its "
        "panoramas.json or a folder of pano-*.json sidecars (default: the only run under "
        "the processed root with panoramas; none: grey by height)",
    )
    pc.add_argument("--upload", action="store_true", help="upload the registration and its results")
    pc.add_argument(
        "--reuse-registration",
        action="store_true",
        help="no new registration: run crown on the newest one that was not rejected "
        "(after the inventory is recorded)",
    )

    pr = lsub.add_parser("pruning", help="compare two winter skeletons: what was pruned")
    pr.add_argument("before", help="session folder before pruning")
    pr.add_argument("after", help="session folder after pruning")
    pr.add_argument("--trees", help="trees JSON (default: <after>/trees.json)")
    pr.add_argument("--out", help="output folder (default: <after>.processed/lidar)")
    pr.add_argument("--params", help="JSON file overriding the stage's default parameters")

    up = lsub.add_parser(
        "upload",
        help="record the registration (registration.json), then the measurements of "
        "crown.json / skeleton.json / pruning.json in Supabase and world.owc as a world_cloud "
        "asset (env: as for upload)",
    )
    up.add_argument(
        "out_dir",
        help="LiDAR output folder (<session>.processed/lidar, or a registration run folder)",
    )
    up.add_argument("--session-id", required=True, help="public.session id of the scan")
    up.add_argument(
        "--registration",
        help="registration run folder the cloud came from (recorded first; default: out_dir "
        "itself when it holds registration.json)",
    )
    up.add_argument(
        "--allow-unregistered",
        action="store_true",
        help="upload measurements and the world cloud without a registration (demo and "
        "synthetic data only)",
    )
    up.add_argument("--dry-run", action="store_true", help="print the payloads, write nothing")

    adv = lsub.add_parser(
        "advice",
        help="pruning advice (research, synthetic so far): learn from before/after winter scans "
        "which branches are cut, propose branches on a new skeleton",
    )
    asub = adv.add_subparsers(dest="advice_command", required=True)
    from .advice import cli as advice_cli

    advice_cli.add_parsers(asub)

    syn = lsub.add_parser(
        "synth",
        help="synthetic registered cloud of a small plot, or (--moving) a raw kit session",
    )
    syn.add_argument("dest")
    syn.add_argument(
        "--rows",
        default="sapling,young,productive;old,,productive",
        help="size presets per row, rows separated by ';' (" + ", ".join(SIZE_PRESETS) + "); "
        "with --moving: the number of rows (default 3)",
    )
    mv = syn.add_argument_group("raw moving scan (--moving)")
    mv.add_argument(
        "--moving",
        action="store_true",
        help="write a raw kit session instead: lidar/raw MCAP (L2 cloud + IMU), gnss/gnss.ubx, "
        "recording.json, trees.json, truth.json and, unless --no-ppk, a PPK trajectory in "
        "<dest>.processed/synthetic-ppk/",
    )
    mv.add_argument("--trees-per-row", type=int, default=6)
    mv.add_argument("--speed", type=float, default=1.5, help="m/s (default 1.5)")
    mv.add_argument("--duration", type=float, help="seconds (default: the whole path)")
    mv.add_argument("--points-per-s", type=int, default=64_000)
    mv.add_argument("--imu-hz", type=float, default=250.0)
    mv.add_argument("--gap", metavar="A,B", help="LiDAR silent from A to B seconds")
    mv.add_argument("--second-bag", type=float, metavar="S", help="recorder restart at S s")
    mv.add_argument(
        "--stamp-offset", type=float, default=0.0, help="log time - header.stamp, seconds"
    )
    mv.add_argument("--no-ppk", action="store_true", help="no PPK trajectory (NAV-PVT only)")
    syn.add_argument("--leafless", action="store_true", help="winter scan: wood only")
    syn.add_argument("--seed", type=int, default=1)
    syn.add_argument(
        "--pruned-copy",
        metavar="DEST",
        help="also write a second winter scan of the same trees after pruning (needs --leafless)",
    )
    syn.add_argument("--cuts", type=int, default=3, help="cuts per tree for --pruned-copy")
    syn.add_argument(
        "--cut-orders", default="2", help="branch orders to cut, e.g. 2 or 1,2 (default: 2)"
    )


def run(args: argparse.Namespace) -> int:
    cmd = args.lidar_command
    if cmd == "advice":
        from .advice import cli as advice_cli

        return advice_cli.run(args)
    if cmd == "synth" and args.moving:
        return _synth_moving(args)
    if cmd == "synth":
        sizes = [r.split(",") for r in args.rows.split(";")]
        if args.pruned_copy and not args.leafless:
            raise SystemExit("--pruned-copy needs --leafless (pruning is compared in winter)")
        rng = np.random.default_rng(args.seed)
        plot = make_plot(sizes, rng, leafy=not args.leafless)
        write_plot_session(Path(args.dest), plot)
        print(f"{args.dest}: {len(plot.points)} points, {len(plot.positions)} trees")
        if args.pruned_copy:
            orders = tuple(int(o) for o in args.cut_orders.split(","))
            pruned = {
                tid: prune(t, rng, n_cuts=args.cuts, orders=orders) for tid, t in plot.trees.items()
            }
            after = make_plot(
                sizes,
                rng,
                leafy=False,
                trees_override=pruned,
                session_id=PRUNED_SESSION_ID,
                parcel_id=plot.meta.parcel_id,
            )
            # One inventory for both visits (as from the database): the before scan's.
            after.positions = plot.positions
            write_plot_session(Path(args.pruned_copy), after)
            cuts = sum(len(t.pruned) for t in pruned.values())
            print(f"{args.pruned_copy}: {len(after.points)} points, {cuts} cuts")
        return 0
    if cmd == "register":
        return _register(args)
    if cmd == "process":
        return _process(args)
    if cmd == "upload":
        from .upload import run as run_upload

        return run_upload(
            Path(args.out_dir),
            args.session_id,
            dry_run=args.dry_run,
            registration=Path(args.registration) if args.registration else None,
            allow_unregistered=args.allow_unregistered,
        )
    mod = import_module(f".{cmd.replace('-', '_')}", __package__)
    params = args.params and Path(args.params)
    if cmd == "world":
        session = Path(args.session)
        if args.no_skeleton:
            wood = mod.WoodInputs()
        else:
            wood = mod.default_wood(session, default_out(session), print)
            if args.skeleton:
                wood.skeleton = Path(args.skeleton)
            if args.pruning:
                wood.pruning = Path(args.pruning)
                wood.before_skeleton = None
            if args.before_skeleton:
                wood.before_skeleton = Path(args.before_skeleton)
            if args.pruning and wood.before_skeleton is None:
                before_id = mod.read_before_session(wood.pruning)
                wood.before_skeleton = mod.find_skeleton(session, before_id)
        report = mod.run(
            session,
            Path(args.trees) if args.trees else session / "trees.json",
            Path(args.out) if args.out else default_out(session),
            params,
            Path(args.panoramas) if args.panoramas else None,
            wood=wood,
            cloud_dir=Path(args.cloud) if args.cloud else None,
        )
        print(mod.summary_line(report))
        return 0
    if cmd == "trees":
        session = Path(args.session)
        report = mod.run(
            session,
            Path(args.trees) if args.trees else session / "trees.json",
            Path(args.out) if args.out else default_out(session),
            params,
            Path(args.panoramas) if args.panoramas else None,
            cloud_dir=Path(args.cloud) if args.cloud else None,
            crown=Path(args.crown) if args.crown else None,
        )
        print(mod.summary_line(report))
        return 0
    if cmd == "pruning":
        after = Path(args.after)
        trees = Path(args.trees) if args.trees else after / "trees.json"
        out = Path(args.out) if args.out else default_out(after)
        report = mod.run(Path(args.before), after, trees, out, params)
    else:
        session = Path(args.session)
        trees = Path(args.trees) if args.trees else session / "trees.json"
        out = Path(args.out) if args.out else default_out(session)
        report = mod.run(session, trees, out, params, Path(args.cloud) if args.cloud else None)
    print(mod.summary_line(report))
    return 0


def _synth_moving(args: argparse.Namespace) -> int:
    from .synth_moving import MovingConfig, make_moving_session

    cfg = MovingConfig(
        rows=int(args.rows) if args.rows.isdigit() else MovingConfig.rows,
        trees_per_row=args.trees_per_row,
        speed_mps=args.speed,
        duration_s=args.duration,
        seed=args.seed,
        gap=tuple(float(v) for v in args.gap.split(",")) if args.gap else None,
        second_bag_at_s=args.second_bag,
        stamp_offset_s=args.stamp_offset,
        imu_hz=args.imu_hz,
        ppk=not args.no_ppk,
        points_per_s=args.points_per_s,
    )
    truth = make_moving_session(Path(args.dest), cfg)
    span = (truth.poses[-1, 0] - truth.poses[0, 0]) / 1e9
    print(
        f"{args.dest}: moving scan, {span:.0f} s, {len(truth.trees)} trees, "
        f"{cfg.points_per_s} points/s, {'PPK' if cfg.ppk else 'NAV-PVT only'}"
    )
    return 0


def _path(value: str | None) -> Path | None:
    return Path(value) if value else None


def _registration_params(args: argparse.Namespace):
    from .models import RegistrationParams

    params = RegistrationParams.load(Path(args.params) if args.params else None)
    if args.frontend:
        params = params.model_copy(update={"frontend": args.frontend})
    return params


def _calibration(args: argparse.Namespace):
    """The calibration row for registration.run(): from --calibration, from the database
    (--calibration-from-db: session.json's calibration_id, else the kit's record valid at
    the session's start), or the default (<session>/calibration.json when present).
    Raises CalibrationError."""
    import json

    from .calibration import fetch_calibration, find_calibration, read_calibration_file
    from .registration import SESSION_CALIBRATION

    if args.calibration:
        return read_calibration_file(Path(args.calibration))
    if not args.calibration_from_db:
        return SESSION_CALIBRATION
    from ..supabase import Credentials, SupabaseClient

    try:
        info = json.loads((Path(args.session) / "session.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        info = {}
    if not isinstance(info, dict):
        info = {}
    calibration_id = info.get("calibration_id")
    with SupabaseClient.sign_in(Credentials.from_env()) as client:
        if calibration_id:
            row = fetch_calibration(client, calibration_id)
            print(f"calibration from the database: {row['id']} ({row.get('version')})")
            return row
        row, message = find_calibration(client, Path(args.session), info)
    if row is None:
        print(f"calibration: {message}; default lever arm")
    else:
        print(f"calibration from the database: {message}")
    return row


def _register(args: argparse.Namespace) -> int:
    import sys

    from . import registration
    from .calibration import CalibrationError
    from .frontend import FrontendError

    try:
        folder, report = registration.run(
            Path(args.session),
            Path(args.out) if args.out else None,
            _registration_params(args),
            keep_frontend_scans=args.keep_frontend_scans,
            trajectory=_path(args.trajectory),
            processed_root=_path(args.processed_root),
            calibration=_calibration(args),
        )
    except CalibrationError as exc:
        print(f"lidar register: {exc}", file=sys.stderr)
        return 1
    except registration.RegistrationError as exc:  # NoLidarData too
        print(f"lidar register: {exc}")
        return 1
    except FrontendError as exc:
        print(f"lidar register: {exc}", file=sys.stderr)
        return 2
    print(registration.summary_line(report, folder))
    return 0


def _process(args: argparse.Namespace) -> int:
    """register -> (not rejected) crown, world, trees -> upload. Results go into the run
    folder."""
    import json
    import sys

    from ..models import read_model
    from . import crown, registration, world
    from . import trees as tree_clouds
    from .calibration import CalibrationError
    from .frontend import FrontendError
    from .models import RegistrationReport

    session = Path(args.session)
    trees = Path(args.trees) if args.trees else session / "trees.json"
    processed_root = _path(args.processed_root)
    out_root = Path(args.out) if args.out else None
    if out_root is None and processed_root is not None:
        out_root = processed_root / registration.REGISTRATION_DIR
    steps: dict = {}
    if args.reuse_registration:
        folder = registration.latest_registration(session, out_root)
        if folder is None:
            print(f"lidar process: {session}: no registration with a cloud that was not rejected")
            return 1
        report = read_model(RegistrationReport, folder / registration.REPORT_FILE)
        try:
            prev = json.loads((folder / registration.PROCESS_FILE).read_text(encoding="utf-8"))
            steps = dict(prev.get("steps") or {})
        except (OSError, ValueError):
            steps = {}
        print(f"lidar process: reusing {folder.name} ({report.verdict})")
    else:
        try:
            folder, report = registration.run(
                session,
                out_root,
                _registration_params(args),
                keep_frontend_scans=args.keep_frontend_scans,
                trajectory=_path(args.trajectory),
                processed_root=processed_root,
                calibration=_calibration(args),
            )
        except CalibrationError as exc:
            print(f"lidar process: {exc}", file=sys.stderr)
            return 1
        except registration.NoLidarData as exc:
            print(f"lidar process: {exc}; LiDAR skipped")
            return 0
        except registration.RegistrationError as exc:
            print(f"lidar process: {exc}", file=sys.stderr)
            return 1
        except FrontendError as exc:
            print(f"lidar process: {exc}", file=sys.stderr)
            return 2
        print(registration.summary_line(report, folder))
        steps["register"] = {"status": "done", "verdict": report.verdict}
    if report.verdict == "rejected_auto":
        for step in ("crown", "world", "trees"):
            steps[step] = {"status": "skipped", "reason": "rejected_auto"}
        print("lidar process: registration rejected; crown, world and trees skipped")
    else:
        if trees.is_file():
            cr = crown.run(session, trees, folder, None, cloud_dir=folder)
            steps["crown"] = {"status": "done", "trees": len(cr.trees)}
            print(crown.summary_line(cr))
        else:
            steps["crown"] = {"status": "skipped", "reason": f"no inventory ({trees.name})"}
            print(f"lidar process: no inventory ({trees}); crown skipped")
        if not args.reuse_registration:
            wr = world.run(
                session,
                trees,
                folder,
                panoramas=_path(args.panoramas),
                cloud_dir=folder,
                processed_root=processed_root,
            )
            steps["world"] = {"status": "done", "points": wr.header.get("point_count")}
            print(world.summary_line(wr))
        # After the world; needs the inventory (and runs again on a reused registration,
        # whose inventory may be new).
        if trees.is_file():
            tr = tree_clouds.run(
                session,
                trees,
                folder,
                panoramas=_path(args.panoramas),
                cloud_dir=folder,
                processed_root=processed_root,
            )
            steps["trees"] = {"status": "done", "trees": tr.stats["trees"]}
            print(tree_clouds.summary_line(tr))
        else:
            steps["trees"] = {"status": "skipped", "reason": f"no inventory ({trees.name})"}
    registration.write_process_report(folder, steps)
    if args.upload:
        return _upload_registration(folder, report)
    return 0


def _upload_registration(folder: Path, report) -> int:
    """The run folder is the registration and holds crown.json, world.owc and trees.otc."""
    from . import upload

    return upload.run(folder, report.session_id, registration=folder)
