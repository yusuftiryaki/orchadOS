from __future__ import annotations

import pytest

from orchados_pipeline.sim.materials import default_materials

from .conftest import make_tiny_scene

pxr = pytest.importorskip("pxr")


def test_usd_stage(tmp_path):
    from pxr import Usd, UsdGeom, UsdPhysics, UsdShade

    from orchados_pipeline.sim.usd import PHYSICS_PURPOSE, prim_name, write_usd

    scene, ground, crowns = make_tiny_scene()
    mats = default_materials()
    path = write_usd(tmp_path, scene, ground["dry"], crowns, mats)
    assert path == tmp_path / "usd" / "scene.usda"
    stage = Usd.Stage.Open(str(path))
    assert UsdGeom.GetStageUpAxis(stage) == "Z"
    assert UsdGeom.GetStageMetersPerUnit(stage) == pytest.approx(1.0)
    assert stage.GetDefaultPrim().GetPath() == "/World"
    assert stage.GetPrimAtPath("/World/physicsScene").IsA(UsdPhysics.Scene)

    g = stage.GetPrimAtPath("/World/Ground")
    assert g.IsA(UsdGeom.Mesh)
    assert g.HasAPI(UsdPhysics.CollisionAPI) and g.HasAPI(UsdPhysics.MeshCollisionAPI)
    assert UsdPhysics.MeshCollisionAPI(g).GetApproximationAttr().Get() == "none"
    assert len(UsdGeom.Mesh(g).GetFaceVertexCountsAttr().Get()) == len(ground["dry"].faces)
    assert g.GetAttribute("semantic:Semantics:params:semanticData").Get() == "ground"

    mat_prim, _ = UsdShade.MaterialBindingAPI(g).ComputeBoundMaterial(PHYSICS_PURPOSE)
    assert mat_prim.GetPath() == "/World/Materials/kirac_tasli_dry"
    phys = UsdPhysics.MaterialAPI(mat_prim.GetPrim())
    want = mats.values("kirac_tasli", "dry")
    assert phys.GetStaticFrictionAttr().Get() == pytest.approx(want.mu)
    assert phys.GetDynamicFrictionAttr().Get() == pytest.approx(want.mu)
    rr = mat_prim.GetPrim().GetAttribute("orchados:rollingResistance").Get()
    assert rr == pytest.approx(want.rolling_resistance)
    wet = stage.GetPrimAtPath("/World/Materials/kirac_tasli_wet")
    assert UsdPhysics.MaterialAPI(wet).GetStaticFrictionAttr().Get() == pytest.approx(
        mats.values("kirac_tasli", "wet").mu
    )

    for t in scene.trees:
        tree = stage.GetPrimAtPath(f"/World/Trees/{prim_name(t.tree_id)}")
        assert tree.IsValid()
        assert tree.GetAttribute("orchados:treeId").Get() == t.tree_id
        trunk = stage.GetPrimAtPath(f"/World/Trees/{prim_name(t.tree_id)}/trunk")
        assert trunk.IsA(UsdGeom.Cylinder) and trunk.HasAPI(UsdPhysics.CollisionAPI)
        assert UsdGeom.Cylinder(trunk).GetRadiusAttr().Get() == pytest.approx(t.trunk.radius_m)
        crown = stage.GetPrimAtPath(f"/World/Trees/{prim_name(t.tree_id)}/crown")
        if t.crown is None:
            assert not crown.IsValid()
        else:
            assert crown.IsA(UsdGeom.Mesh)
            assert UsdPhysics.MeshCollisionAPI(crown).GetApproximationAttr().Get() == ("convexHull")
            assert crown.GetAttribute("semantic:Semantics:params:semanticData").Get() == "crown"
            assert crown.GetAttribute("semantic:Semantics:params:semanticType").Get() == "class"
        xf = UsdGeom.Xformable(tree).ComputeLocalToWorldTransform(Usd.TimeCode.Default())
        assert tuple(xf.ExtractTranslation()) == pytest.approx((t.x, t.y, t.z))


def test_prim_name_sanitizes_ids():
    from orchados_pipeline.sim.usd import prim_name

    assert prim_name("t-r1-p2") == "tree_t_r1_p2"
    assert prim_name("t1") == "tree_t1"


# Isaac Sim / PhysX expectations (docs/simulasyon-sahneleri.md §13, question 2).


def _stage(tmp_path, state="dry"):
    from pxr import Usd

    from orchados_pipeline.sim.usd import write_usd

    scene, ground, crowns = make_tiny_scene()
    path = write_usd(tmp_path, scene, ground[state], crowns, default_materials(), state=state)
    return scene, Usd.Stage.Open(str(path))


