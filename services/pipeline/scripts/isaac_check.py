"""Open an orchadOS scene in NVIDIA Isaac Sim (headless), run physics, render one frame.

Run on a machine with an RTX GPU and Isaac Sim 5.x installed (pip ``isaacsim``, Python
3.11), not in the pipeline's environment:

    python services/pipeline/scripts/isaac_check.py <scene>/usd/scene.usda \
        [--seconds 5] [--vehicle] [--out isaac-check]

Isaac Sim asks you to accept the NVIDIA Omniverse EULA on first start (prompt, or
OMNI_KIT_ACCEPT_EULA=YES in your own environment); this script does not accept it.

What it does (docs/simulasyon-sahneleri.md §14.6): opens the stage, counts prims and
colliders, adds six free boxes on open ground and one box sliding at a trunk (and with
``--vehicle`` a four-wheeled body driving along +x), plays physics for N seconds, then
reports where each body rests against the terrain (bottom face to the ground's
triangle under it), whether the box at the trunk stopped there, contacts by collider
class (PhysX contact reports), renders RGB and semantic segmentation from an elevated
camera (Replicator BasicWriter) and checks that ground, trunk and crown labels appear.
It prints a JSON report and PASS or FAIL; exit code 0 on PASS, 1 on FAIL. The scene
file is not changed: the test bodies live in the session layer.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

BOX_H = 0.15  # half size of the test boxes, m
REST_TOL_M = 0.05  # bottom face to terrain
REST_SPEED = 0.05  # m/s
TRUNK_TOL_M = 0.03


def _args() -> argparse.Namespace:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("usd", type=Path, help="<scene>/usd/scene.usda")
    ap.add_argument("--seconds", type=float, default=5.0)
    ap.add_argument("--vehicle", action="store_true", help="also drive a simple 4-wheel body")
    ap.add_argument("--out", type=Path, default=Path("isaac-check"), help="report and images")
    ap.add_argument("--width", type=int, default=1280)
    ap.add_argument("--height", type=int, default=720)
    return ap.parse_args()


def main() -> int:
    args = _args()
    usd = args.usd.resolve()
    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    t0 = time.time()

    from isaacsim import SimulationApp

    app = SimulationApp({"headless": True, "width": args.width, "height": args.height})
    try:
        return _run(app, usd, out, args, t0)
    finally:
        app.close()


def _ground_z(points, faces, x: float, y: float) -> float:
    """Height of the ground triangle under (x, y); NaN outside the mesh."""
    import numpy as np

    a, b, c = (points[faces[:, k]] for k in range(3))
    v0, v1 = b[:, :2] - a[:, :2], c[:, :2] - a[:, :2]
    v2 = np.array([x, y]) - a[:, :2]
    den = v0[:, 0] * v1[:, 1] - v1[:, 0] * v0[:, 1]
    ok = np.abs(den) > 1e-12
    den = np.where(ok, den, 1.0)
    u = (v2[:, 0] * v1[:, 1] - v1[:, 0] * v2[:, 1]) / den
    v = (v0[:, 0] * v2[:, 1] - v2[:, 0] * v0[:, 1]) / den
    inside = ok & (u >= -1e-9) & (v >= -1e-9) & (u + v <= 1 + 1e-9)
    if not inside.any():
        return float("nan")
    i = int(np.argmax(inside))
    return float(a[i, 2] + u[i] * (b[i, 2] - a[i, 2]) + v[i] * (c[i, 2] - a[i, 2]))


def _run(app, usd: Path, out: Path, args, t0: float) -> int:
    import numpy as np
    import omni.timeline
    import omni.usd
    from omni.physx import get_physx_simulation_interface
    from pxr import Gf, PhysicsSchemaTools, PhysxSchema, Usd, UsdGeom, UsdPhysics

    report: dict = {"usd": str(usd), "checks": {}}
    checks = report["checks"]

    ctx = omni.usd.get_context()
    checks["stage_opened"] = bool(ctx.open_stage(str(usd)))
    for _ in range(600):
        app.update()
        if ctx.get_stage_loading_status()[2] == 0:
            break
    stage = ctx.get_stage()
    if stage is None:
        print(json.dumps(report, indent=1))
        print("FAIL: stage did not open")
        return 1
    report["load_s"] = round(time.time() - t0, 1)
    checks["up_axis_z"] = UsdGeom.GetStageUpAxis(stage) == UsdGeom.Tokens.z
    checks["meters_per_unit_1"] = UsdGeom.GetStageMetersPerUnit(stage) == 1.0

    counts: dict[str, int] = {}
    for prim in stage.Traverse():
        key = prim.GetTypeName() or "untyped"
        counts[key] = counts.get(key, 0) + 1
        if prim.HasAPI(UsdPhysics.CollisionAPI):
            counts["colliders"] = counts.get("colliders", 0) + 1
    report["prim_counts"] = counts
    trees = stage.GetPrimAtPath("/World/Trees")
    report["trees"] = len(trees.GetChildren()) if trees else 0

    ground = UsdGeom.Mesh(stage.GetPrimAtPath("/World/Ground"))
    pts = np.array(ground.GetPointsAttr().Get(), float)
    faces = np.array(ground.GetFaceVertexIndicesAttr().Get()).reshape(-1, 3)
    trunks = []
    for prim in stage.Traverse():
        if prim.GetName() == "trunk" and prim.IsA(UsdGeom.Cylinder):
            m = UsdGeom.Xformable(prim).ComputeLocalToWorldTransform(Usd.TimeCode.Default())
            c = m.ExtractTranslation()
            trunks.append((c[0], c[1], UsdGeom.Cylinder(prim).GetRadiusAttr().Get(), prim))
    if not trunks:
        print("FAIL: no trunks in the scene")
        return 1

    # Test bodies go into the session layer: the scene file stays as it is.
    stage.SetEditTarget(stage.GetSessionLayer())
    UsdGeom.Scope.Define(stage, "/IsaacCheck")
    rng = np.random.default_rng(1)
    margin = min(10.0, 0.2 * float(np.ptp(pts[:, :2], axis=0).min()))  # small scenes
    lo, hi = pts[:, :2].min(0) + margin, pts[:, :2].max(0) - margin
    txy = np.array([(t[0], t[1]) for t in trunks])
    bodies = []

    def box(name: str, x: float, y: float, z: float, vel=(0.0, 0.0, 0.0)):
        path = f"/IsaacCheck/{name}"
        cube = UsdGeom.Cube.Define(stage, path)
        cube.CreateSizeAttr(2 * BOX_H)
        cube.AddTranslateOp().Set(Gf.Vec3d(x, y, z))
        p = cube.GetPrim()
        UsdPhysics.CollisionAPI.Apply(p)
        rb = UsdPhysics.RigidBodyAPI.Apply(p)
        rb.CreateVelocityAttr(Gf.Vec3f(*vel))
        UsdPhysics.MassAPI.Apply(p).CreateMassAttr(20.0)
        PhysxSchema.PhysxContactReportAPI.Apply(p).CreateThresholdAttr(0.0)
        return path

    while len(bodies) < 6:
        x, y = rng.uniform(lo, hi)
        if np.min(np.hypot(txy[:, 0] - x, txy[:, 1] - y)) < 4.0:
            continue  # clear of trunks and crowns
        gz = _ground_z(pts, faces, x, y)
        if np.isnan(gz):
            continue
        bodies.append(("drop", box(f"drop_{len(bodies)}", x, y, gz + 1.0), None))
    tx, ty, tr, _ = trunks[len(trunks) // 2]
    sx = tx - tr - BOX_H - 0.25
    gz = _ground_z(pts, faces, sx, ty)
    bodies.append(("push", box("push", sx, ty, gz + BOX_H + 0.05, (3.0, 0.0, 0.0)), None))
    vehicle = _vehicle(stage, pts, faces, lo, txy) if args.vehicle else None

    labels = {}
    for prim in stage.Traverse():
        a = prim.GetAttribute("semantics:labels:class")
        if a and a.Get():
            labels[str(prim.GetPath())] = a.Get()[0]
    contacts: dict[str, dict[str, int]] = {}

    def on_contact(headers, data):
        for h in headers:
            a0 = str(PhysicsSchemaTools.intToSdfPath(h.actor0))
            a1 = str(PhysicsSchemaTools.intToSdfPath(h.actor1))
            for me, other in ((a0, a1), (a1, a0)):
                if me.startswith("/IsaacCheck/"):
                    cls = labels.get(other) or labels.get(other.rsplit("/", 1)[0]) or other
                    row = contacts.setdefault(me.split("/")[2], {})
                    row[cls] = row.get(cls, 0) + 1

    sub = get_physx_simulation_interface().subscribe_contact_report_events(on_contact)
    timeline = omni.timeline.get_timeline_interface()
    timeline.play()
    t_sim = time.time()
    max_push_x = -1e9
    steps = int(args.seconds * 60)  # one physics step per update at the default 60 Hz
    paths = [b[1] for b in bodies]
    prev = {p: _world_pos(stage, p) for p in paths}
    last = dict(prev)
    for _ in range(steps):
        app.update()
        prev, last = last, {p: _world_pos(stage, p) for p in paths}
        max_push_x = max(max_push_x, last["/IsaacCheck/push"][0])
    dt = 1.0 / 60.0
    report["sim_wall_s"] = round(time.time() - t_sim, 1)
    report["sim_time_s"] = round(timeline.get_current_time(), 2)
    timeline.pause()
    sub = None  # noqa: F841 (unsubscribes)

    ok = all(checks.values())
    rows = []
    for kind, path, _ in bodies:
        p = last[path]
        speed = float(np.linalg.norm(np.subtract(p, prev[path]))) / dt
        gz = _ground_z(pts, faces, p[0], p[1])
        row = {
            "body": path.rsplit("/", 1)[1],
            "x": round(p[0], 3),
            "y": round(p[1], 3),
            "gap_m": round(p[2] - BOX_H - gz, 4),
            "speed": round(speed, 4),
            "contacts": contacts.get(path.rsplit("/", 1)[1], {}),
        }
        ok &= abs(row["gap_m"]) < REST_TOL_M and speed < REST_SPEED
        if kind == "push":
            stop_x = tx - tr - BOX_H
            row["max_x_minus_trunk_contact_m"] = round(max_push_x - stop_x, 4)
            ok &= max_push_x <= stop_x + TRUNK_TOL_M
            ok &= "trunk" in row["contacts"]
        else:
            ok &= "ground" in row["contacts"]
        rows.append(row)
    report["bodies"] = rows
    if vehicle:
        p = _world_pos(stage, vehicle["chassis"])
        gz = _ground_z(pts, faces, p[0], p[1])
        report["vehicle"] = {
            "start_x": round(vehicle["x0"], 3),
            "x": round(p[0], 3),
            "travel_m": round(p[0] - vehicle["x0"], 3),
            "chassis_above_ground_m": round(p[2] - gz, 3),
        }
        ok &= report["vehicle"]["travel_m"] > 1.0 and p[2] - gz > 0.0

    seg = _render(app, stage, pts, out, args)
    report["render"] = seg
    ok &= seg["rgb"] is not None and {"ground", "trunk", "crown"} <= set(seg["classes"])

    report["pass"] = bool(ok)
    (out / "report.json").write_text(json.dumps(report, indent=1))
    print(json.dumps(report, indent=1))
    print("PASS" if ok else "FAIL", f"(report: {out / 'report.json'})")
    return 0 if ok else 1


def _world_pos(stage, path: str) -> tuple[float, float, float]:
    """A rigid body's position from PhysX (Isaac Sim may write poses to Fabric, not USD);
    the USD transform for anything else."""
    from omni.physx import get_physx_interface
    from pxr import Usd, UsdGeom

    tf = get_physx_interface().get_rigidbody_transformation(path)
    if tf and tf.get("ret_val"):
        x, y, z = tf["position"]
        return float(x), float(y), float(z)
    m = UsdGeom.Xformable(stage.GetPrimAtPath(path)).ComputeLocalToWorldTransform(
        Usd.TimeCode.Default()
    )
    t = m.ExtractTranslation()
    return float(t[0]), float(t[1]), float(t[2])


def _vehicle(stage, pts, faces, lo, txy):
    """A 0.8 x 0.5 m box on four driven sphere wheels (revolute joints, velocity drive),
    in an open strip, driving +x. Not a robot model: it only shows that a wheeled body
    rolls on the terrain mesh with the scene's friction."""
    import numpy as np
    from pxr import Gf, UsdGeom, UsdPhysics

    r = 0.15
    for y in np.arange(lo[1], lo[1] + 60, 1.0):
        x = lo[0]
        if np.min(np.hypot(txy[:, 0] - (x + 3), txy[:, 1] - y)) > 4.0:
            break
    gz = _ground_z(pts, faces, x, y)
    z = gz + r + 0.1
    root = "/IsaacCheck/vehicle"
    UsdGeom.Xform.Define(stage, root)
    ch = UsdGeom.Cube.Define(stage, f"{root}/chassis")
    ch.CreateSizeAttr(1.0)
    ch.AddTranslateOp().Set(Gf.Vec3d(x, y, z + 0.1))
    ch.AddScaleOp().Set(Gf.Vec3f(0.8, 0.5, 0.1))
    UsdPhysics.CollisionAPI.Apply(ch.GetPrim())
    UsdPhysics.RigidBodyAPI.Apply(ch.GetPrim())
    UsdPhysics.MassAPI.Apply(ch.GetPrim()).CreateMassAttr(30.0)
    for i, (dx, dy) in enumerate(((0.3, 0.32), (0.3, -0.32), (-0.3, 0.32), (-0.3, -0.32))):
        w = UsdGeom.Sphere.Define(stage, f"{root}/wheel_{i}")
        w.CreateRadiusAttr(r)
        w.AddTranslateOp().Set(Gf.Vec3d(x + dx, y + dy, z))
        UsdPhysics.CollisionAPI.Apply(w.GetPrim())
        UsdPhysics.RigidBodyAPI.Apply(w.GetPrim())
        UsdPhysics.MassAPI.Apply(w.GetPrim()).CreateMassAttr(2.0)
        j = UsdPhysics.RevoluteJoint.Define(stage, f"{root}/joint_{i}")
        j.CreateAxisAttr("Y")
        j.CreateBody0Rel().SetTargets([ch.GetPath()])
        j.CreateBody1Rel().SetTargets([w.GetPath()])
        # Chassis frame is scaled: local offsets are divided by the scale.
        j.CreateLocalPos0Attr(Gf.Vec3f(dx / 0.8, dy / 0.5, -0.1 / 0.1))
        j.CreateLocalPos1Attr(Gf.Vec3f(0, 0, 0))
        drive = UsdPhysics.DriveAPI.Apply(j.GetPrim(), "angular")
        drive.CreateTypeAttr("force")
        drive.CreateTargetVelocityAttr(180.0)  # deg/s: about 0.47 m/s on r = 0.15 m
        drive.CreateDampingAttr(1e4)
        drive.CreateStiffnessAttr(0.0)
        drive.CreateMaxForceAttr(1e3)
    return {"chassis": f"{root}/chassis", "x0": float(x)}


