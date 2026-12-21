# Bileşenler Arası Arayüzler

Bu belge saha uygulaması (İP6), GNSS kaydedici (İP2: ESP32 ya da kitteki Raspberry Pi kayıt servisi), 360° kamera, operasyon ve işleme hattı (İP4) arasındaki sözleşmelerin **tek kaynağıdır**. Bir biçim değişecekse önce burası güncellenir, sonra bileşenler.

Bit düzeyindeki ayrıntıların kaynağı ilgili bileşenin README'sidir; bu belge onlara atıf yapar, çakışma olursa bileşen README'si geçerlidir ve bu belge düzeltilir:

- ESP32 dosya biçimleri ve BLE protokolü: [firmware/gnss-logger/README.md](../firmware/gnss-logger/README.md)
- Kit kaydedicisi (Raspberry Pi): [services/kit-recorder/README.md](../services/kit-recorder/README.md); ESP32'den farkları bu belgenin [Kit kaydedicisi](#kit-kaydedicisi-raspberry-pi) bölümünde
- İşleme hattının aşamaları ve çıktıları: [services/pipeline/README.md](../services/pipeline/README.md)

"**Karar**" diye işaretlenen maddeler, bileşenler ayrı yazılırken açık kalmış ve entegrasyonda karara bağlanmış noktalardır.

## Zaman

