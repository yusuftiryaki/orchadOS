// The fleet sim's pure parts (docs/superpowers/specs/2026-12-03-robot-aksam-
// donus-design.md §3): the target guard, the command line and the report
// text. The CLI (scripts/fleet-sim/cli.ts) does the I/O.

/** The synthetic "Filo sim" org (scripts/fleet-sim/load.sql). */
export const SIM_ORG_ID = "f5000000-0000-4000-8000-000000000001";

/**
 * The synthetic station network org "Filo sim ağ" (scripts/fleet-sim/
 * network.sql; spec 2026-12-05-istasyon-agi-design.md §10), apart from
 * "Filo sim": `--network` targets it.
 */
export const NET_ORG_ID = "f6000000-0000-4000-8000-000000000001";

/** Its sim ops identity (network.sql): approves relocations in `run --approve-relocations`. */
export const NET_OPS_ID = "f6000000-0000-4000-8000-000000000502";

export const MAX_HOURS = 5.5;
export const DEFAULT_HOURS = 4;

export type Command = "load" | "refresh" | "commit-today" | "run" | "status";

export type PrepTanks = "auto" | "off";

export interface Args {
  command: Command;
  hours: number;
  /** No real-time pace: the robots drive at once (local tests). */
  fast: boolean;
  /**
   * run: today's spraying tanks. auto: missing ones are recorded at the start
   * through the ops screen's RPC as the sim's station identity; off: left to
   * a person on /operasyon/istasyon.
   */
  prepTanks: PrepTanks;
  /**
   * run: the robots report a front camera (state.camera), answer photo
   * requests with a synthetic JPEG and pause themselves once per order (an
   * obstacle) with an automatic photo. Off by default.
   */
  camera: boolean;
  parcels: number;
  robots: number;
  /** load, run and status target the station network org "Filo sim ağ". */
  network: boolean;
  /** run --network: approve the planner's relocation proposals as the sim's ops identity. */
  approveRelocations: boolean;
}

export type Target = { kind: "local" } | { kind: "hosted"; ref: string };

export class UsageError extends Error {}

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
const REF_URL = /^https:\/\/([a-z0-9]+)\.supabase\.co\/?$/;

function refOf(url: string | undefined): string | null {
  return url ? (REF_URL.exec(url.trim())?.[1] ?? null) : null;
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

/**
 * Where the sim may write: the local stack, or a hosted project that is not
 * the pilot. SUPABASE_URL names the project; the database URL must be the same
 * project's (session pooler user postgres.<ref>, or host db.<ref>.supabase.co);
 * PILOT_SUPABASE_URL is required for a hosted project and its ref is refused.
 */
export function resolveTarget(env: Record<string, string | undefined>): Target {
  const api = env.SUPABASE_URL?.trim() ?? "";
  const db = env.FLEET_SIM_DB_URL?.trim() ?? "";
  if (!api || !db) throw new UsageError("SUPABASE_URL and FLEET_SIM_DB_URL are required");
  const apiHost = hostOf(api);
  const dbHost = hostOf(db);
  if (!apiHost || !dbHost) throw new UsageError("SUPABASE_URL or FLEET_SIM_DB_URL is not a URL");
  const apiLocal = LOCAL_HOSTS.has(apiHost);
  const dbLocal = LOCAL_HOSTS.has(dbHost);
  if (apiLocal && dbLocal) return { kind: "local" };
  if (apiLocal !== dbLocal)
    throw new UsageError("SUPABASE_URL and the database are not the same stack");

  const ref = refOf(api);
  if (!ref) throw new UsageError("SUPABASE_URL is not https://<ref>.supabase.co");
  const pilot = refOf(env.PILOT_SUPABASE_URL);
  if (!pilot) {
    throw new UsageError(
      "PILOT_SUPABASE_URL (https://<ref>.supabase.co) is required to refuse the pilot",
    );
  }
  if (ref === pilot || db.includes(pilot))
    throw new UsageError("refused: this is the pilot project");
  const user = decodeURIComponent(new URL(db).username);
  if (user !== `postgres.${ref}` && dbHost !== `db.${ref}.supabase.co`) {
    throw new UsageError("the database URL is not SUPABASE_URL's project");
  }
  return { kind: "hosted", ref };
}

function intIn(value: string, name: string, min: number, max: number): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new UsageError(`--${name} must be an integer between ${min} and ${max}`);
  }
  return n;
}

