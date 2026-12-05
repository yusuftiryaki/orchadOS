# Robot Filo Platformu (konsept)

2 Aralık 2026 · Yusuf

Farklı sahiplerin robotları orchadOS'a katılır; biz bahçe sahiplerinden gelen talebe göre bu robotlara iş atar, işi yürütür, kanıtlar ve kapatırız. Bahçe sahibi robotun kime ait olduğunu bilmez, yalnız hizmeti alır. Filo yüzlerce robota çıkabilir; insan yalnız istisnada devreye girer. Robotlar bahçe kümelerinin ortasındaki güneş enerjili istasyonlarda yaşar, işe kendileri gidip döner.

Bu doküman bir konsepttir: iş paketi, şema ve kod yok. [vizyon.md](vizyon.md)'deki "Hizmet katmanı" ve "Robot filosu ve çok üreticili yapı" bölümlerinin devamıdır ve bugünkü hizmet katmanının (İP15, [MVP.md](MVP.md#modül-6--hizmet-katmanı-yabani-ot-biçme)) nereye uzanacağını anlatır. Şema önerileri [veri-modeli.md](veri-modeli.md)'de, protokol [arayuzler.md](arayuzler.md)'de tartışılır.

## 1. Kararlar (sahip, 2 Aralık 2026)

- **Pazar yeri modeli.** Robotlar sağlayıcılardan gelir: robot satın alıp platforma veren yatırımcılar (ör. 10 Unitree) ve kendi robotunu yapan yerel üreticiler (ör. 10 ilaçlama robotu). İki tip de olacak.
- **Bahçe sahibi yalnız hizmeti görür.** Robotun sağlayıcısı sahibe gösterilmez. Bu, bugünkü "işi kimin yaptığı sahibe gösterilmez" kuralının (`performer`) genişlemesidir.
- **Hizmet kataloğu geniş.** Hasat yardımcısı, ot biçme, toprak işleme, ilaçlama, sulama ve sonradan eklenecek işler.
- **İnsan istisnada.** Yüzlerce robotluk filoda robotların anlık durumu, görev durumu ve görev planı merkezden yönetilir; operatör sayısı en aza indirilir.
- **Daimi istasyonlar bizim ve ortak.** İstasyonları orchadOS kurar ve işletir. Farklı sağlayıcıların robotları aynı istasyonu paylaşır. Şarj uyumu bu yüzden model kabulünün zorunlu parçasıdır (§5).
- **Uzak nokta ve bakım için operatör gider.** İstasyon menzili dışındaki işler ve bakım insan ve araçla yapılır.

## 2. Taraflar

| Taraf | Ne yapar | Ne görür |
| --- | --- | --- |
| **Bahçe sahibi** | Hizmet talep eder, öder | Hizmet, tarih, fiyat, iş kanıtı (kapsama haritası, öncesi ve sonrası). Robotun sağlayıcısını görmez |
| **Sağlayıcı** (yatırımcı ya da üretici) | Robotlarını platforma koyar, kazancını alır, bakım sorumluluğunun kendi payını üstlenir | Kendi robotlarının durumu, iş saati, kazancı, kalite puanı, bakım kayıtları. Bahçe sahibinin kimliğini görmez |
| **orchadOS** | Model kabulü, istasyonlar, planlama, yürütme, istisna yönetimi, kanıt, tahsilat ve sağlayıcıya ödeme | Her şey |

Kişisel veri kuralı aynen geçer: sahip kimliği ayrı şemada kalır; sağlayıcıya ve robota yalnız parsel geometrisi ve görev gider.

## 3. Robot, model ve aparat

- **Robot modeli:** Bir üreticinin robot tipi (ör. Unitree B2, MARABA-I, X firmasının ilaçlama robotu). Yetenek profili, adaptörü ve şarj yuvası model başına bir kez tanımlanır.
- **Robot (birim):** Seri numaralı tek bir robot. Bir sağlayıcıya aittir, bir modelin birimidir, bir istasyona bağlıdır.
- **Aparat:** Robota takılan görev modülü: tarama kiti, misinalı biçme kafası, taşıma sepeti, ilaçlama tankı. Hazır otonom robotlar (ör. Unitree) tarım işini çoğu zaman ancak bir aparatla yapar.
- **Yetenek = model + aparat.** Planlayıcı bir işi, o işi yapabilen model ve aparat birleşimine sahip birime atar. Aparatın kimliği kit-soketi'ndeki kimlik çipinin genellemesiyle okunur (`maraba/docs/kit-soketi.md`): aparat takılınca robot ve platform ne taşındığını bilir.

