import { createClient } from "@supabase/supabase-js";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import {
  ageDemoSessions,
  exhaustDemoCaps,
  purgeDemoAttempts,
  runDemoHousekeeping,
} from "../local-db";
import { resolveSupabaseEnv } from "../local-supabase";
import { DEMO_TOUR_READY } from "./global-setup";
import { collectErrors, COUNT_GL, glContexts, viewerTextures } from "./panorama-helpers";

// The demo tour end to end (docs/demo-turu.md §14): landing → /demo → start →
// the real owner portal with the banner and the twelve guided steps, real
// synthetic media from demo-media, watermarked PDFs, no write forms, expiry,
// exit, and a real user who is never signed out by /demo/bitti. Runs on the
// dataset of `pnpm db:demo-tour --profile test` (global setup) with
// ORCHADOS_DEMO_ENABLED=1 (playwright.config.ts).

test.describe.configure({ mode: "serial" });
test.skip(!process.env[DEMO_TOUR_READY], "demo tour dataset not loaded (needs uv)");

const PARCEL_A = "de100000-0000-4000-8000-000000000001";
const PARCEL_B = "de100000-0000-4000-8000-000000000002";
// Parcel B's done mowing job (docs/demo-turu.md §8.1, dataset version 2).
const MOWING_JOB = "de300000-0000-4000-8000-000000000001";
// Version 13: the other services' done jobs (§8.1).
const SPRAYING_JOB = "de300000-0000-4000-8000-000000000002";
const HARVEST_JOB = "de300000-0000-4000-8000-000000000003";
const TILLAGE_JOB = "de300000-0000-4000-8000-000000000004";
const SERVICES = ["weed_mowing", "spraying", "tree_tillage", "harvest_helper"];
const BUYABLE = ["recommended", "available", "pre_request"];
const offerOf = (page: Page, parcel: string, service: string) =>
  page.locator(
    `[data-testid="service-offer"][data-offer-parcel-id="${parcel}"][data-offer-service="${service}"]`,
  );
const REPORT = `/portal/parsel/${PARCEL_A}`;
const DEMO_ORG = "de000000-0000-4000-8000-000000000001";
const MARKER = "orchadOS ornek rapor";

const env = resolveSupabaseEnv();
const admin = createClient(env.url, env.serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function startDemo(page: Page, from: "landing" | "demo" = "demo") {
  await purgeDemoAttempts();
  if (from === "landing") {
    await page.goto("/");
    await page.getByTestId("landing-demo").click();
    await expect(page).toHaveURL("/demo");
  } else {
    await page.goto("/demo");
  }
  await page.getByTestId("demo-start").click();
  await page.waitForURL((url) => url.pathname === "/portal");
  await expect(page.getByTestId("demo-banner")).toBeVisible();
}

// The newest visitor account (demo-start names them ziyaretci-<uuid>@…).
async function newestVisitor(): Promise<string> {
  const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 });
  if (error) throw error;
  const visitors = data.users
    .filter((u) => u.email?.startsWith("ziyaretci-"))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  expect(visitors.length).toBeGreaterThan(0);
  return visitors[0].id;
}

async function pdf(request: APIRequestContext, path: string) {
  const res = await request.get(path, { maxRedirects: 0 });
  return { res, body: res.status() === 200 ? await res.body() : Buffer.alloc(0) };
}

const step = (page: Page) => page.getByTestId("guided-tour");

async function expectStep(page: Page, id: string, n: number, targets: string[]) {
  await expect(step(page)).toHaveAttribute("data-step", id, { timeout: 20_000 });
  await expect(page.getByTestId("tour-counter")).toHaveText(`${n} / ${STEPS.length}`);
  for (const target of targets) await expect(page.getByTestId(target).first()).toBeAttached();
}

// The twelve steps in order, with the targets each one outlines.
const STEPS: [string, string[]][] = [
  ["bahceler", ["parcel-list"]],
  ["gezi", ["tour-viewer", "tour-visit"]],
  ["harita", ["parcel-map", "map-controls"]],
  ["karne", ["health-score", "dimensions"]],
  ["bulgular", ["findings"]],
  ["agac", ["tree-card", "photo-evidence", "hash-check"]],
  ["ziyaret", ["visit-select", "parcel-map"]],
  ["envanter", ["inventory-report"]],
  ["hizmet-oneri", ["service-offers"]],
  ["hizmet-sonuc", ["service-request-proof"]],
  ["pdf", ["report-pdf"]],
  ["son", ["demo-banner"]],
];

// After İleri/Geri the keyboard focus is on the new step's heading, and the
// live region outside the card names the step.
async function expectFocusOnStep(page: Page, n: number) {
  await expect(step(page).getByRole("heading")).toBeFocused();
  await expect(page.getByTestId("tour-announcer")).toContainText(`${n} / ${STEPS.length}`);
}

// Both proof columns show a loaded photo from the public demo-media mirror.
async function expectProofPhotos(page: Page) {
  const proof = page.getByTestId("service-request-proof");
  const images = proof.locator("img");
  await expect(images).toHaveCount(2);
  for (const img of await images.all()) {
    await expect(img).toHaveAttribute("src", /\/storage\/v1\/object\/public\/demo-media\//);
    await img.scrollIntoViewIfNeeded();
    await expect
      .poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth))
      .toBeGreaterThan(0);
  }
  await expect(proof).toContainText("Öncesi");
  await expect(proof).toContainText("Sonrası");
}

async function demoRequests(): Promise<number> {
  const { count, error } = await admin
    .from("service_request")
    .select("id", { count: "exact", head: true })
    .eq("org_id", DEMO_ORG);
  if (error) throw error;
  return count ?? 0;
}

test.afterAll(async () => {
  await purgeDemoAttempts();
});

test("a visitor starts the demo from the landing page and takes the guided tour", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const mirrored: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/storage/v1/object/public/demo-media/")) mirrored.push(r.url());
  });

  await startDemo(page, "landing");
  await expect(page).toHaveURL("/portal?tur=bahceler");
  await expect(page.getByTestId("demo-banner")).toContainText("veriler ve görüntüler sentetik");
  // The demo shell: no billing navigation, no e-mail, no avatar.
  await expect(page.getByRole("navigation", { name: "Hesap" })).toHaveCount(0);
  await expect(page.getByTestId("user-email")).toHaveCount(0);
  await expect(page.getByText("@demo.orchados.invalid")).toHaveCount(0);

  // 1 bahçeler
  await expectStep(page, "bahceler", 1, ["parcel-list"]);
  await expect(page.getByTestId("parcel-list")).toContainText("Örnek Bahçe – Kuzey");
  await page.getByTestId("tour-next").click();

  // 2 gezi: real synthetic panoramas from the public mirror
  await expectStep(page, "gezi", 2, ["tour-viewer", "tour-visit"]);
  await expectFocusOnStep(page, 2);
  await expect(page).toHaveURL(`${REPORT}/gezi?tur=gezi`);
  const viewer = page.getByTestId("tour-viewer");
  await expect(viewer).toHaveAttribute("data-loaded", "true", { timeout: 30_000 });
  await expect(viewer).not.toHaveAttribute("data-image", "placeholder");
  expect(mirrored.length).toBeGreaterThan(0);
  await page.getByTestId("tour-next").click();

  // 3 harita
  await expectStep(page, "harita", 3, ["parcel-map", "map-controls"]);
  await expect(page).toHaveURL(`${REPORT}?katman=isi&tur=harita`);
  // Arrow keys on the focused map pan the map; the tour stays on its step.
  await page.locator('[data-testid="parcel-map"] .maplibregl-canvas').focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  await expect(step(page)).toHaveAttribute("data-step", "harita");
  await expect(page).toHaveURL(`${REPORT}?katman=isi&tur=harita`);
  await page.getByTestId("tour-next").click();

  // 4 karne: the dimensions show pests and fruit load
  await expectStep(page, "karne", 4, ["health-score", "dimensions"]);
  await expect(page).toHaveURL(`${REPORT}?tur=karne`);
  const dims = page.getByTestId("dimensions");
  await expect(dims.locator('[data-dimension="pests"]')).toBeVisible();
  await expect(dims.locator('[data-dimension="fruit"]')).not.toContainText(
    "yaz ziyaretinde ölçülür",
  );
  await expect(dims.locator('[data-dimension="structure"]')).toBeVisible();
  await page.getByTestId("tour-next").click();

  // 5 bulgular
  await expectStep(page, "bulgular", 5, ["findings"]);
  await page.getByTestId("tour-next").click();

  // 6 ağaç S3-6: the hash check passes on the mirrored photo
  await expectStep(page, "agac", 6, ["tree-card", "photo-evidence", "hash-check"]);
  await expect(page).toHaveURL(new RegExp(`${REPORT}/agac/[0-9a-f-]{36}\\?tur=agac$`));
  await expect(page.getByTestId("tree-card")).toContainText("S3-6");
  const evidence = page.getByTestId("photo-evidence").first();
  await evidence.locator("summary").click();
  const check = evidence.getByTestId("hash-check");
  await check.getByRole("button").click();
  await expect(check).toHaveAttribute("data-state", "match");
  await page.getByTestId("tour-next").click();

  // 7 ziyaret: the 2025 visit
  await expectStep(page, "ziyaret", 7, ["visit-select", "parcel-map"]);
  await expect(page).toHaveURL(new RegExp(`${REPORT}\\?ziyaret=[0-9a-f-]{36}&tur=ziyaret$`));
  await page.getByTestId("tour-next").click();

  // 8 envanter
  await expectStep(page, "envanter", 8, ["inventory-report"]);
  await expect(page).toHaveURL(`${REPORT}/envanter?tur=envanter`);
  await page.getByTestId("tour-next").click();

  // 9 hizmet-oneri: parcel A's four cards (mowing, spraying, tillage, harvest
  // helper), each buyable on any day (in season a request, out of season a
  // pre-request; no request is open), unpriced.
  await expectStep(page, "hizmet-oneri", 9, ["service-offers"]);
  await expect(page).toHaveURL(`${REPORT}?tur=hizmet-oneri`);
  await expect(page.getByTestId("guided-tour")).toContainText("ilaçlama");
  await expect(
    page.locator(`[data-testid="service-offer"][data-offer-parcel-id="${PARCEL_A}"]`),
  ).toHaveCount(SERVICES.length);
  for (const service of SERVICES) {
    const card = offerOf(page, PARCEL_A, service);
    await expect(card).toHaveCount(1);
    expect(BUYABLE).toContain(await card.getAttribute("data-state"));
  }
  const offer = offerOf(page, PARCEL_A, "weed_mowing");
  await expect(offer.getByTestId("service-offer-action")).toBeVisible();
  await page.getByTestId("tour-next").click();

  // 10 hizmet-sonuc: B's done job, before and after photos from the mirror
  await expectStep(page, "hizmet-sonuc", 10, ["service-request-proof"]);
  await expect(page).toHaveURL(`/portal/hizmetler/${MOWING_JOB}?tur=hizmet-sonuc`);
  await expect(page.getByTestId("service-request-status")).toContainText("Tamamlandı");
  await expectProofPhotos(page);
  await page.getByTestId("tour-next").click();

  // 11 pdf
  await expectStep(page, "pdf", 11, ["report-pdf"]);
  await page.getByTestId("tour-prev").click();
  await expectStep(page, "hizmet-sonuc", 10, ["service-request-proof"]);
  await expectFocusOnStep(page, 10);
  await page.keyboard.press("ArrowRight");
  await expectStep(page, "pdf", 11, ["report-pdf"]);
  await page.getByTestId("tour-next").click();

  // 12 son: the closing card on the same page
  await expectStep(page, "son", 12, ["demo-banner"]);
  await expect(page.getByTestId("tour-signup")).toBeVisible();
  await expect(page.getByTestId("tour-packages")).toHaveAttribute("href", "/paketler");
  await page.keyboard.press("Escape");
  await expect(step(page)).toHaveCount(0);
  await expect(page).toHaveURL(REPORT);

  // "Turu başlat" starts again from step 1.
  await page.getByTestId("demo-tour-start").click();
  await expectStep(page, "bahceler", 1, ["parcel-list"]);
  await page.getByTestId("tour-close").click();
  await expect(step(page)).toHaveCount(0);

  // Both PDFs: watermarked samples, detectable by their Info dictionary.
  for (const path of [`${REPORT}/rapor.pdf`, `${REPORT}/envanter/rapor.pdf`]) {
    const { res, body } = await pdf(page.request, path);
    expect(res.status(), path).toBe(200);
    expect(res.headers()["content-type"]).toBe("application/pdf");
    expect(res.headers()["x-orchados-sample"]).toBe("1");
    expect(res.headers()["cache-control"]).toBe("private, max-age=600");
    expect(body.includes(Buffer.from(MARKER, "latin1")), path).toBe(true);
  }

  // No write form anywhere on the parcel page; notices instead.
  await page.goto(REPORT);
  await expect(page.getByTestId("dimensions")).toBeVisible();
  await expect(page.getByTestId("ask-question")).toHaveCount(0);
  await expect(page.getByTestId("invite-viewer")).toHaveCount(0);
  await expect(page.getByTestId("boundary-approve")).toHaveCount(0);
  await expect(page.locator("#sorular textarea")).toHaveCount(0);
  await expect(page.getByTestId("viewers-card")).toContainText("Örnek Hissedar");
  await expect(page.getByTestId("viewers-card").getByRole("button")).toHaveCount(0);
  await expect(page.getByTestId("demo-notice").first()).toBeVisible();
  await expect(page.getByTestId("question-threads")).toContainText("Uzman");
  // Billing pages send a visitor back to the gardens.
  await page.goto("/portal/basvuru");
  await expect(page).toHaveURL("/portal");

  // Over the session's caps (demo_hit false): the PDF link goes back to its
  // page with a notice, and the tour shows the placeholder with a notice.
  await exhaustDemoCaps([await newestVisitor()]);
  const capped = await pdf(page.request, `${REPORT}/rapor.pdf`);
  expect(capped.res.status()).toBe(303);
  expect(capped.res.headers()["location"]).toBe(`${REPORT}?hata=demo_pdf_limit`);
  await page.goto(`${REPORT}/envanter/rapor.pdf`);
  await expect(page).toHaveURL(`${REPORT}/envanter?hata=demo_pdf_limit`);
  await expect(page.getByTestId("demo-notice")).toContainText("PDF sınırına ulaşıldı");
  await expect(page.getByTestId("demo-banner")).toBeVisible();
  await page.goto(`${REPORT}/gezi`);
  await expect(page.getByTestId("demo-notice")).toContainText("görüntü sınırına ulaşıldı");
  await expect(page.getByTestId("tour-viewer")).toHaveAttribute("data-image", "placeholder");

  // Expiry: past its end and after housekeeping, the PDF route and the pages
  // end the session (never a 403).
  await ageDemoSessions([await newestVisitor()], 4 * 60);
  await runDemoHousekeeping();
  const expired = await pdf(page.request, `${REPORT}/rapor.pdf`);
  expect(expired.res.status()).toBe(302);
  expect(expired.res.headers()["location"]).toBe("/demo/bitti");
  await page.goto(REPORT);
  await expect(page).toHaveURL("/demo?bitti=1");
  await expect(page.getByTestId("demo-ended")).toBeVisible();
  await page.goto("/portal");
  await expect(page).toHaveURL("/giris?next=%2Fportal");
});

