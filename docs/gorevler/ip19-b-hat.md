# İP19-B Hava verisi: hat komutları ve günlük iş akışı

**Dalga 1.** A (veritabanı) ile paralel. A'nın yazma fonksiyonu `private.record_weather(p_payload jsonb)` ve `private.weather_fetch_points()` henüz yok; sözleşmeye göre yaz, veritabanına dokunan testleri fonksiyon yoksa atla (`pytest.skip` gerekçesiyle).

## Koordinatör notları (27 Kasım 2026)

1. **Taban ve dal:** `origin/claude/ip19-weather`'dan `claude/ip19-b-hat` dalını aç. PR'ı **`claude/ip19-weather`'a** aç: `gh api repos/yusuftiryaki/orchadOS/pulls -f title='İP19-B: …' -f head=claude/ip19-b-hat -f base=claude/ip19-weather -F body=@<dosya>` (`gh pr` engelli). PR açıklaması Türkçe. **PR birleştirme, `main`'e ya da başka dala gönderme, force-push yok.**
2. **Sözleşme bağlayıcıdır:** [veri-modeli.md](../veri-modeli.md) "Hava verisi (İP19)" (yük biçimi, sütun adları, gün tanımı, soğuklama porsiyonu kuralı), [metodoloji.md](../metodoloji.md) 9.1. Sapman gerekirse PR'da açıkça yaz; dokümanı değiştirme.
3. **Gizli bilgi yok:** CDS anahtarı yalnız ortam değişkeninden (`CDSAPI_KEY`, isteğe bağlı `CDSAPI_URL`) ya da `~/.cdsapirc`'den. Testler ağa çıkmaz; gerçek CDS çağrısı yok.
4. **Soru sorma, karar ver;** kararları PR'da listele. **Son mesaj:** dal, PR adresi, commit'ler, test komutları ve sonuçları, sapmalar, takip işleri.

## Sahip olduğun yollar

`services/pipeline/src/orchados_pipeline/weather/` (yeni paket), `services/pipeline/tests/` altında `test_weather*.py`, `services/pipeline/src/orchados_pipeline/cli.py` (yalnız alt komut kaydı), `services/pipeline/pyproject.toml` ve `uv.lock` (bağımlılık), `services/pipeline/README.md` (yeni bölüm), `.github/workflows/weather-data.yml` (yeni).

## Önce oku

`CLAUDE.md`, `docs/veri-modeli.md` "Hava verisi (İP19)", `docs/metodoloji.md` 9.1, `services/pipeline/README.md`. Kalıplar: alt komut kaydı (`demo/cli.py`, `lidar/cli.py`), `psql` ile yükleme (`demo/loader.py`: yerelde `docker exec ... psql`, uzakta `psql "$..._DB_URL"`, `-v ON_ERROR_STOP=1 -1`), iş akışında oturum havuzu adresi ve ortam secret'ları (`.github/workflows/demo-data.yml`).

## İş

1. **Türetme (`weather/derive.py`), saf fonksiyonlar, kapsamlı birim testli:**
   - Saatlik UTC seriden yerel güne (Europe/Istanbul, UTC+3) toplama: `t_min_c`, `t_max_c`, `t_mean_c` (saatlik ortalama), `rh_mean_pct` (çiy noktasından), `wind_mean_ms` (10 m u/v'den hız, FAO-56 denklem 47 ile 2 m'ye), `solar_mj_m2`, `precip_mm`, `hours_count`.
   - **ERA5-Land birikimli alanlar:** `tp` ve `ssrd` UTC günü başından (00 UTC) birikimlidir; saatlik değere çevirirken 01 UTC'de sıfırlanmayı doğru ele al (ECMWF belgesine göre; testte elle kurulmuş örnek).
   - `et0_mm`: FAO-56 Penman-Monteith günlük (denklem 6), basınç hücre yüksekliğinden ya da yüzey basıncından, net ışınım FAO-56 bölüm 3'e göre (enlem, gün, Rso). FAO-56 Ek'teki örnek hesapla (Example 18) test.
   - `chill_hours`: 0 ≤ T ≤ 7,2 °C saat sayısı.
   - `chill_portions`: Dinamik Model (Fishman ve ark. 1987; Erez ve ark. sabitleri), her sezon 1 Kasım 00:00 yerel saatten saat saat sıralı; günlük satır o günün katkısı. Bilinen bir referans uygulamayla (ör. R `chillR::Dynamic_Model` yayımlanmış örnek değerleri) karşılaştıran test; bulamazsan sabitleri ve kaynağı kodda belgele.
