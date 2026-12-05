from __future__ import annotations

import numpy as np

from orchados_pipeline.lidar.synthetic import make_plot
from orchados_pipeline.sim.ground import Heightmap, add_roughness, heightmap_from_cloud
from orchados_pipeline.sim.mesh import TriMesh, convex_hull, grid_mesh, read_obj, write_obj

SIZES = [["productive", "productive"], ["productive", "young"]]


def _normals(m: TriMesh) -> np.ndarray:
    a, b, c = (m.vertices[m.faces[:, i]] for i in range(3))
    return np.cross(b - a, c - a)


def test_heightmap_recovers_tilted_plane():
    plot = make_plot(SIZES, np.random.default_rng(1), leafy=True, slope=(0.05, -0.02))
    hm = heightmap_from_cloud(plot.points, cell_m=0.5)
    rng = np.random.default_rng(2)
    x = rng.uniform(-2.0, 10.0, 50)
    y = rng.uniform(-2.0, 10.0, 50)
    err = np.abs(hm.height_at(x, y) - (0.05 * x - 0.02 * y))
    assert err.max() < 0.1


def test_heightmap_fills_holes_under_crowns():
    plot = make_plot(SIZES, np.random.default_rng(3), leafy=True, slope=(0.05, -0.02))
    pts = plot.points
    plane = 0.05 * pts[:, 0] - 0.02 * pts[:, 1]
    ground = pts[:, 2] - plane < 0.3
    near = np.zeros(len(pts), dtype=bool)
    for e, n, _z in plot.true_centers.values():
        near |= np.hypot(pts[:, 0] - e, pts[:, 1] - n) < 2.0
    # Trunk and crown points stay; the ground under the crowns is gone.
    keep = ~(ground & near)
    hm = heightmap_from_cloud(pts[keep], cell_m=0.5)
    assert np.isfinite(hm.z).all()
    ny, nx = hm.z.shape
    xs = hm.x0 + np.arange(nx) * hm.cell_m
    ys = hm.y0 + np.arange(ny) * hm.cell_m
    gx, gy = np.meshgrid(xs, ys)
    assert np.abs(hm.z - (0.05 * gx - 0.02 * gy)).max() < 0.15


def test_grid_mesh_and_obj(tmp_path):
    z = np.arange(12, dtype=float).reshape(3, 4) * 0.01
    m = grid_mesh(z, 0.0, 0.0, 1.0)
    assert m.vertices.shape == (12, 3)
    assert m.faces.shape == (12, 3)
    assert (_normals(m)[:, 2] > 0).all()
    path = write_obj(m, tmp_path / "g.obj", name="ground")
    lines = path.read_text().splitlines()
    assert sum(1 for s in lines if s.startswith("v ")) == 12
    faces = [s for s in lines if s.startswith("f ")]
    assert len(faces) == 12
    idx = np.array([[int(w.split("/")[0]) for w in s.split()[1:]] for s in faces])
    assert idx.min() == 1 and idx.max() == 12
    assert "o ground" in lines
    assert sum(1 for s in lines if s.startswith("vn ")) == 12
    back = read_obj(path)
    assert np.allclose(back.vertices, m.vertices) and np.array_equal(back.faces, m.faces)


def test_convex_hull_box_and_degenerate():
    cube = np.array([[x, y, z] for x in (0, 1) for y in (0, 1) for z in (0, 1)], dtype=float)
    hull = convex_hull(cube)
    assert hull is not None
    assert len(hull.faces) == 12
    centroid = cube.mean(0)
    a = hull.vertices[hull.faces[:, 0]]
    assert (np.einsum("ij,ij->i", _normals(hull), a - centroid) > 0).all()
    assert convex_hull(cube[:3]) is None
    flat = np.array([[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0.5, 0.5, 0]], dtype=float)
    assert convex_hull(flat) is None


def test_add_roughness_rms():
    flat = Heightmap(np.zeros((40, 40)), 0.0, 0.0, 0.5)
    a = add_roughness(flat, rms_m=0.03, fine_cell_m=0.1, seed=4)
    assert a.cell_m == 0.1
    assert a.z.shape == (196, 196)  # nodes over the same 19.5 m
    rms = float(np.sqrt(np.mean(a.z**2)))
    assert abs(rms - 0.03) < 0.003
    b = add_roughness(flat, rms_m=0.03, fine_cell_m=0.1, seed=4)
    assert np.array_equal(a.z, b.z)
