"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireSection } from "@/lib/auth/session";
import type { BoFormState } from "@/lib/back-office/form-state";
import { formReader } from "@/lib/back-office/validation";
import { lineString, parsePathInput, parseRouteImport } from "@/lib/fleet-planner/network";
import {
  networkErrorText,
  parseDegree,
  planHref,
  type NetworkNotice,
} from "@/lib/fleet-planner/view";
import { stationNetworkText } from "@/lib/i18n/messages/station-network";
import type { Json } from "@/lib/database.types";
import { isUuid } from "@/lib/supabase/query";
import { createClient } from "@/lib/supabase/server";

// Server actions of the station network editor (spec
// 2026-12-05-istasyon-agi-design.md §5.3, §9). They run as the signed-in ops
// user; the ops_* network functions check the org, the path rules and write
// the audit log. Field staff never reach these (requireSection), and the
// functions refuse them anyway.

const E = stationNetworkText.errors;
const notFound: BoFormState = { error: E.not_found };

type RpcError = { code?: string; message?: string; details?: string | null } | null;

async function context() {
  await requireSection("operasyon");
  return createClient();
}

function orgOf(form: FormData): string | null {
  const org = formReader(form)("org_id");
  return isUuid(org) ? org : null;
}

function settle(
  error: RpcError,
  orgId: string,
  notice: NetworkNotice,
  importing = false,
): BoFormState {
  if (error) return { error: networkErrorText(error, importing) };
  revalidatePath("/operasyon", "layout");
  redirect(planHref.network(orgId, notice));
}

const name = (v: string) => v.trim() || null;

// A junction (new or edited) or a parcel's entry node.
export async function saveTransitNodeAction(
  _prev: BoFormState,
  form: FormData,
): Promise<BoFormState> {
  const supabase = await context();
  const orgId = orgOf(form);
  if (!orgId) return notFound;
  const read = formReader(form);
  const nodeId = read("node_id");
  if (nodeId && !isUuid(nodeId)) return notFound;
  const kind = read("kind");
  const active = read("active") !== "off";
  if (kind === "parcel_entry") {
    const zone = read("zone_id");
    if (!nodeId && !isUuid(zone)) return { error: E.field.zone };
    const { error } = await supabase.rpc("ops_save_transit_node", {
      // Null: a new node (the generated type has no null for it).
      p_node_id: (nodeId || null) as string,
      p_org_id: orgId,
      p_kind: kind,
      p_active: active,
      ...(isUuid(zone) ? { p_zone_id: zone } : {}),
    });
    return settle(error, orgId, "node_saved");
  }
  if (kind !== "junction") return { error: E.field.kind };
  const label = name(read("name"));
  if (!label || label.length > 80) return { error: E.field.name };
  const lat = parseDegree(read("lat"));
  const lon = parseDegree(read("lon"));
  if (lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180)
    return { error: E.field.position };
  const { error } = await supabase.rpc("ops_save_transit_node", {
    p_node_id: (nodeId || null) as string,
    p_org_id: orgId,
    p_kind: "junction",
    p_name: label,
    p_lat: lat,
    p_lon: lon,
    p_active: active,
  });
  return settle(error, orgId, "node_saved");
}

// A drawn path as a draft (new, a draft edited, or an approved path edited).
export async function saveTransitEdgeAction(
  _prev: BoFormState,
  form: FormData,
): Promise<BoFormState> {
  const supabase = await context();
  const orgId = orgOf(form);
  if (!orgId) return notFound;
  const read = formReader(form);
  const edgeId = read("edge_id");
  if (edgeId && !isUuid(edgeId)) return notFound;
  const from = read("from_node");
  const to = read("to_node");
  if (!isUuid(from)) return { error: E.field.from_node };
  if (!isUuid(to)) return { error: E.field.to_node };
  const coords = parsePathInput(read("path"));
  if (!coords) return { error: E.field.path };
  const label = name(read("name"));
  if (label && label.length > 80) return { error: E.field.name };
  const note = name(read("note"));
  if (note && note.length > 500) return { error: E.field.note };
  const source = read("source") === "taught" ? "taught" : "drawn";
  const { error } = await supabase.rpc("ops_save_transit_edge", {
    p_edge_id: (edgeId || null) as string,
    p_org_id: orgId,
    p_from_node: from,
    p_to_node: to,
    p_path: lineString(coords) as unknown as Json,
    p_bidirectional: read("bidirectional") === "on",
    p_source: source,
    ...(label ? { p_name: label } : {}),
    ...(note ? { p_note: note } : {}),
  });
  return settle(error, orgId, "edge_saved");
}

export async function approveTransitEdgeAction(
  _prev: BoFormState,
  form: FormData,
): Promise<BoFormState> {
  const supabase = await context();
  const orgId = orgOf(form);
  const id = formReader(form)("edge_id");
  if (!orgId || !isUuid(id)) return notFound;
  const { error } = await supabase.rpc("ops_approve_transit_edge", { p_edge_id: id });
  return settle(error, orgId, "edge_approved");
}

export async function retireTransitEdgeAction(
  _prev: BoFormState,
  form: FormData,
): Promise<BoFormState> {
  const supabase = await context();
  const orgId = orgOf(form);
  const id = formReader(form)("edge_id");
  if (!orgId || !isUuid(id)) return notFound;
  const { error } = await supabase.rpc("ops_retire_transit_edge", { p_edge_id: id });
  return settle(error, orgId, "edge_retired");
}

// A taught route (öğret-kaydet): maraba's site file, a Feature or a LineString.
export async function importTransitRouteAction(
  _prev: BoFormState,
  form: FormData,
): Promise<BoFormState> {
  const supabase = await context();
  const orgId = orgOf(form);
  if (!orgId) return notFound;
  const read = formReader(form);
  const parsed = parseRouteImport(read("geojson"), read("route_name"));
  if (!parsed.ok) {
    const names = (parsed.names ?? []).join(", ") || "—";
    if (parsed.error === "pick_route") return { error: E.import.pick_route(names) };
    if (parsed.error === "route_not_found") return { error: E.import.route_not_found(names) };
    return { error: E.import[parsed.error] };
  }
  const { error } = await supabase.rpc("ops_import_transit_route", {
    p_org_id: orgId,
    p_route: lineString(parsed.coords) as unknown as Json,
    p_bidirectional: read("bidirectional") === "on",
    ...(parsed.name ? { p_name: parsed.name.slice(0, 80) } : {}),
  });
  return settle(error, orgId, "route_imported", true);
}
