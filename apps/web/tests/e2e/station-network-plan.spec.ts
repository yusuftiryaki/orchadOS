import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { loadNetwork, psql } from "../../scripts/fleet-sim/sim";
import { NET_ORG_ID } from "../../src/lib/fleet-sim/config";
import type { Database } from "../../src/lib/database.types";
import { todayIn } from "../../src/lib/operations/visits";
import { FAIR, recordDryPast, recordRun } from "../forecast-fixture";
import { resolveSupabaseEnv } from "../local-supabase";
import { login, mapReady, stubTiles } from "./map-helpers";

// The plan screen's relocation card (spec 2026-12-05-istasyon-agi-design.md
// §9, §11 "e2e"): with the station network on, a planner proposal shows its
// reason as a sentence; ops approves it ("Onayla") and the row becomes
// approved. The integration test's synthetic org "Ağ sim"
// (supabase/testing/network.sql) with ops added, removed before and after.
// Then the same with a proposal the planner wrote itself: the fleet sim's
// network org (`fleet-sim load --network`, scripts/fleet-sim/network.sql) and
// tonight's plan with the planner's own code. Last, the fleet map's station
// panel on that org: a station picked from the list and on the map shows its
// docked robots, home robots and the relocation coming to it.

const PASSWORD = "orchados-dev";
// The planner's own code once, on a planning clock (tests/support/
// plan-once.ts with tsx: Playwright cannot load the Edge Function's modules).
function planOnce(orgId: string, at: Date) {
  execFileSync("pnpm", ["exec", "tsx", "tests/support/plan-once.ts", orgId, at.toISOString()], {
    env: { ...process.env, SUPABASE_URL: env.url, SUPABASE_SERVICE_ROLE_KEY: env.serviceRoleKey },
    stdio: ["ignore", "pipe", "pipe"],
  });
}
const ORG = "fd000000-0000-4000-8000-000000000001";
const OPS_USER = "a0000000-0000-4000-8000-000000000005";
const RELOCATION = "e2e00000-0000-4000-8000-0000000000ad";
const ROBOT_EMAIL = "network-plan-e2e@robots.orchados.invalid";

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
  const { error } = await testing.rpc("purge_station_network_sim");
  if (error) throw error;
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const user = data?.users.find((u) => u.email === ROBOT_EMAIL);
  if (user) await admin.auth.admin.deleteUser(user.id);
}

function check<T extends { error: unknown }>(result: T, what: string): T {
  if (result.error) throw new Error(`${what}: ${JSON.stringify(result.error)}`);
  return result;
}

test.beforeAll(async () => {
  await purge();
  const user = await admin.auth.admin.createUser({
    email: ROBOT_EMAIL,
    password: PASSWORD,
    email_confirm: true,
    app_metadata: { robot: true },
  });
  if (user.error) throw user.error;
  // The integration test's synthetic org (supabase/testing/network.sql):
  // stations Ev (home) and Kuzey, robot "Ağ robotu".
  const seeded = await testing.rpc("seed_station_network_sim", {
    p_robot_user: user.data.user.id,
    p_created_at: new Date().toISOString(),
  });
  if (seeded.error) throw seeded.error;
  const sim = seeded.data as {
    robot_id: string;
    home_station_id: string;
    north_station_id: string;
  };
  check(
    await admin.from("membership").insert({ org_id: ORG, user_id: OPS_USER, role: "ops" }),
    "membership",
  );
  check(
    await admin.from("robot_relocation").insert({
      id: RELOCATION,
      org_id: ORG,
      robot_id: sim.robot_id,
      from_station_id: sim.home_station_id,
      to_station_id: sim.north_station_id,
      origin: "planner",
      mode: "self",
      reason: {
        u_min_target: 840,
        utilization_source: 0.9,
        robot_utilization: 0.1,
        services: ["mowing"],
        path_km: 4.2,
        charge_stops: 1,
        est_days: 2,
      },
    }),
    "relocation",
  );
});

test.afterAll(purge);

