# DemoDay soru-cevap hazırlığı

Kısa cevap ver: bir iki cümle, gerekirse bir rakam. Bilmediğin yerde "pilotta ölçüyoruz" de; ölçülmemiş bir şeyi ölçülmüş gibi anlatma. Kaynaklar parantez içinde; sahnede söylenmez.

## Durum ve kanıt

| Soru | Cevap |
| --- | --- |
| Müşteriniz, geliriniz var mı? | Henüz yok. Yazılım hazır ve canlıda; aralıkta ilk saha taramasını aile bahçemizde yapıyoruz, martta pilot bahçelere ilk kış raporlarını veriyoruz. Pilot ücretsiz, çünkü şirket henüz kurulmadı. |
| Gösterdiğiniz veri gerçek mi? | Hayır, sentetik bir örnek bahçe; ekranda da yazıyor. Yazılım uçtan uca bu veriyle test edildi. Gerçek tarama kitin montajıyla, aralıkta başlıyor. |
| Kit hazır mı? | Parçalar alındı: RTK alıcısı, 360° kamera, Unitree L2 LiDAR, Raspberry Pi. Kayıt bilgisayarı bu ay kuruldu ve kayıt yazılımı yazıldı. Montaj ve saha denemesi aralıkta. (tarama-kiti.md) |
| Robot ne durumda? | MARABA-I'nın otonomi yazılımı fizik simülasyonunda doğrulandı; sıradaki adım saha denemeleri (2027). İlk sezonda ot biçmeyi köydeki ekibimiz motorlu tırpanla yapacak. |
| Taramayı hep insan mı yapacak? | Hayır. İlk sezon kiti ekibimiz taşıyor; kit baştan robot için tasarlandı. Robota fişle takılıyor, robot kitin kimliğini okuyup kendini ayarlıyor ve düzenli ziyaretleri otonom yapıyor. Veri ve rapor aynı kalıyor; bir operatör 2–4 robotu izliyor. Robotlu ilk taramalar 2027'de. (vizyon.md, arayuzler.md "Kit kimlik çipi") |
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
| Ne kadar yatırım arıyorsunuz? | Sahnede tutar söylemiyoruz; sorulursa: ilk 12 ayın bütçesi ~1 milyon TL. Dört yıllık toplam dış finansman ihtiyacı ~4,6 milyon TL: KOSGEB ve TÜBİTAK BiGG destekleri ile bir tohum turu. (finansal-plan.md §7) |
| Yatırımı nereye harcayacaksınız? | İlk 12 ay ~960.000 TL: iki tarama kiti ~240 bin, 50 bahçede saha operasyonu ~210 bin, MARABA-I saha prototipi ~250 bin, bulut ve yapay zekâ ~130 bin, şirket, hukuk ve satış ~150 bin. Ekip ilk yıl ücret almıyor. (basvuru/basvuru-formu-sayfa3.md) |
| Rakip Türkiye'ye gelirse? | Aerobotics gibi oyuncular büyük, tek sahipli ticari bahçeler için tasarlandı ve tepeden bakıyor. Bizim pazarımız küçük ve dağınık, çoğu hisseli bahçeler; veriyi köydeki kendi ekibimiz topluyor ve işi de yapıyoruz. |
| Neden Antalya, neden narenciye? | Yöntem türe bağlı değil. Antalya narenciyesi ikinci pilot için doğal aday; Akdeniz Üniversitesi ve Tarım Teknokenti bunun için doğru ortam. |

## Finansal öngörü

Kaynak [finansal-plan.md](../finansal-plan.md) (2027–2030, sabit fiyatlarla, KDV hariç). 5. yıl (2031) bu sayfa için aynı varsayımlarla uzatıldı: 1.000 aktif bahçe, 500 yeni bahçe, sabit giderler 2030'un ~%25 üstü. Ot biçme ve robot gelirleri hesapta yok. Hepsi tahmin; "planımız" de, "garanti" deme.

