import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { crownGuide } from "@/lib/portal/crown-guide";
import {
  chunkCounts,
  chunkLayout,
  decodeTreeBlock,
  parseTreeCloudsHeader,
  TREE_CLOUDS_SCHEMA,
} from "./tree-clouds";
import { sliceRange } from "./tree-focus";
import {
  BASE_RING_SHARE,
  BIG_BLOCK_BYTES,
  joinChunks,
  loadTreeCloud,
  measureLines,
  ownBox,
  ownFlags,
  planTreeFetch,
  ringSegments,
  toTreeFrame,
  TOP_TICK_M,
  viewAzimuth,
} from "./tree-viewer";

// The tree card's 3D (docs/3d-dunya.md §12): range planning and the 200
// fallback, the tree frame, the box and the measurement lines.

const DATA = join(__dirname, "../../../../../services/pipeline/tests/data");
const toBuffer = (b: Buffer): ArrayBuffer =>
  b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
const sample = toBuffer(readFileSync(join(DATA, "tree_clouds_sample.otc")));

const align4 = (n: number) => (n + 3) & ~3;

// A synthetic file in the format (docs/arayuzler.md "Ağaç bulutları") with
// one tree of `points` points and `context` context points, for blocks
// larger than the shared sample's: positions on a 1 cm grid, colour by index.
function bigFile(points: number, context: number, treeId = "big-1"): ArrayBuffer {
  const [c0, c1] = chunkCounts(points, context);
  const l0 = chunkLayout(c0).byteLength;
  const l1 = chunkLayout(c1).byteLength;
  const entry = (offset: number) => ({
    tree_id: treeId,
    offset,
    byte_length: l0 + l1,
    point_count: points,
    context_count: context,
    chunks: [
      { offset, byte_length: l0, count: c0 },
      { offset: offset + l0, byte_length: l1, count: c1 },
    ],
    quantization: { min: [10, 20, 100], scale: [0.01, 0.01, 0.01] },
    trunk: [11, 21],
    ground_z: 100,
  });
  const headerOf = (offset: number) =>
    new TextEncoder().encode(
      JSON.stringify({
        schema: TREE_CLOUDS_SCHEMA,
        session_id: "s",
        parcel_id: "p",
        origin_lat: 0,
        origin_lon: 0,
        origin_height_m: 0,
        voxel_m: 0.015,
        context_voxel_m: 0.04,
        colorized: true,
        method: "lidar_trees",
        method_version: "test",
        params_hash: "x",
        registration_method: "fake",
        registration_version: "0",
        trees: [entry(offset)],
      }),
    );
  // The offset depends on the header's length, which holds the offset.
  let offset = 0;
  let json = headerOf(offset);
  for (let i = 0; i < 3; i++) {
    offset = align4(8 + json.length);
    json = headerOf(offset);
  }
  const out = new Uint8Array(offset + l0 + l1);
  out.set(new TextEncoder().encode("OTC1"), 0);
  new DataView(out.buffer).setUint32(4, json.length, true);
  out.set(json, 8);
  const write = (at: number, from: number, n: number) => {
    const q = new Uint16Array(3 * n);
    for (let i = 0; i < n; i++) {
      const k = from + i;
      q[3 * i] = k % 200;
      q[3 * i + 1] = Math.floor(k / 200) % 200;
      q[3 * i + 2] = k < points ? 100 + (k % 300) : 0;
    }
    out.set(new Uint8Array(q.buffer), at);
    const colour = new Uint8Array(3 * n).map((_, j) => (from + Math.floor(j / 3)) % 256);
    out.set(colour, at + chunkLayout(n).colorOffset);
  };
  write(offset, 0, c0);
  write(offset + l0, c0, c1);
  return out.buffer;
}

interface Call {
  range: string | null;
}

// A server over `file`: answers ranges with 206, or ignores them from the
// n-th request on (200 with the whole file), or fails.
function server(
  file: ArrayBuffer,
  options: { wholeFrom?: number; status?: number } = {},
): { fetch: (url: string, init: RequestInit) => Promise<Response>; calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    fetch: async (_url, init) => {
      const range = new Headers(init.headers).get("Range");
      calls.push({ range });
      if (options.status) return new Response(null, { status: options.status });
      const n = calls.length;
      if (options.wholeFrom !== undefined && n >= options.wholeFrom) {
        return new Response(file.slice(0), { status: 200 });
      }
      const [, a, b] = /bytes=(\d+)-(\d+)/.exec(range!)!;
      return new Response(file.slice(Number(a), Number(b) + 1), { status: 206 });
    },
  };
}

