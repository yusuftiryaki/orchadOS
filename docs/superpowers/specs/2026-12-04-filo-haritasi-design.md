# Filo haritası ve robot kamerası: tasarım

Tarih: 4 Aralık 2026. Durum: sahip onayladı ("hepsini yapalım", 4 Aralık 2026). Bağlam: [robot-filo-platformu.md](../../robot-filo-platformu.md) §6 (merkez nöbetçi, istisnalar), [arayuzler.md](../../arayuzler.md) "Robot görev protokolü", robot köprüsü ([2026-12-02-robot-koprusu-design.md](2026-12-02-robot-koprusu-design.md)), filo planlayıcısı ([2026-12-03-filo-planlayici-design.md](2026-12-03-filo-planlayici-design.md)).

## 1. Amaç

Operasyon bütün robotları tek haritada izler: nerede oldukları, ne yaptıkları, hangisinin insana ihtiyacı olduğu. Kamerası olan robottan anlık fotoğraf, 360° fotoğraf ve canlı görüntü alınır. Bu ekran [robot-filo-platformu.md](../../robot-filo-platformu.md) §6'daki **merkez nöbetçinin** iş ekranıdır: önce istisna, sonra harita. Kamera nöbetçinin karar aracıdır ("belirsiz engel: kamerayla karar verir"); ayrıca filo çalışırken ekranı görsel olarak çekici kılar (biçilen alanın canlı boyanması, iz, 3D arazi).

**Hedefler**
- Tek ekranda bütün robotlar: konum, yön, görev durumu, batarya, konum kalitesi, son haber.
- İstisna listesi aciliyete göre; bir tıkla robota odaklanma ve komut.
- Biçilen alan haritada canlı boyanır; robotun arkasında solan iz.
- Kamera: istenince ön kamera fotoğrafı, robotun kendi durduğunda kendiliğinden fotoğraf, istenince canlı görüntü, istenince 360° fotoğraf.

**Hedef olmayanlar**
- Uzaktan sürüş (joystick). Ayrı iş; canlı görüntü onun ön koşulu.
- Sahibe canlı robot ya da kamera görüntüsü. Sahip yalnız hizmeti görür (platform kararı); bu ekran ve görüntüler yalnız `ops` ve `field_staff`.
- Canlı 360° yayın; sürekli (herkese açık) yayın; görüntü kaydı.
- Filo geçmişini oynatma (zaman çubuğu). Sonraki iş.
- Demo turuna filo ekranı. Sonraki iş (kayıtlı bir simülasyon koşusunun oynatılması olarak).

**Başarısızlık sayılır (çalışsa bile)**
- Kamera görüntüsünün sahibe ya da yetkisiz bir org'a sızması.
- Canlı görüntünün kimse izlemezken açık kalıp robotun mobil verisini yemesi.
- Kameranın ya da yayının robotun görev döngüsünü yavaşlatması ya da durdurması.

## 2. Bugün olan

