# /// script
# requires-python = ">=3.10"
# dependencies = ["manifold3d>=3.0", "numpy", "matplotlib"]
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
TITLE = "OK-MEK-001 Rev C · 3D baskılı test düzeni (40×40 sigma profil, kanal 8)"

# colours
PETG = {"T0": "#d9d6cf", "T1": "#c9d3dc", "T2": "#d8cfc2", "T3": "#c2d6c4",
        "T4": "#dccfd8", "T5": "#d6d3c2"}
ALU = "#a9b4be"
DEV = "#4a4f55"


# ---------------------------------------------------------------- geometry
PLATE_T = 6.0


def plate_mounted(m, z_bottom):
    """Rear plates are modelled flat; put them on the profile's rear face."""
    tf = np.array([[0, 0, 1, -PROFILE_HALF - PLATE_T], [1, 0, 0, 0], [0, 1, 0, z_bottom]], float)
    return m.transform(tf)


PROFILE_HALF = S.PROFILE / 2
T4_Z, T5_Z = 80.0, 280.0          # bottom edges of the plates (OKU.txt)
CAMERA = (955.0, 1079.0)          # approx. camera body, z range


def profile():
    p = S.box(-20, 20, -20, 20, 0, S.TUBE_TOP)
    for s in (-1, 1):             # the four slots, 8 wide (visual depth 3)
        p -= S.box(s * 20 - 3, s * 20 + 3, -4, 4, -1, S.TUBE_TOP + 1)
        p -= S.box(-4, 4, s * 20 - 3, s * 20 + 3, -1, S.TUBE_TOP + 1)
    return p


def devices():
    l2 = S.box(150 - 37.5, 150 + 37.5, -37.5, 37.5, S.BASE_T - 1, S.BASE_T + 64)
    cam = S.box(-23, 23, -19, 19, *CAMERA)
    ant = S.cyl_z(0, 0, S.POST_TOP + S.TOP_T, S.POST_TOP + S.TOP_T + 22, 30)
    f9p = S.box(-SO - 8.75 - 12, -SO - 8.75, -24, 24, S.CAP_Z0 + 2, S.CAP_Z0 + 56)
    return [l2, cam, ant, f9p]


SO = S.SO


