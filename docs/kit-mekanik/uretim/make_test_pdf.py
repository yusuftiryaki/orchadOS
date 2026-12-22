# /// script
# requires-python = ">=3.10"
# dependencies = ["manifold3d>=3.0,<3.4", "numpy", "matplotlib"]
# ///
"""Assembly guide (PDF, Turkish) for the printed test rig of make_test_stl.py.

Run: uv run docs/kit-mekanik/uretim/make_test_pdf.py
Writes docs/kit-mekanik/stl-test/test-duzeni-kilavuz.pdf. Geometry comes from the
builders in make_test_stl.py, so the drawings follow the STLs.

Views are drawn with a small painter's-algorithm renderer (orthographic, flat
shading, back faces culled). Device bodies (L2, camera, antenna, F9P) are
approximate boxes, only for orientation.
"""
from datetime import date
from pathlib import Path
import sys

import numpy as np
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.backends.backend_pdf import PdfPages
from matplotlib.collections import PolyCollection

sys.path.insert(0, str(Path(__file__).resolve().parent))
import make_test_stl as S  # noqa: E402

OUT = S.OUT / "test-duzeni-kilavuz.pdf"
A4 = (8.27, 11.69)
TITLE = "OK-MEK-001 Rev C · 3D baskılı test düzeni (40×40 sigma profil, kanal 8, alüminyum LiDAR kolu)"

# colours
PETG = {"T0": "#d9d6cf", "T1": "#c9d3dc", "T2": "#d8cfc2", "T3": "#c2d6c4",
        "T4": "#dccfd8", "T5": "#d6d3c2"}
ALU = "#a9b4be"
ALU_DARK = "#7d8893"
DEV = "#4a4f55"


# ---------------------------------------------------------------- geometry


def box_mounted(m, z_bottom):
    """The boxes (T4, T5): floor's back face (model z = 0) on the profile's rear face."""
    tf = np.array([[0, 0, 1, -PROFILE_HALF], [1, 0, 0, 0], [0, 1, 0, z_bottom]], float)
    return m.transform(tf)


PROFILE_HALF = S.PROFILE / 2
T4_Z, T5_Z = 53.0, 300.0          # bottom edges of the boxes (OKU.txt); T4 ends 4.5 below T5
CAMERA = (S.TUBE_TOP + 25, S.TUBE_TOP + 149)   # approx. camera body, z range


def profile():
    p = S.box(-20, 20, -20, 20, 0, S.TUBE_TOP)
    for s in (-1, 1):             # the four slots, 8 wide (visual depth 3)
        p -= S.box(s * 20 - 3, s * 20 + 3, -4, 4, -1, S.TUBE_TOP + 1)
        p -= S.box(-4, 4, s * 20 - 3, s * 20 + 3, -1, S.TUBE_TOP + 1)
    return p


def arm():
    z0, z1 = S.ARM_Z0, S.ARM_TOP
    zm = (z0 + z1) / 2
    a = S.box(S.ARM_X0, S.ARM_X1, -20, 20, z0, z1)
    for s in (-1, 1):             # slots along x
        a -= S.box(S.ARM_X0 - 1, S.ARM_X1 + 1, -4, 4, (z1 if s > 0 else z0) - 3, (z1 if s > 0 else z0) + 3)
        a -= S.box(S.ARM_X0 - 1, S.ARM_X1 + 1, s * 20 - 3, s * 20 + 3, zm - 4, zm + 4)
    return a


def brackets():
    """The two corner brackets (approximate wedges, 40 legs, 35 wide)."""
    b = S.BRACKET
    up = S.prism_xz([(20, S.ARM_TOP), (20 + b, S.ARM_TOP), (20, S.ARM_TOP + b)], -17.5, 17.5)
    lo = S.prism_xz([(20, S.ARM_Z0), (20, S.ARM_Z0 - b), (20 + b, S.ARM_Z0)], -17.5, 17.5)
    return [up, lo]


def devices():
    l2 = S.box(S.L2_X - 37.5, S.L2_X + 37.5, -37.5, 37.5, S.L2_BASE_Z, S.L2_BASE_Z + 65)
    cam = S.box(-23, 23, -19, 19, *CAMERA)
    ant = S.cyl_z(0, 0, S.POST_TOP + S.TOP_T, S.POST_TOP + S.TOP_T + 22, 30)
    f9p = S.box(-SO - 8.75 - 12, -SO - 8.75, -24, 24, S.CAP_Z0 + 2, S.CAP_Z0 + 56)
    return [l2, cam, ant, f9p]


SO = S.SO


def assembly(with_devices=True):
    items = [
        (profile(), ALU),
        (arm(), ALU),
        *[(b, ALU_DARK) for b in brackets()],
        (S.lidar_plate(), PETG["T1"]),
        (S.head(), PETG["T2"]),
        (S.antenna_collar().translate((0, 0, S.POST_TOP + S.TOP_T)), PETG["T3"]),
        (box_mounted(S.battery_box(), T4_Z), PETG["T4"]),
        (box_mounted(S.battery_lid(), T4_Z), PETG["T4"]),
        (box_mounted(S.electronics_box(), T5_Z), PETG["T5"]),
    ]
    if with_devices:
        items += [(d, DEV) for d in devices()]
    return items


