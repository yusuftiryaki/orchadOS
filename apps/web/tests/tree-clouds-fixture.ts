import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseTreeCloudsHeader } from "../src/lib/world/tree-clouds";

// Test data for the tree's 3D (docs/3d-dunya.md §12): the shared synthetic
// tree clouds sample (services/pipeline/tests/data, docs/arayuzler.md "Ağaç
// bulutları") with its two trees renamed to a fixture's tree ids.

const DATA = join(import.meta.dirname, "../../../services/pipeline/tests/data");
const align4 = (n: number) => (n + 3) & ~3;

// The sample tree clouds file with its trees renamed (the blocks move with
// the header's new length).
export function treeCloudsFile(ids: string[]): Buffer {
  const sample = readFileSync(join(DATA, "tree_clouds_sample.otc"));
  const ab = sample.buffer.slice(sample.byteOffset, sample.byteOffset + sample.byteLength);
  const header = parseTreeCloudsHeader(ab as ArrayBuffer);
  const start = header.trees[0].offset;
  const blocks = sample.subarray(start);
  const renamed = { ...header, trees: header.trees.map((t, i) => ({ ...t, tree_id: ids[i] })) };
  let json = Buffer.from(JSON.stringify(renamed));
  let at = start;
  for (let i = 0; i < 4; i++) {
    const next = align4(8 + json.length);
    const delta = next - start;
    renamed.trees = header.trees.map((t, k) => ({
      ...t,
      tree_id: ids[k],
      offset: t.offset + delta,
      chunks: t.chunks.map((c) => ({ ...c, offset: c.offset + delta })) as typeof t.chunks,
    }));
    json = Buffer.from(JSON.stringify(renamed));
    at = next;
  }
  if (align4(8 + json.length) !== at) throw new Error("header did not settle");
  const head = Buffer.alloc(at);
  head.write("OTC1", 0, "ascii");
  head.writeUInt32LE(json.length, 4);
  json.copy(head, 8);
  return Buffer.concat([head, blocks]);
}
