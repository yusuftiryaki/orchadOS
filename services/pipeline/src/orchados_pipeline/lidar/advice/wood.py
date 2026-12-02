"""A tree's wood as arrays, the branches that could be cut, and their features.

A candidate is everything above one arm of a fork (order 1 and up): a thinning cut.
Every arm counts, also the one the skeleton calls the parent's continuation: which
arm that is depends on their lengths, not on what a pruner sees. Features use only
the wood itself, so they are the same for a measured skeleton and a synthetic tree.
"""

from __future__ import annotations

from dataclasses import dataclass
from functools import cached_property

import numpy as np

from ..skeleton import TreeSkeleton
from ..synthetic import SyntheticTree

# Features of a candidate, in the model's column order.
FEATURES = (
    "order",
    "base_diameter_m",
    "diameter_ratio",  # to the parent branch at the fork
    "length_m",
    "subtree_length_m",
    "volume_share",
    "base_height_m",
    "base_height_rel",
    "tip_height_m",
    "lowest_height_m",
    "axis_distance_m",  # base from the trunk axis
    "elevation_deg",
    "inward",  # 1: points at the trunk axis, -1: away from it
    "fork_angle_deg",
    "clearance_m",  # nearest other wood
    "crowding",  # metres of other wood within CROWD_M per metre of own wood
    "tree_height_m",
    "tree_crown_radius_m",
    "tree_length_m",
    "tree_scaffolds",
)
CROWD_M = 0.45
CLEARANCE_MAX_M = 1.5
# Wood this close to the fork always touches its parent: not looked at.
FORK_SKIP_M = 0.35
# Nodes are resampled to this step, so that a candidate's crowding does not depend
# on how finely a skeleton was cut.
STEP_M = 0.1
MIN_LENGTH_M = 0.35  # of the whole arm
ARM_MIN_M = 0.25


@dataclass
class Wood:
    """Nodes of one tree (tree frame, z up); parent -1 for the root."""

    pos: np.ndarray
    radius: np.ndarray
    parent: np.ndarray
    order: np.ndarray
    branch: np.ndarray

    @classmethod
    def from_skeleton(cls, s: TreeSkeleton) -> Wood:
        index = {n.id: i for i, n in enumerate(s.nodes)}
        return cls(
            np.array([n.xyz for n in s.nodes], float).reshape(-1, 3),
            np.array([n.radius_m for n in s.nodes], float),
            np.array([-1 if n.parent is None else index[n.parent] for n in s.nodes], int),
            np.array([n.order for n in s.nodes], int),
            np.array([n.branch for n in s.nodes], int),
        )

    @classmethod
    def from_tree(cls, t: SyntheticTree) -> tuple[Wood, dict[int, int]]:
        """A synthetic tree and the node at the base of each of its branches."""
        pos, radius, parent, order, branch = [], [], [], [], []
        ids: dict[int, list[int]] = {}
        base: dict[int, int] = {}
        for b in t.branches:
            # A child's first polyline node lies on its parent: the fork, not its own wood.
            nodes = range(len(b.nodes)) if b.parent is None else range(1, len(b.nodes))
            prev = -1
            if b.parent is not None:
                on = ids[b.parent]
                d = [float(np.linalg.norm(np.array(pos[i]) - b.nodes[0])) for i in on]
                prev = on[int(np.argmin(d))]
            mine = []
            for k in nodes:
                mine.append(len(pos))
                pos.append(b.nodes[k])
                radius.append(b.radii[k])
                parent.append(prev)
                order.append(b.order)
                branch.append(b.id)
                prev = mine[-1]
            ids[b.id] = mine
            base[b.id] = mine[0]
        wood = cls(
            np.array(pos), np.array(radius), np.array(parent), np.array(order), np.array(branch)
        )
        return wood, base

    @cached_property
    def children(self) -> list[list[int]]:
        out: list[list[int]] = [[] for _ in self.parent]
        for i, p in enumerate(self.parent.tolist()):
            if p >= 0:
                out[p].append(i)
        return out

    @cached_property
    def edge_length(self) -> np.ndarray:
        out = np.zeros(len(self.pos))
        has = self.parent >= 0
        out[has] = np.linalg.norm(self.pos[has] - self.pos[self.parent[has]], axis=1)
        return out

    @cached_property
    def edge_volume(self) -> np.ndarray:
        r1 = self.radius
        # A branch starts with its own thickness, not its parent's.
        along = (self.parent >= 0) & (self.branch == self.branch[self.parent])
        r0 = np.where(along, self.radius[self.parent], r1)
        return np.pi / 3 * self.edge_length * (r0 * r0 + r0 * r1 + r1 * r1)

    def subtree(self, node: int) -> np.ndarray:
        out, todo = [], [node]
        while todo:
            c = todo.pop()
            out.append(c)
            todo.extend(self.children[c])
        return np.array(sorted(out))

    def ancestors(self, node: int) -> list[int]:
        out = []
        p = int(self.parent[node])
        while p >= 0:
            out.append(p)
            p = int(self.parent[p])
        return out

    @cached_property
    def subtree_length(self) -> np.ndarray:
        """Length above each node, its own edge included."""
        out = self.edge_length.copy()
        for i in self._leaves_first:
            if self.parent[i] >= 0:
                out[self.parent[i]] += out[i]
        return out

    @cached_property
    def _leaves_first(self) -> list[int]:
        order, todo = [], [i for i, p in enumerate(self.parent.tolist()) if p < 0]
        while todo:
            c = todo.pop()
            order.append(c)
            todo.extend(self.children[c])
        return order[::-1]

    @cached_property
    def bases(self) -> list[int]:
        """First node of every arm of a fork (twigs do not make a fork)."""
        out = []
        for p, ch in enumerate(self.children):
            arms = [c for c in ch if self.subtree_length[c] >= ARM_MIN_M]
            if len(arms) >= 2:
                out += [c for c in arms if self.order[c] >= 1 and p >= 0]
        return sorted(out)

    @cached_property
    def _samples(self) -> tuple[np.ndarray, np.ndarray]:
        """Points every STEP_M along the edges and the node whose edge they are on."""
        pts, node = [], []
        for i, p in enumerate(self.parent.tolist()):
            if p < 0:
                continue
            n = max(1, round(float(self.edge_length[i]) / STEP_M))
            t = ((np.arange(n) + 0.5) / n)[:, None]
            pts.append(self.pos[p] * (1 - t) + self.pos[i] * t)
            node.append(np.full(n, i))
        if not pts:
            return np.zeros((0, 3)), np.zeros(0, int)
        return np.vstack(pts), np.concatenate(node)

    def scaffolds(self, removed: np.ndarray) -> int:
        return sum(1 for b in self.bases if self.order[self.parent[b]] == 0 and not removed[b])


