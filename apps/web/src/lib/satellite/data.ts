import type { Client } from "@/lib/supabase/types";
import { weedSignalSchema, type WeedLayer, type WeedSignal } from "./types";
import { parseWeedLayer } from "./weed";

export interface ParcelSignal {
  parcelId: string;
  parcelName: string;
  signal: WeedSignal | null;
  // The latest published field answer (short, medium, tall).
  weedHeight: string | null;
  weedHeightAt: string | null;
}

// Weed signals of the ops parcels (ops_weed_signals refuses everyone else).
export async function loadWeedSignals(supabase: Client): Promise<ParcelSignal[]> {
  const { data, error } = await supabase.rpc("ops_weed_signals");
  if (error) throw error;
  return data.map((row) => ({
    parcelId: row.parcel_id,
    parcelName: row.parcel_name,
    signal: weedSignalSchema.safeParse(row.signal).data ?? null,
    weedHeight: row.weed_height,
    weedHeightAt: row.weed_height_at,
  }));
}

// The weed layer of a parcel, null when it has none (every real parcel). It is
// an extra of the tour: a failure hides the layer, never the tour.
export async function loadWeedLayer(supabase: Client, parcelId: string): Promise<WeedLayer | null> {
  const { data, error } = await supabase.rpc("parcel_weed_layer", { p_parcel_id: parcelId });
  return error ? null : parseWeedLayer(data);
}
