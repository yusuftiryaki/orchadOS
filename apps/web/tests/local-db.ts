import { execFileSync } from "node:child_process";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { resolveSupabaseEnv } from "./local-supabase";

// Test cleanup through the `testing` schema (supabase/testing/purge.sql), with
// the service role. Insert-only tables (capture, asset, measurement,
// trunk_label…) refuse deletes from every API user; these functions delete with
// triggers off. They exist only in the local and CI databases (loaded by
// `pnpm db:reset`), never in the test or production project.

const UUID = /^[0-9a-f-]{36}$/i;

// The testing schema is not in the generated types (they cover public only).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Untyped = any;

let client: SupabaseClient<Untyped, "testing"> | null = null;

function admin() {
  if (!client) {
    const env = resolveSupabaseEnv();
    client = createClient<Untyped, "testing">(env.url, env.serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      db: { schema: "testing" },
    });
  }
  return client;
}

async function call(fn: string, args: Record<string, unknown>) {
  const { error } = await admin().rpc(fn, args);
  if (error) {
    throw new Error(
      `testing.${fn}: ${error.message} (run \`pnpm db:reset\`; after a config change ` +
        "`pnpm db:stop && pnpm db:start`)",
    );
  }
}

// Removes test sessions with everything under them; the parcel stays.
export async function purgeSessions(sessionIds: string[]) {
  if (!sessionIds.every((id) => UUID.test(id))) throw new Error("purgeSessions takes uuids");
  await call("purge_sessions", { p_session_ids: sessionIds });
}

// Removes co-owner invitations by phone (invitations on the seed parcel).
export async function purgeViewerInvitations(phones: string[]) {
  await call("purge_viewer_invitations", { p_phones: phones });
}

// Removes test parcels with everything under them, including their media objects.
export async function purgeParcels(parcelIds: string[]) {
  if (!parcelIds.every((id) => UUID.test(id))) throw new Error("purgeParcels takes uuids");
  await call("purge_parcels", { p_parcel_ids: parcelIds });
}

// Removes a test organisation: its parcels as above, memberships, devices and
// rigs, media objects, the org row. Auth users stay (admin API).
export async function purgeOrg(orgId: string) {
  if (!UUID.test(orgId)) throw new Error("purgeOrg takes a uuid");
  await call("purge_org", { p_org_id: orgId });
}

// Removes the billing rows of test customers (applications, quotes, orders,
// payments, refunds, profiles, consents, pending sign-ups, audit rows). Run it
// before deleting the auth users: customer_user_id is on delete restrict.
export async function purgeBillingUsers(userIds: string[]) {
  if (!userIds.every((id) => UUID.test(id))) throw new Error("purgeBillingUsers takes uuids");
  await call("purge_billing_users", { p_user_ids: userIds });
}

// Clears the sign-up rate limit rows (hashed IPs and phones), so that the
// sign-up tests can run again within the hour.
export async function purgeSignupAttempts() {
  await call("purge_signup_attempts", {});
}

// Moves the pending sign-ups and auth accounts of these users back in time
// (e.g. past the 30-minute grace period of a stale sign-up).
export async function ageSignups(userIds: string[], minutes: number) {
  if (!userIds.every((id) => UUID.test(id))) throw new Error("ageSignups takes uuids");
  await call("age_signups", { p_user_ids: userIds, p_minutes: minutes });
}

// Makes a pending sign-up look written before tickets (ticket_hash null).
export async function legacySignup(userId: string) {
  if (!UUID.test(userId)) throw new Error("legacySignup takes a uuid");
  await call("legacy_signup", { p_user_id: userId });
}

// Moves an account's phone confirmation and code send times back (confirmed
// by an earlier code than the session's; Auth's code-a-minute limit passed).
export async function agePhoneConfirmation(userId: string, minutes: number) {
  if (!UUID.test(userId)) throw new Error("agePhoneConfirmation takes a uuid");
  await call("age_phone_confirmation", { p_user_id: userId, p_minutes: minutes });
}

// The review flag of a pending sign-up (customer_signup.review_reason), or null.
export async function signupReview(userId: string): Promise<string | null> {
  if (!UUID.test(userId)) throw new Error("signupReview takes a uuid");
  const { data, error } = await admin().rpc("signup_review", { p_user_id: userId });
  if (error) throw new Error(`testing.signup_review: ${error.message}`);
  return (data as string | null) ?? null;
}

// Registers a demo org with these parcels (in tour order) as loaded now
// (docs/demo-turu.md §5.1); by default enabled, which disables every other
// demo org. Returns the demo org that was enabled before, or null: tests
// register it again in afterAll with `registerDemoOrg(previous, null)`, which
// keeps its parcels and tour.
export async function registerDemoOrg(
  orgId: string,
  parcelIds: string[] | null,
  opts: { enabled?: boolean; tour?: Record<string, string> } = {},
): Promise<string | null> {
  if (![orgId, ...(parcelIds ?? [])].every((id) => UUID.test(id))) {
    throw new Error("registerDemoOrg takes uuids");
  }
  const { data, error } = await admin().rpc("register_demo_org", {
    p_org_id: orgId,
    p_parcel_ids: parcelIds,
    p_enabled: opts.enabled ?? true,
    p_tour: opts.tour ?? (parcelIds === null ? null : {}),
  });
  if (error) throw new Error(`testing.register_demo_org: ${error.message} (run \`pnpm db:reset\`)`);
  return (data as string | null) ?? null;
}

