# /// script
# requires-python = ">=3.10"
# dependencies = ["manifold3d>=3.0", "numpy"]
# ///
"""3D-printable test rig for the scan kit (STL, mm), for a 256 x 256 x 256 bed.

Run: uv run docs/kit-mekanik/uretim/make_test_stl.py

The printed rig replaces the welded K1 block of direk-imalat.html (OK-MEK-001 Rev C)
for bench, hand-carried and cart tests only. One straight 40x40 T-slot profile
(slot 8, "sigma profil") is the spine; everything on it is printed. The profile
runs up to the camera cage (it also replaces the Ø20 neck 1.4), so the camera and
antenna heights follow the drawing.

Nothing is drilled into the profile: every part is held by M5 screws into T-nuts
(slot 8, hammer-head nuts that drop in from the front). The sleeves carry two
screws on each of two neighbouring faces (+x and +y), which pull the profile into
that corner of the bore, so a part goes back to the same place after refitting.
The LiDAR base is a through-sleeve: it can sit flush with the profile's bottom end
(the profile then stands on the carrier) or slide up the profile.

Axes as in the drawing: x forward, y left, z up. z = 0 is the underside of the
LiDAR base (same as the underside of 1.2). Each part is modelled in its mounted
position and then turned into its print orientation and dropped onto the bed.
"""
from functools import reduce
from math import sqrt
from pathlib import Path
import struct

import numpy as np
from manifold3d import CrossSection, Manifold

OUT = Path(__file__).resolve().parent.parent / "stl-test"
SEG = 64

PROFILE = 40.0                 # 40x40 T-slot profile, slot 8
SOCK = PROFILE + 0.5           # sleeve bore (PETG prints slightly tight)
SW = 6.0                       # sleeve wall
SO = SOCK / 2 + SW             # sleeve outer half width = 26.25
M5 = 5.5                       # clearance for the M5 screws into the T-nuts
WASHER = 15.0                  # DIN 9021 M5 washer, outer diameter (clearance check)

BASE_T = 10.0                  # LiDAR base plate thickness
BASE_SLEEVE_TOP = 70.0         # the base's sleeve: z 0..70, the profile passes through
TUBE_TOP = 930.0               # top end of the profile (eye-level layout; length 930)
CAP_Z0 = 860.0                 # bottom of the head's sleeve
CAMERA_SEAT = 950.0            # top of the crossbar (as on the drawing)
POST_TOP = 1100.0
TOP_T = 6.0

ANTENNA_D = 30.0               # ANT-M7 measured diameter; bore = d + 0.5 (drawing p. 9)
L2_HOLES = []                  # [(x, y), ...] relative to the L2 centre, once measured


# ---------------------------------------------------------------- helpers
def box(x0, x1, y0, y1, z0, z1):
    return Manifold.cube((x1 - x0, y1 - y0, z1 - z0)).translate((x0, y0, z0))


def cyl_z(x, y, z0, z1, d, seg=SEG):
    return Manifold.cylinder(z1 - z0, d / 2, circular_segments=seg).translate((x, y, z0))


def cyl_x(y, z, x0, x1, d):
    return Manifold.cylinder(x1 - x0, d / 2, circular_segments=SEG).rotate((0, 90, 0)).translate((x0, y, z))


def cyl_y(x, z, y0, y1, d):
    return Manifold.cylinder(y1 - y0, d / 2, circular_segments=SEG).rotate((-90, 0, 0)).translate((x, y0, z))


def ccw(pts):
    area = sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(pts, pts[1:] + pts[:1]))
    return CrossSection([pts if area > 0 else pts[::-1]])


def prism_xz(pts, y0, y1):
    """Polygon in the xz plane, extruded from y0 to y1."""
    m = ccw(pts).extrude(y1 - y0)                        # (a, b, e) -> (a, y1 - e, b)
    return m.transform(np.array([[1, 0, 0, 0], [0, 0, -1, y1], [0, 1, 0, 0]], dtype=float))


