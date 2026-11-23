# DemoDay soru-cevap hazırlığı

Kısa cevap ver: bir iki cümle, gerekirse bir rakam. Bilmediğin yerde "pilotta ölçüyoruz" de; ölçülmemiş bir şeyi ölçülmüş gibi anlatma. Kaynaklar parantez içinde; sahnede söylenmez.

## Durum ve kanıt

| Soru | Cevap |
| --- | --- |
| Müşteriniz, geliriniz var mı? | Henüz yok. Yazılım hazır ve canlıda; aralıkta ilk saha taramasını aile bahçemizde yapıyoruz, martta pilot bahçelere ilk kış raporlarını veriyoruz. Pilot ücretsiz, çünkü şirket henüz kurulmadı. |
| Gösterdiğiniz veri gerçek mi? | Hayır, sentetik bir örnek bahçe; ekranda da yazıyor. Yazılım uçtan uca bu veriyle test edildi. Gerçek tarama kitin montajıyla, aralıkta başlıyor. |
| Kit hazır mı? | Parçalar alındı: RTK alıcısı, 360° kamera, Unitree L2 LiDAR, Raspberry Pi. Kayıt bilgisayarı bu ay kuruldu ve kayıt yazılımı yazıldı. Montaj ve saha denemesi aralıkta. (tarama-kiti.md) |
| Robot ne durumda? | MARABA-I'nın otonomi yazılımı fizik simülasyonunda doğrulandı; sıradaki adım saha denemeleri. İlk sezonda ot biçmeyi köydeki ekibimiz motorlu tırpanla yapacak. |
| Ağaçları yanlış eşleştirirseniz? | Her ağacın santimetre doğruluğunda konumu var. Ağaç dört yönden görülüyor, sıra dizilişi denetleniyor ve uzman onaylıyor. Hedef %95 ve üstü; ilk saha denemesinde ölçeceğiz. |

## Ürün ve teknoloji

| Soru | Cevap |
| --- | --- |
| Neden uydu ya da drone yetmez? | Uydu parsel düzeyinde bitki örtüsü indeksi verir; ağacı, gövdeyi, dalı, budamayı göremez, kışın neredeyse bilgi vermez. Drone tepeden bakar, gövdeyi ve dip sürgününü görmez, küçük bahçede pahalıdır. Biz ağaçların arasından, yerden bakıyoruz. |
| Yapay zekâ teşhis mi koyuyor? | Hayır. Görüntünün kalitesini denetliyor ve ön etiket koyuyor. Kararı ve imzayı ziraat mühendisi veriyor; onun kararları da modelimiz için etiketli veri oluyor. |
| LiDAR ne katıyor? | Her ağacın boyu, taç çapı ve hacmi ölçülüyor; ağaç sınıfı ve büyüme izlenebiliyor. Kışın dal iskeletini çıkarıp iki tarama arasında hangi dalın budandığını buluyoruz. Budamanın yapıldığı bir iddia olmaktan çıkıp ölçüm oluyor. |
| Kanıt zinciri ne demek? | Her bulgu bir fotoğrafa, konuma ve zamana bağlı. Fotoğraf içerik özetiyle (SHA-256) saklanıyor ve değiştirilemiyor; sahip, fotoğrafın sonradan değişmediğini tarayıcısında doğrulayabiliyor. |
| Verim tahmini yapıyor musunuz? | Geliştiriyoruz. Yaz taramasındaki kesitlerde salkımları sayıp ağaç ve parsel için bir verim aralığı çıkarıyoruz. Gerçek görüntü ilk yaz taramasında (Temmuz 2027), kalibrasyon verisi hasatta gelecek. |
| Su tasarrufunu ölçtünüz mü? | Henüz hayır. Bugün sağladığımız şey hedefli girdi: sorunlu bölge belli olduğu için ilaç, gübre ve su bütün bahçeye değil, gereken yere gidiyor. Ağaç bazında su stresi için termal kamera yol haritamızda. |
| Karbon ve ilaç tasarrufunu ölçtünüz mü? | Henüz hayır; slayttaki rakamlar yayımlanmış çalışmalardan. Ağaca göre ayarlı püskürtme denemelerinde ilaç %46–68 azalmış (USDA ARS). Biz püskürtmüyoruz, sorunlu ağacı gösteriyoruz; tasarrufu pilotta, ilaçlama kayıtlarıyla ölçeceğiz. Dizel tarafında hesap basit: her litre ~2,7 kg CO₂, robotumuz elektrikli. |
| Kişisel veri, KVKK? | Sahip kimliği ve telefonu ayrı bir şemada tutuluyor ve yapay zekâya hiç gönderilmiyor. Aydınlatma metinleri hazır. Bahçeye girmek için sahibin yazılı izni alınıyor ve bahçede bilgilendirme levhası bulunuyor. |

