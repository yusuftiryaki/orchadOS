import * as THREE from "three";

// A WebXR immersive-ar session with its own renderer and a hit test under the
// middle of the phone: the ring that follows surfaces, taps, the overlay, and
// freeing everything once. WorldAr (the orchard on a table) and OrchardAr
// (standing in the orchard) draw into its scene.

export interface ArSessionOptions {
  // The element shown over the camera image (DOM overlay).
  overlay: HTMLElement;
  // A tap while the ring is on a surface: where (AR metres).
  onTap: (point: THREE.Vector3) => void;
  // Every frame, with the camera's pose.
  onFrame?: (camera: THREE.Camera) => void;
  // The ring found or lost a surface.
  onSurface?: (found: boolean) => void;
  // The session ended by itself (the system's back button).
  onEnd: () => void;
}

const RETICLE_M = 0.06;

export class ArSession {
  readonly scene = new THREE.Scene();
  private readonly renderer: THREE.WebGLRenderer;
  private readonly camera = new THREE.PerspectiveCamera(60, 1, 0.05, 200);
  private readonly reticle: THREE.Mesh;
  private hitSource: XRHitTestSource | null = null;
  private session: XRSession | null = null;
  private surface = false;
  private ended = false;

  constructor(private readonly options: ArSessionOptions) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.xr.enabled = true;
    this.renderer.xr.setReferenceSpaceType("local");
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
      // Closed while the browser was asking.
      if (this.ended) {
        this.session = null;
        await session.end();
        return;
      }
      session.addEventListener("end", this.onSessionEnd);
      session.addEventListener("select", this.onSelect);
      await this.renderer.xr.setSession(session);
      const viewer = await session.requestReferenceSpace("viewer");
      this.hitSource = (await session.requestHitTestSource?.({ space: viewer })) ?? null;
      if (!this.hitSource) throw new Error("no hit test");
      this.renderer.setAnimationLoop(this.onFrame);
    } catch (error) {
      this.stop();
      throw error;
    }
  }

  // Ends the session and frees the renderer (onEnd is not called).
  stop() {
    const session = this.session;
    this.session = null;
    session?.removeEventListener("end", this.onSessionEnd);
    this.release();
    void session?.end().catch(() => {});
  }

  private readonly onSessionEnd = () => {
    this.session = null;
    this.release();
    this.options.onEnd();
  };

  private readonly onSelect = () => {
    if (!this.reticle.visible) return;
    this.options.onTap(new THREE.Vector3().setFromMatrixPosition(this.reticle.matrix));
  };

  private readonly onFrame = (_time: number, frame?: XRFrame) => {
    const space = this.renderer.xr.getReferenceSpace();
    if (frame && space && this.hitSource) {
      const pose = frame.getHitTestResults(this.hitSource)[0]?.getPose(space);
      this.reticle.visible = !!pose;
      if (pose) this.reticle.matrix.fromArray(pose.transform.matrix);
      if (this.surface !== !!pose) {
        this.surface = !!pose;
        this.options.onSurface?.(this.surface);
      }
    }
    this.renderer.render(this.scene, this.camera);
    this.options.onFrame?.(this.renderer.xr.getCamera());
  };

  private release() {
    if (this.ended) return;
    this.ended = true;
    this.renderer.setAnimationLoop(null);
    this.hitSource?.cancel();
    this.hitSource = null;
    disposeTree(this.scene);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

// Frees the geometries, materials and textures under an object.
export function disposeTree(root: THREE.Object3D) {
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    mesh.geometry?.dispose();
    const material = mesh.material as (THREE.Material & { map?: THREE.Texture | null }) | undefined;
    material?.map?.dispose();
    material?.dispose();
  });
}