def clip(items, z0, z1):
    cut = S.box(-400, 400, -400, 400, z0, z1)
    out = []
    for m, c in items:
        k = m ^ cut
        if not k.is_empty():
            out.append((k, c))
    return out


# ---------------------------------------------------------------- renderer
def _unit(v):
    v = np.asarray(v, float)
    return v / np.linalg.norm(v)


class View:
    def __init__(self, d, up=(0, 0, 1)):
        self.d = _unit(d)
        self.right = _unit(np.cross(self.d, up))
        self.up = np.cross(self.right, self.d)

    def p(self, xyz):
        xyz = np.asarray(xyz, float)
        return float(xyz @ self.right), float(xyz @ self.up)


FRONT = View((-1, 0, 0))            # from +x: page right = +y
SIDE = View((0, 1, 0))              # from -y: page right = +x (forward)
LEFT = View((0, -1, 0))             # from +y: page right = -x
TOP = View((0, 0, -1), up=(0, 1, 0))  # from above: right = +x, up = +y
ISO = View((-1, -1.1, -0.75))       # from front-left-above: shows +x and +y faces
ISO_REAR = View((1, -1.1, -0.6))    # from rear-right-above: shows the plates' device face


def tris_of(m):
    mesh = m.to_mesh()
    v = np.asarray(mesh.vert_properties, float)[:, :3]
    t = np.asarray(mesh.tri_verts, np.int64)
    return v[t]


def render(ax, items, view, lw=0.3, pad=10, max_edge=30.0):
    tris, cols = [], []
    for m, c in items:
        t = tris_of(m)
        tris.append(t)
        cols.append(np.tile(matplotlib.colors.to_rgb(c), (len(t), 1)))
    tris = np.concatenate(tris)
    cols = np.concatenate(cols)
    n = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    keep = n @ view.d < 0
    tris, cols, n = tris[keep], cols[keep], n[keep]
    # Long triangles sort badly by their centroid: split them until short.
    while True:
        edge = np.linalg.norm(tris - np.roll(tris, 1, axis=1), axis=2).max(axis=1)
        big = edge > max_edge
        if not big.any():
            break
        a, b, c = (tris[big, i] for i in range(3))
        ab, bc, ca = (a + b) / 2, (b + c) / 2, (c + a) / 2
        split = np.concatenate([np.stack(t, 1) for t in
                                ((a, ab, ca), (ab, b, bc), (ca, bc, c), (ab, bc, ca))])
        tris = np.concatenate([tris[~big], split])
        cols = np.concatenate([cols[~big]] + [cols[big]] * 4)
        n = np.concatenate([n[~big]] + [n[big]] * 4)
    light = _unit(-view.d + 0.7 * view.up - 0.45 * view.right)
    shade = 0.5 + 0.5 * np.clip(n @ light, 0, 1)
    cols = np.clip(cols * shade[:, None], 0, 1)
    depth = tris.mean(axis=1) @ view.d
    order = np.argsort(-depth)
    uv = np.stack([tris @ view.right, tris @ view.up], axis=-1)[order]
    pc = PolyCollection(uv, facecolors=cols[order], edgecolors=cols[order], linewidths=lw,
                        antialiased=False, rasterized=True)
    ax.add_collection(pc)
    lo, hi = uv.reshape(-1, 2).min(0), uv.reshape(-1, 2).max(0)
    ax.set_xlim(lo[0] - pad, hi[0] + pad)
    ax.set_ylim(lo[1] - pad, hi[1] + pad)
    ax.set_aspect("equal")
    ax.axis("off")
    return lo, hi


# ---------------------------------------------------------------- page helpers
def page(pdf_pages, n, total, heading):
    fig = plt.figure(figsize=A4)
    fig.text(0.05, 0.965, heading, fontsize=14, weight="bold")
    fig.text(0.05, 0.945, TITLE, fontsize=8, color="#555")
    fig.add_artist(plt.Line2D([0.05, 0.95], [0.938, 0.938], color="#333", lw=0.8))
    fig.add_artist(plt.Line2D([0.05, 0.95], [0.035, 0.035], color="#333", lw=0.5))
    fig.text(0.05, 0.02, "Robotta kullanılmaz · ayrı kalibrasyon kaydı · ölçüler mm, "
             "yükseklikler omurganın alt ucundan", fontsize=7, color="#555")
    fig.text(0.95, 0.02, f"{date.today():%d.%m.%Y} · sayfa {n}/{total}", fontsize=7,
             color="#555", ha="right")
    return fig


def note(ax, view, xyz, text, tx, ty, fs=7, ha=None):
    """Leader from a 3D point to a label at (tx, ty) in axes fractions."""
    u, v = view.p(xyz)
    ha = ha or ("right" if tx < 0.5 else "left")
    ax.annotate(text, xy=(u, v), xytext=(tx, ty), textcoords="axes fraction", fontsize=fs,
                ha=ha, va="center",
                arrowprops=dict(arrowstyle="-", lw=0.5, color="#222", shrinkA=2, shrinkB=0),
                annotation_clip=False)
    ax.plot([u], [v], "o", ms=1.8, color="#b00", zorder=5)


