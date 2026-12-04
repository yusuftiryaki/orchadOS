import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import type { SessionUser } from "@/lib/auth/session";
import { requestDemoStart } from "@/lib/demo/start";
import { staffSignScope } from "@/lib/portal/tour-sign";
import {
  loadTree3d,
  signTreeClouds,
  signTreeCloudsAsOwner,
  signTreeCloudsAsStaff,
} from "@/lib/portal/tree-3d-data";
import type { Client } from "@/lib/supabase/types";
import { loadTreeCloud } from "@/lib/world/tree-viewer";
import { purgeDemoAttempts, purgeOrg, registerDemoOrg } from "../local-db";
import { treeCloudsFile } from "../tree-clouds-fixture";
import { createDemoFixture, DEMO_FX, purgeDemoFixture } from "./demo-fixture";
import { anonClient, serviceClient } from "./fixtures";
import { createPortalFixture, PORTAL, purgePortalFixture, treeId } from "./portal-fixture";

// The tree's 3D on its card and in the expert's review (docs/3d-dunya.md §12)
// against the local database: the owner lists and signs the tree clouds file
// of a published visit, never the one in review; the expert both; a demo
// visitor its demo visit's file through the public mirror, within its cap;
// an expert of another org nothing. The file is the shared synthetic sample
// with the fixture's tree ids.

const admin = serviceClient();
const OTHER_ORG = "f8000000-0000-4000-8000-0000000000e3";
const EXPERT = "portal-tree3d-expert@example.test";
const STRANGER = "portal-tree3d-stranger@example.test";
const ASSETS = {
  pub: "f8600000-0000-4000-8000-0000000000a1",
  review: "f8600000-0000-4000-8000-0000000000a2",
  demo: "f8600000-0000-4000-8000-0000000000a3",
};
const TREE = treeId("S1-1");
const OTHER_TREE = treeId("S1-2");

function check<T extends { error: unknown }>(result: T, what: string): T {
  if (result.error) throw new Error(`${what}: ${JSON.stringify(result.error)}`);
  return result;
}

async function addTreeClouds(
  id: string,
  org: string,
  parcel: string,
  session: string,
  bytes: Buffer,
  buckets: string[] = ["media"],
) {
  const hash = createHash("sha256").update(bytes).digest("hex");
  const path = `org/${org}/parcel/${parcel}/${hash}`;
  for (const bucket of buckets) {
    check(
      await admin.storage
        .from(bucket)
        .upload(path, bytes, { contentType: "application/octet-stream", upsert: true }),
      `upload ${bucket}`,
    );
  }
  check(
    await admin.from("asset").insert({
      id,
      org_id: org,
      parcel_id: parcel,
      session_id: session,
      kind: "tree_clouds",
      uri: `storage://media/${path}`,
      content_hash: hash,
      mime_type: "application/vnd.orchados.tree-clouds",
      pipeline: "orchados-pipeline",
      pipeline_version: "test",
      pose: { schema: "orchados.tree_clouds/1", tree_count: 2, crs: "local_enu" },
    }),
    `tree clouds ${id}`,
  );
}

type Signed = { client: Client; user: SessionUser };

async function signIn(email: string): Promise<Signed> {
  const client = anonClient();
  const { data, error } = await client.auth.signInWithPassword({
    email,
    password: PORTAL.password,
  });
  if (error) throw error;
  return {
    client,
    user: {
      id: data.user.id,
      email,
      roles: { orgRoles: [], parcelRoles: [], customer: false },
      demo: false,
    },
  };
}

async function addUser(email: string, orgId: string) {
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: PORTAL.password,
    email_confirm: true,
  });
  if (error) throw error;
  check(
    await admin.from("membership").insert({ org_id: orgId, user_id: data.user.id, role: "expert" }),
    `membership ${email}`,
  );
}

const users: Record<"owner" | "expert" | "stranger", Signed> = {} as never;

