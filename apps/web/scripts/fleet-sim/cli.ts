// fleet-sim: tries the fleet planner on the hosted test project (or the local
// stack) with a simulated fleet (docs/superpowers/specs/2026-12-03-robot-
// aksam-donus-design.md §3; docs/deployment.md › Filo planlayıcısı).
//
//   fleet-sim load [--parcels 24] [--robots 4]   the "Filo sim" org, re-runnable
//   fleet-sim run [--hours 4] [--fast] [--prep-tanks auto|off] [--camera]
//                                               fake robots (every service), real time by default;
//                                               --camera: a front camera, synthetic photos, one
//                                               self-pause per order with an automatic photo
//   fleet-sim status                            plan runs, assignments, warnings
//
// Environment: SUPABASE_URL, FLEET_SIM_DB_URL (a psql URL without the
// password; PGPASSWORD holds it), PILOT_SUPABASE_URL (a hosted project: the
// pilot is refused), SUPABASE_ANON_KEY (run). FLEET_SIM_SUMMARY: a file the
// report is appended to (the workflow's job summary).
//
// pnpm --filter web fleet-sim <command> ...

import { appendFileSync } from "node:fs";
import {
  formatReport,
  parseArgs,
  resolveTarget,
  UsageError,
} from "../../src/lib/fleet-sim/config.ts";
import { loadSim, runSim, simReport } from "./sim.ts";

function emit(text: string) {
  console.log(text);
  const file = process.env.FLEET_SIM_SUMMARY;
  if (file) appendFileSync(file, `\n\`\`\`\n${text}\n\`\`\`\n`);
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  const target = resolveTarget(process.env);
  const where = target.kind === "local" ? "the local stack" : `project ${target.ref}`;
  const dbUrl = process.env.FLEET_SIM_DB_URL!.trim();

  if (args.command === "load") {
    const r = await loadSim(dbUrl, {
      parcels: args.parcels,
      robots: args.robots,
      target: target.kind === "local" ? "local" : "test",
    });
    emit(
      [
        `## fleet-sim load on ${where}`,
        `org Filo sim (${r.org_id}): ${r.parcels} parcels, ${r.robots} robots, planner ${r.planner_enabled ? "on" : "OFF"}`,
        `mowing requests: ${r.new_requests} new, ${r.open_requests} open (requested or scheduled)`,
        ...Object.entries(r.services).map(
          ([code, s]) =>
            `${code}: ${s.robots} robot(s), requests ${s.new} new, ${s.open} open` +
            (s.next_rental ? `; next rental from ${s.next_rental} (10:00-12:00 Istanbul)` : "") +
            (s.missed_rental
              ? `; the rental from ${s.missed_rental} was missed and is still open:` +
                " cancel it (ops) for the next load to open a new one"
              : ""),
        ),
        "The requests are committed by tonight's plan (20:00 Istanbul) and go out from 07:00 tomorrow:",
        "run `fleet-sim run` then.",
      ].join("\n"),
    );
    return 0;
  }

  if (args.command === "status") {
    const since = new Date(Date.now() - 24 * 3_600_000);
    emit(
      formatReport(`fleet-sim status on ${where} (last 24 hours)`, await simReport(dbUrl, since)),
    );
    return 0;
  }

  const anonKey = process.env.SUPABASE_ANON_KEY?.trim();
  if (!anonKey) throw new UsageError("SUPABASE_ANON_KEY is required for run");
  const { report, tally, prep } = await runSim({
    dbUrl,
    url: process.env.SUPABASE_URL!.trim(),
    anonKey,
    hours: args.hours,
    fast: args.fast,
    prepTanks: args.prepTanks,
    camera: args.camera,
  });
  emit(
    formatReport(
      `fleet-sim run on ${where} (${args.hours} h${args.camera ? ", camera" : ""})`,
      report,
      tally,
      prep,
    ),
  );
  return tally.some((t) => t.errors > 0) ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (e: unknown) => {
    console.error(e instanceof UsageError ? e.message : `fleet-sim: ${String(e)}`);
    process.exit(e instanceof UsageError ? 2 : 1);
  },
);