Yetenek profili en az şunları içerir: yapabildiği işler ve iş genişliği, en fazla eğim, taşlılık toleransı, en alçak dal altından geçiş yüksekliği, taşıma yükü, bir şarjla menzil ve çalışma süresi, hız, hava sınırları (rüzgâr, yağmur, çamur). Bunlar parselin robot uygunluk notlarıyla (`parcel_robot_note`: eğim, taşlılık, en alçak dal) eşleşir.

## 4. Kabul: iki giriş yolu

### 4.1 Model kabulü (model başına bir kez)

1. **Adaptör:** Modelin bizim görev protokolümüzü konuşmasını sağlayan yazılım (§8).
2. **Yetenek profili** (§3).
3. **Şarj yuvası:** İstasyonun ortak DC hattına bağlanan, modele özel yuva (§5.2).
4. **Kabul testi:** Deneme parselinde ölçülür, varsayılmaz: kapsama oranı, sınır ihlali, E-stop ve durma davranışı, bağlantı kopunca ne yaptığı, istasyona dönüş ve şarja oturma. Saha denemesinden önce aynı ölçütlerle sanal kabul gelebilir ([simulasyon-sahneleri.md](simulasyon-sahneleri.md) §10).
5. **Katalog:** Kabul edilen model `robot_model` kataloğuna girer; hangi hizmetleri hangi aparatla yapabildiği bağlanır.

### 4.2 Birim kaydı (her robot için)

Sağlayıcı, seri no, model, takılı aparatlar, bağlı olduğu istasyon, kimlik ve kalibrasyon kaydı, bakım geçmişi, kalite puanı. Robot sahaya çıkmadan önce kısa bir giriş kontrolünden geçer (sensörler, E-stop, şarj).

### 4.3 Entegrasyon düzeyleri

| Yol | Ne zaman | Adaptörü kim yazar |
| --- | --- | --- |
| **A. Protokol** | Robotun kendi otonomisi ve açık bir arayüzü var | Hazır markalı robotlarda (Unitree: `unitree_sdk2`, `unitree_ros2`) biz, model başına bir kez; sonraki her sağlayıcı hazır adaptörle girer. Üreticinin kendi robotunda üretici, bizim referans adaptör paketimiz ve ortak test vektörlerimizle |
| **B. orchadOS beyin kutusu** | Robotun otonomisi yok ya da zayıf | Biz: kutu (bilgisayar, RTK, LTE, güvenlik modülü; MARABA beyni) robotun sürüş arayüzüne bağlanır ve otonomiyi kutu sağlar |

İki yol birlikte yaşar. Erken dönemde arzın çoğu kendi robotlarımız ve otonomisiz makineler olacağı için B fiilen ana yoldur; protokol baştan tanımlandığı için akıllı robotlar geldikçe A büyür.

**vizyon.md'deki ilkeyle ilişki.** vizyon.md "farklı üreticilerin robotlarını kendi yazılımımızla doğrudan sürmek fizibil değil" der. Bu ilke korunur ve daraltılır: üreticinin alt seviye denetimini (motor sürücüsü, denge, güvenlik zinciri) değiştirmeyiz. B yolunda beyin kutusu üreticinin sunduğu sürüş arayüzünü (hız komutu, SDK) kullanır; bu arayüzü sunmayan makine kabul edilmez.

## 5. Küme istasyonları

### 5.1 Küme

İstasyon tek bir bahçeye değil, bir **bahçe kümesine** hizmet eder: hisseli ve bitişik bahçelerin yoğun olduğu, yaklaşık 1–2 km yarıçaplı bir bölge. Küme, robotun bahçeler arasında köy yolundan değil tarla yollarından ve bahçe içinden geçebileceği biçimde çizilir. Köy yolunda otonom gidiş (insan, hayvan, araç, hırsızlık) teknik olarak en zor kısımdır; kümeyi buna göre çizmek zor kısmı tasarımla küçültür.