def dim(ax, a, b, off, text, vertical=False, fs=7):
    """Dimension line between 2D points a and b, offset sideways by off."""
    (u0, v0), (u1, v1) = a, b
    kw = dict(color="#222", lw=0.5)
    if vertical:
        x = u0 + off
        ax.plot([u0, x], [v0, v0], ls=":", **kw)
        ax.plot([u1, x], [v1, v1], ls=":", **kw)
        ax.annotate("", xy=(x, v0), xytext=(x, v1), arrowprops=dict(arrowstyle="<->", lw=0.5),
                    annotation_clip=False)
        ax.text(x + 4, (v0 + v1) / 2, text, fontsize=fs, rotation=90, va="center", ha="left")
    else:
        y = v0 + off
        ax.plot([u0, u0], [v0, y], ls=":", **kw)
        ax.plot([u1, u1], [v1, y], ls=":", **kw)
        ax.annotate("", xy=(u0, y), xytext=(u1, y), arrowprops=dict(arrowstyle="<->", lw=0.5),
                    annotation_clip=False)
        ax.text((u0 + u1) / 2, y + 3, text, fontsize=fs, ha="center", va="bottom")


def table(fig, x, y, cols, rows, widths, fs=7.2, lh=0.0165, header=True):
    """Plain text table in figure coordinates; returns the y below it."""
    def line(yy, cells, bold=False):
        xx = x
        for c, w in zip(cells, widths):
            fig.text(xx, yy, c, fontsize=fs, weight="bold" if bold else "normal", va="top")
            xx += w
    if header:
        line(y, cols, bold=True)
        y -= lh
        fig.add_artist(plt.Line2D([x, x + sum(widths)], [y + lh * 0.25] * 2, color="#333", lw=0.5))
    for r in rows:
        n = max(str(c).count("\n") for c in r) + 1
        line(y, r)
        y -= lh * n
    return y


def paragraph(fig, x, y, lines, fs=8, lh=0.0175, width=None):
    for ln in lines:
        bold = ln.startswith("**")
        txt = ln.strip("*")
        fig.text(x, y, txt, fontsize=fs, va="top", weight="bold" if bold else "normal")
        y -= lh * (txt.count("\n") + 1)
    return y


# ---------------------------------------------------------------- pages
PREVIEW = None   # a folder: also write each page as PNG (for checking)


def save(pdf, fig):
    pdf.savefig(fig, dpi=200)
    if PREVIEW:
        fig.savefig(Path(PREVIEW) / f"sayfa{pdf.get_pagecount()}.png", dpi=110)
    plt.close(fig)


TOTAL = 5


