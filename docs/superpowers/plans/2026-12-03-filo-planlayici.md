# Filo planlayıcısı (Aşama 2): uygulama planı

Tasarım: [2026-12-03-filo-planlayici-design.md](../specs/2026-12-03-filo-planlayici-design.md) (bağlayıcı; §2 sahip, §8 tasarımcı kararları). Dal: `claude/filo-planlayici`. Her görev ayrı commit ve push; her görevden önce ilgili testler kırmızı, sonra yeşil.

## Mimari özeti

```
pg_cron (*/10) ─┐                                   ┌─ fleet_planner_claim  (girdi: robotlar, istasyonlar, talepler,
olay tetikleri ─┴─ net.http_post ─► Edge fleet-planner ─┤                   açık atamalar, work_forecast)
(görev bitti/düştü, robot pasif,     (saf TS kural motoru, ├─ workability-v1 (_shared/workability) → gün kararları
 ops taşıdı/kilitledi, ops tarihi)    _shared/planner)     └─ fleet_planner_apply (atamalar, uyarılar, kesinleştirme,
                                                                                   bildirim, gönderme, akşam duraklatma, sabah sürdürme)
```

- Kural motoru saf TypeScript, `supabase/functions/_shared/planner/` (Deno ve Vitest aynı kodu kullanır; `_shared/forecast` kalıbı). Saat parametredir: aynı girdi aynı plan.
- Hava kural motoru `apps/web/src/lib/workability/`'ten `supabase/functions/_shared/workability/`'e taşınır; web dosyaları yeniden dışa aktarır (§6).
- Gece planı ayrı bir cron değildir: 10 dakikalık her çalıştırma, yerel saat 20:00'yi geçmişse ve yarın için gece çalıştırması yoksa gece kipinde çalışır (Edge bir gün düşse bile ilk çalıştırma gece planını yapar).
- Gönderme, akşam duraklatma ve sabah sürdürme de aynı çalıştırmada, hava kararı o anda hesaplanarak yapılır: "uygunsuz" günde gönderme yolu yoktur.

## Görevler

### 1. Plan ve veri modeli belgesi
- Bu dosya; `docs/veri-modeli.md`'ye "Filo planlayıcısı" bölümü (tablolar, durumlar, RPC'ler, hata kodları).

### 2. Hava kural motorunu ortak yere taşı
- Dosyalar: `supabase/functions/_shared/workability/{engine,mud,params,rules,series,sun,time,types,windows}.ts` (göreli importlar `.ts` uzantılı). `apps/web/src/lib/workability/` aynı adlı dosyalar `export *` ile yeniden dışa aktarır; `schema.ts`, `data.ts`, `format.ts`, `jobs.ts` web'de kalır.
- Test: mevcut `apps/web/src/lib/workability/*.test.ts` değişmeden yeşil.

### 3. Kural motoru `planner-v1`
- Dosyalar: `supabase/functions/_shared/planner/{types,time,geo,engine}.ts`; testler `apps/web/src/lib/fleet-planner/engine.test.ts`.
- Arayüz: `plan(input: PlannerInput): PlannerOutput`.
  - Girdi: `now`, `mode` (`nightly` | `event`), `today`, `firstFreeDay`, istasyonlar, robotlar (model özellikleri, ana istasyon, uygunluk, açık görev), talepler (en erken ve son gün, alan, konum, model kısıtı, fiyat var mı, sınır var mı, `scheduled_date`), açık atamalar, gün kararları (parsel → gün → `suitable|risky|unsuitable|null`).
  - Çıktı: talep başına atama (robot, gün, gün sayısı, günlük dilimler, sıra, gerekçe), uyarılar, kesinleşecekler, gönderilecekler, duraklatılacak ve sürdürülecek görevler, sayılar.
- Kurallar: tasarım §5.3 (1–6), §5.4 (çok günlük iş, kendi duraklatması), batarya ve şarj yeri, istasyondan en yakın parsel önce.
- Testler: her kural ve her kabul edilemez için en az bir test (uygunsuz günde gönderme yok, sessiz plansız talep yok, kesinleşmeden yarın yok, kilitli atama değişmez, hava kararı olmayan yarın kesinleşmez).

### 4. Migration: enum değeri
- `supabase/migrations/20261208100000_fleet_planner_enum_values.sql`: `notification_template` += `service_postponed`.
- `_shared/messaging.ts`: `service_postponed` metni; `service_scheduled`'a isteğe bağlı `days` (tahmini gün sayısı). Testler: `apps/web/src/lib/notifications/messaging.test.ts`.

