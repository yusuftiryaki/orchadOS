import type { LatLon } from "@/lib/office/local-frame";
import { isPolygon } from "@/lib/map/geo";
import { fetchAll, isUuid } from "@/lib/supabase/query";
import type { Client } from "@/lib/supabase/types";
import { OPEN_MISSION_STATUSES, type MissionCommand, type MissionStatus } from "./data";
import { chunkPoints, type TrackPoint } from "./fleet-paint";
import { siteRoute } from "./fleet-transit";
import { addDays, todayIn } from "@/lib/operations/visits";
import { parseRobotState, type CameraKind, type RobotState, type SnapshotReason } from "./protocol";

// Reads of the fleet map (/operasyon/filo, spec 2026-12-04-filo-haritasi-design.md
// §4) as the signed-in ops or field staff user: row level security decides
// which orgs (robot, robot_state, robot_mission, robot_mission_command,
// robot_track_chunk and station: the org's ops and field staff). No service
// role, no new table.

export interface FleetRobot {
  id: string;
  orgId: string;
  name: string;
  modelName: string;
  homeStationId: string | null;
  // The last state the server has and when it arrived (its clock).
  state: RobotState | null;
  seenAt: string | null;
}

export interface FleetMission {
  id: string;
  orgId: string;
  robotId: string;
  status: MissionStatus;
  // Null for a transit mission (station network): no parcel, no request.
  parcelId: string | null;
  serviceRequestId: string | null;
  // The site's area (outer ring) as the robot received it.
  area: LatLon[] | null;
  workWidthM: number | null;
  dispatchedAt: string;
  // Station network: service or transit; a transit order's route (from its
  // site) and the station it docks at (order.dock, "ST-…"), else null.
  kind: "service" | "transit";
  route: LatLon[] | null;
  dockStation: string | null;
}

export interface FleetCommand extends MissionCommand {
  missionId: string;
}

export interface FleetStation {
  id: string;
  // Optional for older callers (a reply from before the station panel).
  orgId?: string;
  name: string;
  lat: number;
  lon: number;
  chargeSlots: number;
  // Station network: a depot (charging, chemical storage, tank filling) or a
  // charge station; whether products are stored there.
  kind?: "depot" | "charge";
  chemicalStorage?: boolean;
}

// A planned stop at a station (station network plan_leg: charge, refill or
// the night) of yesterday or today that has not ended: the station panel's
// "today" list.
export interface FleetStationLeg {
  id: string;
  robotId: string;
  stationId: string;
  kind: "charge" | "refill" | "night";
  status: string;
  startAt: string;
  endAt: string;
}

export interface FleetParcel {
  id: string;
  // Outer ring of the newest boundary, [lon, lat].
  ring: [number, number][];
}

export interface FleetChunk {
  seq: number;
  points: TrackPoint[];
}

export interface FleetTrack {
  missionId: string;
  // The chunks read, by chunk_seq. The robot's outbox can deliver chunk N
  // after N+1: the caller keeps what it has (storedTrack) and asks again
  // from its contiguous high-water mark.
  chunks: FleetChunk[];
}

// What the caller already has of a mission's track: every chunk up to
// `after` (its contiguous high-water mark; -1 none) and these later ones.
export interface FleetSince {
  after: number;
  have: number[];
}

export interface FleetSnapshot {
  robots: FleetRobot[];
  missions: FleetMission[];
  commands: FleetCommand[];
  stations: FleetStation[];
  // Track chunks of the open missions the caller does not have (`since`).
  tracks: FleetTrack[];
  // The newest automatic photo of each alerting robot the caller named
  // (`alerts`); none for the others.
  autoSnapshots: FleetAutoSnapshot[];
  // Station network: approved paths (the map's network layer) and the
  // robots under an approved or walking relocation (a badge).
  network: FleetEdge[];
  relocations: FleetRelocation[];
  // Station network: the stops planned at stations that have not ended
  // (optional: a reply from before the station panel has none).
  stationLegs?: FleetStationLeg[];
  // When the server read it.
  readAt: string;
}