def page_overview(pdf):
    fig = page(pdf, 1, TOTAL, "Genel görünüş ve yükseklikler")
    ax = fig.add_axes([0.04, 0.06, 0.40, 0.86])
    render(ax, assembly(), SIDE, pad=0)
    ax.set_xlim(-120, 470)
    ax.set_ylim(-40, 1250)
    hx = 250
    t = S.TUBE_TOP
    marks = [
        (t, f"{t:.0f}  omurganın üst ucu (T2'nin tavanı)"),
        (S.ANTENNA_BASE_Z, f"≈{S.ANTENNA_BASE_Z:.0f}  anten tabanı"),
        (S.CAMERA_MID_Z, f"≈{S.CAMERA_MID_Z:.0f}  kamera merkezi"),
        (S.CAMERA_SEAT, f"{S.CAMERA_SEAT:.0f}  kamera tablası"),
        (S.CAP_Z0, f"{S.CAP_Z0:.0f}  T2 kovanının altı"),
        (T5_Z + S.BOX_L, f"{T5_Z + S.BOX_L:.0f}  T5 üst kenarı"),
        (T5_Z, f"{T5_Z:.0f}  T5 alt kenarı"),
        (T4_Z + S.BATT_L, f"{T4_Z + S.BATT_L:.0f}  T4 üst kenarı"),
        (T4_Z, f"{T4_Z:.0f}  T4 alt kenarı"),
        (S.L2_MID_Z, f"≈{S.L2_MID_Z:.0f}  LiDAR gövdesinin ortası"),
        (S.L2_BASE_Z, f"{S.L2_BASE_Z:.0f}  L2 tabanı = bulutun orijini"),
        (S.ARM_Z0, f"{S.ARM_Z0:.0f}–{S.ARM_TOP:.0f}  LiDAR kolu (200 mm profil)"),
        (0, "0  omurganın alt ucu"),
    ]
    used = []
    for z, label in marks:
        yy = z
        while any(abs(yy - u) < 26 for u in used):
            yy += 26 if z > 600 else -26
        used.append(yy)
        x = S.L2_X + 37 if "L2" in label or "LiDAR" in label else (S.ARM_X1 if "kolu" in label else 20)
        ax.annotate(label, xy=(x, z), xytext=(hx, yy), fontsize=6.8, va="center",
                    arrowprops=dict(arrowstyle="-", lw=0.4, color="#666", shrinkA=0, shrinkB=0))
    ax.text(S.L2_X, -30, "L2 (yaklaşık)", fontsize=6.5, ha="center", color="#333")
    ax.text(-110, 1225, "yandan (sol tarafından); ileri → sağ", fontsize=7, color="#333")

    y = 0.91
    x = 0.50
    lever_x = S.L2_X / 1000
    lever_z = (S.ANTENNA_BASE_Z - S.L2_BASE_Z) / 1000
    y = paragraph(fig, x, y, [
        "**Düzen",
        "İki parça 40×40 sigma profil (kanal 8), uçları gönyesinde:",
        f"{S.TUBE_TOP:.0f} mm dikey omurga ve {S.ARM_LEN:.0f} mm yatay LiDAR kolu. Kol",
        "omurganın ön yüzüne iki köşe bağlantısıyla (biri üstte, biri altta)",
        "bağlanır; LiDAR'ın yükünü alüminyum taşır. Profillere delik",
        "delinmez: parçalar kanala uçtan sürülen kayar somunlara tutulur.",
        "",
    ])
    y = table(fig, x, y, ["Parça", "Yerine geçtiği", "Görev"], [
        ["T0 kovan deneme", "—", "ölçü denemesi, ilk basılır"],
        ["T1 lidar plakası", "1.2", "L2 yuvası, kolun ucunda"],
        ["T2 kafa ve kafes", "1.3–1.8", "kamera, anten, F9P"],
        ["T3 anten bileziği", "1.11", "anteni ortalar"],
        ["T4 akü kutusu", "1.10", "P300 powerbank ve 4S; arka kanalda"],
        ["T5 elektronik kutusu", "1.9", "Pi, DC-DC, SSD; arka kanalda"],
    ], [0.15, 0.11, 0.19])
    y -= 0.015
    y = paragraph(fig, x, y, [
        "**Kaldıraç kolu (yaklaşık, ölçülüp kayda yazılır)",
        f"L2 tabanının merkezinden (bulutun orijini O, kılavuz s. 10)",
        f"anten tabanına: {tr(lever_x, 2)} m geri, {tr(lever_z, 2)} m yukarı.",
        "Faz merkezi için antenin kılavuzundaki yükseklik eklenir.",
        "",
        "**LiDAR yüksekliği",
        f"LiDAR gövdesinin ortası yerden 0,6 m'de olacaksa omurganın",
        f"alt ucu yerden ≈ {600 - S.L2_MID_Z:.0f} mm'de; kamera ≈ "
        f"{tr((600 - S.L2_MID_Z + S.CAMERA_MID_Z) / 1000, 2)} m.",
        "0,9 m denemesi: kol, iki köşe bağlantısıyla birlikte omurganın",
        "ön kanalında 300 mm yukarı kaydırılır; T4 ve T5 yerinde kalır.",
        "Her kol konumu ayrı bir geometri, ayrı kalibrasyon kaydıdır.",
        "",
        "**Kompakt düzen",
        "700 mm omurga: kamera ve anten 300 mm aşağıda.",
        "",
        "**Ne için, ne için değil",
        "Masa, elde taşıma ve araba testleri; cihaz ölçülerinin teyidi.",
        "Robotta, ATV'de ve sezon boyu ölçümde kullanılmaz; o işler",
        "alüminyum kitle yapılır. Oturumlar test diye işaretlenir.",
    ])
    save(pdf, fig)


def tr(x, n):
    """Number with a decimal comma."""
    return f"{x:.{n}f}".replace(".", ",")


def widen(ax, left=0.0, right=0.0):
    x0, x1 = ax.get_xlim()
    w = x1 - x0
    ax.set_xlim(x0 - left * w, x1 + right * w)


