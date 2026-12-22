# /// script
# requires-python = ">=3.10"
# dependencies = ["manifold3d>=3.0,<3.4", "numpy"]
# ///
"""3D-printable test rig for the scan kit (STL, mm), for a 256 x 256 x 256 bed.

Run: uv run docs/kit-mekanik/uretim/make_test_stl.py

The printed rig replaces the welded K1 block of direk-imalat.html (OK-MEK-001 Rev C)
for bench, hand-carried and cart tests only. Two pieces of 40x40 T-slot profile
(slot 8, "sigma profil") carry everything: a 1000 mm upright spine and a 200 mm
horizontal LiDAR arm, joined by two die-cast corner brackets (40x40, slot 8), one
above and one below the arm. The aluminium takes the LiDAR's bending load; the
printed LiDAR plate only sits flat on the arm. The spine runs up to the camera
cage (it also replaces the Ø20 neck 1.4).

Nothing is drilled into the profiles: every part is held by M6 x 16 socket head
screws (DIN 912) into flat sliding nuts (slot 8, M6), the screw-and-nut sets the
owner already has. The nuts go in from a profile end only, so they are slid into
place before the part goes on. The head's sleeve carries
two screws on each of two neighbouring faces (+x and +y), which pull the profile
into that corner of the bore, so it goes back to the same place after refitting.

Axes as in the drawing: x forward, y left, z up. z = 0 is the spine's bottom end,
x = y = 0 its axis. Each part is modelled in its mounted position and then turned
into its print orientation and dropped onto the bed.
"""
from functools import reduce
from math import sqrt
from pathlib import Path
import struct

import numpy as np
from manifold3d import CrossSection, Manifold

OUT = Path(__file__).resolve().parent.parent / "stl-test"
SEG = 64

PROFILE = 40.0                 # 40x40 T-slot profile, slot 8 (nominal)
PROFILE_FIT = 40.3             # measured on the supplied profile (2026-12-08)
# Sleeve bore. PETG prints the bore about 0.2 under size (T0 at 40.5 came out 40.3,
# and the 40.3 profile went in only by force), so 40.8 prints to about 40.6: 0.3 slide.
SOCK = PROFILE_FIT + 0.5
SW = 6.0                       # sleeve wall
SO = SOCK / 2 + SW             # sleeve outer half width = 26.4
M5 = 5.5                       # clearance for an M5 screw (T0 only)
M6 = 6.6                       # clearance for the M6 x 16 socket heads everywhere
# The supplied screw-and-nut sets are M6 x 16 socket heads on flat sliding nuts
# (thread measured 5.7, 2026-12-09). Under the head every part keeps 5–7.6 mm of
# material, so the screw reaches 8.4–11 mm into the slot: through the slot's lip and
# the nut, as on the owner's own connection plates.
M6_CB_D, M6_CB_H = 11.0, 6.5   # counterbore for the head (DIN 912 M6: Ø10 x 6)
T1_UNDER_HEAD = 5.5            # T1 material under the sunk head

# Spine and arm (two profile pieces, ends cut square)
TUBE_TOP = 1000.0              # spine length; its top end bears on the head's ceiling
ARM_LEN = 200.0                # LiDAR arm, from the spine's front face forward
ARM_X0 = PROFILE / 2           # the arm butts against the spine's front face
ARM_X1 = ARM_X0 + ARM_LEN      # = 220
ARM_Z0 = 50.0                  # underside of the arm; room for the lower bracket below it
ARM_TOP = ARM_Z0 + PROFILE     # = 90
BRACKET = 40.0                 # corner bracket leg (40 series); checked against ARM_Z0

