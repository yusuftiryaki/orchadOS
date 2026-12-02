import { expect, test } from "@playwright/test";
import { createPruningLinkAsOps } from "../local-db";
import { DEMO_TOUR_READY } from "./global-setup";

// The worker's pruning link (İP22,
// docs/superpowers/specs/2026-12-02-budama-usta-baglantisi-design.md §3): a
// signed-out phone opens /budama#<token> and sees the parcel's trees and the
// suggested branches in 3D; AR only where the browser has it (not Chromium
// here). The token stays in the fragment and the request body. Runs on the
// demo tour dataset (parcel A's advice, dataset version 10).

test.skip(!process.env[DEMO_TOUR_READY], "demo tour dataset not loaded (needs uv)");

const PARCEL_A = "de100000-0000-4000-8000-000000000001";

let token = "";

test.beforeAll(async () => {
  token = await createPruningLinkAsOps(PARCEL_A);
});

test("a valid link shows the trees, the advice in 3D and no AR here", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const urls: string[] = [];
  page.on("request", (request) => urls.push(request.url()));

  await page.goto(`/budama#${token}`);
  const root = page.getByTestId("pruning-link");
  await expect(root).toHaveAttribute("data-state", "ready", { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "Örnek Bahçe – Kuzey" })).toBeVisible();
  await expect(page.getByText("Son geçerlilik:")).toBeVisible();
  await expect(page.getByText("Deneme verisi: öneriler sentetik ağaçlardan.")).toBeVisible();

  const trees = page.getByTestId("pruning-link-tree");
  await expect(trees.filter({ hasText: /\d+ kesim/ }).first()).toBeVisible();
  const sapling = trees.filter({ hasText: "S3-11" });
  await expect(sapling).toContainText("ölçülmedi");
  await expect(sapling).toBeDisabled();

  await trees.filter({ hasText: /^S1-1\b/ }).click();
  await expect(page.getByTestId("pruning-link-viewer")).toHaveAttribute("data-scene", "ready", {
    timeout: 30_000,
  });
  await expect(page.locator("[data-testid=pruning-link-viewer] canvas")).toBeVisible();
  await expect(
    page.getByText("Bu telefonda kamera görünümü yok; ağacı aşağıda çevirerek inceleyin."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Kamerada aç" })).toHaveCount(0);
  // The demo link's empty-ground trial lives behind the camera entry: none
  // without WebXR.
  await expect(page.getByRole("button", { name: "Boş alanda" })).toHaveCount(0);

  expect(urls.length).toBeGreaterThan(0);
  expect(urls.filter((u) => u.includes(token))).toEqual([]);
  await context.close();
});

test("an unknown token is an invalid link", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`/budama#${"0".repeat(64)}`);
  await expect(page.getByTestId("pruning-link")).toHaveAttribute("data-state", "invalid", {
    timeout: 30_000,
  });
  await expect(
    page.getByText("Bu bağlantı geçerli değil. Bahçe sahibinden yenisini isteyin."),
  ).toBeVisible();
  await context.close();
});

test("no token is an invalid link, and nothing is asked of the server", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const posts: string[] = [];
  page.on("request", (r) => r.method() === "POST" && posts.push(r.url()));
  await page.goto("/budama");
  await expect(
    page.getByText("Bu bağlantı geçerli değil. Bahçe sahibinden yenisini isteyin."),
  ).toBeVisible();
  expect(posts.filter((u) => u.includes("/budama/veri"))).toEqual([]);
  await context.close();
});