// Moves the demo sessions of these users back in time (created_at and
// expires_at), e.g. past their end.
export async function ageDemoSessions(userIds: string[], minutes: number) {
  if (!userIds.every((id) => UUID.test(id))) throw new Error("ageDemoSessions takes uuids");
  await call("age_demo_sessions", { p_user_ids: userIds, p_minutes: minutes });
}

// Uses up the image signing and PDF caps of these users' demo sessions.
export async function exhaustDemoCaps(userIds: string[]) {
  if (!userIds.every((id) => UUID.test(id))) throw new Error("exhaustDemoCaps takes uuids");
  await call("exhaust_demo_caps", { p_user_ids: userIds });
}

// Clears the demo start counters (rate limits), so that demo tests can run
// again within the hour.
export async function purgeDemoAttempts() {
  await call("purge_demo_attempts", {});
}

// Runs the 5-minute demo housekeeping job now.
export async function runDemoHousekeeping() {
  await call("run_demo_housekeeping", {});
}

// A pruning link to the parcel as back office would make it (IP22,
// supabase/testing/pruning.sql): returns the plain token.
export async function createPruningLinkAsOps(parcelId: string): Promise<string> {
  if (!UUID.test(parcelId)) throw new Error("createPruningLinkAsOps takes a uuid");
  const { data, error } = await admin().rpc("pruning_link_for", { p_parcel_id: parcelId });
  if (error) throw new Error(`testing.pruning_link_for: ${error.message} (run \`pnpm db:reset\`)`);
  return data as string;
}

// Gives a local user (by e-mail) a role in an org for a test, and takes it
// back (IP22, supabase/testing/pruning.sql). Both are idempotent.
export async function grantOrgRole(email: string, orgId: string, role: string) {
  if (!UUID.test(orgId)) throw new Error("grantOrgRole takes an org uuid");
  await call("grant_org_role", { p_email: email, p_org: orgId, p_role: role });
}

export async function revokeOrgRole(email: string, orgId: string, role: string) {
  if (!UUID.test(orgId)) throw new Error("revokeOrgRole takes an org uuid");
  await call("revoke_org_role", { p_email: email, p_org: orgId, p_role: role });
}

// Runs the daily garden removal housekeeping now (IP14,
// docs/bahce-yonetimi.md §5.3–§5.4): completes due removals, sends the access
// notice, ends access windows. Returns its counts ({scheduled, completed,
// blocked, cancelled, access_notices, access_revoked, access_resumed}).
export async function runGardenRemovalHousekeeping(): Promise<Record<string, number>> {
  const { data, error } = await admin().rpc("run_garden_removal_housekeeping", {});
  if (error) {
    throw new Error(
      `testing.run_garden_removal_housekeeping: ${error.message} (run \`pnpm db:reset\`)`,
    );
  }
  return data as Record<string, number>;
}

// Sets the service period of an order directly (YYYY-MM-DD, Istanbul days),
// e.g. to stand in the middle of a period or near its last add-on day.
export async function setOrderPeriod(orderId: string, start: string, end: string) {
  if (!UUID.test(orderId)) throw new Error("setOrderPeriod takes a uuid");
  if (![start, end].every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))) {
    throw new Error("setOrderPeriod takes YYYY-MM-DD days");
  }
  await call("set_order_period", { p_order_id: orderId, p_start: start, p_end: end });
}

// The columns of these public tables a role may select, per table.
export async function selectableColumns(
  role: string,
  tables: string[],
): Promise<Record<string, string[]>> {
  const { data, error } = await admin().rpc("selectable_columns", {
    p_role: role,
    p_tables: tables,
  });
  if (error)
    throw new Error(`testing.selectable_columns: ${error.message} (run \`pnpm db:reset\`)`);
  const columns: Record<string, string[]> = {};
  for (const row of (data ?? []) as { table_name: string; column_name: string }[]) {
    (columns[row.table_name] ??= []).push(row.column_name);
  }
  return columns;
}

// Removes the weather cells of a source with their daily rows and normals
// (İP19). The weather tables are global, so purgeOrg and purgeParcels never
// reach them; tests write synthetic data and remove it with this.
export async function purgeWeather(source = "synthetic") {
  await call("purge_weather", { p_source: source });
}

