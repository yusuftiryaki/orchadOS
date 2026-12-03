import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Client } from "@/lib/supabase/types";
import { loadFlowField, loadOpsTerrain, loadOwnerTerrain } from "@/lib/terrain/data";
import { ownerTerrainLines } from "@/lib/terrain/text";
import { recordTerrain, recordTerrainFlow } from "../local-db";
import { anonClient, serviceClient } from "./fixtures";
import { createPortalFixture, localPoint, PORTAL, purgePortalFixture } from "./portal-fixture";

// İP23 terrain layer over PostgREST with the real grants. Rows are written the
// loader's way (private.record_terrain over psql) on the portal fixture's
// parcel A, which the fixture's own purge removes. Boundary v1 gets an old row,
// v2 the agreeing row; v3 (added by the last test) an unreliable one.

const admin = serviceClient();
const A = PORTAL.parcelA;
const PARAMS = { version: "terrain-v1", calibrated: false };

function values(overrides: Record<string, unknown> = {}) {
  return {
    slope_class: "gentle",
    direction: "NW",
    // 1.7 degrees is 2.97 %, shown as 3.
    slope_deg: { gem: 1.7, glo: 1.6, status: "ok" },
    aspect_deg: { gem: 315, glo: 310, status: "ok" },
    elevation_m: { gem: 482.6, glo: 483.2 },
    relief_p5_p95_m: { gem: 3.4, glo: 3.1, status: "ok" },
    upslope_area_ha: { gem: 10.4, glo: 9.8, status: "ok" },
    canopy: { dsm_minus_dtm_m: 0.2, texture_m: 0.3, data_suspect: false },
    runoff_path: true,
    runoff: { in: "N", out: "SE" },
    ...overrides,
  };
}

