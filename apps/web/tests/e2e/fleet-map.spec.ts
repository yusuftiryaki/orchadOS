import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page } from "@playwright/test";
import type { Database } from "../../src/lib/database.types";
import { resolveSupabaseEnv } from "../local-supabase";
import { FakeRobot } from "../support/fake-robot";
import { stubTiles } from "./map-helpers";

// The fleet map /operasyon/filo (spec 2026-12-04-filo-haritasi-design.md §4):
// a fake robot speaking orchados.robot/1 on the robot sim fixture
// (supabase/testing/robot.sql) shows on the map and in the list; selecting it
// opens the panel and its pause command reaches the robot; a robot gone
// silent with an open mission lands in the attention list; without robots the
// page says so. Field staff see the map without commands; owners and viewers
// never reach it or its data.

const PASSWORD = "orchados-dev";
const ROBOT_EMAIL = "robot@example.com";

const env = resolveSupabaseEnv();
// The testing schema is not in the generated types (they cover public only).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const testing = createClient<any, "testing">(env.url, env.serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
  db: { schema: "testing" },
});

let fx: { request_id: string; robot_id: string };
let robot: FakeRobot | null = null;

async function login(page: Page, email: string, next: string) {
  await page.goto(`/giris?next=${encodeURIComponent(next)}`);
  await page.getByLabel("E-posta").fill(email);
  await page.getByLabel("Parola").fill(PASSWORD);
  await page.getByRole("button", { name: "Giriş yap" }).click();
  await page.waitForURL((url) => url.pathname !== "/giris");
}

async function signedIn(browser: Browser, email: string, next: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await stubTiles(page);
  await login(page, email, next);
  return { context, page };
}

