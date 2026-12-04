// robot-video: the robot camera's live view (docs/superpowers/specs/
// 2026-12-04-filo-haritasi-design.md §5.4). `open` (ops or field staff)
// opens a session and returns the ICE servers for the browser; `ice` (the
// robot) returns them for the robot and tells it whether its session is still
// open. verify_jwt is on; the token is checked again and a demo visitor is
// refused before any other call. Logic and contract: ../_shared/robot-video.ts.
//
// Environment: SUPABASE_URL, SUPABASE_ANON_KEY (platform); optional secrets
// CF_TURN_KEY_ID and CF_TURN_KEY_API_TOKEN (Cloudflare TURN; without them
// STUN only, docs/deployment.md). No remote imports.

import { envFrom, handleRobotVideo } from "../_shared/robot-video.ts";

Deno.serve((req) => handleRobotVideo(req, { env: envFrom((key) => Deno.env.get(key)) }));