def assembly(with_devices=True):
    items = [
        (profile(), ALU),
        (S.lidar_base(), PETG["T1"]),
        (S.head(), PETG["T2"]),
        (S.antenna_collar().translate((0, 0, S.POST_TOP + S.TOP_T)), PETG["T3"]),
        (plate_mounted(S.battery_plate(), T4_Z), PETG["T4"]),
        (plate_mounted(S.box_plate(), T5_Z), PETG["T5"]),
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
             "yükseklikler T1'in alt yüzünden", fontsize=7, color="#555")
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
    ax.set_ylim(-40, 1180)
    hx = 215
    marks = [
        (S.TUBE_TOP, "930  profilin üst ucu (T2'nin tavanı)"),
        (S.POST_TOP + S.TOP_T + 8, "≈1114  anten tabanı"),
        (1040, "≈1040  kamera merkezi"),
        (S.CAMERA_SEAT, "950  kamera tablası"),
        (S.CAP_Z0, "860  T2 kovanının altı"),
        (T5_Z + 220, "500  T5 üst kenarı"),
        (T5_Z, "280  T5 alt kenarı"),
        (T4_Z + 180, "260  T4 üst kenarı"),
        (T4_Z, "80  T4 alt kenarı"),
        (S.BASE_SLEEVE_TOP, "70  T1 kovanının üstü"),
        (42, "≈42  LiDAR merkezi"),
        (0, "0  T1 alt yüzü = profilin alt ucu"),
    ]
    used = []
    for z, label in marks:
        yy = z
        while any(abs(yy - u) < 26 for u in used):
            yy += 26 if z > 600 else -26
        used.append(yy)
        ax.annotate(label, xy=(150 if label.startswith("≈42") else 20, z), xytext=(hx, yy),
                    fontsize=6.8, va="center",
                    arrowprops=dict(arrowstyle="-", lw=0.4, color="#666", shrinkA=0, shrinkB=0))
    ax.text(150, -30, "L2 (yaklaşık)", fontsize=6.5, ha="center", color="#333")
    ax.text(-110, 1150, "yandan (sol tarafından); ileri → sağ", fontsize=7, color="#333")

    y = 0.91
    x = 0.50
    y = paragraph(fig, x, y, [
        "**Düzen",
        "Omurga 40×40 sigma profil (kanal 8), 930 mm. Profile delik",
        "delinmez: parçalar kanala giren çekiçli T somunlara M5 vidayla",
        "tutulur. Kovanlarda ön (+x) ve sol (+y) yüzde ikişer vida; vidalar",
        "profili kovanın o köşesine çeker, parça söküp takınca aynı yere",
        "oturur. Takılınca kit tek parçadır.",
        "",
    ])
    y = table(fig, x, y, ["Parça", "Yerine geçtiği", "Görev"], [
        ["T0 kovan deneme", "—", "ölçü denemesi, ilk basılır"],
        ["T1 lidar ayağı", "1.2 + yuva", "L2 yuvası, boydan boya kovan"],
        ["T2 kafa ve kafes", "1.3–1.8", "kamera, anten, F9P"],
        ["T3 anten bileziği", "1.11", "anteni ortalar"],
        ["T4 akü plakası", "1.10", "arka kanalda kayar"],
        ["T5 kutu plakası", "1.9", "arka kanalda kayar"],
    ], [0.15, 0.11, 0.19])
    y -= 0.015
    y = paragraph(fig, x, y, [
        "**Kaldıraç kolu (yaklaşık, ölçülüp kayda yazılır)",
        "LiDAR merkezinden anten tabanına: 0,15 m geri, 1,07 m yukarı.",
        "Faz merkezi için antenin kılavuzundaki yükseklik eklenir.",
        "",
        "**LiDAR yüksekliği",
        "LiDAR yerden 0,6 m'de olacaksa T1'in altı yerden ≈ 558 mm'de.",
        "0,9 m denemesi: T1 profil boyunca 300 mm yukarı kaydırılır",
        "(kovan 300–370); T4 ve T5 altına ya da üstüne alınır. Her T1",
        "konumu ayrı bir geometri, ayrı kalibrasyon kaydıdır.",
        "",
        "**Kompakt düzen",
        "630 mm profil: kamera ve anten 300 mm aşağıda.",
        "",
        "**Ne için, ne için değil",
        "Masa, elde taşıma ve araba testleri; cihaz ölçülerinin teyidi.",
        "Robotta, ATV'de ve sezon boyu ölçümde kullanılmaz; o işler",
        "alüminyum kitle yapılır. Oturumlar test diye işaretlenir.",
    ])
    save(pdf, fig)


def widen(ax, left=0.0, right=0.0):
    x0, x1 = ax.get_xlim()
    w = x1 - x0
    ax.set_xlim(x0 - left * w, x1 + right * w)


def page_views(pdf):
    fig = page(pdf, 2, TOTAL, "Montaj görünüşleri")
    items = assembly()
    top = clip(items, 840, 1200)
    bottom = clip(items, -5, 520)
    L, R = 0.36, 0.64

    ax = fig.add_axes([0.02, 0.49, 0.48, 0.43])
    render(ax, top, ISO)
    widen(ax, left=0.7)
    ax.set_title("Üst, önden-soldan: T2, T3, kamera, anten", fontsize=8)
    note(ax, ISO, (0, 0, 1128), "anten (yaklaşık)\nT3 bileziğinde", L, 0.93)
    note(ax, ISO, (0, -19, 1060), "kamera (yaklaşık)", L, 0.70)
    note(ax, ISO, (0, SO, 895), "M5 vida, sol yüz", L, 0.30)
    note(ax, ISO, (0, SO, 870), "M5 vida, sol yüz", L, 0.22)
    note(ax, ISO, (SO, 0, 895), "M5 vida, ön yüz", L, 0.12)
    note(ax, ISO, (SO, 0, 870), "M5 vida, ön yüz", L, 0.04)

    ax = fig.add_axes([0.50, 0.49, 0.48, 0.43])
    render(ax, top, ISO_REAR)
    widen(ax, right=0.7)
    ax.set_title("Üst, arkadan-sağdan", fontsize=8)
    note(ax, ISO_REAR, (-41, 0, 1078), "anten kablosu Ø10\n(arka dikme)", R, 0.80)
    note(ax, ISO_REAR, (52, 0, 1010), "B14 yan vida (M6),\nkamerayı yandan tutar", R, 0.55)
    note(ax, ISO_REAR, (-SO - 20, 0, 900), "F9P (yaklaşık): köpük bant\nve kayış, kafanın arkasında", R, 0.22)

    ax = fig.add_axes([0.02, 0.05, 0.48, 0.42])
    render(ax, bottom, ISO)
    widen(ax, left=0.7)
    ax.set_title("Alt, önden-soldan: T1, L2, T4, T5", fontsize=8)
    note(ax, ISO, (0, SO, 55), "M5 vida, sol yüz (25 ve 55)", L, 0.35)
    note(ax, ISO, (SO, 0, 55), "M5 vida, ön yüz (25 ve 55)", L, 0.27)
    note(ax, ISO, (150, 0, 74), "L2 (yaklaşık); ileri ekseni\nT1'deki oka bakar", L, 0.12)
    note(ax, ISO, (0, -45, 10), "4 × Ø8,5 (90 × 90) ve 2 pim\ndeliği: tahta ya da 2.2", L, 0.03)

    ax = fig.add_axes([0.50, 0.05, 0.48, 0.42])
    render(ax, bottom, ISO_REAR)
    widen(ax, right=0.7)
    ax.set_title("Alt, arkadan-sağdan: plakalar arka kanalda", fontsize=8)
    note(ax, ISO_REAR, (-SO, 0, T5_Z + 190), "T5: 2 havşa vida, T somuna", R, 0.80)
    note(ax, ISO_REAR, (-SO, 0, T4_Z + 150), "T4: 2 havşa vida, T somuna", R, 0.50)
    note(ax, ISO_REAR, (-SO + 3, 25, S.BASE_SLEEVE_TOP), "T1'in kovanı (0–70)", R, 0.25)
    save(pdf, fig)


