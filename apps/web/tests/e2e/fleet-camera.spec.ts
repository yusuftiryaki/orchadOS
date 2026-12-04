import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page } from "@playwright/test";
import type { Database } from "../../src/lib/database.types";
import { resolveSupabaseEnv } from "../local-supabase";
import { FakeRobot, type RunOptions } from "../support/fake-robot";
import { stubTiles } from "./map-helpers";

// The robot camera on the fleet map /operasyon/filo (spec
// 2026-12-04-filo-haritasi-design.md §4.4, §5.6, §5.7, work package C): the
// panel of a fake robot with a front camera shows "Kamera"; a photo asked
// for there comes back as a thumbnail; a robot that paused itself and sent
// an automatic photo shows it in its attention row, opened large on a click;
// a robot without a camera has no camera block; field staff see the block
// (and may ask), owners never reach the screen or its data.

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

// A fake robot on the seed robot, with or without a front camera. It keeps
// reporting while it holds or is paused: a robot silent for a minute has no
// camera buttons and is "Sessiz" in the attention list.
async function startRobot(camera: boolean) {
  robot = new FakeRobot({
    email: ROBOT_EMAIL,
    password: PASSWORD,
    robotId: fx.robot_id,
    pollIntervalMs: 5_000,
    heartbeatMs: 10_000,
    ...(camera ? { camera: { front: true } } : {}),
  });
  await robot.start();
}

