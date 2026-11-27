import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { createPortalFixture, PORTAL, purgePortalFixture } from "../integration/portal-fixture";
import { PORTAL_WEATHER, recordPortalWeather } from "../integration/weather-fixture";
import { purgeWeather } from "../local-db";
import { resolveSupabaseEnv } from "../local-supabase";
import { SEED_USERS } from "./expert-fixtures";

// İP19: "Ziyaretler arası hava" on the owner's report card, after the tree
// sections, on a desktop and a phone screen; the expert's weather panel on the
// visit summary. Synthetic weather for the portal fixture's parcel
// (tests/integration/weather-fixture.ts), removed afterwards. With
// WEATHER_SCREENSHOTS=<dir> the tests also save screenshots there.

test.describe.configure({ mode: "serial" });

const shots = process.env.WEATHER_SCREENSHOTS;

test.beforeAll(async () => {
  const env = resolveSupabaseEnv();
  const admin = createClient(env.url, env.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  await purgeWeather();
  await createPortalFixture(admin as never);
  recordPortalWeather();
  // The seed expert reviews in the fixture's org (purgeOrg removes it).
  const { error } = await admin
    .from("membership")
    .insert({ org_id: PORTAL.org, user_id: SEED_USERS.expert, role: "expert" });
  if (error) throw error;
});
test.afterAll(async () => {
  await purgePortalFixture();
  await purgeWeather();
});

const REPORT = `/portal/parsel/${PORTAL.parcelA}`;

async function login(page: Page, email: string, next: string) {
  await page.goto(`/giris?next=${encodeURIComponent(next)}`);
  await page.getByLabel("E-posta").fill(email);
  await page.getByLabel("Parola").fill(PORTAL.password);
  await page.getByRole("button", { name: "Giriş yap" }).click();
  await page.waitForURL(next);
}

async function checkBox(page: Page) {
  const box = page.getByTestId("weather-box");
  await box.scrollIntoViewIfNeeded();
  await expect(box.getByRole("heading", { level: 3 })).toHaveText(
    `Ziyaretler arası hava · ${PORTAL_WEATHER.period}`,
  );
  await expect(box.getByTestId("weather-line")).toHaveText(PORTAL_WEATHER.lines);
  await expect(box.getByTestId("weather-note")).toHaveText(
    `${PORTAL_WEATHER.source} ${PORTAL_WEATHER.preliminary}`,
  );
  // In the report card details, after the dimensions and measurements.
  const following = await page.locator("#karne").evaluate((el) => {
    const dims = el.querySelector('[data-testid="dimensions"]')!;
    const weather = el.querySelector('[data-testid="weather-box"]')!;
    return Boolean(dims.compareDocumentPosition(weather) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  expect(following).toBe(true);
  return box;
}

test("the owner sees the weather between visits on the report card", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page, PORTAL.users.owner, REPORT);
  const box = await checkBox(page);
  if (shots) await box.screenshot({ path: `${shots}/portal-weather-1440.png` });
});

test("on a phone the box fits the screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, PORTAL.users.owner, REPORT);
  const box = await checkBox(page);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  if (shots) await box.screenshot({ path: `${shots}/portal-weather-390.png` });
});

test("the expert sees the weather panel on the visit summary", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const summary = `/uzman/ziyaret/${PORTAL.visitPub}/ozet`;
  await login(page, "expert@example.com", summary);
  const panel = page.getByTestId("expert-weather");
  await panel.scrollIntoViewIfNeeded();
  await expect(panel.getByRole("heading", { level: 3 })).toContainText(PORTAL_WEATHER.period);
  await expect(panel.getByTestId("expert-weather-chart")).toBeVisible();
  await expect(panel.getByTestId("expert-weather-owner")).toContainText(PORTAL_WEATHER.lines[1]);
  const facts = panel.getByTestId("expert-weather-facts");
  await expect(facts).toContainText("ET0 120 mm · su açığı 90 mm");
  await expect(facts).toContainText("Geç don olası");
  await expect(facts).toContainText("Sentetik, parsele");
  if (shots) await panel.screenshot({ path: `${shots}/expert-weather-1440.png` });
});
