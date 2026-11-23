# TechGreen DemoDay 2026 — Başvuru formu, sayfa 3

## İş fikriniz hangi sorunu çözmekte, hangi ihtiyacı gidermektedir?
Meyve bahçesinde sorunlar ağaç düzeyinde başlar: bir ağaçta zararlı belirtisi, bir köşede kuruyan ya da aşısız ağaçlar, dip sürgünü, düşen meyve yükü. Hedef kitlemizin iki kesimi bu sorunu farklı yaşıyor:

**Bahçesiyle bizzat ilgilenen çiftçiler:**
- yüzlerce ağacı tek tek ve düzenli izleyemez; sorunlar çoğu zaman yayıldıktan sonra fark edilir,
- ağaçlarının yıllar içindeki değişimini kayıtlı olarak göremez, hangi ağacın geride kaldığını bilemez,
- sorunun yerini tam bilmediği için ilacı, gübreyi ve suyu bütün bahçeye aynı verir,
- ot biçme, toprak işleme gibi işler için işçi bulmakta giderek zorlanır; iş gücü pahalılaşıyor.

**Bahçeden uzakta yaşayan, hisseli bahçe sahipleri:**
- bahçesindeki ağaç sayısını, kuruyan ağaçları ve kesin sınırı çoğu zaman bilmez,
- bahçe hakkındaki bilgi sözlü ve dolaylı gelir; bağımsız, tekrarlanan ve kanıtlı bir kayıt yoktur,
- uzaktan yaptırdığı işin gerçekten ve doğru yapılıp yapılmadığını göremez.

orchadOS iki ihtiyaca birlikte cevap verir. Dijital ikiz sayesinde gözden kaçabilecek sorunlar ağaç düzeyinde, fotoğraf kanıtıyla ve ziraat mühendisi onayıyla erken tespit edilir ve izlenir; müdahale sorunlu ağaca ve bölgeye yönlendirilir. İkizde görülen bahçe işlerini de hizmet olarak yapacağız: ilk olarak yabani ot biçme, önce köydeki saha ekibimizle, MARABA-I robotu devreye girdikçe robotla; öncesi ve sonrası fotoğrafla kanıtlanır. Böylece verim kaybı, gereksiz girdi kullanımı ve iş gücüne bağımlılık azalır.

## Çözümün özgün ve yenilikçi yönü
1. **Ağaç bazlı dijital ikiz.** Bahçe tek bir parsel olarak değil, her ağacı kodlanmış ve konumu santimetre düzeyinde bilinen bir envanter olarak tutulur. Her ziyarette aynı ağaç yeniden görülür; çiftçi bir yıl öncesiyle aynı ağacı karşılaştırabilir ve gözden kaçan değişimleri görür.
2. **Yerden, yakından görüntü.** Uydu ve drone bahçeye tepeden bakar. Biz RTK GNSS'li 360° kamerayla ağaçların arasından geçeriz; gövde, dip sürgünü, zararlı belirtileri ve meyve yükü görünür.
3. **Kanıt zinciri.** Her bulgu karneden ağaca, ağaçtan fotoğrafa, fotoğraftan konuma, zamana ve çekene kadar izlenebilir. Medya içerik hash'iyle saklanır ve değiştirilemez; her ölçüm onu üreten yöntemin sürümünü taşır. Rapor bu sayede, uzaktaki bahçe sahibi için bağımsız bir denetim niteliği de kazanır.
4. **Yapay zekâ ve uzman birlikte.** Yapay zekâ ön değerlendirmeyi ve kalite kontrolünü yapar, ziraat mühendisi onaylar ve raporu imzalar. Uzman kararları birikerek kendi modellerimiz için etiketli veri oluşturur.
5. **Gör, öner, yap, kanıtla.** İzleme ile bahçe işi tek döngüde: ziyarette görülen iş (ör. uzayan ot) mevsiminde fiyatlı teklif olarak çiftçiye ya da bahçe sahibine gider, ekibimiz yapar, öncesi ve sonrası dijital ikizde kanıt olarak durur, ödeme iş sonrası alınır. Bağımsızlık korunur: karnede orchadOS'un yaptığı bakım ayrıca işaretlenir. Ziyaretlerde parselin robota uygunluğu (eğim, taşlılık, dal yüksekliği) da kaydedilir.
6. **Robotik bahçe hizmetleri, kendi robotumuzla.** Tarama kiti ve otonom saha robotu MARABA-I bizim tasarımımız. Kit robota fişle takılır; robot kitin kimliğini okuyup kendini ayarlar. Böylece aynı veri hattı ve aynı hizmetler insanla da robotla da çalışır; hizmet kapasitesi işçi sayısından bağımsız büyür.