def prism_yz(pts, x0, x1):
    """Polygon in the yz plane, extruded from x0 to x1."""
    m = ccw(pts).extrude(x1 - x0)
    return m.transform(np.array([[0, 0, 1, x0], [1, 0, 0, 0], [0, 1, 0, 0]], dtype=float))


def hexagon(x, y, z0, z1, af):
    return Manifold.cylinder(z1 - z0, af / sqrt(3), circular_segments=6).translate((x, y, z0))


def union(*parts):
    return reduce(lambda a, b: a + b, parts)


def on_bed(m):
    lo = m.bounding_box()
    return m.translate((-(lo[0] + lo[3]) / 2, -(lo[1] + lo[4]) / 2, -lo[2]))


def sleeve(z0, z1):
    return box(-SO, SO, -SO, SO, z0, z1) - box(-SOCK / 2, SOCK / 2, -SOCK / 2, SOCK / 2, z0 - 1, z1 + 1)


def slot_screws(zs):
    """M5 holes on the slot centre lines of the +x and +y faces, at the heights zs."""
    holes = [cyl_x(0, z, 0, SO + 1, M5) for z in zs]
    holes += [cyl_y(0, z, 0, SO + 1, M5) for z in zs]
    return holes


# ---------------------------------------------------------------- A: LiDAR base
def lidar_base():
    """Replaces 1.2: plate with the L2 seat 150 mm ahead of the profile, through-sleeve.

    Keeps 1.2's 90x90 pattern (Ø8.5) and the two Ø6.2 pin holes, so the same part
    also sits on an aluminium K2 flange (2.2) later (base flush with the profile end).
    """
    x0, x1, hy = -55.0, 190.0, 60.0
    plate = box(x0, x1, -hy, hy, 0, BASE_T)
    sl_top = BASE_SLEEVE_TOP
    body = plate + sleeve(BASE_T, sl_top)
    # ribs: two forward to the L2 seat, two back, one on each side
    ribs = []
    for y in (-18, 18):
        ribs.append(prism_xz([(SO - 1, BASE_T), (108, BASE_T), (SO - 1, sl_top - 5)], y - 3, y + 3))
        ribs.append(prism_xz([(-SO + 1, BASE_T), (-SO + 1, sl_top - 5), (x0 + 3, BASE_T)], y - 3, y + 3))
    for s in (-1, 1):
        ribs.append(prism_yz([(s * (SO - 1), BASE_T), (s * (hy - 3), BASE_T), (s * (SO - 1), sl_top - 5)], -17, -11))
    body = union(body, *ribs)
    cut = slot_screws((25, 55))
    cut.append(box(-SOCK / 2, SOCK / 2, -SOCK / 2, SOCK / 2, -1, BASE_T + 1))   # through
    for x in (-45, 45):
        for y in (-45, 45):
            cut.append(cyl_z(x, y, -1, BASE_T + 1, 8.5))
    for x, y in ((45, 0), (0, -45)):
        cut.append(cyl_z(x, y, -1, BASE_T + 1, 6.2))
    # L2 seat: 75.6 square, 1 mm deep, forward arrow engraved beside it, centre dimple
    cut.append(box(150 - 37.8, 150 + 37.8, -37.8, 37.8, BASE_T - 1, BASE_T + 1))
    cut.append(cyl_z(150, 0, BASE_T - 2, BASE_T + 1, 2, 16))
    arrow = ccw([(118, 47), (165, 47), (165, 43), (180, 50), (165, 57), (165, 53), (118, 53)])
    cut.append(arrow.extrude(1.2).translate((0, 0, BASE_T - 0.8)))
    for x, y in L2_HOLES:
        cut.append(cyl_z(150 + x, y, -1, BASE_T + 1, 3.4))
    return body - union(*cut)


