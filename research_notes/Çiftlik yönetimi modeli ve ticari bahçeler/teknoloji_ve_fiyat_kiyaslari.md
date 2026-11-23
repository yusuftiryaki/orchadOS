# Ağaç düzeyinde bahçe ölçümü satan şirketler: teknoloji, iş modeli, fiyat ve ivme kıyası

Kapsam notu: 18 arama ve fetch çağrısı yapıldı. Birkaç birincil sayfa 403 hatası verdi (HIN, WSU, FinSMEs). Fiyatlar neredeyse hiçbir şirketin sitesinde yayımlanmıyor. Aşağıdaki fiyat bulguları bu yüzden zayıf. Kaynaktaki pazarlama iddiaları "[İDDİA]" diye, kendi hesaplarım "[HESAP]" diye, yalnız arama özetinden alınan bilgiler "[ÖZET]" diye işaretlendi.

## 1. Şirketler: ürün, platform, fiyat, müşteri, finansman, 2023–2026 olayları

### Takeaway
Ticari bahçelere ağaç düzeyinde veri satan, ivmesi görünür şirketlerin hepsi ya hızlı bir araca (traktör ya da ATV, 20–50 km/sa) ya da drone veya uyduya dayanıyor. Hiçbiri sırt çantası taşımıyor. Satılan şey verim ve meyve yükü (crop load) kararıdır: çiçek, meyve ve meyve boyu sayımı, seyreltme ve hasat planı. Çiftlik başına abonelik ya da hektar başına ücret alınıyor ama fiyatlar kamuya açık değil. Sektörde konsolidasyon var: Kubota, Bloomfield'ı satın aldı (2024). Sermaye otonom sistemlere ve somut yatırım getirisi (ROI) gösterenlere gidiyor.

