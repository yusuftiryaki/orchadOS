# Bahçe Simülasyon Sahneleri (konsept)

5 Aralık 2026 · Yusuf

Robot üreticileri ve araştırmacılar robotlarını önce simülasyonda sınar. Isaac Sim ve Gazebo gibi motorlar herkesin elinde. Bu motorlarda gerçek bir meyve bahçesi ise yok. Gerçek ağaç aralığı, taç, set, hendek ve taşlık zemin yerine elle çizilmiş düz bir zemin ve kopyala-yapıştır ağaçlar kullanılıyor. orchadOS her taramada bahçenin ağaç düzeyinde ikizini zaten çıkarıyor: santimetre konumlu gövdeler, LiDAR bulutu, panoramalar, arazi katmanı, saatlik hava. Bu doküman bu veriden Isaac Sim ve Gazebo'da çalışan **bahçe sahneleri ve görev senaryoları** üretip bağımsız bir ürün olarak satmayı anlatır. Sahnelerin fiziği de kendi robotumuz MARABA-I'nın sahada kaydettiği ölçümlerle kalibre edilir.

**Durum (5 Aralık 2026):** konsept; iş paketi ve veritabanı şeması yok. İlk uygulama yazıldı (`orchados-pipeline sim`, `field`, `scenario`; plan [superpowers/plans/2026-12-05-simulasyon-sahneleri.md](superpowers/plans/2026-12-05-simulasyon-sahneleri.md)): taramadan Gazebo ve USD sahnesi, senaryolar ve puanlama, MARABA-I robot kaydından zemin fiziği, kalibrasyon ve doğrulama karnesi. **Yalnız sentetik veriyle** denendi: demo parseli A'nın sentetik taraması, sentetik saha koşusu. Gazebo Harmonic'te sahne açıldı, robot sürüldü, saha koşusu yeniden oynatıldı. USD yazıldı; Isaac Sim'de açılmadı (GPU yok), statik doğrulayıcılarla ve GPU'suz bir UsdPhysics motoruyla (NVIDIA Newton) sınandı (§14.6). Gerçek saha kaydı yok, maraba robot konularını henüz yayımlamıyor. Kullanım §14'te. Robot filo platformuyla ([robot-filo-platformu.md](robot-filo-platformu.md)) ilişkisi §10'da.

## 1. Kararlar (sahip, 5 Aralık 2026)

- **Bağımsız ürün.** Sahneler ve senaryolar, robot filo platformundan bağımsız olarak, Isaac Sim ve Gazebo'da kullanılmak üzere satılır. Alıcının platforma katılması gerekmez.
- **Motoru biz yazmayız.** Fizik ve görüntü motorun işidir. Biz sahneyi, malzeme değerlerini, senaryoyu ve puanlamayı veririz.
- **Fizik verisi MARABA-I'dan gelir.** Tarama kitini taşıyan MARABA-I, parselleri tararken kendi sensörlerini de kaydeder. Tekerin kayması, titreşim, eğimde duruş ve enerji tüketimi bu kayıtlardan çıkar (§6).

## 2. Kim alır, ne için

| Alıcı | İhtiyacı | Bizden aldığı |
| --- | --- | --- |
| **Bahçe robotu üreticisi** | Robotunu sahaya çıkmadan önce gerçekçi bahçelerde sınamak; yazılım her değiştiğinde aynı sınavı tekrar koşmak | Sahne paketleri, görev senaryoları, puanlama aracı |
| **Üniversite ve araştırma laboratuvarı** | Gerçek bir tarım ortamında yöntem denemek; yayınlarda karşılaştırılabilir bir ölçüt | Akademik lisansla sahneler ve ölçüt seti |
| **Algı modeli eğiten ekip** | Etiketli görüntü ve LiDAR verisi: gövde, taç, sıra, zemin, engel | Sahneden üretilen sentetik veri ve gerçek tarama kesitleri, doğru cevaplarıyla |
| **Kendi bahçesinin sahnesini isteyen** | Belirli bir bahçede çalışacak robotun o bahçede sınanması | Özel tarama ve sahne |

Alıcıların gerçekten ödeyip ödemediği doğrulanmadı (§13).

## 3. Ürün: sahne paketi

Bir sahne paketi bir parselin bir taramasından üretilir ve şu katmanları taşır:

| Katman | İçerik | Kaynağı |
| --- | --- | --- |
| **Zemin** | Yükseklik ağı (set, hendek, çukur, eğim), panoramalardan ya da uydudan doku | LiDAR'ın yer noktaları, arazi katmanı `terrain-v1` ([arazi-katmani.md](arazi-katmani.md)) |
| **Gövdeler** | Her ağaç için çarpışma silindiri: konum, çap, eğiklik | Ağaç envanteri (üçgenleme), `lidar trunk-check` |
| **Taçlar** | Görsel ağ ve çarpışma için sadeleştirilmiş kabuk | Ağaç bulutları `trees.otc` ([3d-dunya.md](3d-dunya.md)) |
| **Dal iskeleti** | Kış taramasında dalların gerçek iskeleti; dallar silindir zinciri olarak | `lidar skeleton` ([lidar-olcumleri.md](lidar-olcumleri.md)) |
| **Gerçekçi görüntü** | Panoramalardan Gaussian splatting ile yeniden kurulum (yalnız görüntü; fizik zemin ve gövde ağlarıyla) | Panoramalar, `world.owc` |
| **Etiketler** | Ağaç kimliği, sıra, parsel sınırı, geçilmez bölge, giriş noktası, zemin sınıfı | Envanter ve parsel kayıtları |
| **Malzeme** | Zemin sınıfı başına sürtünme, yuvarlanma direnci, pürüzlülük; varsa toprak parametreleri | MARABA-I ölçümleri (§6); yoksa sınıfın varsayılan değeri |
| **Işık ve hava** | Tarama anındaki güneş konumu; senaryoda istenen saat ve mevsim | Saatlik hava `weather_hourly`, geçmişi canlandırma mantığı ([gecmisi-canlandirma.md](gecmisi-canlandirma.md)) |
| **Doğrulama karnesi** | Sahnenin sahayla ne kadar uyuştuğu (§7) | MARABA-I'nın aynı parseldeki gerçek koşusu |

**Biçimler.** Gazebo için SDF (heightmap ya da ağ, model dosyaları), Isaac Sim için OpenUSD. Isaac Sim, Gaussian splat sahnelerini NuRec adıyla USD içinde işleyebiliyor; görüntü splat'ten, fizik çokgen ağlardan gelen karma sahne bu yolla kurulabilir. Gerçek taramanın kendisi de ROS bag (MCAP) olarak verilebilir: alıcı kendi algı yazılımını gerçek sensör verisiyle oynatır.

**Koordinatlar.** Sahne yerel bir çerçevede verilir. Gerçek coğrafi konumun pakette olup olmayacağı açık sorudur (§13).

### 3.1 Paket: beş parça (6 Aralık 2026)

Sahip ürünü şöyle tanımladı: **parsel başına, tarama başına bir paket** (yaz ve kış taramaları ayrı paket), beş parçalı. Alıcı tek arşivi indirir ve kendi Linux makinesinde yaklaşık 10 dakikada bir senaryoyu bizim sınama robotumuzla koşup puan alır. `orchados-pipeline sim package` bu arşivi yazar, `sim package verify` sınar; yerleşim ve manifest sözleşmesi [arayuzler.md](arayuzler.md) "Simülasyon paketi"nde.

| Parça | Klasör | Biçim | Bugün |
| --- | --- | --- | --- |
| 1. Simülasyon dünyası | `world/` | `sim export`'un sahne klasörü: Gazebo SDF 1.10 (dünya ve modeller), OpenUSD (`usd/scene.usda`), `scene.json`, `materials.json` | Var |
| 2. Gerçek sensör kaydı | `sensor/` | ROS 2 MCAP (LiDAR, IMU, ham UBX), `gnss.ubx`, PPK yörüngesi (`trajectory.json`, WGS84), panoramalar | Kod var (`--include-raw`, yalnız `--georef` ile); gerçek kayıt yok, sentetik pakette boş |
| 3. Doğru cevap | `ground_truth/` | `trees.json` (ağaç başına konum, gövde çapı, taç boyu ve çapı, sıra), `labels.geojson` (sınır, geçilmez bölge, giriş, sıra çizgileri, zemin sınıfları; yerel metre), `cloud_labelled.ply` (nokta başına sınıf ve ağaç indisi) | Var; değerler sahne dışa aktarımının buluttan ölçtüğüdür, bağımsız ölçüm değil |
| 4. Senaryo seti ve puanlama | `scenarios/` | `scenario generate`: 200 senaryo, dünyaları, `catalog.json`; puanlama aracı `tools/`'taki imajda (`score`) | Var |
| 5. Doğrulama karnesi | `world/validation.json` | `field validate` (`orchados.sim_validation/1`) | Kod var; gerçek saha koşusu olmadığı için demo paketinde yok |

