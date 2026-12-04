// Reader of the tree clouds file (docs/arayuzler.md, "Ağaç bulutları"; written
// by `orchados-pipeline lidar trees`; spec
// docs/superpowers/specs/2026-12-04-tek-agac-design.md §3.1). One little-endian
// file: "OTC1", a uint32 header length H, a UTF-8 JSON header, zero padding,
// then one block per tree at 4-byte aligned offsets, back to back. A viewer
// fetches the first 8 bytes, then the header, then one tree's block with a
// range request (treeBlockRange).

export const TREE_CLOUDS_SCHEMA = "orchados.tree_clouds/1";
export const TREE_CLOUDS_MAGIC = "OTC1";

export interface TreeCloudEntry {
  tree_id: string;
  // Byte range of the block in the file.
  offset: number;
  byte_length: number;
  // The tree's own points, then its context (ground and grass around it).
  point_count: number;
  context_count: number;
  // position = min + q * scale (the block's own bounding box), metres.
  quantization: { min: [number, number, number]; scale: [number, number, number] };
  // Trunk east/north and its ground height in the cloud frame, metres.
  trunk: [number, number];
  ground_z: number;
  // Horizontal radius around the trunk the context points come from, metres.
  context_radius_m?: number;
}

export interface TreeCloudsHeader {
  schema: string;
  session_id: string;
  parcel_id: string;
  // The local east/north/up frame of the positions (the world cloud's).
  origin_lat: number;
  origin_lon: number;
  origin_height_m: number;
  voxel_m: number;
  context_voxel_m: number;
  colorized: boolean;
  method: string;
  method_version: string;
  params_hash: string;
  registration_method: string;
  registration_version: string;
  trees: TreeCloudEntry[];
}

export interface TreeCloudBlock {
  entry: TreeCloudEntry;
  // Points in the block: the tree's first, then the context.
  count: number;
  pointCount: number;
  contextCount: number;
  // Local east, north, up in metres around the header's origin (x0 y0 z0 x1 …).
  enu: Float32Array;
  // sRGB, 3 bytes per point.
  color: Uint8Array;
}

export class TreeCloudsError extends Error {}

const align4 = (n: number) => (n + 3) & ~3;

// Offset of the colours within a block of n points, and the block's length.
export function blockLayout(n: number): { colorOffset: number; byteLength: number } {
  const colorOffset = align4(6 * n);
  return { colorOffset, byteLength: colorOffset + align4(3 * n) };
}

// Bytes the header needs: the magic, its length and the JSON (the blocks start
// after it). Needs the first 8 bytes of the file.
export function treeCloudsHeaderBytes(prefix: ArrayBuffer): number {
  if (prefix.byteLength < 8) throw new TreeCloudsError("file too short");
  const magic = String.fromCharCode(...new Uint8Array(prefix, 0, 4));
  if (magic !== TREE_CLOUDS_MAGIC) throw new TreeCloudsError(`unknown magic ${magic}`);
  return 8 + new DataView(prefix).getUint32(4, true);
}

const isTriple = (v: unknown): v is [number, number, number] =>
  Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);

// The header from the start of the file (at least treeCloudsHeaderBytes() long).
export function parseTreeCloudsHeader(prefix: ArrayBuffer): TreeCloudsHeader {
  const end = treeCloudsHeaderBytes(prefix);
  if (end > prefix.byteLength) throw new TreeCloudsError("header past the end");
  let header: TreeCloudsHeader;
  try {
    header = JSON.parse(new TextDecoder().decode(new Uint8Array(prefix, 8, end - 8)));
  } catch {
    throw new TreeCloudsError("header is not JSON");
  }
  if (header?.schema !== TREE_CLOUDS_SCHEMA) {
    throw new TreeCloudsError(`unknown schema ${String(header?.schema)}`);
  }
  if (!Array.isArray(header.trees)) throw new TreeCloudsError("no trees");
  let next = align4(end);
  for (const t of header.trees) {
    const counts = [t?.point_count, t?.context_count];
    if (typeof t?.tree_id !== "string" || !counts.every((c) => Number.isInteger(c) && c >= 0)) {
      throw new TreeCloudsError("bad tree entry");
    }
    const { byteLength } = blockLayout(t.point_count + t.context_count);
    if (t.offset !== next || t.byte_length !== byteLength) {
      throw new TreeCloudsError(`block of ${t.tree_id} out of place`);
    }
    if (!isTriple(t.quantization?.min) || !isTriple(t.quantization?.scale)) {
      throw new TreeCloudsError(`bad quantization of ${t.tree_id}`);
    }
    next += byteLength;
  }
  return header;
}

export function treeEntry(header: TreeCloudsHeader, treeId: string): TreeCloudEntry | null {
  return header.trees.find((t) => t.tree_id === treeId) ?? null;
}

// Byte range [start, end) of a tree's block, for an HTTP range request; null
// when the file has no block for the tree (no points in this scan).
export function treeBlockRange(header: TreeCloudsHeader, treeId: string): [number, number] | null {
  const t = treeEntry(header, treeId);
  return t ? [t.offset, t.offset + t.byte_length] : null;
}

// A tree's block from `bytes`, which hold the file from offset `base` (0 for
// the whole file, the block's offset for a ranged fetch of the block).
export function decodeTreeBlock(
  entry: TreeCloudEntry,
  bytes: ArrayBuffer,
  base = 0,
): TreeCloudBlock {
  const n = entry.point_count + entry.context_count;
  const { colorOffset, byteLength } = blockLayout(n);
  const at = entry.offset - base;
  if (at < 0 || at + byteLength > bytes.byteLength) {
    throw new TreeCloudsError(`block of ${entry.tree_id} out of bounds`);
  }
  const q = new Uint16Array(bytes.slice(at, at + 6 * n));
  const color = new Uint8Array(bytes.slice(at + colorOffset, at + colorOffset + 3 * n));
  const { min, scale } = entry.quantization;
  const enu = new Float32Array(3 * n);
  for (let i = 0; i < 3 * n; i += 3) {
    enu[i] = min[0] + q[i] * scale[0];
    enu[i + 1] = min[1] + q[i + 1] * scale[1];
    enu[i + 2] = min[2] + q[i + 2] * scale[2];
  }
  return {
    entry,
    count: n,
    pointCount: entry.point_count,
    contextCount: entry.context_count,
    enu,
    color,
  };
}

// Whether point i of a block is the tree's own (else context).
export function isTreePoint(block: TreeCloudBlock, i: number): boolean {
  return i < block.pointCount;
}