- `robot_state`: robot başına son durum (`state` jsonb: `position` `lat`/`lon`/`fix`/`sigma_m`, `heading_deg`, `battery.soc`, `progress`, `work`, `errors`, `skipped`). RLS: org'un `ops` ve `field_staff`'ı okur.
- Robot başına özel Realtime kanalı `robot:<id>`: org'un ops'u dinler, yalnız robot gönderir (`20261202120000_robot_identity.sql` §5); merkezden robota mesaj `private.robot_broadcast` ile.
- `robot_track_chunk` (`[t, lat, lon, work]`), `robot_mission` (iş genişliği `work_width_m`, saha anlık görüntüsü), `robot_mission_command`, `station` (`location`, `charge_slots`).
- Web: talep sayfasında tek görevin canlı kartı ve haritası (`apps/web/src/components/robots/robot-live-card.tsx`, `robot-mission-map`, `use-robot-channel.ts`, `lib/robots/{data,protocol}.ts`), `/operasyon/robotlar` (liste), `/operasyon/plan` ve `/operasyon/plan/istasyonlar`. Arazi katmanları `components/map/terrain-layers.tsx`.
- maraba: ön kamera `camera/image_raw` (Pi'da `camera_ros`, simülatörde `sim_camera.py`), JPEG yardımcısı `robot_missions/camera.py`, 360° kamera SDK'ya küçük bir ara program (shim) üzerinden (`robot_kit/camera.py`, sahte shim `fake_camera_shim`); filo ajanı `robot_fleet_agent`.

## 3. Yaklaşımlar

**Harita verisi.** (a) Robot başına mevcut kanallar + sayfa açılışında sunucu okuması ve 30 sn'de bir tazeleme; (b) org çapında yeni bir filo kanalı; (c) Realtime Postgres Changes ile `robot_state` dinleme. **Seçilen (a):** altyapı hazır ve sınanmış; 100 robota kadar 100 kanal sorun değil; (b) robot kanalının güvenlik modelini değiştirir, (c) her durum yazımını veritabanından geçirip yayar ve ağırdır. 100 robotu aşınca (b) yeniden düşünülür.

**Canlı görüntü.** (a) Robot ile tarayıcı arasında doğrudan WebRTC, sinyalleşme robotun mevcut kanalı ve bir RPC üzerinden, NAT için STUN ve isteğe bağlı TURN; (b) medya sunucusu (MediaMTX ya da LiveKit) üzerinden; (c) MJPEG ya da sık fotoğraf akışı. **Seçilen (a):** bir robotu aynı anda bir kişi izler, medya sunucusuna gerek yok; işletilecek yeni sunucu yok; görüntü sunucumuzdan geçmez, kaydedilmez. Bedeli: mobil hatta (CGNAT) doğrudan bağlantı çoğu zaman kurulamaz, TURN gerekir. TURN için Cloudflare TURN anahtarı Edge Function sırrı olarak verilirse kısa ömürlü kimlik üretilir; verilmezse yalnız STUN ile denenir ve ekran "bağlantı kurulamadı, fotoğraf iste" der. (c) veri bütçesini en kötü kullanır, akıcı değil; (b) çok izleyici ve kayıt gerekince düşünülür.

**Kamera yeteneği.** (a) Robot `state` içinde kendi kamera yeteneğini bildirir; (b) `robot_model` yetenek profili. **Seçilen (a):** yetenek takılı donanıma bağlı (kit var mı, kamera çalışıyor mu); robot doğrusunu bilir; eski ajan alanı göndermez, düğmeler görünmez. Model profili ([robot-filo-platformu.md](../../robot-filo-platformu.md) §10.2) gelince ikisi birlikte kullanılabilir.

## 4. Filo haritası (`/operasyon/filo`)

### 4.1 Erişim ve yer
- Rota `/operasyon/filo`, `ops` ve `field_staff` (robot_state ile aynı). Operasyon gezinmesinde "Robotlar" ve "Plan" yanında "Filo".
- Veri sunucuda RLS'li okumalarla (yeni tablo yok); servis rolü kullanılmaz. Gerekirse yalnız okuma yapan bir RPC eklenebilir.

### 4.2 Yerleşim
```
┌──────────────┬──────────────────────────────────────┬─────────────┐
│ Dikkat (3)   │                                      │ MARABA-I sim│
│ ● Sınır dışı │        harita (uydu altlığı)          │ Çalışıyor   │
│ ● Sessiz 4dk │    ▲ robotlar (yön oku, renk durum)   │ %62 · bat %71│
│ ○ Fix float  │    ⌂ istasyonlar (dolu/boş yer)       │ RTK fixed   │
│──────────────│    ▒ biçilen alan canlı boyanır       │ [Duraklat]  │
│ Robotlar (7) │    ─ son 2 dk iz, solarak             │ [Fotoğraf]  │
│ ▲ MARABA-1   │                                      │ [Canlı]     │
│ ▲ MARABA-2   │  [Arazi] [Sığdır]                    │ [360°]      │
└──────────────┴──────────────────────────────────────┴─────────────┘
```
- Sol sütun: üstte **Dikkat** listesi (4.4), altında bütün robotlar (boştakiler dahil; durum, batarya, son haber), en altta istasyonlar (tür, yanaşmış/yer, doluysa "Dolu"). Tıklayınca harita robota ya da istasyona gider ve sağ panel açılır. Seçim URL'de (`?robot=<id>` ya da `?istasyon=<id>`; aynı anda biri).
- Sağ panel: robot adı ve modeli, görev durumu, ilerleme, batarya, konum kalitesi, son haber, görevin talep sayfasına bağlantı, görev komutları (bugünkü `ops_robot_command` yolu, canlı karttaki aynı düğmeler), kamera bölümü (§5). Mümkünse bugünkü canlı kartın parçaları yeniden kullanılır.
- Dar ekranda (saha personeli telefonda) harita üstte, listeler altta.
- Robot yoksa boş durum: "Henüz robot yok" ve `/operasyon/robotlar` bağlantısı.

### 4.3 Harita
- Altlık ve harita kütüphanesi öteki operasyon haritalarıyla aynı (MapLibre).
- **Robot işareti:** `heading_deg` yönünde ok; renk görev durumundan (çalışıyor, duraklatıldı, şarjda, boşta, başarısız); haber gelmeyen (bugünkü `isStale` eşiği) gri ve kesik çerçeveli; dış halkada batarya; küçük rozet konum kalitesi (`rtk_fixed` dışında görünür). Konum yoksa işaret çizilmez, listede "konum yok".
- **İstasyonlar:** `station.location`'da simge, şarj yeri sayısı ve şu an yanaşmış robot sayısı. İstasyona tıklayınca (ya da sol sütundaki **İstasyonlar** listesinden seçince) harita istasyona gider ve sağda istasyon paneli açılır (§4.5). Robot istasyonun üstündeyse tıklama robotu seçer.
- **Parseller:** açık görevi olan parsellerin saha sınırı belirgin, org'un öteki parselleri soluk.
- **Biçilen alan (canlı):** açık görevlerin iz noktalarından `work` doğru olan ardışık parçalar, görevin `work_width_m`'si kadar gerçek genişlikte (yakınlaştırmaya göre metreden piksele) yarı saydam boyanır. Sayfa açılışında görevin iz parçaları okunur; sonra canlı `state` konumları eklenir; 30 sn'de bir yeni iz parçaları okunur. Bu bir görselleştirmedir, `coverage-v1` sonucunun yerine geçmez.
- **İz:** robotun son 2 dakikalık yolu, eskidikçe solan çizgi.
- **Arazi:** "Arazi" düğmesi mevcut arazi katmanlarını açar (parselde arazi satırı varsa).
- **Sığdır:** bütün robotları ve istasyonları kadraja alır; açılışta da böyle.
- Hareket yumuşak: işaret yeni konuma kısa bir geçişle gider (`prefers-reduced-motion`'da geçiş yok).

### 4.4 Dikkat listesi
Kurallar saf bir modülde (`apps/web/src/lib/robots/fleet-alerts.ts`), birim testli. Sıra: önce kritik, sonra uyarı; aynı düzeyde en eski önce.

| Kural | Koşul | Düzey |
| --- | --- | --- |
| Sınır dışı | Görev `running`/`starting` ve konum görevin saha sınırının 2 m'den (ve `sigma_m`'den) fazla dışında | kritik |
| Hata | Son durumda `errors` boş değil | kritik |
| Sessiz | Açık görevi var ve `isStale` | kritik |
| Batarya kritik | `soc` < 0,15 ve görev `running` | kritik |
| Kendini duraklattı | `mission_state` `paused` ve görevin en son `pause`/`resume` komutu (yaşı ne olursa olsun) `pause` değil: hiç yok ya da en sonuncusu `resume` | uyarı |
| Komut ulaşmadı | Bugünkü `unreachedCommand` | uyarı |
| Batarya düşük | `soc` < 0,25 ve görev `running` | uyarı |
| Batarya hızlı düşüyor | Tarayıcının bu oturumda gördüğü durumlarda 10 dakikada 10 puandan fazla düşüş, görev `running` | uyarı |
| Konum kalitesi | `work` doğru ve 30 sn'den uzun süredir `fix` `rtk_fixed` değil | uyarı |
| Görev başarısız | `mission_state` `failed` ve görev hâlâ açık | uyarı |

Bir robotun birden çok kuralı tutabilir; listede robot başına bir satır, en ağır kural başta, ötekiler küçük etiket. Kamera geldikten sonra (§5) robotun kendiliğinden çektiği son fotoğrafın küçük resmi satırda görünür.

### 4.5 İstasyon paneli
Bir istasyonun şu anki durumu (6 Aralık 2026'da eklendi; yeni tablo yok, okumalar RLS'li):
- Ad, tür (depo, şarj istasyonu), doluysa "Dolu" rozeti; şarj yerleri "dolu 2/3"; depoda ilaç deposu var mı.
- **Yanaşmış:** `state.dock`'u bu istasyon olan robotlar (eski ajan `state.dock` bildirmiyorsa şarjdayken evinde sayılır); şarj oluyor ya da bekliyor, batarya.
- **Buraya geliyor:** açık görevinin `order.dock`'u bu istasyon olan robotlar: geçiş görevi yolda (rotada kalan km), iş görevi "işi bitince yanaşacak".
- **Planlı duraklar:** planın bu istasyondaki bitmemiş şarj, dolum ve gece bacakları (`plan_leg`, dün ve bugün), saatleriyle.
- **Evi burası:** evi bu istasyon olan robotlar, şu an burada mı.
- **Geçişle gelecek:** onaylı ya da yoldaki geçişi bu istasyona olan robotlar.
- Robot adı robotu seçer (robot paneli açılır). İstasyonun org'unun `ops`'una plan sayfası ve ilaç deposu varsa istasyon sayfası bağlantısı.
- Veri 30 sn'lik okumayla ve robotların canlı durumlarıyla yenilenir.

## 5. Kamera

### 5.1 Protokol eki (`orchados.robot/1`, şema numarası değişmez, geriye uyumlu)
`docs/arayuzler.md` ve ortak test vektörleri (`docs/robot-protocol/v1` ile maraba `ros2/src/robot_fleet_agent/protocol/v1`, `SHA256SUMS` dahil) iki repoda birebir aynı güncellenir.

- `state.camera` (isteğe bağlı): `{"front": bool, "live": bool, "pano360": bool}`, robotun şu an yapabildiği. Yoksa robotun kamerası yok sayılır.
- `camera_request` (merkez → robot): `request_id` (uuid), `kind` `front` | `pano360`. İsteyenin kimliği robota gitmez.
- `snapshot` (robot → merkez, RPC `robot_report_snapshot`): `snapshot_id` (robotun ürettiği uuid; tekrar gönderim zararsız), `request_id` (kendiliğinden çekimde `null`), `kind`, `reason` `requested` | `self_paused` | `error`, `sha256`, `bytes`, `width`, `height`, `taken_at`, `order_id` (yoksa `null`), `position`, `heading_deg` (`state`'teki gibi).
- `camera_result` (robot → merkez, RPC `robot_report_camera_result`): yalnız başarısızlıkta; `request_id`, `ok` false, `message` `camera_unavailable` | `camera_busy` (360° kamera kayıtta) | `too_soon` | `upload_failed`.
- `video_signal` (iki yön): `video_session_id`, `type` `offer` | `answer` | `ice` | `bye`, `sdp` ya da `candidate`. Tarayıcı teklif eder (yalnız alan, `recvonly`), robot cevaplar.
- `robot_fetch_order` cevabına isteğe bağlı `camera_requests` (60 sn'den genç, bekleyen istekler) eklenir: yayını kaçıran robot sonraki sorguda alır. Eski ajan alanı yok sayar.

### 5.2 Veritabanı (yeni migration'lar)
- `robot_camera_request`: `id`, `org_id`, `robot_id`, `kind`, `requested_by`, `requested_at`, `status` `pending` | `done` | `failed` | `expired`, `message`, `snapshot_id`. 60 sn içinde cevaplanmayan istek okunurken `expired` sayılır (ya da bir iş kapatır; uygulayıcının kararı).
- `robot_snapshot`: `id` (robotun `snapshot_id`'si), `org_id`, `robot_id`, `mission_id`, `request_id`, `kind`, `reason`, `sha256`, `bytes`, `width`, `height`, `taken_at`, `received_at`, `position` (geometry Point, 4326, boş olabilir), `heading_deg`, `storage_path`. Ekle-yalnız.
- `robot_video_session`: `id`, `org_id`, `robot_id`, `opened_by`, `opened_at`, `expires_at`, `closed_at`, `close_reason`.
- Hepsi `select private.attach_demo_guard(...)`; RLS ile okuma org'un `ops` ve `field_staff`'ı; doğrudan yazma yok. Erişim ya da kimlik vermedikleri için `attach_demo_account_guard` gerekmez.
- RPC'ler: `ops_robot_camera_request(p_robot_id, p_kind)` (ops ve field_staff; robot etkin olmalı; aynı robota 10 sn'de en çok bir istek, fazlası `too_soon`; `private.robot_broadcast(..., 'camera_request', ...)`); `robot_report_snapshot`, `robot_report_camera_result` (yalnız robotun kendi hesabı, robot RPC'lerinin bugünkü hata kodları ve kuralları); `ops_robot_video_signal(p_session_id, p_type, p_payload)` (yalnız oturumu açan kişi, oturum açık ve süresi dolmamış; robota `video_signal` yayını); `ops_robot_video_close(p_session_id)`. Her `public` fonksiyon önce `private.assert_not_demo()`.
- Denetim kaydı: fotoğraf isteği (`robot.camera_requested`), canlı görüntü açma ve kapama (`robot.video_opened`, `robot.video_closed`, süreyle).

### 5.3 Depolama
- Özel kova `robot-snapshots`; yol `<org_id>/<robot_id>/<sha256>.jpg` (içerik hash'iyle adresleme; var olan nesne değiştirilmez).
- Robot kendi hesabıyla yalnız kendi yoluna yükler (storage politikası); boyut sınırı ön kamera 512 KB, 360° 4 MB (kova sınırı 4 MB, RPC türe göre denetler); yalnız `image/jpeg`.
- Okuma: org'un `ops` ve `field_staff`'ı imzalı URL ile (RLS'li `select` politikası); sahip ve izleyici asla.
- **Saklama:** fotoğraflar 30 gün tutulur, sonra satır ve nesne silinir. Silme, repodaki mevcut saklama ve imha düzenini izler (`docs/hukuk/saklama-imha-politikasi.md` ve onu uygulayan iş; nesneler Storage API ile silinir, `storage.objects`'ten SQL ile değil). Canlı görüntü hiçbir yerde kaydedilmez.
- Kişisel veri: görüntüde insan olabilir. LLM'e ve AI worker'a gönderilmez. `docs/hukuk/kararlar.md`'ye bir takip işi (T) eklenir: robot kamerası (30 günlük fotoğraf, kaydedilmeyen canlı görüntü) aydınlatma metninde ve saklama politikasında avukat onayı bekler. Hukuk metinleri bu işte değiştirilmez.

### 5.4 Canlı görüntü
- Edge Function `robot-video` (`verify_jwt = true`, uzak import yok, demo claim'i her şeyden önce reddedilir):
  - `open` (ops ya da field_staff, robotun org'u): oturum açar, robotta açık başka oturum varsa onu `replaced` ile kapatır (robota `bye`), `{session_id, expires_at, ice_servers}` döner.
  - `ice` (robotun kendi hesabı, kendi açık oturumu için): `{ice_servers}`.
  - `ice_servers`: her zaman `stun:stun.cloudflare.com:3478`; `CF_TURN_KEY_ID` ve `CF_TURN_KEY_API_TOKEN` sırları varsa Cloudflare TURN'den oturum süresi kadar geçerli kısa ömürlü kimlik. Sırlar yoksa yalnız STUN; kod ve testler sırsız da çalışır.
- Oturum 5 dakika; ekranda "Devam" ile 5'er dakika uzar, en çok 30 dakika. Sekme gizlenince ya da panel kapanınca `bye` ve kapanış. Süre dolunca robot yayını keser.
- Robot: 640×360, en çok 15 kare/sn, hedef ~500 kbit/sn, VP8 (donanım H.264 sonra). Aynı anda tek oturum. Yayın ayrı süreçte ya da iş parçacığında; görev döngüsünü bekletmez; işlemci sıkışırsa kare hızı düşer.
- Tarayıcı: `RTCPeerConnection`, gelen ICE adaylarını robot kanalındaki `video_signal`'den oturum kimliğine göre süzer; 15 sn'de bağlantı kurulmazsa "Bağlantı kurulamadı" ve "Fotoğraf iste" önerisi.

### 5.5 360° fotoğraf
- Kit kamerasının shim'ine yeni komut `photo` → `{"file": <yol>}` ve dosyanın alınması; kayıttayken `camera_busy`. Sahte shim sentetik eşdikdörtgen (equirectangular) bir JPEG üretir.
- Gerçek shim (C++, SDK'ya karşı repo dışında derlenir) için kod yazılır ama donanımda denenmeden "doğrulanmadı" işaretli kalır.
- Web: 360° fotoğraf, gezide kullanılan panorama görüntüleyicisiyle açılır.

### 5.6 Kendiliğinden fotoğraf
Robot görevi kendisi duraklattığında (engel, takılma) ve yeni bir hata kodu çıktığında ön kameradan bir fotoğraf çekip gönderir (`reason` `self_paused` ya da `error`); aynı gerekçeyle 2 dakikada en çok bir. Dikkat listesinde ve panelde görünür.

### 5.7 Ekran
- Sağ panelde ve talep sayfasındaki canlı kartta "Kamera" bölümü, yalnız robotun son `state.camera`'sı bir şey söylüyorsa ve robot sessiz değilse: "Fotoğraf" (`front`), "360°" (`pano360`), "Canlı" (`live`).
- Son fotoğraflar: küçük resim, zaman, gerekçe; tıklayınca büyük (360° ise panorama görüntüleyicide).
- Canlı görüntü panelde açılır; tam ekran düğmesi; kalan süre ve "Devam".

## 6. Testler
- orchadOS: pgTAP (yetkiler: ops, field_staff, başka org'un ops'u, sahip, demo; idempotent `snapshot_id`; boyut ve tür sınırları; `too_soon`; süresi dolmuş oturuma sinyal; oturum değişiminde eski oturumun kapanması; storage politikaları), Vitest (dikkat kuralları, metre→piksel genişlik, iz birleştirme, sinyalleşme durum makinesi sahte `RTCPeerConnection` ile), entegrasyon (Edge Function `robot-video` sırlı ve sırsız; sahte robotla fotoğraf isteği → yükleme → panelde görünme), Playwright (`/operasyon/filo`: sahte robotlar haritada ve listede, dikkat listesine düşen sessiz robot, seçim ve komut, fotoğraf).
- Ortak test vektörleri: yeni mesajların örnekleri, iki repoda aynı.
- maraba: fotoğraf isteği ve sıklık sınırları, kendiliğinden fotoğraf, video oturum yöneticisi (birim); simülatörde süreç içi bir aiortc izleyicisinin sim kamerasından kare alması; sahte shim ile 360°.
- Sahte robot (`apps/web/tests/support/fake-robot.ts`) ve `fleet-sim`: `state.camera` ve sentetik fotoğraf yükleyebilir; canlı görüntü sahte robotta yok.

## 7. İş paketleri
- **A — Filo haritası (yalnız orchadOS web):** §4. Yeni tablo yok.
- **B — Kamera (orchadOS + maraba):** §5 ve §6'nın kamera kısmı. Kamera bölümü önce talep sayfasındaki canlı kartta.
- **C — Birleştirme (A ve B main'e girdikten sonra, küçük):** kamera bölümü filo panelinde, kendiliğinden fotoğrafın küçük resmi dikkat listesinde, `fleet-sim`'de `state.camera` ve sentetik fotoğraf.
- A ve B paralel yürür. Migration zaman damgası main'deki en yeniden sonra; birleşmeden önce main'e daha yeni bir migration girmişse dosya adı ileri alınır.

## 8. Açık kalanlar
- Gerçek mobil hatta TURN'süz bağlantı oranı ve TURN maliyeti; Cloudflare TURN anahtarı sahibin hesabıyla açılır.
- Pi'da VP8 yazılım kodlamasının işlemci yükü; gerekirse donanım H.264.
- Insta360 `photo` komutunun gerçek kamerada denenmesi.
- Avukat: robot kamerası için aydınlatma ve saklama (T kaydı).

## 9. Uygulama kararları (A, 4 Aralık 2026)

Tasarımın sustuğu yerlerde uygulayıcının kararları (`claude/filo-haritasi`):

- **Saha personelinin erişimi:** Operasyon bölümü bugüne kadar yalnız `ops`'a açıktı. Bölüm çerçevesi (`app/operasyon/layout.tsx`) artık `field_staff`'ı da alır ama menüde yalnız "Filo" gösterir; öteki her operasyon sayfası kendi `requireSection("operasyon")` denetimini korur (birim testi her `page.tsx`'i denetler). Komut düğmeleri yalnız robotun org'unda `ops` olana görünür (`ops_robot_command` zaten yalnız ops'a izin verir); talep sayfası bağlantısı da yalnız ops'a.
- **Liste:** Yalnız etkin robotlar (pasif robotun açık görevi olamaz).
- **İstasyondaki şarj sayısı:** Ana istasyonu o istasyon olan ve `mission_state` `charging` ya da `battery.supervisor` `CHARGING` olan robotlar.
- **Dikkat listesinde süre:** Kuralın kendi başlangıcı varsa o (sessiz: son haber; komut: istek zamanı; konum kalitesi: başlangıç), yoksa bu tarayıcının kuralı ilk gördüğü an. "Batarya düşük", "batarya kritik" varken ayrıca yazılmaz. "Kendini duraklattı" yalnız açık görevde; görevin en son `pause`/`resume` komutu `pause` ise (ops ya da planlayıcının, örneğin gece `planner_evening`, yaşı ne olursa olsun) kural susar (sahip kararı, 4 Aralık 2026: önceki "son 10 dakika" kuralı planlayıcının gece duraklatmasında bütün gece ve 10 dakikadan eski her ops duraklatmasında yanlış uyarı veriyordu). Bunun için açık her görevin en son `pause`/`resume` komutu yaşından bağımsız okunur. Konumsuz çalışan robot "RTK fixed değil" sayılır.
- **Boyama:** Kayıtlı iz parçaları ve canlı durumlar robotun saatiyle (`t`, `ts`) birleşir; canlı noktalardan son parçanın son noktasından eski olanlar atılır. 15 m'den ya da 60 sn'den büyük boşlukta boyama kesilir. `work_width_m` henüz yoksa (robot kabul etmeden) 1 m. Genişlik, MapLibre'nin 512 px'lik karolarına göre zoom 0 ve 24'teki piksel değerleri arasında 2 tabanlı üstel ara değerle verilir (her zoomda kesin).
- **İz:** Yalnız bu tarayıcının canlı aldığı konumlar, alış zamanıyla (iz parçaları yaklaşık 10 dakikada bir geldiği için son 2 dakikaya katkıları yok).
- **Harita yazısı:** Altlık stilinde yazı tipi (glyphs) olmadığı için haritada yazı katmanı yok; rozetler ve istasyon sayısı tuvalde çizilen simgelerdir; robot adları listede ve panelde.
- **Arazi:** Aynı anda tek parselin arazisi: seçili robotun açık görevinin parseli (sunucu eylemiyle `parcel_flow_field`); robot seçilmemişse ekran bunu söyler.
- **Yenileme:** `/operasyon/filo/veri` (rota, oturum sahibinin RLS'li okuması); sekme gizliyken okumaz. Parseller yalnız sayfa açılışında okunur.
- **Kamera yuvası:** `FleetRobotPanel`'in `cameraSlot` özelliği (robot, son durum, sessiz mi); C paketi kamera bloğunu buraya bağlar. Dikkat satırındaki küçük resim de C'de.
- **Dar ekran:** Harita, sonra panel, sonra listeler.
- **Altlık (sahip kararı, 4 Aralık 2026):** Varsayılan uydu (`satelliteStyle`, gezideki uydu görüntüsüyle aynı kaynak ve vekil); "Uydu" düğmesi sokak haritasına (OSM, öteki operasyon haritalarıyla aynı) geçirir. Seçim bu tarayıcıda hatırlanır (`localStorage`, `orchados.fleet.basemap`); depolama yoksa varsayılan kalır. Geçişte harita aynı görünümde yeniden kurulur.
- **Akıcılık ve bellek:** İşaret yalnız hedef konumu değişince kayar (aynı konumla yeniden çizim geçişi baştan başlatmaz); hareket yokken kare döngüsü çalışmaz. Canlı boyama noktaları en sık saniyede bir eklenir; kayıtlı iz parçası gelince onun kapsadığı canlı noktalar, kapanan görevler ve listeden çıkan robotlar atılır. Kayıtlı iz ve canlı kuyruk iki ayrı harita kaynağıdır.
- **İz parçalarının sırası:** Robotun giden kutusu N'yi N+1'den sonra teslim edebilir. Tarayıcı aldığı parçaları görev başına tutar; sonraki okuma kesintisiz en yüksek sıradan (bütün küçükleri alınmış en büyük `chunk_seq`) ister ve üstünde elindekileri adlandırır; tekrar gelen parça atılır, noktalar zamana göre sıralanır; zamanın geri gittiği adım da boşluk sayılır.

### Uygulama kararları (C, 4 Aralık 2026)

`claude/filo-kamera`:

- **Ortak kanal:** `useFleetChannels` artık B'nin `robot-channel-hub.ts`'ini kullanır: tarayıcıda robot konusu başına tek abonelik, dinleyici sayısıyla; filo ekranı ve kamera bölümü birbirinin olayını düşürmez, biri ayrılınca öteki kapanmaz. Hub her robot için oturumu ayrıca okur (A'da istemci başına bir kez); 100 robotta yerel bir okuma, sorun değil.
- **Kamera bölümü:** `FleetScreen` panelin `cameraSlot`'una `RobotCamera`'yı robot kimliğiyle anahtarlı takar (başka robota geçince istek, büyük görünüm ve canlı görüntü taşınmaz); açık görev kimliği "bu görevde" işareti için verilir. Bölüm boşken yuva gizlenir (`:empty`).
- **Küçük resmin penceresi:** sunucunun saatiyle (`received_at`): uyarının başlangıcı ile şimdiden 10 dakika öncesinin erkeni. Robotun saati yanlış olabilir; uyarının başlangıcı çoğu kuralda bu tarayıcının kuralı ilk gördüğü an olduğundan sayfa yenilenince 10 dakika kuralı devreye girer. Satırdaki uyarının başlangıcı en eski kuralınki.
- **Okuma:** tarayıcı 30 sn'lik okumada dikkat listesindeki robotları ve uyarı başlangıçlarını gönderir (`alerts=<robot>:<ms>,…`, en çok 100); sunucu bunların en yeni `self_paused`/`error` fotoğrafını RLS'li okur. Listeye yeni giren robot hemen bir okuma ister (en sık 5 sn'de bir; sıra bekleyen istek artık düşmez, bekler). İlk sayfa çiziminde küçük resim yok, ilk erken okumayla gelir.
- **İmzalı adres tarayıcıda:** B'deki gibi kullanıcının oturumuyla (`createSignedUrls`, 10 dk); adres yaşadıkça tutulur, bitmesine 2 dk kala yenilenir, böylece her 30 sn'lik okumada resim yeniden inmez.
- **Büyük görünüm:** B'nin diyaloğu ortak bileşen oldu (`RobotSnapshotDialog`); 360° panorama görüntüleyicide.
- **fleet-sim `--camera`:** sahte robot hiç kendini duraklatmıyordu; bayrakla her görev yolun %40'ında bir kez komutsuz duraklar (1 dk, `--fast`'te 2 sn) ve kendiliğinden fotoğraf gönderir (gerekçe başına 2 dakikada en çok bir), sonra kendisi sürer; araya gelen `pause` komutu bunu ops duraklatmasına çevirir. Bayraksız davranış aynı.
