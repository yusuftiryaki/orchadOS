# orchadOS — Meyve bahçeleri için bağımsız denetim hizmeti

## Dil
- Kullanıcı Türkçe konuşuyor; her zaman Türkçe yanıt ver.
- Dokümanlar (`docs/`) Türkçe. Kod, tanımlayıcılar, commit mesajları ve kod yorumları İngilizce.

## Önce oku
- `docs/plan.md`: iş paketleri (İP0–İP14), kilometre taşları, kesme listesi. Hangi İP üzerinde çalışıldığını buradan bul; ilerlemeyi burada güncelle.
- `docs/MVP.md`: ürün tanımı ve modüller.
- `docs/veri-modeli.md`: **veri modelinin kaynağı**. Şema değişiklikleri önce burada tartışılır.
- `docs/metodoloji.md`: değerlendirme kuralları (ölçekler, genel sınıf, bulgu türleri); `docs/kullanim-kilavuzu.md`: rol rol uçtan uca akış.
- `docs/musteri-yonetimi.md`: müşteri edinme ve yönetimi (İP12): self-servis kayıt, başvuru, teklif, ödeme, back office; faturalama tablolarının, fonksiyonlarının ve hata kodlarının sözleşmesi.
- `docs/fiyatlandirma.md`: lansman fiyat listesi (Temel, Standart, Kapsamlı) ve gerekçesi: pazar, bahçe ekonomisi, maliyet modeli, revizyon takvimi. Formül `docs/musteri-yonetimi.md` §6.6'da.
- `docs/bahce-yonetimi.md`: üyelik boyunca bahçe ekleme ve çıkarma (İP14): tek üyelik dönemi, ek sipariş ve orantılı fiyat (`pricing-v2`), bahçe bazında çıkarma, iade (`removal-v1`), salt okunur erişim süresi, `garden_changes_enabled` anahtarı.
- `docs/superpowers/specs/2026-12-03-filo-planlayici-design.md`: filo planlayıcısı (filo Aşama 2): kurallı planlayıcı `planner-v1` (`supabase/functions/_shared/planner/`, Edge Function `fleet-planner`), org anahtarı `fleet_planner_enabled` (varsayılan kapalı), istasyonlar, atamalar, gece kesinleştirme ve sahibe tek bildirim, `/operasyon/plan`.
- `docs/superpowers/specs/2026-12-06-calisma-saatleri-design.md`: robotların çalışma saatleri 07.00–24.00: org'un `work_start_hour`/`work_end_hour`'u, planlayıcıda saat dilimleri (`hourSlotsBy`, `lightHolds`; `planner-v2.1`/`planner-v3.1`), akşam duraklatması gün sonunda, kiralama 07.00–24.00, `workability-v3` (paket W), sahibe akşam haberi (paket N).
- `docs/superpowers/specs/2026-12-03-coklu-hizmet-design.md`: çok hizmetli robot filosu (filo aşama 2b): iş biçimleri (`area_coverage`, `per_tree`, `hourly_rental`), hizmetin parametre şeması `orchados.params/1`, aparatlar, ilaçlamada reçete, istasyon stoku, tank hazırlığı ve uygulama kaydı, planlayıcı `planner-v2`, hava `workability-v2`, robot protokolünde `per_tree` ve `rental` görevleri; simülasyon yükleyicisi `scripts/fleet-sim-load.sh` (pilot yok).
- `docs/robot-filo-platformu.md`: robot filo platformu (konsept, İP yok): sağlayıcıların robotları platforma katılır, bahçe sahibi yalnız hizmeti görür; model ve birim kabulü, protokol ya da beyin kutusu, bizim ve ortak küme istasyonları (güneş, akü, RTK baz), üç kademeli insan ve istisna yönetimi, planlayıcı, aşamalar, açık sorular.
- `docs/simulasyon-sahneleri.md`: bahçe simülasyon sahneleri (konsept, İP yok): taramalardan Isaac Sim ve Gazebo için sahne paketleri (zemin, gövde, taç, iskelet, splat görüntü, etiket, malzeme) ve görev senaryoları, bağımsız ürün olarak; fizik değerleri MARABA-I'nın sahada kaydettiği kayma, güç ve titreşimden, kalibrasyon döngüsü ve doğrulama karnesi, puanlama, aşamalar, açık sorular.
- `docs/hasat-yardimcisi.md`: hasat yardımcısı ve branda döngüsü (konsept, İP yok): kaçağı azaltan tek tip yakalı branda (gövde oyuğu, yaka, bindirme, bohça halkaları), dolu brandayı taşımayı kaldıran döngü, 100 kg'lık uzaktan kumandalı ya da kendi giden yardımcının gereksinimleri, yerdeki fıstık için emişli toplama, sahibin kısıtları (önceden ağ, zemin düzleme ve silkeleme yok), deneme planı.
- `docs/demo-turu.md`: demo turu (İP13): ayrı demo projesi, geçici demo hesabı, yazma ve hesap kilitleri, sentetik demo verisi ve yükleyicisi, `demo-data` iş akışı.
- `docs/hukuk/kararlar.md`: hukuki kararlar (H01–H34), yayın şartları ve takip işleri (T01–T26). Hukuk metinleri `docs/hukuk/`'tadır; sitedeki kopyaları `apps/web/src/lib/i18n/messages/legal.ts` (taslakla eşitliği testle denetlenir).
- `docs/3d-dunya.md`: 3D dünya (İP17): gezide panoramadan LiDAR bulutuna geçiş, sahibe açık zamansız web bulutu (`world_cloud`, `lidar world`), geçiş efekti, renk kipleri, Faz 2–3.
- `docs/calisma-takvimi.md`: çalışma takvimi için hava tahmini (İP20): MET Norway kaynağı ve koşulları, tablolar, `work_forecast`, Edge Function `weather-forecast`, `workability-v1` kural motoru, ops ekranları.
- `docs/uydu-izleme.md`: uydu izleme ve sunum (İP21): Sentinel-2 gözlemi ve ot tahmini (`weed-signal-v1`, yalnız personel, kalibre edilmedi), haritadan bahçeye iniş ve ot katmanı (yalnız demo), masada ve bahçede AR.
- `docs/gecmisi-canlandirma.md`: geçmişi canlandırma (İP24): parsel haritasında en çok 7 günlük saatlik hava (ERA5-Land, `weather_hourly`) arazi üstünde oynar: ışık ve gölge, yağmur damlaları, don tonu, rüzgâr, grafik ve hazır olaylar (geç don, sağanak, sıcak gün); sahip, izleyici, demo ve uzman; saf mantık `apps/web/src/lib/replay/`.
- `docs/arazi-katmani.md`: arazi katmanı (`terrain-v1`, İP23, ilk sürüm yapıldı): GEM-15 ve Copernicus GLO-30'dan parsel başına kot, eğim, yön, göreli konum, kapalı çukur, yukarıdan su getiren alan; iki kaynağın uyum kuralı (GEM-15 tacı araziye karıştırabilir); sahibe yalnız kot, eğim ve suyun yönü; eşikler ve cevaplar `docs/uzman-ajan-onerileri.md` bölüm 10'da (bahçe sahibi ajanı: `.claude/agents/bahce-sahibi.md`).
- `docs/budama-onerisi.md`: budama önerisi (İP22, araştırma, yalnız sentetik): önce/sonra kış taramasından öğrenme, önerilen dallar, `/operasyon/budama` 3D ve AR denemesi, cevapların eğitime dönmesi; sentetik modelin sınırları.
- `docs/lidar-olcumleri.md`: LiDAR ölçümleri (İP16, araştırma): kayıtlı nokta bulutundan taç ölçümleri ve büyüklük sınıfı önerisi, kış iskeleti, budama analizi; yöntemler, sentetik doğruluk, doğrulama planı, açık kararlar.
- `docs/verim-tahmini.md`: verim tahmini (İP18, araştırma): yaz kesitlerinde salkım tespiti, görünen sayıdan toplam salkım ve yaş kg'a model, ağaç ve parsel aralığı (rastgele ve sistematik hata), referans ağaçlarla kalibrasyon, sentetik veri, fazlar.
- `docs/girisimcilik/`: TÜBİTAK BiGG (1812) ve KOSGEB Girişimci Destek Programı başvuruları: program kuralları ve takvimler, uygunluk soruları, iş fikri, iş planı, KOSGEB proje formu, finansal plan, sunum ve video, kontrol listesi. Giriş: `README.md`.
- `docs/arayuzler.md`: **bileşenler arası sözleşmelerin kaynağı**: oturum klasörü, `events.csv`, iki `session.json`, QR saat kodu, zaman tanımı. Bir biçim değişirse önce burası güncellenir.

