import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// Pruning advice trial (İP22, docs/budama-onerisi.md): ops see synthetic trees
// with suggested branches, answer, download the answers; AR only where the
// browser has it. No other role reaches it.

const PASSWORD = "orchados-dev";
const PATH = "/operasyon/budama";

async function login(page: Page, email: string, next: string) {
  await page.goto(`/giris?next=${encodeURIComponent(next)}`);
  await page.getByLabel("E-posta").fill(email);
  await page.getByLabel("Parola").fill(PASSWORD);
  await page.getByRole("button", { name: "Giriş yap" }).click();
}

async function open(page: Page) {
  await login(page, "ops@example.com", PATH);
  await page.waitForURL((url) => url.pathname === PATH);
  await expect(page.getByTestId("pruning-trial")).toHaveAttribute("data-scene", "ready", {
    timeout: 30_000,
  });
}

test("suggested branches, answers kept and downloaded, no AR in this browser", async ({ page }) => {
  await open(page);
  await expect(page.getByText("gerçek ağaçta budama kararı için kullanılmaz")).toBeVisible();
  const branches = page.getByTestId("pruning-branch");
  expect(await branches.count()).toBeGreaterThan(1);
  await branches.first().getByRole("button", { name: "Kestim" }).click();
  await branches.nth(1).getByRole("button", { name: "Kesmedim" }).click();
  await expect(branches.first()).toHaveAttribute("data-decision", "cut");
  await expect(page.getByTestId("pruning-ar-free")).toHaveCount(0);
  await expect(page.getByText("Bu tarayıcıda AR yok")).toBeVisible();

  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);

  await page.reload();
  await expect(branches.first()).toHaveAttribute("data-decision", "cut");
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Cevapları indir" }).click(),
  ]);
  const body = JSON.parse(readFileSync((await file.path())!, "utf8"));
  expect(body.schema).toBe("orchados.pruning_feedback/1");
  expect(body.items.map((x: { decision: string }) => x.decision).sort()).toEqual(["cut", "kept"]);
});

test("a refused camera says so and the trial goes on", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "xr", {
      configurable: true,
      value: {
        isSessionSupported: async (mode: string) => mode === "immersive-ar",
        requestSession: async () => {
          throw new DOMException("denied", "NotAllowedError");
        },
        addEventListener: () => {},
        removeEventListener: () => {},
      },
    });
  });
  await open(page);
  await page.getByTestId("pruning-ar-free").click();
  const overlay = page.getByTestId("pruning-ar-overlay");
  await expect(overlay).toHaveAttribute("data-phase", "intro");
  await page.getByTestId("pruning-ar-start").click();
  await expect(overlay).toHaveAttribute("data-phase", "error");
  await expect(overlay.getByRole("alert")).toContainText("başlatılamadı");
  await page.getByTestId("pruning-ar-exit").click();
  await expect(overlay).toHaveCount(0);
  await expect(page.getByTestId("pruning-ar-pair")).toBeVisible();
});

test("an owner does not reach it", async ({ page }) => {
  await login(page, "owner@example.com", "/portal");
  await page.waitForURL((url) => url.pathname.startsWith("/portal"));
  const response = await page.goto(PATH);
  expect(response!.status()).toBe(403);
});
