import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { workabilityText } from "@/lib/i18n/messages/workability";
import {
  hourAblative,
  hourLabel,
  needsBanCheck,
  reasonText,
  shortDay,
  verdictText,
  windowText,
} from "./format";
import { REASON_CODES, type Reason, type ReasonCode, type ReasonValues } from "./types";

const DOC = readFileSync(
  fileURLToPath(new URL("../../../../../docs/uzman-ajan-onerileri.md", import.meta.url)),
  "utf8",
);

const text = (code: ReasonCode, values: ReasonValues = {}) =>
  reasonText({ code, level: "risk", values } satisfies Reason);

// What each placeholder of the document's table is filled with here.
const VALUES: Partial<Record<ReasonCode, [ReasonValues, Record<string, string>]>> = {
  mud: [
    { m: 12.34, threshold: 10 },
    { m: "12,3", esik: "10" },
  ],
  rain: [{ mm: 2 }, { mm: "2,0" }],
  frost: [{ hour: 13 }, { saat: "13.00" }],
  wind: [{ kmh: 32.4 }, { kmh: "32" }],
  heat: [{ t: 36.4 }, { t: "36" }],
  dry_grass_fire: [{ hour: 8 }, { saat: "08.00" }],
  forecast_stale: [{ ageHours: 25 }, { saat: "25" }],
  dry_air: [{ dt: 10.44 }, { dt: "10,4" }],
  rain_after: [
    { mm: 1.2, hours: 6 },
    { saat: "6", mm: "1,2" },
  ],
  cold: [{ t: 3.6 }, { t: "4" }],
  evening_frost: [{ t: 2.6 }, { t: "3" }],
  frost_after: [{ hours: 12 }, { saat: "12" }],
};

// workability-v3 adds the night codes; their table is in
// docs/calisma-takvimi.md §9.6 (docs/uzman-ajan-onerileri.md §14 has none).
const CALENDAR = readFileSync(
  fileURLToPath(new URL("../../../../../docs/calisma-takvimi.md", import.meta.url)),
  "utf8",
);

describe("reason texts of 9.8, word for word and in order", () => {
  const section = DOC.slice(DOC.indexOf("### 9.8 "), DOC.indexOf("### 9.9 "));
  // 11.5 adds the spraying codes (workability-v2); its other codes are
  // planner notes, not engine reasons.
  const v2 = DOC.slice(DOC.indexOf("### 11.5 "), DOC.indexOf("### 11.6 "));
  const rowsOf = (text: string) =>
    [...text.matchAll(/^\| `(\w+)` \| [^|]+ \| (.+) \|$/gm)].map(
      (m) => [m[1], m[2]] as [ReasonCode, string],
    );
  const v3 = CALENDAR.slice(CALENDAR.indexOf("### 9.6 "));
  const rows = [
    ...rowsOf(section),
    ...rowsOf(v2).filter(([code]) => (REASON_CODES as readonly string[]).includes(code)),
    ...rowsOf(v3),
  ];

  it("has every code", () => expect(rows.map((r) => r[0])).toEqual([...REASON_CODES]));

  it.each(rows)("%s", (code, template) => {
    const [values, filled] = VALUES[code] ?? [{}, {}];
    const expected = template.replace(/\{(\w+)\}/g, (_, key: string) => filled[key]);
    expect(text(code, values)).toBe(expected);
  });

  it("frost without a known hour", () => {
    expect(section).toContain("kırağı kalkmadan başlamayın");
    expect(text("frost", { hour: null })).toBe(
      "Sabah don ya da kırağı bekleniyor; kırağı kalkmadan başlamayın.",
    );
  });

  it("the suffix follows the hour", () => {
    expect([9, 10, 11, 13, 16, 20, 21].map(hourAblative)).toEqual([
      "09.00'dan",
      "10.00'dan",
      "11.00'den",
      "13.00'ten",
      "16.00'dan",
      "20.00'den",
      "21.00'den",
    ]);
  });

  it("rain that is there never shows as zero", () => {
    expect(text("rain", { mm: 0.02 })).toContain("(0,1 mm)");
  });
});

it("the fixed note and the attribution", () => {
  expect(DOC).toContain(workabilityText.note);
  const A = workabilityText.attribution;
  expect(`${A.before}${A.source}${A.middle}${A.license}${A.after}`).toBe(
    "Tahmin: MET Norway verisinden (CC BY 4.0), orchadOS tarafından işlendi",
  );
});

it("days, hours and verdicts", () => {
  expect(shortDay("2026-11-30")).toBe("Pzt 30 Kas");
  expect(shortDay("2026-02-01")).toBe("Paz 1 Şub");
  expect(hourLabel(7)).toBe("07.00");
  expect(verdictText("unsuitable")).toBe("Uygun değil");
  expect(verdictText(null)).toBe("Veri yok");
  const day = {
    offset: 1,
    day: "2026-11-30",
    verdict: "suitable" as const,
    confidence: "high" as const,
    bestWindow: { window: "scan_day" as const, from: 9, to: 17 },
    reasons: [],
    mud: null,
  };
  expect(windowText(day)).toBe("09.00–17.00");
  expect(windowText({ ...day, bestWindow: null })).toBeNull();
});

it("official bans are checked for mowing in June-October", () => {
  expect(needsBanCheck("mowing", "2026-06-01")).toBe(true);
  expect(needsBanCheck("mowing", "2026-10-31")).toBe(true);
  expect(needsBanCheck("mowing", "2026-05-31")).toBe(false);
  expect(needsBanCheck("mowing", "2026-11-01")).toBe(false);
  expect(needsBanCheck("scan", "2026-07-01")).toBe(false);
});
