# orchadOS yetenek dökümü (Green Atlas Cartographer karşılaştırması için)

Kapsam notu: Bu notlar yalnız orchadOS reposunun kendi dokümanlarından ve kodundan derlendi (23 Kasım 2026 itibarıyla `main`, f5eb9c8; `docs/plan.md`'de commit'lenmemiş bir takvim düzenlemesi var, o yalnız kilometre taşlarını haftaya çeviriyor). Kaynaklar repo köküne göre dosya yolu ve bölümle verildi. Green Atlas tarafındaki bilgiler yalnız görev tanımındaki özettir; burada doğrulanmadı.

Doğrulama durumu etiketleri:
- **[GERÇEK]**: gerçek donanımda ya da gerçek veriyle denendi (masa denemesi dahil; bahçede değil).
- **[SENTETİK]**: kod var, yalnız sentetik ya da sahte veriyle test edildi.
- **[TASARIM]**: yalnız dokümanda tasarlandı, kodu yok ya da donanımı yok.
- **[PLANLANMADI]**: dokümanlarda kapsam dışı ya da yalnız uzun vadeli vizyonda.

Temel gerçek: kit henüz monte edilmedi ve tek bir gerçek ağacı taramadı. Bahçede hiçbir uçtan uca ölçüm yok. Kapı 1 (tek koridor taraması, PPK, zaman eşleme, gövde üçgenleme doğruluğu) ve İP3 (teknik denemeler) "Başlamadı" durumunda ([docs/plan.md](docs/plan.md), Durum tablosu, İP3 satırı).

## 1. Donanım: kit sensörleri, taşıyıcılar, montaj, hız/kapasite ve kit maliyeti

### Takeaway
Kit, tüketici ve "prosumer" sınıfı parçalardan kurulu düşük maliyetli bir direk düzeneği: Unitree 4D LiDAR L2, Insta360 X4 Air 360° kamera, Radiolink RTK F9P (u-blox ZED-F9P) alıcı, Raspberry Pi 4 kaydedici. Ana parçalar alındı (77.805 TL, KDV dahil), ama kit monte edilmedi. Yalnız GNSS alıcısı masada denendi, Pi'a kurulum betiği gerçek Pi'da çalıştı. Taşıyıcı hızları ve ha/gün kapasitesi tahmin; ölçülmüş bir saha hızı yok.

### Cited Findings
**Sensörler ve kayıt**
- LiDAR **Unitree 4D LiDAR L2**: 360° × 90° yarım küre görüş (negatif açı kipinde 96°), saniyede 64.000 etkin nokta, menzil %90 yansıtıcılıkta 30 m / %10'da 15 m, doğruluk ≤ 2 cm, dahili 6 eksen IMU, 230 g, 10 W. Değerler üretici kılavuzundan, "sahada doğrulanmadı" — [docs/tarama-kiti.md §LiDAR: Unitree 4D LiDAR L2](docs/tarama-kiti.md)
- L2, ilk tasarımdaki Livox Mid-360 sınıfına göre üçte bir nokta üretir (64 bin/sn karşı ~200 bin/sn). Bulut seyrek; taç ölçümleri ve 3D dünya için yoğunluk "ilk taramada ölçülecek" — [docs/tarama-kiti.md, Mid-360 karşılaştırma tablosu](docs/tarama-kiti.md)
- L2'nin PTP ya da PPS girişi yok; paketler Pi'a vardığı anda Pi'ın GPS'e kilitli saatiyle damgalanır; gecikme "ölçülmedi" — [docs/tarama-kiti.md §Zaman senkronizasyonu](docs/tarama-kiti.md)
- 360° kamera **Insta360 X4 Air**: 8K 30 fps, kendi microSD kartına kaydeder, dışarıdan tetiklenemez; zaman QR koduyla eşlenir — [docs/tarama-kiti.md §Bileşenler](docs/tarama-kiti.md)
- RTK GNSS **Radiolink RTK F9P** (ZED-F9P) + ANT-M7 anten. Sahada internet yok; konum sonradan PPK ile düzeltilir. Baz verisi TUSAGA-Aktif'ten (ürün sahibi kararı, 16 Kasım 2026); kendi baz istasyonu yok — [docs/tarama-kiti.md §Bileşenler ve güncelleme notu](docs/tarama-kiti.md)
- **[GERÇEK, masa]** Alıcıdan ham gözlem (RAWX/SFRBX) USB'den alındı, çift bant doğrulandı (20 Kasım 2026). İki bantta faz veren uydu en çok 7'ydi (anten kısmen kapalıydı); açık gökyüzünde tekrar edilecek (beklenen 10+). USB zaman gecikmesi geliştirme bilgisayarında 51–63 ms (ortanca 55) ölçüldü — [docs/tarama-kiti.md §Doğrulanacaklar](docs/tarama-kiti.md); [services/kit-recorder/README.md](services/kit-recorder/README.md)
- Kaydedici **Raspberry Pi 4 Model B**, ROS 2 Jazzy, MCAP'e kayıt; ağır işleme yapmaz. Telefon Pi'a BLE ile bağlanır — [docs/tarama-kiti.md §Neden mikrodenetleyici değil](docs/tarama-kiti.md)
- **[SENTETİK + kısmen GERÇEK]** Kayıt yazılımı (`services/kit-recorder/`) sahte saat ve kaynaklarla test edildi. README hâlâ "Donanımda denenmedi" diyor; ama kurulum notları ilk gerçek Pi'da (21 Kasım 2026) yaşanan sorunları kaydediyor (eksik `noble-updates`, upstream launch'ın rviz2 yüzünden çökmesi). L2 sürücüsünün Pi 4 + Jazzy'de çalışması, IMU masa kontrolleri ve iki saatlik kayıt "donanımda doğrulanır" diye bekliyor — [services/kit-recorder/README.md, uyarı kutusu ve §L2 sürücüsü](services/kit-recorder/README.md)
- L2'nin kutudan çıkan 12 V 1 A adaptörü IMU açıkken yetmedi; kitte en az 3 A verilecek — [docs/tarama-kiti.md, LiDAR tablosu "Besleme"](docs/tarama-kiti.md)