export interface FleetEdge {
  id: string;
  orgId: string;
  coords: LatLon[];
}

export interface FleetRelocation {
  robotId: string;
  status: "approved" | "in_progress";
  toStationId: string;
}

const STATION_LEG_KINDS = ["charge", "refill", "night"] as const;

// Recent commands (the panel, "command unreached"); a pending one is always
// kept. The self-pause rule needs only each mission's latest pause or resume,
// read apart whatever its age.
const COMMAND_LOOKBACK_MS = 15 * 60_000;

function areaOf(site: unknown): LatLon[] | null {
  const features = (site as { features?: unknown } | null)?.features;
  if (!Array.isArray(features)) return null;
  for (const f of features) {
    const g = (f as { geometry?: unknown; properties?: { kind?: unknown } } | null) ?? null;
    if (g?.properties?.kind !== "area" || !isPolygon(g.geometry)) continue;
    return g.geometry.coordinates[0]?.map(([lon, lat]) => ({ lat, lon })) ?? null;
  }
  return null;
}

function lineOf(value: unknown): LatLon[] | null {
  const g = value as { type?: unknown; coordinates?: unknown } | null;
  if (g?.type !== "LineString" || !Array.isArray(g.coordinates)) return null;
  const pts = (g.coordinates as unknown[]).flatMap((c) =>
    Array.isArray(c) && typeof c[0] === "number" && typeof c[1] === "number"
      ? [{ lat: c[1] as number, lon: c[0] as number }]
      : [],
  );
  return pts.length >= 2 ? pts : null;
}

function pointOf(value: unknown): LatLon | null {
  const p = value as { type?: unknown; coordinates?: unknown } | null;
  if (p?.type !== "Point" || !Array.isArray(p.coordinates)) return null;
  const [lon, lat] = p.coordinates as unknown[];
  return typeof lat === "number" && typeof lon === "number" ? { lat, lon } : null;
}

// An automatic photo (spec §5.6: the robot paused itself or hit an error):
// the attention list shows the newest of an alerting robot as a thumbnail.
export interface FleetAutoSnapshot {
  id: string;
  robotId: string;
  kind: CameraKind;
  reason: SnapshotReason;
  takenAt: string;
  // The server's clock: the window is judged by it (the robot's may be wrong).
  receivedAt: string;
  storagePath: string;
}

// An alert's photo: taken since the alert started, or within these last
// minutes (an onset first seen by this browser after a reload is late).
export const AUTO_SNAPSHOT_WINDOW_MS = 10 * 60_000;
// Alerting robots named in one read at most (the fleet's channel cap).
export const ALERTS_MAX = 100;

/** The earliest receipt that still counts for an alert that began at `since` (ms). */
export function autoSnapshotCutoff(since: number, now: number): number {
  return Math.min(since, now - AUTO_SNAPSHOT_WINDOW_MS);
}

// "robotId:sinceMs,…" from the browser: the robots in its attention list and
// when each one's alert began; anything malformed is left out.
export function parseAlerts(value: string | null): Map<string, number> {
  const out = new Map<string, number>();
  for (const part of (value ?? "").split(",")) {
    if (out.size >= ALERTS_MAX) break;
    const [id, at] = part.split(":");
    const n = Number(at);
    if (!isUuid(id) || !at || !Number.isSafeInteger(n) || n < 0) continue;
    out.set(id, n);
  }
  return out;
}

export function formatAlerts(alerts: ReadonlyMap<string, number>): string {
  return [...alerts]
    .slice(0, ALERTS_MAX)
    .map(([id, at]) => `${id}:${Math.floor(at)}`)
    .join(",");
}

// PostgREST filter of the alerting robots' photos inside their windows.
export function autoSnapshotFilter(alerts: ReadonlyMap<string, number>, now: number): string {
  return [...alerts]
    .filter(([id]) => isUuid(id))
    .map(
      ([id, since]) =>
        `and(robot_id.eq.${id},received_at.gte.${new Date(autoSnapshotCutoff(since, now)).toISOString()})`,
    )
    .join(",");
}