export const USAGE = `usage: fleet-sim load [--parcels 20..30] [--robots 1..8]
       fleet-sim load --network
       fleet-sim refresh [--network]
       fleet-sim commit-today [--network]
       fleet-sim run [--hours N (default ${DEFAULT_HOURS}, at most ${MAX_HOURS})] [--fast]
                     [--prep-tanks auto|off (default auto)] [--camera]
       fleet-sim run --network [--hours N] [--fast] [--approve-relocations]
       fleet-sim status [--network]
environment: SUPABASE_URL, FLEET_SIM_DB_URL (psql URL; password in PGPASSWORD),
             PILOT_SUPABASE_URL (hosted), SUPABASE_ANON_KEY (run)`;

export function parseArgs(argv: string[]): Args {
  const [command, ...rest] = argv;
  if (
    command !== "load" &&
    command !== "refresh" &&
    command !== "commit-today" &&
    command !== "run" &&
    command !== "status"
  )
    throw new UsageError(USAGE);
  const args: Args = {
    command,
    hours: DEFAULT_HOURS,
    fast: false,
    prepTanks: "auto",
    camera: false,
    parcels: 24,
    robots: 4,
    network: false,
    approveRelocations: false,
  };
  for (let i = 0; i < rest.length; i++) {
    const flag = rest[i];
    const value = () => {
      const v = rest[++i];
      if (v === undefined) throw new UsageError(`${flag} needs a value`);
      return v;
    };
    if (flag === "--hours" && command === "run") {
      const h = Number(value());
      if (!Number.isFinite(h) || h <= 0 || h > MAX_HOURS) {
        throw new UsageError(`--hours must be more than 0 and at most ${MAX_HOURS}`);
      }
      args.hours = h;
    } else if (flag === "--fast" && command === "run") args.fast = true;
    else if (flag === "--camera" && command === "run") args.camera = true;
    else if (flag === "--prep-tanks" && command === "run") {
      const v = value();
      if (v !== "auto" && v !== "off") throw new UsageError("--prep-tanks must be auto or off");
      args.prepTanks = v;
    } else if (flag === "--parcels" && command === "load")
      args.parcels = intIn(value(), "parcels", 20, 30);
    else if (flag === "--robots" && command === "load")
      args.robots = intIn(value(), "robots", 1, 8);
    else if (flag === "--network") args.network = true;
    else if (flag === "--approve-relocations" && command === "run") args.approveRelocations = true;
    else throw new UsageError(`unknown option ${flag}\n${USAGE}`);
  }
  // The network org has its own fixed size and one service (mowing).
  const given = new Set(rest);
  if (args.network && (given.has("--parcels") || given.has("--robots")))
    throw new UsageError("--parcels and --robots are not for --network (40 parcels, 8 robots)");
  if (args.network && (given.has("--prep-tanks") || args.camera))
    throw new UsageError("--prep-tanks and --camera are not for --network");
  if (args.approveRelocations && !args.network)
    throw new UsageError("--approve-relocations needs --network");
  return args;
}

/** The report of scripts/fleet-sim/report.sql. */
export interface Report {
  since: string;
  now: string;
  planner_enabled: boolean;
  runs: {
    total: number;
    by_status: Record<string, number>;
    nightly: number;
    errors: string[];
    last: {
      started_at: string;
      trigger: string;
      mode: string;
      status: string;
      commit_day: string | null;
      error: string | null;
    }[];
  };
  assignments: { start_day: string; status: string; n: number }[];
  warnings_last_run: Record<string, number>;
  warnings_since: Record<string, number>;
  missions: Record<string, number>;
  robots: {
    name: string;
    active: boolean;
    mission_state: string | null;
    received_at: string | null;
    done: number;
  }[];
  requests: Record<string, number>;
  services: ServiceReport[];
  forecast: { runs: number; last_fetched_at: string | null; last_day: string | null };
}