# LiDAR plate (T1) and the L2 on it
SEAT_D = 1.0                   # depth of the L2 seat in T1
PLATE_T = SEAT_D + M6_CB_H + T1_UNDER_HEAD   # T1 thickness = 13; the M6 heads sink below the seat
L2_HALF = 37.8                 # seat half width (L2 base 75 + 0.6)
L2_X = ARM_X1 - 40.0           # L2 centre: the plate ends flush with the arm = 180
L2_BASE_Z = ARM_TOP + PLATE_T - SEAT_D   # L2 underside = point-cloud origin O = 102
L2_MID_Z = L2_BASE_Z + 32.5    # mid-height of the 65 mm body
# L2 bottom: 4 x M3 (6 deep) on a Ø51 circle at -22.5° + k·90° from the L2's +X
# (manual 2024.10 v1.1, p. 8; +X = away from the outlet, p. 10). The L2's +X points
# forward (+x). Two holes sit over the arm and cannot take a screw from below; the
# two beside the arm hold the L2 (with the seat).
L2_HOLE_R = 25.5
L2_HOLES = [(round(L2_HOLE_R * np.cos(np.radians(a)), 2), round(L2_HOLE_R * np.sin(np.radians(a)), 2))
            for a in (-22.5, 67.5, 157.5, 247.5)]
L2_SCREWS = [(x, y) for x, y in L2_HOLES if abs(y) > PROFILE / 2]
M3_HEAD = 5.5                  # DIN 912 M3 head diameter
T1_SCREWS_X = (L2_X - 20.0, L2_X + 20.0)   # M6 socket heads, sunk, into sliding nuts in the arm's top slot
T1_M3_GRIP = 7.0               # plate under the seat at the L2's screws: M3 x 12 gives 5 into the L2

# Head (T2), relative to the spine's top end
CAP_Z0 = TUBE_TOP - 70.0       # bottom of the head's sleeve
CAMERA_SEAT = TUBE_TOP + 20.0  # top of the crossbar
POST_TOP = TUBE_TOP + 170.0
TOP_T = 6.0
Z_B14 = TUBE_TOP + 80.0        # camera side screws (M6 x 40: head at |x| 58, camera face at 25)
Z_COAX = TUBE_TOP + 148.0      # antenna cable through the rear post
CAMERA_MID_Z = TUBE_TOP + 110.0   # camera base + 85 (assumed)
CAM_PLATE = 2.0                # plate between the adapter's collar and the nut
CAM_NUT_AF, CAM_NUT_H = 11.4, 6.0   # pocket for a 1/4"-20 hex nut (7/16" = 11.1 AF, 5.6 thick)
ANTENNA_BASE_Z = POST_TOP + TOP_T + 8.0

ANTENNA_D = 28.0               # ANT-M7 base, measured 2026-12-09; bore = d + 0.5 (prints ~0.2 under)

assert ARM_Z0 >= BRACKET + 5, "no room for the lower bracket under the arm"
assert len(L2_SCREWS) == 2
for _x, _y in L2_SCREWS:      # screw heads pass beside the arm when fitted from below
    assert abs(_y) - M3_HEAD / 2 >= PROFILE / 2 + 0.5, (_x, _y)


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
    """M6 holes on the slot centre lines of the +x and +y faces, at the heights zs."""
    holes = [cyl_x(0, z, 0, SO + 1, M6) for z in zs]
    holes += [cyl_y(0, z, 0, SO + 1, M6) for z in zs]
    return holes


