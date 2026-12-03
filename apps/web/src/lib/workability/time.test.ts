import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The web copy of the time helpers and the shared one (Edge Functions) must
// not drift: same code apart from the header comment.
const body = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8")
    .split("\n")
    .filter(
      (line) =>
        !line.startsWith("// The Edge Functions use") &&
        !/^\/\/ (copy stays|files under|identical\.)/.test(line),
    )
    .join("\n")
    .replace(/\.ts"/g, '"')
    .trim();

describe("time helpers", () => {
  it("the web copy equals supabase/functions/_shared/workability/time.ts", () => {
    expect(body("./time.ts")).toBe(
      body("../../../../../supabase/functions/_shared/workability/time.ts"),
    );
  });
});
