# services/pipeline

İşleme istasyonunda çalışan Python işleme hattı (İP4). Bir saha oturumunun ham verisinden konumlu panoramalar ve ağaç kesitleri üretir, çıktıları yerel bir klasöre ve `outputs.json` manifestine yazar, sonra Supabase'e yükler (kayıtlar veritabanına, dosyalar `media` depolama alanına; bkz. [Yükleme](#yükleme)).

Bkz. [docs/plan.md](../../docs/plan.md), [docs/teknik-mimari.md](../../docs/teknik-mimari.md), [docs/veri-modeli.md](../../docs/veri-modeli.md).

## Komutlar

```bash
cd services/pipeline
uv sync                                     # bağımlılıklar (numpy, opencv-python-headless, pydantic, httpx)
uv run pytest                               # tüm testler (~8 dk); Supabase kapalıysa entegrasyon testleri atlanır
uv run ruff check . && uv run ruff format --check .

uv run orchados-pipeline synth /tmp/ornek   # sentetik oturum klasörü üret (--session-id, --parcel-id)
uv run orchados-pipeline run /tmp/ornek     # tüm aşamalar
uv run orchados-pipeline run /tmp/ornek --trees-from-db   # ağaç konumları veritabanından
uv run orchados-pipeline upload /tmp/ornek.processed/v0.1.0_<hash> --session-id <uuid>   # Supabase'e
uv run orchados-pipeline run /tmp/ornek --boundary          # ayrıca köşelerden sınır sürümü (veritabanı)
uv run orchados-pipeline demo load --target local --verify   # demo turu verisi (aşağıda, "Demo verisi")
```

Her aşama ayrıca tek başına çalışır ve bir önceki aşamanın kaydettiği dosyayı okur:

```bash
uv run orchados-pipeline ingest    <oturum> [--out KÖK] [--params params.json]
uv run orchados-pipeline position  <oturum> ...
uv run orchados-pipeline sync      <oturum> ...
uv run orchados-pipeline frames    <oturum> ...
uv run orchados-pipeline panoramas <oturum> ...
uv run orchados-pipeline crops     <oturum> [--trees agaclar.json | --trees-from-db [--session-id <uuid>]] ...
uv run orchados-pipeline coverage  <oturum> [--trees agaclar.json | --trees-from-db [--session-id <uuid>]] ...
uv run orchados-pipeline presence  <oturum> ...
uv run orchados-pipeline outputs   <oturum> ...
uv run orchados-pipeline boundary  <oturum> [--session-id <uuid>] [--dry-run]   # köşelerden sınır
uv run orchados-pipeline params    [--hash]   # varsayılan parametreler
uv run orchados-pipeline run       <oturum> [--trees-from-db] --upload --session-id <uuid> [yükleme seçenekleri]
uv run orchados-pipeline synth     <klasör> --trees-from-db --parcel-id <uuid> [--rows 1-2] [--positions 1-5]
uv run orchados-pipeline synth     <klasör> --boundary-walk   # taramadan önce sınır yürüyüşü
uv run orchados-pipeline synth     <klasör> --missing S1-2,S3-4 --planted S2-7 --skip-aisle 1   # kapsama ve var/yok sınaması
```

RTKLIB (`convbin`, `rnx2rtkp`) ve ffmpeg `core` devcontainer'ında kurulu. RTKLIB gerektiren test, araç yoksa atlanır.

## Girdi: oturum klasörü

Oturum klasörünün yapısı, `session.json` (kök, saha uygulaması + operasyon), `gnss/session.json` (ESP32), `gnss/events.csv` (İP2 biçimi, altı sütun) ve QR saat kodu biçimi bileşenler arası sözleşmedir; tek kaynağı **[docs/arayuzler.md](../../docs/arayuzler.md)**.

```
<oturum>/
  session.json        kök oturum dosyası: session_id, parcel_id (zorunlu); camera_height_m,
                      scan_platform, camera_yaw_offset_deg, rig_id, calibration_id, ...
                      (opsiyonel)
  gnss/gnss.ubx       ESP32 kaydedicisinden ham UBX (NAV-PVT ve/veya RXM-RAWX/SFRBX)
  gnss/events.csv     ESP32 olayları, İP2 biçimi
  gnss/session.json   ESP32 oturum dosyası
  video/*.mp4         equirectangular 360° video (2:1), bir ya da birden çok parça
  base/*              (opsiyonel) baz/CORS RINEX gözlem ve navigasyon dosyaları
  trees.json          (opsiyonel) ağaç konumları; --trees ile başka yerden de verilebilir,
                      --trees-from-db ile veritabanından okunur
```

