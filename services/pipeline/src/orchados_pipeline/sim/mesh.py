"""Triangle meshes for scene export: OBJ writing, convex hulls, grid meshes, cylinders."""

from __future__ import annotations

import math
from dataclasses import dataclass
from pathlib import Path

import numpy as np


@dataclass
class TriMesh:
    vertices: np.ndarray  # (N, 3) float64
    faces: np.ndarray  # (M, 3) int64, counter-clockwise seen from outside

    def __post_init__(self) -> None:
        self.vertices = np.asarray(self.vertices, dtype=np.float64).reshape(-1, 3)
        self.faces = np.asarray(self.faces, dtype=np.int64).reshape(-1, 3)

    def translated(self, offset) -> TriMesh:
        return TriMesh(self.vertices + np.asarray(offset, dtype=np.float64), self.faces.copy())

    def normals(self) -> np.ndarray:
        """(M, 3) unnormalised face normals (right-hand rule)."""
        a, b, c = (self.vertices[self.faces[:, i]] for i in range(3))
        return np.cross(b - a, c - a)


def merge(meshes: list[TriMesh]) -> TriMesh:
    verts, faces, off = [], [], 0
    for m in meshes:
        verts.append(m.vertices)
        faces.append(m.faces + off)
        off += len(m.vertices)
    if not verts:
        return TriMesh(np.zeros((0, 3)), np.zeros((0, 3), dtype=np.int64))
    return TriMesh(np.vstack(verts), np.vstack(faces))


def vertex_normals(mesh: TriMesh) -> np.ndarray:
    """(N, 3) unit vertex normals: area-weighted mean of the adjacent face normals."""
    acc = np.zeros_like(mesh.vertices)
    fn = mesh.normals()
    for k in range(3):
        np.add.at(acc, mesh.faces[:, k], fn)
    norm = np.linalg.norm(acc, axis=1, keepdims=True)
    out = np.divide(acc, norm, out=np.zeros_like(acc), where=norm > 0)
    out[norm[:, 0] == 0] = (0.0, 0.0, 1.0)
    return out


