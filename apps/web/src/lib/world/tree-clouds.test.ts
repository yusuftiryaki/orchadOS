import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  blockLength,
  chunkCounts,
  decodeTreeBlock,
  decodeTreeChunk,
  isTreePoint,
  MAX_TREE_CLOUDS_HEADER_BYTES,
  parseTreeCloudsHeader,
  TREE_CLOUDS_SCHEMA,
  treeBlockRange,
  treeChunkRange,
  treeCloudsHeaderBytes,
  TreeCloudsError,
  treeEntry,
} from "./tree-clouds";

// The shared fixture of the format: written by the pipeline's writer and checked
// there too (services/pipeline/tests/test_lidar_trees.py), synthetic.
const DATA = join(__dirname, "../../../../../services/pipeline/tests/data");
const toBuffer = (b: Buffer): ArrayBuffer =>
  b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
const file = toBuffer(readFileSync(join(DATA, "tree_clouds_sample.otc")));
interface Expected {
  byte_size: number;
  trees: {
    tree_id: string;
    point_count: number;
    context_count: number;
    first_position: number[];
    first_color: number[];
    first_context_position: number[];
    tree_min: number[];
    tree_max: number[];
  }[];
}
const expected: Expected = JSON.parse(readFileSync(join(DATA, "tree_clouds_sample.json"), "utf8"));

