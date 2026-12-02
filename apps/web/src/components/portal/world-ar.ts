import * as THREE from "three";
import type { WorldWeedCell } from "@/lib/satellite/weed";
import { WEED_COLORS } from "@/lib/satellite/weed";
import { arModel, clampSize, SIZE_STEP, TABLE_SIZE_M, tableScale } from "@/lib/world/ar";
import type { WorldCloud } from "@/lib/world/format";
import { groundAt, groundGrid } from "@/lib/world/geometry";
import { ArSession } from "./ar-session";

// The orchard on a table (İP21, docs/uydu-izleme.md §6.1), next to the 3D world
// (which stays as it is). A tap on a surface puts the cloud there. It is the
// measured cloud, scaled down, not a model.

export interface WorldArOptions {
  cloud: WorldCloud;
  weed: WorldWeedCell[];
  overlay: HTMLElement;
  onPlaced: () => void;
  onScale: (scale: number) => void;
  onEnd: () => void;
}

// The thickness of a point on the table (metres).
const POINT_M = 0.0016;

export class WorldAr {
  private readonly session: ArSession;
  private readonly model = new THREE.Group();
  private readonly extentM: number;
  private sizeM = TABLE_SIZE_M;

  constructor(private readonly options: WorldArOptions) {
    const model = arModel(options.cloud);
    if (!model) throw new Error("empty cloud");
    this.extentM = model.extentM;
    this.session = new ArSession({
      overlay: options.overlay,
      onTap: (point) => this.place(point),
      onEnd: options.onEnd,
    });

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
    this.session.scene.add(this.model);
  }

  async start() {
    await this.session.start();
    this.applySize();
  }

  turn(deg: number) {
    this.model.rotation.y -= (deg * Math.PI) / 180;
  }

  resize(direction: 1 | -1) {
    this.sizeM = clampSize(this.sizeM * (direction > 0 ? SIZE_STEP : 1 / SIZE_STEP));
    this.applySize();
  }

  stop() {
    this.session.stop();
  }

  private place(point: THREE.Vector3) {
    this.model.position.copy(point);
    const first = !this.model.visible;
    this.model.visible = true;
    if (first) this.options.onPlaced();
  }

  private applySize() {
    const scale = tableScale(this.extentM, this.sizeM);
    this.model.scale.setScalar(scale);
    this.options.onScale(scale);
  }
}
