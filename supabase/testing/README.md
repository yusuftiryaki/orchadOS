# supabase/testing — testler için veri temizliği

**Sadece yerel ve CI veritabanında.** Test ve üretim projelerine gitmez.

Ekleme-yalnız tablolar (`capture`, `asset`, `measurement`, `session_event`, `trunk_label` …) ve yayın kilidi, hiçbir API kullanıcısının (servis rolü dahil) test verisini silmesine izin vermez. Buradaki fonksiyonlar bir testin satırlarını, **sadece çağıran işlem için** tetikleyiciler kapalıyken (`session_replication_role = replica`) siler.

## Nasıl yüklenir

`supabase/config.toml` → `[db.seed] sql_paths = ["./seed.sql", "./testing/*.sql"]`. `pnpm db:reset` (ve boş bir birimde `pnpm db:start`) migration'lardan ve `seed.sql`'den sonra bu klasörü yükler. Ayrı bir komut gerekmez.

`[api] schemas`'a `testing` eklendi: web ve Python testleri fonksiyonları PostgREST'ten çağırır (`Content-Profile: testing`). Bu ayar değiştiği için mevcut bir yerel yığında bir kez `pnpm db:stop && pnpm db:start && pnpm db:reset` gerekir.

**Neden migration değil:** `deploy-db` iş akışı `supabase db push --include-all` çalıştırır; seed dosyaları `db push`'a girmez (`--include-seed` verilmedikçe). Böylece silme fonksiyonları test ve üretim projelerinde hiç bulunmaz. Migration'la eklenip `service_role` dışına kapatmak da mümkündü, ama servis rolü anahtarı sızarsa ekleme-yalnız verinin ve yayımlanmış raporların izsiz silinmesine yol açacak bir fonksiyon üretimde durmuş olurdu. CI'da (`ci-db-web`) bir adım, `supabase/migrations/` içinde `testing` şemasının yaratılmadığını denetler. `seed.sql` gibi bu klasör de **asla `db push --include-seed` ile uzak bir projeye gönderilmemeli**.

## Fonksiyonlar

