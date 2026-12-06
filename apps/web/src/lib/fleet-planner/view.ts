import { formatNumber } from "@/lib/i18n";
import { fleetPlannerText } from "@/lib/i18n/messages/fleet-planner";
import { stationNetworkText } from "@/lib/i18n/messages/station-network";
import { opsRobotsText } from "@/lib/i18n/messages/ops-robots";
import { opsServicesText } from "@/lib/i18n/messages/ops-services";
import { parseIntInRange, parseIsoDate, type Reader } from "@/lib/back-office/validation";
import { addDays } from "@/lib/operations/visits";
import { shortDay } from "@/lib/workability/format";

// Pure helpers of the ops fleet plan screens (design §5.5): the robot × day
// grid, the "Neden?" reason and the warnings in Turkish, the days an
// assignment may move to, the station form and the RPC errors. No reads.

const T = fleetPlannerText;

// Plan horizon: today and the next 14 days (ops_move_plan_assignment's limit).
export const HORIZON_DAYS = 14;

export const OPEN_ASSIGNMENT_STATUSES = ["proposed", "committed", "dispatched"] as const;
export type OpenAssignmentStatus = (typeof OPEN_ASSIGNMENT_STATUSES)[number];

export interface PlanSlot {
  day: string;
  start: string;
  end: string;
}

export interface PlanAssignment {
  id: string;
  serviceRequestId: string;
  requestNumber: string;
  parcelId: string;
  parcelName: string;
  robotId: string | null;
  startDay: string;
  dayCount: number;
  slots: PlanSlot[] | null;
  seq: number | null;
  status: OpenAssignmentStatus;
  locked: boolean;
  reason: Record<string, unknown>;
  // Multi-service fleet: an hourly rental (hasat yardımcısı), a fixed booking.
  rental?: boolean;
}

export interface PlanRobot {
  id: string;
  name: string;
}

// One job in one cell: its slot that day (null: no hours yet) and which of
// its days this is.
export interface GridItem {
  assignment: PlanAssignment;
  slot: PlanSlot | null;
  dayIndex: number;
  dayTotal: number;
}

export interface GridRow {
  // Null: "Robot seçilmedi".
  robotId: string | null;
  name: string;
  cells: GridItem[][];
}

// today, today+1, …, today+HORIZON_DAYS.
export function planDays(today: string, horizon = HORIZON_DAYS): string[] {
  return Array.from({ length: horizon + 1 }, (_, i) => addDays(today, i));
}

// slots jsonb → slots; anything malformed is dropped (null when none is left).
export function parseSlots(value: unknown): PlanSlot[] | null {
  if (!Array.isArray(value)) return null;
  const out: PlanSlot[] = [];
  for (const s of value) {
    const o = s as Record<string, unknown> | null;
    if (
      o &&
      typeof o.day === "string" &&
      parseIsoDate(o.day) &&
      typeof o.start === "string" &&
      typeof o.end === "string" &&
      !Number.isNaN(Date.parse(o.start)) &&
      !Number.isNaN(Date.parse(o.end))
    ) {
      out.push({ day: o.day, start: o.start, end: o.end });
    }
  }
  return out.length > 0 ? out : null;
}

const TIME = new Intl.DateTimeFormat("tr-TR", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "Europe/Istanbul",
});

// An instant as HH:MM in Turkey.
export function localTime(iso: string): string {
  return TIME.format(new Date(iso));
}

// "08:00–11:30"; a slot that ends at local midnight (the end of working
// hours) ends at "24:00".
export function slotRange(slot: PlanSlot): string {
  const end = localTime(slot.end);
  const midnight = end === "00:00" && Date.parse(slot.end) > Date.parse(slot.start);
  return `${localTime(slot.start)}–${midnight ? "24:00" : end}`;
}

// The days of an assignment with their slot: its slots, or without slots
// day_count days from start_day.
export function assignmentDays(a: PlanAssignment): { day: string; slot: PlanSlot | null }[] {
  if (a.slots) return a.slots.map((slot) => ({ day: slot.day, slot }));
  return Array.from({ length: Math.max(a.dayCount, 1) }, (_, i) => ({
    day: addDays(a.startDay, i),
    slot: null,
  }));
}

