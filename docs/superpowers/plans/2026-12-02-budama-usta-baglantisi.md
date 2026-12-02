# Pruning link for the worker (İP22) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The parcel owner or back office creates an account-free link; a pruning worker opens it on a phone, aligns once on two trees, touches each tree's foot as they reach it, and sees only the branches to cut over the camera image (or a 3D view without AR); on the demo parcel the whole flow also runs on empty ground.

**Architecture:**
- **Pipeline:** writes a trimmed "link bundle" (`orchados.pruning_advice_link/1`) per pre-pruning winter scan and uploads it as a `public.asset` of the new kind `pruning_advice`.
- **Database:** a hashed-token table `private.pruning_link` with owner and ops RPCs, plus an anon RPC and a storage policy that read the token from the request header `x-orchados-pruning-link`. This follows the contract-sweep ticket pattern.
- **Web:**
  - a public page `/budama` reads the token from the URL fragment and POSTs it to `/budama/veri`, which calls Supabase with the anon key and the header;
  - AR reuses `ArSession`, `TreeWood` and the alignment helpers.
- **Demo:** the demo dataset carries one committed bundle for parcel A's pre-pruning winter scan.

**Tech Stack:** Python 3.12 + uv (pipeline); Postgres/Supabase migrations + pgTAP; Next.js 16 + React + three 0.185 + Vitest + Playwright; new npm dependency `qrcode` (+ `@types/qrcode`).

**Spec:** `docs/superpowers/specs/2026-12-02-budama-usta-baglantisi-design.md` (Turkish, approved 2 Dec 2026). Read it before any task. Background: `docs/budama-onerisi.md`.

## Global Constraints

- **Language and commits:** Docs are Turkish; code, identifiers, comments and commits are English. Every commit ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Migrations:**
  - timestamps after `20261201100000`: `20261202100000_pruning_advice_kind.sql` (enum only) and `20261202100100_pruning_link.sql`;
  - each new table calls `select private.attach_demo_guard('<table>')`;
  - `private.pruning_link` also calls `private.attach_demo_account_guard` for `created_by` and for `revoked_by`;
  - `scripts/check-migration-order.sh` must pass.
- **Schema doc first:** `docs/veri-modeli.md` is updated in the same task as the migration, before the SQL.
- **No service role in `apps/web`:** the route uses the anon key plus the header, as `lib/contracts/sweep.ts` does.
- **Token:** 32 random bytes, encoded as 64 lowercase hex characters (`^[0-9a-f]{64}$`). Only `encode(extensions.digest(token,'sha256'),'hex')` is stored. The plain token is returned once by `create_pruning_link`.
- **Addresses and header:**
  - URL `https://<site>/budama#<token>`;
  - header `x-orchados-pruning-link`;
  - route `POST /budama/veri` with body `{"token": "<hex>"}`.
- **Pruning season:** 1 November – 31 March (Istanbul). A link expires at the end of 31 March of the season it was created in, i.e. `expires_at` is 1 April 00:00 Europe/Istanbul.
- **Demo org:**
  - the season limit does not apply;
  - outside the season a demo link expires 30 days after creation;
  - demo visitors cannot create links (`demo_read_only`).
- **Error codes:** `pruning_link_invalid` (one code for every invalid link; the reason is not revealed), `no_pruning_advice`, `parcel_read_only`, `demo_read_only`. An unauthorised caller gets the codebase's existing 42501 convention.
- **Synthetic guard stays:**
  - the link bundle is written only from a synthetic scan and a synthetic model (`advice.synthetic` must be true);
  - the web reader rejects `synthetic !== true`.
- **AR constants:**

  | Constant | Value |
  | --- | --- |
  | `MAX_SPACING_ERROR_M` (existing) | 0.5 |
  | `MAX_REANCHOR_M` | 1.5 |
  | View radius | 15 m |
  | Opacity of a suggestion behind the trunk | 0.35 |
  | Turn step | 1° |
  | Nudge step | 5 cm |

- **What the worker sees:**
  - only suggested branches (red) and a cut marker;
  - no standing skeleton in AR;
  - no probability, reasons, diameter text or feedback buttons.
- **What the link exposes:**
  - the view returns parcel name, expiry, scan date, tree ids, codes and positions, and the advice object;
  - no owner identity, no other media, no other parcel.

## Review Focus

1. **Token pasted from WhatsApp with junk.** Examples: trailing space or dot, uppercase, `?` query before `#`, or the bare token with no `#`.
   - Expected: trimmed, lowercased and validated. Anything that is not 64 hex characters shows the "invalid link" state; nothing is sent to the server.
   - Test: Task 6, `tokenFromLocation` cases.
2. **A link revoked, expired, or orphaned because its creator's owner access was removed, while a co-owner stays.**
   - Expected: that link is `pruning_link_invalid` and the co-owner's links still work.
   - Test: Task 1/2 pgTAP.
3. **A tap between rows (no tree within 1.5 m of the predicted feet) after alignment.**
   - Expected: rejected with a message; the alignment is unchanged.
   - Test: Task 6, `anchorTree` returns `null`.
4. **An inventory tree missing from the bundle (the unmeasured sapling `S3-11` in demo A).**
   - Expected: listed as "ölçülmedi"; AR labels it "öneri yok"; no crash.
   - Test: Task 6, `linkTrees`.
5. **Geolocation denied or unavailable.**
   - Expected: the tree picker falls back to code order and stays usable.
   - Test: Task 6, `pickList(trees, null)` sorted by code.

---

### Task 1: Database: advice asset kind and link table with owner/ops RPCs

**Files:**
- Modify: `docs/veri-modeli.md`. Add the `private.pruning_link` table, the asset kind `pruning_advice` and the functions below, in the style of the neighbouring tables.
- Create: `supabase/migrations/20261202100000_pruning_advice_kind.sql`, containing only `alter type public.asset_kind add value if not exists 'pruning_advice';` with a header comment as in `20261107500000_world_cloud_kind.sql`.
- Create: `supabase/migrations/20261202100100_pruning_link.sql` (this task: table, helpers, create/revoke/list/available; Task 2 appends the view and storage policy to the same file).
- Test: `supabase/tests/86_pruning_link.test.sql`.

