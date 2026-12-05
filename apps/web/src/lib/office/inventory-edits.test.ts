import { describe, expect, it } from "vitest";
import { t } from "@/lib/i18n";
import type { Client } from "@/lib/supabase/types";
import { deleteZone } from "./inventory-edits";

// A zone delete refused by the station network's zone guard
// (private.zone_transit_guard: node_in_use) reaches the office tool as its own
// error with a Turkish text, not a generic failure.

const PARCEL = "e9900000-0000-4000-8000-0000000000a1";
const ZONE = "e9900000-0000-4000-8000-0000000000b1";

function clientFailing(error: { message: string; code: string; details: string }): Client {
  const chain = {
    delete: () => chain,
    eq: () => chain,
    select: async () => ({ data: null, error }),
  };
  return { from: () => chain } as unknown as Client;
}

describe("deleteZone", () => {
  it("reports an entry point that ends network paths as node_in_use", async () => {
    const result = await deleteZone(
      clientFailing({ message: "node_in_use", code: "P0001", details: "zone" }),
      { parcelId: PARCEL, zoneId: ZONE },
    );
    expect(result).toEqual({ ok: false, error: "node_in_use", detail: "zone" });
    expect(t.inventory.errors.node_in_use).toContain("Yol ağı");
  });
});