def page_views(pdf):
    fig = page(pdf, 2, TOTAL, "Montaj görünüşleri")
    items = assembly()
    t, z0 = S.TUBE_TOP, S.CAP_Z0
    top = clip(items, z0 - 20, t + 270)
    bottom = clip(items, -5, 560)
    L, R = 0.36, 0.64

    ax = fig.add_axes([0.02, 0.49, 0.48, 0.43])
    render(ax, top, ISO)
    widen(ax, left=0.7)
    ax.set_title("Üst, önden-soldan: T2, T3, kamera, anten", fontsize=8)
    note(ax, ISO, (0, 0, S.ANTENNA_BASE_Z + 14), "anten (yaklaşık)\nT3 bileziğinde", L, 0.93)
    note(ax, ISO, (0, -19, t + 130), "kamera (yaklaşık)", L, 0.70)
    note(ax, ISO, (0, SO, z0 + 35), "M6 vida, sol yüz", L, 0.30)
    note(ax, ISO, (0, SO, z0 + 10), "M6 vida, sol yüz", L, 0.22)
    note(ax, ISO, (SO, 0, z0 + 35), "M6 vida, ön yüz", L, 0.12)
    note(ax, ISO, (SO, 0, z0 + 10), "M6 vida, ön yüz", L, 0.04)

    ax = fig.add_axes([0.50, 0.49, 0.48, 0.43])
    render(ax, top, ISO_REAR)
    widen(ax, right=0.7)
    ax.set_title("Üst, arkadan-sağdan", fontsize=8)
    note(ax, ISO_REAR, (-41, 0, S.Z_COAX), "anten kablosu Ø10\n(arka dikme)", R, 0.80)
    note(ax, ISO_REAR, (52, 0, S.Z_B14), "B14 yan vida (M6),\nkamerayı yandan tutar", R, 0.55)
    note(ax, ISO_REAR, (-SO - 20, 0, z0 + 40), "F9P (yaklaşık): köpük bant\nve kayış, kafanın arkasında", R, 0.22)

    ax = fig.add_axes([0.02, 0.05, 0.48, 0.42])
    render(ax, bottom, ISO)
    widen(ax, left=0.7)
    ax.set_title("Alt, önden-soldan: kol, köşe bağlantıları, T1, L2", fontsize=8)
    note(ax, ISO, (S.L2_X, 0, S.L2_BASE_Z + 60), "L2 (yaklaşık); ileri ekseni\nT1'deki oka bakar", L, 0.88)
    note(ax, ISO, (S.L2_X + 9.76, 23.56, S.ARM_TOP), "L2'nin 2 M3 vidası, alttan;\nkolun iki yanından", L, 0.62)
    note(ax, ISO, (30, 0, S.ARM_TOP + 10), "üst köşe bağlantısı", L, 0.42)
    note(ax, ISO, (30, 0, S.ARM_Z0 - 10), "alt köşe bağlantısı", L, 0.25)
    note(ax, ISO, (120, -20, S.ARM_Z0 + 20), "LiDAR kolu: 200 mm profil,\nomurganın ön yüzüne dayanır", L, 0.08)

    ax = fig.add_axes([0.50, 0.05, 0.48, 0.42])
    render(ax, bottom, ISO_REAR)
    widen(ax, right=0.7)
    ax.set_title("Alt, arkadan-sağdan: plakalar arka kanalda", fontsize=8)
    note(ax, ISO_REAR, (-SO, 0, T5_Z + S.BOX_SCREWS_Y[1]), "T5: 2 M6, içeriden", R, 0.80)
    note(ax, ISO_REAR, (-SO, 0, T4_Z + S.BATT_SCREWS_Y[1]), "T4: 2 M6, uçlarda", R, 0.50)
    note(ax, ISO_REAR, (-20, 0, 10), "omurganın alt ucu (z 0)", R, 0.15)
    save(pdf, fig)


PARTS = [
    ("T0_kovan_deneme", S.fit_test, ISO, "T0", "68 × 52 × 20", "PLA/PETG", "4", "%30", "1",
     "ilk basılır; profil, T somun ve 1/4\" somun denenir"),
    ("T1_lidar_plakasi", S.lidar_plate, ISO, "T1", "80 × 96 × 13", "PETG", "5", "%40", "1",
     "yuva yüzü yukarıda"),
    ("T2_kafa_kafes", S.head, ISO, "T2", "116 × 52 × 246", "PETG", "6", "%40", "1 (+1 deneme)",
     "kovanın açık ucu tablada"),
    ("T2b_kamera_somunu_seti", None, None, "T2", "≈ 45 × 11 × 6", "PETG", "5", "%30", "1 set",
     "1/4\" somun yerine; delik 5,4/5,6/5,8"),
    ("T3_anten_bilezigi", S.antenna_collar, ISO, "T3", "Ø40 × 15", "PETG", "5", "%30", "1 (+1 deneme)",
     "iç çap anten + 0,5"),
    ("T4_aku_kutusu", lambda: box_mounted(S.battery_box(), 0), ISO_REAR, "T4", "136 × 243 × 50",
     "PETG", "5", "%30", "1", "taban tablada"),
    ("T4b_aku_kapagi", None, None, "T4", "152 × 58 × 2", "PETG", "5", "%30", "1", "düz; yarım kapak"),
    ("T5_elektronik_kutusu", lambda: box_mounted(S.electronics_box(), 0), ISO_REAR, "T5", "160 × 240 × 55",
     "PETG", "5", "%30", "1", "taban tablada"),
    ("T5b_kutu_kapagi", None, None, "T5", "160 × 240 × 2", "PETG", "5", "%30", "1", "düz; ortası ızgara"),
]


