import { describe, expect, it } from "vitest";
import {
  irrigationRow,
  monthsBefore,
  ROOT_ZONE_METHOD,
  rootZone,
  rootZoneSpecies,
  sameShape,
  SPECIES_PARAMS,
  type Irrigation,
  type RootZoneInput,
  type RootZoneSpecies,
} from "./root-zone";

// root-zone-v2 (docs/uzman-ajan-onerileri.md 13.2, 13.3, 13.13). Inputs
// without a species are the pilot's (Antep pistachio): v1's examples below
// hold unchanged.

const input = (over: Partial<RootZoneInput>): RootZoneInput => ({
  crownDiameterM: null,
  treeHeightM: null,
  irrigation: "rainfed",
  generalClass: null,
  crownFromVisitDate: null,
  ...over,
});

const zoneOf = (over: Partial<RootZoneInput>) => {
  const z = rootZone(input(over));
  if (z.kind !== "zone") throw new Error(`no zone: ${z.reason}`);
  return z;
};

describe("rootZone", () => {
  it("is named root-zone-v2", () => {
    expect(ROOT_ZONE_METHOD).toBe("root-zone-v2");
  });

  // 13.2 examples (m). The table rounds to one decimal: the young tree's R1
  // is 1.5 × 1.25 = 1.875 (shown as 1.9).
  it.each([
    ["seedling, crown 1 m, rainfed", 1, "rainfed", [0.75, 0.3, 0.5, 0.6]],
    ["young, crown 2.5 m, rainfed", 2.5, "rainfed", [1.875, 0.6, 1.25, 1.25]],
    ["bearing, crown 5 m, rainfed", 5, "rainfed", [3.75, 0.6, 2.5, 2.0]],
    ["bearing, crown 5 m, irrigated", 5, "irrigated", [2.5, 0.75, 1.5, 1.5]],
    ["old, crown 8 m, rainfed", 8, "rainfed", [6.0, 0.6, 4.0, 2.0]],
  ] as const)("%s", (_, crown, irrigation, [R1, D1, R2, D2]) => {
    const z = zoneOf({ crownDiameterM: crown, irrigation });
    expect(z.R1).toBeCloseTo(R1, 2);
    expect(z.D1).toBeCloseTo(D1, 2);
    expect(z.R2).toBeCloseTo(R2, 2);
    expect(z.D2).toBeCloseTo(D2, 2);
    expect(z.source).toBe("crown");
  });

  it("matches the 13.2 table as printed within its rounding", () => {
    expect(Math.abs(zoneOf({ crownDiameterM: 2.5 }).R1 - 1.9)).toBeLessThan(0.05);
  });

  it("keeps every size inside the 13.3 limits", () => {
    for (const irrigation of ["rainfed", "irrigated", "unknown"] as const) {
      for (let c = 0.3; c <= 12; c += 0.1) {
        const z = zoneOf({ crownDiameterM: c, irrigation });
        expect(z.R1).toBeGreaterThanOrEqual(0.5);
        expect(z.R1).toBeLessThanOrEqual(6);
        expect(z.R2).toBeGreaterThanOrEqual(0.3);
        expect(z.R2).toBeLessThanOrEqual(Math.min(4, z.R1));
        expect(z.D1).toBeGreaterThanOrEqual(0.3);
        expect(z.D1).toBeLessThanOrEqual(0.75);
        expect(z.D2).toBeGreaterThanOrEqual(0.6);
        expect(z.D2).toBeLessThanOrEqual(2);
      }
    }
  });

  it("falls back to the height (factor 1.0) without a crown diameter", () => {
    const z = zoneOf({ treeHeightM: 5 });
    expect(z.source).toBe("height");
    expect(z.R1).toBeCloseTo(3.75, 6);
  });

  it("treats an out-of-range crown as missing", () => {
    expect(zoneOf({ crownDiameterM: 0.2, treeHeightM: 2 }).source).toBe("height");
    expect(zoneOf({ crownDiameterM: 13, treeHeightM: 2 }).source).toBe("height");
    expect(rootZone(input({ crownDiameterM: 13 }))).toEqual({ kind: "none", reason: "no_crown" });
  });

  it("draws nothing without a measure, or with an out-of-range height", () => {
    expect(rootZone(input({}))).toEqual({ kind: "none", reason: "no_crown" });
    expect(rootZone(input({ treeHeightM: 0.4 }))).toEqual({ kind: "none", reason: "no_crown" });
    expect(rootZone(input({ treeHeightM: 11 }))).toEqual({ kind: "none", reason: "no_crown" });
  });

  it("draws nothing for a dead or absent tree", () => {
    for (const generalClass of ["dead", "absent"] as const) {
      expect(rootZone(input({ crownDiameterM: 5, generalClass }))).toEqual({
        kind: "none",
        reason: "dead_or_missing",
      });
    }
    expect(zoneOf({ crownDiameterM: 5, generalClass: "problem" }).R1).toBeCloseTo(3.75, 6);
  });

  it("unknown irrigation takes the rainfed numbers and says so", () => {
    const unknown = zoneOf({ crownDiameterM: 5, irrigation: "unknown" });
    const rainfed = zoneOf({ crownDiameterM: 5, irrigation: "rainfed" });
    expect([unknown.R1, unknown.D1, unknown.R2, unknown.D2]).toEqual([
      rainfed.R1,
      rainfed.D1,
      rainfed.R2,
      rainfed.D2,
    ]);
    expect(unknown.irrigationUnknown).toBe(true);
    expect(rainfed.irrigationUnknown).toBe(false);
  });

  it("carries the fallback scan's day", () => {
    expect(zoneOf({ crownDiameterM: 3, crownFromVisitDate: "2025-08-01" }).crownFromVisitDate).toBe(
      "2025-08-01",
    );
  });

  it("compares shapes", () => {
    const a = rootZone(input({ crownDiameterM: 5 }));
    expect(sameShape(a, rootZone(input({ crownDiameterM: 5 })))).toBe(true);
    expect(sameShape(a, rootZone(input({ crownDiameterM: 4 })))).toBe(false);
  });
});

