import * as THREE from "three";
import { ArSession, disposeTree } from "@/components/portal/ar-session";
import { pruningLinkText } from "@/lib/i18n/messages/pruning-link";
import { sceneOf } from "@/lib/pruning/advice";
import { behindTrunk, toAdviceTree, type LinkTree } from "@/lib/pruning/link";
import { treeInView, type Alignment, type ArPoint } from "@/lib/world/orchard-ar";
import { addLight, TreeWood } from "./tree-wood";

// The worker's AR (İP22, docs/superpowers/specs/2026-12-02-budama-usta-baglantisi-design.md
// §3): the parcel's trees where the alignment puts them, only the suggested
// branches and their cut rings, a label at eye height, the tree in the middle
// of the view picked out. Each tree stands on its own ground: the height of
// the touch at its foot, else the latest touch's.

export interface LinkArOptions {
  overlay: HTMLElement;
  onTap: (point: { x: number; y: number; z: number }) => void;
  onSurface: (found: boolean) => void;
  // The tree in the middle of the view (null: none).
  onFocusTree: (treeId: string | null) => void;
  onEnd: () => void;
}

// A tree without advice (not measured): only its label, where the inventory
// puts it in the bundle's frame.
export interface BareTree {
  treeId: string;
  code: string;
  footEn: [number, number];
}

const VIEW_M = 15;
const LOOK_MS = 150;
const LABEL_M = 1.9;
const LABEL_W_M = 0.6;

interface Placed {
  id: string;
  group: THREE.Group;
  label: THREE.Sprite;
  wood: TreeWood | null;
  // Cut points in the tree's own frame.
  cuts: { id: string; at: THREE.Vector3 }[];
  behind: string;
}

export class LinkAr {
  private readonly session: ArSession;
  private readonly root = new THREE.Group();
  private readonly marks = new THREE.Group();
  private placed: Placed[] = [];
  private readonly ground = new Map<string, number>();
  private groundY = 0;
  private lastLook = 0;
  private focus: string | null = null;
  private readonly eye = new THREE.Vector3();
  private readonly looking = new THREE.Vector3();

  constructor(private readonly options: LinkArOptions) {
    this.session = new ArSession({
      overlay: options.overlay,
      onTap: (p) => options.onTap({ x: p.x, y: p.y, z: p.z }),
      onSurface: options.onSurface,
      onFrame: (camera) => this.step(camera),
      onEnd: options.onEnd,
    });
    addLight(this.session.scene);
    this.session.scene.add(this.root, this.marks);
  }

  start() {
    return this.session.start();
  }

  stop() {
    this.session.stop();
  }

  // All trees, built once; groundY is where trees not yet touched stand.
  show(trees: LinkTree[], a: Alignment, groundY: number, bare: BareTree[] = []) {
    this.clear();
    for (const t of trees) {
      const wood = new TreeWood(toAdviceTree(t), { opacity: 1, skeleton: false });
      this.add(
        t.treeId,
        t.footEn,
        label(t.code, pruningLinkText.cuts(t.cuts.length)),
        wood,
        t.cuts.map((c) => ({ id: c.id, at: new THREE.Vector3(...sceneOf(...c.cutMm)) })),
      );
    }
    for (const t of bare) {
      this.add(t.treeId, t.footEn, label(t.code, pruningLinkText.ar.noAdviceLabel), null, []);
    }
    this.move(a, groundY);
  }

  // The root's transform only (no rebuild). With a tree, groundY is that
  // tree's own ground (the touch at its foot); without, the ground of the
  // trees not touched yet.
  move(a: Alignment, groundY: number, treeId?: string) {
    this.root.position.set(a.tx, 0, a.tz);
    this.root.rotation.set(0, a.yawRad, 0);
    if (treeId) this.ground.set(treeId, groundY);
    this.groundY = groundY;
    for (const p of this.placed) p.group.position.y = this.ground.get(p.id) ?? this.groundY;
  }

  // The alignment the trees are drawn with now (after turns and nudges).
  alignment(): Alignment {
    return {
      yawRad: this.root.rotation.y,
      tx: this.root.position.x,
      tz: this.root.position.z,
      residualM: 0,
    };
  }

