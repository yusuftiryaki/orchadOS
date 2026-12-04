# /// script
# requires-python = ">=3.10"
# dependencies = ["reportlab>=4.0"]
# ///
"""Field guides (PDF, Turkish) for the harvest concept (docs/hasat-yardimcisi.md).

Run: uv run docs/hasat/make_pdfs.py
Writes:
  docs/hasat/branda-donusum.pdf  (OK-HAS-001: converting a standard 5x3 m tarp
                                  into the collared tarp)
  docs/hasat/emis-deneyi.pdf     (OK-HAS-002: suction pickup trial: build,
                                  bench test, field test, data sheet)

All dimensions are assumptions from the concept doc; change the constants
below and re-run. Drawings are drawn to the stated scale in real millimetres.
"""
from __future__ import annotations

import math
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    Flowable,
    KeepTogether,
    PageBreak,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

OUT = Path(__file__).resolve().parent
DATE = "4 Aralık 2026"

# ------------------------------------------------------------------ fonts
FONT_DIR = Path("/usr/share/fonts/truetype/dejavu")
pdfmetrics.registerFont(TTFont("DV", str(FONT_DIR / "DejaVuSans.ttf")))
pdfmetrics.registerFont(TTFont("DVB", str(FONT_DIR / "DejaVuSans-Bold.ttf")))
_obl = FONT_DIR / "DejaVuSans-Oblique.ttf"
pdfmetrics.registerFont(TTFont("DVI", str(_obl if _obl.exists() else FONT_DIR / "DejaVuSans.ttf")))
pdfmetrics.registerFontFamily("DV", normal="DV", bold="DVB", italic="DVI", boldItalic="DVB")

INK = colors.HexColor("#1f2328")
MUTED = colors.HexColor("#59636e")
LINE = colors.HexColor("#d0d7de")
ACCENT = colors.HexColor("#9a3412")      # pistachio-hull red, used sparingly
TARP_A = colors.HexColor("#3b82c4")
TARP_B = colors.HexColor("#d9822b")
HOSE = colors.HexColor("#2f6f3e")
COLLAR = colors.HexColor("#8a6d3b")
SOFT = colors.HexColor("#f3f4f6")

S = {
    "title": ParagraphStyle("title", fontName="DVB", fontSize=17, leading=21, textColor=INK, spaceAfter=2 * mm),
    "sub": ParagraphStyle("sub", fontName="DV", fontSize=9.5, leading=13, textColor=MUTED, spaceAfter=4 * mm),
    "h1": ParagraphStyle("h1", fontName="DVB", fontSize=12.5, leading=16, textColor=INK, spaceBefore=4 * mm, spaceAfter=2 * mm),
    "h2": ParagraphStyle("h2", fontName="DVB", fontSize=10.5, leading=14, textColor=INK, spaceBefore=3 * mm, spaceAfter=1.5 * mm),
    "body": ParagraphStyle("body", fontName="DV", fontSize=9.2, leading=12.8, textColor=INK, spaceAfter=1.8 * mm, alignment=TA_LEFT),
    "small": ParagraphStyle("small", fontName="DV", fontSize=8, leading=10.5, textColor=MUTED),
    "cell": ParagraphStyle("cell", fontName="DV", fontSize=8.3, leading=10.8, textColor=INK),
    "cellb": ParagraphStyle("cellb", fontName="DVB", fontSize=8.3, leading=10.8, textColor=INK),
    "note": ParagraphStyle("note", fontName="DV", fontSize=8.8, leading=12, textColor=INK, backColor=SOFT,
                           borderPadding=(2.5 * mm, 3 * mm, 2.5 * mm, 3 * mm), spaceBefore=2 * mm, spaceAfter=4 * mm),
}


def P(text, style="body"):
    return Paragraph(text, S[style])


def bullets(items, style="body"):
    return [Paragraph(f"•&nbsp;&nbsp;{t}", ParagraphStyle("b", parent=S[style], leftIndent=4 * mm, firstLineIndent=-3 * mm))
            for t in items]


def steps(items, numbered=True):
    out = []
    for i, t in enumerate(items, 1):
        lead = f"<b>{i}.</b>&nbsp;&nbsp;" if numbered else ""
        out.append(Paragraph(f"{lead}{t}",
                             ParagraphStyle("s", parent=S["body"], leftIndent=5 * mm if numbered else 0,
                                            firstLineIndent=-5 * mm if numbered else 0)))
    return out


def tr(x, nd=1):
    """Turkish decimal comma."""
    return f"{x:.{nd}f}".replace(".", ",")


def table(rows, widths, header=True, zebra=True, font=None):
    data = [[c if isinstance(c, Flowable) else P(str(c), "cellb" if (header and r == 0) else "cell") for c in row]
            for r, row in enumerate(rows)]
    t = Table(data, colWidths=widths, repeatRows=1 if header else 0)
    style = [
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LINEBELOW", (0, 0), (-1, -1), 0.4, LINE),
        ("TOPPADDING", (0, 0), (-1, -1), 2.2),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 2.2),
        ("LEFTPADDING", (0, 0), (-1, -1), 3),
        ("RIGHTPADDING", (0, 0), (-1, -1), 3),
    ]
    if header:
        style += [("BACKGROUND", (0, 0), (-1, 0), SOFT), ("LINEBELOW", (0, 0), (-1, 0), 0.8, INK)]
    t.setStyle(TableStyle(style))
    return t


class Fig(Flowable):
    """A drawing of fixed size; fn(canvas, w, h) draws in points, origin bottom-left."""

    def __init__(self, w, h, fn, caption=None):
        super().__init__()
        self.w, self.h, self.fn, self.caption = w, h, fn, caption

    def wrap(self, aw, ah):
        return self.w, self.h + (5 * mm if self.caption else 0)

    def draw(self):
        c = self.canv
        c.saveState()
        if self.caption:
            c.translate(0, 5 * mm)
        self.fn(c, self.w, self.h)
        c.restoreState()
        if self.caption:
            c.setFont("DVI", 8)
            c.setFillColor(MUTED)
            c.drawString(0, 1 * mm, self.caption)


# ------------------------------------------------------------------ drawing helpers
def arrowhead(c, x, y, ang, size=2.0 * mm, color=INK):
    c.saveState()
    c.setFillColor(color)
    c.setStrokeColor(color)
    a1, a2 = ang + math.radians(160), ang - math.radians(160)
    p = c.beginPath()
    p.moveTo(x, y)
    p.lineTo(x + size * math.cos(a1), y + size * math.sin(a1))
    p.lineTo(x + size * math.cos(a2), y + size * math.sin(a2))
    p.close()
    c.drawPath(p, stroke=0, fill=1)
    c.restoreState()


def arrow(c, x0, y0, x1, y1, color=INK, width=0.7, size=2.0 * mm, dash=None):
    c.saveState()
    c.setStrokeColor(color)
    c.setLineWidth(width)
    if dash:
        c.setDash(*dash)
    c.line(x0, y0, x1, y1)
    c.restoreState()
    arrowhead(c, x1, y1, math.atan2(y1 - y0, x1 - x0), size, color)


def dim(c, p1, p2, off, text, size=7.2, color=MUTED, ext=True):
    """Aligned dimension between points p1, p2 (points), offset `off` along the left normal."""
    (x1, y1), (x2, y2) = p1, p2
    ang = math.atan2(y2 - y1, x2 - x1)
    nx, ny = -math.sin(ang), math.cos(ang)
    a = (x1 + nx * off, y1 + ny * off)
    b = (x2 + nx * off, y2 + ny * off)
    c.saveState()
    c.setStrokeColor(color)
    c.setLineWidth(0.4)
    if ext:
        sgn = 1 if off >= 0 else -1
        for (px, py), (qx, qy) in (((x1, y1), a), ((x2, y2), b)):
            c.line(px + nx * sgn * 1 * mm, py + ny * sgn * 1 * mm, qx + nx * sgn * 1.2 * mm, qy + ny * sgn * 1.2 * mm)
    c.line(*a, *b)
    c.restoreState()
    arrowhead(c, *a, ang + math.pi, 1.6 * mm, color)
    arrowhead(c, *b, ang, 1.6 * mm, color)
    c.saveState()
    mx, my = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
    c.translate(mx, my)
    rot = math.degrees(ang)
    if rot > 90 or rot <= -90:
        rot += 180
    c.rotate(rot)
    c.setFont("DV", size)
    w = pdfmetrics.stringWidth(text, "DV", size)
    c.setFillColor(colors.white)
    c.rect(-w / 2 - 1, 0.6 * mm - 0.5, w + 2, size + 1, stroke=0, fill=1)
    c.setFillColor(color)
    c.drawCentredString(0, 0.8 * mm, text)
    c.restoreState()


def label(c, x, y, text, size=7.5, color=INK, font="DV", anchor="l"):
    c.setFont(font, size)
    c.setFillColor(color)
    if anchor == "c":
        c.drawCentredString(x, y, text)
    elif anchor == "r":
        c.drawRightString(x, y, text)
    else:
        c.drawString(x, y, text)


def leader(c, x0, y0, x1, y1, text, size=7.5, anchor="l", color=INK):
    c.saveState()
    c.setStrokeColor(MUTED)
    c.setLineWidth(0.4)
    c.line(x0, y0, x1, y1)
    c.setFillColor(MUTED)
    c.circle(x0, y0, 0.55, stroke=0, fill=1)
    c.restoreState()
    dx = 1.2 * mm if anchor == "l" else -1.2 * mm
    label(c, x1 + dx, y1 - size * 0.35, text, size, color, anchor=anchor)


def balloon(c, x, y, text, r=2.4 * mm, fill=colors.white, color=INK, size=6.8):
    c.saveState()
    c.setFillColor(fill)
    c.setStrokeColor(color)
    c.setLineWidth(0.6)
    c.circle(x, y, r, stroke=1, fill=1)
    c.setFillColor(color)
    c.setFont("DVB", size)
    c.drawCentredString(x, y - size * 0.35, text)
    c.restoreState()


def poly(c, pts, stroke=INK, fill=None, width=0.8, alpha=None, dash=None):
    c.saveState()
    p = c.beginPath()
    p.moveTo(*pts[0])
    for q in pts[1:]:
        p.lineTo(*q)
    p.close()
    if fill is not None:
        c.setFillColor(fill)
        if alpha is not None:
            c.setFillAlpha(alpha)
    if stroke is not None:
        c.setStrokeColor(stroke)
        c.setLineWidth(width)
    if dash:
        c.setDash(*dash)
    c.drawPath(p, stroke=1 if stroke is not None else 0, fill=1 if fill is not None else 0)
    c.restoreState()