/** report.sql's per-service part. */
export interface ServiceReport {
  code: string;
  open: number;
  missions: Record<string, number>;
  trees_done: number;
  refills: number;
  remote_min: number;
  applications: number;
  tanks_today: Record<string, number>;
  warnings: Record<string, number>;
}

export interface RobotTally {
  name: string;
  done: number;
  aborted: number;
  errors: number;
  /** What the robot reported this run (multi-service). */
  refills?: number;
  trees?: number;
  remoteMin?: number;
  remoteLegs?: number;
  /** --camera: photos sent (requested and automatic) and self-pauses. */
  photos?: number;
  selfPauses?: number;
}

/** `run --prep-tanks`: what was done with today's spraying tanks at the start. */
export interface PrepSummary {
  mode: PrepTanks;
  /** Tanks of today's sprayings not prepared at the start. */
  missing: number;
  /** Recorded by the sim (auto). */
  recorded: number;
  errors: string[];
}

const counts = (o: Record<string, number>) =>
  Object.keys(o).length === 0
    ? "none"
    : Object.entries(o)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => `${k} ${v}`)
        .join(", ");

const minute = (iso: string | null) => (iso ? iso.slice(0, 16).replace("T", " ") : "never");

/** Plain text for the terminal and the workflow's job summary. */
export function formatReport(
  title: string,
  r: Report,
  tally?: RobotTally[],
  prep?: PrepSummary,
): string {
  const lines = [
    `## ${title}`,
    `since ${minute(r.since)} UTC, now ${minute(r.now)} UTC; planner ${r.planner_enabled ? "on" : "OFF"} for Filo sim`,
    "",
    `plan runs: ${r.runs.total} (${counts(r.runs.by_status)}); nightly plans: ${r.runs.nightly}` +
      (r.runs.errors.length ? `; errors: ${r.runs.errors.join(", ")}` : ""),
  ];
  for (const x of r.runs.last) {
    lines.push(
      `  ${minute(x.started_at)} ${x.trigger}/${x.mode} ${x.status}` +
        (x.commit_day ? ` commits ${x.commit_day}` : "") +
        (x.error ? ` (${x.error})` : ""),
    );
  }
  lines.push(`missions: ${counts(r.missions)}`);
  lines.push(`requests: ${counts(r.requests)}`);
  lines.push("assignments:");
  if (r.assignments.length === 0) lines.push("  none");
  for (const a of r.assignments) lines.push(`  ${a.start_day} ${a.status} ${a.n}`);
  if (r.services.length) lines.push("services:");
  for (const s of r.services) {
    const extra = [
      s.code === "tree_tillage" ? `trees done ${s.trees_done}` : null,
      s.code === "spraying"
        ? `refills ${s.refills}, application records ${s.applications}, tanks today: ${counts(s.tanks_today)}`
        : null,
      s.code === "harvest_helper" ? `remote ${s.remote_min} min` : null,
    ].filter(Boolean);
    lines.push(
      `  ${s.code}: open ${s.open}; missions ${counts(s.missions)}` +
        (extra.length ? `; ${extra.join("; ")}` : "") +
        `; warnings ${counts(s.warnings)}`,
    );
  }
  if (prep) {
    lines.push(
      prep.mode === "auto"
        ? `spraying tanks (--prep-tanks auto): ${prep.missing} missing at the start, ${prep.recorded} recorded by the sim's station identity` +
            (prep.errors.length ? `; errors: ${prep.errors.join(", ")}` : "")
        : `spraying tanks (--prep-tanks off): ${prep.missing} missing at the start, left to /operasyon/istasyon` +
            (prep.missing > 0 ? " (prep_missing until recorded)" : ""),
    );
  }
  lines.push(`warnings of the last plan: ${counts(r.warnings_last_run)}`);
  lines.push(`warnings since: ${counts(r.warnings_since)}`);
  lines.push("robots:");
  for (const rb of r.robots) {
    const t = tally?.find((x) => x.name === rb.name);
    lines.push(
      `  ${rb.name}${rb.active ? "" : " (off)"}: ${rb.mission_state ?? "no state"}, last state ${minute(rb.received_at)}, done ${rb.done}` +
        (t
          ? `; this run done ${t.done}, ended at the run's end ${t.aborted}, errors ${t.errors}` +
            (t.refills ? `, refills ${t.refills}` : "") +
            (t.trees ? `, trees ${t.trees}` : "") +
            (t.remoteLegs ? `, remote ${t.remoteMin ?? 0} min in ${t.remoteLegs} legs` : "") +
            (t.selfPauses !== undefined
              ? `, paused itself ${t.selfPauses}, photos ${t.photos ?? 0}`
              : "")
          : ""),
    );
  }
  lines.push(
    `forecast (cell 37.2,37.6): ${r.forecast.runs} run(s), last fetch ${minute(r.forecast.last_fetched_at)}, until ${minute(r.forecast.last_day)}`,
  );
  if (r.forecast.runs === 0) {
    lines.push(
      "  no forecast yet: the planner commits and dispatches nothing without one (weather-forecast runs hourly)",
    );
  }
  return lines.join("\n");
}