test("ops approves the planner's relocation proposal on the plan screen", async ({ page }) => {
  await login(page, "ops@example.com", `/operasyon/plan?org=${ORG}`);
  const card = page.getByTestId("plan-relocations");
  await expect(card).toBeVisible();
  const row = card.locator(`tr[data-relocation-id="${RELOCATION}"]`);
  await expect(row).toContainText("Ağ robotu");
  await expect(row).toContainText("Ev → Kuzey");
  await expect(row).toContainText(
    "Kuzey: 14 saatlik iş karşılanmıyor; Ağ robotu robotunun önümüzdeki 7 günlük doluluğu %10; yol 4,2 km, 1 şarj durağı.",
  );
  await row.getByRole("button", { name: "Onayla" }).click();
  await expect(page.getByText("Geçiş onaylandı.", { exact: false })).toBeVisible();
  await expect(row).toHaveAttribute("data-status", "approved");
  await expect(row.getByRole("button", { name: "Onayla" })).toHaveCount(0);
  await expect(row.getByRole("button", { name: "Araçla taşındı" })).toBeVisible();

  const { data } = await admin
    .from("robot_relocation")
    .select("status, decided_by")
    .eq("id", RELOCATION)
    .single();
  expect(data).toEqual({ status: "approved", decided_by: OPS_USER });
});

