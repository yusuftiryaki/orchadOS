// robot-snapshot-purge: deletes robot camera photos older than 30 days,
// objects through the Storage API, then their rows (docs/superpowers/specs/
// 2026-12-04-filo-haritasi-design.md §5.3). Called daily by pg_cron
// robot-snapshot-purge (pg_net, Vault robot_snapshot_purge_url); verify_jwt
// is off and the cron secret is the only credential. Logic:
// ../_shared/robot-snapshot-purge.ts.
//
// Environment: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (platform),
// ORCHADOS_CRON_SECRET. No remote imports.

import { envFrom, handleSnapshotPurge } from "../_shared/robot-snapshot-purge.ts";

Deno.serve((req) => handleSnapshotPurge(req, { env: envFrom((key) => Deno.env.get(key)) }));