beforeAll(async () => {
  await purgeOrg(OTHER_ORG);
  // Also drops the portal-*@example.test users a stopped run left.
  await purgePortalFixture();
  await createPortalFixture(admin);
  check(
    await admin.from("org").insert({ id: OTHER_ORG, name: "3D testi başka org", kind: "company" }),
    "other org",
  );
  await addUser(EXPERT, PORTAL.org);
  await addUser(STRANGER, OTHER_ORG);
  // The published visit's file holds S1-1 and S1-2; the one in review S1-1.
  await addTreeClouds(
    ASSETS.pub,
    PORTAL.org,
    PORTAL.parcelA,
    PORTAL.visitPub,
    treeCloudsFile([TREE, OTHER_TREE]),
  );
  await addTreeClouds(
    ASSETS.review,
    PORTAL.org,
    PORTAL.parcelA,
    PORTAL.visitReview,
    treeCloudsFile([TREE, treeId("S2-1")]),
  );
  users.owner = await signIn(PORTAL.users.owner);
  users.expert = await signIn(EXPERT);
  users.stranger = await signIn(STRANGER);
}, 90_000);

afterAll(async () => {
  await purgePortalFixture();
  await purgeOrg(OTHER_ORG);
});

describe("owner", () => {
  it("lists the published visit whose file holds the tree, and signs it", async () => {
    const { client, user } = users.owner;
    const data = await loadTree3d(client, PORTAL.parcelA, TREE, {
      audience: "owner",
      scope: user.id,
    });
    expect(data?.visits.map((v) => [v.id, v.assetId, v.inReview])).toEqual([
      [PORTAL.visitPub, ASSETS.pub, false],
    ]);
    expect(data?.initialVisitId).toBe(PORTAL.visitPub);

    const signed = await signTreeCloudsAsOwner(client, user, PORTAL.parcelA, ASSETS.pub);
    expect(signed).toEqual({ url: expect.stringMatching(/^http/), capped: false });
    // The viewer's own download: header, then the tree's block (ranges).
    const loaded = await loadTreeCloud(signed.url!, TREE);
    expect(loaded.block?.entry.tree_id).toBe(TREE);
    expect(loaded.block?.pointCount).toBeGreaterThan(0);
  });

  it("never signs the file of the visit in review", async () => {
    const { client, user } = users.owner;
    expect(
      (await signTreeCloudsAsOwner(client, user, PORTAL.parcelA, ASSETS.review)).url,
    ).toBeNull();
    // Even through the staff path, row level security refuses.
    expect(
      await signTreeClouds(client, PORTAL.parcelA, ASSETS.review, user.id, { audience: "staff" }),
    ).toBeNull();
    const direct = await client.from("asset").select("id").eq("id", ASSETS.review);
    expect(direct.data).toEqual([]);
  });

  it("has no 3D for a tree no visible file holds", async () => {
    const { client, user } = users.owner;
    expect(
      await loadTree3d(client, PORTAL.parcelA, treeId("S2-1"), {
        audience: "owner",
        scope: user.id,
      }),
    ).toBeNull();
  });
});

describe("expert", () => {
  it("lists the visit in review first and signs both", async () => {
    const { client, user } = users.expert;
    const data = await loadTree3d(client, PORTAL.parcelA, TREE, {
      audience: "staff",
      scope: staffSignScope(user.id),
      preferredVisitId: PORTAL.visitReview,
    });
    expect(data?.visits.map((v) => [v.id, v.inReview])).toEqual([
      [PORTAL.visitReview, true],
      [PORTAL.visitPub, false],
    ]);
    expect(data?.initialVisitId).toBe(PORTAL.visitReview);
    for (const id of [ASSETS.review, ASSETS.pub]) {
      expect((await signTreeCloudsAsStaff(client, user, PORTAL.parcelA, id)).url).toMatch(/^http/);
    }
    // The published visit's file does not hold S2-1: only the one in review.
    const other = await loadTree3d(client, PORTAL.parcelA, treeId("S2-1"), {
      audience: "staff",
      scope: staffSignScope(user.id),
    });
    expect(other?.visits.map((v) => v.id)).toEqual([PORTAL.visitReview]);
  });

  it("of another org gets nothing", async () => {
    const { client, user } = users.stranger;
    expect(
      await loadTree3d(client, PORTAL.parcelA, TREE, { audience: "staff", scope: user.id }),
    ).toBeNull();
    for (const id of [ASSETS.review, ASSETS.pub]) {
      expect((await signTreeCloudsAsStaff(client, user, PORTAL.parcelA, id)).url).toBeNull();
    }
  });
});