async function opsClient() {
  const ops = createClient<Database>(env.url, env.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await ops.auth.signInWithPassword({
    email: "ops@example.com",
    password: PASSWORD,
  });
  if (error) throw error;
  return ops;
}

// Ops sends the fixture's request to the seed robot (the request page's form
// has its own test in robot-mowing.spec.ts); the fake robot drives 40 points
// and holds there until a command comes. The run's outcome is returned in an
// object, handled from the start: stopping the robot rejects it, maybe before
// the caller awaits it.
async function dispatchAndHold(): Promise<{ run: Promise<unknown> }> {
  const ops = await opsClient();
  const { error } = await ops.rpc("ops_dispatch_robot_mission", {
    p_request_id: fx.request_id,
    p_robot_id: fx.robot_id,
  });
  if (error) throw error;
  await ops.auth.signOut({ scope: "local" });
  const run = robot!.runNextOrder({ pauseAfterPoints: 40, timeoutMs: 60_000 });
  run.catch(() => {});
  await expect.poll(() => robot!.phase, { timeout: 15_000 }).toBe("holding");
  return { run };
}

// Whether the page has joined the robot's private channel: the Realtime
// server's ok reply to the join of realtime:robot:<id>. Listens from now on.
function channelJoins(page: Page, robotId: string): () => number {
  let joins = 0;
  const topic = `realtime:robot:${robotId}`;
  page.on("websocket", (ws) => {
    ws.on("framereceived", ({ payload }) => {
      const text = typeof payload === "string" ? payload : payload.toString();
      if (text.includes(topic) && text.includes("phx_reply") && text.includes('"ok"')) joins += 1;
    });
  });
  return () => joins;
}

// The robots drawn on the map (its "robots" GeoJSON source).
async function robotsOnMap(page: Page): Promise<string[]> {
  const map = page.getByTestId("fleet-map");
  await expect(map).toHaveAttribute("data-map-ready", "true");
  return map.evaluate(async (el) => {
    const m = (el as HTMLElement & { __map: import("maplibre-gl").Map }).__map;
    const source = m.getSource("robots") as import("maplibre-gl").GeoJSONSource;
    const data = (await source.getData()) as GeoJSON.FeatureCollection;
    return data.features.map((f) => String(f.properties?.id));
  });
}

test.beforeEach(async () => {
  const { data, error } = await testing.rpc("seed_robot_sim");
  if (error) throw error;
  fx = data as typeof fx;
  robot = new FakeRobot({ email: ROBOT_EMAIL, password: PASSWORD, robotId: fx.robot_id });
  await robot.start();
});

test.afterEach(async () => {
  await robot?.stop();
  robot = null;
});

test.afterAll(async () => {
  await testing.rpc("purge_robot_sim");
});

test("ops sees the robot on the map and in the list, selects it and pauses it", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  // The page listens on the robot's channel before the robot drives (it
  // drives without delay and sends its positions live).
  const context = await browser.newContext();
  const page = await context.newPage();
  await stubTiles(page);
  const joined = channelJoins(page, fx.robot_id);
  await login(page, "ops@example.com", "/operasyon/filo");
  await expect(
    page
      .getByRole("navigation", { name: "Operasyon" })
      .getByRole("link", { name: "Filo", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  const row = page.getByTestId("fleet-robots").locator(`[data-robot-id="${fx.robot_id}"]`);
  await expect(row).toContainText("MARABA-I sim");
  await expect.poll(joined, { timeout: 15_000 }).toBeGreaterThan(0);

  const { run } = await dispatchAndHold();
  await expect(row).toContainText("Çalışıyor", { timeout: 20_000 });
  await expect.poll(() => robotsOnMap(page), { timeout: 15_000 }).toContain(fx.robot_id);
  await expect(page.getByTestId("fleet-map")).toHaveAttribute("data-robots", fx.robot_id);

  // The basemap: satellite by default; the street map on the toggle,
  // remembered in this browser (checked after a reload below).
  const map = page.getByTestId("fleet-map");
  await expect(map).toHaveAttribute("data-basemap", "satellite");
  await expect(page.getByTestId("fleet-basemap")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("fleet-basemap").click();
  await expect(map).toHaveAttribute("data-basemap", "osm");
  await expect(map).toHaveAttribute("data-map-ready", "true");
  await expect.poll(() => robotsOnMap(page), { timeout: 15_000 }).toContain(fx.robot_id);

  await row.click();
  await expect(page).toHaveURL(new RegExp(`robot=${fx.robot_id}`));
  const panel = page.getByTestId("fleet-robot-panel");
  await expect(panel.getByRole("heading", { name: "MARABA-I sim" })).toBeVisible();
  await expect(panel.getByTestId("fleet-robot-state")).toHaveText("Çalışıyor");

  await panel.locator('[data-robot-command="pause"]').click();
  await expect(page.getByText("Komut robota gönderildi.")).toBeVisible();
  await expect(page.getByTestId("fleet-robot-panel").getByTestId("fleet-robot-state")).toHaveText(
    "Duraklatıldı",
    { timeout: 20_000 },
  );
  await expect(
    page.getByTestId("fleet-robot-panel").locator('[data-robot-command="resume"]'),
  ).toBeVisible();

  await page.reload();
  await expect(page.getByTestId("fleet-map")).toHaveAttribute("data-basemap", "osm");
  await expect(page.getByTestId("fleet-basemap")).toHaveAttribute("aria-pressed", "false");

  await robot!.stop();
  // A paused robot waits for resume between polls; the run ends on its own.
  void run.catch(() => {});
  await context.close();
});

test("a silent robot with an open mission is in the attention list", async ({ browser }) => {
  test.setTimeout(120_000);
  const { run } = await dispatchAndHold();
  // The robot drops off: no more states; its last one is five minutes old.
  await robot!.stop();
  await run.catch(() => {});
  const { error } = await testing.rpc("age_robot_state", {
    p_robot_id: fx.robot_id,
    p_seconds: 300,
  });
  if (error) throw error;

  const { context, page } = await signedIn(browser, "ops@example.com", "/operasyon/filo");
  const attention = page.getByTestId("fleet-attention");
  const alert = attention.locator(`[data-robot-id="${fx.robot_id}"]`);
  await expect(alert).toHaveAttribute("data-rule", "silent");
  await expect(alert).toContainText("Sessiz");
  await expect(alert).toContainText("5 dk");
  await expect(attention.getByRole("heading")).toHaveText("Dikkat (1)");

  await alert.click();
  await expect(page.getByTestId("fleet-robot-panel")).toContainText("Haber yok");
  await context.close();
});

test("field staff see the fleet without commands", async ({ browser }) => {
  test.setTimeout(120_000);
  const { run } = await dispatchAndHold();

  const { context, page } = await signedIn(
    browser,
    "field@example.com",
    `/operasyon/filo?robot=${fx.robot_id}`,
  );
  await expect(page).toHaveURL(new RegExp("/operasyon/filo"));
  const nav = page.getByRole("navigation", { name: "Operasyon" });
  // The fleet map and the station network (read only) are their two screens.
  await expect(nav.getByRole("link")).toHaveText(["Filo", "Yol ağı"]);
  // The frame's section links: Ofis and Filo, the fleet map current.
  const sections = page.getByRole("navigation", { name: "Bölümler" });
  await expect(sections.getByRole("link", { name: "Filo" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(sections.getByRole("link", { name: "Filo" })).toHaveAttribute(
    "href",
    "/operasyon/filo",
  );
  const panel = page.getByTestId("fleet-robot-panel");
  await expect(panel).toContainText("MARABA-I sim");
  await expect(panel.locator("[data-robot-command]")).toHaveCount(0);
  await expect(panel).toContainText("Komutları yalnız operasyon verebilir.");
  // The other operations screens stay closed.
  const other = await page.goto("/operasyon/robotlar");
  expect(other?.status()).toBe(403);

  await robot!.stop();
  await run.catch(() => {});
  await context.close();
});

for (const email of ["owner@example.com", "viewer@example.com"]) {
  test(`${email} never reaches the fleet map or its data`, async ({ browser }) => {
    const { context, page } = await signedIn(browser, email, "/portal");
    const response = await page.goto("/operasyon/filo");
    expect(response?.status()).toBe(403);
    await expect(page.getByTestId("forbidden")).toBeVisible();
    await expect(page.getByText("MARABA-I sim")).toHaveCount(0);
    const data = await page.request.get("/operasyon/filo/veri");
    expect(data.status()).toBe(403);
    await context.close();
  });
}

test("without robots the page says so", async ({ browser }) => {
  const ops = await opsClient();
  const off = await ops.rpc("ops_set_robot_active", { p_robot_id: fx.robot_id, p_active: false });
  if (off.error) throw off.error;
  try {
    const { context, page } = await signedIn(browser, "ops@example.com", "/operasyon/filo");
    const empty = page.getByTestId("fleet-empty");
    await expect(empty.getByRole("heading")).toHaveText("Henüz robot yok");
    await expect(empty.getByRole("link", { name: "Robotlara git" })).toHaveAttribute(
      "href",
      "/operasyon/robotlar",
    );
    await expect(page.getByTestId("fleet-map")).toHaveCount(0);
    await context.close();
  } finally {
    const on = await ops.rpc("ops_set_robot_active", { p_robot_id: fx.robot_id, p_active: true });
    await ops.auth.signOut({ scope: "local" });
    if (on.error) throw on.error;
  }
});