# ---------------------------------------------------------------- B: head (cap + cage)
def head():
    """Replaces 1.3-1.8 and the neck: cap over the profile top, camera cage, F9P seat.

    The profile's top end bears on the cap's ceiling, so the camera and antenna
    heights are set by the profile length alone."""
    z0, zt = CAP_Z0, TUBE_TOP
    px0, px1 = 36.0, 46.0                                  # posts: |x| from 36 to 46, 10 thick
    parts = [sleeve(z0, zt), box(-SO, SO, -SO, SO, zt, zt + 12)]    # sleeve + ceiling
    parts.append(box(-px1, px1, -10, 10, zt, CAMERA_SEAT))          # crossbar (1.5)
    for s in (-1, 1):
        # 45° gusset under each end of the crossbar (prints without support)
        parts.append(prism_xz([(s * (SO - 1), zt - (px1 - SO) - 1), (s * (SO - 1), zt), (s * px1, zt)], -10, 10))
        xa, xb = sorted((s * px0, s * px1))
        parts.append(box(xa, xb, -10, 10, CAMERA_SEAT, POST_TOP))   # post (1.6)
        # 45° chamfers under the top plate, so the plate bridges only 42 mm
        parts.append(prism_xz([(s * px0, POST_TOP - 15), (s * px0, POST_TOP), (s * (px0 - 15), POST_TOP)], -10, 10))
        # boss for the side screw (B14, M6) with a chamfer underneath
        bx0, bx1 = sorted((s * px1, s * (px1 + 12)))
        parts.append(box(bx0, bx1, -10, 10, 1000, 1020))
        parts.append(prism_xz([(s * px1, 988), (s * px1, 1000), (s * (px1 + 12), 1000)], -10, 10))
    parts.append(box(-px1, px1, -10, 10, POST_TOP, POST_TOP + TOP_T))   # top plate (1.7)
    # F9P seat on the rear face: foam tape on the outer face, strap through the tunnel
    parts.append(box(-SO - 8.75, -SO + 1, -SO, SO, z0, z0 + 58))
    body = union(*parts)

    cut = slot_screws((z0 + 10, z0 + 35))                  # below the crossbar gussets
    cut.append(box(-SO - 6, -SO - 2.5, -SO - 1, SO + 1, z0 + 18, z0 + 40))   # strap tunnel 22 x 3.5
    # camera: 1/4"-20 nut pocket from below + stud hole (B9, B10)
    cut.append(hexagon(0, 0, zt - 1, zt + 6, 11.4))
    cut.append(cyl_z(0, 0, zt, CAMERA_SEAT + 1, 6.6))
    # side screws B14: M6 along x, nut slot open towards +y
    cut.append(cyl_x(0, 1010, -70, 70, 6.5))
    for s in (-1, 1):
        nx0, nx1 = sorted((s * (px1 + 3.5), s * (px1 + 9)))
        cut.append(box(nx0, nx1, -5.9, 11, 1010 - 5.15, 1010 + 5.15))
    # coax hole through the rear post (Ø10 along x, below the top plate)
    cut.append(cyl_x(0, 1078, -60, -20, 10))
    # top plate: SMA bulkhead (B15) and the two collar screws (B16)
    cut.append(cyl_z(0, 0, POST_TOP - 1, POST_TOP + TOP_T + 1, 6.5))
    for x in (-17.6, 17.6):
        cut.append(cyl_z(x, 0, POST_TOP - 1, POST_TOP + TOP_T + 1, 3.4))
    return body - union(*cut)


# ---------------------------------------------------------------- C: antenna collar
def antenna_collar():
    """1.11: Ø40 ring around the antenna, 2x M3 from below (screws cut their own thread)."""
    bore = ANTENNA_D + 0.5
    ring = cyl_z(0, 0, 0, 15, 40) - cyl_z(0, 0, -1, 16, bore)
    holes = union(*(cyl_z(x, 0, -1, 8, 2.6, 24) for x in (-17.6, 17.6)))
    return ring - holes