PARTS = [
    ("T0_kovan_deneme", S.fit_test, ISO, "T0", "68 × 52 × 20", "PLA", "4", "%30", "1",
     "ilk basılır; profil, T somun ve 1/4\" somun denenir"),
    ("T1_lidar_ayagi", S.lidar_base, ISO, "T1", "245 × 120 × 70", "PETG", "5", "%40", "1",
     "plaka tablada; brim en çok 5 mm"),
    ("T2_kafa_kafes", S.head, ISO, "T2", "116 × 52 × 246", "PETG", "6", "%40", "1 (+1 PLA)",
     "kovanın açık ucu tablada"),
    ("T3_anten_bilezigi", S.antenna_collar, ISO, "T3", "Ø40 × 15", "PETG", "5", "%30", "1 (+1 PLA)",
     "iç çap anten + 0,5"),
    ("T4_aku_plakasi", lambda: plate_mounted(S.battery_plate(), 0), ISO_REAR, "T4", "100 × 180 × 14",
     "PETG", "5", "%30", "1", "cihaz yüzü tablada"),
    ("T5_kutu_plakasi", lambda: plate_mounted(S.box_plate(), 0), ISO_REAR, "T5", "150 × 220 × 14",
     "PETG", "5", "%30", "1", "cihaz yüzü tablada"),
]


def page_parts(pdf):
    fig = page(pdf, 3, TOTAL, "Parçalar ve baskı ayarları")
    for i, (name, build, view, key, size, *_rest) in enumerate(PARTS):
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
        "yalnız ölçü denemesi için. Önce T0, sonra T2 ve T3 PLA ile; uyarsa hepsi PETG. Toplam ≈ 0,7 kg PETG + 0,2 kg PLA.",
        "Kabul: profil T0'a elle kayarak girer ve sallanmaz. Sıkı ya da boşsa betikte kovan ölçüsü (SOCK) değişir.",
    ], fs=7.5, lh=0.016)
    save(pdf, fig)