// Rows per read of the automatic photos.
export const AUTO_SNAPSHOT_PAGE = 500;

// The newest automatic photo per alerting robot (row level security: the
// org's ops and field staff; the image itself is signed in the browser).
// A read that comes back full may hold one busy robot's photos only: the
// robots it found are left out of the next read, until a read comes back
// short or every robot is found, so no robot loses its photo to another.
export async function loadAutoSnapshots(
  supabase: Client,
  alerts: ReadonlyMap<string, number>,
  now: Date = new Date(),
): Promise<FleetAutoSnapshot[]> {
  const out = new Map<string, FleetAutoSnapshot>();
  let left: ReadonlyMap<string, number> = alerts;
  for (;;) {
    const filter = autoSnapshotFilter(left, now.getTime());
    if (!filter) break;
    const { data, error } = await supabase
      .from("robot_snapshot")
      .select("id, robot_id, kind, reason, taken_at, received_at, storage_path")
      .in("reason", ["self_paused", "error"])
      .or(filter)
      .order("received_at", { ascending: false })
      .order("id")
      .limit(AUTO_SNAPSHOT_PAGE);
    if (error) throw error;
    for (const r of data) {
      if (out.has(r.robot_id)) continue;
      out.set(r.robot_id, {
        id: r.id,
        robotId: r.robot_id,
        kind: r.kind as CameraKind,
        reason: r.reason as SnapshotReason,
        takenAt: r.taken_at,
        receivedAt: r.received_at,
        storagePath: r.storage_path,
      });
    }
    // A short read held every photo left; a full one found at least one
    // more robot, so the loop ends.
    if (data.length < AUTO_SNAPSHOT_PAGE) break;
    left = new Map([...left].filter(([id]) => !out.has(id)));
  }
  return [...out.values()];
}