describe("demo visitor", () => {
  let previous: string | null = null;
  let visitor: { client: Client; user: SessionUser } | null = null;

  beforeAll(async () => {
    const env = inject("supabase");
    process.env.NEXT_PUBLIC_SUPABASE_URL = env.url;
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = env.anonKey;
    process.env.SIGNUP_PROXY_SECRET = "signup-proxy-local";
    await createDemoFixture(admin);
    await addTreeClouds(
      ASSETS.demo,
      DEMO_FX.org,
      DEMO_FX.parcel,
      DEMO_FX.session,
      treeCloudsFile([DEMO_FX.trees[0], DEMO_FX.trees[1]]),
      ["media", "demo-media"],
    );
    previous = await registerDemoOrg(DEMO_FX.org, [DEMO_FX.parcel], {
      tour: { parcel_id: DEMO_FX.parcel, tree_id: DEMO_FX.trees[0], session_id: DEMO_FX.session },
    });
    await purgeDemoAttempts();
    const started = await requestDemoStart({ captchaToken: null, clientIp: "198.51.100.61" });
    if (!started.ok) throw new Error(`demo start: ${started.error}`);
    const client = anonClient();
    const { data, error } = await client.auth.verifyOtp({
      token_hash: started.value.token_hash,
      type: started.value.verification_type as "magiclink",
    });
    if (error) throw error;
    visitor = {
      client,
      user: {
        id: data.user!.id,
        email: data.user!.email ?? "",
        roles: { orgRoles: [], parcelRoles: [], customer: false },
        demo: true,
      },
    };
  }, 60_000);

  afterAll(async () => {
    if (visitor) {
      const { error } = await admin.auth.admin.deleteUser(visitor.user.id);
      if (error && error.status !== 404) throw error;
    }
    await purgeDemoFixture();
    if (previous && previous !== DEMO_FX.org) await registerDemoOrg(previous, null);
    await purgeDemoAttempts();
  });

  it("reads its demo visit's tree from the public mirror", async () => {
    const { client, user } = visitor!;
    const mirror = { orgId: DEMO_FX.org, baseUrl: inject("supabase").url };
    const data = await loadTree3d(client, DEMO_FX.parcel, DEMO_FX.trees[0], {
      audience: "owner",
      scope: user.id,
      publicMirror: mirror,
    });
    expect(data?.visits.map((v) => v.assetId)).toEqual([ASSETS.demo]);
    const signed = await signTreeCloudsAsOwner(client, user, DEMO_FX.parcel, ASSETS.demo, {
      publicMirror: mirror,
    });
    expect(signed.capped).toBe(false);
    expect(signed.url).toContain("/storage/v1/object/public/demo-media/");
    const loaded = await loadTreeCloud(signed.url!, DEMO_FX.trees[0]);
    expect(loaded.block?.entry.tree_id).toBe(DEMO_FX.trees[0]);
  });

  it("signs no other org's file", async () => {
    const { client, user } = visitor!;
    const mirror = { orgId: DEMO_FX.org, baseUrl: inject("supabase").url };
    const signed = await signTreeCloudsAsOwner(client, user, PORTAL.parcelA, ASSETS.pub, {
      publicMirror: mirror,
    });
    expect(signed.url).toBeNull();
  });
});
