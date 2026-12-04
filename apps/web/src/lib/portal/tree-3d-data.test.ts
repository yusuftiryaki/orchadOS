import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { MAX_TREE_CLOUDS_HEADER_BYTES } from "@/lib/world/tree-clouds";
import { headerTreeIds, readPrefix } from "./tree-3d-data";

// The server's header read of a tree clouds file (docs/3d-dunya.md §12): the
// header length the file states is capped before anything is allocated, also
// when the storage server ignores ranges and answers with the whole body.

const DATA = join(__dirname, "../../../../../services/pipeline/tests/data");
const sample = readFileSync(join(DATA, "tree_clouds_sample.otc"));

// A storage server that ignores Range: 200 with the whole body, streamed.
function wholeBody(bytes: Uint8Array) {
  return vi.fn(async () => new Response(new Blob([bytes as BlobPart]).stream(), { status: 200 }));
}

describe("readPrefix", () => {
  it("refuses a length past the header cap without fetching", async () => {
    const f = wholeBody(new Uint8Array(16));
    await expect(
      readPrefix("http://x/f", MAX_TREE_CLOUDS_HEADER_BYTES + 9, f as unknown as typeof fetch),
    ).rejects.toThrow(/refusing/);
    await expect(readPrefix("http://x/f", 0, f as unknown as typeof fetch)).rejects.toThrow();
    expect(f).not.toHaveBeenCalled();
  });

  it("reads the start of a whole body when ranges are ignored", async () => {
    const f = wholeBody(new Uint8Array(sample));
    const got = await readPrefix("http://x/f", 8, f as unknown as typeof fetch);
    expect(new TextDecoder().decode(new Uint8Array(got, 0, 4))).toBe("OTC1");
    expect(got.byteLength).toBe(8);
  });
});

describe("headerTreeIds", () => {
  it("reads the tree ids from a whole body", async () => {
    const ids = await headerTreeIds("http://x/f", wholeBody(new Uint8Array(sample)) as never);
    expect(ids?.size).toBe(2);
  });

  it("gives up on a stated header length past the cap after the first 8 bytes", async () => {
    const bytes = new Uint8Array(sample);
    new DataView(bytes.buffer, bytes.byteOffset).setUint32(4, 0xffffffff, true);
    const f = wholeBody(bytes);
    expect(await headerTreeIds("http://x/f", f as unknown as typeof fetch)).toBeNull();
    expect(f).toHaveBeenCalledTimes(1);
  });
});
