import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  blockLayout,
  decodeTreeBlock,
  isTreePoint,
  parseTreeCloudsHeader,
  TREE_CLOUDS_SCHEMA,
  treeBlockRange,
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
      expect(stop - start).toBe(blockLayout(t.point_count + t.context_count).byteLength);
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

  it("refuses an unknown magic, schema or a block out of place", () => {
    const bytes = new Uint8Array(file.slice(0));
    bytes.set([0x4f, 0x57, 0x43, 0x31], 0); // OWC1
    expect(() => treeCloudsHeaderBytes(bytes.buffer)).toThrow(TreeCloudsError);
    expect(() => treeCloudsHeaderBytes(new ArrayBuffer(4))).toThrow(/too short/);

    const header = parseTreeCloudsHeader(file);
    const encode = (h: object) => {
      const text = new TextEncoder().encode(JSON.stringify(h));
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
    const entry = header.trees[1];
    expect(() => decodeTreeBlock(entry, file.slice(0, entry.offset))).toThrow(/out of bounds/);
  });
});