**Taşıyıcılar ve montaj**
- Kit üç taşıyıcıya takılır: robot (MARABA-I, ayrı `maraba` reposu), elle çekilen tekerlekli araba (yürüyerek tarama) ve ATV. Motosiklet ve sırt tipi taşıma kaldırıldı (ürün sahibi, 20 Kasım 2026) — [docs/tarama-kiti.md §Montaj ve yükseklikler](docs/tarama-kiti.md)
- Sabit yükseklikler (yerden): LiDAR ~0,6 m, kamera ~1,6 m, anten ~1,7 m. Sensörler tek rijit sensör bloğunda; yükseklik teleskopik taşıyıcı direkle ayarlanır (karar 22 Kasım 2026) — [docs/tarama-kiti.md §Sensör bloğu ve taşıyıcı direk](docs/tarama-kiti.md)
- LiDAR 0,6 m'de: 3 m'deki gövdeyi ~0,3 m'den yukarı, zemini ~5,7 m öteden görmesi bekleniyor (geometrik hesap, doğrulanmadı) — [docs/tarama-kiti.md, yükseklik tablosu](docs/tarama-kiti.md)
- Kit ağırlığı ~4–5 kg (blok, direk, akü ve elektronik dahil) — [docs/tarama-kiti.md §Diğer montaj notları](docs/tarama-kiti.md)
- **[TASARIM]** Mekanik parçalar (blok, direk, yuva) ve güç parçaları henüz alınmadı; kalan siparişler güç, mekanik ve Pi bağlantıları — [docs/plan.md, "Hemen başlaması gereken dış işler"](docs/plan.md); [docs/kit-siparis-listesi.md §Toplam](docs/kit-siparis-listesi.md)
- **[SENTETİK, simülasyon]** Robot MARABA-I, 2 Kasım 2026 itibarıyla "yalnız simülasyonda doğrulandı" — [docs/plan.md, Açık işler, Karar (2 Kasım, İP15)](docs/plan.md). Kit–robot soketi ve kimlik çipi yazılımı var (`services/kit-chip/`); gerçek DS2431'e ilk yazma ve gerçek montaj ölçümleri açık — [docs/plan.md, "Sıradaki işler (26 Ekim)" madde 2](docs/plan.md)

**Hız ve kapasite (hepsi tahmin)**
- Zaman eşleme hata örneklerinde kullanılan hızlar: yürüme ve robot ~1 m/s, ATV ~3 m/s. Bunlar hata hesabı için örnek hızlardır, ölçülmüş tarama hızı değildir — [docs/tarama-kiti.md §Zaman senkronizasyonu](docs/tarama-kiti.md)
- 20 dönüm (2 ha, ~300 ağaç) için grid tarama 45–55 dk, "süre taşıyıcının hızıyla yeniden ölçülecek"; envanter ziyaretinin bütün saha süresi ~2–2,5 saat — [docs/MVP.md Modül 2, Süre tablosu](docs/MVP.md)
- Aynı bahçe için veri hacmi hesabı ~5,4 km'lik iki yönlü grid rota ve ~2 saat video varsayar — [docs/teknik-mimari.md §Veri hacmi](docs/teknik-mimari.md); depolama ve güç hesabı da "ziyaret başına 2 saat" alır — [docs/tarama-kiti.md §Depolama ve güç hesabı](docs/tarama-kiti.md)
- Günlük kapasite (ürün sahibinin girdisi): günde 20 dönümlük ~3 ya da 10 dönümlük ~5 bahçe, yani günde ~55–65 dönüm (~5,5–6,5 ha). Bahçelerin aynı köyde, komşu parsellerde olduğu varsayılıyor — [docs/fiyatlandirma.md §5](docs/fiyatlandirma.md)
- Ölçek senaryosu farklı bir varsayım kullanıyor: bir ekip günde ~1,5 bahçe tarar — [docs/teknik-mimari.md, senaryo tablosu altı](docs/teknik-mimari.md)
- Kit yılda ~300 ziyaret yapar (olgunlukta); pilotta yılda ~16 ziyaret — [docs/fiyatlandirma.md §5](docs/fiyatlandirma.md); [docs/girisimcilik/finansal-plan.md V9](docs/girisimcilik/finansal-plan.md)
- MVP kiti tek ziyaret taşır (256 GB kamera kartı); aynı gün ikinci bahçe için ikinci kart gerekir — [docs/tarama-kiti.md §Depolama ve güç hesabı](docs/tarama-kiti.md)
- Bir 18 V 5 Ah alet aküsü (~90 Wh) bir bahçeye (~52 Wh, 2 saat) yeter — [docs/tarama-kiti.md §Depolama ve güç hesabı](docs/tarama-kiti.md)

**Kit maliyeti**
- Alınan beş parça (LiDAR 27.270 TL, RTK kit 24.753,04 TL, kamera 18.599 TL, SSD 3.999 TL, microSD 3.184 TL): **77.805 TL** (KDV dahil, yurt içi, 16 Kasım 2026) — [docs/tarama-kiti.md §Maliyet](docs/tarama-kiti.md)
- Kalanlar (güç, mekanik, kablolar, kutu, kalibrasyon hedefi): **~470–950 $** (doğrulanmamış uluslararası fiyat, telefon hariç). Pi 4 ve DC-DC düşürücüler elde var, toplama girmedi — [docs/kit-siparis-listesi.md §Toplam](docs/kit-siparis-listesi.md)
- İlk tahmin: LiDAR'lı kit ~2.400–3.200 $, LiDAR'sız ~1.600–2.300 $. "Kameralı ticari el tipi SLAM tarayıcılar on binlerce dolar düzeyinde" — [docs/tarama-kiti.md §Maliyet](docs/tarama-kiti.md)
- Finansal plan kiti 144.000 TL (3.200 $ × 45 TL; kur "DOLDURULACAK"), baz istasyonunu 36.000 TL, GPU'lu işleme bilgisayarını 150.000 TL alıyor — [docs/girisimcilik/finansal-plan.md V9](docs/girisimcilik/finansal-plan.md)

### Inferences
- Alınanlar ve kalanlar birlikte, finansal planın yer tutucu kuru (45 TL/$) ile kabaca ~99–120 bin TL (~2.200–2.700 $) eder. Bu, Green Atlas sınıfı ticari bir tarayıcının fiyatından büyük olasılıkla bir iki kat düşüktür; ama Green Atlas fiyatı burada doğrulanmadı.
- Saatlik hız: 2 ha'lık grid taramayı 45–55 dk'da bitirmek ~2,2–2,7 ha/saat demek. 2 saatlik kayıt varsayımıyla ~1 ha/saat. 5,4 km'lik rota 1 m/s'de ~90 dk, 3 m/s'de (ATV) ~30 dk sürer (~4 ha/saat, yalnız sürüş). Green Atlas'ın iddia ettiği 6–50 ha/saat buna göre en az 2 ile 50 kat arası yüksek. Fark tasarımdan gelir: orchadOS her koridoru iki yönde (grid) dolaşıp her ağacı dört yönden görmeyi amaçlıyor.
- Günlük kapasite (5,5–6,5 ha/gün) sürüş hızıyla değil bahçeler arası yol, kurulum ve yakın plan çekimiyle sınırlı. Tek kişilik bir saha ekibine göre kurulmuş.
- L2'nin seyrek bulutu, ATV hızında ağaç başına nokta sayısını daha da düşürür. Doküman bunu "gerekirse hız düşürülür" diye açık bırakıyor; yani yüksek hız iddiası yapılamaz.