Ayrıca `tools/`: çalışma imajının Docker bağlamı (ROS 2 Jazzy, Gazebo Harmonic, hattın sahne, senaryo ve puanlama komutları; `deploy/sim/`). Alıcı imajı bizim repomuz olmadan bu klasörden kurar; imaj hiçbir kayıt deposuna gönderilmez.

**Seçilen biçimler.** Robotik ekiplerinin araçlarıyla açılanlar: GeoJSON geometrisi ve JSON (yerel metre), öznitelikli ikili PLY (Open3D, PCL, CloudCompare okur), SDF ve USD, ROS 2 MCAP. Her şey sahnenin yerel çerçevesinde; coğrafi başlangıç yalnız `--georef` ile `ground_truth/georef.json`'da (§13, soru 6 açık kalıyor: varsayılan koordinatsız).

**Sentetik ve türetilmiş pakette boş kalan alanlar** (manifestin `empty_fields`'ı her pakette ayrıca yazar): gövde eğikliği (`lean_deg`, hiç ölçülmüyor); LiDAR taç ölçümü (`lidar_crown`, oturumda `crown.json` yoksa); bulutta gövdesi bulunamayan ağacın çapı (varsayılan, `measured: false`); az noktalı ağacın tacı; geçilmez bölge (parsel kaydında yoksa); zemin sınıfı (sahne tek sınıf, `--surface`; saha koşusunun `surfaces.geojson`'u varsa ondan); sensör kaydı; doğrulama karnesi. Türetilmiş pakette konumlar ve boylar `distributions-v0`'dan çekilmiştir, hiçbir bahçede ölçülmemiştir.

## 4. Veriden sahneye: neler hazır, neler eksik

| Adım | Durum |
| --- | --- |
| Kayıtlı LiDAR bulutu (`cloud.ply`) | Var: `lidar register` (yalnız sentetik veriyle sınandı) |
| Arazi göstergeleri (kot, eğim, çukur, su yönü) | Var: `terrain compute` |
| Ağaç başına bulut | Var: `lidar trees` |
| Kış iskeleti | Var: `lidar skeleton` |
| Renkli dünya bulutu | Var: `lidar world` |
| Saatlik hava ve güneş | Var: `weather backfill-hourly`, replay mantığı |
| Zemin ağı ve dokusu | **Yok.** Yer noktalarından ağ, panoramadan doku |
| Taç ağı ve çarpışma kabuğu | **Yok.** Ağaç bulutundan ağ ve basit kabuk |
| SDF ve USD dışa aktarımı | **Yok.** `sim export` gibi bir komut |
| Gaussian splat yeniden kurulumu | **Yok.** Panoramalardan 3DGUT gibi açık bir araçla |
| Senaryo tanımı ve puanlama aracı | **Yok** (§8, §9) |
| Robot sensör kaydı ve fizik kalibrasyonu | **Yok** (§6, §7) |

Sahne üretimi, mevcut ürünlerin üstüne bir dışa aktarım katmanıdır. Yeni bir ölçüm hattı gerekmez. Asıl yeni iş fizik kalibrasyonudur.

## 5. Fizik: motor ne yapar, biz ne veririz

Isaac Sim'de PhysX, Gazebo'da DART, Bullet ya da ODE çalışır. Motor hesabı yapar, ama sahnenin malzeme değerlerini bilmez. Bunlar sahneyle gelmelidir.

| Etki | Motorda | Bizim katkımız |
| --- | --- | --- |
| Arazi şekli, eğim, set, hendek, gövdeye ve dala çarpma | Katı cisim fiziği; iyi çalışır | Ölçülmüş geometri (§3) |
| Tekerin tutunması, kayma | Sürtünme katsayısıyla | Zemin sınıfı başına ölçülmüş değer (§6) |
| Yuvarlanma direnci, enerji | Kısmen; çoğu zaman elle ayarlanır | Ölçülmüş güç tüketimi (§6) |
| Küçük ölçekli pürüz (taş, kesek) | Ağda yoksa yok | Titreşim kaydından pürüz spektrumu; sahneye prosedürel pürüz olarak eklenir |
| Göçen toprak, çamur, batma | PhysX ve Gazebo'da yok; Project Chrono'nun SCM modeli gibi Bekker–Wong tabanlı eklentilerle | Kaba tahmin (§6); toprak parametreleri sonraki aşama |
| Ot, esneyen dal | Zayıf | Yok; ot yalnız görsel ve sensör etkisi olarak |

**Zemin sınıfları** (ilk liste, bahçe sahibiyle doğrulanacak): kıraç taşlık, sürülmüş toprak, otlu, sıkışmış yol ve dönüş alanı, set ve hendek kenarı. Her sınıf **kuru** ve **ıslak** durumda ayrı değer taşır; durum, kayıttan önceki günlerin yağışından (`weather_hourly`) çıkar.

**Dil.** Ürün "sınama" diye anlatılır. Hareket kontrolü için "eğitim" iddiası, fizik kalibrasyonu doğrulama karnesiyle gösterilene kadar yapılmaz. Algı tarafında (kamera ve LiDAR) eğitim iddiası daha erken yapılabilir, çünkü orada fizik değil görüntü belirleyicidir.

## 6. MARABA-I ile sahada fizik ölçümü

MARABA-I tarama kitini taşıyarak parselleri tarar. Aynı koşuda iki kayıt birlikte tutulursa fizik ölçümü ek bir saha işi olmadan biriker:

- **Kitin kaydı (bugün var):** Unitree L2 bulutu ve IMU'su, F9P'nin ham GNSS'i (PPK sonrası santimetre konum ve hız), 360° kamera. Saati GNSS'e bağlı ([arayuzler.md](arayuzler.md) "Kit kaydedicisi").
- **Robotun kaydı (eklenecek):** Teker hızları (hoverboard kartının geri bildirimi, hall sensörleri), komut edilen hız, MPU6050 IMU, paket akımı ve gerilimi (INA228), sıkışma olayları (`jam_monitor`), görev durumu. maraba'da bu konular ROS'ta yayınlanıyor. Kitin oturumuyla aynı saatte kaydedilmeleri gerekiyor.

Bu iki kayıttan çıkanlar:

| Ölçülen | Nasıl | Sahnede neye dönüşür |
| --- | --- | --- |
| **Teker kayması** | Teker hızı ile kitin PPK hızının farkı: kayma oranı = 1 − v_yer / v_teker | Zemin sınıfı başına sürtünme ve kayma eğrisi |
| **Yuvarlanma direnci ve enerji** | Paket gücü (akım × gerilim), hız ve eğimden; düz ve sabit hızlı bölümlerde | Yuvarlanma direnci katsayısı; metre başına enerji |
| **Titreşim ve zıplama** | Dikey ivme (L2 IMU'su ve MPU6050), hıza bölünerek konuma bağlı pürüz | Zeminin pürüz spektrumu |
| **Eğimde duruş ve yan kayma** | IMU'nun yunuslama ve yatış açısı ile arazi katmanının eğimi; yandan sapma | Zemin ağının doğrulanması; eğimde tutunma |
| **Takılma ve sıkışma** | `jam_monitor` olayları ve konumları | Sahnede zor noktalar; senaryolara "takılma noktası" |
| **Batma (kaba)** | Kitin yer bulutuna göre yüksekliğindeki kalıcı düşüş | Islak ve yumuşak zeminde kaba batma tahmini |
| **Islaklık bağlamı** | Kayıttan önceki günlerin yağışı | Kuru ve ıslak değerlerin ayrılması |

**Sınırlar.**
- **Tek teker tipi.** MARABA-I hafif bir robot ve hoverboard göbek motorlu küçük tekerlerle gidiyor. Ölçülen değerler bu teker ve bu yük için geçerli. Paletli ya da ağır bir robota taşımak bir toprak modeli (Bekker–Wong) üzerinden tahmin olur; belirsizliği karnede yazılır. Ek yükle ve farklı tekerle koşular bu belirsizliği daraltır.
- **Teker başına akım yok.** Hoverboard kartının geri bildirimi bugün teker hızını veriyor, teker başına akımı vermiyor. Güç yalnız paket düzeyinde ölçülür.
- **Robotun GNSS'i zayıf.** NEO-6M'in hızı kayma ölçümü için yeterli değil. Yer hızı kitin F9P'sinden (PPK) alınır.
- **Mevsim.** Bir parselin ıslak zemin değerleri ancak ıslak günde koşu yapıldıysa ölçülür. Kış ve ilkbahar taramaları bunu doğal olarak toplar.

## 7. Kalibrasyon döngüsü ve doğrulama karnesi

1. MARABA-I bir parseli tarar; kit ve robot kaydı birlikte tutulur.
2. Parselin sahnesi üretilir (§3).
3. Aynı görev, aynı komutlarla, MARABA-I'nın simülasyon modeliyle sahnede koşturulur. maraba'nın Gazebo arka ucu ve robot modeli (`hoverbot.sdf`) bugün var.
4. Gerçek ve sanal koşu karşılaştırılır: iz sapması, kayma, enerji, titreşim, takılma noktaları.
5. Zemin sınıfı değerleri farkı küçültecek şekilde güncellenir. Değerler sürümlüdür; eski değerler silinmez.
6. Sahneye **doğrulama karnesi** eklenir: hangi koşularla, hangi koşullarda (kuru ya da ıslak) doğrulandığı ve kalan fark.

Karnesi olan sahne "sahada doğrulanmış" diye satılır. Bu iddia başka sahne satıcılarında kolay bulunmaz ve zamanla büyüyen asıl farkımızdır: MARABA-I ne kadar çok parsel tararsa sahne kütüphanesi ve zemin değerleri o kadar büyür.

**İlk alıcı biziz.** maraba'nın Gazebo dünyası bugün boş bir düzlem (`empty.sdf`); bahçe testi düz zeminde, 5 m aralıklı altı ağaçlık düzgün bir ızgarada koşuyor (`test_orchard_stack.py`). İlk sahneler maraba'nın CI'ına girer. Ürünü dışarıya satmadan önce kendi robotumuzla işe yaradığını görürüz.

## 8. Senaryolar ve çoğaltma

**Gerçek sahne:** Bir parselin bir taramasının birebir kopyası. Sayısı taranan parsel ve tarama sayısı kadardır.

**Türetilmiş sahne:** Gerçek taramalardan ölçülen dağılımlarla (ağaç aralığı, sıra yönü, taç çapı ve boyu, eğim, set aralığı, zemin sınıfı oranları) prosedürel üretilmiş bahçe. Sınırsız çoğaltılabilir. Pakette türetilmiş olduğu açıkça yazılır ve doğrulama karnesi taşımaz.

**Değişkenler:**

| Eksen | Örnek değerler |
| --- | --- |
| Mevsim ve taç | Kış (yapraksız, iskelet görünür), ilkbahar, yaz (dolu taç, salkım) |
| Zemin durumu | Kuru, ıslak, yeni sürülmüş, otlu (ot boyu) |
| Işık | Saat ve güneş konumu, bulut |
| Engel | Taş, kesek, sulama hortumu, unutulmuş alet, insan, hayvan, park etmiş araç |
| Konum hizmeti | RTK sabit, RTK kayıp, GNSS'in taç altında bozulması |
| Bağlantı | LTE kopması ve geri gelmesi |

**Konum ve bağlantı koşulları dünyada değil, robotu süren düzenekte uygulanır.** Senaryo dosyası koşulu yazar (`gnss`: `rtk_fixed`, `rtk_lost`, `canopy_degraded`; `gnss_window_s`: RTK kaybının koşu saniyesi olarak penceresi; `link_drops`: LTE kopma pencereleri). Paketteki başvuru düzeneği `sim drive --scenario` bunları `probe_robot`'a şöyle uygular; robot üreticisinin düzeneği aynı şeyi kendi robotuna yapar:

- **GNSS modeli `gnss-sim-v1`:** robotun denetleyicisi gerçek konum + hata ile sürer; koşu kaydında `x`, `y` gerçek konum kalır (puanlama ona bakar), denetleyicinin gördüğü konum `est_x`, `est_y`, kalite `gnss_quality`. RTK sabit: eksen başına 2 cm beyaz gürültü. RTK kayıp (yalnız pencere içinde): kalite `float`, yönü yavaşça dönen 0,1 m/sn'lik bir sapma (en çok 1,5 m) ve 0,3 m beyaz gürültü. Taç altı (robot bir ağacın taç yarıçapı içindeyken; taç yoksa 2 m): kalite `degraded`, 0,3 m gürültü ve ara sıra (ortalama 20 sn'de bir) 2 sn süren 1 m'lik çok yollu sıçrama. Tohum senaryo kimliğinden; aynı senaryo aynı hata dizisini verir (Gazebo'nun zamanlaması kadar fark olabilir). **Değerlerin hepsi tahmindir**, sahada RTK kaybı ya da taç altı ölçülmedi (`services/pipeline/src/orchados_pipeline/sim/data/gnss-sim-v1.json`).
- **Politika (başvuru güvenli davranışı):** bağlantı kopunca robot ilk adımda (10 Hz) durur, bağlantı dönene kadar bekler, sonra görevine kaldığı yerden devam eder (`--link-policy stop`); konum kalitesi `fixed` değilken de aynısını yapar (`--gnss-policy stop`). `continue` koşulu yok sayar; kalan bir koşuyu göstermek ve sınamak için vardır. Taç altında `stop` politikası, robot taç altında durursa kalite dönmediği için süre sınırına kadar bekleyebilir; daha iyi bir strateji robot yazılımının işidir.
- **Olaylar:** pencere kenarlarında `link_lost`, `link_restored`, `gnss_degraded`, `gnss_restored`; durma kararında `stop` (`reason`).

**Görevler** platformun hizmetleriyle aynı dili konuşur ([coklu-hizmet tasarımı](superpowers/specs/2026-12-03-coklu-hizmet-design.md)): alan kapsama (biçme, ilaçlama), ağaç başına iş (toprak işleme), tarama turu, istasyona dönüş ve şarja oturma, belirli bir ağaca gitme.

"1000 farklı görev" bu üç eksenin çarpımıdır: sahne × değişken × görev. Örneğin 20 gerçek sahne, 10 değişken kombinasyonu ve 5 görev 1000 senaryo eder. Pazarlamada gerçek ve türetilmiş sahnelerin sayısı ayrı söylenir.

## 9. Puanlama

Her senaryo koşusu aynı ölçütlerle puanlanır. Ölçütler platformun model kabul testiyle aynıdır ([robot-filo-platformu.md](robot-filo-platformu.md) §4.1); böylece sanal sonuç ile saha sonucu karşılaştırılabilir.

| Ölçüt | Tanım |
| --- | --- |
| Kapsama oranı | İstenen alanın işlenen payı |
| Sınır ve geçilmez bölge ihlali | İhlal sayısı, en büyük taşma (m) |
| Çarpma | Gövde, dal ve engel temasları |
| Takılma | Robotun ilerleyemediği olaylar, kendiliğinden kurtulup kurtulmadığı |
| Süre ve enerji | Görev süresi, metre ve dekar başına enerji |
| Güvenli durma | İnsan ve hayvan engelinde durma mesafesi, E-stop tepkisi |
| Bağlantı kopunca davranış | Durdu mu, devam etti mi, güvenli noktaya döndü mü |
| Konum kaybında davranış (bilgi) | RTK kayıp penceresinde durdu mu; tahmini konumun gerçekten uzaklığı (p50, p95). Kalma nedeni değildir |