/** The report of scripts/fleet-sim/network-report.sql (the station network org). */
export interface NetworkReport {
  since: string;
  now: string;
  /** The robots' clock over their tracks (a simulated day's, or the wall clock). */
  clock: { from: string | null; to: string | null } | null;
  planner_enabled: boolean;
  network_enabled: boolean;
  /** The org's working hours (fleet_planner_org; 07:00-24:00). */
  work_hours?: { start: number; end: number };
  /** Work done after 19:00 local (track points with the tool on). */
  evening_work?: { robots: number; points: number };
  /** Work outside working hours (track points with the tool on). */
  off_hours_work?: { robots: number; points: number };
  /** Robot days not docked a minute before the end of working hours. */
  day_end_undocked?: { robot: string; day: string }[];
  runs: { total: number; by_status: Record<string, number>; methods: string[]; errors: string[] };
  warnings_since: Record<string, number>;
  /** By "kind:status" (service or transit). */
  missions: Record<string, number>;
  refused_charging: number;
  robots: {
    name: string;
    home: string | null;
    at_station: string | null;
    jobs_done: number;
    transits_done: number;
    km: number;
    transit_km: number;
    charge_stops: number;
    dock_trips: number;
    nights: { day: string; station: string }[];
  }[];
  stations: {
    name: string;
    kind: string;
    charge_slots: number;
    homes: number;
    peak_docked: number;
    robots_docked: number;
  }[];
  off_route: {
    transit_missions: number;
    transit_points: number;
    dock_trip_points: number;
    failed_off_route: number;
    checked_missions: number;
  };
  relocations: {
    proposed_at: string;
    robot: string;
    from_station: string | null;
    to_station: string;
    origin: string;
    mode: string;
    status: string;
    planned_day: string | null;
    path_km: number | null;
    charge_stops: number | null;
    u_min_target: number | null;
    started_at: string | null;
    completed_at: string | null;
  }[];
  /** Plan legs since by "kind:status". */
  legs: Record<string, number>;
  /** Robot days whose leg chain charged at a station between two walks. */
  transit_with_charge: number;
  legs_not_done: { kind: string; status: string; why: string; n: number }[];
  /** Jobs done by the station nearest to their parcel. */
  regions: { station: string; jobs_done: number; area_m2: number }[];
  requests: Record<string, number>;
}

/** `run --network`: each robot's run, as the fake robot counted it. */
export interface NetworkTally {
  name: string;
  done: number;
  aborted: number;
  refused: number;
  errors: number;
  /** Metres walked on routes (transit orders and dock trips). */
  routeKm: number;
  dockTrips: number;
}

/** Robots docked at once per station, from the fake robots' own dockings. */
export interface DockPeak {
  station: string;
  peak: number;
}

/**
 * The most robots docked at once per station name, from docking intervals
 * (to null: still docked at `end`); an undocking at the same instant as a
 * docking counts first.
 */