def page_parts(pdf):
    fig = page(pdf, 3, TOTAL, "Parçalar ve baskı ayarları")
    for i, (name, build, view, key, size, *_rest) in enumerate(p for p in PARTS if p[1]):
        r, c = divmod(i, 3)
        ax = fig.add_axes([0.04 + c * 0.315, 0.62 - r * 0.27, 0.29, 0.25])
        render(ax, [(build(), PETG[key])], view)
        ax.set_title(f"{name}\n{size} mm", fontsize=7.5)
    y = 0.31
    y = table(fig, 0.05, y, ["Parça", "Ölçü (mm)", "Malzeme", "Duvar", "Dolgu", "Adet", "Yön / not"],
              [[p[0], p[4], p[5], p[6], p[7], p[8], p[9]] for p in PARTS],
              [0.17, 0.11, 0.08, 0.06, 0.06, 0.08, 0.34])
    y -= 0.012
    paragraph(fig, 0.05, y, [
        "**Atölyeye",
        "Dosyalar ölçeklenmez, döndürülmez, destek eklenmez; STL'ler baskı yönünde. 0,4 mm meme, 0,2 mm katman,",
        "alt ve üst 6 katman, gyroid dolgu. PETG (ASA varsa daha iyi), açık gri ya da doğal renk; PLA güneşte yumuşar,",
        "yalnız ölçü denemesi için. Önce T0, sonra T2 ve T3 (PLA ya da PETG); uyarsa hepsi PETG. Toplam ≈ 0,5 kg PETG.",
        "Kabul: profil T0'a elle kayarak girer ve sallanmaz. Sıkı ya da boşsa betikte kovan ölçüsü (SOCK) değişir.",
    ], fs=7.5, lh=0.016)
    save(pdf, fig)


def page_details(pdf):
    fig = page(pdf, 4, TOTAL, "Ayrıntılar: kol, T1 ve T2")
    # arm + T1 from above
    ax = fig.add_axes([0.05, 0.62, 0.90, 0.30])
    items = [(profile(), ALU), (arm(), ALU), *[(b, ALU_DARK) for b in brackets()],
             (S.lidar_plate(), PETG["T1"])]
    render(ax, clip(items, -5, S.ARM_TOP + S.PLATE_T + 0.5), TOP)
    ax.set_xlim(-140, 400)
    ax.set_ylim(-95, 80)
    ax.set_title("Kol ve T1 üstten (ileri → sağ, sol → yukarı)", fontsize=8)
    v = TOP
    L, R = 0.22, 0.80
    lx, h = S.L2_X, S.L2_HALF
    ax.plot([lx - h, lx + h, lx + h, lx - h, lx - h], [-h, -h, h, h, -h], ls="--", lw=0.6, color="#333")
    ar = [(150, 41.5), (190, 41.5), (190, 40), (204, 43.5), (190, 47), (190, 45.5), (150, 45.5), (150, 41.5)]
    ax.plot([a for a, _ in ar], [b for _, b in ar], lw=0.6, color="#333")
    dim(ax, v.p((S.ARM_X0, -48, 0)), v.p((S.ARM_X1, -48, 0)), -22, f"{S.ARM_LEN:.0f}: kol (profil)")
    dim(ax, v.p((0, -48, 0)), v.p((lx, -48, 0)), -40, f"{lx:.0f}: omurga ekseninden L2 merkezine")
    dim(ax, v.p((S.ARM_X1, -48, 0)), v.p((S.ARM_X1, 48, 0)), 10, "96", vertical=True)
    dim(ax, v.p((lx - 40, 48, 0)), v.p((S.ARM_X1, 48, 0)), 8, "80")
    note(ax, v, (35, 0, S.ARM_TOP + 20), "üst köşe bağlantısı\n(alttaki aynı yerde, kolun altında)", L, 0.80)
    note(ax, v, (0, 0, S.TUBE_TOP), "omurga 40 × 40", L, 0.35)
    for i, x in enumerate(S.T1_SCREWS_X):
        note(ax, v, (x, 0, S.ARM_TOP + S.PLATE_T), f"M6×16 (baş cepte), x {x:.0f}", R if i else 0.62, 0.95 if i else 0.08)
    sx, sy = S.L2_SCREWS[0]
    note(ax, v, (lx + sx, sy, S.ARM_TOP + S.PLATE_T), "2 × Ø3,4: L2'ye alttan M3×12\n(kolun yanından, alttan cepli)", R, 0.62)
    sx, sy = S.L2_SCREWS[1]
    note(ax, v, (lx + sx, sy, S.ARM_TOP + S.PLATE_T), "", R, 0.62)
    note(ax, v, (lx + 20, -20, S.ARM_TOP + S.PLATE_T), "L2 yuvası 75,6 □, 1 derin;\nkablo çıkışı geriye", R, 0.30)
    ax.text(0.5, -0.02, "L2'nin öbür iki deliği kolun üstüne gelir, kullanılmaz (kılavuz s. 8: 4 × M3, Ø51, "
            "−22,5° + k·90°). Önce T1 kola, sonra L2 T1'e takılır.",
            fontsize=7, transform=ax.transAxes, ha="center", va="top")

    head = [(S.head(), PETG["T2"])]
    t, z0 = S.TUBE_TOP, S.CAP_Z0
    ax = fig.add_axes([0.03, 0.05, 0.46, 0.53])
    render(ax, head, FRONT)
    ax.set_xlim(-200, 60)
    ax.set_title("T2 önden (+x yüzü)", fontsize=8, loc="right")
    v = FRONT
    L = 0.60
    note(ax, v, (0, 0, S.POST_TOP + S.TOP_T), "SMA geçişi Ø6,5 ve\n2 × Ø3,4 (T3 vidaları)", L, 0.95, ha="right")
    note(ax, v, (0, 0, t + 15), "1/4\" adaptör (JJC GM1414);\nsomunu tablanın altındaki\nyuvada, soldan sürülür", L, 0.45, ha="right")
    note(ax, v, (0, 0, z0 + 35), f"M6 vida, z {z0 + 35:.0f}", L, 0.17, ha="right")
    note(ax, v, (0, 0, z0 + 10), f"M6 vida, z {z0 + 10:.0f}", L, 0.07, ha="right")
    dim(ax, v.p((0, SO, z0)), v.p((0, SO, S.POST_TOP + S.TOP_T)), 22,
        f"246 (z {z0:.0f}–{S.POST_TOP + S.TOP_T:.0f})", vertical=True)

    ax = fig.add_axes([0.51, 0.05, 0.46, 0.53])
    render(ax, head, LEFT)
    ax.set_xlim(-70, 190)
    ax.set_title("T2 soldan (+y yüzü; arka → sağ)", fontsize=8, loc="left")
    v = LEFT
    R = 0.56
    note(ax, v, (-41, 0, S.Z_COAX), "anten kablosu Ø10", R, 0.85, ha="left")
    note(ax, v, (52, 0, S.Z_B14), "B14 M6 vida yuvası;\nsomun +y'den sürülür", R, 0.65, ha="left")
    note(ax, v, (0, 10, S.CAMERA_SEAT), f"kamera tablası z {S.CAMERA_SEAT:.0f}", R, 0.45, ha="left")
    note(ax, v, (-SO - 4, SO, z0 + 29), "F9P yeri ve kayış tüneli", R, 0.27, ha="left")
    note(ax, v, (0, SO, z0 + 35), f"M6 vida, z {z0 + 35:.0f}", R, 0.17, ha="left")
    note(ax, v, (0, SO, z0 + 10), f"M6 vida, z {z0 + 10:.0f}", R, 0.07, ha="left")
    save(pdf, fig)