test("'Demodan çık' ends the demo and the portal asks for a login again", async ({ page }) => {
  await startDemo(page);
  await page.getByTestId("demo-exit").click();
  await expect(page).toHaveURL("/");
  await expect(page.getByTestId("landing-demo")).toBeVisible();
  await page.goto("/portal");
  await expect(page).toHaveURL("/giris?next=%2Fportal");
});

test("'Gerçek hesap aç' ends the demo and opens sign-up", async ({ page }) => {
  await startDemo(page);
  await page.getByTestId("demo-signup").click();
  await expect(page).toHaveURL("/kayit");
  await expect(page.getByTestId("demo-continue")).toHaveCount(0);
  await page.goto("/portal");
  await expect(page).toHaveURL("/giris?next=%2Fportal");
});

test("services: the request form writes nothing, the done job shows its proof", async ({
  page,
}) => {
  await startDemo(page);
  const before = await demoRequests();

  // The offer card's button opens the real request form, unpriced.
  await page.goto(REPORT);
  const offer = offerOf(page, PARCEL_A, "weed_mowing");
  await offer.getByTestId("service-offer-action").click();
  await expect(page).toHaveURL(/\/portal\/hizmetler\/yeni\?/);
  await expect(page.getByTestId("service-request-summary")).toContainText(
    "Fiyat teklifle bildirilir",
  );
  await expect(page.getByTestId("demo-notice")).toHaveCount(0);

  // Sending it (in season the two consents first) shows the demo notice
  // with "Gerçek hesap aç"; no row is written.
  for (const name of ["pre_information", "terms"]) {
    const box = page.locator(`input[name="${name}"]`);
    if (await box.count()) await box.check();
  }
  await page.getByTestId("service-request-submit").click();
  await expect(page).toHaveURL(/hata=demo_read_only/);
  const notice = page.getByTestId("demo-notice");
  await expect(notice).toContainText("Demoda talep gönderilmez");
  await expect(notice).toContainText("hizmet talep edin");
  await expect(page.getByTestId("service-request-error")).toHaveCount(0);
  await expect(notice.getByTestId("demo-notice-signup")).toBeVisible();
  expect(await demoRequests()).toBe(before);

  // Hizmetlerim lists the done job; its page has the amount, the payment and
  // the before / after photos.
  await page.goto("/portal/hizmetler");
  await expect(page.getByText("H-2026-000001")).toBeVisible();
  await page.goto(`/portal/hizmetler/${MOWING_JOB}`);
  await expect(page.getByTestId("service-request-quote")).toContainText("3.000");
  await expect(page.getByTestId("service-request-payment")).toBeVisible();
  await expect(page.getByTestId("service-request-cancel-submit")).toHaveCount(0);
  await expectProofPhotos(page);

  // Parcel B's care row says orchadOS did the mowing before the visit.
  await page.goto(`/portal/parsel/${PARCEL_B}`);
  await expect(page.getByTestId("care-own-work")).toBeVisible();

  // "Gerçek hesap aç" on the notice ends the demo like the banner's button.
  await page.goto(`${REPORT}`);
  await offer.getByTestId("service-offer-action").click();
  for (const name of ["pre_information", "terms"]) {
    const box = page.locator(`input[name="${name}"]`);
    if (await box.count()) await box.check();
  }
  await page.getByTestId("service-request-submit").click();
  await page.getByTestId("demo-notice-signup").click();
  await expect(page).toHaveURL("/kayit");
  await page.goto("/portal");
  await expect(page).toHaveURL("/giris?next=%2Fportal");
});

test("other services: schema forms write nothing, done jobs show their records", async ({
  page,
}) => {
  await startDemo(page);
  const before = await demoRequests();
  const send = async () => {
    for (const name of ["pre_information", "terms"]) {
      const box = page.locator(`input[name="${name}"]`);
      if (await box.count()) await box.check();
    }
    await page.getByTestId("service-request-submit").click();
    await expect(page).toHaveURL(/hata=demo_read_only/);
    await expect(page.getByTestId("demo-notice")).toContainText("Demoda talep gönderilmez");
  };

  // Spraying: unpriced, the prescription comes on the request page.
  await page.goto(REPORT);
  await offerOf(page, PARCEL_A, "spraying").getByTestId("service-offer-action").click();
  await expect(page.getByTestId("service-request-summary")).toContainText(
    "Fiyat teklifle bildirilir",
  );
  await expect(page.getByTestId("service-request-spray-note")).toBeVisible();
  await send();

  // Tree-base tillage: the schema's own fields.
  await page.goto(`/portal/parsel/${PARCEL_B}`);
  await offerOf(page, PARCEL_B, "tree_tillage").getByTestId("service-offer-action").click();
  await expect(page.locator("#s-p_radius_m")).toBeVisible();
  await expect(page.locator("#s-p_depth_cm")).toBeVisible();
  await send();

  // Harvest helper: the rental window (day and hours), per hour, unpriced.
  await page.goto(REPORT);
  await offerOf(page, PARCEL_A, "harvest_helper").getByTestId("service-offer-action").click();
  await expect(page.getByTestId("service-request-rental-note")).toBeVisible();
  await expect(page.getByTestId("service-request-hourly")).toContainText(
    "Fiyat teklifle bildirilir",
  );
  const day = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
  await page.locator("#s-p_date").fill(day);
  await page.locator("#s-p_start").selectOption("08:00");
  await page.locator("#s-p_end").selectOption("12:00");
  await send();
  expect(await demoRequests()).toBe(before);

  // Hizmetlerim lists every done job.
  await page.goto("/portal/hizmetler");
  for (const n of ["H-2026-000001", "H-2026-000002", "H-2026-000003", "H-2026-000004"])
    await expect(page.getByText(n)).toBeVisible();

  // Spraying: the approved prescription (read only) and the application record
  // with the end of the pre-harvest interval.
  await page.goto(`/portal/hizmetler/${SPRAYING_JOB}`);
  await expect(page.getByTestId("service-prescription-status")).toContainText("Onaylandı");
  await expect(page.getByTestId("service-prescription")).toContainText("ÖRNEK-İNSEKTİSİT");
  await expect(page.getByTestId("service-prescription-form")).toHaveCount(0);
  const record = page.getByTestId("service-job-record");
  await expect(record).toContainText("Uygulama kaydı");
  await expect(record).toContainText("Hasat bu tarihten sonra");
  await expect(record).toContainText("11 Ağu 2026");
  await expectProofPhotos(page);

  // Tree-base tillage: 7 of 8 trees, the skipped one with its reason.
  await page.goto(`/portal/hizmetler/${TILLAGE_JOB}`);
  await expect(page.getByTestId("service-job-record")).toContainText("7 / 8");
  await expect(page.getByTestId("service-job-record")).toContainText("S1-5 (engel)");
  await expectProofPhotos(page);

  // Harvest helper: the window, the remote's minutes and the amount paid.
  await page.goto(`/portal/hizmetler/${HARVEST_JOB}`);
  await expect(page.getByTestId("service-job-record")).toContainText("Kiralama kaydı");
  await expect(page.getByTestId("service-job-record")).toContainText("95 dk");
  await expect(page.getByTestId("service-request-quote")).toContainText("5.400");
  await expect(page.getByTestId("service-request-payment")).toBeVisible();
  await expectProofPhotos(page);
});

test("a real user stays signed in after /demo/bitti", async ({ page }) => {
  await page.goto("/giris");
  await page.getByLabel("E-posta").fill("owner@example.com");
  await page.getByLabel("Parola").fill("orchados-dev");
  await page.getByRole("button", { name: "Giriş yap" }).click();
  await page.waitForURL((url) => url.pathname !== "/giris");

  await page.goto("/demo/bitti");
  await expect(page).toHaveURL("/demo");
  await expect(page.getByTestId("demo-signed-in")).toBeVisible();
  await expect(page.getByTestId("demo-start")).toHaveCount(0);
  await page.goto("/portal");
  await expect(page).toHaveURL("/portal");
  await expect(page.getByTestId("user-email")).toHaveText("owner@example.com");
  await expect(page.getByTestId("demo-banner")).toHaveCount(0);
});