export function dockPeaks(
  log: { station: string; from: number; to: number | null }[],
  end: number,
): Map<string, number> {
  const events = log.flatMap((d) => [
    { station: d.station, t: d.from, delta: 1 },
    { station: d.station, t: d.to ?? end, delta: -1 },
  ]);
  events.sort((a, b) => a.t - b.t || a.delta - b.delta);
  const now = new Map<string, number>();
  const peak = new Map<string, number>();
  for (const e of events) {
    const n = (now.get(e.station) ?? 0) + e.delta;
    now.set(e.station, n);
    peak.set(e.station, Math.max(peak.get(e.station) ?? 0, n));
  }
  return peak;
}

const day = (iso: string) => iso.slice(5, 10);

/** Plain text of the network report (terminal and job summary). */
export function formatNetworkReport(
  title: string,
  r: NetworkReport,
  tally?: NetworkTally[],
  extra: string[] = [],
): string {
  const lines = [
    `## ${title}`,
    `since ${minute(r.since)} UTC, now ${minute(r.now)} UTC; Filo sim ağ: planner ${r.planner_enabled ? "on" : "OFF"}, station network ${r.network_enabled ? "on" : "OFF"}`,
    ...(r.clock?.from
      ? [`robots' clock ${minute(r.clock.from)} to ${minute(r.clock.to)} UTC`]
      : []),
    "",
    `plan runs: ${r.runs.total} (${counts(r.runs.by_status)}); method ${r.runs.methods.join(", ") || "none"}` +
      (r.runs.errors.length ? `; errors: ${r.runs.errors.join(", ")}` : ""),
    `orders: ${counts(r.missions)}; refused for charging ${r.refused_charging}`,
    `requests: ${counts(r.requests)}`,
    `legs: ${counts(r.legs)}`,
    `robot days with a transit, a charging stop and a transit: ${r.transit_with_charge}`,
    ...(r.work_hours
      ? [
          `working hours ${String(r.work_hours.start).padStart(2, "0")}:00-${r.work_hours.end}:00; ` +
            `work after 19:00: ${r.evening_work?.robots ?? 0} robot(s), ${r.evening_work?.points ?? 0} points; ` +
            `outside working hours: ${r.off_hours_work?.points ?? 0} points; ` +
            `not docked at the end of a day: ${
              r.day_end_undocked?.length
                ? r.day_end_undocked.map((u) => `${u.robot} ${u.day}`).join(", ")
                : "none"
            }`,
        ]
      : []),
    "legs skipped or failed:",
    ...(r.legs_not_done.length
      ? r.legs_not_done.map((l) => `  ${l.kind} ${l.status}: ${l.why} ${l.n}`)
      : ["  none"]),
    "robots:",
  ];
  for (const rb of r.robots) {
    const t = tally?.find((x) => x.name === rb.name);
    lines.push(
      `  ${rb.name} (home ${rb.home ?? "none"}, at ${rb.at_station ?? "no station"}): ${rb.km} km` +
        ` (on transit orders ${rb.transit_km} km), jobs ${rb.jobs_done}, transits ${rb.transits_done},` +
        ` charging stops ${rb.charge_stops}, dock trips ${rb.dock_trips}; nights: ` +
        (rb.nights.length
          ? rb.nights.map((n) => `${day(n.day)} ${n.station}`).join(", ")
          : "none") +
        (t
          ? `; this run done ${t.done}, ended ${t.aborted}, refused ${t.refused}, errors ${t.errors}`
          : ""),
    );
  }
  lines.push("stations (most robots docked at once / charge slots):");
  for (const s of r.stations) {
    const over = s.peak_docked > s.charge_slots;
    lines.push(
      `  ${s.name} (${s.kind}): ${s.peak_docked}/${s.charge_slots}${over ? " OVER" : ""}, ${s.robots_docked} robot(s) docked, ${s.homes} at home`,
    );
  }
  const o = r.off_route;
  lines.push(
    `off route: ${o.transit_missions + o.failed_off_route + (o.dock_trip_points > 0 ? 1 : 0)}` +
      ` (transit orders with points over 3 m off ${o.transit_missions}, ${o.transit_points} points;` +
      ` dock trip points ${o.dock_trip_points}; failed off_route ${o.failed_off_route};` +
      ` ${o.checked_missions} orders checked)`,
  );
  lines.push("relocations:");
  if (r.relocations.length === 0) lines.push("  none");
  for (const x of r.relocations) {
    lines.push(
      `  ${x.robot}: ${x.from_station ?? "?"} → ${x.to_station} (${x.origin}, ${x.mode}) ${x.status}` +
        (x.planned_day ? `, day ${x.planned_day}` : "") +
        (x.path_km !== null ? `, ${x.path_km} km, ${x.charge_stops ?? 0} charging stop(s)` : "") +
        (x.u_min_target !== null ? `, unmet ${x.u_min_target} min` : "") +
        (x.completed_at ? `, ended ${minute(x.completed_at)}` : ""),
    );
  }
  lines.push(
    `jobs done by region: ${r.regions.length ? r.regions.map((x) => `${x.station} ${x.jobs_done}`).join(", ") : "none"}`,
  );
  lines.push(`warnings since: ${counts(r.warnings_since)}`);
  lines.push(...extra);
  return lines.join("\n");
}