// Rows = the robots in the given order, plus "Robot seçilmedi" when an
// assignment has no robot; an assignment whose robot is not in the list (a
// passive robot) gets its own row named after it. Columns = days; a cell's
// jobs are ordered by start time, then seq.
export function buildGrid(
  assignments: PlanAssignment[],
  robots: PlanRobot[],
  days: string[],
  robotNames: Map<string, string> = new Map(),
): GridRow[] {
  const column = new Map(days.map((d, i) => [d, i]));
  const rows: GridRow[] = robots.map((r) => ({
    robotId: r.id,
    name: r.name,
    cells: days.map(() => []),
  }));
  const rowOf = new Map<string | null, GridRow>(rows.map((r) => [r.robotId, r]));
  const rowFor = (robotId: string | null): GridRow => {
    let row = rowOf.get(robotId);
    if (!row) {
      row = {
        robotId,
        name: robotId ? (robotNames.get(robotId) ?? T.reason.unknownRobot) : T.grid.noRobot,
        cells: days.map(() => []),
      };
      rowOf.set(robotId, row);
      rows.push(row);
    }
    return row;
  };
  for (const a of assignments) {
    const list = assignmentDays(a);
    list.forEach(({ day, slot }, i) => {
      const c = column.get(day);
      if (c === undefined) return;
      rowFor(a.robotId).cells[c].push({
        assignment: a,
        slot,
        dayIndex: i + 1,
        dayTotal: list.length,
      });
    });
  }
  for (const row of rows)
    for (const cell of row.cells)
      cell.sort(
        (x, y) =>
          (x.slot?.start ?? "").localeCompare(y.slot?.start ?? "") ||
          (x.assignment.seq ?? 0) - (y.assignment.seq ?? 0) ||
          x.assignment.requestNumber.localeCompare(y.assignment.requestNumber),
      );
  // "Robot seçilmedi" last.
  return [...rows.filter((r) => r.robotId !== null), ...rows.filter((r) => r.robotId === null)];
}

// The days an assignment may move to (ops_move_plan_assignment): tomorrow to
// today+14, and today only for today's job (a robot change).
export function moveDays(today: string, startDay: string, horizon = HORIZON_DAYS): string[] {
  const days = planDays(today, horizon).slice(1);
  return startDay === today ? [today, ...days] : days;
}

// ---------------------------------------------------------------------------
// "Neden?"
// ---------------------------------------------------------------------------

const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const dayText = (v: unknown): string | null => {
  const s = str(v);
  return s && parseIsoDate(s) ? shortDay(s) : s;
};
const lookup = (texts: Record<string, string>, key: string) =>
  Object.hasOwn(texts, key) ? texts[key] : key;

export interface ReasonLine {
  label: string | null;
  text: string;
}

// The reason jsonb (planner-v1, ops_moved) as label → text lines; robots by
// name. Unknown keys are left out; unknown codes are shown as they are.
export function reasonLines(
  reason: Record<string, unknown>,
  robotNames: Map<string, string>,
): ReasonLine[] {
  const R = T.reason;
  const robotName = (id: unknown) =>
    typeof id === "string" ? (robotNames.get(id) ?? R.unknownRobot) : T.grid.noRobot;
  const lines: ReasonLine[] = [];
  const rule = str(reason.rule);
  if (!rule) return [{ label: null, text: R.none }];
  lines.push({ label: null, text: lookup(R.rule, rule) });
  if (rule === "kept") {
    const why = str(reason.why);
    if (why) lines.push({ label: null, text: lookup(R.kept, why) });
    return lines;
  }
  if (rule === "ops_moved") {
    const from = dayText(reason.from_day);
    if (from)
      lines.push({ label: R.from, text: R.fromValue(from, robotName(reason.from_robot_id)) });
    return lines;
  }
  const pass = str(reason.pass);
  if (pass) lines.push({ label: R.passLabel, text: lookup(R.pass, pass) });
  if ("robot_id" in reason) lines.push({ label: R.robot, text: robotName(reason.robot_id) });
  const day = dayText(reason.day);
  const days = num(reason.days);
  if (day)
    lines.push({
      label: R.day,
      text: days && days > 1 ? `${day} (${R.days(formatNumber(days))})` : day,
    });
  const earliest = dayText(reason.earliest);
  const deadline = dayText(reason.deadline);
  if (earliest && deadline)
    lines.push({ label: R.window, text: R.windowValue(earliest, deadline) });
  const work = num(reason.work_min);
  const travel = num(reason.travel_min);
  if (work !== null && travel !== null)
    lines.push({
      label: R.work,
      text: R.workValue(formatNumber(work), formatNumber(travel)),
    });
  const km = num(reason.distance_km);
  if (km !== null) lines.push({ label: R.distance, text: R.distanceValue(formatNumber(km, 2)) });
  if (Array.isArray(reason.verdicts) && reason.verdicts.length > 0)
    lines.push({
      label: R.verdicts,
      text: reason.verdicts
        .map((v) => (typeof v === "string" ? lookup(R.verdict, v) : R.verdict.unknown))
        .join(", "),
    });
  for (const item of rejectedOf(reason.rejected))
    lines.push({
      label: R.rejected,
      text: R.rejectedItem(
        robotName(item.robot_id),
        dayText(item.day) ?? "—",
        lookup(R.why, item.why),
        lookup(R.pass, item.pass),
      ),
    });
  return lines;
}