# ---------------------------------------------------------------- A: LiDAR plate
def lidar_plate():
    """T1: flat plate on top of the arm's front end, L2 seat on top.

    Two M6 socket heads go into sliding nuts in the arm's top slot; their heads sink
    in counterbores below the seat floor, under the L2, so the plate goes on first.
    The L2 then drops into the seat and is held by two M3 x 12 from below, through
    the plate's wings beside the arm, counterbored from below so that 7 mm of plate
    is left under the seat.
    """
    x0, x1, hy = L2_X - 40.0, ARM_X1, 48.0
    z0, z1 = ARM_TOP, ARM_TOP + PLATE_T
    body = box(x0, x1, -hy, hy, z0, z1)
    cut = [box(L2_X - L2_HALF, L2_X + L2_HALF, -L2_HALF, L2_HALF, z1 - SEAT_D, z1 + 1)]
    floor = z1 - SEAT_D
    cut.append(cyl_z(L2_X, 0, floor - 1, z1 + 1, 2, 16))                 # centre dimple
    for x in T1_SCREWS_X:
        cut.append(cyl_z(x, 0, z0 - 1, z1 + 1, M6))
        cut.append(cyl_z(x, 0, floor - M6_CB_H, z1 + 1, M6_CB_D))
    for x, y in L2_SCREWS:
        cut.append(cyl_z(L2_X + x, y, z0 - 1, z1 + 1, 3.4))
        cut.append(cyl_z(L2_X + x, y, z0 - 1, floor - T1_M3_GRIP, 6.5))
    # forward arrow on the left margin, beside the seat
    arrow = ccw([(150, 41.5), (190, 41.5), (190, 40), (204, 43.5), (190, 47), (190, 45.5), (150, 45.5)])
    cut.append(arrow.extrude(1.2).translate((0, 0, z1 - 0.8)))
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
        parts.append(box(bx0, bx1, -10, 10, Z_B14 - 10, Z_B14 + 10))
        parts.append(prism_xz([(s * px1, Z_B14 - 22), (s * px1, Z_B14 - 10), (s * (px1 + 12), Z_B14 - 10)], -10, 10))
    parts.append(box(-px1, px1, -10, 10, POST_TOP, POST_TOP + TOP_T))   # top plate (1.7)
    # F9P seat on the rear face: foam tape on the outer face, strap through the tunnel
    parts.append(box(-SO - 8.75, -SO + 1, -SO, SO, z0, z0 + 58))
    body = union(*parts)

    cut = slot_screws((z0 + 10, z0 + 35))                  # below the crossbar gussets
    cut.append(box(-SO - 6, -SO - 2.5, -SO - 1, SO + 1, z0 + 18, z0 + 40))   # strap tunnel 22 x 3.5
    # camera: a 1/4"-20 male-male adapter with a collar (JJC GM1414, 19 long, collar
    # Ø16) stands on the seat; its lower thread goes through the 2 mm plate into a plain
    # 1/4"-20 nut held in a hex pocket right under it. The nut slides in from the left (+y)
    # before the adapter goes in; the pocket keeps it from turning, so
    # the adapter is screwed in by hand until the collar sits on the plate. The camera's
    # direction is then set by the cage posts and the B14 side screws, not by the thread.
    # Works with a lower thread from about 4 mm long.
    nut_z0 = CAMERA_SEAT - CAM_PLATE - CAM_NUT_H
    cut.append(cyl_z(0, 0, zt, CAMERA_SEAT + 1, 6.6))
    cut.append(hexagon(0, 0, nut_z0, nut_z0 + CAM_NUT_H, CAM_NUT_AF).rotate((0, 0, 30)))
    cut.append(box(-CAM_NUT_AF / 2, CAM_NUT_AF / 2, 0, 11, nut_z0, nut_z0 + CAM_NUT_H))
    # side screws B14: M6 along x, nut slot open towards +y
    cut.append(cyl_x(0, Z_B14, -70, 70, 6.5))
    for s in (-1, 1):
        nx0, nx1 = sorted((s * (px1 + 3.5), s * (px1 + 9)))
        cut.append(box(nx0, nx1, -5.9, 11, Z_B14 - 5.15, Z_B14 + 5.15))
    # coax hole through the rear post (Ø10 along x, below the top plate)
    cut.append(cyl_x(0, Z_COAX, -60, -20, 10))
    # top plate: SMA bulkhead (B15) and the two collar screws (B16)
    cut.append(cyl_z(0, 0, POST_TOP - 1, POST_TOP + TOP_T + 1, 6.5))
    for x in (-17.6, 17.6):
        cut.append(cyl_z(x, 0, POST_TOP - 1, POST_TOP + TOP_T + 1, 3.4))
    return body - union(*cut)


