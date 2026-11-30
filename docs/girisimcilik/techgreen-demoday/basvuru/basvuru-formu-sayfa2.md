# TechGreen DemoDay 2026 — Başvuru formu, sayfa 2

## İş Fikrinizin Adı
orchadOS: Meyve Bahçeleri için Dijital İkiz ve Robotik Bahçe Hizmetleri Platformu

## İş Fikrinizi Tek Bir Cümle İle Anlatınız
orchadOS, meyve bahçelerini ağaç ağaç tarayarak yapay zekâ ve ziraat mühendisi onayıyla bahçenin dijital ikizini çıkaran, böylece çiftçinin ve bahçe sahibinin gözden kaçabilecek sorunları erken görüp izlemesini sağlayan ve ikizde görülen bahçe işlerini (ilk olarak yabani ot biçme) önce kendi saha ekibiyle, ardından MARABA-I otonom robotuyla hizmet olarak yapan bir dijital tarım platformudur.

## Yeşil Teknolojilere Hizmet Eden Öncelikli Ar-Ge ve Yenilik Alanı
DİJİTAL TARIM TEKNOLOJİLERİ

## İş Fikrinizin Özeti
**Sorun.** Meyve bahçesinde sorunlar ağaç düzeyinde başlar: bir ağaçta zararlı belirtisi, bir köşede kuruyan ağaçlar, dip sürgünü, düşen meyve yükü. Bahçesiyle bizzat ilgilenen çiftçi bile yüzlerce ağacı tek tek ve düzenli izleyemez; sorunlar çoğu zaman yayıldıktan sonra fark edilir ve ilaç, gübre ve su bütün bahçeye aynı verilir. Üstelik ot biçme, toprak işleme gibi bahçe işleri için işçi bulmak giderek zorlaşıyor ve pahalılaşıyor. Bahçeden uzakta yaşayan, hisseli bahçe sahipleri için durum daha da ağır: bahçeyi kendi gözüyle göremiyor, ellerinde bağımsız ve kayıtlı bir bilgi yok, yaptırdıkları işin yapılıp yapılmadığını bilemiyorlar.

**Ürün: dijital ikiz ile erken tespit ve izleme.** orchadOS bahçenin ağaç ağaç dijital ikizini çıkarır ve periyodik olarak günceller. Saha ekibimiz kendi geliştirdiğimiz tarama kitiyle (RTK GNSS, 360° kamera, LiDAR eklenebilir) bahçeyi grid şeklinde tarar. İşleme hattımız konumu santimetre düzeyinde düzeltir, her ağacın görüntülerini seçip eşleştirir. Yapay zekâ ön değerlendirmeyi yapar, ziraat mühendisi kararları onaylar. Çiftçi ve bahçe sahibi telefonundan 360° bahçe gezisini, sağlık haritasını, parsel ve ağaç karnelerini ve uzman notlarını görür; bir yıl öncesiyle aynı ağacı karşılaştırır. Böylece gözden kaçabilecek sorunlar erken ve yeriyle birlikte tespit edilir, müdahale sorunlu ağaca ve bölgeye yönlendirilir.

**Hizmet: bahçe işleri, önce ekiple, sonra robotla.** Saha görüşmelerinde çiftçilerin ve bahçe sahiplerinin yalnızca izlemeye değil, izlemenin üstüne önerilen işlere ilgi gösterdiğini gördük. Bu yüzden dijital ikizde görülen işi önerip yapacağız: ilk hizmet yabani ot biçme. Ziyarette otun uzadığı kayda geçer, mevsiminde fiyatlı teklif gider, ekibimiz işi yapar, öncesi ve sonrası fotoğraf dijital ikizde kanıt olarak durur; ödeme iş yapıldıktan sonra alınır. İlk sezonda işi köyde yaşayan saha ekibimiz yapacak; aynı tarama kitini taşıyan kendi otonom robotumuz MARABA-I (ROS 2, Nav2) devreye girdikçe tarama ve ot biçme robotla yapılacak, bir operatör aynı anda 2–4 robotu yönetecek. Hedefimiz bahçenin bütün işlerinin (ot biçme, toprak işleme, ileride ilaçlama) orchadOS üzerinden robotik hizmet olarak alınması.