// Writes weather data the way the loader does: private.record_weather over
// psql (no API role may call it; docs/veri-modeli.md "Hava verisi (İP19)"),
// through `docker exec` on the local stack's database container. Returns the
// function's counts.
export function recordWeather(payload: unknown): Record<string, number> {
  const container = process.env.SUPABASE_DB_CONTAINER ?? "supabase_db_orchados";
  const json = JSON.stringify(payload);
  if (json.includes("$weather$")) throw new Error("recordWeather: payload holds the quote tag");
  const out = execFileSync(
    "docker",
    ["exec", "-i", container, "psql", "-U", "postgres", "-d", "postgres", "-X", "-q", "-At"],
    {
      input: `\\set ON_ERROR_STOP on\nselect private.record_weather($weather$${json}$weather$::jsonb);\n`,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  return JSON.parse(out.trim()) as Record<string, number>;
}

// Records terrain summaries the way the loader does: private.record_terrain
// over psql (docs/veri-modeli.md "Arazi katmanı (İP23)"). Returns {inserted, skipped}.
export function recordTerrain(payload: unknown): Record<string, number> {
  const container = process.env.SUPABASE_DB_CONTAINER ?? "supabase_db_orchados";
  const json = JSON.stringify(payload);
  if (json.includes("$ter$")) throw new Error("recordTerrain: payload holds the quote tag");
  const out = execFileSync(
    "docker",
    ["exec", "-i", container, "psql", "-U", "postgres", "-d", "postgres", "-X", "-q", "-At"],
    {
      input: `\\set ON_ERROR_STOP on\nselect private.record_terrain($ter$${json}$ter$::jsonb);\n`,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  return JSON.parse(out.trim()) as Record<string, number>;
}

// Writes flow fields the loader's way (private.record_terrain_flow over psql, İP23).
export function recordTerrainFlow(payload: unknown): Record<string, number> {
  const container = process.env.SUPABASE_DB_CONTAINER ?? "supabase_db_orchados";
  const json = JSON.stringify(payload);
  if (json.includes("$ter$")) throw new Error("recordTerrainFlow: payload holds the quote tag");
  const out = execFileSync(
    "docker",
    ["exec", "-i", container, "psql", "-U", "postgres", "-d", "postgres", "-X", "-q", "-At"],
    {
      input: `\\set ON_ERROR_STOP on\nselect private.record_terrain_flow($ter$${json}$ter$::jsonb);\n`,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  return JSON.parse(out.trim()) as Record<string, number>;
}

// Records a forecast fetch the way the weather-forecast Edge Function does
// (İP20, service role); tests write source "synthetic".
export async function recordForecast(payload: Record<string, unknown>) {
  const { error } = await admin()
    .schema("public" as Untyped)
    .rpc("record_weather_forecast", { p_payload: payload });
  if (error) throw new Error(`record_weather_forecast: ${error.message} (${error.details})`);
}

// Removes the forecast runs and fetch states of a source (global tables, like
// purgeWeather).
export async function purgeForecast(source = "synthetic") {
  await call("purge_forecast", { p_source: source });
}

// Writes hourly weather the loader's way: private.record_weather_hourly over
// psql (İP24, docs/veri-modeli.md "Saatlik hava (İP24)"). Returns its counts.
export function recordWeatherHourly(payload: unknown): Record<string, number> {
  const container = process.env.SUPABASE_DB_CONTAINER ?? "supabase_db_orchados";
  const json = JSON.stringify(payload);
  if (json.includes("$weather$"))
    throw new Error("recordWeatherHourly: payload holds the quote tag");
  const out = execFileSync(
    "docker",
    ["exec", "-i", container, "psql", "-U", "postgres", "-d", "postgres", "-X", "-q", "-At"],
    {
      input: `\\set ON_ERROR_STOP on\nselect private.record_weather_hourly($weather$${json}$weather$::jsonb);\n`,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  return JSON.parse(out.trim()) as Record<string, number>;
}

// Deletes the auth users whose e-mail matches (test accounts of a fixture).
export async function deleteUsers(match: (email: string) => boolean) {
  const auth = admin().auth.admin;
  for (let page = 1; ; page++) {
    const { data, error } = await auth.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    for (const user of data.users) {
      if (user.email && match(user.email)) {
        const { error: deleteError } = await auth.deleteUser(user.id);
        if (deleteError) throw deleteError;
      }
    }
    if (data.users.length < 1000) return;
  }
}

// Makes a legal text version current in the registry (T21); tests put the
// draft back with the same call.
export async function registerLegalText(kind: string, version: string, sha256: string) {
  await call("register_legal_text", { p_kind: kind, p_version: version, p_sha256: sha256 });
}

// Auth hardening: takes the self sign-up flag off an account or puts it back.
export async function setSelfSignup(userId: string, self: boolean) {
  if (!UUID.test(userId)) throw new Error("setSelfSignup takes a uuid");
  await call("set_self_signup", { p_user_id: userId, p_self: self });
}

// private.signup_housekeeping (the hourly pg_cron job), once.
export async function runSignupHousekeeping() {
  await call("run_signup_housekeeping", {});
}