| Yıl | Bahçe (dönüm) | Gelir | Faaliyet sonucu | Not |
| --- | --- | --- | --- | --- |
| 1 (2027) | 20 (400) | 0,4 M TL | −1,1 M TL | Pilot ve ilk satışlar |
| 2 (2028) | 60 (1.200) | 1,1 M TL | −1,3 M TL | |
| 3 (2029) | 150 (3.000) | 2,7 M TL | −1,3 M TL | Tohum turu |
| 4 (2030) | 500 (10.000) | 9,3 M TL | +0,45 M TL | İlk kâr |
| 5 (2031) | 1.000 (20.000) | 17,4 M TL | +2,8 M TL | Uzatma; Gaziantep alanının %1,4'ü |

| Soru | Cevap |
| --- | --- |
| Başa baş noktanız kaç dönüm? | Yaklaşık 10 bin dönüm, yani 500 bahçe: dördüncü yılda (2030) faaliyet kârına geçiyoruz. Yalnız yenileyen müşterilerle sabit giderleri karşılamak ~14 bin dönüm (~700 bahçe); büyüme yılında ilk yıl envanter geliri aradaki farkı kapatıyor. |
| Bahçe başına ne kazanıyorsunuz? | Standart paket, 20 dönüm: yılda 14.400 TL. Saha, uzman ve ödeme maliyetinden sonra ~5.460 TL kalıyor, %38 katkı payı; dönüm başına ~270 TL. Asıl maliyet saha emeği. |
| Robot bu hesabı nasıl değiştirir? | Ziyaret maliyetinin büyük kısmı saha emeği; robotla bir operatör 2–4 robotu izliyor. Ziyaret başına saha maliyeti yarıya inerse katkı payı bahçe başına ~8.760 TL'ye çıkar, başa baş ~14 bin dönümden ~9 bin dönüme iner. Bu bir duyarlılık hesabı; robotun gerçek maliyetini saha denemelerinde ölçeceğiz. |
| 1, 3 ve 5. yılda neredesiniz? | 1. yıl: 20 bahçe, 400 dönüm, ~0,4 M TL gelir. 3. yıl: 150 bahçe, 3.000 dönüm, ~2,7 M TL. 5. yıl: 1.000 bahçe, 20 bin dönüm, ~17 M TL gelir ve ~2,8 M TL faaliyet kârı. Ot biçme geliri bunun üstünde. |
| Ne zaman kâra geçiyorsunuz, ne kadar para yakıyorsunuz? | Dördüncü yıl (2030). O güne kadar kümülatif nakit ihtiyacı ~4,6 M TL (kit yatırımları dahil); yıllık en yüksek açık ~1,5 M TL. |
| Varsayımlarınız ne kadar sağlam? | Fiyatlar lansman listesinden, birim maliyetler bizim saha modelimizden; ziyaret süresi ve uzman ücreti pilotta ölçülecek. Müşteri kaybı yok sayıldı; buna karşılık ot biçme geliri, fiyat revizyonları ve robot tasarrufu da hesapta yok. |
| Müşteri edinme maliyetiniz (CAC)? | Henüz ölçmedik. Satış köyde yüz yüze ve komşu yönlendirmesiyle; aynı köyden komşu bahçeye %10–15 indirim veriyoruz. Komşu parseller aynı gün tarandığı için saha maliyeti de düşüyor. |

## Ekip

| Soru | Cevap |
| --- | --- |
| Tam zamanlı mısınız? | Bugün üçümüz de gönüllü ve yarı zamanlı çalışıyoruz, 10 aydır birlikteyiz. Destekle birlikte saha ve ürün tam zamanlıya geçecek. |
| Ziraat mühendisi kim? | Gönüllü bir uzman ağıyla çalışıyoruz. Hizmet büyüdükçe uzman desteği ücretli ve sözleşmeli olacak. |
| Şirketiniz var mı? | Henüz yok. TÜBİTAK BiGG'e hazırlanıyoruz; şirket desteğin ardından kurulacak. |