**Yenilikçi yön.** Uydu ve drone hizmetleri bahçeye tepeden ve parsel ölçeğinde bakar; gövde, dip sürgünü ve meyve yükü gibi ağaç altı bilgiyi göremez. orchadOS her ağacı yakından ve her ziyarette tekrar görür. Her bulgu fotoğrafa, konuma ve zamana kadar izlenebilir; medya içerik hash'iyle saklanır ve değiştirilemez. İzleme ile bahçe işini tek döngüde birleştiriyoruz: gör, öner, yap, kanıtla. Ve bu döngüyü, aynı veri hattına takılan kendi robotumuzla ölçekliyoruz.

**Yeşil teknoloji katkısı.** Sağlık haritası sorunlu bölgeleri gösterdiği için ilaç, gübre ve su bütün bahçeye değil, gereken yere verilir. Uzman bahçeye gitmeden baktığı için yolculuk azalır. Yol haritamızda ot biçme gibi işlerin ağır dizel makineler yerine bataryaları güneş paneliyle şarj edilen elektrikli robotlarla yapılması ve termal kamerayla ağaç bazında su stresi ölçümü var.

**Teknik uygulanabilirlik.** Platformun yazılımı büyük ölçüde hazır: sahip portalı, uzman paneli, saha uygulaması (Android), işleme hattı, hizmet modülü ve müşteri kayıt, teklif ve ödeme altyapısı yazıldı, otomatik testleri yapıldı ve canlı ortama kuruldu. Saha uygulaması henüz başlamadı. Tarama kitinin bileşenleri seçildi; ilk saha denemesi Aralık 2026'da ekibimizin kendi aile bahçesinde yapılacak. Ardından Gaziantep'te Antep fıstığı bahçelerinde pilot envanterleri ve ilk raporlar (Mart 2027) ile ilk ot biçme sezonu (2027 baharı) planlanıyor. MARABA-I'nın otonomi yazılımı fizik simülasyonunda doğrulandı; sıradaki adım saha denemeleri.

**Ticari potansiyel ve gelir modeli.** İki gelir kalemimiz olacak: dönüm başına yıllık izleme aboneliği (paketler yıllık ziyaret sayısına göre) ve iş başına bahçe hizmetleri (ilk olarak dönüm başına ot biçme, ardından toprak işleme). Pazarda izleme için bugün ödenen fiyatlar iki uçta: uydu tabanlı takip dönüm başına yılda 35–55 TL, ZMO tarifesiyle yılda 4 imzalı ziraat mühendisi ziyareti ise 20 dönümlük bir bahçede dönüm başına yaklaşık 1.760 TL. Ağaç düzeyinde, yerden ve kanıtlı izleme sunan orchadOS bu iki uç arasındaki boş bandı hedefliyor. Hizmet tarafında rakibimiz yevmiyeli işçi ve traktör; işçi bulmak zorlaştıkça hizmet olarak iş alma ihtiyacı büyüyor. Saha ekibinin bahçelerle aynı köyde yaşadığı bir model öngörüyoruz; böylece yol maliyeti neredeyse sıfır olacak. Türkiye'de yaklaşık 38 milyon dekar meyve alanı var; ilk pazarımız 4,2 milyon dekarlık Antep fıstığı. Yöntem türe bağlı değil; sırada narenciye ve zeytin var. Robotlar devreye girdikçe hizmet kapasitesi işçi sayısından bağımsız büyüyecek; uzun vadede orchadOS, bahçeleri kendi robotlarımız, robot filoları ve hizmet sağlayıcılarla buluşturan bir platforma dönüşecek ve dışarıdan sağlayıcıların yaptığı işlerden komisyon alınacak.

