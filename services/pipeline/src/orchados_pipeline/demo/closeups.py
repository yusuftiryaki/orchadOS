"""Procedural close-up photos (docs/demo-turu.md §9, "Yakın plan fotoğraflar").

Macro scenes tied to finding types: leaflets (healthy, dry, yellowing), psylla
signs on a leaf, a dry twig, bark with a gum drop, an empty nut cluster. Drawn
with OpenCV primitives over a blurred background; each carries the corner stamp
with its asset key. BGR uint8.
"""

from __future__ import annotations

import math

import cv2
import numpy as np

from .dataset import rng
from .render import corner_stamp, fbm_1d, fbm_tile

KINDS = (
    "leaflets",
    "leaflets_dry",
    "leaflets_yellow",
    "psyllid",
    "dry_twig",
    "bark",
    "bark_gum",
    "empty_cluster",
)

# Shot code of the close-up protocol (apps/field closeup_protocol.dart, summer-v0.1);
# "extra" for an additional photo outside the required shots.
SHOT_CODE = {
    "leaflets": "Y3_upper",
    "leaflets_dry": "Y3_upper",
    "leaflets_yellow": "Y3_upper",
    "psyllid": "Y3_lower",
    "empty_cluster": "Y2",
    "dry_twig": "extra",
    "bark": "extra",
    "bark_gum": "extra",
}


def _background(g: np.random.Generator, w: int, h: int, key: str) -> np.ndarray:
    tile = fbm_tile(f"bokeh:{key}", 256, 3, 2)
    n = cv2.resize(tile, (w, h), interpolation=cv2.INTER_CUBIC)[..., None]
    sky = np.array([225, 200, 160], np.float32)  # BGR, pale summer sky
    leaf = np.array([40, 95, 55], np.float32) * g.uniform(0.8, 1.2)
    soil = np.array([70, 100, 140], np.float32)
    mix = np.where(n > 0.55, leaf, sky * (1 - n) + soil * n)
    img = cv2.GaussianBlur(mix.astype(np.float32), (0, 0), w / 80)
    return np.clip(img, 0, 255).astype(np.uint8)


