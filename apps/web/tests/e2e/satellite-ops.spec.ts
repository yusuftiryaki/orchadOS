import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// The staff's weed list (İP21, docs/uydu-izleme.md §4): ops open it from the
// menu, it says that it is an estimate owners do not see, and no other role
// reaches it. Without satellite rows every parcel reads "Veri yok".

const PASSWORD = "orchados-dev";
const PATH = "/operasyon/uydu";

async function login(page: Page, email: string, next: string) {
  await page.goto(`/giris?next=${encodeURIComponent(next)}`);
  await page.getByLabel("E-posta").fill(email);
  await page.getByLabel("Parola").fill(PASSWORD);
  await page.getByRole("button", { name: "Giriş yap" }).click();
}

test("ops see the list, accessible, with the estimate's limits", async ({ page }) => {
  await login(page, "ops@example.com", PATH);
  await page.waitForURL((url) => url.pathname === PATH);
  await expect(page.getByRole("heading", { name: "Uydudan ot tahmini" })).toBeVisible();
  await expect(page.getByText("sahibe gösterilmez")).toBeVisible();
  const rows = page.getByTestId("weed-signals").locator("tbody tr");
  expect(await rows.count()).toBeGreaterThan(0);
  await expect(rows.first()).toHaveAttribute("data-status", /.+/);
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);
});

test("an owner does not reach it", async ({ page }) => {
  await login(page, "owner@example.com", "/portal");
  await page.waitForURL((url) => url.pathname.startsWith("/portal"));
  const response = await page.goto(PATH);
  expect(response!.status()).toBe(403);
});
