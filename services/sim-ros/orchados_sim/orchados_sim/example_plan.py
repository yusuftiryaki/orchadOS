"""Path planning of the example buyer controller, without ROS.

The example controller (``example_controller.py``) stands in for a buyer's nav
stack. It plans from the static inputs a buyer also has (``scene.json`` and the
scenario file) and steers on the contract topics only; it never sees ground truth.

- ``corridors``: the mid-lines between adjacent tree rows (rows are clusters of
  trees across ``labels.row_azimuth_deg``), like the pipeline's ``corridor_path``.
- ``plan``: waypoints for a task. ``area_coverage`` and ``per_tree`` drive every
  corridor in boustrophedon order; ``go_to_tree`` runs along the headland to the
  corridor next to the target tree, down that corridor and stops ``approach_m``
  from the trunk; ``return_to_station`` drives the corridors and comes back to the
  station.
- ``pure_pursuit``: the steering law (same idea as the pipeline's ``sim drive``).
"""

from __future__ import annotations

import math

import numpy as np

ROW_GAP_M = 2.0
LANE_MARGIN_M = 2.0
SINGLE_ROW_OFFSET_M = 1.5
MAX_OMEGA = 1.0


def axes(scene: dict) -> tuple[np.ndarray, np.ndarray]:
    az = (scene.get("labels") or {}).get("row_azimuth_deg")
    a = math.radians(90.0 if az is None else float(az))
    u = np.array([math.sin(a), math.cos(a)])  # along the rows (east, north)
    return u, np.array([-u[1], u[0]])


def corridors(scene: dict) -> list[tuple[float, float, float]]:
    """(across, along from, along to) per corridor, sorted across."""
    trees = scene.get("trees") or []
    if not trees:
        return []
    u, v = axes(scene)
    xy = np.array([[t["x"], t["y"]] for t in trees], dtype=float)
    s, cc = xy @ u, xy @ v
    order = np.argsort(cc)
    groups: list[list[int]] = [[int(order[0])]]
    for a, b in zip(order[:-1], order[1:], strict=True):
        if cc[b] - cc[a] > ROW_GAP_M:
            groups.append([])
        groups[-1].append(int(b))
    centres = [float(np.mean(cc[g])) for g in groups]
    if len(groups) == 1:
        g = groups[0]
        lo, hi = float(s[g].min()) - LANE_MARGIN_M, float(s[g].max()) + LANE_MARGIN_M
        return [
            (centres[0] - SINGLE_ROW_OFFSET_M, lo, hi),
            (centres[0] + SINGLE_ROW_OFFSET_M, lo, hi),
        ]
    out = []
    for k in range(len(groups) - 1):
        g = groups[k] + groups[k + 1]
        lo, hi = float(s[g].min()) - LANE_MARGIN_M, float(s[g].max()) + LANE_MARGIN_M
        out.append(((centres[k] + centres[k + 1]) / 2, lo, hi))
    return out


def _pt(u: np.ndarray, v: np.ndarray, along: float, across: float) -> tuple[float, float]:
    p = along * u + across * v
    return round(float(p[0]), 4), round(float(p[1]), 4)


def boustrophedon(scene: dict, start: tuple[float, float]) -> list[tuple[float, float]]:
    lanes = corridors(scene)
    if not lanes:
        return []
    u, v = axes(scene)
    st = np.asarray(start, dtype=float)
    ss, cs = float(st @ u), float(st @ v)
    if abs(lanes[-1][0] - cs) < abs(lanes[0][0] - cs):
        lanes = lanes[::-1]
    forward = abs(lanes[0][1] - ss) <= abs(lanes[0][2] - ss)
    path = []
    for cc, lo, hi in lanes:
        a, b = (lo, hi) if forward else (hi, lo)
        path += [_pt(u, v, a, cc), _pt(u, v, b, cc)]
        forward = not forward
    return path