**Interfaces (produces):**
- **Table `private.pruning_link`:**
  - `id uuid pk`, `parcel_id uuid not null references public.parcel on delete cascade`, `org_id uuid not null`;
  - `token_sha256 text not null unique check (~ '^[0-9a-f]{64}$')`;
  - `created_by uuid references auth.users on delete set null`, `created_role text check in ('owner','ops')`;
  - `created_at timestamptz default now()`, `expires_at timestamptz not null`;
  - `revoked_at timestamptz`, `revoked_by uuid`;
  - RLS on; all privileges revoked from public, anon and authenticated.
- `private.pruning_season_start(p_day date) returns date`: the Nov 1 that opens the season containing `p_day`, or `null` for April–October.
- `private.pruning_link_expiry(p_org_id uuid, p_now timestamptz) returns timestamptz`:
  - the season end, at 1 April 00:00 Istanbul;
  - for a demo org outside the season, `p_now + 30 days`.
- `private.pruning_advice_asset(p_parcel_id uuid, p_day date) returns uuid`: the newest `asset` of kind `pruning_advice` of the parcel whose:
  - session `status = 'published'`;
  - LiDAR registration gate passes: same rule as `authz.parcel_reader_media_object` in `20261118100000_lidar_registration.sql`, so `pose->>'registration_id'` is null or the registration is accepted;
  - asset is not suppressed (same rule as `asset_not_hidden`);
  - session date is on or after `pruning_season_start(p_day)`, unless `private.is_demo_org(org)`.
  - Otherwise `null`.
- `private.pruning_link_valid(l private.pruning_link) returns boolean`. True when all of these hold:
  - `revoked_at is null`;
  - `expires_at > now()`;
  - `not private.parcel_read_only(parcel_id)`;
  - for an owner link, `exists parcel_access(parcel_id, user_id = created_by, role = 'owner')`;
  - for an ops link, `exists parcel_access(parcel_id, role = 'owner')`;
  - in a demo org (`private.is_demo_org`) the owner clauses do not apply: the demo parcels' owners are short-lived visitor accounts.
- **RPCs:**

  | RPC | Returns |
  | --- | --- |
  | `public.create_pruning_link(p_parcel_id uuid)` | `table (id uuid, token text, expires_at timestamptz)` |
  | `public.revoke_pruning_link(p_id uuid)` | `void` (idempotent) |
  | `public.pruning_links(p_parcel_id uuid)` | `table (id uuid, created_role text, created_at timestamptz, expires_at timestamptz)`, active links only (`pruning_link_valid`), newest first |
  | `public.pruning_link_available(p_parcel_id uuid)` | `boolean`: `pruning_advice_asset(parcel, istanbul_today()) is not null` and not read-only |

  - **Who may call:** all four are `security definer` and granted to `authenticated`. The caller must be an owner of the parcel (`parcel_access.role = 'owner'`) or ops of its org (`authz.user_org_ids('{ops}')`).
  - **Create and revoke:**
    - call `private.assert_not_demo()` first;
    - create raises `parcel_read_only`, then `no_pruning_advice`, in that order;
    - for ops callers both write `private.audit(org, auth.uid(), 'ops', 'pruning_link.create' | 'pruning_link.revoke', 'parcel', parcel_id, jsonb_build_object('link_id', id))`.
  - **Token:** `encode(extensions.gen_random_bytes(32), 'hex')`.

- [x] **Step 1:** Write the `veri-modeli.md` section (Turkish), following the spec's §2.
- [x] **Step 2: Write the failing pgTAP tests** in `86_pruning_link.test.sql`. Use the fixture style of `79_world_cloud.test.sql` and `80_lidar_registration.test.sql`: a seed org parcel with an owner, a viewer and a second owner, a published session with a `pruning_advice` asset dated in the current season, and a second parcel. Assertions:
  - The owner creates a link: the returned token matches `^[0-9a-f]{64}$`, the row stores `sha256(token)` and `created_role = 'owner'`.
  - The ops user creates a link: `created_role = 'ops'` and one `audit_event` row with `action = 'pruning_link.create'`.
  - The following throw: a viewer (42501), the owner of the other parcel (42501), a demo visitor (`demo_read_only`, via `authz.is_demo_user` claims as in `43_demo_write_guard`), a read-only parcel (`parcel_read_only`), and a parcel whose only advice is from last season's session (`no_pruning_advice`).
  - A demo-org parcel with an old advice asset may create a link (the season is exempt).
  - `pruning_season_start('2026-12-02') = '2026-11-01'`, `('2027-03-31') = '2026-11-01'`, `('2026-06-01') is null`.
  - `pruning_link_expiry` for a December date is `2027-04-01 00:00+03`.
  - `pruning_links` lists active links only. After `revoke_pruning_link` the link disappears; revoking twice does not throw.
  - Deleting the creator's `parcel_access` row makes `pruning_link_valid` false for that owner's link only; the second owner's link stays valid. Deleting all owner rows invalidates the ops link, but not on a demo-org parcel.
  - `pruning_link_available` is true with the current-season asset and false after the session is unpublished (`status = 'in_review'`).
  - Both demo guards are attached: assert the triggers exist, as `43_demo_write_guard` does.
- [x] **Step 3: Run the tests to make sure they fail.** Run `pnpm db:reset && pnpm db:test`. Expected: `86_pruning_link` fails (functions missing).
- [x] **Step 4: Implement the two migrations.** The enum value is in its own file because a new value cannot be used in the transaction that adds it.
- [x] **Step 5: Run the tests.** Run `pnpm db:reset && pnpm db:test`. Expected: all pass, including `43_demo_write_guard`. Also run `scripts/check-migration-order.sh`.
- [x] **Step 6: Regenerate the web database types.** Run `pnpm web:typegen`.
- [x] **Step 7: Commit:** `feat(db): pruning links for the worker (IP22)`.