interface Rejected {
  robot_id: string | null;
  day: string | null;
  why: string;
  pass: string;
}

function rejectedOf(value: unknown): Rejected[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((x) => {
    const o = x as Record<string, unknown> | null;
    if (!o || typeof o.why !== "string") return [];
    return [
      {
        robot_id: str(o.robot_id),
        day: str(o.day),
        why: o.why,
        pass: str(o.pass) ?? "",
      },
    ];
  });
}

// ---------------------------------------------------------------------------
// Warnings
// ---------------------------------------------------------------------------

// no_prescription with detail.expired: the approved prescription ran out.
const expired = (code: string, detail: Record<string, unknown>) =>
  code === "no_prescription" && str(detail.expired) !== null;

export function warningLabel(code: string, detail: Record<string, unknown> = {}): string {
  if (expired(code, detail)) return T.warnings.expiredLabel;
  return lookup(T.warnings.code, code);
}

export function warningExplanation(
  code: string,
  detail: Record<string, unknown> = {},
): string | null {
  if (expired(code, detail)) return T.warnings.expiredExplain;
  return Object.hasOwn(T.warnings.explain, code) ? T.warnings.explain[code] : null;
}

// A warning's detail jsonb as one short line ("" when nothing to add).
export function warningDetail(detail: Record<string, unknown>): string {
  const D = T.warnings.detail;
  const parts: string[] = [];
  if (detail.locked === true) parts.push(D.locked);
  const day = dayText(detail.day);
  if (day) parts.push(D.day(day));
  const deadline = dayText(detail.deadline);
  if (deadline) parts.push(D.deadline(deadline));
  const why = str(detail.why);
  if (why) parts.push(D.why(lookup(T.reason.why, why)));
  const readyAt = str(detail.ready_at);
  if (readyAt && Number.isFinite(Date.parse(readyAt))) parts.push(D.readyAt(localTime(readyAt)));
  if (detail.station === false) parts.push(D.noStation);
  if (detail.model_figures === false) parts.push(D.noFigures);
  // Multi-service fleet (planner-v2).
  const state = str(detail.state);
  if (state && Object.hasOwn(D.prescription, state)) parts.push(D.prescription[state]);
  const until = dayText(detail.expired);
  if (until) parts.push(D.expired(until));
  const needed = num(detail.needed);
  if (needed !== null) {
    if ("station_id" in detail && detail.station_id === null) parts.push(D.noStationProduct);
    parts.push(D.product(formatNumber(needed, 2), formatNumber(num(detail.in_stock) ?? 0, 2)));
  }
  const tanks = num(detail.tanks);
  if (tanks !== null)
    parts.push(D.tanks(formatNumber(num(detail.prepared) ?? 0), formatNumber(tanks)));
  if (detail.rental === true) parts.push(D.rental);
  if (Array.isArray(detail.dispatch_hold) && detail.dispatch_hold.length > 0)
    parts.push(
      D.dispatchHold(
        detail.dispatch_hold
          .map((h) => (typeof h === "string" ? lookup(D.hold, h) : "?"))
          .join(", "),
      ),
    );
  if (Array.isArray(detail.resume_hold) && detail.resume_hold.length > 0)
    parts.push(
      D.resumeHold(
        detail.resume_hold.map((h) => (typeof h === "string" ? lookup(D.hold, h) : "?")).join(", "),
      ),
    );
  const rejected = rejectedOf(detail.rejected).length;
  if (rejected > 0) parts.push(D.rejected(formatNumber(rejected)));
  const error = str(detail.detail) ?? str(detail.error);
  if (error) parts.push(D.error(error.slice(0, 120)));
  return parts.join(" · ");
}

// Open mowing requests that have neither an open assignment nor a warning:
// new requests that wait for the nightly plan.
export function waitingRequests<T extends { id: string }>(
  requests: T[],
  assigned: Set<string>,
  warned: Set<string>,
): T[] {
  return requests.filter((r) => !assigned.has(r.id) && !warned.has(r.id));
}

