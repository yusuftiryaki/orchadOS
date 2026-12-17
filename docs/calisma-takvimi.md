# Çalışma takvimi için hava tahmini (İP20)

Ops saha işini (tarama ziyareti, yabani ot biçme; ileride MARABA-I) planlarken önündeki 9 günün hangisinin çalışmaya uygun olduğunu görür: parsel ve gün başına **uygun / riskli / uygun değil** ve nedeni. Hava verisinden (İP19) ayrıdır: İP19 geçmişi anlatır ve sahibe görünür; bu iş geleceğe bakar, yalnız personele görünür.

Geçmişi canlandırma ([gecmisi-canlandirma.md](gecmisi-canlandirma.md), İP24) bunun tersidir: geçmişin saatlik yeniden analizini (ERA5-Land, `weather_hourly`) parsel haritasında oynatır ve sahibe de görünür. İki iş ayrı tablolardadır, birbirini beslemez.

**Kapsam dışı (v1):** sahibe gösterim, bildirim ve SMS, otomatik erteleme, robota komut, uyarı. Tahmin takvimi önerir; son karar sahada verilir.

Eşikler ve kurallar uzman ajandan: [uzman-ajan-onerileri.md](uzman-ajan-onerileri.md) bölüm 9, parametre seti `workability-v1`. **Bir ziraat mühendisi doğrulamadı, saha verisiyle kalibre edilmedi.** Robot filosunun ilaçlama ve ağaç dibi toprak işleme kuralları bölüm 11'de, parametre seti `workability-v2` (tarama ve biçmenin sonuçları değişmez); onlar da kalibre edilmedi. Robotların 07.00–24.00 çalışması için gece kuralları bölüm 14'te, parametre seti `workability-v3` (biçme, ilaçlama, toprak işleme; tarama v1'de kalır; bu belgede §9). Orada yazan formül ve değerler bağlayıcıdır, burada tekrarlanmaz.

**Sahip kararı (30 Kasım 2026):** Elle çekilen tekerlekli araba çamurda batmıyor; `walk` taşıyıcısı `walk` çamur sınıfında kalır (M ≥ 10 mm riskli, çamur tek başına günü "uygun değil" yapmaz). ATV ve robot `wheeled` kalır.

## 1. Kaynak

MET Norway Locationforecast 2.0 (`https://api.met.no/weatherapi/locationforecast/2.0/complete`). Ücretsiz, anahtarsız; veri CC BY 4.0 ve NLOD 2.0, ticari kullanım serbest (koşullar 29 Kasım 2026'da okundu). Türkiye'de ECMWF modeli (~9 km), günde 4 güncelleme; yaklaşık 60 saat saatlik, sonra 6 saatlik, 9 gün. Rüzgâr hamlesi ve yağış olasılığı Türkiye için yoktur. Hizmet garantisi yoktur.

Uyulan koşullar:

- **Kimlik:** `User-Agent` uygulama adı ve iletişim adresi taşır; Edge secret'ı `WEATHER_FORECAST_USER_AGENT` (repoda yok). Secret yoksa istek yapılmaz.
- **Trafik:** Aynı hücre en erken 5 saatte bir ve `Expires` geçmeden istenmez; `If-Modified-Since` son `Last-Modified` ile gönderilir. İstekler sıralıdır, saat başına denk gelmez.
- **Gizlilik:** Parselin konumu gönderilmez; 0,1°'lik hücrenin merkezi gönderilir (İP19 ile aynı grid), varsa hücrenin yüksekliğiyle.
- **Atıf:** Görünen her yerde "Tahmin: MET Norway verisinden (CC BY 4.0), orchadOS tarafından işlendi", lisans ve kaynak bağlantısıyla.

Demo org'unun parselleri ve `passive` parseller için tahmin çekilmez. Testler ve yerel geliştirme `synthetic` kaynağı kullanır. Test projesindeki filo simülasyonu org'larının hücreleri (`private.forecast_synthetic_cell`, aşağıda) MET Norway'den çekilmez; onların tahmini `fleet-sim refresh`'in yazdığı sentetik koşudur.

## 2. Veri

Tablolar `private` şemasındadır (API rolü doğrudan okumaz), `private.attach_demo_guard` çağırır. Tahmin bir ölçüm değildir: `measurement`'a, `weather_daily`'ye ve karneye girmez.

| Tablo | Sütunlar |
| --- | --- |
| `private.weather_forecast` | Bir hücrenin bir tahmin koşusu. Ekleme-yalnız (`private.weather_forecast_guard`; tek istisna: `private.forecast_synthetic_cell`'de kayıtlı hücrenin `synthetic` koşusu silinebilir, `fleet-sim refresh` 40 günden eski olanları siler; migration `20261211100800_sim_forecast_purge.sql`). `id`, `source` (`met_norway`, `synthetic`), `grid_lat`, `grid_lon` (numeric(9,6)), `issued_at` (`meta.updated_at`), `fetched_at`, `elevation_m` (cevaptaki yükseklik), `steps` (jsonb, aşağıda), `first_at`, `last_at`, `method_version`, `created_at`. Tekil: (`source`, `grid_lat`, `grid_lon`, `issued_at`) |
| `private.forecast_synthetic_cell` | Filo simülasyonunun sentetik hava hücreleri (test projesi; pilotta boş): `grid_lat`, `grid_lon` (anahtar), `org_id`, `note`, `created_at`. Yalnız `fleet-sim refresh` yazar (veritabanı sahibi olarak `psql` ile), yalnız hücredeki bütün parseller sim org'unun ise. Kayıtlı hücrede `work_forecast` yalnız `synthetic` koşuyu okur (daha yeni `met_norway` koşusu olsa da), son 30 günün yağışı ERA5-Land günlük satırlarından değil sentetik koşudan gelir ve saatlik iş hücreyi çekmez (migration `20261211100500_sim_synthetic_weather.sql`). Hava deseni: `apps/web/src/lib/fleet-sim/weather.ts` |
| `private.weather_forecast_fetch` | Hücre başına çekme durumu (güncellenir): (`source`, `grid_lat`, `grid_lon`) anahtar, `last_attempt_at`, `last_success_at`, `expires_at`, `last_modified` (metin, aynen geri gönderilir), `last_status` (`ok`, `not_modified`, `error`), `http_status`, `error` (kısa kod) |

`steps` bir dizidir, zamana göre artan; her adım: `at` (UTC ISO), `h` (1 ya da 6), `t` (°C), `rh` (%), `w` (10 m rüzgâr, m/s), `p` (adımın yağışı, mm), isteğe bağlı `fog` (%), `cloud` (bulutluluk, %, MET `cloud_area_fraction`; `workability-v3`'ten beri, ayrıştırma sürümü `met-locationforecast-2.0-complete/2`; eski koşularda yoktur), `tn` ve `tx` (6 saatlik en düşük, en yüksek), `sym` (`symbol_code`). Adım `next_1_hours` varsa `h=1`, yoksa `next_6_hours` varsa `h=6`; ikisi de yoksa (son satır) yazılmaz. Bir koşu yaklaşık 85 adımdır.

## 3. Fonksiyonlar

Hepsi security definer, `set search_path = ''`, açık yetkiler.

| Fonksiyon | Ne yapar |
| --- | --- |
| `public.forecast_claim_targets(p_limit int default 20)` | Yalnız servis rolü. `private.weather_fetch_points()` noktalarını 0,1°'ye oturtup tekilleştirir (yarım, sıfırdan uzağa; hattaki `snap` ile aynı), zamanı gelen hücreleri döndürür ve `last_attempt_at` yazar (`for update skip locked` benzeri, iki koşu aynı hücreyi almaz): hiç denenmemiş; ya da son başarıdan 5 saat geçmiş ve `expires_at` geçmiş; hatadan sonra en erken 1 saat. Dönen: `grid_lat`, `grid_lon`, `elevation_m` (aynı hücrenin `era5_land` `weather_cell` yüksekliği, yoksa boş), `last_modified` |
| `public.record_weather_forecast(p_payload jsonb)` | Yalnız servis rolü. `{source, grid_lat, grid_lon, status, http_status, error, expires_at, last_modified, fetched_at, issued_at, elevation_m, method_version, steps}`. Durumu günceller; `ok` ise koşuyu ekler (aynı `issued_at` varsa yazmaz). Geçersiz yük: `invalid_input`, `detail` alan adı (aralıklar: t −80..70, rh, fog ve cloud 0..100, w ≥ 0, p ≥ 0, adımlar artan ve çakışmasız, en fazla 200) |
| `private.dispatch_weather_forecast()` | pg_cron `weather-forecast`, `23 * * * *`. Vault'ta `weather_forecast_url` ve `orchados_cron_secret` yoksa hiçbir şey yapmaz (`private.dispatch_payment_reconcile` kalıbı) |
| `public.work_forecast(p_parcel_ids uuid[], p_as_of timestamptz default null)` | Personel (`authz.user_org_ids()`); izinli olmayan parsel içeren istek `forbidden`, boş ya da 500'den fazla parsel `invalid_input`. Sahip, izleyici ve demo ziyaretçisi okuyamaz. `jsonb` (aşağıda). `p_as_of` verilirse o ana kadar çekilmiş koşular ve günlük satırlarla (karar sonradan aynı girdiyle yeniden hesaplanabilir) |

`work_forecast` çıktısı:

| Anahtar | İçerik |
| --- | --- |
| `as_of` | Kullanılan an |
| `parcels[]` | `parcel_id`, `lat`, `lon` (gün doğumu için), `cell` (`"37.1,37.4"`; konum yoksa null); `workability-v3`: işaretliyse `night_spraying_blocked: true`, `night_irrigated: true` (kapalıysa anahtar yok; §9.5). Aynı gövde (`private.work_forecast_payload`) planlayıcının girdisine de gider |
| `cells{}` | Hücre anahtarı → `source`, `issued_at`, `fetched_at`, `elevation_m`, `steps[]` (en yeni koşu: en büyük `issued_at`, `fetched_at ≤ as_of`), `recent[]`, `rain[]`; koşu yoksa `steps` boş dizi, `issued_at` null |
| `recent[]` | Son 48 saatin saatlik serisi: `at`, `t`, `rh`, `p`; her saat için o saatten önce çıkmış en yeni koşunun adımı (6 saatlik adımda `p`/6). Kapsanmayan saat yoktur |
| `rain[]` | Son 30 yerel gün (bugün hariç): `day`, `p` (mm), `t_mean`, `source` (`era5_land`, `forecast`; sentetik ortamda `synthetic`). Gün gün: geçerli `weather_daily` satırı (`private.weather_daily_asof`, aynı hücre); yoksa o günün 00.00'ından önce çıkmış ve günü tam kapsayan en yeni koşu (6 saatlik adım yerel güne orantılı bölünür); yoksa gün listede yoktur |

`met_norway` varsa o, yoksa `synthetic` koşu kullanılır; `met_norway` hücresinde yağış geçmişi `synthetic` günlük satırdan alınmaz. `private.forecast_synthetic_cell`'de kayıtlı hücrede yalnız `synthetic` koşu kullanılır ve yağış geçmişine `era5_land` satırı girmez.

## 4. Edge Function `weather-forecast`

`POST`, `x-orchados-cron-secret` (sabit zamanlı karşılaştırma; `verify_jwt = false`, `supabase/config.toml`). Mantık `_shared/forecast/` altında saf ve Vitest ile sınanır (`Deno.serve` sarmalı ince; `payments` kalıbı). Adımlar: `WEATHER_FORECAST_USER_AGENT` yoksa 503 `not_configured` (hücre talep etmeden); `forecast_claim_targets` → sırayla GET (10 sn zaman aşımı, gzip, en fazla 4 ondalık) → 200: ayrıştır ve `ok`; 203: aynısı, uyarı günlüğü (kullanımdan kalkan sürüm); 304: `not_modified`; 403/429: kaydet ve koşuyu bitir; diğerleri `error`. Cevap `{claimed, recorded, not_modified, failed}`. Parsel kimliği günlüğe ve isteğe girmez.

## 5. Kural motoru

`supabase/functions/_shared/workability/` (filo planlayıcısının Edge Function'ı da kullanır; web `apps/web/src/lib/workability/` altından yeniden dışa aktarır): saf TypeScript, girdisi `work_forecast` çıktısı, faaliyet (`scan`, `mowing`; çok hizmetli filo için `spraying`, `tillage`, `workability-v2`), çamur sınıfı (`walk`, `wheeled`, `tillage`), şimdi; çıktısı gün listesi. Sürüm `workability-v1`, parametreler tek dosyada. Kural değişirse sürüm artar. Motor sunucuda çalışır (Server Component) ve filo planlayıcısında (`fleet-planner`, biçme, ilaçlama ve toprak işleme günlerinin kararı; ilaçlamada gönderme anında `sprayDispatchCheck`, `dispatch.ts`).

Gün çıktısı: `day`, `verdict` (`suitable`, `risky`, `unsuitable`, null), `confidence` (`high`, `medium`, `low`, null), `bestWindow` (yerel saat aralığı), `reasons[]` (kod, değerler, `level`: `blocking`, `risk`, `info`), `mud` (M değeri, sınıf); `workability-v3`'te ayrıca `slots[]` ve `sunset` (§9.3).

Sürüm seçimi: motor girdisinde `version: "workability-v3"` verilirse robot faaliyetleri (`mowing`, `spraying`, `tillage`) v3 ile değerlendirilir; verilmezse eskisi gibi (biçme v1, ilaçlama ve toprak işleme v2). `scan` her zaman v1'dir. v1 ve v2 sonuçları ve testleri değişmedi.

## 6. Ekranlar (yalnız `/operasyon`)

- **Gün şeridi:** hizmet talebi sayfasında planlama formunun üstünde (`mowing`, `spraying`, `tillage`; `workability-v3`), ziyaret planlama ve ziyaret sayfasında (`scan`; platform boşsa `wheeled`, `walk` farklıysa yan yana). 9 gün; renk tek başına anlam taşımaz (simge ve metin). Gün 6–9 soluk. Seçili/planlı gün işaretli. Robot hizmetlerinde açık günün altında "Çalışılabilir saatler" (dilimler; riskli olanlar kesikli çerçeveli ve "riskli", gün batımını geçenler "gece" yazılı) ve gün batımı saati; alt notta robot saatleri ve kural sürümü.
- **`/operasyon/hava`:** önümüzdeki 9 günde planlı ziyaretler (`periodic_scan`, `verification`, `inventory`…, çalışma isteyen türler) ve `scheduled` hizmet talepleri (biçme, ilaçlama, toprak işleme); gün sırasıyla, durum ve nedenleriyle; `unsuitable` olanlar önce. Robot hizmetlerinde "Uygun saatler" sütununda o günün dilimleri. Panoda (`/operasyon`) yarın ve öbür gün `unsuitable` iş sayısı.
- **Parsel sayfası (`/operasyon/parsel/<id>`, "Gece çalışma"):** iki işaret (§9.5); saha personeli ve ops işaretler. Sahip portalın parsel sayfasında, işaretlenmişse, salt okunur kartla görür.
- Alt not ve atıf her yerde. Tahmin yoksa "Tahmin yok" yazar, ekran çalışmaya devam eder; planlamayı hiçbir durumda engellemez.

## 7. İnsan eylemi

1. Edge secret'ı `WEATHER_FORECAST_USER_AGENT` (ör. `orchadOS/1.0 <şirket sitesi>`), test ve pilot.
2. Vault'ta `weather_forecast_url` (`https://<ref>.supabase.co/functions/v1/weather-forecast`); `orchados_cron_secret` zaten var.

## 8. Sonraya kalanlar

- Saha kaydı: ziyaret çamur yüzünden yapılamazsa `visit_blocked.detail = mud`; biçme ertelemesinde kodlu neden (uzman-ajan-onerileri 9.9). Eşikler 30 ziyaret ya da bir kıştan sonra var olan kayıtlarla kalibre edilir (`workability-v2`).
- Karar anlık görüntüsü (motor çıktısının saklanması); bugün `p_as_of` ile yeniden hesaplanır.
- Sahibe don ve sıcak uyarısı; robotun takvimi API'den okuması.
- **Sahip kararı (30 Kasım 2026):** ön kontrole çamur (zemin) sorusu eklenmez (9.9 ve 9.10'daki öneri).

## 9. `workability-v3`: robotlar 07.00–24.00

Ürün sahibinin kararı: bütün robotlar hava uygunsa 07.00–24.00 arası çalışır ([tasarım](superpowers/specs/2026-12-06-calisma-saatleri-design.md), paket W). Kurallar, sayılar ve bahçe sahibinin cevapları [uzman-ajan-onerileri.md](uzman-ajan-onerileri.md) bölüm 14'tedir (son karar); burada uygulamanın nasıl yapıldığı yazılır. Kalibre edilmedi, insan ziraat mühendisi onaylamadı. Parametreler `params.ts` içinde `PARAMS_V3`; v1 ve v2 sayıları değişmedi.

### 9.1 Pencere ve gece

- **Pencere** (14.1, `windows.ts` `robotWindow`): biçme ve ilaçlama 07.00 ile gün doğumu + 30 dk'nın geç olanında başlar, toprak işleme 07.00'de. Biçme ve toprak işleme 24.00'te biter (gece biçme açık, ürün sahibinin kararı 6 Aralık 2026; uzman ajanlar kapatmayı önermişti, [uzman-ajan-onerileri.md](uzman-ajan-onerileri.md) 14.3; gece saatlerini `dew_night`, `evening_frost` ve gece donu belirler). İlaçlama 24.00'e kadar aday olsa da iş en geç 23.00'te biter; motor ilaçlamanın saatlerini 23.00'te keser. Yaz öğle arası yoktur; tek pencere (`mowing_robot`, `spraying_robot`, `tillage_robot`). Saat dilimi `[h, h+1)` orta noktası pencerede ise girer (9.2'deki kural); iki parsel işareti bunun istisnası, orada saatin bitişi esastır.
- **Gece:** orta noktası gün batımından sonra ya da gün doğumundan önce olan saat. Gün batımı ve doğumu parselin konumundan (`sun.ts`).
- **Çamur saat saat:** 17 saatlik pencerede öğlen yağan yağmur akşamı da çamurlu yapar. v3'te çamur (9.3, aynı formül ve eşikler) pencerenin başında bir kez değil, her saatin başında hesaplanır (`M = S[gün] + o gün 00.00'dan o saate kadarki yağış`) ve saatin kuralı olur (`mud`: riskli ya da engel). Gün çıktısındaki `mud` günün en ıslak (son) saatidir.

### 9.2 Saat kuralları (`night.ts`)

v1 ve v2'nin bütün saat kuralları aynen uygulanır; bölüm 14'ün ekleri:

| Kural | Faaliyet | Uygulama |
| --- | --- | --- |
| `dew_night` (14.2) | biçme, ilaçlama | Gece saatinde RH ≥ 85 ya da (RH ≥ 80, bulut < 30, w < 2) → riskli; biçmede RH ≥ 95 → engel. Kilit: gün batımından sonra bir saatte tetiklenirse o gece 24.00'e kadar sonraki saatler en iyi riskli. Önceki gece saatleri tahminde yoksa (bugünün geçmiş saatleri) `recent` serisinden okunur; orada rüzgâr ve bulut olmadığı için yalnız RH ≥ 85 eşiği. Gün doğumundan önceki saatte kilit yoktur (yalnız o saatin değeri) |
| `wet_vegetation` (14.2) | biçme | Gündüz RH ≥ 90 → riskli (`wet.mowing.dewRh`) |
| `night_inversion` (14.4) | ilaçlama | Gece: bulut < 70 ve w < 3, ya da w < 1,5 → engel; bulut ≥ 70 ve 1,5 ≤ w < 3 → riskli. `calm_inversion` yalnız gündüz tarafında (gün doğumundan sonraki ve gün batımından önceki 120 dk) kalır |
| `frost` (14.5) | üçü | Gece donu kilidi 18.00 yerine önceki günün gün batımından sayılır |
| `evening_frost` (14.5) | biçme, ilaçlama | Gün batımından 120 dk önceden itibaren, bulut < 30 ve w < 2 iken T ≤ 3 °C → riskli |
| `frost_after` (14.5) | ilaçlama, Mart–Mayıs | Saatin bitişinden sonraki 12 saatte T ≤ 0 °C (6 saatlik adımda adımın en düşüğü) → riskli |
| `night_spraying_blocked` (§4.2) | ilaçlama | Parsel işaretliyse bitişi gün batımını geçen saatler engel |
| `night_irrigated` (§4.2) | toprak işleme, biçme | Parsel işaretliyse bitişi gün batımını geçen saatler engel |

**Bulutluluk yoksa** (eski koşu, MET'in vermediği adım) açık gökyüzü sayılır: bulut eşikli bütün kurallarda temkinli taraf budur (14.8).

### 9.3 Günden saat dilimlerine (`aggregate.ts`, `slots.ts`)

Gün kararı en uzun kesintisiz saat dizisinden değil, dilimlerden çıkar (14.7):

- **Biçme, toprak işleme (bölünebilir):** aynı sınıftaki ardışık saatler bir dilimdir; en kısa dilim 1 saat. `ok` saatlerin toplamı ≥ 3 → `suitable`; `ok` + `risky` toplamı ≥ 2 → `risky`; değilse `unsuitable`.
- **İlaçlama (bölünmez):** tek kesintisiz `ok` dizisi ≥ ⌈D⌉ saat → `suitable` (D parseldeki en uzun işin süresi; bilinmiyorsa 3); kesintisiz `ok`/`risky` dizisi ≥ 2 saat → `risky` (yalnız kısa `ok` dizi yüzünden riskliyse neden `short_window`). Dilimler saatler neyse odur: ⌈D⌉'den kısa `ok` dizi de `ok` kalır, çünkü bir parselde kısa ve uzun iki iş olabilir; "≥ ⌈D⌉ ardışık `ok` saat" şartını planlayıcı talep başına uygular. 2 saatten kısa yalnız riskli dizi düşer. Hiçbir ilaçlama dilimi 23.00'ü geçmez.
- **Tavanlar** (`snow_possible`, `mud_unknown`, `forecast_stale`, `trend_only`): gün en iyi `risky`; `ok` dilimler tavanın koduyla `risky` olur.
- `unsuitable` ve verisiz (`null`) günün dilimi yoktur. `bestWindow` en uzun `ok` dilim (riskli günde en uzun dilim).

`hourSlots(forecast, now, activity, parcels, opts?)` (`slots.ts`, dosyanın başında sözleşme): girdi `work_forecast` gövdesi, şimdi, faaliyet, parseller (`id`, isteğe bağlı konum, işaretler, parseldeki talep kimlikleri), `opts.sprayHours` (talep kimliği → D, saat; gün kararı parseldeki en uzun D ile). Çıktı `parsel kimliği → gün (YYYY-MM-DD, yerel) → { verdict, slots: [{ start, end, cls, codes }] }`; `start` ve `end` UTC ISO tam saat (`end` hariç), `cls` `ok` ya da `risky`, `codes` dilimi riskli yapan kodlar. Tahmini ya da konumu olmayan parsel çıktıda yoktur. Planlayıcının girdisindeki `hourSlotsBy`'yi paket P bağlar. Bugün bir sonraki tam saatten değerlendirilir; pencere saatle kesildiğinde (bugün) kalan `ok`/`risky` saatler gün kararı `unsuitable` olsa da dilim olarak verilir (karar değişmez): planlayıcı bugünün işini kalan saatlerde bitirir, günün son saatlerinde çalışan robotlar duraklatılmaz (paket P incelemesi). Planlayıcı bugünün kararını kalan dilimlerden okur (`ok` varsa en az `risky`), içinde bulunulan saati de bir sonraki tam saatte başlayan dilime sayar; günün son saatinde (değerlendirilecek tam saat kalmadığında bugün boş gelir) süren işi duraklatmaz, iş planlanan bitişine kadar çalışır; önceden duraklatılmış iş bu saatte sürdürülmez (`docs/superpowers/specs/2026-12-06-calisma-saatleri-design.md` §5); kiralama dilim kararlarını almaz (eski kurallar).

### 9.4 Gönderim anı denetimleri (`dispatch.ts`, 14.8)

- **İlaçlama (`sprayDispatchCheck`, 11.4'e ek):** parselin konumu (`place: {lat, lon, nightSprayingBlocked}`) verilirse G8: işin gün batımından sonraki saatlerinde `night_inversion` en yeni bulut ve rüzgârla yeniden hesaplanır, engel saat varsa `night_inversion`; G9: iş 23.00'ten sonra biterse ya da 07.00'den önce (gece yarısından sonra) başlarsa `late_finish`; işaretli parselde bitişi gün batımını geçen iş `night_spraying_blocked`. Konum verilmezse denetim v2'deki gibidir.
- **Biçme ve toprak işleme (`lightDispatchCheck`, yeni):** gönderimde ve her şarjdan işe dönüşte, şimdiden itibaren 2 saatte: yağışın toplamı ≥ 0,2 mm (`rain`; saat saat değil), `wind` engel, `frost` engel, sis ≥ %50 (`fog`), biçmede gece saatinde `dew_night` engel (RH ≥ 95); tahmin yoksa `forecast_missing`, 12 saatten eskiyse `forecast_stale`. Sonuç `{ok, holds, recheckAt}`; `recheckAt` bir sonraki tam saat (saat başı yeniden bakılır). Planlayıcı girdisindeki `lightHolds`'u paket P bağlar.

### 9.5 Parsel işaretleri

`public.parcel_night_setting` (parsel başına bir satır; satır yoksa ikisi de kapalı): `night_spraying_blocked` (yanında ev, arılık ya da alçak yerleşim: gün batımından sonra ilaçlama yok), `night_irrigated` (gece sulanıyor: gün batımından sonra toprak işleme ve biçme yok). Saha personeli ve ops yazar, org üyeleri ve parselin sahipleri okur; demo kilidi. Ayrıntı [veri-modeli.md](veri-modeli.md).

### 9.6 Neden kodları ve metinler (ek)

`apps/web/src/lib/i18n/messages/workability.ts`'teki metinler bu tablonun aynısıdır (test denetler).

| Kod | Tür | Metin (ops) |
| --- | --- | --- |
| `dew_night` | engel / risk | Gece çiyi: ot ve yaprak ıslak; gün batımından sonra kurumaz. |
| `night_inversion` | engel / risk | Gece hava sakin ve açık: ilaç yere yakın bir bulut gibi asılı kalıp uzağa gidebilir. |
| `evening_frost` | risk | Açık ve sakin akşam, hava {t} °C: otta kırağı olabilir. |
| `frost_after` | risk | İlaçlamadan sonraki {saat} saatte don bekleniyor; ıslak sürgün ve tomurcuk zarar görebilir. |
| `night_spraying_blocked` | engel | Parselin yanında ev, arılık ya da alçak yerleşim var: gün batımından sonra ilaçlama yapılmaz. |
| `night_irrigated` | engel | Parsel gece sulanıyor: gün batımından sonra toprak işleme ve biçme yapılmaz. |

Gönderim anı bekletme nedenleri (`late_finish`, `forecast_stale` ve ötekiler) filo ekranlarında kısa metinle gösterilir (`fleet-planner.ts`, `dispatchHold`).

Robotun ağaç başına atlama nedenlerine `animal` (ağaç dibinde hayvan, 14.6) eklendi; metni "hayvan" ([arayuzler.md](arayuzler.md) `per_tree`).