## İş modeli

| Soru | Cevap |
| --- | --- |
| Çiftçi bu parayı öder mi? | Standart paket dönüm başına yılda 720 TL (KDV hariç). Bu, bakımlı bir bahçenin brüt gelirinin ~%1,2'si; mühendis ziyaretinin yarısından az. Asıl ödeme isteğini iş tarafında gördük: ot biçme, toprak işleme. İkisini de pilotta ölçüyoruz. (fiyatlandirma.md) |
| Neden önce hizmet? | Görüşmelerde çiftçi rapor için değil, iş için ödemeye istekliydi. İzleme bize işi gösteriyor; iş geliri de izlemeyi taşıyor. |
| Maliyetiniz nasıl? | Asıl maliyet saha emeği. Ekip bahçelerle aynı köyde yaşıyor, böylece yol maliyeti neredeyse sıfır; bir ekip günde ~1,5 bahçe tarar. Bulut ve işleme 50 bahçede bahçe başına yılda ~52 $, 5.000 bahçede ~21 $. LiDAR'sız bir kit ~1.600–2.300 $. (teknik-mimari.md, tarama-kiti.md) |
| Nasıl ölçeklenirsiniz? | Önce komşu parseller ve köy bazlı ekipler. Sonra robot: bir operatör 2–4 robot yönetir. Uzun vadede ekip, robot filosu ve dış hizmet sağlayıcıları bahçelerle buluşturan bir platform. |
| Yatırımı nereye harcayacaksınız? | İlk 12 ay ~960.000 TL: iki tarama kiti ~240 bin, 50 bahçede saha operasyonu ~210 bin, MARABA-I saha prototipi ~250 bin, bulut ve yapay zekâ ~130 bin, şirket, hukuk ve satış ~150 bin. Ekip ilk yıl ücret almıyor. (basvuru/basvuru-formu-sayfa3.md) |
| Rakip Türkiye'ye gelirse? | Aerobotics gibi oyuncular büyük, tek sahipli ticari bahçeler için tasarlandı ve tepeden bakıyor. Bizim pazarımız küçük ve dağınık, çoğu hisseli bahçeler; veriyi köydeki kendi ekibimiz topluyor ve işi de yapıyoruz. |
| Neden Antalya, neden narenciye? | Yöntem türe bağlı değil. Antalya narenciyesi ikinci pilot için doğal aday; Akdeniz Üniversitesi ve Tarım Teknokenti bunun için doğru ortam. |

## Ekip

| Soru | Cevap |
| --- | --- |
| Tam zamanlı mısınız? | Bugün üçümüz de gönüllü ve yarı zamanlı çalışıyoruz, 10 aydır birlikteyiz. Destekle birlikte saha ve ürün tam zamanlıya geçecek. |
| Ziraat mühendisi kim? | Gönüllü bir uzman ağıyla çalışıyoruz. Hizmet büyüdükçe uzman desteği ücretli ve sözleşmeli olacak. |
| Şirketiniz var mı? | Henüz yok. TÜBİTAK BiGG'e hazırlanıyoruz; şirket desteğin ardından kurulacak. |