### Task 2: Database: anon view of a link and its storage object

**Files:**
- Modify: `supabase/migrations/20261202100100_pruning_link.sql` (append; the branch is unreleased, so the file is still editable).
- Test: `supabase/tests/86_pruning_link.test.sql` (append).
- Modify: `docs/veri-modeli.md`.

**Interfaces (produces):**
- `public.pruning_link_from_header() returns private.pruning_link`:
  - `security definer`;
  - reads `current_setting('request.headers', true)` and looks up `->>'x-orchados-pruning-link'`, with the same validation and hashing as `public.contract_sweep_ticket_orders()`;
  - returns the row only if `pruning_link_valid`, else `null`;
  - not granted to anon directly; used by the two items below.
- `public.pruning_link_view() returns jsonb`:
  - granted to `anon, authenticated`;
  - raises `pruning_link_invalid` (errcode `P0001`, message exactly `pruning_link_invalid`) when the link is missing or invalid;
  - otherwise returns:

    ```json
    {"parcel_name": text, "expires_at": timestamptz, "demo": bool,
     "trees": [{"tree_id": uuid, "code": text, "position": [lng, lat]}],
     "advice": null | {"asset_id": uuid, "object_path": text, "scanned_on": date}}
    ```

  - the tree list comes from the parcel's current inventory: slot position and code joined to the tree, as in `getParcelReport` (`apps/web/src/lib/portal/data.ts` ~403-413);
  - `advice` is `private.pruning_advice_asset(parcel, istanbul_today())`, with `object_path` the asset `uri` stripped of `storage://media/`.
- **Storage policy `media_pruning_link_select`** on `storage.objects`:
  - `for select to anon using (bucket_id = 'media' and name = public.pruning_link_object())`;
  - `public.pruning_link_object() returns text` is the advice object path of the header's valid link, or null; granted to anon and authenticated.

- [x] **Step 1: Write the failing tests** (append to 86). Set headers with `set local request.headers = '{"x-orchados-pruning-link": "<token>"}'` and `set local role anon`. Assertions:
  - A valid token: `pruning_link_view()->'trees'` has the parcel's tree count, `->'advice'->>'asset_id'` is the current-season asset, and `jsonb_object_keys` is exactly the six keys above.
  - A wrong, revoked or expired token, and no header at all: `throws_ok(..., 'P0001', 'pruning_link_invalid')`.
  - The anon role with a valid token selects exactly one row from `storage.objects`, the advice object. A world-cloud object of the same parcel and the other parcel's advice object are not visible.
  - With the advice session unpublished, `advice` is `null` and the call does not raise.
- [x] **Step 2: Run the tests to make sure they fail.** Run `pnpm db:reset && pnpm db:test`.
- [x] **Step 3: Implement.**
- [x] **Step 4: Run the tests.** Same command; all pass.
- [x] **Step 5:** Run `pnpm web:typegen`, then commit `feat(db): anonymous read of a pruning link (IP22)`.

### Task 3: Pipeline: the link bundle

**Files:**
- Modify: `services/pipeline/src/orchados_pipeline/lidar/advice/web.py`.
- Modify: `services/pipeline/src/orchados_pipeline/lidar/advice/cli.py`. `web` gets `--link`; with `--link`, `--model` is not required.
- Modify: `docs/arayuzler.md`, section "Budama önerisi": the new schema, the link URL, the header, the route body.
- Test: `services/pipeline/tests/test_lidar_advice.py`.

**Interfaces (produces):**
- `LINK_SCHEMA = "orchados.pruning_advice_link/1"`.
- `link_bundle(report: SkeletonReport, advice: AdviceReport) -> dict` returns:

  ```
  {"schema", "synthetic": True, "parcel_id", "session_id",
   "method": {"method": METHOD, "method_version": METHOD_VERSION, "model_sha256": <the model hash Model.load checks>},
   "origin": {"lat": report.cloud.origin_lat, "lon": report.cloud.origin_lon},
   "trees": [{"tree_id", "code", "foot_en": [e, n],
              "segments": [[x0,y0,z0,x1,y1,z1,r_mm,cut_index|-1], ...],
              "cuts": [{"id", "cut_mm": [x, y, z]}]}]}
  ```

  - Segments, `foot_en` and `cut_mm` are computed exactly as `bundle()` computes `segments`, `en` and `cut_mm`. Factor the shared part into a private helper; do not duplicate it.
  - There is no `probability`, `reasons`, `diameter_mm`, `length_m`, `volume_share`, `model` dump or `evaluation`.
  - Trees whose advice status is not `ok` are left out.
  - It raises `ValueError` on a session mismatch or a non-synthetic advice (same messages as `bundle`).
- `write_link_bundle(body: dict, path: Path) -> str`: writes `json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False)` as UTF-8 and returns the sha256 hex. Its bytes are what is uploaded.

- [x] **Step 1: Write the failing tests**, using the existing `chain` fixture:
  - `test_link_bundle_carries_only_what_the_worker_sees`:
    - the schema matches;
    - the set of top-level keys is exactly the eight above;
    - no key named `probability` or `reasons` appears anywhere (walk the JSON);
    - the tree count equals the number of ok trees;
    - each tree's `segments`, `foot_en` and cut `cut_mm` equal the trial bundle's `segments`, `en` and `cut_mm` for the same tree.
  - `test_link_bundle_bytes_are_repeatable(tmp_path)`: two writes give the same sha256.
  - `test_link_bundle_refuses_real_advice`: `advice.model_copy(update={"synthetic": False})` raises `ValueError`.
  - `test_cli_web_link(tmp_path)`: `cli.main(["lidar", "advice", "web", skel, adv, "--link", "--out", f])` exits 0 and the file parses with `LINK_SCHEMA`.