def write_obj(
    mesh: TriMesh,
    path: Path,
    name: str | None = None,
    color: tuple[float, float, float] | None = None,
) -> Path:
    """Wavefront OBJ: ``o <name>``, vertices with 6 decimals, vertex normals, 1-based
    triangle faces (``f a//a b//b c//c``). Gazebo's DART/ODE collision needs the normals.
    With ``color`` a ``<stem>.mtl`` next to it gives the diffuse colour."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    name = name or path.stem
    lines = ["# orchadOS sim scene mesh"]
    if color is not None:
        mtl = path.with_suffix(".mtl")
        r, g, b = color
        mtl.write_text(
            f"newmtl {name}\nKa {r:.3f} {g:.3f} {b:.3f}\nKd {r:.3f} {g:.3f} {b:.3f}\n"
            "Ks 0.050 0.050 0.050\nNs 10\nd 1\nillum 2\n",
            encoding="ascii",
        )
        lines.append(f"mtllib {mtl.name}")
    lines.append(f"o {name}")
    lines += [f"v {x:.6f} {y:.6f} {z:.6f}" for x, y, z in mesh.vertices.tolist()]
    lines += [f"vn {x:.5f} {y:.5f} {z:.5f}" for x, y, z in vertex_normals(mesh).tolist()]
    if color is not None:
        lines.append(f"usemtl {name}")
    lines += [
        f"f {a + 1}//{a + 1} {b + 1}//{b + 1} {c + 1}//{c + 1}" for a, b, c in mesh.faces.tolist()
    ]
    path.write_text("\n".join(lines) + "\n", encoding="ascii")
    return path


def read_obj(path: Path) -> TriMesh:
    """The subset write_obj writes (v and triangle f lines; v/vt/vn indices tolerated)."""
    verts, faces = [], []
    for line in Path(path).read_text(encoding="ascii", errors="replace").splitlines():
        w = line.split()
        if not w:
            continue
        if w[0] == "v":
            verts.append([float(w[1]), float(w[2]), float(w[3])])
        elif w[0] == "f":
            idx = [int(t.split("/")[0]) - 1 for t in w[1:]]
            for k in range(1, len(idx) - 1):
                faces.append([idx[0], idx[k], idx[k + 1]])
    return TriMesh(np.array(verts).reshape(-1, 3), np.array(faces, dtype=np.int64).reshape(-1, 3))


def convex_hull(points: np.ndarray) -> TriMesh | None:
    """Convex hull with outward-facing triangles; None for < 4 points or a flat set."""
    from scipy.spatial import ConvexHull, QhullError

    pts = np.asarray(points, dtype=np.float64).reshape(-1, 3)
    if len(pts) < 4:
        return None
    centred = pts - pts.mean(0)
    if np.linalg.matrix_rank(centred, tol=1e-6) < 3:
        return None
    try:
        hull = ConvexHull(pts)
    except QhullError:
        return None
    used = np.unique(hull.simplices)
    remap = np.full(len(pts), -1, dtype=np.int64)
    remap[used] = np.arange(len(used))
    verts = pts[used]
    faces = remap[hull.simplices]
    # Orient every face away from the hull's interior.
    inside = verts.mean(0)
    m = TriMesh(verts, faces)
    flip = np.einsum("ij,ij->i", m.normals(), verts[faces[:, 0]] - inside) < 0
    faces[flip] = faces[flip][:, [0, 2, 1]]
    return TriMesh(verts, faces)


def grid_mesh(z: np.ndarray, x0: float, y0: float, cell_m: float) -> TriMesh:
    """A height grid as triangles: node (row j, col i) at (x0 + i*cell, y0 + j*cell, z[j, i]);
    two triangles per cell, counter-clockwise seen from +z."""
    z = np.asarray(z, dtype=np.float64)
    ny, nx = z.shape
    gx, gy = np.meshgrid(x0 + np.arange(nx) * cell_m, y0 + np.arange(ny) * cell_m)
    verts = np.column_stack([gx.ravel(), gy.ravel(), z.ravel()])
    jj, ii = np.meshgrid(np.arange(ny - 1), np.arange(nx - 1), indexing="ij")
    a = (jj * nx + ii).ravel()
    b, c, d = a + 1, a + nx + 1, a + nx
    faces = np.vstack([np.column_stack([a, b, c]), np.column_stack([a, c, d])])
    return TriMesh(verts, faces)


def cylinder(p0, p1, r0: float, r1: float | None = None, sides: int = 8) -> TriMesh | None:
    """A closed frustum from p0 (radius r0) to p1 (radius r1), ``sides`` faces around."""
    p0, p1 = np.asarray(p0, dtype=np.float64), np.asarray(p1, dtype=np.float64)
    r1 = r0 if r1 is None else r1
    axis = p1 - p0
    length = float(np.linalg.norm(axis))
    if length < 1e-6:
        return None
    u = axis / length
    helper = np.array([1.0, 0.0, 0.0]) if abs(u[0]) < 0.9 else np.array([0.0, 1.0, 0.0])
    e1 = np.cross(u, helper)
    e1 /= np.linalg.norm(e1)
    e2 = np.cross(u, e1)
    th = 2 * math.pi * np.arange(sides) / sides
    ring = np.cos(th)[:, None] * e1 + np.sin(th)[:, None] * e2
    verts = np.vstack([p0 + r0 * ring, p1 + r1 * ring, p0, p1])
    k = np.arange(sides)
    nxt = (k + 1) % sides
    c0, c1 = 2 * sides, 2 * sides + 1
    side_a = np.column_stack([k, nxt, nxt + sides])
    side_b = np.column_stack([k, nxt + sides, k + sides])
    cap0 = np.column_stack([np.full(sides, c0), nxt, k])
    cap1 = np.column_stack([np.full(sides, c1), k + sides, nxt + sides])
    faces = np.vstack([side_a, side_b, cap0, cap1])
    m = TriMesh(verts, faces)
    # e1 x e2 = u, so the side faces as built point outward; check once and flip if not.
    centre = (p0 + p1) / 2
    if float(np.einsum("ij,ij->i", m.normals(), verts[faces[:, 0]] - centre).sum()) < 0:
        m = TriMesh(verts, faces[:, [0, 2, 1]])
    return m