def page_details(pdf):
    fig = page(pdf, 4, TOTAL, "Ayrıntılar: T1 ve T2")
    # T1 top view
    ax = fig.add_axes([0.05, 0.62, 0.90, 0.30])
    render(ax, [(S.lidar_base(), PETG["T1"])], TOP)
    ax.set_xlim(-260, 420)
    ax.set_ylim(-125, 105)
    ax.set_title("T1 üstten (ileri → sağ, sol → yukarı)", fontsize=8)
    v = TOP
    L, R = 0.28, 0.73
    # engraved features are flat from above: outline the L2 seat and the arrow
    sx, sy = [112.2, 187.8, 187.8, 112.2, 112.2], [-37.8, -37.8, 37.8, 37.8, -37.8]
    ax.plot(sx, sy, ls="--", lw=0.6, color="#333")
    ar = [(118, 47), (165, 47), (165, 43), (180, 50), (165, 57), (165, 53), (118, 53), (118, 47)]
    ax.plot([a for a, _ in ar], [b for _, b in ar], lw=0.6, color="#333")
    dim(ax, v.p((-55, -60, 0)), v.p((190, -60, 0)), -22, "245")
    dim(ax, v.p((0, -60, 0)), v.p((150, -60, 0)), -45, "150: profil ekseninden L2 merkezine")
    dim(ax, v.p((190, -60, 0)), v.p((190, 60, 0)), 12, "120", vertical=True)
    dim(ax, v.p((-45, 60, 0)), v.p((45, 60, 0)), 12, "90")
    note(ax, v, (-45, 45, 10), "4 × Ø8,5, 90 × 90\n(M8: tahta ya da 2.2)", L, 0.85)
    note(ax, v, (0, 0, 70), "profil geçişi 40,5 □", L, 0.55)
    note(ax, v, (0, -45, 10), "2 × Ø6,2 pim:\n(45, 0) ve (0, −45)", L, 0.25)
    note(ax, v, (172, 50, 10), "ok: L2'nin ileri ekseni", R, 0.92)
    note(ax, v, (150, 20, 10), "L2 yuvası 75,6 □, 1 derin;\nL2'nin 4 × M3 deliği yerinde\nØ3,4 delinir, alttan M3×14", R, 0.60)
    ax.text(0.5, -0.02, "M5 vidalar: ön (+x) ve sol (+y) yüzde, kanal ortasında, alt yüzden 25 ve 55 mm "
            "(yandan görünüş: sayfa 2)", fontsize=7, transform=ax.transAxes, ha="center", va="top")

    head = [(S.head(), PETG["T2"])]
    ax = fig.add_axes([0.03, 0.05, 0.46, 0.53])
    render(ax, head, FRONT)
    ax.set_xlim(-200, 60)
    ax.set_title("T2 önden (+x yüzü)", fontsize=8, loc="right")
    v = FRONT
    L = 0.60
    note(ax, v, (0, 0, S.POST_TOP + S.TOP_T), "SMA geçişi Ø6,5 ve\n2 × Ø3,4 (T3 vidaları)", L, 0.95, ha="right")
    note(ax, v, (0, 0, 945), "1/4\"-20 saplama; somunu\ntavandaki altıgen yuvada\n(profil takılmadan önce)", L, 0.45, ha="right")
    note(ax, v, (0, 0, 895), "M5 vida, z 895", L, 0.17, ha="right")
    note(ax, v, (0, 0, 870), "M5 vida, z 870", L, 0.07, ha="right")
    dim(ax, v.p((0, SO, S.CAP_Z0)), v.p((0, SO, S.POST_TOP + S.TOP_T)), 22, "246 (z 860–1106)",
        vertical=True)

    ax = fig.add_axes([0.51, 0.05, 0.46, 0.53])
    render(ax, head, LEFT)
    ax.set_xlim(-70, 190)
    ax.set_title("T2 soldan (+y yüzü; arka → sağ)", fontsize=8, loc="left")
    v = LEFT
    R = 0.56
    note(ax, v, (-41, 0, 1078), "anten kablosu Ø10", R, 0.85, ha="left")
    note(ax, v, (52, 0, 1010), "B14 M6 vida yuvası;\nsomun +y'den sürülür", R, 0.65, ha="left")
    note(ax, v, (0, 10, 950), "kamera tablası z 950", R, 0.45, ha="left")
    note(ax, v, (-SO - 4, SO, 889), "F9P yeri ve kayış tüneli", R, 0.27, ha="left")
    note(ax, v, (0, SO, 895), "M5 vida, z 895", R, 0.17, ha="left")
    note(ax, v, (0, SO, 870), "M5 vida, z 870", R, 0.07, ha="left")
    save(pdf, fig)