test("phone size: all twelve steps fit, and a closed tour restarts", async ({ browser }) => {
  test.setTimeout(180_000);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await startDemo(page);
  await expect(step(page)).toHaveAttribute("data-step", "bahceler", { timeout: 20_000 });

  const banner = await page.getByTestId("demo-banner").boundingBox();
  expect(banner!.height).toBeLessThan(48);
  const sheet = await step(page).boundingBox();
  expect(sheet!.width).toBeGreaterThan(380);
  expect(Math.round(sheet!.y + sheet!.height)).toBeGreaterThanOrEqual(840);
  const noScroll = () =>
    page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(await noScroll()).toBe(true);

  for (const [i, [id, targets]] of STEPS.entries()) {
    if (i > 0) await page.getByTestId("tour-next").click();
    await expectStep(page, id, i + 1, targets);
    await expect(page.getByTestId("demo-banner")).toBeVisible();
    expect(await noScroll()).toBe(true);
    // The first target shows between the sticky banner and the bottom sheet
    // ("son" points at the banner itself, visible above).
    if (id === "son") continue;
    const top = (await page.getByTestId("demo-banner").boundingBox())!;
    const card = (await step(page).boundingBox())!;
    const box = (await page.getByTestId(targets[0]).first().boundingBox())!;
    expect(Math.max(box.y, top.y + top.height), id).toBeLessThan(card.y);
    expect(box.y + box.height, id).toBeGreaterThan(top.y + top.height);
  }

  // Closed, then started again from the shell header (the banner has no room
  // for "Turu başlat" on a phone).
  await expect(page.getByTestId("demo-tour-start")).toBeHidden();
  await page.getByTestId("tour-close").click();
  await expect(step(page)).toHaveCount(0);
  await page.getByTestId("demo-tour-start-mobile").click();
  await expectStep(page, "bahceler", 1, ["parcel-list"]);
  await expectFocusOnStep(page, 1);

  await page.getByTestId("demo-exit").click();
  await expect(page).toHaveURL("/");
  await context.close();
});

// ---------------------------------------------------------------------------
// The 360° tour viewer itself (docs/panorama-gezi.md, test matrix): on the
// demo dataset, whose newest visit has 40 panoramas with preview and full
// images in the public demo-media mirror.
// ---------------------------------------------------------------------------

const TOUR = `${REPORT}/gezi`;
const DEMO_MEDIA = "**/storage/v1/object/public/demo-media/**";
type ViewerEl = HTMLElement & { __viewer: import("@photo-sphere-viewer/core").Viewer };

async function openTour(page: Page, query = "") {
  await startDemo(page);
  await page.getByTestId("tour-close").click();
  await page.goto(`${TOUR}${query}`);
  const viewer = page.getByTestId("tour-viewer");
  await expect(viewer).toHaveAttribute("data-loaded", "true", { timeout: 30_000 });
  return viewer;
}

const yawDeg = (viewer: ReturnType<Page["getByTestId"]>) =>
  viewer.evaluate((el) => ((el as ViewerEl).__viewer.getPosition().yaw * 180) / Math.PI);
const zoomLevel = (viewer: ReturnType<Page["getByTestId"]>) =>
  viewer.evaluate((el) => (el as ViewerEl).__viewer.getZoomLevel());

// Walks along a step button (the keyboard twin of the arrows), preferring a
// panorama not seen yet; returns its id once shown.
async function walkStep(page: Page, seen: Set<string>) {
  const viewer = page.getByTestId("tour-viewer");
  const targets = await page
    .getByTestId("tour-steps")
    .getByRole("button")
    .evaluateAll((buttons) => buttons.map((b) => b.getAttribute("data-target")!));
  const target = targets.find((id) => !seen.has(id)) ?? targets[0];
  await page.locator(`[data-testid="tour-steps"] [data-target="${target}"]`).click();
  await expect(viewer).toHaveAttribute("data-panorama", target);
  await expect(viewer).toHaveAttribute("data-loaded", "true", { timeout: 30_000 });
  seen.add(target);
  return target;
}

// The 3D world from its button: down from the map, skipped here.
async function enterWorld(page: Page) {
  await page.getByTestId("world-enter").click();
  await page.getByTestId("descent-skip").click();
  await expect(page.getByTestId("descent")).toHaveCount(0);
}

