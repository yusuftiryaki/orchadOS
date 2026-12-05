"""Trees, labels and season of a scene (docs/simulasyon-sahneleri.md §3).

Trunks come from the cloud when the trunk search of ``lidar trunk-check`` finds
one near the inventory position (position and radius fitted to the cloud);
otherwise the inventory position with a default radius. Crowns are the convex
hull of the tree's points above the trunk, or the winter skeleton's branches as
cylinders when a skeleton report has the tree. One bad tree never stops an
export: it gets the default trunk and no crown.

Crown meshes are tree-local: the trunk base (SceneTree x, y, z) is the origin.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
from pydantic import BaseModel, ConfigDict

from ..geo import LocalFrame
from ..lidar.cloud import TreePosition, nearest_trunk, tree_centers
from ..lidar.registration import fit_circle, trunk_candidates
from ..lidar.skeleton import SkeletonReport, TreeSkeleton
from ..lidar.trunk_check import TrunkCheckParams, match, thin_for_trunks
from .ground import Heightmap
from .mesh import TriMesh, convex_hull, cylinder, merge
from .scene import Crown, Labels, SceneTree, Season, Trunk


def crown_mesh_path(tree_id: str) -> str:
    """Where the Gazebo export writes a crown mesh, relative to the scene folder."""
    return f"gazebo/models/orchard_trees/meshes/tree_{tree_id}.obj"


class TreeParams(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # Inventory tree -> cloud trunk candidate, one to one, greedy by distance. The
    # office triangulation targets 0.5 m for 95 % of trees; 1.5 m is trunk-check's limit.
    match_m: float = 1.5
    default_trunk_radius_m: float = 0.08
    default_trunk_height_m: float = 0.6
    crown_min_points: int = 50
    branch_min_radius_m: float = 0.02
    branch_max_order: int = 2
    # A tree's points: nearest trunk (Voronoi split) and at most this far horizontally.
    tree_radius_m: float = 5.0
    # Band above the ground for the trunk radius fit, and the search radius around
    # the candidate.
    trunk_band_m: tuple[float, float] = (0.2, 0.45)
    trunk_fit_radius_m: float = 0.4
    trunk_fit_tol_m: float = 0.03
    trunk_fit_shift_m: float = 0.1
    trunk_fit_min_inliers: float = 0.6
    # Crown base: this low percentile of the heights of the points farther than
    # crown_base_offset_m (beyond the trunk surface) from the trunk axis.
    crown_base_percentile: float = 2.0
    crown_base_offset_m: float = 0.4
    trunk_height_range_m: tuple[float, float] = (0.3, 2.0)
    branch_sides: int = 8


def _trunk_fit(points: np.ndarray, hm: Heightmap, xy: np.ndarray, p: TreeParams):
    """(x, y, radius) of a circle fitted to the trunk band around xy, or None.

    Two refits keep only points near the previous circle, so a low scaffold branch or
    a leaf in the band does not pull the circle off the trunk. A fit whose centre moved
    more than trunk_fit_shift_m from the candidate is rejected (thin trunks: noise of
    the size of the radius)."""
    d = np.hypot(points[:, 0] - xy[0], points[:, 1] - xy[1])
    near = points[d <= p.trunk_fit_radius_m]
    if len(near) < 5:
        return None
    h = near[:, 2] - hm.height_at(near[:, 0], near[:, 1])
    lo, hi = p.trunk_band_m
    band = near[(h >= lo) & (h <= hi), :2]
    if len(band) < 10:
        return None
    all_band = band
    c = fit_circle(band)
    for _ in range(2):
        if c is None:
            return None
        res = np.abs(np.hypot(band[:, 0] - c[0], band[:, 1] - c[1]) - c[2])
        keep = res <= max(p.trunk_fit_tol_m, 2.5 * float(np.median(res)) * 1.4826)
        if keep.sum() < 10:
            return None
        band = band[keep]
        c = fit_circle(band)
    if c is None or math.hypot(c[0] - xy[0], c[1] - xy[1]) > p.trunk_fit_shift_m:
        return None
    # Most of the band's points near a real trunk lie on its circle; a circle around a
    # thin trunk and its first branches leaves the trunk's own points inside.
    res = np.abs(np.hypot(all_band[:, 0] - c[0], all_band[:, 1] - c[1]) - c[2])
    if float(np.mean(res <= p.trunk_fit_tol_m)) < p.trunk_fit_min_inliers:
        return None
    return float(c[0]), float(c[1]), float(c[2])


def _thin_trunk(points: np.ndarray, hm: Heightmap, xy: np.ndarray, p: TreeParams):
    """(x, y, radius) of a trunk too thin for a circle fit: the median of the lower half
    of the band's points near xy (scaffolds of small trees start inside the band), and
    their median distance to it, clipped to [0.02 m, the default radius]."""
    lo, hi = p.trunk_band_m
    centre = np.asarray(xy, dtype=np.float64)
    for _ in range(3):
        d = np.hypot(points[:, 0] - centre[0], points[:, 1] - centre[1])
        near = points[d <= 0.2]
        if len(near) < 5:
            return float(xy[0]), float(xy[1]), p.default_trunk_radius_m
        h = near[:, 2] - hm.height_at(near[:, 0], near[:, 1])
        low = near[(h >= lo) & (h <= (lo + hi) / 2), :2]
        if len(low) < 5:
            return float(xy[0]), float(xy[1]), p.default_trunk_radius_m
        centre = np.median(low, axis=0)
    r = float(np.median(np.hypot(low[:, 0] - centre[0], low[:, 1] - centre[1])))
    return float(centre[0]), float(centre[1]), float(np.clip(r, 0.02, p.default_trunk_radius_m))


def _skeleton_crown(
    sk: TreeSkeleton, base: np.ndarray, p: TreeParams
) -> tuple[TriMesh, float, float] | None:
    """Merged branch cylinders (tree-local), crown diameter and top height."""
    nodes = {n.id: n for n in sk.nodes}
    origin = np.array([sk.center_en[0], sk.center_en[1], sk.ground_z]) - base
    parts: list[TriMesh] = []
    tips: list[np.ndarray] = []
    for n in sk.nodes:
        if n.parent is None or n.order < 1 or n.order > p.branch_max_order:
            continue
        if n.radius_m < p.branch_min_radius_m:
            continue
        par = nodes.get(n.parent)
        if par is None:
            continue
        a = origin + np.asarray(par.xyz)
        b = origin + np.asarray(n.xyz)
        m = cylinder(a, b, max(par.radius_m, n.radius_m), n.radius_m, sides=p.branch_sides)
        if m is not None:
            parts.append(m)
            tips += [a, b]
    if not parts:
        return None
    pts = np.vstack(tips)
    # Diameter and height from the whole skeleton (small twigs included), not only
    # the branches kept as cylinders.
    allp = origin + np.array([n.xyz for n in sk.nodes])
    diam = float(np.mean(np.ptp(allp[:, :2], axis=0)))
    top = float(max(allp[:, 2].max(), pts[:, 2].max()))
    return merge(parts), diam, top


def build_trees(
    points: np.ndarray,
    frame: LocalFrame,
    positions: list[TreePosition],
    hm: Heightmap,
    p: TreeParams,
    skeleton: SkeletonReport | None = None,
) -> tuple[list[SceneTree], dict[str, TriMesh]]:
    """Scene trees in inventory order and their crown meshes (tree-local) by tree_id."""
    pts = np.asarray(points, dtype=np.float64).reshape(-1, 3)
    if not positions:
        return [], {}
    inventory = tree_centers(frame, positions)
    tc = TrunkCheckParams()
    thinned = thin_for_trunks(pts, tc.ground_cell_m)
    cands = trunk_candidates(thinned, tc.registration_params())
    pairs = {i: c for i, c, _d in match(inventory, cands, p.match_m)}

    xy = inventory.copy()
    radius = np.full(len(positions), p.default_trunk_radius_m)
    source = ["default"] * len(positions)
    for i, c in pairs.items():
        fit = _trunk_fit(pts, hm, cands[c], p)
        if fit is None:
            # A candidate without a clean circle (a thin trunk).
            tx, ty, tr = _thin_trunk(pts, hm, cands[c], p)
            xy[i] = (tx, ty)
            radius[i] = tr
            source[i] = "cloud"
            continue
        xy[i] = fit[:2]
        radius[i] = fit[2]
        source[i] = "cloud"

    base_z = hm.height_at(xy[:, 0], xy[:, 1])
    owner, dist = nearest_trunk(pts[:, :2], xy) if len(pts) else (np.zeros(0, int), np.zeros(0))
    h_all = pts[:, 2] - hm.height_at(pts[:, 0], pts[:, 1]) if len(pts) else np.zeros(0)
    order = np.argsort(owner, kind="stable")
    bounds = np.searchsorted(owner[order], np.arange(len(positions) + 1))
    skel = {s.tree_id: s for s in skeleton.skeletons} if skeleton is not None else {}

    trees: list[SceneTree] = []
    crowns: dict[str, TriMesh] = {}
    for i, pos in enumerate(positions):
        idx = order[bounds[i] : bounds[i + 1]]
        idx = idx[dist[idx] <= p.tree_radius_m]
        mine, h = pts[idx], h_all[idx]
        above = h >= p.trunk_height_range_m[0]
        mine, h = mine[above], h[above]
        r_h = np.hypot(mine[:, 0] - xy[i, 0], mine[:, 1] - xy[i, 1])
        lo, hi = p.trunk_height_range_m
        outer = h[r_h > radius[i] + p.crown_base_offset_m]
        if source[i] == "cloud" and len(outer) >= p.crown_min_points:
            trunk_h = float(np.clip(np.percentile(outer, p.crown_base_percentile), lo, hi))
        else:
            trunk_h = p.default_trunk_height_m
        base = np.array([xy[i, 0], xy[i, 1], base_z[i]])

        crown: Crown | None = None
        sk = skel.get(pos.tree_id)
        made = _skeleton_crown(sk, base, p) if sk is not None and sk.nodes else None
        if made is not None:
            mesh, diam, top = made
            crowns[pos.tree_id] = mesh
            crown = Crown(
                mesh=crown_mesh_path(pos.tree_id),
                diameter_m=round(diam, 3),
                height_m=round(top, 3),
                kind="branches",
            )
        else:
            crown_pts = mine[h >= trunk_h]
            if len(crown_pts) >= p.crown_min_points:
                hull = convex_hull(crown_pts - base)
                if hull is not None:
                    crowns[pos.tree_id] = hull
                    ext = np.ptp(hull.vertices[:, :2], axis=0)
                    crown = Crown(
                        mesh=crown_mesh_path(pos.tree_id),
                        diameter_m=round(float(ext.mean()), 3),
                        height_m=round(float(hull.vertices[:, 2].max()), 3),
                        kind="hull",
                    )
        trees.append(
            SceneTree(
                tree_id=pos.tree_id,
                slot_code=pos.slot_code,
                x=round(float(xy[i, 0]), 4),
                y=round(float(xy[i, 1]), 4),
                z=round(float(base_z[i]), 4),
                trunk=Trunk(
                    radius_m=round(float(radius[i]), 4),
                    height_m=round(trunk_h, 3),
                    source=source[i],  # type: ignore[arg-type]
                ),
                crown=crown,
            )
        )
    # Rounded positions: crown meshes stay relative to the rounded base.
    return trees, crowns


def row_azimuth(trees: list[SceneTree]) -> float | None:
    """Row direction, degrees clockwise from north folded to [0, 180): the axial mean of
    the vectors from each tree to its nearest neighbour; None for fewer than 3 trees."""
    if len(trees) < 3:
        return None
    xy = np.array([[t.x, t.y] for t in trees])
    d = np.linalg.norm(xy[:, None] - xy[None], axis=2)
    np.fill_diagonal(d, np.inf)
    nn = d.argmin(1)
    v = xy[nn] - xy
    az = np.arctan2(v[:, 0], v[:, 1])  # clockwise from north
    c, s = np.cos(2 * az).mean(), np.sin(2 * az).mean()
    if math.hypot(c, s) < 1e-9:
        return None
    return round(math.degrees(math.atan2(s, c) / 2) % 180.0, 2)


def _ring(coords, frame: LocalFrame) -> list[tuple[float, float]]:
    arr = np.asarray(coords, dtype=np.float64).reshape(-1, 2)
    if len(arr) > 1 and np.allclose(arr[0], arr[-1]):
        arr = arr[:-1]
    e, n = frame.to_en(arr[:, 1], arr[:, 0])
    return [(round(float(a), 4), round(float(b), 4)) for a, b in zip(e, n, strict=True)]


def labels_from_geojson(path: Path | None, frame: LocalFrame, trees: list[SceneTree]) -> Labels:
    """Labels from a GeoJSON FeatureCollection (lon, lat): ``properties.role`` is
    ``boundary`` (Polygon), ``no_go`` (Polygon, any number) or ``entry`` (Point).
    The row azimuth is always estimated from the trees."""
    labels = Labels(row_azimuth_deg=row_azimuth(trees))
    if path is None:
        return labels
    body = json.loads(Path(path).read_text(encoding="utf-8"))
    feats = body.get("features", []) if body.get("type") == "FeatureCollection" else [body]
    for f in feats:
        role = (f.get("properties") or {}).get("role")
        geom = f.get("geometry") or {}
        kind = geom.get("type")
        if role in ("boundary", "no_go") and kind == "Polygon":
            ring = _ring(geom["coordinates"][0], frame)
            if role == "boundary":
                labels.boundary = ring
            else:
                labels.no_go.append(ring)
        elif role == "entry" and kind == "Point":
            lon, lat = geom["coordinates"][:2]
            e, n = frame.to_en(lat, lon)
            labels.entry = (round(float(e), 4), round(float(n), 4))
    return labels


def season_of(date_iso: str | None) -> Season:
    """Meteorological season of an ISO date; None -> summer."""
    if not date_iso:
        return "summer"
    month = int(date_iso[5:7])
    if month in (12, 1, 2):
        return "winter"
    if month in (3, 4, 5):
        return "spring"
    if month in (6, 7, 8):
        return "summer"
    return "autumn"