def test_usd_stage_units_and_physics_scene(tmp_path):
    from pxr import UsdPhysics

    _, stage = _stage(tmp_path)
    layer = stage.GetRootLayer()
    assert layer.pseudoRoot.HasInfo("kilogramsPerUnit")
    assert layer.pseudoRoot.GetInfo("kilogramsPerUnit") == pytest.approx(1.0)
    assert layer.pseudoRoot.GetInfo("metersPerUnit") == pytest.approx(1.0)
    scenes = [p for p in stage.Traverse() if p.IsA(UsdPhysics.Scene)]
    assert len(scenes) == 1
    ps = UsdPhysics.Scene(scenes[0])
    assert tuple(ps.GetGravityDirectionAttr().Get()) == (0, 0, -1)
    assert ps.GetGravityMagnitudeAttr().Get() == pytest.approx(9.81)
    # Everything in the scene is static: no rigid body, no mass.
    assert not [p for p in stage.Traverse() if p.HasAPI(UsdPhysics.RigidBodyAPI)]
    assert not [p for p in stage.Traverse() if p.HasAPI(UsdPhysics.MassAPI)]


def test_usd_meshes_are_valid_triangle_meshes(tmp_path):
    import numpy as np
    from pxr import UsdGeom

    _, stage = _stage(tmp_path)
    meshes = [p for p in stage.Traverse() if p.IsA(UsdGeom.Mesh)]
    assert {p.GetName() for p in meshes} == {"Ground", "crown"}
    for prim in meshes:
        m = UsdGeom.Mesh(prim)
        pts = np.array(m.GetPointsAttr().Get(), float)
        counts = np.array(m.GetFaceVertexCountsAttr().Get())
        idx = np.array(m.GetFaceVertexIndicesAttr().Get())
        assert np.isfinite(pts).all()
        assert (counts == 3).all() and idx.size == counts.sum()
        assert idx.min() >= 0 and idx.max() < len(pts)
        assert len(np.unique(idx)) == len(pts)  # no unused points
        f = idx.reshape(-1, 3)
        n = np.cross(pts[f[:, 1]] - pts[f[:, 0]], pts[f[:, 2]] - pts[f[:, 0]])
        assert (np.linalg.norm(n, axis=1) > 1e-9).all()  # no degenerate faces
        assert m.GetOrientationAttr().Get() == UsdGeom.Tokens.rightHanded
        ext = np.array(m.GetExtentAttr().Get())
        assert ext[0] == pytest.approx(pts.min(0), abs=1e-5)
        assert ext[1] == pytest.approx(pts.max(0), abs=1e-5)
        if prim.GetName() == "Ground":
            assert (n[:, 2] > 0).all()  # counter-clockwise seen from above: normals up
        else:
            centre = pts.mean(0)
            assert (np.einsum("ij,ij->i", n, pts[f].mean(1) - centre) > 0).all()  # outward


def test_usd_static_colliders(tmp_path):
    from pxr import UsdGeom, UsdPhysics

    scene, stage = _stage(tmp_path)
    gprims = [p for p in stage.Traverse() if p.IsA(UsdGeom.Gprim)]
    assert len(gprims) == 1 + len(scene.trees) + sum(t.crown is not None for t in scene.trees)
    for prim in gprims:
        assert prim.HasAPI(UsdPhysics.CollisionAPI), prim.GetPath()
        if prim.IsA(UsdGeom.Mesh):
            approx = UsdPhysics.MeshCollisionAPI(prim).GetApproximationAttr().Get()
            # PhysX: a static triangle mesh as is ("none"); a crown as a convex hull.
            assert approx == ("none" if prim.GetName() == "Ground" else "convexHull")
        else:
            assert prim.IsA(UsdGeom.Cylinder)
            cyl = UsdGeom.Cylinder(prim)
            r, h = cyl.GetRadiusAttr().Get(), cyl.GetHeightAttr().Get()
            # Unauthored, a cylinder's extent is the schema fallback [-1, 1]^3 (a 2 m box).
            assert cyl.GetExtentAttr().HasAuthoredValue()
            ext = cyl.GetExtentAttr().Get()
            assert tuple(ext[0]) == pytest.approx((-r, -r, -h / 2))
            assert tuple(ext[1]) == pytest.approx((r, r, h / 2))


@pytest.mark.parametrize("state", ["dry", "wet"])
def test_usd_physics_material_matches_state(tmp_path, state):
    from pxr import UsdPhysics, UsdShade

    from orchados_pipeline.sim.usd import PHYSICS_PURPOSE

    _, stage = _stage(tmp_path, state)
    g = stage.GetPrimAtPath("/World/Ground")
    rel = UsdShade.MaterialBindingAPI(g).GetDirectBindingRel(PHYSICS_PURPOSE)
    assert [str(t) for t in rel.GetTargets()] == [f"/World/Materials/kirac_tasli_{state}"]
    mat, _ = UsdShade.MaterialBindingAPI(g).ComputeBoundMaterial(PHYSICS_PURPOSE)
    phys = UsdPhysics.MaterialAPI(mat.GetPrim())
    want = default_materials().values("kirac_tasli", state)
    assert mat.GetPrim().HasAPI(UsdPhysics.MaterialAPI)
    assert phys.GetStaticFrictionAttr().Get() == pytest.approx(want.mu)
    assert phys.GetDynamicFrictionAttr().Get() == pytest.approx(want.mu)
    assert phys.GetRestitutionAttr().Get() == pytest.approx(0.0)
    assert stage.GetDefaultPrim().GetAttribute("orchados:surfaceState").Get() == state


