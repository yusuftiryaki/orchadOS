import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { disposeTree } from "@/components/portal/ar-session";
import { treeSize, type AdviceTree } from "@/lib/pruning/advice";
import type { Decisions } from "@/lib/pruning/feedback";
import { addLight, TreeWood } from "./tree-wood";

// One tree turned by hand, without AR: what every device can show.

const TAP_PX = 6;

export class TreeScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  private readonly controls: OrbitControls;
  private readonly resize: ResizeObserver;
  private wood: TreeWood | null = null;
  private down: { x: number; y: number } | null = null;

  // Throws without WebGL. Without onPick a tap does nothing (the worker's
  // link only looks).
  constructor(
    private readonly host: HTMLElement,
    private readonly onPick?: (suggestionId: string) => void,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    const canvas = this.renderer.domElement;
    canvas.style.touchAction = "none";
    host.append(canvas);
    addLight(this.scene);
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(6, 48).rotateX(-Math.PI / 2),
      new THREE.MeshLambertMaterial({ color: 0xeadbcb }),
    );
    ground.position.y = -0.01;
    this.scene.add(ground);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enablePan = false;
    this.controls.maxPolarAngle = Math.PI * 0.52;
    this.controls.addEventListener("change", this.render);
    canvas.addEventListener("pointerdown", this.onDown);
    canvas.addEventListener("pointerup", this.onUp);
    this.resize = new ResizeObserver(this.onResize);
    this.resize.observe(host);
    this.onResize();
  }

  show(tree: AdviceTree) {
    if (this.wood?.tree.id === tree.id) return;
    this.drop();
    this.wood = new TreeWood(tree, { opacity: 1 });
    this.scene.add(this.wood.group);
    const { heightM, radiusM } = treeSize(tree);
    // Far enough to see the crown's whole width, also on a narrow screen.
    const reach = Math.max(heightM, (radiusM * 2.5) / Math.min(1, this.camera.aspect));
    this.controls.target.set(0, heightM * 0.5, 0);
    this.camera.position.set(reach * 0.75, heightM * 0.75, reach * 1.15);
    this.controls.minDistance = 1;
    this.controls.maxDistance = reach * 4;
    this.controls.update();
    this.render();
  }

  update(focusId: string | null, decisions: Decisions) {
    this.wood?.update(focusId, decisions);
    this.render();
  }

  dispose() {
    this.resize.disconnect();
    this.controls.dispose();
    disposeTree(this.scene);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  private drop() {
    if (!this.wood) return;
    this.scene.remove(this.wood.group);
    disposeTree(this.wood.group);
    this.wood = null;
  }

  private readonly render = () => this.renderer.render(this.scene, this.camera);

  private readonly onResize = () => {
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.render();
  };

  private readonly onDown = (e: PointerEvent) => {
    this.down = { x: e.clientX, y: e.clientY };
  };

  private readonly onUp = (e: PointerEvent) => {
    const from = this.down;
    this.down = null;
    if (!this.onPick || !from || !this.wood) return;
    if (Math.hypot(e.clientX - from.x, e.clientY - from.y) > TAP_PX) return;
    const box = this.renderer.domElement.getBoundingClientRect();
    const at = new THREE.Vector2(
      ((e.clientX - box.left) / box.width) * 2 - 1,
      1 - ((e.clientY - box.top) / box.height) * 2,
    );
    const ray = new THREE.Raycaster();
    ray.setFromCamera(at, this.camera);
    const hit = ray.intersectObjects(this.wood.targets, false)[0];
    if (hit) this.onPick(String(hit.object.userData.suggestion));
  };
}