## Yapı
- `apps/web/` — Next.js: sahip portalı, uzman paneli, ofis üçgenleme aracı
- `apps/field/` — Flutter saha uygulaması (`mobile` devcontainer)
- `services/pipeline/` — Python işleme hattı (işleme istasyonunda çalışır)
- `services/ai-worker/` — AI ön değerlendirme
- `supabase/` — migration'lar, satır bazlı yetki kuralları, örnek veri
- `firmware/gnss-logger/` — ESP32 GNSS kaydedici (PlatformIO)
- `.devcontainer/core`, `.devcontainer/mobile` — bkz. `docs/gelistirme-ortami.md`

## Kurallar
- **Saha verisi repoya girmez:** ham video, MCAP, UBX/RINEX, gerçek bahçe görüntüleri. Testler sentetik veriyle ya da küçültülmüş örneklerle yazılır.
- **Kişisel veri:** Sahip kimliği ve telefonu ayrı şemada tutulur; LLM'e asla gönderilmez (`docs/teknik-mimari.md`, KVKK bölümü).
- **Medya değiştirilemez:** Dosyalar içerik hash'iyle adreslenir; mevcut bir medya kaydı güncellenmez, yenisi eklenir.
- **Ölçümler sürümlüdür:** Her ölçüm ve ürün, onu üreten yöntem ya da hat sürümünü taşır. Yeniden işleme eski sonuçları silmez.
- **Veriler saklama süresi içinde silinmez:** Medya, ölçüm ve raporlar sözleşme, erişim ve saklama süresi içinde silinmez; süre dolunca silinir ya da anonim hale getirilir (KVKK md. 4/2-d, md. 7; süreler `docs/hukuk/kvkk-aydinlatma-metni.md` §7 ve `docs/hukuk/saklama-imha-politikasi.md`, karar `docs/hukuk/kararlar.md` H25).
- Gizli bilgiler (`.env`, API anahtarları) repoya girmez.
- **Migration'lar:** Yeni tablo ekleyen migration `select private.attach_demo_guard('<tablo>')` çağırır; kullanıcıya erişim ya da kimlik veren tablo ayrıca `private.attach_demo_account_guard(...)` çağırır (docs/demo-turu.md §6.1–6.2). Servis rolüyle yazan yeni Edge yolları demo claim'ini reddeder. Yeni migration'ın zaman damgası `supabase/migrations/`'taki en yenisinden (şu an `20261211100700`) **sonra** gelir: `supabase migration new` bugünün tarihini verir ve gelecek tarihli mevcut migration'lardan önce sıralanabilir; o zaman dosya adı elle ileri alınır. CI (`scripts/check-migration-order.sh`) daha eski damgalı yeni migration'ı reddeder.

