# Robot köprüsü: orchadOS ile robot arasında görev, durum ve kapsama (tasarım)

2 Aralık 2026 · Yusuf (sahip kararları) · Claude (tasarım)

## 1. Amaç ve neden

orchadOS'ta ot biçme hizmeti (İP15) talepten iş kaydına kadar işliyor, ama robotla hiçbir bağı yok. İşi operasyon elle planlıyor ve kapatıyor; kanıt yalnız öncesi ve sonrası fotoğrafı. maraba'da ise görev katmanı hazır: saha dosyası (`site.geojson`), görev tipleri, `mission_runner` (`~/start`, `~/pause`, `~/resume`, `~/abort`, `~/status`), şarjdan sonra kaldığı yerden devam ve kapsama ölçümü (`maraba/docs/missions.md`). Eksik olan, ikisini bağlayan köprü.

Bu köprü, robot filo platformunun ([robot-filo-platformu.md](../../robot-filo-platformu.md)) ilk aşamasıdır (§12, "Tek robot, gerçek iş"). Bu tasarımda o aşamanın simülasyondaki hali yapılır. Burada kurulan mesaj şeması ileride her robot modelinin (Unitree adaptörü, yerel üreticiler) girdiği kapı olur.

**Sahip kararları (2 Aralık 2026):**

1. İlk hedef simülasyon: köprü gerçek robot yerine maraba simülatörüne karşı uçtan uca çalışır. Gerçek MARABA-I ile sahada çalışma ayrı ve sonraki adımdır.
2. Mimari karma (C) ve yalnız Supabase ile:
   - Mesaj şeması taşıyıcıdan bağımsızdır. Yapı VDA 5050'den alınır: sipariş, durum, anlık komut.
   - Kalıcı şeyler (görevi almak, olaylar, iz, sonuç) Supabase RPC'leriyle gider.
   - Anlık şeyler (duraklat, devam, iptal komutları ve canlı durum) Supabase Realtime'la gider.
   - Ölçek gelince canlı kanal aynı mesajlarla MQTT'ye taşınır.
   - Gerekçe: yeni altyapı, hesap ya da servis gerekmez. Ücretsiz katman simülasyona ve ilk robotlara yeter: Realtime 200 bağlantı, ayda 2 milyon mesaj.
3. Robot ajanı maraba reposunda ayrı bir ROS 2 paketidir. `mission_runner`'ı değiştirmez, servislerini kullanır.
4. İki repo ortak test vektörleriyle ayrı ayrı sınanır, kit-soketi'ndeki gibi. Gerçek uçtan uca deneme maraba simülatörü ve yerel Supabase ile yapılır.

## 2. Hedefler, hedef dışı, anti-hedefler

**Hedefler**
- **Gönderme:** Operasyon, planlanmış bir `weed_mowing` talebini kayıtlı bir robota gönderir. orchadOS parselin onaylı sınırından, ağaçlarından ve geçilmez bölgelerinden bir saha dosyası ve bir görev üretir ve robota iletir.
- **Yürütme:** Robot ajanı görevi alır, saha dosyasını yükler ve görevi başlatır. Durumunu canlı (Realtime) ve kalıcı (RPC) olarak, izini parça parça raporlar.
- **Komut:** Operasyon görevi duraklatır, sürdürür ya da iptal eder; komut kanal kopuk olsa da robota ulaşır.
- **Kapsama:** Görev bitince kapsama izden hesaplanır (biçilen alan, oran) ve sürümüyle saklanır. Operasyon işi kapatırken oranı ve haritayı görür ve sahibe gösterilip gösterilmeyeceğine karar verir (§5.8). Gösterilirse sahip talep sayfasında kapsama haritasını ve oranı görür.
- **Uçtan uca:** maraba simülatörü ve yerel Supabase ile tam bir biçme görevi. Hesaplanan kapsama, simülatörün gerçek konumdan ölçtüğü kapsamaya yakındır (§7).