// ---------------------------------------------------------------------------
// Last run
// ---------------------------------------------------------------------------

export interface RunCounts {
  changed: number;
  inserted: number;
  committed: number;
  dispatched: number;
  warnings: number;
}

export function runCounts(summary: unknown): RunCounts {
  const s = (summary ?? {}) as Record<string, unknown>;
  const n = (k: string) => num(s[k]) ?? 0;
  return {
    changed: n("changed"),
    inserted: n("inserted"),
    committed: n("committed"),
    dispatched: n("dispatched"),
    warnings: n("warnings"),
  };
}

// What woke a run, in Turkish (null: nothing to add); an unknown code as it is.
export function runReasonText(reason: string | null): string | null {
  if (!reason || reason === "manual") return null;
  const R = T.run;
  if (Object.hasOwn(R.reason, reason)) return R.reason[reason];
  if (reason.startsWith("mission_")) {
    const status = reason.slice("mission_".length);
    return R.missionReason(lookup(opsRobotsText.missionStatus, status).toLocaleLowerCase("tr-TR"));
  }
  if (reason.startsWith("request_")) {
    const status = reason.slice("request_".length);
    return R.requestReason(lookup(opsServicesText.status, status).toLocaleLowerCase("tr-TR"));
  }
  return reason;
}

// ---------------------------------------------------------------------------
// Forms and errors
// ---------------------------------------------------------------------------

// A decimal degree: comma or dot, optional sign.
export function parseDegree(input: string): number | null {
  const text = input.replace(/\s+/g, "").replace(",", ".");
  if (!/^[-−]?\d{1,3}(\.\d{1,9})?$/.test(text)) return null;
  return Number(text.replace("−", "-"));
}

export type StationKind = "depot" | "charge";

export interface StationInput {
  kind: StationKind;
  name: string;
  lat: number;
  lon: number;
  chargeSlots: number;
  active: boolean;
  // Multi-service fleet: the station keeps plant protection products.
  chemicalStorage: boolean;
  // Where tanks are filled; both or none (null: keep the stored one unless
  // clearFill).
  fill: { lat: number; lon: number } | null;
  clearFill: boolean;
  // Compass heading of a docked robot; null clears it.
  dockHeading: number | null;
}

// A heading in degrees, 0 ≤ x < 360, comma or dot ("" → null; malformed →
// undefined).
export function parseHeading(input: string): number | null | undefined {
  const text = input.replace(/\s+/g, "").replace(",", ".");
  if (text === "") return null;
  if (!/^\d{1,3}(\.\d+)?$/.test(text)) return undefined;
  const v = Number(text);
  return v >= 0 && v < 360 ? v : undefined;
}

export type StationParsed = { ok: true; value: StationInput } | { ok: false; field: string };

export function parseStationForm(read: Reader): StationParsed {
  const kindText = read("kind") || "charge";
  if (kindText !== "depot" && kindText !== "charge") return { ok: false, field: "kind" };
  const kind: StationKind = kindText;
  const name = read("name");
  if (name.length < 1 || name.length > 80) return { ok: false, field: "name" };
  const lat = parseDegree(read("lat"));
  const lon = parseDegree(read("lon"));
  if (lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180)
    return { ok: false, field: "position" };
  const chargeSlots = parseIntInRange(read("charge_slots"), 1, 50);
  if (chargeSlots === null) return { ok: false, field: "charge_slots" };
  const fillLatText = read("fill_lat");
  const fillLonText = read("fill_lon");
  const dockHeading = parseHeading(read("dock_heading"));
  if (dockHeading === undefined) return { ok: false, field: "dock_heading" };
  let fill: StationInput["fill"] = null;
  const clearFill = kind === "charge" || read("fill_clear") === "on";
  if (kind === "depot" && !clearFill && (fillLatText || fillLonText)) {
    const fillLat = parseDegree(fillLatText);
    const fillLon = parseDegree(fillLonText);
    if (fillLat === null || fillLon === null || Math.abs(fillLat) > 90 || Math.abs(fillLon) > 180)
      return { ok: false, field: "fill_point" };
    fill = { lat: fillLat, lon: fillLon };
  }
  return {
    ok: true,
    value: {
      kind,
      name,
      lat,
      lon,
      chargeSlots,
      active: read("active") === "on",
      // Storage only at a depot.
      chemicalStorage: kind === "depot" && read("chemical_storage") === "on",
      fill,
      clearFill,
      dockHeading,
    },
  };
}