## Çözümün teknik olarak nasıl uygulanacağı
- **Tarama kiti:** RTK GNSS alıcısı (ZED-F9P), 360° kamera, Raspberry Pi 5 üzerinde ROS 2 ile kayıt; LiDAR (Livox Mid-360 sınıfı) eklenebilir. Tüm sensörler GPS zamanına bağlanır. LiDAR'sız kitin maliyeti yaklaşık 1.600–2.300 $. Bileşenler seçildi; ilk saha denemesi ve yöntem doğrulaması Aralık 2026'da.
- **Saha uygulaması (Android, çevrimdışı):** envanter, grid tarama, yakın plan fotoğraf ve evet/hayır gözlem soruları.
- **İşleme hattı (Python):** PPK ile konum düzeltme, video ile GNSS zaman eşlemesi, kare seçimi, ağaç eşleştirme, panorama ve ağaç kesiti üretimi. Ziyaret başına ~90 GB ham video bulutta iş başına açılıp kapanan GPU'lu makinede işlenir; buluta ~4,4 GB sonuç çıkar.
- **Yapay zekâ ön değerlendirme:** görüntü kalite kontrolü ve görsel ön etiketleme; teşhis yapmaz, uzmana işaretli vakaları getirir.
- **Web platformu (Next.js, Supabase/Postgres + PostGIS):** sahip portalı (360° gezi, sağlık haritası, parsel ve ağaç karnesi, PDF rapor), uzman paneli, operasyon ve müşteri yönetimi (kayıt, teklif, iyzico ile ödeme). Satır bazlı yetki kuralları ve KVKK uyumlu veri ayrımı.
- **Hizmet modülü:** ziyaret gözlemine ve mevsime göre hizmet önerisi, sezon dışında ön talep, sürümlü fiyat listesinden teklif, iş emri, öncesi ve sonrası fotoğraf kanıtı, iş sonrası ödeme. İlk sezon ot biçme köydeki personelce motorlu tırpanla yapılır.
- **Otonom robot (MARABA-I):** ROS 2 Jazzy, Nav2, EKF tabanlı konumlama, ESP32 üzerinde güvenlik katmanı (watchdog, E-stop, çarpma refleksi), görev planlama ve taklitle öğrenme için veri kaydı. Otonomi yazılımı Gazebo fizik simülasyonunda doğrulandı; sıradaki adım saha denemeleri.

Platform yazılımı büyük ölçüde hazır ve canlı ortama kuruldu; saha uygulaması henüz başlamadı, ilk saha denemesi Aralık 2026'da ekibimizin aile bahçesinde. Tahmini altyapı maliyeti 50 bahçede bahçe başına yılda ~52 $, 5.000 bahçede ~21 $; asıl maliyet kalemi saha emeği.

## Rakipler ve farkımız
**Türkiye'deki ikameler:**
- *Uydu tabanlı takip* (ör. Agrovech, 35–55 TL/dekar): ucuz ama parsel ölçeğinde, ağaç düzeyinde değil ve yerden doğrulanmıyor.
- *Serbest ziraat mühendisi*: imzalı rapor verir ama pahalıdır (ZMO tarifesiyle yılda 4 ziyaret, 20 dönümde ~1.760 TL/dönüm), kayıt ve tekrarlanabilirlik bırakmaz.
- *Yerel bahçe yönetimi ve ortakçılık*: bağımsız değildir, kayıt yoktur.
- *Çiftçinin kendi gözlemi*: ücretsizdir ama yüzlerce ağacı düzenli ve kayıtlı izlemek mümkün değildir; sorunlar geç fark edilir.
- *Yevmiyeli işçi ve makine sahipleri (ot biçme, toprak işleme)*: işi yapar ama işçi bulmak zorlaşıyor, fiyat ve kalite belirsiz; uzaktaki sahip işin yapıldığını göremez.
- *Traktörle ot biçme ve toprak işleme*: ağır ve dizelle çalışır, ağaç altına ve sıra arasına girmesi zordur.

