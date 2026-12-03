import { describe, expect, it } from "vitest";
import { linkOrigin } from "./link-origin";

const headers = (h: Record<string, string>) => ({ get: (n: string) => h[n] ?? null });
const spoofed = headers({ host: "evil.example", "x-forwarded-proto": "https" });

describe("linkOrigin", () => {
  it("takes the configured public address over the request's host", () => {
    expect(linkOrigin("https://orchados.com.tr/", spoofed)).toBe("https://orchados.com.tr");
  });

  it("takes the request's origin when nothing public is configured", () => {
    expect(linkOrigin(undefined, headers({ host: "127.0.0.1:3100" }))).toBe(
      "http://127.0.0.1:3100",
    );
    expect(linkOrigin("http://localhost:3000", headers({ host: "127.0.0.1:3100" }))).toBe(
      "http://127.0.0.1:3100",
    );
    expect(linkOrigin("not a url", headers({ host: "127.0.0.1:3100" }))).toBe(
      "http://127.0.0.1:3100",
    );
  });

  it("falls back to the local default", () => {
    expect(linkOrigin("", headers({ host: "bad host!" }))).toBe("http://localhost:3000");
  });
});