### Cited Findings
**Green Atlas (Avustralya, Cartographer). Türkiye için en önemli rakip ve referans.**
- Sensörler: GPS etiketli yüksek hızlı makine görüşü kameraları, "ağaç başına milyonlarca nokta" toplayan LiDAR, gölgede ve gece taramaya yarayan dahili aydınlatma. Pil ömrü 10 saatin üzerinde — [Green Atlas](https://greenatlas.com/cartographer/)
- Hız: 4 m sıra arası, iki taraflı tarama yapılan terbiyeli bahçede 20 km/sa ve yaklaşık 6 ha/sa. 7,25 m sıra arası, tek taraflı taramada 45 km/sa ve yaklaşık 50 ha/sa. Aynı sayfa bir yerde "bademde 50 km/sa" diyor, bu tabloyla çelişiyor. Veri genellikle ertesi sabah hazır — [Green Atlas](https://greenatlas.com/cartographer/)
- WSU'ya göre araç 12,5 mph hızla saatte 15 acre'a kadar meyve yükü görüntüsü topluyor [ÖZET] — [WSU Tree Fruit (arama özeti)](https://treefruit.wsu.edu/article/green-atlas-cartographer-for-precision-crop-load-monitoring/)
- Çıktılar:
  - Tomurcuk ve patlayan tomurcuk yoğunluğu, çiçek ve meyvecik yoğunluğu, olgun meyve yoğunluğu ve verim tahmini, meyve boyu dağılımı, ağaç geometrisi, yaprak alanı, meyve rengi, salkımlar, yabani ot.
  - Değişken oranlı ilaçlama, seyreltme ve budama için zon haritaları; GeoPDF ve CBS çıktısı.
  - Blok toplamı için sahada sayımla kalibrasyon gerekiyor.
  - Sayfada doğruluk rakamı yok. Ağaç sayımı ayrı bir ürün olarak listelenmiyor.

  — [Green Atlas](https://greenatlas.com/cartographer/)
- İş modeli iki yollu: hizmet sağlayıcı ağı üzerinden hektar başına ücret, büyük üreticiye ise sezonluk kiralama ve daha düşük hektar ücreti. Dolar rakamı yayımlanmıyor — [Green Atlas](https://greenatlas.com/cartographer/); [AgTech Finder](https://agtechfinder.com/directory/green-atlas/cartographer)
- Hizmet sağlayıcılar: Fruition Horticulture (Yeni Zelanda); Fruit Help ve Aerovines (Avustralya); innov8.ag ve Dropcopter (ABD); Anasac (Şili); Kolecti (Brezilya); TCSD Comsag (Fransa); Innova-Tech (İtalya); Nihon-Agri (Japonya); **BeyondAg (Türkiye)** — [Green Atlas](https://greenatlas.com/cartographer/)
- Akademik kök: Underwood ve arkadaşlarının mobil zemin aracıyla yaptığı badem çalışması. Kanopi hacmi, çiçek ve meyve LiDAR ve görüntüyle haritalanmış. Ağaç düzeyinde verim tahmininde R² 0,71 bulunmuş [ÖZET] — [ResearchGate: Mapping almond orchard canopy volume, flowers, fruit and yield using lidar and vision sensors](https://www.researchgate.net/publication/309545662_Mapping_almond_orchard_canopy_volume_flowers_fruit_and_yield_using_lidar_and_vision_sensors)

**Orchard Robotics (ABD)**
- Eylül 2025'te 22 milyon dolarlık A serisi yatırım aldı. Yatırımı Quiet Capital ve Shine Capital birlikte yönetti, General Catalyst ve Contrary katıldı. Toplam yatırım 25 milyon doların üzerinde. Ürün FruitScope: herhangi bir traktöre ya da çiftlik aracına takılan kamera sistemi. Her ağaçta ve her meyvede sayım, ölçüm ve sağlık değerlendirmesi yapıyor — [Yahoo Finance](https://finance.yahoo.com/news/orchard-robotics-raises-22m-build-164500768.html); [IndexBox](https://www.indexbox.io/blog/orchard-robotics-secures-22m-to-revolutionize-farming-with-ai/)
- Rakip olarak Kubota'ya ait Bloomfield, Vivid Robotics ve Green Atlas sayılıyor [ÖZET] — [IndexBox](https://www.indexbox.io/blog/orchard-robotics-secures-22m-to-revolutionize-farming-with-ai/)
- Müşteri sayısı, alan ve fiyat bulunamadı (FinSMEs sayfası 403 verdi).

**Bloomfield Robotics (ABD, Pittsburgh)**
- Kubota North America Eylül 2024'te satın aldı. Basın bülteni 11 Eylül tarihli, bedel açıklanmadı. Kamera tabanlı bir SaaS: üzüm, yaban mersini ve diğer özel ürünlerde bitki düzeyinde sağlık, meyve rengi, olgunluk ve boy ölçüyor — [Kubota USA](https://www.kubotausa.com/kubota-north-america-corporation-acquires-bloomfield-robotics-inc); [The Robot Report](https://www.therobotreport.com/kubota-acquires-bloomfield-robotics-to-track-specialty-crop-health/); [AgDaily](https://www.agdaily.com/technology/kubota-acquires-crop-monitoring-tech-company-bloomfield-robotics/)

**Aerobotics (Güney Afrika; drone ve uydu, sonra mobil uygulama)**
- Son büyük tur 2020'deki B serisi (26,8 milyon dolar). Toplam yatırım rakamları kaynağa göre değişiyor: 21,7 / 27 / 27,1 milyon dolar. Yatırımcılar arasında Naspers, 4Di ve Nedbank var — [Crunchbase](https://www.crunchbase.com/organization/aerobotics/company_financials); [Signalbase](https://www.trysignalbase.com/news/funding/unlocking-growth-aerobotics-secures-26.8m-in-series-b-funding-round-to-advance-global-agricultural-innovation)
- Şirketin iddiası: 18 ülkede 65 milyon ağaç [İDDİA]. Çalışan sayısı kaynağa göre 5 ile 50 arasında; güvenilir değil — [Craft](https://craft.co/aerobotics); [Owler](https://www.owler.com/company/aerobotics2)
- Narenciye verim tahmini: drone görüntüsü ve makine öğrenmesiyle meyve boyu ve rengi. Bir satıcı kaynağı "%95'e kadar doğru" diyor [İDDİA]. Bir vaka çalışmasında üç yılda gübre tasarrufu 45 $/ha olarak geçiyor; bu anekdot düzeyinde — [FreshPlaza](https://www.freshplaza.com/north-america/article/9169941/shaping-the-future-of-farming-latest-ai-tech-for-accurate-citrus-yield-estimates-lands-in-the-usa/); [ADAMA](https://www.adama.com/south-africa/en/learning/innovation/drone-farming-predicting-yields-citrus-growers)
- İspanyol kooperatifi Anecoop narenciyede Aerobotics kullanıyor (kurumsal ve kooperatif müşteri örneği) — [AgTech Citrus Substack](https://agtechcitrus.substack.com/p/anecoop-aerobotics-citrus-scaling-smarter)
- 2024–2025 dönemine ait işten çıkarma haberi ya da hektar fiyatı bulunamadı.

**Outfield Technologies (Birleşik Krallık; drone)**
- Elma üreticileri için drone ile verim ve meyve yükü tahmini yapıyor — [Cambridge Judge](https://www.jbs.cam.ac.uk/2019/venturing-forth-outfield-technologies/); [Outfield](https://outfield.xyz/crop-management/)
- Washington eyaletinde Tyton Aviation ile güneş enerjili, kendi kendine kalkan bir drone istasyonu denendi. Görüntü sistemi sezon boyunca manuel sayımların %5–15 yakınında kaldı [ÖZET] — [Global Agriculture](https://www.global-agriculture.com/ag-tech-research-news/self-launching-drone-station-maps-apple-crop-load-across-washington-orchards/)

**Ceres AI (eski adı Ceres Imaging, ABD; uçak ve uydu)**
- 2024'te adını değiştirdi ve odağını üreticiden tarım işletmelerine ve tarımsal finansa (sigorta, kredi riski) kaydırdı. Bu bir pivot — [SiliconANGLE](https://siliconangle.com/2024/08/22/agribusiness-ai-startup-ceres-imaging-rebrands-ceres-ai-closing-series-d-funding/); [Ceres AI blog](https://ceres.ai/blog/ceresai)
- Kasım 2025'te 13 milyon dolar aldı (lider Remus Capital) [ÖZET]. Toplam yatırım için kaynaklar 50,5 ile 99 milyon dolar arasında çelişiyor — [Tracxn](https://tracxn.com/d/companies/ceres-ai/__W28WSV5fLaxvDmlmYwms6hUqTrSM34tYtMgoTLLpO2U/funding-and-investors); [AgNavigator](https://www.agnavigator.com/Article/2025/12/11/how-ceres-ai-aims-to-redefine-risk-intelligence-in-agriculture/)

**Hummingbird Technologies (Birleşik Krallık)**
- Crunchbase faaliyet durumunu "Closed" gösteriyor. Tarih ve açıklama yok, kayyum haberi doğrulanamadı — [Crunchbase](https://www.crunchbase.com/organization/hummingbird-technologies)

**Tevel (İsrail; uçan hasat robotu)**
- Mart 2026'da 18 milyon dolarlık C serisi aldı, toplam 48 milyon dolar. Yatırımcılar arasında Kubota ve AgFunder var [ÖZET, agregatör kaynak] — [newmarketpitch](https://newmarketpitch.com/blogs/news/agritech-top-startups-fundraising)

**FruitScout (ABD)**
- Bilgisayarlı görüyle meyve yükü ölçümü, gözlem, tahmin ve hasat planlaması. Ekim 2025'te yaklaşık 1 milyon dolarlık tur aldı [ÖZET, agregatör] — [newmarketpitch](https://newmarketpitch.com/blogs/news/agritech-funding-deals)

**Agerpoint (ABD)**
- PitchBook'a göre toplam 30,3 milyon dolar yatırım ve 2026'da 22 çalışan [ÖZET] — [PitchBook](https://pitchbook.com/profiles/company/107449-66)
- İşten çıkarma ya da pivot haberi doğrulanamadı. Crunchbase'teki "layoff ilgisi" yalnız bir niyet sinyali — [Crunchbase](https://www.crunchbase.com/organization/agerpoint/technology)

**Semios (Kanada; sensör ağı, zararlı ve sulama)**
- Toplam yatırım kaynağa göre 100 milyon doların üzerinde ile 183 milyon dolar arasında değişiyor. Sıkıntıya dair haber bulunamadı [ÖZET] — [newmarketpitch](https://newmarketpitch.com/blogs/news/agritech-top-startups-fundraising)

**Sektör finansmanı**
- Kaynaklar çelişiyor. CropLife'a göre 2026'nın ikinci çeyreğinde agtech risk sermayesi 2 milyar doları aştı ve bunu mega anlaşmalar sürükledi. HyperSinc ise 2026'nın ilk yarısında anlaşma sayısında %40 düşüş öngörüyor; bu bir projeksiyon. HyperSinc'in başlığı sermayenin "dashboard'lardan otonom sistemlere kaçtığını" söylüyor. Çekirdek ve A serisindeki, çiftlikte ölçülebilir ROI göstermeyen şirketlerin en zor durumda olduğu belirtiliyor — [CropLife](https://www.croplife.com/smart-tech/2026-q2-agtech-venture-capital-investment-and-exit-round-up/); [HyperSinc](https://hypersinc.com/article/agtech-vc-deal-count-collapses-as-capital-flees-dashboards-for-autonomous-system-1784127745254)

### Inferences
- Ağaç düzeyinde ölçümde baskın kurgu, var olan bir traktöre ya da ATV'ye takılan kamera ve LiDAR'dır. Green Atlas, Orchard Robotics ve Bloomfield böyle çalışıyor. İkinci kol drone veya uçaktır (Aerobotics, Outfield, Ceres). Sırt çantası platformuyla ticari ölçekte satış yapan bir şirket bulamadım.
- Büyük oyuncuların birleştiği tek yer meyve yükü ve verim tahmini. Ceres AI'ın finans ve sigortaya pivotu ve Hummingbird'ün kapanmış görünmesi, yalnız izleme ve harita satan modellerin zorlandığını düşündürüyor. Bu bir çıkarım; ikisi de tam doğrulanmadı.
- Kubota, hem Bloomfield'ı satın aldı hem Tevel'e yatırım yaptı. Ekipman üreticileri bu yetenekleri kendi bayi ağına katıyor. Küçük bir hizmet şirketi için çıkış yolu, böyle bir kanalın bölgesel hizmet ortağı olmak olabilir.

### Gaps
- Hiçbir şirketin dolar/acre, dolar/ağaç ya da abonelik fiyatı birincil kaynakta bulunamadı. Green Atlas, Aerobotics ve Orchard Robotics fiyatı yalnız teklifle veriyor.
- Pometa, Vivent, Fruition Sciences, Treetoscope ve SupPlant araştırılamadı (çağrı bütçesi yetmedi). Vivent için arama sonucu çıkmadı.
- Orchard Robotics ve Green Atlas'ın müşteri sayısı ve taranan hektarı bulunamadı.
- Aerobotics'in 2023–2026 dönemindeki işten çıkarma ve ürün değişiklikleri doğrulanamadı. Arama yalnız eski profilleri getirdi.

## 2. Kapsama hızı ve maliyet yapısı (sırt çantası, traktör, drone), Türkiye ve dünya hizmet fiyatları

### Takeaway
Traktöre takılı tarayıcı geniş sıralı bahçede 6–50 ha/sa kapsıyor. Sırt çantası kabaca 1–2,5 ha/sa kapsar [HESAP], yani bir ile iki büyüklük mertebesi yavaş. Bu yüzden sırt çantasıyla hektar başı maliyet hep daha yüksek olur. Türkiye'deki drone hizmet fiyatları (ilaçlama 30–80 TL/dönüm, zeytin ağacı analizi paketi yaklaşık 42 TL/dönüm) orchadOS'un 720 TL/dönüm/yıl fiyatının çok altında.

### Cited Findings
- Green Atlas: 4 m sıralı, iki taraflı taramada yaklaşık 6 ha/sa; 7,25 m sıralı, tek taraflı taramada yaklaşık 50 ha/sa; pil ömrü 10 saatin üzerinde — [Green Atlas](https://greenatlas.com/cartographer/)
- WSU'ya göre 12,5 mph hızda saatte 15 acre'a (yaklaşık 6 ha) kadar [ÖZET] — [WSU (arama özeti)](https://treefruit.wsu.edu/article/green-atlas-cartographer-for-precision-crop-load-monitoring/)
- ABD'de drone LiDAR survey hizmeti genel olarak 50–150 $/acre (125–370 $/ha). Bu bahçeye özgü değil, genel haritalama rakamı — [SPH Engineering](https://www.sphengineering.com/news/the-ultimate-guide-to-lidar-drone-mapping-for-professional-pilots)
- ABD'de drone ile ilaçlamanın ortalama özel hizmet fiyatı 2025'te 21 $/acre'dan 13 $/acre'a düştü [ÖZET, ikincil kaynak] — [Farmonaut](https://farmonaut.com/precision-farming/ag-drones-agriculture-drones-cost-impact-2026)
- Türkiye'de drone ile zirai ilaçlama 30–80 TL/dönüm (2026 başlıklı il sayfaları) — [Dronbul Iğdır](https://www.dronbul.com.tr/hizmetler/zirai-ilacalama/igdir); [Dronbul Bayburt](https://www.dronbul.com.tr/hizmetler/zirai-ilacalama/bayburt)
- Türkiye'de "Agrovech Dron Zeytin Ağacı Analizi Paketi" drone görüntüsünden ağaç sağlığı ve yoğunluk analizi yapıyor. Liste fiyatı 7.200 TL, indirimli 4.200 TL; en fazla 100 dönüm ve 1.000 fotoğraf. Aynı yerde bitki sayımı paketi 3.900 TL — [Çiftlik 365](https://www.ciftlik365.com/agrovech-dron-zeytin-agaci-analizi-paketi)

### Inferences
- [HESAP] Sırt çantasıyla yürüyüş hızı yaklaşık 3–4 km/sa. Yaklaşık 7 m sıra aralığında her geçiş bir sıra arasını tarar, brüt 2,1–2,8 ha/sa eder. Dönüşler, GNSS ve kurulum kayıpları ve yorgunlukla gerçekçi değer yaklaşık 1–1,5 ha/sa, günde 6–10 ha (60–100 dönüm). 4 m'lik sık sıralı elma bahçesinde bu yaklaşık yarıya iner. Traktör aynı bahçede saatte 6–50 ha yapar.
- [HESAP] Bir saha günü (bir kişi, araç ve yakıt, kit amortismanı) 8 ha'ya bölünürse sabit maliyet hektar başına yüksek kalır. Traktör tarayıcısı aynı günü 50–300 ha'ya böler. Ticari bahçelerde orchadOS'un sırt çantası, hız gerektiren meyve yükü taramasında (çiçek ve meyvecik dönemi, kısa pencere) Green Atlas'a karşı fiyatta rekabet edemez. Sırt çantası ancak kış iskeleti ve budama, ağaç envanteri, eğimli ya da düzensiz arazi gibi zaman baskısı düşük işlerde ya da traktörün giremediği yerlerde savunulabilir.
- [HESAP] Kıyas: orchadOS 720 TL/dönüm/yıl. Drone ile zeytin analizi yaklaşık 42 TL/dönüm (4.200 TL / 100 dönüm). İlaçlama 30–80 TL/dönüm. Ticari bir alıcı, drone hizmetinden 10–20 kat pahalı bir aboneliği ancak kararı ölçülebilir değiştiren bir çıktı varsa (seyreltme, hasat planı, sigorta ya da kredi) kabul eder.

### Gaps
- Türkiye'de drone ile ağaç sayımı ya da haritalama için dönüm başı yayımlanmış bir fiyat bulunamadı; yalnız paket fiyatları var.
- Green Atlas hizmet sağlayıcılarının hektar ücreti hiçbir kaynakta yok.
- Sırt çantası LiDAR hizmetlerinin (ör. ormancılık SLAM taramaları) hektar başı fiyatı araştırılamadı.

## 3. Ticari üreticiler gerçekte neye ödüyor; doğruluk iddiaları, doğrulama ve ROI

### Takeaway
Ödenen çıktılar meyve yükü yönetimi, verim tahmini ve hasat ile satış planlamasıdır. Seyreltme, budama ve ilaçlama için zon haritaları da buna dahil. Doğruluk iddialarının çoğu şirketin kendisinden geliyor. Bağımsız doğrulama az ve tipik hata %5–15 bandında. ROI kanıtı anekdot düzeyinde, örneğin 45 $/ha tasarruf.

### Cited Findings
- Green Atlas raporlarının merkezinde tomurcuk, çiçek ve meyvecik yoğunluğu, verim tahmini ve meyve boyu var. Zon haritaları değişken oranlı seyreltme, budama ve ilaçlama içindir. Blok toplamı için saha sayımıyla kalibrasyon gerekir; sayfada doğruluk rakamı yok — [Green Atlas](https://greenatlas.com/cartographer/)
- Türk dağıtıcı BeyondAg "toplam çiçek sayısı → seyreltme planı" diye pazarlıyor — [BeyondAg](https://beyondagro.com.tr/green-atlas)
- Outfield'ın drone istasyonu elmada manuel sayımların %5–15 yakınında kaldı [ÖZET] — [Global Agriculture](https://www.global-agriculture.com/ag-tech-research-news/self-launching-drone-station-maps-apple-crop-load-across-washington-orchards/)
- Aerobotics'in narenciye verim tahmini için "%95'e kadar doğru" iddiası var [İDDİA]. Vaka çalışmasında 3 yılda 45 $/ha girdi tasarrufu — [FreshPlaza](https://www.freshplaza.com/north-america/article/9169941/shaping-the-future-of-farming-latest-ai-tech-for-accurate-citrus-yield-estimates-lands-in-the-usa/); [ADAMA](https://www.adama.com/south-africa/en/learning/innovation/drone-farming-predicting-yields-citrus-growers)
- Bademde ölçek: UC'nin 2024 maliyet çalışmasına göre toplam üretim maliyeti 8.004 $/acre. NASS'ın 2025 verim projeksiyonu 2.160 lb/acre — [Farm Bureau](https://www.fb.org/intel/markets/specialty-crops-need-economic-aid-case-studies-almonds-apples-blueberries-lettuce-potatoes-and-strawberries); [USDA ERS FTS-382](https://ers.usda.gov/sites/default/files/_laserfiche/outlooks/113001/FTS-382.pdf?v=21640)
- Ceres AI'ın alıcısını tarım işletmeleri ve tarımsal finans olarak yeniden tanımlaması, risk verisinin sigortacıya ya da krediciye satılabildiğini gösteriyor — [Ceres AI blog](https://ceres.ai/blog/ceresai)

### Inferences
- "Ağaç kimliği ve fotoğraf kesiti", "taç hacmi" gibi çıktılar tek başına ticari alıcı için ara üründür. Fiyatı belirleyen, bunlardan türetilen kararlardır: kaç meyve bırakılacağı, ne kadar hasat edileceği, ne zaman ve hangi boyda. Tek başına envanter ve görsel rapor, pazarlama yapan şirketlerde bile bir "vanity" riski taşıyor.
- Antep fıstığında seyreltme (elmadaki gibi) yaygın bir uygulama değil. Bu yüzden elmanın en güçlü ROI kolu fıstığa doğrudan taşınamaz. Fıstıkta değer daha çok hasat ve satış planlamasında, periyodisitenin (var yılı ve yok yılı) yönetiminde, budamada ve sulamada aranmalı. Bu bir çıkarım; fıstığa özgü ROI kanıtı bulunamadı.

### Gaps
- Hiçbir şirket için bağımsız, hakemli bir ROI çalışması bulunamadı.
- Green Atlas ve Orchard Robotics'in yayımlanmış verim tahmini doğruluğu bulunamadı (WSU makalesi 403 verdi).

## 4. Hedeflenen ürünler ve işletme boyutları; kârlılık için asgari alan; müşteri yoğunlaşması

### Takeaway
Hedef ürünler elma ve armut, badem, narenciye, üzüm ve yaban mersini. Hepsi yüksek değerli, sıralı ve mekanize ürünler. Kiralama modeli açıkça "daha büyük üreticiler" için. Asgari alan rakamı yayımlanmıyor. Hizmet sağlayıcı modeli küçük üreticiyi bir aracı üzerinden topluyor.

### Cited Findings
- Green Atlas'ın adını verdiği ürünler elma ve badem. Terbiye sistemleri: 2D ve 2½D, terbiyesiz 3D, V-trellis, pergola. Doğrudan kiralama "larger growers" için, diğerlerine hizmet sağlayıcı aracılığıyla ulaşılıyor — [Green Atlas](https://greenatlas.com/cartographer/)
- Bloomfield'ın odağı üzüm, yaban mersini ve diğer özel ürünler — [Kubota USA](https://www.kubotausa.com/kubota-north-america-corporation-acquires-bloomfield-robotics-inc)
- Aerobotics'in odağı narenciye. Ürün yelpazesi zeytin, sert çekirdekli ve subtropik meyveler, sert kabuklular, yumuşak çekirdekliler, nar, üzüm ve meyveler — [ADAMA](https://www.adama.com/south-africa/en/learning/innovation/drone-farming-predicting-yields-citrus-growers); [dronearticles](https://dronearticles.com/aerobotics-drones-help-the-worlds-fruit-and-nut-farmers-boost-their-crop-yields/)
- Kooperatif örneği: Anecoop (İspanya) narenciyede Aerobotics'i ölçekli kullanıyor — [AgTech Citrus Substack](https://agtechcitrus.substack.com/p/anecoop-aerobotics-citrus-scaling-smarter)

### Inferences
- Türkiye'de bu profile en çok uyanlar Isparta, Niğde, Karaman ve Denizli gibi bölgelerdeki modern, bodur, telli elma işletmeleri; ihracatçı kiraz işletmeleri; Ege'deki büyük zeytin ve narenciye işletmeleri. Kooperatifler de kanal olabilir. Geniş aralıklı, terbiyesiz, kuru tarımla yetişen Antep fıstığı bu şirketlerin çekirdek ürünü değil.
- Kooperatif ya da ihracatçı (Anecoop benzeri) tek bir müşteride çok sayıda küçük üreticiyi topluyor. Bu Türkiye için olası bir kanal: fıstık ve fındık ihracatçıları, Tariş, Fiskobirlik. Bu bir çıkarım.

### Gaps
- Kârlılık için asgari işletme ya da sözleşme alanına dair hiçbir kaynak bulunamadı.
- Müşteri yoğunlaşmasına dair veri (en büyük müşterilerin gelir payı) bulunamadı.

## 5. Türkiye'de varlık ve pilotlar

### Takeaway
Green Atlas Cartographer Türkiye'de zaten var: Bursa Nilüfer'deki BeyondAg resmi hizmet sağlayıcısı ve sayfası 2023 tarihli. Sayfa desteklenen ürünler arasında fıstık, ceviz ve bademi de sayıyor. Bu, ticari bahçe segmentinde orchadOS'un doğrudan, uluslararası doğrulanmış ve araca takılı bir rakiple karşılaşacağı anlamına geliyor. Türkiye'de fındık ya da fıstık bahçelerinde LiDAR ile verim çalışması bulunamadı.

### Cited Findings
- BeyondAg (Başköy, Nilüfer/Bursa), Green Atlas'ın resmi hizmet sağlayıcısı. Yüksek hızlı bahçe taraması, çiçek haritalama ve meyve yükü yönetimi sunuyor — [Green Atlas providers](https://greenatlas.com/providers/); [Green Atlas](https://greenatlas.com/cartographer/)
- BeyondAg sayfası (© 2023):
  - Özellikler: yeşil kanopi, gölge izdüşüm alanı, toplam çiçek sayısı (seyreltme planı), yaprak alanı, meyve renk indeksi, meyve sayısı ve dağılımı, ağaç boyu.
  - Listelenen ürünler arasında kiraz, erik, zeytin, badem, şeftali, ceviz, kayısı, nar, **antep fıstığı**, elma, armut, narenciye, üzüm ve kivi var.
  - Fiyat ve referans müşteri yok. Teklif iletişim üzerinden. Menüde ayrıca "Pats-C" adlı bir drone ürünü var.

  — [BeyondAg](https://beyondagro.com.tr/green-atlas)
- Türkiye'de drone ile ağaç analizi paket olarak satılıyor (Agrovech zeytin paketi, 100 dönüme kadar 4.200 TL) — [Çiftlik 365](https://www.ciftlik365.com/agrovech-dron-zeytin-agaci-analizi-paketi)
- Türk akademik literatüründe bulunanlar:
  - Fındık fidanlarında taç hacmi doğrudan ölçümle hesaplanmış; kümülatif verim 411–555 g/bitki (Bahçe dergisi, 2024). Uzaktan algılama değil.
  - Orman LiDAR'ında ağaç boyunda R² 0,875 (SDÜ, 2013).

  — [Bahçe 53 (2024)](https://dergipark.org.tr/tr/download/article-file/4041226); [SDÜ Orman Fak. Dergisi](https://dergipark.org.tr/tr/download/article-file/195828)
- Sakarya'da fındık verimi ortalama dönüm başına yaklaşık 100 kg [ÖZET] — [TRT Haber](https://www.trthaber.com/haber/guncel/findikta-verim-tek-govdeli-agac-sistemiyle-artirilacak-720070.html)

### Inferences
- BeyondAg sayfası fıstığı listeliyor ama Green Atlas'ın kendi sayfası yalnız elma ve bademi adlandırıyor. Fıstık listesi dağıtıcının pazarlama genellemesi olabilir. Türkiye'de fıstık taraması yapıldığına dair kanıt yok.
- orchadOS'un ticari bahçe pazarında farkı araç ya da hız olamaz. Fark olarak şunlar öne sürülebilir:
  - Traktörün giremediği ya da sıralı olmayan geniş aralıklı fıstık, fındık ve zeytin bahçeleri.
  - Kış iskeleti ve budama analizi.
  - Ziraat mühendisi imzalı değerlendirme.
  - Yerel dil ve portal.

  Bunların hiçbiri için talep kanıtı yok.

### Gaps
- Aerobotics, Agerpoint ve Orchard Robotics'in Türkiye'de varlığı ya da pilotu bulunamadı.
- Türk drone ve agtech firmalarının (Doktar, Tarla.io vb.) ağaç sayımı ürünleri araştırılamadı.
- BeyondAg'in kaç bahçe ve hektar taradığı, fiyatı ve müşterileri bilinmiyor. Doğrudan teklif istemek en hızlı veri kaynağı olur.
- "Fındık İHA fotogrametri" ve "Ordu/Giresun uzaktan algılama" sorguları denenmedi.

## 6. Fıstık, fındık ve zeytinde ağaç düzeyinde verim tahmini teknik olarak olgun mu?

### Takeaway
Hayır, henüz değil. Ağaç düzeyinde verim tahmini bademde en olgun hâlinde (R² 0,71–0,77, birkaç çalışma). Antep fıstığı için ağaç düzeyinde verim ve periyodisite modelleyen hakemli bir çalışma bulunamadı. Fıstıkta mobil LiDAR çalışmaları kanopi hacmi ve segmentasyonda kalıyor. Fındıkta yalnız ölçüm doğruluğu çalışmaları var. Taç içinde gizlenen salkımlar ve var yılı/yok yılı döngüsü, hacimden verime tek yıllık bir ilişkiyi güvenilmez kılar.

### Cited Findings
- Badem, mobil zemin aracı (LiDAR ve görüntü): ağaç düzeyinde verimde R² 0,71 [ÖZET] — [ResearchGate (Underwood ve ark.)](https://www.researchgate.net/publication/309545662_Mapping_almond_orchard_canopy_volume_flowers_fruit_and_yield_using_lidar_and_vision_sensors)
- Badem: iki yıllık veride LiDAR'la ölçülen kanopi yaprak hacmi ile verim arasında R² 0,77 [ÖZET] — [eScholarship: Case Study: Almond Yield Prediction](https://escholarship.org/content/qt13f1r2p6/qt13f1r2p6.pdf)
- Badem: UAV çok bantlı görüntü ve CNN ile ağaç başına taze verim. Model "ağaçtan ağaca varyasyonun %96'sını yakaladı" [ÖZET]. Sonuç yüksek; tek bahçeye ve yıla genelleme riski var — [PMC9975588](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC9975588/)
- Badem: drone ile çiçek haritalamaya dayalı erken verim tahmini. Çiçek tespit doğruluğu 0,93, kesinlik 0,81, duyarlılık 0,65 [ÖZET] — [Computers and Electronics in Agriculture (2023)](https://www.sciencedirect.com/science/article/pii/S0168169923004519)
- Antep fıstığı: mobil LiDAR ile ağaç başına kanopi hacmi (2025, arXiv). Ticari bir fıstık bahçesinde taçların %93'ü DBSCAN ile doğru kümelendi; referans drone. Verim değil, yalnız hacim — [arXiv 2506.08061](https://arxiv.org/pdf/2506.08061)
- Fındık: iPhone 13 Pro LiDAR ve fotogrametri ile fındık ağaçlarında doğruluk ve kesinlik çalışması. Ölçüm doğruluğu üzerine, verim üzerine değil — [PMC12473222](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12473222/)
- Fıstıkta periyodisite: bir patent ailesinde "bir yıl çok ürün veren ağacın ertesi yıl çok daha az ürün vermesi beklenir" deniyor ve geçmiş verim, algılanan veriyi yorumlamada önemli girdi sayılıyor — [USPTO 10395355](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/10395355)
- Fresno State'in "Pistachio Predictor" aracı yalnız ilçe düzeyinde hava ve verim verisiyle, yalnız 'Kerman' çeşidi için yapılmış. Mevcut tahminlerin hâlâ üretici görüşmelerine ve saha sayımlarına dayandığı belirtiliyor — [Growing Produce](https://www.growingproduce.com/?p=146725)

### Inferences
- orchadOS'un LiDAR taç ölçümü (çap, boy, hacim) teknik olarak literatürle uyumlu ve olgun bir ara ürün. Fıstıkta "ağaç düzeyinde verim tahmini" vaadi ise bugün kanıtlanmış değil. Satılırsa çok yıllı hasat verisiyle kalibrasyon gerekir; ilk yıllarda bir araştırma ürünü olarak konumlanmalı. Bu, `docs/lidar-olcumleri.md`'nin "araştırma" etiketiyle tutarlı.
- Var yılı/yok yılı yüzünden tek yıllık kanopi hacmi verimi açıklamaz. Ağaç başına geçmiş verim kaydı (envanter ve kimlik) burada asıl değerli varlık olabilir. orchadOS'un ağaç kimliği ve zaman serisi altyapısı, uzun vadede verim modelinin önkoşulu.

### Gaps
- Antep fıstığında ağaç düzeyinde verim tahmini yapan hakemli bir çalışma bulunamadı.
- Zeytinde ağaç düzeyinde verim tahmini literatürü (İspanya'da çok olmalı) araştırılamadı.
- Kanopi içinde gizlenen meyve ve salkım oranını ölçen çalışmalar bu turda bulunamadı.