# ---------------------------------------------------------------- D, E: rear plates
def rear_plate(w, h, hole_z, slots=()):
    """1.9 / 1.10: plate on the profile's rear face, ribs that straddle the profile.

    Modelled flat: x across (= y on the kit), y up the profile, z = thickness (towards
    the profile). Countersunk M5 screws (DIN 7991) on the slot centre line into
    T-nuts in the rear slot, heads flush with the device face; the plate slides
    along the slot to any height.
    """
    t = 6.0
    plate = box(-w / 2, w / 2, 0, h, 0, t)
    ribs = [box(-27, -21, 0, h, t, t + 8), box(21, 27, 0, h, t, t + 8)]
    edge = [box(-w / 2, -w / 2 + 4, 0, h, t, t + 6), box(w / 2 - 4, w / 2, 0, h, t, t + 6)]
    body = union(plate, *ribs, *edge)
    cut = [cyl_z(0, z, -1, t + 10, M5) for z in hole_z]
    # 90° countersink, Ø10.4 at the device face
    cut += [Manifold.cylinder(3.0, 5.7, 2.7, circular_segments=SEG).translate((0, z, -0.5))
            for z in hole_z]
    cut += [box(x0, x1, y0, y1, -1, t + 10) for x0, x1, y0, y1 in slots]
    return body - union(*cut)


def battery_plate():
    """1.10: 100 x 180; adapter holes drilled in place; slots for the battery strap (B19)."""
    slots = [(-44, -40, 77, 103), (40, 44, 77, 103)]
    return rear_plate(100, 180, (30, 150), slots)


def box_plate():
    """1.9: 150 x 220; the box's corner holes are drilled in place."""
    return rear_plate(150, 220, (30, 190))


# ---------------------------------------------------------------- T0: fit test
def fit_test():
    """Short slice of the sleeve with the camera nut pocket and one slot screw hole:
    print it first and check that the profile slides in by hand, the screw clamps
    on a T-nut without bottoming in the slot, and the 1/4"-20 nut drops in."""
    h = 20.0
    ring = sleeve(0, h) + box(SO - 1, SO + 16, -10, 10, 0, h)
    return ring - hexagon(SO + 8, 0, 4, h + 1, 11.4) - cyl_z(SO + 8, 0, -1, h + 1, 6.6) \
        - cyl_y(0, h / 2, 0, SO + 1, M5)


# ---------------------------------------------------------------- output
def write_stl(m, path):
    mesh = m.to_mesh()
    v = np.asarray(mesh.vert_properties, dtype=np.float32)[:, :3]
    t = np.asarray(mesh.tri_verts, dtype=np.int64)
    tri = v[t]
    n = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    rec = np.zeros(len(t), dtype=[("n", "<f4", 3), ("v", "<f4", (3, 3)), ("a", "<u2")])
    rec["n"], rec["v"] = n, tri
    with open(path, "wb") as f:
        f.write(b"OK-MEK-001 Rev C test rig, 40x40 slot 8 profile".ljust(80, b" "))
        f.write(struct.pack("<I", len(t)))
        f.write(rec.tobytes())


PARTS = {
    # name: (builder, print orientation as rotation in degrees)
    "T0_kovan_deneme": (fit_test, (0, 0, 0)),
    "T1_lidar_ayagi": (lidar_base, (0, 0, 0)),
    "T2_kafa_kafes": (head, (0, 0, 0)),          # sleeve opening down on the bed
    "T3_anten_bilezigi": (antenna_collar, (0, 0, 0)),
    "T4_aku_plakasi": (battery_plate, (0, 0, 0)),
    "T5_kutu_plakasi": (box_plate, (0, 0, 0)),
}


def main():
    OUT.mkdir(exist_ok=True)
    for old in OUT.glob("*.stl"):
        old.unlink()
    for name, (build, rot) in PARTS.items():
        m = build()
        assert m.status().name == "NoError", (name, m.status())
        if m.decompose().__len__() != 1:
            raise SystemExit(f"{name}: {len(m.decompose())} separate bodies")
        m = on_bed(m.rotate(rot))
        b = m.bounding_box()
        size = (b[3] - b[0], b[4] - b[1], b[5] - b[2])
        if max(size) > 256:
            raise SystemExit(f"{name}: {size} does not fit a 256 mm bed")
        write_stl(m, OUT / f"{name}.stl")
        print(f"{name}: {size[0]:.0f} x {size[1]:.0f} x {size[2]:.0f} mm, "
              f"{m.volume() / 1000:.0f} cm³ solid, genus {m.genus()}")


if __name__ == "__main__":
    main()