- [x] **Step 2: Run the tests to make sure they fail.** Run `cd services/pipeline && uv run --extra advice pytest tests/test_lidar_advice.py -k link -v`.
- [x] **Step 3: Implement** in `web.py` and `cli.py`.
- [x] **Step 4: Run the tests.** Run the same command, then the whole file. All pass.
- [x] **Step 5:** Update `docs/arayuzler.md` and commit `feat(pipeline): pruning link bundle (IP22)`.

### Task 4: Pipeline: upload the link bundle as an asset

**Files:**
- Create: `services/pipeline/src/orchados_pipeline/lidar/advice/upload.py`.
- Modify: `lidar/advice/cli.py`, adding subcommand `upload <bundle.json> --session-id <uuid>`. Use the Supabase env and ops-login handling of `lidar upload` (`lidar/upload.py` main path).
- Test: `services/pipeline/tests/test_lidar_advice.py`, plus `tests/test_upload_supabase.py`-style integration if local Supabase is up (skip otherwise, as the existing ones do).

**Interfaces:**
- Consumes: `LINK_SCHEMA` and `write_link_bundle` (Task 3), `media_key` and `media_uri` (`orchados_pipeline.media`), `SupabaseCatalog` (`orchados_pipeline.upload`), and the DB kind `pruning_advice` (Task 1).
- Produces:
  - `advice_asset_row(body: dict, sha256: str, byte_size: int, org_id: str, parcel_id: str, session_id: str) -> dict`:
    - `kind = "pruning_advice"`, `tree_id = None`, `mime_type = "application/json"`, `uri = media_uri(media_key(org, parcel, sha256))`;
    - `position = f"SRID=4326;POINT({lon!r} {lat!r})"` from `body["origin"]`;
    - `pose = {"schema": LINK_SCHEMA, "tree_count": n, "crs": "local_enu"}`;
    - `pipeline = "lidar_pruning_advice"`, `pipeline_version = METHOD_VERSION`, `params_hash = body["method"]["model_sha256"]`;
    - the other columns as in `world_asset_row`.
  - `class AdviceCatalog(SupabaseCatalog)` with `pruning_advices(session_id: str) -> set[str]` (content hashes already recorded).
  - `upload_advice(path: Path, session_id: str, catalog, store: MediaStore, log=print) -> bool`:
    - checks that the schema is `LINK_SCHEMA`, `synthetic is True`, and `body["session_id"] == session_id`;
    - checks that the body's parcel equals the session's parcel; otherwise raises `LidarUploadError`;
    - puts the object first if absent, then the row;
    - returns False when the hash is already recorded.

- [x] **Step 1: Write the failing tests** with a fake catalog and `LocalMediaStore`, mirroring the `upload_world` tests in `test_lidar_upload.py`:
  - `test_advice_upload_object_then_row`;
  - `test_advice_upload_is_idempotent`;
  - `test_advice_upload_refuses_other_session`;
  - `test_advice_upload_refuses_other_parcel`;
  - `test_advice_asset_row_fields`: asserts kind, mime type, pose schema, params_hash and the position string.
- [x] **Step 2: Run the tests to make sure they fail.** Run `uv run --extra advice pytest tests/test_lidar_advice.py -k upload -v`.
- [x] **Step 3: Implement.**
- [x] **Step 4: Run the tests.** Same command; all pass.
- [x] **Step 5: Commit:** `feat(pipeline): upload the pruning link bundle (IP22)`.

### Task 5: Demo dataset version 10: parcel A's advice

**Files:**
- Create: `services/pipeline/src/orchados_pipeline/demo/advice.py`.
- Create: `services/pipeline/src/orchados_pipeline/demo/data/pruning-advice-a-before.json` (generated by Step 3; committed).
- Modify:
  - `demo/build.py` (`build_winter`);
  - `demo/sqlgen.py` (a `pruning_advices(ctx)` step next to `world_clouds(ctx)`);
  - `demo/dataset.py` (`DATASET_VERSION = 10`);
  - `demo/loader.py` (`VERSIONS`, the media kinds uploaded and read back);
  - `demo/verify.py` (admin count of `pruning_advice` assets = 1);
  - `demo/cli.py` (subcommand `advice`);
  - `docs/demo-turu.md` (version 10 row; data section).
- Test: `services/pipeline/tests/test_demo_lidar.py` (or a new `test_demo_advice.py`), `tests/test_demo_sql.py`.

**Interfaces:**
- Consumes: `link_bundle` and `write_link_bundle` (Task 3), `advice_asset_row` (Task 4), `winter.skeleton_report`, `winter.WINTER_BEFORE`, `ANTENNA_HEIGHT_M`.
- Produces:
  - `ADVICE_FILE: Path`;
  - `regenerate(workers: int = 1) -> Path`. It needs `--extra advice`. Steps:
    1. trains a model like `lidar advice demo` with orchards 6, trees 25 and seed 1, into a temp dir;
    2. advises `winter.skeleton_report(WINTER_BEFORE visit, ...)`;
    3. writes `ADVICE_FILE`.
  - `problems(skeleton: SkeletonReport, body: dict) -> list[str]`: non-empty when the session id differs, a tree id is not in the skeleton, or a tree's segment count differs from its node count.

- [x] **Step 1: Write the failing tests:**
  - `test_committed_advice_matches_the_winter_skeleton`: `problems(winter.skeleton_report(...), json.load(ADVICE_FILE)) == []`;
  - `test_committed_advice_has_cuts`: at least 5 trees with at least one cut;
  - `test_sql_records_the_advice_asset`: the generated SQL contains one `pruning_advice` asset for the WINTER_BEFORE session with the committed file's sha256;
  - `test_dataset_version_is_10`.