  // About a point (the anchored tree's foot), or the root.
  turn(rad: number, about?: { x: number; z: number }) {
    if (about) {
      const p = new THREE.Vector3(
        this.root.position.x - about.x,
        0,
        this.root.position.z - about.z,
      );
      p.applyAxisAngle(new THREE.Vector3(0, 1, 0), rad);
      this.root.position.x = about.x + p.x;
      this.root.position.z = about.z + p.z;
    }
    this.root.rotation.y += rad;
  }

  // Sideways and away as the phone sees it, metres.
  nudge(right: number, away: number) {
    const dir = new THREE.Vector3(this.looking.x, 0, this.looking.z);
    if (dir.lengthSq() < 1e-6) return;
    dir.normalize();
    this.root.position.addScaledVector(dir, away);
    this.root.position.x += -dir.z * right;
    this.root.position.z += dir.x * right;
  }

  // Where a tree's foot stands now (AR metres).
  footOf(treeId: string): { x: number; z: number } | null {
    const p = this.placed.find((x) => x.id === treeId);
    if (!p) return null;
    const v = p.group.getWorldPosition(new THREE.Vector3());
    return { x: v.x, z: v.z };
  }

  mark(point: { x: number; y: number; z: number }) {
    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.02, 1, 12).translate(0, 0.5, 0),
      new THREE.MeshBasicMaterial({ color: 0xffcf4d }),
    );
    post.position.set(point.x, point.y, point.z);
    this.marks.add(post);
  }

  clearMarks() {
    disposeTree(this.marks);
    this.marks.clear();
  }

  clear() {
    disposeTree(this.root);
    this.root.clear();
    this.root.position.set(0, 0, 0);
    this.root.rotation.set(0, 0, 0);
    this.placed = [];
    this.ground.clear();
    this.focus = null;
  }

  private add(
    id: string,
    footEn: [number, number],
    sprite: THREE.Sprite,
    wood: TreeWood | null,
    cuts: Placed["cuts"],
  ) {
    const group = new THREE.Group();
    group.position.set(footEn[0], 0, -footEn[1]);
    if (wood) group.add(wood.group);
    sprite.position.y = LABEL_M;
    group.add(sprite);
    this.root.add(group);
    this.placed.push({ id, group, label: sprite, wood, cuts, behind: "" });
  }

  private step(camera: THREE.Camera) {
    camera.getWorldPosition(this.eye);
    camera.getWorldDirection(this.looking);
    const now = performance.now();
    if (now - this.lastLook < LOOK_MS || this.placed.length === 0) return;
    this.lastLook = now;
    const eye: ArPoint = [this.eye.x, this.eye.z];
    const foot = new THREE.Vector3();
    const point = new THREE.Vector3();
    const near: { id: string; at: ArPoint }[] = [];
    for (const p of this.placed) {
      p.group.getWorldPosition(foot);
      const at: ArPoint = [foot.x, foot.z];
      p.group.visible = Math.hypot(at[0] - eye[0], at[1] - eye[1]) <= VIEW_M;
      if (!p.group.visible) continue;
      near.push({ id: p.id, at });
      if (!p.wood) continue;
      const behind = new Set<string>();
      for (const c of p.cuts) {
        p.group.localToWorld(point.copy(c.at));
        if (behindTrunk(eye, at, [point.x, point.z])) behind.add(c.id);
      }
      const key = [...behind].join(",");
      if (key !== p.behind) {
        p.behind = key;
        p.wood.setBehind(behind);
      }
    }
    const id = treeInView(near, eye, [this.looking.x, this.looking.z], VIEW_M);
    if (id === this.focus) return;
    this.focus = id;
    for (const p of this.placed) {
      const focused = p.id === id;
      p.label.material.opacity = focused ? 1 : 0.6;
      p.label.scale.setScalar(focused ? 1.25 : 1).multiply(p.label.userData.size);
    }
    this.options.onFocusTree(id);
  }
}

// A label at eye height: the code and the number of cuts, on a dark plate.
function label(code: string, line: string): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "rgba(0,0,0,0.72)";
    ctx.beginPath();
    ctx.roundRect(4, 4, 248, 120, 18);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.font = "600 52px sans-serif";
    ctx.fillText(code, 128, 58);
    ctx.font = "40px sans-serif";
    ctx.fillStyle = "#ffcf4d";
    ctx.fillText(line, 128, 106);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: texture, transparent: true, opacity: 0.6, depthTest: false }),
  );
  const size = new THREE.Vector3(LABEL_W_M, LABEL_W_M / 2, 1);
  sprite.userData.size = size;
  sprite.scale.copy(size);
  return sprite;
}