def page_assembly(pdf):
    fig = page(pdf, 5, TOTAL, "Bağlantı elemanları ve kurulum")
    y = table(fig, 0.05, 0.915, ["Malzeme", "Ölçü", "Adet", "Nerede"], [
        ["Sigma profil", "40×40, kanal 8, 930 mm", "1", "iki ucu gönyesinde kesilmiş"],
        ["Çekiçli T somun", "kanal 8, M5", "12 (+4)", "T1 4, T2 4, T4 2, T5 2"],
        ["İmbus vida + geniş pul", "M5×14, DIN 912 + DIN 9021", "8 (+2)", "T1, T2"],
        ["Havşa başlı vida", "M5×14, DIN 7991", "4 (+1)", "T4, T5"],
        ["İmbus vida + pul", "M3×14", "4", "L2 → T1 (alttan)"],
        ["İmbus vida", "M3×12", "2", "üst plaka → T3 (B16)"],
        ["Somun / saplama", "1/4\"-20 somun, 25 mm saplama", "1 / 1", "T2 tavanı (B9), Loctite 243"],
        ["Kilit halkası", "1/4\"-20 tırtıllı", "1", "kamera altı (B10)"],
        ["Tırtıllı vida + somun", "M6×25, kauçuk uçlu", "2 + 2", "kamera yan tutucu (B14)"],
        ["SMA panel geçişi", "antenin fişine uygun", "1", "üst plaka Ø6,5 (B15)"],
        ["M8 cıvata + somun + pul", "tahta kalınlığı + 25", "4", "yalnız tahtaya bağlarken"],
        ["Cırt, köpük bant, kayış,", "20 mm, 1–2 mm, 25 mm,", "", "F9P, akü, kablolar"],
        ["kablo bağı (UV)", "200 mm", "", ""],
    ], [0.21, 0.27, 0.09, 0.33])
    y -= 0.008
    paragraph(fig, 0.05, y, [
        "Paslanmaz A2/A4 tercih (robotta pusula var; alışkanlık). Paslanmaz T somun bulunmazsa çinko kaplı olur.",
        "Vida 6 mm duvardan sonra profile ≈7 mm girer; kanal dibine dayanırsa (T0'da görülür) M5×12 kullanın.",
    ], fs=7, lh=0.015)
    y -= 0.04
    steps = [
        "**Kurulum sırası",
        "1.  T0 denemesi: profil elle kayarak girer, sallanmaz; M5 vida T somunu kanal dibine dayanmadan sıkar;",
        "     1/4\" somun yuvaya düşer.",
        "2.  L2 → T1: L2'yi yuvaya koyun, ileri ekseni T1'deki oka baksın. Delik yerlerini L2'nin tabanından aktarıp",
        "     Ø3,4 delin; alttan M3×14 + pul.",
        "3.  1/4\"-20 somunu T2'nin tavanındaki altıgen yuvaya koyun. Saplamayı Loctite 243 ile vidalayın, üstüne B10.",
        "4.  T3'ü üst plakaya alttan M3×12 ile; SMA geçişini Ø6,5 deliğe; anten kablosu arka dikmedeki Ø10 delikten.",
        "5.  T2'yi profilin üst ucuna sonuna kadar geçirin: profil tavana dayanır. Ön ve sol yüze dört M5 vidayı T somunla",
        "     takın; kovanı profile bastırıp vidaları çapraz sırayla sıkın.",
        "6.  T1'i alttan geçirin: alt yüzü profilin ucuyla aynı hizada, ok ileri (profilin ön yüzü). Dört M5 vida.",
        "7.  T4 ve T5'i arka kanala havşa vidalarla: alt kenarları ≈ 80 ve ≈ 280 mm.",
        "8.  Kamerayı kafese yandan sokun, B14 vidalarla tutturun; F9P arka yüzde köpük bant ve kayışla; akü ve kutu",
        "     plakalara. Kabloları kablo bağıyla toplayın; LiDAR'ın görüşünün önünden geçmesin.",
        "9.  Hiza çizgisi: her parçanın üst kenarına profil üzerinde boya kalemiyle çizgi çekin.",
        "10. Ölçün ve kaydedin: LiDAR merkezi ile anten tabanı arasını metreyle ölçün (≈ 0,15 m geri, 1,07 m yukarı);",
        "     bu düzen için ayrı kalibrasyon kaydı açın (lidar_to_antenna_m, valid_from).",
        "",
        "**Her taramadan önce",
        "Hiza çizgileri yerinde · vidalar sıkı · kamera kafeste oynamıyor · anten bileziğe boşluksuz oturuyor.",
        "",
        "**Taşıma ve mola",
        "Profilden, T5 ile T2 arasından tutun; LiDAR kolundan ya da kafadan değil. Kit gövdenin yanında, dik, ok ileri.",
        "Mola verirken kiti dik ve açık gökyüzünde bırakın; yan yatırmayın. Kayıt açık kalabilir.",
        "",
        "**Arabada",
        "T1 alt konumdayken alt yüzü bağlantı yüzüdür: 4 × M8 ile arabadaki tahtaya. Profil ayrıca T5'in üstünden bir",
        "dikmeye (sigma köşe bağlantısı ya da kelepçe) bağlanır, plastik T1 kitin bütün momentini taşımasın.",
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
