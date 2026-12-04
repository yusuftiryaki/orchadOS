import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import type { Database } from "../../src/lib/database.types";
import { encodeWorldCloud, NO_TREE } from "../../src/lib/world/format";
import {
  ASSET,
  createPortalFixture,
  PORTAL,
  purgePortalFixture,
  treeId,
} from "../integration/portal-fixture";
import { resolveSupabaseEnv } from "../local-supabase";
import { treeCloudsFile } from "../tree-clouds-fixture";

// The garden tour of the expert and ops in the browser
// (docs/superpowers/specs/2026-12-03-uzman-gezi-design.md): from the parcel
// page into the tour, the visit in review labelled and flagged, its 3D world;
// the expert review's entry buttons; ops' tour without a tree link. Data: the
// owner portal fixture (its visit in review has a panorama) plus a small
// synthetic cloud of that visit and two staff users of its org.

const env = resolveSupabaseEnv();
const admin = createClient<Database>(env.url, env.serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const EXPERT = "portal-tour-expert@example.test";
const OPS = "portal-tour-ops@example.test";
const WORLD_ASSET = "f8500000-0000-4000-8000-0000000000e2";
// The tree's 3D (docs/3d-dunya.md §12): a tree clouds file of the visit in
// review holding S1-1, whose points the world cloud has too, and one of the
// published visit.
const TREE_CLOUDS_ASSET = "f8500000-0000-4000-8000-0000000000e3";
const TREE_CLOUDS_PUB_ASSET = "f8500000-0000-4000-8000-0000000000e4";

function check<T extends { error: unknown }>(result: T, what: string): T {
  if (result.error) throw new Error(`${what}: ${JSON.stringify(result.error)}`);
  return result;
}

// A ground grid around the parcel's panoramas (portal fixture origin).
function cloudBytes(): Buffer {
  const MIN: [number, number, number] = [-5, -5, -2];
  const SCALE: [number, number, number] = [0.001, 0.001, 0.001];
  const q = (e: number, n: number, u: number): [number, number, number] => [
    Math.round((e - MIN[0]) / SCALE[0]),
    Math.round((n - MIN[1]) / SCALE[1]),
    Math.round((u - MIN[2]) / SCALE[2]),
  ];
  const points: { q: [number, number, number]; rgb: [number, number, number]; tree: number }[] = [];
  for (let e = 0; e <= 24; e += 0.6) {
    for (let n = 0; n <= 16; n += 0.6) {
      points.push({ q: q(e, n, 0), rgb: [120, 105, 80], tree: NO_TREE });
    }
  }
  // S1-1 (4, 4): a column of points, so the single-tree mode can open on it.
  for (let u = 0.4; u <= 2.6; u += 0.2) {
    for (let a = 0; a < 12; a++) {
      const r = 0.2 + 0.5 * Math.sin((Math.PI * u) / 2.6);
      const e = 4 + r * Math.cos((a * Math.PI) / 6);
      const n = 4 + r * Math.sin((a * Math.PI) / 6);
      points.push({ q: q(e, n, u), rgb: [60, 130, 50], tree: 0 });
    }
  }
  return Buffer.from(
    encodeWorldCloud(
      {
        session_id: PORTAL.visitReview,
        parcel_id: PORTAL.parcelA,
        origin_lat: 37.1,
        origin_lon: 37.6,
        origin_height_m: 800,
        quantization: { min: MIN, scale: SCALE },
        voxel_m: 0.04,
        trees: [{ index: 0, tree_id: treeId("S1-1") }],
        colorized: true,
        method: "lidar_world",
        method_version: "staff-tour-test",
      },
      points,
    ),
  );
}

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await createPortalFixture(admin as never);
  for (const [email, role] of [
    [EXPERT, "expert"],
    [OPS, "ops"],
  ] as const) {
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: PORTAL.password,
      email_confirm: true,
    });
    if (error) throw error;
    check(
      await admin.from("membership").insert({ org_id: PORTAL.org, user_id: data.user.id, role }),
      `membership ${email}`,
    );
  }
  const bytes = cloudBytes();
  const hash = createHash("sha256").update(bytes).digest("hex");
  const path = `org/${PORTAL.org}/parcel/${PORTAL.parcelA}/${hash}`;
  check(
    await admin.storage
      .from("media")
      .upload(path, bytes, { contentType: "application/octet-stream", upsert: true }),
    "upload cloud",
  );
  check(
    await admin.from("asset").insert({
      id: WORLD_ASSET,
      org_id: PORTAL.org,
      parcel_id: PORTAL.parcelA,
      session_id: PORTAL.visitReview,
      kind: "world_cloud",
      uri: `storage://media/${path}`,
      content_hash: hash,
      mime_type: "application/vnd.orchados.world-cloud",
      pipeline: "orchados-pipeline",
      pipeline_version: "test",
      pose: { schema: "orchados.world_cloud/1", point_count: 0, crs: "local_enu" },
    }),
    "world cloud asset",
  );
  // Tree clouds files: the visit in review holds S1-1 and S1-2; the
  // published visit S1-1 and S2-1 (S1-1 has two visits, S1-2 one).
  const addTreeClouds = async (id: string, session: string, ids: string[]) => {
    const trees = treeCloudsFile(ids);
    const treesHash = createHash("sha256").update(trees).digest("hex");
    const treesPath = `org/${PORTAL.org}/parcel/${PORTAL.parcelA}/${treesHash}`;
    check(
      await admin.storage
        .from("media")
        .upload(treesPath, trees, { contentType: "application/octet-stream", upsert: true }),
      "upload tree clouds",
    );
    check(
      await admin.from("asset").insert({
        id,
        org_id: PORTAL.org,
        parcel_id: PORTAL.parcelA,
        session_id: session,
        kind: "tree_clouds",
        uri: `storage://media/${treesPath}`,
        content_hash: treesHash,
        mime_type: "application/vnd.orchados.tree-clouds",
        pipeline: "orchados-pipeline",
        pipeline_version: "test",
        pose: { schema: "orchados.tree_clouds/1", tree_count: 2, crs: "local_enu" },
      }),
      "tree clouds asset",
    );
  };
  await addTreeClouds(TREE_CLOUDS_ASSET, PORTAL.visitReview, [treeId("S1-1"), treeId("S1-2")]);
  await addTreeClouds(TREE_CLOUDS_PUB_ASSET, PORTAL.visitPub, [treeId("S1-1"), treeId("S2-1")]);
});