| Fonksiyon | Kim | Ne siler |
| --- | --- | --- |
| `testing.purge_sessions(uuid[])` | `service_role` | Oturumlar ve onlara bağlı her şey: `session_id` sütunu olan bütün tablolar (capture, asset, ölçüm, değerlendirme, bulgu, oturum olayı, sınır, bildirim, AI satırları …), sadece bir üst kimlikle bağlı olanlar (lineage, kanıt, değerlendirme girdileri, bulgunun soruları ve cevapları, bildirimin giden mesajları) ve artık hiçbir satırın göstermediği `media` nesneleri. Parsel, yerler ve başka oturumların ağaçları kalır |
| `testing.purge_parcels(uuid[])` | `service_role` | Parseller ve altındaki her şey: `parcel_id` sütunu olan bütün tablolar (`public` ve `private`), parsel satırı, `org/<org>/parcel/<parsel>/` altındaki `media` nesneleri |
| `testing.purge_org(uuid)` | `service_role` | İşletme: önce parselleri (yukarıdaki gibi), sonra `org_id` sütunu olan bütün tablolar (üyelikler, cihazlar, düzenekler, sahip profilleri, demo kaydı `demo_org`/`demo_parcel`/`demo_session` …), işletme satırı, `media` ve `demo-media` kovalarında `org/<org>/` altındaki nesneler. Auth kullanıcıları silinmez (testler Admin API ile siler) |
| `testing.purge_billing_users(uuid[])` | `service_role` | Faturalama testlerinin müşterileri (İP12): `customer_user_id`, `user_id` ya da `subject_id` sütununda bu kimlikler olan her satır (başvuru, teklif, sipariş, ödeme, iade, profiller, rızalar, bekleyen kayıtlar, üyelik ve parsel erişimi), bunlara bağlı bahçe ayrıntıları, ödeme anlık görüntüleri ve olayları, haklarındaki denetim kayıtları. Auth kullanıcısını silmeden önce çağrılır (`customer_user_id` silmeyi engeller) |
| `testing.seed_station_network_sim(uuid, timestamptz)`, `testing.purge_station_network_sim()` | `service_role` | İstasyon ağı entegrasyon testinin (`station-network.test.ts`) sentetik org'u ("Ağ sim": iki istasyon, bir parsel, onaylı iki yol, bir robot, bir talep) ve onu silme (`network.sql`) |
| `testing.purge_fleet_sim_network()` | `service_role` | Filo simülasyonunun istasyon ağı org'u ("Filo sim ağ", `fleet-sim load --network`): satırları, `fsnet-…` Auth kullanıcıları ve hücresinin (37,3, 37,6) sentetik tahminleri (`fleet_network.sql`); `fleet-sim-network.test.ts` ve plan ekranı tarayıcı testi |
| `testing.purge_signup_attempts()` | `service_role` | Kayıt denemesi satırları (oran sınırı), kayıt testleri aynı saat içinde yeniden koşabilsin diye |
| `testing.purge_weather(text)` | `service_role` | Bir kaynağın hava verisi (İP19; varsayılan `synthetic`): hücreleri, saatlik ve günlük satırları ve normalleri. Hava tabloları genel olduğu için (org, parsel ya da oturum sütunu yok) `purge_parcels` ve `purge_org` onlara ulaşmaz. Silinen tabloları ve satır sayılarını döner |
| `testing.purge_forecast(text)` | `service_role` | Bir kaynağın hava tahmini (İP20; varsayılan `synthetic`): koşuları ve hücrelerin çekme durumu. Testler sentetik koşuyu `public.record_weather_forecast` ile yazar. Silinen tabloları ve satır sayılarını döner |
| `testing.age_signups(uuid[], integer)` | `service_role` | Silmez: bu kullanıcıların bekleyen kayıtlarını ve Auth hesaplarını verilen dakika kadar geriye alır; kayıt testleri bayat hesap bekleme süresini (30 dk) beklemeden geçer |
| `testing.legacy_signup(uuid)` | `service_role` | Silmez: bekleyen kaydın bilet özetini (`ticket_hash`) boşaltır; biletten önce yazılmış kayıt gibi görünür (PR #93 ikinci tur testleri) |
| `testing.age_phone_confirmation(uuid, integer)` | `service_role` | Silmez: hesabın telefon onay ve kod gönderim zamanlarını geriye alır; telefon, oturumdaki koddan önceki bir kodla onaylanmış gibi görünür ve Auth'un dakikada bir kod sınırı testi bekletmez |
| `testing.signup_review(uuid)` | `service_role` | Okur: bekleyen kaydın inceleme nedeni (`review_reason`) ya da `null` |
| `testing.register_demo_org(uuid, uuid[], boolean, jsonb)` | `service_role` | Silmez: bir org'u demo org'u olarak kaydeder (İP13, `docs/demo-turu.md`): `loaded_at = now()`, parseller verilen sırayla etkin `demo_parcel`; `p_enabled` ile öteki demo org'ları kapatılır. `null` parsel listesi ya da tur, org'un mevcut değerini korur. Önceden etkin olan demo org'unu (ya da null) döner; test `afterAll`'da onu parselsiz (`null`) yeniden kaydeder (`demo.sql`) |
| `testing.age_demo_sessions(uuid[], integer)` | `service_role` | Silmez: bu kullanıcıların `demo_session` satırlarını (`created_at`, `expires_at`) verilen dakika kadar geriye alır |
| `testing.purge_demo_attempts()` | `service_role` | Demo başlatma sayaçları (`demo_attempt`, oran sınırı), demo testleri aynı saat içinde yeniden koşabilsin diye |
| `testing.run_demo_housekeeping()` | `service_role` | 5 dakikalık `private.demo_housekeeping()` işini hemen çalıştırır |
| `testing.pruning_link_for(uuid)` | `service_role` | Silmez: parsele back office üretmiş gibi (`created_role = 'ops'`, üreticisiz) bir budama bağlantısı ekler ve düz belirteci bir kez döner (İP22, `pruning.sql`); usta sayfasının tarayıcı testi (`pruning-link.spec.ts`) |
| `testing.grant_org_role(text, uuid, org_role)`, `testing.revoke_org_role(text, uuid, org_role)` | `service_role` | Silmez (`revoke_org_role` yalnız o üyeliği siler): e-postası verilen yerel kullanıcıya bir org'da rol verir ve geri alır; ikisi de tekrar çağrılabilir (İP22, `pruning.sql`). Budama bağlantısı tarayıcı testi yerel ops kullanıcısını test boyunca demo org'unun ops'u yapar |
| `testing.selectable_columns(text, text[])` | `service_role` | Silmez: bir rolün verilen `public` tablolarında seçebildiği sütunlar (sütun ya da tablo yetkisi); `billing-columns` testi `BILLING_COLUMNS` ile karşılaştırır |
| `testing.age_robot_state(uuid, integer)` | `service_role` | Silmez: robotun son durumunun geliş zamanını (`robot_state.received_at`) verilen saniye kadar geriye alır; filo haritası tarayıcı testi (`fleet-map.spec.ts`) robotun sessiz kaldığını bir dakika beklemeden görür (`robot.sql`) |
| `testing.reset_to_seed()` | `postgres` (pgTAP) | Seed'de olmayan her satırı siler (aşağıda) |
| `testing.use_round_prices()` | `postgres` (pgTAP) | Silmez: seed org'una, çağıranın işlemi içinde, seed listesinin gününden geçerli yuvarlak fiyatlı yeni bir liste yayımlar (standart 12 500 / 500 000, envanter yok; `prices.sql`). Sipariş, ödeme ve çıkarma mekaniğini sınayan dosyalar (46, 48, 49) lansman fiyat listesinin revizyonlarından etkilenmez |

Üçü de silinen tabloları ve satır sayılarını döner. Tablolar sütun adıyla bulunduğu için yeni bir tablo bu dosya değişmeden kapsanır; sadece bir üst kimlikle bağlı yeni bir tablo eklenirse `_delete_children`'a yazılmalıdır (pgTAP: `27_testing_purge.test.sql`).

## pgTAP: `reset_to_seed`

`reset.sql`, yüklendiği anda (seed'den hemen sonra) `public`, `private` ve `storage.objects` tablolarındaki her satırın birincil anahtarını `testing.seed_row`'a yazar. `testing.reset_to_seed()` bunlar dışındaki bütün satırları siler. Her pgTAP dosyası `select plan(...)`'dan sonra bunu çağırır; dosya tek bir işlem olup sonunda geri alındığı için silme de geri alınır. Böylece web, işleme hattı ve AI worker testlerinin ya da `pnpm db:demo`'nun bıraktığı satırlar pgTAP sayımlarını bozmaz. Başka testlerin **değiştirdiği** seed satırları geri getirilmez; auth kullanıcılarına dokunulmaz.

## Kullananlar

- Web testleri: `apps/web/tests/local-db.ts` (`purgeParcels`, `purgeOrg`, `purgeBillingUsers`, `purgeSignupAttempts`, `ageSignups`, `registerDemoOrg`, `ageDemoSessions`, `purgeDemoAttempts`, `runDemoHousekeeping`, `createPruningLinkAsOps`, `grantOrgRole`, `revokeOrgRole`, `deleteUsers`), servis rolüyle.
- İşleme hattı ve AI worker: `services/*/tests/supabase_util.py` → `purge_sessions(env, ids)`, servis rolüyle (`SUPABASE_SERVICE_ROLE_KEY` ya da `supabase status`).
- pgTAP: `supabase/tests/*.test.sql` başında `testing.reset_to_seed()`.
