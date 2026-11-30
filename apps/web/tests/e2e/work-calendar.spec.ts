import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import type { Database } from "../../src/lib/database.types";
import { DRY_CELL, FAIR, RAINY, recordDryPast, recordRun, WET_CELL } from "../forecast-fixture";
import { purgeForecast, purgeParcels } from "../local-db";
import { resolveSupabaseEnv } from "../local-supabase";

// The work calendar end to end (IP20, docs/calisma-takvimi.md §6), as
// ops@example.com: a visit planned for a rainy tomorrow is on the dashboard and
// first in the calendar; the planning form shows the picked parcel's days and
// takes one from the strip; the visit page marks its day; without a forecast
// the same screens say so and planning still works. Keyboard, axe and a phone.

const PASSWORD = "orchados-dev";
const ORG = "b0000000-0000-4000-8000-000000000001";
const run = Date.now().toString(36);
const DRY = { id: randomUUID(), name: `Kuru Bahçe ${run}` };
const WET = { id: randomUUID(), name: `Islak Bahçe ${run}` };

const env = resolveSupabaseEnv();
const admin = createClient<Database>(env.url, env.serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const day = (offset: number) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(
    new Date(Date.now() + offset * 86_400_000),
  );
const NONE = "Tahmin yok";

let visitId = "";

async function login(page: Page, next: string) {
  await page.goto(`/giris?next=${encodeURIComponent(next)}`);
  await page.getByLabel("E-posta").fill("ops@example.com");
  await page.getByLabel("Parola").fill(PASSWORD);
  await page.getByRole("button", { name: "Giriş yap" }).click();
  await page.waitForURL((url) => url.pathname === next);
}

async function expectAccessible(page: Page, what: string) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`),
    what,
  ).toEqual([]);
}

test.beforeAll(async () => {
  await purgeForecast();
  const now = new Date().toISOString();
  for (const [parcel, cell, values] of [
    [DRY, DRY_CELL, FAIR],
    [WET, WET_CELL, RAINY],
  ] as const) {
    const { error } = await admin.from("parcel").insert({
      ...parcel,
      org_id: ORG,
      position: `SRID=4326;POINT(${cell.lon} ${cell.lat})`,
      position_uncertainty_m: 5,
      estimated_area_m2: 10_000,
      status: "active_monitoring",
    });
    if (error) throw error;
    await recordDryPast(cell, now);
    await recordRun(cell, { now, values });
  }
  const visit = await admin
    .from("session")
    .insert({
      org_id: ORG,
      parcel_id: WET.id,
      kind: "periodic_scan",
      status: "planned",
      planned_date: day(1),
      methodology_version: "methodology-v0.2",
    })
    .select("id")
    .single();
  if (visit.error) throw visit.error;
  visitId = visit.data.id;
});

test.afterAll(async () => {
  await purgeForecast();
  await purgeParcels([DRY.id, WET.id]);
});

test("ops sees the weather of planned work and plans with it", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page, "/operasyon");

  // Dashboard: one job is not suitable tomorrow.
  const count = page.getByTestId("work-counts").locator('[data-stat="tomorrow"]');
  await expect(count).toContainText("1");
  await expect(count).toContainText("yarın uygun olmayan iş");
  await expectAccessible(page, "dashboard");
  await count.click();
  await page.waitForURL("**/operasyon/hava");

  // Calendar: the unsuitable job first, with its reasons and the fixed note.
  const nav = page.getByRole("navigation", { name: "Operasyon" });
  await expect(nav.getByRole("link", { name: "Çalışma takvimi" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const first = page.getByTestId("work-calendar").locator("tbody tr").first();
  await expect(first).toHaveAttribute("data-job-id", visitId);
  await expect(first).toContainText("Uygun değil");
  await expect(first).toContainText(WET.name);
  await expect(first).toContainText("Engel: Çalışma saatlerinde yağmur bekleniyor");
  await expect(page.getByTestId("forecast-note")).toContainText("Son karar sahada verilir.");
  await expectAccessible(page, "calendar");

  // The visit: its day is marked and open.
  await first.getByRole("link", { name: "Periyodik tarama" }).click();
  await page.waitForURL(`**/operasyon/ziyaret/${visitId}`);
  const strip = page.getByTestId("day-strip");
  await expect(strip.getByRole("tab")).toHaveCount(10);
  const planned = strip.getByRole("tab", { name: /Planlı/ });
  await expect(planned).toHaveAttribute("data-day", day(1));
  await expect(planned).toHaveAttribute("aria-selected", "true");
  await expect(planned).toHaveAttribute("data-verdict", "unsuitable");
  await expect(strip.locator("[data-trend]")).toHaveCount(4);

  // Keyboard: one tab stop, arrows move between the days.
  await planned.focus();
  await page.keyboard.press("ArrowRight");
  await expect(strip.locator(`[role="tab"][data-day="${day(2)}"]`)).toBeFocused();
  await expect(strip.getByTestId("day-strip-panel")).toHaveAttribute("data-day", day(2));
  await page.keyboard.press("End");
  await expect(strip.getByTestId("day-strip-panel")).toHaveAttribute("data-day", day(9));
  await page.keyboard.press("Home");
  await expect(strip.getByTestId("day-strip-panel")).toHaveAttribute("data-day", day(0));

  // Planning another visit: the strip follows the parcel, the day goes into
  // the form.
  await page.goto("/operasyon/ziyaret/yeni");
  await expect(page.getByText("Tahmin için parsel seçin.")).toBeVisible();
  await page.locator('select[name="parcel_id"]').selectOption(WET.id);
  await expect(strip.locator(`[data-day="${day(2)}"][role="tab"]`)).toHaveAttribute(
    "data-verdict",
    "unsuitable",
  );
  await page.locator('select[name="parcel_id"]').selectOption(DRY.id);
  const fair = strip.locator(`[data-day="${day(4)}"][role="tab"]`);
  await expect(fair).toHaveAttribute("data-verdict", "suitable");
  await fair.click();
  await strip.getByRole("button", { name: "Bu günü seç" }).click();
  await expect(page.locator('input[name="planned_date"]')).toHaveValue(day(4));
  await expect(fair).toContainText("Seçili");
  await expectAccessible(page, "planning form");
  await page.getByRole("button", { name: "Ziyaret planla" }).click();
  await page.waitForURL((url) => url.searchParams.get("bilgi") === "planned");
  await page.goto("/operasyon/hava");
  await expect(
    page.getByTestId("work-calendar").locator("tbody tr").filter({ hasText: DRY.name }),
  ).toHaveAttribute("data-verdict", "suitable");

  // A phone: nothing scrolls sideways.
  await page.setViewportSize({ width: 360, height: 800 });
  for (const path of ["/operasyon/hava", `/operasyon/ziyaret/${visitId}`]) {
    await page.goto(path);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});

test("without a forecast the screens say so and planning still works", async ({ page }) => {
  await purgeForecast();
  await login(page, "/operasyon/hava");
  await expect(page.getByTestId("forecast-none")).toContainText(NONE);
  const row = page.locator(`tr[data-job-id="${visitId}"]`);
  await expect(row).toContainText(NONE);

  await page.goto(`/operasyon/ziyaret/${visitId}`);
  await expect(page.getByTestId("forecast-none")).toBeVisible();

  // Even when the forecast of the form cannot be read at all.
  await page.route("**/operasyon/hava/gunler**", (route) => route.abort());
  await page.goto(`/operasyon/ziyaret/yeni?parsel=${DRY.id}`);
  await expect(page.getByTestId("forecast-none")).toContainText(NONE);
  await page.locator('select[name="kind"]').selectOption("inventory");
  await page.locator('input[name="planned_date"]').fill(day(6));
  await page.getByRole("button", { name: "Ziyaret planla" }).click();
  await page.waitForURL((url) => url.searchParams.get("bilgi") === "planned");
});
