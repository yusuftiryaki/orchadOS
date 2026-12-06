import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Locator } from "@playwright/test";
import type { Database } from "../../src/lib/database.types";
import { resolveSupabaseEnv } from "../local-supabase";
import { login, mapReady, stubTiles } from "./map-helpers";

// The station network editor /operasyon/plan/ag (spec
// 2026-12-05-istasyon-agi-design.md §9, §11): ops draws a path on the map
// from a station to a junction (the ends snap to the nodes), saves it as a
// draft and approves it; field staff see it without the tools; owners and
// viewers get 403. A test org of its own ("zz Ağ e2e", sorted after the seed
// org so no other page picks it by default) at a synthetic place, removed
// before and after.

const PASSWORD = "orchados-dev";
const ORG = "e2e00000-0000-4000-8000-0000000000a9";
const OPS_USER = "a0000000-0000-4000-8000-000000000005";
const FIELD_USER = "a0000000-0000-4000-8000-000000000003";
const STATION: [number, number] = [38.5, 38.5];
const JUNCTION: [number, number] = [38.5, 38.501];
const BEND: [number, number] = [38.5003, 38.5005];

const env = resolveSupabaseEnv();
const admin = createClient<Database>(env.url, env.serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
// The testing schema is not in the generated types (they cover public only).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const testing = createClient<any, "testing">(env.url, env.serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
  db: { schema: "testing" },
});

async function purge() {
  const { error } = await testing.rpc("purge_org", { p_org_id: ORG });
  if (error) throw error;
}

test.beforeAll(async () => {
  await purge();
  const org = await admin.from("org").insert({ id: ORG, name: "zz Ağ e2e" });
  if (org.error) throw org.error;
  const members = await admin.from("membership").insert([
    { org_id: ORG, user_id: OPS_USER, role: "ops" },
    { org_id: ORG, user_id: FIELD_USER, role: "field_staff" },
  ]);
  if (members.error) throw members.error;
  const ops = createClient<Database>(env.url, env.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const signIn = await ops.auth.signInWithPassword({
    email: "ops@example.com",
    password: PASSWORD,
  });
  if (signIn.error) throw signIn.error;
  const station = await ops.rpc("ops_save_station", {
    p_station_id: null as unknown as string,
    p_org_id: ORG,
    p_name: "Kuzey istasyonu",
    p_lat: STATION[1],
    p_lon: STATION[0],
    p_charge_slots: 2,
    p_kind: "charge",
    p_dock_heading_deg: 90,
  });
  if (station.error) throw station.error;
  const junction = await ops.rpc("ops_save_transit_node", {
    p_node_id: null as unknown as string,
    p_org_id: ORG,
    p_kind: "junction",
    p_name: "Çeşme kavşağı",
    p_lat: JUNCTION[1],
    p_lon: JUNCTION[0],
  });
  if (junction.error) throw junction.error;
  await ops.auth.signOut({ scope: "local" });
});

test.afterAll(purge);

async function signedIn(browser: Browser, email: string, next: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await stubTiles(page);
  await login(page, email, next);
  return { context, page };
}

type MapEl = HTMLElement & { __map: import("maplibre-gl").Map };

// Clicks the map at a [lon, lat] (projected by the map itself).
async function clickAt(map: Locator, at: [number, number]) {
  const p = await map.evaluate((el, lonLat) => {
    const point = (el as MapEl).__map.project(lonLat);
    return { x: point.x, y: point.y };
  }, at);
  await map.click({ position: p });
}

test("ops draws a path from a station to a junction and approves it", async ({ browser }) => {
  const { context, page } = await signedIn(
    browser,
    "ops@example.com",
    `/operasyon/plan/ag?org=${ORG}`,
  );
  await expect(page.getByRole("heading", { name: "Yol ağı" })).toBeVisible();
  const map = page.getByTestId("network-map");
  await mapReady(map);

  await page.getByTestId("network-draw").click();
  await expect(map).toHaveAttribute("data-mode", "draw");
  // The whole map in view, its canvas focused (a first click that focuses a
  // half-visible canvas scrolls the page between press and release, which the
  // map takes for a drag) and the nodes away from the edges (the basemap's
  // attribution covers the bottom of the canvas).
  await map.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await map.locator("canvas").focus();
  await map.evaluate((el, center) => {
    const m = (el as MapEl).__map;
    m.jumpTo({ center, zoom: m.getZoom() - 1 });
  }, BEND);
  // A click a few pixels off the station still snaps onto it.
  const off = await map.evaluate((el, lonLat) => {
    const m = (el as MapEl).__map;
    const p = m.project(lonLat);
    const q = m.unproject([p.x + 4, p.y - 3]);
    return [q.lng, q.lat] as [number, number];
  }, STATION);
  const status = page.getByTestId("network-draw-status");
  await clickAt(map, off);
  await expect(status).toContainText("1 nokta");
  await clickAt(map, BEND);
  await expect(status).toContainText("2 nokta");
  await clickAt(map, JUNCTION);
  await expect(status).toContainText("3 nokta");
  await expect(status).toContainText("Kuzey istasyonu → Çeşme kavşağı");
  await page.getByTestId("network-finish").click();

  const form = page.getByTestId("network-edge-form");
  await expect(form.getByTestId("network-draft-problems")).toHaveCount(0);
  await form.getByLabel("Ad").fill("Çeşme yolu");
  await form.getByRole("button", { name: "Taslak olarak kaydet" }).click();
  await expect(page.getByText("Yol taslak olarak kaydedildi.")).toBeVisible();

  const row = page.getByTestId("network-edges-table").locator("tr", { hasText: "Çeşme yolu" });
  await expect(row).toHaveAttribute("data-status", "draft");
  await expect(row).toContainText("Kuzey istasyonu ↔ Çeşme kavşağı");
  await expect(row).toContainText("Taslak");
  await row.getByRole("button", { name: "Onayla" }).click();
  await expect(page.getByText("Yol onaylandı.")).toBeVisible();
  await expect(row).toHaveAttribute("data-status", "approved");
  await expect(row).toContainText("Onaylı");

  const { data } = await admin
    .from("transit_edge")
    .select("status, source, length_m, approved_by")
    .eq("org_id", ORG);
  expect(data).toHaveLength(1);
  expect(data![0]).toMatchObject({ status: "approved", source: "drawn", approved_by: OPS_USER });
  expect(data![0].length_m).toBeGreaterThan(100);
  expect(data![0].length_m).toBeLessThan(140);
  await context.close();
});

test("field staff see the network without the tools", async ({ browser }) => {
  const { context, page } = await signedIn(
    browser,
    "field@example.com",
    `/operasyon/plan/ag?org=${ORG}`,
  );
  await expect(page.getByRole("heading", { name: "Yol ağı" })).toBeVisible();
  await expect(
    page.getByText("Ağı görüyorsunuz; düzenlemeyi yalnız operasyon yapar."),
  ).toBeVisible();
  await expect(page.getByTestId("network-draw")).toHaveCount(0);
  await expect(page.getByTestId("network-edges-table")).toContainText("Çeşme yolu");
  await expect(page.getByRole("button", { name: "Onayla" })).toHaveCount(0);
  await context.close();
});

for (const email of ["owner@example.com", "viewer@example.com"]) {
  test(`${email} never reaches the network`, async ({ browser }) => {
    const { context, page } = await signedIn(browser, email, "/portal");
    const response = await page.goto(`/operasyon/plan/ag?org=${ORG}`);
    expect(response?.status()).toBe(403);
    await expect(page.getByText("Çeşme yolu")).toHaveCount(0);
    await context.close();
  });
}