def page_assembly(pdf):
    fig = page(pdf, 5, TOTAL, "Bağlantı elemanları ve kurulum")
    y = table(fig, 0.05, 0.915, ["Malzeme", "Ölçü", "Adet", "Nerede"], [
        ["Sigma profil", f"40×40, kanal 8, {S.TUBE_TOP:.0f} mm", "1", "omurga; uçları gönyesinde"],
        ["Sigma profil", f"40×40, kanal 8, {S.ARM_LEN:.0f} mm", "1", "LiDAR kolu; uçları gönyesinde"],
        ["Köşe bağlantısı (döküm)", "40×40, kanal 8, vida ve somunuyla", "2", "kol ↔ omurga, üstte ve altta"],
        ["İmbus vida + kayar somun", "M6×16, DIN 912; kanal 8, düz plaka", "10", "T1 2, T2 4, T4 2, T5 2"],
        ["Geniş pul", "M6, DIN 9021", "4", "T2"],
        ["İmbus vida (dişini kendi açar)", "M3×12, Ø2,9 deliğe", "4–6", "T5b → T5 (çapraz iki köşe yeter); T4b → T4 (2)"],
        ["Anahtar, sigorta yuvası", "KCD1 (delik 19×13); 5×20 panel, Ø12, 3 A", "1 + 1", "T5 sağ duvarı"],
        ["İmbus vida", "M3×12, DIN 912 (pulsuz)", "2 (+2)", "L2 → T1 (alttan)"],
        ["İmbus vida", "M3×12", "2", "üst plaka → T3 (B16)"],
        ["Adaptör + somun", "1/4\" erkek-erkek, yakalı (JJC GM1414); 1/4\"-20 somun ya da T2b", "1 + 1",
         "kamera tablası; somun yuvası"],
        ["Tırtıllı vida + somun", "M6×40, kauçuk uçlu", "2 + 2", "kamera yan tutucu (B14)"],
        ["SMA panel geçişi", "antenin fişine uygun", "1", "üst plaka Ø6,5 (B15)"],
        ["Cırt, köpük bant, kayış,", "20 mm, 1–2 mm, 25 mm,", "", "F9P, akü, kablolar;"],
        ["kablo bağı (UV)", "200 mm", "", "yapışkanlı cırt: T5 içi"],
    ], [0.21, 0.27, 0.09, 0.33])
    y -= 0.008
    paragraph(fig, 0.05, y, [
        "Paslanmaz A2/A4 tercih (robotta pusula var; alışkanlık). Paslanmaz T somun bulunmazsa çinko kaplı olur.",
        "Kayar somun kanala yalnız profilin ucundan girer: parçadan önce sürün. T2'den sonra üst uç kapanır.",
        "M3 başı kolun yan yüzünü ≈0,8 mm farkla geçer; pul konmaz.",
    ], fs=7, lh=0.015)
    y -= 0.055
    steps = [
        "**Kurulum sırası",
        "1.  T0 denemesi: profil elle kayarak girer, sallanmaz; M5 vida T somunu kanal dibine dayanmadan sıkar;",
        "     1/4\" somun yuvaya düşer.",
        f"2.  Kol: {S.ARM_LEN:.0f} mm'lik profilin ucunu omurganın ön yüzüne dayayın; kolun altı omurganın alt ucundan "
        f"{S.ARM_Z0:.0f} mm",
        "     yukarıda. Üstte ve altta birer köşe bağlantısı (iç köşelere). Gönyeyle dik tutup vidaları sıkın.",
        f"3.  T1: kolun ucundan üst kanala iki M6 kayar somun; T1'i ucu kolun ucuyla aynı hizada koyup iki M6×16 ile sıkın.",
        "4.  L2 → T1: L2'yi yuvaya koyun, kablo çıkışı geriye (omurgaya), ileri ekseni T1'deki oka baksın.",
        "     Kolun iki yanındaki deliklerden alttan iki M3×12. Öbür iki delik kolun üstünde kalır.",
        "5.  1/4\"-20 somunu ya da T2b altıgenini tablanın altındaki yuvaya soldan sürün; adaptörü elle, yakası tablaya oturana kadar",
        "     vidalayın. Kamera adaptöre takılır; yönünü kafes ve B14 yan vidaları tutar.",
        "6.  T3'ü üst plakaya alttan M3×12 ile; SMA geçişini Ø6,5 deliğe; anten kablosu arka dikmedeki Ø10 delikten.",
        "7.  Üst uçtan ön ve sol kanala ikişer M6 kayar somun; T2'yi sonuna kadar geçirin (profil tavana dayanır); dört M6;",
        "     kovanı profile bastırıp vidaları çapraz sırayla sıkın.",
        f"8.  Alt uçtan arka kanala dört M6 kayar somun; T4'ü ve T5'i M6×16 ile (T5'te içeriden, elektronikten önce): alt kenarları ≈ {T4_Z:.0f}"
        f" ve ≈ {T5_Z:.0f} mm.",
        "9.  Kamerayı kafese yandan sokun, B14 vidalarla tutturun; F9P arka yüzde köpük bant ve kayışla. Aküler T4'e, kapak",
        "     takılmadan (sağ ve sol arkadan bakınca): P300 sağ bölmede kaburgalara, ekranı dışa, portları yukarı, düğmesi sağ",
        "     duvarın penceresinde; 4S sol bölmede. Her bölmeye bir kayış, tabandaki yarıklardan. Kablolar takılı, üst çentikten",
        "     T5'in alt çentiğine (Pi'ye ortadaki yeşil USB-A'dan, düz fişli kablo); sonra T4b (2 × M3). L2 kablosu T4'ün",
        "     sol duvarının dışından, iki kablo bağıyla yukarı.",
        "     P300 yerinde, çentikten şarj olur.",
        "     Pi (kutusuyla), DC-DC'ler ve SSD T5'in tabanına yapışkanlı cırtla; kablolar alt ve üst çentikten, tabandaki",
        "     bağlama köprülerine kablo bağıyla; kapak dört M3 ile. Kablolar LiDAR'ın görüşünün önünden geçmesin.",
        "10. Hiza çizgisi: kolun ve her parçanın kenarına profil üzerinde boya kalemiyle çizgi çekin.",
        "11. Ölçün ve kaydedin: L2 tabanının merkezi ile anten tabanı arasını metreyle ölçün "
        f"(≈ {tr(S.L2_X / 1000, 2)} m geri,",
        f"     {tr((S.ANTENNA_BASE_Z - S.L2_BASE_Z) / 1000, 2)} m yukarı); bu düzen için ayrı kalibrasyon kaydı açın "
        "(lidar_to_antenna_m, valid_from).",
        "",
        "**Her taramadan önce",
        "Hiza çizgileri yerinde · vidalar sıkı · kol omurgaya dik · kamera kafeste oynamıyor · anten boşluksuz.",
        "",
        "**Taşıma ve mola",
        "Omurgadan, T5 ile T2 arasından tutun; LiDAR kolundan ya da kafadan değil. Kit gövdenin yanında, dik, ok ileri.",
        "Mola verirken kiti dik ve açık gökyüzünde bırakın; yan yatırmayın. Kayıt açık kalabilir.",
        "",
        "**Arabada",
        "Omurganın alt ucu arabadaki tahtaya oturur; arka ya da yan kanaldan bir köşe bağlantısıyla tahtaya cıvatalanır.",
        "Omurga ayrıca T5'in üstünden bir dikmeye (köşe bağlantısı ya da kelepçe) bağlanır.",
    ]
    paragraph(fig, 0.05, y, steps, fs=7.5, lh=0.0158)
    save(pdf, fig)


def main():
    global PREVIEW
    PREVIEW = sys.argv[1] if len(sys.argv) > 1 else None
    OUT.parent.mkdir(exist_ok=True)
    with PdfPages(OUT) as pdf:
        page_overview(pdf)
        page_views(pdf)
        page_parts(pdf)
        page_details(pdf)
        page_assembly(pdf)
        info = pdf.infodict()
        info["Title"] = "Tarama kiti 3D baskılı test düzeni: şema ve kurulum kılavuzu"
    print(OUT)


if __name__ == "__main__":
    main()