def _render(app, stage, pts, out: Path, args) -> dict:
    """One RGB and semantic segmentation frame from an elevated camera over the scene."""
    import numpy as np
    import omni.replicator.core as rep

    centre = pts.mean(0)
    span = float(np.ptp(pts[:, :2], axis=0).max())
    eye = (float(centre[0]), float(centre[1] - 0.9 * span), float(centre[2] + 0.6 * span))
    cam = rep.create.camera(position=eye, look_at=tuple(float(v) for v in centre))
    rp = rep.create.render_product(cam, (args.width, args.height))
    writer = rep.WriterRegistry.get("BasicWriter")
    writer.initialize(
        output_dir=str(out / "render"),
        rgb=True,
        semantic_segmentation=True,
        colorize_semantic_segmentation=True,
    )
    writer.attach([rp])
    for _ in range(3):  # let the RTX renderer converge a little
        app.update()
    rep.orchestrator.step(rt_subframes=8)
    rep.orchestrator.wait_until_complete()
    rgb = sorted((out / "render").glob("rgb_*.png"))
    classes: set[str] = set()
    for f in (out / "render").glob("semantic_segmentation_labels_*.json"):
        for v in json.loads(f.read_text()).values():
            cls = v.get("class") if isinstance(v, dict) else None
            if cls:
                classes.update(c.strip() for c in str(cls).split(","))
    return {"rgb": str(rgb[-1]) if rgb else None, "classes": sorted(classes)}


if __name__ == "__main__":
    sys.exit(main())
