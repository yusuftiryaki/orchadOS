# Robot köprüsü Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** orchadOS operasyonu planlanmış bir ot biçme talebini bir robota gönderir; robot (önce maraba simülatörü) görevi yürütür, durumunu canlı ve kalıcı raporlar, komutlara uyar; iş bitince kapsama izden hesaplanır ve operasyonun onayıyla sahibe gösterilir.

**Architecture:** Taşıyıcıdan bağımsız bir mesaj şeması (`orchados.robot/1`: order, order_ack, state, instant_action, action_result, track_chunk, order_result). Kalıcı yol Supabase RPC'leri (security definer, robot kendi Auth kullanıcısıyla), canlı yol Supabase Realtime özel kanalı `robot:<robot_id>` (yayın yalnız en iyi gayret; komutlar önce tabloya yazılır). Kapsama PostGIS'te (`coverage-v1`). Robot tarafı maraba'da yeni `robot_fleet_agent` paketi; `mission_runner`'a dokunmaz.

**Tech Stack:** Postgres 15 + PostGIS + pgTAP (Supabase), Next.js + supabase-js + maplibre (apps/web), Vitest, Playwright; ROS 2 Jazzy, Python 3.12 stdlib (`urllib`, `http.server`) + `python3-websockets` (maraba).

**Spec:** [docs/superpowers/specs/2026-12-02-robot-koprusu-design.md](../specs/2026-12-02-robot-koprusu-design.md). Plan spec'ten argüman alır; uygulayıcı ikisini birlikte okur.