// `since`: mission id -> what the caller has of its track; the other
// missions' chunks are read from the start. `alerts`: robot id -> when its
// alert began (ms); their newest automatic photos are read too.
export async function loadFleet(
  supabase: Client,
  since: ReadonlyMap<string, FleetSince> = new Map(),
  now: Date = new Date(),
  alerts: ReadonlyMap<string, number> = new Map(),
): Promise<FleetSnapshot> {
  const autoSnapshots = loadAutoSnapshots(supabase, alerts, now);
  // Handled at once: an error is thrown below, after the other reads.
  autoSnapshots.catch(() => {});
  const today = todayIn(now);
  const [robots, states, models, missions, stations, edges, relocations, legs] = await Promise.all([
    supabase
      .from("robot")
      .select("id, org_id, name, robot_model_id, home_station_id")
      .eq("active", true)
      .order("name"),
    supabase.from("robot_state").select("robot_id, state, received_at"),
    supabase.from("robot_model").select("id, name"),
    supabase
      .from("robot_mission")
      .select(
        "id, org_id, robot_id, status, parcel_id, service_request_id, site, work_width_m, dispatched_at, kind, mission, dock",
      )
      .in("status", [...OPEN_MISSION_STATUSES])
      .order("dispatched_at"),
    supabase
      .from("station")
      .select("id, org_id, name, location, charge_slots, kind, chemical_storage")
      .eq("active", true)
      .order("name"),
    supabase.from("transit_edge").select("id, org_id, path").eq("status", "approved"),
    supabase
      .from("robot_relocation")
      .select("robot_id, status, to_station_id")
      .in("status", ["approved", "in_progress"]),
    // Yesterday's too: last night's stop runs into this morning.
    supabase
      .from("plan_leg")
      .select("id, robot_id, station_id, kind, status, start_at, end_at")
      .in("day", [addDays(today, -1), today])
      .in("kind", [...STATION_LEG_KINDS])
      .not("status", "in", "(failed,skipped)")
      .gt("end_at", now.toISOString())
      .order("start_at"),
  ]);
  for (const r of [robots, states, models, missions, stations, edges, relocations, legs])
    if (r.error) throw r.error;

  const stateOf = new Map(states.data!.map((s) => [s.robot_id, s]));
  const modelName = new Map(models.data!.map((m) => [m.id, m.name]));
  const open = missions.data!;
  const missionIds = open.map((m) => m.id);

  const [commands, pauses, chunks] = missionIds.length
    ? await Promise.all([
        supabase
          .from("robot_mission_command")
          .select("id, mission_id, action, status, requested_at, message")
          .in("mission_id", missionIds)
          .or(
            `status.eq.pending,requested_at.gte.${new Date(now.getTime() - COMMAND_LOOKBACK_MS).toISOString()}`,
          )
          .order("requested_at"),
        // Every pause and resume of the open missions, newest first: only
        // the newest per mission is kept (a mission has a handful).
        fetchAll((from, to) =>
          supabase
            .from("robot_mission_command")
            .select("id, mission_id, action, status, requested_at, message")
            .in("mission_id", missionIds)
            .in("action", ["pause", "resume"])
            .order("requested_at", { ascending: false })
            .order("id")
            .range(from, to),
        ),
        fetchAll((from, to) =>
          supabase
            .from("robot_track_chunk")
            .select("mission_id, chunk_seq, points")
            .or(chunkFilter(missionIds, since))
            .order("mission_id")
            .order("chunk_seq")
            .range(from, to),
        ),
      ])
    : [null, [], []];
  if (commands?.error) throw commands.error;
  const commandRows = mergeCommands(commands?.data ?? [], pauses);

  const tracks = new Map<string, FleetTrack>();
  for (const c of chunks) {
    const t = tracks.get(c.mission_id) ?? { missionId: c.mission_id, chunks: [] };
    t.chunks.push({ seq: c.chunk_seq, points: chunkPoints(c.points) });
    tracks.set(c.mission_id, t);
  }

  return {
    robots: robots.data!.map((r) => {
      const s = stateOf.get(r.id);
      return {
        id: r.id,
        orgId: r.org_id,
        name: r.name,
        modelName: modelName.get(r.robot_model_id) ?? "",
        homeStationId: r.home_station_id,
        state: s ? parseRobotState(s.state) : null,
        seenAt: s?.received_at ?? null,
      };
    }),
    missions: open.map((m) => ({
      id: m.id,
      orgId: m.org_id,
      robotId: m.robot_id,
      status: m.status,
      parcelId: m.parcel_id,
      serviceRequestId: m.service_request_id,
      area: areaOf(m.site),
      workWidthM: m.work_width_m,
      dispatchedAt: m.dispatched_at,
      kind: m.kind === "transit" ? "transit" : "service",
      route:
        m.kind === "transit"
          ? siteRoute(m.site, (m.mission as { route?: unknown } | null)?.route as string | null)
          : null,
      dockStation:
        typeof (m.dock as { station?: unknown } | null)?.station === "string"
          ? ((m.dock as { station: string }).station ?? null)
          : null,
    })),
    commands: commandRows.map((c) => ({
      id: c.id,
      missionId: c.mission_id,
      action: c.action,
      status: c.status as MissionCommand["status"],
      requestedAt: c.requested_at,
      message: c.message,
    })),
    stations: stations.data!.flatMap((s) => {
      const p = pointOf(s.location);
      return p
        ? [
            {
              id: s.id,
              orgId: s.org_id,
              name: s.name,
              lat: p.lat,
              lon: p.lon,
              chargeSlots: s.charge_slots,
              kind: s.kind === "depot" ? ("depot" as const) : ("charge" as const),
              chemicalStorage: s.chemical_storage,
            },
          ]
        : [];
    }),
    tracks: [...tracks.values()],
    network: edges.data!.flatMap((e) => {
      const coords = lineOf(e.path);
      return coords ? [{ id: e.id, orgId: e.org_id, coords }] : [];
    }),
    relocations: relocations.data!.map((r) => ({
      robotId: r.robot_id,
      status: r.status === "in_progress" ? "in_progress" : "approved",
      toStationId: r.to_station_id,
    })),
    stationLegs: legs.data!.flatMap((l) =>
      l.station_id && (STATION_LEG_KINDS as readonly string[]).includes(l.kind)
        ? [
            {
              id: l.id,
              robotId: l.robot_id,
              stationId: l.station_id,
              kind: l.kind as FleetStationLeg["kind"],
              status: l.status,
              startAt: l.start_at,
              endAt: l.end_at,
            },
          ]
        : [],
    ),
    autoSnapshots: await autoSnapshots,
    readAt: now.toISOString(),
  };
}

