# /// script
# requires-python = ">=3.10"
# dependencies = ["ezdxf>=1.3"]
# ///
"""Cutting files (DXF R2010, mm) for the sheet parts of direk-imalat.html.

Run: uv run docs/kit-mekanik/uretim/make_dxf.py

Layers: KESIM = cut through; ISARET = shallow marking, never cut (holes that are
drilled, reamed or tapped later); BILGI = text, not for the machine.
Part coordinates match the drawing's top views (x forward, y left). Plates 1.9 and
1.10 use x = y of the rear view and y = height above the plate's lower edge.
"""
from pathlib import Path
import ezdxf
from ezdxf import units

REV = "C"
OUT = Path(__file__).resolve().parent.parent / "dxf"

SQ45 = [(x, y) for x in (-45, 45) for y in (-45, 45)]
SQ30 = [(x, y) for x in (-30, 30) for y in (-30, 30)]
SQ60 = [(x, y) for x in (-60, 60) for y in (-60, 60)]
PIN45 = [(45, 0), (0, -45)]
PIN30 = [(30, 0), (0, -30)]


def part(no, t, qty, box, cut=(), mark=(), note="", forward=False):
    return dict(no=no, t=t, qty=qty, box=box, cut=list(cut), mark=list(mark), note=note, forward=forward)


# cut: (x, y, diameter); mark: (x, y)
PARTS = [
    part("1.2", 8, 1, (-60, -60, 210, 60), mark=SQ45 + PIN45 + [(150, 0)],
         note="4x M8 + 2x D6,1: 2.2 ile birlikte delinir; (150;0) L2 merkezi, delinmez"),
    part("1.3", 8, 1, (-40, -40, 40, 40), cut=[(0, 0, 20.2)], mark=SQ30 + PIN30,
         note="4x D6,6 + 2x D6: 1.12 ve 1.14 ile birlikte delinir"),
    part("1.7", 4, 1, (-45, -20, 45, 20), cut=[(0, 0, 6.5), (-17.6, 0, 3.4), (17.6, 0, 3.4)]),
    part("1.8", 3, 1, (-17, 0, 17, 60)),
    part("1.9", 4, 1, (-75, 0, 75, 220), cut=[(y, z, 5.5) for z in (30, 190) for y in (-10, 10)]),
    part("1.10", 4, 1, (-50, 0, 50, 180), cut=[(y, z, 5.5) for z in (30, 150) for y in (-10, 10)]),
    part("1.12", 8, 2, (-40, -40, 40, 40), mark=SQ30 + PIN30,
         note="4x D6,6 + 2x D6 H7: 1.3 ve 1.14 ile birlikte delinir"),
    part("1.14", 8, 1, (-40, -40, 40, 40), mark=SQ30 + PIN30,
         note="4x D6,6 + 2x D6: 1.3 ve 1.12 ile birlikte delinir"),
    part("2.2", 8, 1, (-60, -60, 60, 60), mark=SQ45 + PIN45,
         note="4x D9 + 2x D6 H7: 1.2 ile birlikte delinir"),
    part("3.2", 8, 3, (-75, -75, 75, 75), cut=[(x, y, 8.5) for x, y in SQ60], forward=True,
         note="ILERI yazisi kazinir"),
    part("3.3", 8, 3, (-12.5, -12.5, 12.5, 12.5), mark=[(0, 0)], note="M8: kaynaktan sonra delinir"),
]

# single-stroke "İLERİ →", unit: letter height 1, advance 0.8
GLYPH = {
    "İ": [[(0.3, 0), (0.3, 1)], [(0.3, 1.2), (0.3, 1.32)]],
    "L": [[(0, 1), (0, 0), (0.5, 0)]],
    "E": [[(0.5, 1), (0, 1), (0, 0), (0.5, 0)], [(0, 0.5), (0.4, 0.5)]],
    "R": [[(0, 0), (0, 1), (0.5, 1), (0.5, 0.5), (0, 0.5)], [(0.25, 0.5), (0.5, 0)]],
    "→": [[(0, 0.5), (1.4, 0.5)], [(1.05, 0.75), (1.4, 0.5), (1.05, 0.25)]],
}


def new_doc():
    doc = ezdxf.new("R2010")
    doc.units = units.MM
    doc.header["$MEASUREMENT"] = 1
    doc.layers.add("KESIM", color=1)
    doc.layers.add("ISARET", color=5)
    doc.layers.add("BILGI", color=8)
    return doc


def draw(msp, p, dx=0.0, dy=0.0, label=True):
    x0, y0, x1, y1 = p["box"]
    at = lambda x, y: (x + dx, y + dy)
    msp.add_lwpolyline([at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)], close=True,
                       dxfattribs={"layer": "KESIM"})
    for x, y, d in p["cut"]:
        msp.add_circle(at(x, y), d / 2, dxfattribs={"layer": "KESIM"})
    for x, y in p["mark"]:
        for a, b in (((x - 2, y), (x + 2, y)), ((x, y - 2), (x, y + 2))):
            msp.add_line(at(*a), at(*b), dxfattribs={"layer": "ISARET"})
    if p["forward"]:
        h, x = 5.0, 34.0
        for ch in "İLERİ→":
            for stroke in GLYPH[ch]:
                msp.add_lwpolyline([at(x + a * h, 10 + b * h) for a, b in stroke],
                                   dxfattribs={"layer": "ISARET"})
            x += 0.8 * h
    if label:
        text = f"OK-MEK-001 Rev {REV}  parca {p['no']}  t={p['t']} mm  {p['qty']} adet"
        for i, line in enumerate([text] + ([p["note"]] if p["note"] else [])):
            msp.add_text(line, height=4, dxfattribs={"layer": "BILGI"}).set_placement(at(x0, y0 - 8 - 7 * i))


def main():
    OUT.mkdir(exist_ok=True)
    for old in OUT.glob("*.dxf"):
        old.unlink()
    for p in PARTS:
        doc = new_doc()
        draw(doc.modelspace(), p)
        doc.saveas(OUT / f"OK-MEK-001-{REV}_{p['no']}_t{p['t']}_{p['qty']}adet.dxf")
    # one file per thickness with every piece laid out in rows (10 mm apart)
    for t in sorted({p["t"] for p in PARTS}, reverse=True):
        doc, msp = new_doc(), None
        msp = doc.modelspace()
        pieces = sorted((p for p in PARTS if p["t"] == t for _ in range(p["qty"])),
                        key=lambda p: -(p["box"][3] - p["box"][1]))
        x = y = row = 0.0
        for p in pieces:
            w, h = p["box"][2] - p["box"][0], p["box"][3] - p["box"][1]
            if x and x + w > 600:
                x, y, row = 0.0, y + row + 10, 0.0
            draw(msp, p, x - p["box"][0], y - p["box"][1], label=False)
            msp.add_text(p["no"], height=5, dxfattribs={"layer": "BILGI"}).set_placement((x + 3, y + 3))
            x, row = x + w + 10, max(row, h)
        doc.saveas(OUT / f"OK-MEK-001-{REV}_tumu_t{t}.dxf")


if __name__ == "__main__":
    main()