- [x] **Step 2: Run the tests to make sure they fail.** Run `uv run pytest tests/test_demo_lidar.py tests/test_demo_sql.py -v`.
- [x] **Step 3: Generate the bundle.** Implement `advice.py` and the CLI. Run `uv run --extra advice orchados-pipeline demo advice --workers 8` (about 4 minutes) and commit the file.
- [x] **Step 4: Wire the build, SQL, loader and verify.**
  - **Build:** `build_winter` for `WINTER_BEFORE` raises if `problems` is non-empty. Otherwise it adds the file through `b.add(data, "A-advice", "application/json", (0, 0), visit, "pruning_advice")`.
  - **SQL:** `sqlgen` writes `advice_asset_row` with `id = ids.did("asset", key, 10)`.
  - **Loader:** the loader uploads it to `media` like the world clouds. The demo-media mirror is not needed, because the route reads `media`.
- [x] **Step 5: Run the tests and the local load.**
  - Run `uv run pytest tests/test_demo_*.py`. All pass.
  - Run `pnpm db:reset && pnpm db:demo-tour --profile test --reset-local`. Expected: it verifies clean, and the test-profile build stays under 180 s.
- [x] **Step 6:** Update `docs/demo-turu.md` and commit `feat(demo): parcel A pruning advice (dataset 10, IP22)`.

### Task 6: Web logic: bundle, token, re-anchoring, tree list

**Files:**
- Create: `apps/web/src/lib/pruning/link.ts`.
- Test: `apps/web/src/lib/pruning/link.test.ts`.

**Interfaces:**
- Consumes: `Alignment`, `ArPoint`, `toAr`, `treesNear` and `localFrame` from `lib/world/orchard-ar.ts` and `lib/world/geometry.ts`; `AdviceTree`, `Segment` and `Suggestion` (`lib/pruning/advice.ts`).
- Produces:
  - `LINK_SCHEMA = "orchados.pruning_advice_link/1"`.
  - Types:
    - `LinkTree { treeId: string; code: string; footEn: [number, number]; segments: Segment[]; cuts: { id: string; cutMm: [number, number, number] }[] }`;
    - `LinkAdvice { parcelId: string; sessionId: string; origin: { lat: number; lon: number }; trees: LinkTree[] }`;
    - `LinkView { parcelName: string; expiresAt: string; demo: boolean; trees: { treeId: string; code: string; position: [number, number] }[]; advice: { assetId: string; scannedOn: string } | null }`.
  - `parseLinkAdvice(body: unknown): LinkAdvice`: throws on a wrong schema, `synthetic !== true`, or malformed segments.
  - `tokenFromLocation(hash: string, search?: string): string | null`: trims, lowercases and strips one trailing `.`, `,` or `)`. Accepts `#<64hex>`, or `?t=<64hex>` as a fallback.
  - `toAdviceTree(t: LinkTree): AdviceTree`: adapter for `TreeWood`/`TreeScene`. Each cut becomes a `Suggestion` with `diameterMm = 2 * r_mm` of its first segment; the other fields are neutral: probability 0, reasons [], and so on.
  - `linkTrees(view: LinkView, advice: LinkAdvice | null): { treeId: string; code: string; measured: boolean; cuts: number }[]`: inventory order, `measured = false` for trees missing from the bundle.
  - `reanchor(a: Alignment, footEn: [number, number], touch: ArPoint): Alignment`: same yaw; `tx` and `tz` shifted so `toAr(result, footEn)` equals `touch`; `residualM: 0`.
  - `MAX_REANCHOR_M = 1.5`.
  - `anchorTree<T extends { footEn: [number, number] }>(trees: T[], a: Alignment, touch: ArPoint): T | null`: the tree whose predicted foot is nearest the touch, if within `MAX_REANCHOR_M`.
  - `behindTrunk(eye: ArPoint, foot: ArPoint, point: ArPoint): boolean`: true when the horizontal projection of `point - foot` on `normalize(foot - eye)` exceeds 0.1 m.
  - `pickList(trees: { treeId: string; code: string; footEn: [number, number] }[], phoneEn: [number, number] | null)`: wraps `treesNear` (code order without a position).
  - `phoneEn(origin: { lat: number; lon: number }, coords: { latitude: number; longitude: number }): [number, number]`.

- [x] **Step 1: Write the failing tests:**
  - `tokenFromLocation("#" + T)`, `("#" + T.toUpperCase() + " ")`, `("#" + T + ".")` and `("", "?t=" + T)` all give `T`;
  - `("#abc")` and `("#" + T + "x")` give `null`;
  - `parseLinkAdvice` accepts a minimal valid body and rejects `synthetic: false` and the old `orchados.pruning_advice_web/1` schema;
  - `reanchor`: for `a = {yawRad: 0.3, tx: 1, tz: 2, residualM: 0.2}`, `toAr(reanchor(a, [10, 5], [3, 4]), [10, 5])` is close to `[3, 4]` and the yaw is still 0.3;
  - `anchorTree`: a touch 1.2 m from a predicted foot returns that tree; a touch 2 m from every foot returns `null`;
  - `behindTrunk([0,0], [0,5], [0,6]) === true` and `behindTrunk([0,0], [0,5], [0,4]) === false`;
  - `linkTrees`: a view tree absent from the advice gives `measured: false, cuts: 0`;
  - `pickList(trees, null)` is sorted by code with numeric order (`S1-2` before `S1-10`).
- [x] **Step 2: Run the tests to make sure they fail.** Run `cd apps/web && pnpm vitest run src/lib/pruning/link.test.ts`.
- [x] **Step 3: Implement.** `reanchor` is the last line of `alignOnTree` (`lib/pruning/align.ts`) applied to a given alignment.
- [x] **Step 4: Run the tests.** Same command; all pass.
- [x] **Step 5: Commit:** `feat(web): pruning link logic (IP22)`.

### Task 7: Web: the `/budama/veri` route

