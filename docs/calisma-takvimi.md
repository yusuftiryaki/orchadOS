# Çalışma takvimi için hava tahmini (İP20)

Ops saha işini (tarama ziyareti, yabani ot biçme; ileride MARABA-I) planlarken önündeki 9 günün hangisinin çalışmaya uygun olduğunu görür: parsel ve gün başına **uygun / riskli / uygun değil** ve nedeni. Hava verisinden (İP19) ayrıdır: İP19 geçmişi anlatır ve sahibe görünür; bu iş geleceğe bakar, yalnız personele görünür.

Geçmişi canlandırma ([gecmisi-canlandirma.md](gecmisi-canlandirma.md), İP24) bunun tersidir: geçmişin saatlik yeniden analizini (ERA5-Land, `weather_hourly`) parsel haritasında oynatır ve sahibe de görünür. İki iş ayrı tablolardadır, birbirini beslemez.

**Kapsam dışı (v1):** sahibe gösterim, bildirim ve SMS, otomatik erteleme, robota komut, uyarı. Tahmin takvimi önerir; son karar sahada verilir.

Eşikler ve kurallar uzman ajandan: [uzman-ajan-onerileri.md](uzman-ajan-onerileri.md) bölüm 9, parametre seti `workability-v1`. **Bir ziraat mühendisi doğrulamadı, saha verisiyle kalibre edilmedi.** Robot filosunun ilaçlama ve ağaç dibi toprak işleme kuralları bölüm 11'de, parametre seti `workability-v2` (tarama ve biçmenin sonuçları değişmez); onlar da kalibre edilmedi. Orada yazan formül ve değerler bağlayıcıdır, burada tekrarlanmaz.

**Sahip kararı (30 Kasım 2026):** Elle çekilen tekerlekli araba çamurda batmıyor; `walk` taşıyıcısı `walk` çamur sınıfında kalır (M ≥ 10 mm riskli, çamur tek başına günü "uygun değil" yapmaz). ATV ve robot `wheeled` kalır.

## 1. Kaynak

