import { describe, expect, it } from "vitest";
import { RESIGN_BEFORE_MS, pathsToSign } from "./camera";
import {
  ALERTS_MAX,
  AUTO_SNAPSHOT_WINDOW_MS,
  autoSnapshotCutoff,
  autoSnapshotFilter,
  formatAlerts,
  parseAlerts,
} from "./fleet";

// The attention list's automatic photos (spec §4.4, §5.6): which alerting
// robots the browser names, the window a photo counts in, and which signed
// URLs are made again.

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const NOW = Date.parse("2026-12-04T12:00:00Z");

describe("alerts in the fleet read", () => {
  it("round-trips robot ids and alert starts, dropping anything malformed", () => {
    const alerts = new Map([
      [A, NOW - 60_000],
      [B, NOW - 3_600_000],
    ]);
    expect(parseAlerts(formatAlerts(alerts))).toEqual(alerts);
    expect(parseAlerts(`${A}:abc,not-a-uuid:5,${B}:-1,${B}:${NOW},,${A}:1.5`)).toEqual(
      new Map([[B, NOW]]),
    );
    expect(parseAlerts(null).size).toBe(0);
  });

  it("takes at most ALERTS_MAX robots", () => {
    const many = Array.from(
      { length: ALERTS_MAX + 5 },
      (_, i) => `${String(i).padStart(8, "0")}-1111-4111-8111-111111111111:${NOW}`,
    ).join(",");
    expect(parseAlerts(many).size).toBe(ALERTS_MAX);
  });
});

describe("autoSnapshotCutoff", () => {
  it("counts a photo since the alert began, or within the last ten minutes", () => {
    // An alert of an hour: since it began.
    expect(autoSnapshotCutoff(NOW - 3_600_000, NOW)).toBe(NOW - 3_600_000);
    // Just seen (a reload): the last ten minutes.
    expect(autoSnapshotCutoff(NOW - 5_000, NOW)).toBe(NOW - AUTO_SNAPSHOT_WINDOW_MS);
  });

  it("filters each robot by its own window", () => {
    const f = autoSnapshotFilter(
      new Map([
        [A, NOW - 3_600_000],
        ["bad", NOW],
      ]),
      NOW,
    );
    expect(f).toBe(`and(robot_id.eq.${A},received_at.gte.2026-12-04T11:00:00.000Z)`);
    expect(autoSnapshotFilter(new Map(), NOW)).toBe("");
  });
});

describe("pathsToSign", () => {
  it("signs only the missing and the soon expiring, each once", () => {
    const held = new Map([
      ["a.jpg", { url: "u1", until: NOW + 500_000 }],
      ["b.jpg", { url: "u2", until: NOW + RESIGN_BEFORE_MS - 1 }],
    ]);
    expect(pathsToSign(["a.jpg", "b.jpg", "c.jpg", "c.jpg"], held, NOW)).toEqual([
      "b.jpg",
      "c.jpg",
    ]);
    expect(pathsToSign([], held, NOW)).toEqual([]);
  });
});