**Files:**
- Create: `apps/web/src/lib/pruning/link-server.ts`.
- Create: `apps/web/src/app/budama/veri/route.ts`.
- Modify: `apps/web/src/lib/site/public-paths.ts`, adding `"/budama"` with a comment that points to the spec.
- Modify: `apps/web/src/lib/site/public-paths.test.ts`.
- Test: `apps/web/src/lib/pruning/link-server.test.ts`.

**Interfaces:**
- Consumes: Task 2 RPC and policy; `parseLinkAdvice` (Task 6).
- Produces:
  - `readLink(token: string, opts?: { fetch?: typeof fetch }): Promise<{ ok: true; view: LinkView; advice: unknown | null } | { ok: false; reason: "invalid" | "unavailable" }>`:
    - creates a `@supabase/supabase-js` client with `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `auth: { persistSession: false }`, `global: { headers: { "x-orchados-pruning-link": token }, fetch }`;
    - calls `rpc("pruning_link_view")`; the error message `pruning_link_invalid` maps to `invalid`, any other error to `unavailable`;
    - when `advice` is non-null, downloads `media/<object_path>` with the same client and returns the parsed JSON.
  - Route `POST /budama/veri`:
    - body `{ token }`, validated with `/^[0-9a-f]{64}$/`; an invalid token gets 400 without calling Supabase;
    - 404 `{error:"invalid"}`, 503 `{error:"unavailable"}`, or 200 `{ view, advice }`;
    - `Cache-Control: no-store`;
    - the token is never logged.
  - `isPublicPath("/budama")` and `("/budama/veri")` are true; `("/budamalar")` is false.

- [x] **Step 1: Write the failing tests.** In `link-server.test.ts`, inject a fake `fetch` that records requests:
  - the RPC request carries the header with the token;
  - a PostgREST error body `{"message":"pruning_link_invalid"}` gives `{ok:false, reason:"invalid"}`;
  - a 500 gives `unavailable`;
  - a view with advice triggers a storage GET under `/storage/v1/object/media/` and returns the parsed body.

  Add the public-path cases.
- [x] **Step 2: Run the tests to make sure they fail.** Run `pnpm vitest run src/lib/pruning/link-server.test.ts src/lib/site/public-paths.test.ts`.
- [x] **Step 3: Implement.**
- [x] **Step 4: Run the tests.** Same command; all pass.
- [x] **Step 5: Commit:** `feat(web): pruning link data route (IP22)`.

### Task 8: Web: the worker page (`/budama`), 3D view and AR

**Files:**
- Create: `apps/web/src/app/budama/page.tsx`. Server component with metadata `robots: { index: false }`, no portal frame; it renders `<PruningLink />`.
- Create: `apps/web/src/components/pruning/pruning-link.tsx` (client: states, tree list, 3D view, AR entry).
- Create: `apps/web/src/components/pruning/link-ar.ts` (WebXR scene).
- Create: `apps/web/src/components/pruning/link-ar-overlay.tsx` (AR controls).
- Modify: `apps/web/src/components/pruning/tree-wood.ts`. Add `WoodStyle.skeleton?: boolean` (default true; false skips the standing tubes) and `setBehind(ids: ReadonlySet<string>)` (those suggestion meshes at opacity 0.35, others 1).
- Modify: `apps/web/src/components/pruning/tree-scene.ts`. `onPick` becomes optional; without it, taps do nothing.
- Create: `apps/web/src/lib/i18n/messages/pruning-link.ts` (`pruningLinkText`, Turkish copy below).
- Reuse: `pruning.module.css`, or add `pruning-link.module.css`.
- Test: `apps/web/tests/e2e/pruning-link.spec.ts` (non-AR part; extended in Task 9).

**Interfaces:**
- Consumes: Tasks 6 and 7, `ArSession` (`components/portal/ar-session.ts`), `alignOnTree` (`lib/pruning/align.ts`); the focused tree is chosen like `treeInView` (`lib/world/orchard-ar.ts`) but from the re-anchored feet. `DRIFT_WARN_M` is not used: the per-tree reminder replaces it.
- `LinkAr` (in `link-ar.ts`):
  - constructor options `{ overlay: HTMLElement; onTap(p: {x,y,z}): void; onSurface(found: boolean): void; onFocusTree(treeId: string | null): void; onEnd(): void }`;
  - methods `start()`, `stop()`;
  - `show(trees: LinkTree[], a: Alignment, groundY: number)`: one root group. Each tree is a `TreeWood(toAdviceTree(t), { opacity: 1, skeleton: false })` placed at `footEn`, plus a label sprite at 1.9 m with code and "N kesim" or "kesim yok";
  - `move(a: Alignment, groundY: number)`: root transform only, no rebuild;
  - `turn(rad, about)` and `nudge(right, away)` as in `PruningAr`;
  - `mark(p)` and `clearMarks()`.
- Each frame (throttled to 150 ms like `PruningAr`):
  - shows only trees within 15 m;
  - focuses the tree nearest the view ray;
  - calls `setBehind` using `behindTrunk` on each cut point.
- **Overlay states:**
  1. "Zemin aranıyor".
  2. "İlk ağacın dibine dokun" → pick the tree from `pickList` (GPS via `navigator.geolocation.getCurrentPosition`, 5 s timeout, `null` on failure) → mark.
  3. "İkinci ağacın dibine dokun" → pick → `alignOnTree(first, second)`. On `mismatch`, show a message and restart at 2.
  4. Aligned:
     - a tap calls `anchorTree`. On a hit, `reanchor` with the touch, then `move`, and that tree is remembered as anchored. On a miss, show "Yakında ağaç yok; iki ağaçla yeniden hizala" with a button that returns to 2;
     - when the focused tree changes to one that is not the anchored tree, a banner "Bu ağacın dibine dokun" shows until the next accepted tap;
     - buttons: turn ±1° about the anchored foot, nudge 5 cm in four directions, "Yeniden hizala".
- **Page states** (`pruning-link.tsx`):
  - no or invalid token: `invalid`;
  - loading;
  - 404: `invalid`;
  - 503 or a network error: `failed` with a retry button;
  - `advice === null`: `noAdvice`;
  - ready: header (parcel name, "Son geçerlilik: <date>"), tree list from `linkTrees` (unmeasured trees greyed and marked "ölçülmedi"), the 3D `TreeScene` of the selected tree, and "Kamerada aç" when `navigator.xr.isSessionSupported("immersive-ar")` resolves true. Otherwise the note `arUnsupported`.
- **Copy** (`pruningLinkText`; exact):

  | Key | Text |
  | --- | --- |
  | `title` | "Budama önerisi" |
  | `invalid` | "Bu bağlantı geçerli değil. Bahçe sahibinden yenisini isteyin." |
  | `noAdvice` | "Bu bahçe için henüz budama önerisi yok." |
  | `failed` | "Öneriler yüklenemedi. Bağlantınızı kontrol edip yeniden deneyin." |
  | `retry` | "Yeniden dene" |
  | `expires(date)` | `Son geçerlilik: ${date}` |
  | `cuts(n)` | `n === 0 ? "kesim yok" : \`${n} kesim\`` |
  | `unmeasured` | "ölçülmedi" |
  | `openAr` | "Kamerada aç" |
  | `arUnsupported` | "Bu telefonda kamera görünümü yok; ağacı aşağıda çevirerek inceleyin." |
  | `touchFirst` | "İlk ağacın dibine dokun" |
  | `touchSecond` | "İkinci ağacın dibine dokun" |
  | `touchThis` | "Bu ağacın dibine dokun" |
  | `noTreeNear` | "Yakında ağaç yok; iki ağaçla yeniden hizala" |
  | `realign` | "Yeniden hizala" |
  | `mismatch` | "İki ağacın arası haritayla tutmadı. Yeniden dokunun." |
  | `synthetic` | "Deneme verisi: öneriler sentetik ağaçlardan." (shown when `view.demo`) |