- Bileşenler arasında taşınan tüm zamanlar **GPS zamanıdır: GPS dönemi başlangıcından (1980-01-06 00:00:00) bu yana tam sayı nanosaniye, artık saniye yok.** Alan adları `gps_time_ns` ile biter.
- UTC yalnızca insanların okuması için yazılır (`utc` alanları, ISO 8601, `Z` ekli). GPS − UTC = 18 s (2017'den beri); ESP32 bu değeri `gnss/session.json`'da `gps_utc_leap_seconds` olarak yazar.
- QR kodunda zaman milisaniye çözünürlüğündedir (`gps_time_ms`), yine GPS zamanı.
- ESP32 olaylarında `esp_micros` kartın açılıştan beri mikrosaniyesidir; tek başına anlamı yoktur, PPS çapası ile GPS zamanına çevrilir (aşağıda). Kit kaydedicisinde aynı sütun Pi'ın monotonik saatidir (`CLOCK_MONOTONIC`, µs); anlamı ve çevrimi aynıdır.

## Oturum klasörü

Bir tarama oturumu işleme istasyonuna tek bir klasör olarak gelir. Klasör adı serbesttir; kimlik `session.json`'dan okunur.

```
<oturum>/
  session.json        saha uygulaması + operasyon
  gnss/
    gnss.ubx          kaydedici (ESP32: SD karttaki /sessions/<session_id>/ klasöründen; Pi: SSD'den)
    events.csv        kaydedici
    session.json      kaydedici
  lidar/raw/          kit kaydedicisi (Pi), LiDAR'lı kit
    bag/*.mcap        LiDAR nokta + IMU ve ham UBX (ros2 bag, birkaç dakikalık parçalar)
    bag/metadata.yaml ros2 bag'in üst bilgisi
    bag.1/, bag.2/ …  kayıt süreci oturum ortasında ölüp yeniden başlatıldıysa sonraki kayıtlar (aynı düzen, ör. bag.1/bag.1_0.mcap)
    recording.json    kayıt özeti (aşağıda)
  video/*.mp4|*.insv  kamera: equirectangular MP4 ya da kameranın ham .insv kaydı
  video/camera_clock.csv, camera_record.json, camera_pending.json, transfer.json
                      kit kaydedicisi: kameranın kontrolü ve aktarımı (aşağıda)
  base/*              operasyon (opsiyonel; baz/CORS RINEX)
  trees.json          operasyon (opsiyonel; normalde veritabanından okunur)
```

| Yol | Üreten | Ne zaman | Zorunlu |
| --- | --- | --- | --- |
| `session.json` | Saha uygulaması yazar, operasyon tamamlar | Oturum başlatılırken; operasyon işlemeden önce eksik alanları doldurur | Evet |
| `gnss/gnss.ubx`, `gnss/events.csv`, `gnss/session.json` | GNSS kaydedici (ESP32 ya da kit kaydedicisi) | Kayıt sırasında karta ya da SSD'ye. ESP32: operasyon kartın `/sessions/<session_id>/` klasörünü olduğu gibi `gnss/` altına kopyalar. Pi: SSD'deki `/sessions/<session_id>/` klasörü `gnss/` ve `lidar/` alt klasörleriyle yazılır ve olduğu gibi oturum **köküne** kopyalanır (`orchados-ingest push`, düzen `kit-ssd`) | Evet |
| `lidar/raw/bag/*.mcap`, `lidar/raw/bag/metadata.yaml` (yeniden başlatmalardan sonra ayrıca `lidar/raw/bag.<n>/`), `lidar/raw/recording.json` | Kit kaydedicisi (Pi) | Kayıt sırasında SSD'ye; yukarıdaki kopyayla gelir | Hayır (LiDAR'lı kitte beklenir) |
| `video/*.mp4` ya da `video/*.insv` | 360° kamera → operasyon | MP4: kameranın masaüstü yazılımıyla equirectangular (2:1) dışa aktarılır. `.insv`: kameranın kartındaki ham kayıt olduğu gibi kopyalanır; işleme hattı sadece seçilen kareleri Insta360 Media SDK ile birleştirir (SDK işleme makinesinde kurulu olmalı, `ORCHADOS_INSTA360_SDK`). Tek dosyalı kayıtlar (X4, X4 Air, X5) desteklenir; iki dosyalı eski kayıtlar (X3 ve öncesi) henüz değil. Kitin kamerası Insta360 X4 Air ([kit-siparis-listesi.md](kit-siparis-listesi.md)). Birden çok parça dosya adı sırasıyla ardışık kabul edilir | Evet |
| `video/camera_clock.csv`, `video/camera_record.json`, `video/camera_pending.json`, `video/transfer.json` | Kit kaydedicisi (Pi) | Kamera kit tarafından sürüldüyse (`camera` ön kontrol maddesi atlanmadıysa); alanları [Kamera](#kamera) bölümünde | Hayır |
| `base/*` | Operasyon | CORS ya da kendi baz istasyonundan RINEX gözlem + navigasyon | Hayır (yoksa PPK yok) |
| `trees.json` | Operasyon | Ağaç konumları; `run --trees-from-db` ile gerekmez (aşağıda) | Hayır |

**Karar:** ESP32'nin `session.json`'u adını korur ve `gnss/` altında durur; kökteki `session.json` başka bir dosyadır. Operasyon SD karttaki klasörü yeniden adlandırmadan kopyalar; dosyalar değiştirilmez (içerik hash'leri yakalama kimliğidir).

## `gnss/events.csv`

Kaynak: [firmware/gnss-logger/README.md → `events.csv`](../firmware/gnss-logger/README.md#eventscsv). UTF-8, RFC 4180, başlık satırı zorunlu:

```
esp_micros,gps_time_ns,event_type,payload,pps_esp_micros,pps_gps_time_ns
```

| Sütun | Anlamı |
| --- | --- |
| `esp_micros` | Olayın ESP32 açılıştan beri mikrosaniyesi; kit kaydedicisinde Pi'ın monotonik saati (µs). Ad uyum için değişmez |
| `gps_time_ns` | Olayın GPS zamanı (ns). PPS eşlemesi yoksa ya da olay çapadan 2 sn'den uzaksa boş |
| `event_type` | `session_start`, `session_stop`, `corner`, `qr_sync`, `pps_lost`, `pps_regained`, `sd_error` |
| `payload` | Olaya göre metin; virgül ya da tırnak içerirse tırnaklanır |
| `pps_esp_micros`, `pps_gps_time_ns` | Satır yazılırken geçerli PPS çapası (son PPS kenarının `esp_micros`'u ve GPS zamanı); çapa yoksa ikisi de boş |

| Olay | `payload` |
| --- | --- |
| `session_start` | `parcel_id=<parsel>` |
| `session_stop` | `command`, `sd_full` ya da `sd_error`; kit kaydedicisinde ayrıca `service_error` |
| `corner` | Telefondan gelen metin (köşe numarası) |
| `qr_sync` | Telefonun o anda gösterdiği QR'ın **metninin tamamı** (aşağıda) |
| `pps_lost`, `pps_regained` | Boş |
| `sd_error` | `gnss_write`, `events_write` ya da `sd_full`; kit kaydedicisinde ayrıca `camera_write` (`camera_clock.csv` yazılamadı) ve `lidar_write` (LiDAR kayıt süreci öldü; her ölüşte bir satır) ve `ssd_lost` (kayıt sırasında SSD çıkarıldı ya da durumu okunamıyor; SSD gitmişse satır yazılamamış olabilir) |
| `lidar_lost`, `lidar_regained` | Boş. Yalnız kit kaydedicisi: LiDAR verisi 3 sn kesildi / geri geldi |
| `gnss_lost`, `gnss_regained` | Boş. Yalnız kit kaydedicisi: alıcıdan 3 sn veri gelmedi (USB koptu) / geri geldi |
| `camera_started` | Boş. Yalnız kit kaydedicisi: kamera kaydı `start_session` içinde başladı |
| `camera_lost`, `camera_regained` | `camera_lost` payload'ı boş değilse nedeni taşır; `camera_regained` boş. Yalnız kit kaydedicisi: kamera USB'den koptu / geri geldi (kayıt kamerada sürer) |
| `camera_stopped` | `capture_stopped`, `temperature_high`, `storage_full`, `battery_low` ya da `disconnected`. Yalnız kit kaydedicisi: kamera kayıt sırasında kendisi durdu |
| `camera_stop_failed` | Boş. Yalnız kit kaydedicisi: `stop_session`'da kamera durdurulamadı (`camera_pending.json` yazılır) |
| `camera_late_stop` | Virgülle birleştirilmiş kamera dosya yolları. Yalnız kit kaydedicisi: `stop_session`'da durdurulamayan kayıt, kamera kontrol kipinde dönünce durduruldu |
| `precheck_override` | Yalnız kit kaydedicisi, `session_start`'tan hemen sonra: atlanan ön kontrol maddeleri `;` ile (ör. `lidar;clock`) |
| `lidar_bag_restart` | Yalnız kit kaydedicisi: ölen LiDAR kayıt süreci (`ros2 bag`) yeniden başlatıldı; payload yeni klasör, `lidar/raw/`'a göre (`bag.1`, `bag.2`, …; süreç oturum başında hiç başlayamadıysa `bag`). Ölüşü önceki `sd_error`/`lidar_write` satırıdır; aradaki süre MCAP'te yoktur |

Kit kaydedicisinde saat kilidinin kaybı ESP32'deki gibi `pps_lost` / `pps_regained` ile yazılır; kilit, saatin PPS'e ya da alıcının USB zamanına kilitli olmasıdır ([Saat](#saat), 20 Kasım 2026'dan beri). Saat kilitliyken `gps_time_ns` yazılır; çapa sütunları yalnız PPS'te dolar, USB zamanında boş kalır ve `gps_time_ns` olduğu gibi okunur. Saat kilitli değilken `gps_time_ns` ve çapa sütunları boş kalır (ESP32'nin PPS'siz davranışı).

**Çapadan GPS zamanı:** `gps_time_ns = pps_gps_time_ns + (esp_micros − pps_esp_micros) × 1000`.

İşleme hattının uyguladığı kurallar:

- Başlık satırı birebir yukarıdaki gibi olmalı. Eski dört sütunlu biçim (`esp_micros,gps_time_ns,event_type,payload`) açık bir hatayla reddedilir. Her satır tam altı alan içermelidir.
- `gps_time_ns` boş ama çapa doluysa zaman yukarıdaki formülle yeniden hesaplanır ve olay `gps_time_derived` olarak işaretlenir; ingest bunu uyarı olarak listeler. **Karar:** Hat bunu çapa 60 sn'ye kadar eskiyse yapar (ESP32 kristali ±40 ppm → 60 sn'de en fazla ~2,4 ms hata, QR çözünürlüğünün çok altında). Daha eskiyse zaman boş kalır.
- Çapanın yalnızca bir alanı doluysa satır hatalıdır.
- `session_start` payload'ındaki parsel, kök `session.json`'daki `parcel_id` ile aynı olmalıdır; değilse oturum reddedilir.

## İki ayrı oturum dosyası

### `gnss/session.json` (ESP32 yazar)

Kaynak: [firmware/gnss-logger/README.md → `session.json`](../firmware/gnss-logger/README.md#sessionjson). Oturum başında yazılır (`stop: null`), bitişte yeniden yazılır.

| Alan | Tür | Anlamı |
| --- | --- | --- |
| `format_version` | int | 1 |
| `session_id` | str | Telefonun `start_session` ile verdiği kimlik (1–36 karakter, `[A-Za-z0-9_-]`) |
| `parcel_id` | str | Telefonun verdiği parsel kimliği |
| `firmware_version` | str | Ör. `0.1.0` |
| `receiver` | nesne | Alıcı yapılandırması: `model`, `port`, `baud`, `meas_period_ms`, `rawx_rate_hz`, `nav_pvt_rate_hz`, `messages`, `nmea`, `timepulse_grid`, `config_status` (`ok`, `no_response`, `nak`, `invalid_settings`), `detected_baud` |
| `gps_utc_leap_seconds` | int | 18 |
| `start`, `stop` | nesne | `esp_micros`, `gps_time_ns` (eşleme yoksa `null`), `utc` (eşleme yoksa `null`). `stop` güç kesintisinde `null` kalır |
| `stop_reason` | str | `command`, `sd_full`, `sd_error`; kit kaydedicisinde ayrıca `power_loss` ve `service_error` (aşağıda) |
| `gnss_bytes` | int | `gnss.ubx`'e yazılan bayt |
| `dropped_bytes` | int | Tampon taşmasıyla atılan bayt |

ESP32 kamera yüksekliğini, kalibrasyonu ya da personeli bilmez; bu dosyaya eklenmez.

Kit kaydedicisi aynı dosyayı aynı alanlarla yazar (`format_version` 1), şu farklarla:

| Alan | Kit kaydedicisinde |
| --- | --- |
| `firmware_version` | Kayıt servisinin sürümü |
| `recorder` | `"kit-recorder"` (yeni alan; ESP32 yazmaz, yokluğu ESP32 demektir) |
| `precheck_overrides` | Atlanan ön kontrol maddeleri listesi (`lidar`, `lidar_mode`, `clock`); boş olabilir (yeni alan) |
| `clock_state_at_start` | `pps`, `usb` ya da `unlocked` (yeni alan; [Kit kaydedicisi](#kit-kaydedicisi-raspberry-pi)) |
| `receiver.port` | `"USB"`; `receiver.baud` ve `receiver.detected_baud` `null` |
| `receiver.config_status` | Oturum başındaki durum. Yapılandırma `ok` olmadıkça (alıcı servisten sonra takıldı, ACK kaçtı) servis 5 sn'de bir yeniden dener; USB her açılışında yeniden yapılandırır |
| `dropped_bytes` | Alıcı oturum sırasında yeniden yapılandırılırken ACK beklenirken okunup kaydedilmeyen bayt |
| `stop_reason` | Ek değer `power_loss`: Pi kapanmamış bir oturumla açıldı ya da SSD kapanmamış bir oturumla bağlandı. `stop` `null` kalır (ESP32'de güç kesintisindeki gibi). SSD kayıt sırasında çıkarıldığı için kapanış yazılamadıysa SSD geri takılınca `sd_error` yazılır, `stop` yine `null`. Ek değer `service_error`: kayıt servisi beklenmedik bir hatayla sona erdi ve açık oturumu kapattı (`stop` dolu; `systemctl stop` ise `command` yazar) |

### Kök `session.json` (saha uygulaması ve operasyon yazar)

**Karar:** Alan adları veritabanındaki `public.session` tablosuyla ([veri-modeli.md](veri-modeli.md)) aynı tutuldu. Saha uygulaması oturum başlatılırken bildiği alanları yazar; operasyon işlemeden önce kit/kalibrasyon alanlarını tamamlar. Bilinmeyen alanlar korunur.

| Alan | Tür | Yazan | Zorunlu | Anlamı |
| --- | --- | --- | --- | --- |
| `session_id` | str | Saha uygulaması | Evet | Oturum kimliği (`public.session.id`, UUID). ESP32'ye `start_session` ile aynısı verilir; bu yüzden 36 karakteri ve `[A-Za-z0-9_-]` kümesini aşamaz |
| `parcel_id` | str | Saha uygulaması | Evet | Parsel kimliği (UUID); ESP32'ye aynısı verilir |
| `org_id` | str | Saha uygulaması | Hayır | Kurum kimliği |
| `kind` | str | Saha uygulaması | Hayır | `public.session.kind`; tarama için `scan` |
| `methodology_version` | str | Saha uygulaması | Hayır | Tarama protokolü sürümü |
| `rig_id` | str | Saha uygulaması / operasyon | Hayır | Kullanılan kit: `public.rig`'in `id`'si (UUID) ya da kurumdaki adı (ör. `kit-01`). Yoksa veritabanındaki ziyaretin `rig_id`'si, o da yoksa kurumun tek kiti alınır (kalibrasyon kaydını bulmak için) |
| `calibration_id` | str | Operasyon | Hayır | Kullanılacak kalibrasyon kaydı (`public.calibration.id`, UUID); yalnız tarihe göre bulunacak kayıttan başkası istenirse yazılır. Yoksa hat kitin oturum başında geçerli kaydını kendisi bulur. LiDAR kayıt adımı kaldıraç kolunu bu kayıttan okur ([Kalibrasyon ve kaldıraç kolu](#kayıtlı-nokta-bulutu)) |
| `camera_height_m` | float | Operasyon (personelin ön kontrolde ölçtüğü değer, `public.session.camera_height_m`) | Hayır, vars. 1,6 (kitin varsayılanı; 20 Kasım 2026'ya kadar 2,0) | Kamera merceğinin zeminden yüksekliği; kamera ayarlanabilir olduğu için her ziyarette ölçülür. Yoksa ya da 0,5–3,5 m dışındaysa hat uyarı verir. Yüklemede ziyaretin kaydıyla 5 cm'den fazla farklıysa yükleme reddedilir (kesitler yanlış yükseklikle kesilmiş olur); ziyarette kayıt yoksa bu değer yazılır |
| `scan_platform` | str | Operasyon (ön kontrolden) | Hayır | `walk` (elle çekilen araba; 20 Kasım 2026'dan önce sırt direği), `atv`, `robot`; eski oturumlarda `motorcycle` da olabilir (20 Kasım 2026'dan beri sunulmuyor). Ziyaretin kaydıyla farklıysa yükleme uyarı verir, ziyaretin değeri kalır |
| `camera_yaw_offset_deg` | float | Operasyon (kalibrasyondan) | Hayır | Panorama orta sütununun hareket yönüne göre açısı; yoksa hat parametresi kullanılır |
| `lead_user_id` | str | Saha uygulaması | Hayır | Ekip lideri kullanıcı kimliği |
| `crew_user_ids` | str[] | Saha uygulaması | Hayır | Diğer personelin kullanıcı kimlikleri |
| `app_version` | str | Saha uygulaması | Hayır | Saha uygulaması sürümü |

**Karar (KVKK):** Personel yalnızca kullanıcı kimliğiyle anılır; ad, telefon ya da sahip bilgisi bu dosyaya yazılmaz.

Örnek:

```json
{
  "session_id": "4f2a9c1e-7b2d-4e8f-9a51-0c3d2e1f6a7b",
  "parcel_id": "9b1d7e2a-3c4f-4a5b-8c6d-7e8f9a0b1c2d",
  "kind": "scan",
  "methodology_version": "scan-v1",
  "rig_id": "kit-01",
  "calibration_id": "6d0e8c4a-2f1b-4c7e-9a3d-5b8f1e2c7a90",
  "camera_height_m": 1.62,
  "camera_yaw_offset_deg": 0.0,
  "lead_user_id": "0f6c2b9a-1d3e-4f5a-8b7c-9d0e1f2a3b4c",
  "app_version": "0.1.0"
}
```

### Birleştirme

İşleme hattı iki dosyayı ayrı modellerle okur (`SessionInfo`, `LoggerSession`) ve `manifest.json`'da `session` ve `logger` olarak yan yana yazar.

- İki dosyada da bulunan `session_id` ve `parcel_id` **birebir aynı olmalıdır**; değilse ingest oturumu reddeder.
- `gnss/session.json` zorunludur (**karar**: ESP32 onu oturumun ilk saniyesinde yazar; yoksa `gnss/` klasörü yanlış kopyalanmıştır).
- `stop: null`, `dropped_bytes > 0`, `config_status ≠ ok` ya da `format_version ≠ 1` uyarı olarak listelenir; işleme durmaz.

## QR saat kodu

Saha uygulaması taramanın başında ve sonunda telefon ekranında sürekli yenilenen bir QR kod gösterir; kamera bunu kaydeder. İçerik düz metindir:

```
OQ1:<gps_time_ms>[:<oturum_etiketi>]
```

| Alan | Anlamı |
| --- | --- |
| `OQ1` | Biçim ve sürüm işareti |
| `gps_time_ms` | QR görüntüsünün ekranda belirdiği an, **GPS zamanı**, GPS başlangıcından bu yana tam sayı milisaniye. Telefon saati UTC ise 18 s eklenir |
| `oturum_etiketi` | Opsiyonel ama saha uygulaması her zaman yazar (**karar**): `session_id`'den harf, rakam, `_` ve `-` dışındaki karakterler atıldıktan sonraki ilk 8 karakter. Başka oturumun QR'ı yanlışlıkla okunursa elenir |

Örnek: `OQ1:1476435618200:4f2a9c1e`

Kit kamerayı kendisi sürüyorsa (`camera` ön kontrol maddesi atlanmadıysa) saat `video/camera_clock.csv`'den gelir; **QR yalnız kit kamerası atlandığında ya da saat kilitli olmadığında gösterilir** ([Kamera](#kamera)). Saha uygulaması bu durumu `session_start` olayının `data.camera` alanına yazar: `"kit"` ya da `"qr"`.

Kurallar:

- **Yenileme hızı:** QR en az 10 Hz yenilenir (100 ms; hattaki parametre `sync.qr_refresh_ms`). Değer, görüntünün belirdiği andır; hat okunan değere yenileme aralığının yarısını ekler. Ekranın bilinen bir gecikmesi varsa `sync.qr_display_latency_ms` ile verilir.
- **Gösterim süresi:** Kayıt başladıktan sonraki ilk 20 sn içinde ve kayıt bitmeden önceki son 20 sn içinde birkaç saniye (`sync.qr_search_s`); telefon kameraya yakın (20–30 cm) ve ekranı merceklerden birine dönük, düz tutulur. Hat iki merceği de tarar; ekranı taşıyıcıya dönük bir telefon hiçbir mercekte okunmaz.
- **`qr_sync` olayı:** QR ekranda gösterilmeye başladığı anda telefon ESP32'ye `mark_event(qr_sync, payload)` gönderir. **Karar:** `payload` o anda gösterilen QR'ın metninin tamamıdır (`OQ1:...`); İP2 README'sindeki örnek de bu biçimdedir. Eski kayıtlarda görülebilecek ISO 8601 UTC metni de hat tarafından okunur ve GPS zamanına çevrilir, ama saha uygulaması `OQ1` biçimini kullanır.
- **Çapraz kontrol:** Hat her `qr_sync` olayı için `sync.json`'daki `qr_sync_checks` listesine şunları yazar: QR değeri, olayın GPS zamanı (çapadan hesaplandıysa işaretli), `event_minus_qr_ms` (olay zamanı − QR değeri; beklenen değer BLE gecikmesi, tipik olarak < 50 ms) ve videodan okunan en yakın QR değerine uzaklık. |fark| > 250 ms (`sync.qr_event_max_diff_ms`) ise uyarı verilir; fark ~18 s ise telefonun UTC gösterdiği belirtilir. QR değeri videodaki okumaların hiçbirine 10 sn'den (`sync.qr_event_video_max_gap_s`) yakın değilse ya da etiket başka oturumunsa da uyarı verilir. Bu olaylar saat uydurmasında kullanılmaz; uydurma yalnızca videodaki QR okumalarına dayanır.

## BLE protokolü

Kaynak: [firmware/gnss-logger/README.md → BLE protokolü](../firmware/gnss-logger/README.md#ble-protokolü). Özet:

- Cihaz adı `orchados-gnss-XXXX`; servis `cdee0001-…`, durum `cdee0002-…` (read/notify, 51 bayt, sürüm 1), komut `cdee0003-…` (write). Tüm alanlar little-endian; uygulama MTU ≥ 247 ister.
- **Durumda GPS zamanı:** Ofset 31'de `gps_time_ns` (u64): mesajın oluşturulduğu anın GPS zamanı, `çapa_gps + (şimdi − çapa_micros) × 1000`; PPS eşlemesi yoksa `0` (bu durumda `flags` bit3 de 0'dır). Firmware 0.2.0'dan itibaren gönderilir; 0.1.0 31 bayt gönderir. Aynı sürümde alanlar yalnızca sona eklendiği için çözücüler 31 bayt ve üzerini kabul eder; 31 baytlık mesajda alan yok sayılır. Saha uygulaması bu değerle telefon saatinin GPS zamanına ofsetini bulur ve QR'ı GPS zamanıyla gösterir; değer yoksa telefon saati + 18 sn kullanır ve bunu işaretler.
- Komutlar: `start_session(session_id, parcel_id)`, `stop_session`, `mark_event(corner | qr_sync, payload)`. Sonuç durum mesajındaki `last_cmd_seq` / `last_cmd_result` ile izlenir.
- **Durumda konum:** Sınır köşesi, kapsama izi ve doğrulama turunda yere uzaklık için saha uygulaması alıcının konumunu durum mesajından okur. Firmware 0.3.0'dan itibaren 39 baytın ardında 12 baytlık konum bloğu var (toplam 51 bayt):

  | Ofset | Tür | Alan | Açıklama |
  | --- | --- | --- | --- |
  | 39 | i32 | `lat_e7` | Son NAV-PVT `lat` (1e-7 derece) |
  | 43 | i32 | `lon_e7` | Son NAV-PVT `lon` (1e-7 derece) |
  | 47 | i32 | `height_mm` | Son NAV-PVT `height` (elipsoit üstü, mm) |

  Konum yalnızca `gnssFixOK` (bit5), `fix_type` 2–4 ve NAV-PVT `invalidLlh` kalkıkken geçerlidir; o zaman `flags` bit6 (konum geçerli) 1'dir. Aksi halde üç alan `0`, bit6 `0`'dır; çözücü bit6'ya bakar. Saha uygulaması 51 bayttan kısa mesajda (firmware 0.2.0 ve öncesi) konumu "yok" kabul eder: köşe yine GPS zamanıyla kaydedilir, kapsama ve uzaklık gösterilmez. Konum PPK öncesidir; doğruluğu `h_acc_mm`'dedir.
- `start_session`'a verilen `session_id` ve `parcel_id`, kök `session.json`'dakilerle aynı olmalıdır (yukarıdaki birleştirme kuralı).
- Kit kaydedicisi aynı protokolü konuşur ve durum mesajının sonuna alan ekler (93 bayt), `start_session`'a isteğe bağlı bir atlama baytı, `precheck_failed` (10) ve `busy` (11) sonuç kodlarını ve `transfer_video` komutunu getirir: aşağıda.

## Kit kaydedicisi (Raspberry Pi)

LiDAR'lı kitte kayıt bilgisayarı Raspberry Pi 4'tür; ESP32 kaydedici kitten çıktı (karar 16 Kasım 2026, tasarım: [superpowers/specs/2026-11-16-pi-kayit-yazilimi-design.md](superpowers/specs/2026-11-16-pi-kayit-yazilimi-design.md)). Pi'daki kayıt servisi (`services/kit-recorder/`) saha uygulamasına ve işleme hattına ESP32 gibi görünür: aynı BLE servisi ve cihaz adı biçimi (`orchados-gnss-XXXX`), aynı komutlar ve sonuç kodları, aynı `gnss/` dosyaları. Buna LiDAR kaydı ve kayıt sağlığı eklenir.

### Durum mesajı (93 bayt)

İlk 51 bayt [BLE protokolü](#ble-protokolü)ndeki gibidir; `version` 1 kalır (aynı sürümde yalnız sona alan eklenir). Pi'da anlamları:

| Ofset | Alan | Kit kaydedicisinde |
| --- | --- | --- |
| 2 | `flags` | bit0 SSD bağlı, bit1 SSD'de 20 GiB'tan az yer, bit2 SSD hatası, bit3 saat kilitli (PPS ya da alıcının USB zamanı), bit4 bu oturumda veri atıldı, bit5 `gnssFixOK`, bit6 konum geçerli |
| 4 | `pps_state` | `/sys/class/pps/pps0/assert`'e göre: 0 hiç görülmedi, 1 kilitli (son kenar 1,5 sn'den yeni), 2 kayıp |
| 12 | `bytes_written` | Bu oturumda `gnss.ubx`'e yazılan bayt (u32'de doyar) |
| 16 | `sd_free_mib` | SSD'nin boş alanı |
| 25 | `dropped_bytes` | Bu oturumda alıcı yeniden yapılandırılırken (USB yeniden bağlandı ya da yapılandırma yeniden denendi) okunup `gnss.ubx`'e yazılmayan bayt; oturum bitince özet için kalır |
| 20 | `battery_mv` | `0`: Pi aküyü ölçmez. Uygulama kaydedici Pi ise akü maddesini atlar |
| 22–24 | `fw_*` | Kayıt servisinin sürümü |
| 31 | `gps_time_ns` | Saat kilitliyse (`clock_state` 1 ya da 2) sistem saatinden GPS zamanı, değilse `0` |

Eklenen alanlar:

| Ofset | Tür | Alan | Değerler |
| --- | --- | --- | --- |
| 51 | u8 | `recorder_kind` | `1` = kit kaydedicisi (Pi). 77 bayttan kısa mesaj ESP32 demektir |
| 52 | u8 | `lidar_state` | 0 hiç görülmedi, 1 veri geliyor, 2 kopuk |
| 53 | u8 | `lidar_mode` | 0 bilinmiyor (denetlenmiyor), 1 doğru (negatif açı kipi açık), 2 yanlış |
| 54 | u8 | `clock_state` | 0 kilitsiz, 1 `usb`: alıcının USB zamanına kilitli (gecikmesi düşülmüş; PPS teli yok), 2 PPS'e kilitli |
| 55 | u8 | `precheck_fail` | Şu an geçmeyen ön kontrol maddeleri (maske, aşağıda) |
| 56 | u8 | `alerts` | bit0 `lidar_silent`, bit1 `lidar_rate_low`, bit2 `lidar_not_written`, bit3 `gnss_silent`, bit4 `clock_unlocked`, bit5 `ssd_error`, bit6 `ssd_low` |
| 57 | u8 | `overrides` | Bu oturumda atlanan maddeler (maske); kayıt yokken 0 |
| 58 | u8 | — | 0 (ayrılmış) |
| 59 | u32 | `lidar_points_per_s` | Son 3 sn'nin ortalaması |
| 63 | u16 | `imu_hz` | Son 3 sn'nin ortalaması |
| 65 | u16 | `lidar_gap_count` | Bu oturumdaki LiDAR boşluğu sayısı |
| 67 | u16 | `lidar_longest_gap_s` | Bu oturumdaki en uzun boşluk, saniye (doyar) |
| 69 | u32 | `lidar_written_mib` | Bu oturumda MCAP'e yazılan |
| 73 | i32 | `clock_offset_us` | chrony'nin sistem saati hatası tahmini; bilinmiyorsa 0 |
| 77 | u8 | `camera_state` | 0 yok, 1 kontrol kipinde hazır, 2 kontrol kipinde kayıtta, 3 dosya aktarım kipinde, 4 hata (yardımcı açılamadı ya da SDK yok) |
| 78 | u8 | `camera_battery_pct` | Kamera pili yüzde; bilinmiyorsa 255 |
| 79 | u16 | `camera_free_gib` | Kamera kartında boş alan, GiB (doyar) |
| 81 | u8 | `transfer_state` | 0 yok, 1 `waiting_mode`, 2 `copying`, 3 `verifying`, 4 `done`, 5 `error` |
| 82 | u8 | `transfer_error` | `transfer_state` 5 iken neden: 0 yok, 1 kip beklenirken zaman aşımı, 2 kopyalama başarısız, 3 doğrulama başarısız, 4 SSD dolu, 5 kart bağlanamadı |
| 83 | u32 | `transfer_done_mib` | Bu aktarımda kopyalanan, MiB |
| 87 | u32 | `transfer_total_mib` | Bu aktarımda kopyalanacak toplam, MiB |
| 91 | u16 | `pending_delete` | Kamerada silinmeyi bekleyen doğrulanmış dosya sayısı |

ESP32 çözücüleri 31 bayt ve üzerini kabul etmeye devam eder (sona eklenen alanlar yok sayılır). Saha uygulaması 77 baytlık (kamera alanları öncesi kit) ve 93 baytlık mesajı kabul eder; 77 baytta kamera alanları varsayılandır (`camera_state` 0, `camera_battery_pct` 255, diğerleri 0). Uygulama 93 baytlık durumda `camera_state` 0 ise de kamerayı yok sayar.

### Ön kontrol ve atlama

**Ön kontrol maskesi** (`precheck_fail`, `overrides` ve atlama baytında aynı): bit0 `lidar`, bit1 `lidar_mode`, bit2 `clock`, bit3 `ssd`, bit4 `gnss`, bit5 `camera`. Atlanabilir maddeler yalnız `lidar`, `lidar_mode`, `clock` ve `camera`'dır (maske `0x27`); SSD ve alıcı atlanamaz.

| Madde | Geçme koşulu |
| --- | --- |
| `lidar` | Son 3 sn içinde nokta geldi ve nokta hızı beklenenin (64 000/sn) en az yarısı |
| `lidar_mode` | Negatif açı kipi doğrulandı ya da doğrulanamıyor (`lidar_mode` 0 geçer, 2 geçmez) |
| `clock` | Saat kilitli: PPS'e (`clock_state` 2: chrony PPS'i seçmiş, hata ≤ 1 ms, son PPS kenarı < 1,5 sn) ya da alıcının USB zamanına (`clock_state` 1: chrony `GNSS`'i seçmiş, eşzamanlı, hata sınırı ≤ 5 ms) |
| `ssd` | SSD bağlı, deneme yazısı başarılı, boş alan ≥ 30 GiB |
| `gnss` | Alıcı yapılandırması `ok` ve son 3 sn içinde UBX geldi |
| `camera` | Kamera kontrol kipinde bağlı (`camera_state` 1) ve kayda hazırlanmış (`prepare` geçti), kart durumu iyi ve boş alan ≥ 140 GB (`[camera] min_free_gb`), pil ≥ %30 ya da şarja bağlı, kamera kayıtta değil. Kamera aktarım kipindeyse ya da yoksa geçmez |

Fix durumu ön kontrol maddesi değildir (saha uygulaması kendi ön kontrolünde fix'i ayrıca ister).

**`start_session` atlama baytı:** `01 seq len session_id len parcel_id [override_mask]`. Bayt yoksa maske 0'dır; ESP32 fazla baytı `malformed` saydığı için saha uygulaması bu baytı yalnız `recorder_kind` 1 olan kaydediciye gönderir. Maskede `0x27` dışında bir bit varsa sonuç `invalid_argument` (3). Kit kaydedicisinde `start_session` sırası: kayıttaysa `already_recording`; aktarım sürüyorsa `busy`; SSD yoksa `sd_missing`, boş alan yetmiyorsa `sd_full`, SSD hatasıysa `sd_error`; geçmeyen ve maskede olmayan madde varsa **`precheck_failed` (10)**; kamera gerçekten atlanmadıysa (maskede olup geçmeyen `camera` maddesi yoksa) ve yardımcı kameranın bir silme, geç durdurma ya da listeleme işiyle meşgulse yine `busy` (birkaç saniye sonra yeniden denenir); oturum klasörü varsa `session_exists`; yoksa `ok`.

Kit maskeyi başlatma anındaki kendi ön kontrolünde geçmeyen maddelerle keser; bu yüzden saha uygulaması ekibin onayladığı bütün atlanabilir maddeleri gönderir (son durumda geçmiş olsalar da) ve başlangıç olayına kitin uyguladığını (durumdaki `overrides`) yazar. Atlanan maddeler `gnss/session.json`'da `precheck_overrides`, `events.csv`'de `precheck_override` olayı ve durumda `overrides` olarak görünür.

### LiDAR'ın beklemesi

Kayıt yokken servis L2'yi bekletir (motor durur, bulut ve IMU kesilir; karar 2 Aralık 2026, tasarım: [superpowers/specs/2026-12-02-l2-bekleme-design.md](superpowers/specs/2026-12-02-l2-bekleme-design.md)). L2 kayıt sürerken, telefon bağlıyken (durum bildirimine abone), bağlantı kesildikten sonra 60 sn ve kayıt bittikten sonra 5 dk (telefon bağlı değilse 60 sn) döner. **Kayıt sürerken bekletme komutu gönderilmez.** Noktalar döndürme komutundan ~22 sn sonra gelir; o zamana kadar ön kontrolün `lidar` maddesi geçmez. Bekleyen L2'de `start_session` L2'yi döndürür ve hazır olana kadar `precheck_failed` (10) döner; `lidar` maddesi atlanırsa kayıt başlar, L2 kayıt sırasında döner. Komut L2'nin kalıcı ayarını değiştirmez; L2 güç alınca kendiliğinden döner, servis onu yine bekletir. Protokol ve durum mesajı değişmez.

### Kayıt sırasında

- Uyarılar (`alerts`) durum mesajıyla her saniye gider; saha uygulaması yeni bir uyarıda ses çalar, uyarı sürdükçe 10 sn'de bir tekrarlar ve uyarı bandını gösterir. Ses en sık 10 sn'de bir çalar (gidip gelen uyarı her gelişinde çalmaz); yalnız bu kayıtta henüz çalmamış bir uyarı türü son sesten 3 sn sonra çalabilir.
- Atlanan maddenin (`overrides`) uyarısı oturum boyunca kalkık kalır; saha uygulaması onun için ses çalmaz, bantta ve özette yine gösterir: `lidar` atlandıysa `lidar_silent` ve `lidar_rate_low`, `clock` atlandıysa `clock_unlocked`. `lidar_mode`'un uyarısı yoktur. `lidar_not_written` susturulmaz: LiDAR sustuğunda kit bu uyarıyı kaldırmaz, uyarı kayıt sürecinin kendisinin bozulduğunu gösterir.
- `camera` (bit7): kamera kayıt sırasında kendisi durdu (`events.csv`'de `camera_stopped`: ısınma, kart dolu, pil bitti ya da `capture_stopped`) ya da koptu ve dönmedi. Kaydedici kaydı kendiliğinden yeniden başlatmaz; ekip oturumu durdurup yenisini açar. Atlanan `camera` maddesinin uyarısı da diğerleri gibi oturum boyunca kalkık kalır.
- `lidar_silent`: 3 sn'dir nokta yok. `lidar_rate_low`: nokta var ama hız beklenenin yarısının altında. `lidar_not_written`: kayıt süreci ölü ya da MCAP 10 sn'dir büyümüyor (oturumun ilk 10 sn'i hariç). `gnss_silent`: 3 sn'dir UBX yok. `clock_unlocked`: saat kilitli değil (ne PPS ne USB zamanı). `ssd_error`: yazma hatası. `ssd_low`: boş alan 20 GiB'ın altında.
- Kopuşlar kaydı durdurmaz: LiDAR ya da alıcı geri gelince kayıt sürer, boşluk `events.csv`'ye ve `recording.json`'a yazılır. SSD çıkarılırsa ya da yazılamazsa oturum `sd_error`, boş alan 512 MiB'ın altına düşerse `sd_full` ile kapanır.
- BLE bağlantısının kopması kaydı etkilemez.

### `lidar/raw/recording.json`

`schema: orchados.lidar_recording/1`. Oturum durdurulunca yazılır; güç kesilirse yazılmamış olabilir (MCAP parçaları yine okunur).

LiDAR kayıt süreci (`ros2 bag`) oturum ortasında ölürse oturum kapanmaz: servis süreci 2 sn sonra, yine ölürse 4, 8, … en çok 60 sn arayla yeniden başlatır (60 sn çalışmış bir süreçten sonra bekleme yeniden 2 sn'den başlar). `ros2 bag` var olan klasöre yazmadığı için her yeniden başlatma `lidar/raw/` altında yeni bir klasöre yazar: `bag/`, sonra `bag.1/`, `bag.2/`, … Her ölüş `events.csv`'ye `sd_error`/`lidar_write`, her yeniden başlatma `lidar_bag_restart` olarak yazılır; `segments` ve `lidar_written_mib` bütün klasörleri kapsar.

| Alan | Tür | Anlamı |
| --- | --- | --- |
| `session_id`, `parcel_id` | str | `gnss/session.json` ile aynı |
| `recorder_version` | str | Kayıt servisinin sürümü |
| `start_gps_ns`, `stop_gps_ns` | int, boş olabilir | Saat kilitli değilse boş |
| `clock_state_at_start` | str | `pps`, `usb`, `unlocked` |
| `precheck_overrides` | str[] | `gnss/session.json` ile aynı |
| `lidar_mode` | str | `unknown`, `ok`, `wrong` |
| `topics` | nesne | `points`, `imu`, `ubx`: MCAP'teki konu adları |
| `robot_topics` | str[] | Aynı MCAP'e kaydedilen robot konuları (`[robot] topics`; "Robot kaydı" bölümü); boş liste: robot konusu yok. Bu alandan önceki kayıtlarda yoktur |
| `segments` | `[{file, bytes}]` | `file` `lidar/raw/`'a göre (ör. `bag/bag_0.mcap`, yeniden başlatmadan sonra `bag.1/bag.1_0.mcap`); kayıt sırasıyla: önce klasör (`bag`, `bag.1`, `bag.2`, …), sonra parça numarası |
| `points_total`, `imu_messages_total` | int | Oturum toplamı |
| `gaps` | `[{start_gps_ns, end_gps_ns, start_mono_us, end_mono_us, duration_s}]` | LiDAR boşlukları; GPS zamanları saat kilitli değilse boş |
| `alerts` | `[{type, first_mono_us, count}]` | Oturumda görülen uyarılar |

MCAP konuları (varsayılan; donanımda doğrulanınca kesinleşir): `/unilidar/cloud` (`sensor_msgs/msg/PointCloud2`), `/unilidar/imu` (`sensor_msgs/msg/Imu`), `/orchados/gnss_ubx` (`std_msgs/msg/UInt8MultiArray`, `gnss.ubx`'e yazılan baytların aynısı).

### Komut `transfer_video` ve sonuç `busy`

`transfer_video`: op `0x04`, `04 seq`, argümansız (fazla bayt `malformed`). Kayıt sürerken `already_recording`, SSD yoksa `sd_missing` döner; bir aktarım zaten çalışıyorsa **`busy` (11)**. `busy` ayrıca aktarım sürerken ya da kamera gerçekten atlanmamışken yardımcı bir kamera işiyle (silme, geç durdurma, listeleme) meşgulken gelen `start_session` için de döner (kayıt başlamaz). Aksi halde `ok`: aktarım başlar, ilerleme durumdaki `transfer_*` alanlarıyla izlenir.

### Kamera

Kit, takılı Insta360 X4 Air'i USB'den kendisi sürer (`orchados-camera` yardımcısı, kontrol kipi; tasarım: [superpowers/specs/2026-12-21-kit-kamera-kontrolu-design.md](superpowers/specs/2026-12-21-kit-kamera-kontrolu-design.md)). Kaydedici kamerayı boştayken kayda hazırlar (`prepare`: iki lens, normal video, `7680_3840_30`): bağlanınca ve her kaydın bitişinden sonra, yalnız kameranın kayıtta olmadığını gösteren taze bir `status` okumasından sonra (bir durma olayı tek başına yetmez); hazırlanmamış kamera ön kontrolden geçmez. `camera` ön kontrol maddesi geçtiyse ve atlanmadıysa `start_session` yalnız kameranın saatini Pi'dan ayarlar (`sync_time`) ve kaydı başlatır (`start`), böylece başlatma uygulamanın 3 sn'lik bekleyişine sığar; biri başarısız olursa ya da kamera hazır değilse oturum açılmaz (`precheck_failed`, `precheck_fail`'de kamera biti kalkık). Madde atlanırsa oturum kamerasız açılır ve saat QR ile eşlenir (QR saat kodu). Saat kilitli değilse `camera_clock.csv`'nin `gps_time_ns` sütunu boş kalır; bu durumda da QR gösterilir. `stop_session` kaydı durdurur ve dosya yollarını `camera_record.json`'a yazar; kamera yoksa ya da cevap vermezse oturum yine kapanır.

**Yardımcının satır protokolü.** Kaydedici `orchados-camera`'yı alt süreç olarak çalıştırır (`services/kit-recorder/native/camera/orchados_camera.cpp`; Python tarafı `camera.py`, `HelperLink`). stdin ve stdout'ta her satır bir JSON nesnesidir (`\n` ile biter). Bir anda tek istek gider; cevap isteğin `id`'siyle döner.

- İstek: `{"id": <tamsayı>, "cmd": "<komut>", ...}`; ek alanlar dize, sayı ya da dize dizisidir.
- Başarılı cevap: `{"id": <aynı>, "ok": true, "data": {...}}`. Komutun sonucu her zaman `data` nesnesindedir; sonucu olmayan komutta `{}`.
- Başarısız cevap: `{"id": <aynı>, "ok": false, "error": "<metin>"}`; istek ayrıştırılamadıysa `id` `null`'dır.
- Olay (istenmeden gelir): `{"event": "<ad>"}`; adlar SDK bildirimleri `capture_stopped`, `temperature_high`, `storage_full`, `battery_low` ve kamera koptuktan sonraki ilk komutta bir kez `disconnected`.

| `cmd` | İstek alanları | `data` |
| --- | --- | --- |
| `connect` | | `model`, `serial`, `firmware` (dize); kamera yoksa hata `no camera` |
| `status` | | `recording` (bool), `battery_pct` (int ya da `null`), `on_adapter` (bool ya da `null`), `storage` (`ok`, `no_card`, `full`, `bad_format`, `write_protected`, `error` ya da `null`), `free_bytes` (int ya da `null`) |
| `prepare` | `resolution` (varsayılan `7680_3840_30`) | `resolution`; hata, başarısız SDK çağrısını adlandırır. Lens değişiminden sonra çözünürlük listesini en çok 8 sn bekler |
| `sync_time` | `utc_s`, `tz_offset_s` | `{}` |
| `start` | | `{}` |
| `stop` | | `files`: kaydın bütün parçalarının kameradaki yolları (ör. `/DCIM/Camera01/VID_…_00_001.insv`; biçim kitte doğrulanacak) |
| `media_time` | | `media_ms` (int): kameranın iç medya sayacı |
| `list` | | `files`: karttaki dosyaların yolları |
| `delete` | `files` (dize dizisi) | `deleted`, `failed` (dize dizileri) |

Süre sınırı `connect`, `prepare`, `stop`, `list` ve `delete` için 15 sn, diğerleri için 5 sn'dir; zamanında cevap vermeyen yardımcı öldürülür ve 2 sn'den 60 sn'ye artan aralıkla yeniden başlatılır. Bozuk cevap da yardımcı arızası sayılır. stdin kapanınca yardımcı kamerayı kapatır ve 0 ile çıkar; kaydı kendisi durdurmaz (`EnableAutoStopRecordAfterDisconnet(false)`). stderr'i SDK'nın günlüğüdür (servisin journal'ına gider).

Dosyalar oturumun `video/` klasöründedir (`camera/` klasörü kamera kartı düzeninindir ve kullanılmaz):

**`video/camera_clock.csv`**: kayıt sırasında saniyede bir satır eklenir, güç kesilse de kalır. Başlık `gps_time_ns,mono_us,rtt_us,media_ms`.

| Sütun | Anlamı |
| --- | --- |
| `gps_time_ns` | Kameraya sorgunun gidiş ve dönüşünün ortasındaki Pi zamanı, GPS zamanı (ns). Saat kilitli değilse boş |
| `mono_us` | Aynı anın Pi monotonik saati (µs); her zaman dolu |
| `rtt_us` | Sorgunun gidiş-dönüş süresi (µs) |
| `media_ms` | Kameranın cevabı: kaydın medya zamanı (ms) |

**`video/camera_record.json`** (`schema: orchados.kit_camera/1`): dosyalar bilindiğinde bir kez yazılır, sonra değişmez.

| Alan | Tür | Anlamı |
| --- | --- | --- |
| `session_id` | str | `gnss/session.json` ile aynı |
| `camera` | nesne | `model`, `serial`, `firmware` |
| `settings` | nesne | `resolution` (ör. `7680_3840_30`), `lens: "pano"` |
| `start_command_gps_ns`, `stop_command_gps_ns` | int, boş olabilir | Başlatma ve durdurma komutlarının GPS zamanı; saat kilitli değilse boş |
| `files` | str[] | Kameradaki dosya yolları, parça sırasıyla (`stop`'un hepsi) |
| `events` | nesne[] | Kopma, ısınma vb. (`events.csv`'deki `camera_*` olaylarının özeti) |
| `clock_state_at_start` | str | `pps`, `usb`, `unlocked` |
| `stop_failed` | bool | `stop_session`'da kamera durdurulamadıysa `true` (kayıt `camera_pending.json` üzerinden sonradan yazılır; `resolved_by` hangi yolla çözüldüğünü söyler) |
| `late_stop` | bool | Yalnız durdurulamayan kayıt sonradan durdurulduysa `true`; `stop_command_gps_ns` gerçek durdurma zamanıdır |
| `resolved_by` | str | Yalnız `stop_failed` kayıtlarında: `stop` (kamera hâlâ kaydediyordu, kaydedici durdurdu) ya da `list` (kamera dönmeden önce durmuştu; dosyalar karttaki `VID_YYYYMMDD_HHMMSS_…` adlarından, başlangıç zamanından sonraki ilk kayıt grubu olarak bulundu, `stop_command_gps_ns` boş; eşleşme yoksa `files` boştur) |
| `source` | str | Yalnız elle çekilen video eşlendiyse `manual` ("Kayıtları aktar"); eşlemenin dayanağı (`match`: dosya zamanı, oturum aralığı, kamera saatinin Pi'dan son ayarlanışı) birlikte yazılır |

**`video/camera_pending.json`**: kamera kayda başlar başlamaz yazılır, `camera_record.json` yazılınca kaldırılır. Böylece `stop_session`'da durdurulamayan kayıt da, güç kesilmesi ya da kaydedicinin çökmesiyle kapanmayan oturum da bu dosyayı bırakır. Alanlar: `session_id`, `start_gps_ns` (başlatma zamanı; saat kilitli değilse boş), `start_unix_ns` (Pi'ın Unix saatine göre başlatma zamanı, ns; bu alandan önceki dosyalarda yoktur), `camera_serial`, `events` (`stop_session`'da durdurulamadıysa oturumun `camera_*` olayları; kayda aktarılır, aksi halde boş), `seen_idle` (başta `false`). Kaydedici bu dosyaları açık oturum yokken işler. Kamera kontrol kipinde yeniden göründüğünde kayıttaysa ve bu seri numarasının en yeni bekleyen dosyasında `seen_idle` `false` ise kaydedici kaydı durdurur, `camera_record.json`'u (`late_stop: true`) yazar, `events.csv`'ye `camera_late_stop` ekler ve bu dosyayı kaldırır. Kamera kontrol kipinde *kayıt yapmıyorken* görülürse bu seri numarasının bütün bekleyen dosyaları `seen_idle: true` olur (sonradan elle çekilen kayıt asla durdurulmaz) ve dosyalar `list` ile çözülür (`resolved_by: "list"`; başlangıç `start_unix_ns`'ten, yoksa `start_gps_ns`'ten); dosya kaldırılır. Boş dönen `list` başarısız sayılır, sonra yeniden denenir. Oturumunun `camera_record.json`'u zaten varsa dosya yalnız kaldırılır. Uygulama durumdaki `camera_state` = 2 ve kayıt yok bilgisini "Kamera hâlâ kaydediyor" diye gösterir.

### Kayıtları aktar

Kayıt yokken kamera kartındaki videolar `transfer_video` ile SSD'ye alınır, doğrulanır ve kameradan silinir. `transfer_state` akışı: `waiting_mode` (1; ekip kameranın USB kipini *Dosya aktarımı*'na alır) → `copying` (2; kart `2e1a:1005`, **salt okunur** bağlanır, `camera_record.json`'da dosyası olan ve doğrulanmamış her oturumun dosyaları `sessions/<id>/video/<ad>`'a kopyalanır, SHA-256 hesaplanır) → `verifying` (3; SSD'deki kopya baştan okunup yeniden hash'lenir) → `done` (4; kart ayrılır, ekip kamerayı yeniden *Android ile kontrol* kipine alır) ya da `error` (5; `transfer_error`). Kopyalamada `.insv` alınır; `.lrv` önizleme ve `MISC/` yan dosyaları alınmaz. Kablo çekilirse yarım dosya silinir; komut yeniden verilince doğrulanmış dosyalar atlanır. SSD'de boş alan − kopyalanacak < 20 GiB ise aktarım başlamaz (`transfer_error` 4). Kamera kontrol kipine dönünce doğrulanmış dosyalar (ve aynı adın `.lrv`'si) silinir; bekleyen sayı `pending_delete`'tedir. Silmeden önce kameranın dosya listesi alınır; liste boş dönerse hiçbir dosya silinmiş sayılmaz, sonra yeniden denenir. Kart bulunduktan sonra bağlama başarısız olursa (bölüm henüz görünmemiş olabilir) 10 sn boyunca yeniden denenir, sonra `transfer_error` 5.

**Elle çekilen videolar:** kamerasız açılan bir oturumda video elle çekildiyse, karttaki hiçbir oturuma bağlı olmayan `VID_*` dosyaları, dosya adındaki başlangıç zamanı (kameranın yerel saati) oturumun başlangıç ve bitişi arasındaysa ya da başlangıçtan en çok 5 dk önceyse o oturumla eşlenir (en yakın başlangıç kazanır); kamera saati Pi'dan hiç ayarlanmamışsa eşleme yapılmaz.

**`video/transfer.json`** (`schema: orchados.kit_video_transfer/1`): aktarım sonrası eklenir; `camera_record.json` değişmez.

| Alan | Tür | Anlamı |
| --- | --- | --- |
| `session_id` | str | |
| `files` | nesne[] | Her dosya için tam olarak: `name` (SSD'deki ad), `camera_path` (kameradaki yol), `bytes`, `sha256`, `copied_at`, `verified_at` (ISO 8601 UTC), `deleted_at` |

`deleted_at` dosya kameranın kartından silinene kadar `null`'dır; silme, kamera kontrol kipine döndükten sonra SDK ile yapılır ve zamanı bu alana yazılır.

### Saat

Kayıt servisi alıcının seri portunun tek sahibidir (gpsd yok); her NAV-PVT'nin zamanını chrony'ye SOCK refclock'u (`/run/chrony.gnss.sock`, refid `GNSS`) ile verir. Tam saniye çözümleri gönderilmez: RXM-RAWX onlarla çıktığı için ~7 ms geç gelirler. MCAP'teki damgalar Pi'ın sistem saatindendir.

- **PPS teli yokken (Radiolink F9P'nin varsayılanı; sahip, 20 Kasım 2026):** chrony `GNSS`'i birincil kaynak alır. NAV-PVT, çözümün zamanından kitin Pi 4'ünde ~39 ms sonra varır (24 Kasım 2026, NTP'ye karşı: 34–48 ms; geliştirme bilgisayarında 55 ms); chrony bunu `offset 0.039` ile düşer (`CHRONY_USB_OFFSET_MS`). Kalan hata birkaç ms'dir. chrony'nin hata sınırı (|sistem ofseti| + kök gecikmesinin yarısı + kök dağılımı) ≤ 5 ms ise saat `usb`'dir. Gecikme `orchados-recorder gnss-check` ile, sistem saati NTP'deyken ölçülür. Tasarım: [2026-11-20-usb-saat-design.md](superpowers/specs/2026-11-20-usb-saat-design.md).
- **PPS teli takılıysa:** tel Pi'ın GPIO18'ine bağlanır (`pps-gpio`); chrony PPS'i (`refid PPS`, `lock GNSS`, `prefer`) seçer, `GNSS` yalnız kenarların saniyesini verir. Saat `pps`'tir.

## Robot kaydı

Kit MARABA-I üstündeyken robotun kendi konuları kitin `ros2 bag record`'una eklenir (kaydedicinin `[robot] topics` ayarı; karar [simulasyon-sahneleri.md](simulasyon-sahneleri.md) §13, soru 3). Tek oturum, tek MCAP, tek saat: mesaj zamanı MCAP `log_time`'ıdır, yani kitin GNSS'e bağlı sistem saati (yukarıda "Saat"). İşleme hattı bu zamanı LiDAR'daki gibi GPS zamanına çevirir. Konular `lidar/raw/bag*/` altındaki MCAP'te, LiDAR konularının yanındadır; adları `recording.json`'un `robot_topics` alanında.

| Konu | Tür | İçerik |
| --- | --- | --- |
| `/maraba/wheel_state` | `sensor_msgs/msg/JointState` | `name` = `["wheel_left","wheel_right"]`, `velocity` ölçülen rad/sn (hall), `effort` teker başına akım A ya da boş |
| `/cmd_vel` | `geometry_msgs/msg/Twist` | Komut edilen `linear.x` m/sn, `angular.z` rad/sn |
| `/battery_state` | `sensor_msgs/msg/BatteryState` | `voltage` V, `current` A (boşalırken eksi, ROS kuralı) |
| `/imu/data_raw` | `sensor_msgs/msg/Imu` | MPU6050; gövde çerçevesi x ileri, z yukarı |
| `/maraba/events` | `std_msgs/msg/String` | JSON `{"type": "jam"\|"estop"\|"stop"\|"link_lost"\|"link_restored", "state": "start"\|"end"\|null, "reason": ...}` |

- **maraba bu adları yayınlamalıdır.** maraba'da salt dinleyen `orchados_topics` düğümü (`robot_kit`) yayınlar: [yusuftiryaki/maraba#65](https://github.com/yusuftiryaki/maraba/pull/65), ayrıntı maraba `docs/kit-soketi.md` "Robot kaydı". `/maraba/wheel_state` köprünün `/joint_states`'inden (rad/sn, ileri giderken ikisi de artı), `/battery_state` `battery_monitor`'un `/battery`'sinden (INA228 yoksa `current` NaN); `/cmd_vel` ve `/imu/data_raw` robotun kendi konuları. Teker başına akım (`effort`) isteğe bağlıdır (§13, soru 4); maraba boş bırakır, güç yalnız paket düzeyinde ölçülür. Hall hız ölçeği, akımın işareti ve IMU'nun montajı donanımda doğrulanmadı.
- **IMU çerçevesi:** mesaj `imu_link`'tedir; gövde çerçevesi sözleşmesi, maraba URDF'ündeki `imu_joint` dönüşü sıfır olduğu sürece geçerlidir (bugün öyle). Montaj ölçülüp dönüş sıfırdan farklı çıkarsa `/imu/data_raw` çipin ekseninde kalır; o zaman maraba gövde çerçevesinde ayrı bir konu yayınlamalıdır.
- **Olaylar:** her mesaj bir değişimdir. `jam`, `estop` ve `stop` `start` ile `end` çifti taşır (robot o durumda açılırsa ilk mesaj `start`; konu kalıcı değildir, kayıt başlamadan olan bir `start` MCAP'te yoktur ve okuyucu eşsiz `end`'i yok sayar); `link_lost` ve `link_restored` anlıktır, `state` `null`. Ek alanlara izin verilir (maraba `jam`'de `detail` yazar), okuyucu bilmediği alanı `data`'da tutar. maraba'da anlamları: `jam` jam_monitor'un kararı (`reason` `stall` ya da `turn`); `estop` ESP32'nin E-stop mandalı (`esp32_latch`, ~1 sn gecikmeyle); `stop` E-stop'suz güvenlik duruşu, bugün yalnız çarpma vetosu (`bumper`); `link_*` **Pi ile motor kartı (ESP32) arasındaki sürüş bağlantısı** (`esp32_feedback_timeout`, `esp32_watchdog`), senaryolardaki LTE kopması (`link_drops`) değil; robotun orchadOS bağlantısı bu konuda yayınlanmıyor.
- Robot konuları gelmezse kayıt yine LiDAR'la sürer; işleme hattı eksik konuyu eksik veri sayar (`field extract`, `skipped.missing_data`).
- Robotun bilgisayarı ayrı bir makineyse DDS keşfi kitin `LOCALHOST` ayarıyla onu görmez; kurulum `services/kit-recorder/README.md` "Robot kaydı".

**`field_physics.json`** (`orchados.field_physics/1`, `method: field-physics-v1`; `orchados-pipeline field extract`): bir saha koşusunun zemin fiziği. Koşu 10 Hz'e hizalanır, 1 sn'lik kesitlere bölünür; yer hızı kitin PPK yörüngesinden. Alanlar: `session_id`, `robot_model`, `state` (`dry`, `wet`), `origin` (yerel çerçevenin lat, lon, yükseklik; takılma konumları bu çerçevede), `params`, `segments_total`, `segments_used`, `skipped` (neden başına sayı: `missing_data`, `gnss`, `slow`, `turning`, `accelerating`, `outside_zones`), `classes` (zemin sınıfı başına `n`, `slip_p50`, `slip_p90`, `n_rolling`, `rolling_resistance_p50`, `rolling_resistance_iqr`, `n_roughness`, `roughness_rms_m_p50`, `energy_wh_per_m_p50`, `n_high_slip`, `traction_ratio_at_high_slip_p50` (kayma > 0,2), `pitch_bias_deg_p50`; ölçülemeyen değer boş), `jams` (`t_gps_ns`, `x`, `y`, `duration_s`, `source`: `event` ya da `detected`), `warnings`.

**`validation.json`** (`orchados.sim_validation/1`, `orchados-pipeline field validate`): aynı görevin saha koşusu ile sanal koşusu arasındaki fark. Alanlar: `scene_id`, `session_id`, `field_run_id`, `sim_run_id`, `state`, `surface_classes`, `materials_version`, `metrics` (ad başına `field`, `sim`, `abs_diff`, `rel_diff`): `path_rms_m` (sanal izin, 0,1 m'de bir, saha izine RMS uzaklığı; saha değeri 0), `slip_p50`, `energy_wh_per_m` (iki koşuda da güç varsa), `jam_count`, `duration_s`; `notes`. `field validate --scene <sahne>` karneyi sahne klasörüne `validation.json` olarak yazar ve `scene.json`'un `validation` alanını ona çevirir; `scene.json`'un geri kalanı ve `scene_id` değişmez. Başka sahnenin sanal koşusu reddedilir. Önceki, farklı bir karne silinmez, `validation-<hash8>.json` adıyla kalır.

## Medya depolama

Saha fotoğrafları ve işleme hattının ürünleri (panorama, ağaç kesiti vb.) Supabase Storage'daki **özel** `media` alanında tutulur. Ham video ve MCAP gibi büyük ham kayıtlar işleme istasyonunda kalır (`uri` `station://...`).

### Ham kayıtların adresi (`capture.uri`)

Ham kayıtlar (360° video, UBX, `events.csv`, iki `session.json`, baz RINEX) Supabase'e yüklenmez; `orchados-pipeline upload` yalnızca `capture` satırını açar. `uri` dosyanın gerçek yerini gösterir:

| Oturum nereden işlendi | `capture.uri` | Örnek |
| --- | --- | --- |
| Ham veri deposundan (`orchados-ingest pull`) | Depodaki nesnenin adresi: oturum ön eki + oturum klasöründeki göreli yol | `s3://<kova>/[<prefix>/]raw/<org>/<parcel>/<session>/video/VID_0001.mp4` (AWS, R2, GCS, MinIO) · `az://<kapsayıcı>/[<prefix>/]raw/...` (Azure Blob) · `file:///<kök>/raw/...` (yerel arka uç) |
| Yerel bir klasörden | İşleme istasyonundaki mutlak yol | `station://<istasyon>/<mutlak yol>`, ör. `station://ist-01/data/oturumlar/s/video/VID_0001.mp4` |

- **Kaynak:** `pull`, depodaki manifestin bir kopyasını `<oturum>/.orchados/manifest.json`'a yazar; bu kopyada ek olarak `location` alanı vardır: `{"store": "<depo tanımı>", "uri": "<oturum ön ekinin adresi, / ile biter>"}`. Depodaki asıl manifest değişmez (`orchados.raw-manifest/1`).
- **Kural:** Satırın adresi, dosya manifestte **aynı yol ve aynı SHA-256** ile varsa `location.uri + yol`'dur. Manifestte olmayan ya da içeriği farklı bir dosya `station://` olarak yazılır ve yükleme raporunda uyarı verilir. Manifest yoksa (yerel klasör) hepsi `station://`'dur. `location`'ı olmayan manifest (eski `orchados-ingest`) uyarıyla `station://`'a düşer. Başka bir oturumun manifesti hatadır.
- **Kodlama:** Yol, depo anahtarıyla aynıdır; yüzde kodlaması yapılmaz (`file://` için kök `Path.as_uri()` ile yazılır). Adres dosyaya erişim yetkisi vermez; okumak için deponun kimlik bilgileri gerekir (`services/ingest/README.md`).
- **Değişmez:** `capture` satırları ekleme-yalnızdır. Aynı içerik (`content_hash`) için satır zaten varsa yeniden yüklemede adresi değişmez; ilk yazılan adres kalır.
- **Saklama:** Ham veri depoda 30 gün tutulur (`prune`). Süre dolunca adres bir nesne göstermez; satır içeriğin kimliği (`content_hash`) ve kaydı olarak kalır.
- **Web:** `storage://` dışındaki şemalar tarayıcıya sunulmaz (`apps/web/src/lib/media/uri.ts`).

- **Nesne yolu:** `org/<org_id>/parcel/<parcel_id>/<sha256>`. `sha256` dosya içeriğinin küçük harfli onaltılık SHA-256'sıdır ve ilgili `capture.content_hash` ya da `asset.content_hash` ile aynıdır. Uzantı yoktur; tür satırdaki `mime_type`'tan okunur. Örnek: `org/b0000000-0000-4000-8000-000000000001/parcel/c0000000-0000-4000-8000-000000000001/2d71…4881`.
- **Satırdaki adres:** Dosya `media` alanındaysa `capture.uri` / `asset.uri` = `storage://media/` + nesne yolu. **Karar:** Ayrı bir depolama anahtarı sütunu eklenmedi; yol, satırdaki `org_id`, `parcel_id` ve `content_hash`'ten türetilir.
- **Değiştirilemez:** Aynı yola ikinci kez yazılmaz, nesne güncellenmez ya da silinmez (API kullanıcıları için güncelleme/silme kuralı yok). İçerik değişirse hash ve dolayısıyla yol da değişir.
- **Yazma:** Servis rolü (işleme hattı), operasyon ve saha personeli (`field_staff`). Operasyon ve saha personeli yalnızca kendi kurumunun bir parselinin altına, kurala uyan bir adla **ekleyebilir**. Saha uygulaması yakın plan fotoğraflarını kendisi yükler (aşağıda, "Saha uygulaması ve veritabanı"; `20261021230000_field_sync.sql`).
- **Okuma:** Kurum rolleri kurumlarının bütün nesnelerini okur. Sahip ve izleyici, aynı kurum, parsel ve hash'e sahip bir `asset` ya da `capture` satırını görebiliyorlarsa nesneyi de okur; yani yayımlanmamış oturumların dosyaları onlara kapalıdır (veri-modeli.md, "Yayın").

## Asset `pose` alanı

İşleme hattı (`orchados-pipeline upload`) `asset.pose` JSON alanını aşağıdaki gibi doldurur; web uygulaması bu alanları okur. Konum `asset.position` (WGS84 nokta) ve `asset.position_uncertainty_m` sütunlarındadır; `pose` içinde tekrarlanmaz. Bilinmeyen alanlar okurken yok sayılmalıdır.

**`kind = panorama`** (tam panorama ve önizleme ayrı satırlardır):

| Alan | Tür | Anlamı |
| --- | --- | --- |
| `variant` | `full` \| `preview` | 4K tam panorama ya da 2K önizleme. Yoksa `full` kabul edilir |
| `heading_deg` | sayı | Panorama orta sütununun azimutu (kuzeyden saat yönünde, derece) |
| `height_m` | sayı | Kamera yüksekliği, WGS84 elipsoidal (m) |
| `sd_h_m` | sayı | Yatay konum standart sapması (m); `position_uncertainty_m` ile aynı |
| `quality` | `fix` \| `float` \| `dgps` \| `single` | GNSS çözüm kalitesi. RTKLIB'in `sbas` çözümü `dgps`, `ppp` çözümü `single` yazılır |
| `gps_time_ns` | metin | Çekim anı, GPS zamanı ns (bkz. [Zaman](#zaman)). 64 bit tamsayı JavaScript sayısına sığmadığı için metindir |
| `width_px`, `height_px` | tamsayı | Görüntü boyutu (piksel) |

**`kind = tree_crop`** (`asset.tree_id` slot koduyla eşleşen aktif ağaç; konum, kameranın durduğu yer):

| Alan | Tür | Anlamı |
| --- | --- | --- |
| `direction` | `N` \| `E` \| `S` \| `W` | Kameranın ağacın hangi tarafında olduğu (`N` = kuzeyden bakış) |
| `slot_code` | metin | Kesitin yükleme anındaki slot kodu (ör. `S5-12a`) |
| `panorama_asset_id` | uuid \| null | Kesitin alındığı panorama `asset` satırı. Tam panorama yüklenmediyse aynı karenin önizlemesi |
| `distance_m` | sayı | Kameradan ağaca yatay mesafe (m) |
| `azimuth_deg` | sayı | Kameradan ağaca azimut (kuzeyden saat yönünde) |
| `yaw_in_panorama_deg` | sayı | Kesit merkezinin panorama orta sütununa göre açısı (sağa pozitif) |
| `pitch_deg` | sayı | Kesit merkezinin yataya göre açısı (yukarı pozitif) |
| `fov_deg` | sayı | Kesitin yatay görüş açısı |
| `score` | sayı | Kesit seçim skoru (0–1); `quality_score` ile aynı |
| `subject`, `slot_id` | `slot`, uuid | Yalnız **boş yer kesitlerinde**: `asset.tree_id` boştur, kesit aktif ağacı olmayan bir yere bakar (ağaç var/yok kontrolü, yeni dikim önerisi). Ağaç kesitlerinde bu alanlar yoktur |

Ağaca bağlı kesitleri okuyan ekranlar `tree_id` boş satırları atlar (portal ve uzman paneli zaten `tree_id` ile sorgular).

**`kind = world_cloud`** (`orchados-pipeline lidar upload`; konum bulutun orijini, [3D dünya bulutu](#3d-dünya-bulutu)):

| Alan | Tür | Anlamı |
| --- | --- | --- |
| `schema` | metin | Dosyanın şeması (`orchados.world_cloud/1`) |
| `point_count` | tamsayı | Nokta sayısı |
| `crs` | `local_enu` | Konumlar bulutun yerel doğu/kuzey/yukarı düzlemindedir |
| `registration_id` | uuid \| yok | Bulutun kaydı (`public.lidar_registration`). Yoksa (`--allow-unregistered`: demo, sentetik ve eski satırlar) bugünkü görünürlük geçerlidir ([veri-modeli.md](veri-modeli.md#lidar-kaydı-ve-kapısı)) |

Dünya bulutunun `pose`'u zaman taşımaz (H05).

**`kind = point_cloud`** (`orchados-pipeline lidar upload`, kayıt çalıştırmasının `cloud.ply`'si; yalnız personel, H05; konum bulutun orijini, belirsizlik `point_sigma_m`):

| Alan | Tür | Anlamı |
| --- | --- | --- |
| `schema` | metin | `orchados.lidar_cloud/1` |
| `point_count` | tamsayı | Nokta sayısı |
| `crs` | `local_enu` | Noktalar bulutun yerel doğu/kuzey/yukarı düzlemindedir |
| `registration_id` | uuid | Bulutun kaydı (`public.lidar_registration`) |
| `origin` | `{lat, lon, height_m}` | Yerel düzlemin orijini (`cloud.json`) |

Yanındaki `cloud.json` `kind = other`, `mime_type = application/json`, konumsuz bir satırdır; `pose` `{schema: orchados.lidar_cloud/1, registration_id, role: cloud_meta}`.

`trajectory` satırlarında `pose` ve konum boştur.

## Ağaç konumları (veritabanından)

İşleme hattı (`run --trees-from-db`) ağaç konumlarını envanterden, ops kullanıcısının belirteciyle PostgREST üzerinden okur (servis anahtarı yok):

| Okunan | Alanlar | Kural |
| --- | --- | --- |
| `public.session` | `id`, `parcel_id`, `kind` | `session.json`'daki `session_id`; parsel `session.json`'daki `parcel_id` ile aynı olmalı |
| `public.slot` | `id`, `code`, `position`, `position_uncertainty_m`, `local_x_m`, `local_y_m` | Parselin slotları. `position` PostgREST'ten GeoJSON nokta olarak gelir |
| `public.tree` | `id`, `slot_id` | `status = active` |
| `public.boundary` | `version`, `geom` | En yüksek sürümün sınır kutusu: kapsama hücrelerinin başlangıcı (aşağıda) |

- Kesitin `subject.tree_id`'si `tree.id`, `slot_code`'u `slot.code`'dur; yükleme bunu slotun yükleme anındaki aktif ağacıyla yeniden denetler.
- Aktif ağacı olmayan konumlu yerler "boş yer" olarak okunur ve var/yok kontrolü için kesit alır.
- `slot.position` boşsa ağaç kesit almaz (**karar**: yerel koordinattan konum türetilmez). Parselde konumlu aktif ağaç yoksa ya da oturum `kind = inventory` ise hat sadece panorama üretir; bu hata değil, `outputs.json`'da `crops_status` (`no_tree_positions`, `inventory_session`) olarak raporlanır.

## AI ön değerlendirme satırları

AI worker (`services/ai-worker`, `ai-worker run`) işlenmiş bir tarama ziyaretinin her aktif ağacı için bir öneri yazar. Ops kullanıcısının belirteciyle çalışır (servis anahtarı yok); yazma tek bir veritabanı fonksiyonuyla, tek işlemde yapılır: `save_ai_assessment` (`supabase/migrations/20261023150000_ai_preassessment.sql`). Oturum `processed` ya da `in_review` olmalı.

**Okunan:**

| Tablo | Alanlar | Kural |
| --- | --- | --- |
| `public.session` | `status`, `methodology_version`, zaman | Mevsim oturum zamanından çıkar (`started_at`, yoksa `planned_date`, yoksa `created_at`; ay UTC) ve `methodology_version`'dan: v0.2 kış Kasım–Mart, ilkbahar Nisan–Mayıs, yaz Haziran–Ağustos, hasat Eylül–Ekim; eski sürümler Mart ilkbahar, Ağustos hasat, Kasım kış ([metodoloji.md](metodoloji.md) bölüm 2) |
| `public.tree` + `slot.code` | `id`, kod | `status = active` |
| `public.asset` | `kind = tree_crop`, `tree_id`, `uri`, `content_hash`, `pose.direction` | Dosya imzalı adresle indirilir, SHA-256'sı denetlenir. Yön başına en yeni (`produced_at`), sonra en yüksek `quality_score` |
| `public.measurement` | `source = staff`, `value_boolean` | Personelin evet/hayır cevapları; isteğe sadece metrik kodu ve cevap girer |
| `public.metric_definition` | `code`, `value_type`, aralık, kategoriler, `valid_seasons` | Mevsimin ağaç ölçekleri. Ad ve açıklama okunmaz |

- **Görüntüler:** Ziyaretin bütün kesitleri gönderilir. Yakın plan fotoğraflar v0.1'de gönderilmez (kapsam: yakın plan analizi sonraki sürümde).
- **Önceki ziyaret:** Aynı parselin bu ziyaretten önceki en yeni `published` oturumu; o ağacın kesitlerinden ikinci bir mozaik.

**Yazılan** (her ağaç için bir kez):

| Tablo | Alanlar |
| --- | --- |
| `assessment` | `source = ai`, `overall_class` (boş olabilir), `confidence` (sınıf güveni, 0–1), `model_name` (son kararı veren model, ör. `claude-sonnet-5-5`), `model_version` (API'nin bildirdiği model kimliği), `methodology_version`, `notes` (kısa Türkçe gerekçe, sadece uzman için) |
| `measurement` | Değer verilen her ölçek için bir satır: `source = ai`, `method = ai_preassessment`, `method_version` = istem sürümü, `confidence` (0–1), `uncertainty` (sadece 0–3 ölçeklerde: `(1 − güven) × aralık / 2`, ölçek adımı), `params_hash`. Emin olunmayan ölçek yazılmaz |
| `measurement_evidence` | Her AI ölçümü ↔ isteğe giren kesitler (bu ziyaretin) |
| `assessment_measurement` | AI değerlendirmesi ↔ AI ölçümleri |
| `ai_assessment_detail` | Aşağıda |

**`ai_assessment_detail`** (değerlendirme başına bir satır; sadece kurum üyeleri okur, sadece ekleme):

| Alan | Tür | Anlamı |
| --- | --- | --- |
| `assessment_id` | uuid | AI değerlendirmesi |
| `prompt_version` | metin | `ai-<istem sürümü>/<metodoloji sürümü>`, ör. `ai-v0.1/methodology-v0` |
| `config_key` | metin | Model kaskadı, ör. `claude-haiku-5-5>claude-sonnet-5-5` |
| `final_model`, `final_stage` | metin, int | Sonucu veren model ve aşaması (1 = triaj) |
| `models` | metin dizisi | Bu ağaç için cevap veren modeller, sırayla |
| `review_reasons` | metin dizisi | Triaj cevabının neden üst modele gittiği: `no_answer`, `no_class`, `low_confidence`, `class_problem`, `class_dead`, `class_absent`, `flag_<bayrak>`, `tree_visible_no`, `tree_visible_unsure`, `class_inconsistent`, `hard_scale_dead_branch_scale`, `hard_scale_trunk_base_scale` (v0.1: kuru dal ya da gövde 2 ve üstü); üçüncü aşamaya gidenlerde ayrıca `hard_<neden>` |
| `tree_visible` | `yes` \| `no` \| `unsure` | Konumda ağaç görünüyor mu |
| `flags` | metin dizisi | `staff_answer_conflict` (personel cevabıyla çelişki), `large_change_from_previous` (önceki ziyarete göre büyük değişim), `poor_image` (kötü görüntü). Worker ekler (v0.1): `winter_dead_downgraded`, kışın kuru cevabı Sorunlu ve kuru dal 3 yapıldı |
| `input_tokens`, `output_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens` | int | Bu ağacın bütün aşamalarının toplamı |
| `cost_usd` | sayı | Tahmini maliyet, Batch fiyatıyla |
| `batch_ids` | metin dizisi | Message Batches kimlikleri |

- **Tekrar çalıştırma:** (`session_id`, `tree_id`, `prompt_version`, `config_key`) benzersizdir. Aynı istem ve kaskadla ikinci çalıştırma yeni satır açmaz; fonksiyon var olan değerlendirmenin kimliğini döner. İstem ya da kaskad değişirse yeni satırlar eklenir; uzman paneli ziyaretin en yeni AI değerlendirmesini gösterir.
- **Görünürlük:** `source = ai` olan değerlendirme ve ölçümleri sahip ve hissedar hiçbir zaman görmez, yayından sonra da. Uzman kabul ederse ya da toplu onay verilirse sahibe giden ayrı bir `source = expert` satırıdır.
- **Zorunlu inceleme:** Uzman paneli `confidence`, `overall_class` ve `ai_assessment_detail.flags` ile `tree_visible`'ı okuyabilir. "Personel cevabıyla çelişki" kuralı için `flags` içindeki `staff_answer_conflict` kullanılır.

## Doğrulama kalemleri

Envanter doğrulama turu (`docs/MVP.md` Modül 2, adım 9) ofiste oluşturulur; saha uygulaması kalemleri personele görev olarak indirir ve sonuçları yazar. Şema: `docs/veri-modeli.md`, "Doğrulama listesi ve envanter onayı". Saha uygulaması kullanıcının belirteciyle PostgREST üzerinden çalışır (servis anahtarı yok).

**Okunan:**

| Okunan | Alanlar | Kural |
| --- | --- | --- |
| `public.session` | `id`, `parcel_id`, `kind`, `status`, `planned_date`, `notes` | `kind = verification`, `status = planned`; günün görevleri `planned_date` ile |
| `public.verification_item` | `id`, `session_id`, `slot_id`, `tree_id`, `reasons`, `note`, `status`, `tree_present`, `result_note`, `checked_at` | Turun kalemleri; sadece `status = open` olanlar görev |
| `public.slot` | `id`, `code`, `row_no`, `position_no`, `position`, `position_uncertainty_m` | Kalemin yeri; personel kod ve sıra sayımıyla bulur. `position` GeoJSON nokta |
| `public.tree` | `id`, `slot_id`, `status`, `age_class`, `graft` | İsteğe bağlı: yerin şu anki ağacı |

**Yazılan** (yalnızca fonksiyonlarla; tabloya doğrudan yazma izni yok):

| Çağrı | Ne yapar |
| --- | --- |
| `record_verification_result(p_item_id uuid, p_tree_present boolean, p_note text default null, p_closeup_capture_id uuid default null)` | Kalemi `checked` yapar; "ağaç var" boş yere yeni ağaç ekler, "ağaç yok" ağacı `lost` yapar. Kapatılmamış kalemde yeniden çağrılabilir. Saha personeli ve operasyon |
| `close_verification_item(p_item_id uuid, p_note text)` | Açık kalemi bakmadan kapatır; not zorunlu |

- **Yakın plan:** fotoğraf önce `capture` olarak (tür `photo`, aynı parsel, oturum = doğrulama turu) yüklenir, kimliği `p_closeup_capture_id` ile verilir. Dosya yükleme yolu "Medya depolama"daki kuralla aynıdır.
- **Hatalar** mesajda neden olarak gelir: `not_found`, `forbidden`, `item_closed`, `item_not_open`, `invalid_input`.
- **Çevrimdışı:** sonuç kuyrukta bekler; aynı kaleme iki kez gönderilen sonuçta en yenisi geçerlidir. Kapatılmış kaleme gelen sonuç `item_closed` ile reddedilir ve kullanıcıya gösterilir.
- Turun bütün kalemlerine bakılınca oturum veritabanında `captured` olur; uygulama ayrıca durum yazmaz.
- **Saha uygulamasında:** Tur kayıt (kaydedici oturumu, QR) gerektirmez. Telefonda turun kimliğiyle yerel bir oturum satırı açılır (fotoğraflar ona bağlanır) ama bu satır kuyruğa girmez: `public.session`'a uygulama yazmaz. Kalemler sıra ve pozisyona göre sıralanır; yer tarifi parselin konumlu yerlerinden çıkar ("S5 sırasında, güneyden 12. yer": pozisyon 1'in sıranın hangi ucunda olduğu). Kuyrukta önce fotoğraf (`capture`), sonra sonuç (`record_verification_result`) gider. `p_closeup_capture_id` = uuid v5(`<tur>/<sha256>`), yani fotoğrafın `capture.id`'si. Fonksiyonun hata nedeni (`item_closed` vb.) kalıcı hatadır; personele sade bir mesajla gösterilir.

## Saha uygulaması ve veritabanı

Saha uygulaması (`apps/field`) çevrimdışı çalışır: her kaydı önce telefondaki veritabanına ve gönderim kuyruğuna yazar, bağlantı olunca kuyruğu sırayla gönderir (ayrıntı: [apps/field/README.md](../apps/field/README.md), "Senkronizasyon"). Personelin belirteciyle PostgREST ve Storage üzerinden çalışır (servis anahtarı yok).

**Okunan (günün görevleri):**

| Okunan | Alanlar | Kural |
| --- | --- | --- |
| `public.session` | `id`, `org_id`, `parcel_id`, `kind`, `planned_date`, `lead_user_id`, `notes` | `status = planned`, `kind` `inventory`, `periodic_scan` ya da `verification`, `planned_date` ≤ bugün + 7 gün. `lead_user_id` kullanıcı olanlar önce |
| `public.parcel` | `name`, `village`, `estimated_area_m2` | Ziyaretin parseli |
| `public.slot` | `id`, `code`, `row_no`, `position_no`, `position`, `position_uncertainty_m` | Parselin bütün yerleri (harita, kapsama, yer tarifi). `position` GeoJSON nokta |
| `public.boundary` | `geom` | Parselin en yüksek `version`'lı sınırı (haritada çizilir). GeoJSON poligon |
| `public.verification_item` | `id`, `slot_id`, `tree_id`, `reasons`, `note` | Doğrulama turunda `status = open` kalemler (yukarıda, "Doğrulama kalemleri") |
| `public.tree` + `public.slot` | `tree.id`, `slot.code`, `slot.row_no`, `slot.position_no` | Periyodik ziyarette parselin `status = active` ağaçları |
| `public.tree_latest_assessment` | `tree_id`, `overall_class` | Yakın plan listesi: Dikkat, Sorunlu, Kuru olanlar + %10 örneklem (metodoloji bölüm 7) |

- **Karar:** Ziyaret satırında mevsim yok; uygulama mevsimi `planned_date`'in ayından ve ziyaretin `methodology_version`'ından çıkarır; kural uzman paneli ve AI ile aynı ([metodoloji.md](metodoloji.md) bölüm 2, ortak vektörler `test-vectors/season.json`).
- **Karar:** Telefondaki oturumun kimliği planlanmış ziyaretin `session.id`'sidir; kaydediciye (`start_session`) ve kök `session.json`'a da o gider. Saha personeli `inventory` / `periodic_scan` ziyareti ekleyemez (operasyon planlar), yalnızca günceller.

**Yazılan (gönderim kuyruğu):**

| Telefonda | Sunucuda | Nasıl | Tekrar gönderimde |
| --- | --- | --- | --- |
| Oturum | `public.session` (planlanmış ziyaret) | `update`: `started_at`, ön kontrolde girildiyse `scan_platform` ve `camera_height_m`; kayıt durunca `status = captured`, `ended_at`. Yalnızca `status` `planned` ya da `captured` iken | Aynı değerler; ziyaret işlendiyse dokunulmaz |
| Oturum olayı (bütün türler: aşağıda "Saha olayları (session_event)") | `public.session_event` (ayrıntılar `data`'da ya da hukuki saha kayıtlarında `payload`'da) | `insert`, kimlik telefondan | `on conflict (id) do nothing` |
| Sınır işareti fotoğrafı, doğrulama yakın planı, yapılamayan ziyaretin fotoğrafı | Yakın plan fotoğrafıyla aynı yol; `capture` satırında `tree_id` yok. `metadata.local_kind` `boundary_photo` (`corner_event_id`), `verification_photo` (`slot_id`) ya da `blocked_visit_photo` (`event_id`: `visit_blocked` olayı) | Yakın plan fotoğrafıyla aynı | Aynı |
| Grid rotası (parselin yeni rota sürümü) | `save_parcel_route(...)` (aşağıda, "Grid rotası") | Fonksiyon çağrısı; ziyaret satırından sonra, `route` olayından önce | Aynı kimlik aynı sürümü döndürür |
| Doğrulama sonucu | `record_verification_result(...)` | Fonksiyon çağrısı; fotoğraf varsa önce o | Yeniden çağrılabilir; en yenisi geçerli |
| Yakın plan fotoğrafı | `media` alanında `org/<org_id>/parcel/<parcel_id>/<sha256>` + `public.capture` (`kind = photo`, `tree_id`, `uri`, `content_hash`, `started_at` = çekimin GPS zamanından UTC) | Önce dosya, sonra satır. `capture.id` = uuid v5(`<oturum>/<sha256>`). Çekim kodu, yer kodu, `gps_time_ns`, zaman kaynağı ve cihazdaki kalite kontrolü `metadata`'da | Var olan nesne yüklenmiş sayılır; `on conflict (session_id, content_hash) do nothing` |
| Personel cevabı | `public.measurement` (`source = staff`, `method = field_question`, `method_version` = soru seti sürümü) | Evet/hayır → `value_boolean`, kategori (ör. `basal_sprout_level`) → `value_category`; `metric_definition_id` metrik kodundan. "Göremedim" ölçüm yazmaz, `closeup_unseen` olayına girer | `on conflict (id) do nothing` |

- **Zaman:** Sunucudaki zaman damgaları UTC'dir; telefonda tutulan GPS zamanı (`gps_time_ms`) 18 sn düşülerek çevrilir. `session_event.gps_time_ns` GPS zamanıdır (bu belgenin "Zaman" bölümü); `time_source = phone` ise değer telefon saatinden türetilmiştir.
- **Karar (oturum olayları):** Olaylar için ayrı, ekleme-yalnız bir tablo açıldı (`public.session_event`: `id`, `org_id`, `parcel_id`, `session_id`, `event_type`, `payload`, `gps_time_ns`, `time_source`, `phone_time`, `logger_result`, `recorded_by`). Gerekçe: (1) her olayın telefonda üretilmiş kimliği var, ayrı satır tekrar gönderimi `on conflict do nothing` ile güvenli kılar; `session` üzerinde bir JSON dizisini güncellemek sıraya ve eşzamanlı yazmaya bağımlı olurdu ve yayımlanmış ziyarette mümkün değil; (2) `capture.metadata` bir dosyaya bağlı, olayların dosyası yok; (3) kaydedicinin `events.csv`'si SD kartla ofise gelir, bu satırlar ise ağdan önce gelir ve kaydedicinin kaçırdığı olayları da taşır: işleme hattı QR eşlemesini iki kaynakla karşılaştırabilir. Okuma yalnızca kurum rolleri; sahip ve izleyici görmez.
- **Karar (metrikler):** Yakın plan sorularının metrikleri kayıtta yoktu; evet/hayır, ağaç, karnede gizli (`card_visibility = hidden`) olarak eklendi: `dead_branch_present`, `trunk_damage_present`, `root_sucker_present`, `pruned`, `frost_damage_present`, `pest_sign_present`, `fruit_present`, `drought_stress_sign`, `theft_sign_present`. Hasat sorularında kayıtlı `harvest_complete` ve `branch_break` kullanılır. Personel cevabı uzmana kanıttır, karnede gösterilmez.
- **Hatalar:** Ağ hatası, zaman aşımı, 5xx/429 ve süresi geçmiş giriş geçicidir (kayıt kuyrukta kalır, artan beklemeyle yeniden denenir). Yetki (`42501`), doğrulama (`23xxx`, `22P02`), bilinmeyen ya da iptal edilmiş ziyaret (`visit_not_found`, `visit_cancelled`), kayıtta olmayan metrik (`unknown_metric`) kalıcıdır: kayıt telefonda "başarısız" diye sebebiyle işaretlenir, kuyruk durmaz.
- **v0.1 soruları ve olaylar:** Yakın plan protokolü `*-v0.1` (metodoloji bölüm 7; metrikler `20261028120000_closeup_protocol_v01`). Bir ağacın "Göremedim" cevapları tek bir `closeup_unseen` olayında: `payload` yer kodu, `data` = `{version, tree_id, slot_code, method_version, metric_codes[], evidence[]}`. Ön kontroldeki ilaçlama onayı `session_start` olayının `data.precheck.spraying` alanında (`none` ya da `waiting_period_passed`). Tarama yöntemi ve ölçülen kamera yüksekliği aynı yerde: `data.precheck.platform` (`walk`, `atv`, `robot`; eski oturumlarda `motorcycle`) ve `data.precheck.camera_height_m` (metre, iki ondalık); ikisi ziyaret satırına da yazılır. `methodology_version`'ı telefon göndermez, operasyon belirler.
- **v0.2 soruları (methodology-v0.2):** Protokoller `winter-v0.2` (kuru testinde `dead_test_live_bud`) ve `summer-v0.2` (`early_emptied_cluster_present`; metrikler `20261103100800_methodology_v02`). **Parsel soruları** (`fence_breach_present`, evet/hayır; `summer-v0.3` ve `spring-v0.2`'den beri ayrıca `weed_height`, kategori `short`/`medium`/`tall`): yakın plan listesinde ziyarette bir kez sorulur; cevap `tree_id`'siz bir `measurement` satırıdır (konu `parcel`; telefonda `subject_type = parcel`, `subject_id` = parsel kimliği; evet/hayır `value_boolean`, kategori `value_category`). Parsel sorusunun "Göremedim"i ayrı bir `closeup_unseen` olayıdır: `payload` `parcel`, `data` = `{version, parcel_id, method_version, metric_codes[], evidence: []}` (`tree_id` ve `slot_code` yok). Hasat mevsimindeki taramanın ön kontrolünde hasat cevabı `session_start` olayının `data.precheck.harvest` alanında: `gleaning_done`, `gleaning_ongoing` ya da `no_gleaning` (hasat sürüyorsa cevap yoktur, tarama başlamaz). Ziyaretin mevsimini telefon `session.methodology_version` ile ay'dan çıkarır ([metodoloji.md](metodoloji.md) bölüm 2).
- **Fotoğraf dosyası** telefondan ancak yükleme, `capture` satırı ve nesnenin varlık kontrolü başarılı olunca silinir.
- **Açık:** Cevap ile kanıt fotoğrafı arasındaki bağ sunucuda yok (`measurement_evidence` yalnızca `asset`'e bağlanır); ikisi aynı oturum ve ağaçla eşleşir.

### Saha olayları (session_event)

Saha uygulamasının `public.session_event`'e yazdığı **bütün** olay türleri. Tablo ekleme-yalnızdır, `event_type` açık bir kümedir (`^[a-z][a-z0-9_]*$`); okuyan her bileşen tanımadığı türü atlar (işleme hattı türü süzerek okur: `boundary.py`, `EVENT_TYPES`). Ortak sütunlar:

| Sütun | Anlamı |
| --- | --- |
| `id` | Telefonda üretilen uuid v4; tekrar gönderimde aynı kalır (`on conflict (id) do nothing`) |
| `session_id`, `parcel_id`, `org_id` | Planlanmış ziyaret (`public.session.id`), parseli ve kurumu |
| `gps_time_ns` | Olay anının GPS zamanı (ns). `time_source = phone` ise telefon saatinden türetilmiştir |
| `phone_time` | Telefon saati (UTC) |
| `logger_result` | Kaydediciye komut gittiyse cevabı (`ok`, `timeout`, `not_recording`, …); komut gitmediyse `none` (telefondaki sütun boş olamaz; sunucuda da `none` yazılır, `null` değil) |
| `payload` | Metin (aşağıda türe göre) |
| `data` | JSON nesnesi ya da `null` (aşağıda türe göre) |
| `recorded_by` | Yazan kullanıcı (sunucu doldurur) |

**Kaydediciyle ilgili ve ölçüm olayları** (ayrıntı `data`'da):

| Tür | Ne zaman | `payload` | `data` | Kaydediciye komut |
| --- | --- | --- | --- | --- |
| `session_start` | Kayıt başlarken | `parcel_id=<uuid>` | `{version: 1, precheck: {spraying, platform, camera_height_m, notice?}}` (bu bölümün "v0.1 soruları ve olaylar" maddesi); `notice`, aşağıdaki `field_notice_sign` ile aynı nesnedir (`{sign, badge, reason?}`; uygulama başlangıçla levha kaydı arasında kapanırsa cevap kaybolmasın diye); ön kontrol yoksa `null` | `start_session` |
| `qr_sync` | QR ekranda ilk göründüğünde (başlangıç ve bitiş) | QR metni (`OQ1:<gps_ms>:<etiket>`) | `null` | `mark_event(qr_sync)` |
| `corner` | Her "Köşe" basışı | Köşe numarası | Aşağıda "Sınır köşeleri ve kapsama" | `mark_event(corner)` |
| `boundary_corners` | Köşe listesi her düzenlendiğinde | Listedeki köşe sayısı | Aynı yerde; `corners[].note` **kişisel veri olabilir** | yok |
| `route` | Rota kullanılmaya başlanınca | Rota sürümü | Aşağıda "Grid rotası" | yok |
| `route_progress` | Kayıt dururken | `<biten>/<toplam>` | Aynı yerde | yok |
| `coverage` | Kayıt dururken (konum geldiyse) | `<kapsanan>/<toplam>` | Aşağıda "Sınır köşeleri ve kapsama" | yok |
| `closeup_unseen` | Bir ağaçta "Göremedim" cevabı varsa | Yer kodu | `{version, tree_id, slot_code, method_version, metric_codes[], evidence[]}` | yok |
| `visit_log` | Ziyaret kaydı (özet ekranı) her kaydedildiğinde; en yenisi geçerli | boş | `{weather: {sky, temp_c, wind}, equipment: {logger_name, logger_firmware, camera_serial}, issues?}`; `issues` serbest metin, **kişisel veri olabilir** | yok |
| `session_stop` | Kayıt dururken | `command` | `null` | `stop_session` |

**Hukuki saha kayıtları** (H01, H07, H15, H32; takip işleri T07, T16; `apps/field/lib/features/notice/`). Kaydediciye hiç gitmez (`logger_result = none`). Ayrıntı **`payload`'da tek satırlık JSON nesnesi** olarak durur (`payload::jsonb` ile okunur), `data` her zaman `null`'dır. Anahtarlar aşağıdakilerdir; isteğe bağlı anahtar boşsa hiç yazılmaz. Konum yoktur (H05: yeni konum toplanmaz); telefon numarası hiçbir alanda yazılmaz: uygulama, tarih (`28.10.2026`, `28/10/26`, `2026-10-28`) ve saat (`09:30`, `08.30-10.15`) çıkarıldıktan sonra yalnızca boşluk ya da noktalamayla (`. , / _ - ( ) + :`) ayrılmış **en az 10 rakamlık** bir dizi içeren metni telefon numarası sayar ve kaydetmez (`0532 123 45 67`, `0532/123/45/67`, `+90 532 123 4567`). Bu bir sezgisel denetimdir; 7 haneli alan kodsuz numaraları yakalamaz. Denetim bu bölümdeki bütün serbest metin alanlarına uygulanır: aşağıdaki `reason`/`note`/`name` alanları, `boundary_corners` `data.corners[].note` ve `visit_log` `data.issues`. Aynı türden birden çok kayıt olabilir; "en yenisi geçerli" denen türlerde sıra `gps_time_ns`, eşitse `phone_time`'dır.

| Tür | Ne zaman | `payload` JSON şeması | Kişisel veri |
| --- | --- | --- | --- |
| `field_notice_sign` | Kayıt başlarken, `session_start`'tan hemen sonra (ön kontrolde iki soru cevaplanmadan tarama başlamaz). Ziyarette bir kez. Cevaplar `session_start` `data.precheck.notice`'ta da durur; iki olay ayrı yazıldığından uygulama arada kapanırsa yalnızca o vardır. Okuyan `field_notice_sign` yoksa `precheck.notice`'u kullanır; ikisi de yoksa ön kontrol bu sürümden eskidir | `{"sign": bool, "badge": bool, "reason"?: string (1–200)}`. `sign`: QR'lı bilgilendirme levhası bahçe girişine kondu; `badge`: tanıtım kartı görünür. `reason` yalnızca ikisinden biri `false` iken vardır ve o zaman zorunludur | `reason` (serbest metin) |
| `field_notice_verbal` | Ziyaret özetinde, "Ziyareti bitir"den önce zorunlu; değiştirilebilir, en yenisi geçerli | `{"answer": "given" \| "nobody" \| "not_given", "note"?: string (1–500)}`. `given`: rastlanan kişilere sözlü bilgi verildi; `nobody`: bahçede kimse yoktu; `not_given`: verilemedi, `note` zorunlu | `note` |
| `field_notice_objection` | Taramada ya da kayıt durduktan sonra "Bir kişi itiraz etti"; her itiraz ayrı kayıt | `{"note": string (1–500)}`: nerede, ne oldu. O bölüm daha sonra taranır (H01 saha talimatı) | `note` |
| `visit_blocked` | Görev listesinde "Ziyaret yapılamadı" (yalnızca `inventory` / `periodic_scan` planlanmış ziyaret); her kayıt ayrı | `{"reason": "customer" \| "company" \| "weather" \| "force_majeure", "detail": string, "note"?: string (1–500), "photo_count": int}` | `note` |
| `boundary_pointer` | Envanterde sınır ekranında ya da ziyaret özetinde, sınırı gösteren kişi kaydedilince; en yenisi geçerli. Envanter bu kayıt olmadan bitirilemez ("Ziyareti bitir" kapalı); bu uygulama sürümünden önce kaydedilmiş envanterlerde olmayabilir | `{"name": string (1–120), "role": "owner" \| "owner_relative" \| "worker" \| "neighbor" \| "other"}` (sahip, sahibin yakını, işçi/bekçi, komşu, diğer). **Telefon yok** | `name` (üçüncü kişinin adı) |

`visit_blocked.detail` ve `reason` eşlemesi (8A/2: yol, sel ve resmi yasak sahipten kaynaklı sayılmaz):

| `detail` | Personele | `reason` |
| --- | --- | --- |
| `gate_closed`, `no_key`, `no_guard`, `no_boundary_pointer` | Kapı kapalı, anahtar yok, bekçi yok, sınırı gösterecek kişi yok | `customer` |
| `rain`, `dust_wind`, `weather_other` | Yağmur, yoğun toz ya da rüzgâr, başka bir hava koşulu | `weather` |
| `flood` | Sel ("yol, sel ya da resmi yasak" grubunda) | `weather` |
| `road_closed`, `official_ban` | Yol kapandı, resmi yasak (aynı grupta) | `force_majeure` |
| `equipment`, `staff` | Ekipman arızası, personel gelemedi | `company` |
| `force_majeure_other` | Başka bir mücbir sebep | `force_majeure` |

- **Kanıt (H15, 8A/3):** `reason = customer` iken en az bir fotoğraf ve not zorunludur; `weather_other` ve `force_majeure_other` not ister. Fotoğraflar zaman damgalıdır: `capture` satırı (`kind = photo`, `tree_id` yok, `started_at` çekimin GPS zamanından), `metadata.local_kind = blocked_visit_photo`, `metadata.event_id` = olayın `id`'si; telefonda önce fotoğraflar, sonra olay kuyruğa girer. `photo_count` bu fotoğrafların sayısıdır.
- **Ziyaretin durumu değişmez:** `visit_blocked` yalnızca olay ve fotoğraf yazar; `public.session` güncellenmez (planlanmış kalır), uygun bir durum geçişi yok. Telefonda ziyaretin yerel satırı `blocked` durumunda tutulur ve gönderilmez; engel kalkarsa aynı ziyaret aynı gün taranabilir, o zaman satır normal kayda döner. Bir ziyarette `visit_blocked`'tan sonra `session_start` da olabilir. Sahibe aynı gün bildirim ve kaçırılan ziyaret kaydı bu olaylardan ilerideki veritabanı işinde üretilir.
- **Okuma kuralı (`visit_blocked`):** Sunucu bu olayı denetlemez: `session_event` ekleme politikası yalnızca kurumu (`org_id`) denetler, ziyaretin durumuna bakmaz; telefon da yalnızca kendi kaydettiği ziyarette düğmeyi gizler (başka telefonun taraması ya da eski görev listesi bilinmez). Bu yüzden okuyan (dalga 3: kaçırılan ziyaret, iade kararı) bir `visit_blocked` olayını **yok sayar**: (a) ziyaretin `public.session` satırı bir kayıt gösteriyorsa (`status` `planned` değilse) ya da aynı ziyarette herhangi bir zamanda bir `session_start` olayı varsa (ziyaret yapılmıştır; kayıt, `visit_blocked`'a göre önceliklidir), (b) `recorded_by` ziyaretin kurumunda `field_staff` ya da `ops` rolü taşımıyorsa. Yalnızca bu ikisinden geçen olay "ziyaret yapılamadı" sayılır; `reason = customer` ise 8A/3 sonucu (ziyaret yapılmış sayılır, iade edilmez) ancak o zaman uygulanır. Sunucu tarafında denetim (doğrudan ekleme yerine RPC ya da tetikleyici) dalga 3 veritabanı işinin takibidir.
- **Kişisel veri (kabul edilen sapma):** `boundary_pointer.name` üçüncü bir kişinin adıdır; bütün `reason`/`note` alanları, `boundary_corners` `data.corners[].note` ve `visit_log` `data.issues` serbest metindir ve kişi adı içerebilir. Repodaki kural kişisel verinin `private` şemasında durmasıdır; burada mevcut, ekleme-yalnız taşıma tablosu `public.session_event` kullanılır. Bugün tabloyu yalnızca kurum üyeleri (`membership`: saha personeli, uzman, operasyon) okur; sahip ve izleyici (`parcel_access`) okuyamaz. Dalga 2 tabloyu personele daraltır ve ad ile rolü `private` şemasındaki bir tabloya kopyalar; KVKK betikleri (`scripts/kvkk`) istek üzerine bu alanları takma adla değiştirir. Uygulama bu alanların hepsinin (köşe notu ve ziyaret kaydındaki sorunlar dahil) altında telefon numarası ve başka kişilerin adının yazılmamasını hatırlatır ve yukarıdaki kurala göre telefon numarasına benzeyen metni kaydetmez. Kural sezgiseldir; bu sürümden önce kaydedilmiş köşe notlarında ve `issues` alanında denetim yoktu, KVKK betikleri bu alanları da tarar. H25: sınırı gösteren kişinin telefonu bu olaylarda hiç yoktur; ad ve rol raporla birlikte saklanır.

## Sınır köşeleri ve kapsama

Saha uygulaması envanterde sınır yürüyüşünü ve taramanın kapsamasını oturum olayı olarak yazar (`public.session_event`, ayrıntılar `data` sütununda, JSON nesnesi; `20261022120000_session_event_data.sql`). Tablo ekleme-yalnızdır: bir düzeltme yeni bir olaydır.

**Karar (köşeler olay olarak):** Köşeler `boundary` taslağı ya da yeni bir tablo yerine olay olarak saklanır. Gerekçe: (1) telefondaki konum PPK öncesidir; asıl konum ham GNSS kaydının PPK ile düzeltilmiş yörüngesinden, köşenin GPS zamanıyla bulunur. Telefonun bilmediği bir konumla `boundary` sürümü açmak sahibin onayına yanlış bir poligon sunar. (2) Kaydedicinin `events.csv`'sindeki `corner` satırlarıyla aynı anı işaretler; iki kaynak karşılaştırılabilir. (3) Sıra düzeltme ve silme, ekleme-yalnız tabloda "en yeni liste geçerli" kuralıyla güvenle ifade edilir. **Sınır sürümünü (`public.boundary`, kaynak `field_survey`) ofis ya da işleme hattı oluşturur;** saha uygulaması `boundary`'ye yazmaz.

**İşleme hattında** (`orchados-pipeline boundary <oturum>` ya da `run --boundary`; ayrıntı [services/pipeline/README.md → Sınır köşelerinden sınır sürümü](../services/pipeline/README.md#sınır-köşelerinden-sınır-sürümü)): köşe listesi aşağıdaki okuma kuralıyla bulunur; her köşe GPS zamanıyla PPK'lı yörüngeden (`fix` iken) konumlanır, belirsizliği yörüngeninkidir. Yörünge PPK değilse ya da o anda `fix` değilse önce olaydaki `position`, o da yoksa kaydedicinin `gnss.ubx`'teki NAV-PVT çözümü (eşleşen `events.csv` `corner` satırının zamanında) kullanılır; belirsizlik en az 5 m yazılır ve raporda işaretlenir. 3'ten az köşe ya da kendini kesen poligon hatadır. Sürüm `add_field_survey_boundary(p_session_id, p_ring, p_vertex_uncertainty_m, p_surveyed_at)` ile yazılır (yalnızca ops; `session_id`, `vertex_uncertainty_m` = köşelerin en büyüğü, `surveyed_at` = son köşenin zamanı). Aynı oturumun en yeni sürümü aynı köşeleri aynı sırayla ve aynı belirsizlikle taşıyorsa yeni sürüm açılmaz. Sahip `approve_boundary` ile onaylar.

**`corner`** (her "Köşe" basışı): `payload` kaydediciye giden köşe numarası (`mark_event(corner, "<n>")`), `gps_time_ns` basış anının GPS zamanı (zaman kaynağı `time_source`'ta).

| `data` alanı | Tür | Anlamı |
| --- | --- | --- |
| `corner_no` | int | Köşe numarası (`payload` ile aynı). Oturumda tekildir; silinen numara yeniden kullanılmaz. Listedeki sıra değildir |
| `position` | nesne \| null | Kaydedicinin basıştan önceki son durum mesajındaki konum (yukarıda "BLE protokolü", konum bloğu). Mesaj yoksa, konum taşımıyorsa ya da 5 sn'den eskiyse `null` |
| `position.lat`, `position.lon` | sayı | WGS84 derece |
| `position.height_m` | sayı | Elipsoit üstü yükseklik (m) |
| `position.h_acc_m` | sayı | Alıcının yatay doğruluk tahmini (m) |
| `position.fix_type`, `position.num_sv` | int | NAV-PVT `fixType`, uydu sayısı |
| `position.carr_soln` | `none` \| `float` \| `fixed` | RTK durumu |
| `position.status_gps_time_ns` | metin | Konumun geldiği durum mesajının GPS zamanı (ns, 64 bit olduğu için metin) |
| `position.age_ms` | int | Durum mesajının basış anındaki yaşı (telefon saatiyle) |

**`boundary_corners`** (köşe listesi her düzenlendiğinde: sıra değişti, son köşe silindi, not, işaret ya da fotoğraf eklendi): `payload` listedeki köşe sayısı, `logger_result = none` (kaydediciye komut gitmez).

| `data` alanı | Tür | Anlamı |
| --- | --- | --- |
| `version` | int | 1 |
| `corners` | dizi | Yürüme sırasıyla köşeler |
| `corners[].event_id` | uuid | Köşenin `corner` olayı |
| `corners[].corner_no` | int | Aynı olaydaki numara |
| `corners[].note` | metin \| null | Personelin notu |
| `corners[].markers` | metin dizisi | Sınırı belirleyen: `stone` (sınır taşı), `fence` (çit), `wall` (duvar), `road` (yol), `neighbor` (komşu bahçe), `other` |
| `corners[].photos` | dizi | `{sha256, capture_id}`: köşede çekilen fotoğraflar (`capture`, `metadata.local_kind = boundary_photo`, `metadata.corner_event_id`) |

Okuma kuralı: oturumun **en yeni** `boundary_corners` olayı (sıra: `gps_time_ns`, eşitse `phone_time`) köşe listesidir. Listede olmayan ve o olaydan önce işaretlenmiş köşe silinmiştir; ondan sonra işaretlenen köşeler listenin sonuna eklenir. Hiç `boundary_corners` yoksa liste, `corner` olaylarının sırasıdır. Silinen köşenin `corner` olayı ve kaydedicideki satırı kalır.

Uygulamada gösterilen alan, listedeki konumlu köşelerden (en az 3) yerel düzlemde hesaplanır (m² ve dönüm = m² / 1000). Kesin alan PPK'dan sonra `boundary.area_m2`'dir.

**`coverage`** (kayıt durdurulurken, kaydediciden en az bir konum geldiyse; `session_stop`'tan hemen önce): taramada telefonun gördüğü kapsama. İz, kaydedicinin durum mesajlarındaki konumlardır (yaklaşık 1 Hz, PPK öncesi); telefonda kalır, sunucuya gönderilmez (ham GNSS SD kartla gelir). Kural basittir: izin bir yerin `radius_m` yakınından geçtiyse yer kapsanmıştır. İzin her parçası sıra doğrultusuna göre sınıflanır (±30° içinde "sıra boyunca", dikmeye ±30° içinde "dik"): bir sıranın yerlerinin en az `threshold` kadarı sıra boyunca geçişle kapsandıysa sıra, bir pozisyon numarasının yerleri dik geçişle kapsandıysa dik koridor bitmiştir. 10 sn'den uzun konum boşluğu ya da 30 m'den büyük sıçrama birleştirilmez. `payload` `<kapsanan>/<toplam>`.

| `data` alanı | Tür | Anlamı |
| --- | --- | --- |
| `version` | int | 1 |
| `radius_m`, `threshold` | sayı | Kural parametreleri (4 m, 0,95) |
| `max_gap_s`, `max_jump_m`, `direction_tolerance_deg` | sayı | İz birleştirme ve yön sınıflama parametreleri |
| `slots_total`, `slots_covered`, `ratio` | sayı | Konumlu yerler, kapsananlar, oran |
| `rows_done`, `rows_total` | int dizisi, int | Sıra boyunca bitmiş sıra numaraları |
| `cross_done`, `cross_total` | int dizisi, int | Dik geçişle bitmiş pozisyon numaraları |
| `uncovered_slot_codes` | metin dizisi | Yakınından geçilmeyen yerler, yürüme sırasıyla |
| `track_points`, `track_length_m` | sayı | İzdeki nokta sayısı ve uzunluk (m) |

Bu, sahadaki anlık göstergedir; işleme hattının panorama kalitesine dayalı kapsama haritasının (`docs/MVP.md` Modül 3, kalite kapısı) yerini tutmaz.

## Grid rotası

Saha uygulaması taramada parselin sabit grid rotasını üretir ve personeli yönlendirir (`docs/MVP.md` Modül 3: önce sıra boyunca bütün koridorlar, sonra dik koridorlar, en son kenarlar). Karşılaştırılabilirlik için bir parselde **ilk kullanılan rota bir sürüm olarak saklanır** ve sonraki ziyaretler, hangi telefondan olursa olsun, aynı rotayı kullanır. Üretim kuralları: [apps/field/README.md](../apps/field/README.md), "Rota".

**Karar (yeni tablo):** Rota `public.parcel_route`'ta, parsele bağlı ve sürümlü, ekleme-yalnız satırlar olarak tutulur (`20261023160000_parcel_route.sql`). Gerekçe: (1) `parcel` satırını yalnızca operasyon güncelleyebilir; rotayı ise saha personeli ilk taramada oluşturur. (2) Rota sürümlüdür ve eski sürüm, onu kullanan ziyaretler için değişmeden kalmalı (ölçümler sürümlüdür kuralı); `parcel` üzerinde bir JSON alanı üzerine yazılırdı. (3) `boundary` gibi sürüm numaralı, ayrı tablo deseni zaten var. Rota 1 MB'tan küçük bir JSON'dur; koridorlar ayrı satırlara bölünmez (hep birlikte okunur, sıra önemli).

| Sütun | Tür | Anlamı |
| --- | --- | --- |
| `id` | uuid | Telefonda: uuid v5(`7c1e9a42-5b3d-4e8f-a6c0-2d9b4f1e8a37`, `<parcel_id>/<content_hash>`). Aynı parselin aynı rotası her telefonda aynı kimliği alır |
| `org_id`, `parcel_id` | uuid | Parsel |
| `version` | int | Parselde 1'den artan; `unique (parcel_id, version)`. **En yüksek sürüm, sonraki ziyaretin rotasıdır** |
| `route` | jsonb | Rota (aşağıda) |
| `content_hash` | metin | Rotanın telefondaki kanonik JSON'unun SHA-256'sı (hex); `unique (parcel_id, content_hash)` |
| `generator` | metin | Üretici sürümü (`grid-route-v1`); kural değişince artar, eski rotalar yeniden üretilmez |
| `basis` | `inventory` \| `boundary` | Sıraların arasından (envanter sonrası) ya da sınırdan (envanter öncesi) |
| `session_id` | uuid \| null | Rotayı ilk kullanan ziyaret |
| `created_by`, `created_at` | | Yazan kullanıcı, sunucu zamanı |

- **Okuma:** kurum rolleri (sahip ve izleyici görmez). Saha uygulaması günün görevleriyle parselin en yüksek sürümlü rotasını indirir (`id`, `version`, `route`) ve çevrimdışı önbellekte tutar.
- **Yazma:** yalnızca `save_parcel_route(p_id uuid, p_parcel_id uuid, p_session_id uuid, p_route jsonb, p_content_hash text) → {id, version, created}` (saha personeli ve operasyon; tabloya doğrudan yazma izni yok). Bilinen `id` ya da aynı `content_hash` var olan sürümü döndürür (`created = false`); yeni rota parselin sıradaki sürümünü alır. İki telefon çevrimdışıyken farklı rota ürettiyse ikisi de saklanır (sonra gelen bir üst sürüm olur); veri kaybolmaz. Hatalar mesajda: `not_found`, `forbidden`, `session_invalid` (başka parselin ya da iptal edilmiş ziyaret), `invalid_input`.
- **Yeni sürüm ne zaman:** parselin rotası yoksa; ya da son sürüm `basis = boundary` iken parselde artık konumlu yerler (aynı sırada en az iki) varsa. Bunun dışında son sürüm aynen kullanılır; envanter değişse de rota kendiliğinden değişmez.

**`route` biçimi** (`format = 1`):

| Alan | Tür | Anlamı |
| --- | --- | --- |
| `format` | int | 1 |
| `generator` | metin | `grid-route-v1` |
| `basis` | metin | `inventory` \| `boundary` |
| `azimuth_deg` | sayı | Sıra yönü, kuzeyden saat yönünde, 0–180'e katlanmış |
| `azimuth_source` | metin | `slots` (yer konumlarına oturtuldu), `parcel` (`parcel.row_azimuth_deg`), `crew` (personel haritada iki dokunuşla belirledi), `boundary` (sınırın en uzun kenarı; personel onayladı) |
| `row_spacing_m`, `tree_spacing_m` | sayı | Sıra ve ağaç aralığı (envanter öncesi: `sqrt(alan / tahmini ağaç sayısı)`, 4–12 m; bilinmiyorsa 8 m) |
| `start_corner` | `sw` \| `se` \| `nw` \| `ne` | Başlangıç köşesi (`parcel.numbering_origin_corner`; yoksa `sw`) |
| `corridors` | dizi | Yürüme sırasıyla koridorlar |
| `corridors[].no` | int | 1'den sıra numarası |
| `corridors[].kind` | `along` \| `cross` \| `edge` | Sıra boyunca, dik, kenar |
| `corridors[].label` | metin | Personele: "S3 ile S4 arası", "5. ile 6. yer arası", "Kenar 2", "Sıra boyunca 4" |
| `corridors[].points` | `[[lon, lat], …]` | Çizgi (sıra boyu ve dik: 2 nokta; kenar: çoklu çizgi), yürüme yönünde; 1e-7° yuvarlanmış |
| `corridors[].length_m` | sayı | Uzunluk (m, 0,1) |

**Oturum olayları** (`public.session_event`, `logger_result = none`):

- **`route`** (rota kullanılmaya başlanınca; ziyarette bir kez): `payload` rota sürümü. `data`: `version` (1), `route_id`, `route_version` (telefonun bildiği sürüm; yeni rotada tahmin, kesin sürüm `parcel_route`'ta `route_id` ile), `new_version` (bu ziyarette mi oluşturuldu), `content_hash`, `generator`, `basis`, `azimuth_deg`, `azimuth_source`, `corridors_total`. **Ziyarette hangi rotanın kullanıldığı buradan okunur.**
- **`route_progress`** (kayıt durdurulurken, `coverage`'dan önce): `payload` `<biten>/<toplam>`. `data`: `version` (1), `corridors_total`, `done`, `skipped`, `pending` (koridor numaraları), `skipped_labels`, `current` (durduğunda sıradaki koridor; bittiyse `null`). Telefondaki yaklaşık takiptir (PPK öncesi konum, koridora 4 m kuralı); kapsamanın yerini tutmaz.

## Yakın plan listesi ve uzman istekleri

Periyodik ziyaretin yakın plan listesi sunucuda üretilir (`docs/metodoloji.md` bölüm 7; `supabase/migrations/20261024120200_followup_requests.sql`). Aynı ziyareti indiren her telefon ve ofis aynı listeyi görür.

**Okunan:** `closeup_list(p_session_id uuid)` (PostgREST: `rpc/closeup_list`), kullanıcının belirteciyle. Kurum rolleri okur; sahip ve izleyici `forbidden` alır, görmediği ziyarette `not_found`.

| Sütun | Tür | Anlamı |
| --- | --- | --- |
| `tree_id`, `slot_id` | uuid | Aktif ağaç ve yeri |
| `slot_code`, `row_no`, `position_no` | metin, int, int | Yer kodu ve sırası; liste bu sırayla gelir |
| `reasons` | metin dizisi | Bir ya da birkaç neden (aşağıda), alfabetik |

| Neden | Kural |
| --- | --- |
| `previous_class` | Bu ziyaretten önceki en yeni yayımlanmış periyodik tarama ya da doğrulama ziyaretinde uzman sınıfı dikkat, sorunlu ya da kuru |
| `sample` | Tabakalı rastgele örneklem: aktif ağaçların %10'u (yukarı yuvarlanır), 10×10 m hücrelerden dengeli |
| `staff_problem` | Bu ziyarette personelin "Sorun gördüm" cevabı (`problem_seen` metriği, `source = staff`, en yeni cevap evet) |
| `expert_request` | Uzmanın açık yakın plan isteği (`followup_request`, `kind = closeup`) |

- **Hücreler:** parselin en yüksek sürümlü sınırının (yoksa yerlerinin) sınır kutusunun güneybatı köşesinden doğu/kuzey metre: `x = Δboylam · π/180 · R · cos(güney enlemi)`, `y = Δenlem · π/180 · R`, `R = 6 371 008,8 m`; hücre `(⌊x/10⌋, ⌊y/10⌋)`. Konumsuz ağaçlar tek hücredir. Portalın hücre ısı haritası (`apps/web/src/lib/portal/cells.ts`) aynı kuralı kullanır.
- **Örneklem:** hücre içinde ağaçlar `md5('<ziyaret>:<ağaç>')` ile sıralanır; her hücrenin 1. ağacı, sonra 2. ağacı… alınır, hücreler `md5('<ziyaret>:<cx>,<cy>')` sırasıyla. Aynı ziyaret hep aynı örneklemi verir.
- **"Sorun gördüm" sonradan gelir:** personel taramada işaretledikçe (gönderildikçe) liste büyür. Telefon listeyi tarama bitince yeniden okuyabilir; çevrimdışıyken kendi işaretlediklerini listeye ekler.
- **Saha uygulaması** listeyi bu fonksiyondan indirir ve "Sorun gördüm" işaretlerini çevrimdışıyken listeye kendisi ekler (`apps/field/README.md`).

**Uzman istekleri** (`public.followup_request`; okuma kurum rolleri, yazma sadece fonksiyonlarla):

| Çağrı | Kim | Ne yapar |
| --- | --- | --- |
| `request_followup(p_session_id, p_kind, p_tree_id, p_note)` | uzman, operasyon | `closeup` (ağaç; sonraki ziyaretin yakın plan listesi), `verification` (ağaç; doğrulama turu), `extra_visit` (parsel; not zorunlu). Aynı ağaç ve tür için açık istek varsa onu döndürür, notu ekler |
| `cancel_followup(p_request_id)` | uzman, operasyon | Açık ya da planlanmış isteği geri alır |
| `ops_plan_followups(p_request_ids, p_session_id)` | operasyon | `verification` ve `extra_visit` isteklerini bir ziyarete bağlar (`planned`). Doğrulama isteği doğrulama ziyareti ister; ağaç turun kalemi olur (`reasons = {other}`, not isteğin notu) |

- **Durum:** `open` → `planned` → `done`, ya da `cancelled`. Yakın plan isteği, ağacın sonraki bir ziyaretten yakın plan fotoğrafı (`capture`, `kind = photo`, `tree_id`) gelince `done` olur. Planlanmış istek, ziyareti `captured` (ve sonrası) olunca `done`; ziyaret iptal edilirse yeniden `open`.
- İstekler sonuç değildir: sahip ve izleyici görmez, yayından sonra da yapılabilir.
- **Kaynak (`origin`):** `expert` (uzman panelinden, `request_followup`) ya da `pipeline` (işleme hattının kapsama raporu; aşağıda). Hattın isteği her zaman `extra_visit`'tir, `coverage_report_id` raporu gösterir; operasyon onu diğer isteklerle aynı şekilde planlar.
- **Hatalar:** `not_found`, `forbidden`, `invalid_input` (ayrıntıda neden).

## Kapsama raporu ve ağaç var/yok

İşleme hattının kalite kontrolleri (`services/pipeline/README.md` → "Kapsama raporu", "Ağaç var/yok kontrolü"). Hat ops kullanıcısıyla yazar; uzman paneli ve envanter onayı okur.

**`record_coverage_report(p_session_id, p_report)`** (yalnız operasyon) → `{report_id, created, passed, rescan_needed}`. `p_report`:

| Alan | Tür | Anlamı |
| --- | --- | --- |
| `pipeline`, `pipeline_version`, `params_hash` | metin | Raporu üreten hat |
| `active_trees`, `covered_trees` | int | Konumlu aktif ağaç ve kapsanan ağaç sayısı (`active_trees > 0`) |
| `threshold` | sayı | Parsel eşiği (0–1] |
| `blind_spots` | int | Kör nokta hücre sayısı |
| `missing_slot_codes` | metin dizisi | Kapsanmayan ağaçların yer kodları |
| `blind_spot_cells` | dizi | `{cell: [cx, cy], trees, uncovered, slot_codes, south, west, north, east}` |
| `rule` | nesne | Hattın kapsama parametreleri |

- Sonuç (`ratio`, `passed`, `missing_trees`, `rescan_needed`) veritabanında sayılardan hesaplanır. Ziyaretin en yeni raporu geçerlidir; aynı hat sürümü, parametreler ve sayılarla gelen rapor yeni satır açmaz.
- `rescan_needed` ise veritabanı ziyaret başına bir kez `followup_request` (`extra_visit`, `origin = pipeline`) açar; notunda oran, eksik ağaçlar ve kör nokta hücreleri yazar. `pipeline_rescan_request(p_session_id)` bu isteği (`{id, status, coverage_report_id}`) döndürür. Daha yeni rapor eşiği geçerse hâlâ açık istek `cancelled` olur.
- **Hücre kuralı** yakın plan listesiyle aynıdır (yukarıda).
- **Envanter onayı:** `approve_inventory` envanter oturumunun en yeni raporu eşiğin altındaysa ve kabul edilmemişse `inventory_incomplete` verir; ayrıntıda `coverage_below_threshold: <oran>/<eşik>` (dört ondalık, `;` ile diğer eksiklerle). `waive_coverage(p_session_id, p_note)` (uzman) en yeni raporu gerekçeyle kabul eder (`waived_by`, `waived_at`, `waiver_note`).

**`record_tree_presence(p_session_id, p_payload)`** (yalnız operasyon) → `{created, existing}`. `p_payload`: `{method, method_version, params_hash, measured_at, items: [{tree_id | slot_id, value: yes|no|unsure, confidence?, evidence_asset_ids: [...]}]}`.

- Her kalem bir `tree_visible` ölçümüdür (`source = algorithm`, kategori `yes`/`no`/`unsure`, belirsizlik yok); kanıtlar ziyaretin `tree_crop` asset'leri. Ağaç parselin aktif ağacı, yer aktif ağacı olmayan bir yer olmalı. Aynı ziyaret, konu, yöntem, sürüm ve parametre hash'iyle ölçüm varsa kalem atlanır.
- **Anlamı:** ağaçta `no` → uzman panelinde zorunlu inceleme (`not_visible`); "Yok" sınıfını yalnız uzman verir. Yerde `yes` → "yeni dikim olabilir" önerisi. Hat boş yerlere yalnız `yes` yazar.
- AI ön değerlendirmesinin `ai_assessment_detail.tree_visible` alanı ayrıdır; ikisi karıştırılmaz.

## Kayıtlı nokta bulutu

LiDAR'lı kitin bir oturumu için işleme hattının LiDAR aşamalarının girdisi ([lidar-olcumleri.md](lidar-olcumleri.md)). Bulutu ham MCAP'ten **kayıt adımı** üretir (`orchados-pipeline lidar register`: LiDAR-inertial ön uç, GNSS yörüngesiyle poz grafiği, kalite raporu ve karar). Tasarım ve gerekçeler: [superpowers/specs/2026-11-18-lidar-kayit-adimi-design.md](superpowers/specs/2026-11-18-lidar-kayit-adimi-design.md). Sentetik karşılığı `orchados-pipeline lidar synth` yazar.

```
<oturum>/
  lidar/
    cloud.ply      parsel bulutu, yerel doğu/kuzey/yukarı metre (sentetik ve eski düzen)
    cloud.json     bulutun üst bilgisi
  trees.json       ağaç konumları (kesitlerle aynı biçim)
  calibration.json kitin kalibrasyon kaydı (isteğe bağlı; kaldıraç kolu, aşağıda)
<oturum>.processed/lidar/registration/
  <method>-<method_version>-<params_hash[:8]>-<run_id[:8]>/   kayıt adımının bir çalıştırması
    cloud.ply          yukarıdakiyle aynı biçim
    cloud.json         yukarıdakiyle aynı biçim
    registration.json  kalite raporu ve karar (aşağıda)
    frontend/          ön ucun çıktısı (iç sözleşme, aşağıda)
```

- **Çalıştırma klasörü:** `lidar register` her çalıştırmada yeni bir `run_id` (uuid) üretir ve kendi klasörüne yazar. Aynı girdi ve parametrelerle yeniden çalıştırmak yeni bir klasör açar (ön ucun kayıttan oynatması belirlenimli değildir); başka bir çalıştırmanın klasörü değişmez ve silinmez. `method`, `method_version` ve `params_hash` `registration.json`'dakilerdir.
- **Yörünge ve panoramalar:** `lidar register` ve `lidar process` konum aşamasının yörüngesini `--trajectory <trajectory.json>` ile alır; verilmezse `--processed-root <klasör>` (vars. `<oturum>.processed`) altındaki en yeni `*/trajectory.json` (PPK'lı önce), o da yoksa `gnss/gnss.ubx`'in NAV-PVT'si. Verilen dosya okunamazsa kayıt hata verir. Hangisinin kullanıldığı `registration.json` `trajectory`'dedir. `lidar process`'te dünyanın renkleri `--panoramas` ile ya da aynı kökteki tek `v*/panoramas.json`'dan gelir. `--processed-root` varsayılan `--out`'u `<kök>/lidar/registration`'a taşır. Bulut işlemede (`orchados-process`) kamera çalıştırması `<iş>/out/v<sürüm>_<hash>/`'tadır; betik onun `trajectory.json`, `panoramas.json` ve `trees.json`'unu açıkça verir.
- **Kalibrasyon ve kaldıraç kolu:** Birleştirme GNSS anteninin konumunu, LiDAR'ın o anki duruşuyla döndürülmüş kaldıraç koluyla LiDAR'a taşır. Kaldıraç kolu, anten faz merkezinin LiDAR gövde çerçevesindeki konumudur (metre; L2'nin koordinat merkezinden ve eksenlerinde). Kitin rig düzeyindeki kalibrasyon kaydında (`public.calibration`, `sensor_id` boş) `extrinsics.lidar_to_antenna_m = [x, y, z]` olarak durur; sensör bloğu rijit olduğu için yalnız yeni bir kalibrasyon kaydıyla değişir ([tarama-kiti.md](tarama-kiti.md#kalibrasyon)). `lidar register` ve `lidar process` kaydı şuradan alır:
  1. `--calibration <dosya>`: kaydın JSON'u (`public.calibration` sütunları; en az `id` ve `extrinsics`);
  2. `--calibration-from-db`: veritabanından, ops kullanıcısıyla (bulut işlemede `orchados-process` bunu verir). Kök `session.json`'da `calibration_id` varsa o kayıt; bulunamazsa kayıt adımı hata verir. Yoksa hat kitin oturum başında geçerli kaydını kendisi bulur:
     - **Kit:** `session.json`'un `rig_id`'si (`public.rig`'in `id`'si ya da kurumdaki adı), yoksa veritabanındaki ziyaretin (`public.session`) `rig_id`'si, o da yoksa kurumun tek kiti. Kurumun birden çok kiti varsa ve oturum hiçbirini anmıyorsa tahmin edilmez. Anılan kit yoksa ya da iki kaynak farklı kit diyorsa kayıt adımı hata verir;
     - **Zaman:** `gnss/session.json`'un `start.utc`'si, yoksa ziyaretin `started_at`'i;
     - **Kayıt:** o kitin rig düzeyindeki (`sensor_id` boş) kaydı, `valid_from ≤ zaman < valid_to` (`valid_to` boşsa açık uçlu). Aynı anda birden çok kayıt geçerliyse `valid_from`'u en yeni olan alınır ve bu yazdırılır. Yeni kalibrasyon kaydı açılırken eskisinin `valid_to`'su yenisinin `valid_from`'una çekilir.

     Seçilen kayıt ve nasıl bulunduğu çalıştırma günlüğüne yazılır, kaydın `id`'si `registration.json`'un `calibration_id`'sine girer. Kit, zaman ya da geçerli kayıt bulunamazsa nedeni yazdırılır ve aşağıdaki varsayılan kullanılır;
  3. hiçbiri verilmezse `<oturum>/calibration.json` (varsa; `lidar synth --moving` yazar).

  Kaydın `id`'si `session.json`'un `calibration_id`'siyle çelişirse kayıt adımı hata verir. Değer üç sonlu sayı değilse ya da boyu 0,05–5 m dışındaysa (birim hatası) da hata verir. Kayıt yoksa ya da kayıtta `lidar_to_antenna_m` yoksa parametrelerin varsayılanı (`lever_arm_m`, `(0, 0, 1,1)` m) kullanılır, `notes`'a yazılır ve karar en iyi `review` olur (`lever_arm_default`). Kullanılan kaldıraç kolu parametrelere (`params.json`, `params_hash`) ve `metrics`'e girer.
- **Ölçüm aşamalarının bulutu bulması** (`lidar crown`, `skeleton`, `pruning`, `world`; budamada iki oturum için ayrı ayrı):
  1. `--cloud <klasör>` verildiyse o klasördeki `cloud.ply` ve `cloud.json`;
  2. yoksa `<oturum>/lidar/cloud.ply` (sentetik ve eski düzen);
  3. o da yoksa `<oturum>.processed/lidar/registration/` altında `verdict`'i `rejected_auto` olmayan en yeni çalıştırma (`registration.json` `created_at`).

  3. adımda aşama hangi çalıştırmayı seçtiğini yazar. Hiçbiri yoksa aşama hata verir. Operasyonun veritabanındaki kararı yerel klasörlere yansımaz; reddedilen bir kaydın yerine başka bir çalıştırma `--cloud` ile seçilir.

**`lidar/cloud.ply`:** PLY, `binary_little_endian 1.0`, tek `vertex` öğesi. Zorunlu özellikler `x`, `y`, `z` (`float` ya da `double`), isteğe bağlı `intensity` (`float`, `uchar` ya da `ushort`). Liste özellikleri ve başka öğeler reddedilir. `x` doğu, `y` kuzey, `z` yukarı; birim metre; orijin `cloud.json`'daki noktadır. Yerden ve ottan dönen noktalar bulutta kalır; ayıklamayı hat yapar.

**`lidar/cloud.json`** (`schema: orchados.lidar_cloud/1`):

| Alan | Tür | Anlamı |
| --- | --- | --- |
| `session_id`, `parcel_id` | uuid | Kök `session.json` ile aynı |
| `origin_lat`, `origin_lon`, `origin_height_m` | sayı | Yerel düzlemin orijini; WGS84, elipsoit yüksekliği (yörüngeyle aynı) |
| `gps_time_start_ns`, `gps_time_end_ns` | int, boş olabilir | Taramanın GPS zamanı aralığı ([Zaman](#zaman)) |
| `registration_method`, `registration_version` | metin | Bulutu üreten kayıt yöntemi ve sürümü (değerler aşağıda) |
| `point_sigma_m` | sayı | Nokta gürültüsü ve sürüklenmenin 1σ tahmini (m); ölçüm belirsizliklerine girer |
| `sensor`, `calibration_id` | metin, boş olabilir | Sensör modeli ve kullanılan kalibrasyon kaydı |
| `run_id` | uuid, boş olabilir | Bulutu yazan kayıt çalıştırmasının `run_id`'si (`registration.json`); kaydı olmayan bulutta (sentetik, eski düzen) yok |

- Yerel düzlem `orchados_pipeline.geo.LocalFrame`'dir: parsel boyunda milimetre hatası. İki oturumun bulutları farklı orijinli olabilir; karşılaştırma (budama) enlem/boylam üzerinden yapılır.
- **Ağaç başına ayırma:** Her nokta en yakın gövdeye verilir (Voronoi) ve gövdeden en çok 5 m uzaktaysa tutulur. Zemin her ağaç için ayrı bir düzlem olarak bulunur (ızgara hücrelerinin en alçak noktalarına, aykırıları atarak; ağaç tek yandan tarandıysa alçak hücrelerden başlayan düzlem, ayrıntı [lidar-olcumleri.md](lidar-olcumleri.md) §3). Ağacın yükseklikleri bu düzleme göredir, yerden 25 cm'nin altı atılır.
- **Saklama:** `cloud.ply` ham kayıttan türetilmiş bir dosyadır; portala çıkmaz ve yalnız personele açıktır (H05). Reddedilmemiş bir kayıt çalıştırmasının `cloud.ply` ve `cloud.json`'u `lidar upload` ile medya kovasına (içerik hash'iyle) ve `asset` satırı olarak yüklenir ([Asset `pose` alanı](#asset-pose-alanı)); işleme makinesinin iş klasörü silinse de bulut kalır. Kayıtlı bulutu depodan indirip `--reuse-registration` ile yeniden kullanmak sonraki iştir; bugün `--reuse-registration` yalnız yerel çalıştırma klasörlerine bakar. Büyük bulutlar (yüzlerce MB) tek istekle yüklenir; depolamanın dosya boyutu sınırı buna göre ayarlanmalı, parçalı (TUS) yükleme sonraki iştir. Portal, ondan türetilen zamansız [3D dünya bulutunu](#3d-dünya-bulutu) gösterir. Ham MCAP saha verisidir, repoya girmez. `registration.json` ve `frontend/` de yalnız personele açıktır (zaman ve yörünge taşır).

**`registration_method`** (`<ön uç>+<birleştirme>`) ve **`registration_version`:**

| Değer | Anlamı |
| --- | --- |
| `point_lio+gtsam_ppk` | Point-LIO ön ucu (Unitree L2 ayarı), PPK'lı yörüngeyle poz grafiği |
| `point_lio+gtsam_navpvt` | Aynı ön uç, PPK yok ya da başarısız (`ppk_status` `no_ppk`, `ppk_failed`): NAV-PVT yörüngesi; bulut yalnız metre düzeyinde konumlanır |
| `fake+gtsam_ppk`, `fake+gtsam_navpvt` | Sahte ön uç; yalnız testler |
| `synthetic` | `lidar synth` (kayıt adımı yok) |

`registration_version`: hattın sürümü ve gerçek ön uçta `+` ile ön uç imajının içerik hash'inin ilk 12 hanesi. GLIM ön ucu sonraki iştir (`glim+…`).

**`registration.json`** (`schema: orchados.lidar_registration/1`): kayıt adımının kalite raporu ve kararı. Kararın veritabanındaki izi ve kapısı: [veri-modeli.md](veri-modeli.md#lidar-kaydı-ve-kapısı).

| Alan | Tür | Anlamı |
| --- | --- | --- |
| `producer` | nesne | Hat, sürüm, parametre hash'i, aşama (`lidar_register`); ölçüm raporlarındakiyle aynı biçim |
| `run_id` | uuid | Çalıştırmanın kimliği; klasör adının son 8 hanesi bunun başıdır. Veritabanında tekillik anahtarı |
| `created_at` | metin | Çalıştırmanın zamanı (UTC, ISO 8601); "en yeni" çalıştırma buna göre seçilir |
| `session_id`, `parcel_id` | uuid | Kök `session.json` ile aynı |
| `calibration_id` | metin, boş olabilir | Kaldıraç kolunun alındığı kalibrasyon kaydı; varsayılan kullanıldıysa `session.json`'unki. `cloud.json`'daki `calibration_id` ile aynı |
| `method`, `method_version` | metin | `cloud.json`'daki `registration_method` ve `registration_version` ile aynı |
| `params_hash` | metin | Kayıt parametrelerinin (eşikler dahil) hash'i |
| `ppk_status` | metin | Kullanılan yörüngenin durumu (`trajectory.json`): `ppk`, `no_ppk`, `ppk_failed` |
| `segments` | dizi | Parçalar, atlananlar dahil (aşağıda) |
| `metrics` | nesne | Kalite ölçütleri (aşağıda) |
| `verdict` | metin | `accepted_auto`, `review`, `rejected_auto` |
| `reasons` | metin[] | Neden kodları (aşağıda); boş olabilir |
| `thresholds` | nesne | Kararda kullanılan eşikler (parametrelerden) |
| `notes` | metin[] | Açıklamalar (ör. varsayılan kaldıraç kolu, yörüngenin olmaması) |

- **Parçalar:** Oturum, `recording.json`'daki `gaps` ve `segments`'ten parçalara bölünür: 2 sn'den uzun her LiDAR boşluğu ve her `bag.N/` başlangıcı yeni parça açar. `recording.json` yoksa parçalar yalnız MCAP'ten çıkarılır. Her parça `{index, bags, start_gps_ns, end_gps_ns, duration_s, imu_rate_hz, restamped, keyframe_count, status, skip_reason, message}` taşır. `status`: `ok`, `failed` (ön uç başarısız; `message`), `skipped`. `skip_reason`: `too_short` (20 sn'den kısa) ya da `imu_rate_low` (IMU mesaj hızı beklenenin yarısının altında; beklenen hız parametredir). `restamped`: `header.stamp` ile MCAP `log_time` arasındaki fark 50 ms'yi ya da eğimin 1'den sapması 10⁻⁴'ü aştığı için ön uca giden kopyada mesaj damgaları Pi saatine taşındı: parçanın bulut mesajlarına uydurulan doğruyla (`log_time` = kayma + hız × `header.stamp`), eksi `stamp_latency_s` parametresi (sensörden kayda gecikme; vars. 0). Her mesajın kendi `log_time`'ı kopyalanmaz (USB titremesi ve yığılmaları IMU damgalarına geçmesin).
- **`metrics`:**

  | Alan | Anlamı |
  | --- | --- |
  | `gnss_residual_rms_m`, `gnss_residual_p95_m`, `gnss_residual_max_m` | Birleştirmeden sonra GNSS artıkları; PPK'lıda yalnız `fix` noktalarında, PPK'sızda bütün noktalarda |
  | `lio_drift_m_per_100m` | Birleştirmeden önce, her parçanın GNSS'e tek katı hizalanmasından sonraki sapma |
  | `lio_coverage` | Ön ucun pozladığı süre ÷ kayıt süresi |
  | `trunk_spread_p95_m`, `trees_checked` | Gövde tutarlılığı: buluttaki gövde adayları (yerden 0,5–1,5 m, 0,3 m'lik hücrelerde dikey ve ince kümeler; envanter gerekmez) geçişlere ayrılır. Geçiş, LiDAR'ın gövdeye 10 m'den yakın olduğu kesintisiz süredir. En az iki geçişte görülen gövdelerde geçişlerin gövde merkezleri arasındaki en büyük uzaklığın p95'i; `trees_checked` bu gövdelerin sayısı. Hiç gövde yoksa `null` |
  | `gaps_s_total` | LiDAR boşluklarının toplam süresi (s) |
  | `gnss_fix_fraction` | Yerleştirilen anahtar karelerden `fix` GNSS bağı olanların payı |
  | `frontend_jumps` | Birleştirmeden sonra ön ucun göreli pozundan 10 sigma'dan fazla ayrılan bağ sayısı: GNSS'in ağır bastığı ön uç sıçramaları (ör. sıra benzerliğiyle bir ağaç kayma). Bağlarda sağlam çekirdek (vars. Cauchy) olduğu için tek bir sıçrama PPK'ya yayılmaz. Karara doğrudan etkisi yok |
  | `lever_arm_m`, `lever_arm_source` | Kullanılan kaldıraç kolu (m, LiDAR gövde çerçevesi) ve kaynağı: `calibration` ya da `default` ([Kalibrasyon ve kaldıraç kolu](#kayıtlı-nokta-bulutu)) |

- **Karar** (başlangıç eşikleri; hepsi parametre, pilot verisiyle sıkılaştırılır):

  | `verdict` | Koşul |
  | --- | --- |
  | `rejected_auto` | `lio_coverage` < 0,5; ya da PPK'lı ve `gnss_residual_p95_m` > 1,0; ya da `trunk_spread_p95_m` > 0,5; ya da hiç parça çalışmadı |
  | `accepted_auto` | PPK'lı **ve** `gnss_residual_p95_m` ≤ 0,15 **ve** `trunk_spread_p95_m` ≤ 0,15 (`trees_checked` ≥ 10) **ve** `lio_coverage` ≥ 0,9 **ve** `gnss_fix_fraction` ≥ 0,5 **ve** "en iyi `review`" diyen bir neden yok |
  | `review` | Geri kalan her durum. PPK'sız bulut hiçbir zaman `accepted_auto` olmaz |

- **Neden kodları (`reasons`):**

  | Kod | Anlamı | Karara etkisi |
  | --- | --- | --- |
  | `no_segments` | Hiç parça ön uçtan geçmedi (hepsi atlandı ya da başarısız) | `rejected_auto` |
  | `low_coverage` | `lio_coverage` < 0,9 | < 0,5 ise `rejected_auto`, değilse en iyi `review` |
  | `gnss_residual_high` | `gnss_residual_p95_m` > 0,15 | PPK'lı ve > 1,0 ise `rejected_auto`, değilse en iyi `review` |
  | `trunk_spread_high` | `trunk_spread_p95_m` > 0,15 | > 0,5 ise `rejected_auto`, değilse en iyi `review` |
  | `few_trees_checked` | `trees_checked` < 10 | En iyi `review` |
| `few_fixes` | PPK'lı ama yerleştirilen anahtar karelerin yarısından azında (`min_fix_fraction`, vars. 0,5) `fix` GNSS bağı var; artık denetimi az sayıda `fix` noktasına dayanır | En iyi `review` |
  | `no_ppk` | `ppk_status` `ppk` değil | En iyi `review` |
  | `clock_unlocked` | `recording.json` `clock_state_at_start` `pps` ya da `usb` değil | En iyi `review` |
  | `no_recording_json` | `recording.json` yok (ör. güç kesintisi); parçalar MCAP'ten | En iyi `review` |
  | `lever_arm_default` | Kaldıraç kolu bir kalibrasyon kaydından gelmedi; parametrelerin varsayılanı kullanıldı | En iyi `review` |
  | `imu_rate_low` | En az bir parça düşük IMU hızıyla atlandı | Bilgi; kapsamayı düşürür |
  | `restamped` | En az bir parçanın damgaları Pi saatine taşındı | Bilgi |

**Ön uç çıktısı** (`frontend/`, `schema: orchados.lio_frontend/1`): **iç sözleşme**, hattın kendi içinde ön uç (ayrı container ya da testlerde sahte ön uç) ile kayıt adımının Python kodu arasında. Başka bileşen okumaz; ön uç değiştirilebilir (Point-LIO, sonra GLIM) ve hepsi bu biçimde yazar.

- `frontend.json`: `schema`, `method`, `method_version`, `config_hash`, `imu_rate_hz`, `points_total`, Point-LIO'da ayrıca `blind_m` ve `topics` (oynatılan bulut ve IMU konuları) ve parça listesi; her parçada `index`, `start_gps_ns`, `end_gps_ns`, `keyframe_count`, `status` (`ok`, `failed`) ve `message`.
- `keyframes.csv`: başlık `segment,index,gps_time_ns,x,y,z,qx,qy,qz,qw,scan`. Poz, parçanın kendi odometri çerçevesinde LiDAR gövdesinin pozudur (metre, birim kuaternyon); parçalar arasında ortak çerçeve yoktur. `scan` tarama dosyasının adıdır.
- `scans/<segment>_<index>.npz`: `xyz` (N×3 `float32`, LiDAR gövde çerçevesi, anahtar kare anına göre bozulması giderilmiş) ve `intensity` (N `float32`).
- Anahtar kare aralığı ön ucun parametresidir (başlangıç: 0,5 m, 10° ya da 1 sn'den hangisi önce gelirse); kayıt parametrelerinden (`keyframe_dist_m`, `keyframe_angle_deg`, `keyframe_dt_s`, ayrıca `blind_m` ve `frontend_rate`) ön uca geçer, `params_hash`'e girer. Zamanlar GPS zamanıdır; ön uca giden damgalar Pi saatindedir ([Saat](#saat)).
- **Saklama:** `scans/` ara iş dosyasıdır (medya ya da ölçüm değil; iki saatlik oturumda ≈7 GB). Kayıt tamamlanınca çalıştırma klasöründen silinir; `frontend.json`, `keyframes.csv`, `poses.csv` ve `cloud.ply` kalır. `--keep-frontend-scans` (`lidar register`, `lidar process`) onları tutar.

**LiDAR ölçüm raporları** (`<oturum>.processed/lidar/`): `crown.json` (`orchados.lidar_crown/1`), `skeleton.json` (`orchados.lidar_skeleton/1`), `pruning.json` (`orchados.lidar_pruning/1`). Ortak başlık: `producer` (hat, sürüm, parametre hash'i, aşama), `method`, `method_version`, `session_id`, `parcel_id`, `run_id` (bulutun `cloud.json`'undaki kayıt çalıştırması; budamada sonraki taramanınki; kaydı olmayan bulutta boş), `trees` (ağaç başına nokta sayısı, yön kapsaması, durum: `ok`, `too_few_points`, `one_sided`, `no_points`) ve `measurements`. Bir ölçüm satırı `{tree_id, slot_code, metric, value_numeric | value_category, unit, uncertainty, confidence, method, method_version}` alanlarını taşır. Sayısal değerde belirsizlik zorunludur. Budama raporunda `session_id` sonraki (budama sonrası) oturumdur.

**`record_lidar_measurements(p_session_id, p_payload)`** (yalnız operasyon; `orchados-pipeline lidar upload`) bu satırları `public.measurement`'a `source = algorithm` olarak yazar. Ayrıntısı ve döndürdüğü özet: [lidar-olcumleri.md](lidar-olcumleri.md) §6.

**Kaydın yüklenmesi** (`orchados-pipeline lidar upload <oturum>.processed/lidar --session-id <uuid> --registration <çalıştırma klasörü>`; `lidar process` kayıt klasörünü kendisi verir):

1. Önce kayıt raporu yazılır: `record_lidar_registration(p_session_id, p_payload)`, yük `registration.json`. Aynı `run_id` ikinci kez gelirse yeni satır açılmaz. Dönen kimlik `registration_id`'dir. Yeni satır `recording` durumundadır: hiçbir kaydın yerine geçmez, sahibe hiçbir şeyi görünmez.
2. Sonra ölçümler `record_lidar_measurements` yükünde `registration_id` ile, `world_cloud` asset'i ve kayıtlı bulut (`point_cloud` asset'i ve `cloud.json`'u) `pose.registration_id` ile yüklenir ([Asset `pose` alanı](#asset-pose-alanı)).
   Ölçüm raporları ve `world.json` (dünya bulutunun yan dosyası) bulutlarının `run_id`'sini taşır; yüklenen kaydın `run_id`'sinden farklı ya da boş olan reddedilir. `--allow-unregistered` ile `run_id`'li rapor ya da dünya bulutu reddedilir (kaydıyla yüklenir).
3. `verdict`'i `rejected_auto` olan kaydın yalnız raporu yüklenir; ölçümleri, dünya bulutu ve kayıtlı bulutu yüklenmez.
4. Son adım `activate_lidar_registration(p_id)`'dir (yalnız operasyon): kayıt kararının durumuna geçer (`accepted_auto` → `accepted`, oturumun eski kabulünün yerine geçer; `review` → `pending_review`; `rejected_auto` → `rejected`). İdempotenttir; yükleme yarıda kalırsa kayıt `recording`'de kalır, yeniden çalıştırma eksikleri yükleyip yeniden etkinleştirir. Reddedilen kayıt raporundan hemen sonra etkinleştirilir.
5. Kaydı olmayan ölçüm ve dünya bulutu (`--registration` yok) reddedilir; `--allow-unregistered` ile `registration_id` boş yüklenir. Bu bayrak yalnız demo yükleyicisi ve sentetik veri içindir; gerçek kit verisinin her zaman bir kaydı olur.

Bekleyen ya da reddedilen bir kaydın ölçümleri ve bulutu sahibe görünmez; kural ve karar fonksiyonu: [veri-modeli.md](veri-modeli.md#lidar-kaydı-ve-kapısı).

## 3D dünya bulutu

Gezideki 3D dünyanın ([3d-dunya.md](3d-dunya.md)) gösterdiği, sahibe açık, renkli ve seyreltilmiş bulut. Kayıtlı buluttan (`cloud.ply`) ve oturumun panoramalarından `orchados-pipeline lidar world` üretir; web (`apps/web/src/lib/world/format.ts`) okur. Tek dosyadır; bir `asset` satırı (`kind = world_cloud`, `mime_type = application/vnd.orchados.world-cloud`) ve içerik hash'iyle adreslenir.

```
<oturum>.processed/lidar/world.owc
```

**Dosya düzeni** (küçük sonlu):

| Bayt | İçerik |
| --- | --- |
| 0–3 | Sihirli sözcük `OWC1` (ASCII) |
| 4–7 | `uint32`: başlık uzunluğu `H` (bayt) |
| 8 … 8+H | UTF-8 JSON başlık |
| … | Sıfır dolgu; her dizi, başlıktaki `offset`'ten başlar ve `offset` 4'ün katıdır |

**Başlık** (`schema: orchados.world_cloud/1`):

| Alan | Tür | Anlamı |
| --- | --- | --- |
| `session_id`, `parcel_id` | uuid | Kayıtlı bulutla aynı |
| `origin_lat`, `origin_lon`, `origin_height_m` | sayı | Kayıtlı bulutun orijini (`cloud.json`); konumlar bu yerel doğu/kuzey/yukarı düzlemdedir (`geo.LocalFrame`) |
| `point_count` | int | Nokta sayısı `N` |
| `quantization` | `{min: [x, y, z], scale: [sx, sy, sz]}` | Konum = `min + q × scale` (metre); `q` `uint16` |
| `voxel_m` | sayı | Seyreltme vokseli (varsayılan 0,04 m) |
| `arrays` | nesne | `position` (`uint16` × 3), `color` (`uint8` × 3, sRGB), `tree` (`uint16` × 1); her biri `{offset, type, components}`. Bilinmeyen dizi yok sayılır |
| `trees` | `[{index, tree_id}]` | `tree` dizisindeki sıra numarasının ağaç kimliği. `65535`: ağaca ait değil (zemin, ot, sınır) |
| `colorized` | bool | Renkler panoramalardan alındıysa `true`; değilse `color` yüksekliğe göre gri tonudur |
| `method`, `method_version`, `params_hash` | metin | `lidar_world`, sürüm, parametre hash'i |
| `registration_method`, `registration_version` | metin | Kayıtlı bulutun kaydı (`cloud.json`'dan) |

- **Nokta sırası:** Noktalar sabit tohumla karıştırılmış sıradadır. Dosyanın her ön kısmı bulutun düzgün bir alt örneğidir; web ilk `k` noktayı çizerek ayrıntı düzeyi seçebilir.
- **Zaman ve iz yok (H05):** Başlık GPS zamanı, tarama aralığı, yörünge ya da kare sırası taşımaz; noktaların zamanı ve yoğunluk dışında taşıyanın izi dosyada yoktur. Taşıyanın kendisi (sensörün 1,5 m çevresi) kayıt adımında ya da bu aşamada atılır.
- **Renk:** Her nokta, kendisini gören (derinlik tamponuyla örtülmemiş) en yakın panoramanın pikselinden renk alır. Hiçbir panoramanın görmediği nokta en yakın renkli komşusunun rengini alır.
- **Sürüm:** Biçim değişirse `schema` ve sihirli sözcük birlikte artar; web bilmediği şemayı reddeder.

**Kış iskeleti ve budama (isteğe bağlı, Faz 2b):** Kış taramasının bulutu dal iskeletini ve önceki kış taramasına göre budanan dalları da taşıyabilir. Ek diziler isteğe bağlıdır; onları bilmeyen okuyucu yok sayar, şema `orchados.world_cloud/1` olarak kalır. Ek başlık alanları:

| Alan | Tür | Anlamı |
| --- | --- | --- |
| `segment_count`, `cut_count` | int | İskelet parçası ve kesim sayısı; yoksa 0 |
| `skeleton` | nesne ya da yok | `{method, method_version, params_hash, pruning: {method, method_version, params_hash, before_session_id} \| null}`; zaman taşımaz |

Ek diziler (konumlar noktalarla aynı nicemlemeyle; sınır kutusu parçaları ve kesimleri de kapsar):

| Dizi | Tür | Anlamı |
| --- | --- | --- |
| `segment_a`, `segment_b` | `uint16` × 3 | Parçanın iki ucu (iskelet kenarı: düğüm ile üst düğümü) |
| `segment_radius` | `uint16` × 1 | Parçanın yarıçapı, milimetre (iki ucun ortalaması) |
| `segment_tree` | `uint16` × 1 | Ağaç sırası (`trees` ile aynı numaralama) |
| `segment_kind` | `uint8` × 1 | `0`: bu taramada duran odun; `1`: önceki kış taramasından bu yana kesilmiş (önceki iskeletin kesilen alt ağaçları, hizalamayla bu taramanın düzlemine taşınmış) |
| `cut_position` | `uint16` × 3 | Kesim noktası (`pruning.json` `cuts[].xyz`, bu taramanın düzleminde) |
| `cut_diameter` | `uint16` × 1 | Kesim çapı, milimetre |
| `cut_tree` | `uint16` × 1 | Ağaç sırası |

- Kaynak: `skeleton.json` (`orchados.lidar_skeleton/1`; düğümler ağaç düzleminde, `center_en` ve `ground_z` ile bulut düzlemine çevrilir) ve varsa bu taramayı "sonra" olarak alan `pruning.json` (`orchados.lidar_pruning/1`; kesimler önceki iskeletin düğüm numaralarını taşır, hizalama `alignment` ile ters çevrilir).
- Yalnız durumu yeterli ağaçlar yazılır (`one_sided` ve noktası az olanlar yok). 5 mm'den kısa parçalar atılır.

## Ağaç bulutları

Ağaç karnesindeki tek ağaç 3D'sinin ([superpowers/specs/2026-12-04-tek-agac-design.md](superpowers/specs/2026-12-04-tek-agac-design.md) §3) okuduğu, ağaç başına bloklu bulut. `world.owc` bütün bahçeyi tek karışık dizide ve en çok 1,5 milyon noktayla tutar; tek ağaç için o dosyanın tamamını indirmek gerekir ve ağacın noktası seyrektir. Bu dosyada her ağacın noktaları kendi bloğundadır: web önce başlığı, sonra tek bir ağacın bloğunu (önce ilk parçasını, sonra kalanını) HTTP aralık isteğiyle indirir. Kayıtlı buluttan (`cloud.ply`), envanterden ve oturumun panoramalarından `orchados-pipeline lidar trees` üretir; ağaç ataması ve renklendirme `lidar world`'ünkiyle aynı koddur (`lidar/world.py`: `drop_carrier`, `assign_trees`, `colour_points`). Web (`apps/web/src/lib/world/tree-clouds.ts`) okur. Ziyaret başına tek dosya; bir `asset` satırı (`kind = tree_clouds`, `mime_type = application/vnd.orchados.tree-clouds`, konumu bulutun orijini, `pose = {schema, tree_count, crs: local_enu, registration_id}`), içerik hash'iyle adreslenir. Okuma ve imza kuralları `world_cloud` ile aynıdır. Aynı ziyaret ve kayıt için birden çok satır olabilir (`lidar process --reuse-registration --upload` ağaç aşamasını yeniden çalıştırınca yeni dosya yükler; dosyalar değişmez, eski satır silinmez): okuyucu `(session_id, pose.registration_id)` başına `created_at`'i en yeni satırı alır (eşitlikte `id`).

```
<oturum>.processed/lidar/trees.otc          (yanında tree_clouds.json: başlığın kopyası, hash, boyut, üretici)
```

**Dosya düzeni** (küçük sonlu):

| Bayt | İçerik |
| --- | --- |
| 0–3 | Sihirli sözcük `OTC1` (ASCII) |
| 4–7 | `uint32`: başlık uzunluğu `H` (bayt) |
| 8 … 8+H | UTF-8 JSON başlık |
| … | Sıfır dolgu (4'ün katına), sonra ağaç blokları: her blok başlıktaki `offset`'ten başlar, `offset` 4'ün katıdır, bloklar bitişiktir (bir bloğun sonu sonrakinin başı), son blok dosyanın sonudur |

**Başlık** (`schema: orchados.tree_clouds/1`):

| Alan | Tür | Anlamı |
| --- | --- | --- |
| `session_id`, `parcel_id` | uuid | Kayıtlı bulutla aynı |
| `origin_lat`, `origin_lon`, `origin_height_m` | sayı | Kayıtlı bulutun orijini; konumlar `world.owc` ile aynı yerel doğu/kuzey/yukarı düzlemdedir |
| `voxel_m` | sayı | Ağaç noktalarının vokseli (varsayılan 0,015 m) |
| `context_voxel_m` | sayı | Bağlam noktalarının vokseli (varsayılan 0,04 m) |
| `colorized` | bool | Renkler panoramalardan alındıysa `true`; değilse yüksekliğe göre gri |
| `method`, `method_version`, `params_hash` | metin | `lidar_trees`, sürüm, parametre hash'i |
| `registration_method`, `registration_version` | metin | Kayıtlı bulutun kaydı |
| `trees` | dizi | Blokların listesi, dosya sırasıyla (envanter sırası). Bu bulutta hiç noktası olmayan ağacın bloğu yoktur |

`trees[]` öğesi:

| Alan | Tür | Anlamı |
| --- | --- | --- |
| `tree_id` | uuid | Ağaç kimliği (envanter) |
| `offset`, `byte_length` | int | Bloğun (iki parçanın birlikte) dosyadaki yeri ve uzunluğu (bayt) |
| `point_count` | int | Ağacın kendi noktaları |
| `context_count` | int | Bağlam noktaları (ağaca ait olmayan zemin ve ot) |
| `chunks` | `[{offset, byte_length, count}, {…}]` | Bloğun iki parçası: `offset` dosyanın başından bayt, `count` parçadaki nokta. Parça 0 `offset`'te başlar, parça 1 parça 0'ın sonunda; ikisinin uzunluğu `byte_length`'tir |
| `quantization` | `{min: [x, y, z], scale: [sx, sy, sz]}` | Bloğun kendi sınır kutusu: konum = `min + q × scale` (metre) |
| `trunk` | `[x, y]` | Gövde (envanter konumu), bulut düzleminde, metre |
| `ground_z` | sayı | Gövdedeki zemin yüksekliği (ağacın zemin düzlemi), metre |
| `context_radius_m` | sayı | Bağlamın alındığı yatay yarıçap (taç yarıçapı + 1 m, taç çapı yoksa 2,5 m) |

**Blok:** `point_count + context_count` nokta; önce ağacın noktaları, sonra bağlam. Blok bitişik iki parçadır, her parça kendi başına çözülür:

- **Parça 0:** ağacın noktalarının ilk `c0 = ⌈point_count / 4⌉`'ü (`point_count < 4` ise hepsi); yalnız ağaç noktası.
- **Parça 1:** ağacın kalan `point_count − c0` noktası, sonra `context_count` bağlam noktası (`count = point_count − c0 + context_count`; ağaç kısmı 0 olabilir).

Parça içinde `c = count` nokta için diziler art arda, her biri 4 bayta dolgulu: `position` `uint16` × 3 (`6c` bayt, dolgu), `color` `uint8` × 3, sRGB (`3c` bayt, dolgu). Yani renkler parça içinde `align4(6c)`'de başlar, parçanın `byte_length`'i `align4(6c) + align4(3c)`'dir. İki parça bloğun nicemlemesini (`quantization`) paylaşır. Web önce parça 0'ı indirip renkli gösterebilir (ağacın düzgün bir alt örneği), sonra parça 1'i; ya da bloğu tek istekte alır.

- **Ağaç noktaları:** Kayıtlı bulut taşıyandan arındırılır, 1,5 cm vokselle seyreltilir (vokselin ağırlık merkezi), her nokta `lidar world` kuralıyla ağacına atanır (en yakın gövde, `extract_radius_m` içinde, ağacın zemin düzleminin üstünde). Ağaç başına en çok 60 000 nokta; fazlaysa sabit tohumlu düzgün alt örnek. Ağacın noktaları sabit tohumla karıştırılmış sıradadır: ağaç noktalarının her ön kısmı ağacın düzgün bir alt örneğidir (parça 0 ilk dörtte biridir).
- **Bağlam:** Hiçbir ağaca ait olmayan noktalar 4 cm vokselle yeniden seyreltilir; gövdeden yatayda `context_radius_m` içindekiler, en çok 15 000 (sabit tohumlu alt örnek), karışık sırada. Taç yarıçapı aynı klasördeki `crown.json`'dan (`lidar crown`) alınır.
- **Renk:** `lidar world` kuralı; bloklardaki bütün noktalar birlikte renklendirilir, böylece komşu ağaçlar dünyadaki gibi örter.
- **Zaman ve iz yok (H05):** Başlık zaman, yörünge ya da kare sırası taşımaz.
- **Sürüm:** Biçim değişirse `schema` ve sihirli sözcük birlikte artar; web bilmediği şemayı ve sihirli sözcüğü reddeder. Okuyucu başlıkta bilmediği alanı yok sayar.
- **Ortak örnek:** `services/pipeline/tests/data/tree_clouds_sample.otc` (sentetik, iki ağaç ve bloğu olmayan bir envanter ağacı) ve beklenen değerleri `tree_clouds_sample.json`. Python yazıcısı (`tests/test_lidar_trees.py`) bu baytları birebir üretmeli; TS okuyucu (`tree-clouds.test.ts`) aynı dosyayı okur. Bilinçli bir biçim değişikliğinde ikisi `REGEN_TREE_CLOUDS_SAMPLE=1 uv run pytest tests/test_lidar_trees.py` ile yeniden üretilir.

## Budama önerisi

Araştırma (İP22, [budama-onerisi.md](budama-onerisi.md)); yalnız sentetik veri. Üreten: `orchados-pipeline lidar advice`.

- **`pruning-advice.json`** (`orchados.pruning_advice/1`): `session_id`, `parcel_id`, `synthetic`, `model` (`method`, `method_version`, `model_hash`, `synthetic`), `params`, ağaç başına `status`, `expected_cuts` ve `suggestions[]`: `id` (`<tree_id>#<node>`), `rank`, `node` ve `nodes` (`skeleton.json` düğümleri), `cut_xyz` (ağaç düzlemi, m), `diameter_m`, `length_m`, `volume_share`, `probability`, `reasons[]` (`crowded`, `inward`, `upright`, `low`, `similar`).
- **`advice-web.json`** (`orchados.pruning_advice_web/1`): web denemesinin paketi; `synthetic` her zaman `true`. Ağaç başına `en` (gövde dibi, m), `segments[]` = `[x0, y0, z0, x1, y1, z1, yarıçap, öneri sırası ya da -1]` (mm; doğu, kuzey, yukarı; gövde dibi orijin) ve `suggestions[]` (`cut_mm`, `diameter_mm` ve yukarıdaki alanlar).
- **Usta paketi** (`orchados.pruning_advice_link/1`): ustaya gönderilen bağlantının açtığı paket; yalnız ustanın göreceğini taşır. Üreten: `lidar advice web <skeleton.json> <pruning-advice.json> --link --out <dosya>` (`--model` gerekmez). Yalnız sentetik öneriden yazılır (`synthetic` her zaman `true`); tarama ile öneri farklı oturumdansa reddedilir.
  - Üst düzey alanlar tam olarak: `schema`, `synthetic`, `parcel_id`, `session_id`, `method` (`method`, `method_version`, `model_sha256`: `Model.load`'un denetlediği model hash'i), `origin` (`lat`, `lon`: yerel çerçevenin başlangıcı), `trees[]`.
  - Ağaç başına: `tree_id`, `code`, `foot_en` (LiDAR'ın bulduğu gövde dibi, m, yerel doğu-kuzey), `segments[]` (`advice-web.json`'daki gibi, mm, gövde dibi orijin; son alan `cuts` sırası ya da -1) ve `cuts[]` = `{id, cut_mm: [x, y, z]}`.
  - Yalnız önerisi `ok` olan ağaçlar yer alır. Olasılık, neden, çap, uzunluk, hacim payı, model dökümü ve değerlendirme yoktur.
  - Baytlar sabittir: anahtarlar sıralı, boşluksuz ayırıcılar, UTF-8 (`ensure_ascii=False`); yüklenen bu baytlardır, SHA-256'sı bunlardan hesaplanır.
- **Usta bağlantısı:** adres `https://<site>/budama#<belirteç>`. Belirteç 32 rastgele bayt, 64 küçük onaltılık karakter (`^[0-9a-f]{64}$`); `#`'ten sonra durduğu için sunucuya, günlüklere ve `Referer`'a gitmez. Sayfa belirteci `POST /budama/veri`'ye `{"token": "<belirteç>"}` gövdesiyle gönderir; rota Supabase'i anon anahtarla ve `x-orchados-pruning-link: <belirteç>` başlığıyla çağırır (`pruning_link_view()`, depodaki paket nesnesi). Veritabanında yalnız belirtecin SHA-256'sı saklanır ([veri-modeli.md](veri-modeli.md)).
- **`budama-cevaplari.json`** (`orchados.pruning_feedback/1`): `session_id`, `model_hash`, `synthetic`, `items[]` = `{tree_id, suggestion_id, node, decision: cut | kept, reason?}`. Zaman ve kişi taşımaz. Başka bir taramanın ya da modelin cevabı reddedilir.
- **`dataset.csv`**: `orchard, pruner, session_id, tree_id, node, source (scan | feedback), weight, label` ve özellik sütunları; sütunlar sürümle birebir tutmazsa okunmaz.

## Kit kimlik çipi

Tarama kiti robota (`yusuftiryaki/maraba`) bir soket üzerinden takılabilir. Kitin fişindeki **DS2431** (1-Wire EEPROM, 128 bayt) kitin manifestini taşır. Robot bu manifesti okur ve kitin frame'lerini (`kit_gnss`, `kit_cam360`, `kit_lidar`) statik TF olarak yayınlar.

- **Sözleşmenin kaynağı:** [maraba/docs/kit-soketi.md](https://github.com/yusuftiryaki/maraba/blob/main/docs/kit-soketi.md), "Kimlik çipinin içeriği (manifest)" ve "Repolar arası sözleşme". **Uyulan sürüm: manifest şema 1.** Referans okuyucu `maraba/ros2/src/robot_kit/robot_kit/manifest.py`'dir; belgeyle çelişirse dosya geçerlidir.
- **Yazan taraf:** `services/kit-chip/` (`orchados-kit write|read`).
- **Test vektörleri:** Robot reposuyla aynı dosya, `services/kit-chip/tests/vectors/kit_manifest_v1.json`. Değiştirilmeden kopyalanmıştır. Format ya da vektörler değişirse iki repo birlikte değişir.
- **Şema numarası** sadece artar. Robot bilmediği bir şemayı reddeder.
- **Her kitte Pi ve LiDAR var (sahip, 20 Kasım 2026).** Robot belgesindeki LiDAR'sız v1 / LiDAR'lı v2 ayrımı kalkar: her kitte Raspberry Pi 4 (kayıt, ROS 2), Unitree L2, F9P ve 360° kamera vardır; ESP32 kaydedici yoktur. Bir kitin çipinde üç frame de (`kit_gnss`, `kit_cam360`, `kit_lidar`) ve `lidar` yeteneği bulunur. F9P'yi kitin Pi'ı okuduğu için `gnss_link`'in hangi değeri alacağı ve robotun GNSS'i hangi yoldan alacağı robot planının K3 adımında robotla birlikte kesinleşir; o zamana kadar şema 1 aynen geçerlidir.

**`kit_mount` frame'i** robot tarafında tanımlı (`kit-soketi.md`, "Soket — mekanik" ve URDF); aşağıdaki kabuller robot tarafınca doğrulandı (2026-10-27):
- Robotun montaj plakasının üst yüzeyi: `base_link`'e göre x = 0,11 m, z = 0,1825 m, dönüşsüz.
- Eksenler `base_link`'inkiyle aynı: x ileri, y sola, z yukarı. Açılar roll, pitch, yaw, radyan.

**Kalibrasyon kaydındaki karşılığı** (`public.calibration`, migration `20261027120000_calibration_kit_mount`):

| Manifest alanı | Kaynak |
| --- | --- |
| `calib_id` | `chip_id`: veritabanının verdiği, artan uint32 (1 … 4 294 967 295). Elle seçilemez, değişmez |
| `frames` | `extrinsics.kit_mount`: `{"kit_gnss": [x, y, z, roll, pitch, yaw], "kit_cam360": [...], "kit_lidar": [...]}`. Veritabanı biçimi denetler (bilinen frame adları, altı sayı) |
| `serial` | Kaydın rig'indeki `human_kit` cihazının `serial_number`'ı (tek olmalı, en fazla 8 ASCII karakter) |
| `caps` | Kalibre edilmiş frame'lerden (`kit_gnss` → `gnss_rtk`, `kit_cam360` → `cam360`, `kit_lidar` → `lidar`), artı yazan kişinin verdiği `pps`, `cam360_ctrl` |
| `hw_rev`, `gnss_link` | Veritabanında yok; yazan kişi verir (`--hw-rev 1.0 --gnss-link usb`) |
| `kind` | Her zaman `orchados-scan-kit` |

Robot şimdilik çipi her takılışta okuyor; ileride frame'leri `(serial, calib_id)` anahtarıyla önbelleğe alabilir. Bu yüzden `kit_mount` pozları ve `chip_id` kayıt yazıldıktan sonra değiştirilemez (tetikleyici); yeniden kalibrasyon yeni bir kayıttır, yeni bir `chip_id` alır.

**Kalibrasyon → çip akışı:**
1. Kit kalibre edilir, ölçümler `public.calibration` kaydına girilir ([tarama-kiti.md](tarama-kiti.md#robota-takılan-kit-için-ölçüm)).
2. `orchados-kit from-calibration <kayıt id> --hw-rev … --gnss-link …` kaydı okur (saha ya da ops kullanıcısıyla, satır bazlı yetki geçerli), manifesti üretir, çipe yazar, geri okuyup doğrular. Süresi dolmuş (`valid_to` geçmiş) ya da pozu olmayan kayıt reddedilir.
3. Robot kayıtlarına çipteki `calib_id`'yi yazar; `chip_id` üzerinden hangi kalibrasyonla yapıldığı izlenir.

## Robot görev protokolü

orchadOS ile robot (`yusuftiryaki/maraba`) arasındaki mesajlar taşıyıcıdan bağımsızdır. Şema adı `orchados.robot/1`. Her mesaj JSON'dur ve `schema`, `robot_id` ve `ts` (UTC, ISO 8601) taşır. Tasarım: `docs/superpowers/specs/2026-12-02-robot-koprusu-design.md` §5.3–5.4.

- **Test vektörleri:** `docs/robot-protocol/v1/` (kaynak burasıdır). Maraba'ya `maraba/ros2/src/robot_fleet_agent/protocol/v1/` altına değiştirilmeden kopyalanır; `SHA256SUMS` kopyanın aynı olduğunu denetler. Protokol ya da vektörler değişirse iki repo birlikte değişir.
- **Şema numarası** sadece artar.

### Mesajlar

| Mesaj | Yön | İçerik |
| --- | --- | --- |
| `order` | merkez → robot | `order_id` (görev kimliği), `order_update` (artan tamsayı; v1'de hep 0, iptal ayrı komut), `site` (GeoJSON FeatureCollection, maraba saha dosyası kuralları), `mission` (maraba görev JSON'u, ör. `{"type":"coverage","area":"P-12","params":{...}}`), `issued_at`; isteğe bağlı `dock` (aşağıda "İstasyon ağı") |
| `order_ack` | robot → merkez | `order_id`, `accepted` (bool), `reason` (ret gerekçesi: saha geçersiz, robot meşgul, alan bilinmiyor…), `work_width_m`, `agent_version`; isteğe bağlı `ready_at` (aşağıda "Şarjda hazır olma zamanı") |
| `state` | robot → merkez | `order_id` (yoksa `null`), `seq`, `mission_state`, `progress` (`index`, `total`, `lap`), `work` (bool, biçme açık mı), `position` (`lat`, `lon`, `fix`: `none`/`gps`/`dgps`/`rtk_float`/`rtk_fixed`, varsa `sigma_m`; konum yoksa `null`), `heading_deg`, `battery` (varsa `soc` 0–1, `supervisor` durumu; yoksa `null`), `skipped` (sayı), `errors` (kısa kodlar); isteğe bağlı `camera` ("Kamera"), `dock` ve `transit` ("İstasyon ağı") |
| `instant_action` | merkez → robot | `action_id` (uuid), `order_id`, `action`: `pause`, `resume`, `abort`; isteğe bağlı `reason` (aşağıda "Akşam istasyona dönüş") |
| `action_result` | robot → merkez | `action_id`, `ok`, `message` |
| `track_chunk` | robot → merkez | `order_id`, `chunk_seq` (0'dan artan), `points`: `[t, lat, lon, work]` dizisi (yaklaşık saniyede bir) |
| `order_result` | robot → merkez | `order_id`, `outcome`: `done`, `failed`, `aborted`; `last_chunk_seq` (izin tamam olduğunu denetlemek için), `message` |
| `camera_request` | merkez → robot | `request_id` (uuid), `kind`: `front` \| `pano360` (aşağıda "Kamera") |
| `snapshot` | robot → merkez | Yüklenmiş bir fotoğrafın kaydı (aşağıda "Kamera") |
| `camera_result` | robot → merkez | Yalnız başarısız istek: `request_id`, `ok` (hep yanlış), `message` |
| `video_signal` | iki yön | `video_session_id`, `type`: `offer` \| `answer` \| `ice` \| `bye`; `sdp` ya da `candidate`; `bye`'da isteğe bağlı `reason` |

### `mission_state`

Protokolün durumları: `received`, `starting`, `running`, `paused`, `charging`, `done`, `failed`, `aborted`, `idle`.

Maraba'nın durumları (`runner_policy.State`) ajanın eşlemesiyle bunlara çevrilir:

| maraba | Protokol |
| --- | --- |
| `PLANNING` | `starting` (yeniden açılıştan sonra `resume` da buradan geçer) |
| `RUNNING` | `running` |
| `WAITING_DOCK` | `charging` (supervisor'ın eve dönüşü ve şarj) |
| `PAUSED` | `paused` |
| `DONE` | `done` |
| `FAILED` | `failed` |
| `IDLE` | Siparişten önce `idle`. Görev sırasında `IDLE`'a dönüş maraba'da yalnız `~/abort` ile olur ve ilerleme silinir: ajan bunu kendi gönderdiği `abort` komutuyla eşleştirirse `aborted`, eşleştiremezse (Pi'ın yerel arayüzünden iptal) `aborted` ve gerekçe `local_abort` |

Eşleme tablosu `docs/robot-protocol/v1/state-map.json`'dadır (görev sırasında `IDLE` için anahtar `IDLE_during_order`).

### Kurallar

- **Sürüm:** Bilinmeyen alan yok sayılır. Bilinmeyen `action` ya da `mission_state` reddedilir.
- **İdempotentlik:** Tekrar gönderimler zararsızdır.
  - `seq` robot başına kesin artandır ve robotun yeniden başlatılmasında da korunur.
  - `chunk_seq` görev başına 0'dan başlar; aynı `chunk_seq` ikinci kez gelirse yok sayılır.
  - `action_id` bir uuid'dir; aynı `action_id` ikinci kez uygulanmaz.
- **Uygun olmayan robot:** Ajan, `mission_runner` `IDLE`/`DONE`/`FAILED` değilse siparişi `busy` ile reddeder (`order_ack`, `accepted` yanlış). `mission_runner` yalnız `battery_supervisor` `NORMAL`'deyken başlar; supervisor'ın öteki fazlarında: `DOCKED_IDLE` (robot istasyonda, dolu) ise ajan siparişi alır, robotu istasyondan çıkarır ve supervisor `NORMAL` olunca göreve geçer; çıkış başarısızsa sipariş `undock_failed` ile reddedilir. `CHARGING` ise gerekçe `charging`'dir. Öteki her fazda (`UNDOCKING` dahil) gerekçe `busy`'dir. Ayrıntı: maraba `docs/missions.md`.
- **Yeniden açılıştan sonra `resume`:** Ajan yeniden başladıktan sonraki ilk `robot_fetch_order`'da gelen bekleyen bir `resume`'u uygulamaz; `ok=false`, `message` `agent_restarted` olan bir `action_result` ile cevaplar. Açılıştan önce verilmiş eski bir `resume` robotu açılışta yürütmez; operasyon komutu yeniden gönderir.
- **Kutu ve yeniden deneme:** Ajan merkeze gidecek iletileri çevrimdışı kutusunda (`~/.robot/fleet/outbox/`) tutar. `robot_*` RPC'lerinin hatalarından yalnız `22023` (`invalid_input`), `P0001` (`invalid_status`) ve `P0002` (`not_found`) hatalarını kesin sayar: ileti geçersizdir ya da yanlış durumdadır, kutudan atılır. Diğer her hata, `42501` (robot pasif ya da yetkisiz) ve şema yeniden yüklenirken PostgREST'in "fonksiyon bulunamadı" hatası dahil, iletiyi kutuda tutar; 60 saniyeye kadar artan aralıklarla yeniden denenir. Pasifleştirilen robot birikmiş iletilerini kaybetmez, yeniden etkinleştirilince gönderir. Açık görevi olan robot zaten pasifleştirilemez (`ops_set_robot_active`, `robot_busy`); robot yanıt vermiyorsa operasyon görevi önce robotsuz kapatır (`ops_close_robot_mission`).
- **Görevin robotsuz kapatılması:** Robot yanıt vermediğinde (kapalı, arızalı, kayıp, kimlik bilgisi sızmış) operasyon görevi `ops_close_robot_mission` ile kapatır: görev `aborted`, gerekçe `ops_closed`; bekleyen komutlar `failed` (`order_closed`). Robota hiçbir mesaj gitmez ve robot durdurulmaz; çalışan robot sahada durdurulur. Robot sonra bağlanırsa `robot_fetch_order` ona sipariş ve komut vermez; o siparişe gönderdiği `order_result` aynı sonuçla (`aborted`) sessizce geçer, `done` ya da `failed` ile `invalid_status` (P0001) alır; `order_ack` retle `invalid_status` alır. Ajan bunları kesin sayar ve kutudan atar.
- **Gerekçe ve mesaj kodları:** `order_ack` `reason`'ı ve `order_result` `message`'ı için ajanın kodları `busy`, `charging` (robot istasyonda şarj oluyor; şarjı dolunca yeniden gönderilir), `undock_failed` (istasyonda dolu bekleyen robot siparişle istasyondan çıkamadı), `site_invalid`, `reload_failed`, `map_timeout`, `start_refused`, `invalid_order`, `unsupported_mission` ("Görev türleri"), `transit_far`, `off_route`, `dock_failed` ("İstasyon ağı"), `agent_restarted`, `cancelled`, `local_abort` ve merkezin `ops_closed`'ı (görevin `reason`'ı); `docked` artık üretilmez (istasyondan çıkıştan önceki ajanlar), ekranda çevirisi kalır; `action_result` `message`'ı için `not_current_order`, `agent_restarted`, `undock_failed` (sabah sürdürmesinde istasyondan çıkılamadı) ve merkezin `order_closed`'ı. Operasyon ekranı bunları Türkçe gösterir (`apps/web/src/lib/i18n/messages/ops-robots.ts`), bilinmeyen kodu ve serbest metni olduğu gibi.
- **Akşam istasyona dönüş (`instant_action.reason`, geriye uyumlu ek):** Filo planlayıcısı çok günlük işi çalışma saati bitince `pause`'la, `reason` `planner_evening` ile duraklatır; sabah `resume`'la, `reason` `planner_morning` ile sürdürür. Ops'un ve öteki komutların `reason`'ı yoktur (alan hiç yazılmaz). Ajan `planner_evening`'de görevi duraklatır, duraklama kabul edilince (görev zaten duraklamışsa da) `battery_supervisor/return_home`'u çağırır: robot istasyona döner, şarj olur ve görevi **kendiliğinden sürdürmez**. `planner_morning`'de robot istasyondaysa (supervisor `DOCKED_IDLE` ya da `CHARGING`) önce istasyondan çıkar (`battery_supervisor/resume`, supervisor `NORMAL` beklenir, en çok 90 sn), sonra görevi kaldığı yerden sürdürür; çıkış başarısızsa `action_result` `ok=false`, `message` `undock_failed` olur ve görev duraklamış kalır (planlayıcı bunu `robot_paused` uyarısıyla ops'a düşürür). Akşam dönüşü sırasında gelen `abort` görevi kapatır, robot istasyona dönmeye devam eder. `reason` yoksa ya da bilinmeyen bir değerse komut bugünkü gibi uygulanır (bilinmeyen `reason` reddedilmez); eski ajan alanı yok sayar.
- **Şarjda hazır olma zamanı (`order_ack.ready_at`, geriye uyumlu ek):** `charging` gerekçeli retle robot işe hazır olacağı tahmini anı ISO 8601 (UTC) olarak gönderebilir; tahmin edemezse alanı göndermez. Başka gerekçelerde ve kabulde anlamı yoktur, merkez yok sayar. Merkez robotun saatine güvenmez: hazır olma zamanını `ready_at − ts` süresi kadar, iletiyi aldığı andan sonraya koyar (0 ile 24 saat arasına sıkıştırılır; `robot_mission.ready_at`). Geçersiz bir zaman damgası `invalid_input` (`22023`, ayrıntı `ready_at`) alır. Planlayıcı `charging` reddeden robotu `ready_at` + 10 dakikaya kadar, `ready_at` yoksa ret anından modelin şarj süresi (`charge_min`) kadar iş dışı sayar; o an çalışma saatinin sonunu geçiyorsa robot o gün iş almaz. Başka gerekçeli retler ve görevi düşen robot için kural değişmedi: gün boyu iş dışı.
- **Güncel olmayan siparişe komut:** Ajan, `order_id`'si o anki siparişi olmayan bir `instant_action`'ı asla uygulamaz. Reddetmeden önce sunucuya sorar (`robot_fetch_order`): komut yeni gönderilmiş ve henüz çekilmemiş bir siparişin olabilir. Sorgudan sonra da o anki siparişi değilse ona `ok=false`, `message` `not_current_order` olan bir `action_result` ile cevap verir. Bir `action_id` ancak uygulandığında ya da cevaplandığında işlenmiş sayılır. Merkez de bir sipariş kapanınca (sonuç ya da ret) o siparişin cevaplanmamış komutlarını `failed` (`order_closed`) yapar; bunlar `robot_fetch_order`'la bir daha gelmez.

### Görev türleri (çok hizmetli filo)

Tasarım: `docs/superpowers/specs/2026-12-03-coklu-hizmet-design.md` §5.8. Şema numarası değişmez (`orchados.robot/1`): yeni türler `mission.type`'ın yeni değerleridir, `order_result`'a isteğe bağlı `result` nesnesi eklenir. Bir türü bilmeyen ajan siparişi `order_ack` ile reddeder (`accepted` yanlış, `reason` `unsupported_mission`); böylece eski ajanlar yeni türlerle uyumludur. Vektörler: `order.per_tree.json`, `order.rental.json`, `order.coverage_spraying.json`, `order_ack.unsupported_mission.json`, `order_result.per_tree.json`, `order_result.rental.json`, `order_result.coverage_spraying.json`; geçersizler `order.unknown_mission_type.json`, `order_result.per_tree_bad_tree.json`.

| `mission.type` | Hizmet (iş biçimi) | `mission` alanları | `order_result.result` |
| --- | --- | --- | --- |
| `coverage` | Biçme, ilaçlama (`area_coverage`) | `area`, `params` (biçmede isteğe bağlı `angle_deg`). İlaçlamada `params.spray`: `product`, `registration_no`, `dose_per_donum`, `dose_unit` (`ml`, `l`, `g`, `kg`), `water_l_per_donum`, `tank_l`, `tanks` (o günün tank sayısı), `refill_at` (`lat`, `lon`: dolum noktası) | İsteğe bağlı: `applied_mix_l` (atılan karışım, L), `refills` (dolum için dönüş sayısı) |
| `per_tree` | Ağaç dibi toprak işleme (`per_tree`) | `area`, `trees`: ziyaret sırasıyla `[{id, name, lat, lon}]` (sıra sıra, her ikinci sıra ters yönde; hariç sıralar çıkarılmış), `params`: `radius_m` (gövdeden yarıçap), `depth_cm` | `done` sonucunda zorunlu: `trees: [{id, done, reason?}]`; `id` görevdeki ağaçlardan biri, her biri en çok bir kez; `reason` (≤ 60 karakter) atlama nedeni (`obstacle`, `trunk_not_found`, `soil_hard`, `animal`…; `animal`: ağaç dibinde hayvan, `docs/uzman-ajan-onerileri.md` 14.6) |
| `rental` | Hasat yardımcısı (`hourly_rental`) | `area`, `entry` (`lat`, `lon`: giriş noktası; yoksa sınırın içinden bir nokta), `window_start`, `window_end` (UTC), `remote_control` (doğru), `warn_before_end_min` (15) | İsteğe bağlı: `remote_min` (kumandanın kullanıldığı dakika), `distance_m` (gidilen yol), `stops` (pencere içindeki duruşlar) |

Sayılar sıfırdan küçük olamaz. Merkez (`robot_finish_order`) sonucu görevin türüne göre denetler; uymayan sonuç `invalid_input` (`result`) alır ve ajan iletiyi kesin hata sayar. Kapsama (`coverage-v1`) yalnız `coverage` görevlerinde hesaplanır.

**İlaçlama.** Merkez siparişi ancak onaylı ve geçerli bir reçete ve o günün bütün tankları hazırlanmışken gönderir (aksi `ops_dispatch_robot_mission` ve planlayıcı için `invalid_input` `prescription` ya da `preparation`). Robot parsel bir tanka sığmazsa `refill_at`'e döner, istasyon sorumlusunun hazırladığı sıradaki tankı alır, kaldığı yerden sürer; son tankı kalan alana göre hazırlanmıştır, tankta artık kalmaz. Debi kontrolü ve aparatın kendisi robot tarafındadır.

**Kiralama penceresi.** Robot pencere başından önce `entry` noktasına gider ve bekler. Kumanda (ölü adam düğmeli, robotun üstünde) yalnız pencere içinde ve bu kiralık siparişte kabul edilir; pencere dışında, sipariş yokken ya da başka türde bir siparişte reddedilir. Kumandayla da parsel sınırında (`area`) ve geçilmez bölgelerde (`keepout`, `obstacle`) robot durur; düğme bırakılınca durur. Pencere sonundan `warn_before_end_min` dakika önce sesli uyarı verir; pencere sonunda kumanda kapanır ve robot istasyonuna kendisi döner. `state` iletisinde `work` kumanda ile sürülürken doğrudur.

### İstasyon ağı

Tasarım: `docs/superpowers/specs/2026-12-05-istasyon-agi-design.md` §7. Şema numarası değişmez (`orchados.robot/1`); hepsi geriye uyumlu ektir. Robot iki yer arasında yalnız sunucunun verdiği onaylı yoldan gider, yanaşacağı istasyonu siparişten alır ve nerede yanaştığını bildirir. Vektörler: `order.transit.json`, `order.transit_no_dock.json`, `order.transit_from_area.json`, `order.coverage_dock.json`, `state.docked_at.json`, `order_ack.transit_far.json`, `order_result.off_route.json`; geçersizler `order.transit_unknown_route.json`, `order.dock_unknown_station.json`.

**Sitedeki istasyon ve yollar.** Sunucu siparişin `site`'ına maraba saha dosyası kurallarıyla iki tür özellik ekler:
- `station`: Point, `name` `ST-<istasyon kimliğinin ilk 8 hanesi>`, `heading_deg` (yanaşmış robotun baktığı pusula yönü, 0 = kuzey, saat yönü, `[0, 360)`). Nokta yanaşmış robotun konumudur; robot hazırlık (staging) noktasını bunun 1,5 m önünde (yönün tersinde) kendisi hesaplar. Robot istasyonun gövdesini haritasına çizer.
- `route`: LineString, `name` yolun adı (sunucunun yol kimliğinden). Sunucu noktaları en çok 5 m aralıkla sıklaştırır. Ağ yolları istasyona önünden (hazırlık noktası tarafından) girer.

Bir siparişin bütün geometrisi ilk noktasından 4,5 km içinde kalır (robot 5 km'den yayılan siteyi reddeder); uzun bir yol birden çok `transit` siparişine bölünür. Sunucu rotayı sitenin ilk özelliği yapar (iş siparişinde `order.dock` rotası, yol siparişinde görevin rotası): ilk nokta rotanın başıdır, planlayıcının 4,5 km'yi ölçtüğü yer. Robot özellikleri türlerine göre okur; sıraya bağlı değildir.

**`order.dock` (isteğe bağlı):** `{"station": "ST-…", "route": "<site route adı>"}`. İkisi de siparişin sitesinde bulunmalıdır (yoksa sipariş geçersizdir: ajan `invalid_order` ile reddeder). Bu sipariş boyunca robotun şarj için döneceği istasyon ve o istasyona giden yol (iş siparişinde parselin girişinden istasyona). Robot buraya batarya düşünce (en geç kalan batarya `order.dock` rotasının süresi ve %15 yedek kadarken; merkez, istasyona yanaşan bir yol bacağını dakikası ve %5 ile, diğer yol bacaklarını dakikası ve %15 ile gönderir: bu eşikle dönen robot parselden bir şarj istasyonuna her zaman gidebilir, daha düşükte kalan robot için ops'a `leg_waiting` uyarısı düşer), akşam dönüşünde (`planner_evening`) ve ilaçlamada dolum için döner: parsel içinde serbest Nav2 ile rotanın başına (robot zaten rotanın üstündeyse en yakın noktasından), rotayı sıkı izleyerek hazırlık noktasına, sonra bugünkü yanaşma (AprilTag). İstasyondan çıkınca (şarj sonrası `resume`, sabah `planner_morning`, dolum sonrası) **aynı rotayı ters yönde** izleyerek girişe döner, sonra parsel içinde serbest Nav2 ile işe katılır. Robot aynı yoldan geri döndüğü için `order.dock`'ta yalnız iki yönlü yollar kullanılır. Parselin dışında ve rotaya 15 m'den uzaktaysa robot serbest Nav2 kullanmaz, durur. `order.dock` yoksa bugünkü davranış: robotun kendi istasyonu (`dock_id`). İlaçlamada `order.dock.station` dolum deposudur ve `params.spray.refill_at` onun dolum noktasıdır. Sipariş bitip robotun eski sitesi geri konunca robot son yanaştığı istasyonu yerelde hatırlar ve bu, kendi sitesindeki evin önüne geçer (robot hâlâ oradadır): bağlantısız düşük bataryada oraya döner, `state.dock` onu bildirmeye devam eder. Hafıza robot başka bir yere yanaşınca değişir; yanaşma sırası olmadan başlayan şarjda (elle takma, araçla taşıma) silinir.
- **Rotadan sapma her zaman `off_route`'tur:** `transit`'in kendi izlemesinde de, `order.dock` yolunda (dönüş, çıkış, `transit` sonundaki yanaşma) de robot durur, `state.errors`'a `off_route` yazar ve sipariş `failed`, `message` `off_route` olur.

**`transit` görevi:** `{"type": "transit", "route": "<site route adı>", "area": "<site area adı, isteğe bağlı>", "params": {"dock": true, "max_offset_m": 3.0}}`.
- `route` sitede bulunmalıdır (yoksa `invalid_order`). `params.dock` mantıksal değerdir (varsayılan `false`); `params.max_offset_m` 0,5 ile 50 m arasında bir sayıdır (varsayılan 3,0). Bunların dışı geçersiz siparişdir (`invalid_order`); web doğrulayıcısı (`protocol.ts`) ve robot aynı kuralı uygular.
- `area` (isteğe bağlı; yoksa ya da `null` ise alan yok; verilirse sitede bulunmalı): rota bir parsel girişinden başlıyorsa sunucu parselin alanını da gönderir; robot bu alanın içindeyse önce alan içinde serbest Nav2 ile rotanın başına gider. Robot rotanın başlangıcına 15 m'den uzak ve `area`'nın içinde değilse siparişi reddeder: `order_ack.reason = "transit_far"`. 15 m içindeyse rotaya en yakın noktasından katılır (istasyondan çıkan robot hazırlık noktasından).
- Robot rotayı sıkı izler (yol takipçisi, gevşek nokta hedefleri değil). Çizgiden sapma `max_offset_m`'yi aşarsa durur, `state.errors`'a `off_route` yazar ve görev `failed` olur (`order_result.message = "off_route"`). Varsayılan 3,0 m NEO-6M'nin 2,5–5 m hatasıdır; istasyonlara RTK baz gelince düşürülür.
- `params.dock = true` ise `order.dock` zorunludur (yoksa `invalid_order`) ve rota `order.dock.station`'ın hazırlık noktasında biter: robot yanaşır, şarj akımı görülünce görev `done`. Yanaşma başarısızsa görev `failed`, `message` `dock_failed`. Yolda batarya düşerse robot `order.dock` istasyonuna döner (rotanın kalanından); orada yanaşınca görev `done` sayılır (hedef istasyon odur).
- `params.dock = false` ise rota sonunda `done` (ör. parsel girişi; sıradaki iş siparişi oradan başlar). `order.dock` yoksa yolda düşük bataryada robot bugünkü gibi kendi istasyonuna döner; planlayıcı yol bacaklarını bataryayla planladığı için bu beklenmez.
- `transit` sırasında `work` hep yanlıştır (biçme yok); `progress` rotanın parçalarını sayar.

**Durum eklemeleri:**
- `state.dock`: robot yanaşmışken (supervisor `DOCKED_IDLE` ya da `CHARGING`) yanaştığı istasyonun adı (`ST-…`), değilse `null`. Ad yalnız sunucunun verdiği istasyonlar içindir (`order.dock` ya da hatırlanan son istasyon); robotun kendi `dock_id` istasyonunda ve yanaşma sırası olmadan başlayan şarjda (robot nerede olduğunu bilmez) `null` gider. Sunucu `null`'u "istasyondan çıktı" diye okur ama son bilinen istasyonu silmez.
- `state.transit: true`: ajan `transit` görevini ve `order.dock`'u destekliyor (kamera `state.camera` kalıbı).

**Eski ajanlar.** `state.transit` ve `state.dock` göndermezler; `transit`'i bilmez ve `unsupported_mission` (2026-12-05'ten önceki maraba ajanı `start_refused`) ile reddederler; `order.dock`'u ve sitedeki `station`/`route` özelliklerini yok sayarlar (kendi `dock_id`'lerine dönerler). Planlayıcı `state.transit` bildirmeyen robotu ağda planlamaz (`robot_no_transit`) ve bugünkü gibi ev-merkezli planlar.

**Görev parametreleri.** Robot görev JSON'undaki bilinmeyen parametreyi reddeder (maraba `parse_mission`). Merkezin iş siparişlerinde gönderdiği `params.work_width_m` robotun kendi kesim genişliğidir (robot kendi değerini `order_ack.work_width_m`'de bildirir); ajan bu alanı görev başlamadan önce çıkarır. Bu düzeltmeden önceki maraba ajanları (2026-12-05 öncesi) `work_width_m`'li her siparişi `start_refused` ile reddediyordu: vektör `order.json` robotun görev ayrıştırıcısından geçmiyordu.

### Kamera

Tasarım: `docs/superpowers/specs/2026-12-04-filo-haritasi-design.md` §5. Şema numarası değişmez (`orchados.robot/1`); hepsi geriye uyumlu ektir: eski ajan `camera` göndermez (ekranda kamera düğmeleri çıkmaz) ve `camera_requests`'i yok sayar; eski sunucu kamera mesajı göndermez. Görüntüler yalnız robotun org'unun `ops` ve `field_staff`'ı içindir; sahip, izleyici ve LLM görmez. Vektörler: `state.camera.json`, `camera_request.*.json`, `snapshot.*.json`, `camera_result.busy.json`, `video_signal.*.json`, `fetch.camera_requests.json` ve geçersiz örnekler (`docs/robot-protocol/v1/README.md`).

- **`state.camera`** (isteğe bağlı): `{"front": bool, "live": bool, "pano360": bool}`, robotun şu an yapabildiği: ön kameradan kare geliyor mu, canlı görüntü kurulabilir mi (ön kamera ve WebRTC kitaplığı), kit 360° kamerası bağlı mı. Alan yoksa robotun kamerası yok sayılır.
- **`camera_request`** (merkez → robot, olay `camera_request` ve `robot_fetch_order` cevabında `camera_requests`): `request_id`, `kind`. İsteyenin kimliği robota gitmez. `robot_fetch_order` cevabındaki `camera_requests` 60 sn'den genç, cevapsız istekleri eskiden yeniye verir: yayını kaçıran robot sonraki sorguda alır. Robot aynı `request_id`'yi bir kez işler.
- **`snapshot`** (robot → merkez, RPC `robot_report_snapshot(p_snapshot)`): önce JPEG, robotun kendi hesabıyla `robot-snapshots` kovasına `<org_id>/<robot_id>/<sha256>.jpg` yoluna yüklenir (robot hiçbir tabloyu okumadığından klasörünü `robot_fetch_order` cevabındaki `snapshot_prefix`'ten, `"<org_id>/<robot_id>/"`, öğrenir) (içerik hash'iyle; var olan nesne değiştirilmez, aynı nesne zaten varsa yükleme başarılı sayılır), sonra kayıt gönderilir. Alanlar: `snapshot_id` (robotun ürettiği uuid; tekrar gönderim zararsız), `request_id` (`reason` `requested` ise zorunlu, değilse `null`), `kind` (`front` \| `pano360`), `reason` (`requested` \| `self_paused` \| `error`), `sha256` (64 küçük onaltılık), `bytes` (ön kamera en çok 524288, 360° en çok 4194304), `width`, `height`, `taken_at` (ISO 8601), `order_id` (yoksa `null`; başka robotun görevi tutulmaz), `position` ve `heading_deg` (`state`'teki gibi, `null` olabilir). Nesne yoksa ya da boyutu `bytes`'a uymuyorsa `invalid_input` (ayrıntı `object`). Yalnız `image/jpeg`.
- **`camera_result`** (robot → merkez, RPC `robot_report_camera_result(p_result)`): yalnız başarısızlıkta; `request_id`, `ok` yanlış, `message`: `camera_unavailable` (o kamera yok ya da kare gelmiyor), `camera_busy` (360° kamera kayıtta), `too_soon` (aynı türde bir çekim zaten sürüyor), `upload_failed`. Cevaplanmış bir isteğe ikinci cevap zararsızdır (yok sayılır).
- **Kendiliğinden fotoğraf:** robot görevi kendisi duraklattığında (ajanın uygulamadığı bir duraklatmayla `paused`'a geçiş: engel, takılma) `reason` `self_paused`, `errors`'ta yeni bir kod çıktığında ya da görev `failed`'a geçtiğinde `reason` `error` ile ön kameradan bir fotoğraf gönderir; aynı gerekçeyle 2 dakikada en çok bir.
- **`video_signal`:** canlı görüntünün sinyalleşmesi. Oturumu `robot-video` Edge Function'ı açar (`open`; ops ya da saha ekibi; robotun son durumunda `camera.live` doğru olmalı; robotta açık oturum varsa `replaced` ile kapanır ve robota `bye` gider). Tarayıcı yalnız alan (`recvonly`) bir teklif hazırlar, ICE adaylarını toplayıp tam teklifi `ops_robot_video_signal(p_session_id, 'offer', {"sdp": ...})` ile gönderir; sunucu teklifi robota `video_signal` olayıyla yayınlar. Robot (aiortc) tam cevabı (`answer`, adaylar içinde) kendi kanalına `video_signal` olayı olarak yayınlar; tarayıcı olayları `video_session_id`'ye göre süzer. Geç adaylar `type` `ice` ile, `candidate` = `{"candidate", "sdpMid", "sdpMLineIndex"}` (WebRTC adları) olarak gider. Oturumu kapatan taraf `bye` gönderir (`reason` isteğe bağlı: `closed`, `expired`, `replaced`, `no_connection`). Robot ICE sunucularını ve oturumun bitişini `robot-video` `ice` ile alır ve bunu 30 sn'de bir yineler: oturum kapanmış ya da süresi dolmuşsa yayını keser (kaçan bir `bye`'ın ve uzatmanın yolu budur). Oturum 5 dakikadır, ekranda "Devam" (`ops_robot_video_extend`) 5'er dakika uzatır, açılıştan en çok 30 dakika. Robot aynı anda tek oturum yayınlar; bağlantı 30 sn'de kurulmazsa keser. Görüntü sunucudan geçmez, kaydedilmez.

### Kanal ve olaylar

Canlı yol Realtime'dır: robot başına bir özel kanal, `robot:<robot_id>`. Olaylar:
- `state` (robottan; görev sürerken saniyede bir),
- `instant_action` (merkezden),
- `order_available` (merkezden; yalnız bir uyarı, sipariş RPC ile çekilir),
- `camera_request` (merkezden), `snapshot` ve `camera_result` (merkezden, robotun RPC'si kaydı yazınca: `{snapshot_id, request_id, kind, reason}` ya da `{request_id, message}`; ekranın tazelenmesi için),
- `video_signal` (merkezden: tarayıcının teklifi, adayı ya da `bye`'ı; robottan: cevap ya da `bye`).

Kanalı robot ile robotun org'unun ops ve saha ekibi dinler. Yayını yalnız etkin robotun kendisi yapar ve yalnız `state` ile `video_signal` gönderir; `instant_action` ve `order_available` yalnız sunucudan gider (`private.robot_broadcast`, `realtime.send`). Personel kanala yayın yapamaz: komut her zaman `ops_robot_command` ile, önce komut satırı ve denetim kaydı yazılarak verilir. Realtime (2.143) yayın yetkisini kanala katılırken bir kez, olay adı taşımayan bir deneme satırıyla denetler; bu yüzden canlı yolda uygulanan sınır gönderenin robot olmasıdır, olay sınırı veritabanında olay adı taşıyan satırlara işler (`docs/veri-modeli.md` "Robot köprüsü"). Ops ekranı bir durumu ne zaman duyduğunu kendi tarayıcısının saatiyle tutar (mesajın `ts`'i robotun saatidir); 60 saniyedir durum gelmezse "Bağlantı yok" der.

Kalıcı yol `robot_*` RPC'leridir (tasarım §5.4). Canlı yol en iyi gayrettir; her komut önce veritabanına yazılır, sonra yayınlanır.

## Simülasyon sahneleri

Kavram: [simulasyon-sahneleri.md](simulasyon-sahneleri.md). Modeller `services/pipeline/src/orchados_pipeline/sim/` altında (`scene.py`, `materials.py`, `run_log.py`); bu bölüm onların özeti, alan alan tanım koddadır.

**Sahne klasörü** (`orchados-pipeline sim export`):

```
<sahne>/
  scene.json                 orchados.sim_scene/1
  materials.json             orchados.sim_materials/1 (sahnede kullanılan değerler)
  gazebo/world.sdf           SDF 1.10, dünya adı "orchard"
  gazebo/models/orchard_ground_dry/   zemin, kuru değerlerle (model.config, model.sdf, meshes/ground.obj)
  gazebo/models/orchard_ground_wet/   aynı zemin, ıslak değerlerle
  gazebo/models/orchard_trees/        tek statik model; ağaç başına bir link (gövde silindiri, taç kabuğu)
  gazebo/models/probe_robot/          MARABA-I ölçülerinde basit diferansiyel robot (sınama için)
  usd/scene.usda             OpenUSD; yalnız istenirse (--format usd)
  validation.json            orchados.sim_validation/1; yalnız field validate --scene ile
```

- **Çerçeve:** metre, x doğu, y kuzey, z yukarı; bulutun başlangıç noktasına göre. Coğrafi konum `scene.json`'da yalnız `--georef` ile bulunur. Onsuz `sun.time_utc` en yakın tam saate, `sun.azimuth_deg` ve `sun.elevation_deg` tam dereceye yuvarlanır; kesin zaman ve açı birlikte yaklaşık enlem ve boylamı verir.
- **Gazebo adları sözleşmedir:** dünya `orchard`, zemin modelleri `orchard_ground_dry` ve `orchard_ground_wet` (`world.sdf` sahnenin durumundakini `model://` ile içerir; diğerine geçmek için yalnız URI değişir), ağaçlar `orchard_trees` (link adı `tree_<tree_id>`, gövde çarpışması `trunk`, taç çarpışması `crown`), robot `probe_robot` (hız komutu `/model/probe_robot/cmd_vel`, gerçek konum `/model/probe_robot/pose`), güneş ışığı `sun`. Modeller `GZ_SIM_RESOURCE_PATH=<sahne>/gazebo/models` ile bulunur.
- **USD adları sözleşmedir** (`usd/scene.usda`): `defaultPrim` `/World` (öznitelikler `orchados:sceneId`, `orchados:method`, `orchados:materialsVersion`, `orchados:surfaceState`), fizik sahnesi `/World/physicsScene`, zemin `/World/Ground`, fizik malzemeleri `/World/Materials/<sınıf>_<dry|wet>`, görüntü malzemeleri `/World/Materials/look_<ground|trunk|crown>`, ışıklar `/World/Sun` ve `/World/Sky`, ağaçlar `/World/Trees/tree_<kimlik>` (geçersiz karakterler `_`; asıl kimlik `orchados:treeId`) ve altında `trunk` (silindir) ve `crown` (ağ; `orchados:crownKind` `hull` ya da `branches`). Etiketler `semantics:labels:class` ve `semantic:Semantics:params:semanticData`: `ground`, `trunk`, `crown`. Z yukarı, metre, kilogram. Ayrıntı `services/pipeline/README.md` "Simülasyon sahneleri".
- **Zemin durumu:** `scene.json`'da `ground.state` (`dry` ya da `wet`), `world.sdf`'in içerdiği zemin modelidir. İsteğe bağlıdır: bu alandan önce yazılmış sahnelerde yoktur, okuyan `<include>` URI'sinden çıkarır. İkisi uyuşmazsa senaryo dünyası yazılmaz.
- **Malzeme:** zemin sınıfları `kirac_tasli`, `surulmus`, `otlu`, `yol`, `set_kenari`; her biri kuru ve ıslak için `mu`, `mu2`, `rolling_resistance`, `roughness_rms_m`, `sinkage_m`. `materials-v0` tahmindir; her değerin kaynağı `provenance`'ta (`default` ya da `field`). Gazebo yalnız sürtünmeyi uygular; yuvarlanma direnci ve batma `scene.json` ve USD'de bilgi olarak taşınır.

**Koşu kaydı** (`orchados.sim_run/1`): bir sahnede ya da sahada bir robot koşusu. Sütunlu örnekler tek zaman tabanında (`t_s`, artan): `x`, `y`, isteğe bağlı `z`, `yaw_rad` (doğudan saat yönünün tersine), `v_ground_mps`, `v_wheel_mps`, `power_w`, `accel_z_mps2`, `tool_on`, `est_x`, `est_y`, `gnss_quality`. Olaylar: `contact` (`with`: `trunk:<id>`, `crown:<id>`, `obstacle:<id>`), `jam` (`start`, `end`), `estop`, `link_lost`, `link_restored`, `stop` (`reason`), `gnss_degraded` (`quality`: `float` ya da `degraded`), `gnss_restored`. Puanlama (`scenario score`) ve doğrulama (`field validate`) yalnız bu biçimi okur.

- **Gerçek ve tahmini konum:** `x`, `y` her zaman gerçek konumdur (simülasyonda Gazebo'nun konumu, sahada PPK). Senaryonun GNSS koşullarını uygulayan düzenek, robotun denetleyicisinin gördüğü konumu `est_x`, `est_y`'ye, konum kalitesini `gnss_quality`'ye (dizgi: `fixed`, `float`, `degraded`) yazar. Puanlama ihlalleri gerçek konumdan sayar.
- **Bağlantı ve GNSS olayları:** `link_lost` ve `link_restored` senaryonun kopma pencerelerinin kenarlarında, `gnss_degraded` ve `gnss_restored` kalite `fixed`'den çıkınca ve geri dönünce yazılır (robotun ne yaptığından bağımsız). Robotun durma kararı `stop` olayıdır: `reason` `link_lost`, `gnss_float` ya da `gnss_degraded`.
- **Geriye uyum:** `est_x`, `est_y`, `gnss_quality` ve iki GNSS olayı 6 Aralık 2026'da eklendi; şema adı `orchados.sim_run/1` kaldı. Eski koşu dosyaları değişmeden okunur, bu alanları olmayan koşu da puanlanır.

**Senaryo** (`orchados.sim_scenario/1`, `orchados-pipeline scenario generate`): bir sahne, bir değişken ve bir görev. Modeller `services/pipeline/src/orchados_pipeline/scenario/` altında (`models.py`, `score.py`, `derive.py`).

```
<çıktı>/
  catalog.json               orchados.sim_catalog/1: scene_id, sahne klasörü, {scenario_id, name, file, world} listesi
  scenarios/<id>.json        orchados.sim_scenario/1
  worlds/<id>/world.sdf      sahnenin world.sdf'i, senaryonun değişkeniyle
```

- **Kimlik:** `scenario_id` diğer bütün alanların özetinin ilk 16 onaltılık hanesi; dosya elle değiştirilirse okuma reddeder. `scene_id` sahneye bağlar; `scoring_version` (`scoring-v1`) puanlama kurallarını seçer.
- **Mevsim:** taranmış sahnede (`scene_kind = "scan"`) sahnenin mevsimi; başka mevsim yalnız türetilmiş sahnede.
- **Değişken (`variation`):** `surface_state` (`dry`, `wet`), `local_time` (`HH:MM`, Türkiye saati UTC+3), `date`, `obstacle_set` ve `obstacles` (`id`, `kind`: `rock`, `clod`, `hose`, `tool`, `person`, `animal`, `vehicle`; kutu merkezi `x`, `y`, `yaw_deg` doğudan saat yönünün tersine, `size_m` boy × en × yükseklik), `gnss` (`rtk_fixed`, `rtk_lost`, `canopy_degraded`) ve `gnss_window_s`, `link_drops` (koşu saniyesi olarak `[t0, t1]` listesi). Konum ve bağlantı koşulları dünyada değil, robotu süren düzenekte uygulanır.
- **Görev (`task`):** `kind` (`area_coverage`, `per_tree`, `go_to_tree`, `return_to_station`), `name`, `polygon` (varsayılan sahnenin sınırı, yoksa kapsamı), `tree_ids`, `target_tree` (varsayılan istasyona en uzak ağaç), `station` (varsayılan `labels.entry`), `tool_width_m`, `time_limit_s`. Varsayılanlar üretimde sahneden doldurulur; senaryo dosyası tek başına yeter.
- **Dünya değişkeni:** sahnenin zemin durumu `ground.state`'ten (yoksa `<include>`'dan) okunur, zemin `<include>`'u `model://orchard_ground_<state>`'e çevrilir, `sun` ışığının yönü tarih ve saatten yeniden hesaplanır (sahnede `georef` yoksa 37,07 K, 37,38 D), her engel `obstacle_<id>` adlı statik bir kutu modeli olarak zemine oturtulur. Çarpma olayında engel `obstacle:<id>` olarak görünür.

**Puan raporu** (`orchados.sim_score/1`, `scenario score`): `scenario_id`, `run_id`, `scene_id`, `scoring_version`, `metrics` (`coverage_ratio`, `boundary_violations`, `max_overshoot_m`, `no_go_violations`, `contacts` önek başına, `jams`, `jams_self_recovered`, `duration_s`, `path_length_m`, `energy_wh`, `energy_wh_per_m`, `energy_wh_per_decare`, `min_clearance_person_m`, `min_clearance_animal_m`, `link_behaviour`: kopma başına `stopped`, `continued` ya da `not_reached`, `trees_visited`, `final_distance_to_station_m`), `passed`, `failures` ve kullanılan eşikler (`thresholds`). Girişten (`labels.entry`) 3 m içindeki örnekler sınır ihlali sayılmaz.

**Türetilmiş oturum** (`scenario derive`): bir tarama oturumu gibi `lidar/cloud.ply`, `lidar/cloud.json` (`registration_method = "derived"`, `registration_version` dağılım sürümü), `trees.json`, `parcel.geojson` (sınır ve giriş), ayrıca `derived.json` (`{"seed", "distributions_version"}`; sahne dışa aktarımı `scene.json`'un `source`'una yazar) ve `derived_layout.json` (`orchados.derived_layout/1`: çekilen aralıklar, sıra yönü, set çizgileri, hendek). Dağılım dosyası `orchados.orchard_distributions/1`; `distributions-v0` tahmindir, `scenario stats` gerçek oturumlardan `distributions-<hash8>` üretir.

### Simülasyon: kendi robotun

Alıcının kendi ROS 2 robotunu (URDF, xacro ya da SDF; Gazebo Harmonic eklentileri ya da `gz_ros2_control`) ve kendi gezinme yığınını bir sahneye ya da senaryo dünyasına koyup puanlanabilir bir koşu almasının sözleşmesi. Paket `services/sim-ros/orchados_sim/` (ROS 2 Jazzy, `ament_python`; boru hattını içe aktarmaz, yalnız ROS 2 Jazzy, `ros-jazzy-ros-gz` ve numpy ister). Alıcıya dönük İngilizce kılavuz paketin `README.md`'sinde; sözleşmenin adı `orchados.sim_ros/1` (`orchados_sim/contract.py`).

```
ros2 launch orchados_sim scene.launch.py scene:=<sahne> robot:=<urdf|xacro|sdf> \
    [scenario:=<çıktı>/scenarios/<id>.json] [robot_name:=robot] [cmd_vel_topic:=/cmd_vel] \
    [bridge:=<ros_gz_bridge yaml>] [headless:=true] [max_run_s:=0] [rtf:=] [bag:=<klasör>] [out:=kosu.json]
orchados-pipeline sim run-from-bag <bag> --scene <sahne> [--scenario <senaryo.json>] --out kosu.json
```

- **Koşu dünyası:** sahnenin (senaryo verilmişse senaryonun) `world.sdf`'inin kopyası, kayıt klasörünün yanında (`<bag>-world/`): `probe_robot` `<include>`'u çıkarılır; her ağaç linkine (`trunk`, `crown`) ve her engel linkine `/orchados/contacts`'a yayımlayan bir temas sensörü eklenir (ağaç modeli mutlak ağ yollarıyla `<bag>-world/models/orchard_trees`'e kopyalanır, `GZ_SIM_RESOURCE_PATH`'te önce gelir); eksikse IMU sistemi (`systems:=imu,sensors` ile işleme sistemi) eklenir. Sahne klasörü değişmez.
- **Çerçeve:** `orchard`: sahnenin yerel çerçevesi (metre, x doğu, y kuzey, z yukarı), `scene.json`, senaryo ve koşu dosyasıyla aynı. Sapma doğudan saat yönünün tersine.
- **Başlangıç konumu:** `labels.entry` (yoksa kapsamın en küçük köşesi + 1 m); z o noktada zemin ağının yüksekliği + `spawn_z_offset` (vars. 0,05 m); yön sıra boyunca (`labels.row_azimuth_deg`), parsel merkezine (sınır köşelerinin ortalaması) bakan yönde; sıra yönü yoksa doğrudan merkeze. `/orchados/info`'da `spawn` olarak yayımlanır.
- **Gerçek konum:** Gazebo'nun PosePublisher sistemi robot modeline çalışırken eklenir (`/world/orchard/entity/system/add`, alıcının dosyaları değişmez), konusu `/orchados/truth/pose`'a (`geometry_msgs/PoseStamped`) köprülenir. Robotun odometrisi hiçbir zaman gerçek konum yerine kullanılmaz.
- **Koşunun başı ve sonu:** koşu, düzenek modelin ilk gerçek konumunu aldığında ve kaydedici bağlandığında başlar (`t_s = 0`); senaryonun pencereleri bu zamana göredir. Görevin `time_limit_s`'inde (ya da daha küçükse `max_run_s`'te), robot `task_complete` bildirdiğinde ya da gerçek konum gelmezse (`pose_timeout_s`) biter; başlatma dosyası kaydediciyi durdurur, `out:=` verilmişse dönüştürücüyü çalıştırır, sonra hepsini kapatır.

**Düzeneğin robota yayımladığı konular** (10 Hz, simülasyon zamanı damgalı):

| Konu | Tür | İçerik |
| --- | --- | --- |
| `/orchados/info` | `std_msgs/String` JSON, kalıcı (transient local) | `scene_id`, `scenario_id`, `task`, `spawn`, `frame`, çerçevenin coğrafi başlangıcı `origin` (sahnede `georef` yoksa 37,07 K, 37,38 D), `entry`, `row_azimuth_deg`, `time_cap_s`. Koşul pencereleri içinde yoktur |
| `/orchados/gnss/fix` | `sensor_msgs/NavSatFix` | `gnss-sim-v1` tahmini konum, enlem ve boylam olarak (`origin`'deki teğet düzlem); `status` 2 (GBAS_FIX) `fixed`'de, 0 (FIX) `float` ve `degraded`'de; kaliteden köşegen kovaryans |
| `/orchados/gnss/pose` | `geometry_msgs/PoseWithCovarianceStamped` | aynı konum `orchard` çerçevesinde; yön ölçülmez (birim dördey, dönme varyansı 1e6) |
| `/orchados/gnss/quality` | `std_msgs/String` | `fixed`, `float`, `degraded` |
| `/orchados/link` | `std_msgs/Bool` | `true` bağlantı var; kopma penceresinde `false` |
| `/orchados/events` | `std_msgs/String` JSON | koşul olayları `{"t_s", "type", "data"}`: `link_lost`, `link_restored`, `gnss_degraded` (`data.quality`), `gnss_restored` |

Senaryo yoksa konum gerçek konumdur (`fixed`), bağlantı hep vardır. `gnss-sim-v1`'in kopyası pakette `orchados_sim/gnss_sim.py` ve `data/gnss-sim-v1.json`; boru hattının `tests/sim/test_sim_ros_parity.py`'si ikisini aynı tohumlarla karşılaştırır.

**Robotun isteğe bağlı konuları:** `/orchados/robot/events` (`std_msgs/String`; JSON `{"type": "stop", "data": {"reason": ...}}`, `estop`, `jam` (`data.state`), ya da koşuyu bitiren `task_complete`), `/orchados/robot/wheel_speed_mps` ve `/orchados/robot/power_w` (`std_msgs/Float64`). Hız komutu `cmd_vel_topic`'ten (`Twist` ya da `TwistStamped`, kendiliğinden tanınır).

**Davranış kuralı:** bağlantı kopunca robot kendisi durmalıdır; düzenek durdurmaz. Puanlama bunu `link_behaviour` ile denetler (kopmanın başından 2 sn sonra pencere sonuna kadar gerçek hız en çok 0,05 m/sn). RTK kaybında durmak ya da sürmek robotun kararıdır (`gnss_behaviour`, bilgi amaçlı).

**Kayıt** (`ros2 bag record -s mcap`): sözleşme konuları, `cmd_vel_topic`, `/orchados/truth/pose` ve düzeneğin üç JSON konusu (`std_msgs/String`). `/clock` ve ham temas konusu (`/orchados/truth/contacts`, 1 kHz'e kadar) kaydedilmez (`record_topics:=` ile eklenir).

| Kayıt konusu | İçerik |
| --- | --- |
| `/orchados/harness/meta` | kalıcı; sonda `end` ile yeniden: `contract`, `scene_id`, `scenario_id`, `robot_name`, `robot_file`, `t0_sim_s`, `time_cap_s`, `link_drops`, `gnss` (`version`, `mode`, `window_s`, `seed`), `cmd_vel_topic`, `cmd_vel_type`, `end` (`time_limit_s`, `max_run_s`, `task_complete`, `no_pose`) |
| `/orchados/harness/sample` | 10 Hz adım başına: `t_s`, `t_sim`, gerçek `x`, `y`, `z`, `yaw`, robotun son komutu `cmd_v`, `cmd_w`, varsa `wheel_mps`, `power_w`; senaryoda ayrıca `est_x`, `est_y`, `gnss_quality`, `link` |
| `/orchados/harness/event` | koşu olayları, koşu saniyesiyle: koşul olayları, `contact` (`data.with`: `trunk:<tree_id>`, `crown:<tree_id>`, `obstacle:<id>`; aynı şeyle 0,5 sn'den uzun aradan sonraki temas yeni olay), robotun `stop`, `estop`, `jam`'i |

**Koşu dosyasına eşleme** (`sim run-from-bag`, `sim/from_bag.py`; ROS gerekmez, `mcap` okuyucusu):

| `orchados.sim_run/1` | Kaynak |
| --- | --- |
| `source`, `robot_model` | `gazebo`; meta'nın `robot_name`'i (`--robot-model` ile değişir) |
| `scene_id`, `scenario_id` | `--scene` (meta'yla aynı olmalı); `--scenario` (meta'yla aynı olmalı), yoksa meta'nınki |
| `samples.t_s`, `x`, `y`, `z`, `yaw_rad` | örneğin `t_s`, `x`, `y`, `z`, `yaw` (artmayan zamanlı örnek atlanır) |
| `samples.v_ground_mps` | ardışık gerçek konumlardan (`sim drive` gibi; ilki 0) |
| `samples.v_wheel_mps` | her adımda varsa `wheel_mps`, yoksa komut hızı `cmd_v` (`sim drive` da komutu yazar) |
| `samples.power_w` | her adımda varsa `power_w` |
| `samples.est_x`, `est_y`, `gnss_quality` | senaryolu koşuda örnekten, `sim drive`'ın yazdığı biçimde |
| `events` | `/orchados/harness/event`'ten, `EventType`'taki türler; öteki türler atlanır |
| `notes` | aktarım, bitiş nedeni, hız kaynağı, robot dosyası, koşullar ve tohum |
| `run_id` | sahne, senaryo, `t0_sim_s`, kayıt yolu ve ilk ve son örneğin özeti |

## Simülasyon paketi

Alıcıya giden tek arşiv: bir parselin bir taramasından (yaz ve kış taramaları ayrı paket) ya da bir türetilmiş sahneden. Kod `services/pipeline/src/orchados_pipeline/sim/package.py` (yerleşim, manifest, doğrulama, gizlilik) ve `sim/truth.py` (doğru cevap dosyaları); kavram [simulasyon-sahneleri.md](simulasyon-sahneleri.md) §3.1. Komutlar: `sim package <sahne> --out <paket.zip|klasör> [--scenarios <klasör>] [--session <oturum>] [--include-raw] [--georef] [--tools <bağlam>] [--version 1.0.0] [--supersedes <eski paket>] [--change <satır>]`, `sim package verify|info|scenario <paket>`.

```
<paket>/                          zip'te tek kök klasör: orchados-sim-<scene_id>-v<sürüm>/
  manifest.json                   orchados.sim_package/1
  README.md                       alıcı için (İngilizce): içerik, çerçeve ve birimler, çalıştırma, tahmin olan değerler
  CHANGELOG.md                    bu sürümün kaydı (ve yerini aldığı paket)
  world/                          parça 1: sim export'un sahne klasörü (scene.json, materials.json, gazebo/, usd/)
  world/validation.json           parça 5: doğrulama karnesi (varsa; scene.json onu gösterdiği için world/ içinde)
  sensor/                         parça 2 (isteğe bağlı, --include-raw, --georef ister)
    mcap/                         lidar/raw/ olduğu gibi (bag*/…mcap, metadata.yaml), recording.json kimlikleri gizli
    gnss/gnss.ubx, gnss/events.csv
    ppk/trajectory.json           işlenmiş kökteki en yeni yörünge
    panoramas/*.jpg
    sensor.json                   orchados.sim_sensor/1: içerik ve çerçeveler
  ground_truth/                   parça 3
    trees.json                    orchados.sim_truth_trees/1
    labels.geojson                orchados.sim_truth_labels/1 (GeoJSON geometrisi, yerel metre)
    cloud_labelled.ply            sınıf ve ağaç indisli bulut (truth-labels-v1)
    cloud_labelled.json           orchados.sim_truth_cloud/1: öznitelikler, sınıf sayıları, kural
    georef.json                   yalnız --georef: yerel çerçevenin WGS84 başlangıcı
  scenarios/                      parça 4: scenario generate çıktısı (catalog.json, scenarios/<id>.json, worlds/<id>/world.sdf)
  tools/                          isteğe bağlı: çalışma imajının Docker bağlamı (deploy/sim/stage.sh; orchados_sim/ dahil)
```

**`manifest.json`** (`orchados.sim_package/1`):

| Alan | Anlamı |
| --- | --- |
| `package_id` | `scene_id`, `package_version` ve dosya listesinin (README ve CHANGELOG hariç; onlar kimliği yazar) özetinin ilk 16 onaltılık hanesi |
| `package_version` | Sahnenin paket çizgisinde `MAJOR.MINOR.PATCH`; `supersedes` önceki paketin kimliği, sürümü ve değişen ürün sürümleri |
| `created_utc`, `producer` | Oluşturma zamanı (kimliğe girmez), hat adı ve sürümü |
| `georef` | Pakette coğrafi koordinat var mı (`--georef`) |
| `scene` | `scene_id`, `kind` (`scan`, `derived`), `season`, `scan_date`, `method`, `materials_version`, `materials_calibrated`, `formats`, `surface_class`, `ground_state`, `trees`, `validated` |
| `parts` | `world`, `sensor`, `ground_truth`, `scenarios`, `validation` (zorunlu anahtarlar) ve `tools`: `present`, `path`, `files`, yoksa ya da eksikse `reason`, `notes` |
| `products` | Her ürünün `product`, `method`, `version` üçlüsü: paket, sahne, malzeme, bulut (kayıt yöntemi), senaryolar, `gnss-sim-v1`, puanlama, dağılımlar, karne, doğru cevap ve etiketler, LiDAR taç ölçümü |
| `guesses` | Tahmin olan değer kümeleri (`materials-v0`, `gnss-sim-v1`, `scoring-v1`, `distributions-v0`, sentetik bulut) ve doğrulanıp doğrulanmadığı |
| `empty_fields` | Doğru cevapta bu paketin dolduramadığı alanlar ve nedeni |
| `quickstart` | Hızlı başlangıç senaryosu: ilk kuru, engelsiz, RTK sabit biçme senaryosu (`scenario_id`, `name`, `reason`) |
| `files` | `manifest.json` dışındaki her dosya: `path`, `sha256`, `size` |

**Doğru cevap dosyaları:**

- **Çerçeve:** her şey sahnenin yerel çerçevesinde (`scene_local_enu_m`: metre, x doğu, y kuzey, z yukarı, bulutun başlangıcından); Gazebo, USD ve `scene.json` ile aynı. `labels.geojson` GeoJSON geometri türlerini yerel metreyle kullanır (RFC 7946'nın WGS84'ü değil); `orchados:frame` bunu söyler.
- **`trees.json`:** ağaç başına `index` (bulutun `tree_index`'i), `tree_id`, `slot_code`, `row` ve `place_in_row` (slot kodundan `S<sıra>-<yer>`, okunamazsa sıra yönüne dik konumdan, 2 m boşluk yeni sıra), `position_m` (sahnenin buluttan oturttuğu gövde tabanı), `inventory_position_m` (oturumun `trees.json`'u: üçgenleme; sentetik ve türetilmiş oturumda üreticinin konumu), `size_class` (türetilmişte), `trunk` (`diameter_m`, `height_m`, `measured`: varsayılan çapta `false`, `lean_deg`: ölçülmez, hep boş), `crown` (`diameter_m`, `height_m`, `kind`, `mesh`; az noktada boş), `lidar_crown` (oturumun `crown.json`'u varsa metrik başına değer, birim, belirsizlik).
- **`labels.geojson`:** `role` özelliğiyle `boundary`, `no_go`, `entry`, `row` (sıradaki ağaçlardan en küçük kareler doğrusu, uçları en dıştaki ağaçlarda; `tree_ids` sıralı), `surface` (oturumda `surfaces.geojson` varsa ondan, `source: session`; yoksa sınırın tamamı sahnenin tek sınıfıyla, `source: scene_default`), `tree` (nokta, `trunk_diameter_m`).
- **`cloud_labelled.ply`:** ikili little-endian; `float x, y, z` (yerel metre), varsa `float intensity`, `uchar class` (0 etiketsiz, 1 zemin, 2 gövde, 3 taç), `int tree_index` (`trees.json` indisi, yoksa -1). Kural `truth-labels-v1`: zemin yüzeyi sahne dışa aktarımındaki gibi buluttan yeniden kurulur; yüzeyden ±0,15 m zemin; üstünde, gövde yüksekliğine kadar ve oturtulan yarıçap + 0,10 m içinde gövde; taç yarıçapı + 0,25 m içinde taç. Elle etiketleme değildir.

**Gizlilik kuralları** (paket yazılırken uygulanır, `verify` yeniden tarar):

- Sahip kimliği hiçbir pakete girmez: JSON'da `owner*`, `phone`, `email`, `parcel_name`, `org_id`, `org_name`, `lead_user_id`, `crew_user_ids`, `user_id` dolu olamaz. Oturumun kök `session.json`'u (org ve personel kimlikleri) hiç kopyalanmaz.
- Veritabanı kimlikleri (`session_id`, `parcel_id`) `scene.json`'da, karnede ve `recording.json`'da `"withheld"` yazılır. Ağaç kimlikleri (`tree_id`, opak UUID) kalır: SDF link adlarında ve ağ dosyalarında geçer.
- `--georef` olmadan coğrafi koordinat yok: `lat`, `lon`, `latitude`, `longitude`, `origin_*` dolu olamaz, `georef` boş olmalı, her `.geojson` `orchados:frame` taşımalı, SDF ve USD'de `spherical_coordinates` ya da enlem ve boylam etiketi olamaz. `--georef` ile dışa aktarılmış sahne (`scene.georef` dolu; kesin güneş açıları da yeri verir) `--georef`'siz paketlenmez. `sensor/` yalnız `--georef` ile: ham GNSS, PPK yörüngesi ve MCAP doğası gereği koordinattır.
- `catalog.json`'un `scene_dir`'i derleme makinesinin yolu yerine `../world` olur.

**`verify`:** manifest şeması; her dosyanın varlığı, boyutu ve sha256'sı; listede olmayan dosya; `package_id`; parçaların yolları; `scene.json`'un gösterdiği ağlar ve karne; `world.sdf`, her model ve her senaryo dünyasındaki `model://` URI'lerinin `world/gazebo/models/` altında `model.config` ve `model.sdf`'i olan bir modele, göreli ağ URI'lerinin dosyaya çıkması; USD'nin `@…@` varlıkları; katalog şeması, `scene_id`, sayı, her senaryonun dosyası, dünyası ve içerik kimliği; doğru cevabın şeması ve bulutun nokta sayısı ve ağaç indisleri; gizlilik. Bir sorun bile çıkış kodu 1.

**Zip:** sıralı girdiler, sabit zaman damgası (1980-01-01), deflate; aynı girdiden aynı bayt. Paketler üzerine yazılmaz: dolu klasöre ya da var olan zip'e yazmak reddedilir.

## Açık noktalar

- Kamera jiroskop verisi (ince zaman eşleme) henüz sözleşmede yok.