**Dünyadaki benzerler:** Aerobotics (drone ve uydu ile ağaç sayımı ve sağlık), Ceres Imaging (hava görüntüleri), Hectre (bahçe yönetim yazılımı), Semios (bahçe içi sensör ağı), Vivid Machines (traktöre takılı kameralarla meyve analitiği). Bunlar büyük, tek sahipli ticari bahçeler için tasarlanmış; Türkiye'de yaygın değiller.

**Farkımız:** (1) yerden ve her ağaçtan yakın görüntü; (2) bağımsız, değiştirilemez kanıt zinciri ve uzman imzası; (3) veriyi kendi saha ekibimiz topluyor, bahçe sahibinden donanım ya da emek beklemiyoruz; (4) Türkiye'nin küçük ve orta ölçekli, dağınık bahçelerine göre tasarlandı: drone hizmetlerinin minimum alanının altında kalan bahçeler bizim ana pazarımız; (5) izleme ile bahçe işini birleştiriyoruz: gördüğümüz işi yapıyor ve kanıtlıyoruz; (6) bahçe işlerini kendi otonom robotumuzla, işçi sayısından bağımsız ölçekleyebiliyoruz.

## Hedef müşteri grupları ve hedef pazar
**Birincil müşteriler:**
- *Bahçesiyle bizzat ilgilenen meyve çiftçileri:* sorunları erken görmek, ağaçlarını kayıtlı izlemek ve işçi bulmakta zorlandıkları bahçe işlerini (ot biçme, toprak işleme) hizmet olarak almak istiyorlar.
- *Bahçeden uzakta yaşayan ya da hisseli bahçe sahipleri:* bahçelerini bağımsız ve kanıtlı biçimde görmek ve işleri güvenilir şekilde yaptırmak istiyorlar.

Her iki kesimde de odağımız ortalama 10–50 dönümlük küçük ve orta ölçekli bahçeler.

