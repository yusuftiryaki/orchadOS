"""CPU physics check of an orchadOS scene.usda with NVIDIA Newton (no GPU, no Isaac Sim).

Newton (Warp, Apache-2.0) reads UsdPhysics like Isaac Sim does, but it is a different
solver: this shows that the file's colliders, material binding and units are read by
a UsdPhysics consumer and behave, not that PhysX in Isaac Sim does the same
(docs/simulasyon-sahneleri.md §14.6). Own environment, Python 3.12:

    uv venv -p 3.12 /tmp/newton && VIRTUAL_ENV=/tmp/newton uv pip install \
        "newton[importers]==1.8.0" usd-core scipy
    /tmp/newton/bin/python services/pipeline/scripts/newton_check.py <scene>/usd/scene.usda

Imports the stage (``ModelBuilder.add_usd``), drops six 0.3 m boxes 1 m above open
ground, slides one at 3 m/s at a trunk, steps N seconds (XPBD, 600 Hz) and checks that
the boxes rest on the terrain (bottom face within 5 cm of the ground triangle, speed
under 5 cm/s) and the slid box stops at the trunk. A control run without that trunk
must let the box pass the same point. Prints JSON and PASS or FAIL (exit 0 or 1).
"""

from __future__ import annotations

import argparse
import json
import sys
import time

H = 0.15  # box half size, m


def _run(path: str, seconds: float, no_trunk: bool) -> dict:
    import newton
    import numpy as np
    import warp as wp
    from pxr import Usd, UsdGeom
    from scipy.interpolate import LinearNDInterpolator

    stage = Usd.Stage.Open(path)
    pts = np.array(UsdGeom.Mesh(stage.GetPrimAtPath("/World/Ground")).GetPointsAttr().Get())
    zfun = LinearNDInterpolator(pts[:, :2], pts[:, 2])
    trunks = []
    for prim in stage.Traverse():
        if prim.GetName() == "trunk" and prim.IsA(UsdGeom.Cylinder):
            m = UsdGeom.Xformable(prim).ComputeLocalToWorldTransform(Usd.TimeCode.Default())
            c = m.ExtractTranslation()
            r = UsdGeom.Cylinder(prim).GetRadiusAttr().Get()
            trunks.append((c[0], c[1], r, str(prim.GetPath())))
    tx, ty, tr, tpath = trunks[len(trunks) // 2]

    builder = newton.ModelBuilder()
    t0 = time.time()
    builder.add_usd(path, ignore_paths=[tpath] if no_trunk else None)
    imported = {
        "import_s": round(time.time() - t0, 2),
        "shapes": builder.shape_count,
        "bodies": builder.body_count,
        "by_type": {},
        "ground_mu": None,
    }
    names = {int(v): k for k, v in vars(newton.GeoType).items() if isinstance(v, int)}
    for st in builder.shape_type:
        k = names.get(int(st), str(st))
        imported["by_type"][k] = imported["by_type"].get(k, 0) + 1
    for i, label in enumerate(builder.shape_label):
        if str(label) == "/World/Ground":
            imported["ground_mu"] = round(float(builder.shape_material_mu[i]), 3)

    rng = np.random.default_rng(1)
    margin = min(10.0, 0.2 * float(np.ptp(pts[:, :2], axis=0).min()))  # small scenes
    lo, hi = pts[:, :2].min(0) + margin, pts[:, :2].max(0) - margin
    txy = np.array([(t[0], t[1]) for t in trunks])
    bodies = []
    while len(bodies) < 6:
        x, y = rng.uniform(lo, hi)
        z = float(zfun(x, y))
        if np.isnan(z) or np.min(np.hypot(txy[:, 0] - x, txy[:, 1] - y)) < 4.0:
            continue  # off the mesh, or under a crown
        b = builder.add_body(xform=wp.transform(wp.vec3(x, y, z + 1.0), wp.quat_identity()))
        builder.add_shape_box(b, hx=H, hy=H, hz=H)
        bodies.append(("drop", b))
    sx = tx - tr - H - 0.25  # 0.25 m short of the trunk
    sz = float(zfun(sx, ty))
    push = builder.add_body(xform=wp.transform(wp.vec3(sx, ty, sz + H + 0.05), wp.quat_identity()))
    builder.add_shape_box(push, hx=H, hy=H, hz=H)
    bodies.append(("push", push))

    model = builder.finalize(device="cpu")
    solver = newton.solvers.SolverXPBD(model, iterations=10)
    s0, s1 = model.state(), model.state()
    qd = s0.body_qd.numpy()
    qd[push] = [3.0, 0, 0, 0, 0, 0]  # linear first
    s0.body_qd.assign(qd)
    control = model.control()
    pipe = newton.CollisionPipeline(model)
    contacts = pipe.contacts()
    dt = 1.0 / 600.0
    max_x = -1e9
    t0 = time.time()
    for k in range(int(seconds / dt)):
        s0.clear_forces()
        pipe.collide(s0, contacts)
        solver.step(s0, s1, control, contacts, dt)
        s0, s1 = s1, s0
        if k % 30 == 0:
            max_x = max(max_x, float(s0.body_q.numpy()[push][0]))
    q, v = s0.body_q.numpy(), s0.body_qd.numpy()
    rows, ok = [], True
    for kind, i in bodies:
        x, y, z = (float(c) for c in q[i][:3])
        gap = z - H - float(zfun(x, y))
        speed = float(np.linalg.norm(v[i][:3]))
        row = {"kind": kind, "x": round(x, 3), "y": round(y, 3), "gap_m": round(gap, 4)}
        row["speed"] = round(speed, 4)
        ok &= abs(gap) < 0.05 and speed < 0.05
        if kind == "push":
            row["max_x_minus_trunk_contact_m"] = round(max_x - (tx - tr - H), 4)
            stopped = max_x <= tx - tr - H + 0.03
            ok &= stopped != no_trunk
        rows.append(row)
    return {
        "trunk_removed": no_trunk,
        "import": imported,
        "sim_s": seconds,
        "wall_s": round(time.time() - t0, 1),
        "bodies": rows,
        "pass": bool(ok),
    }


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("usd")
    ap.add_argument("--seconds", type=float, default=5.0)
    args = ap.parse_args()
    import warp as wp

    wp.config.quiet = True
    wp.set_device("cpu")
    runs = [_run(args.usd, args.seconds, no_trunk) for no_trunk in (False, True)]
    ok = all(r["pass"] for r in runs)
    print(json.dumps(runs, indent=1))
    print("PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