def test_usd_branch_crown_keeps_its_triangle_mesh(tmp_path):
    from pxr import Usd, UsdPhysics

    from orchados_pipeline.sim.usd import prim_name, write_usd

    scene, ground, crowns = make_tiny_scene()
    t1 = scene.trees[0]
    branches = t1.model_copy(update={"crown": t1.crown.model_copy(update={"kind": "branches"})})
    scene = scene.model_copy(update={"trees": [branches, *scene.trees[1:]]})
    path = write_usd(tmp_path, scene, ground["dry"], crowns, default_materials())
    stage = Usd.Stage.Open(str(path))
    crown = stage.GetPrimAtPath(f"/World/Trees/{prim_name('t1')}/crown")
    # A convex hull would turn a leafless tree into a solid blob a robot cannot pass.
    assert UsdPhysics.MeshCollisionAPI(crown).GetApproximationAttr().Get() == "none"
    assert crown.GetAttribute("orchados:crownKind").Get() == "branches"


def test_usd_render_materials_and_lights(tmp_path):
    from pxr import Gf, Usd, UsdGeom, UsdLux, UsdShade

    from orchados_pipeline.sim.sun import sun_direction
    from orchados_pipeline.sim.usd import SKY_PATH, SUN_PATH

    scene, stage = _stage(tmp_path)
    for prim in stage.Traverse():
        if not prim.IsA(UsdGeom.Gprim):
            continue
        mat, _ = UsdShade.MaterialBindingAPI(prim).ComputeBoundMaterial()
        assert mat, prim.GetPath()
        shader = mat.ComputeSurfaceSource()[0]
        assert shader.GetIdAttr().Get() == "UsdPreviewSurface"
        assert shader.GetInput("diffuseColor").Get() is not None
    sun = stage.GetPrimAtPath(SUN_PATH)
    assert sun.IsA(UsdLux.DistantLight)
    xf = UsdGeom.Xformable(sun).ComputeLocalToWorldTransform(Usd.TimeCode.Default())
    shine = xf.TransformDir(Gf.Vec3d(0, 0, -1))  # a distant light shines along local -Z
    want = sun_direction(scene.sun.azimuth_deg, scene.sun.elevation_deg)
    assert tuple(shine) == pytest.approx(want, abs=1e-5)
    assert stage.GetPrimAtPath(SKY_PATH).IsA(UsdLux.DomeLight)


def test_usd_semantic_labels(tmp_path):
    from pxr import UsdGeom

    from orchados_pipeline.sim.usd import LABELS_ATTR, LABELS_SCHEMA, SEMANTICS_SCHEMA

    scene, stage = _stage(tmp_path)
    seen: dict[str, int] = {}
    for prim in stage.Traverse():
        if not prim.IsA(UsdGeom.Gprim):
            continue
        # Authored list: pxr drops SemanticsAPI from GetAppliedSchemas() since it is
        # registered only inside Isaac Sim, not in usd-core.
        schemas = prim.GetMetadata("apiSchemas").GetAddedOrExplicitItems()
        assert LABELS_SCHEMA in schemas and SEMANTICS_SCHEMA in schemas
        labels = list(prim.GetAttribute(LABELS_ATTR).Get())
        old = prim.GetAttribute("semantic:Semantics:params:semanticData").Get()
        assert len(labels) == 1 and labels[0] == old
        seen[old] = seen.get(old, 0) + 1
    assert seen == {"ground": 1, "trunk": len(scene.trees), "crown": 1}


def test_usd_names_assets_and_validators(tmp_path):
    from pxr import Sdf

    _, stage = _stage(tmp_path)
    for prim in stage.Traverse():
        assert Sdf.Path.IsValidIdentifier(prim.GetName())
        for a in prim.GetAttributes():
            if a.GetTypeName() == Sdf.ValueTypeNames.Asset:
                assert not a.HasAuthoredValue(), a.GetPath()  # self-contained file
    layer = stage.GetRootLayer()
    assert not layer.subLayerPaths and not layer.GetExternalReferences()
    validation = pytest.importorskip("pxr.UsdValidation")  # usdchecker's back end, USD 25.x+
    validators = validation.ValidationRegistry().GetOrLoadAllValidators()
    errors = validation.ValidationContext(validators).Validate(stage)
    assert [e.GetMessage() for e in errors] == []