test.describe("the fleet sim's network org", () => {
  const DB_URL =
    process.env.FLEET_SIM_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
  const CELL = { lat: 37.3, lon: 37.6 };
  const purgeNet = async () => {
    const { error } = await testing.rpc("purge_fleet_sim_network");
    if (error) throw error;
  };

  test.beforeAll(async () => {
    await purgeNet();
    await loadNetwork(DB_URL);
    // The robots are online and report state.transit (the planner plans
    // them on the network), docked at home.
    await psql(
      DB_URL,
      `insert into public.robot_state (robot_id, org_id, seq, mission_state, state, reported_at)
       select rb.id, rb.org_id, 1, 'idle', jsonb_build_object('schema', 'orchados.robot/1', 'robot_id', rb.id,
         'ts', now(), 'order_id', null, 'seq', 1, 'mission_state', 'idle', 'transit', true,
         'dock', private.station_dock_name(rb.home_station_id),
         'battery', jsonb_build_object('soc', 1, 'supervisor', 'DOCKED_IDLE')), now()
       from public.robot rb where rb.org_id = '${NET_ORG_ID}';`,
    );
    const today = todayIn(new Date());
    const night = new Date(`${today}T20:00:00+03:00`);
    await recordDryPast(CELL, new Date(`${today}T19:00:00+03:00`).toISOString());
    await recordRun(CELL, { now: night.toISOString(), values: FAIR });
    planOnce(NET_ORG_ID, night);
    check(
      await admin.from("membership").insert({ org_id: NET_ORG_ID, user_id: OPS_USER, role: "ops" }),
      "membership",
    );
  });

  test.afterAll(purgeNet);

  test("ops approves a relocation the planner proposed on the plan screen", async ({ page }) => {
    const { data: proposals } = check(
      await admin
        .from("robot_relocation")
        .select("id, robot_id, to_station_id")
        .eq("org_id", NET_ORG_ID)
        .eq("origin", "planner")
        .eq("status", "proposed")
        .order("proposed_at"),
      "proposals",
    );
    expect(proposals!.length).toBeGreaterThan(0);
    const first = proposals![0];
    await login(page, "ops@example.com", `/operasyon/plan?org=${NET_ORG_ID}`);
    const row = page
      .getByTestId("plan-relocations")
      .locator(`tr[data-relocation-id="${first.id}"]`);
    await expect(row).toHaveAttribute("data-status", "proposed");
    await expect(row).toContainText("Ağ robotu");
    await expect(row).toContainText("saatlik iş karşılanmıyor");
    await row.getByRole("button", { name: "Onayla" }).click();
    await expect(page.getByText("Geçiş onaylandı.", { exact: false })).toBeVisible();
    await expect(row).toHaveAttribute("data-status", "approved");
    const { data } = check(
      await admin.from("robot_relocation").select("status, decided_by").eq("id", first.id).single(),
      "relocation",
    );
    expect(data).toEqual({ status: "approved", decided_by: OPS_USER });
  });

  test("the fleet map's station panel: docked, home and relocating robots", async ({ page }) => {
    await stubTiles(page);
    // The states above carry only what the planner reads; the map reads a
    // whole orchados.robot/1 state (no position: no robot is drawn).
    await psql(
      DB_URL,
      `update public.robot_state set state = state || '{"progress": {"index": 0, "total": 0, "lap": 0},
         "work": false, "position": null, "heading_deg": null, "skipped": 0, "errors": []}'::jsonb
       where org_id = '${NET_ORG_ID}';`,
    );
    const { data: robots } = check(
      await admin
        .from("robot")
        .select("id, name, home_station_id")
        .eq("org_id", NET_ORG_ID)
        .order("name"),
      "robots",
    );
    const { data: stations } = check(
      await admin.from("station").select("id, name").eq("org_id", NET_ORG_ID).order("name"),
      "stations",
    );
    // The relocation the test before approved (none when this one runs alone).
    const { data: approved } = check(
      await admin
        .from("robot_relocation")
        .select("robot_id, to_station_id")
        .eq("org_id", NET_ORG_ID)
        .eq("status", "approved")
        .limit(1),
      "approved",
    );
    const first = robots![0];
    const home = stations!.find((st) => st.id === first.home_station_id)!;

    await login(page, "ops@example.com", "/operasyon/filo");
    const list = page.getByTestId("fleet-stations");
    await list.locator(`[data-station-id="${home.id}"]`).click();
    await expect(page).toHaveURL(new RegExp(`istasyon=${home.id}`));
    const panel = page.getByTestId("fleet-station-panel");
    await expect(panel.getByRole("heading", { name: home.name })).toBeVisible();
    // Every robot is docked at home (state.dock), idle.
    const docked = panel.getByTestId("fleet-station-docked");
    await expect(docked).toContainText(first.name);
    await expect(docked).toContainText("bekliyor");
    await expect(panel.getByTestId("fleet-station-home")).toContainText(first.name);
    await expect(panel.getByTestId("fleet-station-home")).toContainText("burada");
    await expect(panel.getByRole("link", { name: "Plan sayfası" })).toHaveAttribute(
      "href",
      `/operasyon/plan?org=${NET_ORG_ID}`,
    );

    if (approved!.length) {
      const to = stations!.find((st) => st.id === approved![0].to_station_id)!;
      const mover = robots!.find((r) => r.id === approved![0].robot_id)!;
      await list.locator(`[data-station-id="${to.id}"]`).click();
      await expect(panel.getByRole("heading", { name: to.name })).toBeVisible();
      await expect(panel.getByTestId("fleet-station-relocating")).toContainText(mover.name);
      await expect(panel.getByTestId("fleet-station-relocating")).toContainText("Geçiş onaylı");
    }

    // On the map: a click on a station opens its panel (no robot is drawn:
    // the robots report no position).
    await panel.getByRole("button", { name: "Kapat" }).click();
    await expect(panel).toHaveCount(0);
    const map = page.getByTestId("fleet-map");
    await mapReady(map);
    const other = stations!.find((st) => st.id !== home.id)!;
    await expect(map).toHaveAttribute("data-stations", new RegExp(other.id));
    const point = await map.evaluate(async (el, id) => {
      const m = (el as HTMLElement & { __map: import("maplibre-gl").Map }).__map;
      const source = m.getSource("stations") as import("maplibre-gl").GeoJSONSource;
      const data = (await source.getData()) as GeoJSON.FeatureCollection;
      const f = data.features.find((x) => x.properties?.id === id)!;
      const [lon, lat] = (f.geometry as GeoJSON.Point).coordinates;
      m.jumpTo({ center: [lon, lat], zoom: 17 });
      await new Promise((resolve) => m.once("idle", resolve));
      const p = m.project([lon, lat]);
      return { x: p.x, y: p.y };
    }, other.id);
    await map.click({ position: point });
    await expect(page.getByTestId("fleet-station-panel")).toHaveAttribute(
      "data-station-id",
      other.id,
    );

    // A robot's name in the panel opens the robot.
    await list.locator(`[data-station-id="${home.id}"]`).click();
    await page.getByTestId("fleet-station-docked").locator(`[data-robot-id="${first.id}"]`).click();
    await expect(page.getByTestId("fleet-robot-panel")).toHaveAttribute("data-robot-id", first.id);
    await expect(page.getByTestId("fleet-station-panel")).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`robot=${first.id}`));
    await expect(page).not.toHaveURL(/istasyon=/);
  });
});
