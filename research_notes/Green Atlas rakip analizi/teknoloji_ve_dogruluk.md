# Green Atlas Cartographer: teknoloji, çıktılar, doğruluk kanıtı ve sınırlar

Araştırma tarihi: 23 Kasım 2026. Kaynak türleri şöyle işaretlendi:
- **[Satıcı]**: Green Atlas'ın ya da bayisinin (Innov8.Ag) beyanı.
- **[Hakemli]**: hakemli yayın. Tam metne erişilemediyse yalnız özete dayanır, bu da belirtildi.
- **[ÖZET]**: rakam yalnız arama motoru özetinden alındı; sayfa açılıp doğrulanamadı.

Erişim sorunları: ScienceDirect ve ASHS (HortTechnology) sayfaları 403 döndürdü. WSU Tree Fruit sitesi Kasım 2026'da "geçici olarak kullanılamıyor" sayfasına yönlendiriyor. Bu yüzden 2021 elma makalesinin ve WSU 2025/2026 değerlendirmesinin sayısal sonuçları doğrudan okunamadı.

## 1. Donanım: sensörler, aydınlatma, montaj, hız, enerji, maliyet

### Takeaway
Cartographer, ATV ya da side-by-side araca takılan modüler bir sensör kafası. İçinde büyük sensörlü yüksek hızlı RGB kameralar, her kamerayla eşzamanlı güçlü strob flaşlar, LiDAR (bağımsız kaynakta "2D-LiDAR") ve GPS var. Satıcıya göre çift taraflı taramada 20 km/s, tek taraflı taramada 45–50 km/s hıza çıkıyor ve batarya 10 saatten uzun gidiyor. Sensör modelleri, ağırlık ve fiyat hiçbir kaynakta yayımlanmamış. Satış modeli hizmet sağlayıcı ağı ya da büyük çiftliklere sezonluk kiralama.

