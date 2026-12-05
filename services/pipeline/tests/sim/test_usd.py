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