2. **Kaynaklar (`weather/sources.py`):**
   - `era5_land`: `cdsapi` ile `reanalysis-era5-land` saatlik; değişkenler `2m_temperature`, `2m_dewpoint_temperature`, `total_precipitation`, `surface_solar_radiation_downwards`, `10m_u_component_of_wind`, `10m_v_component_of_wind`, `surface_pressure`; hücre yüksekliği için `geopotential` (sabit alan). Noktaları 0,1° gride oturt, tekilleştir, ay ay ve küçük bir alan kutusuyla iste, indirilenleri önbellekte tut (`.weather-cache/`, git'e girmez). Yerel günü tamamlamak için önceki UTC gününün son 3 saati de gerekir. Geçici/kesin: kaynağın verdiği bilgiye göre; yoksa son 3 aydaki günleri `preliminary` say. GRIB ya da NetCDF okumak için hafif bir bağımlılık seç (ör. `xarray` + `netCDF4` ya da `cfgrib`), gerekçeni PR'a yaz.
   - `synthetic`: anahtar istemeyen, tohumlu, aynı girdiye aynı çıktıyı veren saatlik seri (mevsimsel ve günlük sıcaklık eğrisi, Gaziantep'e benzer kış donları ve yaz 38 °C üstü günler, kış ağırlıklı yağış). Web ve demo bununla çalışacak.
3. **Komutlar (`orchados-pipeline weather ...`):**
   - `fetch --source era5_land|synthetic (--points-from-db --target local|remote | --point LAT,LON ...) --from YYYY-MM-DD --to YYYY-MM-DD --out <dosya.json>`: `private.record_weather` yükünü (`cells[]`, `daily[]`) yazar. Porsiyon sürekliliği için gerekirse sezon başından çeker.
   - `normals --source ... --period 1991-2020 ... --out`: hücre başına takvim günü ortalamaları (`precip_mm`, `chill_hours`, `chill_portions`; `02-29` için artık yılların ortalaması) → `normals[]`. ERA5-Land'den 30 yıl ağır bir iştir: ay ay, önbellekli, kaldığı yerden devam eden.
   - `load <dosya.json> --target local|remote [--dry-run]`: `psql` ile `select private.record_weather(...)`; `--dry-run` geri alır. Uzakta `WEATHER_DB_URL` ve `PGPASSWORD`.
   - `update --target local|remote --source era5_land|synthetic [--dry-run]`: noktaları veritabanından alır; her hücre için eksik günleri (yeni hücrede önceki su yılının 1 Ekim'inden), son 10 günü ve kesinleşmiş olabilecek geçici günleri çeker ve yükler; normali olmayan hücreler için `normals`'ı çalıştırır (ya da `--skip-normals`). Tekrar çalıştırılabilir.
   - Her komut `method = weather_daily`, `method_version` (paket sürümü ya da ayrı `WEATHER_METHOD_VERSION`), `dataset`, `fetched_at` yazar.
4. **İş akışı `.github/workflows/weather-data.yml`:** günlük zamanlama (ör. 04:30 UTC) ve `workflow_dispatch` (`project: test|pilot`, `action: update|normals`, `dry_run`). Yalnız `main`'de (`if: github.ref == 'refs/heads/main'`). Zamanlanmış çalışma test ve pilot için matris. Her iş kendi GitHub Environment'ında (`test`, `pilot`) ve demo-data ile aynı yolla oturum havuzu adresini bulur (`SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_REF`, `SUPABASE_DB_PASSWORD`); ek secret `CDSAPI_KEY`. Secret'lar yalnız ihtiyaç duyan adımlara verilir; eksikse iş açık bir hatayla durur. Önbellek `actions/cache` ile.
5. **Belgeler:** `services/pipeline/README.md`'ye "Hava verisi" bölümü (komutlar, ortam değişkenleri, CDS hesabı ve ERA5-Land lisans onayı adımları). CLAUDE.md'ye eklenecek komut satırını PR açıklamasına yaz (CLAUDE.md'ye dokunma).

## Doğrulama

`cd services/pipeline && uv run pytest` (tamamı) ve `uv run ruff check` / proje lint'i neyse. Yerel Supabase'de A'nın migration'ı yoksa `update --source synthetic --target local`'ı fonksiyon bulunamadı hatasının anlaşılır olduğunu göstererek dene; varsa uçtan uca dene ve sonucu PR'a yaz.
