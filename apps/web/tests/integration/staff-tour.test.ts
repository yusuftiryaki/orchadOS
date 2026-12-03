import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SessionUser } from "@/lib/auth/session";
import { getTour, signPanoramaImages, signWorldCloud } from "@/lib/portal/data";
import { signStaffTourImages, signStaffTourWorld, signTourImages } from "@/lib/portal/tour-sign";
import type { Client } from "@/lib/supabase/types";
import { purgeOrg } from "../local-db";
import { anonClient, serviceClient } from "./fixtures";
import { ASSET, createPortalFixture, FILES, PORTAL, purgePortalFixture } from "./portal-fixture";

// The garden tour of the expert and ops
// (docs/superpowers/specs/2026-12-03-uzman-gezi-design.md) against the local
// database: staff list and sign the visit in review as well, the owner's tour
// stays published-only, and an expert of another org gets nothing.

const admin = serviceClient();
const OTHER_ORG = "f8000000-0000-4000-8000-0000000000e1";
const USERS = {
  expert: "portal-expert@example.test",
  ops: "portal-tour-ops@example.test",
  stranger: "portal-expert-other@example.test",
} as const;
const WORLD_REVIEW = "f8500000-0000-4000-8000-0000000000e1";

type Signed = { client: Client; user: SessionUser };
const signed: Record<string, Signed> = {};

function check<T extends { error: unknown }>(result: T, what: string): T {
  if (result.error) throw new Error(`${what}: ${JSON.stringify(result.error)}`);
  return result;
}

async function signIn(email: string): Promise<Signed> {
  const client = anonClient();
  const { data, error } = await client.auth.signInWithPassword({
    email,
    password: PORTAL.password,
  });
  if (error) throw error;
  const user: SessionUser = {
    id: data.user.id,
    email,
    // Signing does not look at roles (the page and action check the section).
    roles: { orgRoles: [], parcelRoles: [], customer: false },
    demo: false,
  };
  return { client, user };
}

async function addUser(email: string, orgId: string, role: "expert" | "ops") {
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: PORTAL.password,
    email_confirm: true,
  });
  if (error) throw error;
  check(
    await admin.from("membership").insert({ org_id: orgId, user_id: data.user.id, role }),
    `membership ${email}`,
  );
}

beforeAll(async () => {
  await purgeOrg(OTHER_ORG);
  await createPortalFixture(admin);
  check(
    await admin
      .from("org")
      .insert({ id: OTHER_ORG, name: "Gezi testi başka org", kind: "company" }),
    "other org",
  );
  await addUser(USERS.expert, PORTAL.org, "expert");
  await addUser(USERS.ops, PORTAL.org, "ops");
  await addUser(USERS.stranger, OTHER_ORG, "expert");

  // A 3D world cloud of the visit in review.
  const bytes = Buffer.from("orchados staff tour test cloud");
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
      id: WORLD_REVIEW,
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

  for (const [key, email] of Object.entries({ ...USERS, owner: PORTAL.users.owner })) {
    signed[key] = await signIn(email);
  }
}, 90_000);

afterAll(async () => {
  await purgePortalFixture();
  await purgeOrg(OTHER_ORG);
});

