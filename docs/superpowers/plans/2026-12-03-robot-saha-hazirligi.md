# Gerçek robottan önce: uygulama planı

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the four gaps before the first real MARABA-I: robot account from the ops screen, undock on order, keep-out names off the robot, coverage timeout no longer blocks the robot.

**Architecture:** orchadOS: one migration (site names, coverage timeout catch and retry job, `ops_robot_account`), one Edge Function (`robot-account`) and the `/operasyon/robotlar` screen. maraba: `robot_fleet_agent` gets an `undocking` phase and a `charging` refusal.

**Tech Stack:** Postgres/PostGIS + pgTAP + pg_cron, Deno Edge Function, Next.js (server actions, Vitest integration), ROS 2 Python (pytest, sim).

**Spec:** `docs/superpowers/specs/2026-12-03-robot-saha-hazirligi-design.md` (Turkish; binding).

## Global Constraints

- New migration stamp: `20261203100000` (after `20261202120200`); file `supabase/migrations/20261203100000_robot_field_readiness.sql`. No new table, so no demo guard call; any new `public` function calls `private.assert_not_demo()` first.
- Ack/result reason codes, verbatim: `charging`, `undock_failed`. `docked` is no longer produced but its Turkish label stays.
- Keep-out names sent to the robot: `Z-` || first 8 chars of the zone id; the existing collision rule (`Z-<full id>`) unchanged. `zone.name` never appears in the site JSON.
- Coverage timeout SQLSTATE: `57014` (`query_canceled`). Retry job: pg_cron, every 10 minutes, as `postgres`; one retry per mission; a failed retry writes `coverage_failed` with payload `"retry": true`.
- Edge Function `robot-account`: actions `register` and `reset_password`; response `{robot_id, email, password}`; password 32 chars; app_metadata `{robot: true, invited_by, invited_at}`; demo claim refused before any other call; no personal data or password in logs or error bodies; no remote imports. Model it on `supabase/functions/invite-user/index.ts`.
- `robot.env` keys, verbatim: `ORCHADOS_SUPABASE_URL`, `ORCHADOS_SUPABASE_ANON_KEY`, `ORCHADOS_ROBOT_EMAIL`, `ORCHADOS_ROBOT_PASSWORD`, `ORCHADOS_ROBOT_ID`.
- The password is shown once: never in a URL, a redirect, a log or a cached page.
- maraba: `undock_timeout_s` default 90.0. Undock via `battery_supervisor/resume`; after an undock we caused, a later refusal calls `battery_supervisor/return_home`.
- Docs in Turkish, code/comments/commits in English. The user's untracked files under `docs/kit-mekanik/` are never staged; never `git add -A`.
- Shared local Supabase: another session may use it. Before DB tests run `pnpm db:reset`; if a test fails on data you did not create, reset and rerun once before debugging.

## Review Focus

- Register fails after the Auth user is created (duplicate serial, bad model): no orphan Auth user may remain.
- A robot account must not gain any other right: it never matches `ops_find_user_id`/`invite-user`, and a portal sign-in shows nothing.
- An order arrives while `UNDOCKING` is already running from a person's `resume` (supervisor not `DOCKED_IDLE` nor `NORMAL`): `busy`, not a second undock.
- Abort/cancel during `undocking`: no `StartMission`, robot sent home.
- The retry job must never loop: a mission with any `"retry": true` failure is never picked again.

---

### Task 1: Migration — site names, coverage timeout, retry job, `ops_robot_account`

**Files:**
- Create: `supabase/migrations/20261203100000_robot_field_readiness.sql`
- Create: `supabase/tests/90_robot_readiness.test.sql`
- Modify: `apps/web/src/lib/database.types.ts` (`pnpm web:typegen`), `CLAUDE.md` (stamp), `docs/veri-modeli.md` (robot section: names, retry job, new RPC)

**Interfaces:**
- Produces: `public.ops_robot_account(p_robot_id uuid) returns uuid` — security definer; demo refused; caller must be ops of the robot's org (`private.require_ops`), else 42501; unknown robot P0002 `not_found`; writes audit `robot.password_reset` (actor ops); returns the robot's `auth_user_id`. Execute granted to `authenticated` only.
- Produces: `private.retry_robot_coverage() returns integer` (missions retried) and cron job `robot-coverage-retry` (`*/10 * * * *`).

- [ ] Write pgTAP `90_robot_readiness.test.sql`: (1) a parcel with a named `no_go` polygon (`name` = 'Ahmet kuyusu'): `private.robot_site(...)` contains `Z-<8>` and not the name; two polygons of one zone keep the existing `(Z-<id>.<part>)` collision form; (2) inside the test transaction replace `private.compute_mission_coverage` with one that `raise exception using errcode = 'query_canceled'`: `robot_finish_order` succeeds, the mission is closed, a `coverage_failed` event has `sqlstate` `57014`; (3) restore a working compute, call `private.retry_robot_coverage()`: returns 1, coverage row exists; called again returns 0; (4) a mission whose retry also fails gets a `"retry": true` event and is not picked again; (5) `ops_robot_account`: ops of the org gets the auth user id and an audit row; field_staff, owner, ops of another org: 42501; demo token refused; unknown id P0002.
- [ ] Run `pnpm db:reset && pnpm db:test`; the new tests fail.
- [ ] Write the migration: `create or replace` `private.robot_site` (group 4 name and base `Z-<8>`; keep everything else verbatim) and `private.robot_try_coverage` (add a `when query_canceled` branch before `when others`, same event); add the retry function, cron job, RPC, grants/revokes in the style of `20261202120000_robot_identity.sql`.
- [ ] `pnpm db:reset && pnpm db:test` all green (including 86–89).
- [ ] `pnpm web:typegen`; update `CLAUDE.md` stamp line to `20261203100000`; update `docs/veri-modeli.md`.
- [ ] Commit: `feat(db): robot site names, coverage timeout retry, ops_robot_account`.

