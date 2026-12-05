"""OpenUSD export of a scene: ``usd/scene.usda`` (optional extra ``sim``: usd-core).

Written for Isaac Sim but not opened there yet (docs/simulasyon-sahneleri.md §13,
question 2). Physics uses UsdPhysics: a scene prim, mesh colliders (the ground as
the triangle mesh itself, crowns as convex hulls), cylinder trunks and one physics
material per surface class and state, bound to the ground for the scene's state.
Rolling resistance, roughness and sinkage are custom ``orchados:`` attributes on
the material: no USD physics engine applies them. Semantic labels follow Isaac's
``SemanticsAPI:Semantics`` convention (``semanticType`` "class", ``semanticData``
``ground`` / ``trunk`` / ``crown``). Tree prims are ``/World/Trees/<prim_name(id)>``.
"""

from __future__ import annotations

from pathlib import Path

from . import USD_DIR, USD_FILE
from .materials import SURFACE_STATES, Materials, SurfaceState
from .mesh import TriMesh, vertex_normals
from .scene import SceneManifest
from .sdf import CROWN_COLOR, GROUND_COLOR, TRUNK_COLOR

SEMANTICS_SCHEMA = "SemanticsAPI:Semantics"
PHYSICS_PURPOSE = "physics"  # material binding purpose read by UsdPhysics


def prim_name(tree_id: str) -> str:
    """USD prim name of a tree: ``tree_<id>`` with characters USD does not allow in a
    name (e.g. ``-``) replaced by ``_``; the real id is ``orchados:treeId``."""
    from pxr import Tf

    return Tf.MakeValidIdentifier(f"tree_{tree_id}")


def _label(prim, data: str) -> None:
    from pxr import Sdf

    prim.AddAppliedSchema(SEMANTICS_SCHEMA)
    prim.CreateAttribute("semantic:Semantics:params:semanticType", Sdf.ValueTypeNames.String).Set(
        "class"
    )
    prim.CreateAttribute("semantic:Semantics:params:semanticData", Sdf.ValueTypeNames.String).Set(
        data
    )


def _mesh(stage, path: str, mesh: TriMesh, color):
    from pxr import Gf, UsdGeom, Vt

    m = UsdGeom.Mesh.Define(stage, path)
    m.CreatePointsAttr(Vt.Vec3fArray.FromNumpy(mesh.vertices.astype("float32")))
    m.CreateFaceVertexCountsAttr(Vt.IntArray([3] * len(mesh.faces)))
    m.CreateFaceVertexIndicesAttr(Vt.IntArray(mesh.faces.reshape(-1).tolist()))
    m.CreateNormalsAttr(Vt.Vec3fArray.FromNumpy(vertex_normals(mesh).astype("float32")))
    m.SetNormalsInterpolation(UsdGeom.Tokens.vertex)
    m.CreateSubdivisionSchemeAttr(UsdGeom.Tokens.none)
    m.CreateDisplayColorAttr([Gf.Vec3f(*color)])
    lo, hi = mesh.vertices.min(0), mesh.vertices.max(0)
    m.CreateExtentAttr([Gf.Vec3f(*lo.tolist()), Gf.Vec3f(*hi.tolist())])
    return m