describe.each(["expert", "ops"] as const)("staff tour as %s", (who) => {
  it("lists the visit in review beside the published ones, flagged", async () => {
    const tour = (await getTour(signed[who].client, PORTAL.parcelA, { audience: "staff" }))!;
    // Visits with panoramas, newest first: REVIEW (in review), PUB.
    expect(tour.visits.map((v) => [v.visit.id, v.inReview])).toEqual([
      [PORTAL.visitReview, true],
      [PORTAL.visitPub, false],
    ]);
    const review = tour.visits[0];
    expect(review.panoramas.map((p) => p.fullAssetId)).toEqual([ASSET.panoReview]);
    expect(review.worldAssetId).toBe(WORLD_REVIEW);
  });

  it("signs the panorama of the visit in review and the file reads back", async () => {
    const { client, user } = signed[who];
    const result = await signStaffTourImages(client, user, PORTAL.parcelA, [
      ASSET.panoReview,
      ASSET.panoPubPreview,
      ASSET.cropReviewN,
    ]);
    expect(result.capped).toBe(false);
    expect(result.urls[ASSET.panoReview]).toMatch(/^http/);
    expect(result.urls[ASSET.panoPubPreview]).toMatch(/^http/);
    // Only panoramas are signed through the tour.
    expect(result.urls[ASSET.cropReviewN]).toBeNull();
    const response = await fetch(result.urls[ASSET.panoReview]!);
    expect(response.ok).toBe(true);
    expect(Buffer.from(await response.arrayBuffer()).equals(FILES.panoReview.content!)).toBe(true);
  });

  it("signs the 3D world cloud of the visit in review", async () => {
    const { client, user } = signed[who];
    const world = await signStaffTourWorld(client, user, PORTAL.parcelA, WORLD_REVIEW);
    expect(world).toEqual({ url: expect.stringMatching(/^http/), capped: false });
    // Not a cloud: nothing.
    expect(
      (await signStaffTourWorld(client, user, PORTAL.parcelA, ASSET.panoReview)).url,
    ).toBeNull();
  });

  it("keeps the owner's path published-only for staff too", async () => {
    const { client, user } = signed[who];
    const tour = (await getTour(client, PORTAL.parcelA))!;
    expect(tour.visits.map((v) => v.visit.id)).toEqual([PORTAL.visitPub]);
    expect(tour.visits.every((v) => !v.inReview)).toBe(true);
    const urls = await signPanoramaImages(client, PORTAL.parcelA, [ASSET.panoReview], user.id);
    expect(urls[ASSET.panoReview]).toBeNull();
  });
});

describe("owner", () => {
  it("never sees the visit in review, whatever the audience asked", async () => {
    const { client, user } = signed.owner;
    for (const audience of ["owner", "staff"] as const) {
      const tour = (await getTour(client, PORTAL.parcelA, { audience }))!;
      expect(tour.visits.map((v) => v.visit.id)).toEqual([PORTAL.visitPub]);
      expect(tour.visits.every((v) => !v.inReview)).toBe(true);
      expect(tour.panoramas.map((p) => p.fullAssetId)).not.toContain(ASSET.panoReview);
    }
    const own = await signTourImages(client, user, PORTAL.parcelA, [ASSET.panoReview]);
    expect(own.urls[ASSET.panoReview]).toBeNull();
    // Even through the staff signing path, row level security refuses.
    const staff = await signStaffTourImages(client, user, PORTAL.parcelA, [ASSET.panoReview]);
    expect(staff.urls[ASSET.panoReview]).toBeNull();
    expect(
      await signWorldCloud(client, PORTAL.parcelA, WORLD_REVIEW, user.id, { audience: "staff" }),
    ).toBeNull();
  });
});

describe("expert of another org", () => {
  // Row level security filters reads, so the refusal is an empty result (no
  // tour: the page answers 404) rather than an error code.
  it("gets no tour, no URL, and the storage API refuses the file", async () => {
    const { client, user } = signed.stranger;
    expect(await getTour(client, PORTAL.parcelA, { audience: "staff" })).toBeNull();
    const result = await signStaffTourImages(client, user, PORTAL.parcelA, [
      ASSET.panoReview,
      ASSET.panoPubPreview,
    ]);
    expect(result.urls).toEqual({ [ASSET.panoReview]: null, [ASSET.panoPubPreview]: null });
    expect((await signStaffTourWorld(client, user, PORTAL.parcelA, WORLD_REVIEW)).url).toBeNull();

    const direct = await client.storage.from("media").createSignedUrl(FILES.panoReview.path, 60);
    expect(direct.data).toBeNull();
    expect(direct.error).not.toBeNull();
    // Rows of the parcel stay hidden.
    for (const table of ["session", "asset"] as const) {
      const { data, error } = await client.from(table).select("id").eq("parcel_id", PORTAL.parcelA);
      expect(error).toBeNull();
      expect(data, table).toEqual([]);
    }
  });
});