/** What `fleet-sim refresh` did (scripts/fleet-sim/refresh.sql and the forecast). */
export interface RefreshSummary {
  org_id: string;
  cancelled: number;
  visits_cancelled: number;
  visits_added: number;
  visits_open: number;
  cells: { lat: number; lon: number }[];
  cells_shared: { lat: number; lon: number }[];
  week: { day: string; kind: string }[];
}

const WEATHER_WORD: Record<string, string> = {
  fair: "fair",
  rain: "rain",
  wind: "wind",
  cold: "cold night (hot day in summer)",
};

export function formatRefresh(title: string, r: RefreshSummary): string {
  const cell = (c: { lat: number; lon: number }) => `${c.lat}/${c.lon}`;
  return [
    `## ${title}`,
    `org ${r.org_id}: ${r.cancelled} scheduled request(s) whose days passed without the robots cancelled`,
    `visits: ${r.visits_added} added, ${r.visits_cancelled} past ones cancelled, ${r.visits_open} planned ahead`,
    `synthetic forecast: ${r.cells.length ? r.cells.map(cell).join(", ") : "no cell"}` +
      (r.cells_shared.length
        ? `; left on the real forecast (another org's parcel in the cell): ${r.cells_shared.map(cell).join(", ")}`
        : ""),
    `weather: ${r.week.map((d) => `${d.day.slice(5)} ${WEATHER_WORD[d.kind] ?? d.kind}`).join(", ")}`,
  ].join("\n");
}

/** What `fleet-sim commit-today` did (scripts/fleet-sim/sim.ts commitToday). */
export interface CommitTodaySummary {
  org_id: string;
  run_id: string;
  /** The planner's clock: yesterday 20:05 Istanbul. */
  as_of: string;
  today: string;
  /** Today's committed assignments by service code (this run's and earlier). */
  committed: Record<string, number>;
  /** Open requests that cannot be done today, by why. */
  not_today: { created_today: number; other: number };
  warnings: Record<string, number>;
}

export function formatCommitToday(title: string, r: CommitTodaySummary): string {
  const counts = (o: Record<string, number>) =>
    Object.keys(o).length
      ? Object.entries(o)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, n]) => `${k} ${n}`)
          .join(", ")
      : "none";
  return [
    `## ${title}`,
    `org ${r.org_id}: planned as of ${r.as_of} (the nightly plan for ${r.today}), run ${r.run_id}`,
    `committed for today: ${counts(r.committed)}`,
    `open requests not for today: ${r.not_today.created_today} made today (earliest tomorrow), ` +
      `${r.not_today.other} other (weather, capacity, prescription, later window)`,
    `warnings: ${counts(r.warnings)}`,
    "The planner (every ten minutes) sends today's jobs as the robots come online: run `fleet-sim run` now.",
  ].join("\n");
}