// The species codes of public.fruit_species (13.13.3: 13 rows of their own
// and `diger`).
const SPECIES: RootZoneSpecies[] = [
  "antep_fistigi",
  "zeytin",
  "mandalina",
  "portakal",
  "limon",
  "greyfurt",
  "nar",
  "incir",
  "kayisi",
  "kiraz",
  "elma",
  "ceviz",
  "badem",
  "diger",
];
const CITRUS = ["mandalina", "portakal", "limon", "greyfurt"] as const;

// The 13.13.6 table rounds to two decimals (0.375 → 0.38, 0.825 → 0.83).
const expectRounded = (actual: number, expected: number) =>
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(0.005 + 1e-9);

describe("rootZone species (13.13)", () => {
  it("resolves every code: its own row, null the pilot's, anything else `diger`", () => {
    for (const code of SPECIES) expect(rootZoneSpecies(code)).toBe(code);
    expect(rootZoneSpecies(null)).toBe("antep_fistigi");
    expect(rootZoneSpecies(undefined)).toBe("antep_fistigi");
    expect(rootZoneSpecies("")).toBe("antep_fistigi");
    expect(rootZoneSpecies("erik")).toBe("diger");
    expect(rootZoneSpecies("toString")).toBe("diger");
    expect(zoneOf({ crownDiameterM: 5, species: "erik" }).species).toBe("diger");
    expect(zoneOf({ crownDiameterM: 5, species: null }).species).toBe("antep_fistigi");
  });

  it("an unknown code draws exactly the `diger` row", () => {
    for (const irrigation of ["rainfed", "irrigated", "unknown"] as const) {
      for (const c of [1, 3, 5, 9]) {
        const a = zoneOf({ crownDiameterM: c, irrigation, species: "erik" });
        const b = zoneOf({ crownDiameterM: c, irrigation, species: "diger" });
        expect([a.R1, a.D1, a.R2, a.D2]).toEqual([b.R1, b.D1, b.R2, b.D2]);
      }
    }
  });

  it("pistachio with the code given draws v1's shape", () => {
    for (const irrigation of ["rainfed", "irrigated", "unknown"] as const) {
      for (let c = 0.3; c <= 12; c += 0.1) {
        const a = zoneOf({ crownDiameterM: c, irrigation });
        const b = zoneOf({ crownDiameterM: c, irrigation, species: "antep_fistigi" });
        expect(sameShape(a, b)).toBe(true);
      }
    }
  });

  // 13.13.3, column by column.
  it("holds the 13.13.3 table", () => {
    const table: Record<RootZoneSpecies, number[]> = {
      antep_fistigi: [4.0, 1.5, 0.6, 1.0, 2.0, 1.0, 0.75, 0.6, 1.5, 6.0, 4.0, 2.0],
      zeytin: [5.0, 1.5, 0.6, 0.8, 1.8, 1.0, 0.6, 0.6, 1.4, 6.0, 4.0, 1.8],
      mandalina: [4.0, 1.2, 0.6, 0.6, 1.4, 1.0, 0.5, 0.5, 1.2, 5.0, 3.0, 1.4],
      portakal: [4.0, 1.2, 0.6, 0.6, 1.4, 1.0, 0.5, 0.5, 1.2, 5.0, 3.0, 1.4],
      limon: [4.0, 1.2, 0.6, 0.6, 1.4, 1.0, 0.5, 0.5, 1.2, 5.0, 3.0, 1.4],
      greyfurt: [4.0, 1.2, 0.6, 0.6, 1.4, 1.0, 0.5, 0.5, 1.2, 5.0, 3.0, 1.4],
      nar: [3.0, 1.4, 0.6, 0.8, 1.5, 1.0, 0.6, 0.6, 1.2, 4.0, 2.5, 1.5],
      incir: [5.0, 1.5, 0.6, 0.8, 1.6, 1.0, 0.6, 0.6, 1.2, 6.0, 4.0, 1.6],
      kayisi: [5.0, 1.4, 0.6, 0.8, 1.8, 1.0, 0.6, 0.6, 1.4, 6.0, 4.0, 1.8],
      kiraz: [5.0, 1.4, 0.6, 0.8, 1.8, 1.0, 0.6, 0.6, 1.4, 6.0, 4.0, 1.8],
      elma: [4.0, 1.3, 0.6, 0.7, 1.6, 1.0, 0.6, 0.5, 1.2, 5.0, 3.0, 1.6],
      badem: [5.0, 1.5, 0.6, 1.0, 2.0, 1.0, 0.7, 0.6, 1.6, 6.0, 4.0, 2.0],
      ceviz: [8.0, 1.4, 0.75, 1.0, 2.5, 1.0, 0.75, 0.6, 2.2, 8.0, 5.0, 2.5],
      diger: [4.0, 1.4, 0.6, 0.8, 1.6, 1.0, 0.6, 0.6, 1.3, 6.0, 4.0, 1.6],
    };
    for (const code of SPECIES) {
      const p = SPECIES_PARAMS[code];
      const k = (r: typeof p.rainfed) => [
        r.upperRadiusFactor,
        r.upperDepthMaxM,
        r.deepRadiusFactor,
        r.deepDepthMaxM,
      ];
      expect([
        p.fullSizeCrownM,
        ...k(p.rainfed),
        ...k(p.irrigated),
        p.maxUpperRadiusM,
        p.maxDeepRadiusM,
        p.maxDeepDepthM,
      ]).toEqual(table[code]);
      // maxD2 is the larger dd; dd ≥ 2 × ud in every row (13.13.1).
      expect(p.maxDeepDepthM).toBe(Math.max(p.rainfed.deepDepthMaxM, p.irrigated.deepDepthMaxM));
      for (const r of [p.rainfed, p.irrigated])
        expect(r.deepDepthMaxM).toBeGreaterThanOrEqual(2 * r.upperDepthMaxM);
    }
  });

  // 13.13.5.
  it.each([
    ["antep_fistigi", "rainfed"],
    ["zeytin", "rainfed"],
    ["kayisi", "rainfed"],
    ["badem", "rainfed"],
    ["mandalina", "irrigated"],
    ["portakal", "irrigated"],
    ["limon", "irrigated"],
    ["greyfurt", "irrigated"],
    ["nar", "irrigated"],
    ["incir", "irrigated"],
    ["kiraz", "irrigated"],
    ["elma", "irrigated"],
    ["ceviz", "irrigated"],
    ["diger", "irrigated"],
  ] as const)("unknown irrigation of %s draws the %s row", (code, as) => {
    expect(SPECIES_PARAMS[code].unknownIrrigationAs).toBe(as);
    expect(irrigationRow(code, "unknown")).toBe(as);
    for (const c of [1.5, 5, 9]) {
      const unknown = zoneOf({ crownDiameterM: c, irrigation: "unknown", species: code });
      const known = zoneOf({ crownDiameterM: c, irrigation: as, species: code });
      expect([unknown.R1, unknown.D1, unknown.R2, unknown.D2]).toEqual([
        known.R1,
        known.D1,
        known.R2,
        known.D2,
      ]);
      expect(unknown.row).toBe(as);
      expect(unknown.irrigationUnknown).toBe(true);
      expect(known.irrigationUnknown).toBe(false);
    }
  });

  it("an empty irrigation is unknown", () => {
    const z = zoneOf({
      crownDiameterM: 5,
      species: "ceviz",
      irrigation: null as unknown as Irrigation,
    });
    expect(z.row).toBe("irrigated");
    expect(z.irrigationUnknown).toBe(true);
  });

  // 13.13.6, every row (m; R1, D1, R2, D2). Groups expand to their codes.
  const K = "rainfed";
  const S = "irrigated";
  const U = "unknown";
  const examples: [string, readonly string[], number, Irrigation, number[]][] = [
    ["zeytin", ["zeytin"], 1, K, [0.75, 0.3, 0.4, 0.6]],
    ["zeytin", ["zeytin"], 3, K, [2.25, 0.54, 1.2, 1.08]],
    ["zeytin", ["zeytin"], 6, K, [4.5, 0.6, 2.4, 1.8]],
    ["zeytin", ["zeytin"], 6, S, [3.0, 0.6, 1.8, 1.4]],
    ["turunçgil", CITRUS, 1.5, S, [0.75, 0.3, 0.38, 0.6]],
    ["turunçgil", CITRUS, 3, S, [1.5, 0.45, 0.75, 0.9]],
    ["turunçgil", CITRUS, 5, S, [2.5, 0.5, 1.25, 1.2]],
    ["turunçgil", CITRUS, 5, K, [3.0, 0.6, 1.5, 1.4]],
    ["nar", ["nar"], 1, S, [0.5, 0.3, 0.3, 0.6]],
    ["nar", ["nar"], 3, S, [1.5, 0.6, 0.9, 1.2]],
    ["nar", ["nar"], 3, K, [2.1, 0.6, 1.2, 1.5]],
    ["nar", ["nar"], 6, K, [4.0, 0.6, 2.4, 1.5]],
    ["incir", ["incir"], 2, K, [1.5, 0.32, 0.8, 0.64]],
    ["incir", ["incir"], 5, K, [3.75, 0.6, 2.0, 1.6]],
    ["incir", ["incir"], 5, S, [2.5, 0.6, 1.5, 1.2]],
    ["incir", ["incir"], 5, U, [2.5, 0.6, 1.5, 1.2]],
    ["incir", ["incir"], 8, K, [6.0, 0.6, 3.2, 1.6]],
    ["sert çekirdekli", ["kayisi", "kiraz"], 2, S, [1.0, 0.3, 0.6, 0.6]],
    ["sert çekirdekli", ["kayisi", "kiraz"], 5, S, [2.5, 0.6, 1.5, 1.4]],
    ["sert çekirdekli", ["kayisi", "kiraz"], 5, K, [3.5, 0.6, 2.0, 1.8]],
    ["sert çekirdekli", ["kayisi", "kiraz"], 7, K, [4.9, 0.6, 2.8, 1.8]],
    ["kayısı", ["kayisi"], 5, U, [3.5, 0.6, 2.0, 1.8]],
    ["kiraz", ["kiraz"], 5, U, [2.5, 0.6, 1.5, 1.4]],
    ["elma", ["elma"], 1.5, S, [0.75, 0.3, 0.38, 0.6]],
    ["elma", ["elma"], 3, S, [1.5, 0.45, 0.75, 0.9]],
    ["elma", ["elma"], 5, S, [2.5, 0.6, 1.25, 1.2]],
    ["elma", ["elma"], 5, K, [3.25, 0.6, 1.75, 1.6]],
    ["badem", ["badem"], 2, K, [1.5, 0.4, 1.0, 0.8]],
    ["badem", ["badem"], 5, K, [3.75, 0.6, 2.5, 2.0]],
    ["badem", ["badem"], 5, S, [2.5, 0.7, 1.5, 1.6]],
    ["ceviz", ["ceviz"], 3, S, [1.5, 0.41, 0.9, 0.83]],
    ["ceviz", ["ceviz"], 8, S, [4.0, 0.75, 2.4, 2.2]],
    ["ceviz", ["ceviz"], 12, S, [6.0, 0.75, 3.6, 2.2]],
    ["ceviz", ["ceviz"], 12, K, [8.0, 0.75, 5.0, 2.5]],
    ["genel meyve ağacı", ["diger", "erik"], 1, S, [0.5, 0.3, 0.3, 0.6]],
    ["genel meyve ağacı", ["diger", "erik"], 3, S, [1.5, 0.49, 0.9, 0.98]],
    ["genel meyve ağacı", ["diger", "erik"], 5, S, [2.5, 0.6, 1.5, 1.3]],
    ["genel meyve ağacı", ["diger", "erik"], 5, K, [3.5, 0.6, 2.0, 1.6]],
  ];
  it.each(examples)("13.13.6: %s %s, crown %s m, %s", (_, codes, crown, irrigation, sizes) => {
    for (const species of codes) {
      const z = zoneOf({ crownDiameterM: crown, irrigation, species });
      expectRounded(z.R1, sizes[0]);
      expectRounded(z.D1, sizes[1]);
      expectRounded(z.R2, sizes[2]);
      expectRounded(z.D2, sizes[3]);
    }
  });

  it("keeps every species inside its own limits (13.13.3)", () => {
    for (const species of SPECIES) {
      const p = SPECIES_PARAMS[species];
      for (const irrigation of ["rainfed", "irrigated", "unknown"] as const) {
        for (let c = 0.3; c <= 12; c += 0.1) {
          const z = zoneOf({ crownDiameterM: c, irrigation, species });
          const ud = p[z.row].upperDepthMaxM;
          const dd = p[z.row].deepDepthMaxM;
          expect(z.R1).toBeGreaterThanOrEqual(0.5);
          expect(z.R1).toBeLessThanOrEqual(p.maxUpperRadiusM);
          expect(z.R2).toBeGreaterThanOrEqual(0.3);
          expect(z.R2).toBeLessThanOrEqual(Math.min(p.maxDeepRadiusM, z.R1));
          expect(z.D1).toBeGreaterThanOrEqual(0.3);
          expect(z.D1).toBeLessThanOrEqual(Math.min(ud, 0.75));
          expect(z.D2).toBeGreaterThanOrEqual(0.6);
          expect(z.D2).toBeLessThanOrEqual(Math.min(dd, p.maxDeepDepthM));
        }
      }
    }
  });

  it("only walnut exceeds v1's limits (R1 6, R2 4, D2 2)", () => {
    for (const species of SPECIES) {
      const z = zoneOf({ crownDiameterM: 12, irrigation: "rainfed", species });
      const over = z.R1 > 6 || z.R2 > 4 || z.D2 > 2;
      expect(over).toBe(species === "ceviz");
    }
  });

  it("13.13.7: the valid ranges are the same for every species", () => {
    expect(rootZone(input({ species: "ceviz", crownDiameterM: 13 }))).toEqual({
      kind: "none",
      reason: "no_crown",
    });
    expect(rootZone(input({ species: "ceviz", treeHeightM: 11 }))).toEqual({
      kind: "none",
      reason: "no_crown",
    });
    const z = zoneOf({ species: "elma", treeHeightM: 3 });
    expect(z.source).toBe("height");
    expect(z.R1).toBeCloseTo(zoneOf({ species: "elma", crownDiameterM: 3 }).R1, 9);
  });
});

describe("monthsBefore", () => {
  it("counts calendar months, clamping the day", () => {
    expect(monthsBefore("2026-01-15T09:00:00Z", 18).toISOString()).toBe("2024-07-15T09:00:00.000Z");
    expect(monthsBefore("2026-08-31T00:00:00Z", 18).toISOString()).toBe("2025-02-28T00:00:00.000Z");
  });
});