# ---------------------------------------------------------------- C: antenna collar
def antenna_collar():
    """1.11: Ø40 ring around the antenna, 2x M3 x 12 machine screws from below that cut
    their own thread in the PETG. Ø2.9 prints at about 2.7: the screw turns in with
    the hex key (2.6 printed too tight, 2026-12-09)."""
    bore = ANTENNA_D + 0.5
    ring = cyl_z(0, 0, 0, 15, 40) - cyl_z(0, 0, -1, 16, bore)
    holes = union(*(cyl_z(x, 0, -1, 8, 2.9, 24) for x in (-17.6, 17.6)))
    return ring - holes


# ---------------------------------------------------------------- D: battery box
# Battery box (T4) on the profile's rear face, just below T5. Sized for the two packs
# on hand: the S-link P300 power bank 168 x 83 x 33 (the Pi; measured 22 Dec 2026)
# and the 4S pack 40 x 75 x 40 (LiDAR through its step-down; measured 11 Dec 2026),
# side by side in two bays. Both stand upright on the bottom wall.
# P300 (owner, 22 Dec 2026): USB-A and Type-C ports on the top short end (83 x 33),
# LCD on the broad face, power button on the right long side, upper half, as seen
# with the LCD towards you and the ports up. In the box the LCD faces out (-z), so
# the bank goes in the -x bay (the kit's right, -y; on the right when seen from behind),
# its button against that bay's outer wall, and its ports face the top end wall; the
# plugs and their cables bend in the room above the bank.
# Modelled like T5: x across, y up the profile, z = 0 the floor's back face on the
# profile, the box opens towards -z.
P300_W, P300_L, P300_T = 83.0, 168.0, 33.0
PACK_W, PACK_L, PACK_T = 40.0, 75.0, 40.0             # 4S
BATT_BAYS = (P300_W + 2.0, PACK_W + 2.0)              # bay widths inside: 85, 42
BATT_DIV, BATT_WALL, BATT_FLOOR = 2.5, 3.0, 5.5
BATT_IN_H = 44.0                                      # inside depth
P300_PAD = BATT_IN_H - P300_T - 1.0                   # = 10: ribs lift the bank to 1 mm under the rim
PLUG_ROOM = 35.0                                      # above the bank: plug (≤ 25) + cable bend
BATT_IN_L = P300_L + 1.5 + PLUG_ROOM                  # inside length (up the profile) = 204.5
BATT_TAB = 16.0                                       # screw tabs beyond the end walls
BATT_W = sum(BATT_BAYS) + BATT_DIV + 2 * BATT_WALL
BATT_L = BATT_IN_L + 2 * BATT_WALL + 2 * BATT_TAB
BATT_H = BATT_FLOOR + BATT_IN_H
BATT_SCREWS_Y = (BATT_TAB / 2, BATT_L - BATT_TAB / 2)
BATT_STRAP_Y = (48.0, 75.0)                           # strap slots and groove, 25 mm strap
# P300 port end (owner's photo, 22 Dec 2026; scaled from the 12.5 mm USB-A openings):
# a row of three USB-A across the face, centres about 18, 40 and 61 mm from one side,
# openings 12 mm from that side and 15 mm from the other, centred 15-18 mm from either
# broad face; above them Type-C, micro-USB in and a slot, centred 10 mm from one face.
# Which broad face carries the LCD is not known, so nothing may cover the face between
# the outer ports' plugs: the P300 is stopped by two corner posts at the bay's sides.
P300_STOP_Y = P300_L + 1.5                            # from the bay's bottom (inside)
P300_POST = 6.0                                       # post width: 5 mm over each side margin
PACK_STOP_Y = PACK_L + 1.5
PACK_STOP_Z = -(BATT_FLOOR + 20.0)                    # 4S: low cross wall = -25.5
BATT_LID = PLUG_ROOM + 1.5 + 18.0                     # half lid: plug room + 18 mm over the bank's top
# Power button window in the -x bay's outer wall, upper half of the bank up to its top
# end: open from the rim down to BUTTON_Z (the wall keeps 8.5 mm against the back).
BUTTON_Y = (P300_L / 2 + 4.0, P300_L)                 # from the bay's bottom (inside)
BUTTON_Z = -(BATT_FLOOR + P300_PAD + 8.5)             # = -24
# Cable notch in the top end wall, at the rim under the lid, over the same x as T5's
# bottom notch (x ±55, z -55 to -30). It reaches down to z = -22, 6.5 mm from the
# P300's back, so a straight plug in either port row passes: the USB-A row (z -31 to -33)
# runs straight into T5; a Type-C near the back face (z -26) bends 4 mm across the gap.
TOP_NOTCH_X, TOP_NOTCH_D = 55.0, 27.5
# Cable-tie slot pairs in the +x bay's outer wall (kit's left), above the 4S, for the L2 cable
# on its way up to T5 (it passes outside the box, on the side away from the button).
TIE_Y = (PACK_STOP_Y + 40.0, BATT_IN_L - 20.0)        # from the bay's bottom (inside)
TIE_Z = (-14.0, -36.0)