describe("planTreeFetch", () => {
  it("fetches a small block in one request", () => {
    const header = parseTreeCloudsHeader(sample);
    const t = header.trees[0];
    expect(planTreeFetch(header, t.tree_id)).toEqual([[t.offset, t.offset + t.byte_length]]);
  });

  it("fetches a block over 200 KB as chunk 0, then chunk 1", () => {
    const file = bigFile(30_000, 2_000);
    const header = parseTreeCloudsHeader(file);
    const t = header.trees[0];
    expect(t.byte_length).toBeGreaterThan(BIG_BLOCK_BYTES);
    expect(planTreeFetch(header, t.tree_id)).toEqual([
      [t.chunks[0].offset, t.chunks[0].offset + t.chunks[0].byte_length],
      [t.chunks[1].offset, t.chunks[1].offset + t.chunks[1].byte_length],
    ]);
  });

  it("has nothing to fetch for a tree without a block", () => {
    expect(planTreeFetch(parseTreeCloudsHeader(sample), "no-such-tree")).toBeNull();
  });
});

describe("loadTreeCloud", () => {
  it("asks for 8 bytes, the header, then the block", async () => {
    const header = parseTreeCloudsHeader(sample);
    const t = header.trees[1];
    const s = server(sample);
    const loaded = await loadTreeCloud("u", t.tree_id, { fetch: s.fetch });
    const headerEnd = 8 + new DataView(sample).getUint32(4, true);
    expect(s.calls.map((c) => c.range)).toEqual([
      "bytes=0-7",
      `bytes=0-${headerEnd - 1}`,
      `bytes=${t.offset}-${t.offset + t.byte_length - 1}`,
    ]);
    expect(loaded.via).toBe("ranged");
    expect(loaded.block).toEqual(decodeTreeBlock(t, sample));
  });

  it("shows chunk 0 of a large block first, then the whole block", async () => {
    const file = bigFile(30_000, 2_000);
    const s = server(file);
    const partial: number[] = [];
    const loaded = await loadTreeCloud("u", "big-1", {
      fetch: s.fetch,
      onPartial: (block) => partial.push(block.count),
    });
    expect(s.calls).toHaveLength(4);
    expect(partial).toEqual([7_500]);
    const entry = parseTreeCloudsHeader(file).trees[0];
    expect(loaded.block).toEqual(decodeTreeBlock(entry, file));
    expect(loaded.block!.pointCount).toBe(30_000);
    expect(loaded.block!.contextCount).toBe(2_000);
  });

  it.each([1, 2, 3])(
    "slices the whole file when the server ignores ranges (200 at request %i)",
    async (n) => {
      const header = parseTreeCloudsHeader(sample);
      const t = header.trees[0];
      const s = server(sample, { wholeFrom: n });
      const loaded = await loadTreeCloud("u", t.tree_id, { fetch: s.fetch });
      expect(s.calls).toHaveLength(n);
      expect(loaded.via).toBe("whole");
      expect(loaded.block).toEqual(decodeTreeBlock(t, sample));
    },
  );

  it("falls back to the whole file between the two chunks", async () => {
    const file = bigFile(30_000, 2_000);
    const s = server(file, { wholeFrom: 4 });
    const partial: number[] = [];
    const loaded = await loadTreeCloud("u", "big-1", {
      fetch: s.fetch,
      onPartial: (b) => partial.push(b.count),
    });
    expect(partial).toEqual([7_500]);
    expect(loaded.via).toBe("whole");
    expect(loaded.block!.count).toBe(32_000);
  });

  it("reports a tree the file has no block of", async () => {
    const loaded = await loadTreeCloud("u", "no-such-tree", { fetch: server(sample).fetch });
    expect(loaded.block).toBeNull();
  });

  it("fails on an HTTP error and on a short range", async () => {
    await expect(
      loadTreeCloud("u", "t-1", { fetch: server(sample, { status: 403 }).fetch }),
    ).rejects.toThrow("HTTP 403");
    const short = async () => new Response(new ArrayBuffer(4), { status: 206 });
    await expect(loadTreeCloud("u", "t-1", { fetch: short })).rejects.toThrow(/4 bytes/);
  });
});