test.describe("360° tour viewer", () => {
  test("loads cleanly; markers, steps, keyboard, zoom, fullscreen and the address", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const errors = collectErrors(page);
    const viewer = await openTour(page);
    await expect(viewer).toHaveAttribute("data-image", "preview");
    await expect(page.getByTestId("tour-loading")).toHaveCount(0);
    await expect(page.getByTestId("tour-placeholder")).toHaveCount(0);
    const first = (await viewer.getAttribute("data-panorama"))!;
    // Opening leaves the address alone (the guided tour owns ?tur=).
    await expect(page).toHaveURL(TOUR);

    // Accessible names: the viewer region, its toolbar, the step buttons.
    await expect(page.getByRole("region", { name: "Panorama", exact: true })).toBeVisible();
    await expect(viewer).toHaveAttribute("tabindex", "0");
    for (const name of ["Yakınlaştır", "Uzaklaştır", "Tam ekran", "Sağa dön"]) {
      await expect(viewer.getByRole("button", { name, exact: true })).toBeAttached();
    }
    const steps = page.getByRole("navigation", { name: "Yürü" }).getByRole("button");
    expect(await steps.count()).toBeGreaterThan(1);
    await expect(steps.first()).toHaveAccessibleName(/^(Kuzey|Güney|Doğu|Batı)\S*, \d+ m$/);
    const box = (await steps.first().boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);

    // Markers: one arrow per step button, tree markers with their codes.
    await expect(viewer.locator("[data-arrow]")).toHaveCount(await steps.count());
    expect(await viewer.locator("[data-tree]").count()).toBeGreaterThan(0);

    // Keyboard: arrows turn the view only while the viewer has the focus.
    const before = await yawDeg(viewer);
    await page.locator("h1").click();
    await page.keyboard.down("ArrowRight");
    await page.waitForTimeout(300);
    await page.keyboard.up("ArrowRight");
    expect(await yawDeg(viewer)).toBeCloseTo(before, 3);
    await viewer.focus();
    await page.keyboard.down("ArrowRight");
    await page.waitForTimeout(400);
    await page.keyboard.up("ArrowRight");
    await expect.poll(() => yawDeg(viewer)).not.toBeCloseTo(before, 1);
    const zoom = await zoomLevel(viewer);
    await page.keyboard.down("PageUp");
    await page.waitForTimeout(300);
    await page.keyboard.up("PageUp");
    await expect.poll(() => zoomLevel(viewer)).toBeGreaterThan(zoom);

    // Zooming in far enough loads the full resolution.
    await viewer.evaluate((el) => (el as ViewerEl).__viewer.zoom(80));
    await expect(viewer).toHaveAttribute("data-image", "full");
    await viewer.evaluate((el) => (el as ViewerEl).__viewer.zoom(20));

    // Fullscreen from the toolbar, and back.
    await viewer.hover();
    await viewer.getByRole("button", { name: "Tam ekran" }).click();
    await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true);
    await page.evaluate(() => document.exitFullscreen());
    await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(false);

    // A step button walks there and the address follows.
    const seen = new Set([first]);
    const second = await walkStep(page, seen);
    await expect(page).toHaveURL(`${TOUR}?panorama=${second}`);
    expect(await viewer.locator("[data-arrow]").count()).toBeGreaterThan(0);

    // An arrow marker in the panorama does the same.
    const arrow = await viewer.evaluate(
      (el, done) => {
        const v = (el as ViewerEl).__viewer;
        const plugin = v.getPlugin(
          "markers",
        ) as import("@photo-sphere-viewer/markers-plugin").MarkersPlugin;
        const pick =
          plugin
            .getMarkers()
            .find((m) => m.id.startsWith("pano:") && !done.includes(m.id.slice(5))) ??
          plugin.getMarkers().find((m) => m.id.startsWith("pano:"))!;
        // The chevron's tip lies along its direction.
        const tip = (pick.config.polygon as [number, number][])[0];
        v.rotate({ yaw: tip[0], pitch: -0.3 });
        return pick.id.slice(5);
      },
      [...seen],
    );
    await viewer.locator(`[data-arrow="${arrow}"]`).click();
    await expect(viewer).toHaveAttribute("data-panorama", arrow);
    await expect(viewer).toHaveAttribute("data-loaded", "true");
    await expect(page).toHaveURL(`${TOUR}?panorama=${arrow}`);

    // A tree marker zooms on the tree; its panel opens the tree card; Back
    // returns to this panorama.
    const code = await viewer.locator("[data-tree]").first().getAttribute("data-tree");
    await viewer.evaluate((el, treeCode) => {
      const v = (el as ViewerEl).__viewer;
      const plugin = v.getPlugin(
        "markers",
      ) as import("@photo-sphere-viewer/markers-plugin").MarkersPlugin;
      const marker = plugin
        .getMarkers()
        .find((m) => m.config.html?.includes(`data-tree="${treeCode}"`))!;
      // Zoomed in, neighbouring tree labels no longer overlap.
      v.rotate(marker.config.position as { yaw: number; pitch: number });
      v.zoom(100);
    }, code);
    await viewer.locator(`[data-tree="${code}"]`).click();
    await expect(page.getByTestId("tour-tree")).toContainText(code!);
    await page.getByTestId("tour-tree-card").click();
    await expect(page).toHaveURL(new RegExp(`${REPORT}/agac/[0-9a-f-]{36}$`));
    await expect(page.getByTestId("tree-card")).toContainText(code!);
    await page.goBack();
    await expect(page).toHaveURL(`${TOUR}?panorama=${arrow}`);
    await expect(viewer).toHaveAttribute("data-panorama", arrow);
    await expect(viewer).toHaveAttribute("data-loaded", "true", { timeout: 30_000 });
    await page.goForward();
    await expect(page.getByTestId("tree-card")).toBeVisible();
    await page.goBack();
    await expect(viewer).toHaveAttribute("data-panorama", arrow);

    // A deep link reopens that panorama after a reload.
    await page.reload();
    await expect(viewer).toHaveAttribute("data-panorama", arrow);
    await expect(viewer).toHaveAttribute("data-loaded", "true", { timeout: 30_000 });

    expect(errors).toEqual([]);
  });

  test("walks as in Street View: chevrons, ↑ ↓, a click on the ground, the compass", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const errors = collectErrors(page);
    const viewer = await openTour(page);
    const compass = page.getByTestId("tour-compass");

    // Looks along a chevron (its tip) and returns where it leads.
    const faceArrow = (pitch: number, not: string[] = []) =>
      viewer.evaluate(
        (el, { pitch, not }) => {
          const v = (el as ViewerEl).__viewer;
          const plugin = v.getPlugin(
            "markers",
          ) as import("@photo-sphere-viewer/markers-plugin").MarkersPlugin;
          const arrows = plugin.getMarkers().filter((m) => m.id.startsWith("pano:"));
          const pick = arrows.find((m) => !not.includes(m.id.slice(5))) ?? arrows[0];
          const tip = (pick.config.polygon as [number, number][])[0];
          v.rotate({ yaw: tip[0], pitch });
          return pick.id.slice(5);
        },
        { pitch, not },
      );

    // The chevrons lie on the ground: below the horizon, wider than tall.
    const ahead = await faceArrow(-0.1);
    const chevron = viewer.locator(`[data-arrow="${ahead}"]`);
    const shape = (await chevron.boundingBox())!;
    const frame = (await viewer.boundingBox())!;
    expect(shape.y).toBeGreaterThan(frame.y + frame.height / 2);
    expect(shape.width).toBeGreaterThan(shape.height);

    // ↑ walks to the panorama ahead and keeps looking the same way; the old
    // view flies away and is gone once the new one is shown.
    const facing = (await compass.getAttribute("data-facing"))!;
    await viewer.focus();
    await page.keyboard.press("ArrowUp");
    await expect(viewer).toHaveAttribute("data-panorama", ahead);
    await expect(viewer).toHaveAttribute("data-loaded", "true", { timeout: 30_000 });
    await expect(compass).toHaveAttribute("data-facing", facing);
    await expect(viewer.getByTestId("tour-walk")).toHaveCount(0);
    expect(await zoomLevel(viewer)).toBeCloseTo(20, 0);

    // ↓ steps back (on the grid, to the nearest panorama behind: where we came
    // from or one beside it), still facing the same way.
    await page.waitForTimeout(500);
    await page.keyboard.press("ArrowDown");
    await expect(viewer).not.toHaveAttribute("data-panorama", ahead);
    await expect(viewer).toHaveAttribute("data-loaded", "true", { timeout: 30_000 });
    await expect(compass).toHaveAttribute("data-facing", facing);
    const back = (await viewer.getAttribute("data-panorama"))!;

    // Shift+↑ tilts the view instead of walking.
    const pitchBefore = await viewer.evaluate(
      (el) => (el as ViewerEl).__viewer.getPosition().pitch,
    );
    await page.keyboard.down("Shift");
    await page.keyboard.down("ArrowUp");
    await page.waitForTimeout(300);
    await page.keyboard.up("ArrowUp");
    await page.keyboard.up("Shift");
    await expect
      .poll(() => viewer.evaluate((el) => (el as ViewerEl).__viewer.getPosition().pitch))
      .toBeGreaterThan(pitchBefore);
    await expect(viewer).toHaveAttribute("data-panorama", back);

    // The ground beyond a chevron: the disc follows the mouse there, and a
    // click walks to the panorama nearest that point.
    const target = await faceArrow(-0.35);
    await page.waitForTimeout(300);
    const point = await viewer.evaluate((el, id) => {
      const v = (el as ViewerEl).__viewer;
      const plugin = v.getPlugin(
        "markers",
      ) as import("@photo-sphere-viewer/markers-plugin").MarkersPlugin;
      const marker = plugin.getMarker(`pano:${id}`);
      const tip = (marker.config.polygon as [number, number][])[0];
      // The chevron's tip lies 3 m ahead on the ground: the camera height.
      const heightM = 3 * Math.tan(-tip[1]);
      // Most of the way there on the ground (the tooltip ends "(8 m)").
      const tooltip = marker.config.tooltip as { content: string };
      const metres = Number(/\((\d+) m\)/.exec(tooltip.content)![1]);
      return v.dataHelper.sphericalCoordsToViewerCoords({
        yaw: tip[0],
        pitch: -Math.atan2(heightM, metres * 0.8),
      });
    }, target);
    // Measured again: the keys above may have scrolled the page.
    await viewer.scrollIntoViewIfNeeded();
    const box = (await viewer.boundingBox())!;
    await page.mouse.move(box.x + point.x - 30, box.y + point.y);
    await page.mouse.move(box.x + point.x, box.y + point.y, { steps: 3 });
    await expect(viewer.locator('[data-go="true"]')).toHaveCount(1);
    await page.mouse.click(box.x + point.x, box.y + point.y);
    await expect(viewer).toHaveAttribute("data-panorama", target);
    await expect(viewer).toHaveAttribute("data-loaded", "true", { timeout: 30_000 });
    await expect(page).toHaveURL(`${TOUR}?panorama=${target}`);

    // Up in the sky there is no disc.
    await page.mouse.move(box.x + box.width / 2, box.y + 20, { steps: 3 });
    await expect(viewer.locator("[data-go]")).toHaveCount(0);

    // The compass turns the view north.
    await compass.click();
    await expect(compass).toHaveAttribute("data-facing", "N");
    await expect(compass).toHaveAccessibleName(/kuzeye bakıyorsunuz/);

    expect(errors).toEqual([]);
  });

  test("a deep link opens an older visit; time travel keeps the spot", async ({ page }) => {
    const errors = collectErrors(page);
    const viewer = await openTour(page);
    const newest = (await viewer.getAttribute("data-panorama"))!;
    const visit = page.getByTestId("tour-visit");
    const options = await visit.locator("option").count();
    expect(options).toBeGreaterThan(1);
    await visit.selectOption({ index: options - 1 });
    await expect(viewer).not.toHaveAttribute("data-panorama", newest);
    await expect(viewer).toHaveAttribute("data-loaded", "true", { timeout: 30_000 });
    const older = (await viewer.getAttribute("data-panorama"))!;
    await expect(page).toHaveURL(`${TOUR}?panorama=${older}`);

    await page.goto(`${TOUR}?panorama=${older}`);
    await expect(viewer).toHaveAttribute("data-panorama", older);
    await expect(viewer).toHaveAttribute("data-loaded", "true", { timeout: 30_000 });
    await expect(page.getByTestId("tour-visit")).toHaveValue(String(options - 1));
    // An unknown id opens the newest visit's first panorama, not an error.
    await page.goto(`${TOUR}?panorama=00000000-0000-4000-8000-000000000000`);
    await expect(viewer).toHaveAttribute("data-loaded", "true", { timeout: 30_000 });
    await expect(page.getByTestId("tour-visit")).toHaveValue("0");
    expect(errors).toEqual([]);
  });

  test("missing, refused and slow images: placeholder or loading notice, never a black box", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await startDemo(page);
    await page.getByTestId("tour-close").click();
    const viewer = page.getByTestId("tour-viewer");

    // A transient failure (an expired link, a dropped connection) is retried.
    let failures = 1;
    await page.route(DEMO_MEDIA, (route) =>
      failures-- > 0 ? route.fulfill({ status: 404, body: "" }) : route.continue(),
    );
    await page.goto(TOUR);
    await expect(viewer).toHaveAttribute("data-loaded", "true", { timeout: 30_000 });
    await expect(viewer).toHaveAttribute("data-image", "preview");
    await page.unroute(DEMO_MEDIA);

    // Every image 404: the placeholder with its note; arrows and trees stay.
    await page.route(DEMO_MEDIA, (route) => route.fulfill({ status: 404, body: "" }));
    await page.goto(TOUR);
    await expect(viewer).toHaveAttribute("data-image", "placeholder", { timeout: 30_000 });
    await expect(viewer).toHaveAttribute("data-loaded", "true");
    await expect(page.getByTestId("tour-placeholder")).toBeVisible();
    await expect(page.getByTestId("tour-loading")).toHaveCount(0);
    expect(await viewer.locator("[data-arrow]").count()).toBeGreaterThan(0);
    await expect(viewer.locator(".psv-overlay")).toBeHidden();

    // Back online: the next panorama loads its real image.
    await page.unroute(DEMO_MEDIA);
    await walkStep(page, new Set());
    await expect(viewer).toHaveAttribute("data-image", "preview");
    await expect(page.getByTestId("tour-placeholder")).toHaveCount(0);

    // The full resolution failing on zoom keeps the preview, without a notice.
    await page.route(DEMO_MEDIA, (route) => route.abort("failed"));
    await viewer.evaluate((el) => (el as ViewerEl).__viewer.zoom(80));
    await page.waitForTimeout(1500);
    await expect(viewer).toHaveAttribute("data-image", "preview");
    await expect(page.getByTestId("tour-placeholder")).toHaveCount(0);
    await viewer.evaluate((el) => (el as ViewerEl).__viewer.zoom(20));

    // Aborted requests on opening: the placeholder too.
    await page.goto(TOUR);
    await expect(viewer).toHaveAttribute("data-image", "placeholder", { timeout: 30_000 });
    await page.unroute(DEMO_MEDIA);

    // A slow image: the loading notice shows over a live viewer, then goes.
    await page.route(DEMO_MEDIA, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2500));
      await route.continue();
    });
    await page.goto(TOUR);
    await expect(page.getByTestId("tour-loading")).toHaveText("Panorama yükleniyor…");
    await expect(viewer).toHaveAttribute("aria-busy", "true");
    await expect(viewer).toHaveAttribute("data-loaded", "true", { timeout: 30_000 });
    await expect(page.getByTestId("tour-loading")).toHaveCount(0);
    await expect(viewer).toHaveAttribute("data-image", "preview");

    // A slow sign request (time travel to an unsigned visit): the previous
    // panorama stays on screen with the notice until the new one is ready.
    await page.route(
      (url) => url.pathname === TOUR,
      async (route) => {
        if (route.request().method() === "POST") {
          await new Promise((resolve) => setTimeout(resolve, 2000));
        }
        await route.continue();
      },
    );
    const visit = page.getByTestId("tour-visit");
    await visit.selectOption({ index: (await visit.locator("option").count()) - 1 });
    await expect(page.getByTestId("tour-loading")).toBeVisible();
    await expect(viewer).toHaveAttribute("data-loaded", "false");
    await expect(viewer).toHaveAttribute("data-loaded", "true", { timeout: 30_000 });
    await page.unroute(DEMO_MEDIA);
  });

  test("walking through 24 panoramas and in and out of the tour does not leak", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await page.addInitScript(COUNT_GL);
    const errors = collectErrors(page);
    const viewer = await openTour(page);
    const textures = () => viewerTextures(viewer);
    const gl = () => glContexts(page);
    const start = await gl();
    const startTextures = await textures();

    const seen = new Set([(await viewer.getAttribute("data-panorama"))!]);
    for (let i = 0; i < 24; i += 1) await walkStep(page, seen);
    expect(seen.size).toBeGreaterThan(20);
    // One viewer for the whole walk: no new context, textures disposed.
    expect((await gl()).created).toBe(start.created);
    expect(await textures()).toBeLessThanOrEqual(startTextures + 1);

    // In and out of the tour (client-side navigation): each viewer releases
    // its context when it goes.
    for (let i = 0; i < 6; i += 1) {
      // The page header leads back to the parcel by its name.
      await page.getByRole("link", { name: "Örnek Bahçe – Kuzey", exact: true }).click();
      await expect(page.getByTestId("dimensions")).toBeVisible();
      await page.goBack();
      await expect(viewer).toHaveAttribute("data-loaded", "true", { timeout: 30_000 });
    }
    expect((await gl()).live).toBeLessThanOrEqual(start.live);
    expect(errors).toEqual([]);
  });

  test("without WebGL the tour explains itself and the map still works", async ({ page }) => {
    await page.addInitScript(() => {
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (
        this: HTMLCanvasElement,
        type: string,
        ...rest: unknown[]
      ) {
        // Canvases probed before they are in the page (the viewer's WebGL
        // check, three.js) get none; the map's canvas, created in place, does.
        if (/webgl/.test(type) && !this.isConnected) return null;
        return (getContext as (...a: unknown[]) => unknown).call(this, type, ...rest);
      } as typeof getContext;
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await startDemo(page);
    await page.getByTestId("tour-close").click();
    await page.goto(TOUR);
    await expect(page.getByTestId("tour-unsupported")).toContainText("WebGL");
    await expect(page.getByTestId("tour-viewer")).not.toHaveAttribute("tabindex");
    await expect(page.getByTestId("parcel-map")).toHaveAttribute("data-map-ready", "true");
    expect(errors).toEqual([]);
  });
});

test("the tour opens for the parcel's readers only (seeded roles)", async ({ page }) => {
  for (const [email, title] of [
    ["ops@example.com", "Bu bölüme erişiminiz yok"],
    ["expert@example.com", "Bu bölüme erişiminiz yok"],
    ["customer@example.com", "Sayfa bulunamadı"],
    ["owner@example.com", "Sayfa bulunamadı"],
  ] as const) {
    await page.context().clearCookies();
    await page.goto(`/giris?next=${encodeURIComponent(TOUR)}`);
    await page.getByLabel("E-posta").fill(email);
    await page.getByLabel("Parola").fill("orchados-dev");
    await page.getByRole("button", { name: "Giriş yap" }).click();
    await page.waitForURL((url) => url.pathname !== "/giris");
    if (new URL(page.url()).pathname !== TOUR) await page.goto(TOUR);
    await expect(page.getByRole("heading", { name: title }), email).toBeVisible();
    await expect(page.getByTestId("tour-viewer")).toHaveCount(0);
  }
});