Kümenin çizimi için gereken veri büyük ölçüde elimizde: parsel sınırları, giriş noktaları ve ağaç haritası. Eksik olan, parseller arası geçiş yolları ağıdır (hangi tarla yolundan, hangi kapıdan geçilir). Bu ağ küme kurulurken bir kez yürünerek ya da robotla öğret-kaydet ile çıkarılır (`maraba/docs/missions.md`).

İstasyon, katılımcı bir bahçe sahibinin arazisine konabilir; karşılığı hizmet indirimi olabilir.

### 5.2 İstasyonun bileşenleri

| Bileşen | Neden |
| --- | --- |
| Güneş paneli ve akü | Şebekeye bağımlı olmadan şarj |
| Ortak DC hattı ve enerji yönetimi | Farklı modellerin şarjı; hangi robotun ne zaman şarj olacağını planlayıcı belirler |
| Model başına şarj yuvası | Unitree'ye ya da bir yerel üreticiye ortak bir konnektör dayatılamaz; her model kendi yuvasını getirir (telefon şarj aletleri gibi). Model kabulünün parçası |
| Kapalı ve kilitli barınak | Hava ve hırsızlık |
| Güvenlik kamerası | Hırsızlık, vandalizm, uzaktan bakış |
| Sabit RTK baz istasyonu | Kümedeki her robota santimetre düzeltmesi; TUSAGA'ya ve mobil bağlantıya bağımlılık kalkar. maraba bugün NEO-6M ile 2,5–5 m hatayla çalışıyor; bu modelde sorun kendiliğinden çözülür |
| Bağlantı (4G, yoksa uydu) ve yerel ağ | Merkezle haberleşme; robotlar istasyona dönünce veriyi boşaltır (`orchados-ingest`) |
| Küçük hava istasyonu | Rüzgâr, yağmur, toprak nemi: planlayıcının "ilaçlama yapılır mı, biçme yapılır mı" kararı |

### 5.3 Enerji, kaba hesap