// A fleet RPC's error in Turkish: the code is the message, the field or the
// sub-reason the detail (withdrawal_period: the earliest day).
export function fleetErrorText(
  error: { code?: string; message?: string; details?: string | null } | null,
): string {
  const E = T.errors;
  const message = error?.message ?? "";
  const detail = error?.details ?? "";
  switch (message) {
    case "invalid_input":
      return Object.hasOwn(E.field, detail) ? E.field[detail] : E.generic;
    case "invalid_status":
      if (detail === "no_robot") return E.no_robot;
      if (detail === "expired") return E.relocation_expired;
      if (detail === "open_relocation") return E.open_relocation;
      if (detail === "priced") return E.priced;
      if (detail === "planner_disabled") return E.planner_disabled;
      return E.invalid_status;
    case "node_in_use":
      return E.node_in_use;
    case "withdrawal_period": {
      const day = parseIsoDate(detail);
      return day ? E.withdrawalUntil(shortDay(day)) : E.withdrawal_period;
    }
    case "forbidden":
    case "not_found":
    case "demo_read_only":
      return E[message];
  }
  if (error?.code === "42501") return E.forbidden;
  if (error?.code === "P0002") return E.not_found;
  return E.generic;
}

// ---------------------------------------------------------------------------
// Addresses and notices (?org=, ?bilgi=; only known notices are read back)
// ---------------------------------------------------------------------------

export const PLAN_NOTICES = [
  "locked",
  "unlocked",
  "moved",
  "run_sent",
  "run_unavailable",
  "station_saved",
  "relocation_approved",
  "relocation_rejected",
  "relocation_moved",
] as const;
export type PlanNotice = (typeof PLAN_NOTICES)[number];

function withQuery(path: string, query: Record<string, string | null | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}

export const NETWORK_NOTICES = [
  "node_saved",
  "edge_saved",
  "edge_approved",
  "edge_retired",
  "route_imported",
] as const;
export type NetworkNotice = (typeof NETWORK_NOTICES)[number];

export const planHref = {
  plan: (org?: string | null, notice?: PlanNotice) =>
    withQuery("/operasyon/plan", { org, bilgi: notice }),
  stations: (org?: string | null, notice?: PlanNotice, edit?: string | null) =>
    withQuery("/operasyon/plan/istasyonlar", { org, duzenle: edit, bilgi: notice }),
  network: (org?: string | null, notice?: NetworkNotice) =>
    withQuery("/operasyon/plan/ag", { org, bilgi: notice }),
};

export function readNetworkNotice(
  params: Record<string, string | string[] | undefined>,
): string | null {
  const v = params.bilgi;
  const notice = Array.isArray(v) ? v[0] : v;
  return notice && (NETWORK_NOTICES as readonly string[]).includes(notice)
    ? stationNetworkText.notices[notice]
    : null;
}

// A network RPC's error in Turkish (ops_save_transit_edge and friends):
// edge_endpoint_far (detail from | to), edge_too_long (detail: metres),
// node_in_use, invalid_input (detail: field), else as fleetErrorText.
// `importing`: an end without a node is said as such.
export function networkErrorText(
  error: { code?: string; message?: string; details?: string | null } | null,
  importing = false,
): string {
  const N = stationNetworkText.errors;
  const message = error?.message ?? "";
  const detail = error?.details ?? "";
  switch (message) {
    case "edge_endpoint_far":
      if (detail === "to")
        return importing ? N.edge_endpoint_far.import_to : N.edge_endpoint_far.to;
      return importing ? N.edge_endpoint_far.import_from : N.edge_endpoint_far.from;
    case "edge_too_long": {
      const m = Number(detail);
      return N.edgeTooLong(Number.isFinite(m) ? formatNumber(m) : detail);
    }
    case "node_in_use":
      return N.node_in_use;
    case "invalid_input":
      return Object.hasOwn(N.field, detail) ? N.field[detail] : N.generic;
    case "invalid_status":
      return N.invalid_status;
    case "forbidden":
    case "not_found":
    case "demo_read_only":
      return N[message];
  }
  if (error?.code === "42501") return N.forbidden;
  if (error?.code === "P0002") return N.not_found;
  return N.generic;
}

export function readPlanNotice(
  params: Record<string, string | string[] | undefined>,
): string | null {
  const v = params.bilgi;
  const notice = Array.isArray(v) ? v[0] : v;
  return notice && (PLAN_NOTICES as readonly string[]).includes(notice) ? T.notices[notice] : null;
}
