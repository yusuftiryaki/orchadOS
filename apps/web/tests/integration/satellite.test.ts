import { createClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import type { Database } from "@/lib/database.types";
import { loadWeedLayer, loadWeedSignals } from "@/lib/satellite/data";
import { resolveSupabaseEnv } from "../local-supabase";

// İP21 over PostgREST with the real grants: ops read the signals, owners do
// not, and a real parcel has no weed layer for anybody.

const PARCEL = "c0000000-0000-4000-8000-000000000001";
const env = resolveSupabaseEnv();

async function as(email: string) {
  const client = createClient<Database>(env.url, env.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await client.auth.signInWithPassword({ email, password: "orchados-dev" });
  if (error) throw error;
  return client;
}

describe("satellite weed signals", () => {
  let ops: Awaited<ReturnType<typeof as>>;
  let owner: Awaited<ReturnType<typeof as>>;
  beforeAll(async () => {
    [ops, owner] = await Promise.all([as("ops@example.com"), as("owner@example.com")]);
  });

  it("ops read their parcels' signals in the expected shape", async () => {
    const rows = await loadWeedSignals(ops);
    const seed = rows.find((r) => r.parcelId === PARCEL);
    expect(seed).toBeDefined();
    expect(seed!.signal).not.toBeNull();
  });

  it("owners read neither signals nor observations", async () => {
    await expect(loadWeedSignals(owner)).rejects.toMatchObject({ code: "42501" });
    const { data, error } = await owner.from("satellite_observation").select("id");
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  it("a real parcel has no weed layer", async () => {
    expect(await loadWeedLayer(owner, PARCEL)).toBeNull();
    expect(await loadWeedLayer(ops, PARCEL)).toBeNull();
  });
});