`scoring-v1`'de bağlantı kuralı: kopmanın başından 2 sn sonra kopma bitene kadar her örnekte hız en çok 0,05 m/sn ise `stopped`, değilse `continued`, koşu o zamana varmadıysa `not_reached`. RTK kaybı aynı kuralla yalnız bilgi olarak yazılır (`gnss_behaviour`), çünkü RTK'sız durmak mı devam etmek mi doğrudur görevine ve robotun algılayıcılarına bağlıdır.

Puanlama aracı alıcının makinesinde çalışır. Sonuç bir rapor dosyası ve isteğe bağlı olarak karşılaştırma tablosu (aynı senaryoda farklı yazılım sürümleri) olarak çıkar.

## 10. Robot filo platformuyla ilişki

Ürün bağımsızdır, ama platformla birbirini besler:

- **Sanal kabul.** Platforma katılmak isteyen bir modelin kabul testi önce bu sahnelerde koşar. Saha denemesine yalnız sanal kabulü geçen model gelir. Platformun darboğazı robot arzı olduğu için bu yolda ücret düşük tutulur ya da hiç alınmaz.
- **Veri akışı iki yönlü.** Platformdaki her iş aynı zamanda bir taramadır ([robot-filo-platformu.md](robot-filo-platformu.md) §7.5). Dış sağlayıcıların robotları da kendi kayıtlarını verirse farklı teker ve ağırlıklarla zemin değerleri genişler. Bu, sağlayıcı sözleşmesinde konuşulacak bir konudur.

## 11. İş modeli (taslak)

| Kalem | Biçim |
| --- | --- |
| Sahne paketi | Paket başına satış ya da yıllık abonelik (kütüphaneye erişim, yeni sahneler) |
| Akademik lisans | İndirimli; yayınlarda kaynak gösterme şartı |
| Sentetik algı verisi | Görüntü ve bulut sayısına göre |
| Özel sahne | Müşterinin bahçesinin taranması ve sahnesi; tarama ücreti artı sahne |
| Sanal kabul | Platform için düşük ücretli ya da ücretsiz (§10) |

Fiyatlar açık sorudur (§13).

## 12. Aşamalar

| Aşama | Ne | Bitti sayılır |
| --- | --- | --- |
| **0. Prototip** | Demo parseli A'nın (sentetik bulut) sahnesi Gazebo'ya çıkar: zemin ağı, gövdeler, taç kabukları, etiketler. MARABA-I'nın Gazebo modeli bu sahnede bir sıra boyunca gider | maraba'nın bahçe testi bu sahnede koşuyor |
| **1. Robot kaydı** | Robot konuları kitin oturumuna aynı saatle kaydedilir; kayma, güç, titreşim çıkarımı yazılır (önce sentetik koşularla) | Bir saha koşusundan zemin sınıfı başına ilk değerler |
| **2. İlk gerçek sahne ve karne** | Kendi bahçelerimizden ilk gerçek tarama sahnesi; kalibrasyon döngüsü (§7) | Doğrulama karnesi olan ilk sahne |
| **3. Isaac Sim ve görüntü** | USD dışa aktarımı, Gaussian splat görüntü katmanı, puanlama aracı | Bir dış alıcı (üretici ya da laboratuvar) sahneyle kendi robotunu sınadı |
| **4. Kütüphane** | Türetilmiş sahneler, değişkenler, senaryo kataloğu; satış | Ödeyen ilk müşteri |

Aşama 0 ve 1 dış müşteri olmadan da değerlidir: maraba'nın testleri gerçekçileşir.

## 13. Açık sorular

Sorular 2–7 ilk uygulama için cevaplandı (5 Aralık 2026; sahip, cevapları ana ajana bıraktı). Uygulama planı: [superpowers/plans/2026-12-05-simulasyon-sahneleri.md](superpowers/plans/2026-12-05-simulasyon-sahneleri.md).

1. **Talep.** Kaç üretici ve laboratuvar gerçek bahçe sahnesi için ödeme yapar? **Açık.** Aşama 3'ten önce birkaç görüşmeyle doğrulanmalı. Aşama 0–2 talepten bağımsız olarak maraba için değerli olduğu için yapılır.
2. **Önce hangi motor?** **Cevap:** Gazebo (Harmonic, SDF 1.10) birincil hedef ve sınanan yol. USD dışa aktarımı aynı turda yazılır; NuRec (Gaussian splat) bu turda yok. **Isaac Sim denetimi (6 Aralık 2026):** dosya Isaac Sim'de **açılmadı**. Isaac Sim 5.1.0 bulut makinesine pip ile kuruldu, ama makinede NVIDIA GPU'su, sürücüsü ve Vulkan sürücüsü yok ve başlatma NVIDIA EULA'sını sahip adına kabul etmeyi gerektirdiği için denenmedi. Doğrulananlar: OpenUSD 26.11 (`usd-core`) `UsdValidation` doğrulayıcılarının 30'u hata vermedi; NVIDIA'nın `omniverse-asset-validator` 1.2.0'ı (usd-core 24.11 ile) yalnız ASCII performans önerisini verdi; Isaac ve PhysX beklentileri birim testlerinde (`tests/sim/test_usd.py`); NVIDIA Newton 1.8.0 (CPU) dosyayı içe aktardı ve kutu denemesini geçti. Dört eksik düzeltildi (gövde silindirinin `extent`'i yazılmıyordu ve 2 m'lik kutu sayılıyordu, ışık ve görüntü malzemesi yoktu, `kilogramsPerUnit` yoktu, kış dalları dış bükey kabuğa dönüşüyordu) ve UsdSemantics etiketleri eklendi. Hâlâ GPU'lu bir Isaac Sim koşusu isteyenler: dosyanın Isaac Sim'de hatasız açılması, PhysX'in zemini, gövdeleri, taçları ve fizik malzemesini okuması ve kutuların PhysX'te zeminde durması, RTX görüntüsü ve Replicator bölütlemesinin etiketleri okuması. Sahip bunu `services/pipeline/scripts/isaac_check.py` ile çalıştırır (§14.6).
3. **Robot kaydı nerede tutulur?** **Cevap:** Kitin kaydedicisinde. Robotun konuları kitin `ros2 bag record`'una eklenir (`[robot] topics`); tek oturum, tek saat (kitin GNSS'e bağlı saati). Konu adları ve mesaj türleri [arayuzler.md](arayuzler.md) "Robot kaydı"nda.
4. **Teker başına akım.** **Cevap:** Bu turda yok. Sözleşme teker başına akımı isteğe bağlı alan olarak taşır (`JointState.effort`); maraba yazılımı verirse çıkarım kullanır, vermezse paket gücüyle çalışır.
5. **Splat kalitesi.** **Cevap:** Bu turda denenmez (GPU ve eğitim ister). Sahne görüntüsü çokgen ağlarla verilir; splat Aşama 3'ün işi olarak kalır.
6. **Koordinatlar.** **Cevap:** Sahne varsayılan olarak yerel çerçevede ve coğrafi konum olmadan verilir. Kendi kullanımımız için `--georef` başlangıç noktasını `scene.json`'a yazar.
7. **Türetilmiş sahnenin değeri.** **Cevap:** Türetilmiş sahne ayrı tutulur: `scene.json`'da `source.kind = "derived"`, tohum ve dağılım sürümüyle; doğrulama karnesi taşımaz. Fiyattaki yeri 8. soruyla birlikte açık.
8. **Fiyat ve lisans.** Satın alma mı, abonelik mi; sahne kullanım hakları (alıcı türetip yeniden dağıtabilir mi)? **Açık.**

## 14. Kullanım

İlk uygulamanın komutları, çıktıları ve sınırları. Format ayrıntısı [arayuzler.md](arayuzler.md) "Simülasyon sahneleri" ve "Robot kaydı"nda, komut seçenekleri `services/pipeline/README.md`'de ("Simülasyon sahneleri", "Saha fiziği", "Senaryolar ve puanlama").

### 14.1 Kurulum

