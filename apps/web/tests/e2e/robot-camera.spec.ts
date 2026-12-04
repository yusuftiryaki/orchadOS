import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import type { Database } from "../../src/lib/database.types";
import { resolveSupabaseEnv } from "../local-supabase";
import { FakeRobot } from "../support/fake-robot";
import { stubTiles } from "./map-helpers";

// The robot camera block on the request page's live card (spec
// 2026-12-04-filo-haritasi-design.md §5.7): a fake robot reports a front
// camera without a live view; the card shows "Fotoğraf" and no "Canlı"; ops
// ask for a photo, the robot uploads a synthetic JPEG and reports it, and its
// thumbnail appears without a reload and opens large.

const PASSWORD = "orchados-dev";
const env = resolveSupabaseEnv();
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
  await page.waitForURL((url) => url.pathname === next);
}

// Ops sends the fixture's request to the robot over the API (the dispatch
// form has its own test in robot-mowing.spec.ts).
async function dispatch() {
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
}

test.beforeEach(async () => {
  const { data, error } = await testing.rpc("seed_robot_sim");
  if (error) throw error;
  fx = data as typeof fx;
  // Earlier photo requests of the seed robot are no longer too_soon.
  await testing.rpc("age_robot_camera_requests", { p_robot_id: fx.robot_id, p_seconds: 60 });
  robot = new FakeRobot({
    email: "robot@example.com",
    password: PASSWORD,
    robotId: fx.robot_id,
    camera: { front: true },
  });
  await robot.start();
});

test.afterEach(async () => {
  await robot?.stop();
  robot = null;
});

test.afterAll(async () => {
  await testing.rpc("purge_robot_sim");
});

test("ops ask the robot for a photo from the live card and see it", async ({ page }) => {
  test.setTimeout(90_000);
  await dispatch();
  // The robot takes the order and holds mid-way: its states carry the camera.
  const run = robot!.runNextOrder({ pauseAfterPoints: 20, timeoutMs: 60_000 });
  await expect.poll(() => robot!.phase, { timeout: 15_000 }).toBe("holding");

  await stubTiles(page);
  await login(page, "ops@example.com", `/operasyon/hizmet/${fx.request_id}`);
  const camera = page.getByTestId("robot-camera");
  await expect(camera).toBeVisible();
  await expect(camera.locator('[data-camera-action="front"]')).toBeVisible();
  // No live view reported: no "Canlı"; no 360° camera: no "360°".
  await expect(camera.locator('[data-camera-action="live"]')).toHaveCount(0);
  await expect(camera.locator('[data-camera-action="pano360"]')).toHaveCount(0);

  await camera.locator('[data-camera-action="front"]').click();
  // The robot answers (earlier photos of the seed robot may be listed too).
  await expect.poll(() => robot!.snapshotsSent.length, { timeout: 20_000 }).toBe(1);
  const thumb = camera.locator(`li[data-snapshot-id="${robot!.snapshotsSent[0]}"]`);
  await expect(thumb).toBeVisible({ timeout: 20_000 });
  await expect(thumb.locator("img")).toHaveJSProperty("complete", true);
  await expect(thumb).toContainText("istenen");
  await expect(thumb).toContainText("bu görevde");
  // Newest first.
  await expect(camera.getByTestId("robot-snapshots").locator("li").first()).toHaveAttribute(
    "data-snapshot-id",
    robot!.snapshotsSent[0],
  );

  await thumb.getByRole("button").click();
  await expect(page.getByTestId("robot-snapshot-large")).toBeVisible();
  const naturalWidth = await page
    .getByTestId("robot-snapshot-large")
    .evaluate((img: HTMLImageElement) => img.naturalWidth);
  expect(naturalWidth).toBe(64);

  // End the order so the robot is free for the next test.
  await page.getByRole("dialog").getByRole("button", { name: "Kapat" }).click();
  await page.locator('[data-robot-command="abort"]').click();
  expect((await run).outcome).toBe("aborted");
});