async function addBoundary(version: number): Promise<string> {
  const corners = [
    localPoint(0, 0),
    localPoint(24, 0),
    localPoint(24, 16),
    localPoint(0, 16),
    localPoint(0, 0),
  ];
  const { data, error } = await admin
    .from("boundary")
    .insert({
      org_id: PORTAL.org,
      parcel_id: A,
      version,
      source: "field_survey",
      geom: `SRID=4326;POLYGON((${corners.map(([x, y]) => `${x} ${y}`).join(",")}))`,
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

function summary(boundaryId: string, vals: unknown, computedAt: string) {
  return {
    parcel_id: A,
    boundary_id: boundaryId,
    source: "combined",
    values: vals,
    geometry: { type: "FeatureCollection", features: [] },
    method: "terrain",
    method_version: "terrain-v1",
    params: PARAMS,
    computed_at: computedAt,
  };
}

let owner: Client;
let other: Client;
let viewer: Client;
let ops: Client;

beforeAll(async () => {
  await createPortalFixture(admin);
  // The fixture's trees are all productive: an adult inventory marks the
  // canopy suspect and hides the line. Make the inventory young for this file.
  const { error } = await admin.from("tree").update({ age_class: "young" }).eq("parcel_id", A);
  if (error) throw error;

  const b1 = (
    await admin.from("boundary").select("id").eq("parcel_id", A).eq("version", 1).single()
  ).data!.id;
  const b2 = await addBoundary(2);
  expect(
    recordTerrain({
      summaries: [
        summary(
          b1,
          values({ elevation_m: { gem: 101, glo: 100 }, slope_class: "steep" }),
          "2026-11-01T00:00:00Z",
        ),
        summary(b2, values(), "2026-12-01T00:00:00Z"),
      ],
    }),
  ).toEqual({ inserted: 2, skipped: 0 });

  owner = await signInPortal("owner");
  other = await signInPortal("other");
  viewer = await signInPortal("viewer");
  // An ops member of the fixture's org (the seed ops user belongs to another org).
  const email = "portal-terrain-ops@example.test";
  const created = await admin.auth.admin.createUser({
    email,
    password: PORTAL.password,
    email_confirm: true,
  });
  if (created.error) throw created.error;
  const member = await admin
    .from("membership")
    .insert({ org_id: PORTAL.org, user_id: created.data.user.id, role: "ops" });
  if (member.error) throw member.error;
  ops = anonClient();
  const login = await ops.auth.signInWithPassword({ email, password: PORTAL.password });
  if (login.error) throw login.error;
}, 60_000);

async function signInPortal(user: keyof typeof PORTAL.users): Promise<Client> {
  const client = anonClient();
  const { error } = await client.auth.signInWithPassword({
    email: PORTAL.users[user],
    password: PORTAL.password,
  });
  if (error) throw error;
  return client;
}

afterAll(async () => {
  await purgePortalFixture();
});

describe("terrain layer", () => {
  it("owner reads the rounded line of an agreeing parcel", async () => {
    const terrain = await loadOwnerTerrain(owner, A);
    expect(terrain).toEqual({
      version: "terrain-v1",
      elevation_m: 480,
      slope_pct: 3,
      slope_class: "gentle",
      direction: "NW",
      relief_m: 3.5,
      runoff: { upslope_donum: 100, in: "N", out: "SE" },
    });
    expect(ownerTerrainLines(terrain!).lines).toEqual([
      "Bahçenizin yüksekliği yaklaşık 480 m.",
      "Arazi kuzeybatıya doğru hafif eğimli (%3); en yüksek ve en alçak yeri arasında yaklaşık 3,5 m fark var.",
      "Yukarıdaki yaklaşık 100 dönümün yağmur suyu bahçenizden geçiyor: su kuzeyden girip güneydoğudan çıkıyor.",
    ]);
  });

  it("owner cannot select terrain_summary rows", async () => {
    const { data, error } = await owner.from("terrain_summary").select("id");
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  it("ops read the newest row of the newest boundary through loadOpsTerrain", async () => {
    const row = await loadOpsTerrain(ops, A);
    expect(row).not.toBeNull();
    expect(row!.methodVersion).toBe("terrain-v1");
    expect(new Date(row!.computedAt).toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(row!.values).toMatchObject({ elevation_m: { glo: 483.2 }, slope_class: "gentle" });
  });

  it("a user of another org gets 42501", async () => {
    const { error } = await other.rpc("parcel_terrain", { p_parcel_id: A });
    expect(error?.code).toBe("42501");
    // The loader swallows it: the owner page never breaks.
    expect(await loadOwnerTerrain(other, A)).toBeNull();
    await expect(loadOpsTerrain(other, A)).resolves.toBeNull();
  });

  it("owner gets null when slope is unreliable", async () => {
    const b3 = await addBoundary(3);
    recordTerrain({
      summaries: [
        summary(
          b3,
          values({ slope_deg: { gem: 1.7, glo: 3.5, status: "unreliable" } }),
          "2026-12-02T00:00:00Z",
        ),
      ],
    });
    expect(await loadOwnerTerrain(owner, A)).toBeNull();
    // Staff still see the newest row.
    expect((await loadOpsTerrain(ops, A))!.values).toMatchObject({
      slope_deg: { status: "unreliable" },
    });
  });

  // İP23 Faz 2: a real parcel has a terrain field (flow-v2) for every reader
  // of the parcel. The demo paths are covered by pgTAP (91, 93).
  it("loadFlowField reads a real parcel's flow-v2 field for owner, viewer and staff", async () => {
    const { data: newest } = await admin
      .from("boundary")
      .select("id")
      .eq("parcel_id", A)
      .order("version", { ascending: false })
      .limit(1)
      .single();
    expect(await loadFlowField(owner, A)).toBeNull();
    const field = {
      bbox: [37.0, 37.0, 37.001, 37.001],
      cols: 2,
      rows: 2,
      dir: [0, 90, 180, 270],
      speed: [10, 20, 30, 40],
      acc: [5, 5, 60, 5],
      elev: [0, 12, 25, 40],
      elev_min_m: 482.1,
      slope: [10, 35, 70, 140],
    };
    expect(
      recordTerrainFlow({
        flows: [
          {
            parcel_id: A,
            boundary_id: newest!.id,
            field,
            method: "terrain_flow",
            method_version: "flow-v2",
            params: { calibrated: false, cell_m: 30, size_m: 2000 },
          },
        ],
      }),
    ).toEqual({ inserted: 1, skipped: 0 });
    const { data, error } = await owner.rpc("parcel_flow_field", { p_parcel_id: A });
    expect(error).toBeNull();
    expect(data).toEqual({ version: "flow-v2", field });
    for (const reader of [owner, viewer, ops]) {
      expect(await loadFlowField(reader, A)).toEqual(field);
    }
  });

  it("loadFlowField swallows 42501 for a user of another org", async () => {
    const { error } = await other.rpc("parcel_flow_field", { p_parcel_id: A });
    expect(error?.code).toBe("42501");
    expect(await loadFlowField(other, A)).toBeNull();
  });
});