- **Hat:** `cd services/pipeline && uv sync --extra sim`. `sim` eki USD için `usd-core`'u kurar; onsuz yalnız Gazebo sahnesi yazılır.
- **Gazebo Harmonic** (Ubuntu 24.04): OSRF'nin apt deposu (`packages.osrfoundation.org`), paketler `gz-harmonic`, `python3-gz-transport13`, `python3-gz-msgs10`. Python bağları sistemin Python 3.12'si için derlenir; hattın ortamı başka sürümdeyse `sim drive` Gazebo ile küçük bir `python3.12` köprü süreciyle konuşur.
- **Isaac Sim** (isteğe bağlı, yalnız denetim için): RTX GPU, Python 3.11, GLIBC 2.35+; `pip install "isaacsim[all,extscache]==5.1.0" --extra-index-url https://pypi.nvidia.com` (~16 GB). İlk açılışta NVIDIA Omniverse EULA'sı kabul edilir. Ayrıntı §14.6.
- **Gazebo olmadan** sahne, senaryo, puanlama, saha fiziği ve kalibrasyon çalışır; robot sürülemez, saha koşusu yeniden oynatılamaz. `gazebo` işaretli testler `gz` yoksa atlanır.

### 14.2 Tek komutla

`scripts/sim-demo.sh <boş klasör>` bütün zinciri sentetik veriyle çalıştırır, her çıktının yerini ve ölçülen sayıları yazar. `gz` yoksa sürüş, puanlama ve doğrulama adımlarını atladığını söyler (`SIM_DEMO_NO_GAZEBO=1` aynısını `gz` varken yapar). `SIM_DEMO_DRIVE_S` her koridor sürüşünün süresini sınırlar (varsayılan 300 sn).

### 14.3 Adım adım

| Sıra | Komut | Çıktı |
| --- | --- | --- |
| 1 | `sim demo-session demo` | Demo parseli A'nın sentetik taramasından oturum klasörü: `lidar/cloud.ply`, `cloud.json`, `trees.json`, `parcel.geojson` (sınır, giriş) |
| 2 | `sim export demo --out sahne --format sdf,usd` | Sahne klasörü (`sim-scene-v1`): `scene.json`, `materials.json`, `gazebo/world.sdf` ve modeller, `usd/scene.usda` |
| 3 | `scenario generate sahne --out senaryolar` | 200 senaryo (`scenarios/<id>.json`), her birinin Gazebo dünyası (`worlds/<id>/world.sdf`), `catalog.json` |
| 4 | `sim drive sahne --out kosu.json [--world senaryolar/worlds/<id>/world.sdf]` | Gazebo'da `probe_robot`'un koridor sürüşü: `orchados.sim_run/1` (10 Hz konum, temaslar) |
| 4b | `sim drive sahne --scenario senaryolar/scenarios/<id>.json --out kosu.json [--gnss-policy stop\|continue] [--link-policy stop\|continue]` | Senaryonun koşusu: dünyası (`worlds/<id>/world.sdf`, `--world` ile değişir), `scenario_id`'si, görev süre sınırı (koşu saniyesi), GNSS (`gnss-sim-v1`) ve bağlantı koşulları (§8); kayıtta `est_x`, `est_y`, `gnss_quality` ve bağlantı ve GNSS olayları. Varsayılan politika `stop`. `--replay` ile birleşmez |
| 5 | `scenario score senaryolar/scenarios/<id>.json kosu.json --scene sahne --out puan.json` | Puan raporu (`scoring-v1`): kapsama, sınır ihlali, temas, enerji, bağlantı davranışı; çıkış kodu 0 geçti, 2 kaldı |
| 6 | `scenario compare puan1.json puan2.json` | Koşu başına bir satırlık Markdown tablo |
| 7 | `field synth saha --scan` | Sentetik MARABA-I koşusu: robot konularıyla MCAP, PPK yörüngesi, zemin bölgeleri, doğru cevap (`field_truth.json`); `--scan` ile parselin çıplak taraması (koşunun kendi çerçevesinde) |
| 8 | `field extract saha --surfaces saha/surfaces.geojson --state dry --out field_physics.json --run-out field_run.json` | Zemin sınıfı başına kayma, yuvarlanma direnci, pürüz, enerji, takılma (`field-physics-v1`); koşu `orchados.sim_run/1` olarak |
| 9 | `field calibrate field_physics.json --out materials.json` | Yeterli kesitle ölçülen değerler yeni malzeme sürümünde (`materials-<hash8>`, kaynak `field`); ötekiler varsayılan kalır |
| 10 | `sim export saha --out saha-sahne --surface surulmus --materials materials.json` | Saha koşusunun sahnesi, kalibre malzemeyle |
| 11 | `sim drive saha-sahne --out tekrar.json --replay field_run.json` | Saha koşusunun komutları Gazebo'da yeniden oynatılır |
| 12 | `field validate --field field_run.json --sim tekrar.json --scene saha-sahne --state dry` | Doğrulama karnesi `saha-sahne/validation.json`; `scene.json`'un `validation` alanı onu gösterir |
| 13 | `scenario derive turetilmis --seed 1` ve `sim export turetilmis --out t-sahne --derived` | Dağılımlardan türetilmiş bahçe ve sahnesi (`source.kind = "derived"`, karne taşımaz) |

Komutların hepsi `uv run orchados-pipeline ...` ile çalışır. Çıktılar sürümlüdür: başka bir sahne aynı klasöre yazılmaz, önceki karne `validation-<hash8>.json` olarak kalır.

### 14.4 Ne doğrulandı, ne doğrulanmadı

Hepsi sentetik veriyle (5 Aralık 2026, 4 çekirdekli bulut makinesi):