interface CommandRow {
  id: string;
  mission_id: string;
  requested_at: string;
}

// The recent commands with each mission's latest pause or resume (`pauses`,
// newest first) added when older, oldest first, each once.
export function mergeCommands<T extends CommandRow>(
  recent: readonly T[],
  pauses: readonly T[],
): T[] {
  const byId = new Map(recent.map((c) => [c.id, c]));
  const latest = new Set<string>();
  for (const c of pauses) {
    if (latest.has(c.mission_id)) continue;
    latest.add(c.mission_id);
    if (!byId.has(c.id)) byId.set(c.id, c);
  }
  return [...byId.values()].sort((a, b) => Date.parse(a.requested_at) - Date.parse(b.requested_at));
}

// PostgREST filter of the open missions' chunks the caller does not have.
export function chunkFilter(
  missionIds: readonly string[],
  since: ReadonlyMap<string, FleetSince>,
): string {
  return missionIds
    .filter(isUuid)
    .map((id) => {
      const s = since.get(id);
      if (!s || !Number.isInteger(s.after)) return `mission_id.eq.${id}`;
      const have = s.have.filter((n) => Number.isInteger(n) && n > s.after);
      return have.length
        ? `and(mission_id.eq.${id},chunk_seq.gt.${s.after},chunk_seq.not.in.(${have.join(",")}))`
        : `and(mission_id.eq.${id},chunk_seq.gt.${s.after})`;
    })
    .join(",");
}

// Later chunks named in `since` at most: the URL stays short; one not named
// is read again and dropped by the caller.
export const SINCE_MAX_HAVE = 50;

// "id:after[:seq.seq…],…" from the browser; anything malformed is left out.
export function parseSince(value: string | null): Map<string, FleetSince> {
  const out = new Map<string, FleetSince>();
  for (const part of (value ?? "").split(",")) {
    const [id, after, have = ""] = part.split(":");
    const n = Number(after);
    if (!isUuid(id) || after === undefined || after === "" || !Number.isInteger(n) || n < -1) {
      continue;
    }
    const later = have
      .split(".")
      .filter((x) => x !== "")
      .map(Number)
      .filter((x) => Number.isInteger(x) && x > n)
      .slice(0, SINCE_MAX_HAVE);
    out.set(id, { after: n, have: later });
  }
  return out;
}

export function formatSince(since: ReadonlyMap<string, FleetSince>): string {
  return [...since.entries()]
    .map(([id, s]) => {
      const have = s.have.slice(0, SINCE_MAX_HAVE);
      return have.length ? `${id}:${s.after}:${have.join(".")}` : `${id}:${s.after}`;
    })
    .join(",");
}

// The org's parcels with their newest boundary (faint on the map).
export async function loadFleetParcels(supabase: Client): Promise<FleetParcel[]> {
  const data = await fetchAll((from, to) =>
    supabase
      .from("boundary")
      .select("parcel_id, version, geom::json")
      .order("parcel_id")
      .order("version", { ascending: false })
      .range(from, to),
  );
  const seen = new Set<string>();
  const out: FleetParcel[] = [];
  for (const b of data) {
    if (seen.has(b.parcel_id)) continue;
    seen.add(b.parcel_id);
    const g: unknown = b.geom;
    if (isPolygon(g) && g.coordinates[0]) {
      out.push({ id: b.parcel_id, ring: g.coordinates[0].map(([x, y]) => [x, y]) });
    }
  }
  return out;
}