def _leaflet(img, c, axes, angle, color, edge, rib=True, spots=0, g=None):
    cv2.ellipse(img, c, axes, angle, 0, 360, color, -1, cv2.LINE_AA)
    if edge is not None:
        cv2.ellipse(img, c, axes, angle, 0, 360, edge, max(2, axes[1] // 9), cv2.LINE_AA)
    # Lighter half: the leaf surface catches the light on one side of the midrib.
    lighter = tuple(int(min(255, v * 1.18)) for v in color)
    cv2.ellipse(img, c, (axes[0], axes[1] // 2), angle, 180, 360, lighter, -1, cv2.LINE_AA)
    if rib:
        a = math.radians(angle)
        dx, dy = int(math.cos(a) * axes[0]), int(math.sin(a) * axes[0])
        rc = tuple(int(v * 0.75) for v in color)
        cv2.line(
            img,
            (c[0] - dx, c[1] - dy),
            (c[0] + dx, c[1] + dy),
            rc,
            max(1, axes[1] // 14),
            cv2.LINE_AA,
        )
        for k in range(-3, 4):
            px, py = c[0] + int(dx * k / 4), c[1] + int(dy * k / 4)
            ox, oy = int(-math.sin(a) * axes[1] * 0.8), int(math.cos(a) * axes[1] * 0.8)
            cv2.line(img, (px, py), (px + ox + dx // 6, py + oy + dy // 6), rc, 1, cv2.LINE_AA)
            cv2.line(img, (px, py), (px - ox + dx // 6, py - oy + dy // 6), rc, 1, cv2.LINE_AA)
    for _ in range(spots):
        r = int(g.integers(2, max(3, axes[1] // 7)))
        px = int(c[0] + g.uniform(-0.7, 0.7) * axes[0] * math.cos(math.radians(angle)))
        py = int(
            c[1]
            + g.uniform(-0.6, 0.6) * axes[1]
            + g.uniform(-0.7, 0.7) * axes[0] * math.sin(math.radians(angle))
        )
        cv2.circle(img, (px, py), r, (215, 228, 232), -1, cv2.LINE_AA)


def _leaf(img, g, w, h, style: str) -> None:
    """A compound pistachio leaf: a rachis with 3-5 leaflets."""
    s = min(w, h)
    base = (int(w * g.uniform(0.25, 0.4)), int(h * g.uniform(0.75, 0.9)))
    tip = (int(w * g.uniform(0.6, 0.75)), int(h * g.uniform(0.15, 0.3)))
    cv2.line(img, base, tip, (60, 110, 120), max(2, s // 120), cv2.LINE_AA)
    green = np.array([45, 125, 70], np.float32) * g.uniform(0.85, 1.1)
    color = {
        "leaflets": green,
        "leaflets_dry": np.array([60, 105, 140], np.float32),
        "leaflets_yellow": np.array([60, 175, 185], np.float32),
        "psyllid": green * 0.9,
    }[style]
    edge = {"leaflets_dry": (40, 70, 110), "psyllid": None}.get(style, None)
    n = int(g.integers(3, 6))
    ang = math.degrees(math.atan2(tip[1] - base[1], tip[0] - base[0]))
    for i in range(n):
        t = 0.3 + 0.7 * i / max(1, n - 1)
        c = (int(base[0] + (tip[0] - base[0]) * t), int(base[1] + (tip[1] - base[1]) * t))
        side = -1 if i % 2 else 1
        if i == n - 1:
            side = 0
        off = s * 0.17 * side
        a = math.radians(ang + 90)
        cc = (int(c[0] + math.cos(a) * off), int(c[1] + math.sin(a) * off))
        la = ang + side * g.uniform(35, 55)
        col = color * g.uniform(0.9, 1.08)
        if style == "leaflets_dry" and g.random() < 0.5:
            col = np.array([70, 120, 160], np.float32)
        _leaflet(
            img,
            cc,
            (int(s * 0.2), int(s * 0.1)),
            la,
            tuple(int(v) for v in col),
            edge,
            spots=int(g.integers(14, 30)) if style == "psyllid" else 0,
            g=g,
        )
    if style == "psyllid":
        # Sooty mould patches and honeydew shine.
        for _ in range(6):
            c = (int(g.uniform(0.2, 0.8) * w), int(g.uniform(0.2, 0.8) * h))
            cv2.ellipse(
                img,
                c,
                (int(s * g.uniform(0.02, 0.05)), int(s * g.uniform(0.01, 0.03))),
                float(g.uniform(0, 180)),
                0,
                360,
                (30, 32, 35),
                -1,
                cv2.LINE_AA,
            )


def _twig(img, g, w, h) -> None:
    s = min(w, h)
    pts = [(int(w * 0.05), int(h * g.uniform(0.6, 0.8)))]
    for k in range(1, 6):
        pts.append((int(w * (0.05 + 0.19 * k)), int(pts[-1][1] - h * g.uniform(0.04, 0.12))))
    for a, b in zip(pts, pts[1:], strict=False):
        cv2.line(img, a, b, (95, 110, 120), max(4, s // 40), cv2.LINE_AA)
        cv2.line(img, a, b, (130, 145, 155), max(1, s // 160), cv2.LINE_AA)
    for p in pts[1:-1]:
        q = (int(p[0] + g.uniform(-0.1, 0.1) * w), int(p[1] - g.uniform(0.1, 0.25) * h))
        cv2.line(img, p, q, (90, 105, 115), max(2, s // 80), cv2.LINE_AA)
        # A curled, dead leaflet still attached.
        cv2.ellipse(
            img,
            q,
            (int(s * 0.07), int(s * 0.03)),
            float(g.uniform(0, 180)),
            0,
            300,
            (55, 95, 135),
            -1,
            cv2.LINE_AA,
        )


def _bark(img, g, w, h, key: str, gum: bool) -> None:
    tile = fbm_tile(f"barkmacro:{key}", 256, 5, 4)
    n = cv2.resize(tile, (w // 4, h), interpolation=cv2.INTER_CUBIC)
    n = cv2.resize(n, (w, h), interpolation=cv2.INTER_CUBIC)
    base = np.array([70, 85, 100], np.float32)
    bark = base * (0.6 + 0.8 * n[..., None])
    cracks = (np.abs(np.sin(np.arange(w, dtype=np.float32)[None, :] * 0.05 + n * 9)) < 0.08)[
        ..., None
    ]
    bark = np.where(cracks, bark * 0.45, bark)
    x0, x1 = int(w * 0.18), int(w * 0.82)
    img[:, x0:x1] = bark[:, x0:x1].astype(np.uint8)
    if gum:
        c = (int(w * g.uniform(0.4, 0.6)), int(h * g.uniform(0.45, 0.65)))
        ax = (int(w * 0.045), int(h * 0.075))
        cv2.ellipse(
            img,
            (c[0], c[1] - ax[1]),
            (ax[0] // 2, ax[1]),
            0,
            0,
            360,
            (40, 120, 190),
            -1,
            cv2.LINE_AA,
        )
        cv2.ellipse(img, c, ax, 0, 0, 360, (30, 110, 185), -1, cv2.LINE_AA)
        cv2.ellipse(
            img,
            (c[0] - ax[0] // 3, c[1] - ax[1] // 3),
            (ax[0] // 4, ax[1] // 5),
            -30,
            0,
            360,
            (200, 230, 245),
            -1,
            cv2.LINE_AA,
        )
        # A wound: dark, wet bark around the drop.
        cv2.ellipse(
            img,
            (c[0], c[1] - ax[1] * 2),
            (int(ax[0] * 1.6), int(ax[1] * 1.4)),
            0,
            0,
            360,
            (35, 45, 55),
            max(3, w // 200),
            cv2.LINE_AA,
        )


def _cluster(img, g, w, h) -> None:
    s = min(w, h)
    top = (int(w * 0.5), int(h * 0.08))
    cv2.line(img, top, (int(w * 0.5), int(h * 0.55)), (70, 120, 130), max(3, s // 90), cv2.LINE_AA)
    for k in range(9):
        y = int(h * (0.15 + 0.05 * k))
        x = int(w * 0.5 + (1 if k % 2 else -1) * w * g.uniform(0.08, 0.2))
        cv2.line(
            img,
            (int(w * 0.5), y),
            (x, y + int(h * 0.08)),
            (70, 120, 130),
            max(2, s // 160),
            cv2.LINE_AA,
        )
        full = g.random() < 0.25
        r = int(s * (0.035 if full else 0.018))
        col = (135, 165, 215) if full else (80, 120, 150)
        cv2.ellipse(
            img, (x, y + int(h * 0.08) + r), (r, int(r * 1.3)), 0, 0, 360, col, -1, cv2.LINE_AA
        )


def render_closeup(kind: str, key: str, size: tuple[int, int]) -> np.ndarray:
    """A close-up photo of the given kind, stamped with its key."""
    if kind not in KINDS:
        raise ValueError(f"unknown close-up kind {kind}")
    w, h = size
    g = rng(f"closeup:{key}")
    img = _background(g, w, h, key)
    if kind.startswith("leaflets") or kind == "psyllid":
        _leaf(img, g, w, h, kind)
    elif kind == "dry_twig":
        _twig(img, g, w, h)
    elif kind in ("bark", "bark_gum"):
        _bark(img, g, w, h, key, kind == "bark_gum")
    else:
        _cluster(img, g, w, h)
    # A little sensor noise, seeded.
    noise = g.normal(0, 3.0, img.shape).astype(np.float32)
    img = np.clip(img.astype(np.float32) + noise, 0, 255).astype(np.uint8)
    return corner_stamp(img, key)


# ---------------------------------------------------------------------------------------
# Service proof photos (docs/MVP.md Module 6): the same spot before and after mowing
# ---------------------------------------------------------------------------------------

SERVICE_SCENES = (
    "grass_tall",
    "grass_mowed",
    # Version 13: the other services' jobs.
    "spray_before",
    "spray_after",
    "till_before",
    "till_after",
    "harvest_before",
    "harvest_after",
)


def _row_view(g: np.random.Generator, w: int, h: int, horizon: int) -> np.ndarray:
    """Sky, a far hill line and bare soil: a phone photo down a tree row."""
    img = np.empty((h, w, 3), np.float32)
    t = np.linspace(0.0, 1.0, horizon, dtype=np.float32)[:, None]
    zenith, haze = np.array([200, 150, 95], np.float32), np.array([230, 215, 195], np.float32)
    img[:horizon] = (zenith * (1 - t) + haze * t)[:, None, :]
    hill = fbm_1d("service:hills", w, 4)
    tops = (horizon - h * (0.03 + 0.05 * hill)).astype(int)
    rows = np.arange(h)[:, None]
    img[(rows >= tops[None, :]) & (rows < horizon)] = (150, 160, 170)
    tile = fbm_tile("service:soil", 256, 4, 3)
    n = cv2.resize(tile, (w, h - horizon), interpolation=cv2.INTER_CUBIC)[..., None]
    soil = np.array([75, 105, 150], np.float32) * (0.75 + 0.5 * n)
    img[horizon:] = soil
    return img


def _row_trees(g: np.random.Generator, w: int, h: int, horizon: int) -> list[tuple]:
    """Pistachio trees on both sides of the aisle, shrinking toward the horizon:
    (base y, trunk box, crown ellipses), far ones first."""
    cx = w * g.uniform(0.45, 0.55)
    trees = []
    for depth in (6.0, 4.0, 2.6, 1.6):
        for side in (-1, 1):
            k = 1.0 / depth
            x = int(cx + side * w * 0.42 * k)
            base = int(horizon + (h - horizon) * 0.55 * k)
            trunk_h = int(h * 0.22 * k)
            tw = max(2, int(w * 0.012 * k))
            r = int(w * 0.11 * k)
            crown = []
            for _ in range(7):
                c = (
                    int(x + g.uniform(-0.6, 0.6) * r),
                    int(base - trunk_h - g.uniform(0.0, 0.7) * r),
                )
                col = tuple(float(v) for v in np.array([45, 105, 65]) * g.uniform(0.8, 1.15))
                crown.append((c, (r, int(r * 0.7)), col))
            trees.append((base, ((x - tw, base - trunk_h), (x + tw, base)), crown))
    return sorted(trees, key=lambda t: t[0])


def _draw_tree(img: np.ndarray, tree: tuple) -> None:
    _base, (p0, p1), crown = tree
    cv2.rectangle(img, p0, p1, (55, 70, 85), -1, cv2.LINE_AA)
    for c, axes, col in crown:
        cv2.ellipse(img, c, axes, 0, 0, 360, col, -1, cv2.LINE_AA)


def _grass(
    img: np.ndarray,
    g: np.random.Generator,
    w: int,
    h: int,
    horizon: int,
    tall: bool,
    trees: list[tuple],
) -> None:
    """Grass blades and trees, far to near; tall: knee high, mowed: stubble with
    windrows of cut straw."""
    count = int(w * h / (110 if tall else 260))
    ys = np.sort(horizon + (h - horizon) * np.sqrt(g.random(count)))
    pending = list(trees)
    for y in ys:
        while pending and pending[0][0] <= y:
            _draw_tree(img, pending.pop(0))
        s = (y - horizon) / (h - horizon)  # 0 at the horizon, 1 at the camera
        x = g.uniform(0, w)
        length = h * s * (g.uniform(0.12, 0.32) if tall else g.uniform(0.008, 0.025))
        lean = g.normal(0, 0.25) * length
        straw = g.random() < (0.55 if tall else 0.7)
        base_col = np.array([60, 160, 175] if straw else [55, 140, 95], np.float32)
        col = tuple(float(v) for v in base_col * g.uniform(0.75, 1.15))
        thick = max(1, int(round(w / 700 * (0.5 + s))))
        cv2.line(
            img,
            (int(x), int(y)),
            (int(x + lean), int(y - length)),
            col,
            thick,
            cv2.LINE_AA,
        )
    for tree in pending:
        _draw_tree(img, tree)
    if not tall:
        # Windrows: strips of cut grass lying across the aisle.
        for k in range(5):
            y = int(horizon + (h - horizon) * (0.3 + 0.15 * k + g.uniform(-0.03, 0.03)))
            s = (y - horizon) / (h - horizon)
            for _ in range(int(40 * (0.3 + s))):
                c = (int(g.uniform(0, w)), int(y + g.normal(0, h * 0.01 * s)))
                ax = (max(2, int(w * 0.02 * s)), max(1, int(h * 0.004 * (0.5 + s))))
                col = tuple(float(v) for v in np.array([95, 175, 195]) * g.uniform(0.8, 1.1))
                cv2.ellipse(img, c, ax, float(g.normal(0, 10)), 0, 360, col, -1, cv2.LINE_AA)


def _stubble(img, g, w, h, horizon, trees) -> None:
    """Short dry stubble (a mowed aisle later in the season) under the trees."""
    _grass(img, g, w, h, horizon, False, trees)


def _shine(img, g, trees, wet: bool, clusters: bool) -> None:
    """Spraying: droplets glinting on the crowns after the job and a thin mist;
    harvest: ripe, pinkish nut clusters on the crowns before the harvest."""
    for _base, _trunk, crown in trees:
        for c, (rx, ry), _col in crown:
            if wet:
                for _ in range(max(2, rx // 10)):
                    p = (int(c[0] + g.normal(0, rx * 0.45)), int(c[1] + g.normal(0, ry * 0.45)))
                    r = max(1, rx // 30)
                    cv2.circle(img, p, r, (175, 215, 190), -1, cv2.LINE_AA)
            if clusters:
                for _ in range(max(2, rx // 6)):
                    p = (int(c[0] + g.normal(0, rx * 0.4)), int(c[1] + g.normal(0, ry * 0.4)))
                    r = max(1, rx // 14)
                    col = tuple(float(v) for v in np.array([120, 120, 215]) * g.uniform(0.85, 1.1))
                    cv2.circle(img, p, r, col, -1, cv2.LINE_AA)


def _tilled_ring(img, g, w, h, horizon, tilled: bool, crown_g) -> None:
    """The near tree's base: compact soil with dry weeds before, a ring of dark loose
    soil around an untouched collar at the trunk after."""
    cx, cy = int(w * 0.5), int(horizon + (h - horizon) * 0.62)
    rx, ry = int(w * 0.36), int((h - horizon) * 0.2)
    if tilled:
        cv2.ellipse(img, (cx, cy), (rx, ry), 0, 0, 360, (45, 65, 95), -1, cv2.LINE_AA)
        for _ in range(260):
            a, d = g.uniform(0, 2 * math.pi), math.sqrt(g.uniform(0.1, 1.0))
            p = (int(cx + rx * d * math.cos(a)), int(cy + ry * d * math.sin(a)))
            col = tuple(float(v) for v in np.array([55, 80, 115]) * g.uniform(0.7, 1.3))
            cv2.circle(img, p, max(2, w // 220), col, -1, cv2.LINE_AA)
        # The collar the tiller leaves around the trunk (0.3 m).
        cv2.ellipse(img, (cx, cy), (rx // 4, ry // 4), 0, 0, 360, (80, 110, 150), -1, cv2.LINE_AA)
    else:
        for _ in range(140):
            x, y = g.uniform(cx - rx, cx + rx), g.uniform(cy - ry, cy + ry)
            ln = h * g.uniform(0.01, 0.04)
            cv2.line(
                img,
                (int(x), int(y)),
                (int(x + g.normal(0, ln / 3)), int(y - ln)),
                (70, 150, 170),
                max(1, w // 700),
                cv2.LINE_AA,
            )
    tw, th = max(4, w // 40), int(h * 0.42)
    cv2.rectangle(img, (cx - tw, cy - th), (cx + tw, cy), (55, 70, 85), -1, cv2.LINE_AA)
    # The near tree's crown, cut by the top of the frame.
    for _ in range(9):
        c = (
            int(cx + crown_g.uniform(-0.5, 0.5) * w),
            int(cy - th - crown_g.uniform(0.05, 0.25) * h),
        )
        col = tuple(float(v) for v in np.array([45, 105, 65]) * crown_g.uniform(0.8, 1.15))
        cv2.ellipse(img, c, (int(w * 0.22), int(h * 0.16)), 0, 0, 360, col, -1, cv2.LINE_AA)


def _sacks(img, g, w, h, horizon, full: bool) -> None:
    """Harvest: sacks of nuts stacked at the loading place after the robot's turns."""
    if not full:
        return
    base = int(horizon + (h - horizon) * 0.75)
    for k in range(7):
        x = int(w * (0.2 + 0.09 * k + g.uniform(-0.01, 0.01)))
        y = base - (k % 2) * int(h * 0.05)
        cv2.ellipse(
            img, (x, y), (int(w * 0.04), int(h * 0.06)), 0, 0, 360, (170, 200, 215), -1, cv2.LINE_AA
        )
        cv2.ellipse(
            img,
            (x, y),
            (int(w * 0.04), int(h * 0.06)),
            0,
            0,
            360,
            (120, 150, 170),
            max(1, w // 500),
            cv2.LINE_AA,
        )


def render_service_photo(scene: str, place: str, key: str, size: tuple[int, int]) -> np.ndarray:
    """A proof photo of a service job, stamped with its key.

    The view (horizon, trees) is seeded by `place`, so the before and after photos of
    one job show the same spot; the grass and the sensor noise by `key`.
    """
    if scene not in SERVICE_SCENES:
        raise ValueError(f"unknown service photo scene {scene}")
    w, h = size
    view = rng(f"service-view:{place}")
    horizon = int(h * view.uniform(0.34, 0.4))
    img = _row_view(view, w, h, horizon)
    trees = _row_trees(view, w, h, horizon)
    g = rng(f"service-photo:{key}")
    if scene.startswith("grass"):
        _grass(img, g, w, h, horizon, scene == "grass_tall", trees)
    else:
        _stubble(img, g, w, h, horizon, trees)
        if scene.startswith("spray") or scene.startswith("harvest"):
            _shine(img, g, trees, scene == "spray_after", scene == "harvest_before")
        if scene == "spray_after":
            img = img * 0.9 + np.array([230, 230, 225], np.float32) * 0.1  # the mist
        if scene.startswith("till"):
            _tilled_ring(
                img, g, w, h, horizon, scene == "till_after", rng(f"service-crown:{place}")
            )
        _sacks(img, g, w, h, horizon, scene == "harvest_after")
    img = cv2.GaussianBlur(img, (0, 0), max(0.6, w / 1600))
    img += g.normal(0, 3.0, img.shape).astype(np.float32)
    return corner_stamp(np.clip(img, 0, 255).astype(np.uint8), key)


# ---------------------------------------------------------------------------------------
# Version 13: the spraying's documents (private service-documents bucket; staff and
# the parcel's owner read them, a demo visitor never): the owner's e-prescription and
# the product's label photo at the station. Synthetic, plainly marked; no logo, dealer,
# engineer or real product. ASCII only (cv2.putText).
# ---------------------------------------------------------------------------------------

DOCUMENT_KINDS = ("prescription", "label")


def render_document(
    kind: str, lines: tuple[str, ...], key: str, size: tuple[int, int]
) -> np.ndarray:
    if kind not in DOCUMENT_KINDS:
        raise ValueError(f"unknown document kind {kind}")
    w, h = size
    g = rng(f"service-document:{key}")
    paper = (245, 248, 250) if kind == "prescription" else (200, 225, 240)
    img = np.empty((h, w, 3), np.float32)
    img[:] = paper
    img += g.normal(0, 2.0, img.shape).astype(np.float32)
    img = np.clip(img, 0, 255).astype(np.uint8)
    scale = w / 900
    y = int(h * 0.08)
    for n, text in enumerate(("ORNEK - GERCEK BELGE DEGILDIR", *lines)):
        cv2.putText(
            img,
            text,
            (int(w * 0.07), y),
            cv2.FONT_HERSHEY_SIMPLEX,
            scale * (0.9 if n == 0 else 0.7),
            (40, 40, 160) if n == 0 else (40, 40, 40),
            max(1, int(round(2 * scale))),
            cv2.LINE_AA,
        )
        y += int(h * 0.06)
    return corner_stamp(img, key)
