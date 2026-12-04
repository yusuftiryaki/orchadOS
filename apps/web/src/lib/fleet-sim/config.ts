// The fleet sim's pure parts (docs/superpowers/specs/2026-12-03-robot-aksam-
// donus-design.md §3): the target guard, the command line and the report
// text. The CLI (scripts/fleet-sim/cli.ts) does the I/O.

/** The synthetic "Filo sim" org (scripts/fleet-sim/load.sql). */
export const SIM_ORG_ID = "f5000000-0000-4000-8000-000000000001";

export const MAX_HOURS = 5.5;
export const DEFAULT_HOURS = 4;

export type Command = "load" | "run" | "status";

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
       fleet-sim run [--hours N (default ${DEFAULT_HOURS}, at most ${MAX_HOURS})] [--fast]
                     [--prep-tanks auto|off (default auto)] [--camera]
       fleet-sim status
environment: SUPABASE_URL, FLEET_SIM_DB_URL (psql URL; password in PGPASSWORD),
             PILOT_SUPABASE_URL (hosted), SUPABASE_ANON_KEY (run)`;

export function parseArgs(argv: string[]): Args {
  const [command, ...rest] = argv;
  if (command !== "load" && command !== "run" && command !== "status") throw new UsageError(USAGE);
  const args: Args = {
    command,
    hours: DEFAULT_HOURS,
    fast: false,
    prepTanks: "auto",
    camera: false,
    parcels: 24,
    robots: 4,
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
    else throw new UsageError(`unknown option ${flag}\n${USAGE}`);
  }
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
