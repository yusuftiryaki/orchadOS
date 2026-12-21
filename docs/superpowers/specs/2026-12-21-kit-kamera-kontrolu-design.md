# Kitin 360° kamerasını kaydedicinin sürmesi ve videonun SSD'ye aktarılması

Tarih: 21 Aralık 2026. Durum: taslak (sahibin onayını bekliyor). Kurucu denetimi yapıldı.

## Neden

Bugün kitte kamerayı hiçbir bilgisayar sürmüyor. Ekip kaydı kameranın düğmesiyle başlatıp durduruyor. Saat eşlemesi için taramanın başında ve sonunda telefondaki QR kodu kameraya okutuluyor ([tarama-kiti.md](../../tarama-kiti.md) "Zaman senkronizasyonu", [arayuzler.md](../../arayuzler.md) "QR saat kodu"). Video ofiste kartın kopyalanmasıyla oturuma ekleniyor.

Sahip (21 Aralık 2026): kamera Pi'a kabloyla bağlı olacak, kit kaydedicisi onu sürecek. **QR okutma ve elle başlatıp durdurma kalkacak.** Videonun SSD'ye alınması da uygulamadan başlatılacak: "Kayıtları aktar" denince başlayacak, kamerayı dosya aktarım kipine ekip elle alacak.

## 21 Aralık 2026 ölçümleri (kitin Pi'ı, Insta360 X4 Air, yazılım v1.2.12)