- [x] **Step 1: Write the failing e2e test** `pruning-link.spec.ts`. Skip it unless `DEMO_TOUR_READY`, as `demo-tour.spec.ts` does. In `beforeAll`, create a link for demo parcel A through a new test helper `createPruningLinkAsOps(parcelId)` in `apps/web/tests/local-db.ts`. The helper calls a new `testing.pruning_link_for(p_parcel_id uuid) returns text`, which inserts a row with `created_role = 'ops'` and `created_by = null` and returns the token. Put it in `supabase/testing/pruning.sql` and load it like the other testing files.
  - **Valid link:** a fresh signed-out context visits `/budama#<token>`. It shows the parcel name, the `synthetic` note, the tree list with at least one "N kesim" and `S3-11` "ölçülmedi". Clicking a tree shows the 3D canvas. With no WebXR in Chromium, the `arUnsupported` note is visible.
  - **Invalid token:** `/budama#` followed by 64 zeros shows the `invalid` copy.
  - **No token:** `/budama` shows `invalid`.
  - **Privacy:** no request URL contains the token; assert over `page.on("request")`.
- [x] **Step 2: Run the test to make sure it fails.** Run `pnpm web:e2e -- pruning-link`.
- [x] **Step 3: Implement**, in this order: `TreeWood`/`TreeScene` changes, copy, page and `pruning-link.tsx`, then `LinkAr` and its overlay.
- [x] **Step 4: Run the tests.** Run `pnpm web:e2e -- pruning-link pruning-ops`. The existing trial spec still passes.
- [x] **Step 5:** Run `pnpm web:lint && pnpm web:test`. Clean.
- [x] **Step 6: Commit:** `feat(web): worker pruning page with AR (IP22)`.

### Task 9: Web: empty-ground mode for the demo link

**Files:**
- Modify: `apps/web/src/components/pruning/link-ar-overlay.tsx`.
- Modify: `apps/web/src/lib/i18n/messages/pruning-link.ts`.
- Test: `apps/web/src/lib/pruning/link.test.ts`.
- Test: `apps/web/tests/e2e/pruning-link.spec.ts`.

**Interfaces:**
- Consumes: Task 8's `LinkAr` and overlay; `MAX_SPACING_ERROR_M`.
- Produces: `freePair(trees: LinkTree[], workTreeId: string): { own: LinkTree; other: LinkTree; spacingM: number }`, the work tree and its nearest neighbour by `footEn`. It is in `link.ts`.
- **When it shows:** when `view.demo` is true, the AR entry offers two buttons, "Gerçek ağaçta" (Task 8 flow) and "Boş alanda". Real links never render the "Boş alanda" button.
- **Empty-ground flow:**
  1. The worker picks a tree from the list.
  2. Copy `freeFirst`: "Yere bir işaret koy: <code> ağacı burada duracak".
  3. Copy `freeSecond(code, m)`: `İkinci işareti ${m} m öteye koy: ${code}`.
  4. The touches pass through `alignOnTree` with the bundle's `footEn` as `en`. From then on everything is the Task 8 aligned state. A tap near a virtual foot re-anchors.

- [x] **Step 1: Write the failing tests:**
  - unit: `freePair` returns the nearest neighbour and `spacingM` within 0.01 of the true distance;
  - e2e: with a demo link the AR entry is absent in Chromium; this asserts the mode is not shown without WebXR. Add a unit-level render test only if a component-test setup exists (`service-card.test.tsx` shows one does). Then render `LinkArOverlay` with `demo: false` and assert there is no "Boş alanda" button.
- [x] **Step 2: Run the tests to make sure they fail.**
- [x] **Step 3: Implement.**
- [x] **Step 4: Run the tests.** `pnpm vitest run src/lib/pruning src/components/pruning` passes.
- [x] **Step 5: Commit:** `feat(web): empty-ground trial for the demo pruning link (IP22)`.

