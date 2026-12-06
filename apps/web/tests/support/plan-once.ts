// Runs the fleet planner's own code (the Edge Function's planOrg) once for an
// org on a planning clock, against the local stack: the browser tests'
// nightly plan. Playwright cannot load the Edge Function's modules (outside
// the web package, no "type": "module"), so a test runs this with tsx:
//
//   tsx tests/support/plan-once.ts <org id> <ISO time>
//
// Environment: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY. Prints the runs as
// JSON; exits 1 when a run failed.

import * as handler from "../../../../supabase/functions/_shared/planner/handler.ts";

// Outside a "type": "module" package the handler loads as CommonJS: its
// exports come on the default export.
const { planOrg } = (handler as unknown as { default?: typeof handler }).default ?? handler;

const [orgId, at] = process.argv.slice(2);
if (!orgId || !at || Number.isNaN(Date.parse(at))) {
  console.error("usage: plan-once.ts <org id> <ISO time>");
  process.exit(2);
}
const runs = await planOrg(
  {
    env: {
      SUPABASE_URL: process.env.SUPABASE_URL ?? "",
      SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
      ORCHADOS_CRON_SECRET: "local",
    },
    now: () => new Date(at),
    log: () => undefined,
  },
  orgId,
  "tick",
);
console.log(JSON.stringify(runs));
process.exit(runs.some((r) => r.error) ? 1 : 0);