## Komutlar
İş paketleri ilerledikçe buraya eklenecek (her bileşenin build ve test komutu).

### Veritabanı (`supabase/`)
Kökte bir kez `pnpm install` (Supabase komut satırı aracı; sürümü `package.json` ve kilit dosyasında sabit). Docker çalışıyor olmalı; bulut oturumunda SessionStart kancası (`scripts/cloud-session-start.sh`) başlatır.

| Komut | Ne yapar |
| --- | --- |
| `pnpm db:start` | Yerel Supabase'i başlatır: Postgres + PostGIS, Auth, PostgREST, Storage, Realtime (robot kanalı). Studio, e-posta, edge ve analitik kapalı (`supabase/config.toml`) |
| `pnpm db:stop` | Durdurur |
| `pnpm db:reset` | Veritabanını sıfırdan kurar: `supabase/migrations/` + `supabase/seed.sql` |
| `pnpm db:test` | pgTAP testleri (`supabase/tests/`) |
| `pnpm db:demo` | `db:reset`'ten sonra iki örnek tarama ziyareti yükler (`supabase/demo/scans.sql`): biri yayımlanmış, biri uzman incelemesinde. Görüntü dosyaları yok. Testler buna dayanmaz |
| `pnpm db:demo-tour` | Demo turu veri kümesini (ayrı demo org'u, iki parsel, sentetik panoramalar, kesitler ve yakın planlar) derler, yükler, doğrular ve açar (`demo load --target local --verify --enable`). `--profile test --reset-local`: küçük görüntüler, önce demo org'unu temizler (CI, e2e). Ayrıntı: `supabase/demo/tour/README.md` |
| `pnpm db:robot-sim` | Robot köprüsü simülasyonu için örnek veri: önceki "Robot sim" parselini ve görevlerini temizler (`testing.purge_robot_sim()`), sonra yeniden kurar (`testing.seed_robot_sim()`): 20 x 15 m onaylı sınır, altı ağaç, bir geçilmez bölge (`no_go`), giriş noktası, planlı ot biçme talebi ve oturumu. `ops_dispatch_robot_mission` ile seed robotuna gönderilmeye hazırdır; maraba'nın uçtan uca koşusu (`scripts/fleet_e2e.sh`) kullanır |
| `pnpm db:fleet-sim` | Çok hizmetli filo simülasyonu: simüle ilaçlama, freze ve taşıyıcı modelleri ve aparatları, birer robot (yerel parola `orchados-dev`), ilaç depolu istasyon, üç hizmet ve örnek talepler (biri onaylı reçeteli, ürünü istasyonda) seed org'una (`scripts/fleet-sim-load.sh --target local`). Barındırılan test projesine `fleet-sim-data` iş akışı; pilot hedefi yok |
| `pnpm fleet-sim load\|refresh\|commit-today\|run\|status` | Filo planlayıcısı denemesi: ayrı sentetik "Filo sim" org'u (istasyon, 4 biçme robotu, 24 parsel, biçme talepleri; `supabase/sim/multi-service.sql` ile ilaççı, frezeci, taşıyıcı ve ilaç istasyonu, 2 ilaçlama, 2 toprak işleme ve ertesi gün 10.00–12.00 kiralama; yalnız bu org'da planlayıcı açık), sahte robotları gerçek saatte çalıştırma (`run --hours N`, en çok 5,5; `--fast` beklemeden; `--prep-tanks auto\|off`: bugünün ilaçlama tanklarını istasyon ekranının RPC'siyle kaydet ya da insana bırak; `--camera`: robotlar ön kamera bildirir, fotoğraf isteğine sentetik JPEG ile cevap verir ve her görevde bir kez kendini duraklatıp kendiliğinden fotoğraf çeker), hizmet başına salt okuma özeti; `refresh [--network]`: günü geçmiş işi iptal eder, çalışma takvimi için tarama ziyaretleri planlar, org'un hücrelerini sentetik havaya geçirip tahmin yazar (`private.forecast_synthetic_cell`, `src/lib/fleet-sim/weather.ts`). `commit-today [--network]`: bugünün işini hemen kesinleştirir (planlayıcının kendi kodu, saati dün 20.05'e alınmış; yalnız sim org'ları, gerçek org'larda aynı gün kuralı değişmez). Saatler org'un çalışma saatleri (`fleet_planner_org.work_start_hour`/`work_end_hour`, 07.00–24.00). Ortam: `SUPABASE_URL`, `FLEET_SIM_DB_URL` (+ `PGPASSWORD`), `run` için `SUPABASE_ANON_KEY`, barındırılan projede `PILOT_SUPABASE_URL` (pilot reddedilir). Test projesinde `fleet-sim` iş akışı; `daily` (load, refresh, load, run; iki org) her gün 07.00 İstanbul'da kendiliğinden çalışır, `today` aynısını `commit-today` ile yapar (aynı gün görmek için) (docs/deployment.md "Test projesinde deneme") |
| `pnpm fleet-sim load\|run\|status --network` | İstasyon ağı simülasyonu ("Filo sim"den ayrı sentetik "Filo sim ağ" org'u; `apps/web/scripts/fleet-sim/network.sql`): ~6 km'lik şeritte bir depo ve dört şarj istasyonu, kavşaklar, onaylı yollar (biri öğret-kaydet, bir tek yönlü çift; ağ A paketinin ops fonksiyonlarıyla kurulur), 8 robot (evler dağıtılmış), 40 parsel, iş doğuda yoğun (geçiş önerisi çıkar); yalnız bu org'da planlayıcı ve istasyon ağı açık. `run --network`: sahte robotlar `transit` rotasını modelin hızıyla yürür, yanaşır (`state.dock`), bataryayı dakika dakika harcar, şarj olurken `charging` ile reddeder, düşük bataryada `order.dock` rotasıyla döner; `--approve-relocations`: önerileri ops fonksiyonuyla onaylar. `status --network`: robot başına km, şarj durakları, gece istasyonları; istasyon başına aynı anda en çok yanaşık robot (`charge_slots`'u aşmamalı); yoldan sapma (0 olmalı); geçişler; atlanan ve başarısız bacaklar; 19.00'dan sonra yapılan iş ve gün sonunda (24.00) yanaşık olmayan robot günleri (0 olmalı). Test projesinde `fleet-sim` iş akışının `network` girdisi; yerelde uçtan uca `tests/integration/fleet-sim-network.test.ts` |
| `pnpm db:status` | Yerel adresler ve anahtarlar |

Test temizliği `testing` şemasındaki fonksiyonlarla yapılır (`supabase/testing/`; seed'den sonra yüklenir, test ve pilot projelerine gitmez). Bu şemadan önceki eski bir yerel veritabanında `pnpm db:start` PostgREST hatasıyla takılırsa: `pnpm exec supabase stop --no-backup && pnpm db:start`.

Örnek kullanıcılar (sadece yerel): `owner@`, `viewer@`, `field@`, `expert@`, `ops@example.com`, ayrıca self-servis müşteri `customer@example.com` (İP12; başvurusu incelemede) ve robot hesabı `robot@example.com` (robot köprüsü; kullanıcı `a0000000-0000-4000-8000-000000000007`, robot `92000000-0000-4000-8000-000000000001` "MARABA-I sim"; hiçbir org'un üyesi değil, yalnız robot RPC'lerini çağırır), parola `orchados-dev`. Yerelde kayıt açık ve sahte ödemeye izin var (`org_billing_setting`).

### GNSS kaydedici (`firmware/gnss-logger/`)
| Komut | Ne yapar |
| --- | --- |
| `pio test -e native` | Donanımsız birim testleri (Unity) |
| `pio run -e esp32dev` | ESP32 derlemesi |
| `pio run -e esp32dev -t upload` | Flaşlama (sadece yerelde, USB) |

BLE protokolü, dosya biçimleri ve bağlantı tablosu: `firmware/gnss-logger/README.md`.

### İşleme hattı (`services/pipeline/`)
| Komut | Ne yapar |
| --- | --- |
| `uv sync` | Bağımlılıkları kurar |
| `uv run pytest` | Testler (RTKLIB yoksa ilgili testler atlanır) |
| `uv run orchados-pipeline synth <klasör>` | Sentetik bir oturum üretir |
| `uv run orchados-pipeline run <oturum>` | Tüm aşamaları sırayla çalıştırır |
| `uv run orchados-pipeline run <oturum> --trees-from-db` | Kesitler için ağaç konumlarını veritabanındaki envanterden alır |
| `uv run orchados-pipeline synth <klasör> --trees-from-db --rows 1-2` | Sentetik sahneyi bir parselin gerçek ağaç konumlarına uydurur |
| `uv run orchados-pipeline boundary <oturum> [--dry-run]` | Sınır köşelerini (oturum olayları) PPK'lı yörüngeden konumlayıp yeni sınır sürümü yazar; `run --boundary` ile de çalışır. Sentetik sınır yürüyüşü: `synth --boundary-walk` |
| `uv run orchados-pipeline demo build\|load\|enable\|disable\|verify\|advice` | Demo turu verisi: sentetik medya derlemesi (`--profile full\|test`, önbellek `.demo-build/`), yükleme (`--target local\|remote`, `--reset-local`, `--demo-only`, `--dry-run`, `--verify`, `--enable`), açma, kapama, doğrulama. `demo advice`: A parselinin repodaki budama önerisi paketini (`demo/data/pruning-advice-a-before.json`) yeniden üretir; `uv sync --extra advice` ister; `demo build` ekstra istemez. Barındırılan projeler: `demo-data` iş akışı |
| `uv run orchados-pipeline satellite fetch\|load\|update` | Uydu gözlemi (İP21): parsellerin Sentinel-2 NDVI'si, `private.record_satellite` ile. `fetch` ve `update` için `uv sync --extra satellite`. Ayrıntı: `docs/uydu-izleme.md` |
| `uv run orchados-pipeline terrain compute\|load\|update` | Arazi katmanı (İP23): parselin yükseklik, eğim, bakı, göreli konum, çukur ve yukarıdan gelen su göstergeleri (GEM-15 ve GLO-30, `terrain-v1`, kalibre edilmedi), `private.record_terrain` ile. `uv sync --extra satellite` (rasterio); `--target local\|remote`, `--dry-run`. Ayrıntı: `docs/arazi-katmani.md` |
| `uv run orchados-pipeline sim export <oturum> --out <sahne> [--format sdf,usd] [--state dry\|wet] [--surface ...] [--cell 0.5] [--roughness-cell 0.1] [--materials m.json] [--parcel p.geojson] [--skeleton s.json] [--georef] [--time ISO] [--derived]` | Simülasyon sahnesi (`sim-scene-v1`): kayıtlı buluttan zemin ağı, gövde silindirleri, taç kabukları, etiketler, güneş; Gazebo Harmonic (SDF 1.10, `probe_robot` dahil) ve isteğe bağlı OpenUSD (`uv sync --extra sim`). Aynı klasöre başka sahne yazılmaz. Ayrıntı: `docs/simulasyon-sahneleri.md`, `docs/arayuzler.md` "Simülasyon sahneleri", `services/pipeline/README.md` |
| `uv run orchados-pipeline sim demo-session <klasör> [--visit A-SCN26] [--workers N]` | Demo parseli A'nın sentetik taramasından `sim export`'un okuduğu oturum klasörü (bulut, `trees.json`, sınır ve giriş noktalı `parcel.geojson`) |
| `uv run orchados-pipeline sim drive <sahne> --out run.json [--scenario senaryolar/scenarios/<id>.json] [--gnss-policy stop\|continue] [--link-policy stop\|continue] [--world w.sdf] [--speed 0.5] [--timeout 900] [--replay saha.json]` | `probe_robot`'u Gazebo'da (başsız `gz sim`) sıralar arası koridorlarda saf takiple sürer ya da bir koşunun komutlarını yeniden oynatır; konum ve temaslarla `orchados.sim_run/1` yazar. `--scenario`: senaryonun dünyası, `scenario_id`'si, görev süre sınırı ve GNSS (`gnss-sim-v1`, tahmini değerler) ve bağlantı koşulları; varsayılan politika `stop` (bağlantı kopunca ya da RTK yokken durur, dönünce devam eder); `--replay` ile birleşmez. Gazebo Harmonic ister (gz Python bağları sistem Python 3.12'sinden köprüyle); `gazebo` işaretli testler `gz` yoksa atlanır |
| `uv run orchados-pipeline field synth\|extract\|calibrate\|validate` | Saha fiziği (simülasyon sahneleri, `field-physics-v1`): MARABA-I koşusunun robot konularından (kitin MCAP'i, "Robot kaydı") ve PPK yörüngesinden zemin sınıfı başına teker kayması, yuvarlanma direnci, pürüz, enerji ve takılma (`extract --robot maraba-i --surfaces <geojson>\|--surface <sınıf> --state dry\|wet --out field_physics.json [--run-out field_run.json]`); `calibrate`: yeterli kesitle ölçülen değerleri `materials.json`'a yazar (yeni sürüm, kaynak `field`); `validate`: saha koşusu ile sanal koşunun doğrulama karnesi (`validation.json`; `--scene` ile sahne klasörüne yazar ve `scene.json`'un `validation` alanını ayarlar); `synth`: doğru cevabıyla sentetik koşu (`--scan`: parselin çıplak taraması, koşunun sahnesi için). Ayrıntı: `services/pipeline/README.md` "Saha fiziği" |
| `uv run orchados-pipeline scenario generate\|score\|compare\|derive\|stats` | Simülasyon senaryoları ve puanlama (`docs/simulasyon-sahneleri.md` §8–§9): `generate <sahne> --out <klasör> [--matrix m.json]` sahne başına senaryolar (paketteki matris 200), her biri için Gazebo dünyası (`worlds/<id>/world.sdf`) ve `catalog.json`; `score <senaryo.json> <koşu.json> --scene <sahne> [--out puan.json]` koşuyu `scoring-v1` ile puanlar (çıkış 0 geçti, 2 kaldı); `compare <puan.json>... [--out tablo.md]`; `derive <hedef> --seed N [--distributions d.json] [--winter]` dağılımdan türetilmiş bahçe oturumu (`distributions-v0`, tahmin; `sim export --derived` ile sahne); `stats <oturum>... --out d.json` gerçek oturumlardan dağılım. Ayrıntı: `services/pipeline/README.md` "Senaryolar ve puanlama" |
| `uv run orchados-pipeline sim run-from-bag <bag> --scene <sahne> [--scenario <senaryo.json>] --out <koşu.json> [--robot-model ad]` | Alıcının kendi robotunun koşusu (ROS paketi `orchados_sim`'in MCAP kaydı, düzeneğin üç JSON konusu) → `scenario score`'un puanladığı `orchados.sim_run/1`; ROS gerekmez. Ayrıntı: `services/pipeline/README.md` "Kendi robotun", `docs/arayuzler.md` "Simülasyon: kendi robotun" |
| `scripts/sim-demo.sh <boş klasör>` | Simülasyon sahnelerinin bütün zinciri sentetik veriyle (demo sahnesi, 200 senaryo, saha fiziği ve kalibrasyon, türetilmiş sahne, sonunda doğrulanmış demo paketi `package.zip` ve türetilmiş sahnenin paketi; `gz` varsa sürüş, puanlama, saha koşusunun yeniden oynatılması ve doğrulama karnesi); çıktıların yerini ve ölçülen sayıları yazar. `uv sync --extra sim` ve isteğe bağlı Gazebo Harmonic ister. Ayrıntı: `docs/simulasyon-sahneleri.md` §14 |
| `uv run orchados-pipeline sim package <sahne> --out <paket.zip\|klasör> [--scenarios <klasör>] [--session <oturum>] [--include-raw] [--georef] [--tools <bağlam>] [--version 1.0.0] [--supersedes <paket>]` | Alıcı paketi (`orchados.sim_package/1`, parsel başına tarama başına bir paket): `world/` (sahne), `sensor/` (yalnız `--include-raw --georef`), `ground_truth/` (ağaçlar, etiketler, sınıf ve ağaç indisli bulut; yerel metre), `scenarios/`, karne, isteğe bağlı `tools/` (imajın Docker bağlamı); `manifest.json` sha256, ürün sürümleri, eksik parçalar, tahminler; `README.md`, `CHANGELOG.md`. Sahip kimliği hiç, koordinat yalnız `--georef` ile. `sim package verify <paket>` (sağlama, şema, başvurular, gizlilik; çıkış 1), `info`, `scenario`. Ayrıntı: `docs/arayuzler.md` "Simülasyon paketi" |
| `deploy/sim/stage.sh <klasör>` ve `docker build -t orchados-sim <klasör>` | Simülasyon çalışma imajı (ROS 2 Jazzy, Gazebo Harmonic `ros-jazzy-ros-gz`, hattın sim komutları, kendi robot paketi `orchados_sim`; kayıt deposuna gönderilmez): `docker run --rm -v <paket>:/pkg:ro -v <çıktı>:/out orchados-sim quickstart\|verify\|list\|drive\|score\|robot\|example\|shell`; `robot <robot dosyası> [senaryo]` alıcının robotunu, `example` örnek robotu sürer, kaydı çevirip puanlar; alıcının ROS 2 çalışma alanı `/opt/orchados/robot_ws` (türetilmiş imajda). CI: `ci-sim-image`. Ayrıntı: `deploy/sim/README.md` |
| `uv run orchados-pipeline lidar synth\|crown\|skeleton\|pruning\|world\|trees\|trunk-check\|upload` | LiDAR ölçümleri (İP16, araştırma): kayıtlı nokta bulutundan (`<oturum>/lidar/cloud.ply`) taç çapı, boy, taç hacmi ve büyüklük sınıfı önerisi; kış iskeleti; iki kış taraması arasında budama; `record_lidar_measurements` ile yükleme. `lidar trunk-check`: envanterdeki gövde konumlarını (üçgenleme) buluttan envantersiz bulunan gövdelerle karşılaştırır (`trunk_check.json`, `.geojson`; veritabanına yazmaz). Sentetik çift: `lidar synth <önce> --leafless --pruned-copy <sonra>`. `lidar world`: gezinin 3D dünyası için panoramalardan renklendirilmiş, zamansız web bulutu (`world.owc`, İP17). `lidar trees`: ağaç karnesinin tek ağaç 3D'si için ağaç başına bloklu bulut (`trees.otc`, `orchados.tree_clouds/1`; `lidar process` dünyadan sonra çalıştırır, `lidar upload` `tree_clouds` asset'i olarak yükler). Ayrıntı: `docs/lidar-olcumleri.md`, `docs/3d-dunya.md`, `docs/arayuzler.md` "Ağaç bulutları" |
| `uv run orchados-pipeline lidar advice demo\|synth\|dataset\|train\|advise\|web\|feedback\|upload` | Budama önerisi (İP22, araştırma, sentetik; `uv sync --extra advice`): `demo <klasör>` bütün zinciri çalıştırır (sentetik bahçeler → model → öneri → `advice-web.json`), `feedback` ekrandaki cevapları eğitim satırına çevirir. `web <skeleton.json> <advice.json> --link --out <paket.json>`: ustanın bağlantı paketi (`orchados.pruning_advice_link/1`, yalnız sentetik tarama); `upload <paket.json> --session-id <uuid>`: paketi `media` kovasına ve `pruning_advice` asset'i olarak yükler (ops kullanıcısıyla). Ayrıntı: `docs/budama-onerisi.md` |
| `uv run orchados-pipeline lidar synth <klasör> --moving` | Sentetik ham kit oturumu: `lidar/raw` MCAP (L2 bulutu + IMU), `gnss/gnss.ubx`, `truth.json`; `--no-ppk` olmadan `<klasör>.processed/synthetic-ppk/`. Seçenekler: `--gap A,B`, `--second-bag S`, `--stamp-offset`, `--duration` |
| `uv run orchados-pipeline lidar register <oturum> [--frontend point_lio\|fake] [--calibration <dosya>\|--calibration-from-db]` | Ham LiDAR + GNSS yörüngesi → kayıtlı bulut (`cloud.ply`), `registration.json` ve karar (`accepted_auto`, `review`, `rejected_auto`); `<oturum>.processed/lidar/registration/` altında; ön ucun taramaları (`frontend/scans/`) sonunda silinir, `--keep-frontend-scans` tutar. `point_lio` Docker ister, `fake` yalnız sentetik oturumlar. Kaldıraç kolu kalibrasyon kaydının `extrinsics.lidar_to_antenna_m`'sinden (vars. `<oturum>/calibration.json`; `--calibration-from-db`: `session.json`'un `calibration_id`'si, yoksa kitin oturum başında geçerli kaydı); yoksa varsayılan 1,1 m ve en iyi `review` |
| `uv run orchados-pipeline lidar process <oturum> [--frontend] [--upload]` | register → reddedilmediyse taç, dünya ve ağaç bulutları → yükleme; LiDAR'sız oturum atlanır. İşleme makinesinde `orchados-process` çalıştırır (`PROCESS_LIDAR`) |
| `uv run orchados-pipeline yield synth\|estimate\|calibrate\|eval` | Verim tahmini (İP18, araştırma): yaz kesitlerinde salkım tespiti (`color`), görünen sayı ve taç hacminden ağaç ve parsel başına salkım ve yaş kg (p10/p50/p90), referans ağaçlarla kalibrasyon, sentetik doğru cevapla değerlendirme. Ayrıntı: `docs/verim-tahmini.md` |
| `uv run orchados-pipeline yield labels export\|import\|eval` | Salkım etiketleme partileri: kesitlerden CVAT'a COCO 1.0 (`--prelabel`), CVAT dışa aktarımından `labels.json`, tespit ile etiket karşılaştırması. CVAT'ı başlatma: `deploy/cvat/cvat.sh up` (`deploy/cvat/README.md`) |
| `uv run orchados-pipeline weather fetch\|normals\|load\|update` | Hava verisi (İP19): parsel hücreleri için ERA5-Land (CDS, `CDSAPI_KEY`) ya da sentetik saatlik veriden yerel gün değerleri (sıcaklık, yağış, ET0, soğuklama saati ve porsiyonu) ve 1991–2020 normalleri; `private.record_weather` ile `psql` üzerinden yükleme (`--target local\|remote`, `--dry-run`). Yerelde örnek veri: `weather update --source synthetic --target local`. Günlük: `weather-data` iş akışı (zamanlanan projeler `WEATHER_SCHEDULED_PROJECTS`, varsayılan test). Ayrıntı: `services/pipeline/README.md` "Hava verisi", `docs/veri-modeli.md` "Hava verisi (İP19)" |
| `uv run orchados-pipeline weather backfill-hourly --target local\|remote --source era5_land\|synthetic --since 2025-01-01` | Geçmişi canlandırma (İP24) için saatlik hava satırlarının ilk doldurması: etkin parsellerin hücreleri, son iki yıl içinde, ay ay (`private.record_weather_hourly`; `--until`, `--dry-run`, `--max-requests`). Günlük `weather update` getirdiği günlerin saatlerini zaten yazar. Barındırılan projeler: `weather-data` iş akışında `action=backfill-hourly`. Ayrıntı: `docs/gecmisi-canlandirma.md` |
| `uv run orchados-pipeline upload <çalıştırma> --session-id <uuid>` | Çıktıları Supabase'e yükler (ops kullanıcısıyla; ortam değişkenleri README'de). Entegrasyon ve uçtan uca zincir testi (`tests/test_chain_supabase.py`: tarama → yükleme → uzman → yayın → sahip) yerel Supabase ister |

Aşamalar, girdi/çıktı biçimleri ve QR saat kodu biçimi: `services/pipeline/README.md`.

### Simülasyon: kendi robotun (`services/sim-ros/orchados_sim/`)
ROS 2 Jazzy paketi (`ament_python`); Ubuntu 24.04'te `ros-jazzy-ros-base ros-jazzy-ros-gz ros-jazzy-xacro ros-jazzy-robot-state-publisher ros-jazzy-rosbag2-storage-mcap`. Bir colcon çalışma alanının `src/`'sine konur.

| Komut | Ne yapar |
| --- | --- |
| `colcon build --packages-select orchados_sim && source install/setup.bash` | Derler |
| `ros2 launch orchados_sim scene.launch.py scene:=<sahne> robot:=<urdf\|xacro\|sdf> [scenario:=<senaryo.json>] [robot_name:=] [cmd_vel_topic:=] [bridge:=<yaml>] [headless:=true] [max_run_s:=] [bag:=] [out:=koşu.json]` | Alıcının robotu sahnede ya da senaryo dünyasında: koşu dünyası (`probe_robot`'suz, ağaç ve engellerde temas sensörü), girişte doğma, gerçek konum ve temas kaydı, senaryo koşulları konu olarak (`/orchados/gnss/*`, `/orchados/link`, `/orchados/events`), görev süre sınırında durma, MCAP; `out:=` ile `sim run-from-bag` (`$ORCHADOS_PIPELINE`) |
| `ros2 launch orchados_sim example.launch.py scene:=<sahne> [scenario:=] [out:=]` | Örnek alıcı robotu (`orchard_scout`) ve yalnız sözleşme konularıyla süren örnek denetleyici |
| `colcon test --packages-select orchados_sim` | Saf testler; `test_launch_gazebo.py` `gz` ve kurulu paket yoksa atlanır |

Kılavuz (İngilizce, alıcıya): paketin `README.md`'si; sözleşme `docs/arayuzler.md` "Simülasyon: kendi robotun". Bulut makinesinde varsayılan `python3` 3.13 ise ROS komutları için 3.12 olmalıdır (`update-alternatives`, PATH).

### AI worker (`services/ai-worker/`)
Kurulum ve komutlar: `services/ai-worker/README.md` (`uv sync`, `uv run pytest`, `ai-worker run --session-id <uuid>`, `ai-worker eval`). `ANTHROPIC_API_KEY` ortam değişkeninden; testlerde gerçek API çağrısı yok. Anahtarsız deneme: `--config configs/ollama-gemma3.json` (yerel Ollama, veri makineden çıkmaz) ya da `configs/gemini-free.json` (yalnız test verisi, `--test-data-only`).

### Yükleme aracı (`services/ingest/`) ve bulutta işleme
| Komut | Ne yapar |
| --- | --- |
| `uv sync` / `uv run pytest` | Bağımlılıklar / testler (MinIO ve Azurite'i docker ile kendisi açar) |
| `uv run orchados-ingest push <klasör ya da kart> --session-id <uuid>` | Oturumu ham veri deposuna yükler (SHA-256 manifesti, kaldığı yerden devam, `--bwlimit`) |
| `uv run orchados-ingest pull <session-id> <hedef>` | İndirir ve sağlama toplamlarını doğrular |
| `uv run orchados-ingest verify\|list\|prune --older-than 30d` | Doğrulama, liste, 30 günlük saklama |

Depo seçimi `ORCHADOS_STORE_*` ya da `~/.config/orchados/ingest.toml` (s3: AWS/R2/GCS/MinIO, azure, local); kimlik bilgileri sağlayıcının standart yolundan. İşlem container'ı ve makine betikleri: `deploy/processing/`; adım adım işletim: `docs/bulut-isleme.md`.

### Kit kimlik çipi (`services/kit-chip/`)
| Komut | Ne yapar |
| --- | --- |
| `uv sync` / `uv run pytest` | Bağımlılıklar / testler (robotla ortak test vektörleri, sahte sysfs, sahte Supabase) |
| `uv run orchados-kit write <manifest.json> [--out kit.bin \| --dry-run]` | Manifesti kodlar, tek DS2431'e yazar ve geri okuyup doğrular |
| `uv run orchados-kit from-calibration <uuid> --hw-rev 1.0 --gnss-link usb` | Manifesti `public.calibration` kaydından üretir (`chip_id`, `extrinsics.kit_mount`) |

Sözleşme robot reposunda (`maraba/docs/kit-soketi.md`, şema 1); test vektörleri tek taraflı değiştirilmez.

### Kit kaydedicisi (`services/kit-recorder/`)
| Komut | Ne yapar |
| --- | --- |
| `uv sync` / `uv run pytest` | Bağımlılıklar / donanımsız testler (sahte saat, alıcı, LiDAR, SSD) |
| `uv run orchados-recorder fake-run <klasör> --session-id S-1 --parcel-id P-12 --seconds 20 [--lidar-gap 5]` | Donanımsız, BLE'siz bir oturum yazar (`sessions/<id>/gnss/`, `lidar/raw/`); hat ve yükleme testleri için örnek |
| `sudo setup/install.sh [--skip-lidar-driver]` | Pi'da (Ubuntu Server 24.04 arm64): ROS 2 Jazzy, L2 sürücüsü, chrony + PPS, BlueZ, SSD bağlama, systemd birimleri; tekrar çalıştırılabilir |
| `uv run orchados-recorder gnss-check [--seconds 300] [--out bench.ubx]` | Alıcı, anten ve kablo denemesi (açık gökyüzü; Pi'da servis durdurulur): modül, ayarın ACK'si, mesaj hızları, 3D fix, ikinci bantta faz veren uydular, USB gecikmesi (saatin düzeltmesi); PASS / WARN / FAIL |
| `printf '{"id":1,"cmd":"connect"}\n{"id":2,"cmd":"status"}\n{"id":3,"cmd":"media_time"}\n' \| /opt/orchados/camera/orchados-camera` | Pi'da kamera yardımcısının duman denemesi (kayıt başlatmaz; kamera "Android ile kontrol" kipinde, servis durdurulmuş olmalı). Derleme: `services/kit-recorder/native/camera/build.sh /opt/orchados/insta360-camera-sdk /opt/orchados/camera` (`install.sh` SDK klasörü varsa yapar; SDK repoya girmez). Ayrıntı: `services/kit-recorder/README.md` "Kamera" |
| `systemctl status orchados-recorder` / `journalctl -u orchados-recorder -f` | Pi'da servis durumu ve günlüğü |

BLE protokolü ve dosyalar ESP32 kaydediciyle aynı, farklar ve kit uzantısı `docs/arayuzler.md` "Kit kaydedicisi (Raspberry Pi)"; kurulum ve işletim `services/kit-recorder/README.md`.

### Web uygulaması (`apps/web/`)
Kökte `pnpm install`. Entegrasyon testleri için yerel Supabase çalışıyor ve sıfırlanmış olmalı (`pnpm db:start && pnpm db:reset`).

| Komut | Ne yapar |
| --- | --- |
| `pnpm web:dev` | Geliştirme sunucusu |
| `pnpm web:lint` | ESLint + Prettier + tip denetimi |
| `pnpm web:build` | Üretim derlemesi |
| `pnpm web:test` | Birim (Vitest) + yerel Supabase'e karşı entegrasyon testleri |
| `pnpm web:e2e` | Playwright tarayıcı testleri (Chromium gerekir) |
| `pnpm web:typegen` | Veritabanı tiplerini yeniden üretir (`src/lib/database.types.ts`) |
| (ofis aracı) | Panoramaları depodan okur; geliştirmede yerel klasör `LOCAL_PANORAMA_DIR` ile seçilir |
| `cd apps/web && pnpm office:dev-data` | Ofis üçgenleme aracı için sentetik panoramalar ve yeri olmayan bir geliştirme parseli üretir. Testlerden önce `pnpm db:reset` gerekir |

### Saha uygulaması (`apps/field/`, `mobile` devcontainer)
| Komut | Ne yapar |
| --- | --- |
| `flutter analyze` | Statik analiz |
| `flutter test` | Birim ve arayüz testleri |
| `dart run build_runner build --delete-conflicting-outputs` | drift kodunu yeniden üretir; üretilen dosyalar commit'lenir |
| `flutter run --dart-define=FAKE_GNSS=true` | Telefonda, kaydedici olmadan |
