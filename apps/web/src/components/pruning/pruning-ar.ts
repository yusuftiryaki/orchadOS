import * as THREE from "three";
import { ArSession, disposeTree } from "@/components/portal/ar-session";
import { suggestionInView, suggestionPoints, type AdviceTree } from "@/lib/pruning/advice";
import type { Decisions } from "@/lib/pruning/feedback";
import type { Alignment } from "@/lib/world/orchard-ar";
import { addLight, TreeWood } from "./tree-wood";

// Suggested branches over the camera image (İP22): one synthetic tree put on
// the ground by a tap, or the trees around, aligned on two touched points.

export interface PruningArOptions {
  overlay: HTMLElement;
  onTap: (point: { x: number; y: number; z: number }) => void;
  onSurface: (found: boolean) => void;
  // The suggestion in the middle of the view (kept until another is).
  onFocus: (suggestionId: string) => void;
  onEnd: () => void;
}

const VIEW_M = 14;
const LOOK_MS = 150;
const THROUGH = 0.3;

export class PruningAr {
  private readonly session: ArSession;
  private readonly root = new THREE.Group();
  private readonly marks = new THREE.Group();
  private woods: { wood: TreeWood; points: Map<string, THREE.Vector3[]> }[] = [];
  private lastLook = 0;
  private focus: string | null = null;
  private decisions: Decisions = {};
  private holdUntil = 0;

  constructor(private readonly options: PruningArOptions) {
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

  // One tree on the tapped point, solid.
  place(tree: AdviceTree, at: { x: number; y: number; z: number }, scale: number) {
    this.clear();
    this.root.position.set(at.x, at.y, at.z);
    this.root.scale.setScalar(scale);
    this.add(tree, 1, [0, 0]);
  }

  // The trees of the orchard where the alignment puts them.
  align(trees: AdviceTree[], alignment: Alignment, groundY: number) {
    this.clear();
    this.root.position.set(alignment.tx, groundY, alignment.tz);
    this.root.rotation.y = alignment.yawRad;
    for (const tree of trees) this.add(tree, THROUGH, tree.en);
  }

  scale(value: number) {
    this.root.scale.setScalar(value);
  }

  // About a point (the tree that is worked on), or the root.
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

  // Where a tree stands now.
  footOf(treeId: string): { x: number; z: number } | null {
    const w = this.woods.find((x) => x.wood.tree.id === treeId);
    if (!w) return null;
    const v = w.wood.group.getWorldPosition(new THREE.Vector3());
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
    this.root.scale.setScalar(1);
    this.woods = [];
    this.focus = null;
  }

  // hold: chosen by a button, looking elsewhere does not change it at once.
  update(focusId: string | null, decisions: Decisions, hold = false) {
    if (hold) this.holdUntil = performance.now() + 4000;
    this.focus = focusId;
    this.decisions = decisions;
    for (const w of this.woods) w.wood.update(focusId, decisions);
  }

  private add(tree: AdviceTree, opacity: number, en: [number, number]) {
    const wood = new TreeWood(tree, { opacity });
    wood.group.position.set(en[0], 0, -en[1]);
    wood.update(this.focus, this.decisions);
    this.root.add(wood.group);
    const points = new Map(
      tree.suggestions.map((s, i) => [
        s.id,
        suggestionPoints(tree, i).map((p) => new THREE.Vector3(...p)),
      ]),
    );
    this.woods.push({ wood, points });
  }

  private readonly eye = new THREE.Vector3();
  private readonly looking = new THREE.Vector3();

  private step(camera: THREE.Camera) {
    camera.getWorldPosition(this.eye);
    camera.getWorldDirection(this.looking);
    const now = performance.now();
    if (now - this.lastLook < LOOK_MS || this.woods.length === 0) return;
    this.lastLook = now;
    const foot = new THREE.Vector3();
    const groups: { id: string; points: [number, number, number][] }[] = [];
    for (const w of this.woods) {
      w.wood.group.getWorldPosition(foot);
      w.wood.group.visible =
        Math.hypot(foot.x - this.eye.x, foot.z - this.eye.z) <= VIEW_M || this.woods.length === 1;
      if (!w.wood.group.visible) continue;
      for (const [id, list] of w.points) {
        if (this.decisions[id] === "cut") continue;
        groups.push({
          id,
          points: list.map((p) => w.wood.group.localToWorld(p.clone()).toArray()),
        });
      }
    }
    if (now < this.holdUntil) return;
    const id = suggestionInView(groups, {
      eye: this.eye.toArray(),
      dir: this.looking.toArray(),
    });
    if (id && id !== this.focus) this.options.onFocus(id);
  }
}