test.afterAll(() => purgePortalFixture());

async function login(page: Page, email: string) {
  await page.goto("/giris");
  await page.getByLabel("E-posta").fill(email);
  await page.getByLabel("Parola").fill(PORTAL.password);
  await page.getByRole("button", { name: "Giriş yap" }).click();
  await page.waitForURL((url) => url.pathname !== "/giris");
}

test("expert opens the tour from the parcel page, sees the visit in review and its 3D world", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await login(page, EXPERT);
  await page.goto(`/uzman/parsel/${PORTAL.parcelA}`);
  await page.getByTestId("staff-tour-open").click();
  await expect(page).toHaveURL(`/uzman/parsel/${PORTAL.parcelA}/gezi`);

  // The newest visit is the one in review: its panorama, labelled.
  const viewer = page.getByTestId("tour-viewer");
  await expect(viewer).toHaveAttribute("data-panorama", ASSET.panoReview, { timeout: 30_000 });
  await expect(page.getByTestId("tour-in-review")).toContainText("Bu ziyaret henüz yayımlanmadı");
  const picker = page.getByTestId("tour-visit");
  await expect(picker.locator("option").first()).toHaveText(/\(İncelemede\)$/);
  // Its image is signed for the expert (not the placeholder).
  await expect(viewer).toHaveAttribute("data-image", /preview|full/, { timeout: 30_000 });
  await expect(page.getByTestId("tour-placeholder")).toHaveCount(0);

  // Time travel to the published visit: the notice goes.
  await picker.selectOption({ index: 1 });
  await expect(viewer).toHaveAttribute("data-panorama", ASSET.panoPubFull);
  await expect(page.getByTestId("tour-in-review")).toHaveCount(0);
  await picker.selectOption({ index: 0 });
  await expect(viewer).toHaveAttribute("data-panorama", ASSET.panoReview);

  // The 3D world of the visit in review: down from the map, skipped.
  await page.getByTestId("world-enter").click();
  await page.getByTestId("descent-skip").click();
  await expect(page.getByTestId("descent")).toHaveCount(0);
  await expect(page.getByTestId("world")).toHaveAttribute("data-status", "world", {
    timeout: 60_000,
  });
  await expect(page.getByTestId("world-canvas")).toBeVisible();
});

test("the expert review opens the visit and the tree in the tour", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page, EXPERT);
  const tree = treeId("S1-1");
  await page.goto(`/uzman/ziyaret/${PORTAL.visitReview}?agac=${tree}`);
  await expect(page.getByTestId("staff-tour-visit")).toHaveAttribute(
    "href",
    `/uzman/parsel/${PORTAL.parcelA}/gezi?ziyaret=${PORTAL.visitReview}`,
  );
  await page.getByTestId("staff-tour-tree").click();
  await expect(page).toHaveURL(
    `/uzman/parsel/${PORTAL.parcelA}/gezi?ziyaret=${PORTAL.visitReview}&agac=${tree}`,
  );
  const viewer = page.getByTestId("tour-viewer");
  await expect(viewer).toHaveAttribute("data-panorama", ASSET.panoReview, { timeout: 30_000 });
  await expect(page.getByTestId("tour-in-review")).toBeVisible();
  // The tree marker focuses the tree; its link is the expert's review.
  await viewer.locator('[data-tree="S1-1"]').click();
  await expect(page.getByTestId("tour-tree-card")).toHaveAttribute(
    "href",
    `/uzman/ziyaret/${PORTAL.visitReview}?agac=${tree}`,
  );
});