test.describe("360° tour on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("touch drag turns, pinch zooms, steps fit", async ({ page }) => {
    const errors = collectErrors(page);
    const viewer = await openTour(page);
    const noScroll = () =>
      page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    expect(await noScroll()).toBe(true);
    await viewer.scrollIntoViewIfNeeded();
    const box = (await viewer.boundingBox())!;
    expect(box.width).toBeLessThanOrEqual(390);
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", points: [number, number][]) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: points.map(([x, y], id) => ({ x, y, id })),
      });

    // One finger drags the view.
    const yaw = await yawDeg(viewer);
    await touch("touchStart", [[cx, cy]]);
    for (let i = 1; i <= 8; i += 1) await touch("touchMove", [[cx - i * 15, cy]]);
    await touch("touchEnd", []);
    await expect.poll(() => yawDeg(viewer)).not.toBeCloseTo(yaw, 1);

    // Two fingers apart zoom in.
    const zoom = await zoomLevel(viewer);
    await touch("touchStart", [
      [cx - 20, cy],
      [cx + 20, cy],
    ]);
    for (let i = 1; i <= 8; i += 1) {
      await touch("touchMove", [
        [cx - 20 - i * 12, cy],
        [cx + 20 + i * 12, cy],
      ]);
    }
    await touch("touchEnd", []);
    await expect.poll(() => zoomLevel(viewer)).toBeGreaterThan(zoom);

    // Step buttons are thumb-sized and walk on tap.
    const steps = page.getByTestId("tour-steps").getByRole("button");
    for (const b of await steps.all()) {
      const r = (await b.boundingBox())!;
      expect(r.height).toBeGreaterThanOrEqual(44);
      expect(r.x + r.width).toBeLessThanOrEqual(390);
    }
    const target = (await steps.first().getAttribute("data-target"))!;
    await steps.first().tap();
    await expect(viewer).toHaveAttribute("data-panorama", target);
    await expect(viewer).toHaveAttribute("data-loaded", "true", { timeout: 30_000 });
    expect(await noScroll()).toBe(true);
    expect(errors).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// 3D world (docs/3d-dunya.md): the demo's newest visit of parcel A has a world
// cloud and LiDAR crown measurements (dataset version 4).
// ---------------------------------------------------------------------------