describe("the tree frame", () => {
  it("joins two chunks as decodeTreeBlock does", () => {
    const file = bigFile(9, 5);
    const entry = parseTreeCloudsHeader(file).trees[0];
    const whole = decodeTreeBlock(entry, file);
    const loadedA = decodeTreeBlock(entry, file);
    expect(joinChunks(entry, ...splitOf(loadedA))).toEqual(whole);
  });

  it("puts the trunk at the origin and its ground at 0", () => {
    const header = parseTreeCloudsHeader(sample);
    const t = header.trees[0];
    const block = decodeTreeBlock(t, sample);
    const local = toTreeFrame(block);
    expect(local[0]).toBeCloseTo(block.enu[0] - t.trunk[0], 5);
    expect(local[1]).toBeCloseTo(block.enu[1] - t.trunk[1], 5);
    expect(local[2]).toBeCloseTo(block.enu[2] - t.ground_z, 5);
    const own = ownFlags(block);
    expect(own[0]).toBe(1);
    expect(own[block.pointCount - 1]).toBe(1);
    expect(own[block.pointCount]).toBe(0);
    // The box holds the tree's points only (the context lies on the ground).
    const box = ownBox(local, block)!;
    expect(box.count).toBe(t.point_count);
    expect(box.min[2]).toBeGreaterThan(0.5);
    // tree-focus.ts slices work in this frame (ground 0).
    const range = sliceRange("horizontal", box, 0, 2);
    expect(range.max).toBeGreaterThanOrEqual(box.max[2] - 1e-9);
  });

  it("has no box without the tree's points", () => {
    expect(ownBox(new Float32Array(6), { count: 2, pointCount: 0 })).toBeNull();
  });

  it("names the camera's azimuth, clockwise from north", () => {
    expect(viewAzimuth([0, -5, 1], [0, 0, 1])).toBeCloseTo(0);
    expect(viewAzimuth([-5, 0, 1], [0, 0, 1])).toBeCloseTo(90);
    expect(viewAzimuth([0, 5, 1], [0, 0, 1])).toBeCloseTo(180);
    expect(viewAzimuth([5, 0, 1], [0, 0, 1])).toBeCloseTo(270);
  });
});

describe("measureLines", () => {
  const values = (h: number | null, d: number | null, base: number | null = null) => ({
    heightM: h === null ? null : { value: h, uncertainty: null },
    diameterM: d === null ? null : { value: d, uncertainty: null },
    volumeM3: null,
    baseM: base === null ? null : { value: base, uncertainty: null },
  });

  it("draws the height with a tick, the width ring at mid crown and the base dashed", () => {
    const lines = measureLines(crownGuide(values(4, 3, 1)))!;
    // Height: from the ground at the trunk to the top, and the tick.
    expect(lines.solid.slice(0, 12)).toEqual([
      0,
      0,
      0,
      0,
      0,
      4,
      -TOP_TICK_M,
      0,
      4,
      TOP_TICK_M,
      0,
      4,
    ]);
    // The width ring: radius 1.5 at (1 + 4) / 2.
    const ring = lines.solid.slice(12);
    expect(ring).toHaveLength(48 * 6);
    for (let i = 0; i < ring.length; i += 3) {
      expect(Math.hypot(ring[i], ring[i + 1])).toBeCloseTo(1.5, 6);
      expect(ring[i + 2]).toBe(2.5);
    }
    // The base: a ring a little inside, at the crown base.
    expect(lines.base).toEqual(ringSegments(1.5 * BASE_RING_SHARE, 1));
    expect(lines.widthAt).toEqual([1.5, 0, 2.5]);
    expect(lines.heightAt[2]).toBeGreaterThan(4);
  });

  it("puts the ring at a share of the height without a crown base", () => {
    const lines = measureLines(crownGuide(values(4, 2)))!;
    expect(lines.base).toBeNull();
    expect(lines.solid[14]).toBeCloseTo(0.55 * 4);
  });

  it("draws nothing without both the height and the width", () => {
    expect(measureLines(crownGuide(values(4, null)))).toBeNull();
    expect(measureLines(crownGuide(values(null, 3)))).toBeNull();
    expect(measureLines(null)).toBeNull();
  });
});

// A block split back into its two chunks' decodings (for joinChunks).
function splitOf(block: ReturnType<typeof decodeTreeBlock>) {
  const [c0] = chunkCounts(block.pointCount, block.contextCount);
  const part = (from: number, to: number, pointCount: number) => ({
    entry: block.entry,
    count: to - from,
    pointCount,
    contextCount: to - from - pointCount,
    enu: block.enu.slice(3 * from, 3 * to),
    color: block.color.slice(3 * from, 3 * to),
  });
  return [part(0, c0, c0), part(c0, block.count, block.pointCount - c0)] as const;
}
