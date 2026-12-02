import * as THREE from "three";
import { sceneOf, type AdviceTree } from "@/lib/pruning/advice";
import type { Decisions } from "@/lib/pruning/feedback";

// A tree's skeleton as tubes (trunk's foot at the origin, y up) with the
// suggested branches as their own meshes: red, yellow when looked at, gone when
// cut, grey when the pruner kept them.

export interface WoodStyle {
  // Standing wood over a real tree is see-through.
  opacity: number;
  // The standing wood is drawn (default); the worker's AR shows only the
  // suggested branches.
  skeleton?: boolean;
}

const WOOD = 0xd8c7a6;
const SUGGESTED = 0xe2483a;
const FOCUSED = 0xffcf4d;
const KEPT = 0x8d8a84;
const CUT = 0xff2d1f;
const MIN_TUBE_M = 0.008;
const MIN_SUGGESTED_M = 0.016;
// A suggestion behind the trunk as the camera sees it is drawn faint.
const BEHIND_OPACITY = 0.35;

export class TreeWood {
  readonly group = new THREE.Group();
  private readonly branches: { id: string; mesh: THREE.InstancedMesh; ring: THREE.Mesh }[] = [];

  constructor(
    readonly tree: AdviceTree,
    style: WoodStyle,
  ) {
    const standing = new THREE.MeshLambertMaterial({
      color: WOOD,
      emissive: 0x1c160e,
      transparent: style.opacity < 1,
      opacity: style.opacity,
      depthWrite: style.opacity >= 1,
    });
    if (style.skeleton !== false) this.group.add(tubes(tree, -1, standing, MIN_TUBE_M));
    tree.suggestions.forEach((s, i) => {
      const mesh = tubes(
        tree,
        i,
        new THREE.MeshLambertMaterial({ color: SUGGESTED, emissive: 0x5a0d08 }),
        MIN_SUGGESTED_M,
      );
      const ring = new THREE.Mesh(
        new THREE.SphereGeometry(Math.max(0.035, s.diameterMm / 1000), 12, 10),
        new THREE.MeshBasicMaterial({ color: CUT }),
      );
      ring.position.set(...sceneOf(...s.cutMm));
      mesh.userData.suggestion = s.id;
      ring.userData.suggestion = s.id;
      this.group.add(mesh, ring);
      this.branches.push({ id: s.id, mesh, ring });
    });
  }

  // Meshes that can be tapped.
  get targets(): THREE.Object3D[] {
    return this.branches.filter((b) => b.mesh.visible).flatMap((b) => [b.mesh, b.ring]);
  }

  // These suggestions faint, the others solid.
  setBehind(ids: ReadonlySet<string>) {
    for (const b of this.branches) {
      const opacity = ids.has(b.id) ? BEHIND_OPACITY : 1;
      for (const material of [b.mesh.material, b.ring.material] as THREE.Material[]) {
        if (material.opacity === opacity) continue;
        material.opacity = opacity;
        material.transparent = opacity < 1;
        material.depthWrite = opacity >= 1;
        material.needsUpdate = true;
      }
    }
  }

  update(focusId: string | null, decisions: Decisions) {
    for (const b of this.branches) {
      const decision = decisions[b.id];
      const focused = b.id === focusId;
      const color = focused ? FOCUSED : decision === "kept" ? KEPT : SUGGESTED;
      const material = b.mesh.material as THREE.MeshLambertMaterial;
      material.color.setHex(color);
      material.emissive.setHex(focused ? 0x6b4f00 : decision === "kept" ? 0x1a1a1a : 0x5a0d08);
      b.mesh.visible = decision !== "cut";
      b.ring.visible = decision !== "cut" && decision !== "kept";
    }
  }
}

function tubes(
  tree: AdviceTree,
  owner: number,
  material: THREE.Material,
  minRadius: number,
): THREE.InstancedMesh {
  const list = tree.segments.filter((s) => s[7] === owner);
  const mesh = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(1, 1, 1, 7, 1, true),
    material,
    list.length,
  );
  const up = new THREE.Vector3(0, 1, 0);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  list.forEach((s, n) => {
    const a = new THREE.Vector3(...sceneOf(s[0], s[1], s[2]));
    const b = new THREE.Vector3(...sceneOf(s[3], s[4], s[5]));
    const dir = b.clone().sub(a);
    const length = Math.max(dir.length(), 1e-4);
    q.setFromUnitVectors(up, dir.divideScalar(length));
    const r = Math.max(s[6] / 1000, minRadius);
    // A little longer than the piece: no gaps where it bends.
    m.compose(a.add(b).multiplyScalar(0.5), q, new THREE.Vector3(r, length + r * 0.9, r));
    mesh.setMatrixAt(n, m);
  });
  mesh.frustumCulled = false;
  return mesh;
}

export function addLight(scene: THREE.Scene) {
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7f6a, 2.2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.4);
  sun.position.set(3, 6, 2);
  scene.add(sun);
}