def to_tree(
    scene: dict, start: tuple[float, float], tree_id: str, approach_m: float = 1.0
) -> list[tuple[float, float]]:
    """Headland to the corridor next to the tree, along it to abreast of the tree,
    then towards the trunk, stopping ``approach_m`` from its centre."""
    lanes = corridors(scene)
    tree = next((t for t in scene.get("trees") or [] if t["tree_id"] == tree_id), None)
    if not lanes or tree is None:
        return []
    u, v = axes(scene)
    st = np.asarray(start, dtype=float)
    ss, cs = float(st @ u), float(st @ v)
    tp = np.array([tree["x"], tree["y"]], dtype=float)
    ts, tc = float(tp @ u), float(tp @ v)
    target = min(lanes, key=lambda lane: abs(lane[0] - tc))
    los = min(lane[1] for lane in lanes)
    his = max(lane[2] for lane in lanes)
    head = los if abs(los - ss) <= abs(his - ss) else his
    nearest = min(lanes, key=lambda lane: abs(lane[0] - cs))
    path = [_pt(u, v, head, nearest[0]), _pt(u, v, head, target[0]), _pt(u, v, ts, target[0])]
    side = 1.0 if tc >= target[0] else -1.0
    gap = abs(tc - target[0])
    if gap > approach_m:
        path.append(_pt(u, v, ts, tc - side * approach_m))
    return path


def plan(scene: dict, scenario: dict | None, start: tuple[float, float]) -> list:
    task = (scenario or {}).get("task") or {"kind": "area_coverage"}
    kind = task["kind"]
    if kind == "go_to_tree" and task.get("target_tree"):
        return to_tree(scene, start, task["target_tree"])
    path = boustrophedon(scene, start)
    if kind == "return_to_station":
        station = task.get("station") or start
        path.append((float(station[0]), float(station[1])))
    return path


def _wrap(a: float) -> float:
    return (a + math.pi) % (2 * math.pi) - math.pi


def pure_pursuit(
    pose: tuple[float, float, float],
    path: list[tuple[float, float]],
    index: int = 0,
    lookahead_m: float = 1.0,
    v_mps: float = 0.4,
    goal_tol_m: float = 0.25,
) -> tuple[float, float, int]:
    """(v, omega, index of the next waypoint); (0, 0, len(path)) at the goal. A target
    more than 90 degrees off the heading turns the robot on the spot."""
    n = len(path)
    if n == 0 or index >= n:
        return 0.0, 0.0, n
    x, y, yaw = pose
    pts = np.asarray(path, dtype=float)
    p = np.array([x, y])
    if float(np.linalg.norm(pts[-1] - p)) <= goal_tol_m and index >= n - 2:
        return 0.0, 0.0, n
    lo = max(0, min(index, n - 1) - 1)
    best, seg, proj = math.inf, lo, pts[lo]
    for i in range(lo, min(n - 1, lo + 3)):
        a, b = pts[i], pts[i + 1]
        ab = b - a
        L2 = float(ab @ ab)
        t = 0.0 if L2 == 0 else float(np.clip((p - a) @ ab / L2, 0.0, 1.0))
        q = a + t * ab
        d = float(np.linalg.norm(p - q))
        if d < best - 1e-9:
            best, seg, proj = d, i, q
    remaining = lookahead_m
    cur, i = proj, seg
    target = pts[-1]
    while i < n - 1:
        nxt = pts[i + 1]
        step = float(np.linalg.norm(nxt - cur))
        if step >= remaining:
            target = cur + (nxt - cur) * (remaining / step if step else 0.0)
            break
        remaining -= step
        cur, i = nxt, i + 1
    dx, dy = target - p
    xr = math.cos(yaw) * dx + math.sin(yaw) * dy
    yr = -math.sin(yaw) * dx + math.cos(yaw) * dy
    alpha = math.atan2(yr, xr)
    if abs(alpha) > math.pi / 2:
        return 0.0, math.copysign(MAX_OMEGA, alpha), seg + 1
    L2 = xr * xr + yr * yr
    kappa = 2.0 * yr / L2 if L2 > 1e-12 else 0.0
    w = float(np.clip(v_mps * kappa, -MAX_OMEGA, MAX_OMEGA))
    return float(v_mps), w, seg + 1