def _batt_ears():
    y = BATT_TAB + BATT_WALL + BATT_IN_L - 5
    return [(s * (BATT_W / 2 + 4), y) for s in (-1, 1)]


def battery_box():
    """1.10: open box with two bays, 135.5 x 242.5 x 49.5 (ears add 8 a side).

    - Two M6 socket heads on tabs beyond the end walls, on the slot centre line,
      into sliding nuts in the rear slot; the box slides along the slot.
    - -x bay (the kit's right): the P300 on two 10 mm ribs, LCD out, ports up; above
      it 35 mm for the plugs. +x bay (the kit's left): the 4S. The bottom wall carries both (the spine stands upright);
      two corner posts above the P300 (clear of its ports) and a low wall above the
      4S keep them from jumping up; the half lid (T4b)
      (on last) holds the P300's top end; a 25 mm strap or 20 mm hook-and-loop strap per bay holds
      the packs to the floor: down through a slot at each side of the bay, along a
      groove in the floor's back face, up through the other slot.
    - Window in the -x bay's outer wall for the P300's power button.
    - Cables: out through a 110 x 27.5 notch in the top end wall, at the rim under the
      lid, straight into T5's bottom notch. The L2 cable runs up outside the +x
      wall, tied through two slot pairs. A notch in the bottom end wall is left free.
    - Ears outside the side walls at the top end with Ø2.9 holes for the lid's
      M3 x 12 machine screws (they cut their own thread).
    """
    w, t, f, h = BATT_W / 2, BATT_WALL, BATT_FLOOR, BATT_H
    y0, y1 = BATT_TAB, BATT_L - BATT_TAB                    # outside of the end walls
    yi = y0 + t                                             # inside of the bottom wall
    shell = box(-w, w, y0, y1, -h, 0) - box(-w + t, w - t, y0 + t, y1 - t, -h - 1, -f)
    xd = -w + t + BATT_BAYS[0]                              # divider's left face
    divider = box(xd, xd + BATT_DIV, y0, y1, -h, 0)
    tabs = box(-25, 25, 0, BATT_L, -f, 0)
    ears = [box(x - 4, x + 4, y - 5, y + 5, -h, 0) for x, y in _batt_ears()]
    bays = [(-w + t, xd), (xd + BATT_DIV, w - t)]
    (a0, b0), (a1, b1) = bays
    ribs = [box(x, x + 10, yi, yi + P300_L, -f - P300_PAD, -f) for x in (a0 + 12, b0 - 22)]
    ys = yi + P300_STOP_Y
    stops = [box(a0, a0 + P300_POST, ys, ys + 3, -h, -f),
             box(b0 - P300_POST, b0, ys, ys + 3, -h, -f),
             box(a1, b1, yi + PACK_STOP_Y, yi + PACK_STOP_Y + 3, PACK_STOP_Z, -f)]
    body = union(shell, divider, tabs, *ears, *ribs, *stops)
    cut = [cyl_z(0, y, -f - 1, 1, M6) for y in BATT_SCREWS_Y]
    cut += [cyl_z(x, y, -h - 1, -h + 15, 2.9) for x, y in _batt_ears()]
    sy0, sy1 = BATT_STRAP_Y
    for a, b in bays:
        for x0 in (a + 0.5, b - 4.5):
            cut.append(box(x0, x0 + 4, yi + sy0, yi + sy1, -f - P300_PAD - 1, 1))
    cut.append(box(a0 + 0.5, b1 - 0.5, yi + sy0, yi + sy1, -2.5, 1))
    cut.append(box(-40, 40, y0 - 1, y0 + t + 1, -h - 1, -h + 12))                 # bottom
    cut.append(box(-TOP_NOTCH_X, TOP_NOTCH_X, y1 - t - 1, y1 + 1, -h - 1, -h + TOP_NOTCH_D))
    cut.append(box(-w - 1, -w + t + 1, yi + BUTTON_Y[0], yi + BUTTON_Y[1], -h - 1, BUTTON_Z))
    for y in TIE_Y:
        cut += [box(w - t - 1, w + 1, yi + y - 2.5, yi + y + 2.5, z - 1.5, z + 1.5) for z in TIE_Z]
    return body - union(*cut)