- **Sahne:** demo parseli A'da 70 ağacın 69'unun gövdesi buluttan bulundu (eksik olan veri kümesinin `absent` ağacı, varsayılan gövdeyle). Gövde konumu sentetik doğrusundan ortanca 1,4 mm, en çok 7,6 cm (96 sentetik ağaç). Taç altında zemin görmeyen yerlerde zemin ağı kesintisiz, doğru düzlemden en çok 0,15 m. Sahne 25 MB (Gazebo 16 MB, USD 8 MB).
- **Gazebo:** dünya açılıyor, `probe_robot` koridorlarda sürülüyor (sentetik 2 x 3 sahnede orta çizgiden sapma RMS 2,1 cm), senaryo dünyası engellerle açılıyor, saha koşusu yeniden oynatılıyor, karne sahneye yazılıyor.
- **Senaryo koşulları (6 Aralık 2026):** `sim drive --scenario` bağlantı kopmasını ve RTK kaybını `probe_robot`'a uyguluyor. Sentetik 2 x 3 sahnede (6–14 sn kopma, 22–28 sn RTK kaybı, 35 sn süre sınırı) varsayılan `stop` politikası `link_behaviour` `stopped` ve `gnss_behaviour` `stopped` verdi; robot kopmadan 0,2 sn sonra durdu, bağlantı dönünce devam etti; `continue` politikası `link_behaviour` `continued` ile kaldı. RTK sabitken tahmini konumun gerçekten uzaklığı p50 2,3 cm, p95 5 cm; RTK kayıp penceresi dahil p95 0,77 m. `scripts/sim-demo.sh`'te demo sahnesinin iki senaryosu (120–150 sn kopma, 300 sn duvar saati) `link_behaviour` `stopped` ile geçti (durma 0,2 sn); kapsama, demonun süre sınırı yüzünden kaldı (%1,2).
- **Saha fiziği:** sentetik koşunun kayma, yuvarlanma direnci ve pürüzü doğru cevabın birkaç yüzdesi içinde çıkıyor. Koşu ölçümün varsaydığı fizikle üretildiği için bu, yöntemin tutarlılığını gösterir; sahadaki doğruluğu göstermez.
- **Doğrulanmadı:** gerçek tarama sahnesi; gerçek saha kaydı (maraba konuları yayımlamıyor); sürtünme (`mu`) kalibrasyonu (en az 10 yüksek kaymalı kesit gerekir, sentetik koşudaki tek takılma yetmez); robot verimi ve boşta gücü (tahmin, masada ölçülecek); USD'nin Isaac Sim'de açılması (§14.6: statik doğrulama ve CPU'da Newton yapıldı, Isaac Sim GPU ister); `gnss-sim-v1`'in değerleri (hepsi tahmin, sahada RTK kaybı ve taç altı ölçülmedi); taç altı koşulunun (`canopy_degraded`) Gazebo sürüşü (yalnız birim testte sınandı; paketteki matriste yok).
- **Yeniden oynatmanın sınırı:** `--replay` tekerin komut hızlarını açık döngüde gönderir. Sahada kayma vardır, simülasyonda yok denecek kadar azdır; iz dönüşlerde ayrılır. Karnedeki `path_rms_m` bu farkı gösterir, geçti ya da kaldı demez.

### 14.5 Robot üreticisi sahneyi nasıl kullanır

**Gazebo (sınandı):**
1. Sahne klasörünü açar: `GZ_SIM_RESOURCE_PATH=<sahne>/gazebo/models gz sim <sahne>/gazebo/world.sdf`.
2. `probe_robot` yerine kendi robotunu koyar: `world.sdf`'teki `probe_robot` `<include>`'unu kendi modeliyle değiştirir; başlangıç `scene.json`'daki `labels.entry` (yerel metre). Sıra yönü `labels.row_azimuth_deg`.
3. Engelli ya da ıslak koşul için senaryonun dünyasını açar (`worlds/<id>/world.sdf`). Görev, süre sınırı ve konum ve bağlantı koşulları senaryo dosyasındadır; robotun düzeneği uygular. Başvuru örneği `sim drive --scenario` ve `services/pipeline/src/orchados_pipeline/sim/conditions.py` (§8): denetleyiciye gerçek konum yerine GNSS modelinin tahminini verir, kopma pencerelerinde robotun bağlantısını keser, ikisini koşu kaydına yazar.
4. Koşusunu `orchados.sim_run/1` olarak yazar (en az zaman, x, y; enerji için güç) ve `scenario score` ile puanlar.

Gazebo yalnız sürtünmeyi (`mu`, `mu2`) uygular. Yuvarlanma direnci, pürüz ve batma `materials.json` ve `scene.json`'da bilgi olarak durur; robot modeli kullanmak isterse oradan okur.

**Isaac Sim (Isaac Sim'de açılmadı; statik ve CPU'da denetlendi, §14.6):**
1. `usd/scene.usda`'yı açar. Fizik sahnesi, zemin çarpışma ağı, gövde silindirleri ve taç kabukları, fizik malzemeleri, görüntü malzemeleri, güneş ve gök ışığı ve anlamsal etiketler (`ground`, `trunk`, `crown`) dosyadadır; ağacın asıl kimliği `orchados:treeId`. Önce `services/pipeline/scripts/isaac_check.py` ile sahnenin kendi Isaac Sim kurulumunda çalıştığını görebilir.
2. Kendi robotunu sahneye ekler (sahnede hiçbir katı cisim yok, hepsi statik), başlangıcı `labels.entry`'ye koyar.
3. Bölütleme doğru cevabı isterse Replicator etiketleri doğrudan okur (`semantics:labels:class`; Isaac Sim 4.x için eski `SemanticsAPI` de yazılı).
4. Koşuyu aynı biçimde yazar ve puanlar.

PhysX yalnız sürtünmeyi ve sekmeyi uygular; yuvarlanma direnci, pürüz ve batma fizik malzemesinde `orchados:` öznitelikleri olarak durur.

### 14.6 Isaac Sim denetimi

6 Aralık 2026, 4 çekirdekli GPU'suz bulut makinesi, sentetik sahneler: demo parseli A kuru ve ıslak (70 ağaç, 245 x 211 hücre), türetilmiş sahne (`scenario derive --seed 7`, 32 ağaç) ve kış iskeletli küçük sahne (`lidar synth --leafless` ve `lidar skeleton`, 5 ağaç, 4'ü dal tacı).