describe("tree clouds file", () => {
  it("reads the header from its first bytes", () => {
    expect(file.byteLength).toBe(expected.byte_size);
    const end = treeCloudsHeaderBytes(file.slice(0, 8));
    const header = parseTreeCloudsHeader(file.slice(0, end));
    expect(header.schema).toBe(TREE_CLOUDS_SCHEMA);
    expect(header.trees.map((t) => t.tree_id)).toEqual(expected.trees.map((t) => t.tree_id));
    expect(header.colorized).toBe(false);
    expect(JSON.stringify(header)).not.toMatch(/time|gps|utc/i);
  });

  it("finds a tree's block range; blocks are 4-byte aligned and back to back", () => {
    const header = parseTreeCloudsHeader(file);
    let end = 0;
    for (const t of header.trees) {
      const [start, stop] = treeBlockRange(header, t.tree_id)!;
      expect(start % 4).toBe(0);
      if (end) expect(start).toBe(end);
      expect(stop - start).toBe(blockLength(t.point_count, t.context_count));
      const [c0, c1] = [
        treeChunkRange(header, t.tree_id, 0)!,
        treeChunkRange(header, t.tree_id, 1)!,
      ];
      expect([c0[0], c0[1], c1[1]]).toEqual([start, c1[0], stop]);
      end = stop;
    }
    expect(end).toBe(file.byteLength);
    expect(treeBlockRange(header, "t-3")).toBeNull();
    expect(treeEntry(header, "t-3")).toBeNull();
  });

  it("decodes a block fetched alone, as the pipeline wrote it", () => {
    const header = parseTreeCloudsHeader(file);
    for (const want of expected.trees) {
      const entry = treeEntry(header, want.tree_id)!;
      const [start, stop] = treeBlockRange(header, want.tree_id)!;
      // A range request returns just the block: decode it with its offset as base.
      const block = decodeTreeBlock(entry, file.slice(start, stop), start);
      expect(block.pointCount).toBe(want.point_count);
      expect(block.contextCount).toBe(want.context_count);
      expect(block.count).toBe(want.point_count + want.context_count);
      expect(block.enu.length).toBe(3 * block.count);
      expect(block.color.length).toBe(3 * block.count);
      for (let k = 0; k < 3; k++) {
        expect(block.enu[k]).toBeCloseTo(want.first_position[k], 3);
        expect(block.enu[3 * block.pointCount + k]).toBeCloseTo(want.first_context_position[k], 3);
      }
      expect(Array.from(block.color.slice(0, 3))).toEqual(want.first_color);
      expect(isTreePoint(block, 0)).toBe(true);
      expect(isTreePoint(block, block.pointCount)).toBe(false);
      // The tree's own points span what the pipeline read.
      const lo = [Infinity, Infinity, Infinity];
      const hi = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < block.pointCount; i++) {
        for (let k = 0; k < 3; k++) {
          lo[k] = Math.min(lo[k], block.enu[3 * i + k]);
          hi[k] = Math.max(hi[k], block.enu[3 * i + k]);
        }
      }
      for (let k = 0; k < 3; k++) {
        expect(lo[k]).toBeCloseTo(want.tree_min[k], 3);
        expect(hi[k]).toBeCloseTo(want.tree_max[k], 3);
      }
      // From the whole file too.
      const whole = decodeTreeBlock(entry, file);
      expect(Array.from(whole.enu)).toEqual(Array.from(block.enu));
    }
  });

  it("decodes chunk 0 alone: the first quarter of the tree, with colours", () => {
    const header = parseTreeCloudsHeader(file);
    for (const want of expected.trees) {
      const entry = treeEntry(header, want.tree_id)!;
      const [c0n] = chunkCounts(want.point_count, want.context_count);
      expect(c0n).toBe(Math.ceil(want.point_count / 4));
      const [start, stop] = treeChunkRange(header, want.tree_id, 0)!;
      const chunk0 = decodeTreeChunk(entry, 0, file.slice(start, stop), start);
      expect(chunk0.count).toBe(c0n);
      expect(chunk0.pointCount).toBe(c0n);
      expect(chunk0.contextCount).toBe(0);
      expect(chunk0.color.length).toBe(3 * c0n);
      for (let k = 0; k < 3; k++) expect(chunk0.enu[k]).toBeCloseTo(want.first_position[k], 3);
      expect(Array.from(chunk0.color.slice(0, 3))).toEqual(want.first_color);

      // Chunk 0 + chunk 1 is the whole block.
      const [s1, e1] = treeChunkRange(header, want.tree_id, 1)!;
      const chunk1 = decodeTreeChunk(entry, 1, file.slice(s1, e1), s1);
      expect(chunk1.pointCount).toBe(want.point_count - c0n);
      expect(chunk1.contextCount).toBe(want.context_count);
      const whole = decodeTreeBlock(entry, file);
      expect([...chunk0.enu, ...chunk1.enu]).toEqual(Array.from(whole.enu));
      expect([...chunk0.color, ...chunk1.color]).toEqual(Array.from(whole.color));
      // Chunk 1 is not in chunk 0's bytes.
      expect(() => decodeTreeChunk(entry, 1, file.slice(start, stop), start)).toThrow(
        /out of bounds/,
      );
    }
  });

  it("refuses an unknown magic, schema or a block out of place", () => {
    const bytes = new Uint8Array(file.slice(0));
    bytes.set([0x4f, 0x57, 0x43, 0x31], 0); // OWC1
    expect(() => treeCloudsHeaderBytes(bytes.buffer)).toThrow(TreeCloudsError);
    expect(() => treeCloudsHeaderBytes(new ArrayBuffer(4))).toThrow(/too short/);
    // A header length past the cap (a damaged or hostile file) is refused
    // before anything that size is allocated.
    const long = new Uint8Array(file.slice(0, 8));
    new DataView(long.buffer).setUint32(4, MAX_TREE_CLOUDS_HEADER_BYTES + 1, true);
    expect(() => treeCloudsHeaderBytes(long.buffer)).toThrow(/too long/);
    new DataView(long.buffer).setUint32(4, MAX_TREE_CLOUDS_HEADER_BYTES, true);
    expect(treeCloudsHeaderBytes(long.buffer)).toBe(MAX_TREE_CLOUDS_HEADER_BYTES + 8);

    const header = parseTreeCloudsHeader(file);
    // Same header length as the file's (JSON padded with spaces), so the offsets
    // of the blocks still follow it.
    const hlen = treeCloudsHeaderBytes(file) - 8;
    const encode = (h: object) => {
      const text = new TextEncoder().encode(JSON.stringify(h).padEnd(hlen));
      const out = new Uint8Array(8 + text.length);
      out.set(new TextEncoder().encode("OTC1"));
      new DataView(out.buffer).setUint32(4, text.length, true);
      out.set(text, 8);
      return out.buffer;
    };
    expect(() =>
      parseTreeCloudsHeader(encode({ ...header, schema: "orchados.tree_clouds/2" })),
    ).toThrow(/unknown schema/);
    const moved = {
      ...header,
      trees: [{ ...header.trees[0], offset: header.trees[0].offset + 4 }],
    };
    expect(() => parseTreeCloudsHeader(encode(moved))).toThrow(/out of place/);
    const t0 = header.trees[0];
    expect(parseTreeCloudsHeader(encode(header)).trees.length).toBe(2);
    const badChunks = {
      ...header,
      trees: [
        { ...t0, chunks: [{ ...t0.chunks[0], count: t0.chunks[0].count + 1 }, t0.chunks[1]] },
      ],
    };
    expect(() => parseTreeCloudsHeader(encode(badChunks))).toThrow(/chunk 0 .* out of place/);
    // A block past the cap is refused before its place is even checked.
    const huge = { ...header, trees: [{ ...t0, point_count: 10_000_000 }] };
    expect(() => parseTreeCloudsHeader(encode(huge))).toThrow(/too long/);
    const entry = header.trees[1];
    expect(() => decodeTreeBlock(entry, file.slice(0, entry.offset))).toThrow(/out of bounds/);
  });
});