### Task 10: Web: link cards for the owner and back office

**Files:**
- Create: `apps/web/src/lib/pruning/link-actions.ts` (`"use server"`).
- Create: `apps/web/src/components/pruning/pruning-link-card.tsx`.
- Modify: `apps/web/src/components/portal/parcel-report.tsx`. Render the card after `ViewersCard`, owner only (`viewers.data.isOwner`), with the `demo` and `readOnly` props it already has.
- Modify: `apps/web/src/app/portal/parsel/[parcelId]/page.tsx`. Load the card data.
- Modify: `apps/web/src/app/operasyon/parsel/[parcelId]/page.tsx`. Add a panel after the access panel `#erisim`, with `id="budama-baglantisi"`.
- Modify: `apps/web/src/lib/i18n/messages/pruning-link.ts`.
- Modify: `apps/web/package.json`: `qrcode` and `@types/qrcode`.
- Test: `apps/web/src/components/pruning/pruning-link-card.test.tsx`.
- Test: `apps/web/tests/e2e/pruning-link.spec.ts`.

**Interfaces:**
- Consumes: Task 1 RPCs.
- Produces:
  - `loadPruningLinks(supabase, parcelId: string): Promise<{ available: boolean; links: { id: string; createdRole: "owner" | "ops"; createdAt: string; expiresAt: string }[] }>` in `link-actions.ts`. It is a plain server function, not an action.
  - `createPruningLinkAction(parcelId: string): Promise<{ ok: true; url: string; expiresAt: string } | { ok: false; error: "demo" | "read_only" | "no_advice" | "failed" }>`:
    - `url = new URL("/budama#" + token, siteOrigin)`, with `siteOrigin` from the request headers as other actions build absolute links; reuse the existing helper if there is one;
    - `revalidatePath` for both parcel pages.
  - `revokePruningLinkAction(linkId: string, parcelId: string): Promise<{ ok: boolean }>`.
  - `PruningLinkCard` props: `{ parcelId: string; available: boolean; links: …; disabled: "demo" | "read_only" | null; audience: "owner" | "ops" }`.
- **Card behaviour:**
  - The card is hidden when `!available && links.length === 0`.
  - "Bağlantı üret" calls create, then shows once:
    - the URL in a read-only input with "Kopyala";
    - the QR as SVG (`QRCode.toString(url, { type: "svg", margin: 1 })`);
    - "WhatsApp ile gönder" linking `https://wa.me/?text=` + `encodeURIComponent(text.shareMessage(url))`.

    Closing clears it from state.
  - The list shows "<created_at> · <owner: "Siz" or "Bahçe sahibi"; ops: "orchadOS"> · bitiş <expires_at>" and "İptal et".
  - With `disabled`, buttons are disabled with the reason copy.
- **Copy** (exact):

  | Key | Text |
  | --- | --- |
  | `cardTitle` | "Budama bağlantısı" |
  | `cardLead` | "Budamayı yapan ustaya gönderin: hesap açmadan telefonunda kesilecek dalları görür. Bağlantıyı alan herkes bu bahçenin budama önerilerini görebilir." |
  | `create` | "Bağlantı üret" |
  | `copy` | "Kopyala" |
  | `whatsapp` | "WhatsApp ile gönder" |
  | `onceNote` | "Bu bağlantı yalnız şimdi gösterilir. Kaybolursa yenisini üretin." |
  | `revoke` | "İptal et" |
  | `shareMessage(url)` | `Budama önerileri: ${url}` |
  | `noAdvice` | "Bu sezon için yayımlanmış budama önerisi yok." |
  | `demoDisabled` | "Demoda bağlantı üretilemez." |
  | `readOnlyDisabled` | "Bahçe salt okunur; bağlantı üretilemez." |

- [x] **Step 1: Write the failing tests:**
  - component test: renders the list; the create button calls the action prop; after success the QR `svg` and the URL are visible and the note `onceNote` is shown; `disabled: "demo"` disables create; `available: false` with no links renders nothing;
  - e2e (extend Task 8 spec):
    1. add the local `ops@example.com` to the demo org as ops for the test, through a new `testing.grant_org_role(p_email text, p_org uuid, p_role public.org_role)` and `testing.revoke_org_role(...)` with `local-db.ts` wrappers;
    2. sign in, open `/operasyon/parsel/<PARCEL_A>#budama-baglantisi`, click "Bağlantı üret" and read the URL;
    3. open it in a new signed-out context and expect the tree list;
    4. click "İptal et", reload the worker page and expect `invalid`;
    5. in `afterAll`, revoke the role.
- [x] **Step 2: Run the tests to make sure they fail.**
- [x] **Step 3: Implement**, including `pnpm install` for `qrcode`.
- [x] **Step 4: Run the tests.** Run `pnpm web:test && pnpm web:e2e -- pruning-link`. All pass.
- [x] **Step 5: Commit:** `feat(web): pruning link cards for owner and back office (IP22)`.

### Task 11: Docs and full verification

**Files:**
- Modify:
  - `docs/budama-onerisi.md`: §1 status row "Ustaya bağlantı", §5 the worker page, §6 how to try the demo link on a phone;
  - `docs/kullanim-kilavuzu.md`: owner, back-office and worker steps;
  - `docs/plan.md`: İP22 rows;
  - `CLAUDE.md`: the command table row for `lidar advice` mentions `web --link` and `upload`; `demo advice`.

- [x] **Step 1:** Write the docs.
- [x] **Step 2: Run the full verification.**
  - `pnpm db:reset && pnpm db:test`;
  - `cd services/pipeline && uv run --extra advice pytest`;
  - `pnpm web:lint && pnpm web:test && pnpm web:e2e`;
  - `scripts/check-migration-order.sh`.

  All green, or each failure reported with its output.
- [x] **Step 3: Commit:** `docs: pruning link for the worker (IP22)`.