def battery_lid():
    """1.10: half lid, 151.5 x 57.5 x 2, over the plug room and the top 18 mm of the
    P300, and over the ears; two M3 x 12 into the ears. It goes on last: packs in,
    cables plugged in and laid through the top notch, then the lid. The P300 is
    charged in place through the notch; the lid comes off only to take it out."""
    w, h = BATT_W / 2 + 8, BATT_H
    y1 = BATT_L - BATT_TAB
    lid = box(-w, w, y1 - BATT_WALL - BATT_LID, y1, -h - 2, -h)
    return lid - union(*(cyl_z(x, y, -h - 3, -h + 1, 3.4) for x, y in _batt_ears()))


# Electronics box (T5) on the profile's rear face: Pi 4 in its fan case, the two
# DC-DC step-down modules and the SSD, stuck to the floor with adhesive hook-and-loop
# tape, so nothing depends on their exact sizes. Not sealed: the rig is not used in rain.
# Modelled like the rear plates: x across, y up the profile; here z = 0 is the floor's
# back face on the profile and the box opens towards -z (away from the kit).
BOX_W, BOX_L, BOX_H = 160.0, 240.0, 55.0   # outside; the lid adds LID_T
BOX_WALL, BOX_FLOOR, LID_T = 3.0, 5.0, 2.0
BOX_SCREWS_Y = (15.0, BOX_L - 15.0)       # M6 socket heads from inside into sliding nuts
BOX_BOSS = 10.0                           # corner posts for the lid's M3 screws
BOX_BOSS_C = (BOX_W / 2 - BOX_WALL - BOX_BOSS / 2, BOX_WALL + BOX_BOSS / 2)


def _box_corners():
    cx, cy = BOX_BOSS_C
    return [(sx * cx, y) for sx in (-1, 1) for y in (cy, BOX_L - cy)]