### Task 2: Edge Function `robot-account` and the robots screen

**Files:**
- Create: `supabase/functions/robot-account/index.ts`; `supabase/config.toml` (`[functions.robot-account] verify_jwt = true`)
- Create: `apps/web/tests/integration/robot-account.test.ts`
- Modify: `apps/web/src/app/operasyon/robotlar/{page.tsx,actions.ts}`, new client component(s) under `apps/web/src/components/robots/` for the one-time `robot.env` block, `apps/web/src/lib/i18n/messages/ops-robots.ts` (form texts, `charging`, `undock_failed` reason labels), `apps/web/tests/e2e/robot-mowing.spec.ts` if it fills the old e-mail field
- Docs: `docs/personel-kilavuzu.md` (robot section: account opened from the screen, env block shown once, "Parolayı yenile", compromised account → Pasifleştir), `docs/arayuzler.md` (reason codes list: add `charging`, `undock_failed`; `docked` legacy), `docs/deployment.md` if it lists Edge Functions

**Interfaces:**
- Consumes: `ops_register_robot` (unchanged), `ops_robot_account` (Task 1).
- Edge request/response as in Global Constraints. Errors: 400 `invalid_input` (+ `detail` from the RPC when it is one of `robot_model`, `name`, `manufacturer`, `serial_number`), 401, 403 `forbidden` | `demo_read_only`, 404 `not_found`, 500 `failed`.

- [ ] Integration tests (local edge runtime, as `operations-screens.test.ts` does): ops registers → 200, the returned e-mail/password sign in, and as that user `robot_fetch_order` answers (not 42501); duplicate serial → error with `detail` `serial_number` and no new Auth user (count users by `app_metadata.robot` before/after via service role); field_staff/owner → 403; demo token → 403 `demo_read_only`; `reset_password` → old password fails, new one signs in; the robot user is not found by `ops_find_user_id`.
- [ ] Run them; they fail.
- [ ] Implement the function, then the screen: the register form loses `email`; on success the page shows the `robot.env` block once (values from the action's return, URL/anon key from the web's public env) with a copy button and a "bir daha gösterilmez" note; each robot row gets "Parolayı yenile" behind a confirm; error details map to existing/new Turkish texts.
- [ ] `pnpm web:lint`, `pnpm web:test` (unit + integration) green; run the robots e2e if touched.
- [ ] Docs as listed. Commit: `feat(robots): ops open the robot's account from the robots screen`.

### Task 3: maraba — undock on order, `charging` refusal

**Repo/worktree:** `/home/yusuf/repos/maraba-undock` (branch `feat/fleet-undock`).

**Files:**
- Modify: `ros2/src/robot_fleet_agent/robot_fleet_agent/agent_policy.py` (new `_UNDOCKING` phase, reasons `CHARGING = "charging"`, `UNDOCK_FAILED = "undock_failed"`), `agent_node.py` (service clients `battery_supervisor/resume`, `battery_supervisor/return_home`; parameter `undock_timeout_s`), `node_rules.py` if a new action must respect the Persist rule (undocking moves the robot: treat like `StartMission`, skipped after a failed Persist)
- Tests: the agent's policy unit tests; a sim test (CI job `dock` or `agent`, whichever already starts the robot on the dock) for docked-full → order → undock → mission runs → `done`
- Docs: `docs/missions.md` "Filo ajanı", `docs/deployment.md` Adım 11 if behaviour on the dock is described

**Interfaces:**
- Consumes: supervisor phases (`battery_supervisor/state`), `~/resume` (undocks from `CHARGING`/`DOCKED_IDLE`), `~/return_home`.
- Produces: `order_ack` reasons `charging`, `undock_failed`.

- [ ] Policy tests: `DOCKED_IDLE` + ready → `CallSupervisor("resume")`, no ack yet; supervisor `NORMAL` → `InstallSite`… → `order_ack(accepted)`; 90 s without `NORMAL` → `order_ack(rejected, "undock_failed")` + `return_home`; supervisor `SAFE_STOP` during undocking → same; resume service refused → same; `CHARGING` → `order_ack(rejected, "charging")`, no service call; `UNDOCKING` (a person's resume) → `busy`; abort/cancel during undocking → rejected `cancelled` + `return_home`, never `StartMission`; agent restart during undocking → existing restart rules hold (no self-start).
- [ ] Run; they fail. Implement. Unit tests green.
- [ ] Sim test green locally (or, if the sim cannot run here, say so and rely on CI); update docs.
- [ ] Commit: `feat(fleet_agent): undock on an order, refuse while charging`.

### Task 4: Status docs

- [ ] `docs/plan.md` robot bridge row: the four items done (PR numbers after opening), what is still open (return to dock after the job, planner); `docs/robot-filo-platformu.md` §12 if it lists these gaps. Commit with Task 2's branch.
