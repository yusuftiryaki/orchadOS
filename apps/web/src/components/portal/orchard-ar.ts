import * as THREE from "three";
import { toAr, treeInView, VIEW_M, type Alignment, type ArPoint } from "@/lib/world/orchard-ar";
import { ArSession, disposeTree } from "./ar-session";

// Standing in the orchard with the phone (İP21, docs/uydu-izleme.md §6.2): the
// trees of the map drawn over the camera image once two of them were touched.
// Labels with the code, a ring of the measured crown on the ground and a line of
// the measured height; nothing for what was not measured.

export interface OrchardArTree {
  id: string;
  code: string;
  en: [number, number];
  color: string;
  heightM: number | null;
  diameterM: number | null;
}

export interface OrchardArOptions {
  trees: OrchardArTree[];
  overlay: HTMLElement;
  onTap: (point: { x: number; y: number; z: number }) => void;
  onSurface: (found: boolean) => void;
  // The tree in the middle of the view changed.
  onFocus: (treeId: string | null) => void;
  // The phone's position, twice a second.
  onMove: (eye: ArPoint) => void;
  onEnd: () => void;
}

// Labels hang at eye height, so that they are in view near the trunk too.
const LABEL_M = 1.9;
const MOVE_MS = 500;

interface Drawn {
  tree: OrchardArTree;
  at: ArPoint;
  group: THREE.Group;
}

export class OrchardAr {
  private readonly session: ArSession;
  private readonly root = new THREE.Group();
  private readonly touches = new THREE.Group();
  private drawn: Drawn[] = [];
  private focus: string | null = null;
  private lastMove = 0;
  private readonly eye = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();

  constructor(private readonly options: OrchardArOptions) {
    this.session = new ArSession({
      overlay: options.overlay,
      onTap: (p) => options.onTap({ x: p.x, y: p.y, z: p.z }),
      onSurface: options.onSurface,
      onFrame: (camera) => this.step(camera),
      onEnd: options.onEnd,
    });
    this.session.scene.add(this.root, this.touches);
  }

  start() {
    return this.session.start();
  }

  stop() {
    this.session.stop();
  }

  // A post where a tree was touched.
  mark(point: { x: number; y: number; z: number }) {
    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.02, 1, 12).translate(0, 0.5, 0),
      new THREE.MeshBasicMaterial({ color: 0xffcf4d }),
    );
    post.position.set(point.x, point.y, point.z);
    this.touches.add(post);
  }

  clear() {
    this.clearTrees();
    disposeTree(this.touches);
    this.touches.clear();
  }

  // Draws the trees with this alignment on the ground at groundY.
  show(alignment: Alignment, groundY: number) {
    this.clearTrees();
    for (const tree of this.options.trees) {
      const at = toAr(alignment, tree.en);
      const group = new THREE.Group();
      group.position.set(at[0], groundY, at[1]);
      const color = new THREE.Color(tree.color);
      const label = labelSprite(tree.code, tree.color);
      label.position.y = LABEL_M;
      group.add(label);
      if (tree.diameterM) {
        const r = tree.diameterM / 2;
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(Math.max(0.05, r - 0.06), r, 48).rotateX(-Math.PI / 2),
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85 }),
        );
        ring.position.y = 0.03;
        group.add(ring);
      }
      if (tree.heightM) {
        const line = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(0, 0, 0),
            new THREE.Vector3(0, tree.heightM, 0),
          ]),
          new THREE.LineBasicMaterial({ color }),
        );
        group.add(line);
      }
      this.root.add(group);
      this.drawn.push({ tree, at, group });
    }
  }

  private clearTrees() {
    disposeTree(this.root);
    this.root.clear();
    this.drawn = [];
    this.setFocus(null);
  }

  private step(camera: THREE.Camera) {
    camera.getWorldPosition(this.eye);
    camera.getWorldDirection(this.dir);
    const eye: ArPoint = [this.eye.x, this.eye.z];
    for (const d of this.drawn) {
      d.group.visible = Math.hypot(d.at[0] - eye[0], d.at[1] - eye[1]) <= VIEW_M;
    }
    if (this.drawn.length > 0) {
      this.setFocus(
        treeInView(
          this.drawn.map((d) => ({ id: d.tree.id, at: d.at })),
          eye,
          [this.dir.x, this.dir.z],
        ),
      );
    }
    const now = performance.now();
    if (now - this.lastMove > MOVE_MS) {
      this.lastMove = now;
      this.options.onMove(eye);
    }
  }

  private setFocus(id: string | null) {
    if (id === this.focus) return;
    this.focus = id;
    this.options.onFocus(id);
  }
}

// The tree's code on a dark plate with its class colour, always facing the phone.
function labelSprite(text: string, color: string): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "rgba(0,0,0,0.72)";
    ctx.fillRect(0, 0, 256, 96);
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 20, 96);
    ctx.fillStyle = "#fff";
    ctx.font = "600 52px sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 36, 50, 210);
  }
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), depthTest: false }),
  );
  sprite.scale.set(0.64, 0.24, 1);
  return sprite;
}