def electronics_box():
    """1.9: open box, 160 x 240 x 55, wall 3, floor 5 (inside 154 x 234 x 50).

    - Two M6 socket heads through the floor on the slot centre line, into sliding
      nuts in the rear slot; the box slides along the slot. Keep the floor around
      them clear, they are tightened from inside.
    - Notches in the top edge of the bottom wall (110 x 25) and the top wall (60 x 20)
      for the cables (battery in; LiDAR power and Ethernet, receiver USB out): lay
      the cables in with their plugs on, the lid closes over them.
    - Right wall: cut-out 19 x 13 for a small rocker switch (KCD1) and Ø12.5 for a
      5 x 20 panel fuse holder.
    - Vent slots in both side walls, four cable-tie anchors on the floor by the
      bottom notch (strain relief), corner posts with Ø2.9 holes in which M3 x 12
      machine screws cut their own thread (the lid; two diagonal ones are enough).
    """
    w, l, h, t, f = BOX_W / 2, BOX_L, BOX_H, BOX_WALL, BOX_FLOOR
    shell = box(-w, w, 0, l, -h, 0) - box(-w + t, w - t, t, l - t, -h - 1, -f)
    posts = [box(x - BOX_BOSS / 2, x + BOX_BOSS / 2, y - BOX_BOSS / 2, y + BOX_BOSS / 2, -h, -f)
             for x, y in _box_corners()]
    anchors = [box(x - 4, x + 4, 18, 26, -f - 6, -f) for x in (-50, -28, 28, 50)]
    body = union(shell, *posts, *anchors)
    cut = [cyl_z(0, y, -f - 1, 1, M6) for y in BOX_SCREWS_Y]
    cut += [cyl_z(x, y, -h - 1, -f - 1, 2.9) for x, y in _box_corners()]
    cut += [box(x - 5, x + 5, 20, 24, -f - 2.5, -f + 0.01) for x in (-50, -28, 28, 50)]  # tie tunnels
    cut += [box(-55, 55, -1, t + 1, -h - 1, -h + 25),
            box(-30, 30, l - t - 1, l + 1, -h - 1, -h + 20)]
    cut += [box(w - t - 1, w + 1, 40 - 9.5, 40 + 9.5, -h / 2 - 6.5, -h / 2 + 6.5),
            cyl_x(70, -h / 2, w - t - 1, w + 1, 12.5)]
    cut += [box(x0, x0 + t + 2, y - 1.5, y + 1.5, -h + 12, -f - 8)
            for y in np.arange(100, 211, 8) for x0 in (-w - 1, w - t - 1)]
    return body - union(*cut)