// Ops sends the fixture's request to the seed robot over the API; the fake
// robot runs it with `opts`. The run's outcome is returned in an object (an
// async function returning the promise itself would wait for the run) and
// handled from the start: stopping the robot rejects it.
async function dispatchAndRun(opts: RunOptions): Promise<{ run: Promise<unknown> }> {
  const ops = createClient<Database>(env.url, env.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const signIn = await ops.auth.signInWithPassword({
    email: "ops@example.com",
    password: PASSWORD,
  });
  if (signIn.error) throw signIn.error;
  const { error } = await ops.rpc("ops_dispatch_robot_mission", {
    p_request_id: fx.request_id,
    p_robot_id: fx.robot_id,
  });
  if (error) throw error;
  await ops.auth.signOut({ scope: "local" });
  const run = robot!.runNextOrder(opts);
  run.catch(() => {});
  return { run };
}

async function holding(): Promise<{ run: Promise<unknown> }> {
  const held = await dispatchAndRun({ pauseAfterPoints: 20, timeoutMs: 60_000 });
  await expect.poll(() => robot!.phase, { timeout: 15_000 }).toBe("holding");
  return held;
}

test.beforeEach(async () => {
  const { data, error } = await testing.rpc("seed_robot_sim");
  if (error) throw error;
  fx = data as typeof fx;
  // Earlier photo requests of the seed robot are no longer too_soon.
  await testing.rpc("age_robot_camera_requests", { p_robot_id: fx.robot_id, p_seconds: 60 });
});

test.afterEach(async () => {
  await robot?.stop();
  robot = null;
});

test.afterAll(async () => {
  await testing.rpc("purge_robot_sim");
});

test("ops ask for a photo from the fleet panel and see its thumbnail", async ({ browser }) => {
  test.setTimeout(120_000);
  await startRobot(true);
  const { run } = await holding();

  const { context, page } = await signedIn(
    browser,
    "ops@example.com",
    `/operasyon/filo?robot=${fx.robot_id}`,
  );
  const panel = page.getByTestId("fleet-robot-panel");
  await expect(panel.getByRole("heading", { name: "MARABA-I sim" })).toBeVisible();
  const camera = panel.getByTestId("robot-camera");
  await expect(camera.getByRole("heading", { name: "Kamera" })).toBeVisible();
  await expect(camera.locator('[data-camera-action="front"]')).toBeVisible();
  await expect(camera.locator('[data-camera-action="live"]')).toHaveCount(0);
  await expect(camera.locator('[data-camera-action="pano360"]')).toHaveCount(0);

  await camera.locator('[data-camera-action="front"]').click();
  await expect.poll(() => robot!.snapshotsSent.length, { timeout: 20_000 }).toBe(1);
  const thumb = camera.locator(`li[data-snapshot-id="${robot!.snapshotsSent[0]}"]`);
  await expect(thumb).toBeVisible({ timeout: 20_000 });
  await expect(thumb.locator("img")).toHaveJSProperty("complete", true);
  await expect(thumb).toContainText("istenen");
  await expect(thumb).toContainText("bu görevde");
  await thumb.getByRole("button").click();
  await expect(page.getByTestId("robot-snapshot-large")).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Kapat" }).click();

  // A holding robot: the panel's abort ends the order.
  await panel.locator('[data-robot-command="abort"]').click();
  await expect(run).resolves.toMatchObject({ outcome: "aborted" });
  await context.close();
});

test("a robot that paused itself shows its automatic photo in the attention row", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  await startRobot(true);
  await dispatchAndRun({ selfPause: { afterPoints: 20, ms: 300_000 }, timeoutMs: 60_000 });
  await expect.poll(() => robot!.autoSnapshotsSent.length, { timeout: 20_000 }).toBe(1);
  expect(robot!.phase).toBe("paused");
  const shot = robot!.autoSnapshotsSent[0];

  const { context, page } = await signedIn(browser, "ops@example.com", "/operasyon/filo");
  const attention = page.getByTestId("fleet-attention");
  const alert = attention.locator(`button[data-robot-id="${fx.robot_id}"]`);
  await expect(alert).toHaveAttribute("data-rule", "self_paused");
  // The read after the robot joined the list brings its photo.
  const thumb = attention.getByTestId("fleet-auto-snapshot");
  await expect(thumb).toHaveAttribute("data-snapshot-id", shot, { timeout: 20_000 });
  await expect(thumb.locator("img")).toHaveAttribute("loading", "lazy");
  await expect(thumb.locator("img")).toHaveJSProperty("complete", true);
  await expect(thumb).toHaveAccessibleName(/robot durdu/);

  await thumb.click();
  const large = page.getByTestId("robot-snapshot-large");
  await expect(large).toBeVisible();
  expect(await large.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(64);
  await expect(page.getByRole("dialog")).toContainText("robot durdu");
  await page.getByRole("dialog").getByRole("button", { name: "Kapat" }).click();

  // Robots without alerts have no thumbnail; the list has only this robot.
  await expect(attention.getByTestId("fleet-auto-snapshot")).toHaveCount(1);
  await context.close();
});

test("a robot without a camera has no camera block", async ({ browser }) => {
  test.setTimeout(120_000);
  await startRobot(false);
  await holding();

  const { context, page } = await signedIn(
    browser,
    "ops@example.com",
    `/operasyon/filo?robot=${fx.robot_id}`,
  );
  const panel = page.getByTestId("fleet-robot-panel");
  await expect(panel.getByTestId("fleet-robot-state")).toHaveText("Çalışıyor");
  await expect(panel.getByTestId("robot-camera")).toHaveCount(0);
  await expect(panel.getByTestId("fleet-camera-slot")).toBeHidden();
  await context.close();
});

test("field staff see the camera block and ask for a photo; owners get 403", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  await startRobot(true);
  await holding();

  const { context, page } = await signedIn(
    browser,
    "field@example.com",
    `/operasyon/filo?robot=${fx.robot_id}`,
  );
  const panel = page.getByTestId("fleet-robot-panel");
  await expect(panel.locator("[data-robot-command]")).toHaveCount(0);
  const camera = panel.getByTestId("robot-camera");
  await expect(camera.getByRole("heading", { name: "Kamera" })).toBeVisible();
  await camera.locator('[data-camera-action="front"]').click();
  await expect.poll(() => robot!.snapshotsSent.length, { timeout: 20_000 }).toBe(1);
  await expect(camera.locator(`li[data-snapshot-id="${robot!.snapshotsSent[0]}"]`)).toBeVisible({
    timeout: 20_000,
  });
  await context.close();

  const owner = await signedIn(browser, "owner@example.com", "/portal");
  const response = await owner.page.goto(`/operasyon/filo?robot=${fx.robot_id}`);
  expect(response?.status()).toBe(403);
  await expect(owner.page.getByTestId("robot-camera")).toHaveCount(0);
  const data = await owner.page.request.get(
    `/operasyon/filo/veri?alerts=${encodeURIComponent(`${fx.robot_id}:0`)}`,
  );
  expect(data.status()).toBe(403);
  await owner.context.close();
});