| Adım | Araç | Sonuç |
| --- | --- | --- |
| Isaac Sim'i başsız açmak | `isaacsim[all,extscache]==5.1.0.0`, Python 3.11, GLIBC 2.39 | Kurulum tamam (6 dk 55 sn, 16 GB). **Başlatılmadı:** makinede NVIDIA GPU'su ve sürücüsü yok (`nvidia-smi` yok, `/dev/nvidia*` ve `/dev/dri` yok, Vulkan ICD yok); başlatma EULA'nın sahip adına kabulünü istediği için denenmedi. Isaac Sim RTX GPU ister |
| usdchecker | OpenUSD 26.11 `UsdValidation` (usdchecker'ın arka ucu), 30 doğrulayıcı | Hata yok (birim testinde de çalışır) |
| NVIDIA doğrulayıcı | `omniverse-asset-validator` 1.2.0, usd-core 24.11, bütün kategoriler | Yalnız `UsdAsciiPerformanceChecker`: büyük diziler ikili biçimde (`.usdc`) daha hızlı yüklenir. Sözleşme okunur ASCII'de kaldı; alıcı `usdcat scene.usda -o scene.usdc` ile çevirir. `MaterialUsdPreviewSurfaceChecker` usd-core paketinde `usdHydra` kaynakları olmadığı için başlatılamadı (araç sorunu); aynı denetimi usd-core 26.11'in `ShaderSdrCompliance`'ı hatasız geçti |
| Isaac ve PhysX beklentileri | `tests/sim/test_usd.py` | Z yukarı, metre, kilogram, `defaultPrim`; tek fizik sahnesi, −Z 9,81; katı cisim ve kütle yok; zemin `CollisionAPI` + `MeshCollisionAPI` `none`; gövde silindir, yapraklı taç `convexHull`, dal tacı `none`; üçgen ağlar geçerli (indis, sonlu nokta, sıfır alanlı yüz yok, kullanılmayan nokta yok, `extent` doğru), zemin yüzleri yukarı, kabuk yüzleri dışa; fizik malzemesi `physics` amacıyla bağlı ve sahnenin durumuyla aynı; geçerli prim adları, dış dosya yolu yok; görüntü malzemesi ve ışıklar; iki biçimde etiket |
| Fizik vekili | NVIDIA Newton 1.8.0 (Warp 1.20, CPU), `scripts/newton_check.py`, XPBD 600 Hz, 5 sn | Dört sahnenin hepsi geçti (aşağıda) |

**Bulunan ve düzeltilen:**
- **Gövde silindirinin `extent`'i yazılmıyordu.** USD'de yazılmamış silindir `extent`'i şemanın varsayılanıdır (yarıçap 1, boy 2 m'lik kutu). Sınır kutusu kullanan her şey (görüş kesmesi, Replicator'ın 2D ve 3D kutuları) gövdeyi 2 m'lik kutu sayardı. Artık yarıçap ve boydan yazılıyor.
- **Işık ve görüntü malzemesi yoktu.** Malzemeler yalnız fizik amaçlıydı; RTX görüntüsü renk için `displayColor`'a kalıyordu ve sahnede ışık yoktu. Zemine, gövdeye ve taça birer `UsdPreviewSurface`, güneş yönünde `DistantLight` (`/World/Sun`, `scene.json`'daki güneş açılarıyla) ve `DomeLight` (`/World/Sky`) eklendi.
- **`kilogramsPerUnit` yazılmıyordu.** UsdPhysics varsayılanı zaten 1; kütle birimini okuyan araçlar için açık yazılıyor (alıcının robotu kütleyi kilogramla verir).
- **Kış dalları dış bükey kabuğa dönüşüyordu.** Dal tacı (`orchados:crownKind = branches`) da `convexHull` ile işaretliydi; PhysX yapraksız ağacı içi dolu bir kabuk olarak çarpıştırırdı. Artık üçgen ağın kendisi (`none`, statik çarpıştırıcıda PhysX'in kabul ettiği; Gazebo da aynı ağı kullanıyor).
- **Etiketler:** Isaac Sim 5 `SemanticsAPI`'yi kullanımdan kaldırdı. Her etiket artık `SemanticsLabelsAPI:class` (`semantics:labels:class`) olarak da yazılıyor; eski biçim 4.x ve 5.x bölütlemesi için kaldı. Not: usd-core `SemanticsAPI`'yi tanımadığı için `GetAppliedSchemas()`'ta göstermez; dosyada yazılıdır.

**Newton fizik vekili (5 sn; kutular 0,3 m, kütle Newton'un varsayılan yoğunluğundan; kaydırılan kutu gövdeden 0,25 m önce, 3 m/sn):**

| Sahne | İçe aktarılan şekiller | Zemin `mu` | Altı kutu: alt yüz ile zemin farkı, en çok | Son hız, en çok | Gövdeye kaydırılan kutu: temas noktasına göre en ileri | Gövdesiz kontrol |
| --- | --- | --- | --- | --- | --- | --- |
| A, kuru | 70 silindir, 69 dış bükey, 70 ağ (zemin + taçların görüntü ağı) | 0,75 | 0,7 mm | 5,2 mm/sn | −2,1 mm (durdu) | +0,314 m (geçti) |
| A, ıslak | aynı | 0,60 | 0,7 mm | 4,0 mm/sn | −2,1 mm | +0,336 m |
| Türetilmiş | 32, 32, 33 | 0,75 | 2,6 mm | 8,3 mm/sn | −1,3 mm | +0,267 m |
| Kış iskeleti | 5, 1, 6 | 0,75 | 0,3 mm | 8,7 mm/sn | −2,1 mm | +0,209 m |

Kutular düştükleri yerde zemine oturdu, zeminden geçmedi (5 sn boyunca merkezin zeminden yüksekliği hiç 0,15 m'nin altına inmedi), gövdedeki kutu gövdede durdu; gövde çıkarılınca aynı kutu o noktayı geçti. Islak zeminde kutu daha uzağa kaydı: Newton fizik malzemesinin bağlamasını ve sahnenin durumunu okuyor. İçe aktarma 0,1–0,4 sn, 5 sn'lik koşu ~8 sn duvar saati.

**Hâlâ GPU'lu Isaac Sim koşusu isteyenler (`scripts/isaac_check.py`):** dosyanın Isaac Sim 5.x'te uyarısız açılması; PhysX'in üçgen ağ zemini (~103 000 üçgen), silindir gövdeleri ve kabuk taçları kabul etmesi ve dal taçlarının üçgen ağıyla çalışması; fizik malzemesinin PhysX'te zemine uygulanması; kutuların ve basit tekerli gövdenin PhysX'te zeminde durması ve gövdelerde kalması; RTX görüntüsünün ışık ve malzemeyle anlamlı çıkması; Replicator bölütlemesinin `ground`, `trunk`, `crown` etiketlerini (hangi şemadan) okuması. Betik hiç çalıştırılmadı; ilk koşuda API düzeltmesi gerekebilir.

**Çalıştırma (GPU'lu makinede):**

```bash
cd services/pipeline && uv sync --extra sim
uv run orchados-pipeline sim demo-session /tmp/demo-a
uv run orchados-pipeline sim export /tmp/demo-a --out /tmp/sahne-a --format sdf,usd
python3.11 -m venv ~/isaac && ~/isaac/bin/pip install "isaacsim[all,extscache]==5.1.0" --extra-index-url https://pypi.nvidia.com
~/isaac/bin/python scripts/isaac_check.py /tmp/sahne-a/usd/scene.usda --vehicle --out /tmp/isaac-check
```

Çıktı: JSON rapor (`/tmp/isaac-check/report.json`), `render/rgb_0000.png` ve bölütleme görüntüsü, sonunda `PASS` ya da `FAIL`. Seçenekler ve GPU'suz Newton denemesi `services/pipeline/README.md` "Simülasyon sahneleri"nde.

### 14.7 Kendi robotun (ROS 2)

Alıcı kendi ROS 2 robotunu (URDF, xacro ya da SDF; Gazebo Harmonic eklentileri ya da `gz_ros2_control`) ve kendi gezinme yığınını sahneye koyar ve tek başlatma komutuyla puanlanabilir koşu alır. Paket `services/sim-ros/orchados_sim/` (ROS 2 Jazzy, `ament_python`; boru hattını içe aktarmaz; ROS 2 Jazzy, `ros-jazzy-ros-gz` ve numpy yeter, paketleme dalının Docker kalıbına girer). Alıcıya dönük kılavuz paketin `README.md`'sinde (İngilizce), konu sözleşmesi [arayuzler.md](arayuzler.md) "Simülasyon: kendi robotun"da.

```bash
# bir kez: colcon çalışma alanında
colcon build --packages-select orchados_sim && source install/setup.bash
# koşu: robot girişte doğar, senaryonun koşulları konu olarak gelir, görev süre sınırında biter
ros2 launch orchados_sim scene.launch.py scene:=sahne scenario:=senaryolar/scenarios/<id>.json \
    robot:=robotum.urdf.xacro robot_name:=robotum cmd_vel_topic:=/robotum/cmd_vel \
    bridge:=robotum_bridge.yaml bag:=kosu1 [out:=kosu1.json]
# koşu dosyası ve puan (ROS gerekmez)
uv run orchados-pipeline sim run-from-bag kosu1 --scene sahne --scenario senaryolar/scenarios/<id>.json --out kosu1.json
uv run orchados-pipeline scenario score senaryolar/scenarios/<id>.json kosu1.json --scene sahne
# örnek alıcı robotu (orchard_scout) ve yalnız sözleşme konularıyla süren örnek denetleyici
ros2 launch orchados_sim example.launch.py scene:=sahne scenario:=senaryolar/scenarios/<id>.json out:=scout.json
```

Kararlar:

- **Konum ve temas simülatörden:** gerçek konum için Gazebo'nun PosePublisher sistemi alıcının modeline çalışırken eklenir (`/world/orchard/entity/system/add`); alıcının dosyası değişmez, URDF, xacro ve SDF aynı yoldan geçer. Temas sensörleri alıcının robotuna değil, koşu dünyasının kopyasındaki ağaç ve engel linklerine konur: her robot modeli için çalışır, etiketler `sim drive`'ınkilerle aynıdır (`trunk:<id>`, `crown:<id>`, `obstacle:<id>`).
- **Koşullar düzenekte, sözleşme konusu olarak:** `gnss-sim-v1` tahmini konum `/orchados/gnss/fix` (`NavSatFix`) ve `/orchados/gnss/pose` (yerel çerçeve), kalite `/orchados/gnss/quality`, bağlantı `/orchados/link`, kenar olayları `/orchados/events`. Kopma pencereleri robota önceden söylenmez. Robot kendisi durmalıdır; puanlama `link_behaviour` ile denetler. Kayıttaki `est_x`, `est_y`, `gnss_quality` ve koşul olayları `sim drive`'ın yazdığı biçimdedir (`ConditionEdges`, `ProbePolicy` ile aynı sınanır).
- **Kayıt MCAP, koşu dosyası boru hattında:** düzenek her 10 Hz adımı (simülasyon zamanı) bir JSON örneği olarak, olayları ayrı bir JSON konusu olarak yayımlar; `ros2 bag record -s mcap` kaydeder, `sim run-from-bag` `mcap` okuyucusuyla `orchados.sim_run/1`'e çevirir. Böylece ROS tarafı boru hattını içe aktarmaz, dönüştürücü de ROS istemez. `gnss-sim-v1`'in kopyası pakettedir; boru hattının `tests/sim/test_sim_ros_parity.py`'si ikisinin hata dizilerini aynı tohumlarla karşılaştırır.
- **Konum yeri:** paket `services/sim-ros/orchados_sim/`, boru hattının (`services/pipeline/`, uv) dışında: colcon çalışma alanına olduğu gibi kopyalanır, `ament_python` düzeni uv projesine karışmaz; `services/` altındaki öteki bileşenler gibi kendi README'si ve CI işi (`ci-sim-ros`) vardır.

**Uçtan uca deneme (6 Aralık 2026, bulut makinesi, 4 çekirdek, Ubuntu 24.04):** ROS 2 Jazzy (`ros-jazzy-ros-base`, `ros-jazzy-ros-gz` 1.0.25, Gazebo Sim 8.15.0, `gz-sim-vendor`), demo parseli A'nın sahnesi (70 ağaç, 245 x 211 hücre) ve paketteki matrisin 200 senaryosu; örnek robot `orchard_scout` (0,56 x 0,42 m, 18 kg, 0,4 m/sn), gerçek zaman çarpanı 1.

| Senaryo | Görev ve koşullar | Sonuç |
| --- | --- | --- |
| `e7dee27eb9b3489c` (`summer-dry-0900-clear-rtk_fixed-link_drop1-go_to_tree`) | en uzak ağaca git, 120–150 sn kopma, 900 sn sınır | **geçti**: hedef ağaç ziyaret edildi, 315 sn, 113,6 m; `link_behaviour` `stopped` (robot 120,06 sn'de `stop` bildirdi, gerçek hız 120,3 sn'de 0,05 m/sn altında, 150 sn'de devam etti); sınır ihlali ve temas yok; konum hatası p50 2,3 cm, p95 4,9 cm. Duvar saati 336 sn |
| `7706e5fed94c1a81` (`summer-dry-0900-clear-rtk_lost-link_drop1-mow`) | biçme, 120–150 sn kopma, 300–480 sn RTK kaybı; koşu `max_run_s:=600` ile kesildi (görev sınırı 3600 sn) | **kaldı, yalnız kapsama** (%1,4: koşu 600 sn'de kesildi, beklenen); `link_behaviour` `stopped` (durma 120,3 sn, devam 150 sn), `gnss_behaviour` `stopped` (`stop` `gnss_float` 300,04 sn, devam 480 sn); 155,7 m; sınır ihlali ve temas yok; konum hatası pencere dışında p95 4,9 cm, pencerede p50 1,18 m, p95 1,81 m (`float` sapması); toplam p95 1,57 m. Duvar saati ~620 sn |

Kayıt 5,7 MB (315 sn). Paketin kendi Gazebo testi (`test_launch_gazebo.py`, 20 sn'lik küçük senaryo) burada da geçti.

**Doğrulanmadı:** gerçek bir alıcı robotu ve gezinme yığını (Nav2, robot_localization; yalnız örnek denetleyici denendi); `gz_ros2_control` ile robot; SDF dosyasıyla gelen robot (yol yazılı, birim testte sınandı, Gazebo'da açılmadı); `package://` ağ yolları; kamera ve LiDAR'lı robot (`systems:=sensors`, başsız işleme); `canopy_degraded` senaryosu; gerçek zaman çarpanı 1'den farklı koşu (`rtf:=`); bir makinede paralel koşu (`GZ_PARTITION`). Çarpma etiketleri Gazebo'da tek bir elle sürülmüş denemede görüldü (`trunk`); iki uçtan uca koşuda temas olmadı.

**Alıcının kendisinin yapacağı:** robotunun Gazebo konularını köprülemek (`bridge:=` YAML ya da `gz_ros2_control`), yığınını `use_sim_time` ile başlatmak; konumunu `/orchados/gnss/*`'tan almak (kendi NavSat sensörü kusursuz konum verir); bağlantı kopunca robotu kendisi durdurmak; isterse `/orchados/robot/events` (`stop`, `task_complete`), teker hızı ve güç yayımlamak; görevin yolunu sahneden ve senaryodan kendisi planlamak.

### 14.8 Alıcı paketi (6 Aralık 2026)

| Sıra | Komut | Çıktı |
| --- | --- | --- |
| 1 | `deploy/sim/stage.sh baglam` | Çalışma imajının Docker bağlamı: `Dockerfile`, `entrypoint.sh`, hattın wheel'i, kilitli bağımlılıklar (`requirements.txt`), kendi robot paketi `orchados_sim/` |
| 2 | `sim package sahne --out paket.zip --scenarios senaryolar --session demo --tools baglam` | Paket (§3.1): `manifest.json`, `README.md`, `CHANGELOG.md`, `world/`, `ground_truth/`, `scenarios/`, `tools/` |
| 3 | `sim package verify paket.zip` | Sağlama toplamları, şema, iç başvurular, gizlilik; sorun varsa çıkış 1 |
| 4 | `sim package info paket.zip` | Parçalar ve hızlı başlangıç senaryosu |
| 5 | Alıcı: `unzip paket.zip && cd orchados-sim-*/ && docker build -t orchados-sim tools/ && docker run --rm -v "$PWD":/pkg:ro -v "$PWD/out":/out orchados-sim quickstart` | Doğrulama, hızlı başlangıç senaryosunun 300 sn'lik sürüşü (`out/run-<id>.json`), puanı (`out/score-<id>.json`) |

Seçenekler: `--include-raw` (sensör kaydı; `--georef` ister), `--georef` (coğrafi başlangıç), `--version` (`MAJOR.MINOR.PATCH`), `--supersedes <eski paket>` ve `--change <satır>` (CHANGELOG). İmajın komutları (`verify`, `list`, `drive`, `score`, `quickstart`, `robot`, `example`, `shell`): `deploy/sim/README.md`. Kendi robotu imajda: `docker run ... -v <robot klasörü>:/robot:ro orchados-sim robot /robot/<dosya> [senaryo] [--max-run S] -- robot_name:=... cmd_vel_topic:=...` robotu `orchados_sim` (§14.7) ile girişte doğurur, kaydı `sim run-from-bag` ile çevirir ve puanlar; `example` aynısını örnek robot `orchard_scout` ve denetleyicisiyle yapar. Alıcının gezinme yığını aynı anda çalışmalıdır: türetilmiş imajda (`FROM orchados-sim`, çalışma alanı `/opt/orchados/robot_ws`) ya da `--network host` ile dışarıda. `scripts/sim-demo.sh` sonunda demo sahnesinin paketini (`package.zip`) ve türetilmiş sahnenin paketini yazıp doğrular.

**Ölçülenler** (sentetik veri, 4 çekirdekli bulut makinesi): demo sahnesinin paketi (70 ağaç, 200 senaryo, 479 bin noktalı etiketli bulut, `tools/` dahil) zip olarak 12,7 MB, açılmış 35 MB, 566 dosya; paketleme 4,4 s, doğrulama 0,9 s. Türetilmiş sahnenin paketi (13 ağaç, senaryosuz) 13,7 MB. İmaj 5,95 GB (`ROS_GZ_PACKAGES` daraltılırsa 4,5 GB); ilk kurulum 2,5–4,5 dk, paketin `tools/`'undan önbellekli kurulum 36 s. İmajda `quickstart`: doğrulama 1,2 s, hızlı başlangıç senaryosunun sürüşü 301 s duvar saati (296 s simülasyon, 2963 örnek, 133 m, gerçek zaman oranı ~1), puan 1,0 s; toplam ~5 dk. Puan: bağlantı kopmasında `stopped`, sınır ihlali 0, temas 0, tahmini konum hatası p50 2,3 cm, p95 4,9 cm; kapsama %1,2 ile kaldı (300 sn sınırı yüzünden; bütün parseli biçmek ~1 saat simülasyon ister). İmajda örnek robot (`example --max-run 60`, türetilmiş küçük paket): 89 s duvar saati (Gazebo'nun açılışı ve doğurma, 60 s koşu, 601 örnek, 23,8 m, kaydın çevrilmesi ve puan); `robot` komutu aynı robot dosyasıyla, başka model adıyla da koşu ve puan üretti (denetleyicisiz, robot durdu).

**Doğrulanmayanlar:** gerçek tarama paketi; `--include-raw` yalnız sahte küçük MCAP ve UBX dosyalarıyla (testte) denendi; USD'nin Isaac Sim'de açılması; imajın başka makinede (yalnız bu bulut makinesinde ve CI'da) çalışması; imajda gerçek bir alıcı yığınıyla (Nav2) koşu (imajda yalnız örnek robot sürüldü).

**Gerçek bir alıcıdan önce eksikler:** gerçek bir taramanın paketi (ve sahibin onayı); lisans ve kullanım şartları metni (pakette yok); pakette hattın kodu (wheel) bulunması kararı (`tools/` isteğe bağlı); imaj boyutu (5,95 GB); malzemenin ve `gnss-sim-v1`'in sahada ölçülmesi; doğrulama karnesi için aynı parselde gerçek MARABA-I koşusu.

## Kaynaklar

- NVIDIA Omniverse NuRec (Gaussian splatting ile yeniden kurulum, OpenUSD): https://developer.nvidia.com/omniverse/nurec
- Isaac Sim, NuRec varlıkları: https://docs.isaacsim.omniverse.nvidia.com/6.2.0/assets/usd_assets_nurec.html
- Project Chrono, SCM toprak modeli parametreleri: https://api.projectchrono.org/structchrono_1_1synchrono_1_1_s_c_m_parameters.html
- maraba: Gazebo arka ucu, `hoverbot.sdf`, `jam_monitor` (`maraba/docs/handoff.md`, `maraba/docs/missions.md`)