**İlk pazar:** Gaziantep ve çevresindeki Antep fıstığı bahçeleri (Türkiye'de ~4,2 milyon dekar Antep fıstığı alanı). İlk saha denemeleri ekibimizin kendi aile bahçelerinde, pilot da bu bölgede yapılacak.

**Genişleme:** yöntem türe bağlı değil; sırada narenciye ve zeytin bahçeleri, ardından Türkiye'nin ~38 milyon dekarlık meyve alanının geri kalanı ve benzer bahçe yapısına sahip Akdeniz havzası ülkeleri.

**İleride:** dijital ikiz verisinden yararlanabilecek kurumsal müşteriler (ör. kooperatifler, tarım sigortası ve finansmanı, fidan ve çeşit geliştiricileri) ve robot hizmet sağlayıcıları.

## Gelir modeli
- **Yıllık izleme aboneliği:** dönüm başına yıllık ücret; paketler yıllık ziyaret sayısına göre. Bahçe başına minimum ücret ve ilk yıl tek seferlik envanter ücreti. Ödeme kartla ya da havaleyle; fiyat listesi sürümlü ve teklifte dondurulur. Fiyat, pazardaki iki ucun (uydu takibi 35–55 TL/dönüm/yıl, ZMO tarifeli mühendis ziyareti ~1.760 TL/dönüm/yıl) arasında konumlanacak ve pilotta ölçülen maliyet ve ödeme isteğiyle kesinleşecek.
- **Ek hizmetler:** ek ziyaret, yakın plan inceleme, sınır ve envanter raporu.
- **Robotik bahçe hizmetleri:** saha görüşmelerinde çiftçilerin ve bahçe sahiplerinin yalnızca izlemeye değil, izlemenin üstüne önerilen işlere (yabani ot biçme, toprak işleme) ilgi gösterdiğini gördük. İlk hizmet yabani ot biçme: bahçenin durumuna ve mevsime göre portalda fiyatlı teklif olarak önerilir, köydeki saha ekibi yapar, öncesi ve sonrası fotoğraf dijital ikizde kanıt olarak durur. Dönüm başına ücretlendirilir; kışın ön talep toplanır, ilk uygulama 2027 baharında. İlk sezon işi köydeki ekip yapar; MARABA-I hazır oldukça tarama ve biçme robotla yapılır, hizmetin birim maliyeti düşer ve kapasite işçi sayısından bağımsız büyür.
- **Uzun vadede platform:** bahçenin bütün işlerinin orchadOS üzerinden hizmet olarak alınması; kendi ekibimiz, robot filoları ve hizmet sağlayıcılarla (tarama, ot biçme, toprak işleme, ileride ilaçlama) yapılan işlerden iş başına gelir ya da komisyon.
- **Veri ürünleri (ileride):** sahibin açık rızasıyla, anonimleştirilmiş bölgesel bahçe sağlığı ve verim göstergeleri.

## Tahmini bütçe öngörüsü
İlk 12 ay için (50 bahçe ölçeği, KDV hariç, tahmini):

| Kalem | Tutar |
|---|---|
| Tarama kitleri (1 LiDAR'sız + 1 LiDAR'lı) | ~240.000 TL |
| Saha operasyonu (50 bahçe × 4 ziyaret + envanter, yevmiye 2.500 TL/gün) | ~210.000 TL |
| MARABA-I saha prototipi (gövde ve tahrik, batarya ve güneş paneli, RTK GNSS, kamera ve sensörler, biçme ünitesi) | ~250.000 TL |
| Şirket kuruluşu, muhasebe, hukuk ve KVKK danışmanlığı, tanıtım ve satış | ~150.000 TL |
| Bulut altyapısı, işleme ve yapay zekâ (~215 $/ay) | ~130.000 TL |
| Uzman değerlendirmesi | 0 TL (ilk aşamada gönüllü uzman ağı) |
| Yazılım geliştirme ve ekip emeği | 0 TL (ekip ilk yıl ücret almadan çalışıyor) |
| **Toplam** | **~960.000 TL** |

Ot biçme hizmetinin iş günü maliyeti (yevmiye, yakıt) hizmet gelirinden karşılanacağı için bütçeye eklenmedi.

## Takım oluşturdunuz mu?
Evet

## Takım üyeleri ve rolleri
- **Furkan Özer — Kurucu, iş ve ürün geliştirme:** Muğla Sıtkı Koçman Üniversitesi İşletme bölümü öğrencisi; aile işletmesinde Antep fıstığı yetiştiriyor. Pazar ve rakip analizi, fiyatlandırma ve paket tasarımı, çiftçi ve bahçe sahipleriyle görüşmeler ve bunlardan ürün gereksinimlerinin çıkarılması, müşteri edinme ve hizmet katmanının (ot biçme, toprak işleme) iş modelinden sorumlu. [Varsa: ilgili staj, proje, girişimcilik eğitimi ya da yarışma]
- **Yusuf Tiryaki — Teknik lider:** İTÜ Bilgisayar Mühendisliği mezunu; 20 yıllık yazılım geliştirme deneyimi: backend ve bulut sistemleri, ROS 2 ile robotik yazılım. Aile işletmesinde Antep fıstığı yetiştiriyor; tarım bilgisini Organik Tarım bölümündeki öğrenimiyle derinleştiriyor. Platformun, işleme hattının ve MARABA-I robotunun yazılımını geliştiriyor.
- **Berkay Aslan — Makine öğrenmesi ve donanım:** Dokuz Eylül Üniversitesi Kimya Mühendisliği bölümü öğrencisi; aile işletmesinde Antep fıstığı yetiştiriyor. Yapay zekâ ön değerlendirme modellerinden sorumlu: ağaç görüntülerinden sağlık, zararlı belirtisi ve meyve yükü sınıflandırması, uzman kararlarından etiketli veri setlerinin hazırlanması, modellerin uzman kararlarına karşı doğrulanması. Mühendislik eğitiminden gelen veri analizi ve deney tasarımı birikimi, ileride termal ve multispektral ölçümlerin modellenmesinde kullanılacak. Mekanik ve elektronik donanım becerisiyle tarama kitinin ve MARABA-I robotunun montajında, kablolamasında ve saha denemelerinde görev alıyor. [Varsa: tamamladığı ML projeleri, sertifikalar, Kaggle ya da GitHub]

Ekibin üç üyesi de aile işletmelerinde Antep fıstığı yetiştiriyor; çözdüğümüz sorunu kendi bahçelerimizden biliyoruz. Henüz şirket kurulmadı; ileride Otonom Bahçe Asistanı (OBA) adıyla şirketleşmeyi planlıyoruz.

**Ekip dışı destek:** değerlendirme metodolojisi, bulgu onayı ve rapor imzası için gönüllü destek veren ziraat mühendislerinden oluşan bir uzman ağı. Hizmet büyüdükçe uzman desteği ücretli ve sözleşmeli hale gelecek.

## Takım üyeleri ne kadar zamandır birlikte çalışmaktadır?
Ekip üyeleri birbirini uzun yıllardır tanıyor; orchadOS üzerinde 10 aydır birlikte çalışıyoruz.

## Planlanan faaliyetler ve aşamalar
| Tarih | Aşama |
|---|---|
| Aralık 2026 | Tarama kitinin ekibimizin aile bahçesinde ilk saha denemesi; konum düzeltme, zaman eşleme ve ağaç eşleştirme doğruluğunun ölçülmesi |
| Kış 2026–27 | Ot biçme hizmeti için ön talep toplanması; fiyat ve günlük dönüm veriminin belirlenmesi |
| Ocak 2027 | Saha uygulamasının envanter modu ve işleme hattının tamamlanması; pilot bahçe sahipleriyle anlaşma; köyde yaşayan saha personelinin eğitimi |
| Ocak–Şubat 2027 | Pilot bahçelerin envanteri (sınır, ağaç haritası, kodlama) |
| Mart 2027 | İlk kış denetim raporlarının uzman imzasıyla pilot sahiplere teslimi |
| Mart–Haziran 2027 | İlk ot biçme sezonu: köydeki ekiple, öncesi ve sonrası fotoğraf kanıtıyla |
| 2027 ilkbahar–yaz | İlkbahar ve yaz ziyaretleri; saha süresi, uzman süresi ve ödeme isteğinin ölçülüp fiyatın kesinleşmesi; self-servis kayıt ve ödemenin açılması |
| 2027 | MARABA-I robotunun saha denemeleri ve kitle robotlu ilk taramalar; toprak işleme hizmetinin eklenmesi |
| 2027–2028 | Narenciye ve zeytin pilotları; yeni bölgeler; LiDAR ile ağaç ölçümleri (taç, gövde) ve termal kamerayla su stresi |
| Sonrası | Robotla tarama ve ot biçme ile ölçeklenme; bahçenin bütün işlerinin hizmet olarak alındığı, robot filolarını ve hizmet sağlayıcıları bahçelerle buluşturan platform |

## Destekleyici unsurlar (Drive linki)
**Canlı demo:** https://orchados-demo.vercel.app — hesap açmadan, örnek (sentetik) verilerle çiftçi ve bahçe sahibi portalını deneyebilirsiniz: 360° bahçe gezisi, sağlık haritası, ağaç karnesi, uzman notları ve bahçe hizmeti önerisi.

**Drive klasörü:** [Drive klasör linki]
- DemoDay sunumu (PDF)
- Demo turunun ekran kaydı (yaklaşık 2 dakika)
- MARABA-I robotunun temsili görseli ve Gazebo simülasyon videosu
- Örnek parsel karnesi ve envanter raporu PDF'leri ("ÖRNEK RAPOR" filigranlı)
- Tarama kiti ve robot kit soketinin şemaları
