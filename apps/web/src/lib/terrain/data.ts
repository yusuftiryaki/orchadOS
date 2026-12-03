import type { Client } from "@/lib/supabase/types";
import { type FlowField, parseFlowField } from "./flow";
import { opsTerrainSchema, ownerTerrainSchema, type OpsTerrain, type OwnerTerrain } from "./types";

// The owner's terrain line, null when the parcel has none (unreliable, too
// small, suspect canopy or inventory) and on any error or unexpected shape:
// it is an extra of the report, a failure hides the line, never the page.
export async function loadOwnerTerrain(
  supabase: Client,
  parcelId: string,
): Promise<OwnerTerrain | null> {
  try {
    const { data, error } = await supabase.rpc("parcel_terrain", { p_parcel_id: parcelId });
    if (error || data === null) return null;
    return ownerTerrainSchema.safeParse(data).data ?? null;
  } catch {
    return null;
  }
}

// The staff's summary: the newest row of the parcel's newest boundary
// (terrain-v1). Staff only (RLS); throws on a query error like the other ops
// loaders.
export async function loadOpsTerrain(
  supabase: Client,
  parcelId: string,
): Promise<OpsTerrain | null> {
  const { data: boundary, error: boundaryError } = await supabase
    .from("boundary")
    .select("id")
    .eq("parcel_id", parcelId)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (boundaryError) throw boundaryError;
  if (!boundary) return null;
  const { data, error } = await supabase
    .from("terrain_summary")
    .select("values, computed_at, method_version")
    .eq("parcel_id", parcelId)
    .eq("boundary_id", boundary.id)
    .eq("method_version", "terrain-v1")
    .order("computed_at", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return opsTerrainSchema.parse({
    values: data.values,
    computedAt: data.computed_at,
    methodVersion: data.method_version,
  });
}

// The staff row's canopy flag (values.canopy.data_suspect): the canopy may be
// mixed into the elevation, so Kot and Eğim inside the parcel are not reliable.
export function canopySuspect(terrain: OpsTerrain | null): boolean {
  const canopy = terrain?.values.canopy;
  return (
    typeof canopy === "object" &&
    canopy !== null &&
    (canopy as Record<string, unknown>).data_suspect === true
  );
}

// The parcel's terrain field (docs/arazi-katmani.md §9a): the descent's
// raindrops and the maps' Kot, Eğim and Su yolu layers. Null when the parcel
// has none and on any error or unexpected shape: an extra, a failure hides the
// drops and layers, never the page.
export async function loadFlowField(supabase: Client, parcelId: string): Promise<FlowField | null> {
  try {
    const { data, error } = await supabase.rpc("parcel_flow_field", { p_parcel_id: parcelId });
    return error ? null : parseFlowField(data);
  } catch {
    return null;
  }
}
