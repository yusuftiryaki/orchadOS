import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import type { Database } from "../../src/lib/database.types";
import { resolveSupabaseEnv } from "../local-supabase";
import { login } from "./map-helpers";

// The plan screen's relocation card (spec 2026-12-05-istasyon-agi-design.md
// §9, §11 "e2e"): with the station network on, a planner proposal shows its
// reason as a sentence; ops approves it ("Onayla") and the row becomes
// approved. The integration test's synthetic org "Ağ sim"
// (supabase/testing/network.sql) with ops added, removed before and after.

const PASSWORD = "orchados-dev";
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