Hattın bu sözleşmeye özgü davranışı (ayrıntı `docs/arayuzler.md`'de):

- `events.csv` başlıklı altı sütunlu biçimde okunur (`events.py`); eski dört sütunlu biçim açık hatayla reddedilir. `gps_time_ns` boş ama PPS çapası doluysa zaman çapadan yeniden hesaplanır ve olay `gps_time_derived` olarak işaretlenir.
- İki `session.json` ayrı modellerle okunur (`SessionInfo`, `LoggerSession`) ve `manifest.json`'da `session` ve `logger` olarak durur. `session_id` / `parcel_id` uyuşmazlığı (ve `session_start` olayındaki parselin uyuşmazlığı) ingest hatasıdır.
- `qr_sync` olaylarının payload'ındaki QR değeri olayın GPS zamanıyla ve videodaki QR okumalarıyla karşılaştırılır; sonuç `sync.json`'da `qr_sync_checks` olarak yazılır, büyük farklar uyarı verir.
- Video parçaları dosya adı sırasıyla, kesintisiz ardışık bölümler olarak kabul edilir; kamera saati parçalar boyunca sürer.
- `base/` içindeki dosyalar uzantıya değil RINEX başlığına göre (gözlem / navigasyon) sınıflandırılır.
- `trees.json`: `[{"tree_id", "slot_code", "lat", "lon"}]` ya da `{"trees": [...], "empty_slots": [{"slot_code", "lat", "lon"}]}` (boş yerler isteğe bağlı). Gerçek kullanımda ağaç konumları veritabanından gelir (`--trees-from-db`, bkz. [Ağaç konumları veritabanından](#ağaç-konumları-veritabanından)).

Sözleşme testleri (`tests/test_contract.py`) İP2 README'sindeki örnek `events.csv` ve `session.json` bloklarını `tests/data/ip2_readme_*` kopyalarından okur ve kopyaların README ile birebir aynı kaldığını denetler. Sentetik oturum üretici (`synth`) de bu biçimleri üretir.

## Aşamalar

| Aşama | Ne yapar | Çıktı |
| --- | --- | --- |
| `ingest` | Klasörü doğrular; her dosyanın SHA-256'sını, boyutunu ve rolünü yazar. Eksik ya da bozuk girdilerin hepsi tek bir hatada listelenir. | `manifest.json` |
| `position` | Baz verisi varsa RTKLIB ile PPK (`convbin` UBX → RINEX, `rnx2rtkp` kinematik çözüm), `.pos` ayrıştırılır. Baz yoksa NAV-PVT'den yörünge, `ppk_status: no_ppk`. PPK sonuç vermezse NAV-PVT'ye düşer, `ppk_failed` (parametreyle kapatılabilir). | `trajectory.json`, `ppk/` |
| `sync` | Videonun başındaki ve sonundaki QR kodlarını okur, kamera saati → GPS zamanı için ofset ve doğrusal kayma (ppm) hesaplar; aykırı okumaları MAD ile eler. | `sync.json` |
| `frames` | Aday kareleri (vars. 5 kare/sn) çıkarır; konumu yörüngeden zaman enterpolasyonuyla, yönü hareket yönünden bulur; Laplacian varyansıyla netlik skoru verir; yörünge boyunca her 3,5 m'lik dilimde en net kareyi seçer. Medyanın %35'inden bulanık kareler seçilemez. | `frames.json` |
| `panoramas` | Seçilen kareleri 4K (3840×1920) ve 2K (1920×960) WebP olarak, her biri için yan dosya JSON'la yazar. | `panoramas/` |
| `crops` | Her ağaç için yakın panoramalardan (1–12 m) açı ve mesafeyi hesaplar, ağaca bakan gnomonik kesit çıkarır, dört ana yönün her birinden en iyisini 1024×1024 JPEG ve yan dosya JSON olarak yazar. Konumu olan boş yerler için de aynı kesitleri çıkarır (`crops/slot_<kod>_<yön>.jpg`, `crops.json` → `slot_crops`; var/yok kontrolü için). Kullandığı ağaç listesini çalıştırma klasörüne `trees.json` olarak kaydeder. Envanter oturumunda ve konumu olmayan parselde kesit üretmez (durum `crops.json`'da). | `crops/`, `trees.json` |
| `coverage` | Kapsama kalite kapısı: her aktif ağaç hangi yönlerden ve ne kadar iyi görüldü, parselde kapsanan ağaç oranı ve eşik, kör nokta hücreleri. Ayrıntı: [Kapsama raporu](#kapsama-raporu) | `coverage.json` |
| `presence` | Ağaç var/yok: kesitlerde ağaç görünüyor mu (`tree_visible`: evet / hayır / belirsiz), boş yerlerde fidan sinyali. Ayrıntı: [Ağaç var/yok kontrolü](#ağaç-varyok-kontrolü) | `presence.json` |
| `outputs` | Tüm çıktıları türleri, hash'leri, kaynakları (lineage) ve hat sürümüyle listeler. | `outputs.json` |
| `boundary` | Oturumun köşe olaylarını veritabanından okur, köşeleri yörüngeden konumlar, poligonu denetler ve parselin yeni sınır sürümünü yazar (`run --boundary` ile de çalışır). Ayrıntı: [Sınır köşelerinden sınır sürümü](#sınır-köşelerinden-sınır-sürümü) | `boundary.json` |

Hat ayrıca şunları içerir ama sahada henüz kullanmaz:
- `sync.estimate_lag()`: iki açısal hız sinyali (1 boyutlu ya da N×3) arasındaki gecikmeyi FFT ile normalize çapraz korelasyon ve parabolik alt-örnek inceltmeyle bulur (ince zaman eşleme). `sync.heading_rate_signal()` LiDAR'sız kitte referans olarak GNSS izinden yön değişim hızını üretir.

## Çıktı klasörü ve sürümleme

Varsayılan çıktı kökü oturum klasörünün yanındaki `<oturum>.processed/` klasörüdür (`--out` ile değişir). Her çalıştırma şuraya yazar:

```
<kök>/v<hat sürümü>_<parametre hash'inin ilk 12 hanesi>/
  params.json manifest.json trajectory.json sync.json frames.json
  panoramas.json panoramas/pano-<gps_ms>_4k.webp, _2k.webp, .json
  trees.json crops.json crops/<tree_id>_<N|E|S|W>.jpg, .json  crops/slot_<kod>_<yön>.jpg, .json
  coverage.json presence.json
  outputs.json  ppk/ (yalnızca baz verisi varsa)
  boundary.json (yalnızca boundary aşaması çalıştıysa)
```

- Başka bir sürüm ya da parametreyle yeniden işlemek yeni bir klasör açar; eski sonuçlar silinmez.
- Aynı girdi ve parametrelerle tekrar çalıştırmak bayt bayt aynı çıktıyı üretir. Çıktılarda işlem anının zaman damgası yoktur. Bu, testlerde doğrulanır.
- Parametre hash'i, tüm parametrelerin kanonik JSON'unun SHA-256'sıdır (`orchados-pipeline params --hash`).

### outputs.json

[veri-modeli.md](../../docs/veri-modeli.md)'deki Capture/Asset ayrımını izler:

- `captures`: ham girdiler. `capture_id` dosyanın SHA-256'sı; `kind`: `session_meta`, `logger_session`, `gnss_raw`, `gnss_events`, `video`, `base_obs`, `base_nav`.
- `assets`: türetilmiş dosyalar. `asset_id` dosyanın SHA-256'sı; `kind`: `manifest`, `trajectory`, `time_sync`, `frame_selection`, `panorama`, `panorama_preview`, `tree_crop`. Her birinde `file` (yol, hash, boyut, medya türü, piksel boyutu), varsa `sidecar`, `pose` (WGS84, EPSG:4979, yön, yatay belirsizlik, çözüm kalitesi), `gps_time_ns`, `quality_score`, ağaç kesitlerinde `subject` (tree_id, slot_code, yön), `derived_from` (kaynak capture'lar ve üst asset'ler) ve `producer_stage`.
- `pipeline`: ad, sürüm, parametre hash'i ve parametrelerin kendisi.
- `crops_status`: `crops.json`'daki durum (`ok`, `no_tree_positions`, `inventory_session`); ağaç listesi verilmediyse `null`.

### Panorama yan dosyası (`pano-<gps_ms>.json`)

`panorama_id`, `session_id`, `gps_time_ns`, `utc`, `pose` (lat, lon, height_m elipsoidal, heading_deg, sd_h_m, quality), `quality_score`, `sharpness`, `source_video` + `source_video_sha256`, `frame_index`, `camera_s`, `image` ve `preview` (hash'leriyle), `producer` (hat, sürüm, parametre hash'i, aşama).

Panorama kuralı: orta sütun `heading_deg` yönüne bakar; azimut sağa doğru (yukarıdan bakınca saat yönünde) artar; üst satır zenit, alt satır nadirdir. `heading_deg` = hareket yönü + `camera_yaw_offset_deg` (kamera önü hareket yönüne hizalı varsayılır; değilse session.json ya da parametreyle düzeltilir).

`quality_score` (v0): `min(1, netlik / medyan netlik) × konum katsayısı` (fix 1,0; float 0,7; dgps 0,5; single 0,4).

### Kesit yan dosyası (`<tree_id>_<yön>.json`)

`tree_id`, `slot_code`, `direction` (kameranın ağacın hangi tarafında olduğu: `N` = kuzeyden bakış), `panorama_id`, `panorama_sha256`, `distance_m`, `azimuth_deg` (kameradan ağaca, kuzeyden saat yönünde), `yaw_in_panorama_deg`, `pitch_deg`, `fov_deg`, `score`, `image`, `producer`.

Kesit seçimi: her yönde `exp(-((d − 4 m) / 3 m)²) × (0,5 + 0,5 × quality_score)` skoru en yüksek panorama. Kesit merkezi zeminden 1,5 m yükseklikteki gövde/taç noktasına bakar; görüş açısı 5 m'lik tacı sığdıracak şekilde 50°–110° arasında seçilir.

## Zaman

Hattaki tüm zamanlar **GPS zamanı, GPS başlangıcından (1980-01-06 00:00:00) bu yana tam sayı nanosaniye**dir (artık saniye yok). UTC yalnızca gösterim için yazılır (GPS − UTC = 18 s, 2017'den beri).

- NAV-PVT'de zaman `iTOW`'dan alınır; GPS haftası UTC tarih alanlarından çözülür.
- `.pos` dosyasında hem `hafta + TOW` hem takvim biçimi, hem GPST hem UTC okunur. Hattın ürettiği yapılandırma GPST + TOW yazar.
- Kamera saati: `gps_ns = offset_ns + kamera_s × 1e9 × (1 + drift_ppm × 1e-6)`; `kamera_s`, ilk video parçasının ilk karesinden itibaren `kare_no / fps`.

## QR zaman kodu biçimi

Biçim (`OQ1:<gps_time_ms>[:<oturum_etiketi>]`), yenileme hızı ve saha uygulaması kuralları: [docs/arayuzler.md → QR saat kodu](../../docs/arayuzler.md#qr-saat-kodu). Hattın tarafı:

- Okunan değere yenileme aralığının yarısı (`sync.qr_refresh_ms / 2`) ve varsa `sync.qr_display_latency_ms` eklenir. Etiketi başka oturuma ait QR'lar elenir.
- Arama penceresi önce her `sync.qr_coarse_stride` karede bir (vars. 5) okunur; yalnız okunan bir QR'ın çevresindeki kareler `sync.qr_frame_stride` adımıyla (vars. 1) tek tek okunur. QR saniyelerce gösterildiği için kaba geçiş onu kaçırmaz; QR'ı olmayan bir pencere (ör. bitiş QR'ı unutulmuşsa) tam taramanın beşte biri kadar sürer. 8K `.insv`'de bir karenin okunması ~1,7 sn'dir.
- `.insv`'de her merceğin ayrı bir video izi vardır. QR önce birinci mercekte aranır; orada `sync.min_pairs`'ten az okuma varsa öbür mercek de taranır ve en çok okuma veren mercek kullanılır (ikinci iz PyAV ile okunur; OpenCV yalnız ilk izi okur).
- Hat, okunan her kare için (kamera zamanı, GPS zamanı) çifti çıkarır ve doğrusal uydurma yapar. Başlangıç ve bitişin ikisinde de QR varsa kayma da hesaplanır, yoksa sadece ofset (`qr_offset_only`). Hiç QR okunamazsa hat durur; `sync.manual_offset_ns` parametresiyle elle ofset verilebilir.
- Kit kamerayı kendisi sürdüyse (`video/camera_clock.csv`, `docs/arayuzler.md`), QR okunmaz: kitin (GPS zamanı, kamera medya saati) çiftleri uydurulur (`method = camera_clock`). Yalnız gidiş-dönüş süresi (`rtt_us`) en düşük %30'daki çiftler kullanılır (`sync.camera_rtt_quantile`); GPS zamanı boş (saat kilitli değil) satırlar atlanır. Kamera ekseni ilk parçanın ilk karesidir (`ins_meta_dump`'tan `first_timestamp_ms`, ortam değişkeni `ORCHADOS_INSV_META`); parçalar arası boşluk `part_starts_camera_s`'te taşınır ve art arda dizilimden 50 ms'den çok sapma uyarı verir. CSV, kilitli satır ya da `ins_meta_dump` yoksa yukarıdaki QR yoluna dönülür. `sync.camera_qr_compare = true` ise QR de okunup kamera saatiyle taramanın ortasında karşılaştırılır; fark `sync.camera_qr_max_diff_ms`'i (vars. 50) aşarsa uyarı verir (dönen model yine kamera saatidir; vars. kapalı, 8K videoda QR taraması yavaş).
- `qr_sync` olayları uydurmada kullanılmaz, yalnızca çapraz kontrol içindir (`qr_sync_checks`; eşikler `sync.qr_event_max_diff_ms`, `sync.qr_event_video_max_gap_s`).

## Parametreler

Tüm parametreler `params.py`'de tanımlıdır; `--params dosya.json` ile kısmen ya da tamamen değiştirilir. Örnek:

```json
{"frames": {"slice_m": 4.0}, "sync": {"qr_search_s": 30}}
```

## Yükleme

`orchados-pipeline upload <çalıştırma klasörü> --session-id <uuid>` bir çalıştırmanın çıktılarını Supabase'e yükler. `--session-id` veritabanındaki `public.session` satırıdır; kurum ve parsel bu satırdan okunur. `outputs.json`'daki `session_id` ve `parcel_id` bu satırla aynı olmalıdır (saha uygulaması `session.json`'a veritabanı kimliğini yazar), değilse hiçbir şey yazılmadan hata verilir. `run --upload --session-id <uuid>` işlemenin ardından aynısını yapar.

Kamera yüksekliği ayarlanabilir; personel ön kontrolde ölçüp girer (`public.session.camera_height_m`, yöntem `scan_platform`). Ziyarette bir yükseklik kayıtlıysa ve çalıştırmanın kullandığı `camera_height_m` ondan 5 cm'den fazla farklıysa yükleme hiçbir şey yazmadan reddedilir: kesitler ve var/yok kutuları yanlış yükseklikle izdüşürülmüştür, `session.json`'a ziyaretin değeri yazılıp yeniden işlenir. Ziyarette kayıt yoksa `session.json`'daki değerler ziyarete yazılır (yükseklik yalnızca açıkça verildiyse). Yöntem farkı yalnızca uyarıdır.

### Kimlik

Hat, operasyon (`ops`) rolündeki bir kullanıcının e-posta ve parolasıyla oturum açar ve her istekte o kullanıcının belirtecini gönderir; satır bazlı yetki kuralları ve depolama kuralları geçerlidir. **Servis anahtarı kullanılmaz.** Ortam değişkenleri (değerler repoya girmez; `.env` kök `.gitignore`'da):

```bash
# services/pipeline/.env (örnek, değersiz)
SUPABASE_URL=
SUPABASE_ANON_KEY=
ORCHADOS_EMAIL=
ORCHADOS_PASSWORD=
```

```bash
set -a && . ./.env && set +a
uv run orchados-pipeline upload ../../data/s.processed/v0.1.0_<hash> --session-id <uuid>
```

Yerelde: `pnpm db:status` adresi ve anahtarı verir; kullanıcı `ops@example.com`, parola `orchados-dev`.

### Ne yüklenir

| Ne | Nereye | Ayrıntı |
| --- | --- | --- |
| Ham kayıtlar: 360° video, UBX, `events.csv`, iki `session.json`, baz RINEX | Sadece `capture` satırı; dosya ham veri deposunda ya da istasyonda kalır | Oturum `orchados-ingest pull` ile depodan geldiyse (`<oturum>/.orchados/manifest.json` içinde `location`) `uri` deponun adresidir: `s3://<kova>/raw/<org>/<parcel>/<oturum>/video/VID_0001.mp4`, `az://...`, `file://...`. Yerel klasörde ve manifestte aynı hash'le bulunmayan dosyada `uri` = `station://<istasyon>/<mutlak yol>`, ör. `station://ist-01/data/oturumlar/s/video/VID_0001.mp4` (ikincisinde uyarı). Kurallar: [arayuzler.md → Ham kayıtların adresi](../../docs/arayuzler.md#ham-kayıtların-adresi-captureuri). İstasyon adı `--station` (varsayılan: makine adı); oturum klasörü `--session-dir` (varsayılan: `<oturum>.processed` klasörünün yanındaki `<oturum>`). Türler: `video_360`, `gnss_raw` (UBX ve RINEX), diğerleri `other`; dosyanın rolü `metadata.role`'da. `started_at`: video için QR saat modelinden, diğerleri için kaydedicinin başlangıcı |
| Panorama önizlemesi (2K) | `asset` + `media` alanı | `kind = panorama`, `pose.variant = preview` |
| Tam panorama (4K) | `asset` + `media` alanı | `kind = panorama`, `pose.variant = full`. **Varsayılan olarak yüklenmez** |
| Ağaç kesiti | `asset` + `media` alanı | `kind = tree_crop`, `tree_id` slot koduyla bulunur (aşağıda) |
| Boş yer kesiti | `asset` + `media` alanı | `kind = tree_crop`, `tree_id` boş, `pose.subject = slot`, `pose.slot_id`, `pose.slot_code`. Yer hâlâ boşsa yüklenir; o arada ağaç girdiyse uyarıyla atlanır |
| Yörünge (`trajectory.json`) | `asset` + `media` alanı | `kind = trajectory` |
| Kapsama özeti (`coverage.json`) | `coverage_report` satırı | `record_coverage_report()`; eşiğin altındaysa ya da kör nokta varsa veritabanı bir ek ziyaret isteği açar. [Kapsama raporu](#kapsama-raporu) |
| Var/yok sonuçları (`presence.json`) | `measurement` (+ `measurement_evidence`) | `record_tree_presence()`: ağaç başına `tree_visible`, kaynak `algorithm`, kesitler kanıt; boş yerde yalnız "evet". Kesitler (`tree_crop`) yüklenmiyorsa yazılmaz |
| `manifest.json`, `sync.json`, `frames.json`, yan dosya JSON'ları | Yüklenmez | İç ara çıktılar; içerikleri `capture`/`asset` satırlarına ve `pose` alanına aktarılır |

- **Nesne adı:** `org/<org_id>/parcel/<parcel_id>/<sha256>`, `asset.uri` = `storage://media/` + bu ad ([arayuzler.md → Medya depolama](../../docs/arayuzler.md#medya-depolama)). `pose` alanları: [arayuzler.md → Asset `pose` alanı](../../docs/arayuzler.md#asset-pose-alanı).
- **Seçim:** `--only preview,tree_crop,trajectory` (varsayılan). Türler: `panorama` (4K), `preview` (2K), `tree_crop`, `trajectory`.
- **Lineage:** `outputs.json`'daki `derived_from` → `asset_source`. Kaydedilmeyen üst öğeler (iç JSON'lar, seçilmeyen türler) atlanır. Önizleme ← video + yörünge; kesit ← tam panorama, o yüklenmediyse aynı karenin önizlemesi (`pose.panorama_asset_id` de aynı kuralla).
- **Ağaç eşleme:** Kesitin `slot_code`'u (ör. `S5-12a`) parseldeki `slot.code` ile, slot da aktif `tree` kaydıyla eşleştirilir. Elle verilen `trees.json`'daki `tree_id` kullanılmaz. Kesitler veritabanından okunan ağaçlarla kesildiyse (`crops.json` → `trees_source: database`) kesitteki `tree_id` de slotun bugünkü aktif ağacıyla aynı olmalıdır; işlemeden sonra slota yeni bir ağaç girdiyse kesit yüklenmez ("active tree changed since processing" uyarısı). `upload --trees-from-db` kesitlerin veritabanı ağaçlarıyla kesilmiş olmasını şart koşar; değilse hiçbir şey yazmadan hata verir. Eşleşmeyen kesit yüklenmez, raporda uyarı olarak listelenir.
- **Sıra:** capture → asset (dosya, satır, lineage) → kapsama özeti → var/yok ölçümleri → oturum durumu.
- **Oturum durumu:** Yükleme tamamlanınca `planned` ya da `captured` olan oturum `processed` olur; `processed`, `in_review`, `published` (ve `cancelled`) değiştirilmez.

### Tekrar çalıştırma

- Aynı çalıştırmayı ikinci kez yüklemek hiçbir şey eklemez: var olan nesneler atlanır (klasör listesiyle), `capture` oturum + `content_hash` ile, `asset` oturum + `content_hash` + `pipeline_version` ile bulunur, eksik lineage satırları tamamlanır.
- Sıra her asset için dosya → satır → lineage'dır; yarıda kesilen yükleme aynı komutla kaldığı yerden tamamlanır. Oturum durumu en sonda değişir.
- Hat sürümü değişip yeniden işlenince yeni `asset` satırları eklenir, eski sürümün satırları kalır. Bayt bayt aynı dosya depoda tek nesnedir; satırlar onu paylaşır. Bunun için şemada içerik hash'i kurum başına değil, `capture`'da oturum başına, `asset`'te oturum + hat sürümü başına benzersizdir (`supabase/migrations/20261020160000_content_hash_per_session.sql`). Aynı sürümde yalnızca parametreleri farklı bir çalıştırmanın aynı dosyası mevcut satırla eşleşir (satırdaki `params_hash` ilk yüklemeninkidir).

### Ağaç konumları veritabanından

`run --trees-from-db` (ayrıca `crops --trees-from-db`) kesitleri envanterdeki ağaçlara göre keser:

- Kimlik yüklemedekiyle aynıdır: ops kullanıcısıyla oturum açılır (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `ORCHADOS_EMAIL`, `ORCHADOS_PASSWORD`); servis anahtarı yok, satır bazlı yetki kuralları geçerli (`trees_db.py`).
- Oturum `session.json`'daki `session_id` ile (ya da `--session-id`) `public.session`'dan bulunur; parseli `session.json`'daki `parcel_id` ile aynı olmalıdır.
- Parseldeki **aktif** ağaçlar slotlarıyla okunur: `tree_id` = `tree.id`, `slot_code` = `slot.code`, konum = `slot.position` (WGS84), `position_uncertainty_m`, ayrıca bilgi için `local_x_m` / `local_y_m`. Boş slotlar ve kayıp ağaçlar atlanır. Sıra: sıra no, yer no, ek harf.
- Kesitlerin `subject` alanında veritabanındaki `tree_id` ve `slot_code` olur. Okunan liste çalıştırma klasörüne `trees.json` (`orchados.trees/1`, `source: database`) olarak yazılır; aynı klasörden `crops` aşaması tekrar çalıştırılabilir.
- **Kesit üretilmeyen durumlar** hata değildir; sadece panorama üretilir, durum `crops.json`'da `status` ve `outputs.json`'da `crops_status` olarak yazılır, komut özetinde görünür:
  - `inventory_session`: oturum türü `inventory` (veritabanındaki `session.kind` ya da `session.json`'daki `kind`). Envanter taramasının amacı konumları bulmaktır.
  - `no_tree_positions`: parselde konumu olan aktif ağaç yok (envanter öncesi).
- Konumu olmayan tek tek slotlar (`unlocated_slots`) kesit almaz; parselin geri kalanı kesilir ve `outputs.json`'a uyarı düşülür.
- **Karar:** `slot.position` yokken `local_x_m`/`local_y_m`'den konum türetilmez. Yerel koordinatlar ofis aracında konumla birlikte yazılıyor; ayrıca dönüşüm (parsel başlangıcı + sıra azimutu, UTM ızgara yakınsaması ~1°) parsel ölçeğinde metrelerce hata verebilir ve kesiti yanlış ağaca bağlar.

**Sentetik veriyi parsele uydurma:** `synth --trees-from-db --parcel-id <uuid>` sahneyi parseldeki aktif ağaçların gerçek konumlarıyla kurar (`--trees dosya.json` aynısını dosyadan yapar). `--rows 1-2` ve `--positions 1-5` sürülecek sıraları ve sıra içindeki yerleri seçer (iki uç dahil); yol, seçilen her sıranın iki yanındaki ara yollardan (sıra aralığının yarısı kadar yanından) gidip gelir, böylece her ağaç kuzeyden ve güneyden görülür. Sıra yönü sıradaki ilk ve son ağaçtan, sıra aralığı parseldeki sıraların medyan aralığından bulunur. Yakındaki bütün parsel ağaçları çizilir. Seed parselinde `--rows 1-2 --positions 1-5` 136 m'lik yol ve ~74 sn'lik video verir. `--start-utc` ve `--seed` her koşuya ayrı dosya hash'leri sağlar.

## Kapsama raporu

`coverage` aşaması (`coverage.py`) metodolojinin kapsama kalite kapısını hesaplar ([docs/metodoloji.md](../../docs/metodoloji.md) bölüm 10). Kural ve eşikler `params.coverage`'dadır, dolayısıyla parametre hash'ine girer:

| Parametre | Varsayılan | Anlamı |
| --- | --- | --- |
| `min_view_score` | 0,2 | Yeterli bakış: kesit skoru (`crops.view_score`: ideal mesafeye yakınlık × panorama kalitesi) en az bu. Kalite 1'de ~0,2–7,8 m |
| `min_directions` | 2 | Yeterli bakışlar en az bu kadar farklı yönden (N, E, S, W: kameranın ağaca göre yeri) gelmeli … |
| `min_view_spread_deg` | 150 | … ve ikisi arasında ağaçtan bakışta en az bu kadar açı olmalı (karşı yüzler). Tek bir düz koridordan eğik bakışların açısı en çok `2·acos(yanal uzaklık / 7,8 m)`: 8 m sırada 118°. Böylece aynı koridordan 45° eğik bakan "E" kesiti ağacın öbür yüzü sayılmaz |
| `parcel_threshold` | 0,95 | Parselin geçmesi için kapsanan aktif ağaç oranı (uzmanla kesinleşecek) |
| `cell_m`, `blind_spot_min_trees`, `blind_spot_min_share` | 10 m, 2, 0,5 | Kör nokta: en az 2 kapsanmayan ağacı olan ve ağaçlarının en az yarısı kapsanmayan 10×10 m hücre |

- **Bakışlar** kesit aşamasının aday bakışlarıdır (aynı mesafe aralığı, geometri ve skor, `crops.candidate_views`). Kesit dosyası gerekmediği için envanter taraması da (kesit üretilmez) ağaç konumları olunca aynı şekilde ölçülür.
- **Hücreler** yakın plan listesiyle aynı kuraldır ([docs/arayuzler.md → Yakın plan listesi](../../docs/arayuzler.md#yakın-plan-listesi-ve-uzman-istekleri)): parselin en yeni sınırının (yoksa ağaçların) sınırlayıcı kutusunun güneybatı köşesinden doğu/kuzey metre, `x = Δboylam · R · cos(güney)`, `y = Δenlem · R`, R = 6 371 008,8 m. Sınır kutusu `--trees-from-db` ile veritabanından okunur.
- **`coverage.json`:** ağaç başına yönler (kesit skoru ve mesafesi, yeterli mi), yeterli yönler, en iyi kesit skoru, en yakın panorama mesafesi, bakış açısı yayılımı, kapsandı mı, hücresi; parsel özeti (aktif, kapsanan, oran, eşik, sonuç, eksik, kör nokta, ek ziyaret gerekiyor mu); kapsanmayan ağacı olan hücreler (köşeleri, eksik ağaçların yer kodları); kural (parametreler). Konumlu ağaç yoksa `status = no_tree_positions`, özet yok.
- **Yükleme:** özet `coverage_report` tablosuna yazılır (`record_coverage_report`, yalnız ops; ekleme-yalnız; aynı çalıştırma tekrar yüklenirse yeni satır açılmaz, yeniden işleme yeni rapor ekler). Oran, sonuç ve "ek ziyaret gerekiyor" veritabanında sayılardan hesaplanır. Karar ve alanlar: [docs/veri-modeli.md → Kapsama raporu](../../docs/veri-modeli.md#kapsama-raporu).
- **Yeniden tarama görevi:** Rapor eşiğin altındaysa ya da kör nokta varsa veritabanı (tetikleyici) mevcut uzman isteği mekanizmasıyla bir **ek ziyaret isteği** açar: `followup_request`, tür `extra_visit`, kaynak (`origin`) `pipeline`, notunda oran, eksik ağaçlar ve kör nokta hücreleri. Operasyon bunu panoda uzman istekleriyle birlikte, kaynağıyla görür ve bir ziyarete bağlar. Bir ziyaret için tek istek açılır: yeniden işleme ikinci istek açmaz (operasyon iptal etmiş olsa bile); daha yeni rapor eşiği geçerse hâlâ açık olan istek kapanır. Yükleme raporu isteği yazar (`extra visit request <id>: open`).
- **Envanter:** Envanter taramasında kesit yoktur ve ağaç konumları ofis üçgenlemesinden sonra gelir. Envanter kaydedildikten sonra kapsama ayrıca ölçülür ve yüklenir:
  ```bash
  uv run orchados-pipeline coverage <oturum> --trees-from-db   # aynı çalıştırma klasörüne coverage.json
  uv run orchados-pipeline upload <çalıştırma> --session-id <uuid> --trees-from-db
  ```
  Uzmanın envanter onayı (`approve_inventory`) bu raporu denetler (aşağıda).
- **Envanter onayı:** Envanter oturumunun en yeni kapsama raporu eşiğin altındaysa `approve_inventory` reddeder (`inventory_incomplete`, ayrıntı `coverage_below_threshold: <oran>/<eşik>`). Uzman raporu gerekçesiyle kabul edebilir (`waive_coverage`; kim, ne zaman, neden rapora yazılır), o zaman onay geçer. Raporu olmayan oturumda (eski veri) davranış değişmez.

## Ağaç var/yok kontrolü

`presence` aşaması (`presence.py`; yöntem `crop_greenness`, sürüm `0.1.0`) envanterdeki ağaçların hâlâ yerinde olup olmadığını ve boş yerlere dikim yapılıp yapılmadığını kesitlerden basit bir görüntü sinyaliyle denetler (MVP Modül 4, adım 5). Model yok; gövde tespit modeli (`trunk_label` etiketleriyle) ileride bunun yerini alır, o zaman yöntem ve sürüm değişir.

- **Sinyal:** Kesitte bitki örtüsü pikselleri: renklilikte (her kanal / toplam) aşırı yeşil `2g − r − b > 0,10` ve en parlak kanal ≥ 40. Kesit ağacın konumuna bilinen mesafe ve eğimle baktığı için (yan dosya: `distance_m`, `pitch_deg`, `fov_deg`), ağaçta yerden yükseklik ve genişlikle tanımlı kutular piksele izdüşürülür:
  - **üst taç kutusu** (2,5–4,0 m, ±1,5 m): yetişkin ağacın tacı doldurur; bir sonraki sıranın 6–8 m daha uzaktaki ağacı daha alçak ve küçük görünür, buraya yetişmez;
  - **bütün kutu** (0,5–4,0 m, ±1,5 m): ağacın yerindeki her yeşil (arkadaki ağaçlar ve ot dahil).
- **Bakış başına:** üst kutunun ≥ %25'i yeşilse `present`; bütün kutunun ≤ %3'ü yeşilse `absent`; arası `ambiguous`; skoru 0,2'nin altındaki kesit ya da çok karanlık / patlamış kutu `unusable`.
- **Ağaç başına** (`tree_visible`): bir bakış `present` ise **evet**; hiçbir bakış `present` değilse ve en az iki farklı yönden bakış `absent` ise **hayır** (yerinde duran ağaç her yönden kutuyu doldurur; arkadaki ağaç o yönü yalnız `ambiguous` yapar); diğer her durum **belirsiz**. Yanlış "hayır", "belirsiz"den kötüdür: tacı üst kutuya yetişmeyen genç ağaç ya da arkasında başka sıra olan boşluk belirsiz kalır.
- **Mevsim:** Yapraklı aylar dışında (`leafy_months`, Nisan–Ekim; ay ziyaretin UTC ayı) yeşillik bir şey söylemez: bütün ağaçlar belirsiz (`leafless_season`).
- **Boş yerler:** Konumu olan ve aktif ağacı olmayan yerler de kesilir; fidan kutusunda (0,2–2,0 m, ±1,0 m) en az iki yönden ≥ %10 yeşillik **evet** = "yeni dikim olabilir". Uzmana öneri olarak düşer; envanter değişmez.
- **`presence.json`:** yöntem, sürüm, ay, yapraklı mı; ağaç ve boş yer başına değer, neden (`green_crown:N,S`, `no_vegetation:N,S`, `ambiguous`, `leafless_season`, …) ve bakış başına kutu oranları, parlaklık, durum, kesitin SHA-256'sı. Parametreler `params.presence`'ta.
- **Yükleme:** `record_tree_presence()` (yalnız ops) her ağaç için bir `tree_visible` ölçümü (kaynak `algorithm`, yöntem + sürüm + parametre hash'i, belirsizlik yok) ve kanıt olarak o ağacın yüklenen kesitlerini yazar; boş yerlerde yalnız "evet" yazılır (yer konulu ölçüm). Aynı çalıştırma tekrar yüklenirse yeni satır açılmaz. Kesitler veritabanı ağaçlarından kesildiyse ağaç kimliği bugünkü aktif ağaçla aynı olmalı; değilse atlanır ve uyarı verilir.
- **Uzman:** "hayır" ağacı zorunlu incelemeye sokar (uzman panelinde "ağaç görünmüyor"); "Yok" sınıfını yalnız uzman verir. Özet sayfasında "İşleme hattı" bölümü kapsamayı, görünmeyen ağaçları ve yeni dikim önerilerini gösterir.
- **Bilinen sınırlar:** Yeşil ot, gölge ve arka plandaki ağaçlar sinyali şaşırtabilir; sık dikimli bahçede eksik ağaç çoğunlukla "belirsiz" çıkar (yanlış "evet" olabilir, yanlış "hayır" için iki yönden boş görüntü gerekir). Kuru ama ayakta duran ağaç yapraklı dönemde "hayır" çıkabilir; uzman bunu "Kuru" olarak sınıflar. Kutular düz zemin ve kesit merkezinin ağaç konumunda olduğu varsayımıyla hesaplanır; konum hatası büyükse kutu kayar. Eşikler sentetik görüntülerle seçildi, pilotta gerçek kesitlerle ayarlanmalı.

## Sınır köşelerinden sınır sürümü

Saha uygulaması envanterde sınır yürüyüşünü oturum olayı olarak yazar (`public.session_event`: `corner` ve `boundary_corners`; biçim [docs/arayuzler.md → Sınır köşeleri ve kapsama](../../docs/arayuzler.md#sınır-köşeleri-ve-kapsama)). `boundary` aşaması (`boundary.py`) bunlardan parselin kesin sınır sürümünü üretir:

```bash
set -a && . ./.env && set +a
uv run orchados-pipeline run <oturum> --boundary            # aşamalar + sınır
uv run orchados-pipeline boundary <oturum>                  # sadece sınır (position aşaması çalışmış olmalı)
uv run orchados-pipeline boundary <oturum> --dry-run        # boundary.json yazılır, sürüm açılmaz
```

1. **Köşe listesi:** Oturumun `corner` ve `boundary_corners` olayları ops kullanıcısının belirteciyle okunur (servis anahtarı yok). En yeni `boundary_corners` (sıra `gps_time_ns`, eşitse `phone_time`) listedir; listede olmayan ve ondan önce işaretlenmiş köşe silinmiştir, ondan sonra işaretlenenler sona eklenir. Hiç liste yoksa işaretleme sırası. Listede veritabanında olmayan bir köşe olayı hatadır. Not ve işaretler (`markers`) rapora geçer.
2. **Köşe zamanı:** Olayın `gps_time_ns`'i. Olay telefon saatiyle zamanlandıysa (`time_source = phone`) ve kaydedicinin `events.csv`'sinde aynı numaralı bir `corner` satırı 10 sn içindeyse o satırın GPS zamanı kullanılır (`time_source = logger`).
3. **Konum** (köşe başına `source`):
   - `ppk`: yörünge PPK'lıysa (`trajectory.json`, `ppk_status = ppk`) ve o anda çözüm `fix` ise yörüngeden enterpolasyon; belirsizlik yörüngenin o anki yatay belirsizliği.
   - `phone`: yoksa olaydaki konum (`data.position`: kaydedicinin durum mesajındaki konum, PPK öncesi).
   - `logger`: o da yoksa kaydedicinin `gnss.ubx`'teki kendi NAV-PVT çözümü, eşleşen `events.csv` satırının zamanına en yakın (1 sn içinde) dönem.
   - `phone` ve `logger` konumlarının belirsizliği en az `boundary.fallback_min_uncertainty_m` (5 m) yazılır ve raporda işaretlenir. Hiçbiri yoksa hata.
4. **Poligon:** Köşeler yürüme sırasıyla. 3'ten az köşe, kendini kesen ya da değen kenar, alansız poligon hatadır. Alan yerel düzlemde (m² ve dönüm = m² / 1000).
5. **Kayıt:** `add_field_survey_boundary(p_session_id, p_ring, p_vertex_uncertainty_m, p_surveyed_at)` (`supabase/migrations/20261023120000_field_survey_boundary.sql`, yalnızca ops): parselin bir sonraki `public.boundary` sürümü, kaynak `field_survey`, `session_id`, `vertex_uncertainty_m` (köşelerin en büyüğü), `surveyed_at` (son köşenin zamanı). Sahip `approve_boundary` ile onaylar.
6. **Tekrar çalıştırma:** Aynı oturumun en yeni sürümü aynı köşeleri aynı sırayla ve aynı belirsizlikle taşıyorsa yeni sürüm açılmaz, o satır döner (`created: false`). Köşeler değiştiyse (ör. baz verisi gelip PPK yapıldı) yeni sürüm açılır; eskisi kalır.
7. **Rapor:** Komut çıktısı ve `boundary.json`: köşe sayısı, alan (m², dönüm), köşe başına kaynak, belirsizlik ve konum, uyarılar, yazılan sürüm (`record`: `boundary_id`, `version`, `created`, veritabanının `area_m2`'si).

**Kararlar:**
- Kaydedici yedeği için `events.csv` biçimi değişmedi: `corner` satırında konum yok, zaman var. "Kaydedicinin konumu" o satırın zamanındaki NAV-PVT çözümüdür (kaydedici aynı anda `gnss.ubx`'e yazar).
- PPK olmayan yörünge (`no_ppk`, `ppk_failed`) PPK sayılmaz; NAV-PVT çözümü RTK fixed görünse bile köşe yedek kaynaktan alınır ve işaretlenir.
- Sürüm yazma tek bir veritabanı fonksiyonunda: sürüm numarası parsel kilidi altında verilir (`add_owner_declared_boundary` ile aynı kilit), tekrar denetimi aynı işlemdedir.

**Sentetik sınır yürüyüşü:** `synth --boundary-walk` taramadan önce tarama yolunun 3 m dışındaki dikdörtgeni yürür (köşede 4 sn durarak): NAV-PVT kaydı yürüyüşü de kapsar, `events.csv`'ye her basış için `corner` satırı, `phone_events.json`'a telefonun oturum olayları yazılır (`public.session_event`'e eklenmeye hazır; `org_id`, `parcel_id`, `session_id` hariç). Yanlışlıkla basılan 4. köşe bir `boundary_corners` olayıyla silinir, 5. köşe listeden sonra eklenir; 2. köşede telefon konumu yoktur (kaydedici yedeği), 5. köşe telefon saatiyle 300 ms hatalı zamanlanır. Doğru köşeler ve alan `synthetic_truth.json`'da (`boundary_corners`, `boundary_area_m2`).

### Ücretsiz katman

Supabase ücretsiz planda 1 GB dosya alanı var ([docs/deployment.md](../../docs/deployment.md)). 20 dönümlük bir parselde (~300 ağaç, ~2,5 km tarama yolu, 3,5 m'de bir kare ≈ 700 panorama) kaba tahmin: 4K panoramalar ~1,5 GB, 2K önizlemeler ~350 MB, kesitler (300 ağaç × 4 yön) ~250 MB, yörünge birkaç MB. **Varsayılan bu yüzden önizleme + kesit + yörünge (~600 MB):** uzman paneli kesitleri, sahip portalı önizlemeyle panorama gezisini kullanır; 4K panoramalar istasyonda kalır ve gerektiğinde `--only panorama` ile sonradan eklenir. Ücretsiz katman bununla bile yaklaşık bir ziyaret taşır; pilotta Cloudflare R2 ya da Supabase Pro gerekir. Depolama `MediaStore` arayüzünün arkasındadır (`media.py`: `SupabaseMediaStore`, testler için `LocalMediaStore`); R2 için yeni bir uygulama yeterlidir.

### Testler

- `tests/test_upload.py`: Sahte veritabanı (`FakeCatalog`) ve yerel depo ile eşleme, tekrar çalıştırma, yarıda kesilme, durum geçişleri, yeni hat sürümü.
- `tests/test_boundary.py`: Köşe listesi kuralları (en yeni liste, silinen ve sonradan eklenen köşe, eşit zamanda `phone_time`), poligon denetimi (az köşe, kendini kesen ve değen kenar, alansız), sentetik yürüyüşte PPK'sız (telefon ve kaydedici yedeği), PPK'lı ve PPK boşluklu konumlama, sahte veritabanıyla kayıt ve tekrar çalıştırma.
- `tests/test_trees_db.py`: Sahte istemciyle veritabanından ağaç okuma (aktif ağaç, boş slot, konumsuz slot, sıra), panorama-yalnız durumlar, kesitlerin `tree_id` ile yüklenmesi, sentetik sahnenin parsele uydurulması.
- `tests/test_coverage.py`: Kapsama kuralı (iki koridor, tek koridor ve eğik bakışlar, uzak/zayıf bakış, eşik, atlanan koridor ve kör nokta hücreleri, tek eksik ağaç kör nokta değil), hücre kuralı (veritabanıyla aynı formül), parametre hash'i; sentetik taramada koridor atlama.
- `tests/test_presence.py`: Kesit geometrisinin izdüşümü, bitki maskesi, net görüntüler (yetişkin ağaç, açıkta boş yer) ve belirsiz durumlar (arkada sıra, genç ağaç, karanlık/patlamış, zayıf kesit), karar tablosu, kış; sentetik taramada kesilmiş ağaçlar, dikilmiş boş yer, kış taraması.
- `tests/test_checks_supabase.py` (`supabase` işareti): Seed parselinde orta koridoru atlayan tarama → kapsama eşiğin altında → hattın tek ek ziyaret isteği (tekrar yüklemede ve başka parametreyle yeniden işlemede ikinci istek yok); kesilmiş ağaç → `tree_visible = no` ve kesitleri kanıt, dikilmiş boş yer → `yes`, sahip yayından önce görmez.
- `tests/test_upload_supabase.py` (`supabase` işareti): Yerel Supabase'e karşı sentetik oturum → `run` → `upload`. Kendi oturumunu seed parselinde açar (sentetik slot kodları S1-1 … S3-4 orada aktif ağaçlı); kayıtların ve dosyaların oluştuğunu, ikinci yüklemenin bir şey eklemediğini, sahibin yayından önce kayıtları ve dosyaları göremediğini, saha personelinin dosya yükleyemediğini denetler. Önce kökte `pnpm install && pnpm db:start && pnpm db:reset`. Supabase'e ulaşılamazsa atlanır. Adres ve anahtar `SUPABASE_URL` / `SUPABASE_ANON_KEY`'den, yoksa `supabase status`'tan okunur.

### Uçtan uca zincir testi

`tests/test_chain_supabase.py` (`supabase` işareti) taramadan sahibin ekranına kadar zinciri yerel Supabase'e karşı, komut satırı üzerinden koşar:

1. ops, seed parselinde `planned` bir `periodic_scan` oturumu açar;
2. `synth --trees-from-db --rows 1-2 --positions 1-5` → `run --trees-from-db` → `upload --trees-from-db`; oturum `processed` olur, seçilen her ağacın kuzey ve güney kesiti vardır ve her kesit kesildiği veritabanı ağacına bağlıdır; kapsama özeti yazılır (parselin küçük bir kısmı tarandığı için eşiğin altında) ve hattın ek ziyaret isteği açılır;
3. uzman oturumu `in_review`'a alır, kesiti olan her ağaç için `save_expert_assessment` (ölçüm + kesitler kanıt olarak) çağırır; eksik ağaçlarla `publish_session`'ın reddedildiğini görür; kalan aktif ağaçlara da değerlendirme yazar ve yayımlar;
4. sahip, ziyaretin değerlendirmelerini `tree_latest_assessment`'te (her aktif ağaç için, beklenen sınıfla), asset'lerini ve kanıt bağlarını görür; bir kesitin imzalı adresinden inen dosyanın SHA-256'sı yüklenen dosyanınkiyle aynıdır;
5. yayından önce (yüklemeden sonra ve değerlendirmelerden sonra) sahip ziyaret satırını görür, başka hiçbir şeyi (capture, asset, değerlendirme, ölçüm, imzalı adres) göremez.

İkinci test (`test_boundary_walk_to_approval`) envanteri koşar: ops bir `inventory` oturumu açar; `synth --boundary-walk` (parsele uydurulmuş, sıra 1, yer 1–3); saha personeli `phone_events.json`'daki olayları `session_event`'e yazar; `run --trees-from-db --boundary` parselin yeni sınır sürümünü açar (kaynak `field_survey`, oturum, belirsizlik, zaman, köşeler); `boundary` tekrar çalıştırılınca yeni sürüm açılmaz; saha personeli onaylayamaz, sahip sürümü görür ve `approve_boundary` ile onaylar.

Adım süreleri `pytest -s` ile yazdırılır. Yerelde ~65 sn (tarama) ve ~25 sn (sınır) sürer (çoğu `run`).

**Test verisi:** Capture, asset, ölçüm ve bağ tabloları ekleme-yalnızdır, yayımlanmış ziyaret değiştirilemez; API kullanıcıları test verisini silemez. Kalırsa seed satırlarını sayan web testleri bozulabilir. Bu yüzden Supabase testleri açtıkları oturumları test oturumunun sonunda siler (`tests/supabase_util.py`): servis rolüyle `testing.purge_sessions` (`supabase/testing/purge.sql`; sadece yerel ve CI veritabanında var, `pnpm db:reset` yükler). Fonksiyon sadece o işlemde tetikleyiciler kapalıyken oturumu ve ona bağlı bütün satırları (oturum olayları, sınır sürümleri, bildirimler dahil) ve artık hiçbir satırın göstermediği `storage.objects` kayıtlarını siler. Bu bir test düzeneğidir; hat bunu yapmaz. `ORCHADOS_TEST_KEEP_DATA=1` veriyi bırakır (ör. web uygulamasında bakmak için); silme başarısız olursa pytest uyarı verir. pgTAP testleri başka takımların bıraktığı satırlardan etkilenmez (her dosya kendi işleminde `testing.reset_to_seed()` çağırır). CI'da pytest'ten sonra `pnpm db:test` çalışır ve bunu denetler.

## Demo verisi

Demo turunun (İP13, [docs/demo-turu.md](../../docs/demo-turu.md) §8–§10) sentetik veri kümesi, medyası ve yükleyicisi `orchados_pipeline.demo` paketindedir. Gerçek görüntü, gerçek kişi ya da telefon yoktur. Veri kümesinin ne olduğu, kimlikleri ve barındırılan projelere yükleme: [supabase/demo/tour/README.md](../../supabase/demo/tour/README.md).

```bash
uv run orchados-pipeline demo build   [--profile full|test] [--out KLASÖR] [--force] [--workers N]
uv run orchados-pipeline demo load    --target local|remote [--profile full|test] [--build KLASÖR]
                                      [--dry-run] [--reset-local] [--verify] [--demo-only] [--enable]
uv run orchados-pipeline demo enable  --target local|remote
uv run orchados-pipeline demo disable --target local|remote
uv run orchados-pipeline demo verify  --target local|remote
pnpm db:demo-tour [ek argümanlar]     # kökten: demo load --target local --verify --enable
```

| Modül | Ne yapar |
| --- | --- |
| `ids.py` | Akışlar arası sabit kimlikler (`de…`) ve öteki satırların `uuid5(de0f0000-…, "v<sürüm>:<tür>:<anahtar>")` kuralı |
| `dataset.py` | Sürüm 1: iki parsel, yerler, ağaçlar ve nitelikleri, ziyaretler ve kareleri, ziyaret başına sınıflar ve uzman değerleri, bulgular, yakın planlar, sorular, doğrulama kalemleri; sürüm 6'da A'nın iki kış taraması (`A-WIN26` 2026-01-20, `A-PRN26` 2026-02-24), kış uzman değerleri (`winter_values`) ve budama planı (`pruning_cuts`). Ziyaretin satır kimlikleri ziyareti getiren sürümle türetilir (`Visit.did`). Bütün rastgelelik `(sürüm, anahtar)` ile tohumlanır |
| `render.py` | Eşdikdörtgen çizici (işleme hattıyla aynı kural: orta sütun `heading_deg`, azimut sağa artar, üst satır zenit). Gökyüzü ve tepeler ziyaret başına bir kez çizilip karenin yönüne kaydırılır; zemin parselin dokusundan `cv2.remap` ile okunur; ağaçlar nesne nesne (elipsoit, silindir) yalnız açısal sınır kutularında z-buffer'la çizilir. Nadirde "orchadOS SENTETIK ORNEK" diski, kesit ve fotoğrafların köşesinde anahtarlı damga |
| `closeups.py` | Yakın plan makro sahneleri: yaprakçık (sağlıklı, kuru, sararmış), psil lekesi, kuru sürgün, kabuk ve zamk damlası, boş salkım |
| `build.py` | Derleme önbelleği: `.demo-build/v<sürüm>-<profil>/manifest.json`, `files/<sha256>` ve ziyaret başına işleme hattının çalıştırma dosyaları (`runs/<ziyaret>/outputs.json`, `panoramas.json`, `crops.json`, envanterde `coverage.json`, taramada `presence.json`, yaz taramasında `crown.json`, A'nın taramalarında `world.json`, kış taramalarında `skeleton.json` ve budamadan sonra `pruning.json`). Kış taramalarında ağaç başına bir kesit (en iyi yön). Kesitler `crops.candidate_views` ve `projection.gnomonic_crop` ile kesilir, kapsama `coverage.compute_coverage` ile hesaplanır. Kareler ayrı süreçlerde (spawn) çizilir |
| `lidar.py` | Veri sürümü 4: taramada her ağacın çizilen görünüşünden (`render.tree_shape`) sentetik LiDAR noktaları ve taç aşamasının (`lidar/crown.py`) raporu (`runs/<tarama>/crown.json`); değerler çizilen ağaca oturur, portalın taç çizimi kesit ve panoramada ağacın üstüne düşer |
| `sqlgen.py` | Tek SQL işlemi. Capture, asset, kaynak bağı, kapsama raporu ve varlık ölçümleri `upload.upload_run()`'ın kendisiyle, SQL yazan bir `Catalog` (`SqlCatalog`) üzerinden üretilir. LiDAR taç ölçümleri `crown.json`'dan, kış iskelet ve budama ölçümleri `skeleton.json` ve `pruning.json`'dan `lidar.upload.build_payload` ve `check_payload` ile. Her eklemede açık çakışma hedefi vardır |
| `loader.py`, `verify.py` | psql taşıması (yerel: `docker exec … psql`, uzak: `psql "$DEMO_DB_URL"`), ön kontrol, medya yükleme, kayıt satırı, doğrulama (kış taramaları, değerlendirmeleri, uzman ve LiDAR değerleri, dünya bulutları; derleme saklanan baytları tutuyorsa bulut dosyalarındaki iskelet, budanan dal ve kesimler), açma/kapama |
| `winter.py` | Sürüm 6 (İP17 Faz 2b): A'nın kış ağaçları. `lidar/synthetic.make_tree` ile çizilen ağacın boyu, tacı ve gövdesinden kurulan dal hiyerarşisi (yuvadan tohumlanır, iki taramada aynı), ağaç gibi eğik ve döndürülmüş; budamadan sonra `synthetic.prune` ile `pruning_cuts` kadar 2. sıra dal kesilir. `render.visit_shapes` her dal parçasını kabuk silindiri olarak çizer; aynı silindirlerden 1200 nokta/m² ve düz zeminden örneklenen bulutta gerçek `lidar skeleton` ve `lidar pruning` (`make_report`, varsayılan parametreler, ağaçlar paralel) ve iskelet ile budamayı taşıyan `lidar world` çalışır |
| `world.py` | Sürüm 5 (İP17 3D dünya): A'nın iki taramasına parselin sentetik LiDAR bulutu, panoramaların çizildiği sahneden (`render.visit_shapes`: taç elipsoitleri yaprak boşluklarıyla, gövde ve dallar, kazıklar, düz zemin) örneklenir; gerçek `lidar world` aşaması o ziyaretin kodlanmış panoramalarından renklendirir (`world_cloud` dosyası, `runs/<ziyaret>/world.json`), `sqlgen` asset satırını `lidar upload` ile aynı biçimde yazar. Panoramadan 3D dünyaya geçiş böylece dikişsizdir; taç ölçümleri sürüm 4'ün (`lidar.py`). Sürüm 14: dünya bulutu olan her ziyaretin (kış taramaları dahil) ağaç bulutları, aynı buluttan gerçek `lidar trees` aşamasıyla (`tree_clouds`, `runs/<ziyaret>/tree_clouds.json`; demo bütçesi `TREE_CLOUDS_PARAMS`) |
| `sources.py` | Kaynak bağdaştırıcısı: `synthetic`; ileride `showcase` (repo dışına yazar, henüz yok) |

**Profiller:**

| Profil | Tam panorama | Önizleme | Kesit | Yakın plan | Toplam | Süre (4 çekirdek) |
| --- | --- | --- | --- | --- | --- | --- |
| `full` | 3840×1920 WebP (85) | 1920×960 WebP (80) | 1024² JPEG (90) | 1600×1200 JPEG | ~91 MB, 748 dosya (iki yaz dünya bulutu ~3,5 MB, iki iskeletli kış bulutu ~2,9 MB; kış taramaları toplam ~29 MB) | ~3,5 dk derleme (4 çekirdek) |
| `test` | 1024×512 | 512×256 | 256² | 400×300 | ~9,8 MB (yaz dünya bulutları ~400 KB, kış ~670 KB) | ~60 sn |

Kalite ayarları işleme hattının varsayılanlarıyla aynıdır (`PanoramaParams`, `CropParams`). Önbellek, üreticinin kaynak hash'i (`generator_hash`) ve manifest hash'i tutuyorsa yeniden kullanılır. `generator_hash` bütün `orchados_pipeline` paketinin kaynağını ve `PipelineParams` varsayılanlarının hash'ini kapsar: derleme çekirdek hattı (çıktılar, kesitler, kapsama, izdüşüm) kullanır ve yükleyici çıktıyı `upload` ile okur, bu yüzden hattaki bir değişiklik de yeniden derletir. CI önbellek anahtarı da `services/pipeline/src/**`'yi kapsar.

**Örnek görüntüler** (repoya görüntü eklenmez; `demo build --profile test` ile üretilir):
- `A26-P12` (A, 2026, 2. koridor): kırmızımsı kahve toprakta sıralara paralel izler ve damla sulama borusu, iki yanda koyu yeşil, meyve salkımlı yetişkin ağaçlar ve sabah güneşinin attığı taç gölgeleri; arkada sıraların kaçış noktası, ufukta pus içinde alçak tepeler ve dağınık bulutlar; nadirde koyu disk ve dört kez tekrarlanan "orchadOS SENTETIK ORNEK A26-P12".
- `A26-S3-6-S` ve `A25-S3-6-S` (öne çıkan ağacın aynı yönden iki yılı): 2025'te dolu, koyu yeşil bir taç; 2026'da seyrek, kahve lekeli, içinden dalları görünen bir taç. Sol altta anahtarlı damga.
- `A26-S2-9-C1` (zamk yakın planı): koyu, çatlak kabuk dokusu üzerinde amber bir zamk damlası ve çevresinde ıslak yara halkası.

**Ön kontrol ve idempotentlik:** Sürüm kayıtlı ve `loaded_at` doluysa doğrulama geçtiğinde "already loaded" yazılır, baytlar karşılaştırılmaz. Yarım yükleme yalnız aynı derlemeyle (`dataset_sha256`) tamamlanır. Kayıt tablosu (`private.demo_org`, akış A) yoksa yerelde uyarı verilir, kayıt ve ayna adımları atlanır; `remote` reddedilir. Hedefte başka profilin medyası varsa yerelde `pnpm db:reset` ya da `--reset-local` önerilir. İkinci çalıştırma 0 satır ekler ve 0 dosya yükler.

**Medya:** Operasyon kişisine o çalıştırmaya özel rastgele bir parola verilir, yasağı kalkar; GoTrue parola girişiyle eksik nesneler `media` kovasına, varsa aynı yolla `demo-media` kovasına (`cache-control: max-age=31536000`) yüklenir; örnek dosyalar geri okunup hash'leri doğrulanır; `finally` bloğunda parola boşaltılır ve yasak `2999-01-01` olarak geri konur. Servis rolü anahtarı yalnız yerelde `--reset-local` (`testing.purge_org`) için kullanılır.

**Testler:** `tests/test_demo_dataset.py` (kimlikler, kişiler, telefon taraması, mevsim, sınıf dağılımı, nitelikler, erkek oranı, meyve yükü farkı, sezon dışı kod yok), `tests/test_demo_media.py` (test profilinin sıfırdan derlemesi 90 sn'nin altında ve ≤ 10 MB, full tahmini ≤ 150 MB, aynı makinede aynı bayt, ağacın beklenen sütunda olması, nadir ve köşe damgaları, yakın planlar, yaz ve kış dünya bulutları: kışta iskelet, budanan dallar ve kesimler), `tests/test_demo_sql.py` (her eklemede çakışma hedefi, adım sırası, silme/güncelleme yok, kişilerin boş token sütunları ve sonlu yasağı, `pose` alanları, ham kayıt adresleri, mevsim ve sürüm), `tests/test_demo_load_supabase.py` (`supabase` işareti: `--reset-local` ile yükleme, ikinci yükleme değişiklik yapmaz, doğrulama, geçici bir sahiple imzalı adresten ve `demo-media`'dan geri okuma, kişiler, Admin `listUsers`, bildirim yok, varsa kayıt satırı ve açma/kapama). Bu test demo verisini yüklü bırakır; pgTAP `reset_to_seed` ile etkilenmez.

## LiDAR ölçümleri

LiDAR'lı kitin kayıtlı nokta bulutundan ağaç başına ölçümler (İP16, araştırma). Yöntemler, sentetik doğruluk ve açık kararlar: [docs/lidar-olcumleri.md](../../docs/lidar-olcumleri.md). Girdi biçimi (`<oturum>/lidar/cloud.ply` + `cloud.json`): [docs/arayuzler.md](../../docs/arayuzler.md#kayıtlı-nokta-bulutu). Ham MCAP'ten bu bulutu kayıt adımı üretir (`lidar register`, `lidar process`); kaldıraç kolunu kitin kalibrasyon kaydından okur (`--calibration <dosya>`, `--calibration-from-db` ya da `<oturum>/calibration.json`; yoksa varsayılan ve en iyi `review`). Kurallar: [docs/arayuzler.md](../../docs/arayuzler.md#kayıtlı-nokta-bulutu).

```bash
uv run orchados-pipeline lidar synth /tmp/yaz                       # sentetik yapraklı parsel
uv run orchados-pipeline lidar synth /tmp/kis --leafless --pruned-copy /tmp/kis-sonra --cuts 3
uv run orchados-pipeline lidar crown /tmp/yaz                       # crown.json
uv run orchados-pipeline lidar skeleton /tmp/kis                    # skeleton.json
uv run orchados-pipeline lidar pruning /tmp/kis /tmp/kis-sonra      # pruning.json (sonraki oturumda)
uv run orchados-pipeline lidar world /tmp/yaz [--panoramas <çalıştırma>]  # world.owc + world.json (3D dünya)
uv run orchados-pipeline lidar trees /tmp/yaz [--panoramas <çalıştırma>]  # trees.otc + tree_clouds.json (tek ağaç 3D)
uv run orchados-pipeline lidar skeleton /tmp/kis-sonra                # iki taramanın envanteri aynı
uv run orchados-pipeline lidar world /tmp/kis-sonra                   # + iskelet, budanan dallar, kesimler
uv run orchados-pipeline lidar trunk-check /tmp/yaz [--trees <trees.json>]  # envanter konumları ↔ buluttaki gövdeler
uv run orchados-pipeline lidar upload /tmp/yaz.processed/lidar --session-id <uuid> --allow-unregistered [--dry-run]  # sentetik: kaydı yok
uv run orchados-pipeline lidar upload <çalıştırma klasörü> --session-id <uuid> [--dry-run]  # önce kayıt, sonra ölçümler ve dünya
```

| Modül | Ne yapar |
| --- | --- |
| `lidar/cloud.py` | PLY okuma/yazma, ağaç başına ayırma (Voronoi, 5 m), ağaç başına zemin düzlemi, yön kapsaması |
| `lidar/synthetic.py` | Doğruluğu bilinen parametrik fıstık ağaçları (gövde → ana kol → 2. ve 3. sıra, taç zarfı, yaprak kabuğu), budama, küçük parseller |
| `lidar/crown.py` | `lidar_crown`: `tree_height`, `crown_diameter`, `crown_volume`, `size_class` önerisi |
| `lidar/skeleton.py` | `lidar_qsm`: kış iskeleti; `scaffold_branch_count`, `wood_volume`, `fractal_dimension`. `make_report(…, workers=n)` ağaçları ayrı süreçlerde ölçer (sonuç aynı) |
| `lidar/pruning.py` | `lidar_pruning`: iki kış taraması; `pruned_wood_volume`, `pruned_wood_fraction`, `pruning_cut_count`, `pruning_status` önerisi; `make_report(…, workers=n)` |
| `lidar/world.py` | `lidar_world` (İP17): portalın 3D dünyasının renkli, seyreltilmiş bulutu `world.owc` (biçim: [docs/arayuzler.md](../../docs/arayuzler.md#3d-dünya-bulutu)) ve yan dosyası `world.json`. Taşıyanı (kameranın 1,5 m çevresi, zemin kalır) atar, vokselle (vars. 0,04 m) ve `max_points`'le (vars. 1,5 milyon) seyreltir, her noktaya ağacını verir (`extract_trees` kuralı; zemine 0,25 m'den yakın: 65535), panoramalardan renklendirir: her panorama için noktaların kendisinden kaba bir eşdikdörtgen derinlik tamponu; noktayı gören (örtülmemiş, silüet kenarında değil, nadirde değil, gök rengi değil) en yakın panoramanın pikseli, görülmeyen nokta en yakın renkli komşunun rengi. Panorama yoksa yüksekliğe göre gri, `colorized: false`. Sabit tohumla karıştırılmış sıra, `uint16` nicemleme; zaman alanı yok (H05). `--panoramas`: çalıştırma klasörü, `panoramas.json` ya da `pano-*.json` klasörü; verilmezse `<oturum>.processed` altındaki tek panoramalı çalıştırma. Kamera: poz konumu, yukarı = `pose.height_m − origin_height_m` (parametre `camera_height_m` verilirse yerel zemin + o). Kış (Faz 2b): oturumun `skeleton.json`'u varsa iskelet parçaları (her düğüm ile üst düğümü, yalnız durumu `ok` ağaçlar, 5 mm'den kısalar atılır), bu oturumu "sonra" alan `pruning.json` ve önceki taramanın `skeleton.json`'u varsa budanan alt ağaçlar (`segment_kind = 1`) ve kesimler; ağaç düzleminden bulut düzlemine `center_en` ve `ground_z` ile, önceki taramanınkiler hizalamanın tersiyle (`before_to_after`). Raporların hepsi aynı envanterle (ağaç konumları) yapılmış olmalıdır; değilse durur (`synth --pruned-copy` iki taramaya aynı `trees.json`'u yazar). Varsayılan: `<oturum>.processed/lidar/` altındaki raporlar, önceki iskelet oturum kimliğiyle komşu `*.processed/lidar/` klasörlerinde aranır; `--skeleton`, `--pruning`, `--before-skeleton`, `--no-skeleton`. İskeletsiz dosya Faz 2b'den öncekiyle bayt bayt aynıdır. Okuyucu: `read_world` |
| `lidar/trees.py` | `lidar_trees` (tek ağaç 3D, [tasarım](../../docs/superpowers/specs/2026-12-04-tek-agac-design.md) §3.1): ağaç başına bloklu bulut `trees.otc` (biçim: [docs/arayuzler.md](../../docs/arayuzler.md#ağaç-bulutları)) ve yan dosyası `tree_clouds.json`. Taşıyanın atılması, ağaç ataması ve renklendirme `world.py`'nin fonksiyonlarıdır (`drop_carrier`, `assign_trees`, `colour_points`; parametreleri `TreeCloudsParams.world`). 1,5 cm voksel, ağaç başına en çok 60 000 nokta (sabit tohumlu alt örnek, karışık sıra); bağlam: ağaca ait olmayan noktalar 4 cm vokselle, gövdeden taç yarıçapı + 1 m içinde (`crown.json`; yoksa 2,5 m), en çok 15 000. Blok başına `uint16` nicemleme; zaman alanı yok. Envanter (`trees.json`) gerekir. `--crown` (vars. `<out>/crown.json`), `--panoramas` (`lidar world` gibi). Okuyucu: `read_tree_clouds`. Ortak örnek: `tests/data/tree_clouds_sample.otc` |
| `lidar/advice/` | `lidar_pruning_advice` (İP22, araştırma, sentetik): sahte ustalar, etiketler, model, öneri, web paketi, cevaplar ([docs/budama-onerisi.md](../../docs/budama-onerisi.md)); `uv sync --extra advice` |
| `lidar/trunk_check.py` | `lidar_trunk_check` (araştırma, veritabanına yazmaz): envanterdeki gövde konumlarını (üçgenleme) buluttan envantersiz bulunan gövdelerle karşılaştırır. Gövde adayları kayıt adımının aramasıyla (`registration.trunk_candidates`, aynı seyreltme) ama daha alçak bantta (vars. zeminden 0,25–0,6 m; 0,5–1,5 m bandı yapraklı fıstıkta tacın eteğine ve ana kollara düşer) bulunur. Ağacın 2 m çevresinde yeterli nokta yoksa `not_scanned`; bire bir, en yakından başlayarak 1,5 m'ye kadar eşleme (`matched`, `missing`, eşlenmeyen aday `extras`). İstatistikler: uzaklığın ortancası, p95'i, en büyüğü, 0,5 m içindeki pay; sistematik kayma (envanter eksi bulut, doğu ve kuzey ortancası) ve o çıkarıldıktan sonra kalan uzaklıklar. Çıktı `trunk_check.json` (`orchados.lidar_trunk_check/1`) ve QGIS ya da web haritası için `trunk_check.geojson` (envanter noktaları, adaylar, kayma çizgileri). Yöntem ve sentetik doğruluk: [docs/lidar-olcumleri.md](../../docs/lidar-olcumleri.md) §3.1 |
| `lidar/upload.py` | Önce kayıt raporunu (`registration.json`; `--registration <çalıştırma klasörü>` ya da klasörün kendisi bir çalıştırma klasörüyse o) `record_lidar_registration` ile yazar; sonra raporları `record_lidar_measurements` ile `registration_id`'li olarak `public.measurement`'a yazar (ops kullanıcısı, ortam değişkenleri yükleme ile aynı); klasörde `world.owc` varsa onu `media` kovasına yükler ve `world_cloud` asset'i olarak kaydeder (konum bulutun orijini, `pose = {schema, point_count, crs: local_enu, registration_id}`, zaman yok); `trees.otc` varsa aynı yoldan `tree_clouds` asset'i (`pose = {schema, tree_count, crs: local_enu, registration_id}`). `rejected_auto` (ya da operasyonun reddettiği) kayıtta yalnız rapor yazılır. Kaydı olmayan ölçüm ve dünya bulutu `--allow-unregistered` olmadan reddedilir (yalnız demo ve sentetik veri). Tekrar çalıştırmak bir şey yazmaz; `--dry-run` bütün yükleri basar. Kurallar: [docs/arayuzler.md](../../docs/arayuzler.md#kayıtlı-nokta-bulutu) "Kaydın yüklenmesi" |

Çıktılar varsayılan olarak `<oturum>.processed/lidar/` klasörüne yazılır (`--out` ile değişir). Aynı girdi ve parametrelerle bayt bayt aynıdır. Testler: `uv run pytest tests/test_lidar_*.py` (~1 dk; yükleme entegrasyon testi yerel Supabase ister).

## Verim tahmini

Yaz taramasının ağaç kesitlerinde salkım sayımı ve ağaç ile parsel başına salkım ve yaş verim tahmini (İP18, araştırma; Faz 1 yalnız sentetik veriyle sınandı). Yöntem, model, kalibrasyon ve fazlar: [docs/verim-tahmini.md](../../docs/verim-tahmini.md). Girdi `crops` aşamasının çalıştırma klasörüdür (`crops.json` + kesitler); `lidar crown`'un `crown.json`'u varsa taç hacmi modele girer.

```bash
uv run orchados-pipeline yield synth /tmp/verim --seed 1 --stage blush     # sentetik kesitler + truth.json
uv run orchados-pipeline yield estimate /tmp/verim                          # yield/yield.json + detections.json
uv run orchados-pipeline yield eval /tmp/verim/yield/yield.json /tmp/verim/truth.json   # yield/eval.json
uv run orchados-pipeline yield calibrate <yield.json>... --reference referans.csv --out model.json   # saha (CSV repoya girmez)
uv run orchados-pipeline yield labels export <çalıştırma>... --out ~/etiket/parti-01 --limit 300 --prelabel  # CVAT partisi
uv run orchados-pipeline yield labels import <cvat-coco.zip> --batch ~/etiket/parti-01   # labels.json
uv run orchados-pipeline yield labels eval ~/etiket/parti-01                            # tespit ↔ etiket
```

| Modül | Ne yapar |
| --- | --- |
| `fruit/synth.py` | Sentetik kesit çalıştırması: küre öbeklerinden taç, üç küreden salkım, `crops` aşamasının görüş geometrisiyle z-tamponlu çizim; `truth.json` (ağaç başına toplam salkım, kesit başına görünen salkımlar) |
| `fruit/detect.py` | Tespit arayüzü ve `color` 0.1.0 (Lab eşikleri, morfoloji, bağlı bileşenler, birleşik lekeyi alana göre bölme); beklenen salkım boyu ve ağacın penceresi kesit geometrisinden |
| `fruit/estimate.py` | `yield_estimate` 0.1.0: görünen sayı → dört yöne ölçek → ln(N+1) modeli → ağaç p10/p50/p90, parsel toplamı (ağaçtan ağaca + sistematik hata), ölçüm satırları |
| `fruit/calibrate.py` | Referans ağaçlarla (elle sayım, hasat tartımı) ya da sentetik doğru cevapla model oturtma; en az 8 ağaç |
| `fruit/labels.py` | CVAT partileri: kesitlerden COCO 1.0 + `manifest.json` (ön etiket isteğe bağlı), CVAT dışa aktarımından `labels.json`, tespitin etiketlere göre kesinlik ve duyarlılığı. Kurulum: [deploy/cvat/README.md](../../deploy/cvat/README.md) |
| `fruit/evaluate.py` | Doğru cevapla karşılaştırma: ağaç sayım hatası, parsel hatası, aralık, tespit kesinliği ve duyarlılığı |
| `fruit/default_model.json` | Sentetik ön model (`status: synthetic`); bununla yapılan tahmin `uncalibrated` |

Varsayılan model şu komutlarla üretildi (tespit ya da sentetik sahne değişirse yeniden üretilir):

```bash
uv run orchados-pipeline yield synth /tmp/cal --rows 4 --trees-per-row 10 --seed 7 --stage blush
uv run orchados-pipeline yield estimate /tmp/cal
uv run orchados-pipeline yield calibrate /tmp/cal/yield/yield.json --truth /tmp/cal/truth.json \
  --out src/orchados_pipeline/fruit/default_model.json
```

Raporlar aynı girdi ve parametrelerle bayt bayt aynıdır. Testler: `uv run pytest tests/fruit` (~20 sn).

## Uydu gözlemi

Parsellerin Sentinel-2 NDVI'si (İP21). Kaynak, kural ve gizlilik: [docs/uydu-izleme.md](../../docs/uydu-izleme.md). Dosya okuma GDAL ister: `uv sync --extra satellite`.

```bash
uv run orchados-pipeline satellite fetch --boundary sinir.json --parcel-id <uuid> --from 2026-06-25 --to 2026-11-30 --out /tmp/uydu.json
uv run orchados-pipeline satellite load /tmp/uydu.json --target local --dry-run
uv run orchados-pipeline satellite update --target local
```

`update`, `private.satellite_targets()`'taki parselleri çeker: ilk kez 500 gün geriye (önceki yaz dahil), sonra son gözlemden 10 gün geriye. `--target remote`: `SATELLITE_DB_URL` (oturum havuzu, 5432) ve `PGPASSWORD`.

## Arazi katmanı

Parselin yükseklik, eğim, bakı, göreli konum, kapalı çukur ve yukarıdan gelen su göstergeleri (İP23, `terrain-v1`, kalibre edilmedi). Kaynak, kural ve gizlilik: [docs/arazi-katmani.md](../../docs/arazi-katmani.md). Yalnızca karo adresleri ve bayt aralıkları istenir; sınır ve parsel kimliği makineden çıkmaz. Dosya okuma GDAL ister: `uv sync --extra satellite`.

```bash
uv run orchados-pipeline terrain compute --boundary sinir.json --parcel-id <uuid> --boundary-id <uuid> --out /tmp/arazi.json
uv run orchados-pipeline terrain load /tmp/arazi.json --target local --dry-run
uv run orchados-pipeline terrain update --target local
```

`update`, `private.terrain_targets()`'taki parselleri (en yeni sınırı için satırı olmayanlar) hesaplar ve kaydeder; bir parselin hatası (`error: parcel <sıra>: ...`, kimlik ve koordinat yazılmaz) ötekileri durdurmaz, hata sayısı çıkış kodunu belirler. `--target remote`: `TERRAIN_DB_URL`, yoksa `SATELLITE_DB_URL` (oturum havuzu, 5432) ve `PGPASSWORD`. Günlük çalışma `satellite-data` iş akışında, uydu adımından sonradır.

## Simülasyon sahneleri

Bir tarama oturumundan Gazebo (Harmonic, SDF 1.10) ve OpenUSD bahçe sahnesi (`sim-scene-v1`). Kavram ve kararlar: [docs/simulasyon-sahneleri.md](../../docs/simulasyon-sahneleri.md); klasör ve ad sözleşmesi: [docs/arayuzler.md](../../docs/arayuzler.md) "Simülasyon sahneleri". USD için `uv sync --extra sim` (usd-core).

```bash
uv run orchados-pipeline sim demo-session /tmp/demo-a [--visit A-SCN26] [--workers 4]   # demo parseli A'nın sentetik taraması
uv run orchados-pipeline sim export /tmp/demo-a --out /tmp/sahne-a [--format sdf,usd] [--state wet] \
    [--surface otlu] [--cell 0.5] [--roughness-cell 0.1] [--materials materials.json] \
    [--parcel parsel.geojson] [--skeleton skeleton.json] [--georef] [--time 2026-07-14T09:00:00Z] [--derived]
GZ_SIM_RESOURCE_PATH=/tmp/sahne-a/gazebo/models gz sim /tmp/sahne-a/gazebo/world.sdf
uv run orchados-pipeline sim drive /tmp/sahne-a --out /tmp/kosu.json [--speed 0.5] [--timeout 900] [--world varyant.sdf] [--replay saha_kosusu.json]
uv run orchados-pipeline sim drive /tmp/sahne-a --scenario /tmp/senaryolar/scenarios/<id>.json --out /tmp/kosu.json [--gnss-policy stop|continue] [--link-policy stop|continue]
```

| Katman | Nasıl üretilir |
| --- | --- |
| Zemin | Hücre başına en alçak nokta (`--cell`, vars. 0,5 m). Çevresinin medyanından 0,3 m yüksek hücreler (taç, gövde) ve bulutun zemini görmediği hücreler görülmemiş sayılır, en yakın görülen hücrenin yüksekliğini alır; bir kez 3 x 3 ortalama. Ağ kesintisizdir. `--roughness-cell` malzemenin `roughness_rms_m` değeriyle tohumlu pürüz ekler |
| Gövde | `lidar trunk-check`'in gövde araması; envanter ağacına 1,5 m içinde eşleşen adayın çemberi (konum ve yarıçap). Bulamazsa envanter konumu, 0,08 m yarıçap, `source = default` |
| Taç | Ağacın gövde üstündeki noktalarının dışbükey kabuğu (en az 50 nokta, yoksa taç yok); kış iskeleti verilirse 2. sıraya kadar, 2 cm'den kalın dallar silindir olarak (`kind = branches`). Taç ağları ağaç yereldir (gövde tabanı başlangıç) |
| Etiketler | Parsel GeoJSON'u (lon, lat; `properties.role`: `boundary`, `no_go`, `entry`); verilmezse `<oturum>/parcel.geojson`. Sıra yönü ağaçlardan |
| Güneş | `--time`, yoksa bulutun başlangıç zamanı, yoksa tarama günü 09.00 UTC, yoksa 2026-06-15 09.00 UTC; NOAA güneş konumu. `--georef` yoksa zaman en yakın tam saate, açılar tam dereceye yuvarlanır (kesin zaman ve açı parselin yerini ele verir) |
| Malzeme | `--materials` (vars. `materials-v0`, tahmin). Gazebo yalnız sürtünmeyi (`mu`, `mu2`) uygular |

- **Zemin alanı:** sınır verilmişse sınırın kutusu + 5 m, yoksa bulutun kutusu.
- **Sürüm:** `scene_id` girdilerin (bulut, ağaçlar, parsel, iskelet, malzeme) ve parametrelerin hash'idir. Aynı klasöre aynı sahne yeniden yazılabilir; başka bir sahne reddedilir (yeni klasör).
- **Coğrafi konum:** yalnız `--georef` ile `scene.json`'a yazılır. Onsuz güneşin zamanı saate, açıları dereceye yuvarlanır.
- **USD (`usd/scene.usda`):** Z yukarı, metre ve kilogram (`metersPerUnit`, `kilogramsPerUnit` 1), `defaultPrim` `/World`. Bir `UsdPhysics.Scene` (yerçekimi −Z 9,81), yalnız statik çarpıştırıcılar: zemin üçgen ağın kendisi (`approximation = none`), yapraklı taç dış bükey kabuk (`convexHull`), kış dalları üçgen ağ (`none`; Gazebo da aynı ağla çarpışır), gövde silindir (`extent` yazılı). Zemine sahnenin durumundaki fizik malzemesi `physics` amacıyla bağlı (statik ve dinamik sürtünme `mu`, sekme 0; yuvarlanma direnci, pürüz ve batma `orchados:` öznitelikleri, motor uygulamaz). Görüntü için zemin, gövde ve taça birer `UsdPreviewSurface` malzemesi, güneş yönünde `/World/Sun` (DistantLight) ve gök dolgusu `/World/Sky` (DomeLight). Anlamsal etiketler (`ground`, `trunk`, `crown`) iki biçimde: `SemanticsLabelsAPI:class` (`semantics:labels:class`, Isaac Sim 5'in UsdSemantics şeması) ve eski `SemanticsAPI:Semantics` (`semanticType` `class`, `semanticData`); alıcı Replicator ile bölütleme doğru cevabı üretebilir. Ağaç prim adı `tree_<kimlik>` (USD'nin kabul etmediği karakterler `_`), asıl kimlik `orchados:treeId`. Dosya ASCII'dir (okunur, fark alınır); NVIDIA'nın doğrulayıcısı büyük diziler için ikili biçimi önerir: `usdcat scene.usda -o scene.usdc`.
- **Isaac Sim denetimi:** dosya Isaac Sim'de henüz açılmadı (GPU yok). Yapılanlar ve sınırları [docs/simulasyon-sahneleri.md](../../docs/simulasyon-sahneleri.md) §14.6'da. GPU'lu makinede: `scripts/isaac_check.py` (aşağıda). GPU'suz fizik denemesi: `scripts/newton_check.py` (NVIDIA Newton, CPU).

**Isaac Sim ve Newton denetim betikleri (`scripts/`):** hattın ortamında değil, kendi ortamlarında çalışır.

```bash
# RTX GPU'lu makine, Isaac Sim 5.x (pip, Python 3.11; ilk açılışta NVIDIA EULA'sını kendiniz kabul edin)
python3.11 -m venv ~/isaac && ~/isaac/bin/pip install "isaacsim[all,extscache]==5.1.0" --extra-index-url https://pypi.nvidia.com
~/isaac/bin/python scripts/isaac_check.py /tmp/sahne-a/usd/scene.usda [--seconds 5] [--vehicle] [--out isaac-check]

# GPU'suz: NVIDIA Newton (Warp, CPU), Python 3.12
uv venv -p 3.12 /tmp/newton && VIRTUAL_ENV=/tmp/newton uv pip install "newton[importers]==1.8.0" usd-core scipy
/tmp/newton/bin/python scripts/newton_check.py /tmp/sahne-a/usd/scene.usda [--seconds 5]
```

- **`isaac_check.py`:** sahneyi `SimulationApp` ile başsız açar; prim ve çarpıştırıcı sayar; açık zemine altı kutu bırakır, birini 3 m/sn ile bir gövdeye kaydırır (`--vehicle`: dört küresel tekerli basit bir gövde +x'e sürer); fiziği N saniye oynatır; kutuların alt yüzü ile altlarındaki zemin üçgeni arasındaki farkı (en çok 5 cm), hızlarını (5 cm/sn'den az), gövdedeki kutunun orada durduğunu ve PhysX temas raporlarını (kutu başına çarpıştırıcı sınıfı) yazar; yüksekten bir kamerayla RGB ve anlamsal bölütleme kaydeder (Replicator `BasicWriter`) ve `ground`, `trunk`, `crown` etiketlerinin görüntüde olduğunu denetler. Rapor `<out>/report.json`, görüntüler `<out>/render/`; sonunda `PASS` ya da `FAIL` (çıkış 0 ya da 1). Deneme gövdeleri oturum katmanına yazılır, sahne dosyası değişmez. Bu betik GPU olmadığı için hiç çalıştırılmadı; ilk koşuda Isaac Sim API'lerinden kaynaklı düzeltme gerekebilir.
- **`newton_check.py`:** aynı kutu denemesi Newton'un USD içe aktarıcısı ve XPBD çözücüsüyle (600 Hz, CPU); ikinci koşu gövde çıkarılmış hâlde kutunun aynı noktayı geçtiğini gösterir (kontrol). Newton UsdPhysics'i okur ama PhysX değildir: dosyanın bir UsdPhysics tüketicisince doğru okunduğunu gösterir, Isaac Sim'de aynı davrandığını göstermez.

**Sürüş (`sim drive`):** `gz sim` başsız açılır; `probe_robot` sıralar arası koridorların orta çizgisinden (tek sıra: iki yanından 1,5 m) yılan biçiminde, girişe en yakın uçtan başlayarak, saf takip (pure pursuit, 1 m ileri bakış) ile gider. `--replay` başka bir koşunun komut hızlarını (`v_wheel_mps`, sapma hızı) aynı zamanlarda yeniden gönderir. Gerçek konum `/model/probe_robot/pose`'tan, temaslar `/model/probe_robot/contact`'tan (gövde ve taç: `trunk:<kimlik>`, `crown:<kimlik>`); koşu `orchados.sim_run/1` olarak 10 Hz örnekle yazılır. Gazebo ile gz Python bağları (`gz.transport13`) üzerinden konuşur; Ubuntu paketleri sistem Python 3.12'si için derlendiği için bağlar bu ortamda yoksa küçük bir köprü süreci `python3.12` ile çalışır, o da yoksa `gz topic` (yavaş). Temas sensörü yalnız gövdededir (şasi); tekerin dokunduğu bir şey olay olarak yazılmaz. Gazebo gerektiren testler `gazebo` işaretlidir ve `gz` yoksa atlanır.

**Senaryolu sürüş (`sim drive --scenario`):** koşu senaryonundur: dünya varsayılan olarak `scenario generate`'in yazdığı `<çıktı>/worlds/<id>/world.sdf` (`--world` ile değişir), `scenario_id` yazılır, görevin `time_limit_s`'i koşu süresini keser (`--timeout` duvar saati sınırı olarak kalır), GNSS ve bağlantı koşulları uygulanır (`sim/conditions.py`). Denetleyici gerçek konum + GNSS hatasıyla (`gnss-sim-v1`, parametreler `sim/data/gnss-sim-v1.json`, tohum senaryo kimliğinden) sürer; yön gerçek kalır (IMU varsayımı). Örneklerde `x`, `y` gerçek konum, `est_x`, `est_y` tahmin, `gnss_quality` kalite. `--link-policy stop` (varsayılan): kopmanın başladığı ilk adımda (10 Hz) sıfır hız, bağlantı dönünce kaldığı yerden devam; `--gnss-policy stop` (varsayılan): kalite `fixed` değilken aynısı. `continue` koşulu yok sayar (kalan bir koşuyu göstermek için). `--replay` ile birleşmez: açık döngüde komut oynatmanın uygulanacak bir denetleyicisi yoktur.

Demo parseli A (test profili, 4 çekirdek): `demo-session` ~17 s; `export --format sdf,usd` ~4,5 s; 70 ağaç (69 gövde buluttan, 1 varsayılan: veri kümesinde `absent` ağaç), 245 x 211 hücre; sahne 25 MB (Gazebo 16 MB, USD 8 MB).

### Kendi robotun: `sim run-from-bag`

Alıcının kendi ROS 2 robotunun koşusu ROS paketi `services/sim-ros/orchados_sim/` ile kaydedilir (`ros2 launch orchados_sim scene.launch.py ...`; kılavuz paketin `README.md`'sinde, sözleşme [docs/arayuzler.md](../../docs/arayuzler.md) "Simülasyon: kendi robotun"). Kayıt bir MCAP'tir; bu komut onu `scenario score`'un değiştirmeden puanladığı `orchados.sim_run/1`'e çevirir:

```bash
uv run orchados-pipeline sim run-from-bag <bag klasörü ya da .mcap> --scene <sahne> \
    [--scenario <çıktı>/scenarios/<id>.json] --out kosu.json [--robot-model <ad>]
uv run orchados-pipeline scenario score <çıktı>/scenarios/<id>.json kosu.json --scene <sahne>
```

- **Girdi:** düzeneğin üç JSON konusu (`/orchados/harness/meta`, `/orchados/harness/sample`, `/orchados/harness/event`; `std_msgs/String`), `mcap` ve `mcap-ros2-support` ile okunur; ROS kurulumu gerekmez.
- **Sütunlar `sim drive`'daki gibi:** `x`, `y`, `z`, `yaw_rad` Gazebo'nun gerçek konumu; `v_ground_mps` ardışık gerçek konumlardan; `v_wheel_mps` robot her adımda `/orchados/robot/wheel_speed_mps` yayımladıysa o, yoksa komut hızı; senaryolu koşuda `est_x`, `est_y`, `gnss_quality`. Olaylar: temaslar, koşul olayları, robotun `stop`, `estop`, `jam`'i.
- **Denetim:** kaydın `scene_id`'si `--scene`'inkiyle, `scenario_id`'si `--scenario`'nunkiyle aynı olmalı; değilse reddeder. Örneği olmayan kayıt da reddedilir.
- **Paketle uyum:** paket `gnss-sim-v1`'in, temas etiketlerinin, zemin yüksekliğinin ve koridor planının kopyasını taşır (boru hattını içe aktarmaz); `tests/sim/test_sim_ros_parity.py` ikisinin aynı kaldığını sınar.

## Saha fiziği

MARABA-I'nın saha koşularından zemin sınıfı başına teker kayması, yuvarlanma direnci, pürüz ve takılma (`field-physics-v1`); sahnelerin malzemelerinin kalibrasyonu ve doğrulama karnesi. Kavram: [docs/simulasyon-sahneleri.md](../../docs/simulasyon-sahneleri.md) §6–§7; robot konuları ve dosyalar: [docs/arayuzler.md](../../docs/arayuzler.md) "Robot kaydı".

```bash
uv run orchados-pipeline field synth /tmp/saha/kosu            # sentetik koşu, doğru cevabıyla (field_truth.json)
uv run orchados-pipeline field synth /tmp/saha/kosu --scan     # ayrıca çıplak parselin taraması: koşunun sahnesi için
uv run orchados-pipeline field extract /tmp/saha/kosu --robot maraba-i \
    --surfaces /tmp/saha/kosu/surfaces.geojson --state dry \
    --out /tmp/saha/field_physics.json --run-out /tmp/saha/field_run.json
uv run orchados-pipeline field calibrate /tmp/saha/field_physics.json --out /tmp/saha/materials.json
uv run orchados-pipeline field validate --field /tmp/saha/field_run.json --sim sim_run.json \
    --scene <sahne> --state dry [--out validation.json]
```

`--scene` ile karne `<sahne>/validation.json`'a yazılır ve `scene.json`'un `validation` alanı onu gösterir (`scene_id` değişmez; önceki farklı karne `validation-<hash8>.json` olarak kalır). `--scene` yoksa `--out` gerekir.

- **Girdi:** oturum klasörü (`lidar/raw/bag*/` içinde robot konuları) ve kitin PPK yörüngesi (`<oturum>.processed/*/trajectory.json`, en yenisi; `--trajectory` ile seçilir). Yer hızı kitin F9P'sinden gelir, robotun GNSS'inden değil. Zeminler `--surfaces` (GeoJSON, lon/lat, `properties.surface`) ya da bütün koşu için tek sınıf `--surface`.
- **Robot profili:** `--robot maraba-i` paketteki `field/robots/maraba-i.json` (kütle 15 kg, teker yarıçapı 0,0825 m, teker aralığı 0,5 m); verim (0,6) ve boşta güç (15 W) tahmindir, masada ölçülecek. Başka robot için profil dosyası verilir.
- **Kesitler:** koşu 10 Hz'e hizalanır ve 1 sn'lik kesitlere bölünür. Teker hızı eksikse (`missing_data`), PPK fix yoksa (`gnss`), yavaşsa (`slow`, < 0,2 m/sn), dönüyorsa (`turning`), hızlanıyorsa (`accelerating`) ya da bölge dışındaysa (`outside_zones`) kesit atlanır ve sayılır. Kayma 0,2'yi aşan kesitler yuvarlanma direncine girmez; teker patinajındaki çekiş oranı sürtünme tahminidir.
- **Kalibrasyon:** yuvarlanma direnci ve pürüz en az 30 kesitle, sürtünme (`mu`, `mu2`) en az 10 yüksek kaymalı kesitle değişir; değişen her değer `field` kaynağını, kesit sayısını ve koşuları taşır. Sonuç yeni bir sürümdür (`materials-<hash8>`); eski dosya değişmez. Değerler bu teker ve bu yük için geçerlidir.
- **Sentetik doğruluk** (40 × 30 m, iki bölge, varsayılan tohum): kayma p50 0,030 ve 0,100 (doğrusu 0,03 ve 0,10), yuvarlanma direnci 0,060 ve 0,150 (0,06 ve 0,15), pürüz 0,0195 ve 0,0398 m (0,02 ve 0,04), takılma bir kez, ~5 cm uzakta, 4,5 sn (doğrusu 5 sn). Sentetik koşu ölçümün varsaydığı fizikle üretildiği için bu sayılar yöntemin tutarlılığını gösterir, sahadaki doğruluğu değil.
- **Bilinen sınırlar:** teker başına akım kullanılmıyor (paket gücü); eğim yörüngenin yüksekliğinden; sürtünme için sentetik koşudaki tek takılma yetmez (gerçek patinaj kayıtları gerekir); batma ölçülmüyor.

## Senaryolar ve puanlama

Simülasyon sahneleri için görev senaryoları, koşu puanlaması ve türetilmiş bahçeler (`orchados_pipeline/scenario/`). Kavram: [docs/simulasyon-sahneleri.md](../../docs/simulasyon-sahneleri.md) §8–§9; biçimler [docs/arayuzler.md](../../docs/arayuzler.md) "Simülasyon sahneleri", "Senaryo". Gazebo gerekmez: dünya dosyaları yazılır, açılmaz.

```bash
uv run orchados-pipeline scenario generate <sahne> --out /tmp/senaryolar [--matrix matris.json]
uv run orchados-pipeline scenario score /tmp/senaryolar/scenarios/<id>.json kosu.json --scene <sahne> --out puan.json
uv run orchados-pipeline scenario compare puan-v1.json puan-v2.json --out karsilastirma.md
uv run orchados-pipeline scenario derive /tmp/turetilmis --seed 7 [--distributions dagilim.json] [--winter]
uv run orchados-pipeline scenario stats <oturum>... --out dagilim.json
```

- **`generate`:** Sahne × değişken × görev. Paketteki matris (`scenario/data/matrix-default.json`) sahne başına 200 senaryo verir: 2 zemin durumu (kuru, ıslak) × 2 saat (09.00, 17.00) × 5 engel kümesi × 2 konum durumu (RTK sabit, 300–480 s arası RTK kayıp) × 1 bağlantı deseni (120–150 s arası LTE kopması) × 5 görev (biçme 0,5 m, ilaçlama 2 m, ağaç başına iş, en uzak ağaca gitme, istasyona dönüş). Çıktı: `scenarios/<id>.json` (`orchados.sim_scenario/1`), `worlds/<id>/world.sdf` ve `catalog.json`. Dünyayı açarken modeller sahneden bulunur: `GZ_SIM_RESOURCE_PATH=<sahne>/gazebo/models`. Engeller tohumla yerleşir (aynı tohum, aynı senaryolar); gövdeye, istasyona ve birbirine yakın ya da görev alanı dışındaki yer reddedilir, yer bulunamazsa engel kümesinin adıyla hata verir. Taranmış sahnenin mevsimi değişmez; başka mevsim yalnız türetilmiş sahnede.
- **`score`:** Bir koşu kaydını (`orchados.sim_run/1`, Gazebo ya da saha) senaryosuna göre `scoring-v1` ile puanlar: kapsama, sınır ve geçilmez bölge ihlali, çarpma, takılma, süre ve enerji, insan ve hayvana en yakın mesafe, bağlantı kopunca davranış, gidilen ağaçlar, istasyona varış. Eşikler `scenario/data/scoring-v1.json`'da. Çıkış kodu: 0 geçti, 2 kaldı. Konum robotun merkezidir; robotun ayak izi hesaba katılmaz. Bilgi amaçlı, kalma nedeni olmayan iki ölçüt daha yazılır: `gnss_behaviour` (RTK kayıp penceresinde bağlantı kuralıyla aynı biçimde `stopped`, `continued`, `not_reached`) ve koşu `est_x`, `est_y` taşıyorsa tahmini konumun gerçekten uzaklığının `position_error_p50_m`, `position_error_p95_m`'si.
- **`derive`:** Dağılımdan prosedürel bir bahçe oturumu (`lidar/cloud.ply`, `trees.json`, `parcel.geojson`, `derived.json`, `derived_layout.json`); `sim export --derived` bunu sahneye çevirir. `distributions-v0` tahmindir, taramalardan ölçülmedi.
- **`stats`:** Gerçek oturumlardan ağaç aralığı, sıra sayısı, sıradaki ağaç sayısı ve sıra yönü; `crown.json` varsa büyüklük sınıfı oranları. Eğim, set, hendek ve eksik ağaç temel dağılımdan kalır.

1 ha'lık bir sahnede 200 senaryo ve dünyaları yaklaşık 1 s'de yazılır; 1 saatlik bir koşunun (10 Hz) puanı 0,5 m'lik aletle yaklaşık 1 s, 2 m'lik aletle yaklaşık 7 s sürer (4 çekirdek).

## Simülasyon paketi

Alıcıya giden tek arşiv: parsel başına tarama başına bir paket (`orchados_pipeline/sim/package.py`, `sim/truth.py`). Kavram: [docs/simulasyon-sahneleri.md](../../docs/simulasyon-sahneleri.md) §3.1 ve §14.8; yerleşim ve manifest [docs/arayuzler.md](../../docs/arayuzler.md) "Simülasyon paketi"; çalışma imajı [deploy/sim/README.md](../../deploy/sim/README.md).

```bash
../../deploy/sim/stage.sh /tmp/baglam          # imajın Docker bağlamı -> paketin tools/'u
uv run orchados-pipeline sim package <sahne> --out /tmp/paket.zip \
  [--scenarios <senaryolar>] [--session <oturum>] [--tools /tmp/baglam] \
  [--include-raw --georef] [--version 1.0.0] [--supersedes <eski paket>] [--change "..."]
uv run orchados-pipeline sim package verify /tmp/paket.zip      # çıkış 1: sorun var
uv run orchados-pipeline sim package info /tmp/paket.zip
uv run orchados-pipeline sim package scenario <paket klasörü> [id|ad|indis] [--list]
```

- **Parçalar:** `world/` (sahne klasörü; karne varsa `world/validation.json`), `sensor/` (`--include-raw`: MCAP, `gnss.ubx`, PPK yörüngesi, panoramalar), `ground_truth/` (`trees.json`, `labels.geojson`, `cloud_labelled.ply` + `.json`; bulut yalnız `--session` ile), `scenarios/` (katalogdaki senaryolar ve dünyaları; `scene_dir` `../world` olur), isteğe bağlı `tools/`. Manifest her dosyanın sha256'sını, her ürünün yöntem ve sürümünü, olmayan parçanın nedenini, tahmin olan değerleri ve doğru cevabın boş alanlarını yazar.
- **Gizlilik:** sahip kimliği hiç girmez; `session_id`, `parcel_id` `"withheld"` olur; `--georef` olmadan koordinat yok (`--georef`'li sahne reddedilir, `--include-raw` `--georef` ister). Paket yazılmadan önce ve `verify`'da bütün metin dosyaları taranır.
- **Doğru cevap:** yerel metre; gövde konumu ve çapı sahnenin buluttan oturttuğu, envanter konumu oturumun `trees.json`'undan (sentetikte üreticinin konumu); bulut etiketleri `truth-labels-v1` kuralıyla (elle değil).
- **Paket yazılır, üzerine yazılmaz:** dolu klasör ya da var olan zip reddedilir; zip aynı girdiden aynı bayttır.
- **Süre:** sentetik demo sahnesi (70 ağaç, 480 bin nokta, 200 senaryo) klasör olarak yaklaşık 2 s.

## Hava verisi

Etkin parsellerin grid hücreleri için günlük hava verisi (İP19). Sözleşme: [docs/veri-modeli.md](../../docs/veri-modeli.md) "Hava verisi (İP19)"; eşikler [docs/metodoloji.md](../../docs/metodoloji.md) 9.1 (`weather-v1`). Hat saatlik UTC veriyi çeker, yerel güne (Europe/Istanbul, UTC+3) toplar ve `private.record_weather(p_payload jsonb)` yükünü (`cells[]`, `daily[]`, `normals[]`) yazar. Son iki yılın saatleri ayrıca `hourly[]` blokları olarak `private.record_weather_hourly` ile yazılır (İP24, geçmişi canlandırma; [docs/gecmisi-canlandirma.md](../../docs/gecmisi-canlandirma.md)): `weather update` getirdiği günlerin saatlerini, `weather backfill-hourly` ilk doldurmayı.

```bash
# yük dosyası üret (veritabanına dokunmaz)
uv run orchados-pipeline weather fetch --source synthetic --point 37.06,37.38 --from 2025-10-01 --to 2026-11-26 --out /tmp/hava.json
uv run orchados-pipeline weather fetch --source era5_land --points-from-db --target local --from 2026-11-01 --to 2026-11-20 --out /tmp/hava.json
uv run orchados-pipeline weather normals --source synthetic --point 37.06,37.38 --period 1991-2020 --out /tmp/normal.json

# yükle (--dry-run: çalıştırır, geri alır)
uv run orchados-pipeline weather load /tmp/hava.json --target local [--dry-run]

# günlük güncelleme: noktalar veritabanından, eksik günler, son 10 gün, kesinleşmiş olabilecek geçici günler, eksik normaller
uv run orchados-pipeline weather update --target local --source synthetic [--dry-run] [--skip-normals]
uv run orchados-pipeline weather update --target remote --source era5_land --skip-normals

# saatlik satırların ilk doldurması (İP24): son iki yıl içinde, ay ay, her ay ayrı işlem
uv run orchados-pipeline weather backfill-hourly --target local --source synthetic --since 2025-01-01 [--until 2025-03-31] [--dry-run]
uv run orchados-pipeline weather backfill-hourly --target remote --source era5_land --since 2025-01-01 --max-requests 30
```

| Seçenek | Ne yapar |
| --- | --- |
| `--source era5_land\|synthetic` | `era5_land`: Copernicus ERA5-Land, CDS'ten (anahtar gerekir). `synthetic`: anahtarsız, tohumlu (`--seed`, varsayılan 19), aynı girdiye aynı çıktı; Gaziantep'e benzer iklim (kış donları, 38 °C üstü yaz günleri, yılda ~540 mm kış ağırlıklı yağış). Web, demo ve testler bununla çalışır |
| `--points-from-db --target local\|remote` / `--point LAT,LON` | Noktalar `private.weather_fetch_points()`'ten ya da elle (tekrarlanabilir); 0,1° gride oturtulur ve tekilleştirilir |
| `--cache <klasör>` | ERA5-Land indirme önbelleği (varsayılan `services/pipeline/.weather-cache/`, içinde `*` içeren bir `.gitignore` ile git'e girmez; `WEATHER_CACHE_DIR` ile de seçilir) |
| `--max-requests N` | Bu çalıştırmada en fazla N CDS isteği; yetmezse çıkış kodu 3 ve "incomplete". İndirilenler önbellekte kalır, aynı komut kaldığı yerden devam eder |
| `--skip-normals` | `update`: normali olmayan hücreler için 1991–2020 normallerini hesaplama |

**Türetme** (`weather/derive.py`, saf fonksiyonlar):

- Yerel gün D: anlık alanlar (sıcaklık, çiy noktası, rüzgâr, basınç) UTC D-1 21:00 – D 20:00; saatlik miktarlar (yağış, ışınım) saat sonuna damgalı olduğundan UTC D-1 22:00 – D 21:00 damgaları. Bu yüzden kaynak, yerel günün öncesindeki UTC gününü de çeker.
- ERA5-Land'de `tp` ve `ssrd` 00 UTC'den birikimlidir; 00 UTC damgası önceki UTC gününün toplamıdır. Saatlik değer: 01 UTC'de değerin kendisi, diğer saatlerde (00 UTC dahil) bir önceki saatle fark.
- `t_min_c`, `t_max_c`, `t_mean_c` saatlik değerlerden; `rh_mean_pct` saatlik çiy noktası ve sıcaklıktan; `wind_mean_ms` 10 m u/v'den hız, FAO-56 denklem 47 ile 2 m'ye; `solar_mj_m2`, `precip_mm` toplam.
- `et0_mm`: FAO-56 Penman-Monteith günlük (denklem 6, G = 0); basınç yüzey basıncının günlük ortalamasından, yoksa hücre yüksekliğinden (denklem 7); net ışınım bölüm 3'e göre (Ra enlem ve günden, Rso yükseklikten, albedo 0,23); ea saatlik çiy noktasından. FAO-56 Örnek 18 ile test edilir.
- `chill_hours`: 0 ≤ T ≤ 7,2 °C saat sayısı. `chill_portions`: Dinamik Model (Fishman ve ark. 1987; Erez ve Fishman sabitleri, `chillR::Dynamic_Model` ile aynı özyineleme; testte satır satır karşılaştırılır), her sezon 1 Kasım 00:00 yerel saatten saat saat; günlük satır o günün katkısı. Bu yüzden `fetch` kaynaktan sezon başından çeker, yalnız istenen günleri yazar.
- 20 saatten az sıcaklık değeri olan gün yazılmaz (kaynağın henüz tamamlamadığı son gün). `hours_count` günün kaç saatten toplandığıdır.
- Değerler yuvarlanır (sıcaklık, yağış, ET0 0,01; nem 0,1; porsiyon 0,0001): aynı veri yeniden çekildiğinde aynı satır çıkar ve `record_weather` onu atlar.
- `method = weather_daily`, `method_version` türetme sürümü (`weather/__init__.py`, şu an `1.0.0`; `WEATHER_METHOD_VERSION` ile ezilir), `dataset` (`reanalysis-era5-land` ya da `orchados-synthetic-weather-v1`), `fetched_at` her satırda.

**ERA5-Land isteği** (`weather/sources.py`): `reanalysis-era5-land`, saatlik, değişkenler `2m_temperature`, `2m_dewpoint_temperature`, `total_precipitation`, `surface_solar_radiation_downwards`, `10m_u_component_of_wind`, `10m_v_component_of_wind`, `surface_pressure`; hücre yüksekliği için sabit alan `geopotential` (z / 9,80665). Ay ay ve hücrenin düştüğü sabit 1° × 1° karenin tamamıyla (enlem kenarları yarım derecede: 36,5–37,4; boylam kenarları tam derecede: 37,0–37,9), netCDF. Kare hücrelere bağlı değildir: karede yeni bir bahçe açılınca önbellekteki aylar kullanılmaya devam eder; istek sayısı hücre değil kare başınadır (normaller için yaklaşık 365). Normaller için yalnız sıcaklık ve yağış istenir. Yayımlanmamış son günler için ayın isteği birkaç gün kısaltılarak yeniden denenir. Geçici/kesin: dosyada `expver` varsa ona göre (`0001` kesin, diğerleri geçici), yoksa son 92 gün geçici. Önbellekteki ay, sonu 100 günden eskiyse kalıcı, daha yeniyse 12 saat geçerlidir.

**`update`**: Yeni hücre önceki su yılının 1 Ekim'inden; var olan hücre, son günden sonraki eksik günler, aradaki ilk boşluk, son 10 gün ve en az 60 günlük geçici günlerin en erkeninden itibaren, kaynağın son gününe kadar (ERA5-Land: bugün − 5 gün; sentetik: dün) çekilir. Aynı değerli satırları `record_weather` atladığı için tekrar çalıştırılabilir. Normali olmayan hücreler için normaller de hesaplanır (`--skip-normals` ile atlanır; ERA5-Land'den 30 yıl ağır bir iştir, iş akışında ayrı eylemdir).

**Ortam değişkenleri:**

| Değişken | Ne için |
| --- | --- |
| `CDSAPI_KEY` | CDS kişisel erişim anahtarı (yoksa `~/.cdsapirc`) |
| `CDSAPI_URL` | İsteğe bağlı; varsayılan `https://cds.climate.copernicus.eu/api` |
| `WEATHER_DB_URL`, `PGPASSWORD` | `--target remote`: oturum havuzu adresi (port 5432) ve projenin veritabanı parolası |
| `WEATHER_DB_CONTAINER` | `--target local`: yerel Postgres container'ı (varsayılan `supabase_db_orchados`) |
| `WEATHER_CACHE_DIR`, `WEATHER_METHOD_VERSION` | Önbellek klasörü; türetme sürümünü ezme |

**CDS hesabı ve ERA5-Land lisansı** (bir kez, insan eylemi):

1. https://cds.climate.copernicus.eu adresinde ECMWF hesabı aç ve giriş yap.
2. Profil sayfasındaki "Personal access token"ı kopyala.
3. ERA5-Land veri kümesi sayfasında (`reanalysis-era5-land`) "Download" sekmesinin altındaki "Terms of use" bölümünden "Licence to use Copernicus Products" lisansını kabul et. Kabul edilmeden her istek "required licences not accepted" hatasıyla döner.
4. Yerelde `export CDSAPI_KEY=<anahtar>` ya da `~/.cdsapirc`:
   ```
   url: https://cds.climate.copernicus.eu/api
   key: <anahtar>
   ```
   GitHub'da `test` ve `pilot` Environment'larına `CDSAPI_KEY` secret'ı olarak eklenir. Anahtar repoya girmez.
5. Kaynak gösterilerek ticari kullanılabilir; karnede atıf "Kaynak: Copernicus ERA5-Land".

**İş akışı** (`.github/workflows/weather-data.yml`): her gün 04:30 UTC'de `WEATHER_SCHEDULED_PROJECTS`'teki projeler için `update --skip-normals`; elle çalıştırmada `project` (`test`, `pilot`), `action` (`update`; `normals`: güncelleme + eksik 1991–2020 normalleri), `max_requests`, `dry_run`. Her çalıştırma en fazla 30 CDS isteği yapar (istek başına 4–10 dakika, iş sınırı 330 dakika), kalanı sonraki çalıştırmada: bir karenin normalleri yaklaşık 13 çalıştırma. `test` yalnız `main`'den, `pilot` yalnız `release`'ten çalışır (ortamların dal kuralı); zamanlanmış koşu `main`'de başlar ve `WEATHER_SCHEDULED_PROJECTS`'te `pilot` varsa iş akışını `release`'te başlatır. Pilotu elle: `gh workflow run weather-data.yml --ref release -f project=pilot`. Her iş kendi Environment'ında (`test`, `pilot`) demo-data ile aynı yoldan oturum havuzu adresini bulur (`SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_REF`, `SUPABASE_DB_PASSWORD`; pilotta `PILOT_` önekli) ve `CDSAPI_KEY` ister. İndirme önbelleği `actions/cache` ile korunur.

Testler: `uv run pytest tests/test_weather_derive.py tests/test_weather_sources.py tests/test_weather_cli.py` (ağa çıkmaz; CDS istemcisi sahte, küçük netCDF dosyaları test sırasında üretilir). `tests/test_weather_supabase.py` yerel veritabanında `private.record_weather` varsa çalışır, yazdıklarını geri alır; yoksa atlanır.

## Insta360 `.insv` kayıtları

`video/` klasörü equirectangular MP4 yerine kameranın ham `.insv` kaydını da alabilir. Bu durumda Insta360 Studio'da dışa aktarma adımına gerek kalmaz:
- Kare seçimi (netlik, konum) ham kayıttan yapılır.
- Sadece seçilen kareler Insta360 **Media SDK**'nın `MediaSDKTest` aracıyla birleştirilir (`-image_sequence_dir` + `-export_frame_index`). Videonun tamamı hiç dışa aktarılmaz.

- **SDK repoda değil.** Lisans dosyası yok; repoya, herkese açık container imajına ve CI'a girmez. Yeri şöyle verilir: `ORCHADOS_INSTA360_SDK=<MediaSDKTest'in klasörü>`. Değişken yoksa SDK'nın `.deb` kurulumunun yeri denenir: `/opt/MediaSDK-3.1.5-linux/bin`. SDK yoksa `.insv` içeren bir oturum `ingest`'te durur.
- **Parametreler** (`insta360`): `stitch_type` (`template`, `optflow` (varsayılan), `dynamicstitch`, `aistitch`), `output_size`, `cuda`, `model_root_dir`, `timeout_s`. `flowstate` (vars. açık, `-enable_flowstate`) ve `direction_lock` (vars. kapalı, `-enable_directionlock`): Studio dışa aktarmasıyla aynı ayar ([docs/bulut-isleme.md](../../docs/bulut-isleme.md#container)). FlowState ufku yatay tutar ve görüntü kameranın yönünü yumuşatarak izler; `heading_deg` de hareket yönünden ±1 sn'lik pencereyle yumuşatılarak hesaplanır ve hat panoramaları yatay varsayar (`projection.py`, `lidar world`). FlowState kapalıyken taşıyıcının yalpası ve sağa sola dönmesi görüntüde kalır; yön kilidi açıkken görüntü tek bir pusula yönüne sabitlenir ve `heading_deg` geçersiz olur.
- **Meta veri:** `native/ins_meta_dump/` küçük bir C++ aracıdır; InsMetaData SDK'ya karşı `build.sh` ile derlenir. `.insv`'deki jiroskop, pozlama ve GPS verisini ve kamera seri numarasını JSON olarak verir. İnce zaman eşlemede (jiroskop) kullanılması sonraki iş.
- **Ekran:** SDK birleştirmeyi OpenGL ile yapar ve bir X ekranı ister. Ekransız makinede hata vermeden siyah görüntü yazar. Bu yüzden `DISPLAY` yoksa ve `xvfb-run` kuruluysa araç onun altında çalıştırılır (`apt install xvfb`; işlem imajında kurulu). Hat yine de neredeyse tamamen siyah görüntüleri reddeder (`Insta360Error`, "blank").
- **İlk gerçek kayıt (2026-12-17, X4 Air, Media SDK 3.1.5, ekransız Ubuntu'da Xvfb ile):** dışa aktarılan dosyalar kare sırasına göre adlandırılıyor; ufuk yatay; kare başına birleştirme ~2,5 sn (işlemciyle; CUDA bayrağı sonucu değiştirmedi). Testler yine sahte bir `MediaSDKTest` ile koşar (`tests/test_insta360.py`). Hâlâ doğrulanacaklar (düz bir yürüyüş kaydında):
    - panorama orta sütununun hareket yönüne bakması (ilk denemede taşıyıcı kitin çevresinde döndüğü için sonuç belirsiz); dönüşlerde FlowState'in yumuşatmasının gecikmesi;
    - netlik ölçümünün ham çift balıkgözü görüntüde anlamlı olması. Bant maskesi equirectangular için ayarlı.

## Bilinen sınırlar

- **Stitch yok:** Girdi kameranın masaüstü yazılımından dışa aktarılmış equirectangular MP4'tür; `.insv` işlenmez.
- **Ağaç tespiti yok:** Kesitler ağacın bilinen konumundan geometriyle kesilir; görüntüde ağaç aranmaz. Var/yok kontrolü model değil, basit bir yeşillik sinyalidir ([Ağaç var/yok kontrolü](#ağaç-varyok-kontrolü)).
- **Yükleme sırayla:** Dosyalar ve satırlar tek tek gönderilir; ~1000 asset'lik bir ziyarette istek sayısı yüksektir. Süre pilotta ölçülmeli, gerekirse toplu ekleme ve paralel yükleme eklenir.
- **Kamera jiroskop verisi okunmuyor:** İnce eşleme fonksiyonu sentetik sinyallerle test edildi; dosyadan okuma sonraya kaldı.
- **QR ile kayma tahmini kısa kayıtlarda zayıf:** 100 ms yenilemede tek okumanın belirsizliği ~±50 ms; her uçta ~30 okumayla ofset birkaç ms, kayma ancak uzun kayıtlarda (≥10 dk) anlamlı. Sentetik testteki 40 sn'lik videoda kayma ölçülemez; uydurma uzun bir sentetik seriyle ayrıca test edilir.
- **Video parçaları arasında boşluk yok varsayımı:** Kamera kaydı böldüğünde parçaların kesintisiz olduğu varsayılır. Sabit kare hızı varsayılır.
- **Video baştan sona çözülür:** Kare doğruluğu için arama yerine sıralı okuma kullanılır; 2 saatlik 5,7K videoda süre pilotta ölçülmeli. Gerekirse ffmpeg ile donanım hızlandırmalı çözme eklenebilir.
- **Yön, hareket yönünden çıkar:** Dururken son bilinen yön kullanılır; dönüşlerde ±1 sn pencere nedeniyle yön yumuşar. Kameranın gerçek yönelimi (jiroskop) henüz kullanılmıyor.
- **PPK tek baz dosyasıyla:** Birden çok baz gözlem dosyası varsa ilki kullanılır; Hatanaka (`.crx`) ve sıkıştırılmış RINEX desteklenmez. Anten–kamera kolu (ofseti) uygulanmıyor; anten ve kamera aynı direkte kabul edilir.
- **Yerel düzlem yaklaşımı:** Mesafe ve açılar parsel ölçeğinde (birkaç yüz metre) yerel doğu/kuzey düzleminde hesaplanır.
- **Yörünge JSON olarak tutulur;** teknik mimarideki Parquet biçimi sonra.
