import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page } from "@playwright/test";
import type { Database } from "../../src/lib/database.types";
import { resolveSupabaseEnv } from "../local-supabase";
import { FakeRobot } from "../support/fake-robot";
import { stubTiles } from "./map-helpers";

// Mowing by robot end to end (spec 2026-12-02-robot-koprusu-design.md §5.8,
// §7 acceptance 5): ops sends the robot sim fixture's request
// (supabase/testing/robot.sql) to the seed robot from the request page, a
// fake robot speaking orchados.robot/1 mows it while ops watches the live card
// and pauses and resumes it; the coverage shows once the robot is done, and
// ops closes the job with the "show the owner" box. The owner (owner@, owner
// of the fixture parcel) then sees the mowed area and its ratio on the
// request page, never the robot's name, track or events; with the box
// unticked the owner sees no coverage.

const PASSWORD = "orchados-dev";
const ROBOT_EMAIL = "robot@example.com";
// The seed robot's name (supabase/seed.sql): ops only.
const ROBOT_NAME = "MARABA-I sim";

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
  await page.waitForURL((url) => url.pathname === next);
}

async function signedIn(browser: Browser, email: string, next: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await stubTiles(page);
  await login(page, email, next);
  return { context, page };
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

// Before and after photos are required to close a job: added as ops over the
// API (the photo upload has its own test in service-mowing.spec.ts).
async function addProofPhotos(requestId: string) {
  const ops = createClient<Database>(env.url, env.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const signIn = await ops.auth.signInWithPassword({
    email: "ops@example.com",
    password: PASSWORD,
  });
  if (signIn.error) throw signIn.error;
  for (const [phase, hash] of [
    ["before", "e5".repeat(32)],
    ["after", "f6".repeat(32)],
  ] as const) {
    const { error } = await ops.rpc("ops_add_service_photo", {
      p_id: requestId,
      p_phase: phase,
      p_content_hash: hash,
      p_byte_size: 1000,
      p_mime_type: "image/jpeg",
    });
    if (error) throw error;
  }
  await ops.auth.signOut({ scope: "local" });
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

test("ops dispatches to robot, watches it, completes with coverage; owner sees coverage", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const requestPath = `/operasyon/hizmet/${fx.request_id}`;
  const { context: opsContext, page: ops } = await signedIn(
    browser,
    "ops@example.com",
    requestPath,
  );

  const joined = channelJoins(ops, fx.robot_id);
  const form = ops.getByTestId("service-robot-dispatch-form");
  await form.locator('select[name="robot_id"]').selectOption(fx.robot_id);
  await form.getByRole("button", { name: "Robota gönder" }).click();
  await expect(
    ops.getByText("Görev robota gönderildi. Robot kabul edince durumu burada görünür."),
  ).toBeVisible();
  const card = ops.getByTestId("robot-live-card");
  await expect(card).toBeVisible();
  // The card listens on the robot's channel before the robot starts driving
  // (it drives without delay): every state below comes live.
  await expect.poll(joined, { timeout: 15_000 }).toBeGreaterThan(0);

  // The robot fetches the order and holds after 40 points until a command comes.
  const run = robot!.runNextOrder({ pauseAfterPoints: 40, timeoutMs: 60_000 });
  const state = card.getByTestId("robot-mission-state");
  await expect(state).toHaveText("Çalışıyor", { timeout: 15_000 });
  await expect(card.getByText("Canlı", { exact: true })).toBeVisible();
  await expect.poll(() => robot!.phase, { timeout: 15_000 }).toBe("holding");

  await card.locator('[data-robot-command="pause"]').click();
  await expect(state).toHaveText("Duraklatıldı", { timeout: 15_000 });
  await card.locator('[data-robot-command="resume"]').click();
  await expect(state).toHaveText("Bitti", { timeout: 15_000 });
  expect((await run).outcome).toBe("done");

  // The mission row closes and the coverage appears without a reload.
  await expect(ops.getByTestId("robot-mission-status")).toHaveText("Bitti", { timeout: 15_000 });
  const ratio = ops.getByTestId("service-coverage-ratio");
  await expect(ratio).toHaveText(/^%\d+$/, { timeout: 15_000 });
  const pct = Number((await ratio.textContent())!.slice(1));
  expect(pct).toBeGreaterThanOrEqual(90);
  await expect(ops.getByTestId("service-coverage-map")).toBeVisible();

  await addProofPhotos(fx.request_id);
  const box = ops.getByTestId("service-show-coverage");
  await expect(ops.getByRole("radio", { name: "Robot" })).toBeChecked();
  await expect(box).toBeChecked();
  await ops.getByRole("button", { name: "İşi tamamlandı olarak kapat" }).click();
  await expect(ops.getByText("İş kapatıldı; sahibe bildirildi.")).toBeVisible();
  await expect(ops.getByTestId("service-coverage-owner")).toHaveText("Sahibe gösterildi");

  // The owner: the mowed area and its ratio, never the robot.
  const { context: ownerContext, page: owner } = await signedIn(
    browser,
    "owner@example.com",
    `/portal/hizmetler/${fx.request_id}`,
  );
  const coverage = owner.getByTestId("service-request-coverage");
  await expect(coverage.getByRole("heading", { name: "Biçilen alan" })).toBeVisible();
  await expect(owner.getByTestId("service-request-coverage-ratio")).toHaveText(
    `Biçilen alan: %${pct}`,
  );
  await expect(owner.getByTestId("robot-coverage-map")).toBeVisible();
  await expect(owner.getByText(ROBOT_NAME)).toHaveCount(0);
  expect(await owner.content()).not.toContain(ROBOT_NAME);

  await ownerContext.close();
  await opsContext.close();
});

test("owner sees no coverage when ops unchecks it", async ({ browser }) => {
  test.setTimeout(90_000);
  const requestPath = `/operasyon/hizmet/${fx.request_id}`;
  const { context: opsContext, page: ops } = await signedIn(
    browser,
    "ops@example.com",
    requestPath,
  );
  const run = robot!.runNextOrder({ timeoutMs: 60_000 });
  const form = ops.getByTestId("service-robot-dispatch-form");
  await form.locator('select[name="robot_id"]').selectOption(fx.robot_id);
  await form.getByRole("button", { name: "Robota gönder" }).click();
  expect((await run).outcome).toBe("done");
  await ops.reload();
  await expect(ops.getByTestId("service-coverage-ratio")).toHaveText(/^%\d+$/);

  await addProofPhotos(fx.request_id);
  const box = ops.getByTestId("service-show-coverage");
  await expect(box).toBeChecked();
  // The field crew: never shown (disabled); back to the robot, ticked again.
  await ops.getByRole("radio", { name: "Saha ekibi" }).check();
  await expect(box).toBeDisabled();
  await expect(box).not.toBeChecked();
  await ops.getByRole("radio", { name: "Robot" }).check();
  await expect(box).toBeEnabled();
  await expect(box).toBeChecked();
  await box.uncheck();
  await ops.getByRole("button", { name: "İşi tamamlandı olarak kapat" }).click();
  await expect(ops.getByText("İş kapatıldı; sahibe bildirildi.")).toBeVisible();
  await expect(ops.getByTestId("service-coverage-owner")).toHaveText("Sahibe gösterilmedi");

  const { context: ownerContext, page: owner } = await signedIn(
    browser,
    "owner@example.com",
    `/portal/hizmetler/${fx.request_id}`,
  );
  await expect(owner.getByTestId("service-request-status")).toHaveText("Tamamlandı");
  await expect(owner.getByTestId("service-request-proof")).toBeVisible();
  await expect(owner.getByTestId("service-request-coverage")).toHaveCount(0);
  await expect(owner.getByTestId("robot-coverage-map")).toHaveCount(0);
  await expect(owner.getByText(ROBOT_NAME)).toHaveCount(0);

  await ownerContext.close();
  await opsContext.close();
});