def write_usd(
    scene_dir: Path,
    scene: SceneManifest,
    ground: TriMesh,
    crowns: dict[str, TriMesh],
    materials: Materials,
    state: SurfaceState = "dry",
) -> Path:
    """Write usd/scene.usda; return its path."""
    from pxr import Gf, Sdf, Usd, UsdGeom, UsdPhysics, UsdShade

    path = Path(scene_dir) / USD_DIR / USD_FILE
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        path.unlink()
    stage = Usd.Stage.CreateNew(str(path))
    UsdGeom.SetStageUpAxis(stage, UsdGeom.Tokens.z)
    UsdGeom.SetStageMetersPerUnit(stage, 1.0)
    world = UsdGeom.Xform.Define(stage, "/World")
    stage.SetDefaultPrim(world.GetPrim())
    wp = world.GetPrim()
    wp.CreateAttribute("orchados:sceneId", Sdf.ValueTypeNames.String).Set(scene.scene_id)
    wp.CreateAttribute("orchados:method", Sdf.ValueTypeNames.String).Set(scene.method)
    wp.CreateAttribute("orchados:materialsVersion", Sdf.ValueTypeNames.String).Set(
        materials.version
    )
    wp.CreateAttribute("orchados:surfaceState", Sdf.ValueTypeNames.String).Set(state)

    ps = UsdPhysics.Scene.Define(stage, "/World/physicsScene")
    ps.CreateGravityDirectionAttr(Gf.Vec3f(0, 0, -1))
    ps.CreateGravityMagnitudeAttr(9.81)

    surface = scene.ground.surface_class
    UsdGeom.Scope.Define(stage, "/World/Materials")
    mats = {}
    for st in SURFACE_STATES:
        v = materials.values(surface, st)
        mat = UsdShade.Material.Define(stage, f"/World/Materials/{surface}_{st}")
        api = UsdPhysics.MaterialAPI.Apply(mat.GetPrim())
        api.CreateStaticFrictionAttr(v.mu)
        api.CreateDynamicFrictionAttr(v.mu)
        api.CreateRestitutionAttr(0.0)
        prim = mat.GetPrim()
        for name, value in (
            ("orchados:rollingResistance", v.rolling_resistance),
            ("orchados:roughnessRmsM", v.roughness_rms_m),
            ("orchados:sinkageM", v.sinkage_m),
            ("orchados:mu2", v.mu2),
        ):
            prim.CreateAttribute(name, Sdf.ValueTypeNames.Float).Set(value)
        prim.CreateAttribute("orchados:surfaceClass", Sdf.ValueTypeNames.String).Set(surface)
        prim.CreateAttribute("orchados:surfaceState", Sdf.ValueTypeNames.String).Set(st)
        mats[st] = mat

    g = _mesh(stage, "/World/Ground", ground, GROUND_COLOR)
    gp = g.GetPrim()
    UsdPhysics.CollisionAPI.Apply(gp)
    UsdPhysics.MeshCollisionAPI.Apply(gp).CreateApproximationAttr(UsdPhysics.Tokens.none)
    binding = UsdShade.MaterialBindingAPI.Apply(gp)
    binding.Bind(mats[state], UsdShade.Tokens.weakerThanDescendants, PHYSICS_PURPOSE)
    _label(gp, "ground")

    UsdGeom.Scope.Define(stage, "/World/Trees")
    for t in scene.trees:
        base = f"/World/Trees/{prim_name(t.tree_id)}"
        x = UsdGeom.Xform.Define(stage, base)
        x.AddTranslateOp().Set(Gf.Vec3d(t.x, t.y, t.z))
        tp = x.GetPrim()
        tp.CreateAttribute("orchados:treeId", Sdf.ValueTypeNames.String).Set(t.tree_id)
        if t.slot_code:
            tp.CreateAttribute("orchados:slotCode", Sdf.ValueTypeNames.String).Set(t.slot_code)
        tp.CreateAttribute("orchados:trunkSource", Sdf.ValueTypeNames.String).Set(t.trunk.source)
        cyl = UsdGeom.Cylinder.Define(stage, f"{base}/trunk")
        cyl.CreateAxisAttr(UsdGeom.Tokens.z)
        cyl.CreateRadiusAttr(t.trunk.radius_m)
        cyl.CreateHeightAttr(t.trunk.height_m)
        cyl.CreateDisplayColorAttr([Gf.Vec3f(*TRUNK_COLOR)])
        cyl.AddTranslateOp().Set(Gf.Vec3d(0, 0, t.trunk.height_m / 2))
        UsdPhysics.CollisionAPI.Apply(cyl.GetPrim())
        _label(cyl.GetPrim(), "trunk")
        _label_tree(cyl.GetPrim(), t.tree_id)
        mesh = crowns.get(t.tree_id)
        if t.crown is not None and mesh is not None:
            c = _mesh(stage, f"{base}/crown", mesh, CROWN_COLOR)
            cp = c.GetPrim()
            UsdPhysics.CollisionAPI.Apply(cp)
            UsdPhysics.MeshCollisionAPI.Apply(cp).CreateApproximationAttr(
                UsdPhysics.Tokens.convexHull
            )
            cp.CreateAttribute("orchados:crownKind", Sdf.ValueTypeNames.String).Set(t.crown.kind)
            _label(cp, "crown")
            _label_tree(cp, t.tree_id)
    stage.GetRootLayer().Save()
    return path


def _label_tree(prim, tree_id: str) -> None:
    from pxr import Sdf

    prim.CreateAttribute("orchados:treeId", Sdf.ValueTypeNames.String).Set(tree_id)