@dataclass
class Candidate:
    node: int
    nodes: np.ndarray  # its subtree
    features: np.ndarray

    def value(self, name: str) -> float:
        return float(self.features[FEATURES.index(name)])


def candidates(wood: Wood, removed: np.ndarray | None = None) -> list[Candidate]:
    """The branches that could be cut, with their features; ``removed`` nodes are gone."""
    if len(wood.pos) == 0:
        return []
    gone = np.zeros(len(wood.pos), bool) if removed is None else removed
    pts, owner = wood._samples
    root = wood.pos[int(np.argmin(wood.parent))]
    axis = root[:2]
    left = ~gone
    tree_height = float(wood.pos[left, 2].max())
    crown_r = float(np.linalg.norm(wood.pos[left, :2] - axis, axis=1).max())
    tree_len = float(wood.edge_length[left].sum())
    tree_vol = float(wood.edge_volume[left].sum())
    scaffolds = wood.scaffolds(gone)
    out = []
    for b in wood.bases:
        if gone[b]:
            continue
        nodes = wood.subtree(b)
        nodes = nodes[~gone[nodes]]
        sub_len = float(wood.edge_length[nodes].sum())
        own = nodes[wood.branch[nodes] == wood.branch[b]]
        length = float(wood.edge_length[own].sum())
        if sub_len < MIN_LENGTH_M:
            continue
        fork = wood.pos[wood.parent[b]]
        tip = wood.pos[own[int(np.argmax(np.linalg.norm(wood.pos[own] - fork, axis=1)))]]
        d = tip - fork
        d = d / max(float(np.linalg.norm(d)), 1e-9)
        # Direction of the parent branch at the fork.
        g = wood.parent[wood.parent[b]]
        pd = fork - wood.pos[g] if g >= 0 else np.array([0.0, 0.0, 1.0])
        pd = pd / max(float(np.linalg.norm(pd)), 1e-9)
        out_vec = fork[:2] - axis
        dist = float(np.linalg.norm(out_vec))
        h = d[:2]
        inward = 0.0
        if dist > 0.1 and np.linalg.norm(h) > 1e-6:
            inward = float(-(h @ out_vec) / dist)
        in_sub = np.zeros(len(wood.pos), bool)
        in_sub[nodes] = True
        mine = in_sub[owner] & (np.linalg.norm(pts - fork, axis=1) > FORK_SKIP_M)
        other = ~in_sub[owner] & ~gone[owner]
        clearance, crowding = CLEARANCE_MAX_M, 0.0
        if mine.any() and other.any():
            dd = np.linalg.norm(pts[mine][:, None, :] - pts[other][None, :, :], axis=2)
            clearance = min(CLEARANCE_MAX_M, float(dd.min()))
            crowding = float((dd < CROWD_M).sum(axis=1).mean() * STEP_M)
        f = {
            "order": float(wood.order[b]),
            "base_diameter_m": float(2 * wood.radius[b]),
            "diameter_ratio": float(wood.radius[b] / max(wood.radius[wood.parent[b]], 1e-6)),
            "length_m": length,
            "subtree_length_m": sub_len,
            "volume_share": float(wood.edge_volume[nodes].sum()) / max(tree_vol, 1e-9),
            "base_height_m": float(fork[2]),
            "base_height_rel": float(fork[2]) / max(tree_height, 1e-6),
            "tip_height_m": float(tip[2]),
            "lowest_height_m": float(wood.pos[nodes, 2].min()),
            "axis_distance_m": dist,
            "elevation_deg": float(np.degrees(np.arcsin(np.clip(d[2], -1, 1)))),
            "inward": inward,
            "fork_angle_deg": float(np.degrees(np.arccos(np.clip(d @ pd, -1, 1)))),
            "clearance_m": clearance,
            "crowding": crowding,
            "tree_height_m": tree_height,
            "tree_crown_radius_m": crown_r,
            "tree_length_m": tree_len,
            "tree_scaffolds": float(scaffolds),
        }
        out.append(Candidate(b, nodes, np.array([f[k] for k in FEATURES])))
    return out