### 5. Migration: tablolar ve RPC'ler
- `supabase/migrations/20261208100100_fleet_planner.sql`:
  - `station`, `robot_model` özellik sütunları (MARABA-I başlangıç değerleri), `robot.home_station_id`, `fleet_planner_org` (`fleet_planner_enabled`), `plan_run`, `plan_assignment`, `plan_warning`. Hepsi `attach_demo_guard`; okuma ops ve saha personeli; doğrudan yazma yok.
  - Ops: `ops_set_fleet_planner_enabled`, `ops_save_station`, `ops_set_robot_home_station`, `ops_lock_plan_assignment`, `ops_move_plan_assignment`, `ops_set_service_quote`, `ops_run_fleet_planner`.
  - Servis rolü: `fleet_planner_orgs`, `fleet_planner_claim`, `fleet_planner_apply`, `fleet_planner_fail`.
  - `private.robot_dispatch` (ops ve planlayıcı ortak gönderme çekirdeği; `ops_dispatch_robot_mission` onu çağırır), `private.work_forecast_payload` (`work_forecast` ve planlayıcı ortak).
  - Tetikleyiciler: görev durumu (bitti, düştü, reddedildi, duraklatıldı), robot pasifleşti, talep iptal edildi, tamamlandı, ops tarihi verdi ya da değiştirdi; hepsi `private.fleet_planner_poke` ile Edge'i çağırır (Vault yoksa yalnız işaretler).
  - pg_cron `fleet-planner` `*/10 * * * *`.
  - Planlayıcı açıkken talep formu modelsiz kaydeder (`customer_request_service`).
- pgTAP `supabase/tests/96_fleet_planner.test.sql`: tablolar, yetkiler (sahip, izleyici, saha, ops, başka org, servis rolü), demo koruması, kapalı anahtarla hiçbir şeyin değişmemesi, `apply` → kesinleştirme ve tek bildirim, ertelenme mesajı, kilit, taşıma, tetikleyiciler.

### 6. Edge Function `fleet-planner`
- `supabase/functions/fleet-planner/index.ts` (ince), `_shared/planner/handler.ts` (saf; `deps.now`, `deps.fetchImpl`), `supabase/config.toml` (`verify_jwt = false`).
- Yalnız `x-orchados-cron-secret`; kullanıcı belirteci hiçbir şey açmaz, demo claim'i 403.
- Testler: `apps/web/src/lib/fleet-planner/handler.test.ts` (sahte fetch).

### 7. Sahte filo, uçtan uca
- `supabase/testing/fleet.sql`: `testing.seed_fleet_sim(p_now, p_robots, p_parcels)` (bir istasyon, 3–5 robot, 20–40 parsel, sentetik `synthetic` tahmin koşuları), `testing.purge_fleet_sim()`.
- `apps/web/tests/integration/fleet-planner.test.ts`: işleyiciyi gerçek yerel Supabase'e karşı, saati ilerleterek birkaç gün koşturur; sahte robotlar görevleri RPC'lerle kabul eder, bitirir, reddeder. Ölçülenler (konsola ve PR'a): plansız talep, son günü kaçan talep, robot doluluğu, olay sonrası yeniden planlama süresi.

### 8. Web
- `/operasyon/plan`: gün × robot çizelgesi (bugün + 14 gün), kilitle, taşı, "Neden?", uyarılar, son çalıştırma, "Şimdi planla".
- `/operasyon/plan/istasyonlar`: kayıt ve düzenleme; `/operasyon/robotlar`: ana istasyon seçimi.
- `/operasyon/ayarlar`: anahtar. Talep sayfası: planlayıcı açıkken tutar formu.
- Portal talep formu: planlayıcı açıkken model seçimi yok.
- `pnpm web:typegen`, lint, birim ve entegrasyon testleri.

### 9. Belgeler
- `docs/veri-modeli.md`, `docs/personel-kilavuzu.md` (plan ekranı, istasyonlar, anahtar), `docs/plan.md` (ilerleme), `docs/robot-filo-platformu.md` §7.2 durum, `docs/calisma-takvimi.md` (motorun yeri), `CLAUDE.md` (migration damgası, sahte filo komutu).

### 10. Bütün dal incelemesi ve PR
- Bütün testler; migration sırası yeniden denetlenir; PR "Filo planlayıcısı (Aşama 2)".
