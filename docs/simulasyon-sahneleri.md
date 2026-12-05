# Bahçe Simülasyon Sahneleri (konsept)

5 Aralık 2026 · Yusuf

Robot üreticileri ve araştırmacılar robotlarını önce simülasyonda sınar. Isaac Sim ve Gazebo gibi motorlar herkesin elinde. Bu motorlarda gerçek bir meyve bahçesi ise yok. Gerçek ağaç aralığı, taç, set, hendek ve taşlık zemin yerine elle çizilmiş düz bir zemin ve kopyala-yapıştır ağaçlar kullanılıyor. orchadOS her taramada bahçenin ağaç düzeyinde ikizini zaten çıkarıyor: santimetre konumlu gövdeler, LiDAR bulutu, panoramalar, arazi katmanı, saatlik hava. Bu doküman bu veriden Isaac Sim ve Gazebo'da çalışan **bahçe sahneleri ve görev senaryoları** üretip bağımsız bir ürün olarak satmayı anlatır. Sahnelerin fiziği de kendi robotumuz MARABA-I'nın sahada kaydettiği ölçümlerle kalibre edilir.

Bu doküman bir konsepttir: iş paketi, şema ve kod yok. Robot filo platformuyla ([robot-filo-platformu.md](robot-filo-platformu.md)) ilişkisi §10'da.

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
2. **Önce hangi motor?** **Cevap:** Gazebo (Harmonic, SDF 1.10) birincil hedef ve sınanan yol. USD dışa aktarımı aynı turda yazılır ama Isaac Sim'de açılıp denenmedi; NuRec (Gaussian splat) bu turda yok.
3. **Robot kaydı nerede tutulur?** **Cevap:** Kitin kaydedicisinde. Robotun konuları kitin `ros2 bag record`'una eklenir (`[robot] topics`); tek oturum, tek saat (kitin GNSS'e bağlı saati). Konu adları ve mesaj türleri [arayuzler.md](arayuzler.md) "Robot kaydı"nda.
4. **Teker başına akım.** **Cevap:** Bu turda yok. Sözleşme teker başına akımı isteğe bağlı alan olarak taşır (`JointState.effort`); maraba yazılımı verirse çıkarım kullanır, vermezse paket gücüyle çalışır.
5. **Splat kalitesi.** **Cevap:** Bu turda denenmez (GPU ve eğitim ister). Sahne görüntüsü çokgen ağlarla verilir; splat Aşama 3'ün işi olarak kalır.
6. **Koordinatlar.** **Cevap:** Sahne varsayılan olarak yerel çerçevede ve coğrafi konum olmadan verilir. Kendi kullanımımız için `--georef` başlangıç noktasını `scene.json`'a yazar.
7. **Türetilmiş sahnenin değeri.** **Cevap:** Türetilmiş sahne ayrı tutulur: `scene.json`'da `source.kind = "derived"`, tohum ve dağılım sürümüyle; doğrulama karnesi taşımaz. Fiyattaki yeri 8. soruyla birlikte açık.
8. **Fiyat ve lisans.** Satın alma mı, abonelik mi; sahne kullanım hakları (alıcı türetip yeniden dağıtabilir mi)? **Açık.**

## Kaynaklar

- NVIDIA Omniverse NuRec (Gaussian splatting ile yeniden kurulum, OpenUSD): https://developer.nvidia.com/omniverse/nurec
- Isaac Sim, NuRec varlıkları: https://docs.isaacsim.omniverse.nvidia.com/6.2.0/assets/usd_assets_nurec.html
- Project Chrono, SCM toprak modeli parametreleri: https://api.projectchrono.org/structchrono_1_1synchrono_1_1_s_c_m_parameters.html
- maraba: Gazebo arka ucu, `hoverbot.sdf`, `jam_monitor` (`maraba/docs/handoff.md`, `maraba/docs/missions.md`)