**İki repo:** Görev 1–10 orchadOS'ta (`/home/yusuf/repos/orchadOS`, dal `claude/robot-filo-platformu`), Görev 11–17 maraba'da (`/home/yusuf/repos/maraba`, yeni dal `feat/fleet-agent` `main`'den), Görev 18 ikisinde.

## Global Constraints

- Doküman ve kullanıcı metinleri Türkçe; kod, tanımlayıcılar, commit mesajları ve kod yorumları İngilizce.
- Migration zaman damgaları main'in en yenisi `20261202110000`'dan sonra: bu plan `20261202120000` (kimlik), `20261202120100` (görevler), `20261202120150` (robot RPC'leri), `20261202120200` (kapsama) kullanır (ilk yazımda `202612021000xx` idi; main'deki budama migration'larıyla çakıştığı için ileri alındı).
- Her yeni tablo `select private.attach_demo_guard('public.<tablo>');` çağırır; `public.robot` ayrıca `select private.attach_demo_account_guard('public.robot', 'auth_user_id');`.
- RPC başlığı: `language plpgsql security definer set search_path = ''`; her nesne şemayla yazılır (`extensions.st_*`, `(select auth.uid())`). Değiştiren her RPC'nin ilk satırı `perform private.assert_not_demo();`. Hatalar satır içinde: `raise exception 'invalid_input' using errcode = '22023', detail = '<alan>';`, `'invalid_status'` P0001, `'not_found'` P0002, `'forbidden'` 42501. Yetki: `private.require_ops(org_id)`, talep için `private.service_request_for_ops(id)`. Denetim: `private.audit(org, (select auth.uid()), 'ops', '<eylem>', '<varlık>', id, jsonb)`; ayrıntıda kişisel veri yok. Grant: `revoke all ... from public, anon; grant execute ... to authenticated, service_role;` ve `comment on function`.
- Protokol şema adı: `orchados.robot/1`. Her mesajda `schema`, `robot_id`, `ts` (UTC ISO 8601).
- Canlı kanal adı: `robot:<robot_id>`, özel (`private: true`). Olaylar: `state`, `instant_action`, `order_available`.
- Kapsama yöntemi sürümü `coverage-v1`; varsayılanlar `max_gap_s = 5`, ağaç yarıçapı `0.5` m.
- Ajan aralıkları: yoklama `15` s, kalıcı durum en fazla `30` s'de bir, canlı durum `1` Hz, iz parçası `60` nokta ya da `60` s, harita bekleme `30` s.
- Robot hiçbir tabloyu doğrudan okumaz/yazmaz; servis anahtarı robota konmaz; robota kişisel veri gitmez (alan adı talep numarası `H-YYYY-NNNNNN`).
- Sahip robot kimliğini, izi, olayları ve `performer`'ı hiçbir yerde görmez.
- maraba: ROS'suz modüllerin testleri ROS'suz koşar (`scripts/ci.sh unit` ROS'u yoldan çıkarır; test dosyasında modül düzeyinde ROS içe aktarımı yok). Yeni bağımlılık yalnız `python3-websockets` (package.xml `exec_depend`, `.devcontainer/Dockerfile` apt satırı).
- Saha verisi ve gizli bilgiler repoya girmez.

## Review Focus

1. **Robotun erişim belirteci uzun görevde süresi dolar** (Supabase JWT 1 saat): ajan süresi dolmadan yeniler, RPC'ler 401 almaz, Realtime kanalına yeni belirteci iletir ya da yeniden katılır. Test: Görev 14 `test_token_refreshed_before_expiry_and_sent_to_channel`.
2. **Açık görevi olan talep iptal edilir:** robota `abort` komutu gider, görev kapanınca kapsama sahibe gösterilemez. Test: Görev 3 `cancel_with_open_mission_enqueues_abort`.
3. **Eski ya da tekrar gelen mesajlar:** düşük `seq`'li durum son durumu geri almaz; aynı `chunk_seq`, `action_id` ikinci kez etkisizdir. Test: Görev 4 `stale_state_is_ignored`, `duplicate_chunk_is_ignored`, `duplicate_action_result_is_ignored`.
4. **Aynı anda iki gönderme** (iki ops sekmesi, aynı robot ya da aynı talep): biri başarılı, diğeri `robot_busy` / `request_busy`. Test: Görev 3 `second_dispatch_same_robot_rejected`, `second_dispatch_same_request_rejected` (benzersiz kısmi indeksler).
5. **Gönderimden sonra sınır ya da ağaçlar değişir:** kapsama robota gidenle (görevin `site` anlık görüntüsü) hesaplanır, canlı tablolarla değil. Test: Görev 5 `coverage_uses_site_snapshot_not_live_boundary`.

---

## Bölüm A: orchadOS

### Task 1: Protokol sözleşmesi, test vektörleri ve TS ayrıştırıcı

**Files:**
- Modify: `docs/arayuzler.md` (yeni bölüm "Robot görev protokolü", "Açık noktalar"dan önce)
- Create: `docs/robot-protocol/v1/README.md`, `docs/robot-protocol/v1/state-map.json`, `docs/robot-protocol/v1/vectors/valid/*.json`, `docs/robot-protocol/v1/vectors/invalid/*.json`, `docs/robot-protocol/v1/SHA256SUMS`
- Create: `apps/web/src/lib/robots/protocol.ts`, `apps/web/src/lib/robots/protocol.test.ts`

**Interfaces:**
- Produces (TS): `type MissionState = "received"|"starting"|"running"|"paused"|"charging"|"done"|"failed"|"aborted"|"idle"`; `type RobotAction = "pause"|"resume"|"abort"`; `interface RobotState { schema; robot_id; ts; order_id: string|null; seq: number; mission_state: MissionState; progress: {index:number,total:number,lap:number}; work: boolean; position: {lat:number,lon:number,fix:"none"|"gps"|"dgps"|"rtk_float"|"rtk_fixed",sigma_m?:number}|null; heading_deg: number|null; battery: {soc?:number,supervisor:string}|null; skipped: number; errors: string[] }`; `parseRobotState(x: unknown): RobotState | null` (geçersizde `null`, bilinmeyen alanlar atılır, bilinmeyen `mission_state` → `null`); `parseInstantAction(x: unknown)`; `progressPercent(s: RobotState): number|null`.
- Produces (dosya): vektör adları `order.json`, `order_ack.accepted.json`, `order_ack.rejected.json`, `state.running.json`, `state.charging.json`, `instant_action.pause.json`, `action_result.ok.json`, `track_chunk.json`, `order_result.done.json`; geçersizler `state.unknown_mission_state.json`, `state.missing_seq.json`, `instant_action.unknown_action.json`, `track_chunk.bad_point.json`, `order.wrong_schema.json`. `state-map.json`: `{"PLANNING":"starting","RUNNING":"running","WAITING_DOCK":"charging","PAUSED":"paused","DONE":"done","FAILED":"failed","IDLE":"idle"}` ve `"IDLE_during_order":"aborted"`. `order.json`'ın `site`'ı Görev 6'da fikstürden üretilen dosyayla değiştirilir; şimdilik elle yazılmış, maraba kurallarına uyan küçük bir saha.
- `SHA256SUMS`: `sha256sum` biçimi, `v1/` altındaki her dosya (kendisi hariç), sıralı.

- [ ] **Step 1:** arayuzler.md'ye bölümü yaz: spec §5.3'teki mesaj tablosu, `mission_state` ve maraba eşlemesi tablosu, idempotentlik kuralları (`seq` robot başına kesin artan ve yeniden başlatmada da korunur; `chunk_seq` görev başına 0'dan; `action_id` uuid), kanal adı ve olaylar, sürüm kuralı (bilinmeyen alan yok sayılır; bilinmeyen `action`/`mission_state` reddedilir). `docs/robot-protocol/v1/README.md` yalnız klasörün ne olduğunu ve maraba'ya kopyalanma kuralını yazar (kaynak burası; kopyası `maraba/ros2/src/robot_fleet_agent/protocol/v1/`).
- [ ] **Step 2:** Vektörleri ve `state-map.json`'ı yaz; `cd docs/robot-protocol/v1 && find . -type f ! -name SHA256SUMS | sort | xargs sha256sum > SHA256SUMS`.
- [ ] **Step 3: Failing test** `protocol.test.ts`:
  - `it("parses every valid state vector")`: `vectors/valid/state.*.json` her biri için `parseRobotState(v)` `null` değil ve `seq`, `mission_state` aynı.
  - `it("rejects invalid state vectors")`: `state.unknown_mission_state.json`, `state.missing_seq.json` → `null`.
  - `it("drops unknown fields")`: `{...valid, extra: 1}` → sonuçta `extra` yok.
  - `it("rejects unknown instant action")` → `parseInstantAction` `null`.
  - `it("computes progress percent")`: `{index: 5, total: 20}` → `25`; `total: 0` → `null`.
  - `it("SHA256SUMS matches files")`: Node `crypto` ile her dosyanın özeti `SHA256SUMS` satırıyla aynı.
- [ ] **Step 4:** `pnpm --filter web exec vitest run src/lib/robots/protocol.test.ts` → FAIL (modül yok).
- [ ] **Step 5:** `protocol.ts`'i yaz (elle doğrulama; yeni bağımlılık yok).
- [ ] **Step 6:** Aynı komut → PASS; `pnpm web:lint` → temiz.
- [ ] **Step 7:** Commit: `docs: robot protocol v1 contract, vectors and web parser`.

### Task 2: Robot kimliği, Realtime ve seed robotu

**Files:**
- Create: `supabase/migrations/20261202120000_robot_identity.sql`
- Modify: `supabase/config.toml` (`[realtime] enabled = true`, yorum: robot köprüsü)
- Modify: `supabase/seed.sql` (robot kullanıcısı, cihaz, robot)
- Create: `supabase/tests/86_robot_identity.test.sql`
- Modify: `docs/veri-modeli.md` (hizmet katmanı bölümüne "Robot köprüsü" alt bölümü: `robot` tablosu ve kurallar; sonraki görevler aynı alt bölüme ekler)

**Interfaces:**
- Produces (SQL):
  - `public.robot(id uuid pk default gen_random_uuid(), org_id uuid not null, device_id uuid not null unique, robot_model_id uuid not null references public.robot_model, auth_user_id uuid not null unique references auth.users on delete restrict, name text not null check (length between 1 and 80), active boolean not null default true, created_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), foreign key (device_id, org_id) references public.device (id, org_id), unique (id, org_id))`. RLS: `select` org üyeleri rol `ops`, `field_staff` (`authz.user_org_ids('{ops,field_staff}')`); yazma yok (yalnız RPC).
  - `private.robot_for_caller() returns public.robot`: `auth_user_id = (select auth.uid())` ve `active`; yoksa `'forbidden'` 42501.
  - `public.ops_register_robot(p_org_id uuid, p_email text, p_name text, p_robot_model_id uuid, p_manufacturer text, p_serial_number text) returns uuid` (robot id): `require_ops`; `auth.users`'ta e-posta yoksa `invalid_input`/`email`; kullanıcı zaten robot ya da herhangi bir org üyesiyse `invalid_input`/`email_in_use`; model yoksa ya da pasifse `invalid_input`/`robot_model`. `device` (kind `robot`, `model` = robot_model.code) ve `robot` satırı; denetim `robot.register`.
  - `public.ops_set_robot_active(p_robot_id uuid, p_active boolean) returns void`; denetim `robot.set_active`.
  - `private.can_use_robot_channel(p_topic text) returns boolean`: `'robot:' || r.id = p_topic` ve (çağıran o robot ya da robotun org'unda `ops`/`field_staff`).
  - `private.robot_broadcast(p_robot_id uuid, p_event text, p_payload jsonb) returns void`: `to_regprocedure('realtime.send(jsonb,text,text,boolean)')` varsa `realtime.send(p_payload, p_event, 'robot:' || p_robot_id, true)`, yoksa hiçbir şey; hata yutulur (`exception when others then null` + `raise warning`), çünkü yayın en iyi gayrettir.
  - `realtime.messages` politikaları (`to_regclass('realtime.messages')` varsa, `do $$` içinde): `robot_channel_select` (select) ve `robot_channel_insert` (insert), `to authenticated`, `using/with check (realtime.messages.extension = 'broadcast' and private.can_use_robot_channel((select realtime.topic())))`.
- Produces (seed): kullanıcı `robot@example.com`, id `a0000000-0000-4000-8000-000000000007`, parola `orchados-dev`; cihaz `d0000000-0000-4000-8000-000000000002` (kind `robot`, manufacturer `orchadOS`, model `maraba_i`, serial `SIM-0001`); robot `92000000-0000-4000-8000-000000000001`, ad `MARABA-I sim`, model MARABA-I, org `b0000000-0000-4000-8000-000000000001`. Robot kullanıcısı hiçbir org'a üye değil.

- [ ] **Step 1: Failing pgTAP** `86_robot_identity.test.sql` (dosya içi `pg_temp.as_user` ve `pg_temp.error_of`, `77_robot_fleet.test.sql` düzeninde):
  - ops `ops_register_robot` ile yeni bir test kullanıcısını kaydeder → `robot` ve `device` satırı var, `device.kind = 'robot'`.
  - bilinmeyen e-posta → `error_of` `'22023 invalid_input / email'`; ops@ e-postası → `'… / email_in_use'`; aynı robot kullanıcısı ikinci kez → `email_in_use`.
  - field_staff `ops_register_robot` → `throws_ok(…, '42501')`.
  - robot kullanıcısı olarak `select count(*) from public.robot` → `0` (RLS); ops olarak seed robotu görünür.
  - robot kullanıcısının claim'iyle, postgres rolünde `select (private.robot_for_caller()).id` → seed robot id; ops `ops_set_robot_active(…, false)` sonrası aynı çağrı → `42501`.
  - `private.can_use_robot_channel('robot:92000000-…01')`: robot olarak `true`, ops olarak `true`, owner olarak `false`, robot olarak başka bir robotun topic'i `false`.
  - demo kullanıcısıyla (77_robot_fleet'teki demo kurulumu düzeninde) `ops_register_robot` → `demo_read_only`.
- [ ] **Step 2:** `pnpm db:reset && pnpm db:test` → 86 FAIL.
- [ ] **Step 3:** Migration ve seed'i yaz; config'te Realtime'ı aç.
- [ ] **Step 4: Realtime kontrol noktası.** `pnpm exec supabase stop --no-backup && pnpm db:start && pnpm db:reset`, ardından `docker exec -i supabase_db_orchados psql -U postgres -c "select to_regclass('realtime.messages'), (select count(*) from pg_policies where tablename='messages' and policyname like 'robot_channel_%')"` → tablo var ve `2`. **Değilse dur ve raporla** (spec §6: yedek yol sahibe sorulur); migration sırası realtime şemasından önce koşuyorsa politikaları `private.ensure_robot_channel_policies()` fonksiyonuna taşıyıp bu fonksiyonu seed sonunda ve `deploy-db*` iş akışlarında `attach_demo_guards()` yanında çağırma seçeneğini raporda öner.
- [ ] **Step 5:** `pnpm db:test` → PASS (tüm dosyalar; seed'e kullanıcı eklemek başka testleri bozduysa onları güncelle ve nedenini commit mesajına yaz). Realtime açıkken `pnpm db:start` süresini öncesiyle karşılaştır ve commit mesajına yaz (spec §3).
- [ ] **Step 6:** `pnpm web:typegen`; veri-modeli.md'ye `robot` ve kanal kuralını yaz.
- [ ] **Step 7:** Commit: `feat(db): robot identity, registration and realtime channel policies`.

### Task 3: Görev gönderme ve saha dosyası

**Files:**
- Create: `supabase/migrations/20261202120100_robot_missions.sql`
- Create: `supabase/tests/87_robot_dispatch.test.sql`
- Modify: `docs/veri-modeli.md`

**Interfaces:**
- Consumes: Görev 2 `public.robot`, `private.robot_broadcast`.
- Produces (SQL):
  - Enum `public.robot_mission_status`: `dispatched`, `accepted`, `rejected`, `running`, `paused`, `done`, `failed`, `aborted`. Açık durumlar: `dispatched`, `accepted`, `running`, `paused` (`private.robot_mission_open(status) returns boolean immutable`).
  - Enum `public.robot_action`: `pause`, `resume`, `abort`.
  - `public.robot_mission(id uuid pk, org_id, robot_id, service_request_id, session_id, parcel_id, boundary_id uuid not null references public.boundary, site jsonb not null, mission jsonb not null, order_update int not null default 0, status public.robot_mission_status not null default 'dispatched', reason text, work_width_m real check (work_width_m > 0 and work_width_m <= 5), last_chunk_seq int, dispatched_by uuid, dispatched_at timestamptz not null default now(), accepted_at, finished_at)`; bileşik FK'ler `(robot_id, org_id)`, `(session_id, parcel_id, org_id)`; benzersiz kısmi indeksler `robot_mission_one_open_per_robot (robot_id)` ve `robot_mission_one_open_per_request (service_request_id)` `where status in ('dispatched','accepted','running','paused')`. `site` ve `mission` güncellenemez (BEFORE UPDATE tetikleyicisi, değişirse `'invalid_input'`/`immutable`).
  - `public.robot_mission_event(id bigint generated always as identity pk, org_id, mission_id, robot_id, kind text not null check (kind in ('dispatched','ack','rejected','state','command','command_result','finished')), mission_state text, payload jsonb not null default '{}', created_at)`; ekleme-yalnız (UPDATE/DELETE tetikleyiciyle reddedilir).
  - `public.robot_mission_command(id uuid pk, org_id, mission_id, robot_id, action public.robot_action not null, status text not null default 'pending' check (status in ('pending','ok','failed')), message text, requested_by uuid, requested_at, resolved_at)`.
  - RLS: üçü için `select` org'da `ops`/`field_staff`; yazma yok.
  - `private.robot_site(p_parcel_id uuid, p_area_name text, p_tree_radius_m real) returns jsonb`: FeatureCollection; özellik sırası `area`, `obstacle` (yer koduna göre), `keepout` (zone adına/id'sine göre), `poi`. Koordinatlar `extensions.st_asgeojson(geom, 8)`. `area`: son onaylı sınır (`owner_approved_at is not null order by version desc limit 1`), `properties {kind:'area', name: p_area_name}`. `obstacle`: `tree.status='active'` ağaçların `slot.position`'ı, `properties {kind:'obstacle', name: slot.code, radius_m: p_tree_radius_m}`. `keepout`: `zone.kind in ('no_go','well','pool','shed')` ve çokgen geometri, `name` = `coalesce(zone.name, 'Z-' || left(zone.id::text, 8))` ve tür içinde tekil; aynı türlerde nokta geometri → `obstacle` (`radius_m` 1.0, ad `Z-…`). `poi`: `entry_point`, `gate` nokta geometrileri, `properties {kind:'poi', name: 'Z-…', label: zone.kind}`.
  - `public.ops_dispatch_robot_mission(p_request_id uuid, p_robot_id uuid, p_tree_radius_m real default 0.5, p_angle_deg real default null) returns uuid`: sıra: `assert_not_demo`; `service_request_for_ops` + `for update`; talep `scheduled` değilse `invalid_status`; hizmetin `operation_kind` `mowing` değilse `invalid_input`/`service_type`; robot yok, başka org, pasif ya da modeli hizmete bağlı değilse `invalid_input`/`robot`; `p_tree_radius_m` 0.1–3 dışı `invalid_input`/`tree_radius`; `p_angle_deg` 0–360 dışı `invalid_input`/`angle_deg`; onaylı sınır yoksa `invalid_input`/`boundary`; etkin ağaçlardan biri konumsuzsa `invalid_input`/`tree_positions`; açık görevli robot `invalid_input`/`robot_busy`; açık görevli talep `invalid_input`/`request_busy` (kısmi indeks ihlali de `unique_violation` yakalanıp aynı hatalara çevrilir). `mission` = `{"type":"coverage","area": number,"params": {}}` + `angle_deg` verildiyse. Olay `dispatched`, denetim `robot_mission.dispatch`, `robot_broadcast(robot, 'order_available', {order_id})`.
  - `public.ops_robot_command(p_mission_id uuid, p_action public.robot_action) returns uuid` (komut id = `action_id`): `require_ops`; görev açık değilse `invalid_status`; satır + olay `command` + `robot_broadcast(robot, 'instant_action', <instant_action mesajı>)`; denetim `robot_mission.command`.
  - `private.robot_order_message(m public.robot_mission) returns jsonb`: `{"schema":"orchados.robot/1","robot_id","ts","order_id","order_update","site","mission","issued_at"}`.
  - Tetikleyici `service_request_abort_robot_mission`: `service_request.status` `cancelled`'a geçince açık görev için `abort` komutu (requested_by null) ve yayın.

- [ ] **Step 1: Failing pgTAP** `87_robot_dispatch.test.sql`: dosya kendi verisini kurar (postgres rolünde: dikdörtgen parsel + onaylı sınır + 2 slot/ağaç + 1 `no_go` çokgen + 1 `entry_point` noktası + `scheduled` `weed_mowing` talebi ve `mowing` oturumu; seed ops org'u; seed robotu). Testler:
  - `dispatch_returns_mission_with_site`: dönen id'nin `site->'features'` sayısı `1 + 2 + 1 + 1 = 5`; ilk özellik `kind='area'`, `name` = talep numarası; obstacle `radius_m = 0.5`; mission `type='coverage'`, `area` = talep numarası.
  - `site_has_no_parcel_name`: `site::text` parsel adını içermez.
  - hata yolları her biri `error_of` ile: `invalid_status` (talep `requested`), `service_type`, `robot` (pasif robot), `tree_radius` (`5`), `angle_deg` (`400`), `boundary` (sınır onaysız), `tree_positions` (bir ağacın slotu konumsuz).
  - `second_dispatch_same_robot_rejected` → `robot_busy`; `second_dispatch_same_request_rejected` (ikinci bir robot kaydedip) → `request_busy`.
  - `site_is_immutable`: `update robot_mission set site = '{}'` → hata.
  - `field_staff_cannot_dispatch` → 42501; `field_staff_can_read_mission` → 1 satır; `owner_cannot_read_mission` → 0 satır.
  - `command_requires_open_mission`: görev `done` yapılınca `ops_robot_command` → `invalid_status`.
  - `cancel_with_open_mission_enqueues_abort` (Review Focus 2): `ops_cancel_service_request` sonrası `robot_mission_command` içinde `action='abort'`, `status='pending'` 1 satır.
- [ ] **Step 2:** `pnpm db:reset && pnpm db:test` → 87 FAIL.
- [ ] **Step 3:** Migration'ı yaz.
- [ ] **Step 4:** `pnpm db:test` → PASS.
- [ ] **Step 5:** `pnpm web:typegen`; veri-modeli.md'ye tabloları ve gönderme kurallarını ekle.
- [ ] **Step 6:** Commit: `feat(db): robot mission dispatch, site generation and commands`.

### Task 4: Robot RPC'leri

**Files:**
- Create: `supabase/migrations/20261202120150_robot_rpc.sql`
- Create: `supabase/tests/88_robot_rpc.test.sql`

**Interfaces:**
- Consumes: Görev 2–3.
- Produces (SQL):
  - `public.robot_track_chunk(mission_id uuid, chunk_seq int check (chunk_seq >= 0), org_id, robot_id, points jsonb not null, created_at, primary key (mission_id, chunk_seq))`; ekleme-yalnız; RLS select `ops`/`field_staff`.
  - `public.robot_state(robot_id uuid pk, org_id, mission_id uuid null, seq bigint not null, mission_state text not null, state jsonb not null, reported_at timestamptz not null, received_at timestamptz not null default now())`; RLS select `ops`/`field_staff`.
  - Hepsi `private.robot_for_caller()` ile başlar, `assert_not_demo` çağırır, görev o robota ait değilse `'not_found'`:
    - `public.robot_fetch_order() returns jsonb`: `{"order": robot_order_message | null, "commands": [instant_action mesajları, status='pending', requested_at sırasıyla]}`. Açık görev yoksa ama bekleyen komut yoksa `{"order": null, "commands": []}`.
    - `public.robot_ack_order(p_ack jsonb) returns void`: görev `dispatched` olmalı (değilse ve aynı kararsa sessizce dön: idempotent; farklıysa `invalid_status`). `accepted=true` → `accepted`, `accepted_at`, `work_width_m` (0 < w ≤ 5, aksi `invalid_input`/`work_width_m`); `false` → `rejected`, `reason`, `finished_at`. Olay `ack` ya da `rejected`.
    - `public.robot_report_state(p_state jsonb) returns void`: `schema`, `seq` (tamsayı), `mission_state` (protokol kümesi) doğrulanır (`invalid_input`/`state`). `robot_state.seq >= p_state.seq` ise hiçbir şey (Review Focus 3). Değilse upsert. `order_id` açık göreve aitse ve `mission_state` öncekinden farklıysa olay `state` ve görev durumu: `starting|running|charging` → `running`, `paused` → `paused` (yalnız açık görevde; `done|failed|aborted` durumu kapatmaz, kapatan `finish`).
    - `public.robot_append_track(p_chunk jsonb) returns void`: en fazla 600 nokta; her nokta `[t (epoch s, number), lat (-90..90), lon (-180..180), work (boolean)]`; aksi `invalid_input`/`track`. Aynı `(mission, chunk_seq)` varsa sessizce dön. Görev kapalıysa da kabul edilir (çevrimdışı tampon). Ekledikten sonra `private.robot_try_coverage(mission_id)` (Görev 5'te tanımlanır; bu görevde boş gövdeli, `null` dönen bir saplama olarak yaz).
    - `public.robot_ack_action(p_result jsonb) returns void`: komut `pending` değilse sessizce dön. `ok` → `ok`/`failed`, `message`, `resolved_at`; olay `command_result`.
    - `public.robot_finish_order(p_result jsonb) returns void`: `outcome in ('done','failed','aborted')`, `last_chunk_seq >= -1` (iz yoksa `-1`). Görev zaten kapalıysa ve aynı sonuçsa sessizce dön. Durum, `reason` (= `message`), `last_chunk_seq`, `finished_at`; olay `finished`; ardından `private.robot_try_coverage`.
  - `robot_*` fonksiyonlarına `grant execute ... to authenticated` (yetki fonksiyon içinde).

- [ ] **Step 1: Failing pgTAP** `88_robot_rpc.test.sql` (Görev 3'teki kurulumu tekrar eden bir `pg_temp.setup()` + ops olarak gönderme):
  - `fetch_returns_order`: robot olarak `robot_fetch_order()->'order'->>'order_id'` = görev id; `->'order'->>'schema'` = `orchados.robot/1`.
  - `other_user_cannot_fetch`: owner olarak → 42501.
  - `ack_accepts_and_stores_width`: `accepted=true, work_width_m=0.3` → görev `accepted`, `work_width_m = 0.3`; aynı ack tekrar → hata yok.
  - `ack_reject_closes_mission`: ayrı görevde `accepted=false, reason='site_invalid'` → `rejected`, `finished_at` dolu, robot yeniden gönderilebilir.
  - `state_running_moves_mission`: `seq=1, mission_state='running'` → görev `running`, `robot_state.seq = 1`, olay `state` 1 satır.
  - `stale_state_is_ignored`: sonra `seq=1, mission_state='paused'` → görev hâlâ `running`, `robot_state.mission_state = 'running'`.
  - `invalid_state_rejected`: `mission_state='flying'` → `invalid_input / state`.
  - `duplicate_chunk_is_ignored`: aynı `chunk_seq=0` iki kez → 1 satır; 601 noktalı parça → `invalid_input / track`.
  - `fetch_returns_pending_commands`: ops `pause` → `robot_fetch_order()->'commands'` uzunluğu 1, `action='pause'`; `robot_ack_action(ok=true)` → komut `ok`; `duplicate_action_result_is_ignored`: ikinci `ok=false` → hâlâ `ok`.
  - `finish_closes_and_is_idempotent`: `outcome='done', last_chunk_seq=0` → `done`, `finished_at` dolu; tekrar → hata yok.
  - `robot_cannot_touch_other_robots_mission`: ikinci robot kullanıcısı olarak aynı `order_id` ile `robot_report_state` → olay yazılmaz (`order_id` başka robota ait: durum robotun kendi satırına yazılır, görev değişmez) ve `robot_append_track` → `not_found`.
- [ ] **Step 2:** `pnpm db:reset && pnpm db:test` → 88 FAIL.
- [ ] **Step 3:** Fonksiyonları ve tabloları yaz.
- [ ] **Step 4:** `pnpm db:test` → PASS; `pnpm web:typegen`.
- [ ] **Step 5:** Commit: `feat(db): robot RPCs for orders, state, track, commands and results`.

### Task 5: Kapsama (`coverage-v1`) ve sahibe gösterim

**Files:**
- Create: `supabase/migrations/20261202120200_robot_coverage.sql`
- Create: `supabase/tests/89_robot_coverage.test.sql`
- Modify: `docs/veri-modeli.md`

**Interfaces:**
- Consumes: Görev 3–4 (`robot_mission.site`, `robot_track_chunk`, `work_width_m`, `last_chunk_seq`).
- Produces (SQL):
  - `public.robot_mission_coverage(id uuid pk, org_id, mission_id uuid not null, method_version text not null, params jsonb not null, params_hash text not null, covered_geom extensions.geometry(MultiPolygon, 4326) not null, mowable_area_m2 double precision not null, covered_area_m2 double precision not null, ratio double precision not null check (ratio between 0 and 1), computed_at timestamptz not null default now(), unique (mission_id, method_version, params_hash))`; ekleme-yalnız; RLS select `ops`/`field_staff`.
  - `private.utm_srid(p_geom extensions.geometry) returns int immutable`: ağırlık merkezinin boylamından `32600 + floor((lon + 180) / 6) + 1` (kuzey yarıküre; güneyde `32700 + …`).
  - `private.compute_mission_coverage(p_mission_id uuid, p_max_gap_s real default 5) returns uuid`: iz eksikse (`last_chunk_seq` boş ya da `0..last_chunk_seq` parçalarından biri yok) `null`. Algoritma (spec §5.6):
    1. Parçaları `chunk_seq`, nokta sırasıyla aç; ardışık iki noktanın ikisi de `work` ve `t` farkı `0 < dt <= p_max_gap_s` ise bir segment.
    2. Segmentleri UTM'e dönüştür, `st_buffer(seg, work_width_m / 2)` (yuvarlak uç) birleşimi = biçilen.
    3. Biçilebilir = `site`'taki `area` − (`obstacle` daireleri `radius_m` ile + `keepout` çokgenleri), hepsi `site` anlık görüntüsünden (`st_geomfromgeojson`), canlı tablolardan değil.
    4. `ratio = area(biçilen ∩ biçilebilir) / area(biçilebilir)`; `covered_geom` = `st_multi(st_transform(biçilen ∩ biçilebilir, 4326))`.
    5. `params = {work_width_m, max_gap_s, tree_radius_m}` (ağaç yarıçapı sitedeki ilk `obstacle`'dan; yoksa `null`), `params_hash = md5(params::text)`. Aynı üçlü varsa mevcut id döner (yeni satır yok).
  - `private.robot_try_coverage(p_mission_id uuid) returns uuid`: Görev 4'teki saplamanın gerçek hali; görev kapalı değilse `null`, aksi halde `compute_mission_coverage`.
  - `public.service_request.owner_coverage_id uuid references public.robot_mission_coverage` (sütun grant'ı yok; sahip yalnız RPC'den okur).
  - `public.ops_complete_service_request(p_id uuid, p_done_on date, p_note text, p_performer public.performer_kind default null, p_owner_coverage_id uuid default null) returns void`: mevcut fonksiyonu `drop function public.ops_complete_service_request(uuid, date, text, public.performer_kind)` + yeniden oluştur; gövde aynen + `p_owner_coverage_id` verilmişse: kapsama bu talebin son `done` görevine ait, etkin yapan `robot`; aksi `invalid_input`/`owner_coverage`. Talebe yazılır; denetim ayrıntısına `owner_coverage_id` eklenir.
  - `public.ops_service_coverage(p_request_id uuid) returns table (mission_id uuid, coverage_id uuid, ratio double precision, mowable_area_m2 double precision, covered_area_m2 double precision, covered_geojson jsonb, can_show_owner boolean)`: `service_request_for_ops`; talebin son `done` görevi ve onun en yeni kapsaması; satır yoksa boş. `can_show_owner` = kapsama var.
  - `public.owner_service_coverage(p_request_id uuid) returns table (ratio double precision, covered_geojson jsonb, boundary_geojson jsonb)`: çağıranın parsele erişimi var (`authz` parsel erişim yardımcıları; demo kullanıcıları dahil okunabilir), talep `done` ve `owner_coverage_id` dolu; aksi boş. Robot, görev, parametre döndürmez.

- [ ] **Step 1: Failing pgTAP** `89_robot_coverage.test.sql`. Kurulum: Görev 3 düzeninde 20 × 10 m dikdörtgen parsel (yaklaşık 37.06 N, 37.38 E), ağaçsız; gönderme, ack (`work_width_m = 1.0`). İzler test içinde, yerel metre → derece dönüşümüyle (`pg_temp.ll(x, y)`) üretilir:
  - `full_sweep_covers_parcel`: y = 0.5, 1.5, …, 9.5 boyunca x 0→20 şeritler, noktalar 0,5 m arayla, `dt = 1` → `ratio >= 0.97`.
  - `half_sweep_covers_half`: yalnız y ≤ 4.5 şeritleri → `ratio between 0.45 and 0.55`.
  - `gap_breaks_segment`: tam tarama, ama her şeridin ortasında `dt = 10` → oran tam taramadan küçük (`< 0.97`).
  - `non_work_points_ignored`: tam tarama, tüm noktalar `work=false` → `ratio = 0`.
  - `trees_reduce_mowable_area`: aynı parsel + 2 ağaç (`radius_m = 0.5`) → `mowable_area_m2` ≈ `200 - 2π·0.25` (± 0,5).
  - `incomplete_track_yields_no_coverage`: `last_chunk_seq = 1` ama yalnız parça 0 var → `robot_mission_coverage` boş; parça 1 gelince 1 satır (`robot_append_track` tetikler).
  - `recompute_is_idempotent`: `compute_mission_coverage` iki kez → aynı id, 1 satır.
  - `coverage_uses_site_snapshot_not_live_boundary` (Review Focus 5): gönderimden sonra sınırın yeni onaylı sürümü (2 katı alan) eklenir → `mowable_area_m2` ≈ 200.
  - `complete_with_owner_coverage`: `ops_complete_service_request(…, 'robot', <coverage>)` → talepte `owner_coverage_id` dolu; `owner_service_coverage` sahip için 1 satır, `ratio` aynı.
  - `complete_with_crew_cannot_show`: `p_performer = 'crew'` + kapsama → `invalid_input / owner_coverage`.
  - `owner_sees_nothing_without_choice`: kapsama verilmeden tamamlanınca `owner_service_coverage` boş.
  - `owner_cannot_read_coverage_table`: owner olarak `select count(*) from public.robot_mission_coverage` → 0.
  - Mevcut `ops_complete_service_request` çağrıları (75_service_layer, 77_robot_fleet) dört parametreyle çalışmaya devam eder (dosyaları değiştirmeden `pnpm db:test` geçer).
- [ ] **Step 2:** `pnpm db:reset && pnpm db:test` → 89 FAIL.
- [ ] **Step 3:** Migration'ı yaz.
- [ ] **Step 4:** `pnpm db:test` → PASS (tüm dosyalar); `pnpm web:typegen`.
- [ ] **Step 5:** veri-modeli.md'ye kapsama ve sahibe gösterim kuralını ekle.
- [ ] **Step 6:** Commit: `feat(db): coverage-v1 from robot track and ops-gated owner coverage`.

### Task 6: Simülasyon fikstürü ve saha vektörü

**Files:**
- Create: `supabase/testing/robot.sql`
- Modify: `package.json` (kök; `"db:robot-sim"` betiği)
- Modify: `docs/robot-protocol/v1/vectors/valid/order.json`, `SHA256SUMS`
- Create: `apps/web/tests/integration/robot-fixture.test.ts`

**Interfaces:**
- Produces (SQL, yalnız `testing` şeması, migration'a girmez):
  - `testing.seed_robot_sim() returns jsonb`: tekrar çağrılırsa önce `testing.purge_robot_sim()`. Sabit kimlikler: parsel `c0000000-0000-4000-8000-0000000000f1`, ad `Robot sim`, seed ops org'u, `owner@example.com` sahip erişimi; köken (lat `37.0600000`, lon `37.3800000`); sınır 20 × 15 m dikdörtgen (köşe kökende, doğu ve kuzey), onaylı; 6 slot `S1-1..S1-3`, `S2-1..S2-3`, yerel (x, y) = (4,4),(10,4),(16,4),(4,11),(10,11),(16,11) m, her birinde etkin ağaç; `no_go` bölgesi 13–15 × 6.5–8.5 m kare, ad `Z-nogo`; `entry_point` (1, 1) m, ad `Z-entry`; `scheduled` `weed_mowing` talebi, numara `H-2026-900001`, tutar 0'dan büyük, `mowing` oturumu. Dönüş: `{"parcel_id","request_id","session_id","robot_id","datum":{"lat","lon"}}` (`datum` = entry_point).
  - `testing.purge_robot_sim() returns void`: fikstürün parsel, talep, görev ve robot görev verilerini siler (seed robotunu değil).
  - `grant execute ... to service_role`.
- Produces (betik): `"db:robot-sim": "docker exec -i supabase_db_orchados psql -U postgres -d postgres -q -v ON_ERROR_STOP=1 -c \"select testing.seed_robot_sim()\""`.

- [ ] **Step 1: Failing integration test** `robot-fixture.test.ts` (`tests/integration/fixtures.ts`'teki `serviceClient()` ve `signIn("ops")`):
  - `it("seeds the robot sim parcel")`: `serviceClient().schema("testing").rpc("seed_robot_sim")` → `request_id` dolu; ops olarak talep `scheduled`.
  - `it("dispatch produces the order vector's site")`: ops `ops_dispatch_robot_mission({p_request_id, p_robot_id})` → görevin `site`'ı `docs/robot-protocol/v1/vectors/valid/order.json`'daki `site` ile derin eşit.
  - `afterAll`: `purge_robot_sim`.
- [ ] **Step 2:** `pnpm db:reset && pnpm --filter web test:integration -- robot-fixture` → FAIL.
- [ ] **Step 3:** `robot.sql`'i yaz; betiği ekle. Testin ikinci adımını geçirmek için gönderimin ürettiği `site`'ı `order.json`'a yaz (bir kez, elle: `jq`), `SHA256SUMS`'ı yeniden üret.
- [ ] **Step 4:** Aynı komut → PASS; `pnpm --filter web exec vitest run src/lib/robots/protocol.test.ts` → PASS.
- [ ] **Step 5:** Commit: `test(db): robot sim fixture and generated site vector`.

### Task 7: Sahte robot ve uçtan uca entegrasyon (Realtime dahil)

**Files:**
- Create: `apps/web/tests/support/fake-robot.ts`
- Create: `apps/web/tests/integration/robot-bridge.test.ts`

**Interfaces:**
- Consumes: Görev 1 (`protocol.ts`), 2–6.
- Produces (TS):
  - `class FakeRobot { constructor(opts: { email: string; password: string; workWidthM?: number /*1.0*/; live?: boolean /*true*/ }); start(): Promise<void>; stop(): Promise<void>; runNextOrder(opts?: { coverFraction?: number /*1*/; pauseAfterPoints?: number }): Promise<{ orderId: string; outcome: "done" | "aborted" }>; liveStatesSent: number; commandsReceived: RobotAction[] }`.
  - Davranış: `supabase-js` ile oturum açar; `live` ise `robot:<id>` kanalına `private: true` ile katılır (`supabase.realtime.setAuth(token)`), `instant_action` ve `order_available` dinler. `runNextOrder`: `robot_fetch_order` → `robot_ack_order(accepted, work_width_m)` → saha `area` çokgeninde `workWidthM * 0.8` aralıklı yılankavi yol (y ekseninde, `coverFraction` kadarını), 0,5 m aralıklı noktalar, `t` 1 s artar; noktanın `obstacle` dairesi ya da `keepout` içindeyse `work=false`. Her 20 noktada bir `state` (`seq` artan) canlı yayın, her 60 noktada `robot_append_track`. Komutlar hem canlıdan hem her parçadan sonra `robot_fetch_order().commands`'tan okunur: `pause` → `robot_report_state(paused)` ve `resume` gelene kadar bekler; `abort` → `robot_finish_order(aborted)`. Sonda `robot_finish_order(done, last_chunk_seq)`.
- [ ] **Step 1: Failing test** `robot-bridge.test.ts` (fikstür `beforeAll`, `purge` `afterAll`; ops ve owner `signIn`):
  - `it("robot receives order via realtime nudge and completes")`: ops dispatch; `FakeRobot` (`robot@example.com`) `runNextOrder()` → `outcome = "done"`; ops `ops_service_coverage` → `ratio >= 0.9`.
  - `it("ops sees live state on the robot channel")`: ops istemcisi `robot:<id>` kanalına katılır; görev sırasında en az 3 `state` olayı alır; owner istemcisi aynı kanala katılmaya çalışır → `CHANNEL_ERROR` ya da hiç olay almaz (5 s).
  - `it("pause and resume reach the robot within 2 s over realtime")`: `pauseAfterPoints: 100`; ops `ops_robot_command(pause)` → robotun `commandsReceived` 2 s içinde `pause` içerir; `robot_state.mission_state = 'paused'`; ops `resume` → görev `done`.
  - `it("commands reach the robot without realtime")`: `live: false`; `pause` komutu robota bir sonraki `robot_fetch_order`'da ulaşır (en fazla 15 s; testte parça başına sorgu olduğundan < 2 s).
  - `it("owner sees coverage only after ops chooses to show it")`: tamamlamadan önce `owner_service_coverage` boş; ops `ops_complete_service_request(…, p_owner_coverage_id)` → owner için 1 satır.
- [ ] **Step 2:** `pnpm db:reset && pnpm --filter web test:integration -- robot-bridge` → FAIL.
- [ ] **Step 3:** `fake-robot.ts`'i yaz.
- [ ] **Step 4:** Aynı komut → PASS. Realtime testleri geçmiyorsa (özel kanal reddi, `realtime.send` yok) **dur ve raporla** (spec §6 yedek yolu sahibe sorulur).
- [ ] **Step 5:** Commit: `test(web): fake robot and end-to-end bridge integration over RPC and Realtime`.

### Task 8: Operasyon: Robotlar sayfası

**Files:**
- Create: `apps/web/src/app/operasyon/robotlar/page.tsx`, `apps/web/src/app/operasyon/robotlar/actions.ts`
- Create: `apps/web/src/lib/robots/data.ts`, `apps/web/src/lib/i18n/messages/ops-robots.ts`
- Modify: `apps/web/src/components/operations/ops-nav.tsx` (`B.groupField` grubuna hizmetlerin yanına "Robotlar"), `apps/web/src/lib/operations/urls.ts` (`opsHref.robots()`)
- Test: `apps/web/tests/integration/ops-robots.test.ts`, `apps/web/src/lib/robots/data.test.ts`

**Interfaces:**
- Produces: `listRobots(supabase: Client): Promise<RobotRow[]>` (`RobotRow = { id; name; modelName; active; lastSeenAt: string|null; missionState: MissionState|null; missionId: string|null }`, `robot` + `robot_model` + `robot_state` birleşimi); `registerRobotAction(prev: BoFormState, form: FormData): Promise<BoFormState>` (alanlar `email`, `name`, `robot_model_id`, `manufacturer`, `serial_number`); `setRobotActiveAction(prev, form)` (`robot_id`, `active`). Hata metinleri `ops-robots.ts`'te `errors: Record<"email"|"email_in_use"|"robot_model"|"generic", string>`. Ayrıca `isStale(lastSeenAt: string|null, now: Date): boolean` (60 s'den eski → `true`).
- [ ] **Step 1: Failing tests:** `data.test.ts`: `isStale(null) === true`, 30 s önce → `false`, 90 s önce → `true`. `ops-robots.test.ts` (`ops-services.test.ts` düzeninde mock'lar): kayıt formu yeni bir kullanıcıyla robot oluşturur; bilinmeyen e-posta `errors.email` döner; `setRobotActiveAction` pasif yapar; `listRobots` seed robotunu içerir.
- [ ] **Step 2:** `pnpm --filter web exec vitest run src/lib/robots/data.test.ts` ve `pnpm --filter web test:integration -- ops-robots` → FAIL.
- [ ] **Step 3:** Sayfa (tablo: ad, model, etkin, son görülme ve "bağlantı yok" rozeti `isStale` ile, son durum), kayıt formu (`ActionForm`), etkin/pasif düğmesi; menü öğesi.
- [ ] **Step 4:** Testler → PASS; `pnpm web:lint`.
- [ ] **Step 5:** Commit: `feat(web): ops robots page with registration`.

### Task 9: Operasyon: talepte "Robota gönder", canlı kart ve komutlar

**Files:**
- Modify: `apps/web/src/app/operasyon/hizmet/[id]/page.tsx` (sol sütuna "Robot görevi" paneli; aside'a gönderme formu), `apps/web/src/app/operasyon/hizmet/actions.ts` (`dispatchRobotAction`, `robotCommandAction`)
- Modify: `apps/web/src/lib/operations/services.ts` (`parseDispatch`), `apps/web/src/lib/robots/data.ts` (`getRequestMission`)
- Create: `apps/web/src/components/robots/robot-live-card.tsx` (client), `apps/web/src/components/robots/use-robot-channel.ts`, `apps/web/src/components/robots/robot-mission-map.tsx`
- Modify: `apps/web/src/components/office/inventory-map.tsx` (isteğe bağlı `coverage?: GeoJSON Polygon|MultiPolygon` ve `robot?: LatLon` kaplamaları; mevcut kullanımlar değişmez)
- Modify: `apps/web/src/lib/i18n/messages/ops-robots.ts`
- Test: `apps/web/src/lib/operations/services.test.ts` (varsa genişlet), `apps/web/src/components/robots/robot-live-card.test.tsx`, `apps/web/tests/integration/ops-robot-dispatch.test.ts`

**Interfaces:**
- Consumes: Görev 1 `parseRobotState`, `progressPercent`; Görev 3 RPC'leri; Görev 8 `listRobots`, `isStale`.
- Produces:
  - `parseDispatch(form: FormReader): ParseResult<{ robotId: string; treeRadiusM: number; angleDeg: number|null }>` (yarıçap boşsa `0.5`, 0.1–3 dışı hata `tree_radius`; açı boşsa `null`, 0–360 dışı `angle_deg`).
  - `getRequestMission(supabase, requestId): Promise<{ mission: { id; status; robotId; robotName; site: FeatureCollection; dispatchedAt; finishedAt; reason } | null; lastState: RobotState | null; track: LatLon[]; commands: { id; action; status; requestedAt }[] }>` (son görev; iz parçalarından birleştirilmiş).
  - `useRobotChannel(robotId: string | null): { state: RobotState | null; connected: boolean }` (tarayıcı istemcisi, `private: true`, `state` olayı; bağlantı yoksa `connected=false`).
  - `<RobotLiveCard mission initialState initialTrack commands />`: durum etiketi, ilerleme yüzdesi, batarya, son görülme; harita (`RobotMissionMap`: sınır, ağaçlar, geçilmez bölgeler `site`'tan, iz + canlı konum); Duraklat/Sürdür/İptal düğmeleri (duruma göre etkin: `running|charging` → Duraklat, `paused` → Sürdür, açıkken İptal); komut 15 s içinde `ok` olmazsa "Robota ulaşmadı" uyarısı (sayfa `router.refresh()` ile her 5 s komut durumunu yeniler, yalnız bekleyen komut varken).
  - Hata kodları → metin: `robot`, `robot_busy`, `request_busy`, `boundary`, `tree_positions`, `tree_radius`, `angle_deg`, `invalid_status`.
- [ ] **Step 1: Failing tests:**
  - `parseDispatch`: boş yarıçap → `0.5`; `"5"` → hata `tree_radius`; `"400"` açı → hata `angle_deg`.
  - `robot-live-card.test.tsx` (`renderToStaticMarkup`): `paused` durumda Sürdür düğmesi var, Duraklat yok; `running` tersi; `done` hiç komut düğmesi yok; ilerleme `25 %` metni (`index 5, total 20`).
  - `ops-robot-dispatch.test.ts`: fikstürle `dispatchRobotAction` görev oluşturur ve talep sayfasına yönlendirir; ikinci kez `robot_busy` metnini döner; `robotCommandAction(pause)` komut satırı oluşturur.
- [ ] **Step 2:** Testleri koş → FAIL.
- [ ] **Step 3:** Uygula. Gönderme formu yalnız talep `scheduled`, hizmet biçme ve açık görev yokken görünür; robot listesi etkin ve hizmete uygun modeller.
- [ ] **Step 4:** Testler → PASS; `pnpm web:lint`.
- [ ] **Step 5:** Commit: `feat(web): dispatch to robot, live mission card and commands`.

### Task 10: Kapsama: "Tamamla" kutusu, sahip görünümü, e2e

**Files:**
- Modify: `apps/web/src/app/operasyon/hizmet/[id]/page.tsx` (kapsama paneli; tamamla formuna kutu), `apps/web/src/app/operasyon/hizmet/actions.ts` (`completeServiceAction` → `p_owner_coverage_id`), `apps/web/src/lib/operations/services.ts` (`parseComplete` genişler)
- Modify: `apps/web/src/app/portal/hizmetler/[id]/page.tsx` (kanıt bölümünün yanına "Biçilen alan" bölümü), `apps/web/src/lib/services/data.ts` (`getOwnerCoverage`), `apps/web/src/lib/i18n/messages/services.ts`, `apps/web/src/lib/i18n/messages/ops-services.ts`
- Create: `apps/web/tests/e2e/robot-mowing.spec.ts`
- Test: `apps/web/src/lib/operations/services.test.ts`, `apps/web/tests/integration/ops-services.test.ts` (genişlet)

**Interfaces:**
- Consumes: Görev 5 `ops_service_coverage`, `owner_service_coverage`, `ops_complete_service_request(p_owner_coverage_id)`; Görev 7 `FakeRobot`; Görev 9 `RobotMissionMap`.
- Produces: `parseComplete` sonucu `{ doneOn; note; performer; ownerCoverageId: string|null }` (form alanı `show_coverage` = `"on"` ve gizli `coverage_id`; `performer === "crew"` iken `null`); `getOwnerCoverage(supabase, requestId): Promise<{ ratio: number; covered: GeoJSON; boundary: GeoJSON } | null>`; sahip metni `coverageTitle: "Biçilen alan"`, `coverageRatio: (pct: number) => \`Biçilen alan: %${pct}\``.
- Kutu kuralı (spec §5.8): kapsama varsa ve seçili yapan `robot` ise varsayılan işaretli; kapsama yoksa kutu gösterilmez; `crew` seçilince istemci tarafında devre dışı (sunucu yine `parseComplete` ile `null` yapar).
- [ ] **Step 1: Failing tests:**
  - `parseComplete`: `performer=robot, show_coverage=on, coverage_id=<uuid>` → `ownerCoverageId=<uuid>`; `performer=crew` + aynı alanlar → `null`; `show_coverage` yok → `null`.
  - `ops-services.test.ts`: kapsamalı tamamla → talepte `owner_coverage_id` dolu; kapsamasız → boş.
  - `robot-mowing.spec.ts` (Playwright; `service-mowing.spec.ts` sabitleri; `beforeAll` `seed_robot_sim`, `FakeRobot` arka planda): `test("ops dispatches to robot, watches it, completes with coverage; owner sees coverage")`: ops talep sayfasında robotu seçip gönderir → canlı kartta durum "Çalışıyor" görünür → Duraklat → "Duraklatıldı" → Sürdür → "Bitti" ve kapsama yüzdesi görünür → Tamamla (kutu işaretli) → sahip olarak talep sayfasında "Biçilen alan: %" metni ve harita (`testId robot-coverage-map`) görünür; sahip sayfasında robot adı (`MARABA-I sim`) **görünmez**.
  - Aynı spec'te ikinci test: `test("owner sees no coverage when ops unchecks it")`.
- [ ] **Step 2:** Testleri koş (`pnpm --filter web exec vitest run src/lib/operations/services.test.ts`, `pnpm --filter web test:integration -- ops-services`, `pnpm web:e2e -- robot-mowing`) → FAIL.
- [ ] **Step 3:** Uygula.
- [ ] **Step 4:** Testler → PASS; `pnpm web:lint`; `pnpm web:test` tümü → PASS.
- [ ] **Step 5:** Commit: `feat(web): coverage on completion and in the owner portal`.

---

## Bölüm B: maraba

Dal: `cd /home/yusuf/repos/maraba && git switch -c feat/fleet-agent origin/main`.

### Task 11: `robot_fleet_agent` paketi, protokol modülü ve vektör kopyası

**Files:**
- Create: `ros2/src/robot_fleet_agent/{package.xml,setup.py,setup.cfg,resource/robot_fleet_agent,robot_fleet_agent/__init__.py}`
- Create: `ros2/src/robot_fleet_agent/robot_fleet_agent/protocol.py`
- Create: `ros2/src/robot_fleet_agent/protocol/v1/` (orchadOS `docs/robot-protocol/v1/`'in birebir kopyası)
- Create: `ros2/src/robot_fleet_agent/test/test_protocol.py`
- Modify: `.devcontainer/Dockerfile` (apt: `python3-websockets`), `.github/workflows/ci.yml` (unit işinin apt satırına `python3-websockets`), `scripts/ci.sh` (unit aşaması yeni paketi kapsıyorsa değişiklik yok; kapsamıyorsa ekle)

**Interfaces:**
- Produces (Python, ROS'suz):
  - `SCHEMA = "orchados.robot/1"`; `MISSION_STATES: frozenset[str]`; `ACTIONS = frozenset({"pause","resume","abort"})`.
  - `class ProtocolError(ValueError)`.
  - `parse_order(msg: dict) -> Order` (`@dataclass(frozen=True) Order: order_id: str; order_update: int; site: dict; mission: dict`), `parse_instant_action(msg: dict) -> InstantAction` (`action_id`, `order_id`, `action`), `parse_fetch(result: dict) -> tuple[Order | None, list[InstantAction]]`. Geçersizde `ProtocolError`.
  - `state_message(robot_id: str, seq: int, now_iso: str, order_id: str | None, mission_state: str, progress: dict, work: bool, position: dict | None, heading_deg: float | None, battery: dict | None, skipped: int, errors: list[str]) -> dict`; `order_ack(...)`, `action_result(...)`, `track_chunk(...)`, `order_result(...)` aynı düzende.
  - `map_runner_state(runner_state: str, order_active: bool, aborted_by_us: bool) -> tuple[str, str | None]` (protokol durumu, gerekçe): `state-map.json`'a göre; `IDLE` + `order_active` → (`aborted`, `None` if `aborted_by_us` else `"local_abort"`).
  - `PROTOCOL_DIR` (paket içindeki `protocol/v1` yolu; `setup.py` `data_files` ile kurulur).
- [ ] **Step 1: Failing tests** `test_protocol.py` (ROS'suz):
  - `test_vectors_match_sha256sums`: her dosyanın özeti `SHA256SUMS` ile aynı.
  - `test_valid_order_vector_parses` ve `test_order_vector_site_passes_maraba_validation`: `robot_missions.site.parse_site(order.site)` hata vermez, `Site.areas` 1, `circle_obstacles` 6.
  - `test_invalid_vectors_rejected` (parametrize: `instant_action.unknown_action.json`, `order.wrong_schema.json`) → `ProtocolError`.
  - `test_state_message_matches_vector_shape`: `state_message(...)` çıktısının anahtar kümesi `state.running.json`'unkine eşit.
  - `test_runner_state_map` (parametrize `state-map.json`'dan) ve `test_idle_during_order_is_local_abort_unless_ours`.
- [ ] **Step 2:** `cd ros2/src/robot_fleet_agent && python3 -m pytest test -q` → FAIL.
- [ ] **Step 3:** Paket iskeleti (robot_missions düzeni: `ament_python`, `exec_depend` `robot_missions`, `python3-websockets`, `rclpy`, `std_msgs`, `std_srvs`, `sensor_msgs`, `diagnostic_msgs`, `robot_missions_interfaces`; `test_depend` `python3-pytest`) ve `protocol.py`.
- [ ] **Step 4:** Aynı komut → PASS; `./scripts/ci.sh unit` → PASS.
- [ ] **Step 5:** Commit: `feat(fleet_agent): package, protocol v1 module and shared vectors`.

### Task 12: Ajan politikası (ROS'suz)

**Files:**
- Create: `ros2/src/robot_fleet_agent/robot_fleet_agent/agent_policy.py`
- Create: `ros2/src/robot_fleet_agent/test/test_agent_policy.py`

**Interfaces:**
- Consumes: Görev 11 `Order`, `InstantAction`, `map_runner_state`, mesaj kurucuları.
- Produces:
  - Eylemler (`@dataclass(frozen=True)`): `InstallSite(order_id: str, document: dict)`, `RestoreSite()`, `ReloadSite()`, `StartMission(mission_json: str)`, `CallRunner(action: str, action_id: str)` (`pause|resume|abort`), `SendAck(message: dict)`, `SendActionResult(message: dict)`, `SendState(message: dict, persist: bool)`, `SendChunk(message: dict)`, `SendResult(message: dict)`, `Persist()`.
  - `class AgentPolicy`:
    - `__init__(self, robot_id: str, work_width_m: float, agent_version: str, map_timeout_s: float = 30.0, report_s: float = 30.0, chunk_points: int = 60, chunk_s: float = 60.0)`.
    - Olaylar (hepsi `-> list[Action]`): `order(o: Order, now: float)`, `runner_status(status: dict, now: float)`, `supervisor(phase: str, now: float)`, `site_installed(ok: bool, message: str, now: float)`, `reload_result(ok: bool, message: str, now: float)`, `map_ready(now: float)`, `start_result(accepted: bool, message: str, now: float)`, `instant_action(a: InstantAction, now: float)`, `runner_call_result(action_id: str, ok: bool, message: str, now: float)`, `position(lat: float, lon: float, fix: str, sigma_m: float | None, heading_deg: float | None, now: float)`, `tick(now: float)`.
    - `snapshot() -> dict` / `restore(snapshot: dict) -> list[Action]` (yeniden açılış: diskteki sipariş, `seq`, `chunk_seq`, beklenen yedek).
  - Kurallar (spec §5.7): sipariş geldiğinde runner `IDLE` değilse ya da supervisor `NORMAL`/`DOCKED_IDLE` değilse → `SendAck(accepted=False, reason="busy")`; aksi `InstallSite` → (`site_installed` ok) `ReloadSite` → (`reload_result` ok) bekle `map_ready` (`map_timeout_s` aşılırsa `RestoreSite` + `ReloadSite` + ret `"map_timeout"`) → `StartMission` → (`start_result` kabul) `SendAck(accepted=True, work_width_m)`; herhangi bir adım başarısızsa `RestoreSite` + `ReloadSite` + ret (gerekçe `site_invalid`, `reload_failed`, `start_refused`). Aynı `order_id` ikinci kez gelirse eylem yok. Runner `DONE`/`FAILED` ya da sipariş sırasında `IDLE` → son parça (`SendChunk`), `SendResult(outcome, last_chunk_seq)`, `RestoreSite`, `ReloadSite`, `Persist`. `seq` her `SendState`'te artar ve `snapshot`'ta saklanır. `SendState(persist=True)` durum değişince ya da son kalıcıdan `report_s` geçince; aksi `persist=False` (canlı) görev sürerken her `tick`'te (1 Hz). İz noktası: görev açıkken her `position` olayında `[now, lat, lon, work]` (`work` = son runner durumunun `work`'ü ve durum `RUNNING`); `chunk_points` ya da `chunk_s` dolunca `SendChunk`. `restore` sonrası runner `PAUSED` gelirse yalnız `SendState(paused, persist=True)`; hiçbir zaman `CallRunner("resume")` üretmez.
- [ ] **Step 1: Failing tests** `test_agent_policy.py` (`test_runner_policy.py` üslubu, zaman float):
  - `test_order_while_runner_busy_is_rejected`, `test_order_while_supervisor_returning_is_rejected` (`RETURNING`).
  - `test_order_happy_path_installs_reloads_starts_then_acks` (eylem sırası: `InstallSite`, `ReloadSite`, (map_ready) `StartMission`, (start ok) `SendAck accepted`).
  - `test_invalid_site_restores_and_rejects` (`site_installed(False)` → `RestoreSite`, `ReloadSite`, `SendAck(reason="site_invalid")`).
  - `test_map_timeout_restores_and_rejects` (`tick(now+31)`).
  - `test_start_refused_restores_and_rejects`.
  - `test_duplicate_order_is_ignored`.
  - `test_instant_actions_map_to_runner_calls` (parametrize üç eylem) ve `test_unknown_order_action_reports_failure` (`order_id` farklı → `SendActionResult(ok=False)`).
  - `test_done_sends_last_chunk_then_result_then_restores`.
  - `test_local_abort_reports_aborted_local_abort` ve `test_our_abort_reports_aborted_without_reason`.
  - `test_track_points_only_while_running_and_work_flag` ve `test_chunk_after_60_points_or_60_seconds`.
  - `test_state_persisted_on_change_and_every_30_s_live_every_tick`.
  - `test_seq_monotonic_across_restore`.
  - `test_restart_with_paused_runner_never_resumes` (`restore(snapshot)` + `runner_status(PAUSED)` → `CallRunner` yok).
- [ ] **Step 2:** `python3 -m pytest test/test_agent_policy.py -q` → FAIL.
- [ ] **Step 3:** `agent_policy.py`'yi yaz.
- [ ] **Step 4:** → PASS; `./scripts/ci.sh unit` → PASS.
- [ ] **Step 5:** Commit: `feat(fleet_agent): ROS-free agent policy`.

### Task 13: Saha dosyası değişimi ve giden kutusu

**Files:**
- Create: `ros2/src/robot_fleet_agent/robot_fleet_agent/site_swap.py`, `ros2/src/robot_fleet_agent/robot_fleet_agent/outbox.py`
- Create: `ros2/src/robot_fleet_agent/test/test_site_swap.py`, `ros2/src/robot_fleet_agent/test/test_outbox.py`

**Interfaces:**
- Produces:
  - `class SiteSwap`: `__init__(self, site_file: str, state_dir: str)`; `install(self, order_id: str, document: dict) -> None` (`robot_missions.site.parse_site` ile doğrular → `SiteError`; mevcut dosyayı `state_dir/site.before.geojson`'a kopyalar (yoksa "yoktu" işaretini yazar), `state_dir/active_order`'a `order_id`, yeni dosyayı atomik yazar: aynı klasörde `mkstemp` + `os.replace`); `restore(self) -> None` (yedeği atomik geri koyar ya da "yoktu" ise dosyayı siler; işaretleri temizler; işaret yoksa hiçbir şey); `active_order(self) -> str | None`.
  - `class Outbox`: `__init__(self, directory: str)`; `put(self, kind: str, message: dict) -> None` (dosya `%012d-<kind>.json`, artan sayaç, atomik); `pending(self) -> list[tuple[str, str, dict]]` (yol, tür, mesaj; sırayla); `done(self, path: str) -> None`. Türler: `ack`, `state`, `chunk`, `action_result`, `result`.
- [ ] **Step 1: Failing tests:** `test_install_backs_up_and_restore_puts_back`; `test_install_without_existing_file_restore_removes`; `test_invalid_document_leaves_file_untouched`; `test_restore_after_crash_uses_marker` (yeni `SiteSwap` örneği `active_order()` döner, `restore` çalışır); `test_restore_without_marker_is_noop`; `test_outbox_preserves_order_across_instances`; `test_outbox_done_removes`; `test_outbox_survives_partial_write` (yarım `.tmp` dosyası `pending`'de görünmez).
- [ ] **Step 2:** → FAIL. **Step 3:** Yaz. **Step 4:** → PASS; `./scripts/ci.sh unit`.
- [ ] **Step 5:** Commit: `feat(fleet_agent): site swap with backup and disk outbox`.

### Task 14: Taşıyıcı: Supabase RPC ve Realtime

**Files:**
- Create: `ros2/src/robot_fleet_agent/robot_fleet_agent/transport.py`, `ros2/src/robot_fleet_agent/robot_fleet_agent/realtime.py`
- Create: `ros2/src/robot_fleet_agent/test/fake_center.py`, `ros2/src/robot_fleet_agent/test/test_transport.py`

**Interfaces:**
- Produces:
  - `class TransportError(Exception)`: `retryable: bool`.
  - `class Transport(Protocol)`: `fetch_order() -> dict`; `ack_order(m: dict)`; `report_state(m: dict)`; `append_track(m: dict)`; `ack_action(m: dict)`; `finish_order(m: dict)`; `publish_live(m: dict) -> None` (en iyi gayret, hata yutulur); `set_live_handler(h: Callable[[str, dict], None])`; `live_connected() -> bool`; `close()`.
  - `class SupabaseTransport(Transport)`: `__init__(self, url: str, anon_key: str, email: str, password: str, robot_id: str | None = None, live: bool = True, clock: Callable[[], float] = time.time, timeout_s: float = 10.0)`. Auth: `POST {url}/auth/v1/token?grant_type=password`, yenileme `grant_type=refresh_token`; belirteç `expires_at - 120 s`'den önce yenilenir. RPC: `POST {url}/rest/v1/rpc/<ad>` gövde `{"p_ack": m}` vb. (`robot_fetch_order` gövdesiz), başlıklar `apikey`, `Authorization: Bearer`, `Content-Type: application/json`. 401 → bir kez yenile ve tekrar dene; 5xx/ağ hatası → `TransportError(retryable=True)`; 4xx → `retryable=False`. `robot_id` verilmezse ilk `fetch_order`'dan öğrenilir.
  - `class RealtimeClient` (`realtime.py`, asyncio + `websockets`, kendi iş parçacığında): `__init__(self, url, anon_key, topic: str, token: Callable[[], str], on_event: Callable[[str, dict], None])`; `start()`, `stop()`, `send(event: str, payload: dict) -> bool`, `connected: bool`, `update_token()`. Phoenix protokolü: `wss://…/realtime/v1/websocket?apikey=<anon>&vsn=1.0.0`; katılma `{"topic":"realtime:<topic>","event":"phx_join","payload":{"config":{"broadcast":{"self":false,"ack":false},"presence":{"key":""},"private":true},"access_token":<jwt>},"ref":…}`; yayın `{"event":"broadcast","payload":{"type":"broadcast","event":<e>,"payload":<p>}}`; 25 s'de bir `heartbeat` (`topic":"phoenix"`); belirteç yenilenince `{"event":"access_token","payload":{"access_token":…}}`; kopunca 1→2→4→…→30 s geri çekilmeyle yeniden bağlanır.
  - `test/fake_center.py`: `FakeCenter` (`http.server` iş parçacığında): `/auth/v1/token` (parola ve yenileme; `expires_in` ayarlanabilir), `/rest/v1/rpc/robot_*` uç noktaları bellekte bir sipariş/komut/durum modeliyle; çağrı kaydı `calls: list[tuple[str, dict, str]]` (ad, gövde, kullanılan belirteç); `fail_next(n, status)`.
- [ ] **Step 1: Failing tests** `test_transport.py` (ROS'suz; yalnız `FakeCenter`, Realtime yok, `live=False`):
  - `test_fetch_and_ack_roundtrip` (çağrı adları ve gövde anahtarları `p_ack` vb.).
  - `test_401_refreshes_once_then_retries`.
  - `test_token_refreshed_before_expiry_and_sent_to_channel` (Review Focus 1): `expires_in=180`, sahte saat 70 s ilerler → sonraki RPC yeni belirteçle; `RealtimeClient.update_token` çağrıldı (sahte `RealtimeClient` enjekte edilerek).
  - `test_5xx_is_retryable_4xx_is_not`.
  - `test_robot_id_learned_from_fetch`.
  - `test_realtime_join_message_shape` (`RealtimeClient`'ın katılma ve yayın çerçevelerini üreten saf fonksiyonları `join_frame(topic, token, ref)`, `broadcast_frame(topic, event, payload, ref)` olarak ayrılır ve test edilir).
- [ ] **Step 2:** → FAIL. **Step 3:** Yaz. **Step 4:** → PASS; `./scripts/ci.sh unit`.
- [ ] **Step 5:** Commit: `feat(fleet_agent): Supabase RPC transport and minimal Realtime client`.

### Task 15: ROS düğümü, açılış argümanı ve sahte merkezle yığın testi

**Files:**
- Create: `ros2/src/robot_fleet_agent/robot_fleet_agent/agent_node.py`
- Modify: `ros2/src/robot_fleet_agent/setup.py` (`"fleet_agent = robot_fleet_agent.agent_node:main"`)
- Modify: `ros2/src/robot_bringup/launch/robot.launch.py` (`use_fleet_agent`, vars. `"false"`; düğüm `fleet_agent`, `site_file` diğerleriyle aynı)
- Modify: `ros2/src/robot_bringup/package.xml` (`exec_depend robot_fleet_agent`)
- Create: `ros2/src/robot_sim/test/test_fleet_agent_stack.py`
- Modify: `scripts/ci.sh` (yeni dosya `nav2`/`mission` aşamasına; Nav2 ve sahaya gerek duyduğu için `mission` aşamasının `MISSION_TESTS` dizisine)
- Modify: `docs/deployment.md` (robot.env değişkenleri), `docs/missions.md` (yeni bölüm "Filo ajanı (orchadOS)")

**Interfaces:**
- Consumes: Görev 11–14.
- Produces: düğüm `fleet_agent`; parametreler `site_file` (str), `work_width_m` (0.30), `state_dir` (`~/.robot/fleet`), `poll_s` (15.0), `live` (true), `map_timeout_s` (30.0); ortam değişkenleri `ORCHADOS_SUPABASE_URL`, `ORCHADOS_SUPABASE_ANON_KEY`, `ORCHADOS_ROBOT_EMAIL`, `ORCHADOS_ROBOT_PASSWORD` (hiçbiri yoksa düğüm uyarı yazıp boşta kalır). Abonelikler: `/mission_runner/status` (latched String JSON), `/battery_supervisor/state` (latched String), `/gps/filtered` (`sensor_msgs/NavSatFix`), `/diagnostics` (`site_map_server: survey map` OK → `map_ready`). İstemciler: `/mission_runner/start` (`StartMission`), `/mission_runner/{pause,resume,abort}`, `/site_map_server/reload`, `/battery_supervisor/reload_site` (`Trigger`; 1 s içinde ayağa kalkmayan servis atlanır, web_ui'nin `reload_site` kuralı). Taşıyıcı çağrıları ve yoklama ayrı bir iş parçacığında; ROS `MultiThreadedExecutor(num_threads=2)` (web_ui düzeni); gidenler önce `Outbox`'a, sonra sırayla gönderilir, `retryable` hatada kalır.
- [ ] **Step 1: Failing test** `test_fleet_agent_stack.py` (`site_nav2_stack` fikstürü, `FakeCenter` aynı süreçte; ajan `ros2 run robot_fleet_agent fleet_agent` alt süreç olarak `live:=false` ve ortam değişkenleri `FakeCenter` adresiyle; sessiz GPS):
  - `test_order_runs_to_done_and_reports_track`: `FakeCenter`'a küçük bir sipariş (4 × 3 m alan, `test_mission_coverage` çimi; `obstacle` yok) koy → 300 s içinde `finish_order(outcome=done)`; `append_track` en az 1 parça; parçalardaki `work=true` noktaları alanın içinde; saha dosyası görev sonunda öncekine döndü.
  - `test_pause_command_pauses_runner`: görev sürerken `FakeCenter` bekleyen `pause` komutu ekler → 20 s içinde `/mission_runner/status` `PAUSED` ve `ack_action(ok=True)`.
  - `test_agent_restart_does_not_resume`: görev sürerken ajanı öldür ve yeniden başlat → durum `paused` raporlanır, 30 s boyunca runner `PAUSED` kalır.
- [ ] **Step 2:** `colcon build --symlink-install && source install/setup.bash && python3 -m pytest ros2/src/robot_sim/test/test_fleet_agent_stack.py -q` → FAIL.
- [ ] **Step 3:** Düğümü, açılış argümanını ve dokümanları yaz.
- [ ] **Step 4:** Aynı komut → PASS; `./scripts/ci.sh unit` → PASS.
- [ ] **Step 5:** Commit: `feat(fleet_agent): ROS node, launch flag and stack test against a fake center`.

### Task 16: Saha dosyasından simülatöre dönüştürücü ve ölçüm ortaklaştırma

**Files:**
- Create: `ros2/src/robot_sim/robot_sim/site_to_sim.py`
- Create: `ros2/src/robot_sim/robot_sim/coverage_truth.py`
- Modify: `ros2/src/robot_sim/setup.py` (`"site_to_sim = robot_sim.site_to_sim:main"`)
- Modify: `ros2/src/robot_sim/test/test_mission_coverage.py` (`measure`'ı `coverage_truth`'tan kullanır; davranış aynı)
- Create: `ros2/src/robot_sim/test/test_site_to_sim.py`, `ros2/src/robot_sim/test/test_coverage_truth.py`

**Interfaces:**
- Produces:
  - `site_to_sim(document: dict, datum_lat: float, datum_lon: float, keepout_circle_r: float = 0.3, keepout_grid_m: float = 0.4) -> dict` → `{"obstacle_centers": [x0, y0, …], "obstacle_radii": [r0, …]}`: `site.parse_site` ile okur; `circle_obstacles` merkezleri `site_world.to_world` ile, yarıçap aynen; `keepouts` ve `polygon_obstacles` çokgenleri `keepout_grid_m` aralıklı ızgaradaki çokgen içi noktalara `keepout_circle_r` yarıçaplı dairelerle (shapely).
  - CLI `site_to_sim <site.geojson> --datum LAT,LON [--format args|yaml]`: `args` → `-p "obstacle_centers:=[…]" -p "obstacle_radii:=[…]"` satırı; `yaml` → `sim_node` için parametre dosyası.
  - `coverage_truth.measure(track: list[tuple[float, float, bool]], lawn: shapely Polygon, cut_width: float, step: float = 0.05, exclude: Sequence[Polygon] = ()) -> tuple[float, float]` (mevcut `measure`'ın parametreli hali; `exclude` ağaç daireleri ve geçilmez bölgeler).
- [ ] **Step 1: Failing tests:** `test_tree_maps_to_world_metres` (datum'dan 10 m doğuda ağaç → `x≈10, y≈0`, 0,01 m); `test_keepout_square_becomes_circles_covering_it` (2 × 2 m kare → en az 16 daire, karenin ızgara noktalarının hepsi bir dairenin içinde); `test_args_format`; `test_measure_matches_old_values` (eski `LAWN`, `CUT_WIDTH=0.5` ve sentetik tam tarama izi → eski fonksiyonla aynı sonuç); `test_measure_excludes_trees`.
- [ ] **Step 2:** `python3 -m pytest ros2/src/robot_sim/test/test_site_to_sim.py ros2/src/robot_sim/test/test_coverage_truth.py -q` → FAIL.
- [ ] **Step 3:** Yaz; `test_mission_coverage.py`'yi yeni modüle bağla.
- [ ] **Step 4:** → PASS; `./scripts/ci.sh unit` → PASS (ROS'suz testler; shapely birim aşamasında var).
- [ ] **Step 5:** Commit: `feat(robot_sim): site-to-sim obstacle converter and shared ground-truth coverage`.

### Task 17: Gerçek Supabase'e karşı uçtan uca simülasyon

**Files:**
- Create: `ros2/src/robot_sim/test/test_fleet_e2e.py`
- Create: `scripts/fleet_e2e.sh`
- Modify: `scripts/ci.sh` (yeni aşama `fleet`: yalnız `test_fleet_e2e.py`; CI iş akışına eklenmez), `docs/missions.md` (çalıştırma)

**Interfaces:**
- Consumes: orchadOS Görev 5–6 (`seed_robot_sim`, `ops_dispatch_robot_mission`, `ops_robot_command`, `ops_service_coverage`), maraba Görev 15–16.
- Ortam: `ORCHADOS_E2E_URL`, `ORCHADOS_E2E_ANON_KEY`, `ORCHADOS_E2E_SERVICE_KEY` (yalnız yerel; `supabase status`'tan), robot ve ops kimlikleri seed'den (`robot@example.com`, `ops@example.com`, `orchados-dev`). Değişkenler yoksa test `pytest.skip` (aşama yalnız elle çalıştırıldığı için).
- [ ] **Step 1: Test** `test_fleet_e2e.py`:
  1. `POST /rest/v1/rpc/seed_robot_sim` (`Content-Profile: testing`, servis anahtarı) → kimlikler ve `datum`.
  2. Ops olarak oturum aç, `ops_dispatch_robot_mission`'ın döndürdüğü görev `site`'ını oku; `site_to_sim` ile engel parametreleri; `site_nav2_stack`'i `datum_lat/datum_lon` = fikstür `datum`, bu engeller ve sessiz GPS (`gps_wander_sigma:=0.0, gps_noise_sigma:=0.02`) ile, `use_fleet_agent:=true` ve robot ortam değişkenleriyle aç.
  3. `test_e2e_quiet_gps_coverage_close_to_truth` (kabul 1): görev `done` olana kadar bekle (zaman aşımı yığın + 3600 s); `/ground_truth`'tan iz, `coverage_truth.measure(…, lawn = alan, cut_width = 0.30, exclude = ağaç daireleri + geçilmez bölge)`; `ops_service_coverage().ratio` ile fark `<= 0.05`.
  4. `test_e2e_pause_resume_live` (kabul 2): görev sürerken `ops_robot_command(pause)` → 2 s içinde `/mission_runner/status` `PAUSED`; `resume` → sürer.
  5. `test_e2e_network_cut_60s_loses_nothing` (kabul 4): ajan sürecinin ağını 60 s kes (ajanın Supabase adresini `FAKE_DOWN` ortam değişkeniyle değiştirilebilir yapma; ya da test sırasında yerel bir TCP vekil süreci üzerinden bağlayıp vekili 60 s durdur — tercih: vekil, `test/tcp_proxy.py`); bağlantı gelince `last_chunk_seq`'e kadar tüm parçalar var ve kapsama hesaplandı.
  6. `test_e2e_restart_mid_mission` (kabul 3): ajanı öldür/yeniden başlat → `robot_state.mission_state = 'paused'`, 30 s kendiliğinden sürmez; ops `resume` → `done`, kapsama hesaplanır.
  7. `test_e2e_neo6m_wander_report` (kabul 6): aynı görev NEO-6M gezinmesiyle (`test_mission_coverage`'taki gürültü parametreleri); eşik yok, iki oranı ve gerçek kapsamayı `print` ve `--junitxml` özelliği olarak raporla.
- [ ] **Step 2:** `scripts/fleet_e2e.sh`: orchadOS yerel Supabase'in ayakta olduğunu denetler (`curl $ORCHADOS_E2E_URL/rest/v1/`), maraba'yı derler, `./scripts/ci.sh fleet` çalıştırır. Devcontainer'dan ana makinedeki Supabase'e erişim adresi (`host.docker.internal:54321`) docs/missions.md'ye yazılır.
- [ ] **Step 3:** Çalıştır: orchadOS'ta `pnpm db:start && pnpm db:reset`, maraba'da `./scripts/fleet_e2e.sh` → 1–4 ve 6 PASS, 7 raporlandı. Kabul 1 tutmazsa sayıları ve olası nedeni (iz örnekleme sıklığı, `work` bayrağı zamanlaması, konum tahmini) raporla; eşiği gevşetme.
- [ ] **Step 4:** Commit: `test(sim): end-to-end fleet run against local orchadOS`.

---

## Bölüm C: Kapanış

### Task 18: Dokümanlar ve durum

**Files (orchadOS):** `docs/plan.md` (Uygulama durumu tablosuna "Robot köprüsü (filo aşama 1, simülasyon)" satırı: PR'lar, kabul ölçümleri), `docs/robot-filo-platformu.md` (§12 Aşama 1: "simülasyonda tamam", kabul sayıları; §10.1 tablosuna yeni parçalar), `CLAUDE.md` (Veritabanı komutlarına `pnpm db:robot-sim`; örnek kullanıcılara `robot@example.com`; Migration kuralındaki "şu an" damgasını en yeni migration'a güncelle), `docs/superpowers/specs/2026-12-02-robot-koprusu-design.md` (yalnız uygulamada değişen kararlar varsa "Uygulama notları" bölümü).
**Files (maraba):** `docs/handoff.md` (Filo ajanı: kararlar, tuzaklar, ölçülen sayılar).

- [ ] **Step 1:** Dokümanları güncelle; ölçülen kabul sayılarını (oran farkı, komut gecikmesi, NEO-6M oranları) Görev 17 çıktısından yaz.
- [ ] **Step 2:** orchadOS'ta `pnpm db:test`, `pnpm web:test`, `pnpm web:lint` → PASS; maraba'da `./scripts/ci.sh unit` → PASS.
- [ ] **Step 3:** İki repoda commit: `docs: robot bridge status and measurements`.