- **Bağlantı:** Yeni kabloyla kamera USB 3 hızında (5000 Mbit/s) bağlanıyor, hata yok. Kamera bağlanınca ekranında üç kip soruyor: **dosya aktarımı** (USB bellek, `2e1a:1005`, kart exFAT), **Android ile kontrol** (`2e1a:0002`, üreticiye özel arayüz, Camera SDK bununla konuşur) ve ters şarj.
- **SDK:** Camera SDK 2.1.8'in aarch64 paketi (`gcc-arm-11.2`) Pi'ın Ubuntu 24.04'ünde derleniyor ve çalışıyor. Aygıt düğümü yalnız root'a açık, udev kuralı gerekiyor.
- **Komutlar:** Bağlanma ~0,5 sn, durum sorgusu ~40 ms, saat ayarı (`SyncLocalTimeToCamera`) ~30 ms, kaydı başlatma ~80 ms, durdurma ~1,1 sn. İlk kare başlatma komutundan ~1,27 sn sonra geliyor.
- **Kip tuzağı:** Yalnız `SetVideoCaptureParams(8K30)` ile başlatılan ilk kayıt **tek lensli düz bir MP4** çıktı (3840×2160), çünkü kamera tek lens kipindeydi. `SetActiveSensor(SENSOR_DEVICE_ALL)` + `SetVideoSubMode(VIDEO_NORMAL)` + çözünürlük `7680_3840_30` (sabit `RES_3840_3840P30`, 167) ile doğru `.insv` çıktı: iki HEVC akışı (3840×3840) + AAC, ~159 Mbit/s.
- **Saat:** `GetCameraMediaTime()` (ms) kameranın iç sayacıdır ve **`.insv`'nin meta verisindeki zamanlarla aynı saattir**: InsMetaData SDK'nın verdiği ilk zaman damgası ve 1 kHz'lik jiroskop ile pozlama kayıtları bu saatte, µs biriminde. 20 sn'lik denemede gidiş-dönüşü kısa çiftlerle kurulan doğru Pi saatine ~3 ms rms artıkla uydu (kayma −11 ppm). Doğrulama: bu eşlemeyle hesaplanan son karenin bitişi durdurma komutuyla 1 ms içinde çakıştı. Çiftlerin gidiş-dönüşü 5–30 ms.
- **Kip hafızası:** Kamera açıkken kablo çıkarılıp takılınca (17.14) kamera sormadan, 11 sn içinde yine kontrol kipinde (`0002`) bağlandı: son seçilen kip hatırlanıyor. Kayıt sürerken çıkarıp takma ve kameranın kapanıp açılması henüz denenmedi.
- **Silme:** SDK'nın `DeleteCameraFile`'ı kontrol kipinde çalışıyor (üç deneme kaydı ve `.lrv`'leri bununla silindi; `GetCameraFilesList` sonra onları göstermedi).
- **Dosya indirme:** Kontrol kipinde SDK'yla indirme ~14 MB/s; dosya aktarım kipinde karttan okuma ~67 MB/s. Bir ziyaretin videosu 110–130 GB (aktarım kipinde okuma ~30 dk; kopyalama, SHA-256 ve doğrulama için yeniden okumayla 30–60 dk tahmin, kitte ölçülecek).
- **Güç:** Pi'ı besleyen powerbank 14 Aralık'ta 1 sa 20 dk dayandı.

## Hedefler

1. Oturum başlayınca kaydedici kamerayı 360° 8K 30 fps kayda alır, oturum bitince durdurur. Ekip kameraya dokunmaz.
2. Kayıt boyunca Pi saati (GPS'e kilitli) ile kameranın iç saati arasındaki çiftler oturum klasörüne yazılır. İşleme hattı videonun saatini bu çiftlerden ve dosyanın içindeki zamanlardan bulur; QR gerekmez.
3. **Kamera yoksa QR'a düşülür** (sahip): ön kontrolde kamera maddesi geçmezse ekip onu atlar ve bugünkü QR akışı çalışır.
4. Uygulamadan "Kayıtları aktar": kaydedici, kendi kaydettiği oturumların videolarını karttan SSD'deki oturum klasörüne kopyalar ve doğrular. Ardından o videoları karttan siler (sahip: seçenek c).

## Hedef olmayanlar

- Canlı görüntü, fotoğraf, jiroskopla ince eşleme (sonraki iş; bu tasarım onun için gereken veriyi taşır).
- Videonun kontrol kipinde SDK üzerinden çekilmesi (14 MB/s, bir ziyaret ~2,5 saat).
- Robot (maraba) tarafı. maraba'nın `kit_camera_shim`'i yalnız deneme aracı olarak kullanıldı; bu iş ona bağlanmaz.
- Kamera kalıcı ayarlarının (çözünürlük dışında) yönetimi: pozlama, renk vb. kameranın varsayılanında kalır.

## Olmaması gerekenler

- USB ya da BLE koptu diye kaydın durması. SDK'da `EnableAutoStopRecordAfterDisconnet(false)`; kablo çıkarsa kamera kaydetmeye devam eder.
- Bir videonun SSD'deki kopyası doğrulanmadan karttan silinmesi.
- Hiçbir oturuma ait olmayan bir dosyaya dokunulması (oturum dışında çekilmiş videolar). Silme listesi yalnız bir oturuma bağlanmış dosyalardan oluşur: kaydedicinin başlattıkları ve QR'a düşülen oturumlarda elle çekilip zamanından o oturuma bağlananlar (§5).
- SDK'nın çökmesinin LiDAR ya da GNSS kaydını düşürmesi.
- Kayıt sürerken aktarımın başlaması.

## Yollar

- **A. Kaydedici kamerayı ayrı bir yardımcı programla sürer (seçildi, sahip 21 Aralık 2026).** SDK'yla konuşan küçük bir C++ programı, kaydedici (Python) onu alt süreç olarak çalıştırır ve satır satır JSON ile konuşur. SDK çökerse yalnız yardımcı düşer, kaydedici onu yeniden başlatır.
- **B. A + video oturum bitince kontrol kipinde kendiliğinden Pi'a çekilir.** 14 MB/s ile bir ziyaret ~2,5 saat; kitin sahada o kadar açık kalması gerekir. Seçilmedi. Yerine sahip, dosya aktarım kipinde uygulamadan başlatılan aktarımı istedi (aşağıda).
- **C. Yalnız başlat/durdur, kaba zaman, inceltmeyi jiroskop yapar.** Saat çiftleri ek maliyetsiz ~3 ms veriyor; daha zayıf ve daha karmaşık. Seçilmedi.
- SDK'yı Python'a bağlamak (pybind11 ya da ctypes) düşünüldü: SDK C++ sınıfları sunuyor ve bir çökme kaydedici sürecini düşürürdü. Seçilmedi.

## Tasarım

### 1. Yardımcı program `orchados-camera`

- Kaynak `services/kit-recorder/native/camera/` (C++14). SDK repoya girmez. `setup/install.sh` SDK'yı ayarlardaki klasörden (varsayılan `/opt/orchados/insta360-camera-sdk`) bulursa derler ve kurar; bulamazsa kamera özelliği kapalı kalır ve kaydedici kamera yokmuş gibi çalışır.
- Kurulum, `2e1a:0002` için bir udev kuralı ekler: kaydedicinin kullanıcısına okuma ve yazma izni, `sudo`'suz.
- Protokol: stdin'den bir JSON istek satırı (`{"id", "cmd", ...}`), stdout'tan bir cevap satırı (`{"id", "ok", "data"|"error"}`) ve istenmeden gelen olay satırları (`{"event": ...}`). Komutlar:
  - `connect`: model, seri no, yazılım sürümü.
  - `status`: kayıtta mı, pil yüzdesi, şarja bağlı mı, kart durumu, boş bayt.
  - `prepare`: `SetActiveSensor(ALL)`, `SetVideoSubMode(VIDEO_NORMAL)`, `SetVideoCaptureParams(7680_3840_30)`. Çözünürlük adla ve kameranın `GetSupportedVideoResolutions` listesinden seçilir; yoksa hata.
  - `sync_time`: `SyncLocalTimeToCamera(utc_s, tz_offset_s)`, Pi'ın yerel saat dilimiyle (dosya adları yerel saatle çıkar).
  - `start`, `stop` (cevap: kameradaki dosya yolları, bütün parçalar), `media_time`, `delete` (yol listesi), `list`.
  - Olaylar: `capture_stopped`, `temperature_high`, `storage_full`, `battery_low`, `disconnected`.
- Yardımcı yalnız kontrol kipinde (`0002`) çalışır. Dosya aktarım kipi kaydedicinin kendi işidir (§5).

### 2. Kaydedicide kamera bölümü

- Yeni modül (`camera.py`). Yardımcıyı yönetir, 2 sn'de bir USB'de kamerayı arar (`2e1a:0002` kontrol, `2e1a:1005` aktarım) ve kamera durumunu tutar.
  - `camera_state`: 0 yok, 1 kontrol kipinde hazır, 2 kontrol kipinde kayıtta, 3 dosya aktarım kipinde, 4 hata (yardımcı açılamadı ya da SDK yok).
- **Ön kontrolde yeni madde `camera` (bit5).** Atlanabilir; atlanabilir maske `0x07`'den `0x27`'ye çıkar. Geçme koşulu:
  - kamera kontrol kipinde bağlı;
  - kart durumu iyi ve boş alan ≥ 140 GB (ayar, `[camera] min_free_gb`; bir ziyaret ~108–132 GB);
  - pil ≥ %30 ya da şarja bağlı;
  - kamera kayıtta değil.
- **`start_session`:** Bütün maddeler geçtiyse ve kamera atlanmadıysa sıra şöyle: `prepare` → `sync_time` → `start`. (Son incelemeden sonra, 21 Aralık 2026: `prepare` kamera boştayken önceden yapılır, bağlanınca ve her kayıttan sonra; `start_session` yalnız `sync_time` → `start`'ı gönderir. Hazırlanmamış kamera ön kontrolden geçmez. Ayrıntı [arayuzler.md](../../arayuzler.md) "Kamera".) Biri başarısız olursa oturum açılmaz, sonuç `precheck_failed` (10) olur ve `precheck_fail`'de kamera biti kalkık durur. Ekip kamerayı atlayıp yeniden başlatırsa oturum kamerasız açılır (QR'a düşüş). Başarılı başlatma 3 sn'lik uygulama bekleyişine sığar (ölçülen toplam ~0,2 sn; bağlantı açık tutulur).
- **Kayıt sırasında:**
  - Saniyede bir `media_time` çifti `video/camera_clock.csv`'ye eklenir. Satır her yazılır, güç kesilse de kalır.
  - 5 sn'de bir `status` alınır.
  - Kablo koparsa kayıt kamerada sürer; dönünce çiftler devam eder, kopukluk olay olarak yazılır.
  - Kamera kendisi durursa yeni uyarı biti `camera` (`alerts` bit7) kalkar ve `events.csv`'ye `camera_stopped` yazılır: ısınma, kart dolu, pil biti ya da `capture_stopped`. Kaydedici kaydı kendiliğinden yeniden başlatmaz; ekip oturumu durdurup yenisini açar.
- **`stop_session`:** `stop` çağrılır. Dönen dosya yolları ve kayıt özeti `video/camera_record.json`'a yazılır. Kamera yoksa ya da cevap vermezse oturum yine kapanır; kamera kaydetmeye devam eder (otomatik durma kapalı).
- **Durdurulamayan kayıt (benim kararım):** Kaydedici oturumu `video/camera_pending.json`'a yazar (oturum kimliği, başlatma zamanı, kameranın seri no'su). Kamera kontrol kipinde yeniden göründüğünde kayıttaysa ve açık oturum yoksa kaydedici `stop` ile durdurur, dönen dosyaları `camera_record.json`'a yazar (`late_stop: true`, gerçek durdurma zamanı) ve `camera_pending.json`'u kaldırır. `camera_record.json` dosyalar bilindiğinde bir kez yazılır, sonra değişmez. Uygulama durumdaki `camera_state` = kayıtta ve oturum yok bilgisini "Kamera hâlâ kaydediyor" diye gösterir; kablo takılınca kaydedicinin durduracağını, takılamıyorsa ekibin kamerayı elle durdurmasını söyler. Elle durdurulan kaydın dosyası, aynı seri no'lu kameradaki `list` çıktısında başlatma zamanından sonraki ilk `VID_` dosyası olarak bulunur (dosya adları kameranın Pi'dan ayarlanmış yerel saatini taşır).

### 3. Oturum klasöründe yeni dosyalar ([arayuzler.md](../../arayuzler.md) önce güncellenir)

**Klasör seçimi (benim kararım).** İkisi de `video/` altına yazılır: hat zaten bu klasörden okuyor ve aktarılan video da buraya gelir. `camera/` klasörü kamera kartı düzeninin (`camera-card`) yeridir, çakışmasın diye kullanılmaz.

**`video/camera_clock.csv`.** Başlık: `gps_time_ns,mono_us,rtt_us,media_ms`.
- `gps_time_ns`: sorgunun gidiş ve dönüşünün ortasındaki Pi zamanı.
- `media_ms`: kameranın cevabı.
- Saat kilitli değilse `gps_time_ns` boş kalır; `mono_us` her zaman dolar.

**`video/camera_record.json`** (`schema: orchados.kit_camera/1`):
- `session_id`
- `camera`: `model`, `serial`, `firmware`
- `settings`: `resolution`, `lens: "pano"`
- `start_command_gps_ns`, `stop_command_gps_ns`
- `files`: kameradaki yollar, sırayla
- `events`: kopma, ısınma vb.
- `clock_state_at_start`
- `stop_failed`: bool

Aktarım sonrası (§5) aynı klasöre `video/transfer.json` eklenir; `camera_record.json` değişmez.

### 4. İşleme hattında saat: yöntem `camera_clock`

- `video/camera_clock.csv` varsa ve `.insv`'nin meta verisi okunabiliyorsa (`native/ins_meta_dump`, işleme makinesinde zaten kurulu SDK ile), hat QR aramaz:
  1. Çiftlerden gidiş-dönüşü kısa olanlar seçilir (en kısa %30'luk dilim, benim kararım; eşik parametre). Bunlardan `gps = a + b·media` doğrusu kurulur.
  2. Videonun ilk karesi `first_timestamp` (µs → ms) ile bu doğruya oturtulur.
  3. Sonuç bugünkü `ClockModel`'e (`offset_ns`, `drift_ppm`) çevrilir; `method: camera_clock`, artık rms ve çift sayısı da yazılır.
- Birden çok parça (benim kararım): tek saat modeli kalır (`offset_ns`, `drift_ppm`); `ClockModel`'e yalnız isteğe bağlı bir alan eklenir: `part_starts_camera_s` (parça yolu → zaman çizgisindeki başlangıcı). QR oturumlarında boş kalır ve hat bugünkü gibi parçaları arka arkaya dizer. `camera_clock` yönteminde parçaların zaman çizgisindeki yeri dosya adı sırasıyla arka arkaya dizilerek değil, her parçanın kendi `first_timestamp`'inden kurulur (`camera_s` = parçanın ilk damgası − ilk parçanın ilk damgası + kare zamanı). Böylece parçalar arasında boşluk varsa da doğru kalır; arka arkaya dizmeyle 50 ms'den büyük fark çıkarsa uyarı yazılır.
- Çift yoksa, saat kilitli değilken alınmışsa ya da meta veri okunamazsa bugünkü QR yolu çalışır. QR de yoksa bugünkü hata.
- QR okumaları da varsa (ikisi birden), iki yöntem karşılaştırılır; fark > 50 ms ise uyarı verilir (`sync.camera_qr_max_diff_ms`).
- `first_timestamp`'in ilk karenin zamanı olduğu bir kez gerçek kayıtla doğrulanır (§7). Ölçümde durdurmayla çakışma bunu destekliyor ama kanıtlamıyor.

### 5. "Kayıtları aktar"

Yeni BLE komutu `transfer_video` (op `0x04`, argümansız). Kayıt sürerken `already_recording` döner.

Akış (kaydedicide `transfer_state`):

1. **`waiting_mode`.** Komut alındı; uygulama "Kamerada USB kipi olarak *Dosya aktarımı*'nı seçin" der. Kamera son seçilen kipi hatırladığı için (yukarıda "Kip hafızası") kabloyu çıkarıp takmak kipi sordurmaz; ekip kipi kameranın ekranından değiştirir.
2. Kaydedici kartı (`2e1a:1005`, exFAT) **salt okunur** bağlar.
3. **`copying`.** SSD'deki oturumlar taranır. `camera_record.json`'da dosyası olan ve `transfer.json`'u o dosyalar için doğrulanmış olmayan her oturumun dosyaları karttan `sessions/<id>/video/<ad>`'a kopyalanır. Kopyalarken SHA-256 hesaplanır.
   - **Elle çekilen videolar (sahip, 21 Aralık 2026: kaydedici bunları da tanır).** Kamerasız (kamera maddesi atlanmış) bir oturumda video elle çekildiyse kaydedici onun adını bilmez. Aktarım, karttaki `VID_*` dosyalarından hiçbir oturuma bağlı olmayanları oturumların zamanıyla eşler: dosya adındaki başlangıç zamanı (kameranın yerel saati) bir oturumun `start` ve `stop` zamanları arasında ya da başlangıçtan en çok 5 dk önce ise o oturumun videosudur (en yakın başlangıç kazanır). Bu oturumlarda `video/camera_record.json` yazılır, `source: "manual"`, eşlemenin dayanağıyla (dosya zamanı, oturum aralığı, kameranın saati en son ne zaman Pi'dan ayarlandı). Kamera saati Pi'dan hiç ayarlanmamışsa (kaydedicinin kaydında o seri no'lu kamera için `sync_time` yok) eşleme yapılmaz ve dosya bırakılır. Oturum dışındaki dosyalara dokunulmaz.
   - Aynı parçanın devamları (`_00_002`, `_00_003`, ilk parçayla aynı zaman öneki) birlikte gider.
4. **`verifying`.** SSD'deki kopya baştan okunup yeniden hash'lenir. Eşitse dosya doğrulanmış sayılır ve `transfer.json`'a yazılır: ad, bayt, sha256, zaman.
5. **`done`.** Kart ayrılır. Uygulama "Kamerayı yeniden *Android ile kontrol* kipine alın" der.
6. **Silme (benim kararım).** Kamera kontrol kipine döndüğünde kaydedici, doğrulanmış dosyaları (ve aynı adın `.lrv`'sini) yardımcıyla `delete` eder. Sonucu `transfer.json`'a `deleted_at` olarak işler. Gerekçe: Linux'un exFAT'a yazması kart çekilirse kartı bozabilir; kameranın kendi dosya dizinini de kamera tutar. Silme yapılamadıysa (kamera dönmedi) sıra kalır ve bir sonraki bağlanışta yapılır. Ön kontrolün boş alan maddesi bunu zaten yakalar.

Diğer kurallar:
- Yalnız `.insv` (ve kaydedicinin dosya listesindeki her şey) kopyalanır. `.lrv` önizleme ve `MISC/` yan dosyaları (`.pb`) kopyalanmaz (benim kararım; ingest'in `camera-card` düzeni de `.lrv`'yi almıyor). Kaydedicinin listesindeki bir video silinirken `.lrv`'si de silinir; `.pb` kameranın işidir.
- Kopyalama sırasında kablo çekilirse yarım dosya silinir, durum `error` olur. Komut yeniden verilince kalan dosyalardan devam edilir (doğrulanmış dosyalar atlanır).
- SSD'de yer yoksa (boş alan − kopyalanacak < 20 GiB) aktarım başlamaz: `sd_full`.

Durum mesajına eklenen alanlar (77 baytın sonuna; ofsetler uygulamada kesinleşir):
- `camera_state` (u8)
- `camera_battery_pct` (u8, bilinmiyorsa 255)
- `camera_free_gib` (u16)
- `transfer_state` (u8): 0 yok, 1 `waiting_mode`, 2 `copying`, 3 `verifying`, 4 `done`, 5 `error`
- `transfer_error` (u8)
- `transfer_done_mib`, `transfer_total_mib` (u32)
- `pending_delete` (u16, silinmeyi bekleyen dosya sayısı)

### 6. Saha uygulaması

- **Ön kontrol:** "Kamera" satırı (kontrol kipinde mi, kart boş alanı, pil). Geçmezse atlama düğmesi; atlanırsa ekrana "QR ile eşlenecek" yazılır.
- **Saat kilitsizken (benim kararım):** `clock` maddesi atlandıysa kamera yine kaydı başlatır ama QR akışı da gösterilir; çünkü kilitsiz saatle `camera_clock.csv`'nin `gps_time_ns`'i boş kalır ve hat QR'a düşer. Saat oturum ortasında kilit kaybederse sorun yok: uyum yalnız kilitli satırlarla kurulur.
- **Kayıt:** Kamera atlanmadıysa ve saat kilitliyse QR ekranları hiç gösterilmez; `session_start` olayına `data.camera = "kit"` yazılır. Atlandıysa bugünkü QR akışı aynen çalışır (`data.camera = "qr"`).
- Kayıt sırasında `camera` uyarısında ses ve bant, diğer uyarılarla aynı kurallarla.
- **"Kayıtları aktar":** Kaydedici bağlıyken ve kayıt yokken görünür. Adım adım yönerge, ilerleme çubuğu (MiB ve tahmini süre) ve bitince "kontrol kipine alın" hatırlatması gösterir. Pi'ın beslemesi hakkında bir uyarı satırı da olur: aktarım 30–60 dk sürer, şarja takılıyken yapılması önerilir.
- Kameranın seri numarası `video/camera_record.json`'da durur; BLE'ye eklenmez, `visit_log`'un `equipment.camera_serial`'ı bugünkü gibi kalır (planda değişti: durum mesajı seri no taşımıyor).

### 7. Doğrulama

- **Birim testleri:** Yardımcı protokolü (sahte yardımcıyla), ön kontrol ve başlatma sırası, kopma ve kamera durması, aktarım durum makinesi (sahte kart klasörü, yarım kopya, yeniden deneme, silme sırası), hattın `camera_clock` uyumu (sentetik çiftler ve meta veri), QR'a düşüş.
- **Pi'da gerçek kamerayla:** 10 dk'lık bir oturum. Ardından aktarım, silme, hat. `camera_clock` sonucu QR'la birlikte kaydedilmiş bir oturumda QR yöntemiyle karşılaştırılır (≤ 50 ms beklenir); ilk kare damgası bu karşılaştırmayla kesinleşir.
- **Uzun kayıt:** Kameranın parçalara böldüğü uzun kayıtta (14 Aralık'ta 30 dk'lık parçalar görüldü) `stop`'un bütün parçaları verdiği denetlenir.

## Kısıtlar

- SDK repoya girmez; Pi'a elle kopyalanır (aarch64 `gcc-arm-11.2` paketi).
- Kamera kipini ekip seçer (kamera ekranı). Kaydedici kipi değiştiremez; yalnız görür ve yönlendirir.
- Kamera kayıt sırasında dışarıdan beslenmeli (kit sipariş listesi 3.4). Bu tasarım beslemeyi değiştirmez, ön kontrol pil ve şarjı yalnızca gösterir.

## Kurucuya kalanlar

- Durum mesajı ofsetleri, yeni sonuç kodları ve `events.csv`'nin yeni olay adları (sözleşmeye önce yazılır).
- Uygulama metinleri ve ekran yerleşimi.
- Yardımcı programın yeniden başlatma bekleme süreleri (LiDAR kayıt sürecindeki 2→60 sn kuralı örnek alınabilir).