### Gaps
- Gerçek tarama hızı, ağaç başına nokta yoğunluğu ve taşıyıcı titreşiminin SLAM'a etkisi hiç ölçülmedi. Robot, araba ve ATV montajı denenmedi.
- Kamera dış beslemeyle iki saat 8K kayıt yapabiliyor mu, ısınıyor mu: doğrulanmadı ([docs/tarama-kiti.md §Doğrulanacaklar](docs/tarama-kiti.md)).
- Kalan parçaların TL fiyatı ve TUSAGA-Aktif aboneliğinin maliyeti bilinmiyor ([docs/kit-siparis-listesi.md §Toplam](docs/kit-siparis-listesi.md); [docs/MVP.md, Açık sorular](docs/MVP.md)).
- **Doküman tutarsızlıkları:** (1) Girişim başvuru taslakları kiti hâlâ "sırt tipi tarama kiti" diye anlatıyor ([docs/girisimcilik/tubitak-bigg-is-plani.md B.2](docs/girisimcilik/tubitak-bigg-is-plani.md), [docs/girisimcilik/kosgeb-basvurusu.md 2.5](docs/girisimcilik/kosgeb-basvurusu.md), [docs/girisimcilik/tubitak-bigg-is-fikri.md](docs/girisimcilik/tubitak-bigg-is-fikri.md)); oysa sırtta taşıma 20 Kasım'da kaldırıldı. (2) Finansal plan bir RTK baz istasyonu bütçeliyor; ürün sahibi 16 Kasım'da kendi baz istasyonu kurulmayacağına karar verdi. (3) Grid tarama süresi MVP'de 45–55 dk, teknik mimaride ~2 saat.

## 2. Veri işleme: PPK, zaman eşleme, panoramalar, kesitler, üçgenleme, LiDAR kaydı ve ölçümleri, 3D dünya, AI ön değerlendirme

### Takeaway
İşleme hattının neredeyse bütün aşamaları yazılı ve otomatik testli. Ama hepsi sentetik ya da sahte girdilerle test edildi. Gerçek bir `.insv` videosu, gerçek bir PPK çözümü (TUSAGA-Aktif verisiyle), gerçek bir L2 kaydı ve gerçek bir ağaç bulutu henüz hattan geçmedi. LiDAR ölçüm doğrulukları (çapta ≤ %1,8 hata gibi) düzgün elipsoit taçlı sentetik ağaçlardan gelir. Doküman bunları "gerçek ağaçtaki doğruluk değil" diye açıkça niteler.

