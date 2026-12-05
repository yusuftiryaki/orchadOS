import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import type { Database } from "../../src/lib/database.types";
import { resolveSupabaseEnv } from "../local-supabase";
import { login } from "./map-helpers";

// The plan screen's relocation card (spec 2026-12-05-istasyon-agi-design.md
// §9, §11 "e2e"): with the station network on, a planner proposal shows its
// reason as a sentence; ops approves it ("Onayla") and the row becomes
// approved. A test org of its own ("zz Ağ plan e2e", sorted after the seed
// org) with two stations and a robot, removed before and after.

const PASSWORD = "orchados-dev";
const ORG = "e2e00000-0000-4000-8000-0000000000aa";
const OPS_USER = "a0000000-0000-4000-8000-000000000005";
const HOME = "e2e10000-0000-4000-8000-0000000000aa";
const NORTH = "e2e20000-0000-4000-8000-0000000000aa";
const DEVICE = "e2e00000-0000-4000-8000-0000000000ab";
const ROBOT = "e2e00000-0000-4000-8000-0000000000ac";
const RELOCATION = "e2e00000-0000-4000-8000-0000000000ad";
const ROBOT_EMAIL = "network-plan-e2e@robots.orchados.invalid";
const MODEL = "91600000-0000-4000-8000-000000000001";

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
  check(await admin.from("org").insert({ id: ORG, name: "zz Ağ plan e2e" }), "org");
  check(
    await admin.from("membership").insert({ org_id: ORG, user_id: OPS_USER, role: "ops" }),
    "membership",
  );
  check(
    await admin.from("fleet_planner_org").insert({
      org_id: ORG,
      fleet_planner_enabled: true,
      station_network_enabled: true,
    }),
    "switches",
  );
  check(
    await admin.from("station").insert([
      {
        id: HOME,
        org_id: ORG,
        name: "Güney istasyonu",
        location: "SRID=4326;POINT(38.6 38.6)",
        charge_slots: 2,
        kind: "charge",
        dock_heading_deg: 90,
      },
      {
        id: NORTH,
        org_id: ORG,
        name: "Kuzey istasyonu",
        location: "SRID=4326;POINT(38.6 38.63)",
        charge_slots: 2,
        kind: "charge",
        dock_heading_deg: 180,
      },
    ]),
    "stations",
  );
  const user = await admin.auth.admin.createUser({
    email: ROBOT_EMAIL,
    password: PASSWORD,
    email_confirm: true,
    app_metadata: { robot: true },
  });
  if (user.error) throw user.error;
  check(
    await admin.from("device").insert({
      id: DEVICE,
      org_id: ORG,
      kind: "robot",
      name: "MARABA-3",
      manufacturer: "orchadOS",
      model: "maraba_i",
      serial_number: "NETWORK-PLAN-E2E",
    }),
    "device",
  );
  check(
    await admin.from("robot").insert({
      id: ROBOT,
      org_id: ORG,
      device_id: DEVICE,
      robot_model_id: MODEL,
      auth_user_id: user.data.user.id,
      name: "MARABA-3",
      home_station_id: HOME,
    }),
    "robot",
  );
  check(
    await admin.from("robot_relocation").insert({
      id: RELOCATION,
      org_id: ORG,
      robot_id: ROBOT,
      from_station_id: HOME,
      to_station_id: NORTH,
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
  await expect(row).toContainText("MARABA-3");
  await expect(row).toContainText("Güney istasyonu → Kuzey istasyonu");
  await expect(row).toContainText(
    "Kuzey istasyonu: 14 saatlik iş karşılanmıyor; MARABA-3 robotunun önümüzdeki 7 günlük doluluğu %10; yol 4,2 km, 1 şarj durağı.",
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