Doğrulanmadı, yalnız büyüklük fikri için. Gaziantep'te 1 kWp panel yılda yaklaşık 1.500–1.650 kWh, yazın günde yaklaşık 5–6 kWh üretir. 3–4 kWp'lik bir istasyon yaz gününde 15–20 kWh verir; bu birkaç orta boy robotun günlük şarjına yeter (MARABA-I'nin paketi 36 V 4,4 Ah, yaklaşık 160 Wh). Asıl sınır büyük olasılıkla enerji değil, robotun bir şarjla gidip dönebileceği mesafe ve iş süresidir. İstasyon boyutu, kümede hangi modellerin yaşayacağına göre seçilir.

### 5.4 İstasyon dışı işler

Kümeye girmeyen dağınık parseller ve uzak noktalar için [vizyon.md](vizyon.md#bölgesel-işletme-modeli-mobil-robot-birimleri)'deki mobil model geçer: robotlar araçla taşınır, bir operatör yerinde 2–4 robotu denetler. Bu iş pahalıdır ve fiyata yansır. Bir bölgede talep yoğunlaşınca oraya istasyon kurulur.

## 6. İnsan: üç kademe ve istisna yönetimi

İnsan işi planlamaz ve yürütmez; sistem planlar, robot yürütür. İnsan yalnız sistemin çözemediği istisnaya bakar.

| Kademe | Nerede | Ne yapar |
| --- | --- | --- |
| **Merkez nöbetçi** | Merkezde, ekran başında | İstisnaları karşılar: takılan robotu uzaktan sürer, belirsiz engelde kamerayla karar verir, işi başka robota ya da insana devreder. Hedef: kişi başına 50–100 robot |
| **Köy sorumlusu** | Kümede, yarı zamanlı ücretli bir köylü | Takılan robotu iter ya da çeker, barınak kapağını kapatır, istasyona göz atar, basit parça takar. Ucuz ve 10 dakika uzakta; teknisyen gidişlerinin çoğunu önler |
| **Gezici teknisyen** | Araçla | Bakım ve onarım, model ve aparat değişimi, kümeler arası taşıma, istasyon dışı işler, istasyon kurulumu |

### 6.1 İstisnalar ve kime gider

| İstisna | Önce sistem | Sonra insan |
| --- | --- | --- |
| Robot takıldı, yol kapalı | Robot kendi dener (geri, yeniden rota) | Nöbetçi uzaktan sürer → köy sorumlusu |
| Belirsiz engel (insan, hayvan) | Robot durur ve bekler | Nöbetçi kamerayla karar verir |
| Batarya beklenenden hızlı düştü | Robot istasyona döner, işin kalanı başka robota | — |
| Arıza | Robot güvenli durur, kendini işaretler | Köy sorumlusu istasyona çeker → teknisyen |
| İstasyon arızası (enerji, şarj, bağlantı) | Planlayıcı robotları bekletir ya da komşu kümeye kaydırır | Teknisyen |
| Hava uygun değil | Planlayıcı erteler, sahibe bildirir | — |
| Kapsama eksik kaldı | Eksik alana yeni görev | Robotun giremediği kısım saha ekibine (`performer` `crew`) |
| Robot sınır dışına çıktı (geofence) | Robot durur | Nöbetçi |

### 6.2 Ölçülen şeyler

Robot başına nöbetçi oranı, 100 iş saatinde insan müdahalesi, ortalama müdahale süresi, teknisyen gidişi sayısı, kullanım oranı (iş saati / uygun saat), kapsama oranı, ilk denemede tamamlanan iş oranı. Platformun ekonomisi bu sayılarla anlaşılır ve iyileştirilir.

## 7. Planlama ve yürütme

### 7.1 Talepten göreve

Bugünkü akış korunur ve uzar: **talep** (`service_request`, sahip) → **iş** (`operation`) → bir ya da daha çok **görev** (bir robota atanan somut iş parçası: "P-12'nin kuzey yarısını biç"). Büyük bir iş birden çok robota bölünebilir; bir görev yarıda kalırsa kalanı yeni görev olur.

Bugün sahip talepte robot modelini seçiyor (İP15). Yüzlerce robotluk filoda planlayıcının en yakın uygun birimi seçmesi gerekir. Öneri: sahip hizmeti (ve gerekirse bir hizmet sınıfını, ör. "standart" ya da "dik eğim") seçer, birimi planlayıcı seçer. Açık soru (§11).

### 7.2 Planlayıcı

Problem bir eşleştirme ve rota problemidir; yüzlerce robotta elle çözülmez, bir çözücüyle (ör. OR-Tools) çözülür. Kısıtlar:

- yetenek (model + aparat) ve parselin uygunluk notları,
- batarya, menzil ve istasyonun şarj kapasitesi,
- hava (rüzgârda ilaçlama yok, yağmurdan sonra biçme ve toprak işleme yok),
- tarımsal zaman penceresi (ör. karazenk ilaçlamasının haftası; `service_type_season`),
- sahibin tercih ettiği aralık (`preferred_window`),
- robotun kalite puanı,
- sağlayıcılar arası iş dağılımının adilliği (sağlayıcı kazancının bir robota yığılmaması).

Planlayıcı gece günün planını çıkarır, gün içinde istisnalara göre yeniden planlar.

**Durum (3 Aralık 2026): ilk hali yazıldı, yalnız sahte filoyla sınandı.** Kurallı planlayıcı `planner-v1` Supabase içinde (Edge Function `fleet-planner`, pg_cron ve olaylar), org başına anahtarla (`fleet_planner_enabled`, varsayılan kapalı). Pilot küme için açık kurallar: yetenek (model), menzil, batarya ve şarj yeri, hava (`workability-v1`, biçme), `preferred_window` ve yasal en erken gün; kalite puanı ve adillik henüz yok. Sahip hizmeti seçer, robotu planlayıcı seçer (§11 soru 1 böyle kapandı). Tablolar çözücüden bağımsız; filo büyüyünce kural motoru OR-Tools'la değişir. Tasarım [superpowers/specs/2026-12-03-filo-planlayici-design.md](superpowers/specs/2026-12-03-filo-planlayici-design.md), ölçümler [plan.md](plan.md) "Filo planlayıcısı" satırında.

**Durum (3 Aralık 2026): çok hizmetli filo yazıldı, yalnız simülasyonla sınandı.** Biçmenin yanında ilaçlama (alan kapsama), ağaç dibi toprak işleme (ağaç başına) ve hasat yardımcısı (saatlik kiralama) ortak bir çatıyla eklendi: hizmetin iş biçimi ve parametre şeması, model × hizmet iş hızı, aparat modeli ve robota takılı aparat (§3; ops elle takar, kimlik çipiyle tanıma yok), ilaçlamada sahibin reçetesi, istasyonda ürün stoku, tank hazırlığı ve uygulama kaydı, planlayıcı `planner-v2` (sabit kiralamalar, aparat, reçete, ürün, hasat öncesi bekleme), robot protokolüne `per_tree` ve `rental` görevleri. Simülasyon modelleri yalnız yerelde ve test projesinde. Tasarım [superpowers/specs/2026-12-03-coklu-hizmet-design.md](superpowers/specs/2026-12-03-coklu-hizmet-design.md), ölçümler [plan.md](plan.md) "Çok hizmetli robot filosu" satırında. maraba karşılıkları (ağaç başına görev, kiralık oturum, kumanda penceresi, ilaçlama aparatı) sonraki iştir.

### 7.3 Görevin yaşam döngüsü (öneri)

`planned` → `dispatched` → `transit` → `working` → `returning` → `done`; yanlarında `paused` (batarya, hava, istisna), `failed`, `handed_to_crew`. Robot görevi çevrimdışı da sürdürür; durum bağlantı gelince gönderilir. Batarya düşünce kesilen iş şarjdan sonra kaldığı yerden sürer (maraba'da tasarlandı: `maraba/docs/missions.md`).

### 7.4 İş kanıtı

Robotun izi parsel üzerinde kapsama haritası olur: "%91 biçildi; kırmızı bantlar saha ekibine kaldı." Öncesi ve sonrası fotoğrafla (`service_request_photo`) birlikte sahibe gösterilir. Kanıt aynı zamanda sağlayıcıya ödemenin dayanağıdır: kapsama ölçülmeden iş kapanmaz.

### 7.5 Her iş aynı zamanda bir tarama

Tarama kiti (ya da daha küçük bir kamera ve RTK seti) taşıyan robot, biçme, taşıma ya da ilaçlama sırasında bahçeyi de kaydeder. Sahip hizmete ödeme yapar, ağaç ölçümü ve denetim verisi yan ürün olarak birikir. Robot filosunu denetim işine bağlayan en güçlü bağ budur.

## 8. Protokol ve yazılım katmanları

| Katman | Kimin | Not |
| --- | --- | --- |
| Talep, iş, fiyat, kanıt, sahip ve sağlayıcı portalları | orchadOS (web, Supabase) | İP15'in devamı |
| Planlayıcı ve dağıtım | orchadOS | Çözücü hazır kütüphane; kısıtlar ve kurallar bizim |
| Robot ↔ merkez protokolü | orchadOS (sözleşme [arayuzler.md](arayuzler.md)'de) | VDA 5050'nin yapısı örnek alınır: MQTT üzerinden sipariş (`order`), durum (`state`), anlık komut (`instantActions`). Lojistikten gelir ama üreticiden bağımsız tasarlanmıştır. Üstüne tarıma özel görev şeması: parsel alanı, ağaç listesi, aparat ayarı, kanıt çıktısı |
| Adaptörler | Model başına (§4.3) | Referans adaptör paketi ve ortak test vektörleri bizden |
| Uzaktan izleme ve telemetri ekranları | Hazır alınır | Sıfırdan yazılmaz; robot sayısı 3'ü geçince InOrbit OpenRobOps (Eylül 2026'da açık kaynak) ve Foxglove değerlendirilir |
| Robotlar arası trafik | Gerekince | Bahçede robotlar çoğunlukla ayrı parsellerde çalışır; trafik çözümü (Open-RMF) ilk kez hasatta, bir römork çevresinde çok sayıda taşıyıcı çalışınca anlamlı olur |
| Veri sözleşmesi | orchadOS | [vizyon.md](vizyon.md#robot-filosu-ve-çok-üreticili-yapı)'deki gibi: bizim harita koordinatlarımızda RTK poz, GNSS zamanı, kalibrasyon, MCAP ve standart biçimler |

## 9. Sağlayıcı tarafı

- **Sağlayıcı portalı:** Robotlarının anlık durumu, iş saati, kazancı, kalite puanı, bakım kayıtları, uygunluk takvimi (robotu bir süre çekmek isterse).
- **Gelir paylaşımı:** İş başına tahsilatın bir kısmı sağlayıcıya gider; oran ve istasyon kullanım bedeli açık (§11).
- **Kalite puanı:** Kapsama oranı, arıza sıklığı, müdahale ihtiyacı. Planlayıcı iyi robotlara daha çok iş verir; sağlayıcı robotunu bakımlı tutmaya teşvik edilir.
- **Bakım:** Kimin neyi yaptığı ayrılır: rutin bakım (temizlik, misina, aparat) bizde ve köy sorumlusunda olabilir; onarım ve yedek parça sağlayıcıda. Ayrım açık (§11).

İlk yıllarda Türkiye'de robot sağlayıcısı az olacak. Talep tarafı (denetim müşterileri) elimizde; arzın çoğunu başta biz (MARABA ailesi) sağlarız. Platform dış sağlayıcıya hazır kurulur ama onlara bağımlı başlamaz.

## 10. Bugünkü sistemden yol

### 10.1 Mevcut parçalar

| Var | Nerede |
| --- | --- |
| Hizmet kataloğu, talep, iş kaydı, kanıt fotoğrafları | `service_type`, `service_request`, `operation`, `service_request_photo` (İP15) |
| Robot modeli kataloğu, hizmet başına modeller, modele göre fiyat | `robot_model`, `service_type_robot_model`, `price_list_service_item` |
| İşi kimin yaptığı (iç kayıt) | `operation.performer`, oturumun `performer`'ı |
| Parsel başına robot uygunluk notu | `parcel_robot_note` |
| Parsel sınırları, giriş noktaları, ağaç haritası | Envanter |
| Görev katmanı, saha dosyası, kaldığı yerden devam | maraba (`maraba/docs/missions.md`) |
| Sensör kitinin kimliği | kit-soketi, `services/kit-chip/` |
| Robot birimi ve kimliği: robotun kendi hesabı, kayıt, etkin/pasif, özel canlı kanal `robot:<robot_id>` | `robot`, `ops_register_robot`, `ops_set_robot_active`; `/operasyon/robotlar` (robot köprüsü) |
| Görev protokolü `orchados.robot/1`: sipariş, kabul, durum, iz, anlık komut, sonuç; ortak test vektörleri | [arayuzler.md](arayuzler.md) "Robot görev protokolü", `docs/robot-protocol/v1/` |
| Talepten göreve: saha dosyası (sınır, ağaçlar, geçilmez bölgeler) anlık görüntüsü ve maraba görevi, gönderme, komutlar (duraklat, sürdür, iptal), görev geçmişi | `robot_mission`, `robot_mission_command`, `robot_mission_event`, `ops_dispatch_robot_mission`, `ops_robot_command`; talep sayfasında "Robota gönder" ve canlı kart |
| Robotun son durumu ve izi | `robot_state`, `robot_track_chunk`, `robot_*` RPC'leri |
| İş kanıtı olarak kapsama: izden biçilen alan ve oran, sürümlü; operasyon seçerse sahibe yalnız oran ve harita | `robot_mission_coverage` (`coverage-v1`), `service_request.owner_coverage_id`, `owner_service_coverage` |
| Robottaki ajan: siparişi görev katmanında çalıştırır, çevrimdışı kutu, yeniden başlatmada `paused`, kendiliğinden sürdürmez | maraba `robot_fleet_agent` (`maraba/docs/missions.md` "Filo ajanı") |
| Filo haritası: bütün robotlar tek haritada, dikkat listesi (sessiz, sınır dışı, hata, batarya, kendini duraklatma, komut ulaşmadı, konum kalitesi), robot paneli ve komutlar; merkez nöbetçinin iş ekranı (§6) | `/operasyon/filo` (ops ve saha personeli; [tasarım](superpowers/specs/2026-12-04-filo-haritasi-design.md) §4) |
| Simülasyon fikstürü ve uçtan uca koşu | `pnpm db:robot-sim` (`testing.seed_robot_sim`), maraba `scripts/fleet_e2e.sh` |

### 10.2 Eklenecek kavramlar (şema önerisi, [veri-modeli.md](veri-modeli.md)'de tartışılır)

- `robot_model`'in genişlemesi: yetenek profili (yapılandırılmış), adaptör türü (A ya da B), şarj yuvası, kabul durumu.
- Sağlayıcı: robot sahibi org türü; bugünkü `operator_org_id` anlamı "işleten"den "sağlayan"a kayar (işleten artık hep orchadOS).
- `robot`: birim; sağlayıcı, model, seri no, istasyon, durum.
- Aparat modeli ve aparat birimi; robota takılma kaydı.
- Küme ve istasyon; kümedeki parseller; geçiş yolları ağı.
- Görev: işin robota atanan parçası, yaşam döngüsü, kapsama sonucu.
- Robot telemetrisi ve olaylar: zaman serisi, büyük olasılıkla Postgres dışında; yalnız özetler veritabanına.
- Sağlayıcı hakedişi.

## 11. Açık sorular

1. **Sahip robot modelini seçmeye devam edecek mi?** Kapandı (sahip, 3 Aralık 2026): hayır; sahip hizmeti seçer, robotu planlayıcı seçer, fiyat hizmete bağlanır (filo planlayıcısı açıkken talep formunda model yok). Önceki öneri: sahip hizmeti (ve gerekirse hizmet sınıfını) seçer, birimi planlayıcı seçer; fiyat modele değil hizmet sınıfına bağlanır. Bu, İP15'teki "sahip robotu seçer" kararını değiştirir.
2. **Sahibe anlatım.** Bugün hizmet "otonom robotumuz MARABA-I" diye anlatılıyor. Dış sağlayıcıların robotlarıyla anlatım "orchadOS robot filosu" gibi bir dile kayar.
3. **Gelir paylaşımı oranı ve istasyon kullanım bedeli.**
4. **Bakımda iş bölümü:** Rutin bakım kimde, onarım kimde?
5. **İstasyon finansmanı:** İstasyon başına maliyet ve geri dönüş; arazi sahibine karşılık.
6. **İlk küme nerede:** Bahçe yoğunluğu en yüksek ve en çok müşterinin olduğu köy.
7. **Telemetri altyapısı:** Hazır bir platform mu, kendi MQTT aracımız ve zaman serisi veritabanı mı?
8. **Köy sorumlusunun rolü ve ücreti.**

## 12. Aşamalar

Tarihler bilerek yok; her aşama bir öncekinin ölçülen sonuçlarıyla açılır.

| Aşama | Ne | Çıkış ölçütü |
| --- | --- | --- |
| **0. Bugün** | MARABA-I, İP15 hizmet akışı, operasyon elle planlar | — |
| **1. Tek robot, gerçek iş** | maraba görevi orchadOS işine bağlanır: talep → görev → iz → kapsama kanıtı. Robot kiti taşır. **Simülasyonda tamam** (2 Aralık 2026, robot köprüsü; aşağıda) | Bir parselde ölçülmüş kapsama oranıyla kapanan gerçek iş |
| **2. Pilot küme** | Bir istasyon (güneş, akü, RTK baz, barınak), 3–5 kendi robotumuz, bir köy sorumlusu, merkezden nöbet. Planlayıcının ilk hali, görev protokolünün ilk sürümü | Kullanım oranı ve 100 iş saatinde müdahale sayısı ölçülmüş; nöbetçi başına robot hedefi gerçekçi |
| **3. İlk dış model** | Hazır bir markanın (ör. Unitree) adaptörü ve aparatı; model kabul süreci gerçek bir modelle işletilir; sağlayıcı portalının ilk hali | Bir dış sağlayıcının robotu pilot kümede iş yapıyor ve kazanç alıyor |
| **4. Yerel üretici ve çok küme** | Referans adaptör paketiyle bir üreticinin modeli; birden çok küme; hasat ve ilaçlama gibi yeni işler | Birkaç küme ve birkaç sağlayıcı; insan müdahalesi robot sayısıyla doğrusal artmıyor |
| **5. Ölçek** | Yüzlerce robot; hasatta robotlar arası trafik; yüksek riskli işler (ilaçlama, toprak işleme) mevcut makinelere otonomi kitleriyle | — |

**Aşama 1, simülasyonda tamam (2 Aralık 2026).** Robot köprüsü ([tasarım](superpowers/specs/2026-12-02-robot-koprusu-design.md), [plan.md](plan.md) "Robot köprüsü" satırı) talep → görev → iz → kapsama zincirini kurdu; maraba simülatörü yerel orchadOS'a karşı uçtan uca koştu (sessiz GPS, 20 × 15 m parsel, altı ağaç, bir geçilmez bölge, kesme genişliği 0,5 m). Ölçülenler:

| Ölçüt | Sonuç |
| --- | --- |
| Kapsama doğruluğu (eşik 5 puan) | `coverage-v1` %67,76, gerçek konumdan %67,84: fark 0,08 puan |
| Komut gecikmesi | Canlı kanalla `pause` ve `resume` 28 ms (eşik 2 sn); kanal kapalıyken `resume` bir sonraki sorguda 11,3 sn (eşik 15 sn) |
| Görev ortasında yeniden başlatma | Robot 6,1 sn sonra `paused` bildirdi, 30 sn kendiliğinden sürmedi, operasyonun `resume`'undan sonra `done` |
| 60 sn ağ kesintisi | Robot biçmeyi sürdürdü; bağlantı gelince ilk durum 6,0 sn, canlı kanal 1,5 sn sonra; hiçbir iz parçası kaybolmadı |
| NEO-6M (RTK'sız) | Kısmi koşu, 311 ara noktanın 66'sında kararla durduruldu; bildirilen konumlar çimin 9 m'ye kadar dışında: RTK'sız izden kapsama biçilen yeri söylemez |

Bilinen zayıflıklar: kapsama ~%68, çünkü maraba'nın görevi ağaç ve geçilmez bölge kenarlarında takılıp ara nokta atlıyor ve kendini duraklatıyor (test operatör yerine `resume` gönderdi: sessiz koşuda 10, yeniden başlatma koşusunda 4 kez); bir koşu ~1,5–2 saat. Çıkış ölçütü (gerçek parselde gerçek iş) gerçek robot ve RTK ile açık.

## 13. Zorluklar

- **Arz kıtlığı:** Başta dış sağlayıcı az; platform kendi robotlarımızla ayakta durmalı.
- **Kullanım oranı ve mevsimsellik:** Fıstıkta iş mevsime yığılır (kışın budama taraması, ilkbaharda biçme, yazın verim taraması, ağustos–eylülde hasat). Robot ve aparat değişimiyle yıl boyu iş çıkarmak, boş aylarda zeytin ve bağa açılmak ekonomik değeri belirler.
- **Fıstık özelinde talep:** Antep bahçelerinin çoğu kıraçtır; sulama robotu talebi zayıf, toprak işleme ve ilaçlama talebi güçlü olabilir.
- **Bahçeler arası geçiş:** Küme tarla yollarına göre çizilse de kapılar, hendekler ve geçişler robotu durdurabilir.
- **Hırsızlık ve vandalizm:** Barınak, kamera, köy sorumlusu ve robotun konum takibi.
- **Farklı robotlar, ortak istasyon:** Her yeni model için şarj yuvası ve kabul testi.
- **Bağlantı:** Kırsalda mobil kapsama zayıf; robot çevrimdışı çalışabilmeli, istasyon veriyi toplar.
- **Taşlı ve eğimli arazi:** Uygunluk notları planlayıcıya girer; robotun giremediği kısım saha ekibine kalır.

## Kaynaklar

- Unitree, sabit sahada robot ve platform örneği (trafo merkezi denetimi): [Intelligent Inspection Solution](https://www.unitree.com/mobile/industry/electricity), [B2 çözüm broşürü](https://www.jecafair.jp/online2025/wp-content/uploads/2025/04/B2-QUADRUPED-ROBOT-INTELLIGENT-INSPECTION-SOLUTION.pdf), [açık kaynak SDK'lar](https://www.unitree.com/mobile/opensource)
- Unitree robotlarını hizmet olarak kiralayan bir entegratör: [xboom](https://www.xboom.in/robos)
- Filo yazılımı: [InOrbit OpenRobOps](https://www.inorbit.ai/blog/openrobops-announcement), [Open-RMF](https://github.com/open-rmf/rmf/)
- Tarımda robot hizmeti fiyatlaması (dekar ya da kg başına): [IDTechEx, RaaS in agriculture](https://www.roboticsresear.ch/articles/10044/robotics-as-a-service-raas-in-agriculture), [Ag Robots as a Service](https://www.aginfo.net/report/50494/Farm-of-the-Future/Ag-Robots-as-a-Service)