test("the expert's tree 3D: the visit in review first, and into the tour's world on the tree", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await login(page, EXPERT);
  const tree = treeId("S1-1");
  await page.goto(`/uzman/ziyaret/${PORTAL.visitReview}?agac=${tree}`);
  const viewer = page.getByTestId("tree-3d-viewer");
  await expect(viewer).toHaveAttribute("data-status", "ready", { timeout: 60_000 });
  await expect(viewer).toHaveAttribute("data-visit", PORTAL.visitReview);
  await expect(page.getByTestId("tree-3d-canvas")).toHaveAttribute("aria-label", /S1-1/);
  // A tree no file holds has no 3D section.
  await page.goto(`/uzman/ziyaret/${PORTAL.visitReview}?agac=${treeId("S2-2")}`);
  await expect(page.getByTestId("tree-review")).toBeVisible();
  await expect(page.getByTestId("tree-3d")).toHaveCount(0);

  await page.goto(`/uzman/ziyaret/${PORTAL.visitReview}?agac=${tree}`);
  const link = page.getByTestId("tree-3d-world");
  await expect(link).toHaveAttribute(
    "href",
    `/uzman/parsel/${PORTAL.parcelA}/gezi?ziyaret=${PORTAL.visitReview}&agac=${tree}&dunya=agac`,
  );
  await link.click();
  // The tour opens its 3D world at once, in the single-tree mode on the tree.
  const world = page.getByTestId("world");
  await expect(world).toHaveAttribute("data-status", "world", { timeout: 60_000 });
  await expect(world).toHaveAttribute("data-tree-mode", tree);
  await expect(world).toHaveAttribute("data-visit", PORTAL.visitReview);
  await expect(page.getByTestId("world-turntable")).toBeVisible();
});

test("the expert's tree 3D starts afresh on the next tree (soft navigation)", async ({ page }) => {
  test.setTimeout(150_000);
  await login(page, EXPERT);
  await page.goto(`/uzman/ziyaret/${PORTAL.visitReview}?agac=${treeId("S1-1")}`);
  const viewer = page.getByTestId("tree-3d-viewer");
  await expect(viewer).toHaveAttribute("data-status", "ready", { timeout: 60_000 });
  const turn = page.getByTestId("tree-3d-turntable");
  await expect(turn).toHaveAttribute("aria-pressed", "true");
  // S1-1: the published visit chosen, the turntable stopped.
  await page.getByTestId("tree-3d-visit").selectOption(PORTAL.visitPub);
  await expect(viewer).toHaveAttribute("data-visit", PORTAL.visitPub);
  await expect(viewer).toHaveAttribute("data-status", "ready", { timeout: 60_000 });
  await turn.click();
  await expect(turn).toHaveAttribute("aria-pressed", "false");
  // S1-2 from the tree list (a client-side navigation): only the visit in
  // review holds it; the viewer opens on it and turns again by itself.
  await page.getByTestId("tree-list").locator('a[data-tree-code="S1-2"]').click();
  await expect(page).toHaveURL(new RegExp(`agac=${treeId("S1-2")}`));
  await expect(page.getByTestId("tree-3d-canvas")).toHaveAttribute("aria-label", /S1-2/);
  await expect(viewer).toHaveAttribute("data-visit", PORTAL.visitReview);
  await expect(viewer).toHaveAttribute("data-status", "ready", { timeout: 60_000 });
  await expect(turn).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("tree-3d-visit")).toHaveCount(0);
});

test("ops opens the tour from the parcel page, with no owner tree card", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page, OPS);
  await page.goto(`/operasyon/parsel/${PORTAL.parcelA}`);
  await page.getByTestId("staff-tour-open").click();
  await expect(page).toHaveURL(`/operasyon/parsel/${PORTAL.parcelA}/gezi`);
  const viewer = page.getByTestId("tour-viewer");
  await expect(viewer).toHaveAttribute("data-panorama", ASSET.panoReview, { timeout: 30_000 });
  // Opened on the tree, so its marker is in view.
  await page.goto(`/operasyon/parsel/${PORTAL.parcelA}/gezi?agac=${treeId("S1-1")}`);
  await expect(viewer).toHaveAttribute("data-panorama", ASSET.panoReview, { timeout: 30_000 });
  await expect(page.getByTestId("tour-in-review")).toBeVisible();
  await viewer.locator('[data-tree="S1-1"]').click();
  await expect(page.getByTestId("tour-tree")).toBeVisible();
  await expect(page.getByTestId("tour-tree-card")).toHaveCount(0);
});
