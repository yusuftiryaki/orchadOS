import type { CrownGuide } from "@/lib/portal/crown-guide";
import {
  decodeTreeBlock,
  decodeTreeChunk,
  parseTreeCloudsHeader,
  treeBlockRange,
  treeChunkRange,
  treeCloudsHeaderBytes,
  treeEntry,
  TreeCloudsError,
  type TreeCloudBlock,
  type TreeCloudEntry,
  type TreeCloudsHeader,
} from "./tree-clouds";
import { NO_TREE } from "./format";
import { treeBox, type V3 } from "./tree-focus";

// The single-tree viewer of the tree card (docs/3d-dunya.md §12, design
// docs/superpowers/specs/2026-12-04-tek-agac-design.md §3.4): the pure part.
// The progressive download of one tree from a tree clouds file (the first 8
// bytes, the header, then the tree's block, or its two chunks when the block
// is large), the fallback when the server ignores ranges, the tree's box in
// the viewer's frame, and the measurement lines. The file format and its
// math are tree-clouds.ts; the camera, slices and turntable are tree-focus.ts.

// A block larger than this comes in two steps: chunk 0 (the first quarter of
// the tree's points) is shown first, then chunk 1 (the rest and the context).
export const BIG_BLOCK_BYTES = 200 * 1024;

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

// One planned request: a byte range [start, end) of the file.
export type ByteRange = [number, number];

// What to fetch for a tree once the header is in: the whole block in one
// request, or chunk 0 then chunk 1. Null: the file has no block for the tree.
export function planTreeFetch(header: TreeCloudsHeader, treeId: string): ByteRange[] | null {
  const block = treeBlockRange(header, treeId);
  if (!block) return null;
  if (block[1] - block[0] <= BIG_BLOCK_BYTES) return [block];
  return [treeChunkRange(header, treeId, 0)!, treeChunkRange(header, treeId, 1)!];
}

export interface LoadedTree {
  header: TreeCloudsHeader;
  // Null: this scan has no points of the tree.
  block: TreeCloudBlock | null;
  // How the file came: "ranged" (206 answers), "whole" (a server that
  // ignores ranges answered 200 with the whole file).
  via: "ranged" | "whole";
}

export interface LoadTreeOptions {
  signal?: AbortSignal;
  fetch?: Fetch;
  // Chunk 0 of a large block, before the rest arrives.
  onPartial?: (block: TreeCloudBlock, header: TreeCloudsHeader) => void;
}