**Hedef dışı (bu sürüm)**
- Otomatik atama ve planlayıcı; robotu operasyon seçer.
- Sağlayıcı, istasyon ve küme tabloları; robot sağlayıcısı kavramı.
- MQTT, zaman serisi telemetri altyapısı, hazır izleme platformu.
- Gerçek donanım, 4G, saha güvenlik prosedürü.
- Şarja dönüş ve yeniden başlama senaryosunun uçtan uca testi (maraba'da kendi testleri var).
- Bir talebin birden çok robota bölünmesi. Şema buna izin verir, arayüz ve akış tek robotludur.
- Sahibin talepte robot seçmesinin değişmesi (filo dokümanı §11, soru 1).
- `orchard_grid` taraması ve robotun kit taşıması.

**Anti-hedefler**
- **Robotun kendiliğinden işe başlaması.** Robot bir görevi yalnız orchadOS'tan gelen açık bir siparişle başlatır. maraba'nın kuralı korunur: yeniden açılışta görev duraklatılmış gelir ve ajan onu kendiliğinden sürdürmez.
- **Güvenliğin buluta bağlanması.** Bağlantı kopunca robotun davranışı maraba'nın yerel kurallarına kalır. Realtime kaybı robotu ne durdurur ne de serbest bırakır. Operasyonun "dur" komutu güvenlik zinciri değildir, bir iş komutudur.
- **Robota servis anahtarı ya da kişisel veri gitmesi.** Robot kendi kullanıcısıyla, yalnız kendi görevlerini görür. Saha dosyası yalnız geometri taşır: parsel adı yerine talep numarası, sahip bilgisi yok.
- **Kapsamanın varsayılması.** Oran izden ölçülür. İz yoksa ya da eksikse oran "bilinmiyor" olur, %100 değil.
- **Sahibe iç bilgilerin gitmesi.** Robotun kimliği, ham izi, olay kaydı ve kimin yaptığı (`performer`) gösterilmez. Sahip yalnız kapsama haritasını ve oranı görür.

## 3. Kısıtlar

- **Şema:** Önce [veri-modeli.md](../../veri-modeli.md)'de tartışılır. Mesaj biçimi önce [arayuzler.md](../../arayuzler.md)'de yazılır.
- **Migration kuralları (CLAUDE.md):**
  - Her yeni tablo `private.attach_demo_guard(...)` çağırır.
  - Robota kimlik veren tablo ayrıca `private.attach_demo_account_guard(...)` çağırır.
  - Zaman damgası `supabase/migrations/`'taki en yeniden sonra gelir; şu an `20261201100000`.
- **Ölçümler sürümlüdür:** Kapsama yöntemi sürüm taşır (`coverage-v1`); yeniden hesap eski sonucu silmez.
- **İz ve olaylar ekleme-yalnızdır:** Robotun gönderdiği satırlar güncellenmez.
- **Realtime yerelde kapalı** (`supabase/config.toml`, `[realtime] enabled = false`). Açılınca CI'daki `db:start` süresi ve kaynakları değişebilir; ölçülmeli.
- **Kimlik:** Robotlar Supabase Auth kullanıcısıdır ve org üyesi değildir (`org_role`'e yeni değer eklenmez). Yetkileri yalnız kendi robot satırı üzerinden gelir.
- **maraba'nın bilinen sınırları:**
  - GPS NEO-6M, 2,5–5 m hata. Simülasyonda gezinme açılıp kapatılabilir.
  - `cut_width` yer tutucu (0,30 m).
  - Simülatörün datum'u parametre (`datum_lat`, `datum_lon`; varsayılan İstanbul).

## 4. Düşünülen yollar

| Yol | Ne | Neden seçilmedi / seçildi |
| --- | --- | --- |
| A. Yalnız RPC | Robot yeni görev var mı diye sorar, durumu RPC ile yazar | Komut saniyeler gecikir; canlı durum için her saniye veritabanı yazımı |
| B. MQTT broker ve köprü servisi | Hedef mimari | Broker ücretsiz bulunabilir (HiveMQ, EMQX), ama MQTT'yi dinleyip veritabanına yazan köprü sürekli çalışan bir sunucu ister. Tek robot için ağır |
| **C. Karma, yalnız Supabase (seçildi)** | Şema taşıyıcıdan bağımsız. Kalıcı olanlar RPC ile, anlık olanlar Realtime ile | Yeni altyapı yok, gecikme düşük. MQTT'ye geçişte yalnız taşıyıcı katmanı değişir |

## 5. Tasarım

### 5.1 Bileşenler

```
orchadOS web (ops)                Supabase                          maraba (sim ya da Pi)
 ├ "Robota gönder"  ──RPC──►  robot_mission (sipariş + saha)   ◄──RPC── robot_fleet_agent
 ├ canlı kart  ◄──Realtime── kanal robot:<id>  ──Realtime──►    ├ site.geojson yaz → site_map_server ~/reload
 ├ duraklat / sürdür / iptal ─RPC+Realtime─► komut                 ├ mission_runner ~/start, ~/pause, ~/resume, ~/abort
 └ kapsama + "Tamamla"      ◄── coverage-v1 (SQL, PostGIS) ◄─RPC── iz parçaları, olaylar, sonuç
                                                                   └ dinler: mission_runner/status, /gps/filtered, battery_supervisor/state
sahip portalı: talep sayfasında kapsama haritası ve oranı
```

### 5.2 Robot kimliği

- **Robot birimi:** Bugünkü `device` (kind `robot`, operasyon org'unda) ve yeni bir `robot` satırı.
  - Alanlar: `device_id`, `robot_model_id` (ör. MARABA-I), `auth_user_id` (tekil), `active`, `work_width_m` (robotun bildirdiği iş genişliği; §5.6), oluşturma ve güncelleme bilgisi.
  - Bu tablo kimlik verdiği için `attach_demo_account_guard` çağırır.
- **Robot kullanıcısı:** Robot, bu tabloya bağlı bir Supabase Auth kullanıcısıyla oturum açar (e-posta ve parola, ya da daha iyisi varsa ona özel bir yöntem; builder seçer).
  - Kimlik bilgileri robottaki ortam dosyasındadır (`~/robot.env`, maraba'daki `MARABA_JOYSTICK_MAC` gibi). Repoya girmez.
  - Robot hiçbir org'un üyesi değildir. Tablolara doğrudan erişimi yoktur, yalnız `robot_*` RPC'lerini çağırır. RPC'ler çağıranı `robot.auth_user_id = auth.uid()` ile bulur.
- **Kayıt:** Operasyon bir RPC ile robotu kaydeder ya da devre dışı bırakır (`ops_register_robot`, `ops_set_robot_active`). Auth kullanıcısının açılması bir betik ya da Edge yoludur; servis rolüyle yazdığı için demo claim'ini reddeder. Yerelde seed'de bir örnek robot (`robot@example.com`) olur.

### 5.3 Mesaj şeması (taşıyıcıdan bağımsız)

Kaynak: arayuzler.md'de yeni bölüm "Robot görev protokolü", şema adı `orchados.robot/1`. Her mesaj JSON'dur ve `schema`, `robot_id`, `ts` (UTC, ISO 8601) taşır.

| Mesaj | Yön | İçerik |
| --- | --- | --- |
| `order` | merkez → robot | `order_id` (görev kimliği), `order_update` (artan tamsayı; v1'de hep 0, iptal ayrı komut), `site` (GeoJSON FeatureCollection, §5.5), `mission` (maraba görev JSON'u, ör. `{"type":"coverage","area":"P-12","params":{...}}`), `issued_at` |
| `order_ack` | robot → merkez | `order_id`, `accepted` (bool), `reason` (ret gerekçesi: saha geçersiz, robot meşgul, alan bilinmiyor…), `work_width_m`, `agent_version` |
| `state` | robot → merkez | `order_id` (yoksa boş), `seq` (artan), `mission_state` (aşağıda), `progress` (`index`, `total`, `lap`), `work` (bool, biçme açık mı), `position` (`lat`, `lon`, `fix`: `none`/`gps`/`dgps`/`rtk_float`/`rtk_fixed`, `sigma_m` varsa), `heading_deg`, `battery` (`soc` 0–1 varsa, `supervisor` durumu), `skipped` (sayı), `errors` (kısa kodlar) |
| `instant_action` | merkez → robot | `action_id` (uuid), `order_id`, `action`: `pause`, `resume`, `abort` |
| `action_result` | robot → merkez | `action_id`, `ok`, `message` |
| `track_chunk` | robot → merkez | `order_id`, `chunk_seq` (0'dan artan), `points`: `[t, lat, lon, work]` dizisi (yaklaşık saniyede bir) |
| `order_result` | robot → merkez | `order_id`, `outcome`: `done`, `failed`, `aborted`; `last_chunk_seq` (izin tamam olduğunu denetlemek için), `message` |

**`mission_state`** (protokolün durumu): `received`, `starting`, `running`, `paused`, `charging`, `done`, `failed`, `aborted`, `idle`.

maraba'nın durumları (`runner_policy.State`: `IDLE`, `PLANNING`, `RUNNING`, `WAITING_DOCK`, `PAUSED`, `DONE`, `FAILED`) ajanın eşlemesiyle bunlara çevrilir:

| maraba | Protokol |
| --- | --- |
| `PLANNING` | `starting` (yeniden açılıştan sonra `resume` da buradan geçer) |
| `RUNNING` | `running` |
| `WAITING_DOCK` | `charging` (supervisor'ın eve dönüşü ve şarj) |
| `PAUSED` | `paused` |
| `DONE` | `done` |
| `FAILED` | `failed` |
| `IDLE` | Siparişten önce `idle`. Görev sırasında `IDLE`'a dönüş maraba'da yalnız `~/abort` ile olur ve ilerleme silinir: ajan bunu kendi gönderdiği `abort` komutuyla eşleştirirse `aborted`, eşleştiremezse (Pi'ın yerel arayüzünden iptal) `aborted` ve gerekçe `local_abort` |

Eşleme tablosu test vektörlerindedir.

**Kurallar:**
- Bilinmeyen alan yok sayılır. Bilinmeyen `action` ya da `mission_state` reddedilir.
- `seq`, `chunk_seq` ve `action_id` tekrar gönderimlere karşı idempotenttir.

### 5.4 Taşıma (v1)

**Kalıcı yol, RPC:** Robotun çağırdıkları:

| RPC | Ne yapar |
| --- | --- |
| `robot_fetch_order()` | Robotun açık siparişini (gönderilmiş ve bitmemiş) ve bekleyen komutlarını döndürür. Ajan açılışta, Realtime yeniden bağlanınca ve kanal sessizse belirli aralıkla (vars. 15 s) çağırır |
| `robot_ack_order(order_ack)` | Siparişi kabul ya da reddeder. Ret, görevi `rejected` yapar, gerekçeyi yazar |
| `robot_report_state(state)` | Son durumu robotun satırına yazar (bir satır, üzerine yazılır). Durum değişikliklerini (`mission_state` geçişleri, hatalar) ekleme-yalnız olay tablosuna ekler. Ajan geçişte hemen, aksi halde en fazla 30 saniyede bir çağırır |
| `robot_append_track(track_chunk)` | İz parçası ekler; aynı `chunk_seq` ikinci kez gelirse yok sayılır |
| `robot_ack_action(action_result)` | Komutu tamamlandı ya da başarısız işaretler |
| `robot_finish_order(order_result)` | Görevi kapatır. Eksik iz parçası yoksa kapsamayı hesaplar (§5.6); eksik varsa hesap parçalar gelince yapılır |

**Canlı yol, Realtime:** Robot başına bir özel kanal (`robot:<robot_id>`), Realtime Authorization ile:
- Robot yalnız kendi kanalına bağlanır.
- Operasyon kendi org'undaki robotların kanallarına bağlanır, ama yalnız dinler: kanala yayını yalnız robotun kendisi yapar (Uygulama notları 8).
- Kanalda yayınlananlar:
  - **Robottan:** `state` (görev sürerken saniyede bir).
  - **Merkezden:** `instant_action` ve `order_available` (yalnız bir uyarı; sipariş RPC ile çekilir).

Canlı yol en iyi gayret (best-effort) olarak çalışır:
- Her `instant_action` önce veritabanına bir komut satırı olarak yazılır, sonra yayınlanır. Yayını kaçıran robot onu bir sonraki `robot_fetch_order` ile alır.
- Komut zamanında uygulanmazsa operasyon ekranında "robota ulaşmadı" görünür.

**Çevrimdışı:** Ajan geçişleri, iz parçalarını ve sonuçları diske (`~/.robot/fleet_outbox/`) yazar, bağlantı gelince sırayla gönderir. Sıra numaraları ve idempotent RPC'ler tekrarları zararsız kılar.

**Taşıyıcı arayüzü:** Ajanda ve web tarafında taşıma tek bir arayüzün (`Transport`) arkasındadır. v1'de `SupabaseTransport`; MQTT ileride ikinci bir uygulama olur.

### 5.5 Saha dosyası ve görevin üretimi

Operasyon "Robota gönder" deyince `ops_dispatch_robot_mission(talep, robot, parametreler)` tek işlemde:

1. Ön koşulları denetler:
   - talep `scheduled` durumunda ve hizmeti `weed_mowing`,
   - robot etkin, modeli hizmeti yapabiliyor (`service_type_robot_model`),
   - robotun açık bir görevi yok,
   - parselin onaylı bir sınırı var,
   - parseldeki her etkin ağacın konumu var (`slot.position` boş olabilir). Konumsuz ağaç saha dosyasına giremez ve robot ona çarpar. Bu yüzden gönderme `invalid_input` ile reddedilir, ayrıntı `tree_positions` (Claude'un kararı),
   - demo değil.
2. Saha dosyasını PostGIS'ten üretir (WGS84, GeoJSON sırası [boylam, enlem]):

   | `kind` | Kaynak |
   | --- | --- |
   | `area` | Parselin geçerli onaylı sınırı. `name` = talep numarası (`H-YYYY-NNNNNN`). Parselin kodu yok (`parcel` yalnız `name` taşır), adı ise sahibin verdiği bir ad olabilir ve robota gitmez (Claude'un kararı) |
   | `obstacle` | Parseldeki etkin ağaçlar: konumda nokta, `radius_m` görev parametresinden (vars. 0,5 m; ölçülünce değişir). `name` = yer kodu (S5-12 gibi) |
   | `keepout` | `zone` türleri `no_go`, `well`, `pool`, `shed` (çokgen olanlar; çokgen olmayan kuyu gibi noktalar `radius_m`'li `obstacle` olur) |
   | `poi` | `entry_point` ve `gate` bölgeleri (bilgi için) |
   | `station` | v1'de yok; robot evini kendi ayarından (`docks.yaml`) alır |

   maraba'nın doğrulaması (`site.py`) buradaki her dosyayı kabul etmelidir; test vektörleri bunu sınar (§7).
3. Görevi üretir: `{"type":"coverage","area":"<talep numarası>","params":{...}}`. Parametreler maraba'nın `coverage` tipinin parametreleridir (`overlap`, `angle_deg`, `boundary_margin`). Varsayılanlar boş bırakılır (maraba'nınkiler geçer); operasyon formda `angle_deg`'i girebilir.
4. Sipariş satırını yazar. Saha dosyası ve görev değiştirilemez bir anlık görüntü olarak saklanır: robot neyi aldıysa o kalır. Satır kullanılan sınır sürümünü de gösterir. Ardından `order_available` yayınlanır.

### 5.6 Kapsama hesabı (`coverage-v1`)

Görev kapanınca ve iz tamamlanınca SQL'de (PostGIS) hesaplanır:

1. **İş çizgileri:** İzde art arda iki noktası da `work = true` olan parçalar birleştirilerek çizgilere dönüştürülür. Arası `max_gap_s`'den (vars. 5 s) uzun noktalar birleştirilmez.
2. **Biçilen alan:** Çizgiler metrik bir projeksiyonda (UTM 37N ya da `geography`) `work_width_m / 2` kadar genişletilir ve birleştirilir. Genişlik, robotun `order_ack`'te bildirdiği `work_width_m`'dir; robotun gerçek kesim genişliğini en iyi robot bilir.
3. **Biçilebilir alan** = sınır − ağaç diskleri − geçilmez bölgeler (saha dosyasındaki geometrilerle, aynı yarıçaplarla).
4. **Oran** = alan(biçilen ∩ biçilebilir) / alan(biçilebilir).

Sonuç ayrı bir tabloda saklanır:
- içerik: görev, yöntem sürümü, parametreler (`work_width_m`, `max_gap_s`, ağaç yarıçapı), biçilen geometri, biçilebilir alan ve oran;
- tekil: (görev, yöntem sürümü, parametre hash'i);
- yeniden hesap yeni satırdır.

İz eksikse (`last_chunk_seq`'e kadar parça yoksa) hesap yapılmaz, oran "bilinmiyor" kalır.

Not: Oran robotun kendi konum tahminine dayanır, gerçek konuma değil. GPS hatası oranı olduğundan yüksek ya da düşük gösterebilir. Simülasyonda bu fark gerçek konumla ölçülür (§7). Sahada RTK gelene kadar oran "robotun bildirdiği" diye etiketlenir.

### 5.7 Robot ajanı (maraba, `robot_fleet_agent`)

- **Python ROS 2 paketi.** Kararlar ROS'suz bir politika modülündedir (maraba'nın `runner_policy.py` düzeni); düğüm yapıştırıcıdır.
- **Saha dosyasının sahipliği (Claude'un kararı):** maraba'da tek bir `site_file` üç bileşence paylaşılır. `mission_runner` her `start` ve `resume`'da yeniden okur. `site_map_server` haritayı ondan çizer. `battery_supervisor` evini ondan alır. Aynı dosyada Pi'ın yerel arayüzünde çizilmiş istasyon ve onaylanmış tampon engelleri de olabilir.

  Bu dosyalar başka bir bahçeye aittir. Birleştirmek işe yaramaz; maraba ayrıca 5 km'den uzak geometrileri reddeder. Bu yüzden:
  - Sipariş süresince ajan dosyanın sahibidir. Önceki dosyayı yedekler (`~/.robot/fleet/site.before.geojson`) ve yerine siparişin sahasını yazar.
  - Sipariş kapanınca (`done`, `failed`, `aborted`, `rejected`) yedeği geri koyar ve yeniden yükletir.
  - Ajan açılışta yarım kalmış bir yedek bulursa siparişi bilir. Görev bitmişse yedeği geri koyar.
- **Sipariş gelince:**
  1. Robot uygun değilse reddeder:
     - `mission_runner` `IDLE` değil (yerelde bir görev sürüyor),
     - ya da supervisor `NORMAL` değil (supervisor eve dönerken ya da yanaşırken site yenilemeyi reddeder; `mission_runner` yalnız `NORMAL`'den başlar).
     - Supervisor `DOCKED_IDLE` ise (robot istasyonda) gerekçe `docked` ile reddeder. Göreve başlamadan önce istasyondan çıkma sonraki bir adımdır (ilk gerçek robotla).
  2. Saha dosyasını maraba'nın doğrulayıcısıyla (`site.py`) denetler, geçersizse reddeder.
  3. Yedekler ve atomik yazar. Ardından maraba'nın yerel arayüzünün yaptığı gibi iki yenilemeyi çağırır: `site_map_server ~/reload` ve `battery_supervisor/reload_site`. Biri reddederse yedeği geri koyar ve reddeder.
  4. Haritanın hazır olmasını bekler (`/diagnostics` OK; zaman aşımında ret).
  5. Görevi `mission_runner ~/start` ile başlatır, `order_ack` gönderir.
- **Yerel denetim kalır:** Pi'ın yerel arayüzü kapatılmaz. Robotun başındaki kişi her zaman duraklatabilir ve iptal edebilir; bu bir güvenlik özelliğidir. maraba değiştirilmez.
  - Sipariş yokken yerelde başlatılan görevler ajanın işi değildir: durum `order_id`'siz gider, iz tutulmaz.
  - Sipariş sırasında yerel bir iptal siparişi `aborted` (`local_abort`) yapar.
  - Sipariş sırasında yerel duraklatma ve sürdürme yalnız durum olarak yansır.
- **Dinledikleri:** `mission_runner/status`, `/gps/filtered` (`navsat_transform`'un filtrelenmiş konumu), `battery_supervisor/state`, `/diagnostics`.
  - Bunlardan `state` üretir: görev sürerken saniyede bir Realtime'a, geçişlerde ve en fazla 30 saniyede bir RPC'ye.
  - İz noktalarını saniyede bir toplar, 60 noktada ya da 60 saniyede bir parça gönderir.
- **Komutlar:** `pause`, `resume`, `abort` → `mission_runner`'ın aynı adlı servisleri. Sonuç `action_result` olarak döner.
- **Yeniden açılış:** maraba görevi `PAUSED` getirir. Ajan diskteki siparişi bilir, durumu `paused` olarak bildirir ve kendiliğinden sürdürmez; operasyon `resume` der.
- **Yapılandırma:** `~/robot.env`: Supabase adresi, anon anahtarı, robot kimlik bilgileri. Açılış dosyasında (`robot.launch.py`) bir argümanla (vars. kapalı) açılır; simülasyon açılışında da kullanılabilir.

### 5.8 Web

**Operasyon, talep ayrıntısı (`/operasyon/hizmet`):**
- "Robota gönder": etkin ve uygun robotlar listelenir; isteğe bağlı `angle_deg` ve ağaç yarıçapı girilir.
- **Canlı kart:**
  - durum ve ilerleme yüzdesi, batarya, son görülme zamanı,
  - haritada saha (sınır, ağaçlar, geçilmez bölgeler), robotun konumu ve izi (maplibre, mevcut harita bileşenleriyle),
  - Duraklat / Sürdür / İptal düğmeleri ve komutun ulaşıp ulaşmadığı.
- **Görev bitince:** kapsama haritası ve oranı. Mevcut "Tamamla" akışı korunur, varsayılan yapan yine `robot`; tamamlamak için görev şartı yoktur (iş saha ekibine de kalmış olabilir).
- **"Tamamla" formunda kapsama (sahip kararı, 2 Aralık 2026, seçenek A):**
  - Form, talebin son `done` görevinin kapsama haritasını ve oranını gösterir ve bir "Kapsamayı sahibe göster" kutusu taşır.
  - Kutu varsayılan olarak yalnız şu durumda açık gelir: yapan `robot`, talebin son `done` görevi var ve oranı biliniyor. Aksi halde (yapan `crew`, başarılı görev yok, oran bilinmiyor) kapalı ve seçilemez gelir. Robotun bildirdiği oran yanıltıcı olabileceği için (NEO-6M) karar her zaman operasyonundur.
  - Seçim talebe yazılır: hangi kapsama sonucunun gösterildiği ya da hiçbiri. Denetim kaydına girer. `ops_complete_service_request` yeni bir isteğe bağlı parametre alır.
- **Robotlar sayfası (basit):** kayıtlı robotlar, etkinlik, son durum, son görülme. Kayıt ve devre dışı bırakma.

**Sahip portalı, talep ayrıntısı:**
- İş `done` olunca ve operasyon kapsamayı göstermeyi seçtiyse: kapsama haritası (biçilen alan parsel üstünde) ve oran, "Biçilen alan: %91" gibi.
- Seçmediyse yalnız bugünkü "Tamamlandı" görünümü; eksik bir oran ya da "kapsama yok" yazısı gösterilmez.
- Robot kimliği, iz çizgisi ve olaylar hiçbir durumda gösterilmez. Metin "otonom robotumuz MARABA-I" anlatımıyla uyumlu kalır.

### 5.9 Veri (öneri; önce veri-modeli.md)

| Tablo | Ne |
| --- | --- |
| `robot` | §5.2. Demo hesap kilidi |
| `robot_mission` | Sipariş: org, talep, oturum (talebin `mowing` oturumu), parsel, robot, sınır sürümü, `site` (jsonb, değiştirilemez), `mission` (jsonb, değiştirilemez), `order_update`, durum (`dispatched`, `accepted`, `rejected`, `running`, `paused`, `done`, `failed`, `aborted`), robotun bildirdiği `work_width_m`, zamanlar, gönderen. Robot başına en fazla bir açık görev |
| `robot_mission_event` | Ekleme-yalnız: durum geçişleri, ack, ret, hatalar, sonuç |
| `robot_mission_command` | Komutlar: `action_id`, eylem, isteyen, durum (`pending`, `ok`, `failed`), zamanlar |
| `robot_track_chunk` | Ekleme-yalnız: görev, `chunk_seq` (tekil), noktalar |
| `robot_state` | Robot başına son durum, tek satır, üzerine yazılır. Geçmiş olay tablosunda |
| `robot_mission_coverage` | §5.6 |
| `service_request` (yeni sütun) | Sahibe gösterilen kapsama sonucu (→ `robot_mission_coverage`, boş olabilir); yalnız `ops_complete_service_request` yazar |

**Okuma yetkisi:**
- Operasyon her şeyi okur; saha personeli robot ve görev durumunu okur.
- Sahip yalnız kendi talebinde operasyonun gösterdiği kapsama sonucunu okur, bir RPC ya da görünüm üzerinden (geometri ve oran; robot ve parametreler yok).
- Robot hiçbir tabloyu doğrudan okumaz.
- Hepsi `attach_demo_guard`'lı. Demo verisinde kapsama gösterilecekse ayrı bir iş (demo turu sürümü).

## 6. Builder'a kalanlar

- RPC ve tablo adlarının kesin hali, enum değerleri, yetki ayrıntısı (veri-modeli.md'deki tartışmayla).
- Robotun Auth yöntemi (e-posta ve parola, ya da daha uygunu) ve kaydı yapan betik ya da Edge yolu.
- Realtime Authorization'ın kurulumu ve Python istemcisinin (supabase-py realtime) özel kanalları desteklediğinin doğrulanması. Desteklemiyorsa en küçük yedek: ajan canlı durumu da RPC ile yollar, merkez komutu sırada tutar ve ajan kısa aralıkla sorar. Bu durumda sahibe karar için dönülür.
- Ağaç yarıçapı ve kapsama parametrelerinin varsayılanları (makul bir değer, sonra ölçülür).
- Ajanın paket yapısı, outbox biçimi, yeniden deneme aralıkları.
- Sahte robotun yeri ve dili (§7).
- Web'de bileşen yerleşimi.

## 7. Test ve kabul

**Ortak test vektörleri:**
- Kaynak orchadOS'ta, protokolle aynı yerde: `docs/` ya da `supabase/` altında bir `robot-protocol/` klasörü; builder seçer.
- İçerik: geçerli ve geçersiz her mesaj türünden örnekler, `mission_state` eşleme tablosu, seed parselinden üretilmiş bir saha dosyası.
- maraba'ya kopyalanır; iki repoda da bir test kopyanın aynı olduğunu denetler (kit-soketi düzeni).
- maraba'da saha dosyası vektörü `site.py` doğrulayıcısından geçmelidir.

**orchadOS:**
- **pgTAP:**
  - gönderme ön koşulları ve retleri,
  - robotun yalnız kendi görevini görmesi,
  - sahibin robot, iz ve olayları görememesi,
  - demo retleri,
  - iz parçasının ikinci kez eklenmemesi,
  - kapsama hesabı: elle hesaplanmış şekiller (dikdörtgen parsel, bilinen izler: tam, yarım, boşluklu, ağaçlı), oranı ve eksik izde "bilinmiyor".
- **Sahte robot:** Protokolü konuşan küçük bir komut satırı aracı (Python, uv; ör. `services/robot-fake/`). Siparişi alır, alanı şerit şerit "biçer", durum ve iz yollar, komutlara uyar. Yerel Supabase ve Realtime'a karşı entegrasyon testi ve web e2e (Playwright: gönder → canlı kart → duraklat → sürdür → bitti → kapsama) bununla koşar.

**maraba:**
- Ajanın politika testleri (ROS'suz, olay olay): sipariş → başlat, ret yolları, komutlar, yeniden açılışta kendiliğinden sürmeme, outbox ve tekrar.
- Simülatörle entegrasyon testi, sahte bir merkezle (`Transport`'un sahte hali): sipariş → görev → `DONE` → iz ve sonuç gönderildi.

**Simülasyon parseli (Claude'un kararı):** Seed parseli simülasyon için çok büyük. Yaklaşık 19.600 m²; 0,30 m kesimle 60–90 km yol eder, gerçek zamanlı Nav2 ile saatler sürer. Bu yüzden:
- Ayrı bir küçük parsel kullanılır: yaklaşık 20 × 15 m, onaylı sınır, 2 × 3 ağaç, bir geçilmez bölge, planlanmış bir `weed_mowing` talebi ve bir robot.
- Seed'e girmez (başka testler seed'e dayanır). Yalnız robot testlerinin yüklediği ayrı bir fikstür olur (`pnpm db:demo` gibi bir komut ya da `testing` şemasında bir fonksiyon; builder seçer).
- Test vektörlerindeki saha dosyası da bu parselden üretilir.

**Simülatör dünyası:** maraba simülatörü engelleri saha dosyasından değil, dünya metresinde parametrelerden alır (`obstacle_centers`, `obstacle_radii`). Yalnız `lawn_file` saha alanlarını okur. maraba'ya küçük bir dönüştürücü eklenir: saha dosyası + datum → simülatör parametreleri. Ağaçlar ve geçilmez bölgeler simülatörde gerçekten engel olur.

**Uçtan uca (elle ya da gecelik; CI'a girmesi şart değil):**
- maraba simülatörü, datum'u simülasyon parselinin konumunda, engelleri dönüştürücüyle aynı saha dosyasından.
- Yerel Supabase (Realtime açık).
- Operasyon web'den gönderir. Robot biçer. Kapsama hesaplanır.

**Kabul ölçütleri:**
1. Sessiz GPS'te uçtan uca görev `done` olur. `coverage-v1` oranı, maraba'nın gerçek konumdan ölçtüğü kapsamadan en fazla 5 puan sapar.
2. Duraklat ve sürdür komutları canlı kanal açıkken 2 saniye içinde uygulanır. Canlı kanal kapalıyken bir sonraki sorguda (en fazla 15 saniye) uygulanır.
3. Ajan görev ortasında yeniden başlatılınca görev `paused` olarak görünür ve kendiliğinden sürmez. `resume` ile kalan kısmı biçer ve kapsama tamamlanır.
4. Ağ 60 saniye kesilince iz ve geçişler kaybolmaz: bağlantı gelince gelir, kapsama tam izle hesaplanır.
5. Operasyon "Tamamla"da kapsamayı göstermeyi seçince sahip, talep sayfasında kapsama haritasını ve oranı görür. Seçmeyince ya da iş `crew` ile kapandığında görmez. Robot kimliğini, izi ve olayları hiçbir durumda göremez (pgTAP ve e2e).
6. NEO-6M gezinmesi açıkken aynı görev koşturulur, iki oran ve gerçek kapsama raporlanır. Bu bir eşik değil, bir ölçümdür; GPS'in bedelini görünür kılar.

## 8. Yol (sıra önerisi; ayrıntısı plan aşamasında)

1. arayuzler.md'de protokol, veri-modeli.md'de şema, test vektörleri.
2. Migration ve RPC'ler, kapsama hesabı, pgTAP.
3. Sahte robot ve Realtime (yerelde açılması, yetki).
4. Web: robotlar, gönder, canlı kart, komutlar, kapsama; sahip görünümü.
5. maraba ajanı: politika, düğüm, saha dosyası yedeği, outbox, sahte merkezle testler; saha dosyasından simülatör engellerine dönüştürücü.
6. Uçtan uca simülasyon ve kabul ölçümleri. [robot-filo-platformu.md](../../robot-filo-platformu.md) ve [plan.md](../../plan.md) güncellemesi.

## Uygulama notları (2 Aralık 2026)

Uygulamada bu tasarımdan ayrılan kararlar; geri kalanı tasarımdaki gibidir. Ölçülen kabul sayıları [plan.md](../../plan.md) "Robot köprüsü" satırında ve [robot-filo-platformu.md](../../robot-filo-platformu.md) §12'de.

1. **"Tamamla"daki kutu (§5.8):** Kapsama yoksa ya da oran bilinmiyorsa "Biçilen alanı sahibe göster" kutusu kapalı ve seçilemez gösterilmez, hiç gösterilmez. Kutu yalnız talebin son `done` görevinin oranı biliniyorken çıkar; yapan `robot` iken işaretli gelir, `crew` seçiliyken kapalı ve seçilemezdir.
2. **Ajanın çevrimdışı kutusu (§5.4):** `~/.robot/fleet_outbox/` değil, `~/.robot/fleet/outbox/`. Ajanın bütün dosyaları (`agent.json`, `site.before.geojson`, `outbox/`) tek `state_dir` altında (`~/.robot/fleet`).
3. **Harita hazır (§5.7, 4. adım):** `/diagnostics` `OK` beklenmez. Ajan `site_map_server`'ın kendi yenilemesi "evet" dedikten sonra damgalanmış ve `published` değeri doğru olan ilk durumu bekler. Bu durumun seviyesi `WARN` olabilir, ama yalnız harita gerçekten çizildiğinde: `docks.yaml`'da istasyon var, sahada yok uyarısı (orchadOS sahaları v1'de istasyon taşımaz). "navsat bekleniyor" gibi haritanın çizilmediği bir `WARN` hiçbir zaman sayılmaz.
4. **Uçtan uca koşunun kesme genişliği (§3, §7):** `cut_width` (ve ajanın `work_width_m`'i) 0,30 m değil 0,5 m; koşuyu kısaltmak için. Yine de bir koşu ~1,5–2 saat sürüyor.
5. **Yerel iptal (§5.3, §5.7):** Sipariş sırasında robotun yerel arayüzünden yapılan iptal `order_result` ile `outcome` `aborted`, `message` = `local_abort` olarak gider ve `robot_mission.reason`'a yazılır.
6. **İstasyondaki robot (§5.7, 1. adım):** Tasarım `DOCKED_IDLE`'ı da uygun sayıyordu. `mission_runner` yalnız `NORMAL`'den başladığı için ajan supervisor `NORMAL` değilse siparişi reddeder; `DOCKED_IDLE`'da gerekçe `docked`. İstasyondan çıkıp başlama ilk gerçek robota bırakıldı.
7. **Yeniden açılıştan sonra `resume` (§5.7):** Ajan yeniden başladıktan sonraki ilk `robot_fetch_order`'da gelen bekleyen bir `resume`'u uygulamaz; `action_result` `ok=false`, `message` `agent_restarted` ile cevaplar. Böylece açılmadan önce verilmiş eski bir `resume` robotu açılışta yürütmez; operasyon komutu yeniden gönderir.
8. **Canlı kanalda yayın (§5.4):** Kanalı robot, ops ve saha ekibi dinler; yayını yalnız robotun kendisi yapar (yalnız `state`). `order_available` ve `instant_action` yalnız sunucudan (`private.robot_broadcast`) gider; personel kanala bir `instant_action` yayınlayıp `ops_robot_command`'ı, komut satırını ve denetim kaydını atlayamaz. Realtime yayın yetkisini katılırken olaysız bir deneme satırıyla denetlediği için olay sınırı veritabanı tarafında yalnız olay adı taşıyan satırlarda işler; Realtime'ın uyguladığı, gönderenin robot olmasıdır.
9. **Görevli robot pasifleştirilmez (§5.2):** `ops_set_robot_active(robot, false)` açık görevi olan robotta `invalid_status` / `robot_busy` ile reddedilir; pasif robot RPC çağıramaz, komut alamaz ve görevi yeniden etkinleştirilene kadar kapatamazdı (ajanı iletileri kutusunda tutar, bkz. 10). Robot yanıt vermiyorsa görev önce robotsuz kapatılır (12).
10. **Ajanın kutusu ve hatalar (§5.4):** Ajan yalnız `22023` (`invalid_input`), `P0001` (`invalid_status`) ve `P0002` (`not_found`) cevaplarını kesin sayar: ileti geçersiz ya da yanlış durumda, kutudan atılır. Diğer her hata, `42501` (robot pasif ya da yetkisiz) ve şema yeniden yüklenirken PostgREST'in "fonksiyon bulunamadı"sı dahil, iletiyi kutuda tutar ve 60 saniyeye kadar artan aralıklarla yeniden dener. Pasifleştirilen robot birikmiş iletilerini kaybetmez, yeniden etkinleştirilince gönderir.
11. **Kapsama hatası (§5.6):** Hesap hata verirse göreve `coverage_failed` olayı (yalnız SQLSTATE) yazılır; ops talep sayfasında "Kapsama hesaplanamadı" görür, `done` talepte de kapsamanın sahibe gösterilip gösterilmediğini (`ops_service_coverage.shown_to_owner`).
12. **Görevi robotsuz kapatma (§5.2, §5.8):** Görev açık durumlardan yalnız robotun kendi çağrısıyla (`robot_ack_order`, `robot_finish_order`) çıkar; açık görevli robot da pasifleştirilemez (9). Robot kapalı, arızalı, kayıp ya da kimlik bilgisi sızmışsa ops'un son çaresi `ops_close_robot_mission(görev, not)`'tur: görevi `aborted`, gerekçe `ops_closed` olarak kapatır, bekleyen komutları `failed` (`order_closed`) yapar, `ops_closed` olayı (önceki durum ve not) ve denetim kaydı yazar; kapalı görevde `invalid_status`. Robota hiçbir şey göndermez, robotu durdurmaz ve kapsama hesaplamaz (iz yok, oran bilinmiyor). Canlı kartta "Görevi robotsuz kapat" düğmesi, bunu açıkça söyleyen bir onay penceresiyle; çalışan robot sahada durdurulur. Robot sonra cevap verirse kapalı her görevdeki cevabı alır: aynı sonuç (`aborted`) sessizce geçer, farklı sonuç ya da ret `invalid_status` (ajan için kesin, kutudan atılır).