### Cited Findings
- **PPK [SENTETİK]:** `position` aşaması RTKLIB (`convbin`, `rnx2rtkp`) ile kinematik PPK yapar; baz yoksa NAV-PVT'ye düşer (`no_ppk`), PPK sonuç vermezse `ppk_failed` — [services/pipeline/README.md §Aşamalar](services/pipeline/README.md). Bilinen sınır: anten–kamera kolu uygulanmıyor, tek baz dosyası, sıkıştırılmış RINEX yok — [services/pipeline/README.md, bilinen sınırlar](services/pipeline/README.md). Gerçek PPK denemesi İP3'e bağlı, TUSAGA-Aktif hesabı açılmadı — [docs/plan.md, İP4 satırı ve dış işler](docs/plan.md)
- **Zaman eşleme [SENTETİK + kısmen GERÇEK]:** Pi saati alıcının USB zamanına chrony ile bağlanır (PPS'siz); gecikme gerçek alıcıyla ölçüldü (ortanca 55 ms). Kamera için kaba eşleme baştaki ve sondaki QR kodu, ince eşleme kamera jiroskobu ile LiDAR IMU'sunun karşılaştırması — [docs/tarama-kiti.md §Zaman senkronizasyonu](docs/tarama-kiti.md). İnce eşleme fonksiyonu yalnız sentetik sinyallerle test edildi; jiroskop verisinin dosyadan okunması yapılmadı. QR kayma tahmini kısa kayıtlarda zayıf — [services/pipeline/README.md, bilinen sınırlar](services/pipeline/README.md)
- **Panoramalar [SENTETİK]:** Kare seçimi (3–4 m'de bir en net kare), 4K + 2K panorama. Insta360 Media SDK yolu yazıldı ama testler sahte `MediaSDKTest` ile koşuyor; "doğrulama için gerçek bir `.insv` deneme çekimi gerekiyor" — [docs/plan.md, "Sıradaki işler (26 Ekim)" madde 3](docs/plan.md); [services/pipeline/README.md, "Denenmedi"](services/pipeline/README.md)
- **Ağaç kesitleri, kapsama, ağaç var/yok [SENTETİK]:** Her ağaç için dört yönden kesit, kapsama raporu, eşik altında ek ziyaret isteği; var/yok eşikleri "sentetik görüntülerle seçildi, pilotta gerçek kesitlerle ayarlanmalı" — [services/pipeline/README.md §presence](services/pipeline/README.md); [docs/plan.md, "Kapsama ve ağaç kontrolü"](docs/plan.md)
- **Gövde üçgenleme [SENTETİK]:** Ofis aracında ofis kişisi iki panoramada gövdeye tıklar, yazılım üçgenler (ağaç başına ~10 sn). Sıra oturtma, kodlama, boş yerler var. "12 sentetik ağaç 30 cm içinde" — [docs/plan.md, İP5 satırı](docs/plan.md); [docs/MVP.md Modül 2](docs/MVP.md). Pilot hedefi: ağaçların %95'inde < 50 cm, yetişkin ağaç yakalama ≥ %99 — [docs/MVP.md, referans sıralarla doğrulama](docs/MVP.md). Tıklamalar gövde tespit modeli için etiket olarak saklanıyor; model henüz yok.
- **LiDAR kaydı (MCAP → SLAM + PPK → bulut) [SENTETİK]:** `lidar register` / `lidar process` birleşti (PR #149, 19 Kasım 2026) ve pilota çıktı. Point-LIO ön ucu, GTSAM ile PPK'lı poz grafiği, kalite kararı (otomatik kabul, operasyon incelemesi, otomatik ret). "Doğrulanan yalnız sentetik"; Point-LIO yalnız sentetik duman testinde; eşikler ve ön uç ayarları ilk gerçek kayıtları bekliyor — [docs/plan.md, "LiDAR kayıt adımı" satırı](docs/plan.md). Kaldıraç kolu artık kalibrasyon kaydından okunuyor (PR #156, #157) — [CLAUDE.md, komutlar tablosu](CLAUDE.md). (Not: [docs/lidar-olcumleri.md §1](docs/lidar-olcumleri.md) ve [docs/3d-dunya.md §1](docs/3d-dunya.md) bu adımı hâlâ "tasarlandı, dalda" diye gösteriyor; plan.md daha günceldir.)
- **Taç ölçümleri [SENTETİK]:** Ağaç boyu, taç çapı (36 yönde kumpas ortalaması), taç hacmi (dışbükey zarf; düzensiz taçta "olduğundan büyük"), taç tabanı, taç çapından büyüklük sınıfı önerisi. Sentetik doğruluk: en zor senaryoda çapta +%1,8, hacimde +%2,8, boyda −%0,6. "Sentetik ağacın tacı düzgün bir elipsoittir; bu sayılar yöntemin tutarlılığını gösterir, gerçek ağaçtaki doğruluğu değil" — [docs/lidar-olcumleri.md §4](docs/lidar-olcumleri.md)
- **Kış iskeleti [SENTETİK, araştırma]:** Sadeleştirilmiş QSM. Ana kol sayısı 12/12 doğru; odun hacmi gençte −%26…+%30, verimlide −%12…+%1; ince sürgünler görülmez — [docs/lidar-olcumleri.md §5.1](docs/lidar-olcumleri.md)
- **Budama analizi [SENTETİK, araştırma]:** İki kış taramasını ağaç başına ICP ile hizalar. Kesim sayısı, kesilen odun hacmi ve payı, `done/partial/not_done` önerisi. Kesim sayısı ±1 doğruluğu %92–100; kesilen hacim sistematik olarak düşük (ortanca −%21…−%49). "Kesim sayısı yaklaşık doğru, hacim değil" — [docs/lidar-olcumleri.md §5.2](docs/lidar-olcumleri.md)
- Sentetik doğruluk iyimser: sentetik bulut gövdeyi dibine kadar ve zemini her yerde yoğun içerir. Gerçek bulutta zemin ~5,7 m öteden görünür, gövdenin alt ~30 cm'si eksiktir — [docs/lidar-olcumleri.md §8](docs/lidar-olcumleri.md)
- Pilot doğrulama planı (40–60 referans ağaç): taç çapı ortalama ±%5, boy ±15 cm, büyüklük sınıfı uyumu %90, ana kol sayısı %90 tam eşleşme, budama kesimleri ±1 — [docs/lidar-olcumleri.md §7](docs/lidar-olcumleri.md). Gövde çapı LiDAR'dan ölçüm olarak yazılmıyor; hangi yükseklikte ölçüleceği (30 ya da 50 cm) açık karar — [docs/lidar-olcumleri.md §8](docs/lidar-olcumleri.md)
- **3D dünya [SENTETİK]:** Gezide panoramadan renkli LiDAR bulutuna geçiş, ağaç başına boy, çap ve taç tabanı çizimi, renk kipleri, ziyaretler arası geçiş, kış iskeleti ve budanan dallar, göz hizasında yürüme. Faz 1, 2, 2b, 3 tamam; yalnız demo verisinde sentetik bulutla. "Açık: oktree, konum denetimi, gerçek LiDAR verisi" — [docs/3d-dunya.md §1](docs/3d-dunya.md); [docs/plan.md, İP17 satırı](docs/plan.md)
- **AI ön değerlendirme [SENTETİK]:** `ai-worker` v0.1, Haiku ile triaj → Sonnet, Batch API. Kesitlerden ölçek önerisi, güven, "ağaç görünüyor mu?", tutarsızlık bayrakları üretir. Teşhis koymaz, sahibe hiç görünmez — [services/ai-worker/README.md](services/ai-worker/README.md). Yalnız yerel Ollama (`gemma3:4b`) ile uçtan uca denendi; "gerçek Claude API ile ilk deneme ve eşik kalibrasyonu açık" — [docs/plan.md, İP9 satırı](docs/plan.md)
- İşleme bulutta, iş başına açılan GPU'lu makinede: ziyaret başına 2–3 saat, saati ~0,6–1,5 $; ham video ~90 GB, 99 Mbps'de ~2 saatte yüklenir — [docs/teknik-mimari.md](docs/teknik-mimari.md). Ham veri 30 gün tutulur — [docs/tarama-kiti.md §Sahadan merkeze iş akışı](docs/tarama-kiti.md)

### Inferences
- Hat çevrimdışı ve toplu çalışıyor (sahadan dön, kartı ve SSD'yi ofiste boşalt, bulutta işle, uzman incelesin, yayımla). Gerçek zamanlı ya da araç üstü işleme yok. Sonuçlar ziyaretten günler sonra sahibe gider (uzman imzası şartı).
- Hattın mühendislik olgunluğu yüksek: sürümlü ve belirleyici (deterministik) çıktılar, kalite kapıları, otomatik testler. Ama saha olgunluğu sıfır. Karşılaştırmada "yazılım hazır, saha doğrulaması yok" diye sunulmalı.
- Kayıt (registration) kalitesi gerçek L2 verisinde düşük çıkarsa (seyrek bulut, PPS yok, titreşim), bütün LiDAR ürünleri (taç, iskelet, budama, 3D dünya) birlikte etkilenir. Kayıt kapısı kabul edilmeyen kaydın ölçümlerini sahipten gizlediği için hata sahibe sızmaz; ama ürün de çıkmaz.

### Gaps
- Gerçek bahçede PPK fix oranı, QR ile zaman eşleme doğruluğu, üçgenleme hatası, LiDAR kayıt sürüklenmesi: hiçbiri ölçülmedi (Kapı 1 açık).
- Kesitlerde ağaç eşleştirme doğruluğu (pilot hedefi %95) gerçek veride bilinmiyor.
- Gövde tespit modeli ve kendi AI modeli yok; uzman kararları etiketli veri olarak birikecek ([docs/MVP.md, kapsam tablosu "Kendi AI modeli: Hayır"](docs/MVP.md)).

## 3. Çıktılar ve ürün: ağaç kimliği, uzman değerlendirmesi, büyüklük sınıfı, raporlar, portal, 360° gezi, hizmet katmanı, fiyatlandırma, hedef müşteri

### Takeaway
orchadOS bir ölçüm makinesi değil, uzaktaki küçük bahçe sahibine satılan, uzman imzalı periyodik bir **denetim hizmeti**. Ürünün çekirdeği ziyaretler boyunca korunan ağaç kimliği, değiştirilemez fotoğraf kanıtı, Antep fıstığına özel görsel ölçekler ve sahip portalı. Yazılım tarafı (portal, uzman paneli, ödeme, demo) büyük ölçüde hazır ve bir pilot ortamında yayında. Ama gerçek müşteri ve gerçek bahçe verisi yok; lisanslı ziraat mühendisi henüz bağlanmadı; metodoloji bir yapay zekâ "uzman ajanı" tarafından yazıldı.

### Cited Findings
**Ağaç kimliği ve envanter**
- Her parselin bir kez envanteri çıkarılır: sahibin gösterdiği kullanım sınırı (PPK'lı köşeler), ağaç ve yer haritası, kodlama `S{sıra}-{pozisyon}` (ara ağaçta harf eki). Kod ağaç kurusa ya da kesilse de korunur; sonraki bütün ziyaretler bu haritaya eşlenir — [docs/MVP.md Modül 2](docs/MVP.md); [docs/metodoloji.md §3](docs/metodoloji.md). **[SENTETİK]**
- Sınır tapu sınırı değil, sahibin fiili kullanım sınırıdır; sınır anlaşmazlığında kanıt olarak sunulmaz — [docs/MVP.md, Parsel tanımı ve Sınır notu](docs/MVP.md)

**İnsan uzman değerlendirmesi (metodoloji)**
- Ölçekler: kuru dal 0–3, gövde ve dip 0–3, budama (yapılmış/kısmi/yapılmamış), taç doluluğu 0–3, don hasarı 0–3, zararlı belirtisi (psilla, göz kurdu, kımıl), meyve yükü 0–3 (yalnız yazın, görsel ölçek), hasat sonrası, dip sürgünü, kuruma deseni — [docs/metodoloji.md §4](docs/metodoloji.md); [docs/MVP.md Modül 4, Ölçekler](docs/MVP.md)
- Genel sınıf kuralı: Yok → Kuru → Sorunlu → Dikkat → Sağlıklı (ilk tutan kural) — [docs/metodoloji.md §5](docs/metodoloji.md)
- Bulgu türleri: `dead_tree`, `missing_tree`, `theft_trace` (hırsızlık izi), `fire_risk`, `pest_sign`, `trunk_damage`, `drought_stress`, `irrigation_leak`, `unpruned` vb.; her bulgu en az bir kanıt görüntüsü taşır — [docs/metodoloji.md §8](docs/metodoloji.md)
- Akış: AI ön değerlendirme → kurala takılan ağaçlar zorunlu uzman incelemesine (hedef ağaçların ~%10–15'i) → kalanlar toplu onay + rastgele kalite örneklemi → uzman raporu imzalar ve yayımlar. Sahibe yalnız uzman onaylı sonuç görünür — [docs/MVP.md Modül 4](docs/MVP.md). Uzman paneli v0.1 tamam (PR #12) — [docs/plan.md, İP7](docs/plan.md). **[SENTETİK]**
- Metodoloji v0.1 ve v0.2 kararları bir **yapay zekâ uzman ajanı** tarafından verildi ve "bir ziraat mühendisi tarafından doğrulanmadı" — [docs/metodoloji.md, sürüm notları](docs/metodoloji.md). Lisanslı ziraat mühendisi "henüz bağlanmadı" — [docs/girisimcilik/tubitak-bigg-is-fikri.md §5.3](docs/girisimcilik/tubitak-bigg-is-fikri.md); uzmanla ön görüşme yapılmadı — [docs/plan.md, dış işler](docs/plan.md)
- Fıstığa özel kurallar: cinsiyet ilkbaharda çiçekten (polen) belirlenir; aşı durumu; var yılı / yok yılı yüzünden düşük meyve yükü sorun sayılmaz, erkek ağaçlar meyve yüküne girmez — [docs/metodoloji.md §3, §4.7](docs/metodoloji.md). Başka türler için metodoloji yok; onlar "genel izleme" alır — [docs/metodoloji.md, Kapsam](docs/metodoloji.md)

**Büyüklük sınıfı (yaş değil)**
- Fidan / Genç / Verimli / Yaşlı / Belirsiz; taç çapı ve 50 cm'de gövde çapı eşikleriyle (ör. verimli: taç 3–6 m, gövde 12–35 cm). "Gerçek yaş görüntüden bilinemez"; sahibe "büyüklük sınıfı" adıyla gösterilir — [docs/metodoloji.md §3](docs/metodoloji.md)
- LiDAR yalnız taç çapından sınıf **önerir**; ofis ya da uzman tek tıkla kabul eder, güveni 0,5'in altındaki öneri kabule kapalı. "Yaşlı" ölçütleri geometriden çıkmaz — [docs/lidar-olcumleri.md §8](docs/lidar-olcumleri.md); [docs/metodoloji.md §3](docs/metodoloji.md). **[SENTETİK]**

**Raporlar ve sahip portalı**
- Portal (mobil öncelikli web, telefon doğrulamalı giriş): bahçelerim, 0–100 parsel karnesi ve trendi, sağlık haritası (10×10 m ısı haritası), 360° bahçe gezisi (zamanda gezinme dahil), ağaç karnesi (kimlik, sınıf zaman çizelgesi, dört yönden fotoğraf geçmişi, hash'li kanıt bilgisi), ziyaret raporu ve PDF, SMS/WhatsApp bildirimleri, ağaca ya da bulguya soru bırakma — [docs/MVP.md Modül 5](docs/MVP.md). v0.1 tamam (PR #13), PDF rapor (PR #44), gezide yakınlaştırma (PR #122) — [docs/plan.md, Durum tablosu](docs/plan.md). **[SENTETİK]** (demo ve örnek veriyle)
- LiDAR ölçümleri (boy, taç çapı, taç hacmi, ana kol ve kesim sayısı, budama durumu) ürün sahibi kararıyla doğrulama **beklenmeden** karnede ve gezide sahibe gösterilir; pilotta yetersiz çıkan metrik geri alınır — [docs/lidar-olcumleri.md §9](docs/lidar-olcumleri.md)
- Kanıt zinciri: medya içerik hash'iyle adreslenir ve değiştirilemez; her fotoğraf tarih, saat, konum, çeken ve bütünlük bilgisini taşır; ölçümler yöntem sürümüyle sürümlü — [docs/MVP.md, Veri modeli kuralları ve Modül 5](docs/MVP.md); [CLAUDE.md, Kurallar](CLAUDE.md)
- Hesap açmadan gezilen demo turu (iki sentetik bahçe, filigranlı PDF) — [docs/MVP.md, kapsam tablosu](docs/MVP.md); self-servis kayıt, teklif, iyzico ve havale ödemesi — [docs/plan.md, İP12 satırları](docs/plan.md). Pilot ortamı yayında; kayıt açık — [docs/plan.md, "Pilot ortamı"](docs/plan.md)

**Hizmet katmanı (ot biçme)**
- Portaldan önerilen ve talep edilen yabani ot biçme hizmeti. Sahibe "otonom robotumuz MARABA-I" yapar diye anlatılır; iç kayıtta işi robotun mu saha ekibinin mi yaptığı tutulur ve bu sahibe gösterilmez. Çevrimiçi ödeme yok; fiyat belirlenmedi ("Fiyat teklifle bildirilir"); gerçek müşteri yok — [docs/MVP.md Modül 6](docs/MVP.md); [docs/plan.md, İP15](docs/plan.md). Robot yalnız simülasyonda doğrulandı (2 Kasım itibarıyla) — [docs/plan.md, Açık işler](docs/plan.md). **[SENTETİK / simülasyon]**
- Bağımsızlık kuralı: orchadOS kendi yaptığı biçmeyi karnede açıkça yazar — [docs/MVP.md Modül 6, Bağımsızlık](docs/MVP.md)

**Fiyatlandırma ve hedef müşteri**
- Paketler (KDV hariç, dönüm·ziyaret başına): **Temel** 2 ziyaret, 208 TL, en az 5.600 TL/yıl; **Standart** 4 ziyaret, 180 TL, en az 11.200 TL/yıl; **Kapsamlı** 6 ziyaret, 168 TL, en az 16.000 TL/yıl. **Envanter ücreti** bahçe başına ilk yıl 6.000 TL. Örnek: 20 dönüm Standart yıllık 14.400 TL (+KDV 17.280 TL) — [docs/fiyatlandirma.md §1–§2](docs/fiyatlandirma.md)
- Ödeme: envanter önden, kalan tutar ziyaret sayısına bölünür (kart taksiti değil) — [docs/fiyatlandirma.md §2a](docs/fiyatlandirma.md)
- Hedef kullanıcı: bahçeden uzakta yaşayan ya da erişimi kısıtlı sahipler; işleri yevmiyeciler yapıyor; sahip ağaç sayısını ve sınırı çoğu zaman bilmiyor. Pilot: 1–4 bahçe, ortalama 20 dönüm, ~300 ağaç — [docs/MVP.md, Özet](docs/MVP.md). Hisseli bahçelerde diğer hissedarlar izleyici olarak eklenir — [docs/girisimcilik/kosgeb-basvurusu.md 2.5](docs/girisimcilik/kosgeb-basvurusu.md)
- Pilot sahiplerin onayı henüz alınmadı — [docs/plan.md, dış işler](docs/plan.md). Talep işareti: görüşülen sahipler yalnız izlemeye sınırlı, bahçe işi hizmetine güçlü ilgi gösterdi; görüşme sayıları "DOLDURULACAK" — [docs/girisimcilik/tubitak-bigg-is-fikri.md](docs/girisimcilik/tubitak-bigg-is-fikri.md)

### Inferences
- Hektar cinsinden (1 dönüm = 0,1 ha): Standart 1.800 TL/ha·ziyaret, 7.200 TL/ha·yıl; Temel 4.160 TL/ha·yıl; Kapsamlı 10.080 TL/ha·yıl (KDV hariç, en az ücretin üstünde). Finansal planın yer tutucu kuruyla (45 TL/$) Standart ~40 $/ha·ziyaret, ~160 $/ha·yıl eder. Bu, Green Atlas'ın hektar başı hizmet fiyatıyla karşılaştırılabilir tek orchadOS rakamı; Green Atlas fiyatı burada bilinmiyor.
- İki ürün farklı alıcıya satılıyor. Green Atlas büyük, yönetilen ticari bahçelere agronomik karar verisi (sayım, verim, seyreltme haritası) sağlar. orchadOS ise küçük ve uzaktaki sahibe "bahçem bakılıyor mu, ağaçlarım yerinde mi, kimse çalmıyor mu" sorusunun kanıtlı cevabını satıyor. Doğrudan rakipten çok farklı segmentlerdir.
- "Uzman imzalı" iddiası bugün henüz bir yazılım akışıdır; imzayı atacak lisanslı mühendis ve onun doğruladığı bir metodoloji yok. Karşılaştırmada bu açıkça belirtilmeli.
- Sahibe "otonom robot" diye anlatılan ama iç kayıtta saha ekibinin de yapabildiği biçme hizmeti, bağımsızlık ve dürüstlük iddiasıyla gerilim taşır. Rakip karşılaştırmasında robot yeteneği kanıtlanmış bir özellik gibi sunulmamalı.

### Gaps
- Gerçek bir sahibin raporu açtığı, ödediği ya da bulguya göre harekete geçtiği hiçbir veri yok (pilot başarı ölçütleri [docs/MVP.md](docs/MVP.md) hâlâ hedef).
- Uzman başına ağaç dakikası, AI ile uzman uyumu, toplu onay oranı ölçülmedi ([docs/fiyatlandirma.md §8](docs/fiyatlandirma.md)).
- Ot biçme fiyatı ve robotun sahada çalıştığı alan bilinmiyor.

## 4. orchadOS'un yapmadığı ama Green Atlas'ın yaptığı (ve tersi)

### Takeaway
orchadOS'ta çiçek ya da meyve sayımı, verim tahmini, meyve boyu, seyreltme, ilaçlama ya da değişken oranlı reçete haritası yok, MVP'de de planlanmıyor. Hız da yüksek değil. Buna karşılık orchadOS'un (çoğu sentetik olarak) sunduğu ve Green Atlas özetinde geçmeyen şeyler şunlar: uzman imzalı denetim akışı, hırsızlık, ihmal ve kayıp ağaç kanıtı, sahibe dönük portal ve 360° gezi, Antep fıstığına özel metodoloji, kışın budama uyumu denetimi.

### Cited Findings
**orchadOS'ta olmayan ya da planlanmayan**
- **Verim tahmini: [PLANLANMADI]** MVP kapsam tablosunda "Hayır; yaz ziyaretinde sadece meyve yükü ölçeği" — [docs/MVP.md, MVP kapsamı](docs/MVP.md)
- **Çiçek ve meyve sayımı: [PLANLANMADI, uzun vadeli vizyon]** Vizyonda "yüksek çözünürlüklü RGB, nesne tespiti" ile, "tacın içi görünmediği için sayım tahmindir, düzeltme katsayısı gerekir" notuyla duruyor; takvim yok — [docs/vizyon.md §Detaylı ölçümler](docs/vizyon.md). 360° kameranın çözünürlüğü "çiçek ve meyve için" yetmez; yakın plan ayrıca çekilir — [docs/vizyon.md §Birleşik tarama kiti, Sınırlar](docs/vizyon.md)
- **Meyve yükü** yalnız uzmanın verdiği 0–3 görsel ölçek (dalların ne kadarında salkım var) — [docs/metodoloji.md §4.7](docs/metodoloji.md)
- **Meyve boyu ve kalitesi: [PLANLANMADI, vizyon]** "Yakın plan RGB, renk kartıyla"; çıtlama ve iç dolgunluk dışarıdan görülmez — [docs/vizyon.md](docs/vizyon.md)
- **Seyreltme ve ilaçlama bölge haritaları: [PLANLANMADI]** İlaçlama vizyonun "en son aşaması", "hukuken zor" — [docs/vizyon.md, fizibilite tablosu ve Aşamalar](docs/vizyon.md). Repoda reçete ya da değişken oranlı uygulama haritası yok.
- **Budama haritası:** orchadOS budamayı reçete olarak değil, uyum denetimi olarak ele alıyor (yapıldı mı, kaç kesim) — [docs/lidar-olcumleri.md §5.2](docs/lidar-olcumleri.md). **[SENTETİK]**
- **Drone, uydu, IoT sensör, termal ve multispektral: [PLANLANMADI]** "v2 ve sonrası" — [docs/MVP.md, kapsam tablosu](docs/MVP.md); [docs/vizyon.md](docs/vizyon.md)
- **Yüksek hızda traktör ya da ATV taraması:** ATV yalnız taşıyıcı olarak tasarlandı; hız ve nokta yoğunluğu doğrulanmadı (bkz. §1).

**orchadOS'ta olan (Green Atlas özetinde geçmeyen)**
- **Uzman imzalı bağımsız denetim raporu:** AI önerisi → uzman onayı ya da düzeltmesi → imza ve yayın; yayın geri alınamaz, sonuçlar donar — [docs/plan.md, İP7](docs/plan.md); [docs/MVP.md Modül 4](docs/MVP.md). **[SENTETİK]**; lisanslı uzman yok (bkz. §3).
- **Hırsızlık, ihmal ve kayıp kanıtı:** `theft_trace`, `missing_tree`, `dead_tree`, `fire_risk` bulguları; Kapsamlı paketin hasat öncesi (#5) ve hasat sonrası (#6) ziyaretleri hırsızlık karşılaştırması için konmuş — [docs/metodoloji.md §8](docs/metodoloji.md); [docs/fiyatlandirma.md §1](docs/fiyatlandirma.md). Bakım uyumu satırı (budama, toprak işleme, yabani ot) — [docs/MVP.md Modül 5](docs/MVP.md)
- **Değiştirilemez kanıt zinciri:** hash'li medya, sürümlü ölçüm, fotoğraftan zamana, konuma ve çekene iz — [docs/MVP.md, Temel ilkeler ve Veri modeli](docs/MVP.md)
- **Sahibe dönük portal:** karne, harita, 360° gezi, zamanda gezinme, ağaç karnesi, PDF, SMS/WhatsApp, soru bırakma, 3D dünya — [docs/MVP.md Modül 5](docs/MVP.md); [docs/3d-dunya.md](docs/3d-dunya.md)
- **Antep fıstığına özel metodoloji:** mevsim takvimi, cinsiyet, aşı, var/yok yılı, psilla, göz kurdu, kokarca, karazenk, kış kuru kanıt kuralı — [docs/metodoloji.md §2–§5](docs/metodoloji.md)
- **Kışın yaprak döken fıstıkta dal iskeleti ve budama uyumu** — [docs/lidar-olcumleri.md §5](docs/lidar-olcumleri.md). **[SENTETİK]**
- **Hisseli ve rızai taksimli parseller:** fiili kullanım sınırı, hissedarlar izleyici — [docs/MVP.md, Parsel tanımı ve Roller](docs/MVP.md)
- **Hizmet katmanı (ot biçme) ve robot filosu pazaryeri vizyonu** — [docs/vizyon.md §Hizmet katmanı](docs/vizyon.md). **[SENTETİK / simülasyon]**
- **Kendi rekabet çerçevesi:** orchadOS kendini uydu izleme, bekçi, ZMO arazi raporu ve değerleme raporuyla karşılaştırıyor; "yurt dışında dron ve uydu ile ağaç analizi yapan girişimler"i tek satırda anıyor. Green Atlas ya da başka bir yer tabanlı LiDAR tarayıcı dokümanlarda hiç geçmiyor — [docs/girisimcilik/tubitak-bigg-is-fikri.md, Rakipler](docs/girisimcilik/tubitak-bigg-is-fikri.md); [docs/girisimcilik/tubitak-bigg-is-plani.md F.4](docs/girisimcilik/tubitak-bigg-is-plani.md); [docs/fiyatlandirma.md §3](docs/fiyatlandirma.md) (grep: "Green Atlas", "Cartographer" hiçbir dokümanda yok)

**Her ikisinde de olan (orchadOS'ta sentetik)**
- Taç geometrisi (boy, çap, hacim): orchadOS'ta var ama yalnız sentetik ağaçlarla test edildi — [docs/lidar-olcumleri.md §4](docs/lidar-olcumleri.md)
- Ağaç düzeyinde harita ve konum: orchadOS'ta ofiste elle üçgenleme (yarı otomatik), 12 sentetik ağaçta 30 cm içinde — [docs/plan.md, İP5](docs/plan.md)

### Inferences
- İki ürün tamamlayıcı: Green Atlas'ın agronomik ölçüm katmanı orchadOS'un denetim ve kanıt katmanını karşılamıyor (özetine göre). orchadOS'un ölçüm katmanı da Green Atlas'ın sayım ve verim çıktılarına yaklaşmıyor.
- orchadOS'un rekabet dokümanlarında yer tabanlı ticari LiDAR tarayıcılar yok; TÜBİTAK planındaki "düşük kit maliyeti" ve "LiDAR ölçümleri" güçlü yönleri, bu rakip sınıfına karşı henüz sınanmadı.
- BiGG iş planı sentetik doğruluk rakamlarını (çapta +%1,8 vb.) teknoloji düzeyi kanıtı olarak anıyor ([docs/girisimcilik/tubitak-bigg-is-plani.md B.4](docs/girisimcilik/tubitak-bigg-is-plani.md)). Bir rakip karşılaştırmasında bu rakamlar gerçek doğruluk gibi sunulursa abartı olur.

### Gaps
- Green Atlas'ın uzman raporu, sahip portalı ya da kanıt zinciri sunup sunmadığı bu notlarda doğrulanmadı; "Green Atlas'ta yok" ifadeleri yalnız görev tanımındaki özete dayanıyor.
- orchadOS'un Antep fıstığında çiçek ve meyve sayımına ne zaman girebileceğine dair takvim ya da teknik çalışma yok.

## 5. Maliyet modeli ve kapasite varsayımları

### Takeaway
Birim ekonomisi saha emeğine (yevmiye) ve kitin kullanım oranına dayanıyor. Bütün rakamlar ürün sahibinin girdisi ya da tahmin; pilotta ölçülecek. Olgunlukta 20 dönümlük bir ziyaretin doğrudan maliyeti ~1.720 TL; Standart pakette katkı payı ~%38 (lisanslı uzman ücretiyle). Plan 2030'da 500 bahçe (10.000 dönüm = 1.000 ha) ve ilk kez pozitif sonuç öngörüyor; o güne kadar ~4,7 milyon TL dış finansman gerekiyor.

### Cited Findings
- Girdiler: saha personeli yevmiyesi 2.500 TL; uzman "ücretsiz" (fiyatlandırma modeli). Personel lansman köyünde oturuyor, bahçeler komşu; günde ~55–65 dönüm — [docs/fiyatlandirma.md §5](docs/fiyatlandirma.md)
- Ziyaret başına doğrudan maliyet: olgunlukta (kit yılda ~300 ziyaret) 10 dönüm ~1.090 TL, 20 dönüm ~1.720 TL, 50 dönüm ~4.290 TL; pilotta (yılda ~16 ziyaret) 2.770 / 3.410 / 5.980 TL. "Pilotta farkı kit amortismanı yapar" — [docs/fiyatlandirma.md §5](docs/fiyatlandirma.md)
- Brüt marj (Standart, olgunlukta, uzman ücretsiz): 20 dönümde ~%47, 10 dönümde ~%56 — [docs/fiyatlandirma.md §5](docs/fiyatlandirma.md)
- Finansal plan uzmanı ücretli sayıyor (ziyaret başına 400 TL): Standart 20 dönümde yıllık 14.400 TL satış, −6.600 saha, −1.600 uzman, −742 ödeme payı → katkı payı 5.458 TL (%38) — [docs/girisimcilik/finansal-plan.md §3](docs/girisimcilik/finansal-plan.md)
- Büyüme varsayımı: aktif bahçe 2027: 20, 2028: 60, 2029: 150, 2030: 500; gelir 0,41 / 1,10 / 2,70 / 9,30 milyon TL; gelir − gider −1,07 / −1,32 / −1,25 / +0,45 milyon TL; dört yılda ~4,7 milyon TL dış finansman — [docs/girisimcilik/finansal-plan.md §2, §4, §7](docs/girisimcilik/finansal-plan.md)
- Kit yatırımı: 2027'de 1 kit, 2028'de +1, 2029'da +1, 2030'da +5 (toplam 8 kit, 2.350 ziyaret); kit 5 yılda amorti edilir — [docs/girisimcilik/finansal-plan.md §5, V9](docs/girisimcilik/finansal-plan.md)
- Ölçek senaryosu: 5.000 bahçede sezon zirvesinde ~85 saha ekibi; "ölçeklenmede asıl darboğaz insan" — [docs/teknik-mimari.md, senaryo tablosu](docs/teknik-mimari.md). Robotla operatör başına 2–4 robot hedefleniyor — [docs/vizyon.md §Bölgesel işletme modeli](docs/vizyon.md)
- Altyapı: 50 bahçede bahçe başına yılda ~50 $, ölçekte 20–25 $; buluta ziyaret başına ~4,4 GB çıkar — [docs/girisimcilik/finansal-plan.md V10](docs/girisimcilik/finansal-plan.md); [docs/teknik-mimari.md §Veri hacmi](docs/teknik-mimari.md)
- Ödeme payı (iyzico): net tutarın ~%5,15'i — [docs/fiyatlandirma.md §5](docs/fiyatlandirma.md)
- Bahçe ekonomisi: kuru bahçede brüt gelir ~33.000 TL/dönüm·yıl, bakımlıda ~60.000 TL; Standart 20 dönümde bunun ~%1,2–2,2'si — [docs/fiyatlandirma.md §4](docs/fiyatlandirma.md)
- Pazar payı hedefi: 2030'da 10.000 dönüm, Gaziantep'teki ~1,43 milyon dönüm fıstık alanının %0,7'si — [docs/girisimcilik/finansal-plan.md §2](docs/girisimcilik/finansal-plan.md)
- Pilotta doğrulanacaklar: dönüm başına sahada kalma süresi, ağaç başına uzman dakikası, ödeme isteği, kart ve havale payı — [docs/fiyatlandirma.md §8](docs/fiyatlandirma.md)

### Inferences
- Kit kapasitesi (yılda ~300 ziyaret, ortalama 2 ha) yılda ~600 ha·ziyaret eder. Green Atlas'ın iddia ettiği saatlik hızın alt ucu (6 ha/saat) bile bunu birkaç iş gününde tarar. orchadOS'un ekonomisi tarama hızına değil, düşük kit maliyetine ve köyde yaşayan düşük ücretli personele dayanıyor.
- Hektar başına doğrudan maliyet (olgunlukta, 20 dönüm): ~860 TL/ha·ziyaret. Fiyat (1.800 TL/ha·ziyaret) bunun ~2 katı.
- Model küçük parsel ve komşu bahçe yoğunluğuna duyarlı: bahçeler dağınık olursa günlük dönüm düşer, ziyaret maliyeti yükselir. Green Atlas'ın hizmet sağlayıcı ya da sezonluk kiralama modeli ise büyük tek bloklu bahçelerde verimli çalışır.

### Gaps
- Bütün maliyet ve kapasite rakamları sahada ölçülmedi. Sabit kur ve sabit fiyat varsayıldı (enflasyon yok). Kur "DOLDURULACAK".
- Fiyatlandırma modelindeki "uzman ücretsiz" ile finansal plandaki "ziyaret başına 400 TL" arasında fark var. Hangisinin geçerli olacağı uzman anlaşmasına bağlı ve bu anlaşma yok.
- Finansal plan RTK baz istasyonunu bütçeliyor; ürün sahibinin 16 Kasım kararıyla kendi baz istasyonu yok, TUSAGA-Aktif kullanılıyor. Abonelik maliyeti bilinmiyor.