MET Norway Locationforecast 2.0 (`https://api.met.no/weatherapi/locationforecast/2.0/complete`). Ücretsiz, anahtarsız; veri CC BY 4.0 ve NLOD 2.0, ticari kullanım serbest (koşullar 29 Kasım 2026'da okundu). Türkiye'de ECMWF modeli (~9 km), günde 4 güncelleme; yaklaşık 60 saat saatlik, sonra 6 saatlik, 9 gün. Rüzgâr hamlesi ve yağış olasılığı Türkiye için yoktur. Hizmet garantisi yoktur.

Uyulan koşullar:

- **Kimlik:** `User-Agent` uygulama adı ve iletişim adresi taşır; Edge secret'ı `WEATHER_FORECAST_USER_AGENT` (repoda yok). Secret yoksa istek yapılmaz.
- **Trafik:** Aynı hücre en erken 5 saatte bir ve `Expires` geçmeden istenmez; `If-Modified-Since` son `Last-Modified` ile gönderilir. İstekler sıralıdır, saat başına denk gelmez.
- **Gizlilik:** Parselin konumu gönderilmez; 0,1°'lik hücrenin merkezi gönderilir (İP19 ile aynı grid), varsa hücrenin yüksekliğiyle.
- **Atıf:** Görünen her yerde "Tahmin: MET Norway verisinden (CC BY 4.0), orchadOS tarafından işlendi", lisans ve kaynak bağlantısıyla.

Demo org'unun parselleri ve `passive` parseller için tahmin çekilmez. Testler ve yerel geliştirme `synthetic` kaynağı kullanır.

## 2. Veri

Tablolar `private` şemasındadır (API rolü doğrudan okumaz), `private.attach_demo_guard` çağırır. Tahmin bir ölçüm değildir: `measurement`'a, `weather_daily`'ye ve karneye girmez.

| Tablo | Sütunlar |
| --- | --- |
| `private.weather_forecast` | Bir hücrenin bir tahmin koşusu. Ekleme-yalnız (`private.forbid_mutation`). `id`, `source` (`met_norway`, `synthetic`), `grid_lat`, `grid_lon` (numeric(9,6)), `issued_at` (`meta.updated_at`), `fetched_at`, `elevation_m` (cevaptaki yükseklik), `steps` (jsonb, aşağıda), `first_at`, `last_at`, `method_version`, `created_at`. Tekil: (`source`, `grid_lat`, `grid_lon`, `issued_at`) |
| `private.weather_forecast_fetch` | Hücre başına çekme durumu (güncellenir): (`source`, `grid_lat`, `grid_lon`) anahtar, `last_attempt_at`, `last_success_at`, `expires_at`, `last_modified` (metin, aynen geri gönderilir), `last_status` (`ok`, `not_modified`, `error`), `http_status`, `error` (kısa kod) |

`steps` bir dizidir, zamana göre artan; her adım: `at` (UTC ISO), `h` (1 ya da 6), `t` (°C), `rh` (%), `w` (10 m rüzgâr, m/s), `p` (adımın yağışı, mm), isteğe bağlı `fog` (%), `tn` ve `tx` (6 saatlik en düşük, en yüksek), `sym` (`symbol_code`). Adım `next_1_hours` varsa `h=1`, yoksa `next_6_hours` varsa `h=6`; ikisi de yoksa (son satır) yazılmaz. Bir koşu yaklaşık 85 adımdır.

## 3. Fonksiyonlar

Hepsi security definer, `set search_path = ''`, açık yetkiler.

| Fonksiyon | Ne yapar |
| --- | --- |
| `public.forecast_claim_targets(p_limit int default 20)` | Yalnız servis rolü. `private.weather_fetch_points()` noktalarını 0,1°'ye oturtup tekilleştirir (yarım, sıfırdan uzağa; hattaki `snap` ile aynı), zamanı gelen hücreleri döndürür ve `last_attempt_at` yazar (`for update skip locked` benzeri, iki koşu aynı hücreyi almaz): hiç denenmemiş; ya da son başarıdan 5 saat geçmiş ve `expires_at` geçmiş; hatadan sonra en erken 1 saat. Dönen: `grid_lat`, `grid_lon`, `elevation_m` (aynı hücrenin `era5_land` `weather_cell` yüksekliği, yoksa boş), `last_modified` |
| `public.record_weather_forecast(p_payload jsonb)` | Yalnız servis rolü. `{source, grid_lat, grid_lon, status, http_status, error, expires_at, last_modified, fetched_at, issued_at, elevation_m, method_version, steps}`. Durumu günceller; `ok` ise koşuyu ekler (aynı `issued_at` varsa yazmaz). Geçersiz yük: `invalid_input`, `detail` alan adı (aralıklar: t −80..70, rh 0..100, w ≥ 0, p ≥ 0, adımlar artan ve çakışmasız, en fazla 200) |
| `private.dispatch_weather_forecast()` | pg_cron `weather-forecast`, `23 * * * *`. Vault'ta `weather_forecast_url` ve `orchados_cron_secret` yoksa hiçbir şey yapmaz (`private.dispatch_payment_reconcile` kalıbı) |
| `public.work_forecast(p_parcel_ids uuid[], p_as_of timestamptz default null)` | Personel (`authz.user_org_ids()`); izinli olmayan parsel içeren istek `forbidden`, boş ya da 500'den fazla parsel `invalid_input`. Sahip, izleyici ve demo ziyaretçisi okuyamaz. `jsonb` (aşağıda). `p_as_of` verilirse o ana kadar çekilmiş koşular ve günlük satırlarla (karar sonradan aynı girdiyle yeniden hesaplanabilir) |

`work_forecast` çıktısı:

| Anahtar | İçerik |
| --- | --- |
| `as_of` | Kullanılan an |
| `parcels[]` | `parcel_id`, `lat`, `lon` (gün doğumu için), `cell` (`"37.1,37.4"`; konum yoksa null) |
| `cells{}` | Hücre anahtarı → `source`, `issued_at`, `fetched_at`, `elevation_m`, `steps[]` (en yeni koşu: en büyük `issued_at`, `fetched_at ≤ as_of`), `recent[]`, `rain[]`; koşu yoksa `steps` boş dizi, `issued_at` null |
| `recent[]` | Son 48 saatin saatlik serisi: `at`, `t`, `rh`, `p`; her saat için o saatten önce çıkmış en yeni koşunun adımı (6 saatlik adımda `p`/6). Kapsanmayan saat yoktur |
| `rain[]` | Son 30 yerel gün (bugün hariç): `day`, `p` (mm), `t_mean`, `source` (`era5_land`, `forecast`; sentetik ortamda `synthetic`). Gün gün: geçerli `weather_daily` satırı (`private.weather_daily_asof`, aynı hücre); yoksa o günün 00.00'ından önce çıkmış ve günü tam kapsayan en yeni koşu (6 saatlik adım yerel güne orantılı bölünür); yoksa gün listede yoktur |

`met_norway` varsa o, yoksa `synthetic` koşu kullanılır; `met_norway` hücresinde yağış geçmişi `synthetic` günlük satırdan alınmaz.

## 4. Edge Function `weather-forecast`

`POST`, `x-orchados-cron-secret` (sabit zamanlı karşılaştırma; `verify_jwt = false`, `supabase/config.toml`). Mantık `_shared/forecast/` altında saf ve Vitest ile sınanır (`Deno.serve` sarmalı ince; `payments` kalıbı). Adımlar: `WEATHER_FORECAST_USER_AGENT` yoksa 503 `not_configured` (hücre talep etmeden); `forecast_claim_targets` → sırayla GET (10 sn zaman aşımı, gzip, en fazla 4 ondalık) → 200: ayrıştır ve `ok`; 203: aynısı, uyarı günlüğü (kullanımdan kalkan sürüm); 304: `not_modified`; 403/429: kaydet ve koşuyu bitir; diğerleri `error`. Cevap `{claimed, recorded, not_modified, failed}`. Parsel kimliği günlüğe ve isteğe girmez.

## 5. Kural motoru

`supabase/functions/_shared/workability/` (filo planlayıcısının Edge Function'ı da kullanır; web `apps/web/src/lib/workability/` altından yeniden dışa aktarır): saf TypeScript, girdisi `work_forecast` çıktısı, faaliyet (`scan`, `mowing`; çok hizmetli filo için `spraying`, `tillage`, `workability-v2`), çamur sınıfı (`walk`, `wheeled`, `tillage`), şimdi; çıktısı gün listesi. Sürüm `workability-v1`, parametreler tek dosyada. Kural değişirse sürüm artar. Motor sunucuda çalışır (Server Component) ve filo planlayıcısında (`fleet-planner`, biçme, ilaçlama ve toprak işleme günlerinin kararı; ilaçlamada gönderme anında `sprayDispatchCheck`, `dispatch.ts`).

Gün çıktısı: `day`, `verdict` (`suitable`, `risky`, `unsuitable`, null), `confidence` (`high`, `medium`, `low`, null), `bestWindow` (yerel saat aralığı), `reasons[]` (kod, değerler, `level`: `blocking`, `risk`, `info`), `mud` (M değeri, sınıf).

## 6. Ekranlar (yalnız `/operasyon`)

- **Gün şeridi:** hizmet talebi sayfasında planlama formunun üstünde (`mowing`), ziyaret planlama ve ziyaret sayfasında (`scan`; platform boşsa `wheeled`, `walk` farklıysa yan yana). 9 gün; renk tek başına anlam taşımaz (simge ve metin). Gün 6–9 soluk. Seçili/planlı gün işaretli.
- **`/operasyon/hava`:** önümüzdeki 9 günde planlı ziyaretler (`periodic_scan`, `verification`, `inventory`…, çalışma isteyen türler) ve `scheduled` hizmet talepleri; gün sırasıyla, durum ve nedenleriyle; `unsuitable` olanlar önce. Panoda (`/operasyon`) yarın ve öbür gün `unsuitable` iş sayısı.
- Alt not ve atıf her yerde. Tahmin yoksa "Tahmin yok" yazar, ekran çalışmaya devam eder; planlamayı hiçbir durumda engellemez.

## 7. İnsan eylemi

1. Edge secret'ı `WEATHER_FORECAST_USER_AGENT` (ör. `orchadOS/1.0 <şirket sitesi>`), test ve pilot.
2. Vault'ta `weather_forecast_url` (`https://<ref>.supabase.co/functions/v1/weather-forecast`); `orchados_cron_secret` zaten var.

## 8. Sonraya kalanlar

- Saha kaydı: ziyaret çamur yüzünden yapılamazsa `visit_blocked.detail = mud`; biçme ertelemesinde kodlu neden (uzman-ajan-onerileri 9.9). Eşikler 30 ziyaret ya da bir kıştan sonra var olan kayıtlarla kalibre edilir (`workability-v2`).
- Karar anlık görüntüsü (motor çıktısının saklanması); bugün `p_as_of` ile yeniden hesaplanır.
- Sahibe don ve sıcak uyarısı; robotun takvimi API'den okuması.
- **Sahip kararı (30 Kasım 2026):** ön kontrole çamur (zemin) sorusu eklenmez (9.9 ve 9.10'daki öneri).
