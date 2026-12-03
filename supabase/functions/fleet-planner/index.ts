// fleet-planner: the robot fleet's planner (stage 2,
// docs/superpowers/specs/2026-12-03-filo-planlayici-design.md). verify_jwt is
// off; the caller is checked here (the cron secret only).
//
// POST /functions/v1/fleet-planner   x-orchados-cron-secret (pg_cron and the
//   planner's triggers via pg_net)   body {trigger: tick|event|manual, org_id?, reason?}
//   -> 200 {runs} | 400 invalid_input | 401 unauthorized | 403 demo_read_only |
//      405 | 500 {runs} with an error
//
// Environment: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ORCHADOS_CRON_SECRET.
// Logic: ../_shared/planner/. No personal data reaches it: parcel ids, places,
// areas and requests only.

import { envFrom, handleFleetPlanner } from "../_shared/planner/handler.ts";

Deno.serve((req) => handleFleetPlanner(req, { env: envFrom((key) => Deno.env.get(key)) }));