def hatch(c, pts, spacing=1.6 * mm, color=COLLAR, width=0.35, ang=45):
    c.saveState()
    p = c.beginPath()
    p.moveTo(*pts[0])
    for q in pts[1:]:
        p.lineTo(*q)
    p.close()
    c.clipPath(p, stroke=0, fill=0)
    xs = [q[0] for q in pts]
    ys = [q[1] for q in pts]
    cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
    R = math.hypot(max(xs) - min(xs), max(ys) - min(ys))
    c.setStrokeColor(color)
    c.setLineWidth(width)
    a = math.radians(ang)
    ux, uy = math.cos(a), math.sin(a)
    nx, ny = -uy, ux
    k = -R
    while k <= R:
        c.line(cx + nx * k - ux * R, cy + ny * k - uy * R, cx + nx * k + ux * R, cy + ny * k + uy * R)
        k += spacing
    c.restoreState()


def box(c, x, y, w, h, text, fill=colors.white, stroke=INK, size=7.5, bold=False, sub=None):
    c.saveState()
    c.setFillColor(fill)
    c.setStrokeColor(stroke)
    c.setLineWidth(0.7)
    c.roundRect(x, y, w, h, 1.5 * mm, stroke=1, fill=1)
    c.setFillColor(INK)
    c.setFont("DVB" if bold else "DV", size)
    if sub:
        c.drawCentredString(x + w / 2, y + h / 2 + 0.6 * mm, text)
        c.setFont("DV", size - 1.2)
        c.setFillColor(MUTED)
        c.drawCentredString(x + w / 2, y + h / 2 - size * 0.95, sub)
    else:
        c.drawCentredString(x + w / 2, y + h / 2 - size * 0.35, text)
    c.restoreState()


# ================================================================== OK-HAS-001: tarp
L, W = 5000.0, 3000.0          # tarp length, width (mm)
SLOT_W, SLOT_D = 500.0, 500.0  # U-slot width and depth (mm); round end radius = SLOT_W/2
SLOT_R = SLOT_W / 2
OVERLAP = 500.0
COLLAR_W, COLLAR_L, FRINGE_D, FRINGE_P = 300.0, 1700.0, 200.0, 80.0
HOSE_IN = 50.0                 # hose inset from edge
HOSE_END = 100.0               # hose stops this far from corners
GROM_P = 500.0                 # zip-tie grommet pitch
LOOP_X = SLOT_R + 100.0        # loops beside the slot, from centre
HOSE_OD = 16

SLOT_STRAIGHT = SLOT_D - SLOT_R
SLOT_PERIM = 2 * SLOT_STRAIGHT + math.pi * SLOT_R
HOSE_LEN = 2 * (W - 2 * HOSE_END) + (L - 2 * HOSE_END)

LOOPS = {
    "L1": (0, 0), "L2": (L / 2 - LOOP_X, 0), "L3": (L / 2 + LOOP_X, 0), "L4": (L, 0),
    "L5": (L, W), "L6": (L / 2, W), "L7": (0, W),
}


def tarp_outline(n_arc=48):
    """Collared tarp outline in tarp coordinates (mm). Slotted 5 m edge on y=0."""
    cx = L / 2
    pts = [(0, 0), (cx - SLOT_R, 0), (cx - SLOT_R, SLOT_STRAIGHT)]
    for i in range(1, n_arc):
        a = math.pi - math.pi * i / n_arc
        pts.append((cx + SLOT_R * math.cos(a), SLOT_STRAIGHT + SLOT_R * math.sin(a)))
    pts += [(cx + SLOT_R, SLOT_STRAIGHT), (cx + SLOT_R, 0), (L, 0), (L, W), (0, W)]
    return pts


def slot_curve(offset=0.0, n_arc=48):
    """Slot boundary (open polyline), offset outward (into the tarp) by `offset` mm."""
    cx, r = L / 2, SLOT_R + offset
    pts = [(cx - r, 0), (cx - r, SLOT_STRAIGHT)]
    for i in range(1, n_arc):
        a = math.pi - math.pi * i / n_arc
        pts.append((cx + r * math.cos(a), SLOT_STRAIGHT + r * math.sin(a)))
    pts += [(cx + r, SLOT_STRAIGHT), (cx + r, 0)]
    return pts


