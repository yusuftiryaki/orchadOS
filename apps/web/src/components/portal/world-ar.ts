import * as THREE from "three";
import type { WorldWeedCell } from "@/lib/satellite/weed";
import { WEED_COLORS } from "@/lib/satellite/weed";
import { arModel, clampSize, SIZE_STEP, TABLE_SIZE_M, tableScale } from "@/lib/world/ar";
import type { WorldCloud } from "@/lib/world/format";
import { groundAt, groundGrid } from "@/lib/world/geometry";

// The orchard on a table (İP21, docs/uydu-izleme.md §6): a WebXR immersive-ar
// session with its own renderer, next to the 3D world's (which stays as it
// is). A ring follows the surface under the phone; a tap puts the cloud there.
// It is the measured cloud, scaled down, not a model.

export interface WorldArOptions {
  cloud: WorldCloud;
  weed: WorldWeedCell[];
  // The element shown over the camera image (DOM overlay).
  overlay: HTMLElement;
  onPlaced: () => void;
  onScale: (scale: number) => void;
  onEnd: () => void;
}

// The thickness of a point on the table (metres).
const POINT_M = 0.0016;
const RETICLE_M = 0.06;

export class WorldAr {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera();
  private readonly model = new THREE.Group();
  private readonly reticle: THREE.Mesh;
  private readonly extentM: number;
  private hitSource: XRHitTestSource | null = null;
  private session: XRSession | null = null;
  private sizeM = TABLE_SIZE_M;
  private ended = false;

  constructor(private readonly options: WorldArOptions) {
    const model = arModel(options.cloud);
    if (!model) throw new Error("empty cloud");
    this.extentM = model.extentM;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.xr.enabled = true;
    this.renderer.xr.setReferenceSpaceType("local");

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(model.positions, 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(model.colors, 3, true));
    const points = new THREE.Points(
      geometry,
      new THREE.PointsMaterial({ size: POINT_M, vertexColors: true, sizeAttenuation: true }),
    );
    points.frustumCulled = false;
    this.model.add(points);
    const ground = options.weed.length
      ? groundGrid(options.cloud.enu, options.cloud.tree, options.cloud.count)
      : null;
    for (const cell of options.weed) {
      const quad = new THREE.Mesh(
        new THREE.PlaneGeometry(cell.sizeM, cell.sizeM),
        new THREE.MeshBasicMaterial({
          color: WEED_COLORS[cell.level],
          transparent: true,
          opacity: 0.4,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      quad.rotation.x = -Math.PI / 2;
      quad.position.set(
        cell.en[0] - model.centre[0],
        groundAt(ground!, cell.en[0], cell.en[1]) - model.centre[2] + 0.2,
        -(cell.en[1] - model.centre[1]),
      );
      this.model.add(quad);
    }
    this.model.visible = false;
    this.scene.add(this.model);

    this.reticle = new THREE.Mesh(
      new THREE.RingGeometry(RETICLE_M * 0.8, RETICLE_M, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
    );
    this.reticle.matrixAutoUpdate = false;
    this.reticle.visible = false;
    this.scene.add(this.reticle);
  }

  // Asks for the camera. Throws when the session cannot start.
  async start() {
    try {
      const session = await navigator.xr!.requestSession("immersive-ar", {
        requiredFeatures: ["hit-test"],
        optionalFeatures: ["dom-overlay"],
        domOverlay: { root: this.options.overlay },
      });
      this.session = session;
      if (this.ended) {
        await session.end();
        return;
      }
      session.addEventListener("end", this.onSessionEnd);
      session.addEventListener("select", this.onSelect);
      await this.renderer.xr.setSession(session);
      const viewer = await session.requestReferenceSpace("viewer");
      this.hitSource = (await session.requestHitTestSource?.({ space: viewer })) ?? null;
      if (!this.hitSource) throw new Error("no hit test");
      this.applySize();
      this.renderer.setAnimationLoop(this.onFrame);
    } catch (error) {
      this.stop();
      throw error;
    }
  }

  turn(deg: number) {
    this.model.rotation.y -= (deg * Math.PI) / 180;
  }

  resize(direction: 1 | -1) {
    this.sizeM = clampSize(this.sizeM * (direction > 0 ? SIZE_STEP : 1 / SIZE_STEP));
    this.applySize();
  }

  // Ends the session (onEnd is called once) and frees the renderer.
  stop() {
    const session = this.session;
    this.session = null;
    this.release();
    void session?.end().catch(() => {});
  }

  private readonly onSessionEnd = () => {
    this.session = null;
    this.release();
    this.options.onEnd();
  };

  // A tap on the surface under the ring puts the orchard there (or moves it).
  private readonly onSelect = () => {
    if (!this.reticle.visible) return;
    this.model.position.setFromMatrixPosition(this.reticle.matrix);
    const first = !this.model.visible;
    this.model.visible = true;
    if (first) this.options.onPlaced();
  };

  private readonly onFrame = (_time: number, frame?: XRFrame) => {
    const space = this.renderer.xr.getReferenceSpace();
    if (frame && space && this.hitSource) {
      const pose = frame.getHitTestResults(this.hitSource)[0]?.getPose(space);
      this.reticle.visible = !!pose;
      if (pose) this.reticle.matrix.fromArray(pose.transform.matrix);
    }
    this.renderer.render(this.scene, this.camera);
  };

  private applySize() {
    const scale = tableScale(this.extentM, this.sizeM);
    this.model.scale.setScalar(scale);
    this.options.onScale(scale);
  }

  private release() {
    if (this.ended) return;
    this.ended = true;
    this.renderer.setAnimationLoop(null);
    this.hitSource?.cancel();
    this.hitSource = null;
    this.scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      mesh.geometry?.dispose();
      (mesh.material as THREE.Material | undefined)?.dispose();
    });
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