// Downloads one tree of a tree clouds file: 8 bytes (the magic and the
// header length), the header, then the tree's block (planTreeFetch). Any 200
// answer is the whole file: the rest is sliced from it, no more requests.
export async function loadTreeCloud(
  url: string,
  treeId: string,
  options: LoadTreeOptions = {},
): Promise<LoadedTree> {
  const f: Fetch = options.fetch ?? ((u, init) => fetch(u, init));
  const get = async ([start, end]: ByteRange) => {
    const res = await f(url, {
      signal: options.signal,
      headers: { Range: `bytes=${start}-${end - 1}` },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buffer = await res.arrayBuffer();
    if (res.status === 206 && buffer.byteLength !== end - start) {
      throw new TreeCloudsError(`range ${start}-${end - 1} came back ${buffer.byteLength} bytes`);
    }
    return { ranged: res.status === 206, buffer };
  };
  const whole = (buffer: ArrayBuffer): LoadedTree => fromWholeFile(buffer, treeId);

  const probe = await get([0, 8]);
  if (!probe.ranged) return whole(probe.buffer);
  const headerEnd = treeCloudsHeaderBytes(probe.buffer);
  const head = await get([0, headerEnd]);
  if (!head.ranged) return whole(head.buffer);
  const header = parseTreeCloudsHeader(head.buffer);
  const plan = planTreeFetch(header, treeId);
  const entry = treeEntry(header, treeId);
  if (!plan || !entry) return { header, block: null, via: "ranged" };

  if (plan.length === 1) {
    const r = await get(plan[0]);
    if (!r.ranged) return whole(r.buffer);
    return { header, block: decodeTreeBlock(entry, r.buffer, plan[0][0]), via: "ranged" };
  }
  const first = await get(plan[0]);
  if (!first.ranged) return whole(first.buffer);
  const chunk0 = decodeTreeChunk(entry, 0, first.buffer, plan[0][0]);
  if (options.signal?.aborted) throw new DOMException("aborted", "AbortError");
  options.onPartial?.(chunk0, header);
  const second = await get(plan[1]);
  if (!second.ranged) return whole(second.buffer);
  const chunk1 = decodeTreeChunk(entry, 1, second.buffer, plan[1][0]);
  return { header, block: joinChunks(entry, chunk0, chunk1), via: "ranged" };
}

// The tree from the whole file (a server that ignored the range).
export function fromWholeFile(buffer: ArrayBuffer, treeId: string): LoadedTree {
  const header = parseTreeCloudsHeader(buffer);
  const entry = treeEntry(header, treeId);
  return { header, block: entry ? decodeTreeBlock(entry, buffer, 0) : null, via: "whole" };
}

// The whole block from its two chunks (chunk 0: tree points; chunk 1: the
// rest of the tree's points, then the context), as decodeTreeBlock gives it.
export function joinChunks(
  entry: TreeCloudEntry,
  chunk0: TreeCloudBlock,
  chunk1: TreeCloudBlock,
): TreeCloudBlock {
  const n = chunk0.count + chunk1.count;
  const enu = new Float32Array(3 * n);
  const color = new Uint8Array(3 * n);
  enu.set(chunk0.enu);
  enu.set(chunk1.enu, chunk0.enu.length);
  color.set(chunk0.color);
  color.set(chunk1.color, chunk0.color.length);
  return {
    entry,
    count: n,
    pointCount: chunk0.pointCount + chunk1.pointCount,
    contextCount: chunk1.contextCount,
    enu,
    color,
  };
}

// The viewer works in the tree's own frame: metres east, north and up from
// the trunk at its ground (no large coordinates in the GPU's floats). The
// trunk is then [0, 0] and the ground 0 for tree-focus.ts.
export function toTreeFrame(block: TreeCloudBlock): Float32Array {
  const [te, tn] = block.entry.trunk;
  const g = block.entry.ground_z;
  const out = new Float32Array(block.enu.length);
  for (let i = 0; i < out.length; i += 3) {
    out[i] = block.enu[i] - te;
    out[i + 1] = block.enu[i + 1] - tn;
    out[i + 2] = block.enu[i + 2] - g;
  }
  return out;
}

// Per point: 1 for the tree's own points, 0 for the context (the shader dims
// the context to CONTEXT_SHARE).
export function ownFlags(block: Pick<TreeCloudBlock, "count" | "pointCount">): Float32Array {
  const out = new Float32Array(block.count);
  out.fill(1, 0, block.pointCount);
  return out;
}

// The box round the tree's own points in the tree frame (toTreeFrame), by
// tree-focus.ts treeBox over a tree index of 0 for the tree's points and
// "no tree" for the context; null without any of the tree's points.
export function ownBox(local: Float32Array, block: Pick<TreeCloudBlock, "count" | "pointCount">) {
  const index = new Uint16Array(block.count).fill(NO_TREE);
  index.fill(0, 0, block.pointCount);
  return treeBox(local, index, block.count, 0);
}

// Segments of a circle of radius r at height z round the trunk, as pairs of
// points (x0 y0 z0 x1 y1 z1 …), east, north, up.
export function ringSegments(r: number, z: number, segments = 48): number[] {
  const out: number[] = [];
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    out.push(r * Math.cos(a0), r * Math.sin(a0), z, r * Math.cos(a1), r * Math.sin(a1), z);
  }
  return out;
}

// Half length of the tick at the top of the height line, metres.
export const TOP_TICK_M = 0.25;
// The crown base ring is drawn a little inside the width ring.
export const BASE_RING_SHARE = 0.92;

export interface MeasureLines {
  // Solid segments in the tree frame: the height line from the ground at the
  // trunk to the top with a tick there, and the crown-width ring at the
  // bracket height (crown-guide.ts: mid crown, else a share of the height).
  solid: number[];
  // Dashed: the crown base ring, when measured.
  base: number[] | null;
  // Where the labels go: above the top, and at the east end of the ring.
  heightAt: V3;
  widthAt: V3;
}

// The visit's LiDAR crown measurements (crownGuide of its lidar_crown values)
// as lines in the tree frame, the same drawing as the 3D world's
// (world-scene.ts guideLines). Null without a guide (height and width).
export function measureLines(guide: CrownGuide | null): MeasureLines | null {
  if (!guide) return null;
  const r = guide.widthM / 2;
  const top = guide.topM;
  const solid = [0, 0, 0, 0, 0, top, -TOP_TICK_M, 0, top, TOP_TICK_M, 0, top];
  solid.push(...ringSegments(r, guide.bracketM));
  return {
    solid,
    base: guide.baseM === null ? null : ringSegments(r * BASE_RING_SHARE, guide.baseM),
    heightAt: [0, 0, top + 0.3],
    widthAt: [r, 0, guide.bracketM],
  };
}

// Azimuth (degrees clockwise from north) the camera looks along, from its
// position towards the target (both east, north, up).
export function viewAzimuth(camera: V3, target: V3): number {
  const de = target[0] - camera[0];
  const dn = target[1] - camera[1];
  if (de === 0 && dn === 0) return 0;
  return ((Math.atan2(de, dn) * 180) / Math.PI + 360) % 360;
}