**Ekip.** Ekibin üç üyesi de aile işletmelerinde Antep fıstığı yetiştiriyor; çözdüğümüz sorunu kendi bahçelerimizden biliyoruz. Furkan Özer, kurucu (Muğla Sıtkı Koçman Üniversitesi, İşletme): iş ve ürün geliştirme; pazar ve rakip analizi, fiyatlandırma, çiftçi ve bahçe sahipleriyle görüşmeler ve hizmet modeli. Yusuf Tiryaki, teknik lider: İTÜ Bilgisayar Mühendisliği mezunu, 20 yıllık yazılım geliştirme deneyimi (backend ve bulut sistemleri, ROS 2 ile robotik yazılım), Organik Tarım bölümünde öğrenimine devam ediyor; platformun, işleme hattının ve robotun yazılımını geliştiriyor. Berkay Aslan, makine öğrenmesi ve donanım (Dokuz Eylül Üniversitesi, Kimya Mühendisliği): yapay zekâ ön değerlendirme modelleri ve model doğrulama; tarama kiti ve MARABA-I robotunun mekanik ve elektronik donanımı. Ekip 10 aydır birlikte çalışıyor. Ekip dışında, bulguların onayı için gönüllü destek veren ziraat mühendislerinden oluşan bir uzman ağıyla çalışıyoruz. Henüz bir şirket kurulmadı; ileride Otonom Bahçe Asistanı (OBA) adıyla şirketleşmeyi planlıyoruz.

## Pazar ve Yenilik Araştırması Yaptınız mı?
Evet. Şu alanlarda araştırma yaptık:
- **Saha görüşmeleri:** çiftçiler ve bahçe sahipleriyle izleme ve bahçe hizmetleri ihtiyacı üzerine görüşmeler; izlemenin üstüne ot biçme ve toprak işleme hizmetine ilgi bu görüşmelerden çıktı.
- **Türkiye'deki ikame hizmetler ve fiyatları:** uydu tabanlı bahçe takibi (35–55 TL/dekar), ZMO serbest ziraat mühendisliği tarifesi, bölgedeki yerel bahçe yönetimi, ortakçılık ve yevmiyeli iş düzenleri.
- **Bahçe ekonomisi:** Antep fıstığında dönüm başına brüt gelir, verim, var/yok yılı döngüsü ve fiyat dalgalanması; çiftçinin ödeme gücü.
- **Uluslararası rakipler ve fiyatlandırma:** Aerobotics, Ceres Imaging, Hectre, Semios, Vivid Machines gibi ağaç bazlı izleme ve keşif çözümlerinin ürün kapsamı ve fiyat modelleri.
- **Birim maliyet modeli:** ziyaret başına saha, işleme ve uzman maliyeti; başabaş fiyatı ve paket tasarımı.
- **Teknik yenilik:** RTK GNSS, 360° kamera ve LiDAR'lı tarama kiti tasarımı ve maliyeti; ağaç bazlı ölçümler (taç, gövde, meyve yükü, su stresi) için sensör seçimi; otonom saha robotu için konumlama, navigasyon ve bahçede biçme.

## İş Fikriniz Hangisine Daha Yakın?
Yeni ürün geliştirmek.

## Anahtar Kelimeler
**Türkçe:** dijital tarım, dijital ikiz, meyve bahçesi, erken tespit, bahçe izleme, robotik tarım hizmetleri, tarım robotu, otonom robot, yabani ot biçme, hassas tarım, yapay zekâ, 360° görüntüleme, RTK GNSS, sürdürülebilir tarım, su verimliliği, Antep fıstığı

**İngilizce:** digital agriculture, digital twin, orchard, early detection, orchard monitoring, robotic farm services, agricultural robot, autonomous robot, weed mowing, precision agriculture, artificial intelligence, 360° imaging, RTK GNSS, sustainable agriculture, water efficiency, pistachio