### Cited Findings
- **Kameralar [Satıcı]:** Resmi sayfa yalnızca "Large sensor, high speed and high resolution cameras" diyor ve meyve, çiçek ve tomurcuğu bu kameraların yakaladığını yazıyor. Kamera sayısı, çözünürlük ve kare hızı verilmiyor. — [greenatlas.com/cartographer](https://www.greenatlas.com/cartographer/)
- **Kare hızı [Satıcı, bayi]:** ABD bayisi Innov8.Ag saniyede en fazla 10 yüksek çözünürlüklü görüntü yazıyor. — [Innov8.Ag Green Atlas sayfası](https://www.innov8.ag/green-atlas-cartographer)
- **LiDAR [Satıcı]:** Resmi sayfa "Next-generation LiDAR" ifadesini kullanıyor, ağaç başına "millions of points per tree" diyor. Bayi saniyede 300.000 LiDAR noktası beyan ediyor. Model adı yok. — [greenatlas.com/cartographer](https://www.greenatlas.com/cartographer/); [Innov8.Ag](https://www.innov8.ag/green-atlas-cartographer)
- **LiDAR türü [bağımsız, ÖZET]:** WSU Smart Orchard sayfası Cartographer'ı "2D-LiDAR, high resolution RGB cameras with strobe lights, and GPS" taşıyan ticari bir platform olarak tanımlıyor. Sayfa 403 döndüğü için bu bilgi yalnız arama özetinden alındı. — [WSU Smart Apple Orchard](https://smartorchard.wsu.edu/?p=1015)
- **Konumlama [Satıcı]:** Resmi sayfada her görüntünün konumu "GPS locating" ile etiketleniyor. RTK, GNSS/INS ya da IMU hiçbir yerde açıkça geçmiyor. Patent istemlerinde de yalnızca "means for determining its location" ve bağımlı istemde GPS var. — [greenatlas.com/cartographer](https://www.greenatlas.com/cartographer/); [US12393994B2](https://patents.google.com/patent/US12393994)
- **Aydınlatma, gece taraması [Satıcı]:** "Powerful Lighting" gölgede, taç altında, güneşe karşı ve gece çalışıyor; satıcıya göre "outshines the sun". Bayi aydınlatmayı "patented strobe lighting" olarak tanımlıyor. — [greenatlas.com/cartographer](https://www.greenatlas.com/cartographer/); [Innov8.Ag](https://www.innov8.ag/green-atlas-cartographer)
- **Strob enerji eşiği [Patent]:** Patentin 1. istemine göre her kamera bir stroboskopik ışık kaynağıyla eşleniyor. Cihaz 20 km/s'ten hızlı hareket ediyor ve ışık çıkışı 2 ft (yaklaşık 61 cm) mesafede 1,2×10⁻⁴ J/cm²'yi aşıyor. Özette bu eşik 6×10⁻⁵ J/cm². — [US12393994B2](https://patents.google.com/patent/US12393994)
- **Montaj [Satıcı]:** Sistem "a variety of base ATVs" için modüler ve yapılandırılabilir. Üç konfigürasyon var: "Most Crops", "Low Crops" ve "Overhead" (pergola). Bayi SxS, ATV ve otonom Burro robotu üzerinde kullanımı da sayıyor. Traktör ya da ute (pikap) montajı resmi sayfada geçmiyor. — [greenatlas.com/cartographer](https://www.greenatlas.com/cartographer/); [Innov8.Ag](https://www.innov8.ag/green-atlas-cartographer)
- **Elektrikli ATV, çift taraflı tarama (2024):** Avustralya basını cihazı elektrikli bir ATV üzerinde kamera, tarayıcı, strob aydınlatma ve GPS olarak tanımlıyor. Bu habere göre cihaz sıra boyunca "up to 10 km/h" hızla ilerliyor, sıranın iki tarafını birden kaydediyor ve doğru meyve sayımı için manuel kalibre ediliyor. — [Country News, 4 Ocak 2024](https://www.countrynews.com.au/horticulture/counting-the-future-benefits-for-orchards)
- **Hız ve alan kapasitesi [Satıcı]:**
  - Telli (trellis) bahçe, 4 m sıra arası, ağacın iki yüzü: 20 km/s (15 mph), yaklaşık 6 ha/saat.
  - Tek yüz, 7,25 m sıra arası (badem sanitasyonu örneği): 45 km/s (28 mph), yaklaşık 50 ha/saat.
  - Aynı sayfanın metni ise "20km/h in apples to 50km/h in almonds" diyor; tablodaki 45 km/s ile çelişiyor.

  — [greenatlas.com/cartographer](https://www.greenatlas.com/cartographer/)
- **Hız beyanlarındaki çelişki:** Bayi "15 acres/hour in orchards, faster in tree nuts" diyor ve görsel altyazısında 20 mph veriyor. Bu değer resmi sayfadaki 20 km/s ile tutarsız, 2024 basınındaki 10 km/s ile de farklı. — [Innov8.Ag](https://www.innov8.ag/green-atlas-cartographer); [Country News](https://www.countrynews.com.au/horticulture/counting-the-future-benefits-for-orchards)
- **Batarya [Satıcı]:** "more than 10 hours". Ağırlık, IP sınıfı ve toz dayanımı belirtilmiyor. — [greenatlas.com/cartographer](https://www.greenatlas.com/cartographer/)
- **Desteklenen dikim mimarileri [Satıcı]:** Formal 2D ve 2½D terbiye sistemleri, "3D untrained trees", V-trellis, I-trellis ve overhead planar (pergola). Sayfa ayrıca "patented imaging technology" ile farklı sıra aralıklarının desteklendiğini söylüyor. — [greenatlas.com/cartographer](https://www.greenatlas.com/cartographer/)
- **Fiyat ve ticari model [Satıcı]:** Resmi sayfada fiyat yok. Hizmet sağlayıcı ağı üzerinden hizmet veriliyor, büyük üreticilere "direct-to-farm lease" seçeneği var. Bayi tarafında sermaye alımı olmayan sezonluk bir kiralama söz konusu. Kiraya tarayıcı, devreye alma ve eğitim, kalibrasyon, uç donanım, platform erişimi, raporlar ve destek dahil; fiyat için "Contact for pricing" deniyor. — [greenatlas.com/cartographer](https://www.greenatlas.com/cartographer/); [Innov8.Ag](https://www.innov8.ag/green-atlas-cartographer)
- **Filo büyüklüğü [ÖZET]:** Bir Avustralya ticari yayınına göre Avustralya, Yeni Zelanda, Avrupa, ABD ve Güney Amerika'da yaklaşık 30 Cartographer çalışıyor. Yayının tarihi doğrulanamadı. — [Country News / Kyabram Free Press araması](https://kyfreepress.com.au/horticulture/counting-the-future-benefits-for-orchards)
- **Coğrafya [Satıcı]:** Hakkında sayfası hizmet sağlayıcıların Yeni Zelanda, Avustralya, ABD, Şili, Brezilya, Fransa, İtalya, Japonya ve **Türkiye**'de faaliyet gösterdiğini söylüyor. Ana sayfadaki sağlayıcı listesinde Türkiye'ye özgü bir firma adı görülmedi. Listedeki firmalar: fruitionhort, fruit.help, aerovines, innov8.ag, dropcopter, bigfrut.cl, kolecti, tcsd.fr, innova-tech-agro, nihon-agri. — [greenatlas.com/about](https://www.greenatlas.com/about/); [greenatlas.com](https://www.greenatlas.com)

### Inferences
- "2D-LiDAR" bilgisi ile 300 bin nokta/s değeri birlikte düşünülünce, Cartographer'ın dikey düzlemde tarayan tek hatlı (pushbroom) bir LiDAR kullandığı ve 3B bulutu araç hareketiyle ve GPS'le kurduğu anlaşılıyor. ACFR'nin eski platformları da (Shrimp ve Mantis) bu mimarideydi. Bu bir çıkarım; model doğrulanmadı.
- RTK GNSS'in açıkça anılmaması iki şeyden birini düşündürüyor: ağaç düzeyinde kimlik GNSS'ten çok LiDAR tabanlı ağaç tanımaya dayanıyor olabilir (bkz. Underwood 2015), ya da RTK var ama pazarlamada öne çıkarılmıyor.
- Strob ve büyük sensörlü global shutter kamera ikilisi, 20–50 km/s hızda hareket bulanıklığını önlemek için kurulmuş. Gece ve güneşe karşı tarama yeteneği bu aydınlatmadan geliyor. 360° panorama kamera ile gün ışığında çalışan orchadOS kitinin en büyük donanım farkı burada. Antep fıstığında meyve salkımları küçük ve yaprak içinde olduğundan, yakın mesafeli flaşlı görüntüleme sayım doğruluğunu belirleyen bir etken olabilir.
- Hız farkı büyük. Cartographer 6–50 ha/saat beyan ediyor; geniş sıra aralıklı ve tek yüz taranan bahçelerde hız ve kapasite en yüksek düzeye çıkıyor. Antep fıstığı bahçeleri de çoğunlukla geniş aralıklı ve terbiye edilmemiş.

### Gaps
- Kamera ve LiDAR'ın marka ve modeli, kamera sayısı, çözünürlük, LiDAR menzili ve hat sayısı: hiçbir kaynakta yok.
- Ağırlık, IP sınıfı, toz ve titreşim dayanımı, çalışma sıcaklığı: bilgi yok.
- RTK, INS ya da IMU kullanımı doğrulanamadı.
- Satın alma ve kiralama fiyatı ile hektar başı hizmet bedeli: yayımlanmamış.
- Türkiye'deki hizmet sağlayıcının adı bulunamadı. Ayrı bir araştırma gerektiriyor.

## 2. Yazılım ve çıktılar: sayımlar, verim, meyve boyu, taç geometrisi, haritalar, ağaç kimliği, teslimat

### Takeaway
"Detail Driven" adlı web platformu tomurcuk, çiçek, meyvecik ve meyve sayımı, meyve boyu dağılımı, meyve rengi, taç geometrisi (boy, alan ya da hacim, yoğunluk) ve bunlardan türetilen yönetim ve uygulama bölgelerini sunuyor. Görünümler orchard, block, tree ve geometry düzeyinde. Satıcıya göre veri genellikle ertesi sabah hazır. Çıktılar GeoPDF, GeoJSON ve SHP ile değişken oranlı ekipmana gidiyor. Verim tahmini saha sayımıyla kalibre edilip denetleniyor.

### Cited Findings
- **Sayımlar [Satıcı]:** "quick and accurate mapping of buds, flowers, fruits and other phenological stages across your entire orchard". Meyve sayım tahminleri saha sayımlarına göre "typically within 5%". — [greenatlas.com/detail-driven](https://www.greenatlas.com/detail-driven/)
- **Taç ölçümleri [Satıcı]:** LiDAR ile "tree height, canopy area/volume and canopy density" ölçülüyor. Gözeneklilik (porosity) ayrıca geçmiyor. — [greenatlas.com/detail-driven](https://www.greenatlas.com/detail-driven/)
- **Kullanım alanları [Satıcı]:** Verim ve pack-out tahmini, meyve boyu dağılımı, taç geometrisi, meyve rengi, ürün kaybı, eksik ağaçlar, zararlı ve hastalık, yabancı ot, altyapı arızaları. Ayrıca "precision pruning" ve Cartographer güdümlü "precision root pruning". — [greenatlas.com/applications](https://www.greenatlas.com/applications/)
- **Fenoloji [Satıcı]:** "Cartographer can detect fruit from the early fruitlet stage up to maturity". Elmada meyvecik 25 mm'den, kirazda 10 mm'nin altından itibaren taranıyor. Kapsam "From pre-flowering, through to mature fruit, and between seasons with sanitation". — [greenatlas.com/applications](https://www.greenatlas.com/applications/)
- **Yeni ürün süresi [Satıcı]:** Yeni bir ürün ya da fenolojik dönem için kaliteli veri "within 2-3 weeks of scanning for the first time" üretiliyor; Detail Driven sayfası "as little as 2 weeks" diyor. — [greenatlas.com/applications](https://www.greenatlas.com/applications/); [greenatlas.com/detail-driven](https://www.greenatlas.com/detail-driven/)
- **Kalibrasyon ve denetim [Satıcı]:** Doğruluk, saha sayımlarının Cartographer verisiyle karşılaştırıldığı "standard calibration and auditing process" ile kontrol ediliyor. Müşterinin kaç ağaç sayması gerektiği belirtilmemiş. Bayi kiralama paketinde "calibration" kalemini sayıyor. — [greenatlas.com/detail-driven](https://www.greenatlas.com/detail-driven/); [Innov8.Ag](https://www.innov8.ag/green-atlas-cartographer)
- **Haritalar [Satıcı]:** Blok değişkenliği için yönetim bölgeleri ve ilaçlama ile budama için uygulama bölgeleri üretiliyor. Seyreltme programının etkinliği blok düzeyinde görülebiliyor. GPS'li haritalar saha ekibine dağıtılıyor. — [greenatlas.com/detail-driven](https://www.greenatlas.com/detail-driven/)
- **Görünümler [Satıcı]:** Tree View ve Geometry View tek ağaç ayrıntısı, Orchard View ve Block View blok performansı ve verim düzgünlüğü gösteriyor. Yıllar arası karşılaştırma yapılabiliyor; örneğin bir sonraki yıl seyreltmeyi uyarlamak için. — [greenatlas.com/detail-driven](https://www.greenatlas.com/detail-driven/)
- **Teslimat ve biçimler [Satıcı]:**
  - Veri tipik olarak ertesi sabah hazır; bazı sağlayıcılar aynı gün teslim ediyor.
  - Çıktılar: interaktif web görüntüleyici, ham veri dosyaları, GeoPDF (çevrimdışı, gerçek zamanlı GPS konumu gösterir), otomatik agronomik raporlar, CBS entegrasyonu ve değişken oranlı ekipman için bölge haritaları.
  - Bayi GeoJSON ve SHP biçimlerini sayıyor; bunlar değişken oranlı ilaçlama, seyreltme, budama ve gübre ekipmanı için.

  — [greenatlas.com/cartographer](https://www.greenatlas.com/cartographer/); [Innov8.Ag](https://www.innov8.ag/green-atlas-cartographer)
- **İşleme yeri [Satıcı, çelişkili]:** Resmi sayfa yalnızca "custom processing system" diyor. Bayi "edge computing onsite, no cloud upload" yazıyor, yine de "Detail Driven web platform" erişimi sunuyor. — [greenatlas.com/cartographer](https://www.greenatlas.com/cartographer/); [Innov8.Ag](https://www.innov8.ag/green-atlas-cartographer)
- **Entegrasyon [Satıcı]:** "Open formats" ile başka bahçe yönetim sistemlerine aktarım yapılabiliyor; belirli bir entegrasyon adı verilmiyor. — [greenatlas.com/detail-driven](https://www.greenatlas.com/detail-driven/)
- **Meyve boyu ve rengi [Hakemli]:** Şeftali ve nektarinde meyve çapı tahmininde yüzde standart hata %10'un altında, RMSE 5 mm'nin altında ve başlangıç kalibrasyonu gerekmiyor [ÖZET]. Renk için hue açısı en iyi tahmin edilen öznitelik; bu çalışmadan 0–1 ölçekli bir "Colour Development Index" (CDI) türetilmiş. — [Islam vd. 2022, HortTechnology 32(6), DOAJ kaydı](https://doaj.org/article/a76abca140764a10953cead114ed818c); [Scalisi vd. 2022, Horticulturae](https://doi.org/10.3390/horticulturae8050459)
- **Termal indisler (araştırma):** Bir nektarin bahçesinde taç termal indislerini ölçen ve haritalayan yer platformu çalışması (Acta Hortic. 2023). Bu, standart ticari çıktı değil, araştırma kullanımı. — [greenatlas.com/publications](https://www.greenatlas.com/publications/)

### Inferences
- Ağaç düzeyinde kimlik (Tree View) ve yıllar arası karşılaştırma ürün özelliği olarak sunuluyor. Ancak aynı ağacın mevsimler arasında nasıl eşleştirildiği (RTK konumu mu, LiDAR tabanlı ağaç tanıma mı) ürün sayfalarında açıklanmıyor. Kurucuların 2015 tarihli ağaç tanıma çalışması (bölüm 3) bunun teknik temelini oluşturuyor olabilir.
- Ürün, "sayım + geometri + bölge haritası" üçlüsüyle mahsul yükü yönetimine (seyreltme, budama, ilaçlama) odaklı. Uzman değerlendirmesi, bağımsız denetim raporu ya da hastalık ve zararlı için uzman doğrulaması gibi hizmet katmanları ana mesajda yok. orchadOS'un "bağımsız denetim" konumlanması bu boşluğa denk geliyor.
- "Ertesi sabah" teslimat ve uç işleme, sahada büyük hacimli görüntünün buluta taşınmadığını düşündürüyor. orchadOS'ta hat işleme istasyonunda ya da bulutta çalışıyor ve uzman incelemesi ekleniyor; teslim süresi karşılaştırmasında bu fark açıkça belirtilmeli.

### Gaps
- Portalın veri saklama süresi, API'si ve kullanıcı rolleri: bilgi yok.
- Ham veri dosyalarının biçimi (görüntü, nokta bulutu, CSV?): belirtilmemiş.
- Kalibrasyon için gereken saha sayımı miktarı (ağaç sayısı, sıklık): yayımlanmamış.

## 3. Bilimsel temel ve doğruluk kanıtı (kurucular, ACFR ve Agriculture Victoria)

### Takeaway
Kurucular James Underwood, Steve Scheding ve Peter Morton, Sydney Üniversitesi ACFR'den geliyor; ticari yayınlarda kuruluş yılı 2018 olarak geçiyor [ÖZET]. ACFR döneminde LiDAR ve görüntüyle badem, mango ve elma haritalama yöntemleri geliştirdiler. Bu çalışmalar şunları raporladı: bademde LiDAR taç hacmi ile verim arasında R²=0.77 [ÖZET], mangoda kalibrasyonsuz ağaç başı %1,36 sayım hatası, elmada sayım r²=0.826, bademde ağaç tanımada 1 yıl arayla %98,2 doğruluk. Ticari Cartographer'ın bağımsız doğrulaması büyük ölçüde Agriculture Victoria'dan (Tatura SmartFarm, Scalisi ve Goodwin) geliyor. Bu çalışmaların bir kısmında Green Atlas kurucuları ortak yazar; dolayısıyla tamamen bağımsız sayılmazlar. Elmada, armutta ve sert çekirdeklilerde sayım doğruluğu %90'ın üstünde, hata %5–6,5 bandında.

### Cited Findings
**ACFR dönemi (kurucuların akademik çalışmaları)**
- **Badem: taç hacmi, çiçek, meyve ve verim [Hakemli, ÖZET].** Underwood, Hung, Whelan ve Sukkarieh (2016), Comput. Electron. Agric. 130:83–96. Mobil yer robotu LiDAR ve kamera taşıyor. LiDAR taç hacmi verimle en güçlü doğrusal ilişkiyi veriyor (R²=0.77; 2 yılda 39 ağaç). El kamerasıyla meyve yoğunluğu R²=0.71. Çiçek ve meyve yoğunluğu görüntü sınıflandırmayla, verim tek ağaç hasat ağırlığıyla karşılaştırılıyor. — [dblp kaydı](https://dblp.uni-trier.de/rec/journals/cea/UnderwoodHWS16.html); [DOI 10.1016/j.compag.2016.09.014](https://doi.org/10.1016/j.compag.2016.09.014)
- **Badem: LiDAR ile ağaç tanıma ve platform konumlama [Hakemli, özet düzeyi].** Underwood, Jagbrant, Nieto ve Sukkarieh (2015), J. Field Robotics, DOI 10.1002/rob.21607. Taramalar gizli yarı-Markov modeliyle tek tek ağaçlara bölünüyor, sonraki taramalar bahçe haritasıyla eşleniyor. Deneme Victoria'da 2,3 ha'lık bir badem bahçesinde, 16 ay boyunca yapıldı: toplam 17,5 ha tarandı, robot 26 km yol aldı. Bir yıl arayla alınan veri setlerinde tanıma ve konumlama doğruluğu %98,2. — [Bohrium özeti](https://www.bohrium.com/paper-details/lidar-based-tree-recognition-and-platform-localization-in-orchards/814627002182008832-2523); [zendy DOI sayfası](https://zendy.io/title/10.1002/rob.21607)
- **Mango: çok görüşlü geometri [Hakemli].** Stein, Bargoti ve Underwood (2016), Sensors 16(11):1915. Meyveler Faster R-CNN ile algılanıyor, izlenip 3B'de üçgenleniyor. LiDAR her ağaç tacı için otomatik görüntü maskesi üretiyor ve meyveyi doğru ağaca atıyor. Bundaberg'de 522 ağaç ve 71.609 mango tarandı, 16 ağaç elle sayıldı. Çok görüşlü yöntem saha kalibrasyonu olmadan ağaç başına %1,36 hata verdi; tek ve çift görüşlü yöntemler ancak kalibrasyonla isabetli. — [DOI 10.3390/s16111915](https://doi.org/10.3390/s16111915); [PMC5134574](https://pmc.ncbi.nlm.nih.gov/articles/PMC5134574)
- **Elma: görüntü bölütleme [Hakemli, arXiv sürümü].** Bargoti ve Underwood (2017), J. Field Robotics 34(6):1039–1060. MLP ve CNN ile piksel bölütleme yapılıyor, ardından Watershed ya da Circular Hough ile sayılıyor. CNN'in piksel F1 değeri 0.791, sayım ile elle sayım arasında r²=0.826. Veriler Melbourne yakınında ticari bir elma bahçesinde, UGV üzerindeki görünür ışık kamerasıyla toplandı. — [arXiv 1610.08120](https://arxiv.org/abs/1610.08120v1); [researchr kaydı](https://researchr.org/publication/BargotiU17-0/bibtex)
- **Ağaç yapısı ve iskelet (ACFR, Westling).** Westling, Underwood ve Bryson (2020/2021), "Graph-based methods for analyzing orchard tree structure using noisy point cloud data". Düşük kaliteli el ya da mobil LiDAR verisiyle ağaç konumlama ve bölütleme yapılıyor (F1 0.774, v-measure 0.915). Gövde ve dal (yapısal kısım) sınıflandırması zayıf: ortalama F1 0.490. Aynı grubun LiDAR'la budama önerisi (arXiv 2102.03700) ve avokadoda ışık yakalama modellemesi (arXiv 1806.01118) çalışmaları da var. — [arXiv 2009.13727](https://arxiv.org/abs/2009.13727v2); [arXiv 1806.01118](https://arxiv.org/pdf/1806.01118)

**Ticari Cartographer doğrulamaları (çoğu Agriculture Victoria, Tatura ve Mildura SmartFarm)**
- **Elma, 2021 [Hakemli].** Scalisi, McClymont, Underwood, Morton, Scheding ve Goodwin (2021), Comput. Electron. Agric. 191:106519. Çalışma farklı anaç ve sıra yönlerinde çiçek salkımı ve meyve sayısı, verim, ağaç geometrisi ve ışık yakalamanın güvenilirliğini inceliyor. Özet ve tablolar okunamadı (403). Agriculture Victoria'ya ait bir yazıya göre 'ANABP 01' (Bravo) elmasında çiçek sayısı, meyve sayısı ve verim %5'in altında hatayla tahmin edildi [ÖZET]. Bu rakamın 2021 makalesinden geldiği doğrulanamadı. — [researchr kaydı](https://researchr.org/publication/ScalisiMUMSG21); [DOI 10.1016/j.compag.2021.106519](https://doi.org/10.1016/j.compag.2021.106519)
- **Sert çekirdekliler, 2022 [Hakemli, ÖZET].** Islam vd. (2022), HortTechnology 32(6):510. Şeftali, nektarin ve diğer sert çekirdeklilerde, farklı terbiye sistemlerinde sayım doğruluğu ≥%90; 2D sistemlerde biraz daha yüksek. Çap tahmininde %SE <%10 ve RMSE <5 mm, kalibrasyonsuz. — [DOAJ kaydı](https://doaj.org/article/a76abca140764a10953cead114ed818c)
- **Bayi özeti [Satıcı]:** "Peer-reviewed fruit count prediction errors under 6.5%, with a best standard error of 2.2%". Doğrulama yeri Agriculture Victoria Tatura SmartFarm, yayın yerleri Acta Horticulturae ve Scientia Horticulturae. — [Innov8.Ag](https://www.innov8.ag/green-atlas-cartographer)
- **Armut [Hakemli, sonuç okunamadı].** Scalisi vd. (2024), Scientia Horticulturae 112737: farklı mimarideki armut ağaçlarında taç geometrisi, meyve sayısı ve kabuk rengi. Ayrıca Acta Hortic. 1403.20 (2024): armutta blok ortalaması meyve boyu, mekânsal değişkenlik ve sınıflandırma. — [greenatlas.com/publications](https://www.greenatlas.com/publications/)
- **Elma ve armut, ticari bahçeler [Hakemli, Acta Hortic. 1360.25, 2023].** Goulburn Valley'de üç ticari elma ve armut sahasında, 2021–2022 sezonunda bahçeye özgü ilişkiler incelendi: ağaç geometrisi, meyve sayısı, kümelenme, boy ve renk. — [ISHS 1360_25](https://ishs.org/ishs-article/1360_25/)
- **Işık yakalama [Hakemli, Acta Hortic. 1395.11, 2024]:** Yumuşak çekirdekli ve sert çekirdeklilerde taç radyasyon yakalaması ile LiDAR'dan türetilen geometri öznitelikleri arasındaki ilişki. — [greenatlas.com/publications](https://www.greenatlas.com/publications/)
- **Avokado [Hakemli, Acta Hortic. 1395.35, 2024]:** McCauley, Patel ve Stefanelli, Cartographer ile avokado ağaçlarındaki fizyolojik değişimleri ve yönetim zamanlamasını inceledi. — [greenatlas.com/publications](https://www.greenatlas.com/publications/)
- **WSU (ABD, bağımsız) [ÖZET].** Bhalekar, Munguia, Sallato ve Khot, "Green Atlas Cartographer for Precision Crop Load Monitoring", Fruit Matters / WSU Tree Fruit (2025–2026). Arama özetine göre Mattawa ve Zillah'da (WA) yapılan denemelerde Cartographer, ana gelişim evrelerinde yüksek verimli mahsul yükü değerlendirmesi sağlıyor ve "estimation accuracy improving as the season progresses", yani doğruluk sezon ilerledikçe artıyor. Sayısal sonuçlar okunamadı; site Kasım 2026'da kapalı. — [WSU Tree Fruit](https://treefruit.wsu.edu/article/green-atlas-cartographer-for-precision-crop-load-monitoring/); [WSU Smart Orchard](https://smartorchard.wsu.edu/?p=1015)

### Inferences
- ACFR çalışmalarındaki en önemli yöntemsel ders, ağaç başına doğru sayımın "çok görüş + 3B izleme + LiDAR maskesi" ile kalibrasyonsuz yapılabildiği (mango, %1,36). Tek görüşlü sayım ise kalibrasyon gerektiriyor. Ticari üründe "standard calibration and auditing" vurgusu, pratikte bahçe başına saha sayımıyla kalibrasyon yapıldığını gösteriyor. Ham algılama çoğu durumda tek başına yeterli değil.
- Ticari doğrulamanın neredeyse tamamı tek bir kurum grubundan (Agriculture Victoria, Goodwin ve Scalisi) ve kurucuların ortak yazarlığıyla yayımlandı. Ayrıca çoğu Acta Horticulturae'de; bu bildiri kitabı, dergi hakemliğine göre daha hafif bir süreç. WSU raporu tek tam bağımsız kaynak, o da yayın değil, yayım (extension) yazısı.
- Doğruluk rakamları blok ya da ağaç ortalaması düzeyinde. Bir kullanıcının bunları "her ağaç için %5" diye okuması yanıltıcı olur: makaleler çoğu kez ortalama düzeyde yüzde hata, standart hata ya da R² veriyor.

### Gaps
- 2021 elma makalesinin R², RMSE ve hata tabloları; 2024 armut makalesinin sayısal sonuçları; WSU raporunun sayıları: tam metinlere erişilemedi.
- Kuruluş yılının (2018) ve kurucu listesinin resmi doğrulaması: Hakkında sayfasında kurucu adı yok; bilgi yalnız arama özetinden.
- Hort Innovation'ın Green Atlas'a özgü bir nihai raporu bulunamadı. ST15012 ve ST19001 (çok ölçekli izleme) UNE liderliğinde yürüdü ve Green Atlas'la doğrudan bağı görülmedi. — [ST19001 sayfası](https://www.horticulture.com.au/growers/help-your-business-grow/research-reports-publications-fact-sheets-and-more/st19001/)

## 4. Sert kabuklu meyveler: badem, ceviz, Antep fıstığı, fındık; yapraksız dönem ve budama

### Takeaway
Green Atlas, Antep fıstığı ve ceviz için "detailed analytics" sunduğunu söylüyor, ancak bu ürünler için hiçbir yayımlanmış doğruluk verisi bulunamadı. Bademde iki kanıt var: ACFR'nin 2016 çalışması (taç hacmi ile verim arasında R²=0.77 [ÖZET]) ve Mildura'da çiçek sayımından verim tahmini (Acta Hortic. 2024; özette sayı yok). Fındık listede yok. Yapraksız kış taraması ya da dal iskeleti çıkarımı ürün özelliği olarak tanımlanmamış. Ürün budamayı taç geometrisi ve bölge haritalarıyla ele alıyor.

### Cited Findings
- **Ürün listesi [Satıcı]:** "Currently we deliver detailed analytics for:" başlığı altında Almonds, Apples, Avocados, Cherries, Citrus, Wine Grapes, Table Grapes, Kiwifruit, Macadamia, Pears, Stone-fruit, Mangos, **Pistachios**, **Walnuts** ve "And more ..." altında Plums. Fındık listede yok. — [greenatlas.com/applications](https://www.greenatlas.com/applications/)
- **Badem sanitasyonu [Satıcı]:** Hız tablosundaki tek yüz ve 7,25 m sıra arası örneği "almond sanitation". Uygulamalar sayfası "between seasons with sanitation" diyor; yani hasat sonrası ağaçta kalan mumya meyvelerin tespiti. Nut ürünleri için sayısal doğruluk verilmiyor. — [greenatlas.com/cartographer](https://www.greenatlas.com/cartographer/); [greenatlas.com/applications](https://www.greenatlas.com/applications/)
- **Badem çiçek sayımından verim [Hakemli, sayı yok].** Coetzee, Scalisi, Underwood, Morton, Scheding ve Goodwin (2024), Acta Hortic. 1395.36, s. 275–282. Deneme Mildura SmartFarm'daki yüksek yoğunluklu badem dikiminde, 36 çeşit × anaç × sıklık kombinasyonunda yapıldı. Cartographer'ın çiçek sayısının mekânsal dağılımını tahmin etmesi "validated" olarak nitelendiriliyor. Tahmin edilen sayımlar elle sayımla karşılaştırılmış ve ölçülen verimle ilişkilendirilmiş, ama özette R² ya da hata verilmiyor. Çalışmanın amacı azot yönetimi için erken verim tahmini. — [ISHS 1395_36](https://ishs.org/ishs-article/1395_36/)
- **Badem, ACFR 2016 [Hakemli, ÖZET]:** Taç hacmi ile verim arasında R²=0.77, el kamerasıyla meyve yoğunluğu R²=0.71. Ayrıntılar bölüm 3'te. — [DOI 10.1016/j.compag.2016.09.014](https://doi.org/10.1016/j.compag.2016.09.014)
- **Badem ağaç tanıma [Hakemli]:** 16 aylık izleme, 1 yıl arayla %98,2 tanıma (bölüm 3). Bu sonuç mevsimler arası aynı ağacı yeniden bulmanın bademde LiDAR'la mümkün olduğunu gösteriyor. — [DOI 10.1002/rob.21607](https://zendy.io/title/10.1002/rob.21607)
- **Budama [Satıcı]:** "Tree Geometry" kullanım alanı "precision pruning" ve ayrıca "precision root pruning" içeriyor. Uygulama bölgeleri ilaçlama ve budama kararlarına yön veriyor. Yapraksız (dormant) tarama ya da dal ve iskelet ölçümü ürün sayfalarında geçmiyor. — [greenatlas.com/applications](https://www.greenatlas.com/applications/); [greenatlas.com/detail-driven](https://www.greenatlas.com/detail-driven/)
- **İskelet çıkarımı (akademik, ürün değil):** ACFR'de Westling vd., gürültülü LiDAR'da gövde ve dal sınıflandırmasının zor olduğunu raporluyor (ortalama F1 0.490). — [arXiv 2009.13727](https://arxiv.org/abs/2009.13727v2)
- **Nut ürünlerine özgü sonuç yok [ÖZET]:** Arama, Cartographer'a ait Antep fıstığı ya da ceviz sonucu bulamadı; mevcut "%5" beyanları elma, kiraz ve benzeri meyve denemelerinden geliyor. — [Innov8.Ag](https://www.innov8.ag/green-atlas-cartographer); [greenatlas.com/applications](https://www.greenatlas.com/applications/)

### Inferences
- Antep fıstığında meyve salkımları küçük, yeşil ve yaprak arasında. Periyodisite (var yılı / yok yılı) güçlü, ağaçlar çoğunlukla terbiyesiz ve 3B (Antep tipi). Green Atlas'ın kanıt tabanı ise telli ve 2D sistemlerde en güçlü; sert çekirdeklilerde 2D sistemler daha iyi sonuç veriyor. Dolayısıyla Antep fıstığı için doğruluğun kanıtlanmamış olduğu açıkça söylenebilir.
- Bademdeki en güçlü bulgu, verimin çiçek ya da meyve sayımından çok LiDAR taç hacmiyle açıklanması (R²=0.77). Antep fıstığında da taç hacmi ve büyüklük sınıfı (orchadOS İP16) kalibrasyonsuz ve ucuz bir verim göstergesi olabilir. Rakibin kanıtı bu yaklaşımı destekliyor.
- Kış iskeleti ve budama analizi (orchadOS `lidar skeleton` ve `pruning`) Green Atlas'ın ürün olarak sunmadığı bir alan. Akademik olarak da zor (F1 0.49). Hem farklılaşma fırsatı hem de doğruluk riski taşıyor.

### Gaps
- Antep fıstığı ve ceviz için sayım ya da verim doğruluğu, kullanılan fenolojik dönem ve gereken kalibrasyon: hiçbir kaynakta yok.
- Mildura badem çalışmasının sayısal sonuçları: tam metin okunamadı.
- Kaliforniya veya Türkiye'de nut bahçelerinde ticari Cartographer kullanımı: belge bulunamadı.

## 5. Bilinen sınırlamalar

### Takeaway
Kaynaklar şu sınırlamaları gösteriyor: doğruluk büyük ölçüde bahçeye özgü saha sayımı kalibrasyonuna dayanıyor; erken dönemde doğruluk daha düşük, sezon ilerledikçe artıyor; doğruluk 2D telli sistemlerde 3D sistemlere göre daha iyi; yeni ürün ya da dönem için 2–3 hafta model süresi gerekiyor; ağaç yapısı çıkarımı zayıf. Toz, engebeli arazi, düzensiz dikim ve GNSS kesintisi için hiçbir kaynakta açık değerlendirme yok.

### Cited Findings
- **Kalibrasyon bağımlılığı:**
  - Doğruluk "standard calibration and auditing process" ile sağlanıyor. — [greenatlas.com/detail-driven](https://www.greenatlas.com/detail-driven/)
  - 2024 basınına göre cihaz doğru meyve sayımı için "manually calibrated". — [Country News 2024](https://www.countrynews.com.au/horticulture/counting-the-future-benefits-for-orchards)
  - Kiralama paketinde kalibrasyon ayrı bir hizmet kalemi. — [Innov8.Ag](https://www.innov8.ag/green-atlas-cartographer)
- **Kalibrasyonsuz yöntemler:** ACFR çalışmasında tek ve çift görüşlü yöntemler kalibrasyon gerektirdi; yalnızca çok görüşlü ve LiDAR maskeli yöntem kalibrasyonsuz isabetliydi. Meyve çapı ise sert çekirdeklilerde kalibrasyonsuz RMSE <5 mm verdi [ÖZET]. — [Stein vd. 2016](https://doi.org/10.3390/s16111915); [Islam vd. 2022](https://doaj.org/article/a76abca140764a10953cead114ed818c)
- **Mimari etkisi [ÖZET]:** Sert çekirdeklilerde 2D terbiye sistemlerinde sayım doğruluğu 3D'ye göre biraz daha yüksek. — [Islam vd. 2022](https://doaj.org/article/a76abca140764a10953cead114ed818c)
- **Sezon etkisi [ÖZET]:** WSU'ya göre "estimation accuracy improving as the season progresses"; yani tomurcuk ve çiçek dönemindeki erken tahminler daha belirsiz. — [WSU Tree Fruit](https://treefruit.wsu.edu/article/green-atlas-cartographer-for-precision-crop-load-monitoring/)
- **Yeni ürün gecikmesi [Satıcı]:** Yeni ürün ya da fenolojik dönem için ilk taramadan sonra 2–3 hafta gerekiyor. Bu süre model eğitimi ya da ayarlaması gerektiğini gösteriyor. — [greenatlas.com/applications](https://www.greenatlas.com/applications/)
- **Ağaç tanıma sınırı:** %98,2 değeri yalnızca bir yıl arayla, mevsimsel görünüm değişiminin küçük olduğu koşulda raporlandı. Daha uzun ya da mevsimsel olarak farklı aralıklar için sonuç yok. — [Underwood vd. 2015](https://www.bohrium.com/paper-details/lidar-based-tree-recognition-and-platform-localization-in-orchards/814627002182008832-2523)
- **Yapı çıkarımı:** Gürültülü mobil LiDAR'da gövde ve dal sınıflandırması mutlak olarak zayıf (F1 0.490). — [Westling vd.](https://arxiv.org/abs/2009.13727v2)

### Inferences
- Sistem sıra boyunca hareket eden bir araç için tasarlanmış: hız ve alan kapasitesi sıra aralığına bağlı. Bu nedenle düzensiz ya da sırasız dikimlerde ve eğimli, taşlık Antep arazisinde hız ve kapsama avantajı azalabilir. Kaynaklarda bu doğrudan test edilmemiş; bu bir çıkarım.
- Strob aydınlatma toz ya da düşük ışıkta görüntü kalitesini koruyabilir. Ancak Antep yazında yoğun toz kamera ve LiDAR camlarını kirletir ve hiçbir kaynakta toz yönetimi ya da IP sınıfı yok.
- Doğruluk rakamları müşteri kalibrasyonuyla birlikte geliyor. orchadOS bir doğruluk iddiası yaparken "kalibrasyonlu mu, kalibrasyonsuz mu, ağaç mı blok mu" ayrımını açıkça belirtirse Green Atlas'la elma ile armut karşılaştırması yapmaktan kaçınır.

### Gaps
- Toz, yağmur, eğim, düzensiz dikim ve GNSS kesintisi performansı: bilgi yok.
- Kalibrasyonun maliyeti ve emeği (ağaç sayısı, süre): bilgi yok.

## 6. Patentler

### Takeaway
Bulunan ana patent ailesi US12393994B2, AU2019466291B2, WO2021051150A1 ve EP4007970A1. Sahibi Seeing Systems Pty Ltd, buluşçuları Underwood ve Scheding, öncelik tarihi 20 Eylül 2019. Bağımsız istemler LiDAR'ı değil, şu kombinasyonu koruyor: kameralarla eşzamanlı yüksek enerjili strob ışık + 20 km/s'ten hızlı hareket + konum belirleme.

### Cited Findings
- **US12393994B2:** "System and methods for gathering data relating to crops and for managing crop growing operations". Sahibi Seeing Systems Pty Ltd, buluşçuları James Patrick Underwood ve Stephen John Scheding. Başvuru US17/761,773; öncelik ve başvuru tarihi 2019-09-20. Başvuru yayını US20220330468A1 (2022-10-20), tescil 2025-08-19, tahmini bitiş 2040-08-19. — [Google Patents US12393994](https://patents.google.com/patent/US12393994)
- **Bağımsız istemler:**
  - 1. istem (cihaz): en az bir kamera ve her kameraya bağlı stroboskopik ışık kaynağı; 20 km/s'ten hızlı hareket; konum belirleme aracı; strob ile eşzamanlı görüntü; 2 ft mesafede ışık çıkışı >1,2×10⁻⁴ J/cm².
  - 12. istem: aynı koşulları içeren yöntem.
  - Bağımlı istemler: GPS (8), LiDAR dedektörü (9–10), tekerlekli araç (11), >40 km/s (13).
  - Bahçe ya da elma yalnız açıklamada örnek; istemlerde "a crop" geçiyor.

  — [Google Patents US12393994](https://patents.google.com/patent/US12393994)
- **Aile:** WO2021051150A1 (PCT/AU2019/051007), EP4007970A1/A4, AU2019466291A1/B2. — [Google Patents US12393994](https://patents.google.com/patent/US12393994)
- **Satıcı beyanları:** Satıcı "patented imaging technology" (resmi sayfa) ve "patented strobe lighting" (bayi) ifadelerini kullanıyor. — [greenatlas.com/cartographer](https://www.greenatlas.com/cartographer/); [Innov8.Ag](https://www.innov8.ag/green-atlas-cartographer)

### Inferences
- Seeing Systems Pty Ltd büyük olasılıkla Green Atlas'ın tüzel kişiliği ya da patent sahibi şirketi. Patent başlığı ve buluşçular bunu düşündürüyor, ancak doğrulanmadı.
- Ailede Türkiye ya da EP'de Türkiye validasyonu görülmedi. EP4007970 başvuru aşamasında görünüyor; tescil edilip edilmediği ve TR'de geçerli olup olmadığı kontrol edilmeli.
- orchadOS kiti flaşsız, gün ışığında 360° kamerayla ve düşük hızda (<20 km/s) çalışırsa bağımsız istemlerin iki temel unsuru (yüksek enerjili strob ve >20 km/s) dışında kalır. Bu bir hukuki görüş değil; patent vekiliyle teyit edilmeli.

### Gaps
- EP4007970'in güncel durumu ve TR validasyonu: kontrol edilmedi.
- Seeing Systems ya da Green Atlas adına başka patentler (ör. LiDAR işleme, ağaç kimliği): Justia'da Scheding'in buluşçu sayfası var ama listesi açılmadı. — [Justia, Stephen John Scheding](https://patents.justia.com/inventor/stephen-john-scheding)
- Kurucuların ACFR dönemine ait Sydney Üniversitesi patentleri: aranmadı.