test.describe("3D world", () => {
  test("walks at eye level and flies down into a panorama viewpoint", async ({ page }) => {
    test.setTimeout(180_000);
    const errors = collectErrors(page);
    const viewer = await openTour(page);
    expect(page.url()).not.toContain("panorama=");
    await enterWorld(page);
    const world = page.getByTestId("world");
    await expect(world).toHaveAttribute("data-status", "world", { timeout: 60_000 });
    await expect(world).toHaveAttribute("data-nav", "orbit");

    // Where the tree labels stand: they move whenever the camera does.
    const labelPlaces = () =>
      page
        .getByTestId("world-labels")
        .locator("button")
        .evaluateAll((els) => els.map((el) => (el as HTMLElement).style.transform).join("|"));
    const settle = () =>
      expect
        .poll(
          async () => {
            const before = await labelPlaces();
            await page.waitForTimeout(300);
            return before === (await labelPlaces());
          },
          { timeout: 15_000 },
        )
        .toBe(true);

    // Labels follow where one is (docs/3d-dunya.md §10.3): from above every
    // tree whose label fits; close to a tree or walking, a few around.
    const labels = page.getByTestId("world-labels");
    const shownLabels = () => labels.locator("button:visible").count();
    await settle();
    await expect(labels).toHaveAttribute("data-scope", "far");
    const fromAbove = await shownLabels();
    expect(fromAbove).toBeGreaterThan(8);

    // Close to a tree: only the trees around it, the chosen one among them.
    const first = labels.locator("button:visible", { hasText: " m" }).first();
    const code = (await first.getAttribute("data-tree"))!;
    await first.click();
    await page.getByTestId("world-fly").click();
    await settle();
    await expect(labels).toHaveAttribute("data-scope", "near");
    expect(await shownLabels()).toBeLessThanOrEqual(8);
    await expect(labels.locator(`button[data-tree="${code}"]`)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("world-tree")).toHaveCount(0);

    // Down to eye level.
    const walk = page.getByTestId("world-walk");
    await expect(walk).toHaveText("Yürü");
    await walk.click();
    await expect(world).toHaveAttribute("data-nav", "walk");
    await expect(walk).toHaveAttribute("aria-pressed", "true");
    await expect(walk).toHaveText("Kuşbakışı");
    await expect(page.getByTestId("world-caption")).toContainText("W/S");
    // The how-to caption covers a corner of the world: it closes, and "?"
    // brings it back.
    await page.getByTestId("world-help-close").click();
    await expect(page.getByTestId("world-caption")).toHaveCount(0);
    await page.getByTestId("world-help").click();
    await expect(page.getByTestId("world-caption")).toContainText("W/S");
    await page.getByTestId("world-help-close").click();
    const pad = page.getByTestId("world-pad");
    await expect(pad).toBeVisible();
    for (const button of await pad.getByRole("button").all()) {
      const box = (await button.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    await settle();
    await expect(labels).toHaveAttribute("data-scope", "near");
    expect(await shownLabels()).toBeLessThanOrEqual(8);

    // Walking, the view is compared, not the labels: at eye level the
    // toolbar can cover every nearby tree's label in this small stage (the
    // overview frames the whole parcel, so the walk may start at its edge).
    const canvas = page.getByTestId("world-canvas");
    const settleView = () =>
      expect
        .poll(
          async () => {
            const shot = await canvas.screenshot();
            await page.waitForTimeout(300);
            return shot.equals(await canvas.screenshot());
          },
          { timeout: 15_000 },
        )
        .toBe(true);

    // The keys walk.
    let view = await canvas.screenshot();
    await page.keyboard.down("w");
    await page.waitForTimeout(700);
    await page.keyboard.up("w");
    await settleView();
    expect((await canvas.screenshot()).equals(view)).toBe(false);

    // The pad turns while held.
    view = await canvas.screenshot();
    const right = pad.getByRole("button", { name: "Sağa dön" });
    // Not covered by the caption (hover fails on a covered element).
    await right.hover();
    const box = (await right.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(600);
    await page.mouse.up();
    await settleView();
    expect((await canvas.screenshot()).equals(view)).toBe(false);

    // The compass turns the view north (docs/3d-dunya.md §10.4).
    const compass = page.getByTestId("world-compass");
    await compass.click();
    await expect(compass).toHaveAttribute("data-facing", "N");
    await expect(compass).toHaveAccessibleName(/kuzeye bakıyorsunuz/);
    await settle();

    // A disc follows the mouse on the ground; a click there glides to it,
    // still looking north.
    const stage = (await canvas.boundingBox())!;
    let ground: { x: number; y: number } | null = null;
    for (const fy of [0.8, 0.72, 0.88, 0.65]) {
      for (const fx of [0.5, 0.35, 0.65]) {
        const at = { x: stage.x + stage.width * fx, y: stage.y + stage.height * fy };
        await page.mouse.move(at.x, at.y, { steps: 2 });
        await page.waitForTimeout(100);
        if ((await canvas.getAttribute("data-cursor")) === "ground") {
          ground = at;
          break;
        }
      }
      if (ground) break;
    }
    expect(ground).not.toBeNull();
    // Up in the sky there is none.
    await page.mouse.move(stage.x + stage.width / 2, stage.y + 60, { steps: 2 });
    await expect(canvas).not.toHaveAttribute("data-cursor", "ground");
    view = await canvas.screenshot();
    await page.mouse.click(ground!.x, ground!.y);
    await settleView();
    expect((await canvas.screenshot()).equals(view)).toBe(false);
    await expect(world).toHaveAttribute("data-nav", "walk");
    await expect(compass).toHaveAttribute("data-facing", "N");

    // The wheel zooms as in Street View: the field of view, within limits.
    const fov = async () => Number(await canvas.getAttribute("data-fov"));
    await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height * 0.45, { steps: 2 });
    const wide = await fov();
    expect(wide).toBeGreaterThan(0);
    await page.mouse.wheel(0, -400);
    await expect.poll(fov).toBeLessThan(wide);
    await page.mouse.wheel(0, 3000);
    await expect.poll(fov).toBe(90);
    await page.mouse.wheel(0, -250);
    await expect.poll(fov).toBeLessThan(90);
    await expect.poll(fov).toBeGreaterThan(60);

    // Where the mouse is: an arrow, a ring, the ground (lib/world/walk.ts).
    // The whole stage on screen first (it can run past the window's bottom).
    // The attribute follows the mouse on the next frame, and only over the
    // canvas itself (not over a label or the controls).
    const cursorAt = (x: number, y: number) =>
      page.evaluate(
        ([px, py]) =>
          new Promise<string | null>((resolve) =>
            requestAnimationFrame(() =>
              requestAnimationFrame(() => {
                const el = document.elementFromPoint(px, py) as HTMLElement | null;
                resolve(el?.dataset.testid === "world-canvas" ? (el.dataset.cursor ?? "") : null);
              }),
            ),
          ),
        [x, y],
      );
    const findCursor = async (kind: string) => {
      await canvas.scrollIntoViewIfNeeded();
      const at = (await canvas.boundingBox())!;
      for (let fy = 0.5; fy < 0.99; fy += 0.04) {
        for (let fx = 0.08; fx < 0.92; fx += 0.04) {
          const p = { x: at.x + at.width * fx, y: at.y + at.height * fy };
          await page.mouse.move(p.x, p.y);
          if ((await cursorAt(p.x, p.y)) === kind) return p;
        }
      }
      return null;
    };

    // Arrows on the ground lead to the viewpoints around (turning until one
    // is ahead); a click walks.
    let arrow = await findCursor("arrow");
    for (let turn = 0; turn < 3 && !arrow; turn++) {
      await page.keyboard.down("ArrowRight");
      await page.waitForTimeout(1000);
      await page.keyboard.up("ArrowRight");
      await settle();
      arrow = await findCursor("arrow");
    }
    expect(arrow).not.toBeNull();
    view = await canvas.screenshot();
    await page.mouse.click(arrow!.x, arrow!.y);
    await settleView();
    expect((await canvas.screenshot()).equals(view)).toBe(false);
    await expect(world).toHaveAttribute("data-nav", "walk");

    // Back up to the overview: a click on a ring takes one down into the walk
    // there, never into its panorama (a stray click stays in the world).
    await walk.click();
    await expect(world).toHaveAttribute("data-nav", "orbit");
    await expect(pad).toHaveCount(0);
    await settle();
    await expect(labels).toHaveAttribute("data-scope", "far");
    const ring = await findCursor("ring");
    expect(ring).not.toBeNull();
    await page.mouse.click(ring!.x, ring!.y);
    await expect(world).toHaveAttribute("data-nav", "walk");
    await settle();
    await expect(page.getByTestId("world")).toHaveCount(1);

    // A double click on a ring flies down into its panorama: the tour goes
    // on there (the address now names it).
    const near = await findCursor("ring");
    expect(near).not.toBeNull();
    await page.mouse.dblclick(near!.x, near!.y);
    await expect(page.getByTestId("world")).toHaveCount(0, { timeout: 10_000 });
    await expect(viewer).toHaveAttribute("data-loaded", "true", { timeout: 30_000 });
    const landed = await viewer.getAttribute("data-panorama");
    expect(landed).toBeTruthy();
    await expect.poll(() => page.url()).toContain(`panorama=${landed}`);
    expect(errors).toEqual([]);
  });

  test("descends from the map to the 3D world; the weed layer says what it is", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const errors = collectErrors(page);
    await openTour(page);

    // One button: the 3D world comes down from the map. Cancelling goes back
    // to the panorama.
    await expect(page.getByTestId("descent-enter")).toHaveCount(0);
    const enter = page.getByTestId("world-enter");
    expect((await enter.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await enter.click();
    const descent = page.getByTestId("descent");
    await expect(descent).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(descent).toHaveCount(0);
    await expect(enter).toBeVisible();

    // All the way down: the legend names the level, the day and the source.
    await enter.click();
    await expect(descent).toHaveAttribute("data-arrived", "true", { timeout: 30_000 });
    // The map fills the viewer and the cells are drawn on it (it once had no
    // height: a black frame that still "arrived").
    const frame = (await descent.boundingBox())!;
    const canvas0 = (await descent.locator(".maplibregl-canvas").boundingBox())!;
    expect(canvas0.height).toBeGreaterThan(300);
    expect(Math.abs(canvas0.height - frame.height)).toBeLessThan(2);
    expect(Math.abs(canvas0.width - frame.width)).toBeLessThan(2);
    const shown = await descent.locator(".maplibregl-map").evaluate((el) => {
      const map = (el as HTMLElement & { __map: import("maplibre-gl").Map }).__map;
      return {
        zoom: map.getZoom(),
        cells: map.queryRenderedFeatures({ layers: ["descent-weed"] }).length,
        boundary: map.queryRenderedFeatures({ layers: ["descent-boundary"] }).length,
      };
    });
    expect(shown.zoom).toBeGreaterThan(15);
    expect(shown.zoom).toBeLessThanOrEqual(16);
    expect(shown.cells).toBeGreaterThan(5);
    expect(shown.boundary).toBeGreaterThan(0);
    const legend = descent.getByTestId("weed-legend");
    await expect(legend).toContainText("Sentetik örnek, gerçek uydu verisi değil");
    await expect(legend).toContainText("13 May 2026");
    // The map stays until the world under it is open: no dark wait.
    const world = page.getByTestId("world");
    await expect(descent).toHaveCount(0, { timeout: 60_000 });
    await expect(world).toHaveAttribute("data-status", "world");
    await expect(world).toBeFocused();

    // In the world the layer is on, and can be switched off.
    const canvas = page.getByTestId("world-canvas");
    await expect(canvas).toHaveAttribute("data-weed", /^[1-9]/);
    const worldLegend = world.getByTestId("weed-legend");
    await expect(worldLegend).toBeVisible();
    // The replay hides the estimate (its legend gives way to the bar) and
    // brings it back as it was when it closes.
    const weedCells = (await canvas.getAttribute("data-weed"))!;
    await page.getByTestId("world-replay-open").click();
    await expect(world).toHaveAttribute("data-replay", "open");
    await expect(canvas).toHaveAttribute("data-weed", "0");
    await expect(page.getByTestId("world-weed")).toBeDisabled();
    await expect(worldLegend).toHaveCount(0);
    await page.getByTestId("replay-close").click();
    await expect(world).toHaveAttribute("data-replay", "closed");
    await expect(canvas).toHaveAttribute("data-weed", weedCells);
    await expect(page.getByTestId("world-weed")).toBeEnabled();
    await expect(worldLegend).toBeVisible();
    await page.getByTestId("world-weed").uncheck();
    await expect(canvas).toHaveAttribute("data-weed", "0");
    await expect(worldLegend).toHaveCount(0);

    // No AR in this browser: no button.
    await expect(page.getByTestId("world-ar")).toHaveCount(0);
    await expect(page.getByTestId("orchard-ar-enter")).toHaveCount(0);

    await page.getByTestId("world-back").click();
    await expect(world).toHaveCount(0);

    // Skipping hands over at once.
    await enter.click();
    await page.getByTestId("descent-skip").click();
    await expect(world).toHaveAttribute("data-status", "world", { timeout: 60_000 });
    expect(errors).toEqual([]);
  });

  test("table-top AR: a refused camera says so and the world goes on", async ({ page }) => {
    test.setTimeout(180_000);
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
    const errors = collectErrors(page);
    await openTour(page);
    await enterWorld(page);
    const world = page.getByTestId("world");
    await expect(world).toHaveAttribute("data-status", "world", { timeout: 60_000 });
    await page.getByTestId("world-ar").click();
    const overlay = page.getByTestId("world-ar-overlay");
    await expect(overlay).toHaveAttribute("data-phase", "error");
    await expect(overlay.getByRole("alert")).toContainText("başlatılamadı");
    await page.getByTestId("world-ar-exit").click();
    await expect(overlay).toHaveCount(0);
    await expect(world).toHaveAttribute("data-status", "world");
    expect(errors).toEqual([]);
  });

  // Geçmişi canlandırma in the world (İP24 Faz 2, docs/gecmisi-canlandirma.md
  // §9): the demo cell's synthetic hours replay over the scan; closing
  // restores the scene exactly.
  test("replays past weather in the world and restores it when closed", async ({ page }) => {
    test.setTimeout(180_000);
    const errors = collectErrors(page);
    await openTour(page);
    await enterWorld(page);
    const world = page.getByTestId("world");
    await expect(world).toHaveAttribute("data-status", "world", { timeout: 60_000 });
    const canvas = page.getByTestId("world-canvas");
    await expect(canvas).toHaveAttribute("aria-hidden", "true");
    // Walking: the arrow keys would turn the view (below, they must move the
    // scrubber instead).
    await page.getByTestId("world-walk").click();
    await expect(world).toHaveAttribute("data-nav", "walk");
    const open = page.getByTestId("world-replay-open");
    // The scene alone: the chrome and the labels masked, the pointer off the
    // canvas (no hover disc or lit ring).
    const shot = async () => {
      await open.hover();
      return canvas.screenshot({
        animations: "disabled",
        mask: [
          page.locator("[data-world-chrome]"),
          page.getByTestId("world-labels").locator("button"),
        ],
      });
    };
    const needle = page.getByTestId("world-compass").locator("span").first();
    const heading = () => needle.evaluate((el) => (el as HTMLElement).style.transform);
    await page.waitForTimeout(1500);
    const before = await shot();
    await test.info().attach("before", { body: before, contentType: "image/png" });

    await expect(open).toHaveText("Geçmişi canlandır");
    await open.click();
    await expect(world).toHaveAttribute("data-replay", "open");
    await expect(page.getByTestId("replay-title")).toBeFocused();
    const events = page.getByTestId("replay-events");
    await expect(events).toBeVisible({ timeout: 30_000 });
    const frost = events.locator('button[data-kind="late_frost"]').first();
    await frost.click();
    await expect(frost).toHaveAttribute("aria-pressed", "true");
    const scrubber = page.getByTestId("replay-scrubber");
    await expect(scrubber).toBeVisible({ timeout: 30_000 });
    const pause = page.getByTestId("replay-pause");
    if (await pause.isVisible()) await pause.click();
    await expect(page.getByTestId("replay-play")).toBeVisible();
    await expect(page.getByTestId("replay-scene-note")).toHaveText(
      "Sahne bu ziyaretin taramasıdır; o tarihteki bahçenin görüntüsü değildir.",
    );
    await expect(page.getByTestId("replay-source")).toContainText("Sentetik");
    await expect(page.getByTestId("replay-wind")).toBeVisible();

    // The keyboard scrubber steps an hour; the readout follows.
    const readout = page.getByTestId("replay-readout");
    await expect(readout).toContainText("°C");
    const at = await scrubber.inputValue();
    const text = await readout.textContent();
    const facing = await heading();
    await scrubber.focus();
    await page.keyboard.press("ArrowRight");
    await expect(scrubber).not.toHaveValue(at);
    await expect(readout).not.toHaveText(text!);
    // The arrow keys move the scrubber, not the walk: the view has not turned.
    await page.keyboard.press("ArrowLeft");
    await page.waitForTimeout(500);
    await expect(world).toHaveAttribute("data-nav", "walk");
    expect(await heading()).toBe(facing);
    await page.keyboard.press("ArrowRight");
    // The night hour of a frost changes the scene.
    const during = await shot();
    await test.info().attach("during", { body: during, contentType: "image/png" });
    expect(during.equals(before)).toBe(false);

    // A downpour's wettest hour (rain, surface water and, in wind, swaying
    // crowns): closing must take all of that away too.
    const downpour = events.locator('button[data-kind="downpour"]').first();
    await downpour.click();
    await expect(downpour).toHaveAttribute("aria-pressed", "true");
    await expect(scrubber).toBeVisible({ timeout: 30_000 });
    if (await pause.isVisible()) await pause.click();
    await scrubber.focus();
    for (let i = 0; i < 48; i++) {
      if (Number(await canvas.getAttribute("data-replay-rain")) > 0) break;
      await page.keyboard.press("ArrowRight");
    }
    await expect(canvas).toHaveAttribute("data-replay-rain", /^[1-9]/);
    await expect(canvas).toHaveAttribute("data-replay-water", /^[1-9]/);
    await page.waitForTimeout(500);
    const wet = await shot();
    await test.info().attach("downpour", { body: wet, contentType: "image/png" });
    expect(wet.equals(before)).toBe(false);

    // Closing: the button takes the focus back and the scene is as before.
    await page.getByTestId("replay-close").click();
    await expect(page.getByTestId("world-replay")).toHaveCount(0);
    await expect(world).toHaveAttribute("data-replay", "closed");
    await expect(open).toBeFocused();
    await expect(canvas).toHaveAttribute("data-replay-rain", "0");
    await page.waitForTimeout(500);
    expect((await shot()).equals(before)).toBe(true);

    // Escape closes the replay first, then the world.
    await open.click();
    await expect(page.getByTestId("replay-title")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("world-replay")).toHaveCount(0);
    await expect(world).toHaveAttribute("data-status", "world");
    expect(errors).toEqual([]);
  });

  test("AR in the orchard: a refused camera says so, the tour goes on", async ({ page }) => {
    test.setTimeout(120_000);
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
    const errors = collectErrors(page);
    await openTour(page);
    const enter = page.getByTestId("orchard-ar-enter");
    expect((await enter.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await enter.click();
    // The camera is asked for on the visitor's tap only.
    const overlay = page.getByTestId("orchard-ar-overlay");
    await expect(overlay).toHaveAttribute("data-phase", "intro");
    await page.getByTestId("orchard-ar-start").click();
    await expect(overlay).toHaveAttribute("data-phase", "error");
    await expect(overlay.getByRole("alert")).toContainText("başlatılamadı");
    await page.getByTestId("orchard-ar-exit").click();
    await expect(overlay).toHaveCount(0);
    await expect(enter).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("only this tree: isolates a tree, turns, slices, keeps it across visits", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const errors = collectErrors(page);
    await openTour(page);
    await enterWorld(page);
    const world = page.getByTestId("world");
    await expect(world).toHaveAttribute("data-status", "world", { timeout: 60_000 });
    // The newest cloud arrives coarse first; its rest arrives behind.
    await expect(world).toHaveAttribute("data-pending", "");
    expect(await world.getAttribute("data-tree-mode")).toBeNull();

    // A tree from its label: the panel offers "Yalnız bu ağaç".
    const labels = page.getByTestId("world-labels");
    const label = labels.locator("button:visible", { hasText: " m" }).first();
    await expect(label).toBeVisible();
    const code = (await label.getAttribute("data-tree"))!;
    await label.dispatchEvent("click");
    const panel = page.getByTestId("world-tree");
    await expect(panel).toContainText(code);
    const treeId = (await panel.getAttribute("data-tree-id"))!;
    const enter = page.getByTestId("world-tree-mode");
    await expect(enter).toHaveText("Yalnız bu ağaç");
    expect((await enter.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await enter.click();
    await expect(world).toHaveAttribute("data-tree-mode", treeId);
    // The pressed button went away: the focus is on the turntable.
    await expect(page.getByTestId("world-turntable")).toBeFocused();

    // In the mode: no walk, no panorama descent, no other tree's label; the
    // panel names the visit and keeps the measurements and the card link.
    await expect(page.getByTestId("world-walk")).toHaveCount(0);
    await expect(page.getByTestId("world-nearest-panorama")).toHaveCount(0);
    await expect(page.getByTestId("world-pad")).toHaveCount(0);
    await expect(page.getByTestId("world-fly")).toHaveCount(0);
    await expect
      .poll(() =>
        labels
          .locator("button:visible")
          .evaluateAll(
            (els, c) => els.filter((e) => e.getAttribute("data-tree") !== c).length,
            code,
          ),
      )
      .toBe(0);
    await expect(page.getByTestId("world-tree-visit")).toContainText("Denetim:");
    await expect(page.getByTestId("world-tree-crown")).toContainText("Boy");
    await expect(page.getByTestId("world-card")).toBeVisible();

    // The turntable starts by itself: one label, "Döndür", aria-pressed
    // carries the state.
    const turn = page.getByTestId("world-turntable");
    expect((await turn.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expect(turn).toHaveAttribute("aria-pressed", "true");
    await expect(turn).toHaveText("Döndür");
    await turn.click();
    await expect(turn).toHaveAttribute("aria-pressed", "false");
    await expect(turn).toHaveText("Döndür");
    await turn.click();
    await expect(turn).toHaveAttribute("aria-pressed", "true");

    // A horizontal slice stops it; the slider says the height.
    const slice = page.getByTestId("world-slice");
    await slice.selectOption("horizontal");
    await expect(turn).toHaveAttribute("aria-pressed", "false");
    const sliceText = page.getByTestId("world-slice-text");
    await expect(sliceText).toContainText("Yükseklik");
    await page.getByTestId("world-slice-value").fill("1.5");
    await expect(sliceText).toHaveText("Yükseklik 1,5 m");
    await slice.selectOption("vertical");
    await expect(sliceText).toContainText("Gövdeden");
    // The slider starts exactly at the trunk (its ends are whole steps).
    await expect(page.getByTestId("world-slice-value")).toHaveValue("0");

    // The 2025 visit: the mode, the slice and the tree stay.
    const visit2025 = await page
      .getByTestId("world-visit")
      .locator("option")
      .evaluateAll(
        (opts) =>
          opts
            .map((o) => o as HTMLOptionElement)
            .filter((o) => o.text.includes("2025"))
            .map((o) => ({ value: o.value, text: o.text }))[0],
      );
    expect(visit2025).toBeTruthy();
    await page.getByTestId("world-visit").selectOption(visit2025.value);
    await expect(world).toHaveAttribute("data-visit", visit2025.value);
    await expect(world).toHaveAttribute("data-pending", "", { timeout: 60_000 });
    await expect(world).toHaveAttribute("data-tree-mode", treeId);
    await expect(page.getByTestId("world-tree-visit")).toContainText(visit2025.text);
    await expect(slice).toHaveValue("vertical");
    await expect(panel).toHaveAttribute("data-tree-id", treeId);

    // Escape: the mode first (the tree stays selected), then the tree.
    await page.keyboard.press("Escape");
    await expect.poll(() => world.getAttribute("data-tree-mode")).toBeNull();
    await expect(panel).toHaveAttribute("data-tree-id", treeId);
    await expect(page.getByTestId("world-tree-mode")).toBeVisible();
    await expect(page.getByTestId("world-tree-mode")).toBeFocused();
    await expect(page.getByTestId("world-walk")).toBeVisible();

    // In again, out with "Bahçeye dön".
    await page.getByTestId("world-tree-mode").click();
    await expect(world).toHaveAttribute("data-tree-mode", treeId);
    const back = page.getByTestId("world-tree-mode-exit");
    await expect(back).toHaveText("Bahçeye dön");
    expect((await back.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await back.click();
    await expect.poll(() => world.getAttribute("data-tree-mode")).toBeNull();
    await expect(panel).toHaveAttribute("data-tree-id", treeId);
    await expect(page.getByTestId("world-tree-mode")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test("turns the panorama into the cloud, shows a tree's measurements and comes back", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await page.addInitScript(COUNT_GL);
    const errors = collectErrors(page);
    const viewer = await openTour(page);
    const panorama = await viewer.getAttribute("data-panorama");
    const yawBefore = await yawDeg(viewer);

    const enter = page.getByTestId("world-enter");
    await expect(enter).toBeVisible();
    expect((await enter.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await enterWorld(page);

    const world = page.getByRole("region", { name: "3D dünya" });
    await expect(world).toBeVisible();
    await expect(world).toBeFocused();
    await expect(page.getByTestId("world")).toHaveAttribute("data-status", "world", {
      timeout: 60_000,
    });
    await expect(page.getByTestId("world-canvas")).toBeVisible();

    // The world's own fullscreen button: the tour viewer (with the world in
    // it) fills the screen, and comes back.
    const full = page.getByTestId("world-fullscreen");
    await full.click();
    await expect(full).toHaveAttribute("aria-pressed", "true");
    expect(await page.evaluate(() => document.fullscreenElement?.getAttribute("data-testid"))).toBe(
      "tour-viewer",
    );
    await full.click();
    await expect(full).toHaveAttribute("aria-pressed", "false");
    expect(await page.evaluate(() => document.fullscreenElement)).toBeNull();

    // Dragging the world does not turn the panorama under it.
    const box = (await page.getByTestId("world-canvas").boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 150, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    expect(Math.abs((await yawDeg(viewer)) - yawBefore)).toBeLessThan(0.5);

    // A tree label opens its measurements.
    // The orbit eases out after the drag: wait until the labels stand still.
    const labelPlaces = () =>
      page
        .getByTestId("world-labels")
        .locator("button")
        .evaluateAll((els) => els.map((el) => (el as HTMLElement).style.transform).join("|"));
    await expect
      .poll(
        async () => {
          const before = await labelPlaces();
          await page.waitForTimeout(300);
          return before === (await labelPlaces());
        },
        { timeout: 15_000 },
      )
      .toBe(true);

    // Only the labels nearest to the camera are shown; pick a shown one.
    const label = page
      .getByTestId("world-labels")
      .locator("button:visible", { hasText: " m" })
      .first();
    await expect(label).toBeVisible();

    // The wheel over a label zooms the world, not the page.
    const scrollY = await page.evaluate(() => window.scrollY);
    const placesBefore = await labelPlaces();
    await label.hover();
    await page.mouse.wheel(0, -300);
    await expect.poll(labelPlaces).not.toBe(placesBefore);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
    await expect
      .poll(
        async () => {
          const before = await labelPlaces();
          await page.waitForTimeout(300);
          return before === (await labelPlaces());
        },
        { timeout: 15_000 },
      )
      .toBe(true);
    const code = (await label.textContent())!.split(" · ")[0];
    await label.click();
    const panel = page.getByTestId("world-tree");
    await expect(panel).toBeVisible();
    await expect(panel).toContainText(code);
    await expect(page.getByTestId("world-tree-crown")).toContainText("Boy");
    await expect(page.getByTestId("world-tree-crown")).toContainText("Taç çapı");

    // Colour by height: a legend with the range.
    await page.getByTestId("world-mode").selectOption("height");
    await expect(page.getByTestId("world-legend")).toContainText("m");

    // Growth since the previous LiDAR measurement (2025): a diverging legend
    // and the change in the tree's panel.
    await page.getByTestId("world-mode").selectOption("growth");
    await expect(page.getByTestId("world-legend")).toContainText("Kısalan");
    await expect(page.getByTestId("world-tree-growth")).toContainText("önceki ölçüm");

    // Another visit: the 2025 cloud dissolves in, the measurements follow it.
    const world2 = page.getByTestId("world");
    const visitNow = await world2.getAttribute("data-visit");
    const other = await page
      .getByTestId("world-visit")
      .locator("option")
      .evaluateAll(
        (opts, now) => opts.map((o) => (o as HTMLOptionElement).value).find((v) => v !== now),
        visitNow,
      );
    await page.getByTestId("world-visit").selectOption(other!);
    await expect(world2).toHaveAttribute("data-visit", other!);
    await expect(world2).toHaveAttribute("data-pending", "", { timeout: 60_000 });
    // The next visit is the winter scan after the pruning (dataset version 6):
    // no height measured, so no growth; the branch skeleton with the pruned
    // wood and its cuts instead (docs/3d-dunya.md, Faz 2b).
    await expect(page.getByTestId("world-mode").locator('option[value="growth"]')).toHaveCount(0);
    await expect(page.getByTestId("world-tree-growth")).toHaveCount(0);
    await expect(world2).toHaveAttribute("data-winter", "true", { timeout: 60_000 });
    await expect(page.getByTestId("world-skeleton")).toBeChecked();
    await expect(page.getByTestId("world-skeleton-legend")).toContainText("kesim");
    await expect(page.getByTestId("world-tree-cuts")).toBeVisible();
    await page.getByTestId("world-skeleton").uncheck();
    await expect(page.getByTestId("world-skeleton-legend")).toHaveCount(0);
    await page.getByTestId("world-skeleton").check();
    await page.getByTestId("world-visit").selectOption(visitNow!);
    await expect(world2).toHaveAttribute("data-visit", visitNow!);

    // Escape closes the tree, then the world; the tour is where it was.
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("world")).toHaveCount(0, { timeout: 10_000 });
    await expect(viewer).toHaveAttribute("data-panorama", panorama!);
    expect(Math.abs((await yawDeg(viewer)) - yawBefore)).toBeLessThan(0.5);

    // Open and close again: no live WebGL context piles up.
    const before = (await glContexts(page)).live;
    for (let i = 0; i < 2; i++) {
      await enter.click();
      await expect(page.getByTestId("world")).toHaveAttribute("data-status", "world", {
        timeout: 60_000,
      });
      await page.getByTestId("world-back").click();
      await expect(page.getByTestId("world")).toHaveCount(0, { timeout: 10_000 });
    }
    expect((await glContexts(page)).live).toBeLessThanOrEqual(before);

    // The nearest panorama button flies down into it; the tour goes on there.
    await enter.click();
    await expect(page.getByTestId("world")).toHaveAttribute("data-status", "world", {
      timeout: 60_000,
    });
    await page.getByTestId("world-nearest-panorama").click();
    await expect(page.getByTestId("world")).toHaveCount(0, { timeout: 10_000 });
    await expect(viewer).toHaveAttribute("data-loaded", "true", { timeout: 30_000 });
    await expect.poll(() => page.url()).toContain("panorama=");
    expect(errors).toEqual([]);
  });
});

// The tree card's 3D (docs/3d-dunya.md §12): the guided tour's tree, S3-6.
async function demoTreeId(code: string): Promise<string> {
  const { data, error } = await admin
    .from("slot")
    .select("code, tree(id, status)")
    .eq("parcel_id", PARCEL_A)
    .eq("code", code)
    .single();
  if (error) throw error;
  const tree = (data.tree as { id: string; status: string }[]).find((t) => t.status === "active");
  expect(tree).toBeTruthy();
  return tree!.id;
}

test.describe("tree card 3D", () => {
  test("shows the tree in 3D: turntable, slice, visits, keys, and into the world", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const errors = collectErrors(page);
    await startDemo(page);
    await page.getByTestId("tour-close").click();
    const treeId = await demoTreeId("S3-6");
    await page.goto(`${REPORT}/agac/${treeId}`);

    const section = page.getByTestId("tree-3d");
    await expect(section.getByRole("heading", { name: "3D" })).toBeVisible();
    const viewer = page.getByTestId("tree-3d-viewer");
    await expect(viewer).toHaveAttribute("data-status", "ready", { timeout: 60_000 });
    const canvas = page.getByTestId("tree-3d-canvas");
    await expect(canvas).toHaveAttribute("aria-label", /S3-6/);
    // An interactive canvas: its keys are in its accessible description.
    await expect(canvas).toHaveAttribute("role", "application");
    await expect(canvas).toHaveAttribute("aria-roledescription", "3D görünüm");
    await expect(canvas).toHaveAccessibleDescription(/ok tuşları/);
    await expect(canvas.locator("canvas")).toHaveCount(1);
    // The points are drawn: the canvas is not one flat colour.
    const shot = await canvas.screenshot();
    expect(shot.byteLength).toBeGreaterThan(5_000);
    await expect(page.getByTestId("tree-3d-measures")).toContainText("LiDAR");

    // The turntable starts by itself: one label, aria-pressed carries the state.
    const turn = page.getByTestId("tree-3d-turntable");
    await expect(turn).toHaveText("Döndür");
    await expect(turn).toHaveAttribute("aria-pressed", "true");
    await turn.click();
    await expect(turn).toHaveAttribute("aria-pressed", "false");
    await expect(turn).toHaveText("Döndür");
    await turn.click();
    await expect(turn).toHaveAttribute("aria-pressed", "true");
    expect((await turn.boundingBox())!.height).toBeGreaterThanOrEqual(44);

    // Keys on the canvas turn the tree (and stop the turntable).
    await canvas.focus();
    await page.keyboard.press("ArrowLeft");
    await expect(turn).toHaveAttribute("aria-pressed", "false");
    await turn.click();

    // A horizontal slice stops it; the slider says the height.
    const slice = page.getByTestId("tree-3d-slice");
    await slice.selectOption("horizontal");
    await expect(viewer).toHaveAttribute("data-slice", "horizontal");
    await expect(turn).toHaveAttribute("aria-pressed", "false");
    const sliceText = page.getByTestId("tree-3d-slice-text");
    await expect(sliceText).toContainText("Yükseklik");
    await page.getByTestId("tree-3d-slice-value").fill("1.5");
    await expect(sliceText).toHaveText("Yükseklik 1,5 m");
    await slice.selectOption("vertical");
    await expect(sliceText).toContainText("Gövdeden");
    await expect(page.getByTestId("tree-3d-slice-value")).toHaveValue("0");

    // Another visit: its tree loads; the slice stays.
    const picker = page.getByTestId("tree-3d-visit");
    const options = await picker
      .locator("option")
      .evaluateAll((opts) =>
        opts.map((o) => ({ value: (o as HTMLOptionElement).value, text: o.textContent ?? "" })),
      );
    expect(options.length).toBeGreaterThanOrEqual(2);
    const first = options[0].value;
    await expect(viewer).toHaveAttribute("data-visit", first);
    const older = options.find((o) => o.text.includes("2025")) ?? options[1];
    await picker.selectOption(older.value);
    await expect(viewer).toHaveAttribute("data-visit", older.value);
    await expect(viewer).toHaveAttribute("data-status", "ready", { timeout: 60_000 });
    await expect(slice).toHaveValue("vertical");

    // Fullscreen is a labelled button and takes the whole viewer: the
    // controls stay reachable, the canvas fills the rest.
    const full = page.getByTestId("tree-3d-fullscreen");
    await expect(full).toHaveAttribute("aria-label", "Tam ekran");
    await full.click();
    await expect
      .poll(() => page.evaluate(() => document.fullscreenElement?.getAttribute("data-testid")))
      .toBe("tree-3d-viewer");
    await expect(full).toHaveAttribute("aria-label", "Tam ekrandan çık");
    await expect(slice).toBeVisible();
    await expect(turn).toBeVisible();
    await expect(page.getByTestId("tree-3d-slice-value")).toBeVisible();
    const box = (await canvas.boundingBox())!;
    const viewport = page.viewportSize()!;
    expect(box.height).toBeGreaterThan(viewport.height * 0.5);
    await full.click();
    await expect.poll(() => page.evaluate(() => document.fullscreenElement)).toBeNull();

    // "Bahçede gör": the tour's world on that visit, in the single-tree mode.
    const link = page.getByTestId("tree-3d-world");
    await expect(link).toHaveText("Bahçede gör");
    await expect(link).toHaveAttribute(
      "href",
      `${REPORT}/gezi?ziyaret=${older.value}&agac=${treeId}&dunya=agac`,
    );
    await link.click();
    const world = page.getByTestId("world");
    await expect(world).toHaveAttribute("data-status", "world", { timeout: 60_000 });
    await expect(world).toHaveAttribute("data-tree-mode", treeId);
    await expect(world).toHaveAttribute("data-visit", older.value);
    await expect(page.getByTestId("world-tree")).toHaveAttribute("data-tree-id", treeId);
    expect(errors).toEqual([]);
  });

  test("soil block and schematic root zone: off by default, labelled, explained", async ({
    page,
  }) => {
    // docs/3d-dunya.md §13; texts docs/uzman-ajan-onerileri.md 13.6, 13.11.
    test.setTimeout(120_000);
    const errors = collectErrors(page);
    await startDemo(page);
    await page.getByTestId("tour-close").click();
    const treeId = await demoTreeId("S3-6");
    await page.goto(`${REPORT}/agac/${treeId}`);
    const viewer = page.getByTestId("tree-3d-viewer");
    await expect(viewer).toHaveAttribute("data-status", "ready", { timeout: 60_000 });
    // Still pictures: stop the turntable before comparing the canvas.
    const turn = page.getByTestId("tree-3d-turntable");
    await turn.click();
    await expect(turn).toHaveAttribute("aria-pressed", "false");

    const toggle = page.getByTestId("tree-3d-soil");
    await expect(toggle).toHaveText("Toprak ve kök bölgesi (şematik)");
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect((await toggle.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expect(page.getByTestId("tree-3d-roots-label")).toHaveCount(0);
    await expect(page.getByTestId("tree-3d-roots-info")).toHaveCount(0);
    await expect(page.getByTestId("tree-3d-roots-takeaway")).toHaveCount(0);
    // The scene's words are hidden while the drawing is off.
    await expect(page.getByTestId("tree-3d-roots-upper")).toBeHidden();
    const canvas = page.getByTestId("tree-3d-canvas");
    const before = await canvas.screenshot();

    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    const label = page.getByTestId("tree-3d-roots-label");
    await expect(label).toContainText("Kök bölgesi · şematik, ölçülmedi");
    // root-zone-v2 names the species; the demo parcels are pistachio.
    await expect(label).toContainText("root-zone-v2 · Antep fıstığı");
    // The demo parcel's irrigation is known: no "sulama bilinmiyor".
    await expect(label).not.toContainText("sulama bilinmiyor");
    await expect(page.getByTestId("tree-3d-soil-note")).toHaveText("Toprak görseldir.");
    // The label sits in a polite live region.
    await expect(page.locator('[aria-live="polite"]').filter({ has: label })).toHaveCount(1);
    // The camera pulls back (0.6 s) and the block is drawn: the canvas
    // changes and is not blank.
    await page.waitForTimeout(1_000);
    const after = await canvas.screenshot();
    expect(after.byteLength).toBeGreaterThan(5_000);
    expect(after.equals(before)).toBe(false);

    // The one message and the legend under the viewer, not behind "Bu nedir?"
    // (docs/uzman-ajan-onerileri.md 13.12); the demo tree's crown is measured.
    const takeaway = page.getByTestId("tree-3d-roots-takeaway");
    await expect(takeaway).toContainText(
      "Ağacı besleyen ince köklerin çoğu taç kenarının altında ve toprağın üst kısmındadır; gövde dibinde değil.",
    );
    await expect(takeaway).toContainText("Kök bölgesi (şematik, ölçülmedi)");
    await expect(page.getByTestId("tree-3d-roots-legend-crown")).toHaveText("Taç kenarı (ölçüldü)");
    // The canopy's measurement lines hide with the block on, and so does
    // their caption (the legend explains the yellow dashes).
    await expect(page.getByTestId("tree-3d-measures")).toHaveCount(0);
    // The words in the scene: placed over the cut faces, hidden from screen
    // readers (the fixed label and the takeaway carry them), no numbers.
    for (const [id, text] of [
      ["tree-3d-roots-upper", "Emici kökler"],
      ["tree-3d-roots-deep", "Seyrek derin kökler"],
      ["tree-3d-roots-crown", "Taç kenarı"],
    ]) {
      const word = page.getByTestId(id);
      await expect(word).toBeVisible();
      await expect(word).toHaveText(text);
    }
    await expect(
      page.locator('[aria-hidden="true"]').filter({ hasText: "Emici kökler" }),
    ).toHaveCount(1);

    // "Bu nedir?": the explanation and the demo parcel's (irrigated) note.
    const info = page.getByTestId("tree-3d-roots-info");
    await expect(
      info.getByText("Bu şekil bir çizimdir, ölçüm değildir.", { exact: false }),
    ).toBeHidden();
    await info.getByText("Bu nedir?").click();
    await expect(
      info.getByText("Bu şekil bir çizimdir, ölçüm değildir.", { exact: false }),
    ).toBeVisible();
    const practical = page.getByTestId("tree-3d-roots-practical");
    await expect(practical).toContainText("Genel bilgi:");
    await expect(practical).toContainText("Damla sulamalı bahçede");
    await expect(practical).not.toContainText("Kıraç bahçede");
    // root-zone-v2's closing sentence (13.13.8).
    await expect(practical).toContainText(
      "Ne ve ne kadar verileceğine bir ziraat mühendisine ya da ilçe tarım müdürlüğüne danışın.",
    );

    // Kept across a visit switch.
    const picker = page.getByTestId("tree-3d-visit");
    const older = await picker
      .locator("option")
      .evaluateAll((opts) => (opts[opts.length - 1] as HTMLOptionElement).value);
    await picker.selectOption(older);
    await expect(viewer).toHaveAttribute("data-status", "ready", { timeout: 60_000 });
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("tree-3d-roots-label")).toBeVisible();

    // In fullscreen the toggle and the label stay.
    const full = page.getByTestId("tree-3d-fullscreen");
    await full.click();
    await expect
      .poll(() => page.evaluate(() => document.fullscreenElement?.getAttribute("data-testid")))
      .toBe("tree-3d-viewer");
    await expect(toggle).toBeVisible();
    await expect(page.getByTestId("tree-3d-roots-label")).toBeVisible();
    await full.click();
    await expect.poll(() => page.evaluate(() => document.fullscreenElement)).toBeNull();

    // Off: the label and the explanation go.
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("tree-3d-roots-label")).toHaveCount(0);
    await expect(page.getByTestId("tree-3d-soil-note")).toHaveCount(0);
    await expect(page.getByTestId("tree-3d-roots-info")).toHaveCount(0);
    await expect(page.getByTestId("tree-3d-roots-takeaway")).toHaveCount(0);
    await expect(page.getByTestId("tree-3d-roots-upper")).toBeHidden();
    await expect(page.getByTestId("tree-3d-measures")).toContainText("LiDAR");
    expect(errors).toEqual([]);
  });

  test("without WebGL the section is not there; the rest of the card is", async ({ page }) => {
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (
        this: HTMLCanvasElement,
        type: string,
        ...rest: unknown[]
      ) {
        if (/webgl/.test(type)) return null;
        return (original as (...a: unknown[]) => unknown).call(this, type, ...rest);
      } as typeof original;
    });
    await startDemo(page);
    await page.getByTestId("tour-close").click();
    await page.goto(`${REPORT}/agac/${await demoTreeId("S3-6")}`);
    await expect(page.getByTestId("tree-card")).toBeVisible();
    await expect(page.getByTestId("tree-class")).toBeVisible();
    await expect(page.getByTestId("tree-3d")).toHaveCount(0);
  });

  test("with WebGL 1 only the section is not there (three.js needs WebGL 2)", async ({ page }) => {
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (
        this: HTMLCanvasElement,
        type: string,
        ...rest: unknown[]
      ) {
        if (type === "webgl2") return null;
        return (original as (...a: unknown[]) => unknown).call(this, type, ...rest);
      } as typeof original;
    });
    await startDemo(page);
    await page.getByTestId("tour-close").click();
    await page.goto(`${REPORT}/agac/${await demoTreeId("S3-6")}`);
    await expect(page.getByTestId("tree-card")).toBeVisible();
    await expect(page.getByTestId("tree-class")).toBeVisible();
    await expect(page.getByTestId("tree-3d")).toHaveCount(0);
  });
});