def fig_tarp_plan(c, w, h):
    s = mm / 32.0                       # 1:32
    ox, oy = 14 * mm, 28 * mm
    T = lambda x, y: (ox + x * s, oy + y * s)
    out = [T(*q) for q in tarp_outline()]
    poly(c, out, stroke=INK, fill=colors.HexColor("#e8f0f8"), width=1.0)
    # collar: free part inside the slot, tabs hanging out along the edge
    band = [T(*q) for q in slot_curve(0)] + [T(L / 2 + SLOT_R + 200, 0), T(L / 2 + SLOT_R + 200, -COLLAR_W),
                                            T(L / 2 - SLOT_R - 200, -COLLAR_W), T(L / 2 - SLOT_R - 200, 0)]
    hatch(c, band, spacing=1.2 * mm)
    poly(c, band, stroke=COLLAR, width=0.5, dash=(2, 1.5))
    c.saveState()
    c.setStrokeColor(ACCENT)
    c.setLineWidth(1.6)
    pts = [T(*q) for q in slot_curve(0)]
    for a, b in zip(pts, pts[1:]):
        c.line(*a, *b)
    c.restoreState()
    c.saveState()
    c.setStrokeColor(HOSE)
    c.setLineWidth(2.0)
    c.setLineCap(1)
    c.line(*T(HOSE_IN, HOSE_END), *T(HOSE_IN, W - HOSE_END))
    c.line(*T(L - HOSE_IN, HOSE_END), *T(L - HOSE_IN, W - HOSE_END))
    c.line(*T(HOSE_END, W - HOSE_IN), *T(L - HOSE_END, W - HOSE_IN))
    c.restoreState()
    c.setFillColor(INK)
    for k in range(0, int(W // GROM_P) + 1):
        y = min(k * GROM_P, W)
        for x in (25, L - 25):
            c.circle(*T(x, y), 0.6, stroke=0, fill=1)
    for k in range(0, int(L // GROM_P) + 1):
        c.circle(*T(k * GROM_P, W - 25), 0.6, stroke=0, fill=1)
    pos = {"L1": (-170, -200), "L4": (170, -200), "L5": (170, 200), "L6": (0, 200), "L7": (-170, 200),
           "L2": (-120, 230), "L3": (120, 230)}
    for name, (x, y) in LOOPS.items():
        dx, dy = pos[name]
        balloon(c, *T(x + dx, y + dy), name, r=2.3 * mm, size=6)
    c.setFont("DVB", 20)
    c.setFillColor(colors.HexColor("#9aa4ae"))
    c.drawCentredString(*T(L / 2, 1900), "07")
    c.setFont("DVB", 9)
    c.drawCentredString(*T(L / 2, 1550), "ÜST")
    label(c, *T(L / 2 + 420, 1980), "numara 300 boy (adım 10)", 6.5, MUTED)
    dim(c, T(0, W), T(L, W), 9 * mm, f"{L:.0f}")
    dim(c, T(0, 0), T(0, W), 6 * mm, f"{W:.0f}")
    for a, b in ((0, L / 2 - SLOT_R), (L / 2 - SLOT_R, L / 2 + SLOT_R), (L / 2 + SLOT_R, L)):
        dim(c, T(a, 0), T(b, 0), -14 * mm, f"{b - a:.0f}")
    leader(c, *T(L - HOSE_IN, 2300), *T(L - 500, 2500), f"hortum Ø{HOSE_OD}, kenardan {HOSE_IN:.0f}", 6.8, anchor="r")
    leader(c, *T(1000, W - 25), *T(700, 2500), f"kuşgözü + kablo bağı, {GROM_P:.0f} aralık", 6.8)
    leader(c, *T(L / 2 + SLOT_R * 0.7, SLOT_STRAIGHT + SLOT_R * 0.7), *T(L / 2 + 900, 950), "U oyuk + kenar bandı", 6.8)
    leader(c, *T(L / 2 - SLOT_R - 150, -150), *T(L / 2 - 1300, -150), f"yaka ({COLLAR_W:.0f} genişlik, saçaklı)", 6.8, anchor="r")
    lx, ly = ox, 3 * mm
    c.saveState()
    c.setStrokeColor(HOSE); c.setLineWidth(2); c.line(lx, ly + 1, lx + 6 * mm, ly + 1)
    label(c, lx + 7.5 * mm, ly - 1, "hortum (3 kenar)", 7)
    c.setStrokeColor(ACCENT); c.setLineWidth(1.6); c.line(lx + 32 * mm, ly + 1, lx + 38 * mm, ly + 1)
    label(c, lx + 39.5 * mm, ly - 1, "kenar bandı", 7)
    hatch(c, [(lx + 60 * mm, ly - 1.5), (lx + 66 * mm, ly - 1.5), (lx + 66 * mm, ly + 3), (lx + 60 * mm, ly + 3)], 1.0 * mm)
    label(c, lx + 67.5 * mm, ly - 1, "yaka", 7)
    balloon(c, lx + 80 * mm, ly + 0.8, "L", r=2 * mm, size=6)
    label(c, lx + 83.5 * mm, ly - 1, "halka (7 adet)", 7)
    label(c, w, ly - 1, "Ölçek 1:32 · mm · üstten", 7, MUTED, anchor="r")
    c.restoreState()


def fig_slot_detail(c, w, h):
    s = mm / 10.0                         # 1:10
    cx = L / 2
    x0 = cx - 600
    ox, oy = 4 * mm, 46 * mm
    T = lambda x, y: (ox + (x - x0) * s, oy + y * s)
    c.saveState()
    p = c.beginPath()
    p.rect(ox, oy - 44 * mm, 120 * mm, 104 * mm)
    c.clipPath(p, stroke=0, fill=0)
    poly(c, [T(*q) for q in tarp_outline(96)], stroke=INK, fill=colors.HexColor("#e8f0f8"), width=1.0)
    inner = [T(*q) for q in slot_curve(0, 96)]
    outer = [T(*q) for q in slot_curve(40, 96)]
    poly(c, inner + outer[::-1], stroke=None, fill=ACCENT, alpha=0.35)
    tabs = []
    for xa, xb in ((cx - SLOT_R - 200, cx - SLOT_R), (cx + SLOT_R, cx + SLOT_R + 200)):
        t = [T(xa, 0), T(xb, 0), T(xb, -COLLAR_W), T(xa, -COLLAR_W)]
        hatch(c, t, 1.4 * mm)
        poly(c, t, stroke=COLLAR, width=0.5, dash=(2, 1.5))
        tabs.append(t)
    c.setStrokeColor(COLLAR)
    c.setLineWidth(0.6)
    c.setDash(2, 1.5)
    for k in range(9):
        a = math.pi - math.pi * (k + 0.5) / 9
        r1 = max(SLOT_R - FRINGE_D * 0.9, 15)
        c.line(*T(cx + SLOT_R * math.cos(a), SLOT_STRAIGHT + SLOT_R * math.sin(a)),
               *T(cx + r1 * math.cos(a), SLOT_STRAIGHT + r1 * math.sin(a)))
    c.setDash()
    c.setStrokeColor(colors.HexColor("#6b4f2a"))
    c.setLineWidth(0.9)
    c.setDash(3, 2)
    c.circle(*T(cx, SLOT_STRAIGHT), 200 * s, stroke=1, fill=0)
    c.setDash()
    for name in ("L2", "L3"):
        gx = LOOPS[name][0]
        poly(c, [T(gx - 50, 0), T(gx + 50, 0), T(gx + 50, 100), T(gx - 50, 100)], stroke=MUTED, fill=colors.white, width=0.5)
        c.setStrokeColor(INK); c.setLineWidth(0.8)
        c.circle(*T(gx, 50), 1.4 * mm, stroke=1, fill=0)
        balloon(c, *T(gx, -150), name, r=2.3 * mm, size=6)
    c.restoreState()
    dim(c, T(cx - SLOT_R, SLOT_D), T(cx + SLOT_R, SLOT_D), 8 * mm, f"{SLOT_W:.0f}")
    dim(c, T(cx + SLOT_R, 0), T(cx + SLOT_R, SLOT_STRAIGHT), -16 * mm, f"{SLOT_STRAIGHT:.0f}")
    dim(c, T(cx + SLOT_R, 0), T(cx + SLOT_R, SLOT_D), -26 * mm, f"{SLOT_D:.0f}")
    dim(c, T(cx - LOOP_X, -COLLAR_W), T(cx, -COLLAR_W), -6 * mm, f"{LOOP_X:.0f}")
    dim(c, T(cx + SLOT_R, -COLLAR_W), T(cx + SLOT_R + 200, -COLLAR_W), -3 * mm, "200", ext=False)
    dim(c, T(cx + SLOT_R + 200, -COLLAR_W), T(cx + SLOT_R + 200, 0), -3 * mm, f"{COLLAR_W:.0f}", ext=False)
    lx = ox + 124 * mm
    items = [
        ((cx - SLOT_R * 0.7, SLOT_STRAIGHT + SLOT_R * 0.7 + 30), 540, "kenar bandı 40, iki yüz", INK),
        ((cx + 120, SLOT_STRAIGHT + 120), 440, f"R{SLOT_R:.0f}: merkez = gövde", INK),
        ((cx + 170, SLOT_STRAIGHT - 100), 340, "örnek gövde Ø400", colors.HexColor("#6b4f2a")),
        ((cx + SLOT_R - 70, 120), 240, "yaka saçağı (içe sarkar)", INK),
        ((LOOPS["L3"][0] + 50, 60), 140, "yama 100×100 + kuşgözü", INK),
        ((cx + SLOT_R + 100, -200), -200, "yaka ucu, kenar boyunca", INK),
    ]
    for (px, py), ly, text, col in items:
        leader(c, *T(px, py), lx, T(0, ly)[1], text, 6.8, color=col)
    label(c, w, 0.5 * mm, "Ölçek 1:10 · mm · A detayı: oyuk, yaka, L2 ve L3", 7, MUTED, anchor="r")


def fig_collar_pattern(c, w, h):
    s = mm / 12.0
    ox, oy = 10 * mm, 10 * mm
    T = lambda x, y: (ox + x * s, oy + y * s)
    poly(c, [T(0, 0), T(COLLAR_L, 0), T(COLLAR_L, COLLAR_W), T(0, COLLAR_W)], stroke=COLLAR, fill=colors.HexColor("#f4ede1"), width=0.8)
    poly(c, [T(0, COLLAR_W - 40), T(COLLAR_L, COLLAR_W - 40), T(COLLAR_L, COLLAR_W), T(0, COLLAR_W)], stroke=None, fill=ACCENT, alpha=0.3)
    c.setStrokeColor(COLLAR)
    c.setLineWidth(0.6)
    x, n = FRINGE_P, 0
    while x < COLLAR_L - 1:
        c.line(*T(x, 0), *T(x, FRINGE_D))
        x += FRINGE_P
        n += 1
    dim(c, T(0, COLLAR_W), T(COLLAR_L, COLLAR_W), 4 * mm, f"{COLLAR_L:.0f}")
    dim(c, T(COLLAR_L, 0), T(COLLAR_L, COLLAR_W), -4 * mm, f"{COLLAR_W:.0f}")
    dim(c, T(0, 0), T(0, FRINGE_D), 4 * mm, f"{FRINGE_D:.0f}")
    dim(c, T(FRINGE_P, 0), T(2 * FRINGE_P, 0), -3.5 * mm, f"{FRINGE_P:.0f}", ext=False)
    label(c, w, 0.5 * mm, f"Ölçek 1:12 · mm · B detayı: yaka kesimi; {n} saçak kesiği, üstteki koyu 40'lık şerit dikiş ya da bant şeridi",
          7, MUTED, anchor="r")


def fig_edge_section(c, w, h):
    # schematic section, 1:2
    s = mm / 2.0
    ox, oy = 10 * mm, 12 * mm
    T = lambda x, y: (ox + x * s, oy + y * s)
    c.setStrokeColor(INK)
    c.setLineWidth(1.0)
    c.line(*T(0, 0), *T(140, 0))           # tarp, edge at x=0 (left)
    # hem rope at edge
    c.setFillColor(MUTED)
    c.circle(*T(4, 0), 3 * s, stroke=0, fill=1)
    # grommet at 25
    c.setFillColor(colors.HexColor("#b08d3c"))
    c.rect(*T(19, -1.5), 12 * s, 3 * s, stroke=0, fill=1)
    # hose at 50
    c.setFillColor(colors.white)
    c.setStrokeColor(HOSE)
    c.setLineWidth(1.4)
    c.circle(*T(HOSE_IN, HOSE_OD / 2 + 0.5), HOSE_OD / 2 * s, stroke=1, fill=1)
    # zip tie loop from grommet around hose
    c.setStrokeColor(INK)
    c.setLineWidth(0.6)
    p = c.beginPath()
    p.moveTo(*T(25, 0))
    p.curveTo(*T(25, 14), *T(38, 20), *T(HOSE_IN, 18))
    p.curveTo(*T(62, 18), *T(62, 2), *T(HOSE_IN, -2))
    p.curveTo(*T(40, -4), *T(25, -3), *T(25, 0))
    c.drawPath(p, stroke=1, fill=0)
    dim(c, T(0, 0), T(25, 0), -6 * mm, "25")
    dim(c, T(0, -8), T(HOSE_IN, -8), -9 * mm, "50", ext=False)
    leader(c, *T(4, 2), *T(-6, 30), "kenar halatı", 7, anchor="l")
    leader(c, *T(HOSE_IN + 6, 14), *T(95, 36), "PE boru Ø16 (üst yüz)", 7)
    leader(c, *T(25, 1), *T(95, 22), "kuşgözü Ø12", 7)
    leader(c, *T(60, 8), *T(95, 8), "UV dayanımlı kablo bağı", 7)
    label(c, w, 2 * mm, "Ölçek 1:2 · C detayı: kenar kesiti", 7, MUTED, anchor="r")


def fig_loop(c, w, h):
    ox, oy = 8 * mm, 10 * mm
    c.setStrokeColor(INK)
    c.setLineWidth(1)
    c.line(ox, oy + 20 * mm, ox + 30 * mm, oy + 20 * mm)    # tarp edge (corner)
    c.line(ox, oy + 20 * mm, ox, oy + 2 * mm)
    c.setFillColor(colors.HexColor("#b08d3c"))
    c.circle(ox + 4 * mm, oy + 16 * mm, 1.6 * mm, stroke=0, fill=1)
    c.setFillColor(colors.white)
    c.circle(ox + 4 * mm, oy + 16 * mm, 0.8 * mm, stroke=0, fill=1)
    # rope loop
    c.setStrokeColor(colors.HexColor("#1d4ed8"))
    c.setLineWidth(1.2)
    p = c.beginPath()
    p.moveTo(ox + 4 * mm, oy + 16 * mm)
    p.curveTo(ox + 10 * mm, oy + 25 * mm, ox + 18 * mm, oy + 30 * mm, ox + 22 * mm, oy + 28 * mm)
    p.curveTo(ox + 30 * mm, oy + 24 * mm, ox + 26 * mm, oy + 14 * mm, ox + 18 * mm, oy + 18 * mm)
    p.curveTo(ox + 12 * mm, oy + 20 * mm, ox + 8 * mm, oy + 18 * mm, ox + 4 * mm, oy + 16 * mm)
    c.drawPath(p, stroke=1, fill=0)
    c.setFillColor(colors.HexColor("#1d4ed8"))
    c.circle(ox + 9 * mm, oy + 18.5 * mm, 1.0 * mm, stroke=0, fill=1)
    leader(c, ox + 9 * mm, oy + 18.5 * mm, ox + 34 * mm, oy + 8 * mm, "izbarço düğümü, uç eritilir", 7)
    leader(c, ox + 22 * mm, oy + 27.5 * mm, ox + 34 * mm, oy + 30 * mm, "halka iç boyu ≈150 (el girer)", 7)
    leader(c, ox + 4 * mm, oy + 16 * mm, ox + 34 * mm, oy + 19 * mm, "PP halat Ø8, 450 boy", 7)
    label(c, w, 2 * mm, "D detayı: halka (L1–L7), ölçeksiz", 7, MUTED, anchor="r")


def fig_layout(c, w, h):
    s = mm / 60.0                        # 1:60
    ox, oy = 16 * mm + (L / 2) * s, 52 * mm
    T = lambda x, y: (ox + x * s, oy + y * s)
    out = tarp_outline()
    A = [T(x - L / 2, y - SLOT_STRAIGHT) for x, y in out]
    B = [T(-(x - L / 2), -(y - SLOT_STRAIGHT)) for x, y in out]
    E = [T(L / 2 - OVERLAP + y, x - L / 2) for x, y in out]
    poly(c, E, stroke=MUTED, fill=colors.HexColor("#9ca3af"), alpha=0.18, width=0.7, dash=(3, 2))
    poly(c, A, stroke=TARP_A, fill=TARP_A, alpha=0.22, width=0.9)
    poly(c, B, stroke=TARP_B, fill=TARP_B, alpha=0.22, width=0.9)
    c.saveState()
    c.setStrokeColor(colors.HexColor("#3f6212"))
    c.setDash(4, 2)
    c.setLineWidth(0.8)
    c.circle(ox, oy, 2200 * s, stroke=1, fill=0)
    c.restoreState()
    c.setFillColor(colors.HexColor("#6b4f2a"))
    c.circle(ox, oy, 180 * s, stroke=0, fill=1)
    label(c, *T(-2350, 2350), "A", 11, TARP_A, "DVB")
    label(c, *T(-2350, -2600), "B", 11, TARP_B, "DVB")
    label(c, *T(2900, 1900), "ek parça", 8, MUTED, "DVB")
    label(c, *T(2900, 1600), "yalnız büyük taç;", 7, MUTED)
    label(c, *T(2900, 1350), "A ve B'ye 500 biner", 7, MUTED)
    leader(c, *T(-1100, 1905), *T(-700, 2400), "taç izdüşümü (örnek Ø4,4 m)", 7)
    leader(c, *T(-2200, 0), *T(-1600, -900), f"bindirme {OVERLAP:.0f}", 7)
    dim(c, T(-L / 2, -(W - SLOT_STRAIGHT)), T(-L / 2, W - SLOT_STRAIGHT), 7 * mm, f"{2 * W - OVERLAP:.0f}")
    dim(c, T(-L / 2, W - SLOT_STRAIGHT), T(L / 2, W - SLOT_STRAIGHT), 4 * mm, f"{L:.0f}")
    label(c, w, 0.5 * mm, "Ölçek 1:60 · mm · üstten. Oyukların ucu gövdeye dayanınca bindirme 500 olur", 7, MUTED, anchor="r")


def fig_bundle(c, w, h):
    cw = w / 3
    for i in range(3):
        x0 = i * cw + 4 * mm
        y0 = 12 * mm
        bw, bh = cw - 12 * mm, 24 * mm
        if i == 0:
            poly(c, [(x0, y0), (x0 + bw, y0), (x0 + bw, y0 + bh), (x0, y0 + bh)], stroke=INK, fill=colors.HexColor("#e8f0f8"))
            cx, cy = x0 + bw / 2, y0 + bh / 2
            for px, py in [(x0, y0), (x0 + bw, y0), (x0 + bw, y0 + bh), (x0, y0 + bh), (x0 + bw / 2, y0 + bh),
                           (x0 + bw * 0.42, y0), (x0 + bw * 0.58, y0)]:
                arrow(c, px, py, px + (cx - px) * 0.55, py + (cy - py) * 0.55, MUTED, 0.5, 1.4 * mm)
            label(c, x0, 4 * mm, "1. Kenarlar ve köşeler ortaya", 7.5)
        elif i == 1:
            cx = x0 + bw / 2
            c.setStrokeColor(INK)
            c.setLineWidth(0.8)
            p = c.beginPath()
            p.moveTo(x0 + 3 * mm, y0)
            p.curveTo(x0, y0 + 14 * mm, cx - 3 * mm, y0 + 20 * mm, cx, y0 + 26 * mm)
            p.curveTo(cx + 3 * mm, y0 + 20 * mm, x0 + bw, y0 + 14 * mm, x0 + bw - 3 * mm, y0)
            p.close()
            c.setFillColor(colors.HexColor("#e8f0f8"))
            c.drawPath(p, stroke=1, fill=1)
            c.setStrokeColor(colors.HexColor("#6b7280"))
            c.setLineWidth(1.3)
            c.roundRect(cx - 1.5 * mm, y0 + 25 * mm, 3 * mm, 5 * mm, 1.2 * mm, stroke=1, fill=0)
            leader(c, cx + 1.5 * mm, y0 + 28 * mm, cx + 8 * mm, y0 + 30 * mm, "karabina (L6)", 7)
            label(c, x0, 4 * mm, "2. Yedi halka karabinaya", 7.5)
        else:
            cx = x0 + bw / 2
            c.setStrokeColor(INK)
            c.setFillColor(colors.HexColor("#e8f0f8"))
            c.ellipse(cx - 10 * mm, y0, cx + 10 * mm, y0 + 18 * mm, stroke=1, fill=1)
            c.line(cx, y0 + 18 * mm, cx, y0 + 26 * mm)
            arrow(c, cx, y0 + 26 * mm, cx, y0 + 30 * mm, INK, 0.8)
            label(c, cx + 12 * mm, y0 + 9 * mm, "7–18 kg", 7.5, MUTED)
            label(c, x0, 4 * mm, "3. Bohça: iki kişi ya da askı", 7.5)


def header_footer(code, title):
    def fn(c, doc):
        c.saveState()
        c.setFont("DV", 7.5)
        c.setFillColor(MUTED)
        c.drawString(15 * mm, A4[1] - 10 * mm, f"{code} · {title}")
        c.drawRightString(A4[0] - 15 * mm, A4[1] - 10 * mm, "orchadOS · hasat")
        c.setStrokeColor(LINE)
        c.setLineWidth(0.4)
        c.line(15 * mm, A4[1] - 11.5 * mm, A4[0] - 15 * mm, A4[1] - 11.5 * mm)
        c.drawString(15 * mm, 9 * mm, f"{DATE} · Rev A · ölçüler varsayım, kaynak: docs/hasat-yardimcisi.md")
        c.drawRightString(A4[0] - 15 * mm, 9 * mm, f"Sayfa {doc.page}")
        c.restoreState()
    return fn


def build_tarp():
    path = OUT / "branda-donusum.pdf"
    doc = SimpleDocTemplate(str(path), pagesize=A4, leftMargin=15 * mm, rightMargin=15 * mm,
                            topMargin=16 * mm, bottomMargin=15 * mm,
                            title="Standart brandayı yakalı brandaya çevirme", author="orchadOS")
    FW = A4[0] - 30 * mm
    hf = header_footer("OK-HAS-001", "Yakalı branda dönüşümü")
    st = []

    # ---- page 1: overview
    st += [P("Standart brandayı yakalı brandaya çevirme", "title"),
           P("OK-HAS-001 · 5 × 3 m kuşgözlü PE branda → tek tip yakalı branda (hasat yardımcısı ve branda döngüsü için)", "sub")]
    st += [P("Ne değişiyor", "h1")]
    st += bullets([
        f"<b>U oyuk:</b> 5 m'lik bir kenarın ortasında {SLOT_W:.0f} mm genişlik, {SLOT_D:.0f} mm derinlik. "
        f"Ucu R{SLOT_R:.0f} yarım daire. Gövde oyuğun ucuna oturur.",
        f"<b>Kenar bandı:</b> Kesilen oyuk kenarı iki yüzden 40 mm bantla kapatılır, yırtılmaz.",
        f"<b>Yaka:</b> Oyuğa {COLLAR_L:.0f} × {COLLAR_W:.0f} mm yumuşak bir şerit eklenir. "
        f"Saçakları gövdeye yaslanır, gövde dibindeki boşluğu kapatır.",
        f"<b>Kenar hortumu:</b> Dış üç kenara Ø{HOSE_OD} PE boru bağlanır. "
        f"Kenar ağırlaşır, rüzgârda kalkmaz, yuvarlanan fıstık takılır.",
        "<b>Yedi halka ve bir karabina:</b> Halkalar karabinaya toplanınca branda bohça olur.",
        "<b>Numara ve ÜST işareti:</b> Branda döngüsünde ve ağaç başına tartımda kullanılır.",
    ])
    st += [P("Neden U oyuk, neden 50 cm", "h1"),
           P(f"İki branda gövdenin iki yanından sürülür. Oyuğun ucu gövdeye dayanınca iki brandanın oyuklu kenarları "
             f"gövde merkezinden {SLOT_STRAIGHT:.0f} mm öteye geçer, yani birleşimde kendiliğinden "
             f"<b>{OVERLAP:.0f} mm bindirme</b> oluşur. Açık kalan tek yer gövdenin çevresindeki R{SLOT_R:.0f} dairedir. "
             f"Ø400 bir gövdede bu 50 mm'lik bir halka, ince gövdede daha geniş. Bu halkayı yaka kapatır. "
             f"Oyuk derinliği bindirmeye eşit olduğu için aynı branda ek parça olarak kullanıldığında da oyuk bindirmenin altında kalır."),
           P(f"<b>Örtülen alan:</b> iki branda {tr(L / 1000)} × {tr((2 * W - OVERLAP) / 1000)} m. "
             f"Taç çapı 4–5 m'ye kadar olan ağaçlar iki brandayla, daha büyükler bir ek parçayla örtülür. "
             f"<b>Gövde sınırı:</b> {SLOT_W:.0f} mm oyuk Ø450'ye kadar gövde alır. Daha kalın ya da çok gövdeli ağaç varsa "
             f"oyuk 600 mm kesilir (derinlik değişmez).", "body")]
    st += [P("Malzeme listesi", "h1")]
    n_new_grom = 14
    st.append(table([
        ["Malzeme", "Özellik", "Branda başına", "16 branda"],
        ["Branda", "PE, 5 × 3 m, kenarı halatlı, kuşgözlü (mevcut ya da yeni)", "1", "16"],
        ["Kenar bandı", "Branda tamir bandı 50 mm ya da 80 mm PE şerit (atölye)", "≈1,6 m × 2 yüz", "≈55 m"],
        ["Yaka kumaşı", f"Yumuşak polyester ya da ince branda, {COLLAR_L:.0f} × {COLLAR_W:.0f} mm", "1 parça", "16 parça (≈8,2 m²)"],
        ["PE boru", f"Ø{HOSE_OD} mm kör PE sulama borusu", f"{tr(HOSE_LEN / 1000)} m (3 parça)", "2 top × 100 m"],
        ["Boru tapası", f"Ø{HOSE_OD} uç tapası", "6", "100"],
        ["Kablo bağı", "UV dayanımlı, siyah, 4,8 × 300 mm", "≈25", "500"],
        ["Kuşgözü", "Ø12 pirinç ya da paslanmaz, takma aparatıyla", f"≈{n_new_grom} yeni", "250 (1 kutu + aparat)"],
        ["Yama", "100 × 100 mm branda parçası (oyuktan çıkan parçadan)", "3", "48"],
        ["Halat", "PP Ø8 mm", "7 × 450 + 600 mm", "70 m"],
        ["Karabina", "Çelik, çalışma yükü ≥ 100 kg", "1", "16"],
        ["Boya", "Sprey boya + 300 mm rakam şablonu", "—", "2 kutu"],
    ], [26 * mm, 76 * mm, 36 * mm, FW - 138 * mm]))
    st += [Spacer(1, 2 * mm),
           P("<b>Aletler:</b> metre, tebeşir ya da kalın kalem, ip pergel (çivi + 250 mm ip), makas ya da maket bıçağı, "
             "kuşgözü zımbası ve takma aparatı, çekiç, tahta altlık, çakmak (halat uçları), kablo bağı pensesi, "
             "boru makası. <b>Süre:</b> kendin yap yaklaşık 45–60 dakika / branda (ilk branda daha uzun; tahmin).", "body"),
           P("<b>Atölye mi, kendin yap mı?</b> 16 branda için oyuk bandı, yaka ve hortum kılıfını bir branda atölyesine "
             "diktirmek (ya da kaynatmak) daha dayanıklıdır; hortum o zaman kablo bağı yerine kenar kılıfının içine geçer. "
             "Aşağıdaki adımlar her iki yolu da verir. Önce bir brandayı kendin yap yoluyla dönüştürüp sahada denemek önerilir.", "note")]
    st.append(PageBreak())

    # ---- page 2: plan
    st += [P("Genel görünüş", "h1"),
           Fig(FW, 136 * mm, fig_tarp_plan),
           Spacer(1, 3 * mm),
           table([
               ["Halka", "Yer (sol alt köşeden, mm)", "Not"],
               ["L1, L4", "Oyuklu kenarın köşeleri (0, 0) ve (5000, 0)", "Mevcut köşe kuşgözü"],
               ["L2, L3", f"Oyuklu kenar, x = {L / 2 - LOOP_X:.0f} ve {L / 2 + LOOP_X:.0f}, kenardan 30", "Yeni kuşgözü + yama; oyuğun yırtılmasını da durdurur"],
               ["L5, L7", "Karşı köşeler (5000, 3000) ve (0, 3000)", "Mevcut köşe kuşgözü"],
               ["L6", "Karşı kenarın ortası (2500, 3000)", "Karabina burada. 100 mm içinde kuşgözü yoksa yeni + yama"],
           ], [18 * mm, 80 * mm, FW - 98 * mm])]
    st.append(PageBreak())

    # ---- page 3: details
    st += [P("Detaylar", "h1"),
           Fig(FW, 110 * mm, fig_slot_detail),
           Spacer(1, 2 * mm),
           Fig(FW, 44 * mm, fig_collar_pattern),
           Spacer(1, 2 * mm),
           Table([[Fig(FW / 2 - 2 * mm, 48 * mm, fig_edge_section), Fig(FW / 2 - 2 * mm, 48 * mm, fig_loop)]],
                 colWidths=[FW / 2, FW / 2], style=[("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0)])]
    st.append(PageBreak())

    # ---- page 4: steps
    st += [P("Dönüşüm adımları", "h1"),
           P("Brandayı düz, temiz bir zemine (beton avlu) <b>üst yüzü yukarı</b> serin. Üst yüz, eskimemiş ve kuşgözü "
             "pullarının düzgün göründüğü yüzdür; ilk adımda ÜST yazılır. Ölçüler mm.")]
    st += steps([
        f"<b>Kenarı seç ve işaretle.</b> Kenar halatı en sağlam olan 5 m'lik kenarı seçin (oyuklu kenar). Ortasını işaretleyin "
        f"(2500). Ortadan iki yana {SLOT_R:.0f} işaretleyin ({L / 2 - SLOT_R:.0f} ve {L / 2 + SLOT_R:.0f}). Bu iki noktadan kenara dik "
        f"{SLOT_STRAIGHT:.0f} çizin. Pergel: çiviyi (2500, {SLOT_STRAIGHT:.0f}) noktasına çakın (altına tahta), {SLOT_R:.0f} iple yayı çizin. "
        f"L2 ve L3 yerlerini ({L / 2 - LOOP_X:.0f} ve {L / 2 + LOOP_X:.0f}) işaretleyin. Köşeye kalemle ÜST yazın.",
        f"<b>Yırtılma durdurucuyu önce tak.</b> L2 ve L3 noktalarına iki yüzden 100 × 100 yama yapıştırın (tamir bandı ya da "
        f"yapıştırıcı), kenardan 30 içeride Ø12 kuşgözü takın. Oyuk kesilince kenar halatı kopacağı için kenar yükünü bu kuşgözleri taşır.",
        "<b>Kes.</b> Çizgi üzerinden oyuğu kesin. Kenar halatını oyuğun iki yanında kesin, uçlarını çakmakla eritin ve "
        "kenar kıvrımı içinden kaymasın diye kıvrımı halatla birlikte bir kablo bağıyla en yakın kuşgözüne (L2, L3) bağlayın. "
        "Çıkan parçayı atmayın, yamalar ondan kesilir.",
        "<b>Oyuk kenarını kapat.</b> <i>Kendin yap:</i> tamir bandını oyuk kenarına yarısı üstte, yarısı altta kalacak şekilde "
        "katlayarak yapıştırın; yayda bandı 50–80 mm'lik parçalar hâlinde bindirerek ilerleyin. <i>Atölye:</i> 80 mm PE şerit "
        "biye olarak dikilir ya da kaynatılır. Kontrol: oyuk kenarında açıkta lif kalmamalı.",
        f"<b>Yakayı kes.</b> {COLLAR_L:.0f} × {COLLAR_W:.0f} kumaş kesin. Uzun kenarlardan birini serbest kenar seçin ve oradan "
        f"her {FRINGE_P:.0f}'de bir {FRINGE_D:.0f} derinlikte kesik atın (saçak). Karşı kenarda {COLLAR_W - FRINGE_D:.0f} kesilmeden kalır; "
        f"bunun en dıştaki 40'ı dikiş ya da bant şerididir.",
        "<b>Yakayı tak.</b> Yakanın ortasını yayın tepesine getirin. Bant şeridini oyuk kenarına, üst yüzden, oyuğun bir yanından "
        "diğer yanına ve kenar boyunca iki yana 200'er uzatarak yerleştirin; saçaklar oyuğun içine ve kenarın dışına sarksın. "
        "<i>Kendin yap:</i> şeridi tamir bandıyla üstten kapatın, uçlara ve yayın tepesine birer kablo bağı (kuşgözü ya da "
        "bant üzerinden zımba deliği). <i>Atölye:</i> çift sıra dikiş. Yaka gerdirilmez, yayda bolluk kalması normaldir.",
        f"<b>Kuşgözlerini tamamla.</b> Dış üç kenarda (iki 3 m kenar ve oyuksuz 5 m kenar) kenardan 25 içeride, {GROM_P:.0f} "
        f"aralıkla kuşgözü olmalı. Mevcut kuşgözü ±100 içindeyse onu sayın, yoksa yenisini takın. L6 (2500, 3000) yoksa yama + kuşgözü.",
        f"<b>Hortumu bağla.</b> Borudan iki adet {W - 2 * HOSE_END:.0f} ve bir adet {L - 2 * HOSE_END:.0f} kesin, uçlarına tapa takın. "
        f"Üst yüzde kenardan {HOSE_IN:.0f} içeride yatırın; köşelerde {HOSE_END:.0f} boşluk kalsın (bohça kolay katlansın). "
        f"Her kuşgözünden geçirdiğiniz kablo bağıyla boruyu sıkın, kuyrukları kesin. <i>Atölye:</i> kenara 60 mm kılıf dikilir, boru içine sürülür.",
        "<b>Halkaları bağla.</b> Yedi kuşgözüne (L1–L7) 450'lik halatı geçirip izbarço ile ≈150'lik halka yapın, uçları eritin. "
        "Karabinayı 600'lük halatla L6'ya bağlayın (kaybolmasın).",
        "<b>Numara ve ÜST.</b> Üst yüze ortadan 1100 yukarıya 300 boyunda numara, altına ÜST; L4 köşesine iki yüzden 100 boyunda "
        "numara. Numaralar 01'den başlar, her branda tek numara.",
    ])
    st += [P("Kontrol listesi (her branda)", "h2")]
    st.append(table([
        ["Kontrol", "Ölçüt", "✓"],
        ["Oyuk", f"Genişlik {SLOT_W:.0f} ± 20, derinlik {SLOT_D:.0f} ± 20, kenarı tam bantlı", ""],
        ["L2, L3", "Yamalı kuşgözü, elle 20 kg çekişte oynamıyor", ""],
        ["Yaka", "Ortası yay tepesinde, saçaklar serbest, uçlar 200 taşıyor", ""],
        ["Hortum", "3 parça, tapalı, her kuşgözünde bağlı, köşelerde 100 boşluk", ""],
        ["Halkalar", "7 halka, karabina L6'da, tüm halkalar karabinaya giriyor", ""],
        ["Numara", "Üst yüzde ve L4 köşesinde okunuyor", ""],
    ], [26 * mm, FW - 38 * mm, 12 * mm]))
    st.append(PageBreak())

    # ---- page 5: use
    st += [P("Kullanım: serme, ek parça, bohça", "h1"),
           Fig(FW, 106 * mm, fig_layout),
           Spacer(1, 2 * mm)]
    st += steps([
        "<b>A brandası:</b> oyuklu kenar gövdeye bakacak, ÜST yukarıda; oyuk gövdeye geçene ve ucu gövdeye dayanana kadar sürün.",
        "<b>B brandası:</b> karşı taraftan aynı şekilde. Oyuklu kenarlar birbirinin üstünden geçer; bindirme kendiliğinden ≈500 olur. "
        "Eğim varsa yukarıdaki branda üstte kalır, yuvarlanan fıstık alttakinin üstüne akar.",
        "<b>Yaka:</b> iki brandanın saçaklarını gövdeye doğru itin. Saçaklar gövde dibindeki halkayı kapatır.",
        "<b>Ek parça (büyük taç):</b> üçüncü branda, oyuklu kenarı A ve B'nin taşan kenarının 500 üstüne binecek şekilde yanlara serilir. "
        "Önce eğimin aşağısına ya da vuruş yapılan tarafa.",
        "<b>Bohça:</b> vuruştan sonra her branda ayrı toplanır: L6'daki karabinaya önce L5 ve L7, sonra L1 ve L4, en son L2 ve L3 takılır. "
        "Kenarlar kalkarken fıstık ortaya kayar. İki kişi halkalardan tutarak yardımcıya koyar.",
    ])
    st += [Spacer(1, 4 * mm), Fig(FW, 42 * mm, fig_bundle),
           P("Römork başında bohça karabinasından askıya asılır; L1–L4 karabinadan çıkarılınca branda eleğin üstüne açılır.", "small")]
    doc.build(st, onFirstPage=hf, onLaterPages=hf)
    return path


# ================================================================== OK-HAS-002: suction trial
HOSE_ID = 40          # suction hose inner diameter (mm)
HOSE_M = 4.0          # suction hose length (m)
NOZZLE_L = 300        # nozzle pipe length (mm)
HANDLE_L = 1200       # handle length (mm)


def fig_system(c, w, h):
    y = h - 22 * mm
    bw, bh = 30 * mm, 14 * mm
    xs = [0, 36 * mm, 72 * mm, 112 * mm, w - bw]
    box(c, xs[0], y, bw, bh, "Ağız", sub="Ø40 PVC, 300")
    box(c, xs[1], y, bw, bh, "Emiş hortumu", sub=f"spiral, iç Ø{HOSE_ID}, {HOSE_M:.0f} m")
    box(c, xs[2], y, bw + 4 * mm, bh, "Siklon + kova", sub="30 L, fıstık burada", fill=colors.HexColor("#fdf2e9"), bold=True)
    box(c, xs[3], y, bw, bh, "Süpürge hortumu", sub="kendi hortumu")
    box(c, xs[4], y, bw, bh, "Süpürge", sub="ıslak-kuru ≥1400 W")
    for a, b in zip(xs, xs[1:]):
        x_from = a + (bw + 4 * mm if a == xs[2] else bw)
        arrow(c, x_from + 0.6 * mm, y + bh / 2, b - 0.6 * mm, y + bh / 2, HOSE, 1.2)
    label(c, 0, y + bh + 2.5 * mm, "Hava ve fıstık akışı →", 7.5, HOSE, "DVB")
    # power chain
    y2 = 8 * mm
    px = [w - bw - 120 * mm, w - bw - 80 * mm, w - bw - 40 * mm]
    box(c, px[0], y2, bw + 4 * mm, bh, "Jeneratör", sub="≥2 kVA, 3 m uzakta")
    box(c, px[1], y2, bw + 4 * mm, bh, "Kaçak akım rölesi", sub="30 mA")
    box(c, px[2], y2, bw + 4 * mm, bh, "Uzatma makarası", sub="25 m, H07RN-F 3G2,5")
    red = colors.HexColor("#b91c1c")
    arrow(c, px[0] + bw + 4.6 * mm, y2 + bh / 2, px[1] - 0.6 * mm, y2 + bh / 2, red, 1, dash=(3, 2))
    arrow(c, px[1] + bw + 4.6 * mm, y2 + bh / 2, px[2] - 0.6 * mm, y2 + bh / 2, red, 1, dash=(3, 2))
    c.saveState()
    c.setStrokeColor(red)
    c.setDash(3, 2)
    c.setLineWidth(1)
    c.line(px[2] + bw + 4.6 * mm, y2 + bh / 2, xs[4] + bw / 2, y2 + bh / 2)
    c.restoreState()
    arrow(c, xs[4] + bw / 2, y2 + bh / 2, xs[4] + bw / 2, y - 0.6 * mm, red, 1, dash=(3, 2))
    label(c, px[0], y2 + bh + 2.5 * mm, "Elektrik →", 7.5, red, "DVB")
    leader(c, xs[2] + bw / 2, y, xs[2] + 4 * mm, y - 12 * mm, "toz ve ince toprak süpürgenin filtresinde kalır", 7)


def fig_cyclone(c, w, h):
    ox, oy = 16 * mm, 5 * mm
    s = mm / 10.0       # 1:10
    T = lambda x, y: (ox + x * s, oy + y * s)
    poly(c, [T(0, 0), T(270, 0), T(285, 380), T(-15, 380)], stroke=INK, fill=colors.HexColor("#eef2f7"), width=0.9)
    poly(c, [T(-25, 380), T(295, 380), T(295, 400), T(-25, 400)], stroke=INK, fill=colors.HexColor("#d1d5db"), width=0.8)
    cx = 135
    poly(c, [T(cx - 75, 400), T(cx + 75, 400), T(cx + 75, 540), T(cx - 75, 540)], stroke=INK, fill=colors.white, width=0.9)
    poly(c, [T(cx - 75, 400), T(cx + 75, 400), T(cx + 22, 250), T(cx - 22, 250)], stroke=INK, fill=colors.white, width=0.9, dash=(2, 1.5))
    poly(c, [T(cx - 165, 495), T(cx - 75, 495), T(cx - 75, 535), T(cx - 165, 535)], stroke=INK, fill=colors.white, width=0.8)
    poly(c, [T(cx - 22, 540), T(cx + 22, 540), T(cx + 22, 620), T(cx - 22, 620)], stroke=INK, fill=colors.white, width=0.8)
    arrow(c, *T(cx - 230, 515), *T(cx - 170, 515), HOSE, 1.2)
    arrow(c, *T(cx, 625), *T(cx, 680), HOSE, 1.2)
    c.saveState()
    c.setStrokeColor(HOSE)
    c.setLineWidth(0.6)
    c.setDash(1.5, 1.5)
    for k in range(4):
        yy, rr = 520 - k * 55, 60 - k * 12
        c.ellipse(*T(cx - rr, yy - 10), *T(cx + rr, yy + 10), stroke=1, fill=0)
    c.restoreState()
    import random
    rnd = random.Random(3)
    c.setFillColor(colors.HexColor("#a16207"))
    for _ in range(45):
        x, y = rnd.uniform(15, 255), rnd.uniform(10, 120)
        c.ellipse(*T(x - 9, y - 6), *T(x + 9, y + 6), stroke=0, fill=1)
    arrow(c, *T(cx, 245), *T(cx, 150), colors.HexColor("#a16207"), 0.8)
    dim(c, T(-15, 0), T(-15, 380), 4 * mm, "≈380")
    lx = T(320, 0)[0]
    for (px, py), ly, text in (((cx + 22, 600), 640, "üst çıkış → süpürge"),
                              ((cx - 120, 535), 570, "yan giriş ← emiş hortumu"),
                              ((cx + 75, 470), 480, "siklon: vidalı, silikonlu"),
                              ((285, 300), 300, "kalın cidarlı 30 L kova"),
                              ((250, 80), 90, "fıstık + iri toprak")):
        leader(c, *T(px, py), lx, T(0, ly)[1], text, 6.6)
    label(c, w, 0.5 * mm, "Ölçek 1:10 · kesit · mm", 7, MUTED, anchor="r")


def fig_nozzle(c, w, h):
    s = mm / 10.0       # 1:10
    ox, oy = 16 * mm, 20 * mm
    T = lambda x, y: (ox + x * s, oy + y * s)
    L_ = NOZZLE_L
    poly(c, [T(0, 0), T(L_, 0), T(L_, 40), T(40, 40)], stroke=INK, fill=colors.HexColor("#e5e7eb"), width=0.9)
    poly(c, [T(L_ - 80, -4), T(L_ + 420, -4), T(L_ + 420, 44), T(L_ - 80, 44)], stroke=HOSE, fill=None, width=0.9)
    c.setStrokeColor(HOSE); c.setLineWidth(0.4)
    for k in range(int(500 // 25)):
        x = L_ - 80 + k * 25
        c.line(*T(x, -4), *T(x, 44))
    poly(c, [T(L_ - 60, -8), T(L_ - 35, -8), T(L_ - 35, 48), T(L_ - 60, 48)], stroke=INK, fill=colors.HexColor("#9ca3af"), width=0.6)
    hy = 70
    poly(c, [T(-60, hy), T(HANDLE_L - 60, hy), T(HANDLE_L - 60, hy + 25), T(-60, hy + 25)],
         stroke=colors.HexColor("#6b4f2a"), fill=colors.HexColor("#d6c3a5"), width=0.7)
    c.setStrokeColor(INK); c.setLineWidth(1.0)
    for zx in (60, 240):
        c.line(*T(zx, 0), *T(zx, hy + 25))
    dim(c, T(0, 0), T(L_, 0), -6 * mm, f"{L_} (Ø40 PVC)")
    dim(c, T(-60, hy + 25), T(HANDLE_L - 60, hy + 25), 3 * mm, f"sap {HANDLE_L}")
    leader(c, *T(60, 82), *T(150, 230), "kablo bağı (60 ve 240)", 6.8)
    leader(c, *T(L_ + 250, 44), *T(L_ + 350, 230), f"spiral hortum iç Ø{HOSE_ID}, {HOSE_M:.0f} m", 6.8)
    leader(c, *T(L_ - 48, -8), *T(L_ + 60, -70), "kelepçe", 6.8)
    leader(c, *T(15, 10), *T(-20, -150), "45° pahlı uç: zemine yapışmaz, hava yandan girer", 6.8)
    label(c, w, 0.5 * mm, "Ölçek 1:10 · mm · ağız ve sap", 7, MUTED, anchor="r")


def fig_tray(c, w, h):
    s = mm / 20.0
    ox, oy = 6 * mm, 8 * mm
    T = lambda x, y: (ox + x * s, oy + y * s)
    poly(c, [T(0, 0), T(1000, 0), T(1000, 1000), T(0, 1000)], stroke=colors.HexColor("#6b4f2a"), fill=colors.HexColor("#ead9c2"), width=1.4)
    import random
    rnd = random.Random(7)
    c.setFillColor(colors.HexColor("#a16207"))
    for _ in range(100):
        x, y = rnd.uniform(40, 960), rnd.uniform(40, 960)
        c.ellipse(*T(x - 11, y - 7), *T(x + 11, y + 7), stroke=0, fill=1)
    dim(c, T(0, 1000), T(1000, 1000), 4 * mm, "1000")
    dim(c, T(1000, 0), T(1000, 1000), -4 * mm, "1000")
    label(c, T(1060, 500)[0] + 6 * mm, T(0, 560)[1], "100 fıstık, 10 cm gevşek toprak", 7.5)
    label(c, T(1060, 500)[0] + 6 * mm, T(0, 440)[1], "1/3'ü parmakla bastırılır", 7.5, MUTED)


def fig_halves(c, w, h):
    s = mm / 100.0
    ox, oy = 40 * mm, h / 2
    T = lambda x, y: (ox + x * s, oy + y * s)
    c.saveState()
    c.setFillColor(colors.HexColor("#ecfccb"))
    c.setStrokeColor(colors.HexColor("#3f6212"))
    c.setDash(4, 2)
    c.circle(ox, oy, 2400 * s, stroke=1, fill=1)
    c.restoreState()
    c.setFillColor(colors.HexColor("#6b4f2a"))
    c.circle(ox, oy, 200 * s, stroke=0, fill=1)
    c.setStrokeColor(ACCENT)
    c.setLineWidth(1.2)
    c.line(*T(-2900, 0), *T(2900, 0))
    for x in (-2900, 2900):
        c.setFillColor(ACCENT)
        c.rect(*T(x - 60, -60), 120 * s, 120 * s, stroke=0, fill=1)
    label(c, *T(-1200, 900), "Yarı 1", 8, INK, "DVB")
    label(c, *T(-1200, -1200), "Yarı 2", 8, INK, "DVB")
    leader(c, *T(2900, 0), *T(3500, 900), "ip ve iki kazık, gövdeden geçer", 7)
    leader(c, *T(1700, -1700), *T(3500, -1300), "taç izdüşümü + 0,5 m", 7)
    label(c, *T(3500, 300), "Yöntem yarılara yazı-turayla", 7, MUTED)


def build_suction():
    path = OUT / "emis-deneyi.pdf"
    doc = SimpleDocTemplate(str(path), pagesize=A4, leftMargin=15 * mm, rightMargin=15 * mm,
                            topMargin=16 * mm, bottomMargin=15 * mm,
                            title="Emişli toplama deneyi", author="orchadOS")
    FW = A4[0] - 30 * mm
    hf = header_footer("OK-HAS-002", "Emişli toplama deneyi")
    st = []

    # ---- page 1
    st += [P("Emişli toplama deneyi", "title"),
           P("OK-HAS-002 · Ağaç altına önceden düşmüş kuru fıstığı ıslak-kuru süpürge, siklon kova ve jeneratörle toplamak: "
             "hazırlık, montaj, tezgah testi, saha testi ve veri formu", "sub"),
           P("Amaç", "h1"),
           P("Fındık tipi aspiratörlü bir toplayıcı almadan önce emişin bu bahçede işe yarayıp yaramadığını ucuz bir düzenekle "
             "öğrenmek. Zemin düzlenemiyor ve yumuşak, bu yüzden asıl soru fıstığın ne kadar hızlı ve ne kadar toprakla geldiği."),
           P("Cevaplanacak sorular", "h2")]
    st += bullets([
        "Emiş, elle toplamaya göre ağaç başına ne kadar hızlı? (g/dk)",
        "Yerdeki fıstığın yüzde kaçını alıyor? Geride ne kalıyor?",
        "Fıstık kırılıyor mu?",
        "Fıstıkla birlikte ne kadar toprak ve çöp geliyor? Eleme yetiyor mu?",
        "Hortum ne sıklıkla tıkanıyor?",
    ])
    st += [P("Düzenek", "h1"), Fig(FW, 62 * mm, fig_system)]
    st += [P("Karar ölçütleri (öneri)", "h2"),
           table([
               ["Ölçü", "Devam (aspiratörlü makine denemesine)", "Bırak ya da düzeneği değiştir"],
               ["Hız oranı R = emiş g/dk ÷ elle g/dk", "R ≥ 2", "R < 1,5"],
               ["Geri kazanım", "≥ %90 ve elleden düşük değil", "< %80"],
               ["Kırık", "Elleden en çok 2 puan fazla", "5 puandan fazla"],
               ["Toprak oranı (toprak kg ÷ fıstık kg)", "≤ 1: elek yeter", "> 2: ayırma sorunu"],
               ["Tıkanma", "≤ 1 / ağaç", "> 3 / ağaç"],
           ], [62 * mm, 62 * mm, FW - 124 * mm]),
           P("Eşikler sezgiseldir, ilk denemeden sonra gözden geçirilir. Arada kalan sonuçta düzenek değiştirilip (§ Sorun giderme) tekrar denenir.", "small")]
    st.append(PageBreak())

    # ---- page 2: materials and airflow
    st += [P("Malzeme", "h1")]
    st.append(table([
        ["Parça", "Özellik", "Adet"],
        ["Islak-kuru süpürge", "Endüstriyel, ≥ 1400 W, ≥ 20 L, kartuş filtreli; katalogda debi ≥ 50 L/s (≥ 3000 L/dk), vakum ≥ 200 mbar", "1"],
        ["Siklon toz ayırıcı", "Kova kapağına takılan tip, giriş ve çıkış 50 mm", "1"],
        ["Kova", "30 L, kalın cidarlı HDPE, kapaklı. İkincisi boşaltırken değiştirmek için", "2"],
        ["Emiş hortumu", f"Spiral PVC, iç Ø{HOSE_ID} mm, {HOSE_M:.0f} m", "1"],
        ["PVC boru", f"Ø40 pis su borusu, {NOZZLE_L} mm (ağız) + 100 mm (yedek)", "1 m'lik boy"],
        ["Redüksiyon", "PVC 50/40 (siklon giriş ve çıkışı, port ölçüsüne göre)", "2"],
        ["Kelepçe", "Sonsuz vida, 40–60 mm", "4"],
        ["Bant", "Su yalıtım ya da tamir bandı (bağlantı sızdırmazlığı)", "1 rulo"],
        ["Silikon", "Siklonu kapağa sızdırmaz oturtmak için", "1 tüp"],
        ["Sap", f"Süpürge sapı ya da Ø25 boru, {HANDLE_L} mm", "1"],
        ["Jeneratör", "≥ 2,0 kVA (süpürge gücünün en az 1,5 katı), tercihen inverter, dolu depo", "1"],
        ["Kaçak akım rölesi", "Taşınabilir, 30 mA", "1"],
        ["Uzatma", "25 m dış mekân lastik kablo H07RN-F 3G2,5, makara", "1"],
        ["Elek", "8 mm göz tel elek, ≈ 50 × 70 cm (ya da hasat eleği)", "1"],
        ["Tartı", "Dijital, 0–40 kg, 10 g çözünürlük (ya da asma kantar)", "1"],
        ["Ölçüm", "Kronometre (telefon), 10 m ip + 2 kazık, şerit metre, torba 30 × 50 (≈ 40), kalın kalem, veri formu", "—"],
        ["Tezgah testi", "1 × 1 m tepsi ya da 4 tahtadan çerçeve, 10 cm gevşek bahçe toprağı; 200 kuru kabuklu fıstık", "—"],
        ["Koruyucu", "Kulaklık, FFP2 maske, iş eldiveni, koruyucu gözlük", "kişi başı 1"],
    ], [34 * mm, FW - 56 * mm, 22 * mm]))
    st += [P("Neden iç çapı 40 mm hortum?", "h2"),
           P("Fıstığı havada taşımak için hortumdaki hava hızı fıstığın düşüş hızından belirgin yüksek olmalı. "
             "Kuru kabuklu bir fıstık (≈ 1–1,5 g, ≈ 13 × 20 mm) için düşüş hızı kabaca 15–20 m/s hesaplanır; taşıma için "
             "≈ 25–30 m/s gerekir. Yük altında bir ıslak-kuru süpürge ≈ 30–40 L/s çeker. Bu debi iç Ø40 hortumda ≈ 24–32 m/s, "
             "Ø50 hortumda ≈ 15–20 m/s verir. Ø50 sınırda kalır. Ø40 hortum fıstıktan (en büyük ölçüsü ≈ 25 mm) yeterince geniştir. "
             "<b>Bu sayılar tahmindir, ölçülmedi;</b> tezgah testi asıl cevabı verir.", "note"),
           P("<b>Kural:</b> ağızın iç çapı (≈ 36) hortumunkinden (40) küçüktür. Ağızdan giren her şey hortumdan geçer, tıkanma "
             "ancak ağızda olur ve orada elle açılır.", "body")]
    st.append(PageBreak())

    # ---- page 3: assembly
    st += [P("Montaj", "h1"),
           Table([[Fig(FW * 0.55, 78 * mm, fig_cyclone), P(
               "<b>M1 · Siklonu kapağa tak.</b> Kitin şablonuyla kapağın ortasına delik açın (çoğunlukla 90–110 mm). "
               "Siklonu vidalayın, kapakla arasını silikonlayın. Silikon kurusun (kitte yazan süre).<br/><br/>"
               "<b>M2 · Redüksiyonlar.</b> Siklonun yan girişine ve üst çıkışına 50/40 redüksiyonları geçirin, bantlayın. "
               "Port ölçüsü farklıysa uygun bir PVC parça ya da bant ve kelepçe kullanın.<br/><br/>"
               "<b>M3 · Süpürgeyi bağla.</b> Süpürgenin kendi hortumunu siklonun <b>üst</b> çıkışına takın. "
               "Süpürgenin kartuş filtresi takılı kalır (siklonun kaçırdığı tozdan motoru korur).", "body")]],
                 colWidths=[FW * 0.56, FW * 0.44], style=[("VALIGN", (0, 0), (-1, -1), "TOP")]),
           Spacer(1, 3 * mm),
           Fig(FW, 50 * mm, fig_nozzle), Spacer(1, 3 * mm)]
    st += steps(numbered=False, items=[
        f"<b>M4 · Ağzı kes.</b> Ø40 borudan {NOZZLE_L} kesin. Bir ucu 45° pahlayın (testereyle, sonra zımparayla çapak alın). "
        "Pahlı uç zemine tam oturmaz, hava yandan girer ve ağız yapışmaz.",
        f"<b>M5 · Hortumu bağla.</b> Spiral hortumun bir ucunu ağızın düz ucuna 80 geçirin (sıcak suda yumuşatın), kelepçeleyin. "
        "Diğer ucu siklonun <b>yan</b> girişine, kelepçe ve bantla.",
        f"<b>M6 · Sapı bağla.</b> {HANDLE_L}'lük sapı ağıza paralel, ağızın pahlı ucu sapın ucundan 60 önde kalacak şekilde iki kablo "
        "bağıyla (60 ve 240'ta) bağlayın. Operatör ayakta, eğilmeden çalışır.",
        "<b>M7 · Sızdırmazlık ve çökme testi (gözlük takın).</b> Süpürgeyi açın, ağızı avuçla 10 saniye kapatın. Kova içe çökmemeli, "
        "bağlantılarda ıslık ya da hava kaçağı olmamalı (elle yoklayın). Kaçak varsa bantlayın. Kova esniyorsa daha kalın kova alın.",
        "<b>M8 · Elektrik.</b> Jeneratör düz zeminde, süpürgeden ve insanlardan ≥ 3 m uzakta, egzozu rüzgâr altında. "
        "Jeneratör → kaçak akım rölesi → makara (tamamen açılmış, ısınmasın) → süpürge. Rölenin test düğmesine basıp çalıştığını görün.",
        "<b>M9 · Taşıma.</b> Süpürge ve siklon kovası bir el arabasında. Hortum 4 m olduğu için araba sıra arasında kalır, "
        "operatör ağaç altını hortumla gezer.",
    ])
    st.append(PageBreak())

    # ---- page 4: bench test
    st += [P("Tezgah testi (T0) · avluda, hasattan önce", "h1"),
           P("Geçen yıldan kalan 200 kuru kabuklu fıstıkla yapılır. Sahaya çıkmadan düzeneğin fıstığı alıp almadığını, "
             "kırıp kırmadığını ve siklonun ayırıp ayırmadığını gösterir. Yarım gün yeter."),
           Fig(FW, 68 * mm, fig_tray)]
    st += steps(numbered=False, items=[
        "<b>T0-1 · Düz zemin.</b> Betona 20 fıstık serpin, tek tek alın. Hepsi kovaya düşmeli. Sonra süpürgenin haznesini açın: "
        "haznede fıstık olmamalı (siklon ayırıyor).",
        "<b>T0-2 · Toprak tepsisi.</b> 1 × 1 m çerçeveye 10 cm gevşek, kuru bahçe toprağı doldurun. 100 fıstığı serpin, üçte birini "
        "parmakla toprağa hafifçe bastırın. 60 saniye emin. Sayın: kovadaki fıstık, tepside kalan fıstık, kırık ya da çatlak fıstık. "
        "Kovadaki toprağı fıstıktan eleyip tartın. Üç kez tekrarlayın, her seferinde toprağı karıştırıp düzeltin.",
        "<b>T0-3 · Kesek.</b> Toprağa ceviz büyüklüğünde kesekler ve küçük taşlar karıştırıp T0-2'yi bir kez daha yapın. "
        "Tıkanmaları sayın, nerede olduğunu (ağız, hortum, siklon girişi) not edin.",
    ])
    st += [P("Sahaya çıkma ölçütü", "h2"),
           table([
               ["Ölçü", "Hedef"],
               ["T0-2'de 60 saniyede kovaya giren", "≥ 90 / 100 (üç denemenin ortalaması)"],
               ["Kırık ya da çatlak", "≤ 2 / 100"],
               ["Süpürge haznesinde fıstık", "0"],
               ["T0-3'te tıkanma", "En çok 1 ve yalnız ağızda"],
           ], [80 * mm, FW - 80 * mm]),
           P("Sorun giderme", "h2"),
           table([
               ["Belirti", "Olası neden", "Ne yapılır"],
               ["Fıstık ağıza gelip düşüyor", "Hava hızı düşük", "Hortumu 2 m'ye kısalt; bağlantı kaçağını bul; daha güçlü (çift motorlu) süpürge"],
               ["Çok toprak geliyor", "Ağız toprağa gömülüyor", "Ağızı zeminden 1–2 cm yukarıda tut; pahı 30°'ye indir"],
               ["Kırık fazla", "Siklon girişine sert çarpma", "Girişin karşısına kova içine 5 mm kauçuk şerit yapıştır"],
               ["Haznede fıstık var", "Kova dolu ya da siklon kaçırıyor", "Kovayı yarı dolunca boşalt; siklon kapağı sızdırıyor mu bak"],
               ["Ağızda tıkanma", "Kesek, dal", "Ağızı kaldır, havayla açılır; gerekirse ağıza Ø6 çapraz cıvata (fıstığın geçtiğini 20 fıstıkla dene)"],
           ], [40 * mm, 44 * mm, FW - 84 * mm])]
    st.append(PageBreak())

    # ---- page 5: field test
    st += [P("Saha testi (S1) · hasattan önce, düşmüş fıstık varken", "h1"),
           P("Aynı gün, benzer büyüklükte ve altında düşmüş fıstık görünen <b>10 ağaç</b>. Her ağacın altı iki yarıya bölünür: "
             "bir yarı elle, öbür yarı emişle toplanır. Böylece eğim ve fıstık yoğunluğu iki yöntem arasında dengelenir. "
             "Üç kişi: A elle toplar, B emişi kullanır, C kontrol toplaması ve ölçüm yapar. 6.–10. ağaçlarda A ile B yer değiştirir. "
             "Ağaç başına ≈ 30–40 dakika, 10 ağaç bir günde biter."),
           Fig(FW, 58 * mm, fig_halves)]
    st += steps([
        "<b>Hazırlık.</b> Jeneratör deposu ağzına kadar dolu (sonda yeniden doldurulup yakıt ölçülür). Formun üst bilgileri doldurulur: "
        "tarih, parsel, hava, toprak nemi (kuru, nemli, ıslak), süpürge modeli, hortum, jeneratör.",
        "<b>Böl.</b> İpi gövdeden geçirip taç izdüşümünün 0,5 m dışına kadar iki kazıkla gerin. Yazı-turayla emiş yarısını seçin.",
        "<b>Elle yarı (A).</b> C kronometreyi başlatır. A yarıdaki fıstığı her zamanki gibi toplar, torbalar. Bitince süre yazılır, torba tartılır.",
        "<b>Emiş yarısı (B).</b> C kronometreyi başlatır; süre kova boşaltma ve tıkanma açma dahil. Bitince kova eleğe boşaltılır: "
        "elekte kalan fıstık ayrı, elekten geçen toprak ve çöp ayrı tartılır. Tıkanma sayısı yazılır.",
        "<b>Kontrol toplaması (C).</b> Her iki yarıda geride kalan fıstığı C elle toplar, sayar ve tartar. Geri kazanım bundan hesaplanır.",
        "<b>Kırık sayımı.</b> Her yöntemin torbasından 100 fıstık sayılır; kırık, çatlak ve ezik olanlar ayrılır. 100'den az fıstık varsa hepsi sayılır, sayı yazılır.",
        "<b>Torbalar.</b> Her torbaya ağaç no, yarı ve yöntem yazılır. Yerden toplanan fıstık hasatla karıştırılmaz.",
    ])
    st += [P("Güvenlik", "h2")]
    st += bullets([
        "Jeneratör açık havada, kuru zeminde, ≥ 3 m uzakta; yakıt motor soğukken konur.",
        "Kaçak akım rölesi her zaman devrede; kablo su birikintisinden geçmez, fiş ıslak elle takılmaz.",
        "Süpürge ve jeneratör gürültülü: kulaklık. Toprak tozu ve küf: FFP2 maske. Kova çökme testinde gözlük.",
    ])
    st.append(PageBreak())

    # ---- page 6: data sheet
    st += [P("Veri formu (S1)", "h1"),
           table([
               ["Tarih", "", "Parsel", "", "Hava", ""],
               ["Toprak nemi", "", "Süpürge", "", "Hortum", f"iç Ø{HOSE_ID}, {HOSE_M:.0f} m"],
               ["Jeneratör", "", "Yakıt (L)", "başı:          sonu:", "Kişiler", "A:     B:     C:"],
           ], [22 * mm, 36 * mm, 20 * mm, 36 * mm, 18 * mm, FW - 132 * mm], header=False, zebra=False),
           Spacer(1, 3 * mm)]
    cols = ["Ağaç", "Yarı", "E / M", "Kişi", "Süre dk", "Fıstık g", "Toprak, çöp g",
            "Kalan adet", "Kalan g", "Kırık /100", "Tıka- nma", "Not"]
    widths = [11, 10, 13, 10, 12, 14, 16, 13, 13, 13, 13]
    widths = [x * mm for x in widths] + [FW - sum(widths) * mm]
    hst = ParagraphStyle("hst", fontName="DVB", fontSize=6.8, leading=8.2, textColor=INK)
    hdr = [Paragraph(t, hst) for t in cols]
    rows = [hdr]
    for t in range(1, 11):
        for half in (1, 2):
            rows.append([P(str(t) if half == 1 else "", "cell"), P(str(half), "cell")] + [""] * 10)
    ds = Table(rows, colWidths=widths, rowHeights=[9 * mm] + [7.6 * mm] * 20, repeatRows=1)
    ds.setStyle(TableStyle([
        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#9aa4ae")),
        ("BACKGROUND", (0, 0), (-1, 0), SOFT),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("LINEBELOW", (0, 2), (-1, 2), 0.9, INK), ("LINEBELOW", (0, 4), (-1, 4), 0.9, INK),
        ("LINEBELOW", (0, 6), (-1, 6), 0.9, INK), ("LINEBELOW", (0, 8), (-1, 8), 0.9, INK),
        ("LINEBELOW", (0, 10), (-1, 10), 0.9, INK), ("LINEBELOW", (0, 12), (-1, 12), 0.9, INK),
        ("LINEBELOW", (0, 14), (-1, 14), 0.9, INK), ("LINEBELOW", (0, 16), (-1, 16), 0.9, INK),
        ("LINEBELOW", (0, 18), (-1, 18), 0.9, INK),
    ]))
    st += [ds, Spacer(1, 2 * mm),
           P("E = elle, M = emiş (makine). Kalan: kontrol toplamasında o yarıdan C'nin topladığı. "
             "Kırık/100: torbadan sayılan 100 fıstıkta kırık, çatlak ya da ezik sayısı. Saha verisi repoya girmez; form kâğıtta kalır, "
             "sonuçlar özet olarak docs/hasat-yardimcisi.md'ye yazılır.", "small")]
    st.append(PageBreak())

    # ---- page 7: evaluation
    st += [P("Değerlendirme", "h1"),
           P("Her ağaç ve yöntem için:"),
           table([
               ["Ölçü", "Hesap"],
               ["Hız (g/dk)", "Fıstık (g) ÷ Süre (dk)"],
               ["Hız oranı R", "Emiş hızı ÷ elle hızı (aynı ağaçta); 10 ağacın ortancası alınır"],
               ["Geri kazanım", "Fıstık ÷ (Fıstık + Kalan g)"],
               ["Kırık", "Kırık/100 (emiş) − Kırık/100 (elle), puan"],
               ["Toprak oranı", "Toprak, çöp (g) ÷ Fıstık (g), yalnız emiş"],
               ["Tıkanma", "Toplam tıkanma ÷ 10"],
               ["Yakıt", "Litre ÷ 10 ağaç"],
           ], [40 * mm, FW - 40 * mm]),
           P("Sonuca göre", "h2")]
    st += bullets([
        "<b>Ölçütlerin hepsi devam diyorsa:</b> bir bayiden fındık tipi aspiratörlü toplayıcı için sahada deneme istenir (S2), "
        "aynı form ve aynı yarı yöntemiyle. Seçilecek makinede eleme ve uzun hortum aranır.",
        "<b>Hız iyi, toprak çok:</b> ağız yüksekliği ve pah açısı değiştirilip tekrar; makinede eleme zorunlu sayılır.",
        "<b>Hız oranı düşük (R &lt; 1,5):</b> emiş bu zeminde işe yaramıyor sayılır; yerdeki fıstık için başka yol aranır.",
        "Sonuçlar ve karar docs/hasat-yardimcisi.md §8'e yazılır.",
    ])
    doc.build(st, onFirstPage=hf, onLaterPages=hf)
    return path


if __name__ == "__main__":
    for p in (build_tarp(), build_suction()):
        print(p)