def box_lid():
    """Lid, 160 x 240 x 2: a solid 15 mm border over the walls and the four M3 holes,
    an open grid in the middle (8 x 8 windows, 3 mm ribs) for the Pi's air. About half
    the plastic and print time of a solid 3 mm lid; it carries nothing."""
    w, h = BOX_W / 2, BOX_H
    lid = box(-w, w, 0, BOX_L, -h - LID_T, -h)
    cut = [cyl_z(x, y, -h - LID_T - 1, -h + 1, 3.4) for x, y in _box_corners()]
    win, pitch, border = 8.0, 11.0, 15.0
    nx = int((BOX_W - 2 * border + pitch - win) // pitch)
    ny = int((BOX_L - 2 * border + pitch - win) // pitch)
    x0 = -(nx * pitch - (pitch - win)) / 2
    y0 = BOX_L / 2 - (ny * pitch - (pitch - win)) / 2
    cut += [box(x0 + i * pitch, x0 + i * pitch + win, y0 + j * pitch, y0 + j * pitch + win,
                -h - LID_T - 1, -h + 1) for i in range(nx) for j in range(ny)]
    return lid - union(*cut)


# ---------------------------------------------------------------- T0: fit test
def fit_test():
    """Short slice of the sleeve with the camera nut pocket and one slot screw hole:
    print it first and check that the profile slides in by hand, the screw clamps
    on a T-nut without bottoming in the slot (the nut pocket is left from an earlier
    camera mount; T2 now takes the nut in a slide-in pocket under the seat)."""
    h = 20.0
    ring = sleeve(0, h) + box(SO - 1, SO + 16, -10, 10, 0, h)
    return ring - hexagon(SO + 8, 0, 4, h + 1, 11.4) - cyl_z(SO + 8, 0, -1, h + 1, 6.6) \
        - cyl_y(0, h / 2, 0, SO + 1, M5)


# ---------------------------------------------------------------- T0b: bore gauges
GAUGE_BORES = (40.7, 40.8, 40.9)   # design bores; PETG prints ~0.2 under


def bore_gauges():
    """Three thin square rings, one per bore in GAUGE_BORES, for a quick fit check on
    the profile (5 mm tall, about 10 minutes). Ring n carries n small notches on its
    outer edge, counting from the smallest bore. The ring that slides on by hand
    without play sets SOCK."""
    h, wall, gap = 5.0, 3.0, 6.0
    rings, x = [], 0.0
    for n, b in enumerate(GAUGE_BORES, start=1):
        o = b / 2 + wall
        ring = box(-o, o, -o, o, 0, h) - box(-b / 2, b / 2, -b / 2, b / 2, -1, h + 1)
        for k in range(n):                     # notches on the -y edge, 2 wide, 1.5 deep
            nx = -o + 6 + k * 5
            ring -= box(nx, nx + 2, -o - 1, -o + 1.5, -1, h + 1)
        col, row = (n - 1) % 3, (n - 1) // 3
        rings.append(ring.translate((col * (2 * o + gap), -row * (2 * o + gap), 0)))
    return union(*rings)


# ---------------------------------------------------------------- T2b: printed camera nut
CAM_INSERT_AF, CAM_INSERT_H = 11.0, 5.6       # fits CAM_NUT_AF x CAM_NUT_H with a slide fit
CAM_INSERT_BORES = (5.4, 5.6, 5.8)            # design bores; print ~0.2 under


def camera_nut_set():
    """Three PETG hex inserts that take the place of the 1/4"-20 nut in T2's pocket under
    the camera seat; the steel adapter (JJC GM1414) cuts its own thread in the bore.
    The bores differ (1-3 dimples on top, smallest first): use the one the adapter
    turns into by hand, firmly. Screw the adapter in once outside the cage to cut
    the thread, then slide the insert into the pocket and screw the adapter in again."""
    parts = []
    for n, d in enumerate(CAM_INSERT_BORES, start=1):
        x = (n - 1) * 16.0
        ins = hexagon(x, 0, 0, CAM_INSERT_H, CAM_INSERT_AF) - cyl_z(x, 0, -1, CAM_INSERT_H + 1, d)
        for k in range(n):                      # dimples on the top face, beside the bore
            ins -= cyl_z(x - 2.0 + k * 2.0, -4.0, CAM_INSERT_H - 0.6, CAM_INSERT_H + 1, 1.2, 16)
        parts.append(ins)
    return union(*parts)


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
    "T0b_kovan_olcu_seti": (bore_gauges, (0, 0, 0)),
    "T1_lidar_plakasi": (lidar_plate, (0, 0, 0)),
    "T2_kafa_kafes": (head, (0, 0, 0)),          # sleeve opening down on the bed
    "T2b_kamera_somunu_seti": (camera_nut_set, (0, 0, 0)),
    "T3_anten_bilezigi": (antenna_collar, (0, 0, 0)),
    "T4_aku_kutusu": (battery_box, (180, 0, 0)),      # floor on the bed
    "T4b_aku_kapagi": (battery_lid, (0, 0, 0)),
    "T5_elektronik_kutusu": (electronics_box, (180, 0, 0)),   # floor on the bed
    "T5b_kutu_kapagi": (box_lid, (0, 0, 0)),
}


MULTI_BODY = {"T0b_kovan_olcu_seti", "T2b_kamera_somunu_seti"}   # separate pieces on one plate


def main():
    OUT.mkdir(exist_ok=True)
    for old in OUT.glob("*.stl"):
        old.unlink()
    for name, (build, rot) in PARTS.items():
        m = build()
        assert m.status().name == "NoError", (name, m.status())
        if name not in MULTI_BODY and len(m.decompose()) != 1:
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
