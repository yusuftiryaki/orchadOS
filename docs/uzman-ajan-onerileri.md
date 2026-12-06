# Uzman ajan önerileri: metodoloji v0 → v1 taslak kararları

**Durum:** Bu belgedeki her karar bir **AI uzman ajanın** (ziraat mühendisi rolünde çalıştırılan bir dil modeli) önerisidir. **27 Ekim 2026'da işletme kararıyla `methodology-v0.1` olarak kabul edildi.** Bir ziraat mühendisinin görüşü değildir; kaynak ya da saha ölçümüne dayanmaz. Pilotta uzman düzeltmeleri ve AI uyum ölçümü bu kararları sınar. Kabul edilen kurallar ve açık kalanlar: [metodoloji.md](metodoloji.md), bölüm 11. Bölüm 6'daki sorular pilot uzmanla görüşülürse diye duruyor; kabul için şart değil.
**v0.2 (28 Ekim 2026):** Bölüm 7, "Kapsamlı" paketin 6 ziyaretlik takvimi ve yeni ay–mevsim eşlemesi. İşletme talimatıyla uzman ajanın kararı nihai kabul edildi ve `methodology-v0.2` olarak uygulandı; yine bir ziraat mühendisinin görüşü değildir.
**weather-v1 (27 Kasım 2026):** Bölüm 8, hava verisinin (İP19) eşikleri ve gösterimi. Uzman ajan kararı; henüz uygulanmadı, bir ziraat mühendisi tarafından doğrulanmadı.
**workability-v1 (29 Kasım 2026):** Bölüm 9, hava tahmininden çalışma takvimi (İP20). Uzman ajan kararı; henüz uygulanmadı, bir ziraat mühendisi tarafından doğrulanmadı.
**terrain-v1 (2 Aralık 2026):** Bölüm 10, arazi katmanı (yükseklik verisinden parsel göstergeleri). Uzman ajan önerisi, 10.10'daki soruları bir bahçe sahibi ajanının cevaplarıyla düzeltildi (10.11); işletme talimatıyla ajanların kararı nihai kabul edildi. Henüz uygulanmadı; bir ziraat mühendisi tarafından doğrulanmadı, sahada ölçülmedi.
**Robot ilaçlama ve toprak işleme havası (3 Aralık 2026):** Bölüm 11, çok hizmetli filonun ilaçlama ve ağaç dibi toprak işleme işleri için `workability` eşikleri ve ilaçlamada gönderme anı denetimi. Uzman ajan kararı; kalibre edilmedi, insan ziraat mühendisi onaylamadı. Henüz uygulanmadı.
**Demo turu, çok hizmetli örnek işler (4 Aralık 2026, sürüm 13):** Bölüm 12, demo turunun üç tamamlanmış örnek işinin (ilaçlama, ağaç dibi toprak işleme, hasat yardımcısı) tarihleri, sayıları, sezon pencereleri ve katalog metinleri. Uzman ajan kararı; sentetik, kalibre edilmedi, gerçek ürün yok; bir ziraat mühendisi tarafından doğrulanmadı.
**root-zone-v1 (5 Aralık 2026):** Bölüm 13, ağaç karnesinin ve 3D dünyanın tek ağaç kipinde şematik kök bölgesi ve toprak kesiti: biçim, boyut kuralları, sınırlar, gösterim ve sahibe metinler. Uzman ajan kararı; kalibre edilmedi, insan ziraat mühendisi onaylamadı. Kök ölçülmez; çizim yalnız taç ölçüsünden ve sulama türünden türetilir. Uygulandı (PR #242): yalnız ağaç karnesinin 3D'sinde ([3d-dunya.md](3d-dunya.md) §13).
**root-zone-v2 (6 Aralık 2026):** Bölüm 13.13, kök bölgesi çiziminin tür bazında parametreleri: 13 tanımlı tür ve `diger` (tanınmayan her kod dahil) için taç ölçeği, kıraç ve sulu katsayılar, sulaması bilinmeyen ağacın satırı, türe göre sınırlar ve sahip metinleri. Biçim ve formül v1'le aynı; Antep fıstığının çizimi değişmez. Uzman ajan kararı; kalibre edilmedi, insan ziraat mühendisi onaylamadı. Uygulandı (PR #263; [3d-dunya.md](3d-dunya.md) §13).
**Tarih:** 27 Ekim 2026 · **Dayanak:** `docs/metodoloji.md` (methodology-v0), `docs/MVP.md`, `docs/mvp-denetimi.md`

**Nasıl okunur:**
- Her kararda dört parça var: **Öneri**, **Gerekçe**, **Güven** (yüksek / orta / düşük), **Gerçek uzmana soru**.
- Taslakta bir değer zaten varsa karar **Kabul** ya da **Değiştir (neden)** diye başlar.
- Kaynak gösterilmedi. Öneriler Gaziantep'te kuru tarım fıstıkçılığına dair genel saha bilgisine dayanıyor. İstatistik ya da literatür atfı yok. Bölgeye, çeşide ya da yıla göre değişen yerlerde güven düşük ya da orta yazıldı.
- Kod adları İngilizce ve snake_case. Mevcut kayıtla (Ek B) uyumlu.

## İçindekiler

1. [Bölüm 11'deki maddeler](#1-bölüm-11deki-maddeler)
2. [Yeni ağaç alanları: dip sürgünü ve belirgin kuruma](#2-yeni-ağaç-alanları-dip-sürgünü-ve-belirgin-kuruma)
3. [Envanter raporu içeriği](#3-envanter-raporu-içeriği)
4. ["Böyle çek" referans görselleri ve ölçek referans fotoğrafları](#4-böyle-çek-referans-görselleri-ve-ölçek-referans-fotoğrafları)
5. [Belgelerdeki çelişkiler ve eksikler](#5-belgelerdeki-çelişkiler-ve-eksikler)
6. [Gerçek uzmana sorulacak soruların toplu listesi](#6-gerçek-uzmana-sorulacak-soruların-toplu-listesi)
7. [Metodoloji v0.2: "Kapsamlı" paketin 6 ziyaretlik takvimi](#7-metodoloji-v02-kapsamlı-paketin-6-ziyaretlik-takvimi)
8. [Hava verisi (İP19): eşikler ve gösterim](#8-hava-verisi-i̇p19-eşikler-ve-gösterim)
9. [Çalışma takvimi için hava tahmini (İP20): `workability-v1`](#9-çalışma-takvimi-için-hava-tahmini-i̇p20-workability-v1)
10. [Arazi katmanı: `terrain-v1`](#10-arazi-katmanı-terrain-v1)
11. [Robot ilaçlama ve ağaç dibi toprak işleme için hava kuralları](#11-robot-ilaçlama-ve-ağaç-dibi-toprak-işleme-için-hava-kuralları-kalibre-edilmedi-insan-ziraat-mühendisi-onaylamadı)
12. [Demo turu: çok hizmetli örnek işler (sürüm 13)](#12-demo-turu-çok-hizmetli-örnek-işler-sürüm-13)
13. [Tek ağaç 3D'de şematik kök bölgesi: `root-zone-v1` (tür bazında `root-zone-v2`: 13.13)](#13-tek-ağaç-3dde-şematik-kök-bölgesi-root-zone-v1-kalibre-edilmedi-insan-ziraat-mühendisi-onaylamadı)

---

## 1. Bölüm 11'deki maddeler

### 1.1 Ölçek tanımları ve sınır değerleri (bölüm 4)

Ortak 0–3 kuralına (0 yok, 1 hafif, 2 belirgin, 3 ağır) ve "emin değilsen değer girme" kuralına **kabul**. Bu iki kural doğru; özellikle ikincisi, personel ve AI'ın "ortaya yakın" değer verme eğilimini kırar.

Bir ekleme öneriyorum: **Her ölçekte sınırdaki vaka için yön kuralı.** İki değer arasında kalınırsa ve kanıt iyi ise **üst değer** seçilsin. Kanıt zayıfsa değer girilmesin. Gerekçe: Denetimin amacı sahibi uyarmak. Sınırdaki bir vakayı bir alt değere indirmek, sorunu bir ziyaret geciktirir.
- **Güven:** orta.
- **Uzmana soru:** "İki değer arasında kalınca yukarı mı yuvarlarsınız, aşağı mı?"

#### 4.1 Kuru dal (`dead_branch_scale`) — Değiştir (yüzdeler kalsın, "ana kol" kuralı eklensin)

| Değer | Görünür ölçüt (öneri) |
| --- | --- |
| 0 | Kuru dal yok. Sadece kalem kalınlığından ince, tek tük kuru uç sürgün var. Budama kesik uçları sayılmaz. |
| 1 | Tacın yaklaşık %10'undan azı kuru. Tipik görünüm: 1–3 yan dal ya da dağınık kuru uçlar. Hiçbir **ana kol** (gövdeden çıkan kalın iskelet dalı) kuru değil. |
| 2 | Tacın %10–30'u kuru **ya da** bir ana kol tümüyle kuru. |
| 3 | Tacın %30'undan fazlası kuru **ya da** iki ve daha fazla ana kol tümüyle kuru. |

- **Gerekçe:** Yüzde tahmini kişiden kişiye çok değişir, sayılabilir bir ölçüt bu yayılmayı azaltır. Fıstıkta bir ana kolun kuruması tek başına önemlidir: o koldaki meyve dalları gider ve ağacın bir tarafı yıllarca boş kalır. Bu yüzden ana kol kuruması yüzde ne olursa olsun en az 2 sayılmalı.
- **Kışın:** Taslaktaki kül grisi kabuk, soyulma ve tomurcuksuz uç ölçütlerine **kabul**. Bir ekleme var: Canlı fıstık dalının kabuğu kışın kızıl kahve ile gri arasındadır ve uçlarında dolgun tomurcuk bulunur. Kuru dalda tomurcuklar büzüşmüş ya da yoktur, ince dal bükülünce esnemeden "çıt" diye kırılır. Bu bükme testi yakın planda personel sorusu olabilir (bkz. 1.5).
- **Sık hata (ekleme):** Gölgede kalan iç dallar ve kışın koyu görünen ıslak dallar yanlışlıkla kuru sanılır. Üst üste binen arka sıra ağacının dalları da tacın parçası sanılır.
- **Güven:** Yüzde sınırları için orta. Ana kol kuralı için orta–yüksek.
- **Uzmana soru:** "Tek bir ana kolun tümüyle kuruması sizce tek başına 'belirgin' (2) mi? %10 ve %30 sınırlarını sahada gözle ayırt edebiliyor musunuz, yoksa 0–1–2 gibi daha kaba bir ölçek mi daha tutarlı olur?"

#### 4.2 Gövde ve dip (`trunk_base_scale`) — Değiştir (dip sürgünü çıkarılsın, mutlak ölçü eklensin)

v1'de bu ölçek **"Gövde ve kök boğazı"** olsun. Dip sürgünü ayrı alana taşınsın (bkz. bölüm 2). Kod adı aynı kalabilir. Tanımın sürümle değiştiği metrik kaydına yazılsın.

| Değer | Görünür ölçüt (öneri) |
| --- | --- |
| 0 | Gövde ve kök boğazı sağlam. Eski, kapanmış (kabukla örtülmüş) budama yaraları olabilir. |
| 1 | Bir avuç içinden küçük (yaklaşık 10 cm'den kısa), yüzeysel ve açık yara. Ya da tek tük, küçük zamk (kehribar renkli, sertleşmiş damla) noktası. |
| 2 | Avuçtan büyük ama gövde çevresinin dörtte birinden azını saran yara. Ya da sığ oyuk. Ya da birden çok yerde zamklanma. Ya da kök boğazında koyulaşmış, çökmüş kabuk. |
| 3 | Gövde çevresinin dörtte birinden fazlasını saran yara ya da kabuk soyulması. Ya da içine el girecek kadar derin oyuk. Ya da kök boğazını çepeçevre saran kabuk ölümü. |

- **Gerekçe:** Taslakta 1 ile 2'yi ayıran bir ölçü yoktu ("küçük yara" ile "dörtte birden az" çakışıyordu). Avuç içi, personelin ve uzmanın yanında taşıdığı bir ölçüdür. Kök boğazındaki kabuk ölümü ve zamklanma, özellikle sulu bahçelerde ve su birikintisi yapan yerlerde ciddiye alınmalı. Burada teşhis konmaz, sadece görünür belirti yazılır. Traktör ve çapa yarası Gaziantep bahçelerinde sık görülür ve bu ölçeğe girer.
- **Neden dip sürgünü çıkıyor:** Dip sürgünü bir yara değildir, bakım durumunu gösterir. Aynı ölçekte durunca "yoğun dip sürgünü olan sağlam gövde" ile "küçük yaralı gövde" aynı değeri alıyordu.
- **Güven:** orta.
- **Uzmana soru:** "Pilot bahçelerde kök boğazı sorunu (kabuk koyulaşması, zamklanma) ne sıklıkta görülüyor? Sulu ve kıraç bahçede bu ölçeği aynı mı tutalım? Zamklanmayı ayrı bir evet/hayır alanı yapmak ister misiniz?"

#### 4.3 Budama (`pruning_status`) — Kabul (bir uyarıyla)

- Değerlere **kabul**. Kanıt ölçütü (ekleme): **Taze kesim** yüzeyi açık krem rengindedir ve henüz grileşmemiştir. Kesimin üstünde kabuk henüz kapanmaya başlamamıştır. Geçen yılın kesimi ise grileşmiş ve kenarından kapanmaya başlamış olur.
- **Uyarı:** Antep fıstığında her yıl ağır budama yapılması bölgede yaygın bir uygulama değildir. Pek çok üretici var yılı hasadının ardından ya da birkaç yılda bir budar. Bu yüzden "yapılmamış" sonucu sahibe olumsuz bir bulgu gibi sunulmamalı. Karnede "bu sezon budama izi görülen ağaç oranı" olarak durmalı, `unpruned` bulgusu yalnız uzman gerekli görürse yazılmalı (bkz. 1.6).
- Kış ziyareti **Şubat'ın ikinci yarısına** kaydırılırsa "belirsiz" oranı düşer, çünkü budama çoğunlukla Aralık–Şubat arasında yapılır.
- **Güven:** Değerler için yüksek. Budama sıklığıyla ilgili uyarı için orta (üreticiye göre çok değişir).
- **Uzmana soru:** "Pilot bahçelerin sahipleri her yıl mı budatıyor? 'Budanmamış' sizce bir bulgu mu, yoksa sadece bilgi mi?"

#### 4.4 Taç doluluğu (`crown_density_scale`) — Kabul + görünür ölçüt

| Değer | Görünür ölçüt (öneri) |
| --- | --- |
| 0 | Normal: Aynı parselde aynı büyüklükteki iyi ağaçlar kadar dolu. Taçtan gökyüzü sadece küçük boşluklarda görünüyor. |
| 1 | Hafif seyrek: Karşılaştırma ağacından fark edilir derecede açık. Gökyüzü taçta dağınık ama çok sayıda boşluktan görünüyor. |
| 2 | Belirgin seyrek: Taç alanının kabaca yarısına yakın kısmından gökyüzü görünüyor. Ya da yaprak bir yönde belirgin biçimde az. |
| 3 | Çok seyrek: Yaprak sadece dal uçlarında ya da birkaç dalda kalmış. Taç çoğunlukla çıplak dal. |

- Parsel içi karşılaştırma kuralına **kabul**. Bir ek kural öneriyorum: **Erkek ağaçlar ve fidanlar** kendi gruplarıyla karşılaştırılsın. Erkek ağaçların tacı ve yaprak yapısı dişilerden farklı olabilir.
- Kıraç bahçede yaz sonu genel seyrelme için bölge bulgusu yazma kuralına **kabul**.
- Var yılında çok yüklü ağaçta yaprak, meyveye göre az görünebilir. Bu durum taç doluluğuna yansıtılmasın.
- **Güven:** orta. "Yarısı" sınırı için düşük.
- **Uzmana soru:** "Seyrekliği gökyüzü oranıyla tarif etmek sizce sahada işe yarar mı? Haziran sonunda kıraç bir bahçede 'normal' taç nasıl görünür?"

#### 4.5 Don hasarı (`frost_damage_scale`) — Değiştir (oranlar eklensin)

| Değer | Görünür ölçüt (öneri) |
| --- | --- |
| 0 | Kararmış çiçek ya da sürgün yok. |
| 1 | Salkım ve genç sürgünlerin yaklaşık %10'undan azında kararma ya da büzüşme. |
| 2 | %10–50'sinde kararma. Genellikle tacın alt kısmında ya da bir yönde daha yoğun. |
| 3 | Yarısından fazlasında çiçek ve genç sürgün kaybı. Salkımlar kahverengi ya da siyah, kurumuş ve sarkık. |

- **Gerekçe:** Taslakta "belirgin kısım" ile "büyük kısım" ayrımı ölçüsüzdü. Geç donda zarar genellikle tacın alt kısmında ve bahçenin çukur yerlerinde yoğunlaşır. Tacın üstü sağlam kalabilir. Bu bilgi değer ve not olarak yazılmalı.
- **Zamanlama:** Don belirtisi birkaç gün içinde görünür hale gelir. İki üç hafta sonra kararmış salkımlar dökülür ve iz kaybolur. Sabit tarihli ilkbahar ziyareti bunu kaçırabilir. Sahip ya da bölgeden "don oldu" haberi gelirse **olaya bağlı ek ziyaret** açılmasını öneriyorum (bkz. bölüm 5).
- **Karışan belirtiler:** Göz kurdunun sürgün ucunu kurutması ve mantar kaynaklı salkım yanıklığı dondan ayırt edilemeyebilir. Ayrımı uzman yapar. Personel sadece "kararmış salkım var mı" sorusunu cevaplar.
- **Güven:** orta. %50 sınırı için düşük.
- **Uzmana soru:** "Gaziantep'te fıstığın çiçek açma dönemi (çoğu yıl Nisan ortası–sonu) ile geç don riski ne sıklıkla çakışıyor? Don sonrası kaç gün içinde bakmak gerekir?"

#### 4.6 Zararlı belirtisi (`pest_sign_severity`, `pest_sign_type`) — Değiştir (önemli)

**a) "Kımıl" adı yanlış.** Kımıl (süne/kımıl) bir hububat zararlısıdır. Fıstıkta meyveyi emerek boş ya da lekeli iç yapan böcekler **fıstık kokarcalarıdır**. Kod zaten `stink_bug`, yani düzeltme yalnız Türkçe adda. Belgedeki ad **"Kokarca"** olsun.
- **Güven:** yüksek.

**b) Tür tablosu (öneri):**

| Tür (kod) | Hangi ziyarette görülür | Görünür belirti (görüntüden) | Personelin görebileceği |
| --- | --- | --- | --- |
| Psilla (`psylla`) | İlkbahar sonu, yaz (en yoğun Haziran–Ağustos) | Yaprakta parlaklık ve yapışkanlık (bal çiği). Yaprak üstünde ya da ağaç altında beyaz, şeker tanesi ya da pul gibi salgı. Bunun üstünde siyah küf (fumajin). Ağır durumda yaprakta sararma ve yaz ortasında yaprak dökümü | Evet: yapışkanlık, beyaz pul, siyah is |
| Göz kurdu (`bud_borer`) | İlkbahar, yaz başı | Sürgün ucunda ya da tomurcukta kuruma. Kurumuş uç sürgünde küçük delik. Sürgünün kolayca kırılması | Kısmen: "kuruyan sürgün ucu var mı" |
| Kokarca (`stink_bug`) | Yaz (Haziran–Temmuz); izleri hasatta | Meyve dış kabuğunda küçük koyu emgi noktaları. Yere erken dökülmüş yeşil meyve. Asıl zarar (boş ya da lekeli iç) ancak meyve kırılınca görülür | Zor. Yerde yeşil meyve sorusu sorulabilir |
| Diğer (`other`) | Tümü | Uzman notla yazar | — |

- **Ek tür önerisi (düşük güven):** Yaprakta leke ya da benekli kuruma (`leaf_spot`). Bu bir zararlı değil ama yazın görünür ve sahibi ilgilendirir. Kodlamada `pest_sign_type` yerine ayrı bir "yaprak belirtisi" alanı daha doğru olabilir. Pilot verisi gelene kadar "diğer" altında not olarak tutulsun.
- **Diğer başlığına girebilecekler (bilgi amaçlı, düşük güven):** Kabuklu bitler (dalda yapışık küçük kabuklar), kök ve gövde kurtları (gövde dibinde delik ve talaş), meyve içi zararlıları (dışarıdan görülmez).

**c) Şiddet kuralı — Değiştir.** Taslakta "hafif" zararlı belirtisi ağacı **Dikkat** sınıfına çıkarıyor. Yaz ziyaretinde hafif psilla belirtisi bölgedeki bahçelerin çoğunda neredeyse her ağaçta görülebilir. Bu kural yazın parselin büyük kısmını Dikkat'e boyar ve bilgi değeri kalmaz.
- **Öneri:** "Hafif" belirti ağaç sınıfını değiştirmesin, parsel ya da bölge düzeyinde `pest_sign` bulgusu olarak yazılsın. Ağaç sınıfını sadece "belirgin" etkilesin: **belirgin → Dikkat**. **Belirgin + yaprak dökümü ya da sürgün kaybı → Sorunlu**.
- **Güven:** orta.

**d) Hasat ziyaretinde de girilebilsin.** Psilla Ağustos'ta hâlâ etkili olabilir. Ağustos başındaki hasat ziyaretinde psilla belirtisi kaydedilemezse bilgi kaybolur.
- **Güven:** orta.

- **Uzmana soru:** "Pilot bahçelerde psilla, göz kurdu ve kokarca dışında sahibe bildirilmesi gereken ve görüntüden fark edilebilen başka bir zararlı ya da hastalık belirtisi var mı? Hafif psilla belirtisini ağaç sınıfına yansıtmamak sizce doğru mu?"

#### 4.7 Meyve yükü (`fruit_load_scale`) — Kabul + görünür ölçüt + karşılaştırma kuralı değişsin

| Değer | Görünür ölçüt (öneri) |
| --- | --- |
| 0 | Salkım yok ya da tek tük (birkaç salkım). |
| 1 | Az: Dalların kabaca üçte birinden azında salkım. |
| 2 | Orta: Dalların üçte biri ile üçte ikisi arasında salkım. |
| 3 | Yüklü: Dalların üçte ikisinden fazlasında salkım. Dallar yükten aşağı eğilmiş olabilir. |

- **Erkek ağaçlar** bu ölçeğe girmez ("uygulanamaz"). Karne dağılımına da katılmaz.
- **Değiştir:** Taslak, meyve yükünü **önceki yılın** aynı ziyaretiyle karşılaştırıyor. Fıstıkta var ve yok yılları çoğunlukla birbirini izler, bu yüzden önceki yılla karşılaştırma doğal olarak "çok düştü" ya da "çok arttı" gösterir ve sahibi yanıltır. Öneri: **Hem bir önceki yıl hem iki önceki yıl** (aynı faz) gösterilsin. Yorum iki yıl önceki ile yapılsın. Var ya da yok yılı notu yazılsın.
- **Zamanlama:** Haziran'da meyve dökümü henüz sürüyor olabilir. Yaz ziyareti için **Temmuz** daha uygun.
- **Güven:** Ölçek için orta. Periyodisite kuralı için yüksek.
- **Uzmana soru:** "Bu bahçelerde var ve yok yılı düzenli olarak birbirini izliyor mu, yoksa ağaçlar arasında karışık mı? Meyve yükünü Temmuz'da değerlendirmek uygun mu?"

#### 4.8 Hasat sonrası — Değiştir (ziyaret ikiye bölünsün ya da bulgu zamanlaması düzeltilsin)

- Hırsızlık, meyve olgunlaştığı ama hasat başlamadığı dönemde (Ağustos başı ve ortası) olur. "Hasat tamam mı" sorusu ise hasattan sonra (Eylül sonu–Ekim) cevaplanabilir. İkisi aynı ziyarette sorulursa biri yanlış zamandadır.
- **Öneri (iki seçenek):**
  - **A:** Paket 4 ziyaret kalacaksa hasat ziyareti **hasattan sonra** (Eylül sonu–Ekim) yapılsın. Hırsızlık izi "olası iz" olarak işaretlensin ve sahibe yüksek önem yerine **orta** önemle gitsin.
  - **B:** Yaz ziyareti Temmuz sonu ya da Ağustos başına kaydırılsın ve hırsızlık riski göstergesi orada sorulsun.
- **Hırsızlık izi yanlış alarm riski yüksek:** Meşru hasattan sonra da ağaç altında yaprak, sap ve kırık dal kalır. "Ağaç altında yığın" tek başına iz sayılmasın. İz için şu ölçütlerden en az biri gereksin:
  - **Hasat zamanından önce** boşaltılmış salkım sapları.
  - Komşu ağaçlar dolu iken tek tük boşaltılmış ağaçlar.
  - Tel ya da çitte yeni açılmış geçit.
- **Güven:** orta.
- **Uzmana soru:** "Bölgede fıstık hırsızlığı hangi tarihlerde yoğunlaşıyor? Meşru hasat artığını hırsızlık izinden fotoğrafta nasıl ayırırsınız?"

### 1.2 Zararlı belirtisi türleri ve görünür belirtileri (4.6)

Bkz. 1.1 içinde 4.6 bölümü. Özet: "kımıl" adı "kokarca" olsun, belirti tablosu ve mevsim sütunu eklensin, "hafif" ağaç sınıfını değiştirmesin, psilla hasat ziyaretinde de girilebilsin.

### 1.3 Yaş sınıfı eşikleri (bölüm 3) — Değiştir

**a) Ad değişikliği:** Görüntüden gerçek yaş bilinemez. Alanın adı sahibe **"büyüklük sınıfı"** olarak gösterilsin. Kod ve iç kullanımda "yaş sınıfı" kalabilir. Gaziantep'te birçok eski bahçe, yerinde aşılanmış yaşlı menengiç ya da buttum ağaçlarından oluşur: anaç gövdesi çok kalın ve yaşlı, aşılı taç ise görece genç olabilir. Gövde çapı bu ağaçlarda yaşı abartır.

**b) Eşikler (öneri):**

| Sınıf | Gövde çapı (aşı yerinin üstünde, yaklaşık yerden 50 cm) | Taç çapı | Taramadan görülebilecek ölçüt |
| --- | --- | --- | --- |
| Fidan | < 5 cm (bilekten ince) | < 1,5 m | Boy çoğunlukla insan boyundan kısa. Çoğunlukla destek kazığı, koruma kabı ya da torba var. Taç belirgin değil, birkaç dal. |
| Genç | 5–12 cm | 1,5–3 m | Boy insan boyu civarında ya da biraz üstünde. Ana kollar ince (bilek kalınlığı). Tacın arkasından sıra açıkça görünüyor. |
| Verimli | 12–35 cm | 3–6 m | Taç komşu ağaca yaklaşıyor. Ana kollar kol kalınlığında ya da daha kalın. Gövde yetişkin bir baldır kalınlığında ya da daha kalın. |
| Yaşlı | > 35 cm ya da belirgin yaşlılık izi | > 6 m ya da gençleştirilmiş taç | Gövde bel kalınlığında. Ya da gövdede oyuk, büyük eski kesim yerleri, sertleşmiş kabuk. Ya da kalın kesilmiş kolların üstünde ince yeni kollar (gençleştirme budaması). |
| Belirsiz | — | — | Gövde görünmüyor ya da ölçütler çelişiyor. |

- **Ölçüm yüksekliği — Değiştir:** Taslak çapı 30 cm'de ölçüyor. Gaziantep'te aşı çoğunlukla toprağa yakın yapılır ve aşı yerindeki kalınlaşma 30 cm civarında ölçümü bozar. Bu yüzden **aşı yerinin üstünde, yaklaşık 50 cm'de** ölçmeyi öneriyorum. Aşı yeri görünmüyorsa ölçüm 50 cm'de alınsın.
- **Çelişki kuralı:** Gövde ve taç farklı sınıfa düşerse **taç** kazansın ve not yazılsın ("kalın anaç, genç taç"). Gerekçe: Verimi ve bakım ihtiyacını taç belirler. Kalın gövdeli ama küçük taçlı ağaç (yeniden aşılanmış ya da sert gençleştirilmiş) "genç" muamelesi görmeli.
- **Ölçüm yöntemi:** Envanterde ağacın yeri üçgenlemeyle biliniyor, panoramanın ağaca uzaklığı da biliniyor. Bu yüzden gövde genişliği piksel ölçüsünden yaklaşık santimetreye çevrilebilir. Taç çapı da aynı yolla ölçülebilir. İleride `algorithm` kaynaklı bir ölçüm olarak eklenebilir (`trunk_diameter_cm`, `crown_diameter_m`). O zamana kadar ofis kişisi gözle ve yukarıdaki görünür ölçütlerle karar versin.
- **Güven:** **düşük–orta.** Kuru tarımda büyüme yavaştır, sulu bahçede hızlıdır. Aynı yaşta iki kat fark olabilir. Sınıf eşiklerinin gerçek uzman ve pilot bahçe ölçümleriyle ayarlanması gerekir.
- **Uzmana soru:** "Pilot bahçelerde 10, 20 ve 40 yaşlarındaki tipik ağaçların gövde çapı ve taç çapı ne kadar? Aşı genelde hangi yükseklikte yapılmış? Yerinde aşılanmış menengiçler için ayrı bir 'aşılı yaşlı anaç' notu gerekir mi?"

### 1.4 Kışın kuru kararının kanıt kuralı (bölüm 5) — Değiştir (somut test eklensin)

**Öneri:** Kışın (yapraksız dönemde) "Kuru" sınıfı **sadece uzman** tarafından ve şu kanıtlarla verilir:

1. **Yakın plan:** Gövde ve dip çekimi, artı **farklı yönlerden en az üç dal ucunun** yakın planı.
2. **Personel testleri** (her dal için; ziraat bilgisi gerektirmez):
   - **Tomurcuk:** Dal ucunda dolgun tomurcuk var mı?
   - **Bükme:** İnce dal (kalem kalınlığında) bükülünce esniyor mu, "çıt" diye kırılıyor mu?
   - **Kazıma:** Kalem kalınlığındaki bir dalda tırnakla ya da çakının ucuyla kabuk 1 cm kazındığında altı yeşil ve nemli mi, kahverengi ve kuru mu? Kazınan yerin yakın planı çekilir.
3. **Karar:** Üç dalın hepsinde (tomurcuk yok + kırılıyor + kabuk altı kahverengi) **ve** gövdede canlı belirti yoksa uzman "Kuru" verebilir. Sahibe gösterilen ad **"Kuru (kış gözlemi; ilkbaharda doğrulanacak)"** olsun.
4. **Dip sürgünü istisnası:** Aşılı kısım kuru ama dipten (anaçtan) canlı sürgün varsa bkz. bölüm 2.3: Sınıf Kuru, desen `top_dead_base_alive`, not "anaç canlı".
5. **Kanıt eksikse:** Kışın Kuru verilmez. Ağaç `dead_branch_scale = 3` ile **Sorunlu** olur, not düşülür ve ilkbahar yakın plan listesine otomatik girer (taslaktaki kural korunur).
6. **Önceki ziyaret varsa:** Önceki yapraklı ziyarette (yaz ya da hasat) ağaç yapraklıydı ve şimdi kuru görünüyorsa bu ani bir değişimdir. Zorunlu incelemeye girer ve bulgu **yüksek** önemle değerlendirilir.

- **Gerekçe:** Kazıma testi meyvecilikte yaygın ve basit bir canlılık kontrolüdür. Uzaktan çalışan uzmana yalnız fotoğrafa bakmaktan çok daha güçlü bir kanıt verir. Fıstık kışın uzun süre derin dinlenmede kalır. Canlı ama zayıf bir ağaç kışın kuru görünebilir, bu yüzden en az üç farklı dal istenir.
- **Dikkat:** Kazıma ağaca küçük bir yara açar. Sözleşmede sahibin bu teste izin verdiği yazılmalı. Test sadece kuru şüphesi olan ağaçlarda yapılmalı.
- **Güven:** Kazıma ve bükme testinin geçerliliği için orta–yüksek. "Üç dal" sayısı için orta.
- **Uzmana soru:** "Fıstıkta kış ortasında kabuk altı rengi canlılığı güvenilir gösterir mi? Kaç dal yeterli? Sahibin izni olmadan bu testi yapmak sorun olur mu?"

### 1.5 Yakın plan çekimleri ve soruları (bölüm 7) — Değiştir

**Genel kurallar (ekleme):**
- Her soruda **"Bilmiyorum / göremedim"** seçeneği olsun. Bu, ilke 4 ("belirsizlik saklanmaz") gereğidir. Evet/hayır'a zorlanan personel tahmin eder.
- Sorular personelin **gördüğünü ya da dokunduğunu** sorar; ziraat terimi içermez.
- Çekim sırası her ziyarette aynıdır: önce uzak (taç), sonra orta (gövde), en son yakın. Personel ağaca yaklaşırken çeker, geri dönmez.
- **Yön kuralı:** Tekrarlanabilirlik için gövde ve taç çekimi ağacın **güney tarafından, kuzeye bakarak** yapılsın. Böylece Türkiye'de öğle saatlerinde güneş personelin arkasında kalır, ağaç cepheden aydınlanır ve her ziyaret aynı yüzü gösterir. Uygulama pusulayla yönlendirir. Sıra düzeni buna izin vermezse en yakın koridor kullanılır ve yön kaydedilir.

**Mevsim başına çekimler ve sorular (öneri):**

| Mevsim | Çekimler | Sorular (her birinde "göremedim" seçeneği var) |
| --- | --- | --- |
| **Kış** | 1. Taç: ağacın tamamı, 6–8 m'den · 2. Gövde ve dip: 1–1,5 m'den, diz hizasından · 3. Yakın: Varsa yara, oyuk ya da zamk; yoksa bir dal ucu ve tomurcuğu · (4. Sadece kuru şüphesinde: üç dal ucu ve kazıma yeri, bkz. 1.4) | 1. Gövdede yara, oyuk ya da kabuğu kalkmış yer var mı? · 2. Gövdenin dibinden ya da topraktan çıkan ince dallar var mı? Varsa kaç tane: birkaç / çok? · 3. Ağaçta açık renkli, yeni kesilmiş dal yeri var mı? · 4. Kuru görünen kalın dal (kol) var mı? · 5. Gövdede ya da dipte reçine gibi sertleşmiş damla var mı? |
| **İlkbahar** (Nisan ortası–Mayıs ortası) | 1. Taç · 2. Çiçek ya da sürgün salkımı, 20–30 cm'den · 3. Yaprak, 20–30 cm'den (alt yüzü dahil) | 1. Ağaçta çiçek salkımı var mı? · 2. Salkıma dokununca eline sarı toz bulaşıyor mu? (erkek ağaç) · 3. Kararmış ya da kurumuş salkım veya sürgün var mı? · 4. Ucu kurumuş genç sürgün var mı? · 5. Yapraklar yapışkan mı ya da üstünde siyah is var mı? |
| **Yaz** (Temmuz) | 1. Taç · 2. Meyve salkımı, 30 cm'den · 3. Yaprak, 20–30 cm'den (üst ve alt yüz) | 1. Ağaçta meyve salkımı var mı? · 2. Yapraklar yapışkan ya da parlak mı? · 3. Yapraklarda ya da ağaç altında beyaz, şeker tanesi gibi pul var mı? · 4. Yaprakta siyah is var mı? · 5. Ağaç altında çok sayıda dökülmüş yeşil meyve var mı? · 6. Dalda kurumuş, kahverengi yapraklar asılı mı? |
| **Hasat** (hasattan sonra) | 1. Taç · 2. Varsa kırık dal: kırık yerin gövdeyle bağlantısını gösteren 1–2 m'lik çekim · 3. Ağaç altı: tacın altındaki toprak, 2–3 m'den | 1. Ağaçta toplanmamış salkım kalmış mı? · 2. Kırık ya da yarılmış dal var mı? · 3. Ağaç altında yaprak, sap ya da kopmuş dal yığını var mı? · 4. Ağacın çevresinde boyunu aşan kuru ot ya da yığın var mı? |

- **Gerekçe:**
  - Kışın taç ilk sıraya alındı, çünkü kuru dal ve budama yargısı tacın tamamına dayanır.
  - "Çiçekler erkek mi (iri, sık salkım)?" sorusu personel için belirsizdi. Polen tozu dokunarak ayırt edilebilir ve kesin bir ölçüttür. Polen döneminin kısa olduğu ve ziyaretin buna denk gelmeyebileceği unutulmamalı. Denk gelmezse personel "göremedim" der ve karar fotoğraftan uzmana kalır.
  - Psillanın beyaz pul gibi salgısı personelin kolayca gördüğü bir işarettir.
  - "Dalda kurumuş yaprak asılı" sorusu ani kuruma belirtisidir ve kaçırılmaması gerekir (bkz. bölüm 2.3).
  - "Yangın riski" için kuru ot sorusu eklendi; taslakta bulgu türü vardı ama sorusu yoktu.
- **Güven:** Çekimler için orta–yüksek. Erkek ağaç polen sorusu için orta. Yön kuralı için orta.
- **Uzmana soru:** "Erkek ve dişi çiçeği bir saha personeline en kolay nasıl ayırt ettirirsiniz? Kışın tomurcuk şeklinden cinsiyet ayırt edilebiliyor mu (erkek tomurcuk daha iri ve yuvarlak diye biliniyor)? Psilla için en iyi tek fotoğraf hangisi: yaprak alt yüzü mü, sürgün ucu mu?"

### 1.6 Bulgu türleri listesi ve tipik önemleri (bölüm 8) — Kısmen değiştir

**Mevcut türler:**

| Kod | Taslak önem | Öneri | Gerekçe |
| --- | --- | --- | --- |
| `dead_tree` | Yüksek | **Değiştir:** Tek ağaç ve önceden zayıfladığı biliniyorsa **orta**. Önceki yapraklı ziyarette canlıydı ve şimdi kuruysa ya da aynı ziyarette bir bölgede 2+ yeni kuruma varsa **yüksek** | Her kuru ağaç için hemen bildirim sahibi yorar. Ani ya da kümelenen kuruma ise hızlı bakım gerektirir. |
| `missing_tree` | Yüksek | **Kabul.** Kütük ya da kesim izi varsa notta "kesilmiş" yazılsın | Bir ağacın izinsiz kesilmesi sahip için kritik bir bilgidir. |
| `dead_branch` | Orta | **Kabul** (ölçek 2–3) | |
| `trunk_damage` | Orta | **Kabul.** Ölçek 3 ve kök boğazını saran durumlarda uzman yüksek seçebilir | |
| `pest_sign` | Orta | **Değiştir:** Psilla belirgin ve parselde yaygınsa **yüksek** (zamana duyarlı) | Psilla yazın birkaç hafta içinde yaprak dökümüne yol açabilir. Raporu beklemek müdahaleyi geciktirir. |
| `frost_damage` | Orta | **Kabul** | Hemen yapılacak bir şey genellikle yoktur; kayıt ve verim beklentisi için önemlidir. |
| `branch_break` | Orta | **Kabul** | |
| `theft_trace` | Yüksek | **Değiştir:** "Olası iz" olarak **orta**. Uzman en az iki ölçütle (bkz. 4.8) emin olursa yüksek | Yanlış alarm riski yüksek ve sahibi bahçıvanıyla karşı karşıya getirebilir. |
| `fire_risk` | Yüksek (hasat) | **Kabul.** Haziran–Eylül arasında yüksek, diğer aylarda düşük | |
| `drought_stress` | Orta | **Kabul** (parsel ya da bölge düzeyi) | |
| `irrigation_leak` | Düşük | **Kabul** | |
| `unpruned` | Düşük | **Değiştir: Bilgi**, uzman gerekli görürse | Bkz. 4.3; fıstıkta her yıl budama şart değildir. |
| `new_planting` | Bilgi | **Kabul** | |
| `other` | Uzman seçer | **Kabul** | |

**Eklenmesi önerilen türler:**

| Kod | Bulgu | Tipik önem | Not |
| --- | --- | --- | --- |
| `canopy_dieback` | Belirgin kuruma deseni (bkz. 2.3) | Orta. Ani kuruma (dalda asılı kuru yaprak) varsa **yüksek** | |
| `basal_sprouts` | Yoğun dip sürgünü | Düşük | Çoğunlukla bölge ya da parsel düzeyinde tek bulgu olarak yazılır. |
| `regraft_candidate` | Aşılı kısmı kurumuş ama anacı canlı ağaç | Bilgi | Sahibe "yeniden aşılama sorulabilir" denir (uzman görüşü). |
| `ungrafted_tree` | Aşısız ağaç | Bilgi | Envanter raporunda toplu verilir. |
| `pollinizer_ratio` | Erkek ağaç oranı ya da dağılımı alışılmış aralığın dışında | Bilgi | İlkbahardan sonra, parsel düzeyi. |
| `animal_damage` | Hayvan zararı: otlatma, kemirme, kabuk soyma | Orta (fidanda yüksek) | Köy bahçelerinde keçi ve koyun otlatması genç ağaçlar için ciddi bir risktir. |

- **Güven:** orta. `animal_damage` için orta–düşük; pilot bahçelerin konumuna bağlı.
- **Uzmana soru:** "Sahibe raporu beklemeden bildirilmesi gerektiğini düşündüğünüz bulgular hangileri? Bu listede gereksiz ya da eksik bir tür var mı?"

### 1.7 Genel durum skoru ağırlıkları (bölüm 9) — Değiştir

- **Ağırlıklar (öneri):** Sağlıklı 100, Dikkat **70**, Sorunlu **25**, Kuru 0.
- **"Yok" sınıfı:** Yalnız **kaybolduğu ziyarette** 0 ile hesaba girsin. Sonraki ziyaretlerde ağaç "kayıp" durumundadır ve hesaptan çıkar; yer artık boş yer sayılır. Gerekçe: Yıllar önce kaybolmuş bir ağaç her karnede skoru düşürmemeli. Boş yerler envanter boyutunda zaten gösteriliyor.
- **Dikkat 60 yerine 70:** Bu sınıfın tanımı "bu sezon müdahale önerilir" ve çoğu durum geri döndürülebilir. Ağaçların tümü Dikkat olan bir parselin "60" alması sahibe başarısızlık gibi okunur. 70 "iyi değil ama kötü de değil" algısına daha yakın.
- **Mevsim uyarısı:** Kış skorunda daha az ölçek girilir, bu yüzden yaz skoru kış skorundan sistematik olarak farklı olur. Trend **aynı mevsimin önceki yılıyla** karşılaştırılsın. Farklı mevsimler arasında trend oku gösterilmesin ya da "farklı mevsim" notu düşülsün.
- **Değerlendirilmemiş ağaçlar:** Hesaba girmez (kabul). Ancak oranları %5'i geçerse skorun yanında "ağaçların %X'i değerlendirilemedi" uyarısı çıksın.
- Erkek ağaçlar, fidanlar ve yaşlı ağaçlar ayrıca ağırlıklandırılmasın. Basitlik daha önemli.
- **Güven:** düşük–orta. Ağırlıklar bir değer yargısıdır, bilimsel bir dayanağı yoktur. Pilot sahiplerinin skoru nasıl okuduğu ölçülmeli.
- **Uzmana soru:** "Sağlıklı, Dikkat ve Sorunlu ağaçların karışımından oluşan bir parsel için sahibe söyleyeceğiniz genel yargı ne olurdu? Skor sizin yargınıza yakın çıkıyor mu?"

### 1.8 AI güven eşiği ve kalite örneklemi oranı (bölüm 6) — Değiştir

- **Güven eşiği:** %70 başlangıç değeri olarak **kabul**. Ancak genel amaçlı bir görsel LLM'in kendi verdiği güven skoru gerçek doğrulukla örtüşmeyebilir. Bu yüzden eşik bir pilot ölçümüyle ayarlanmalı: Uzman kararıyla AI önerisini eşleştir, güven aralığına göre uyumu ölç ve eşiği "uyum ≥ %90" olan aralığın altına koy.
- **Ölçeğe göre eşik:** Kuru dal ve gövde ölçeği görüntüden en zor değerlendirilen ölçeklerdir. Bu ölçeklerde ilk sezon AI önerisi ne olursa olsun 2 ve üstü değerler zorunlu incelemeye girsin.
- **Kalite örneklemi:** Toplu onay açıldığında örneklem başlangıçta **%10 olsun, ama ziyaret başına en az 20 ağaç**. Aynı mevsimde art arda iki ziyarette örneklem uyumu %90'ı geçerse %5'e insin.
- **Durdurma kuralı:** Örneklemde uyum %85'in altına düşerse o ziyaretin toplu onayı iptal edilsin ve kalan ağaçlar tek tek incelemeye gitsin. Bu eşik MVP başarı ölçütündeki "gözlem uyumu %85" ile aynı.
- **İlk mevsimler:** Her mevsimin **ilk ziyaretinde** toplu onay kapalı kalsın (v0.1'deki gibi). Sebep: Her mevsimin görüntüsü farklıdır ve AI'ın o mevsimdeki başarısı bilinmez.
- **Güven:** orta. Sayılar istatistiksel bir hesaba değil, ihtiyatlı bir başlangıç tercihine dayanıyor.
- **Uzmana soru:** "Bir ziyarette AI ile ne kadar uyuşmazlık görürseniz o ziyaretteki AI önerilerine güvenmezsiniz?"

### 1.9 Kapsama eşiği (bölüm 10) — Kısmen değiştir

- **Periyodik ziyaret:** %95 **kabul**.
- **Envanter:** **%98**. Gerekçe: Envanterde kaçırılan ağaç sonraki bütün ziyaretlere eksik olarak taşınır. MVP de bunu bir risk olarak yazıyor.
- **Fidanlar:** Ayrı raporlansın. Envanterde kapsanmayan her fidan ya da boş yer doğrulama turuna girsin.
- **Kör nokta:** Kural kabul. Ancak kuru tarımda ağaç aralığı çoğunlukla 7–10 m'dir ve 10×10 m'lik bir hücreye 1–2 ağaç düşer. "En az 2 kapsanmayan ağaç" kuralı geniş aralıklı bahçede kör noktayı hiç yakalamayabilir. Ağaç aralığı 8 m'yi aşıyorsa hücre 20×20 m olsun ya da kural "art arda 2 kapsanmayan ağaç" olsun.
- **Güven:** orta. Hücre boyutu önerisi için orta–düşük (pilot bahçelerin dikim aralığına bağlı).
- **Uzmana soru:** "Pilot bahçelerin sıra arası ve sıra üzeri dikim aralıkları ne kadar?"

### 1.10 Referans fotoğrafların seçimi (Ek A)

Bkz. bölüm 4.3.

---

## 2. Yeni ağaç alanları: dip sürgünü ve belirgin kuruma

### 2.1 Neden ayrı alan

Şu an iki bilgi doğrulama listesindeki "çok gövdeli" maddesine sıkıştırılmış. Üç ayrı kavram var ve karışmamaları gerekiyor:

| Kavram | Ne | Sabit mi | Önerilen yer |
| --- | --- | --- | --- |
| Çok gövdeli | Ağacın yapısı: dipten ya da yerden iki veya daha fazla kalın gövde | Sabit (yıllar içinde değişmez) | **Envanter alanı** `stem_form` (`single`, `multi`, `unsure`) |
| Dip sürgünü | Dipten ya da kök çevresinden çıkan ince, genç sürgünler | Değişir (temizlenir, yeniden çıkar) | **Ziyaret ölçümü** `basal_sprout_level` |
| Belirgin kuruma | Tacın kuruma **deseni** | Değişir | **Ziyaret ölçümü** `dieback_pattern` |

- **Gerekçe:** Çok gövdelilik genellikle eski bir dip sürgününün büyümesiyle ya da üst kısmı kuruyup dipten yeniden sürmüş bir ağaçtan oluşur. Ama bir kez oluştuktan sonra kalıcı bir yapıdır. Dip sürgünü ise bahçıvan temizledikçe kaybolur, sonra yeniden çıkar. Bunlar envanterde tek bir "sabit" bayrak olarak tutulursa sonraki ziyaretlerde yanlış kalır.
- `stem_form` istenen iki alanın dışında, ama "çok gövdeli" maddesini temizlemek için gerekli.
- **Güven:** yüksek.

### 2.2 Dip sürgünü — `basal_sprout_level`

**Türü:** Kategori (3 değer + değer girilmemesi). Bilgi ağacın sağlığını değil bakım durumunu gösterdiği için 0–3 ölçek gereksiz bir incelik olur.

| Değer | Kod | Görünür ölçüt |
| --- | --- | --- |
| Yok | `none` | Gövde dibinde ve tacın altındaki toprakta yeşil ya da odunsu ince sürgün yok. |
| Birkaç | `few` | 1–5 ince sürgün (kalem kalınlığında ya da daha ince), boyu yaklaşık diz hizasını geçmiyor. |
| Yoğun | `dense` | 5'ten fazla sürgün, ya da gövde dibini çevreleyen bir öbek, ya da boyu bel hizasını geçen ya da bilek kalınlığına ulaşmış sürgün. |
| (girilmedi) | — | Dip görünmüyor: ot, hortum, açı. Not yazılır. |

- **Ek bayrak:** Sürgün **aşı yerinin altından** mı çıkıyor? Uzman yakın plandan karar verirse notta yazar. Aşı altından çıkan sürgün anaç sürgünüdür. Bırakılırsa zamanla aşısız ikinci bir gövdeye dönüşebilir.
- **Mevsim:**
  - En iyi zaman **hasat ziyareti** (Eylül–Ekim): Sürgünler yapraklı ve otlar kurumuş ya da biçilmiş.
  - **Kış** ve **envanter**: Otlar kısa ve dip görünür, ama yapraksız ince sürgünler panoramada zor seçilir. Yakın plan sorusuyla desteklenmeli.
  - İlkbahar ve yaz: Ot uzunsa dip çoğunlukla görünmez. İsteğe bağlı.
- **Kim değerlendirir:**
  - **Envanter:** Ofis kişisi panoramadan ilk işareti koyar. Bu işaret ağacın sabit özelliği değil, **envanter ziyaretinin ölçümü** olarak kaydedilir. Kaynak sorunu için bkz. bölüm 5.
  - **Periyodik ziyaret:** AI panoramadan önerir. Personel yakın planda "Gövdenin dibinden ya da topraktan çıkan ince dallar var mı? Birkaç mı, çok mu?" sorusunu cevaplar. Uzman karar verir.
- **Genel sınıfa etkisi:** Yok. Dip sürgünü sağlık değil bakım göstergesidir. Karnede **bakım uyumu** satırına girer ("yoğun dip sürgünlü ağaç: 14").
- **Sahibe dil (örnek):** "14 ağacın dibinde yoğun dip sürgünü görüldü. Dip sürgünleri ağacın su ve besinini paylaşır. Bahçıvanınızla temizlenmesini konuşabilirsiniz." Uzman isterse öneriye ekler: "Aşı yerinin altından çıkan sürgünler kökten temizlenmeli."
- **Bulgu:** `basal_sprouts`, düşük önem, çoğunlukla bölge ya da parsel düzeyinde tek bulgu.
- **Güven:** orta. Sayı sınırları (5, diz, bel) için düşük–orta.
- **Uzmana soru:** "Dip sürgününü kaç değerle izlemek size yeter? Pilot bahçelerde anaç sürgünü (aşı altı) ile aşı üstü sürgün ayrımı sahibe ayrıca söylenmeli mi?"

### 2.3 Belirgin kuruma — `dieback_pattern`

**Türü:** Kategori. Bu alan kurumanın **ne kadar** olduğunu değil **nasıl** dağıldığını söyler. Miktar `dead_branch_scale`'de kalır.

| Değer | Kod | Görünür ölçüt | Uzman için anlamı (sahibe teşhis olarak söylenmez) |
| --- | --- | --- | --- |
| Desen yok | `none` | Kuru dal yok ya da dağınık, belirli bir düzeni yok. | — |
| Uçlardan geriye | `tip_dieback` | Birçok dalda kuruma uçtan başlıyor ve geriye doğru ilerliyor. Dalın ucu kuru, dibi canlı. | Kuraklık, zararlı ya da genel zayıflık olabilir. |
| Tek taraflı | `one_sided` | Tacın bir yönü ya da bir ana kol tümüyle kurumuş, diğer taraf canlı. | Gövde, kök ya da o kola ait bir sorun olabilir. |
| Tepeden aşağı | `top_down` | Tacın üst kısmı kuru ya da seyrek, alt kısım canlı. Kuruma genel. | Kök ya da su sorunu, yaşlılık olabilir. |
| Üstü kuru, dibi canlı | `top_dead_base_alive` | Aşılı taç ve gövdenin üstü tümüyle kuru, dipten canlı sürgün çıkıyor. | Aşı üstü ölmüş, anaç canlı. Yeniden aşılama mümkün olabilir. |

**Ek bayrak — `dried_leaves_attached` (evet / hayır):** Yapraklı dönemde (Mayıs–Eylül) kurumuş, kahverengi yapraklar dökülmeden dalda asılı duruyor. Bu, **ani kuruma** belirtisidir: Ağaç ya da dal kısa sürede su alamaz olmuştur. Ayrı bir alan olmasının sebebi şudur: Bu bulgu desenden bağımsız olarak yüksek önemlidir ve kaçırılmamalıdır.

**`dead_branch_scale` ve ağaç durumuyla sınır (çakışmama kuralı):**

| Soru | Hangi alan cevaplar |
| --- | --- |
| Tacın ne kadarı kuru? | `dead_branch_scale` (0–3) |
| Kuruma nasıl dağılmış? | `dieback_pattern` (sadece `dead_branch_scale ≥ 1` iken girilir; 0 ise otomatik `none`) |
| Ağaç bütünüyle ölü mü? | Genel sınıf **Kuru** (aşılı kısımda canlı sürgün ya da yaprak yok). Bu durumda `dead_branch_scale` girilmez, `dieback_pattern` sadece `top_dead_base_alive` olabilir. |
| Ağaç yerinde mi? | Genel sınıf **Yok** ve ağaç durumu **kayıp**. Bu durumda hiçbir ölçek girilmez. |

**Kuru sınıfı kuralında açıklık (öneri):** Bölüm 5'teki "canlı sürgün ya da yaprak yok" ifadesi şöyle olsun: "**Aşılı kısımda** (taçta ve gövdede) canlı sürgün ya da yaprak yok. Dipten ya da anaçtan çıkan sürgünler ağacı canlı saymaz." Bu durumda desen `top_dead_base_alive` olur ve `regraft_candidate` bilgi bulgusu yazılabilir. Gerekçe: Sahip için verim veren ağaç ölmüştür. Ama sökülmemesi ve yeniden aşılanabileceği bilgisi değerlidir.

**Genel sınıfa etkisi (öneri):**
- `one_sided` ya da `top_down` → en az **Dikkat**.
- `dried_leaves_attached = evet` → en az **Sorunlu**.
- `tip_dieback` → tek başına sınıfı değiştirmez, `dead_branch_scale` belirler.

**Mevsim ve kim:**
- En güvenilir mevsimler **yaz** ve **hasat**: Yaprak var, kontrast yüksek. İlkbaharda da girilebilir.
- **Kış:** Sadece uzman, yakın plan kanıtıyla girer. AI kışın bu alanı önermez.
- **Envanter:** Ofis kişisi açık desen gördüğünde işaretler (envanter ziyaretinin ölçümü). Bu ağaçlar doğrulama listesine girer.
- **Personel soruları:** "Ağacın bir tarafı ya da kalın bir kolu tamamen kurumuş mu?" ve (yapraklı dönemde) "Dallarda kurumuş, kahverengi yapraklar asılı mı?"
- **Türü:** Ziyaret ölçümü.

**Sahibe dil (örnek):**
- `one_sided`: "S5-12: Ağacın kuzey tarafındaki kalın kol tamamen kurumuş. Diğer taraf canlı."
- `top_dead_base_alive`: "S7-03: Ağacın aşılı kısmı kurumuş, dipten canlı sürgün çıkıyor. Ağacı sökmeden önce yeniden aşılama yapılıp yapılamayacağını uzmana ya da bahçıvanınıza sorabilirsiniz."
- `dried_leaves_attached`: "S2-08: Dallarda dökülmemiş kuru yapraklar var. Bu, ağacın kısa sürede kuruduğunu gösteren bir belirtidir. Yakından baktırmanızı öneririz." (yüksek önem)

**Kod adları:** `dieback_pattern` (kategori: `none`, `tip_dieback`, `one_sided`, `top_down`, `top_dead_base_alive`) · `dried_leaves_attached` (evet/hayır) · `basal_sprout_level` (kategori: `none`, `few`, `dense`) · `stem_form` (envanter: `single`, `multi`, `unsure`).

- **Güven:** Kavram ayrımı için orta–yüksek. Desen kategorilerinin sahada tutarlı ayırt edilmesi için orta. `top_dead_base_alive` ağacına Kuru deme kararı için **orta–düşük** (bu bir politika kararıdır).
- **Uzmana soru:** "Aşılı kısmı kurumuş ama dipten canlı ağaca sahibe 'kuru' mu dersiniz, 'sorunlu' mu? Bu desen kategorileri uzaktan ön değerlendirme için size yeterli bilgi veriyor mu? 'Dalda asılı kuru yaprak' görüldüğünde ne kadar hızlı haber verilmeli?"

---

## 3. Envanter raporu içeriği

**Genel kurallar:**
- Rapor **bir sayım ve harita raporudur**. Sağlık sınıfı ve genel skor içermez, çünkü metodolojiye göre envanterde sağlık ölçeği girilmez. Ama envanterde göze çarpan durumlar "ilk gözlem" olarak **sayı halinde** verilir (bkz. bölüm 3.7).
- Dil sade olmalı. "Yer", "ağaç", "boş yer" gibi kelimeler ilk geçtikleri yerde bir cümleyle tanımlanmalı.
- Rapor uzman imzalı olmalı. Sınır onayı beklemedeyse rapor **"Taslak — sınır onayınızı bekliyor"** başlığını taşır.
- Teşhis yok. Her ifade "görüldü" ya da "sayıldı" kalıbıyla yazılır.
- **Güven:** Bölüm yapısı için orta–yüksek. Uyarı eşikleri için orta.

| # | Bölüm | Ne gösterilir | Sayılar | Uyarılar |
| --- | --- | --- | --- | --- |
| 1 | **Kapak** | Parsel adı, il/ilçe/köy, envanter tarihi, uzman adı ve imza tarihi, metodoloji sürümü | — | Sınır ibaresi: "Haritadaki sınır, sizin ya da yetkilendirdiğiniz kişinin gösterdiği kullanım sınırıdır; tapu sınırı değildir." |
| 2 | **Kısa özet** | 3–5 cümle. Örnek: "Bahçenizde 312 yer saydık. 287'sinde ağaç var, 21'i boş, 4 ağaç sıraların arasında. Sizin tahmininiz 300 ağaçtı." | Yer, ağaç, boş yer, sıra arası ağaç; beyan edilen tahmin ile fark | Fark %10'u geçerse: "Sayım tahmininizden belirgin farklı. Haritaya bakıp eksik ya da fazla gördüğünüz bir bölge varsa bize yazın." |
| 3 | **Kullanım sınırı** | Harita üstünde sınır çizgisi; köşe işaretleri; sınır işaretlerinin fotoğrafları (taş, çit, duvar, yol) | Alan (dönüm ve m²); beyan edilen alan ile fark | Sınır onaylanmadıysa onay düğmesi. Alan farkı %10'u geçerse not. Sınırı sahadaki kişi göstermediyse (telefonla gösterildiyse) not. |
| 4 | **Ağaç haritası ve kodlar** | Her yerin koduyla harita; kodun nasıl okunduğu ("S5-12 = 5. sıranın 12. yeri"); başlangıç köşesi ve sıra yönü oku | — | "Kodlar bundan sonraki bütün raporlarda aynı kalır. Bahçıvanınızla konuşurken kodu kullanabilirsiniz." |
| 5 | **Boş yerler** | Haritada boş yerler ayrı işaretle; kümelendikleri bölgeler | Boş yer sayısı ve yerlere oranı | Boş yer oranı %10'u geçerse: "Bahçede kayda değer sayıda boş yer var. Yeniden dikim isterseniz uzmanımız uygun yerleri gösterebilir." (uzman görüşü) |
| 6 | **Bahçe yapısı** | Büyüklük sınıfı dağılımı (fidan, genç, verimli, yaşlı, belirsiz); aşılı, aşısız, belirsiz; çok gövdeli ağaçlar; beyan edilen çeşitler | Sınıf başına ağaç sayısı ve yüzdesi; aşısız ağaç sayısı | Aşısız ağaç varsa: "N ağaç aşısız görünüyor. Aşısız ağaçlar fıstık vermez; aşılatmak isteyip istemediğinizi düşünebilirsiniz." Cinsiyet için sabit not: "Erkek ve dişi ağaçları ilkbahar ziyaretinde çiçeklerden belirleyeceğiz." |
| 7 | **İlk gözlemler** | Envanterde göze çarpan durumlar; harita filtresiyle | Kuru görünen ağaç; belirgin kuruma deseni görülen ağaç; yoğun dip sürgünlü ağaç; gövdesinde görünür yara olan ağaç | Her satırda: "Bu bir sağlık değerlendirmesi değildir; ilk sayımda görüleni gösterir. İlk periyodik ziyarette yeniden bakılacak." Kışın kuru görünen ağaçlar için: "ilkbaharda doğrulanacak". |
| 8 | **Altyapı** | Kuyu, havuz, damla sulama hattı, çit, kapı, kulübe; harita üstünde | Her öğe için sayı ya da uzunluk | — |
| 9 | **Denetim güveni** | Bu raporun ne kadar veriye dayandığı | Kapsama oranı; panorama sayısı; doğrulama turunda yerinde bakılan ağaç sayısı; belirsiz kalan ağaç sayısı | Kapsama eşiğin altındaysa ve uzman kabul ettiyse gerekçesi. Belirsiz kalan ağaç varsa: "N ağacı görüntüden kesin belirleyemedik; ilk ziyarette yerinde bakılacak." |
| 10 | **Sırada ne var** | Sonraki ziyaret türü ve tarihi; o ziyarette nelere bakılacağı | — | — |
| 11 | **Sizden beklenenler** | Sınır onayı; sayıya itiraz ya da soru | — | "Haritada yanlış gördüğünüz bir yer varsa o ağaca dokunup soru bırakın." |

- **Sahibe gösterilmeyecekler:** Personel kimliği (kısa kod dışında), AI önerileri, ofis tıklama süreleri, ham kalite skorları.
- **Uzmana soru:** "Envanter raporunda 'kuru görünen' ağaç sayısını vermek doğru mu, yoksa ilk sağlık ziyaretine mi bırakalım? Aşısız ağaçlar için aşılatma önerisi sahibe envanterde mi söylenmeli?"

---

## 4. "Böyle çek" referans görselleri ve ölçek referans fotoğrafları

### 4.1 Ortak çizim şablonu

Her "böyle çek" görseli iki panelden oluşur. Telefonda dikey ekran, panel başına yaklaşık 360×300 birim.

**Panel A — Yandan görünüş (nereden çekilir):**
- **Zemin çizgisi:** Panelin altından 40 birim yukarıda yatay bir çizgi.
- **Ağaç silüeti:** Sağda. Gövde dikdörtgen, taç yuvarlak ya da düzensiz bir bulut. Kış sahnelerinde yapraksız dal çizgileri. Ölçek: 1 m = 30 birim (5 m'lik ağaç = 150 birim).
- **İnsan figürü:** Solda, çubuk adam, boy 1,7 m (51 birim). Kolu ileride, elinde telefon (küçük dikdörtgen).
- **Telefon yüksekliği:** Telefondan zemine kesik dikey çizgi ve etiket ("diz hizası", "göğüs hizası" gibi).
- **Mesafe oku:** İnsan ile gövde arasında çift uçlu yatay ok ve etiket ("1–1,5 m" gibi).
- **Bakış konisi:** Telefondan çıkan iki ince çizgi, kadrajın üst ve alt sınırını gösterir.
- **Güneş:** Kış ve gövde çekimlerinde insanın **arkasında** küçük bir güneş simgesi ("güneş arkanızda").

**Panel B — Ekranda ne görünür (kadraj):**
- Telefon ekranı çerçevesi (dikey dikdörtgen, oran 9:16 ya da 3:4).
- İçinde kadrajın sade bir çizimi.
- **Yeşil onay işaretiyle** "olmalı" öğeleri; ok ile işaretlenir.
- Altında küçük bir **kırmızı çarpılı** "yanlış" kadraj küçük resmi: sık yapılan hata.

**Renkler (öneri):** Gövde koyu kahve, kuru dal gri, canlı yaprak yeşil, toprak açık kahve, ok ve etiketler koyu gri, doğru yeşil, yanlış kırmızı. Koyu tema için ağaç rengi açılmalı.

### 4.2 Çekim tarifleri

Aşağıdaki her satır bir SVG'ye dönüşür. "Mesafe" ağacın gövdesine olan uzaklıktır.

#### Tüm mevsimler — T: Taç (ağacın tamamı)

- **Mesafe:** 6–8 m. Kural: Tacın genişliğinin yaklaşık 1,5 katı geri çekil. Fidan ve genç ağaçta 3–4 m.
- **Yükseklik ve bakış:** Göz hizası, telefon yere paralel. Dikey tutuş. Taç çok genişse yatay.
- **Nereye bakarak:** Ağacın güney tarafından kuzeye; güneş arkada.
- **Kadrajda olmalı:** Ağacın en tepesi ve gövdenin dibi (zemin görünmeli). Üstte ve altta küçük bir boşluk. Ağaç ortada.
- **Olmamalı:** Önde başka bir ağacın dalı. Kesik tepe. Karşıdan gelen güneş (siluet).
- **Sık hata:** Fazla yakından çekmek; tepe ve kenarlar kesilir. Zoom kullanmak (bulanıklaşır).
- **Şema notu:** Panel A'da mesafe oku "6–8 m"; bakış konisi ağacın tepesinin biraz üstünden zemine kadar. Panel B'de ağacın tamamı; yanlış küçük resimde tepesi kesik ağaç.

#### Kış — K2: Gövde ve dip

- **Mesafe:** 1–1,5 m.
- **Yükseklik ve bakış:** Telefon **diz ile bel arası** (yerden 50–80 cm). Hafifçe aşağı eğik. Dikey tutuş.
- **Nereye bakarak:** Gövdenin güney yüzü. Ot gövdeyi kapatıyorsa önce elle ya da ayakla ot ayrılır.
- **Kadrajda olmalı:** Gövdenin toprağa girdiği yer (kök boğazı) ve çevresindeki yaklaşık yarım metre toprak. Yukarıda gövdenin ilk çatallandığı yer. Dip sürgünleri varsa görünmeli.
- **Olmamalı:** Personelin ayakları, gölgesi, sulama hortumu, ot.
- **Sık hata:** Ayakta göz hizasından çekmek: kök boğazı görünmez ve gövde kısa ve kesik çıkar.
- **Şema notu:** Panel A'da insan çömelmiş ya da eğilmiş, telefon diz hizasında, etiket "diz hizası". Panel B'de gövde dikey ortada, alt kenarda toprak, üst kenarda çatal; oklar "kök boğazı" ve "dip sürgünü". Yanlış küçük resimde tepeden bakılmış, dibi otla kapalı gövde.

#### Kış — K3: Yara, oyuk, zamk ya da dal ucu (yakın)

- **Mesafe:** 30–50 cm.
- **Yükseklik ve bakış:** Yaranın hizasında, yüzeye **dik**.
- **Kadrajda olmalı:** Yara kadrajın ortasında ve kenarlarından sağlam kabuk görünüyor. **Ölçek için bir el ya da parmak** yaranın yanında. Yara yoksa bir dal ucu ve tomurcukları.
- **Olmamalı:** Flaş parlaması, arka plandan odaklanma.
- **Sık hata:** Ölçek koymamak (yaranın büyüklüğü anlaşılmaz). Çok yakından çekmek (telefon odaklayamaz).
- **Şema notu:** Panel A'da insan gövdenin önünde, telefon yara hizasında, mesafe "30–50 cm". Panel B'de kabuk dokusu, ortada koyu bir yara, yanında açık el silüeti.

#### Kış — K4: Kuru şüphesi, dal ucu testi (sadece istenirse)

- **Mesafe:** 20–30 cm.
- **Kadrajda olmalı:** Kalem kalınlığında bir dal; kabuğu 1 cm kazınmış yer ortada; yanında başparmak. Üç farklı yönden üç dal için üç fotoğraf.
- **Olmamalı:** Kazınan yerin parmakla kapatılması.
- **Sık hata:** Kalın dalı kazımak (canlı da olsa kabuk altı rengi zor görülür). Hep aynı yönden dal seçmek.
- **Şema notu:** Panel B'de yakından bir dal, ortada kazınmış açık şerit, iki küçük renk örneği: "yeşil = canlı", "kahverengi = kuru".

#### İlkbahar — İ2: Çiçek ya da sürgün salkımı

- **Mesafe:** 20–30 cm.
- **Yükseklik ve bakış:** Salkımın hizasında. Uzanılabilen en iyi salkım, ideal olarak göğüs hizası. Salkıma yandan bakılır.
- **Kadrajda olmalı:** Tek bir salkım bütünüyle; bağlı olduğu dal parçası. Mümkünse arkada düz bir zemin: avuç içi ya da açık renkli bir kart.
- **Olmamalı:** Birçok salkımın karışık arka planı; gökyüzüne karşı çekim (salkım karanlık çıkar).
- **Sık hata:** Gökyüzüne doğru çekmek; arkadaki dallara odaklanmak.
- **Şema notu:** Panel A'da insan bir eliyle salkımın arkasına avuç tutuyor, öbür eliyle çekiyor. Panel B'de salkım ortada, arkasında el silüeti.

#### İlkbahar — İ3 ve Yaz — Y3: Yaprak

- **Mesafe:** 20–30 cm.
- **Kadrajda olmalı:** Bir bileşik yaprağın tamamı (bütün yaprakçıklarıyla). Yazın iki fotoğraf: **üst yüz** ve yaprak çevrilerek **alt yüz**. Yapışkanlık ya da pul varsa ortada.
- **Olmamalı:** Yaprağın koparılması (dalda çekilir); flaş.
- **Sık hata:** Sadece üst yüzü çekmek (psilla belirtileri çoğunlukla alt yüzde ve yaprak ucunda). Yere düşmüş yaprağı çekmek.
- **Şema notu:** Panel B'de iki küçük ekran yan yana, "üst yüz" ve "alt yüz"; alt yüzde beyaz noktalar.

#### Yaz — Y2: Meyve salkımı

- **Mesafe:** 30 cm.
- **Yükseklik ve bakış:** Salkım hizası. Tacın **dış kısmından** ve güney yönünden bir salkım.
- **Kadrajda olmalı:** Tek salkımın tamamı ve sapı. Meyvelerin yüzeyi net olmalı (emgi lekesi için).
- **Olmamalı:** Elle tutup sıkmak, koparmak.
- **Sık hata:** En dolgun salkımı seçmek. Örnek temsilî olmaz; uygulama "aklına gelen ilk salkımı çek" demeli.
- **Şema notu:** Panel B'de salkım ortada; meyve yüzeyine yönelen bir ok "lekeleri görebilmeliyiz".

#### Hasat — H2: Kırık dal

- **Mesafe:** 1–2 m.
- **Kadrajda olmalı:** Kırık yer ve dalın gövdeye ya da ana kola bağlandığı nokta aynı karede. Kırık yerin kendisi ikinci bir 30 cm'lik yakın çekimle.
- **Olmamalı:** Sadece yerdeki kopuk dalın fotoğrafı (hangi ağaçtan olduğu anlaşılmaz).
- **Sık hata:** Kırık yeri yakın çekip bağlantıyı göstermemek.
- **Şema notu:** Panel A'da ağaç ve sarkık bir kol; telefon göğüs hizasında. Panel B'de kırık nokta ve gövde aynı kadrajda.

#### Hasat — H3: Ağaç altı

- **Mesafe:** Gövdeden 2–3 m.
- **Yükseklik ve bakış:** Göğüs hizası, telefon yaklaşık 45° aşağı eğik.
- **Kadrajda olmalı:** Tacın altındaki toprak alanı ve gövde dibi. Tacın gölgesinin düştüğü alanın çoğu.
- **Olmamalı:** Gökyüzü; personelin ayakları.
- **Sık hata:** Telefonu yere paralel tutmak: kadrajın yarısı gökyüzü olur.
- **Şema notu:** Panel A'da bakış konisi 45° aşağı, zemin üstünde taç izdüşümü kesik çizgiyle. Panel B'de kahverengi zemin, ortada gövde dibi, dağınık yaprak ve sap çizgileri.

- **Güven (bütün tarifler):** orta–yüksek. Mesafeler genel fotoğraf pratiğine dayanıyor ve pilot ilk denemelerinde ayarlanabilir.
- **Uzmana soru:** "Gövde ve dip çekimini hep aynı (güney) yüzden mi istersiniz, yoksa yaranın olduğu yüzden mi? Yakın planlarda ölçek için el yeterli mi, yoksa personele basılı bir ölçü kartı mı verilsin?"

### 4.3 Ölçek referans fotoğraflarının seçim ölçütleri (Ek A)

1. **Her ölçek değeri için üç fotoğraf:** Bir **tipik** örnek ve **iki sınır** örneği (alt sınır ve üst sınır). Örnek: Kuru dal 2 için "açıkça 2", "1'e yakın 2" ve "3'e yakın 2". Sınır örnekleri tutarlılığı tipik örnekten daha çok artırır.
2. **Çift kaynak:** Her referans için aynı ağacın hem **panorama kesiti** hem **yakın planı**. Uzman paneli kesitle, personel yakın planla çalışır.
3. **Bağımsız onay:** Bir fotoğraf ancak uzman ve ikinci bir değerlendirici (ikinci uzman ya da sertifikalı eğitmen) birbirini görmeden aynı değeri verdiyse referans olur. Anlaşmazlık olan fotoğraf "sınır vakası" eğitim setine girer.
4. **Benzer koşullar:**
   - Öğle saatleri (10:00–15:00), açık ya da hafif bulutlu hava.
   - Güneş arkadan.
   - Yaprak dönemi ölçekleri için mevsimin ortası.
5. **Temsil:**
   - Ağırlıklı olarak **verimli** büyüklük sınıfından ağaçlar.
   - Taç doluluğu ve kuru dal için ayrıca bir genç ve bir yaşlı ağaç örneği.
   - Kıraç ve sulu bahçeden en az birer örnek.
   - Mümkünse en az iki çeşitten örnek.
6. **"Bu değil" örnekleri:** Her ölçek için sık karışan bir durumun fotoğrafı:
   - Kuru dal: budama kesik uçları; gölgede kalan iç dal; arka sıradaki ağacın dalları.
   - Gövde: eski, kapanmış budama yarası; çamur lekesi.
   - Don: göz kurdu ile kurumuş sürgün (uzman ayırt ettiyse).
   - Taç doluluğu: kış ziyaretinden kalan yapraksız görünüm.
7. **İşaretleme:** Her referans fotoğrafında değeri belirleyen öğe bir halka ya da okla işaretlenir. İşaretsiz bir kopya da saklanır (AI ve eğitim için).
8. **Kayıt bilgileri:** Tarih, mevsim, parsel (sahibin kimliği olmadan), ağaç kodu, büyüklük sınıfı, çeşit (beyan), sulu/kıraç, değer, onaylayanlar, metodoloji sürümü.
9. **Gizlilik ve izin:**
   - Fotoğraflarda kişi, plaka ya da tanınabilir bir yapı olmamalı.
   - Sahipten fotoğrafın eğitim materyali olarak kullanılması için açık izin alınmalı (KVKK aydınlatma metnine eklenmeli).
   - Uzmanın arşivinden gelen fotoğraflar için yazılı kullanım izni alınmalı.
10. **Yenileme:** Her mevsim sonunda, uzmanın en çok düzeltme yaptığı ölçek değerleri için referanslar gözden geçirilir. Bir referans değişirse metodoloji sürümü artar.

- **Güven:** orta–yüksek. Bu ölçütler genel değerlendirme tutarlılığı pratiğine dayanıyor, fıstığa özgü bir dayanağı yok.
- **Uzmana soru:** "Arşivinizde Ek A'daki ölçek değerleri için kullanılabilecek fotoğraf var mı? İkinci değerlendirici olarak kimi önerirsiniz?"

---

## 5. Belgelerdeki çelişkiler ve eksikler

Önem sırasıyla, en önemlisi başta.

1. **Tarama yöntemi: yürüyüş mü, motosiklet mi?** Görev tanımı ve MVP Modül 2 (adım 3 ve süre tablosu) "motosikletle" diyor. MVP Modül 3 ise "Yavaş yürüyüş" ve donanım bölümü "MVP'de tarama yürüyerek yapılır" diyor; kit "sırt çantası direği" olarak tarif ediliyor. Kamera yüksekliği ağaç var/yok sinyalinin kutularını (yerden 2,5–4 m) ve kesit karşılaştırılabilirliğini doğrudan etkiler. Parsel başına sabit tutulması gereken bu değer belgelerde tanımlı değil. **Karar gerekli; kamera yüksekliği metodolojiye bir sayı olarak yazılmalı.** **Sonuç (20 Kasım 2026, sahip):** motosiklet seçeneği yok; tarama robotla, ATV ile ya da yürüyerek (kit elle çekilen bir arabada). Kamera yüksekliği ayarlanabilir kalır, her ziyarette ölçülür; kitin varsayılanı 1,6 m.

2. **Envanterde sağlık ölçeği girilmez, ama "dip sürgünü ve belirgin kuruma" envanterde işaretlenir.** Metodoloji bölüm 2 ile MVP Modül 2 adım 6 çelişiyor. Önerim (bölüm 2): Bunlar ağacın sabit özelliği değil, envanter ziyaretinin ölçümleri olsun. Sağlık **sınıfı** verilmesin ama bu ölçümler kaydedilsin.

3. **Ofis kişisinin kaynağı tanımsız.** Bölüm 6'daki kaynaklar `staff`, `algorithm`, `ai`, `expert`. Envanterde yaş, aşı, dip sürgünü ve kuruma işaretlerini koyan ofis kişisi bunlardan hangisi? Personel kaynağı sahadan gelen gözlem anlamında kullanılıyor. Ya `office` diye yeni bir kaynak açılmalı ya da açıkça `staff` (ofis rolü) olarak tanımlanmalı.

4. **"Kımıl" adı yanlış** (bkz. 1.1 içinde 4.6). MVP Modül 3 ziyaret takviminde ilkbahar için "psilla ve kımıl belirtileri" yazıyor. Kokarca belirtisi ilkbaharda değil yazın görülür.

5. **Hasat ziyaretinin zamanı iki işi birden yapamıyor** (bkz. 4.8): Hırsızlık hasattan önce, hasadın tamamlanması hasattan sonra görülür.

6. **İlkbahar dönemi tutarsız:** Metodoloji Mart–Mayıs, MVP Nisan–Mayıs diyor. Gaziantep'te fıstık çoğu yıl Mart'ta henüz uyanmamış olur. Öneri: İlkbahar ziyaretinin hedef aralığı **Nisan ortası–Mayıs ortası** olsun, Mart ziyareti kış ölçekleriyle değerlendirilsin. (güven: orta)

7. **"Yapraklı dönem" tanımı dar.** Bölüm 2 yalnız ilkbahar ve yazı yapraklı sayıyor. Ağaçlar Ağustos–Ekim arasında da yapraklıdır; Kuru kararı ve taç doluluğu hasat ziyaretinde de kullanılabilir. Öte yandan Nisan başında ağaç henüz yapraklanmamış olabilir. Öneri: Yapraklı dönem **ay olarak** tanımlansın: Mayıs–Eylül kesin, Nisan ve Ekim "kısmi". `tree_visible` yapraksız dönemi de (Kasım–Mart) aynı tanımla uyumlu olsun. Kıraç bahçede yaz sonu erken yaprak dökümü Kuru kararını yanıltabilir; bu da not edilmeli.

8. **"Uzman > model > AI" önceliğinde "model" tanımsız.** Kaynak tablosunda "model" diye bir kaynak yok. Muhtemelen `algorithm` kastediliyor. Düzeltilmeli.

9. **Erkek ağaçlar ve meyve yükü:** Erkek ağaç hiç meyve vermez. Meyve yükü dağılımına ve "yazın salkımı olan dişidir" kuralının tersine (salkımı olmayan erkektir) katılmamalı. Yok yılında dişi ağaç da salkımsız olabilir. Bölüm 3'e "salkım olmaması erkek olduğunu göstermez" diye yazılmalı.

10. **Cinsiyet ölçütü belirsiz:** "Erkek çiçek salkımları daha iri ve sık" ölçütü personel için yeterince kesin değil. Polen tozu ve salkım rengi daha güvenilir ayırt edicilerdir (bkz. 1.5). Erkek ağaçlar dişilerden biraz önce çiçek açabilir; ziyaret penceresi dar.

11. **Önceki yılla meyve yükü karşılaştırması periyodisite yüzünden yanıltıcı** (bkz. 4.7).

12. **Hafif zararlı belirtisi yazın parseli Dikkat'e boyar** (bkz. 1.1 içinde 4.6 c).

13. **Don olayına bağlı ziyaret yok.** Sabit takvim, en önemli ilkbahar riskini kaçırabilir. Öneri: Sahip ya da bölgeden don haberi gelirse 3–10 gün içinde sadece taç ve salkım odaklı kısa bir ek ziyaret yapılsın. MVP'de elle tetiklenebilir.

14. **10×10 m hücre, geniş aralıklı bahçede gürültülü** (bkz. 1.9). Isı haritası ve tabakalı örneklem aynı hücreyi kullanıyor. 8–10 m aralıkta hücre başına 1–2 ağaç düşer; ısı haritası tek ağacın sınıfını gösterir hale gelir.

15. **Saha güvenliği ve ilaçlama:** Metodolojide personelin ilaçlama yapılmış bahçeye girme kuralı yok. Psilla ilaçlaması yazın sık yapılır. Ön kontrol listesine "Son birkaç günde ilaçlama yapıldı mı? Yapıldıysa ilacın etiketindeki bekleme süresi geçti mi?" sorusu eklenmeli. Köpek, yılan ve sıcak çarpması uyarısı eğitim konusu olmalı. (güven: yüksek; ayrıntı için uzman ve iş güvenliği görüşü)

16. **Yaş sınıfı = gerçek yaş değil** (bkz. 1.3). Yerinde aşılanmış yaşlı menengiç ve buttumlar Gaziantep bahçelerinin önemli bir kısmını oluşturabilir. Gövde çapı bu ağaçlarda yaşı abartır.

17. **Kazıma testi ve sahibin izni:** Önerilen kış kuru testi (1.4) ağaca küçük bir müdahaledir. Giriş izni beyanına (MVP Modül 1, adım 5) "canlılık kontrolü için küçük kabuk kazıması" eklenmeli.

18. **Budama "yapılmamış" sonucu bulgu olarak yanıltıcı olabilir** (bkz. 4.3, 1.6).

19. **Karne "Bakım uyumu" satırı** MVP'de "toprak işleme ve yabani ot durumu"nu içeriyor, metodolojide bu göstergeler yok (mvp-denetimi de not etmiş). Öneri: Yabani ot için kategori ölçüm `weed_cover` (az / orta / yoğun) eklensin, hasat ziyaretinde yangın riski için de kullanılsın. Toprak işleme panoramadan çoğunlukla görülebilir (sürülmüş / sürülmemiş). (güven: orta)

20. **Gövde ölçeğinin tanımı v1'de değişirse** (dip sürgünü çıkarsa), v0 ve v1 değerleri aynı kodla ama farklı anlamla kayıtlı olur. Ağaç karnesinde zaman çizelgesinde sürüm farkı gösterilmeli ya da kod değiştirilmeli (`trunk_collar_scale` gibi). Proje ilkesi "eski raporlar kendi sürümüyle kalır" olduğu için ikinci yol daha temiz olabilir.

---

## 6. Gerçek uzmana sorulacak soruların toplu listesi

İsteğe bağlı: pilot uzmanla görüşülürse, öncelik sırasıyla:

1. Pilot bahçelerin dikim aralıkları, ağaç yaşları, aşı yüksekliği ve anaçları (menengiç, buttum, P. khinjuk) neler? Yerinde aşılanmış yaşlı anaçlar ne kadar yaygın?
2. Aşılı kısmı kurumuş ama dipten canlı ağaca sahibe "kuru" mu, "sorunlu" mu dersiniz?
3. Kış ortasında kazıma ve bükme testi fıstıkta canlılığı güvenilir gösterir mi? Kaç dal yeterli?
4. Tek bir ana kolun kuruması tek başına "belirgin" (2) mi? %10 ve %30 sınırlarını gözle ayırt edebiliyor musunuz?
5. Hafif psilla belirtisi ağaç sınıfını etkilemeli mi? Görüntüden fark edilebilen ve listede olmayan başka bir zararlı ya da hastalık belirtisi var mı?
6. Bölgede fıstık hırsızlığı hangi tarihlerde yoğunlaşıyor? Meşru hasat artığını hırsızlık izinden nasıl ayırırsınız?
7. Bu bahçelerde var ve yok yılı düzenli olarak birbirini izliyor mu?
8. Pilot bahçeler her yıl budanıyor mu? "Budanmamış" bir bulgu mu, yoksa sadece bilgi mi?
9. Erkek ve dişi çiçeği saha personeline en kolay nasıl ayırt ettirirsiniz? Kışın tomurcuk şeklinden cinsiyet anlaşılır mı?
10. Gaziantep'te fıstığın çiçek açma dönemi ile geç don riski ne sıklıkla çakışıyor? Don sonrası kaç gün içinde bakmak gerekir?
11. Kök boğazı sorunu (kabuk koyulaşması, zamklanma) pilot bahçelerde ne sıklıkla görülüyor? Sulu ve kıraç bahçede gövde ölçeği aynı mı kalsın?
12. Hangi bulgular raporu beklemeden bildirilmeli?
13. Yaz sonu kıraç bir bahçede "normal" taç nasıl görünür?
14. Sağlıklı, Dikkat ve Sorunlu ağaçlardan oluşan bir parsel için sahibe söyleyeceğiniz genel yargı ne olurdu? Önerilen skor bu yargıya yakın mı?
15. Bir ziyarette AI ile ne kadar uyuşmazlık görürseniz o ziyaretteki AI önerilerine güvenmezsiniz?
16. Envanter raporunda "kuru görünen" ağaç sayısı ve aşılatma önerisi verilmeli mi?
17. Arşivinizde referans olarak kullanılabilecek fotoğraf var mı? İkinci değerlendirici kim olabilir?
18. (Hava, bölüm 8) Uzun, Kırmızı ve Siirt'in soğuklama ihtiyacı için güvendiğiniz bir sayı var mı (saat ya da porsiyon)? Hangi kışlarda bölgede soğuklama yetmedi, belirtisi neydi?
19. (Hava, bölüm 8) Bahçenin çukur yerlerinde geç don, yakındaki istasyona göre kaç derece daha soğuk oluyor? Hangi tarihten sonraki don fıstıkta zarar yapar?
20. (Hava, bölüm 8) Geçen yılın meyve yükü ya da Ağustos'ta dökülen çiçek gözleri, ertesi yılın yükünü ağaç bazında ne kadar güvenilir gösteriyor?
21. (Çalışma takvimi, bölüm 9) Kırmızı killi ve taşlı kıraç bahçede 25 mm kış yağmurundan sonra kaçıncı günde yürüyerek, ATV ile, traktörle girilir? Sürülmüş bahçede fark ne kadar?
22. (Çalışma takvimi, bölüm 9) Ot hangi haftada sararır; kuru otta tırpanı hangi hava koşulunda durdurursunuz?
23. (Çalışma takvimi, bölüm 9) Yağmurdan kaç saat sonra yaprak kuru sayılır ve ot biçilir; kırağı ve çiy kaçta kalkar?
24. (Çalışma takvimi, bölüm 9) Hangi rüzgârda ve sıcakta iş bırakılır; ekip kaç gün önceden bağlanır?
25. (Arazi, bölüm 10) Geç don zararı bahçenin alçak kısmında belirgin olarak daha mı çok oluyor? Kaç metre kot farkı bunu fark ettirir?
26. (Arazi, bölüm 10) Kış yağmurundan sonra fıstık bahçesinde su kaç gün göllenirse ağaç zarar görür? Kök boğazı çürüklüğünü bahçenin çukurunda ya da su yolunda gördünüz mü?
27. (Arazi, bölüm 10) Kıraç bahçeye yukarıdan gelen yağmur suyu ağaca yarar mı, zarar mı (erozyon)?
28. (Arazi, bölüm 10) Pilot bahçelerde suyu ya da soğuk havayı tutan set, duvar, çit, yol hendeği var mı? Diğer arazi soruları: bölüm 10.10.
29. (Robot ilaçlama, bölüm 11) Yaz aylarında fıstıkta ilaçlamayı hangi saatlerde yaparsınız; hangi rüzgârda ve sıcakta bırakırsınız? Gece ilaçlama yöre pratiğinde var mı?
30. (Robot ilaçlama, bölüm 11) İlaçlamadan sonra kaç saat yağmur yağmazsa ilaç tutmuş sayılır; reçetede bu süre yazıyor mu?
31. (Robot ilaçlama, bölüm 11) Arılı dönemde (çiçeklenme, çiçekli ot) ilaçlamayı nasıl ayarlıyorsunuz; bahçe yanındaki kovanlara kim, ne zaman haber veriyor?
32. (Toprak işleme, bölüm 11) Kırmızı killi kıraç bahçede yağmurdan kaç gün sonra çapa ya da freze tava gelir; traktör girişinden kaç gün sonra?
33. (Toprak işleme, bölüm 11) Gövdeye en fazla kaç cm yaklaşılır; 10–15 cm derinlikte fıstığın kılcal köklerine zarar olur mu? Yaz kuruluğunda ağaç dibi işlenir mi?
34. (Toprak işleme, bölüm 11) Damla sulamalı bahçede ağaç dibi işlenirken lateral hatlar ne yapılıyor?
35. (Demo örnek işleri, bölüm 12) Gaziantep'te psilleye karşı yaz ilaçlaması en çok hangi haftalarda yapılıyor; yetişkin, kıraç bir fıstık bahçesinde kara ilaçlamada dönüme kaç litre su atıyorsunuz?
36. (Demo örnek işleri, bölüm 12) Ağaç dibini işlerken yetişkin ağaçta gövdeden kaç metreye kadar ve kaç cm derinlikte işliyorsunuz? Sonbahar işlemesini ilk yağmurdan kaç gün sonra yaparsınız?
37. (Demo örnek işleri, bölüm 12) Uzun ve Kırmızı'nın hasadı Nizip–Araban–Oğuzeli arasında hangi tarihlerde başlar ve biter? Ekip günde kaç saat çalışır, çuval yol kenarına nasıl taşınır?
38. (Demo örnek işleri, bölüm 12) Fıstıkta kullanılan insektisitlerde hasattan önce bekleme süresi ve yeniden girme süresi genelde kaç gündür ve kaç saattir? Bitki koruma ürünü e-reçetesi kaç gün geçerlidir?
39. (Kök bölgesi, bölüm 13) Kıraç bir yetişkin fıstık ağacı söküldüğünde ya da yanında hendek, kuyu kazıldığında kökler gövdeden kaç metre öteye, kaç metre derine kadar çıkıyor? Altta kaya ya da sert kireç tabakası varsa kökler onu geçiyor mu?
40. (Kök bölgesi, bölüm 13) Damla sulamalı bahçede ince emici kökler ıslak şeridin dışında da var mı? Lateral sayısı ve gövdeye uzaklığı ne? Salma ya da çanak sulamada kök daha mı sığ ve geniş?
41. (Kök bölgesi, bölüm 13) Gübreyi gövde dibine mi, taç kenarı çevresine mi, sıra arasına mı veriyorsunuz; kaç cm derinliğe ve gövdeden kaç metreye? Sürümde kaç cm'de kök çıkıyor?
42. (Kök bölgesi, bölüm 13) Eğimli bahçede kökün bir yöne (yukarı ya da aşağı) daha çok gittiğini gördünüz mü?
43. (Kök bölgesi türleri, 13.13) Gaziantep'in sığ, kireçli kıraç topraklarında zeytin, badem ve incir kökleri fıstıktan sığ mı, derin mi? Kıraç satırlarındaki 1,8 / 2,0 / 1,6 m sıralaması savunulabilir mi?
44. (Kök bölgesi türleri, 13.13) Nar ve incirin kök yayılışı için güvendiğiniz bir kaynak ya da gözlem var mı? Gaziantep'te kayısı ağaçlarının çoğu sulanıyor mu, kıraç mı? (Nar ve ceviz için bahçe sahibi ajanı cevap verdi, 13.13.13.)
45. (Kök bölgesi türleri, 13.13) Anaç bilinmeden turunçgil, elma, kiraz ve kayısıda tek kural göstermek sahibi yanıltır mı? Yörede bu türlerde hangi anaçlar yaygın; bodur elma ve kiraz bahçesi var mı?
46. (Robotlar 07.00–24.00, bölüm 14) Yörede gece ilaçlaması yapılıyor mu; sürüklenme şikâyeti oluyor mu?
47. (Robotlar 07.00–24.00, bölüm 14) Nisan–Mayıs'ta otta akşam çiyi kaçta başlar?
48. (Robotlar 07.00–24.00, bölüm 14) Kirpi ve tosbağa bahçede hangi aylarda, hangi saatlerde görülür?
49. (Robotlar 07.00–24.00, bölüm 14) Mart–Nisan'da akşam ilaçlamasından sonra don beklenirse ilaçlar mısınız?
50. (Robotlar 07.00–24.00, bölüm 14) Robot gözetmensizken sıcak sınırı neye göre konmalı?

---

## 7. Metodoloji v0.2: "Kapsamlı" paketin 6 ziyaretlik takvimi

**Tarih:** 28 Ekim 2026 · **Durum:** Uzman ajan kararı; işletme talimatıyla nihai kabul edildi, `methodology-v0.2` olarak uygulandı ([metodoloji.md](metodoloji.md) bölüm 2 ve 7). Bir ziraat mühendisi tarafından doğrulanmadı.

### 7.1 Takvim — Değiştir (4 ziyarete iki ek ziyaret, Mart ve Ağustos'un mevsimi)

**Öneri:** "Kapsamlı" pakette yılda 6 periyodik ziyaret. Standart paketin dört ziyareti (#1, #3, #4, #6) aynı kalır; iki ek ziyaret Mart sonu (#2) ve Ağustos başıdır (#5). Temel paket #1 ve #6, Standart paket #1, #3, #4 ve #6.

| # | Ziyaret | Hedef ay | Pencere | Fenoloji | Ana amaç |
| --- | --- | --- | --- | --- | --- |
| 1 | Kış (Standart) | Ocak | 15 Aralık–15 Şubat | Dinlenme | Budama başladı mı, kuru dal, gövde, eksik ya da kesilmiş ağaç |
| 2 | Uyanma (ek) | Mart sonu | 10–31 Mart | Tomurcuk kabarması | Budamanın kesin sonucu, artıklar kaldırıldı mı, kış kuru kararlarının doğrulanması (kabaran tomurcuk = canlı), dip sürgünü, toprak, ot ve sulama hattı bakımı |
| 3 | İlkbahar (Standart) | Nisan sonu | 15 Nisan–15 Mayıs | Çiçek sonu, meyve tutumu | Don, cinsiyet, göz kurdu, karazenk, psilla 1. döl |
| 4 | Yaz (Standart) | Temmuz başı–ortası | 1–25 Temmuz | Kabuk sertleşmiş | Meyve yükü, psilla piki, kokarca, kuraklık ve sulama |
| 5 | Hasat öncesi (ek) | Ağustos başı | 1–20 Ağustos, hasat başlamadan | İç dolumu tamam | Hırsızlık (erken boşaltılmış salkım, yeni tel geçidi), yangın riski (kuru ot), son meyve yükü |
| 6 | Hasat sonrası (Standart) | Ekim | 15 Eylül–31 Ekim, hasat bitiminden 3–21 gün sonra | Hasat sonrası | Hasat tamam mı, dal kırığı, hırsızlık karşılaştırması (#5 ile), dip sürgünü |

**Ay–mevsim eşlemesi (v0.2):** Kış Kasım–Mart, ilkbahar Nisan–Mayıs, yaz Haziran–Ağustos, hasat Eylül–Ekim. Mevsim ziyaretin ayından ve metodoloji sürümünden çıkar; `methodology-v0` ve `v0.1` ziyaretleri eski eşlemeyle kalır.

**Bu karar İP7'deki "Mart ilkbahardır" kararından bilerek ayrılır.** Eski eşlemeyle Mart sonu ziyareti ilkbahar sayılıyor, yapraksız ağaçta taç doluluğu soruluyor ve budama girilemiyordu; Ağustos başı ziyareti hasat sayılıyor, hasat sorusu yanlış zamanda soruluyor ve meyve yükü girilemiyordu. Bölüm 5 madde 6'daki "Mart ziyareti kış ölçekleriyle değerlendirilsin" önerisi de böylece uygulanmış olur.

**Gerekçe:**
- **#5 hasat öncesi:** Hırsızlık meyve olgunlaşıp hasat başlamadan önce olur (bölüm 1.1, 4.8). Hasattan sonra yapılan ziyaret hırsızlığı yalnız "olası iz" olarak görebilir. Ağustos başında boşaltılmış salkım sapı ve yeni tel geçidi hâlâ tazedir; #6 ile karşılaştırılınca hırsızlık ile meşru hasat artığı ayrılır. Kuru ot yangın riski de en yüksek bu dönemdedir.
- **#2 uyanma:** Kışın kuru kararı yapraksız ağaçta en zor karardır (bölüm 1.4). Mart sonunda kabaran tomurcuk dalın canlı olduğunu açıkça gösterir; kışın "kuru" denen ağaçlar burada doğrulanır. Budamanın kesin sonucu ve artıkların kaldırılması bu dönemde görülür; dip sürgünü, ot ve sulama hattı bakımı sezon başlamadan sahibe bildirilir.
- **Mevsim olarak:** #2 hâlâ yapraksızdır, kış ölçekleriyle değerlendirilir. #5'te ağaç yaprakta ve meyvededir; yaz ölçekleri (meyve yükü, taç, zararlı) geçerlidir, hırsızlık izi, dal kırığı ve ağaç altı yığın da girilir.

**Uygulanan değişiklikler:**
- Ay–mevsim eşlemesi sürüme bağlı, üç yerde aynı ve ortak test vektörleriyle (`test-vectors/season.json`); saha uygulamasının Kasım'ı hasat sayma tutarsızlığı giderildi.
- Kayıtta (`metric_definition.valid_seasons`): `theft_trace`, `branch_break`, `debris_under_tree_present` yazın da; `frost_damage_scale` kışın da (Mart sonu geç donu için; yalnız uzman girer, AI kışın önermez).
- Yakın plan protokolü: `summer-v0.2` ağaç sorusu "Dalda erken boşaltılmış salkım sapı var mı?" (`early_emptied_cluster_present`) ve parsel sorusu "Tel ya da çitte yeni açılmış geçit var mı?" (`fence_breach_present`, ziyarette bir kez, ağaçsız ölçüm). `winter-v0.2` kuru testinde "Baktığın üç dal ucundan herhangi birinde dolgun ya da kabaran tomurcuk var mı?" (`dead_test_live_bud`; v0.1'in ters sorusu `dead_test_no_buds` kayıtta kalır).
- Ziyaret kuralları ve ön kontrol ([metodoloji.md](metodoloji.md) bölüm 2 ve 7): ilaçlama sonrası etiketteki tekrar giriş süresi (bilinmiyorsa en az 48 saat; ıslak yaprak ya da ilaç kokusu varsa girilmez; ziyaretten 2 gün önce ilaçlama planı sorulur); hasat sürerken girilmez (#5'te hasat başlamışsa iptal, #6'ya katılır); #6 hasattan 3–21 gün sonra, ön kontrolde çöpleme sorulur; yaz taraması sabah (gün doğumu + 1 saat – 11.00) ya da akşamüstü (16.00 – gün batımı − 1 saat); çizme zorunlu; don ve kırağı kalkmadan girilmez; çamurda tarama yok; ziyaretler arası en az 3 hafta; saatte ~30 km'yi aşan rüzgârda yakın plan yok.

**Güven:**
- #5 hasat öncesi ziyareti: **yüksek**.
- #2'nin Mart sonunda olması: **orta**. En güçlü alternatif **Haziran ortası**: psilla ve karazenk ilaçlamasının etkisi, Haziran dökümü ve ot biçimi o zaman görülür.
- Veri modeli önerisi (mevsim aydan ve sürümden, takvim satırı kaydedilmez): **orta–yüksek**.
- Pencereler: **orta**. Hasat rakıma, çeşide ve yıla göre 1–2 hafta kayar.

**Takip (kodda henüz yok):** `pest_sign_type` için karazenk kodu (`leafhopper`), `weed_cover` (az / orta / yoğun; #2 ve #5 için de), ziyaretin takvim satırını tutan boş olabilir `session.visit_slot` alanı.

### 7.2 Pilot uzmana sorular

1. Pilot bahçelerde hasat ne zaman başlıyor ve hırsızlık hangi haftalarda yoğunlaşıyor? 1–20 Ağustos penceresi tutar mı?
2. İkinci ek ziyaret Mart sonunda mı olsun, Haziran ortasında mı (psilla ve karazenk ilaçlamasının etkisi, Haziran dökümü, ot biçimi)?
3. Çöpleme kaç gün sürüyor? Hasat sonrası ziyareti hasattan kaç gün sonra yapılmalı (önerilen 3–21 gün)?

---

## 8. Hava verisi (İP19): eşikler ve gösterim

**Tarih:** 27 Kasım 2026 · **Durum:** Uzman ajan kararı; bir ziraat mühendisi tarafından doğrulanmadı. Parametre seti: `weather-v1`. · **Dayanak:** [veri-modeli.md](veri-modeli.md) "Zamansal durum: kavram eşlemesi" ve "Hava verisi (İP19, taslak)", [plan.md](plan.md) İP19, [metodoloji.md](metodoloji.md) bölüm 2, 8 ve 9.

**Genel ilke.** Hava verisi ne gözlemdir ne ölçümdür: yaklaşık 9 km'lik bir grid hücresinin **model değeridir**. Bu bölümdeki her gösterim kuralı buna göre yazıldı:
- Sahibe yalnız olgu gösterilir (ne kadar yağdı, ne kadar sıcak ya da soğuk oldu). Ağaç ya da bahçe hakkında yargı ("yetersiz soğuklama", "susuz kaldı") ve öneri ("sulama yapın") kutuda yer almaz.
- Yorum gerekiyorsa aynı kaynağın uzun yıllar ortalamasıyla karşılaştırılır. Bu karşılaştırma tarımsal değil istatistiksel bir ifadedir ve ERA5-Land'in yağıştaki sistematik hatasını büyük ölçüde götürür (aynı hücre, aynı kaynak).
- Kaynakta olmayan bir değer önerilmez (dolu, rüzgâr hamlesi; bkz. 8.8).

### 8.1 Soğuklama: model, başlangıç, ihtiyaç ve yorum

**Öneri:**
- **İki model saklanır, Utah saklanmaz.** Taslaktaki `chill_hours` (0–7,2 °C arasındaki saatler) ve `chill_portions` (Dinamik Model) **Kabul**. Utah modeli ilk sürümde hesaplanmaz; saatlik ham veri kaynaktan yeniden çekilebildiği için gerekirse sonra eklenir.
- **Uzman ve İP18 için birincil model Dinamik Model** (porsiyon). Ilık günlerin birikimi geri almasını hesaba katar; ılık kışlarda saat modelinden daha güvenilirdir.
- **Karnede saat gösterilir** (0–7,2 °C), porsiyon gösterilmez. Gaziantep'te üretici "soğuklama saati"ni bilir; "porsiyon" ona bir şey söylemez. Sayının yanında uzun yıllar ortalamasıyla karşılaştırma bulunur (8.6).
- **Etiket açık yazılır:** "0–7,2 °C arasında geçen saat". Yörede ve eski literatürde "7,2 °C altındaki saat" (Weinberger 1950) de kullanılır; bu tanım sıfırın altındaki saatleri de saydığı için daha büyük bir sayı verir. İki tanım karıştırılmasın.
- **Başlangıç: 1 Kasım, sabit** (`chill_start = 11-01`). **Sezon sonu: Şubat'ın son günü** (`chill_end = 02-28`, artık yılda 29). Kış ziyaretinde birikim 1 Kasım'dan ziyaret gününe kadardır; ziyaret Mart'taysa (Kapsamlı #2) sezon toplamı gösterilir.
- **Karnede "yeterli / sınırda / yetersiz" yorumu yapılmaz.** Yalnız sayı ve normale göre konum ("normale yakın", "normalin altında", "normalin üstünde") gösterilir.
- **Uzman panelinde başvuru bandı** gösterilir, kaynağıyla ve "Gaziantep çeşitleri için doğrulanmadı" notuyla: Kerman (California) için 54–60 porsiyon.

**Gerekçe:**
- Yaprak dökümüne göre başlangıç için parsel başına yaprak dökümü tarihi yok; ziyaretler bunu yakalamaz. Sabit tarih yıllar ve parseller arasında karşılaştırmayı korur. Dinamik Model Ekim'in ılık günlerinde zaten az biriktirdiği için 1 Ekim ile 1 Kasım arasındaki fark küçüktür. Literatürdeki ihtiyaç değerleri de çoğunlukla 1 Kasım–Şubat sonu birikimiyle verilir (California uygulaması).
- Çeşit bazında güvenilir sayı bulamadım. Türk kaynaklarında yalnız göreli sıralama var: standart çeşitler içinde soğuklama ihtiyacı en düşük Uzun'da, en yüksek Ohadi'de (Ankara Üniversitesi açık ders notu, Antep fıstığı). Kerman için UC Cooperative Extension 2014 kışından 54–58 porsiyon, başka bir UC kaynağı 58–60 porsiyon veriyor. Saat olarak 700 ile 1000 saat arasında birbirini tutmayan değerler var. Pope ve ark. (2015) California'da 900 saatin yaklaşık 69 porsiyona karşılık geldiğini gösteriyor: iki model arasında sabit bir çevirme yok.
- Bu belirsizlikle karneye "yetersiz" yazmak, ölçmediğimiz bir şeyi kesin bilgi gibi sunmak olur. Ayrıca grid ile bahçe arasındaki sıcaklık farkı (rakım, çukur) soğuklamayı yüzlerce saat kaydırabilir. Gaziantep kışlarında soğuklama çoğu yıl yeter; yetmediği kışlar ılık kışlardır ve bunu normale göre konum zaten gösterir.

**Güven:**
- İki modelin saklanması, karnede saat ve 1 Kasım: **orta–yüksek**.
- Karnede yargı yerine normale göre konum: **yüksek**.
- Kerman bandının Gaziantep çeşitlerine aktarılması: **düşük**. Yalnız uzman için başvuru olarak gösterilir.

**Gerçek uzmana soru:** Uzun, Kırmızı ve Siirt için güvendiğiniz bir soğuklama sayısı var mı (Antepfıstığı Araştırma Enstitüsü çalışmaları)? Bölgede soğuklamanın yetmediği bir kış hatırlıyor musunuz; belirtisi neydi (düzensiz göz patlaması, geç ve uzun çiçeklenme)?

### 8.2 Sıcak gün eşiği

**Öneri:**
- `hot_day_tmax_c = 38`: günün en yüksek sıcaklığı 38 °C ya da üstüyse sıcak gün.
- **Tüm yıl sayılır.** Bu eşik Gaziantep'te pratikte yalnız Haziran–Eylül arasında aşılır; ayrı bir dönem kuralı gerekmez. Karnede satır yalnız dönem Mayıs–Eylül ile kesişiyorsa gösterilir.
- **Uzman ve İP18 için ayrıca iç dolum penceresindeki sayı:** `kernel_fill_window = 07-01..08-20`.
- Uzman panelinde dönemin en yüksek sıcaklığı tarihiyle gösterilir.

**Gerekçe:**
- Fıstık sıcağa dayanıklıdır; 35 °C Gaziantep'te sıradan bir yaz günüdür, sayı her yaz yüksek çıkar ve bilgi taşımaz. 40 °C ise grid değerinde nadiren görülür: ERA5-Land saatlik ve ~9 km ortalama olduğu için günlük en yüksek sıcaklığı istasyona göre çoğunlukla 1–2 °C düşük verir. 38 °C, yıllar arasında fark gösteren ve sıcak dalgasını yakalayan bir eşik.
- İç dolum (Temmuz–Ağustos ortası) sıcak ve kuru geçerse boş ve yarım iç oranı artabilir. Bu ilişkinin eşiği literatürde belirsiz; bulduğum bir UC sunumu "kritik sıcaklık bilinmiyor" diyor. Bu yüzden pencere sayısı yalnız uzmana ve İP18'e girer, sahibe yorum yapılmaz.

**Güven:** 38 °C eşiği: **orta** (yerel sıcak dalgası deneyimine dayanır, fizyolojik eşik değil). İç dolum penceresinin tarihleri: **orta** (rakıma ve çeşide göre 1–2 hafta kayar).

**Gerçek uzmana soru:** Hangi sıcaklıktan sonra "bu yaz fıstığı yaktı" dersiniz? İç dolumda kaç gün süren sıcak dalgası iç doluluğunu bozar?

### 8.3 Don günü: kış donu ve geç don

**Öneri:**
- `frost_day_tmin_c = 0`: günün en düşük sıcaklığı 0 °C'nin **altındaysa** don günü (gecesi).
- **Kış donu ile geç don ayrı sayılır.** Geç don penceresi **tarihle**: `late_frost_window = 03-15..05-15`. Fenolojiye göre pencere için parsel başına uyanma tarihi yok; Kapsamlı #2 (Mart sonu) tomurcuk kabarmasını görse bile her pakette bu ziyaret yok.
- **Geç don uyarısı yalnız uzmana ve ops'a:** pencere içinde grid en düşük sıcaklığı 2 °C ya da altına inerse (`late_frost_alert_tmin_c = 2`) uzman panelinde "geç don olası" uyarısı çıkar. Bu, bölüm 5 madde 13'teki dona bağlı ek ziyaretin tetikleyicisi olabilir. Geçici veri ~5–6 gün gecikmeyle geldiği için uyarı 3–10 günlük ziyaret penceresinin içinde kalır.
- **Kış donunun sayısı karnede bağlamdır,** yorum yapılmaz. Uzman için ayrıca şiddetli soğuk bayrağı: `severe_cold_tmin_c = -15`.
- **Rakım düzeltmesi yapılmaz.** Parsel ile hücre arasındaki rakım farkı 200 m'yi aşarsa (`elevation_note_m = 200`) karne kutusunun alt notunda bir cümleyle belirtilir, uzman farkı her zaman görür.

**Gerekçe:**
- 0 °C'nin altı klimatolojide standart don günü tanımıdır; sahip de "don" kelimesini böyle anlar.
- Kış donu uyuyan fıstık için risk değildir; Gaziantep'te her kış onlarca don gecesi olur. Sahibe kış don sayısını risk gibi göstermek gereksiz kaygı yaratır, bağlam olarak kalabilir.
- Asıl risk uyanmadan sonraki dondur. Gaziantep'te fıstık çoğu yıl Nisan'da uyanır ve Nisan ortası ile sonunda çiçeklenir; pencere bunu iki yandan geniş tutar.
- Grid değeri çukurdaki bahçeyi göstermez. Durgun ve açık gecelerde soğuk hava vadilere ve bahçenin çukur kısımlarına çöker; buralar hücre ortalamasından birkaç derece daha soğuk olabilir. Bu yüzden uzman uyarısının eşiği 0 değil 2 °C: grid 1 °C gösterirken çukurda don olmuş olabilir. Aynı nedenle rakıma göre standart sıcaklık düşüşü (yaklaşık 6,5 °C/km) uygulamak don gecelerinde yanıltır: sıcaklık terselmesinde alçak yer daha soğuktur.
- Fıstığın kış dayanımı için güvenilir bir sayım yok; −15 °C yalnız uzmana "bu kışa bak" demek için.

**Güven:** 0 °C tanımı: **yüksek**. Geç don penceresi: **orta**. 2 °C uyarı eşiği: **düşük–orta** (çukur etkisi bahçeden bahçeye çok değişir; pilotta kalibre edilmeli). −15 °C bayrağı: **düşük**.

**Gerçek uzmana soru:** Bahçenin çukur yerinde geç don, yakındaki MGM istasyonundan ya da yöre ortalamasından kaç derece daha soğuk oluyor? Hangi tarihten sonraki don fıstıkta zarar yapar, kaç derecede?

### 8.4 Büyüme derece-günü

**Öneri:**
- `gdd_base_c = 7`, üst sınır yok (`gdd_upper_c = null`).
- Yöntem: günlük ortalama sıcaklıktan, `max(0, t_mean_c − 7)` (`gdd_method = daily_mean`).
- Başlangıç: `gdd_start = 04-15` (Gaziantep için tam çiçeklenmenin yaklaşık tarihi). İP18 bir parselin gözlenmiş çiçeklenme tarihini bilirse onu kullanır.
- **Karnede gösterilmez;** yalnız uzman paneli ve İP18.

**Gerekçe:**
- California fıstık meyve gelişimi modellerinde taban sıcaklık 7 °C kullanılıyor (UC Davis, Ferguson grubu, "Using Heat Unit to Predict Pistachio Maturity and Size", 2016 raporu); birikim tam çiçeklenmeden başlar, çatlama ve olgunluk için yaklaşık 2400 derece-gün veriliyor. Bulduğum kaynaklarda üst sınır yok. Türk kaynaklarında çeşitler için 2715 (Kırmızı) ile 2861 (Ohadi) arasında sıcaklık toplamı değerleri geçiyor; tabanını ve başlangıcını doğrulayamadım.
- Yaz günlük ortalaması her zaman 7 °C'nin üstünde olduğu için günlük ortalama yöntemi saatlik hesaptan yalnız ilkbaharda biraz ayrılır.
- Derece-gün sahibe bir şey söylemez ve tek başına bir sonuç göstermez; hasat tahmini gibi bir kullanımı olursa ancak İP18 içinden ve aralıkla gösterilir.

**Güven:** 7 °C taban: **orta** (California'dan aktarma). Başlangıç tarihi: **düşük–orta**. Karnede gösterilmemesi: **yüksek**.

**Gerçek uzmana soru:** Pilot bahçelerde tam çiçeklenme ve hasat başlangıcı genelde hangi tarihlerde? Enstitünün sıcaklık toplamı değerleri hangi taban ve başlangıçla hesaplanmış?

### 8.5 Yağış ve su açığı

**Öneri:**
- **Sahibe yağış gösterilir:** milimetre ve yanında "metrekareye kg" (`precip_mm`; 1 mm = metrekareye 1 kg su, televizyondaki hava durumunun dili). İki toplam: ziyaretler arası dönemin yağışı ve **su yılı** başından (1 Ekim, `water_year_start = 10-01`) bu yana toplam; ikincisinin yanında normale göre oran (8.6).
- **Su açığı (ET0 − yağış) sahibe gösterilmez;** yalnız uzman paneli ve İP18. Toplam ET0 de uzman panelinde.
- **Kutuda öneri dili kullanılmaz.** "Sulama yapın", "susuz kaldı", "kuraklık riski" gibi ifadeler kutuya girmez. Uzman bir `drought_stress` bulgusunda hava verisine atıf yapabilir ("Ekim'den bu yana yağış uzun yıllar ortalamasının %55'i"); ama bulgu ve önerisi görüntüdeki kanıta dayanır, hava verisi tek başına bulgu doğurmaz.

**Gerekçe:**
- Kuru tarım bahçesinin su durumunu belirleyen, yazın değil kış ve ilkbaharda toprağa giren yağıştır. Su yılı (1 Ekim–30 Eylül) Türkiye'de hidrolojide standart; Gaziantep'te yağışlar Ekim–Kasım'da başlar. Su yılı birikiminin normale oranı kıraç bahçenin sahibi için en anlamlı tek sayıdır.
- Yaz su açığı her yıl büyüktür (Haziran–Ağustos ET0 günde 6–7 mm, yağış neredeyse sıfır). Kıraç bahçede ET0 − yağış sahibe her yaz "yüzlerce mm açık" gösterir; bilgi taşımaz ve kaygı yaratır. Sulu bahçede ise uygulanan suyu bilmiyoruz; açığı göstermek sulama tavsiyesine kayar.
- Bağımsız denetçi olarak sulama kararı vermeyiz: bahçenin toprağını, kök derinliğini ve sulamasını ölçmüyoruz. Öneri yalnız uzmanın, kanıta dayanan bulgusunda olur (metodoloji bölüm 8).

**Güven:** Su yılı ve normale oran: **yüksek**. Su açığının sahibe gösterilmemesi: **orta–yüksek** (sulu bahçe sahibi bunu isteyebilir; ilk sürümde değil).

**Gerçek uzmana soru:** Kıraç bahçede hangi aylardaki yağışı ürün için en belirleyici görüyorsunuz (Kasım–Mart mı, Nisan–Mayıs mı)? Damla sulamalı bahçe sahibine ET0'ı göstermek işe yarar mı?

### 8.6 Uzun dönem normali (1991–2020)

**Öneri:** **İlk sürümde gösterilsin, yalnız iki değer için:**
- Su yılı yağışı: 1 Ekim'den ziyaret gününe kadar birikimin, aynı takvim aralığının 1991–2020 ortalamasına oranı.
- Soğuklama saati: 1 Kasım'dan ziyaret gününe (en geç Şubat sonuna) kadar birikimin aynı aralığın ortalamasına oranı. Uzman panelinde porsiyon için de.

Normal aynı hücrenin ERA5-Land verisinden hesaplanır (`normal_period = 1991-2020`). Gösterim:
- Oran 5'in katına yuvarlanır ("%70'i").
- Yağışta %85–115 "uzun yıllar ortalamasına yakın" (`precip_normal_band = [85, 115]`), soğuklamada %90–110 (`chill_normal_band = [90, 110]`). Bandın altı "ortalamanın altında", üstü "ortalamanın üstünde", her zaman oranla birlikte.
- Normal hesaplanamamışsa satır oransız gösterilir; karşılaştırma uydurulmaz.

Sıcak gün, don, ET0 ve derece-gün için ilk sürümde normal yok.

**Gerekçe:** Normal olmadan "186 mm" sahip için yorumsuz bir sayıdır, "normalin %70'i" ise tek bakışta anlaşılır. Aynı kaynağın normali ERA5-Land'in dağlık arazideki yağış hatasını büyük ölçüde götürür; mutlak değerden daha güvenilirdir. Yağışın yıldan yıla oynaklığı soğuklamadan büyüktür; bandlar bu yüzden farklı. Diğer değerler için normal ilk sürümde karar değiştirmez, maliyeti ertelenebilir.

**Güven:** İki değerle sınırlı normal: **yüksek**. Band sınırları: **orta**.

**Gerçek uzmana soru:** Sahip "normalin %70'i" ifadesini doğru anlar mı, yoksa "geçen yıldan az" gibi bir karşılaştırma mı daha tanıdık?

### 8.7 Karne metni ve uzman paneli

**Öneri: "Ziyaretler arası hava" kutusu.** Başlık satırında dönem, altında **en fazla 4 satır**, sırası sabit. Satır yalnız döneme uyuyorsa gösterilir; kapsama %80'in altındaysa (`coverage_min = 0.80`, **Kabul**) o satırda değer yerine "veri eksik" yazar.

1. **Yağış** (her zaman): dönem toplamı, su yılı toplamı ve normale oranı.
2. **Sıcaklık** (en fazla iki satır; öncelik geç don > yaz > kış):
   - **Geç don**, dönem geç don penceresiyle kesişiyorsa: dönemin pencereye düşen kısmındaki don gecesi sayısı, en düşük sıcaklık ve tarihi; don olduysa çukur notu.
   - **Yaz**, dönem Mayıs–Eylül ile kesişiyorsa: en yüksek sıcaklık ve tarihi, 38 °C'yi geçen gün sayısı.
   - **Kış**, yalnız geç don satırı yoksa: en düşük sıcaklık ve tarihi, don gecesi sayısı. (Mart ziyaretinde geç don satırı kışın yerine geçer.)
3. **Soğuklama** (yalnız kış ziyaretlerinde, Kapsamlı #2 dahil): 1 Kasım'dan bu yana saat ve normale göre konum.

Bu kurallarla kutu en fazla 4 satır olur: yaz ile geç don birlikte çıkabilir ama o dönemde soğuklama satırı yoktur.

Kutunun altında, satır sayılmaz: kaynak atfı ve "bahçenizde ölçülmedi" notu; parsel ile hücre arasındaki rakım farkı 200 m'yi aşarsa rakım cümlesi; geçici veri içeren günler varsa bir ek cümle.

Sıcaklıklar tam sayıya yuvarlanır; −3 ile +3 °C arası bir ondalıkla. Soğuklama saati 10'a, yağış 1 mm'ye yuvarlanır.

**Örnek: yaz ziyareti (Temmuz)**

> **Ziyaretler arası hava** · 28 Nisan – 9 Temmuz (72 gün)
> Yağış: 41 mm (metrekareye 41 kg). 1 Ekim'den bu yana 298 mm; uzun yıllar ortalamasının %75'i, ortalamanın altında.
> Bu dönemde don olmadı; en düşük 6 °C (2 Mayıs).
> En yüksek sıcaklık 40 °C (2 Temmuz). 38 °C'yi geçen 6 gün oldu.
> *Kaynak: Copernicus ERA5-Land. Değerler bahçenizin bulunduğu yaklaşık 9 km'lik bölgenin ortalamasıdır, bahçenizde ölçülmedi. Bahçenin çukur ya da yüksek yerlerinde sıcaklık birkaç derece farklı olabilir.*

Yaz örneğinde dönem 15 Mayıs'a kadar geç don penceresine girdiği için geç don satırı yaz satırından önce gelir; don olmadıysa kısa yazılır ve çukur notu eklenmez.

**Örnek: ilkbahar ziyareti (Nisan sonu)**

> **Ziyaretler arası hava** · 27 Mart – 29 Nisan (33 gün)
> Yağış: 52 mm (metrekareye 52 kg). 1 Ekim'den bu yana 402 mm; uzun yıllar ortalamasına yakın (%95).
> Bu dönemde 2 gece don oldu; en düşük −1,5 °C (6 Nisan). Bahçenin çukur yerlerinde daha soğuk olmuş olabilir.
> *Kaynak: Copernicus ERA5-Land. Değerler bahçenizin bulunduğu yaklaşık 9 km'lik bölgenin ortalamasıdır, bahçenizde ölçülmedi.*

**Örnek: kış ziyareti (Ocak), soğuklama satırıyla**

> **Ziyaretler arası hava** · 14 Ekim – 16 Ocak (94 gün)
> Yağış: 168 mm (metrekareye 168 kg). 1 Ekim'den bu yana 175 mm; uzun yıllar ortalamasının %80'i, ortalamanın altında.
> En düşük sıcaklık −7 °C (9 Ocak). 23 gece don oldu.
> Soğuklama: 1 Kasım'dan bu yana 0–7,2 °C arasında 860 saat geçti; uzun yıllar ortalamasına yakın (%105). Birikim Şubat sonuna kadar sürer.
> *Kaynak: Copernicus ERA5-Land. Değerler bahçenizin bulunduğu yaklaşık 9 km'lik bölgenin ortalamasıdır, bahçenizde ölçülmedi. Bahçeniz bu bölgenin ortalama yüksekliğinden yaklaşık 250 m daha alçakta; sıcaklıklar burada yazılandan farklı olabilir. Son 4 günün verisi geçicidir.*

**Mart ziyaretinde (Kapsamlı #2) soğuklama satırı:** "Bu kışın soğuklaması (1 Kasım – 28 Şubat): 0–7,2 °C arasında 1.420 saat; uzun yıllar ortalamasına yakın (%100)."

**"Veri eksik" örneği:** "Yağış: veri eksik (bu dönemin 61 gününden 40'ının verisi var)."

**Uzman panelinde ek olarak:**
- Dönemin günlük grafiği: en düşük ve en yüksek sıcaklık çizgisi, yağış çubukları, önceki ve bu ziyaretin işaretleri; geç don penceresi ve iç dolum penceresi gölgeli.
- Soğuklama: saat ve porsiyon, ikisinin normale oranı; Kerman başvuru bandı (54–60 porsiyon, California, doğrulanmadı).
- Toplam ET0 ve su açığı (mm); su yılı yağışının ay ay dağılımı.
- Derece-gün (15 Nisan'dan, taban 7 °C).
- Geç don penceresinde grid en düşük sıcaklığın 2 °C ya da altına indiği gecelerin listesi; şiddetli soğuk bayrağı.
- İç dolum penceresinde 38 °C'yi geçen gün sayısı.
- Çiçeklenme penceresinde yağışlı gün sayısı (8.8).
- Hücre: kimliği, parsele uzaklığı, rakım farkı; veri kapsaması ve geçici gün sayısı; parametre seti sürümü.
- Geçen yılın aynı dönemiyle yan yana karşılaştırma (iki sezon biriktikçe).

**Gerekçe:**
- Sahip çiftçidir; dört satırdan uzun bir hava kutusu okunmaz ve karnenin asıl konusu olan ağaçların önüne geçer. Yağış her mevsim anlamlı olduğu için ilk sıradadır.
- Mevsime göre tek sıcaklık satırı, o dönemde bahçe için önemli olanı gösterir: kışın soğuk, ilkbaharda geç don, yazın sıcak.
- "Metrekareye kg" Türkiye'de televizyondaki hava durumunun dilidir; mm'yi yanında açıklar.
- Not cümlesi hem kaynağı hem sınırı söyler; çukur ve rakım uyarısı don ve soğuklamada grid hatasının en büyük nedenidir.

**Güven:** Kutunun yapısı ve satır sayısı: **orta–yüksek**. Metinler: **orta** (pilot sahiplerle denenmeli).

**Gerçek uzmana soru:** Sahibe bu kutuda eksik ya da fazla gördüğünüz bir satır var mı? Kış don sayısını sahibe göstermek kaygı yaratır mı?

### 8.8 Taslağın geri kalanı

**"Zamansal durum" bölümündeki kurallar:**

- **Tahmin bir ölçümdür. — Kabul.**
- **Gözlenen, ölçülen, tahmin edilen ve çıkarılan ayrı tutulur. — Kabul, bir ekle.** Hava verisi dördünden de ayrı bir sınıftır: bahçede ölçülmemiş, modellenmiş çevre verisi. Portal ve rapor metinlerinde hava değerleri için "ölçüm" kelimesi kullanılmasın.
- **Veri yetmiyorsa tahmin yazılmaz. — Kabul.**
- **Ziyaretler arasındaki durum için ağaç başına model kurulmaz. — Kabul (güven: yüksek).** Ağaç başına su durumu kök derinliğine, toprağa, anaca (menengiç, buttum), eğime ve yan ağaçlarla rekabete bağlıdır. Bunların hiçbiri ölçülmüyor; 9 km'lik hücre ise bir parselin bütün ağaçlarına aynı değeri verir. Böyle bir model ağaçlar arasındaki farkı veriden değil varsayımdan üretir. Ek: ilk sürümde parsel düzeyinde bir "stres endeksi" de sahibe gösterilmesin.
- **Aday 1, periyodisite beklentisi: Değiştir.** Periyodisitenin ana nedeni soğuklama değil, önceki yılın ürün yüküdür: var yılında, iç dolum sırasında o yılın sürgünlerindeki çiçek gözleri dökülür ve ertesi yıl yük azalır. Soğuklama çiçeklenmenin düzenini ve zamanını etkiler; ayrı ve daha zayıf bir etkidir. Öneri:
  - Ana girdi önceki yılların `fruit_load_scale`'i (bir ve iki yıl önce; metodoloji 4.7'deki iki yıl kuralıyla uyumlu).
  - Daha güçlü aday bir **gözlemdir**, model değil: Ağustos ziyaretinde (Kapsamlı #5) o yılın sürgünlerinde çiçek gözü dökümü ya da kış ziyaretinde bir yaşlı sürgündeki çiçek gözü yoğunluğu, yakın plan sorusu olarak. Ertesi yılın yükünü doğrudan gösterir.
  - Hava değişkenleri ikincil girdidir: soğuklama, geç don, çiçeklenmede yağışlı günler.
  - Başlangıç parsel düzeyi. Gözlem ağaç başına yapıldığı için ağaç düzeyi ikinci sezon sonunda değerlendirilir; bu "durum geçiş modeli" değil, gözlenmiş bir göstergeye dayanan beklentidir.
- **Aday 2, kuru tarımda FAO-56 su dengesi: Değiştir (önce daha az varsayımlı bir gösterge).** FAO-56 su dengesi kök bölgesinin tutabileceği su miktarını ister. Kıraç fıstıkta kökler birkaç metreye iner ve toprak derinliği parselden parsele çok değişir. Fıstığın bitki katsayıları (Kc) California'nın sulu bahçelerinden gelir; stresli kıraç ağaca uymaz. Sonuç büyük ölçüde varsayılan toprak suyunu yansıtır. Öneri: Önce aynı kaynağın normaline göre standartlaştırılmış bir kuraklık göstergesi gelsin (3, 6 ve 12 aylık standart yağış ya da yağış–ET0 endeksi; SPI ya da SPEI), parsel düzeyinde ve yalnız uzmana. FAO-56 dengesi ancak parselin toprak derinliği bilinirse ele alınır. ERA5-Land'in kendi toprak nemi (dört katman, 2,9 m'ye kadar) de model değeridir ve toprak dokusu kaba; ilk sürümde gösterilmesin.

**Hava verisi taslağında eksik değerler:**

| Değer | ERA5-Land veriyor mu | İlk sürüm |
| --- | --- | --- |
| Çiçeklenmede yağışlı gün sayısı (`precip_mm ≥ 1`, `bloom_window = 04-10..05-05`) | Evet (yağıştan türer) | **Evet, yalnız uzman ve İP18.** Fıstık rüzgârla tozlanır; çiçeklenmede yağmur tozlanmayı ve meyve tutumunu düşürebilir. Tabloya yeni sütun gerekmez (güven: orta) |
| Dolu | **Hayır.** Dolu grid hücresinden küçük ölçekli bir olaydır; ERA5-Land'de değişkeni yok | Hayır. Dolu zararı yalnız ziyarette gözlenebilir. Bulgu türleri listesinde dolu zararı yok; ayrı bir maddeyle sonra ele alınabilir |
| Kuvvetli rüzgâr | **Kısmen.** Yalnız saatlik ortalama 10 m rüzgâr bileşenleri var, hamle (gust) yok; grid ortalaması kuvvetli rüzgârı düşük gösterir | Hayır. `wind_mean_ms` ET0 için kalır, sahibe gösterilmez |
| Toprak sıcaklığı | Evet (dört katman, model değeri) | Hayır. Fıstık için ilk sürümde karar değiştiren bir kullanımı yok |
| Kar örtüsü | Evet (model değeri) | Hayır |
| Bağıl nem | Evet (çiğlenme noktasından; taslakta `rh_mean_pct` var) | Uzman panelinde gerek yok. Hastalık riski gibi bir kullanım ancak ayrı bir kararla |

**Belgelerdeki eksikler (ana ajan için):**
1. **Yayımlanmış karnedeki hava değerleri değişmemeli.** Taslak hava verisini yayın kuralından muaf tutuyor; bu tablolar için doğru. Ama karne yayımlandığı andaki değerleri göstermeli. Geçici veri sonradan kesinleşince eski karne sessizce değişmesin: ya yayın anındaki özet saklanır, ya özet yayın zamanındaki satırlarla (`fetched_at ≤ yayın zamanı`) yeniden üretilir. Karnede geçici gün varsa bu yazılır (8.7 örneği). Proje ilkesi "eski raporlar kendi sürümüyle kalır" ile aynı.
2. **Dönem özeti uç değerlerin tarihini de döndürmeli.** `parcel_weather_summary` dönemin en düşük ve en yüksek sıcaklığını tarihiyle, geç don penceresindeki don gecelerini ve uzman uyarısı için 2 °C altı geceleri ayrıca vermeli; bugünkü tanımda yalnız sayılar var.
3. **Taslak eşiklerin "metodoloji.md'de belirleneceğini" söylüyor.** Bu bölümün parametreleri `weather-v1` olarak metodolojiye (bölüm 9, karne) bir alt bölüm halinde taşınmalı.
4. **Dona bağlı ek ziyaret** (bölüm 5 madde 13) için geç don uyarısı doğal bir tetikleyicidir; plan ya da metodolojide bağlantı kurulabilir.

### 8.9 Pilot uzmana sorular

1. Uzun, Kırmızı ve Siirt için güvendiğiniz bir soğuklama sayısı var mı? Bölgede soğuklamanın yetmediği bir kış oldu mu, belirtisi neydi?
2. Bahçenin çukur yerinde geç don yöre ortalamasından kaç derece daha soğuk oluyor? Hangi tarihten sonraki don, kaç derecede zarar yapar?
3. Hangi sıcaklıktan sonra "bu yaz fıstığı yaktı" dersiniz? İç dolumda kaç gün süren sıcak dalgası iç doluluğunu bozar?
4. Kıraç bahçede hangi aylardaki yağış ürün için en belirleyici?
5. Geçen yılın meyve yükü ya da Ağustos'ta dökülen çiçek gözleri, ertesi yılın yükünü ağaç bazında ne kadar güvenilir gösteriyor? Saha personeline çiçek gözü sayımı yaptırılabilir mi?
6. Pilot bahçelerde tam çiçeklenme ve hasat başlangıcı genelde hangi tarihlerde? Çiçeklenmede yağmur meyve tutumunu ne kadar etkiliyor?
7. Karnedeki hava kutusunda eksik ya da fazla bir satır var mı? Sahip "uzun yıllar ortalamasının %70'i" ifadesini doğru anlar mı?
8. (8.10) Hasattan sonra sahiple geçen sezonun yağışından mı söz edersiniz, yeni sezonun ilk yağmurlarından mı? "Yağış sezonu başladı" demek için hangi tarih ya da miktar anlamlı?

### 8.10 Su yılının ilk günlerinde yağış satırı

**Öneri:** Seçenek (b), bir tarih eşiğiyle. Ziyaret günü su yılının ilk **60 gününe** düşüyorsa (1 Ekim–29 Kasım; `water_year_min_days = 60`), yağış satırında yeni su yılının toplamı yerine **biten su yılının** toplamı ve normale oranı yazılır. Dönem yağışı cümlesi her zamanki gibi kalır. 60. günden sonra cümle yeniden "1 Ekim'den bu yana" olur. Biten su yılının verisinin kapsaması %80'in altındaysa ya da normali yoksa cümle oransız ya da "veri eksik" yazılır (8.6, 8.7 kuralları).

Örnek, hasat sonrası ziyareti (Ekim):

> Yağış: 18 mm (metrekareye 18 kg). Geçen su yılı (1 Ekim 2025 – 30 Eylül 2026): 412 mm; uzun yıllar ortalamasının %80'i, ortalamanın altında.

**Gerekçe:**
- Ekim'deki ziyaret çoğunlukla hasat sonrası ziyaretidir (#6, 15 Eylül–31 Ekim); takvimdeki en sık ziyaretlerden biri. Bu ziyarette sahip için anlamlı olan, az önce biten sezonun ürününü besleyen geçen su yılının yağışıdır. Seçenek (a) bu bilgiyi tam en ilgili anda saklardı.
- Gaziantep'te Ekim ve Kasım yağışı yıllık toplamın küçük bir kısmıdır (kabaca beşte biri; aynı hücrenin normali kesin değeri verir). Küçük toplamların normale oranı çok oynar. Tek bir yağmurlu gün "%300" gösterebilir. 60 gün sonra, normalde Ekim ve Kasım yağışı birikmiş olur ve oran anlam kazanır. Kış ziyaretinin penceresi (15 Aralık'tan itibaren) eşiğin dışında kalır; kış ziyaretleri yeni su yılını gösterir.
- Tarih eşiği basittir ve sahibe öngörülebilir. "Normalin şu kadar mm'yi geçmesi" gibi bir miktar eşiği hücreden hücreye daha doğru olurdu, ama normali olmayan hücrede çalışmaz.

**Güven:** Seçenek (b): **yüksek**. 60 günlük eşik: **orta** (normalin Ekim–Kasım payına göre 45 ile 75 gün arası da savunulabilir).

**Gerçek uzmana soru:** Hasattan sonra sahiple konuşurken geçen sezonun yağışından mı söz edersiniz, yoksa yeni sezonun ilk yağmurlarından mı? Gaziantep'te "yağış sezonu başladı" demek için hangi tarih ya da miktar size anlamlı gelir?

---

## 9. Çalışma takvimi için hava tahmini (İP20): `workability-v1`

**Tarih:** 29 Kasım 2026 · **Durum:** Uzman ajan kararı; bir ziraat mühendisi tarafından doğrulanmadı, saha verisiyle kalibre edilmedi. Parametre seti: `workability-v1`. · **Dayanak:** [metodoloji.md](metodoloji.md) bölüm 2 "Ziyaret kuralları", [bakım hizmeti ek sözleşmesi](hukuk/bakim-hizmeti-ek-sozlesme-taslagi.md) bölüm 7, bölüm 8 (`weather-v1`), [arayuzler.md](arayuzler.md) `visit_blocked` ve `visit_log`.

**Genel ilke.** Çıktı bir **planlama yardımıdır**, karar değildir:
- Parsel ve gün başına `suitable` (uygun), `risky` (riskli), `unsuitable` (uygun değil), nedenleriyle. Yalnız personel görür; sahip görmez. Son karar her zaman sahada verilir. Ekranda sabit not: "Tahmin yaklaşık 9 km'lik bir alan içindir. Son karar sahada verilir."
- Motor ziyaret kurallarını gevşetmez. Motor "uygun" dese de metodoloji bölüm 2 geçerlidir. Motor "uygun değil" dese de ekip sahaya bakıp çalışabilir; o zaman sonuç kaydedilir (9.9).
- Yanlış "uygun" (boşa yol, saplanan ATV, yangın) yanlış "riskli"den pahalıdır. Eşikler bu yüzden temkinli tarafta.
- Motor havayı bilir; ilaçlamayı, hasadı, sulamayı, zemini ve resmi yasakları bilmez. Bunlar ayrı sorulur.

### 9.1 Faaliyetler ve taşıyıcı

**Öneri:**
- İki faaliyet: `scan` (periyodik tarama ve envanter) ve `mowing`.
- **Taşıyıcı yalnız taramanın çamur kuralında** ayrılır: `mud_class = walk` ya da `wheeled` (`atv` ve `robot`). Diğer bütün eşikler üç taşıyıcıda aynıdır. Kodlar mevcut `scan_platform` değerlerinden türer (`walk` → `walk`; `atv`, `robot` ve eski `motorcycle` → `wheeled`).
- Ziyaret planlanırken `scan_platform` boştur. O zaman `wheeled` hesaplanır; `walk` sonucu farklıysa ikisi yan yana gösterilir ("ATV/robot: uygun değil · yürüyerek: riskli").
- **Biçmede taşıyıcı boyutu yok.** Ekip (motorlu tırpan) ve robot aynı eşikle, `wheeled` çamur kuralıyla değerlendirilir.

**Gerekçe:** Metodoloji çamuru yalnız ATV ve robota yasaklar. Robotun yağmur, sıcak ve çamur sınırı henüz ölçülmedi; ayrı sayı uydurmak olur. Robotun yanında her zaman gözetmen olduğu için personel sınırları robotta da geçerlidir. Biçmede sözleşme (7/2) "ıslak toprak"ta ertelemeyi taşıyıcıya bakmadan yazar; motorlu tırpanla çamurda kayma da gerçek bir tehlikedir.

**Güven:** Taşıyıcının yalnız çamurda ayrılması: **orta–yüksek**. ATV ile robotun aynı çamur sınıfında olması: **düşük** (MARABA-I'nin alt açıklığı az; büyük olasılıkla ATV'den önce saplanır).

**Gerçek uzmana soru:** Kırmızı killi bir fıstık bahçesine yağmurdan kaç gün sonra traktörle, kaç gün sonra yürüyerek girersiniz?

### 9.2 Çalışma pencereleri

**Öneri:** Bütün saatler yerel (`Europe/Istanbul`, UTC+3). Gün doğumu ve batımı parselin konumundan hesaplanır. Bir saat dilimi `[h, h+1)`, orta noktası (h + 30 dk) pencerenin içindeyse pencereye girer. Bugün (gün 0) için geçmiş saatler sayılmaz.

| Faaliyet | Aylar | Pencere |
| --- | --- | --- |
| `scan` | Haziran–Ağustos | `scan_summer_am`: gün doğumu + 60 dk – 11.00 · `scan_summer_pm`: 16.00 – gün batımı − 60 dk |
| `scan` | Eylül–Mayıs | Gün doğumu + 60 dk – gün batımı − 60 dk |
| `mowing` | Haziran–Eylül | Gün doğumu + 30 dk – 11.00 (akşamüstü penceresi yok) |
| `mowing` | Ekim–Mayıs | Gün doğumu + 30 dk – gün batımı − 60 dk |

Ekip süresi (bitişik saat): `scan` için uygun ≥ 3, en az 2; `mowing` için uygun ≥ 4, en az 2. Biçmenin hizmet sezonu (bugün 1 Mart–30 Haziran, katalogdan) motorda değildir; sezon dışı günü planlama ekranı zaten engeller.

**Gerekçe:**
- Yaz tarama penceresi metodoloji bölüm 2'nin aynısı; "yaz" v0.2 takvimindeki aylardır. Diğer aylarda "şafakta ve gün batımında tarama yapılmaz" kuralının aynı 60 dk payı kullanıldı. Gaziantep'te bu, Ocak ortasında yaklaşık 08.45–16.30, Nisan–Mayıs'ta 06.30–18.30 eder.
- Tarama ~2 saattir ([tarama-kiti.md](tarama-kiti.md)); 3 saat kurulum ve gecikme payı bırakır. Büyük parselde yetmez; v1'de alan hesaba katılmaz.
- Biçmede yaz akşamüstü: ot günün en kurusudur ve gözden kaçan kıvılcım gece büyür. CAL FIRE'ın halka verdiği kural da "sabah 10'dan önce, rüzgârlı ve çok kuru günde hiç"tir (readyforwildfire.org).

**Güven:** Tarama pencereleri: **yüksek** (mevcut kural). Biçme penceresi: **orta**. Süreler: **orta**.

**Gerçek uzmana soru:** Haziran'da ot biçmeyi sahada hangi saatte bırakırsınız? Bir günde kaç dönüm biter?

### 9.3 Çamur

**Öneri:** Günlük yağıştan azalan birikim (antecedent precipitation index):

```
S[d]   = min(30, k(month(d-1)) × S[d-1] + P[d-1])      # wetness at 00:00 of day d, mm
M[d,w] = min(30, S[d] + rain from 00:00 of day d to the start of window w)
start: S[today-30] = 0
```

| Ay | `k` |
| --- | --- |
| Aralık, Ocak, Şubat | 0,85 |
| Kasım, Mart | 0,80 |
| Nisan, Ekim | 0,75 |
| Mayıs, Eylül | 0,65 |
| Haziran, Temmuz, Ağustos | 0,50 |

| Sınıf | `risky` | `unsuitable` |
| --- | --- | --- |
| `wheeled` (ATV, robot; biçmede herkes) | M ≥ 5 mm | M ≥ 10 mm |
| `walk` (yalnız tarama) | M ≥ 10 mm | Hiçbir zaman |

- **Eşikler her mevsimde aynı**, mevsim yalnız kurumada (`k`). Etkisi: 25 mm'lik bir yağıştan sonra tekerlekli iş Ocak'ta 6 gün `unsuitable`, 10. güne kadar `risky`; Mart ve Kasım'da 5 ve 8; Nisan ve Ekim'de 4 ve 6; Mayıs ve Eylül'de 3 ve 4; yazın 2 ve 3 gün.
- **Gelecek günler:** aynı formül tahmin yağışıyla ileri yürütülür.
- **Yağış kaynağı, gün gün:** ERA5-Land → o gün yoksa arşivlenmiş kısa vadeli tahmin (o günden önce çıkmış en yeni koşu) → o da yoksa **eksik gün**.
- **Eksik veri:** Son 7 günün biri bile eksikse ya da son 30 günde 24'ten az gün varsa `mud_unknown`: `wheeled` en iyi `risky`, `walk` etkilenmez (neden bilgi olarak yazılır). Daha eski tek tük eksik günler 0 sayılır. Eksik veri hiçbir zaman "kuru" sayılmaz.
- **Kar:** Bugün ya da önceki 3 gün içinde bir gün P ≥ 2 mm ve günlük ortalama sıcaklık ≤ 1 °C ise `snow_possible`: en iyi `risky` (iki faaliyette de). Kar gövde dibini kapatır; erirken çamur yapar.

**Gerekçe:**
- Üst 10–20 cm toprağın yapışkanlığını son yağış ve buharlaşma belirler. Azalan birikim bunu tek sayıyla verir ve "son N gün toplamı"ndan farklı olarak dünkü 10 mm ile 9 gün önceki 10 mm'yi ayırır. Literatürde k çoğunlukla 0,85–0,98'dir ama kök bölgesi ve akış içindir; yüzeyin kuruması daha hızlıdır, bu yüzden daha küçük değerler seçildi. **Killi toprakta taşıt geçebilirliği için doğrulanmış bir k bulamadım;** değerler kış için yaklaşık bir hafta, yaz için bir-iki gün "tava gelme" deneyiminden geri hesaplandı.
- ET0 ile su dengesi daha fiziksel görünür ama toprak türü ve derinliği bilinmeden gerçek bir kazanç sağlamaz; ET0 arşivlenmiş tahmin günlerinde de yok. Aylık k aynı işi görür.
- 30 mm üst sınır: doymuş toprak fazlasını tutmaz (akış ve sızma); sınır olmazsa yağışlı bir Ocak'ın izi Mart'a uzar.
- `walk` için kesin yasak yok: metodoloji yürüyerek taramayı çamurda yasaklamaz ve kış ziyareti penceresinde (15 Aralık–15 Şubat) kurak gün azdır. Kışın tekerlekli iş haftalarca `unsuitable` çıkabilir; bu beklenen sonuçtur, planlama yürüyerek taramaya kaymalıdır.

**Motorun görmediği:** Toprak dokusu, taşlılık, eğim, sürülmüş toprak (sürülü bahçe çok daha geç taşır), damla sulamanın ıslattığı şerit, don çözülmesiyle oluşan sabah çamuru, yerel sağanak. Yer yer yarım gün–birkaç gün hata normaldir.

**Güven:** Formülün biçimi: **yüksek**. k değerleri: **düşük–orta**. 5 ve 10 mm eşikleri: **düşük**. İlk kalibre edilecek parametreler bunlardır.

**Gerçek uzmana soru:** Ocak'ta 25 mm yağıştan sonra bahçe kaç günde tava gelir? Kıraç taşlı ile taban killi bahçe arasında kaç gün fark olur? Sürülmüş ve sürülmemiş bahçe?

### 9.4 Yağmur, ıslak bitki, sis, don, rüzgâr, sıcak (saat kuralları)

**Öneri:** Penceredeki her saat `ok`, `risky` ya da `blocked` olur (kuralların en kötüsü).

| Neden | Faaliyet | `risky` saat | `blocked` saat |
| --- | --- | --- | --- |
| `rain` | İkisi | 0 < saatlik yağış < 0,2 mm; 6 saatlik adımda 0,5 ≤ yağış < 3 mm | saatlik ≥ 0,2 mm; 6 saatlik ≥ 3 mm |
| `wet_vegetation` | `scan`, Nisan–Ekim | Önceki 3 saat içinde biten 6 saatlik adımda ≥ 1 mm; ya da (her çözünürlükte) RH ≥ %90 (çiy) | Saatlik veride önceki 3 saatin toplamı ≥ 0,5 mm |
| `wet_vegetation` | `scan`, Kasım–Mart | Önceki 1 saat içinde biten 6 saatlik adımda ≥ 1 mm | Saatlik veride önceki 1 saatte ≥ 0,5 mm |
| `wet_vegetation` | `mowing` | Önceki 4 saat içinde biten 6 saatlik adımda ≥ 1 mm | Saatlik veride önceki 4 saatin toplamı ≥ 1,0 mm |
| `fog` | İkisi (tahmin yalnız ilk ~60 saat) | %25 ≤ sis < %50 | Sis ≥ %50 |
| `frost` | İkisi | — | T ≤ 1 °C; ya da önceki akşam 18.00'den beri en düşük ≤ 2 °C ise T ilk kez ≥ 3 °C olana kadar |
| `wind` | `scan` | 10 m ortalama ≥ 5,5 m/s (~20 km/sa) | ≥ 8,0 m/s (~29 km/sa) |
| `wind` | `mowing` | ≥ 8,0 m/s | ≥ 10,0 m/s |
| `heat` | `scan` | T ≥ 35 °C | T ≥ 38 °C |
| `heat` | `mowing` | T ≥ 30 °C | T ≥ 35 °C |

- Saatlik bölümde saatin başındaki anlık değer, yağışta o saatin `next_1_hours` toplamı kullanılır. 6 saatlik bölümde T, RH ve rüzgâr iki adım arasında doğrusal ara değerlenir; yağış kuralı adımın toplamına bakar ve adımla kesişen her saate uygulanır; don kuralında adımın en düşük sıcaklığı kullanılır. Geceye ait geçmiş saat yoksa eldeki saatlerle yetinilir.
- **Sis yoksa** (60 saatten sonra) kural atlanır, "sis yok" sayılmaz; güven zaten düşüktür.
- **Rüzgâr çevirisi:** Metodolojideki "~30 km/sa" sahada hissedilen rüzgârdır ve hamleyi içerir. Tahmin 10 dakikalık ortalamadır, hamle vermez. Hamle ortalamanın yaklaşık 1,5 katı kabul edildi: 20 km/sa ortalama ≈ 30 km/sa hamle → `risky`. Ortalamanın kendisi 30'a yaklaşınca → `blocked`. Bu bir planlama eşiğidir: metodoloji 30 km/sa üstünde yalnız yakın planı yasaklar, gezi taraması yapılabilir; ama yakın plansız ziyaret eksik kalacağı için gün planlanmaz.
- **Toz** için tahmin verisi yok; kuvvetli rüzgâr ve kuru dönem yalnız dolaylı işarettir. Motor toz için kural yazmaz.

**Gerekçe:**
- Islak yaprak ve kabuk: görüntüde parlama, lens damlası, kuru dal ve zamk renginin yanıltması; ilaçlı bahçede ıslak yaprak zaten giriş engelidir. Kışın yaprak yok, kuruma süresi kısa tutuldu. Islak ot dolanır, kayar, kötü biçilir; bu yüzden 4 saat.
- Don: bölüm 8.3'teki çukur payıyla uyumlu (grid 2 °C iken çukurda kırağı olabilir). 3 °C kırağının kalkmış sayıldığı kaba eşik; güneşli ve rüzgârsız günde daha erken kalkar.
- Sıcak: tarama orta, motorlu tırpan koruyucu giysiyle ağır iştir. 38 °C `hot_day_tmax_c` ile aynı. Grid öğlen sıcaklığını 1–2 °C düşük gösterebilir ve güneş altındaki ısı yükü gölge sıcaklığından büyüktür; bu yüzden biçme 30'da riskli. Kamera ve robot elektroniği için ayrı eşik yok.

**Güven:** Yağmur: **orta–yüksek**. Islaklık süreleri: **orta**. Don: **orta**. Rüzgâr çevirisi: **orta**. Sıcak: **orta** (ıslak termometre endeksi hesaplanmadı, yaklaşık). Sis: **düşük–orta** (9 km'lik model vadi sisini kaçırır).

**Gerçek uzmana soru:** Yaz sabahı çiy yaprakta kaçta kurur? Yağmurdan kaç saat sonra ot biçmeye başlanır? Kırağı kışın sahada genelde kaçta kalkar?

### 9.5 Kuru otta yangın (yalnız `mowing`)

**Öneri:**

```
cured     = month in {6,7,8,9,10}
            or (month == 5 and sum of P over the previous 10 days < 10 mm)
dry_grass = cured and rain in the previous 24 h < 2 mm
I = RH/20 + (27 - T)/10                 # Angström index, hourly, T in °C, RH in %
if dry_grass:
    I <= 2.0            -> blocked
    2.0 < I <= 2.5      -> risky
    wind(10 m mean) >= 5.5 m/s  -> one class worse (ok -> risky, risky -> blocked)
reason: dry_grass_fire
```

- Mayıs'ın 10 günlük yağışında eksik gün varsa `cured = true` (temkinli). Son 24 saat yağışı bilinmiyorsa "yağmur yok" sayılır.
- `dry_grass` doğruysa gün uygun olsa bile bilgi notu çıkar (`fire_watch`): "Kuru ot: söndürücü ve su bulundurun, iş bitince 30 dk gözcü bırakın, taşlı yerde metal bıçak yerine misina kullanın."
- Motor resmi yasakları bilmez. Haziran–Ekim'de biçme planlanırken valilik ve orman idaresi kısıtı elle kontrol edilir; yasak varsa gün her durumda uygun değildir.

**Gerekçe:** Motorlu tırpanın ve robotun bıçağı taşa çarpınca kıvılcım çıkarır; egzoz da kaynaktır. Tutuşmayı ince ölü otun nemi belirler, o da havanın sıcaklığı ve nemiyle saat içinde değişir. Angström endeksi yalnız T ve RH ister; yayımlanmış sınıfları 4'ün üstü olası değil, 4–2,5 elverişsiz, 2,5–2 elverişlidir (FWICalc yardım sayfası; 2'nin altının "çok olası" olduğunu güvenilir bir kaynaktan teyit edemedim). Haziran sabahı 07.00'de 22 °C ve %50 → 3,0 (ok); 08.00'de 24 °C ve %40 → 2,3 (risky); 09.00'da 26 °C ve %35 → 1,85 (blocked). Sonuç "sabah 10'dan önce" pratiğiyle örtüşür. Kuru Haziran gününde kesintisiz 4 uygun saat çoğu zaman çıkmaz ve gün `risky` ya da `unsuitable` olur; bu istenen sonuçtur: biçme Mart–Mayıs'a çekilmeli.

**Sınırı:** Endeks İsveç ormanı ve öğlen 13.00 için geliştirildi; Akdeniz yazında öğleden sonra hep en tehlikeli sınıftadır. Bu yüzden gün sınıfı değil, saat kapısı olarak kullanıldı. Rüzgâr endekste yok, ayrı kural eklendi.

**Güven:** Yaklaşım: **orta**. Eşikler: **düşük–orta**. Otun kuruma tarihi (Haziran başı): **orta** (yağışlı ilkbaharda iki hafta kayar, kurakta Mayıs ortasına iner). `weed_height` otun boyunu verir, kuruluğunu vermez.

**Gerçek uzmana soru:** Pilot bahçelerde ot hangi haftada sararır? Kuru otta tırpanla iş yapmayı hangi havada bırakırsınız; yörede tırpandan çıkan yangın gördünüz mü?

### 9.6 Saatlerden güne: en kötü kuralı

**Öneri:** Her faaliyet (ve `mud_class`) için sırayla:

1. Penceredeki her saat 9.4 ve 9.5'in en kötüsünü alır.
2. Her pencere için `ok_run` = en uzun kesintisiz `ok` saat sayısı, `usable_run` = en uzun kesintisiz `ok` ya da `risky` saat sayısı.
3. Pencere sınıfı: `ok_run ≥ ok_hours` → `suitable`; değilse `usable_run ≥ min_hours` → `risky`; değilse `unsuitable`. (`scan` 3/2, `mowing` 4/2.)
4. Pencerenin çamur sınıfı (9.3) ve tavanları (`mud_unknown`, `snow_possible`, `trend_only`, `forecast_stale`: en iyi `risky`) uygulanır; pencere sonucu bunların **en kötüsüdür**.
5. Günün sonucu pencerelerin **en iyisidir**; `best_window` (başlangıç, bitiş) ile gösterilir.
6. Nedenler: `risky` ya da `unsuitable` günde, seçilen pencerede saatleri `risky` ya da `blocked` yapan kodlar ve uygulanan tavanlar; önce `unsuitable` yapanlar. `suitable` günde neden yazılmaz, yalnız bilgi notları (`fire_watch`, `coarse_steps`). Saat yetmiyor ama başka neden yoksa (örneğin bugün geç kalındı) `short_window`.
7. Penceredeki saatlerin tahmini yoksa sonuç sınıf değil `null` ("veri yok") ve `forecast_missing` olur; `unsuitable` yazılmaz.

**Güven:** **orta–yüksek** (kural basit; saat sayıları pilotta değişebilir).

**Gerçek uzmana soru:** Yağmur öğleden sonra bekleniyorsa sabah 2 saatlik bir bahçeye gider misiniz?

### 9.7 Tahminin yaşı ve uzaklığı

**Öneri:**

| Gün | Veri | `confidence` | Sınıf |
| --- | --- | --- | --- |
| Pencerenin bütün saatleri saatlik bölümde (pratikte bugün, yarın; gün 2'nin bir kısmı) | 1 saat | `high` | Üçü de |
| Gün 2 (6 saatliğe düşen kısım) – gün 5 | 6 saat | `medium` | Üçü de; bilgi notu `coarse_steps` |
| Gün 6 – 9 | 6 saat | `low` | **Hiçbir zaman `suitable`:** en iyi `risky`, `trend_only` ("yalnız eğilim"). `unsuitable` olabilir ama soluk gösterilir |

- Gün 6–9 sonucu **hiçbir işi tetiklemez** (SMS, erteleme, ekip iptali). Erteleme kararı gün 1'de, en geç gün 0'da verilir (sözleşme 7/2: mümkünse bir gün önce). Gün 3–5'te `unsuitable` yalnız "yedek gün ayır" önerisidir.
- **Bayat tahmin:** tahminin kendi güncellenme zamanı 24 saatten eskiyse `forecast_stale`, en iyi `risky`; 48 saatten eskiyse `forecast_missing`.

**Gerekçe:** Saatlik bölüm ~60 saattir; MET küresel tahmini günde 4 kez güncellenir, hamle ve yağış olasılığı yalnız İskandinav bölgesindedir (MET veri modeli sayfası). Olasılık bilinmediğinden 6. günden sonra tek bir koşunun kuru göstermesi "uygun" demeye yetmez. 3–5. günde konvektif ilkbahar yağışları dışında yağışlı–kuru ayrımı planlama için kullanılabilir.

**Güven:** Gün 6+ için `suitable` yasağı: **yüksek**. 5. gün sınırı: **orta**.

**Gerçek uzmana soru:** Ekip ve ATV'yi kaç gün önceden bağlıyorsunuz; hangi gün artık değiştirmek zor olur?

### 9.8 Neden kodları ve metinler

**Öneri:** Sıra, ekrandaki öncelik sırasıdır. `{}` içindekiler motorun doldurduğu sayılardır.

| Kod | Tür | Metin (ops) |
| --- | --- | --- |
| `forecast_missing` | veri | Bu gün için tahmin yok. |
| `mud` | engel / risk | Zemin çamurlu olabilir (ıslaklık {m} mm, eşik {esik} mm). |
| `rain` | engel / risk | Çalışma saatlerinde yağmur bekleniyor ({mm} mm). |
| `wet_vegetation` | engel / risk | Yağmur ya da çiyden yaprak ve ot ıslak olabilir. |
| `snow_possible` | risk | Son günlerde kar yağmış olabilir; yer kapalı ya da çamurlu olabilir. |
| `fog` | engel / risk | Sis bekleniyor. |
| `frost` | engel | Sabah don ya da kırağı bekleniyor; {saat}'ten önce başlamayın. |
| `wind` | engel / risk | Rüzgâr kuvvetli (ortalama {kmh} km/sa, hamleler daha yüksek). |
| `heat` | engel / risk | Aşırı sıcak bekleniyor ({t} °C). |
| `dry_grass_fire` | engel / risk | Kuru otta yangın riski yüksek ({saat} sonrası). |
| `short_window` | engel / risk | Kalan uygun saat yetmiyor. |
| `mud_unknown` | risk | Son günlerin yağışı eksik; zemin sahada kontrol edilmeli. |
| `forecast_stale` | risk | Tahmin güncel değil ({saat} saatlik). |
| `trend_only` | risk | Yalnız eğilim: tahmin bu kadar uzak gün için güvenilir değil. |
| `coarse_steps` | bilgi | 6 saatlik tahmin; saatler yaklaşık. |
| `fire_watch` | bilgi | Kuru ot: söndürücü ve su bulundurun, iş bitince 30 dk gözcü bırakın, taşlı yerde misina kullanın. |

`frost` metninde saat bilinmiyorsa "kırağı kalkmadan başlamayın" yazılır.

**Güven:** **orta–yüksek**.

**Gerçek uzmana soru:** Ops için en çok işe yarayan neden metni hangisi; eksik gördüğünüz bir neden var mı?

### 9.9 Sahadan kayıt ve kalibrasyon

**Öneri:** Yeni tablo açmadan üç küçük kayıt:

1. **Olan alanlar kullanılır.** `visit_log.data.weather` (`sky`: `rain`, `dust`…; `wind`: `calm`, `light`, `strong`; `temp_c`) ve `visit_blocked` (`rain`, `dust_wind`, `weather_other`, `flood`, `official_ban`) tahminle karşılaştırılır. `flood` zemin için en güçlü "çok ıslak" işareti.
2. **Eksik olan zemin.** Hiçbir alan çamuru sormuyor. Öneri: ziyaret kaydına `visit_log.data.ground` = `dry` (kuru), `damp` (nemli, ayakkabıya yapışmıyor), `muddy` (çamur yapışıyor) ve `stuck` (tekerlek ya da araç saplandı); metin "Zemin nasıldı?". Zorunlu değil, tek dokunuş. `visit_blocked.detail` için ayrıca `mud` (`reason = weather`); bugün çamur `weather_other` ve nota düşüyor, sayılamıyor.
3. **Biçme için** `visit_blocked` yazılmaz (yalnız `inventory` ve `periodic_scan`). Ertelemede operasyon mevcut talep geçmişine (`service_request_event`) aynı neden kodlarından birini seçmeli; not yetmez.

Ayrıca planlama anındaki motor çıktısı (sınıf, nedenler, M, tahmin koşusu, `workability-v1`) ekleme-yalnız saklanmalı. Yoksa "ne demiştik" geriye dönük ölçülemez.

**Kalibrasyon:** En az 30 ziyaret ya da bir kış bitince, zemin cevabına göre: `unsuitable` dediğimiz günlerin kaçı `muddy`/`stuck`; `suitable` dediğimizin kaçı `muddy`. Sonra yalnız 5 ve 10 mm eşikleri (gerekirse k) değişir ve `workability-v2` olur; eski sonuçlar kendi sürümüyle kalır. Aynı parselde hep aynı yönde sapma varsa parsele elle `drainage` düzeltmesi (`fast`/`normal`/`slow`) ikinci adımdır; v1'de yok.

**Güven:** **yüksek** (zemin cevabı en ucuz ve en değerli veri).

**Gerçek uzmana soru:** Ekip "nemli" ile "çamurlu"yu aynı anlamda kullanır mı; ayakkabıya yapışma ölçütü anlaşılır mı?

### 9.10 Belgelerdeki çelişki ve eksikler (ana ajan için)

1. **Yürüyerek tarama artık tekerlekli.** 20 Kasım'dan beri `walk` elle çekilen arabadır ([tarama-kiti.md](tarama-kiti.md)). Metodolojideki "çamurda ATV ya da robotla tarama yapılmaz" kuralı arabayı saymıyor; arabanın çamurda çekilip çekilemediği denenmedi. v1 kuralı bozmaz (`walk` en kötü `risky`), ama karar sahip ya da pilotla netleşmeli. **Çözüldü (sahip, 30 Kasım 2026):** araba çamurda batmıyor; `walk` sınıfı aynen kalır.
2. **Ön kontrol çamur, don, rüzgârı sormuyor.** Ziyaret kuralları (bölüm 2) var, bölüm 7 ön kontrolü yalnız ilaçlama ve hasadı soruyor. 9.9'daki zemin sorusu ön kontrole de konabilir. **Sahip kararı (30 Kasım 2026):** çamur (zemin) sorusu eklenmez.
3. **`apps/field/README.md`** "hava durumu ziyaret kaydına henüz eklenmedi" diyor; `visit_log` hava alanını taşıyor. Güncellenmeli.
4. **Tahmin `weather_daily`'ye yazılmamalı.** O tablo ERA5-Land içindir (kaynak önceliği, karne, yayın anı). Arşivlenmiş tahmin ayrı tabloda durmalı, karneye hiç girmemeli; kaynak ve koşu zamanı satırda yazmalı.
5. **Gök gürültüsü:** Açık bahçede 1,6 m direkli kitle yıldırım önemlidir. Küresel tahminde ayrı bir olasılık yok; `symbol_code` "thunder" içeriyorsa (Gaziantep'te verilip verilmediğini doğrulayamadım) o saat `blocked` yapılabilir. v1'de yalnız yağmur kuralı vardır; ekibe yazılı kural: gök gürlerse 30 dk çalışma durur.
6. **Ziyaretler arası en az 3 hafta, ilaçlama (2 gün önce sorulur), hasat ve çöpleme** kuralları motorda yoktur; planlama ekranı bunları hava sınıfının yanında ayrı göstermeli, yoksa "uygun" yanlış okunur.

### 9.11 Pilot uzmana sorular

1. Kırmızı killi ve taşlı kıraç bahçede 25 mm kış yağmurundan sonra kaçıncı günde yürüyerek, ATV ile, traktörle girilir? Sürülmüş bahçede fark ne kadar?
2. Ot hangi haftada sararır; kuru otta tırpanı hangi hava koşulunda durdurursunuz? Robot bıçağı için aynı kural geçer mi?
3. Yağmurdan kaç saat sonra ot biçilir, kaç saat sonra yaprak kuru sayılır? Yaz sabahı çiy kaçta kurur?
4. Kışın kırağı genelde kaçta kalkar; çukur yerde ne kadar geç?
5. Hangi rüzgârda fotoğraf çekmeyi bırakırsınız; grid ortalama rüzgârı (hamle hariç) sahadakiyle nasıl ilişkili?
6. Biçme ve tarama için sıcak sınırınız kaç derece; öğle arası ne kadar?
7. Ekip ve ATV kaç gün önceden bağlanır; tahmin kaç gün sonrasına kadar plan değiştirmeye değer?

---

## 10. Arazi katmanı: `terrain-v1`

**Tarih:** 2 Aralık 2026 · **Durum:** Uzman ajan kararı; bir ziraat mühendisi tarafından doğrulanmadı, sahada ölçülmedi. Parametre seti: `terrain-v1`. · **Dayanak:** [arazi-katmani.md](arazi-katmani.md) (tasarım notu, taslak), bölüm 8.3 (don günü), bölüm 1.1'de 4.5 (`frost_damage_scale`), bölüm 3 (envanter raporu), bölüm 9.3 ve 9.9 (çamur, zemin kaydı), [MVP.md](MVP.md) (sahibe yalnız uzman onaylı sonuç).

**Genel ilke.** Arazi katmanı bir **geometri ölçümüdür**, bahçe hakkında yargı değildir:
- Kaynaklar uydudan türetilmiş yükseklik modelleridir: GEM-15 (15 m, 2022–2024, deneysel) ve Copernicus GLO-30 (30 m, 2011–2015). Bahçede ölçülmedi. Hava verisi gibi ayrı bir sınıftır (8.8): "ölçtük" denmez, "yükseklik verisine göre" denir.
- **Bu ölçek suyu ve soğuk havayı yönlendiren küçük yapıları göremez:** set, duvar, çit ya da sık ağaç sırası, teras, yol hendeği, menfez, sürüm izi. Fıstık bahçesinde don ve su sorunlarını çoğu zaman tam bu yapılar belirler. Gösterge bu yüzden bir **soru üretir**, cevabı sahada ölçülür.
- **Ağaçlı parselde "çıplak arazi" modeli ağacı tam ayıklayamaz.** Demo parseli A'da GEM-15 DTM yetişkin ağaç bloğunun üstünde ~2 m kabarıyor. GLO-30 zaten yüzey modelidir (ağaç dahil). İki kaynağın uyuşması doğruluğu kanıtlamaz; ikisi aynı taçtan aynı yönde etkilenebilir.
- Arazi yıldan yıla değişmez. Hesap parsel ve kaynak sürümü başına bir kez yapılır; uzman da parsele bir kez bakar.
- "Don riski", "su birikmesi riski", "drenaj gerekli" sınıfları bu sürümde **yoktur**. Eşik koymak için bölgede ölçülmüş ilişki yok (10.3–10.5); önce sahada iz toplanır (10.7). Sıcaklık kaydedici kurulmaz (işletme kararı, 2 Aralık 2026); soğuk hava yorumu ancak sahada görülen don hasarıyla (4.5) sınanır.

### 10.1 Güvenilirlik kuralları

**Öneri:**
- **Parsel içi göstergeler** (eğim, yön, parsel içi kot farkı, kapalı çukur) yalnız GEM-15'ten ve parselde en az **20 piksel** varsa hesaplanır (`min_parcel_pixels = 20`, ≈0,45 ha). GLO-30 parsel içinde yalnız karşılaştırma içindir; 1 ha'lık parsele ancak 11 pikseli düşer.
- **Uyuşma kuralı** (her gösterge ayrı): eğim farkı ≤ 1° (`agree_slope_deg = 1.0`); iki eğim de ≥ 1° ise yön farkı ≤ 45° (`agree_aspect_deg = 45`); TPI farkı ≤ 1 m (`agree_tpi_m = 1.0`); parsel içi kot farkında fark ≤ 1 m (`agree_relief_m = 1.0`). Tutmazsa gösterge `unreliable`. Mutlak kot karşılaştırılmaz (iki kaynağın düşey datumu ve dönemi farklı olabilir).
- **Taç şüphesi** (`canopy_bias_suspect`): parselde yetişkin ağaç varsa (envanterde verimli ya da yaşlı sınıf çoğunluktaysa) parsel içi GEM göstergeleri, saha doğrulaması gelene kadar "taç etkisi olası" işaretini taşır.
- **Saha doğrulaması bizde var:** tarama kitinin PPK'lı yörüngesi sıra sıra zemin kotunu santimetre düzeyinde verir (anten yüksekliği bilinen araba ya da ATV). Taranmış parselde parsel içi eğim ve kot farkı bu yörüngeden de hesaplanmalı; GEM ile farkı 0,5 m'yi aşarsa (`ppk_check_m = 0.5`) yörünge değeri esas alınır. İP16 LiDAR'ının zemin noktaları ikinci, daha sık kaynaktır.
- **Parsel içi kot farkı** en yüksek eksi en düşük değil, %95 ile %5 yüzdelik arasındaki farktır (`relief_p5_p95_m`). Tek pikselin gürültüsünü ve köşedeki ağaç kabarmasını keser.

**Gerekçe:** Demo parselinde GEM 2,5°, GLO 0,7° eğim veriyor; gerçek eğim %1'in (≈0,6°) altında. Bu kurallarla A parselinin eğimi `unreliable` ve taç şüpheli çıkar, pilot parselininki (1,6° ve aynı yön) geçer. Saha doğrulaması için yeni bir iş gerekmez; yörünge her taramada zaten üretiliyor.

**Güven:** Kuralların biçimi: **orta–yüksek**. Sayısal sınırlar (20 piksel, 1°, 45°, 1 m): **düşük–orta**; GEM-15'in düşey doğruluğunu bilmiyoruz. PPK yörüngesinin öncelikli olması: **yüksek**.

**Gerçek uzmana soru:** Pilot parsellerde sahada eğim ölçüldü mü (nivo, kot projesi, sulama projesi)? Varsa bu değerlerle karşılaştıralım.

### 10.2 Kot, eğim ve yön

**Agronomik soru:**
- **Kot:** bölge iklimi ve hava hücresiyle fark (8.3'teki `elevation_note_m`). 449–531 m'lik düzlükte bahçeler arasında kot tek başına bir şey söylemez.
- **Eğim:** ilkbahar ve sonbahar sağanağında yüzey akışı ve erozyon. Kıraç bahçede sürüm yaygındır; eğim yönünde sürülmüş çıplak toprak en çok taşınır. Kıraç bahçede ağaç dibine açılan çanak ve su hasadı işlerinde de eğim belirleyicidir. (Deneyim, kaynak yok.)
- **Yön:** güneye bakan yamaç ilkbaharda daha erken ısınır, uyanma öne kayabilir; yazın daha kurudur. Bu ancak belirgin eğimde (birkaç derece) önemlidir. Hafif eğimde yönün tek kullanımı **suyun hangi yana aktığıdır**.

**Söyleyemez:** Set, hendek ve sürüm izi gibi yerel dik yerler; tekerleğin kayacağı nokta; toprağın derinliği ve geçirgenliği. Parsel ortalama eğimi, içindeki 20 m'lik dik şeridi göstermez.

**Öneri:**
- Eğim derece ve yüzde olarak saklanır; personel ve sahip ekranında **yüzde** (çiftçinin dili), uzman panelinde ikisi.
- Personel için eğim sınıfı (`slope_class`): `flat` < %2, `gentle` %2–5, `moderate` %5–10, `steep` ≥ %10. **Değiştir (10.11/6):** ilk taslakta %2–6, %6–12, %12; bahçe sahibi eğim yönünde sürümü %5'ten sonra sorun, %8–10'dan sonra açık oyuntu sayıyor. Sahibe metindeki sözler: `flat` "düz", `gentle` "hafif eğimli", `moderate` "eğimli", `steep` "dik".
- Yön: eğim < 0,5° ise "düz, yön yok" (`flat_slope_deg = 0.5`); 0,5–6° arasında yalnız "akış yönü" olarak; ≥ 6° (≈ %10) ise güneşlenme yönü olarak da (`aspect_min_slope_deg = 6`). **Değiştir (10.11/7):** ilk taslakta 3°; bahçe sahibine göre yön ancak %10–15'ten dik yamaçta çiçeklenmeyi değiştirir, düzlükte değiştirmez.
- Erişim (ATV, robot, iş makinesi) için **eşik önermiyorum.** Robotun eğim sınırı ölçülmedi (9.1'deki ilkeyle aynı) ve 15 m veri yerel dikliği göstermez. Ops'a yalnız parselin en dik %10'unun eğimi (`slope_p90`) bilgi olarak gösterilir.

**Gerekçe:** Bölgedeki parsellerin çoğu `flat` ya da `gentle` çıkacak; sınıf ancak yamaç bahçelerini ayırır. 3°'nin altındaki eğim gelen güneşi birkaç yüzdeden fazla değiştirmez; "kuzeye bakan bahçe" demek orada yanıltır.

**Güven:** Eğim sınıfları: **orta**. 3° yön eşiği: **orta**. Erişim eşiği önermemek: **yüksek**.

**Gerçek uzmana soru:** Kaç yüzde eğimden sonra eğim yönünde sürümü sorun sayarsınız? Gaziantep'te güney yamaçtaki fıstık kuzeydekinden kaç gün önce çiçeklenir?

### 10.3 Göreli konum (TPI, alçak alan payı) ve geç don

**Agronomik soru:** Açık ve durgun gecelerde soğuyan hava yamaçtan aşağı süzülür, alçak yerde ve onu tutan engelin önünde birikir. FAO'nun don koruma kitabı alçak yerlerden ve soğuk hava akışını tıkayan araziden kaçınmayı önerir, "yerel ölçümün yerini hiçbir şey tutmaz" der (Snyder ve de Melo-Abreu, 2005, FAO). Fıstıkta asıl risk çiçeklenmedeki dondur. Laboratuvar çalışmasında İran çeşitlerinin çiçek gözleri sıkı salkımda yaklaşık −8 °C, tam çiçekte ve sonrasında yaklaşık −4 °C'de ağır zarar görmüş (Pakkish ve ark., 2011, Journal of Biological and Environmental Sciences 5(15)). Uzun ve Kırmızı için bu değerleri bulamadım. Sahada zarar tacın altında ve bahçenin çukur yerinde yoğunlaşır (4.5).

**Söyleyemez:**
- **Kaç derece daha soğuk olduğunu.** Çevresinden 1–1,5 m alçak olmanın geç don gecesinde kaç derece fark ettiğine dair bölgede ölçüm yok. Fark rüzgâra, bulutluluğa, çevredeki engellere ve bahçenin kendi sıralarına bağlıdır.
- **Sapmanın yönünü.** Parselin taçlı olması kotunu yükseltir (TPI'yi az gösterir); çevredeki taçlı bahçeler çevre ortalamasını yükseltir (TPI'yi çok gösterir). Fıstık bahçeleriyle çevrili bir parselde hangisinin ağır bastığı bilinmez.
- Soğuk havanın çıkışını tıkayan set, duvar ve sık sırayı.

**Öneri:**
- **"Don riski" sınıfı ve eşiği önermiyorum.** Metreyi dereceye çevirecek tek bir ölçümümüz yok.
- Personel için **tanımlayıcı konum sınıfı** (`relative_position`), 1 km içinde parselden alçak alanın payına göre: ≤ %20 `low`, ≥ %80 `high`, arası `mid` (`position_low_share = 0.20`, `position_high_share = 0.80`). Ayrıca TPI500 ≤ −3 m ise "çevresinden belirgin alçak" işareti (`tpi_low_m = -3`). **Değiştir (10.11/1):** ilk taslakta −2 m; bahçe sahibine göre geniş düzlükte 1–2 m bahçeler arasında ayırt edici değil, don cebi 3–5 m'den derin, kapalı ya da çıkışı tutulmuş yerdir. İki parsel de bu kurallarla `mid` ve işaretsiz çıkar.
- Bu sınıf yalnız **geç don uyarısında hangi parsele önce gidileceğini** belirler (10.6). Sahibe gösterilmez.

**Gerekçe:** Yüzdelik pay, bölgenin genel eğiminden etkilenmez ve "orta konum" demek bir sayıdan daha az yanlış anlaşılır. TPI'nin metre değeri düz bölgede küçük kalır; −2 m, iki kaynağın gürültüsünün ve taç etkisinin rahatça üstündedir. TPI yöntemi: Weiss (2001), ESRI kullanıcı konferansı posteri.

**Güven:** Don riski eşiği koymamak: **yüksek**. Konum sınırları (%20, %80, −2 m): **düşük**.

**Gerçek uzmana soru:** Geç don zararını bahçenin alçak kısmında daha çok görüyor musunuz? Çevresinden 1–2 m alçak olmak fark eder mi, yoksa ancak belirgin çukurda mı?

### 10.4 Kapalı çukur

**Agronomik soru:** Kış yağmurundan sonra göllenen yer. Fıstık ıslak toprağa duyarlıdır: uzun süre doymuş toprak kök boğulmasına ve Phytophthora kök ve kök boğazı çürüklüğüne zemin hazırlar; hastalık drenajı kötü ağır topraklarda artar (UC IPM, Pistachio Pest Management Guidelines; California'nın sulu bahçelerinden, aktarımı belirsiz). Damla sulamalı bahçede çukurdaki ağaç fazladan su da alır. Kıraç bahçede ağaç kışın uykudadır; uyku döneminde kısa göllenme daha az zarar verir (genel meyve ağacı bilgisi, fıstık için kaynak bulamadım). Çukur aynı zamanda soğuk hava cebidir.

**Söyleyemez:** 1 m'den sığ çukuru (gürültü ve taç kabarması), toprağın suyu ne kadar hızlı çektiğini, taban suyunu, çukurun bir hendekle boşaltılıp boşaltılmadığını.

**Öneri:**
- Çukur yalnız derinliği ≥ 1,0 m (`sink_min_depth_m = 1.0`) ve alanı ≥ 675 m² (`sink_min_area_m2 = 675`, 3 GEM pikseli) ise, taç şüphesi yoksa ve GLO-30 ya da PPK yörüngesi teyit ediyorsa raporlanır. Aksi halde "ölçüm sınırının altında" yazılır; sayı uzman panelinde kalır.
- Demo parseli A'nın 0,9 m'lik çukuru bu kurala göre raporlanmaz; pilot parselinin 0,15 m'si de.
- Raporlanan çukur, personele kış ve uyanma ziyaretlerinde su birikintisi sorusunu ve çukurdaki ağaçların gövde dibine bakmayı açar (10.7).

**Gerekçe:** Taçlı bahçede DTM'nin kabarması, kabarmanın kenarında sahte çukur üretir; A parseli bunun örneği. Yanlış "çukur" ölçümü yanlış bir kök sorunu arayışına yol açar.

**Güven:** 1 m sınırı: **düşük–orta** (GEM-15'in düşey gürültüsü bilinmiyor). Teyit şartı: **yüksek**.

**Gerçek uzmana soru:** Kış yağmurundan sonra su kaç gün göllenirse fıstık zarar görür? Kıraç ve sulu bahçede fark var mı?

### 10.5 Yukarıdan gelen su ve akış çizgisi

**Agronomik soru:**
- **Erozyon:** Çıplak, sürülmüş kıraç toprakta sağanak, akış çizgisi boyunca oyuntu açar, ağaç dibini oyar ya da toprak yığar.
- **Ek su:** Kıraç bahçede yukarıdan gelen su bir kazanç da olabilir; yöre çiftçisi akış yolundaki ağacın daha gür olduğunu bilir. (Deneyim, kaynak yok.)
- **Göllenme:** Akış çizgisi parsel içinde düzleşir ya da bir sete takılırsa su birikir (10.4).
- **Soğuk hava yolu:** Soğuk hava da kabaca suyun yolunu izler. Pilot parselinden geçen ~10 ha'lık akış çizgisi bir don yolu da olabilir.

**Söyleyemez:** Düzlükte D8 akış yönü kararsızdır; yol, hendek, tarla seti ve menfez suyu tamamen başka yöne çevirebilir. Yukarıdaki alanın ne kadarının gerçekten akış verdiği bilinmez: toprak, bitki örtüsü, asfalt.

**Öneri:**
- Sınıf yok, **ziyaret tetikleyicisi** var: akış çizgisi parselden geçiyor ve yukarıdan gelen alan ≥ 5 ha ya da parsel alanının ≥ 5 katıysa `runoff_check` (`runoff_min_upslope_ha = 5`, `runoff_min_upslope_ratio = 5`). Pilot parseli bu kuralla işaretlenir, demo parseli A işaretlenmez.
- `runoff_check`'li parselde akış çizgisinin parsele girdiği ve çıktığı nokta ile parselin en alçak noktası personelin haritasında işaretlenir; ziyarette oraya bakılır (10.7).

**Değiştir (işletme, 3 Aralık 2026):** Saha sorusu kalmadığı için kural bir ziyaret tetikleyicisi değil, sahibe yazılan olgu cümlesinin (`runoff_path`, 10.8) koşuludur. Eşik **2 ha ya da parsel alanının 2 katı** (`runoff_min_upslope_ha = 2`, `runoff_min_upslope_ratio = 2`), iki kaynağın küçüğüyle. Yukarı alan iki kaynakta da **30 m'de** hesaplanır (`upslope_cell_m = 30`; GEM-15 2×2 ortalama, GLO-30 kendi ızgarası) ve ikisi en çok 2 kat ayrışabilir (ikisi de 0,5 ha altındaysa uyuşur). 15 m'de GEM'in ince pürüzü akışı topluyordu: pilot parselinde 15 m'de 12,3 / 2,4 ha, 30 m'de 3,8 / 3,2 ha. Pilot parseli yine işaretlenir, demo parseli A işaretlenmez (30 m'de 0 / 2,3 ha, uyuşmuyor).

**Güven:** Tetikleyici olarak kullanmak: **orta–yüksek**. 5 ha ve 5 kat: **düşük**.

**Gerçek uzmana soru:** Kıraç bahçeye yukarıdan gelen yağmur suyu ağaca yarar mı, zarar mı?

### 10.6 Mevcut veriyle birleştirme

**Öneri:**
1. **Hava verisi (İP19):** Hava hücresiyle rakım farkı (`elevation_diff_m`, 8.3) parselin `terrain-v1` ortalama kotundan hesaplansın. Arazi göstergesi hava değerini **düzeltmez**: rakım düşüşü don gecesinde terstir (8.3).
2. **Geç don uyarısı (8.3):** Uyarı (`late_frost_alert_tmin_c`) çıktığında dona bağlı ek ziyaret (bölüm 5 madde 13) için sıra: önce `relative_position = low`, `tpi_low` işaretli ya da raporlanmış çukuru olan parseller, sonra `runoff_check`'liler, sonra diğerleri. Bu bir öncelik sırasıdır; uyarıyı ya da don olasılığını değiştirmez.
3. **Don hasarı (`frost_damage_scale`):** Ek ya da ilkbahar ziyaretinde ağaçların kotu bilinir (PPK yörüngesi, LiDAR). Ölçek her ağaçta zaten girildiği için ek iş yoktur. İki sezon sonra uzman panelinde "parselin en alçak ve en yüksek üçte birinde don hasarı" karşılaştırması gösterilsin. Bu, arazinin don ile ilişkisini **bizim bahçelerde ölçen** ilk veri olur.
4. **Yağış (İP19) ve akış:** `runoff_check`'li parselde, iki ziyaret arasında günlük yağışı ≥ 20 mm olan bir gün varsa (`runoff_rain_mm = 20`), bir sonraki ziyarette akış izi sorusu zorunlu olur (10.7). ERA5-Land sağanak tepesini düşük gösterir; bu sınır temkinli tarafta.
5. **Gövde dibi ve kök boğazı:** Çukurdaki ve akış çizgisindeki ağaçlar uzman panelinde ayrı renkle; zamklanma ve kabuk koyulaşması bulgusunda uzman konumu görür. Otomatik bağ kurulmaz.
6. **Çamur (9.3):** 9.9'daki `drainage` (`fast`/`normal`/`slow`) parsel düzeltmesi araziden **otomatik verilmez**; zemin cevapları biriktikçe uzman verir, arazi göstergesi yalnız yanında durur.

**Gerekçe:** Arazinin işe yaradığı yer bugün "nereye bakalım" sorusudur. Yorumu, saha izleri toplandıktan sonra pilot uzmanı yapar.

**Güven:** Birleştirmenin biçimi: **orta–yüksek**. 20 mm: **düşük**.

**Gerçek uzmana soru:** Akış izine bakmak için en uygun ziyaret kış mı, Mart sonu mu?

### 10.7 Saha protokolü: akış izi

**Uygulanmaz (işletme kararı, 2 Aralık 2026):** saha sorusu eklenmez; katman uydu kaynaklarına ve iki kaynağın uyumuna dayanır. Aşağıdaki öneri kayıt için duruyor.

**Kenar kaydı (envanter ziyareti ya da parselin ilk ziyareti, bir kez; 10.11/9):** Her kenar için ne var (`none`, `wire_fence`, `stone_pile`, `earth_bank`, `wall`, `hedge`, `road`, `ditch`), yaklaşık yüksekliği, kesintisiz mi; suyun bahçeye girdiği nokta, menfez ya da hendek ağzı, komşuda dolgu ya da tesviye. Fotoğraf ve konumla (`edge_features`). Alçak kenara özellikle bakılır: suyu ya da soğuk havayı tutuyor mu? 15 m'lik verinin göremediğini kapatan tek kayıt budur.

**Akış izi (personel parsel sorusu; `runoff_check`'li parselde her zaman):** Oyuntu ve su yolu için Mart sonu ziyareti, **ilk sürümden önce** yakalanırsa; sürüm yapılmışsa kış ziyareti. Göllenme için kış ziyareti, tercihen büyük bir yağmurdan sonraki hafta (10.11/8).
- "Bahçede su yolu, toprak oyuntusu ya da toprak birikintisi var mı?" (`runoff_trace_present`, evet/hayır; evetse fotoğraf ve konum).
- "Su birikmiş ya da yeni çekilmiş yer var mı?" (`standing_water_present`; ince çatlak kil kaymağı, yosunlu yüzey de sayılır).
- Personel işaretli noktada şunlara bakar: oyuntu ve yarıntı; ağaç dibinde oyulma ya da toprak yığılması; açığa çıkmış kök; sürüklenmiş ot ve çöp çizgisi; kil kaymağı; yıkılmış set; suyu yönlendiren yol hendeği, menfez, komşudan gelen su yolu. Gördüğü yapı (set, duvar, hendek) aynı yere not olarak girilir.

**Gerekçe:** Bu iki soru, arazi göstergesinin bizim bahçelerde bir anlamı olup olmadığını ilk kez gösterir. Sıcaklık kaydedici kurulmaz (işletme kararı, 2 Aralık 2026).

**Güven:** Protokolün biçimi: **yüksek**.

### 10.8 Sahibe gösterim

**Karar (işletme, 2 Aralık 2026):** Eğim ve kot gibi yorumsuz bilgiler sahibe gösterilir. Parsel başına uzman onayı aranmaz; koşul güvenilirliktir. Metin bahçe sahibi ajanının cevaplarıyla yazıldı (10.11/10–11).

| Gösterge | Sahibe | Koşul ve biçim |
| --- | --- | --- |
| Ortalama kot | Evet | 10 m'ye yuvarlanır ("yaklaşık 480 m") |
| Eğim | Evet | Uyuşma var, taç şüphesi yok ya da PPK doğruladı. Yüzde ve sözle ("%3, hafif eğimli"); derece yazılmaz |
| Akış yönü | Evet | Aynı koşul. Haritada ok ve sözle ("su kuzeyden girip güneydoğu köşeden çıkıyor"); sekiz yön |
| Parsel içi kot farkı | Evet | Aynı koşul; 0,5 m'ye yuvarlanır |
| Yukarıdan gelen su | Evet, iki kaynak uyuşursa | `runoff_check` koşulu ve iki kaynağın yukarıdaki alanda uyuşması (`runoff_path`); alan **dönüm** olarak ("yukarıdaki yaklaşık 100 dönümün yağmur suyu bahçenizden geçiyor"). Zarar ya da yarar demez. **Değiştir (işletme, 2 Aralık 2026):** saha sorusu olmadığı için sahada görülme şartı kalktı. **Değiştir (işletme, 3 Aralık 2026):** alan iki kaynağın 30 m değerinin küçüğüdür; eşik 2 ha ya da parselin 2 katı (10.5) |
| Göreli konum, "çevresinden alçak", alçak alan payı | **Hayır** | Sahibe "donlu tarla" diye okunur; yapacağı bir iş vermez |
| Kapalı çukur | **Hayır** | Personel görmediyse hiç; gördüyse uzman bulgusu olarak |
| Yüzdelik sıra, ham akış birikimi, "don riski" etiketi | **Hayır** | |

- Koşul tutmazsa satır gösterilmez; "güvenilmez" sahibe yazılmaz.
- Yer: parsel sayfasında sabit "Arazi" satırı ve envanter raporunda (bölüm 3) tek satır.
- Kaynak satırı her zaman altında durur.

**Metin:**

> **Arazi** · Bahçenizin yüksekliği yaklaşık 480 m. Arazi kuzeybatıya doğru hafif eğimli (%3); bahçenin en yüksek ve en alçak yeri arasında yaklaşık 3 m fark var. Yağmur suyu kuzeyden girip güneydoğu köşeden çıkıyor; yukarıdaki yaklaşık 100 dönümün suyu bahçenizden geçiyor.
> *Kaynak: Google GEM-15 ve Copernicus GLO-30 uydu yükseklik verileri. Değerler yaklaşıktır, bahçenizde ölçülmedi. Set, duvar ve hendek gibi küçük yapılar bu verilerde görünmez.*

**Gerekçe:** Eğim, kot ve suyun yönü sahibin bildiği ya da gözüyle sınayabileceği olgulardır; yanlışsa sahip düzeltir. Bahçe sahibine göre su yolu bu katmanın en değerli bilgisidir; sahibin çoğu zaman bildiği bir şeyi doğrular. Saha teyidi olmadığı için yalnız iki kaynak uyuşunca ve nötr dille yazılır. "Alçak", "çukur" ve "don" sözleri ise satışta, kirada, kredide araziye leke gibi yapışır. Öneri dili ("sürmeyin", "set yapın") yalnız kanıta dayanan bulguda olur (metodoloji bölüm 8).

**Güven:** Tablo: **orta–yüksek**. Metinler: **orta** (pilot sahiplerle denenmeli).

**Değiştir (işletme, 3 Aralık 2026):** Arazi bilgisi sahibe yalnız metin olarak yetmez; sahibe ve uzmana harita katmanı olarak da gösterilir (İP23 Faz 2, [arazi-katmani.md](arazi-katmani.md) §5 "Harita katmanları", §9a). Sahibin sağlık haritasında ve personelin parsel haritasında açılır-kapanır üç katman: **Kot** (yükseklik zemini ve 1 m'lik eş yükselti çizgileri), **Eğim** (düz, hafif eğimli, eğimli, dik sınıfları) ve **Su yolu** (akış çizgileri ve akan damlalar). Bu, yukarıdaki "akış çizgisi sahibin haritasına çizilmez" ve su akışının "yalnız demo" kuralını kaldırır; akış alanı bütün etkin parseller için hesaplanır. Renkler nötrdür (toprak tonları, yeşilden turuncuya; kırmızı yok), hepsi %60 saydamdır, altında `Yükseklik verisinden çizildi, ölçüm değil. Kaynak: Google GEM-15, Copernicus GLO-30.` yazar. Tablonun "Hayır" satırları geçerlidir: çukur, "çevresinden alçak", alçak alan payı, ham akış sayısı ve don ya da risk sözü katmanlarda da yoktur; kot zemini çukurları doldurulmuş yüzeyden çizilir.

### 10.9 Belgelerdeki eksikler ve tasarım notuna karşılıklar (ana ajan için)

1. **Ek göstergeler** (`arazi-katmani.md`'de hesaplanmalı): `relief_p5_p95_m`; eğimin yüzdesi; `slope_p90`; `canopy_bias_suspect`; parsel içinde GEM DSM − DTM medyanı (taç kalmış mı sorusuna ikinci bakış; yetişkin bahçede ~0 çıkması DTM'nin taçı tutmuş olabileceğini gösterir, güven düşük); parselin en alçak ve en yüksek noktasının konumu (personelin bakacağı yer); akış çizgisinin parsele giriş ve çıkış noktaları, yukarıdan gelen alanın parsel alanına oranı; raporlanan çukurun alanı ve konumu.
2. **PPK yörüngesinden zemin kotu** ayrı bir kaynak olarak (`ppk_ground`) tasarıma girmeli: parsel içi eğim ve kot farkının doğrulaması. İP16 LiDAR zemin noktaları sonraki adım.
3. **Kaynak tarihleri ve sürüm:** Her gösterge kaynağını, kaynağın dönemini (GEM 2022–2024, GLO 2011–2015) ve `terrain-v1`'i taşımalı. Arazi düzeltmesi ya da yeni set sonrası değişiklik bu verilerde yoktur.
4. **Düşey datum:** GLO-30 EGM2008, GEM-15 EGM96 jeoidine göredir (katalog; Gaziantep'te fark ~1,1 m). Bölgede iki kaynak arasında yine +3,7 m sabit fark var; mutlak kot karşılaştırılmasın (10.1).
5. **Hava verisi:** `parcel_weather_summary`'deki `elevation_diff_m` parsel kotunu `terrain-v1`'den almalı (10.6).
6. **Yeni parsel soruları:** `runoff_trace_present`, `standing_water_present` (kış ve uyanma protokolü, `metric_definition`'a). Bulgu listesinde **erozyon ve su birikmesi türü yok**; ilk sezonun izleri görülünce ayrı kararla (`erosion`, `waterlogging`) ele alınabilir.
7. **Sahibe gösterim** (10.8): parsel başına uzman onayı gerekmez (işletme kararı). Akış yönü oku sahibin haritasında olur; akış çizgisinin kendisi, yukarıdaki alan ve çukur (İP21 inişi dahil) çizilmez.
8. **Kenar kaydı** (`edge_features`, 10.7): uygulanmaz (işletme kararı, saha sorusu yok).

### 10.10 Pilot uzmana sorular

Cevaplar 10.11'de (bahçe sahibi ajanı). Gerçek bir uzmanla görüşülürse diye duruyor; kabul için şart değil.

1. Geç don zararını bahçenin alçak kısmında belirgin olarak daha çok görüyor musunuz (evet/hayır)? *Hayırsa göreli konum don önceliğinden çıkar (10.6/2).*
2. Çevresinden kaç metre alçak olmak don için fark eder: 1–2 m mi, 5 m'den fazla mı? *`tpi_low_m` (−2 m) bu cevapla değişir.*
3. Uzun ve Kırmızı'da tam çiçekte kaç derecede, kaç saat sürerse zarar görürsünüz? *8.3'teki geç don uyarı eşiğini belirler.*
4. Kış yağmurundan sonra su kaç gün göllenirse fıstık zarar görür; kıraç ve sulu bahçede fark var mı? *Çukurun raporlanma derinliğini ve `standing_water_present`'ın mevsimini değiştirir.*
5. Kök boğazı çürüklüğünü ya da kök boğulmasını bahçenin çukurunda veya su yolunda gördünüz mü (evet/hayır)? *Evetse çukur ve akış çizgisi gövde dibi bulgusunda uzman paneline otomatik bağlanır (10.6/5).*
6. Kıraç bahçeye yukarıdan gelen yağmur suyu ağaca yarar mı, zarar mı, ikisi mi? *`runoff_check` metninin yönünü (kazanç mı, erozyon mu) belirler.*
7. Kaç yüzde eğimden sonra eğim yönünde sürümü sorun sayarsınız? *`slope_class` sınırlarını değiştirir.*
8. Güney yamaçtaki fıstık kuzeydekinden kaç gün önce çiçeklenir; kaç derece eğimden sonra fark eder? *`aspect_min_slope_deg` (3°) bu cevapla değişir.*
9. Akış izine bakmak için en uygun ziyaret kış mı, Mart sonu mu? *Akış izi sorularının hangi protokole gireceğini belirler.*
10. Pilot bahçelerde suyu ya da soğuk havayı tutan set, duvar, sık çit, yol hendeği ya da menfez var mı (evet/hayır)? *Evetse 15 m'lik göstergeler o parselde personel notu olmadan kullanılmaz.*
11. Sahibe "bahçeniz çevresinden alçakta" demek işe yarar mı, kaygı mı yaratır? *Göreli konumun sahibe hiç gösterilip gösterilmeyeceğini belirler (10.8).*

### 10.11 Bahçe sahibi ajanının cevapları (2 Aralık 2026)

10.10'daki sorular, Gaziantep'te kırk yıllık bir fıstık üreticisi personasıyla çalıştırılan ikinci bir ajana (`.claude/agents/bahce-sahibi.md`) soruldu. Ajan bu bölümün önerilerini okumadan cevapladı. İşletme talimatı: ajanların cevabı nihai kabul edilir. Gerçek bir bahçeyi görmediği için belirli bir parsel hakkında cevap vermez; yöre için cevap verir.

| # | Cevap | Etkisi |
| --- | --- | --- |
| 1 | Evet, alçak yeri don daha çok vurur; ama geniş düzlükte çevresinden 1–2 m alçak olmak ayırt edici değil. Don cebi 3–5 m'den derin, kapalı ya da çıkışı set, duvar, yol dolgusuyla tutulmuş yerdir. Büyük, soğuk hava kütlesiyle gelen donda (Nisan 2025) kot farkı önemsizleşir | `tpi_low_m` −2 → −3 (10.3); kenar kaydı (10.7) |
| 2 | Tam çiçekte −2 ile −4 °C (yarım saat–1 saat −2…−3 °C'de zarar başlar), küçük meyvede −1 ile −2 °C; en riskli pencere 1–20 Nisan, zararlı geç don Mart sonu–Nisan sonu. Süre için ölçüm yok | 8.3'teki `late_frost_alert_tmin_c = 2` (grid) ve `late_frost_window` ile uyumlu; değişiklik yok. Don sonrası ziyarette hasar alçak ve yüksek köşede ayrı bakılır (10.6/3) |
| 3 | Kış uykusunda 2–3 gün duran su genelde zarar vermez; bir haftadan uzun ya da her yağmurda tekrar eden göllenme risk; uyanmadan sonra 2–3 gün bile kötü. Sulu bahçe kıraçtan risklidir | `standing_water_present` kış ziyaretinde; personel sahibe "su kaç gün durdu?" diye sorar |
| 4 | Kök boğazı sorunu çoğunlukla sulu bahçede: damla altı, ağır toprak, suyun toplandığı köşe. Kıraçta su yolundaki ağaç çoğu yıl daha iyi büyür | Gövde dibi bakışı (10.6/5) önce sulu parsellerde; teşhis değil, "dipte belirti var, fotoğraf" |
| 5 | İkisi de: olağan yağmurda yarar, sağanakta oyuntu ve toprak kaybı. Sahipler suyu kontrollü içeri almak ister: çanak, eğime dik sürüm, karık, kenar seti, kenar hendeği | `runoff_check` metni nötr ("su yolu"), zarar demez (10.8) |
| 6 | Eğim yönünde sürüm %5'ten sonra sorun, %8–10'dan sonra açık oyuntu; %3'te ancak uzun parselde ya da su yolu varsa iz | `slope_class` %2/%5/%10 (10.2) |
| 7 | Güney yamaç ancak %10–15'ten dik yamaçta 2–5 gün önce açar; düzlükte yön fark etmez | `aspect_min_slope_deg` 3 → 6 (10.2) |
| 8 | Oyuntu ve su yolu için Mart sonu, ilk sürümden önce; sürüm yapıldıysa kış. Göllenme için kış, büyük yağmurdan sonraki hafta | Akış izi protokolü (10.7) |
| 9 | Yörede sınırda taş yığını ve toprak set yaygın; yol kenarında hendek yaygın; menfez ve sık çit az; tel çit çoğaldı ama suyu ve havayı tutmaz; bu düzlükte teras yok denecek kadar az | İlk ziyarette kenar kaydı (`edge_features`, 10.7) |
| 10 | "Çevresinden alçakta" tek başına kaygı verir, işe yaramaz. Eğimi yüzde ve sözle ("%3, hafif eğimli"), kotu yakın bir şeye göre, suyun yönünü haritada okla, alanı dönümle görmek ister | Sahibe gösterim (10.8) |
| 11 | En işe yarayan su yolu (sahada görülmüşse), sonra eğim ve yönü. Doğrulanmamış çukur, yüzdelik sıra, ham akış sayısı ve "don riski" etiketi gösterilmez | Sahibe gösterim (10.8) |

**Kaynaklar** (ajanın verdiği; sayıların çoğu gözlem ya da tahmin): Kilis İl Tarım ve Orman Müdürlüğü, Antep fıstığı yetiştiriciliği dokümanı (çukurda soğuk hava uyarısı, sayı yok); Ankara Üniversitesi Açık Ders, fıstığın iklim istekleri (çiçeklenme Nisan'ın son iki haftası); Journal of Nuts (2021), dört İran çeşidinde evreye göre kritik sıcaklık (tam çiçek −4 °C, laboratuvar); UC ANR sunumu (fıstıkta kritik sıcaklıklar büyük ölçüde bilinmiyor); Bitki Koruma Bülteni, Nizip ve Birecik'te kök çürüklüğü etmenleri. Kaynaksız: göllenme gün sayısı, sürüm eğim eşikleri, güney yamaçta erken çiçeklenme, don cebi için 3–5 m, yöredeki set ve hendek yaygınlığı.

---

## 11. Robot ilaçlama ve ağaç dibi toprak işleme için hava kuralları (kalibre edilmedi; insan ziraat mühendisi onaylamadı)

**Tarih:** 3 Aralık 2026 · **Durum:** Uzman ajan kararı; bir ziraat mühendisi tarafından doğrulanmadı, saha verisiyle **kalibre edilmedi; insan ziraat mühendisi onaylamadı**. Henüz uygulanmadı. · **Dayanak:** [çok hizmetli filo tasarımı](superpowers/specs/2026-12-03-coklu-hizmet-design.md) §5.4, §5.6, §5.7; bölüm 9 (`workability-v1`) ve `supabase/functions/_shared/workability/params.ts`; [filo planlayıcısı tasarımı](superpowers/specs/2026-12-03-filo-planlayici-design.md) (gün seçimi).

**Genel ilke.**
- İki yeni faaliyet: `spraying` (alan kapsama, robot üstünde tank ve memeli pülverizatör) ve `tillage` (ağaç başına, gövde çevresinde freze, 10–15 cm). Bölüm 9'un yapısı aynen kullanılır: pencere, saat kuralları (en kötüsü), ardışık saat, çamur, tavanlar, gün sonucu.
- Bölüm 9'daki "motor ilaçlamayı bilmez" ilkesi `spraying` için değişir: motor ilaçlamanın **havasını** bilir; reçeteyi, ürünü, dozu, ürünün etiketindeki özel hava koşullarını bilmez. Reçete içeriğini değerlendirmeyiz (tasarım §3). Etikette daha sıkı bir koşul varsa (örneğin daha uzun yağmura dayanım süresi) etiket geçerlidir; bu, ops'un reçete onayında göreceği bir konudur.
- İlaçlamada yanlış "uygun"un bedeli biçmeden yüksektir: sürüklenme komşuya, kovana, suya gider; yıkanan ilaç boşa harcanır ve tekrar gerekir; ikisi de bizim sorumluluğumuzdadır (tasarım §2/3). Eşikler bu yüzden bölüm 9'dan da temkinlidir.
- Bütün rüzgâr eşikleri tahminin **10 m ortalama rüzgârıdır** (hamle yok). Püskürtme yüksekliğine çeviri 11.2'de.
- Önerilen sürüm: kurallar yeni faaliyet eklediği için `workability-v2`; `scan` ve `mowing` sayıları değişmez.

### 11.1 Çalışma pencereleri ve ardışık saat

**Öneri:**

*Kalibre edilmedi; insan ziraat mühendisi onaylamadı.*

| Kural (`params`) | `spraying` | `tillage` | Birim | Gerekçe |
| --- | --- | --- | --- | --- |
| `windows.*.summerMonths` | [6, 7, 8, 9] | [6, 7, 8, 9] | ay | Gaziantep'te bu aylarda öğle sıcağı ilaçlamayı da freze ve gözetmeni de zorlar |
| `windows.*.sunriseOffsetMin` | 30 | 30 | dk (gün doğumundan sonra) | Şafakta çiy ve sıcaklık terselmesi (inversiyon); biçmeyle aynı |
| `windows.*.sunsetOffsetMin` | 30 | 60 | dk (gün batımından önce) | İlaçlamada akşam serinliği değerli; terselme gün batımında başlar, robot ışıkta döner. Toprak işleme biçmeyle aynı |
| `windows.*.summerMorningEnd` | 10 | 11 | saat (yerel) | Temmuz'da 10.00'da hava çoğunlukla 28–30 °C, nem %30 civarı: damla buharlaşır |
| `windows.*.summerAfternoonStart` | 17 | — (akşamüstü yok) | saat (yerel) | İlaçlamada akşam penceresi: arı için de en iyi saat (11.7). Toprak işlemede kuru otta kıvılcım riski (11.5) yüzünden akşamüstü yok, biçmeyle aynı |
| `crewHours.*.ok` | 3 | 3 | ardışık `ok` saat | Bir tank turu ve dolum dönüşü için pay |
| `crewHours.*.min` | 2 | 2 | ardışık `ok`/`risky` saat | Toprak işleme ağaç ağaç kesilebilir; ilaçlamada en az bir tur |

Ekim–Mayıs: `spraying` gün doğumu + 30 dk – gün batımı − 30 dk; `tillage` gün doğumu + 30 dk – gün batımı − 60 dk. Temmuz'da Gaziantep'te bu, ilaçlama için yaklaşık 06.10–10.00 ve 17.00–19.40 eder.

**Gerekçe:** Yörede yaz ilaçlaması sabah erken ve akşamüstü yapılır; öğlen hem sıcak hem kuru hava hem de öğleden sonra açılan batı rüzgârı yüzünden yapılmaz. Akşam penceresinin başını sıcaklık ve nem kuralları (11.2) zaten keser; Temmuz'da 17.00'de hava çoğu gün hâlâ 32 °C'nin üstündedir ve pencere fiilen 18.30 civarında açılır.

**Ardışık saat için not:** Sabit 3 saat bir yaklaşımdır. İlaçlamada asıl ölçü işin planlanan süresidir (alan ÷ iş hızı + dolum turları; tasarım §5.1). Karışım geceyi tankta geçirmez (§5.4), yarım bırakılan ilaçlama da tarımsal olarak kötü sonuçtur. Bu yüzden gönderme anında **işin tamamı** uygun saatlere sığmalıdır (11.4, G5). Planlayıcı da günü seçerken `ok_hours` yerine işin süresini (yukarı yuvarlanmış saat) kullanabilirse daha doğru olur; sayı 3, süre bilinmeyen durum için alt sınırdır.

**Güven:** Pencerelerin biçimi: **orta–yüksek**. Saatler (10.00, 17.00): **orta**. Ardışık saat: **orta**.

**Gerçek uzmana soru:** Haziran–Temmuz'da fıstıkta sabah ilaçlamasını kaçta bırakır, akşam kaçta başlarsınız? Yöre pratiğinde gece ilaçlaması var mı?

### 11.2 İlaçlama: saat kuralları

**Öneri:** Penceredeki her saat `ok`, `risky` ya da `blocked` olur (kuralların en kötüsü, 9.4 gibi).

*Kalibre edilmedi; insan ziraat mühendisi onaylamadı.*

| Kural (neden kodu) | `risky` | `blocked` | Birim | Gerekçe |
| --- | --- | --- | --- | --- |
| `wind` (`wind.spraying`) | w ≥ 3,0 | w ≥ 4,0 | m/s, 10 m ortalama | Püskürtme yüksekliğinde yaklaşık 2,2 ve 3,0 m/s'ye denk (aşağıda). Türkçe yayım kaynaklarında sık geçen sınır 3 m/s; hamleler 1,5 kat daha yüksek |
| `calm_inversion` (yeni, `calm`) | w < 1,5 **ve** saat gün doğumundan sonraki ya da gün batımından önceki 120 dk içinde | — | m/s, dk | Sakin, açık sabah ve akşamda yere yakın sıcaklık terselmesi; ince damla asılı kalır, uzağa taşınır. Grid düşük rüzgârda kaba olduğu için yalnız `risky` |
| `heat` (`heat.spraying`) | T ≥ 27 | T ≥ 32 | °C | Buharlaşma, yaprak yanığı riski, operatör ve istasyon sorumlusu. 25 °C sık önerilir, ama Gaziantep yazında her günü riskli yapar; kuru havayı ayrıca `dry_air` keser |
| `dry_air` (yeni, `dryAir`) | ΔT > 8 | ΔT > 10 | °C (kuru − ıslak termometre) | Damlanın havada buharlaşması. ΔT, T ve RH'den Stull (2011) formülüyle hesaplanır. GRDC: ideal 2–8, 10–12 arası yalnız çok iri damla, 12 üstü yapılmaz. Robotun damla iriliği bilinmediği için sınır 10'da |
| `rain` (mevcut `rain`) | 0 < saatlik < 0,2; 6 saatlik adımda 0,5 ≤ yağış < 3 | saatlik ≥ 0,2; 6 saatlik ≥ 3 | mm | Bölüm 9.4'le aynı |
| `wet_vegetation` (`wet.spraying`) | Önceki 2 saat içinde biten 6 saatlik adımda ≥ 1 mm; ya da RH ≥ %90 (çiy) | Saatlik veride önceki 2 saatin toplamı ≥ 0,5 | mm, % | Islak yapraktan ilaç akar ve seyrelir. Fıstık yaprağı yazın çabuk kurur; taramanın 3 saatinden kısa |
| `rain_after` (yeni, `rainfast`) | Saatin bitişinden sonraki 6 saatte 0,2 ≤ yağış < 1,0; ya da sonraki 24 saatte ≥ 10 | Saatin bitişinden sonraki 6 saatte ≥ 1,0 | mm, saat | Yağmura dayanım süresi ürüne göre 1–6 saat arası değişir; en uzununu aldık. 6 saatlik adımda adımın toplamı adımla kesişen saatlere uygulanır |
| `frost` (mevcut `frost`) | — | T ≤ 1; ya da gece en düşük ≤ 2 ise T ilk kez ≥ 3 olana kadar | °C | Bölüm 9.4'le aynı (kırağı, ıslak yaprak) |
| `cold` (yeni, `cold`) | T < 5 | — | °C | Soğukta birçok ürünün etkisi düşer; kış ve erken ilkbahar uygulamaları için uyarı. Ürüne göre değişir, yalnız `risky` |
| `fog` (mevcut `fog`) | %25 ≤ sis < %50 | sis ≥ %50 | % | Bölüm 9.4'le aynı; sis yaprağı ıslatır ve terselme işaretidir |
| `snow_possible` (mevcut) | tavan: en iyi `risky` | — | — | Bölüm 9.3'le aynı |
| `mud` (mevcut `mud.wheeled`) | M ≥ 5 | M ≥ 10 | mm | Biçmeyle aynı tekerlekli sınıf (aşağıda not) |
| `dry_grass_fire` | uygulanmaz | uygulanmaz | — | Pülverizatörde bıçak yok, kıvılcım kaynağı değil |

**Rüzgârın çevirisi:** FAO-56 (Allen ve diğ., 1998, denklem 47) kısa çim yüzeyi için 2 m rüzgârını 10 m rüzgârının yaklaşık 0,75 katı verir; 4 m'de (yetişkin fıstık tacının üstü) yaklaşık 0,87 katı. Bahçenin içinde, sıra arasında rüzgâr bundan da düşüktür; ama memeler tacın üstüne doğru da püskürtür ve hamleler ortalamanın üstündedir. Bu yüzden ağaç içi azalmayı hesaba katmadık, açık alan oranını kullandık: 10 m'de 4,0 m/s ≈ 2 m'de 3,0 m/s ≈ 4 m'de 3,5 m/s. Türk yayım kaynaklarındaki "3 m/s üstünde ilaçlama yapılmaz" kuralını (hangi yükseklikte ölçüldüğü yazılmıyor) püskürtme yüksekliğinde uygulamış olduk. ABD etiketlerinde sık görülen üst sınır 10 mph (4,5 m/s, püskürtme yüksekliği) bundan gevşektir. Gaziantep'te yazın öğleden sonra batı rüzgârı sık sık 4 m/s'yi geçer; sonuç sabah penceresine kayar, bu beklenen bir durumdur.

**ΔT örnekleri (yaklaşık):** 22 °C ve %50 → 6,5 (ok); 25 °C ve %45 → 7,7 (ok); 27 °C ve %40 → 9 (risky); 30 °C ve %30 → 12 (blocked). Temmuz sabahında Gaziantep'te bu, ilaçlamaya genelde 08.30–09.00'a kadar `ok` demektir. Kolay bir yol istenirse ΔT yerine yalnız RH kullanılabilir (`risky` RH < %45, `blocked` RH < %30); ama RH tek başına sıcaklığı hesaba katmaz, ΔT daha doğrudur.

**Çamur notu:** Dolu tank robotu ağırlaştırır (100 L ≈ 100 kg), çamurda daha çok batar. Tekerlek kayınca ilerleme hızı ölçülen hızdan sapar ve debi kontrolü (dönüm başına doz) bozulabilir. Robot modelinin dolu ağırlığı ve zemin basıncı bilinmeden ayrı sayı vermek uydurma olur. Biçmeyle aynı sınıfı öneriyorum; robotun ilk ilaçlamalarında kayma ve saplanma kaydı (9.9 `ground`) ayrıca tutulmalı.

**Gerekçe (kısa):** Sürüklenmeyi rüzgâr, damlanın havada kalma süresi (ΔT, terselme) ve memenin yüksekliği belirler; etkinliği ıslak yaprak ve sonradan gelen yağmur belirler. Bu dördü motorun tahminden bilebileceği şeylerdir. Ürünün özel sınırları (sıcaklık, don, yağmura dayanım) etikettedir ve bizim işimiz değildir; genel ve temkinli bir zarf koyduk.

**Güven:** Rüzgâr eşikleri: **orta** (kaynaklarda 3 m/s ile 4,5 m/s arasında değişiyor; yükseklik çevirisi açık alan varsayımı). `calm_inversion`: **düşük–orta** (9 km'lik grid yerel terselmeyi görmez). Sıcak 27/32: **düşük–orta** (Türkçe kaynaklarda 25 °C; yöre pratiği soruluyor). ΔT 8/10: **orta** (Avustralya tarla tarımı rehberi; bahçe pülverizatörüne aktarımı belirsiz). Yağmura dayanım 6 saat ve 1 mm: **orta** (ürüne göre değişir; etiket geçer). `cold` 5 °C: **düşük**. Çamurun biçmeyle aynı olması: **düşük**.

**Gerçek uzmana soru:** Fıstıkta ilaçlamayı hangi rüzgârda bırakırsınız (yaprakların sallanması, dalın sallanması gibi bir saha ölçüsüyle)? İlaçlamadan sonra kaç saat yağmur yağmazsa ilaç tutmuş sayarsınız?

### 11.3 Ağaç dibi toprak işleme: saat ve gün kuralları

**Öneri:** Toprak işleme bir zemin işidir. Belirleyici kural çamurdur; diğerleri biçmenin değerleriyle aynıdır.

*Kalibre edilmedi; insan ziraat mühendisi onaylamadı.*

| Kural (neden kodu) | `risky` | `blocked` / `unsuitable` | Birim | Gerekçe |
| --- | --- | --- | --- | --- |
| `mud` (yeni sınıf `mud.tillage`) | M ≥ 3 | M ≥ 6 | mm (9.3'teki ıslaklık) | Tava gelmemiş killi toprak frezede sıvanır, kesek ve sıkışma yapar, tekerlek işlenmiş yerde kayar. Taşıt geçişinden (5/10) sıkı. Ocak'ta 25 mm'den sonra yaklaşık 9 gün `unsuitable`, 13. güne kadar `risky`; yazın 3 ve 4 gün |
| `mud_unknown` (mevcut) | tavan: en iyi `risky` | — | — | 9.3'le aynı |
| `rain` (mevcut) | 9.4 gibi | 9.4 gibi | mm | Biçmeyle aynı |
| `wet_vegetation` | uygulanmaz | uygulanmaz | — | Yaprak ıslaklığı toprak işlemeyi etkilemez; yüzeyin ıslaklığı çamura (M, yağmur pencereye kadar eklenir) zaten girer |
| `frost` (mevcut) | — | 9.4 gibi (T ≤ 1; gece en düşük ≤ 2 ise T ≥ 3 olana kadar) | °C | Donmuş üst toprak freze bıçağını zorlar, kesek yapar |
| `frozen_soil` (yeni, `frozenSoil`) | Önceki 24 saatin en düşüğü ≤ −3 | Önceki günün ortalaması ≤ 0 **ve** en düşüğü ≤ −5 | °C | Derin donda üst birkaç cm öğlene kadar donuk kalır; çözülen yüzey donuk tabakanın üstünde yapışkan çamur olur. Yalnız `tillage` |
| `wind` (`wind.tillage`) | w ≥ 8,0 | w ≥ 10,0 | m/s, 10 m ortalama | Biçmeyle aynı (toz, gözetmen) |
| `heat` (`heat.tillage`) | T ≥ 30 | T ≥ 35 | °C | Biçmeyle aynı |
| `fog` (mevcut) | %25 ≤ sis < %50 | sis ≥ %50 | % | 9.4'le aynı |
| `snow_possible` (mevcut) | tavan: en iyi `risky` | — | — | 9.3'le aynı |
| `dry_grass_fire` (mevcut, 9.5) | 9.5 gibi | 9.5 gibi | Angström endeksi | Freze bıçağı taşa çarpınca kıvılcım çıkarır; gövde dibinde kuru ot olur. Biçmenin kuralı aynen uygulanır |
| `dry_soil` (yeni, **yalnız bilgi notu**) | sınıfı etkilemez | sınıfı etkilemez | mm | Koşul: ay 6–10 **ve** S < 1 mm **ve** son 30 günde toplam yağış < 5 mm. Metin aşağıda |

**Kuru toprak için karar: kural koymuyoruz, bilgi notu koyuyoruz.** Yaz sonunda kırmızı killi kıraç toprak taş gibi sertleşir. Freze 10–15 cm'ye inmeyebilir, toprağı tozlaştırır (rüzgâr ve sonbahar yağmurunda erozyon), aparatı aşındırır. Ama bu bir güvenlik ya da zarar sınırı değil, iş kalitesi sorunudur ve toprağın sertliğini tahminden bilemeyiz: damla sulamalı ağacın dibi Ağustos'ta nemlidir, kıraç ağacınki kurudur. Robot zaten ağaç başına "atlandı" ve nedenini raporlar (tasarım §5.6). Öneri: koşul sağlanırsa `dry_soil` bilgi notu ("Toprak çok kuru olabilir; freze istenen derinliğe inmeyebilir, toz çıkabilir."), robot "derinliğe inilemedi" gibi bir atlama nedeni raporlarsa bunlar ilk sezonda sayılır. Atlama oranı yüksek çıkarsa `workability-v3`'te `risky` yapılır. Yörede ağaç dibi işleme çoğunlukla ilkbaharda (Mart–Mayıs, yağmurdan sonra tava gelince) ve sonbaharda (ilk yağmurlardan sonra) yapılır; yaz kuruluğunda işleme sahiplerin çoğunun istemeyeceği bir şeydir.

**Pencere ve ardışık saat:** 11.1'deki tablo (biçmeyle aynı pencere, ok 3 / min 2).

**Gerekçe:** Toprak işlemenin tava şartı taşıt geçişinden sıkıdır: tekerlek ıslak toprakta yalnız iz bırakır; freze ise toprağı karıştırır, ıslak kilde sıvama ve iri kesek yapar, işlenmiş yerin altında sıkışmış bir taban bırakır. Bu yüzden eşikler tekerleklinin yaklaşık %60'ı alındı. Bu oran bir saha ölçümüne dayanmıyor.

**Güven:** `mud.tillage` 3/6: **düşük** (ilk kalibre edilecek sayı). `frozen_soil`: **düşük**. Rüzgâr ve sıcak (biçmeyle aynı): **orta**. Kuru toprakta yalnız bilgi notu: **orta**. Kıvılcım kuralının aynen uygulanması: **orta**.

**Gerçek uzmana soru:** Kırmızı killi kıraç bahçede Mart'ta 20 mm yağmurdan kaç gün sonra çapa ya da freze tava gelir; traktörle girişten kaç gün sonra? Yaz kuruluğunda ağaç dibini işler misiniz?

### 11.4 İlaçlamada gönderme anı denetimi

**Öneri:** Planlayıcı günü gün düzeyinde seçer (11.1–11.2). Gönderme anında saatlik tahmin (MET saatlik bölümü, ilk ~60 saat) yeniden okunur. Tanımlar: `T0` gönderme saati, `D` işin planlanan süresi (dolum turları ve dönüş dahil), `H = [T0, T0 + D)` iş saatleri, `T_end = T0 + D`.

**İki aşamada denetim.** Karışım hazırlandıktan sonra gönderilmeyen iş karışımın imhası demektir (tasarım §5.4). Bu yüzden aynı denetim **iki kez** yapılır: (1) **hazırlık öncesi**, tank hazırlanmadan en çok 90 dk önce; (2) **gönderme anında**. Birincisi "gönderme" derse tank hazırlanmaz; ikincisi "gönderme" derse karışım bekler ve denetim saat başı tekrarlanır (G7).

*Kalibre edilmedi; insan ziraat mühendisi onaylamadı.*

| # | Kural | Gönderme (hold) koşulu | Birim | Gerekçe |
| --- | --- | --- | --- | --- |
| G1 | `forecast_missing` / `forecast_stale` | H'nin ya da `[T_end, T_end + 6 sa)`'in bir saati saatlik tahminde yok; ya da tahminin güncellenme zamanı 12 saatten eski | saat | Gönderme kararı yalnız güncel saatlik tahminle verilir; MET günde 4 kez güncellenir, 12 saat bir kaçırılmış koşudan fazlasıdır |
| G2 | `wind` | H içinde herhangi bir saatte w ≥ 4,0; ya da **ilk saatte** w ≥ 3,0; ya da H'nin saatlerinin yarısından fazlasında w ≥ 3,0 | m/s, 10 m ortalama | Sürüklenme; ilk saat rüzgârlıysa bir saat beklemek en ucuz çözüm |
| G3 | `rain` | H içinde herhangi bir saatte yağış ≥ 0,2 mm | mm | İşin ortasında yağmur, yarım ve yıkanmış uygulama |
| G4 | `rain_after` | `[T_end, T_end + 6 sa)` içinde toplam yağış ≥ 1,0 mm; uyarıyla gönder: ≥ 0,2 mm | mm | Yağmura dayanım süresi (11.2) |
| G5 | `short_window` | `T_end` pencere sonundan sonra; ya da H içinde 11.2'ye göre `blocked` bir saat var (`heat` ≥ 32 °C, `dry_air` ΔT > 10, `wet_vegetation`, `frost`, `fog` ≥ %50) | — | İşin tamamı uygun saatlere sığmalı; yarım bırakılan karışım imha edilir |
| G6 | `wet_vegetation` | `[T0 − 2 sa, T0)` içinde yağış ≥ 0,5 mm ya da T0'da RH ≥ %90 | mm, % | Islak yaprak; yaz sabahı çiy kalkınca (genelde ilk 1 saat) yeniden denetlenir |
| G7 | Yeniden deneme | Gönderilmeyen iş saat başı yeniden denetlenir. `en geç başlangıç = pencere sonu − D` geçerse o gün düşer, gün içi yeniden planlama tetiklenir (tasarım §5.7); karışım hazırlandıysa imha kaydı | saat | Tek bir rüzgârlı saat bütün günü kaybettirmemeli |

- `risky` saatler (`calm_inversion`, `heat` 27–32, `dry_air` 8–10, `cold`) göndermeyi **engellemez**; nedenleri uygulama kaydına (tasarım §5.4, "o anki hava") yazılır. Böylece sonradan "riskli saatte uygulanmış" ilaçlamalar ayrılabilir.
- **İş sırasında:** robotun üstünde rüzgârölçer yoksa işin ortasında durdurma kararı yalnız tahminin yenilenmesine dayanır. Yeni saatlik tahmin kalan saatlerde G2 ya da G3 koşulu gösterirse ops'a uyarı düşer; robotu durdurma kararı v1'de ops'tadır (yarım bırakılan karışım da imha demektir). Aparata rüzgârölçer eklenmesi ve robotun 2 m'de 1 dk ortalaması ≥ 3,0 m/s (ya da hamle ≥ 5 m/s) görünce püskürtmeyi kesmesi sonraki iştir (maraba tarafı).
- 9.7'deki `trend_only` ve `forecast_stale` tavanları gün seçiminde aynen geçerlidir.

**Gerekçe:** "Gönder"in yanlışı geri alınamaz (atılan ilaç, sürüklenme); "gönderme"nin yanlışı bir saat ya da bir gün kaybettirir. G2'deki "ilk saat" kuralı sabah rüzgârının genelde düştüğü, öğleden sonra arttığı yöre deseniyle uyumludur.

**Güven:** Kuralların biçimi: **orta–yüksek**. Sayılar 11.2'den gelir, güvenleri oradaki gibidir. 90 dk hazırlık öncesi süresi: **orta** (istasyonun iş akışına göre değişir).

**Gerçek uzmana soru:** Sabah tankı hazırladıktan sonra rüzgâr çıkarsa ne yaparsınız: bekler misiniz, akşama mı bırakırsınız?

### 11.5 Neden kodları ve metinler (ek)

**Öneri:** 9.8'deki tabloya eklenecek kodlar. `{}` içini motor doldurur.

| Kod | Tür | Metin (ops) |
| --- | --- | --- |
| `calm_inversion` | risk | Rüzgâr çok zayıf, sabah ya da akşam: ilaç yere yakın asılı kalıp uzağa gidebilir. |
| `dry_air` | engel / risk | Hava kuru ve sıcak; damlalar buharlaşır (ΔT {dt} °C). |
| `rain_after` | engel / risk | Uygulamadan sonraki {saat} saatte yağmur bekleniyor ({mm} mm); ilaç yıkanabilir. |
| `cold` | risk | Hava soğuk ({t} °C); bazı ürünlerin etkisi düşer, etikete bakın. |
| `frozen_soil` | engel / risk | Toprak donmuş olabilir; çözülünce yüzey çamurlanır. |
| `dry_soil` | bilgi | Toprak çok kuru olabilir; freze istenen derinliğe inmeyebilir, toz çıkabilir. |
| `dispatch_hold` | engel (gönderme anı) | Gönderilmedi: {neden} ({saat}). {sonraki_denetim}'de yeniden denetlenecek. |

`mud`, `rain`, `wind`, `heat`, `frost`, `fog`, `wet_vegetation`, `short_window` mevcut metinleriyle kullanılır.

**Güven:** **orta**.

### 11.6 Kalibrasyon için kayıt

**Öneri:** İlaçlamanın uygulama kaydı (tasarım §5.4) o anki havayı zaten saklar. Ek olarak: gönderme anı denetiminin sonucu (gönderildi / bekletildi, nedenler, tahmin koşusu, `workability` sürümü) ekleme-yalnız saklanmalı (9.9 ile aynı gerekçe). Toprak işlemede robotun ağaç başına atlama nedenleri arasında en az `too_wet` (çamur, kayma), `too_hard` (derinliğe inilemedi), `frozen` ve `obstacle` (taş, damla hattı) ayrı kodlanmalı; `mud.tillage` ve `dry_soil` bunlarla kalibre edilir. İlk sezondan sonra yalnız eşikler değişir ve yeni sürüm olur.

**Güven:** **yüksek**.

### 11.7 Planlamaya ilişkin tarımsal notlar

1. **Arılar.** Antep fıstığı rüzgârla tozlanır, arının çiçeği ziyareti azdır; ama bahçe altındaki çiçekli otlar (Nisan–Mayıs) ve komşu kovanlar arıyı bahçeye getirir. Etiketinde arı uyarısı olan bir ürün (bu, reçetenin değerlendirilmesi değil, etiketteki bir bilgidir) arıların uçtuğu gündüz saatlerinde atılmamalı: tercihen akşam penceresi (17.00 sonrası, 11.1) ya da gün doğumundan sonraki ilk saatler. Çiçekli ot varsa ilaçlamadan önce biçilmesi yaygın bir öneridir; bu, planlayıcıda biçmeyle ilaçlamayı birbirine bağlayan bir öneri olabilir. Reçete alanlarına "etikette arı uyarısı var/yok" eklenirse motor bu işte pencereyi akşama daraltabilir (v2 dışı öneri). Kovan sahiplerine önceden haber verilmesiyle ilgili bir yükümlülük olabilir; hukuk tarafında doğrulanmalı (11.8/4).
2. **Hasat öncesi bekleme ve fıstığın hasat takvimi.** Gaziantep'te Uzun ve Kırmızı'nın hasadı rakıma ve yıla göre Ağustos ortası–Eylül başıdır. Psilla ve göz kurdu için yaz uygulamaları Haziran–Temmuz'a, bazen Ağustos başına düşer; bu uygulamaların bekleme süresi sahibin kendi hasadına çarpabilir. Planlayıcının `phi_conflict` kuralı yalnız bizim hasat yardımcısı rezervasyonumuzu görür, sahibin ekiple yapacağı hasadı görmez. Öneri: ilaçlama talebinde sahipten "tahmini hasat başlangıcı" (isteğe bağlı) alınsın; `planlanan bitiş + bekleme süresi > tahmini hasat` ise talep anında uyarı (`phi_harvest`) çıksın. Uyarıdır, engel değildir; karar sahibin ve onun ziraat mühendisinindir.
3. **Yeniden girme süresi ve tarama.** Yeniden girme süresi içinde tarama ziyareti (insan) planlanmamalı (tasarım §5.7 bunu uyarı olarak koyuyor; öneri: uyarı değil engel). Ayrıca ilaçlamadan sonraki ilk taramada yaprak üstündeki ilaç izi (beyaz ya da sarımsı lekeler, kükürt ve kil kalıntısı) AI ön değerlendirmesini ve uzmanı yanıltabilir: uzman panelinde son ilaçlama tarihi ve ürünün adı ziyaretin yanında gösterilmeli.

### 11.8 Belgelerdeki çelişki ve eksikler (ana ajan için)

1. **Gözetmen varsayımı.** 9.1 sıcak ve rüzgâr eşiklerini "robotun yanında her zaman gözetmen var" diye personel sınırlarından türetiyor. Çok hizmetli filoda ilaçlama "sahibin parselde olması gerekmez" (tasarım §2/3) ve gözetmen yazılmıyor. Gözetmen yoksa toprak işlemedeki 30/35 °C sıcak sınırı robot elektroniğine ve aküye göre (model kaydından) yeniden düşünülmeli; ilaçlamada sıcak sınırı zaten tarımsaldır.
2. **Reçete alanlarında yağmura dayanım süresi yok** (§5.4). Etikette yazıyorsa ops reçete onayında girebilmeli (saat, isteğe bağlı); girilirse `rainfast.hours` yerine o kullanılır (ama 6 saatten kısa ise yine en az 2 saat önerilir). Aynı yolla "etikette arı uyarısı" (11.7/1).
3. **Toprak işlemede gövdeye yakınlık.** Tasarım yarıçapı (0,5–1 m) gövdeden dışa doğru tanımlıyor; iç sınır yok. Freze gövdeye ve kök boğazına değerse kabuk yarası açılır; kök boğazı hastalıklarına giriş kapısıdır. Öneri: model parametresine **iç güvenlik yarıçapı** (gövde yüzeyinden en az 20–30 cm, güven düşük) eklensin; envanterdeki gövde çapı ölçeği ve konum hatası (RTK, üçgenleme) buna eklenmeli. Ayrıca 10–15 cm derinlik, gövdeye yakın yerde fıstığın yüzlek köklerini keser; derinlik gövdeye yakın daha az olabilir. Gerçek uzmana sorulacak (soru 33).
4. **Damla sulamalı bahçede lateral hatlar** ağaç dibinden geçer; freze bunları keser. Öneri: toprak işleme talep formunda damla sulamalı parsellerde "lateral hatlar işten önce kaldırılacak mı / sıra hariç tutulacak mı" sorusu zorunlu olsun. Parselin damla sulamalı olup olmadığını gösteren bir alan veri modelinde bulamadım (yalnız "sulama hattı" bölgesi, `veri-modeli.md` Zone); kayıtlı sulama hattı bölgesi varsa planlayıcı onu kullanabilir, yoksa soru sahibe sorulur. Robotun atlama nedenine `obstacle` (11.6).
5. **Arıcılık ve sürüklenme mesafesi** (hukuk konusu, ayrıntısına girmiyorum): kovanlara ve yerleşime yakın parsellerde ilaçlama öncesi bildirim ve tampon mesafe gibi yükümlülükler olabilir. Kaynakta 30 m tampon önerisi geçiyor; resmi dayanağını doğrulayamadım. Hukuk tarafında kontrol edilmeli; tampon bir hava kuralı değil, geçilmez bölge (`no_go`) benzeri bir mekânsal kuraldır.
6. **Gün düzeyi ile gönderme anı farkı.** Planlayıcı `risky` günü yalnız son güne kadar uygun gün yoksa seçiyor (planlayıcı tasarımı). İlaçlamada yaz günlerinin çoğu sıcak ve kuru hava yüzünden `risky` çıkabilir; o zaman ilaçlama sürekli son güne itilir. Bu ilk sezonda izlenmeli: gerekirse ilaçlamada `risky` gün, gönderme anı denetimi zaten olduğu için normal gün gibi seçilebilir.

### 11.9 Pilot uzmana sorular

1. Haziran–Temmuz'da fıstıkta sabah ilaçlamasını kaçta bırakır, akşam kaçta başlarsınız? Gece ilaçlaması yörede yapılıyor mu? *11.1 pencereleri (10.00, 17.00, gün batımı − 30 dk).*
2. İlaçlamayı hangi rüzgârda bırakırsınız? Sahada "yaprak kıpırdıyor / dal sallanıyor" gibi bir ölçüyle söyler misiniz? *`wind.spraying` 3,0/4,0 m/s.*
3. Fıstıkta 27 °C üstünde ve kuru havada ilaçlamanın tuttuğunu görüyor musunuz? *`heat.spraying` ve `dry_air`.*
4. İlaçlamadan sonra kaç saat yağmur yağmazsa ilaç tutmuş sayılır? *`rainfast` 6 saat, 1 mm.*
5. Sakin, açık bir Temmuz sabahında gün doğarken ilaçlar mısınız, yoksa güneşin biraz yükselmesini mi beklersiniz? *`calm_inversion`.*
6. Kırmızı killi kıraç bahçede Mart'ta 20 mm yağmurdan kaç gün sonra çapa ya da freze tava gelir; traktör girişinden kaç gün sonra? *`mud.tillage` 3/6 mm.*
7. Gövdeye en fazla kaç cm yaklaşırsınız; 10–15 cm derinlikte gövde yakınında kök zararı olur mu? Yazın ağaç dibini işler misiniz? *11.8/3, `dry_soil`.*
8. Damla sulamalı bahçede ağaç dibi işlenirken lateral hatlar ne yapılıyor? *11.8/4.*
9. Arı uyarılı bir ürünü çiçekli ot varken hangi saatte atarsınız; kovan sahiplerine kim haber veriyor? *11.7/1.*

---

## 12. Demo turu: çok hizmetli örnek işler (sürüm 13)

**Tarih:** 4 Aralık 2026 · **Durum:** Uzman ajan kararı; bir ziraat mühendisi tarafından doğrulanmadı. **Sentetik, kalibre edilmedi, gerçek ürün yok.** Ürün adı ve ruhsat numarası uydurmadır; doz, su, bekleme süreleri ve iş sayıları gerçekçi görünsün diye seçildi, hiçbir ürünün etiketine dayanmaz ve bir bahçede uygulanmak için değildir. · **Dayanak:** [demo turu](demo-turu.md), [çok hizmetli filo tasarımı](superpowers/specs/2026-12-03-coklu-hizmet-design.md) §5.2–5.7, [kullanım kılavuzu](kullanim-kilavuzu.md) §4b, bölüm 11.

**Demo verisinden sabitler:** A "Örnek Bahçe – Kuzey" (~5,6 dönüm, 72 yer, yetişkin, kıraç; yaz taraması 2026-07-14, psil belirtisi; 2026 yok yılı). B "Örnek Bahçe – Dere" (~1,3 dönüm, 32 yer, dereye hafif eğimli; envanter 2026-06-09, ot biçme 2026-06-24, yaz taraması 2026-07-16). Bütün tarihler bugünden (2026-12-04) önce ve sabittir. Saatler yerel (TRT, UTC+3).

**Hangi parselde:** İlaçlama ve hasat yardımcısı **A**'da (psil bulgusu orada; hasattan önce bekleme süresinin aynı parselde dolduğu görülsün). Toprak işleme **B**'de (ağaç başına iş; küçük parselde atlanan ağaç haritada kolay görülür).

**Demoda dil:** Psil bulgusu ile ilaçlama arasında "orchadOS önerdi" bağı kurulmamalı. Hikâye şu: tarama psil belirtisini gösterdi; sahibin kendi ziraat mühendisi bahçeye baktı ve e-reçete yazdı; sahip reçeteyi yükledi; robot uyguladı. Biz reçete yazmayız, ilaç önermeyiz (tasarım §2).

### 12.1 Tarihler ve saatler (soru a)

**Öneri:**

| İş | Parsel | Tarih | Saat | Not |
| --- | --- | --- | --- | --- |
| Reçete tarihi | A | 2026-07-17 (Cuma) | — | Taramadan 3 gün sonra, sahibin mühendisinin bahçe ziyareti |
| İlaçlama (psil) | A | 2026-07-21 (Salı) | 06.00–09.30 | Gün doğumu ~05.27; pencere gün doğumu + 30 dk'da açılır (11.1). 3 tank turu |
| Ağaç dibi toprak işleme | B | 2026-10-22 (Perşembe) | 09.00–09.45 | Gün doğumu ~06.46; çiy kalktıktan sonra. İlk sonbahar yağmurundan birkaç gün sonra |
| Hasat yardımcısı | A | 2026-09-02 (Çarşamba) | 07.00–13.00 | Gün doğumu ~06.01; öğle sıcağından önce biter |

**Gerekçe:**
- *İlaçlama.* Gaziantep'te psil yazın birkaç döl verir; nüfus Haziran sonundan Ağustos'a kadar yüksektir ve yaz ilaçlamaları çoğunlukla Temmuz'a düşer. 14 Temmuz taramasında belirti görüldü; mühendis ziyareti, reçete, ürünün istasyona teslimi ve planlama bir haftaya sığar. Temmuz'da öğleden sonra batı rüzgârı açılır, hava 32 °C'yi geçer; sabah erken bu yüzden tek akla yatkın penceredir (11.1, 11.2). Yaklaşık 08.30'dan sonra ΔT 8'i geçebilir ve saatler `risky` olur; bu engellemez, uygulama kaydına yazılır (11.4). Demo uygulama kaydında "o anki hava" için şunlar tutarlı olur: 06.00'da 21 °C, RH %55, rüzgâr 10 m'de 1,5 m/s; 09.30'da 28 °C, RH %35, 2,5 m/s.
- *Hasat yardımcısı.* Uzun ve Kırmızı'nın hasadı Gaziantep'te rakıma ve yıla göre Ağustos ortası–Eylül başıdır (11.7/2). Mestaatto civarı kıraç bir bahçe için 2 Eylül ortalamanın içindedir. Hasat ekipleri sabah erken başlar, öğle sıcağında çoğu zaman ara verir; robot kiralaması için sabah yarım günü en doğal seçimdir.
- *Toprak işleme.* Yörede ağaç dibi işleme ilkbaharda (Mart–Mayıs) ve hasattan sonra, ilk sonbahar yağmurlarından sonra yapılır. Yaz sonunda kırmızı killi toprak taş gibidir, freze inmez (11.3, `dry_soil`). Gaziantep'te ilk etkili sonbahar yağmuru çoğu yıl Ekim'in ikinci yarısındadır; 22 Ekim bu yüzden makuldür. Eylül sonu kuru toprak yüzünden kötü bir örnek olur. Demoyu Temmuz'a sabitlemek gerekirse ilkbahar örneği (ör. 2026-04-15) de olur, ama B'nin envanteri 2026-06-09'da yapıldığı için konumlu ağaçlar o tarihten önce yoktur; Haziran'dan sonra ilk mantıklı tarih Ekim'dir.

**Tutarlılık denetimi (ana ajan için):**
- Reçete 2026-07-17 + geçerlilik 30 gün → 2026-08-16'ya kadar geçerli; ilaçlama 07-21 içinde.
- İlaçlama bitişi 2026-07-21 09.30 + bekleme 21 gün → 2026-08-11 09.30. Hasat yardımcısı 2026-09-02; 22 gün pay var, `phi_conflict` çıkmaz.
- Yeniden girme 24 saat → 2026-07-22 09.30'a kadar parsele insanlı iş yok. A'nın Ağustos taraması varsa çakışmaz.
- Demo hava verisi (`weather_daily`, saatlik veri) 2026-10-22'yi kapsıyorsa toprak işlemeden 4–7 gün önce 10–20 mm bir yağış ve iş günü kuru hava görünmeli; yoksa `workability` o günü `mud` ya da `dry_soil` ile işaretleyebilir. Kapsamıyorsa `mud_unknown` tavanı (en iyi `risky`) demoda görünür; bu da kabul edilebilir ama tuhaf durur.

**Güven:** İlaçlamanın ayı ve sabah penceresi: **orta–yüksek**. Hasat tarihi: **orta** (yıla ve rakıma göre iki hafta oynar). Toprak işlemenin ayı: **orta** (ilk yağmurun tarihi yıldan yıla değişir).

**Gerçek uzmana soru:** Gaziantep'te psile karşı yaz ilaçlamasını en çok hangi haftalarda yapıyorsunuz? Sonbahar ağaç dibi işlemesini ilk yağmurdan kaç gün sonra yaparsınız?

### 12.2 İlaçlama reçetesi (soru b)

**Öneri:** *Sentetik, kalibre edilmedi, gerçek ürün yok.*

| Alan | Değer |
| --- | --- |
| Ürün adı | `ÖRNEK-İNSEKTİSİT 10 EC` |
| Ruhsat no | `DEMO-0000` |
| Doz | 50 ml/dönüm (100 L suya 50 ml'ye denk) |
| Su | 100 L/dönüm |
| Hedef zararlı | Antep fıstığı psili (*Agonoscena pistaciae*) |
| Hasattan önce bekleme süresi (PHI) | 21 gün |
| Yeniden girme süresi (REI) | 24 saat |
| Reçete tarihi | 2026-07-17 |
| Geçerlilik | 30 gün |

**A için türetilen değerler** (5,6 dönüm): ürün 280 ml; ilaçlı su 560 L; 200 L tankla 3 tur (200 + 200 + 160 L; son tur artık kalmayacak kadar, tasarım §5.4). Demo uygulama kaydında atılan miktar hedefin %97–100'ü (ör. 548 L ve 274 ml) olursa gerçekçi durur; tam 560 L "fazla temiz" görünür.

**Gerekçe:**
- *Su.* A'da 72 yer 5,6 dönümde, ağaç başına ~78 m² (yaklaşık 9 × 9 m), dönümde ~13 ağaç. Yetişkin fıstıkta kara ilaçlamada ağaç başına 7–12 L ilaçlı su yaygındır; bu dönümde 90–150 L eder. Hava akımlı (turbo) pülverizatör daha az, tabancayla elle ilaçlama daha çok su atar. 100 L/dönüm aralığın alt ortasıdır; robot pülverizatörüne uygun bir değer.
- *Doz.* Türkiye'de bahçe insektisitlerinin etiket dozu çoğunlukla "100 L suya ml" verilir; EC formülasyonlu insektisitlerde 25–75 ml/100 L sık görülen aralıktır. 100 L/dönüm suyla 50 ml/100 L, 50 ml/dönüm eder.
- *PHI.* Fıstıkta kullanılan insektisitlerde hasat öncesi bekleme süreleri çoğunlukla 14–30 gündür. 21 gün ortadadır ve demoda bekleme süresinin hasat yardımcısıyla ilişkisini göstermeye yeter.
- *REI.* Birçok insektisitte etiket "ilaçlı su kuruyana kadar" ile 24–48 saat arası bir süre verir. 24 saat demo için yeterince temkinli ve sade.
- *Geçerlilik.* 2011 tarihli "Bitki Koruma Ürünlerinin Reçeteli Satış Usul ve Esasları Hakkında Yönetmelik" yazılan reçetenin kullanım süresini bir ay sayıyordu. E-reçeteye geçilen yeni düzenlemede (13 Aralık 2025 tarihli yönetmelik) süreyi doğrulayamadım. 30 gün demo için makul; gerçek ürün tanımlanırken doğrulanmalı.

**Güven:** Su 100 L/dönüm: **orta**. Doz 50 ml/dönüm: **düşük–orta** (ürüne göre çok değişir; sentetik). PHI 21 gün: **orta**. REI 24 saat: **orta**. Geçerlilik 30 gün: **orta** (eski yönetmelik; e-reçete için doğrulanmadı).

**Gerçek uzmana soru:** Yetişkin kıraç fıstık bahçesinde kara ilaçlamada dönüme kaç litre su atıyorsunuz? Psil için kullandığınız ürünlerde bekleme süresi genelde kaç gün?

### 12.3 Ağaç dibi toprak işleme (soru c)

**Öneri:** *Sentetik, kalibre edilmedi.*

| Parametre | Değer |
| --- | --- |
| Gövdeden yarıçap | 1,0 m |
| Derinlik | 10 cm |
| İşlenen ağaç | B'de 8 ağaçtan 7'si işlendi, 1'i atlandı |
| Atlama nedeni kodu | `obstacle` (11.6'daki kod) |
| Atlama nedeni metni | "Gövde dibinde iri taş; freze yaklaşamadı" (40 karakter) |

**8 ağaç ne demek:** B'de 32 yer var. 8 ağaç, sahibin diğer sıraları hariç tuttuğu tek bir sıra (ör. dereye en yakın, otun en çok bastığı alt sıra) olarak anlatılırsa tutarlıdır (tasarım §5.2, "hariç tutulan sıralar"). Bütün parsel istenirse 32 ağaçtan 30'u işlendi, 2'si atlandı (biri `obstacle` taş, biri `obstacle` alçak dal: "Alçak dal; robot gövdeye giremedi", 33 karakter) önerilir. İşlenen ağaçlar boş yer ya da kuru ağaç olmamalı; envanterde kuru görünen bir yer varsa atlanan o olmasın, hariç tutulsun.

**Süre:** 8 ağaç için yaklaşık 40–45 dakika (ağaç başına 4–5 dk işleme ve ağaçtan ağaca geçiş) tutarlıdır; 09.00–09.45.

**Gerekçe:**
- *Yarıçap.* Tasarım 0,5–1,0 m aralığı veriyor. Yetişkin fıstıkta ağaç dibi çanağı genelde 1–1,5 m yarıçapındadır; B'nin ağaçları envanterde yetişkin değilse 0,75 m daha doğru olur. Gövde yüzeyinden ilk 0,3 m'lik halka işlenmemelidir (11.8/3, iç güvenlik yarıçapı); demo görselinde işlenen halka gövdeye değmemeli.
- *Derinlik.* Fıstığın yüzlek kökleri gövde yakınında üst 10–20 cm'dedir; sonbahar işlemesinde amaç otu ve kaymak tabakasını kırmak, yağmuru tutmaktır. 10 cm, tasarımın 10–15 cm aralığının temkinli ucudur.
- *Atlama nedeni.* Kıraç Gaziantep bahçelerinde gövde dibinde iri kalker taşı en sık rastlanan engeldir; B dereye yakın ve eğimli olduğu için taş ya da dere çakılı akla yatkın. Damla borusu nedeni B'nin sulamalı olduğu bilinmediği için seçilmedi.

**Güven:** Yarıçap 1,0 m: **orta**. Derinlik 10 cm: **orta**. Atlama nedeni: **yüksek** (örnek olarak).

**Gerçek uzmana soru:** Yetişkin ağaçta gövdeden kaç metreye kadar ve kaç cm derinlikte işliyorsunuz? Gövdeye en çok kaç cm yaklaşıyorsunuz?

### 12.4 Hasat yardımcısı (soru d)

**Öneri:** *Sentetik, kalibre edilmedi.*

| Kayıt | Değer |
| --- | --- |
| Kiralama penceresi | 2026-09-02, 07.00–13.00 (6 saat) |
| Kumandanın kullanıldığı süre | 95 dk |
| Gidilen yol | 1.900 m |
| Duruş sayısı | 78 |

**Gerekçe (sayıların birbirine uyumu):**
- 2026 A için yok yılı: ağaç başına hasat azdır, ekip parseli bir sabahta bitirir. Var yılında aynı parsel bir buçuk–iki gün sürebilirdi.
- Robot ekiple ağaçtan ağaca ilerler: 72 yer × ~9 m ≈ 650 m. Dolan çuvalları yol kenarındaki yükleme noktasına ~8 tur götürür: 8 × 2 × ~70 m ≈ 1.100 m. Giriş noktasından parsele ve geri ~150 m. Toplam ~1.900 m.
- Duruş: her ağaçta bir (~70) ve her boşaltmada bir (~8) ≈ 78.
- Kumanda süresi: 1.900 m'yi ~0,5 m/s ile gitmek ~63 dk; manevra, yanaşma ve geri gitmeyle ~95 dk. Pencerenin geri kalanında robot ağacın yanında bekler (sepet dolarken); kumanda süresi pencerenin yaklaşık dörtte biri olur. Bu oran "robot hep çalıştı" izlenimi vermediği için dürüst bir örnektir.
- "Kumandanın kullanıldığı süre"nin tanımı (yalnız robot hareket ederken mi, ölü adam düğmesi basılıyken mi) tasarımda yazmıyor; burada **robot hareket komutu alırken geçen süre** varsayıldı (12.7/3).

**Güven:** Pencere 6 saat: **orta**. Yol ve duruş: **düşük–orta** (robotun hızına, dikim düzenine ve yükleme noktasının yerine bağlı; tahmin). Kumanda süresi: **düşük**.

**Gerçek uzmana soru:** Hasat ekibi günde kaç saat çalışır; çuvallar bugün yol kenarına nasıl taşınıyor (sırtta, el arabasıyla, traktörle)?

### 12.5 Sezon pencereleri (soru e)

**Öneri** (`service_type.season_*`; pencere yıl sonunu geçebilir, `20261106100100_service_layer.sql`):

| Hizmet | Başlangıç (ay/gün) | Bitiş (ay/gün) | Gerekçe |
| --- | --- | --- | --- |
| İlaçlama (Antep fıstığı) | 02/15 | 11/15 | Kış sonu uygulamaları (Şubat sonu–Mart), ilkbahar (karazenk, çiçek sonrası), yaz (psil, göz kurdu) ve hasat sonrası uygulamalar. Reçete hangi uygulamanın yapılacağını söyler; pencere yalnız robotun gideceği mevsimi sınırlar. Kış ortasında soğuk, don ve çamur (11.2) zaten çoğu günü keser |
| Ağaç dibi toprak işleme | 10/01 | 05/15 | Yılı aşar: sonbahar (ilk yağmurlardan sonra) ve ilkbahar (Mart–Mayıs) işlemesi. Aralık–Şubat'ta çoğu gün çamur ve donmuş toprak (11.3) keser. Mayıs ortasından Eylül sonuna toprak kuru ve serttir, hasat da bu dönemdedir |
| Hasat yardımcısı | 08/05 | 09/30 | Uzun ve Kırmızı Ağustos ortası–Eylül başı; erken yıllar ve yüksek rakımlı ya da geç çeşitli bahçeler için iki uçta pay |

**Güven:** İlaçlama: **orta** (kış uygulamalarının yöre pratiği soruluyor). Toprak işleme: **orta**. Hasat yardımcısı: **orta–yüksek**.

**Gerçek uzmana soru:** Kış ilaçlamasını (yağ, bakırlı) Gaziantep'te hangi tarihlerde yapıyorsunuz? Hasat Eylül sonundan sonra sürdüğü bahçe görüyor musunuz?

### 12.6 Katalog açıklamaları (soru f)

**Öneri** (sahibe gösterilen `service_type.description`):

- **İlaçlama:** "Robot, sizin ziraat mühendisinizin yazdığı e-reçetedeki ürünü reçetedeki doz ve su miktarıyla bahçenize uygular. Reçeteyi siz getirirsiniz; biz reçete yazmaz, ilaç önermeyiz. Uygulamanın kaydını (ürün, miktar, saat, hava) bahçenizin geçmişinde görürsünüz."
- **Ağaç dibi toprak işleme:** "Robot, ağaçlarınızın dibini gövdenin çevresinde seçtiğiniz genişlik ve derinlikte frezeyle işler. Yaklaşamadığı ağacı atlar ve nedenini yazar; hangi ağacın işlendiğini haritada görürsünüz."
- **Hasat yardımcısı:** "Seçtiğiniz gün ve saatlerde kumandalı bir taşıyıcı robot bahçenize gelir, dolan çuvalları ağaçların arasından yükleme yerine taşır. Robot fıstık toplamaz; kumandayı sizin ekibiniz kullanır. Ücret kiralanan saate göredir."

**Gerekçe:** Robotun yaptığını söylüyor, yapmadığını açıkça ayırıyor (reçete yazmayız; fıstık toplamaz). "Verimi artırır", "zararlıyı yok eder" gibi ölçmediğimiz sonuç iddiası yok.

**Güven:** **yüksek** (metin olarak; hukuki ifade ayrıca gözden geçirilebilir).

### 12.7 Belgelerdeki çelişki ve eksikler (ana ajan için)

1. **Doz birimi.** Reçete alanı dozu "dönüm başına" istiyor (tasarım §5.4). Türkiye'de etiket ve reçetelerde bahçe ilaçlarının dozu çoğunlukla "100 L suya ml/g" yazılır. Sahip çeviri yaparken hata yapabilir (ör. 50 ml/100 L'yi 50 ml/dönüm sanmak, su 150 L/dönüm ise %50 eksik doz). Öneri: form iki biçimi de kabul etsin ya da girilen dönüm dozunu "100 L suya ... ml" karşılığıyla göstersin; ops reçete onayında bu karşılığı belgeyle karşılaştırsın.
2. **Tek sezon penceresi.** Ağaç dibi toprak işlemenin iki mevsimi var (ilkbahar ve sonbahar); şema tek aralık tutuyor. Yılı aşan 10/01–05/15 kışı da içine alıyor; kışı hava kuralları kesiyor. İki pencereli şema bu paket için gerekmez ama not edildi.
3. **Kumanda süresinin tanımı.** "Kumandanın kullanıldığı süre" tasarımda tanımlı değil (§5.5). İtiraz kanıtı olacağı için tanım net olmalı: hareket komutu alınan süre mi, ölü adam düğmesinin basılı kaldığı süre mi? Bu bölümde ilki varsayıldı.
4. **Demo hava verisiyle uyum.** Toprak işleme (2026-10-22) ve ilaçlama (2026-07-21) günlerinin sentetik havası 12.1'deki değerlerle çelişmemeli; demo turunda hava ve iş kaydı yan yana görülürse çelişki dikkat çeker.
5. **Gerçek ürün izlenimi.** Sentetik ürün adı ("ÖRNEK-İNSEKTİSİT 10 EC") ve ruhsat ("DEMO-0000") reçete belgesi görselinde de aynen kullanılmalı; belgede gerçek bir kurum logosu, bayi ya da mühendis adı olmamalı. Belge görselinin köşesinde "Örnek, gerçek reçete değildir" yazısı önerilir.

### 12.8 Pilot uzmana sorular

1. Gaziantep'te psile karşı yaz ilaçlaması en çok hangi haftalarda yapılıyor; sabah kaçta bırakılıyor? *12.1.*
2. Yetişkin kıraç fıstık bahçesinde kara ilaçlamada dönüme kaç litre su atıyorsunuz? *12.2, 100 L/dönüm.*
3. Fıstıkta kullandığınız insektisitlerde hasattan önce bekleme süresi ve yeniden girme süresi genelde ne kadar? E-reçete kaç gün geçerli? *12.2, 21 gün, 24 saat, 30 gün.*
4. Ağaç dibini gövdeden kaç metreye kadar, kaç cm derinlikte işliyorsunuz; sonbaharda ilk yağmurdan kaç gün sonra? *12.3, 1,0 m, 10 cm; 12.1.*
5. Hasat Nizip–Araban–Oğuzeli arasında hangi tarihlerde başlar ve biter; ekip günde kaç saat çalışır, çuval yol kenarına nasıl taşınır? *12.4, 12.5.*
6. Kış ilaçlamasını hangi tarihlerde yapıyorsunuz? *12.5, ilaçlama penceresinin başı 02/15.*

**Kaynaklar:** Bitki Koruma Ürünlerinin Reçeteli Satış Usul ve Esasları Hakkında Yönetmelik (Resmî Gazete, 21 Nisan 2011; reçetenin kullanım süresi bir ay); Bitki Koruma Ürünlerinin Toptan ve Perakende Satılması ile Depolanması Hakkında Yönetmelik (Resmî Gazete, 13 Aralık 2025; e-reçete sistemi, geçerlilik süresi doğrulanmadı). Doz, su, bekleme süreleri, hasat ve işleme tarihleri kaynaksızdır; genel saha bilgisine dayanır.

---

## 13. Tek ağaç 3D'de şematik kök bölgesi: `root-zone-v1` (kalibre edilmedi; insan ziraat mühendisi onaylamadı)

**Tarih:** 5 Aralık 2026 · **Durum:** Uzman ajan kararı; bir ziraat mühendisi tarafından doğrulanmadı, saha verisiyle **kalibre edilmedi; insan ziraat mühendisi onaylamadı**. Uygulandı (PR #242; [3d-dunya.md](3d-dunya.md) §13). · **Dayanak:** [3d-dunya.md](3d-dunya.md) §11 (tek ağaç kipi), §12 (ağaç karnesinde 3D); [lidar-olcumleri.md](lidar-olcumleri.md) (`lidar_crown`: `crown_diameter`, `tree_height`, `crown_volume`; ağaç başına zemin düzlemi); [arazi-katmani.md](arazi-katmani.md) ve bölüm 10 (`terrain-v1`); parselin `irrigation` alanı (`irrigated`, `rainfed`, `unknown`).

**Genel ilke.**
- Kökü ölçen hiçbir verimiz yok: kazı, kök sondası, toprak profili, anaç ve toprak derinliği bilgisi yok. Bu yüzden `root-zone-v1` bir **ölçüm ya da tahmin değil, bir çizim kuralıdır**. Ağaca özel tek bilgi taç büyüklüğüdür; geri kalanı fıstık için genel bilgidir.
- Çizimin tek amacı sahibe "emici kökler genelde nerededir" fikrini vermektir: gövdenin dibinde değil, taç kenarının çevresinde ve toprağın üst kısmında. Bu mesaj literatürle ve yöre pratiğiyle uyumludur ve sahibin işine yarar (gübre ve suyun verildiği bant). Daha ince her ayrıntı (kök sayısı, kazık kök çizgisi, yön farkı) ölçmediğimiz bir kesinlik izlenimi verir; bu yüzden yoktur.
- `root-zone-v1` yalnız gösterimdir. Hiçbir kurala, bulguya, karneye, skora, robot işine (ağaç dibi toprak işlemenin yarıçapı ve derinliği, 11.8/3) ya da planlayıcıya girdi olmaz. Veritabanına ölçüm olarak yazılmaz (13.8/1).

### 13.1 Biçim: iki katman

**Öneri:** Kök bölgesi iç içe iki yumuşak hacimdir:

1. **Üst katman (emici kök bandı)**, `upper`: gövdeyi merkez alan, kenarları yuvarlatılmış yassı bir silindir. Üst yüzü ölçülmüş zemin yüzeyidir (13.5); kalınlığı `D1`, yarıçapı `R1`. Alt kenarı `D1 / 2` yarıçapla yuvarlanır (keskin köşe yok).
2. **Derin katman (seyrek derin kökler)**, `deep`: gövdenin dibindeki zemin noktasından aşağı sarkan dikey bir yarım elipsoit; yatay yarıçapı `R2`, derinliği `D2`. Yalnız üst katmanın altında (`D1`'den derinde) çizilir; üst katmanla çakışan kısmı çizilmez.

Kesik koni, tek silindir ya da tek elipsoit **önerilmez**. Kök çizgisi, kazık kök, dal dal kök ağı da **çizilmez**.

**Gerekçe:** Meyve ağaçlarında, fıstık dahil, kök kütlesinin çoğu üst 0,5–1 m'dedir ve yatayda taç izdüşümüne, kıraçta onun da dışına yayılır; derine inen kökler daha az ve gövdeye daha yakındır. İki katman bu ayrımı tek bakışta gösterir: "geniş ve sığ bant + dar ve derin uzantı". Tek bir silindir ya da elipsoit ya derinliği abartır (kök her yerde 2 m'ye iniyor gibi) ya da derin kökü hiç göstermez. Kesik koni gövde dibinde geniş, aşağıda dar bir şekil verir ama üstteki bandın taç kenarına kadar yoğun olduğunu anlatmaz. Kök çizgileri ise görüntüyü "taranmış kök" gibi gösterir; LiDAR toprağın altını görmez.

**Güven:** İki katmanın genel biçimi: **orta–yüksek**. Şeklin ayrıntısı (yuvarlatma, yarım elipsoit): **orta** (görsel bir seçim; fıstığa özgü bir dayanağı yok).

**Gerçek uzmana soru:** Sökülen yetişkin bir fıstık ağacında kök kütlesinin çoğu üst yarım metrede mi, yoksa kazık kök ve derine giden kalın kökler mi baskın?

### 13.2 Boyutlar

**Öneri:** `c` taç çapı (m, `crown_diameter`), `r_c = c / 2`. Ölçek katsayısı `s = min(1, c / full_size_crown_m)`, `full_size_crown_m = 4,0`.

```
D2 = clamp(deep_depth_max_m * s,               min_deep_depth_m,   deep_depth_max_m)
D1 = clamp(min(upper_depth_max_m, 0.5 * D2),   min_upper_depth_m,  upper_depth_max_m)
R1 = clamp(upper_radius_factor * r_c,          min_upper_radius_m, max_upper_radius_m)
R2 = min(clamp(deep_radius_factor * r_c,       min_deep_radius_m,  max_deep_radius_m), R1)
```

Sabitler: `min_deep_depth_m = 0,6`, `min_upper_depth_m = 0,3`, `min_upper_radius_m = 0,5`, `max_upper_radius_m = 6,0`, `min_deep_radius_m = 0,3`, `max_deep_radius_m = 4,0`.

*Kalibre edilmedi; insan ziraat mühendisi onaylamadı.*

| Parametre | Kod | `rainfed` (kıraç) | `irrigated` (sulu) | `unknown` |
| --- | --- | --- | --- | --- |
| Üst katman yarıçapı | `upper_radius_factor` | 1,5 × taç yarıçapı | 1,0 × taç yarıçapı | kıraçla aynı |
| Üst katman en çok kalınlığı | `upper_depth_max_m` | 0,6 m | 0,75 m | kıraçla aynı |
| Derin katman yarıçapı | `deep_radius_factor` | 1,0 × taç yarıçapı | 0,6 × taç yarıçapı | kıraçla aynı |
| Derin katman en çok derinliği | `deep_depth_max_m` | 2,0 m | 1,5 m | kıraçla aynı |

Örnekler (m):

| Ağaç | Sulama | R1 | D1 | R2 | D2 |
| --- | --- | --- | --- | --- | --- |
| Fidan, taç 1 m | kıraç | 0,75 | 0,3 | 0,5 | 0,6 |
| Genç, taç 2,5 m | kıraç | 1,9 | 0,6 | 1,25 | 1,25 |
| Verimli, taç 5 m | kıraç | 3,75 | 0,6 | 2,5 | 2,0 |
| Verimli, taç 5 m | sulu | 2,5 | 0,75 | 1,5 | 1,5 |
| Yaşlı, taç 8 m | kıraç | 6,0 (sınır) | 0,6 | 4,0 (sınır) | 2,0 |

**Gerekçe:**
- *Derinlik, sulu.* FAO-56 (Allen ve diğ., 1998, Tablo 22) Antep fıstığı için en büyük etkili kök derinliğini 1,0–1,5 m verir (p = 0,40). Bu, sulama hesabı için "suyun çoğunun alındığı derinlik"tir, kökün ulaştığı en derin yer değildir. Üst ucunu (1,5 m) sulu bahçenin derin katmanına aldık. Gaziantep'te Antepfıstığı Araştırma Enstitüsü bahçesinde yapılan bir çalışmada (Özmen ve diğ., 2015) damla sulamalı ağaçlarda su tüketiminin en çok 60–80 cm katmanından olduğu bulundu; üst katmanın 0,75 m olması buna dayanır. İran'da (Horasan, Feyzabad istasyonu; yalnız özeti görüldü, yazar ve yılı doğrulanmadı) toprak altı damlada köklerin 60–140 cm'de, karık sulamada yaklaşık 50 cm'de yoğunlaştığı bildiriliyor.
- *Derinlik, kıraç.* Aynı Gaziantep çalışmasında sulanmayan ağaçlarda su tüketimi en çok 20–40 cm katmanındaydı; 0–20 cm yazın kurudu. Üst katmanın 0,6 m olması buna dayanır. Kıraçta derin kökün sulu bahçeden derine indiği genel olarak kabul edilir: ikinci elden aktarılan bir kaynakta (Goldhamer, 2005; aslı görülmedi) fıstık kökünün 2,5 m'ye indiği, Türkçe genel bilgi sitelerinde (doğrulanmamış) 3 m yazar; kazık köklü anaçların (P. terebinthus) kıraçta tercih edildiği bir tez özeti de var (YÖK, "Farklı antepfıstığı anaçlarında kök gelişimi üzerine araştırmalar"). Gaziantep'te toprak çoğu yerde sığdır ve altında kireç taşı ya da sert kireçli tabaka olabilir; bu yüzden 2,5–3 m yerine 2,0 m aldık ve metinde "daha derine de, daha sığa da gidebilir" deriz.
- *Yarıçap.* Özmen ve diğ. (2015) sulanmayan ağaçta su tüketiminin, ağacın çevresindeki 10 × 10 m'lik ölçüm ızgarasının dış köşelerinde sulanandan daha yüksek olduğunu, damlada ise lateral hatlara yakın borularda en yüksek olduğunu bildiriyor. Bu, kıraçta kökün taçtan dışarı, sıra arasına kadar yayıldığını, damlada ıslak alanda toplandığını destekler. Kıraçta 1,5 × taç yarıçapı bu yüzden. Sulu bahçede 1,0 × taç yarıçapı, UC yayım kaynaklarındaki "ıslatılan alan genç ağaçta %30, yetişkinde %60" ile uyumludur: emici kökün çoğu taç izdüşümünün içinde kalır.
- *Küçük ağaç.* Fidan ve genç ağacın kökü dikim çukurundan yeni çıkmaktadır; derinliği taçla birlikte büyütmek (`s`) bunu kabaca yansıtır. 4 m taç çapında (verimli sınıfın ortası) tam boya ulaşır.
- *Bilinmiyor.* Gaziantep bahçelerinin çoğu kıraçtır; bilinmeyen sulamada kıraç kuralı en olası durumdur. Metinde "kıraç" denmez, "sulama bilinmiyor" denir (13.6).

**Damla sulamada ıslak şerit kurala girmeli mi? Hayır, v1'de girmez.** Gerekçe: (1) `irrigated` damlayı salma, karık ya da çanak sulamadan ayırmıyor; Gaziantep'te sulu fıstığın çoğu damla olsa da salma ile sulanan bahçe de var ve onlarda kök daha sığ ve geniştir (İran'daki karık bulgusu). (2) Lateral hattın sayısını (bir mi iki mi), gövdeye uzaklığını ve damlatıcı aralığını bilmiyoruz; şerit çizmek olmayan bir hattı çizmek olur. Islak şerit yalnız metinde söylenir (13.6). `irrigation_method` ve lateral düzeni bilinirse (13.8/2) `root-zone-v2`'de üst katman sıra boyunca bir şeride dönüşebilir (örnek: genişlik `2 × (lateral uzaklığı + 0,5 m)`; güven düşük).

**Güven:** Sulu derinlik (1,5 m, FAO-56 ve Gaziantep ölçümü): **orta**. Kıraç derinlik (2,0 m): **düşük** (toprak derinliğine ve anaca çok bağlı). Üst katman kalınlıkları (0,6 / 0,75 m): **orta** (tek bir yerel çalışmaya dayanıyor). Kıraç yarıçapı 1,5 ×: **düşük–orta**. Sulu yarıçap 1,0 ×: **orta**. Islak şeridi kurala koymamak: **yüksek**.

**Gerçek uzmana soru:** Kıraç bahçede kuyu, hendek ya da söküm sırasında fıstık kökünü kaç metre derinde ve gövdeden kaç metrede gördünüz? Damla sulamalı ağaçta ince kökler ıslak şeridin dışında da var mı?

### 13.3 Sınırlar ve eksik ölçü

**Öneri:**

*Kalibre edilmedi; insan ziraat mühendisi onaylamadı.*

| Durum | Ne gösterilir |
| --- | --- |
| `crown_diameter` var ve 0,3–12 m arasında (`crown_valid_range_m`) | Kural 13.2 |
| Taç çapı yok, `tree_height` var ve 0,5–10 m arasında (`height_valid_range_m`) | `c = tree_height × height_to_crown_factor` (1,0); etikete "(taç ölçüsü yok; ağacın boyundan çizildi)" eklenir |
| İkisi de yok ya da aralık dışı | **Kök bölgesi çizilmez.** Panelde: "Bu ağacın taç ölçüsü yok; kök bölgesi çizilmedi." Toprak bloğu yine çizilebilir |
| Ziyaretin `lidar_crown`'u yok (örneğin kış taraması, yapraksız) | Aynı ağacın son 18 ay içindeki en yeni yapraklı dönem `lidar_crown`'u kullanılır (`crown_fallback_months = 18`); etikete "(taç ölçüsü <tarih> taramasından)" eklenir. Yoksa yukarıdaki satırlar |
| Ağaç o ziyarette **Kuru** ya da **Yok** sınıfında (metodoloji §5) | Çizilmez |
| Sınırlar | `R1` 0,5–6,0 m; `R2` 0,3–4,0 m ve `R2 ≤ R1`; `D1` 0,3–0,75 m; `D2` 0,6–2,0 m |

Varsayılan boyutla (ölçü olmadan "ortalama ağaç") çizim **yapılmaz**.

**Gerekçe:** Varsayılan bir şekil fidanın çevresine yetişkin ağaç kökü çizer ya da tersini yapar; ağaca özel tek bilgimiz taçtır, o yoksa şeklin ağaçla bağı kalmaz. Boy, taçtan daha kaba bir vekildir: Gaziantep'te yetişkin kıraç fıstık genelde taç çapı boyuna yakın ya da biraz geniş, açık vazo biçimlidir (1,0 katsayısı bu yüzden; budama ve aralık bunu değiştirir). Kuru ağaçta taç ölçüsü anlamsızdır ve "kökü canlı mı" sorusuna şekil yanlış bir cevap verir. Üst sınır 6 m, yöredeki 7–10 m dikim aralığında komşu ağacın gövdesine yaklaşan bir değerdir; kökler gerçekte komşununkiyle karışır, ama tek ağaç görünümünde bundan genişini çizmek bir şey anlatmaz. Kışın yapraksız taç daha dar ölçülebilir ve şekil mevsimden mevsime oynar; 18 ay, bir önceki yazın taramasını kapsar.

**Güven:** "Ölçü yoksa çizme": **yüksek**. Boydan taç katsayısı 1,0: **düşük–orta**. Sınırlar: **orta**. 18 ay: **orta**.

**Gerçek uzmana soru:** Yetişkin kıraç fıstıkta taç genişliği boyuna göre nasıldır: aşağı yukarı eşit mi, daha geniş mi?

### 13.4 Belirsizliğin gösterimi

**Öneri:**
- **Tek renk, nötr:** kırık beyaz ya da açık krem (ince emici köklerin rengi). Yeşil (sağlık), kırmızı ve turuncu (risk), mavi (su) kullanılmaz. Renk kiplerinden etkilenmez.
- ~~**Saydamlık:** üst katman en çok %30, derin katman en çok %15 örtücülük. Arkadaki toprak ve gövde görünür kalır.~~ *Yerini 13.12 aldı (üst %85, derin %60, kesit yüzlerinde kök dokusu).*
- ~~**Bulanık kenar:** her iki katmanda dış kenara doğru son %30'luk kısımda (`edge_fade_fraction = 0,3`) saydamlık sıfıra iner; yatayda da derinlikte de.~~ *Yerini 13.12 aldı (son %15).* Kontur çizgisi, ızgara ya da kenar çizgisi yok (geçerli).
- **Sayı yok:** hacmin üstünde ya da yanında yarıçap, derinlik ve hacim yazılmaz; ölçü çizgisi (ağacın boy ve taç çizgileri gibi) çizilmez. Kök bölgesi kesit kaydırıcısının değerlerine ("Gövdeden 0,6 m") de bağlanmaz. (Geçerli; 13.12'deki sarı taç kenarı çizgisi ölçülmüş taç çapıdır, kök bölgesinin ölçüsü değildir ve sayı taşımaz.)
- **Etiket her zaman görünür:** hacim açıkken "şematik, ölçülmedi" etiketi ekranda sabit durur (13.6); kamera dönünce kaybolmaz.
- **Varsayılan kapalı:** toprak bloğu ve kök bölgesi tek bir aç-kapa düğmesiyle açılır ("Toprak ve kök bölgesi (şematik)"). Ölçülmüş zemin yüzeyi düğmeden bağımsızdır. Sahip ilk bakışta yalnız ölçülmüş şeyleri görür; çizimi kendisi açar ve etiketi okur.
- **Toprak bloğu:** tek renk, düz doku; horizon, katman, taş, kaya, su tablası çizilmez. ~~Derinliği sabittir: 2,5 m (`soil_block_depth_m`, derin katmanın en büyüğünden 0,5 m fazla).~~ *Yerini 13.12 aldı: kök bölgesi çizildiğinde D2 + 0,6 m, en az 1,2 m; çizilmediğinde 2,5 m.* ~~Yatay yarıçapı `max(bağlam yarıçapı, R1 + 0,5 m)` (13.8/4).~~ *Yerini 13.12 aldı: blok yarıçapı R1 + 0,6 m; ölçülmüş zemin yüzeyi 13.8/4'teki gibi kalır.* Kök bölgesinin görünmesi için blok yarı saydam ya da kesitli olmalıdır; bu görsel tasarımın kararıdır.

**Gerekçe:** Bulanık kenar ve tek renk "burada bir şey var ama sınırı belli değil" der; keskin bir kabuk ya da sayı ise ölçülmüş izlenimi verir. Derin katmanın daha soluk olması "daha az kök, daha belirsiz" mesajını görsel olarak taşır. Varsayılan kapalılık, ölçüm ile çizimin karışmasını önler; ağaç karnesi bir denetim belgesidir.

**Güven:** **orta–yüksek** (görsel tasarım ilkesi; sahiplerle denenmeli).

**Gerçek uzmana soru:** Yok.

### 13.5 Eğimli arazi

**Öneri:**
- **Üst katman zemine paralel değil, zemine yapışık (örtü gibi):** her noktada yerel ölçülmüş zemin yüzeyinden dikey olarak `D1` aşağıya kadar uzanır. Böylece eğimde hacmin bir kenarı zeminin üstüne çıkmaz, öbür kenarında boşluk kalmaz.
- **Derin katman dikeydir:** yarım elipsoit gövdenin dibindeki zemin noktasına oturur, ekseni yerçekimi yönündedir; eğime göre yatırılmaz.
- **Asimetri yok:** eğim, bakı ve göreli konum (`terrain-v1`) `root-zone-v1`'e girmez. Yukarı ya da aşağı yamaca doğru kayma çizilmez.
- **Zemin kaynağı sırası:** (1) tek ağaç görünümünün ölçülmüş zemin yüzeyi (bu işin 1. parçası); (2) yoksa ağacın `lidar_crown` işlemindeki zemin düzlemi ([lidar-olcumleri.md](lidar-olcumleri.md), "Zemin"); (3) o da yoksa gövdenin dibinden geçen yatay düzlem.

**Gerekçe:** Kök yerçekimine ve neme göre büyür; derin kökler eğimli arazide de aşağı iner, eğime dik inmez. Üst katmanın yüzeyi izlemesi ise doğaldır: emici kökler toprak yüzeyine göre bir derinlikte yaşar. Yamaçta köklerin bir yöne daha çok gittiği (tutunma için yukarıya, su için aşağıya) bildirilir ama yön ve oranı için fıstıkta veri görmedim; bölge bahçelerinin çoğu düz ya da hafif eğimlidir (bölüm 10, `slope_class`), %5 eğimde 4 m'lik bantta fark 0,2 m'dir. `terrain-v1` 15–30 m çözünürlüktedir; 6 m yarıçaplı bir şekle ağaç dibindeki ölçülmüş zeminden fazla bilgi katmaz.

**Güven:** Dikey derin katman ve zemine yapışık üst katman: **orta–yüksek**. Asimetri koymamak: **orta** (bahçe sahibi sorusu 13.9/5 sınar).

**Gerçek uzmana soru:** Eğimli bahçede kökün yukarı ya da aşağı yamaca daha çok gittiğini gördünüz mü?

### 13.6 Sahibe gösterilecek metinler

**Öneri:** Metinler sahibe, hissedara, demo ziyaretçisine ve uzmana aynıdır.

**Etiket** (hacmin yanında, sabit; iki satır):

> **Kök bölgesi · şematik, ölçülmedi**
>
> root-zone-v1

Ek etiketler (koşula göre, ikinci satırın sonuna): "· taç ölçüsü yok, ağacın boyundan çizildi" · "· taç ölçüsü <tarih> taramasından" · "· sulama bilinmiyor".

Toprak bloğunun üstünde ya da köşesinde: "Toprak görseldir." Bloğun alt kısmı aşağı doğru solarak kaybolur (13.11/4).

**Açıklama** (panelde, "Bu nedir?" altında):

> Bu şekil bir çizimdir, ölçüm değildir. Fıstık ağaçlarında köklerin genelde nerede yoğunlaştığını gösterir; bu ağacın kökleri ölçülmedi. Şeklin büyüklüğü yalnız ağacın taç genişliğinden ve bahçenizin sulu ya da kıraç oluşundan çizildi. Gerçek kökler toprağın derinliğine, taşa, anaca ve sulamaya göre bundan çok farklı olabilir; daha derine de, daha sığa da gidebilir.
>
> Toprak da görseldir: toprağınızın derinliği ve katmanları ölçülmedi. Yalnız üstteki zemin yüzeyi taramada ölçüldü.

**Pratik not** (açıklamanın altında; sulama türüne göre biri):

- `rainfed` ve `unknown`:
  > *Genel bilgi:* Fıstıkta suyu ve besini alan ince köklerin çoğu toprağın üst yarım metresinde, taç kenarının altında ve biraz dışındadır. Bu yüzden gübre genelde gövdenin dibine değil, taç kenarının içinden dışına uzanan geniş bir banda verilir. Kıraç bahçede kökler suya ulaşmak için daha geniş ve derine gidebilir. Ne ve ne kadar verileceğine kendi ziraat mühendisinizle karar verin.
- `irrigated`:
  > *Genel bilgi:* Damla sulamalı bahçede ince köklerin çoğu damlatıcıların ıslattığı şeritte toplanır; suyla verilen gübre de oraya gider. Bu çizim damlatıcılarınızın yerini bilmez. Salma ya da çanakla sulanan bahçede ve sonradan sulamaya geçen eski ağaçlarda kökler kıraçtaki gibi geniş kalabilir. Ne ve ne kadar verileceğine kendi ziraat mühendisinizle karar verin.

*`root-zone-v2`'de bu iki notun metni değişti ("dalların uçlarının altına denk gelen geniş bir halka" ve yeni kapanış cümlesi); geçerli metinler 13.13.8'in sonundaki listededir.*

**Ziyaret değişince şekil değişirse** (panelde bir kez): "Şekil taç ölçüsüyle birlikte değişir; köklerin değiştiğini göstermez."

**Taç ölçüsü yoksa:** "Bu ağacın taç ölçüsü yok; kök bölgesi çizilmedi."

**Gerekçe:** Etiket iki şeyi birlikte söyler: ne olduğu (kök bölgesi) ve ne olmadığı (ölçülmedi). Açıklama çizimin neye dayandığını ve neye dayanmadığını sayar; sahip "neden bu kadar?" diye sorarsa cevap ekrandadır. Pratik not genel bir yetiştiricilik bilgisidir, bu ağaca özel öneri değildir; doz ve ürün söylemez, kararı sahibin mühendisine bırakır (bölüm 12'deki "biz reçete yazmayız" ilkesiyle uyumlu). Sürüm adı sahibe anlamsız görünebilir ama itirazda ve ekran görüntüsünde hangi kuralla çizildiğini kanıtlar (proje kuralı: ürünler yöntem sürümünü taşır).

**Güven:** Etiket ve açıklama: **orta–yüksek**. Pratik notun içeriği ("gübre taç kenarına verilir", "damlada ıslak şerit"): **orta–yüksek** (yaygın yayım bilgisi). Metinlerin sahipte nasıl okunduğu: **orta** (denenmeli).

**Gerçek uzmana soru:** Pratik not sahibe doğru ve yeterli mi; "gübreyi taç kenarına verin" gibi okunup yanlış uygulamaya yol açar mı?

### 13.7 Kesinlikle söylenmemesi gerekenler

Sahibe giden hiçbir metinde, etikette, raporda, sesli anlatımda ya da demo senaryosunda:

1. **Bu ağacın köküne dair sayı:** "kökler 2 m derine iniyor", "kök 3,75 m'ye uzanıyor", kök hacmi (m³), kök kütlesi. Şeklin boyutları sayı olarak gösterilmez.
2. **Kökün durumuna dair yargı:** kök sağlıklı/zayıf/yetersiz, kök gelişimi iyi/kötü, kök çürüklüğü, kök boğazı sorunu, kök boğulması, kuraklık stresi, "kökleri suya ulaşıyor/ulaşamıyor".
3. **"Ölçtük", "taradık", "tespit ettik", "hesapladık", "tahmin ettik", "yapay zekâ belirledi", "model"** gibi ölçüm ya da çıkarım çağrıştıran fiiller. Doğru söz: "çizim", "şematik".
4. **Toprağa dair bilgi:** toprak derinliği, katmanlar, taban taşı, toprak türü, nem. "Toprağınız derin/sığ" denmez.
5. **Anaç:** "menengiç/buttum anacında kök şöyledir". Anacı bilmiyoruz.
6. **Bu ağaca özel öneri:** "bu ağaca şu kadar su/gübre verin", "gübreyi şu metreye verin", doz, ürün adı, sulama süresi, damlatıcı yerinin değiştirilmesi.
7. **Zaman içinde değişim:** "kökler geçen yıla göre büyüdü/küçüldü". Şekil yalnız taçla değişir.
8. **Karşılaştırma ve sıralama:** "komşu ağaçtan daha geniş kök", "bahçenin en derin köklü ağacı".
9. **Verim, sağlık sınıfı ya da riskle bağ:** "kök bölgesi dar, verim düşük olabilir", "don/kuraklık riskine dayanıklı".
10. **Robot işiyle bağ:** "toprak işleme kök bölgesine göre ayarlandı". `root-zone-v1` hiçbir işe girdi değildir.

**Güven:** **yüksek**.

### 13.8 Belgelerdeki eksikler ve uyum notları (ana ajan için)

1. **Ölçüm olarak saklanmamalı.** `root-zone-v1` istemcide `lidar_crown` ve `irrigation`'dan anında hesaplanan bir çizim olmalı; `measurement` satırı, metrik tanımı ya da dışa aktarımda bir alan olmamalı. Aksi halde karnede, raporda ya da hissedar dışa aktarımında "kök yarıçapı" bir ölçüm gibi görünür. Sürüm adı ekranda ve kodun sabitlerinde durur; parametreler değişirse `root-zone-v2` olur.
2. **Sulama yöntemi alanı yok.** `irrigation_type` damlayı salma, karık ve çanaktan ayırmıyor; damla sulamada lateral sayısı ve gövdeye uzaklığı da kayıtlı değil (bölüm 11.8/4'te toprak işleme için de aynı eksik yazıldı). Islak şeridi çizmek ve toprak işlemede lateral hattı korumak için parsel düzeyinde `irrigation_method` (`drip`, `subsurface_drip`, `surface` (salma, karık, çanak), `mixed`, `unknown`) ve isteğe bağlı lateral düzeni (`lateral_count_per_row`, `lateral_offset_m`) önerilir. Bu bir şema kararıdır; `veri-modeli.md`'de tartışılmalı.
3. **Ağacın yakınında zemin görünmeyebilir.** Gerçek bulutta zemin ancak yaklaşık 5,7 m öteden ve sıyırarak görülür ([lidar-olcumleri.md](lidar-olcumleri.md) §8); gövdenin dibindeki zemin yüzeyi çevreden ara değerlenir. Kök bölgesi aynı yüzeye oturduğu için tutarlıdır, ama gövde dibinde zemin yüzeyi ile gövdenin görünen alt ucu arasında 20–30 cm boşluk ya da çakışma görülebilir. Zemin yüzeyinin ara değerlenmiş kısmı görsel olarak ayrılırsa (örneğin daha soluk) dürüst olur.
4. **Toprak bloğu bağlam yarıçapından geniş olmalı.** Tek ağaç kipinde bağlam yarıçapı `taç yarıçapı + 1 m`'dir (§11.1); kıraçta `R1 = 1,5 × taç yarıçapı`, taç yarıçapı 2 m'yi geçince bundan büyüktür. Blok ve zemin yüzeyi `max(bağlam yarıçapı, R1 + 0,5 m)` kadar uzanmazsa kök bölgesi havada kesilir. Bağlam zemin noktaları bu yarıçapın dışında yoksa yüzey kenarda ara değerlenir ya da kök bölgesi blok kenarında yumuşakça kesilir.
5. **Kış taraması.** `lidar_crown` yapraklı dönemde ölçülür; kış ziyaretinde ölçü yoksa 13.3'teki 18 aylık geri dönüş kuralı gerekir. Ağaç karnesindeki ziyaret seçici ve dünyadaki denetim geçişi (§11.1, §12.1) bu kuralı aynı biçimde uygulamalı.
6. **Kuru ve Yok sınıfı.** Çizmeme kuralı (13.3) ağacın o ziyaretteki yayımlanmış genel sınıfına bakar; uzman incelemesinde sınıf henüz yoksa çizilir.

### 13.9 Bahçe sahibine sorular

Cevaplar kuralı sınar ve gerekirse `root-zone-v2`'yi değiştirir. Bölüm 10.11'deki gibi bahçe sahibi ajanına (`.claude/agents/bahce-sahibi.md`) sorulabilir.

1. **Kıraç bahçede sökülen ya da devrilen yetişkin bir fıstık ağacında** kökleri nerede gördünüz: kalın kökler yana mı, aşağı mı gidiyordu; gövdeden kaç adım öteye kadar kök çıktı; kazık kök var mıydı, kaç metreye kadar izlenebildi? *Kıraçta `upper_radius_factor` (1,5) ve `deep_depth_max_m` (2,0).*
2. **Bahçede ya da yanında kuyu, hendek, boru ya da temel kazısında** kaç metre derinde fıstık kökü çıktı? Altta kaya, kireç taşı ya da sert beyaz tabaka kaç metrede başlıyordu; kökler onu delip geçiyor muydu, yoksa üstünde yayılıyor muydu? *`deep_depth_max_m` ve "daha sığa da gidebilir" cümlesi.*
3. **Damla sulamalı bahçede damlatıcının altını kazdığınızda** ince, beyaz emici kökler ıslak şeridin dışında da var mıydı? Lateral bir mi iki mi, gövdeden kaç metrede? Salma ya da çanakla sulanan bahçede kökler daha mı sığ ve geniş? *Sulu `upper_radius_factor` (1,0), ıslak şeridin v2'ye girişi, 13.8/2.*
4. **Gübreyi nereye veriyorsunuz:** gövde dibine mi, taç kenarı çevresine mi, sıra arasına mı; çizi ya da çukur kaç cm derinlikte ve gövdeden kaç metrede açılıyor? Pulluk ya da kazayağı sürümünde kaç cm'de, gövdeden kaç metrede kök çıkıyor? *Pratik notun doğruluğu (13.6) ve `upper_depth_max_m`.*
5. **Eğimli bahçede** kökün yukarı ya da aşağı yamaca daha çok gittiğini, ya da eğimin alt tarafındaki ağacın kökünün farklı olduğunu gördünüz mü? *13.5'teki asimetrisizlik kararı.*

### 13.10 Pilot uzmana sorular

1. Gaziantep'in sığ, kireçli kıraç topraklarında yetişkin fıstığın kökü çoğu bahçede kaç metreye iner; 2,0 m makul bir üst değer mi? *`deep_depth_max_m`.*
2. Damla sulamalı yetişkin fıstıkta emici köklerin ne kadarı ıslak alanda toplanır; ıslak şeridi çizmek sahibe doğru bir şey anlatır mı? *13.2, v2.*
3. Menengiç, buttum ve P. vera anacında kök derinliği ve yayılışı belirgin olarak farklı mı; anaç bilinmeden tek kural savunulabilir mi? *13.1 genel ilke.*

### 13.11 Bahçe sahibi ajanının cevapları (5 Aralık 2026)

13.9'daki sorular bahçe sahibi ajanına (`.claude/agents/bahce-sahibi.md`) soruldu; ajan bu bölümü okuyarak cevapladı. İşletme talimatı: ajanların cevabı nihai kabul edilir. Cevaplar yöre için verilen, çok anlatılan bilgilerdir; ölçüm değildir.

| # | Cevap | Etkisi |
| --- | --- | --- |
| 1 | Kıraçta söküm: kalın köklerin çoğu yana, üst 30–60 cm'de; sıra arasına, komşuya doğru gövdeden 4–6 m öteye kadar kök çıkar. Yerinde aşılı menengiç ya da buttum anaçlı yaşlı ağaçta kazık kök belirgin; söküm 1–1,5 m'de kesildiği için ucu görülmez | `upper_radius_factor` 1,5 ve `upper_depth_max_m` 0,6 ile uyumlu; değişiklik yok |
| 2 | Kuyucular 3–4 m'de kök çıktığını anlatır (ikinci el). Çatlaklı kireç taşında kök çatlaktan iner, çatlaksız sert tabakanın üstünde yayılır; tabaka 30 cm'de de 2 m'de de başlayabilir | `deep_depth_max_m` 2,0 kalır (sayı gösterilmez); "daha derine de, daha sığa da gidebilir" cümlesi korunur |
| 3 | Damlada çoğunlukla sıra başına tek hat, gövdeden 30–60 cm; sonradan ikinci hat çekilen yaşlı ağaçta 1–1,5 m. Islak şeridin dışında da ince kök var (kışın yağmurla çalışır) | Islak şerit v1'e girmez (13.2); v2 için `irrigation_method` ve lateral düzeni önerisi (13.8/2) geçerli |
| 4 | Gübre kış sonunda taç izdüşümüne 20–30 cm derin çember ya da çukurla (yetişkinde gövdeden 1–2 m), ya da sıra arasına serpip pullukla; gövde dibine çanak usulü de var. Sürümde 15–25 cm'de, gövdeden 1,5–2 m'de parmak kalınlığına kadar kök çıkar | Pratik not doğru yönde; "geniş bant" ifadesi (aşağıda) |
| 5 | Eğimde fark görülmedi; setli yamaçta kök set dolgusuna dolar | Asimetri yok (13.5) kararı kalır |

**İtirazlar ve kararlar:**
1. *Sonradan damlaya geçen yaşlı ağaç ve can suyu alan "sulu" bahçe:* kök kıraç döneminden kalma geniştir; `irrigated` kuralı dar kalabilir. Karar: sayılar değişmez (gösterilmiyor), sulu pratik nota "sonradan sulamaya geçen eski ağaçlarda kökler kıraçtaki gibi geniş kalabilir" eklendi (13.6). Sonraki sürümde (`root-zone-v3`) `irrigation_method` ile birlikte ele alınır (`root-zone-v2` tür sürümüdür, 13.13).
2. *Kıraç notunda "gübre ve su":* kıraca su verilmez. Karar: kıraç ve bilinmeyen notunda yalnız "gübre" (13.6).
3. *"Taç kenarının çevresindeki bant" ince halka gibi okunur.* Karar: "taç kenarının içinden dışına uzanan geniş bir bant" (13.6); sayı yok.
4. *Düz 2,5 m'lik toprak bloğu kıraçta "altım 2,5 m toprak" izlenimi verir.* Karar: bloğun alt yarısı aşağı doğru solarak kaybolur, alt kenar çizilmez; "Toprak görseldir." yazısı kalır (13.4, 13.6).
5. *Anaç:* sahip anacını bilir; metindeki "anaca göre değişir" yeterli. Değişiklik yok.

### 13.12 Okunurluk revizyonu (5 Aralık 2026, ürün sahibinin geri bildirimi)

**Geri bildirim:** Ürün sahibi demoda çizime bakıp "sahip bu resimden ne anlamalı?" diye sordu. Haklıydı. 13.4'e göre yapılan gösterim başarısız oldu: üst katman en çok %30, derin katman en çok %15 örtücülükte ve son %30'u bulanık bir hacim olarak kesitin içinde soluk beyaz bir sis ya da parlama gibi görünüyordu, şekli seçilmiyordu; büyük koyu kahverengi bloğun üstünde ağaç küçük kalıyordu; bloğun üstündeki benekli zemin noktaları gürültü gibi okunuyordu; resimde çizimi ağaca bağlayan bir şey yoktu; asıl mesaj "Bu nedir?" panelinin arkasındaydı. Sahip hacmin ne olduğunu anlayamadı.

**Tek mesaj (genel ilke, değişmedi):** Ağacı besleyen ince köklerin çoğu taç kenarının altında ve toprağın üst kısmındadır, gövde dibinde değil; gövdenin yakınında birkaç kök derine iner. Sahip bunu paneli okumadan, üç saniyede anlamalıdır.

**Karar (yalnız gösterim; 13.4'ün saydamlık, bulanık kenar ve blok yarıçapı maddelerinin yerini alır):**
- **Boyutlar ve kural aynı:** R1, D1, R2, D2 ve 13.1–13.3'teki biçim kuralı değişmez. Yöntem adı `root-zone-v1` kalır; ölçüm değil çizim kuralıdır.
- **Sis yerine kesit:** kesik çeyreğin içindeki hacim kaldırıldı. Kök bölgesi toprak bloğunun kameraya bakan iki dikey kesit yüzüne boyanır; biçim aynıdır (r: yüz boyunca gövdeden yatay uzaklık, d: yerel zemin yüzeyinin altındaki derinlik; derin katman gövdedeki zeminin altından ölçülür).
- **Yeni örtücülük:** üst katman en çok **%85**, derin katman en çok **%80** (ilk sürümde %45, sonra %60; ekran görüntüsünde derin çizgiler seçilmiyordu, küçük ağaçta daha da soluktu); dış kenarda son **%15** (`edge_fade_fraction = 0,15`) sıfıra iner. Kontur çizgisi yine yok.
- **Kök dokusu:** dolgu sis değil, kök gibi okunan ince, dalgalı, dallanan, ucu incelen krem (`#f1ead8`) çizgilerdir; gölgelendiricide gürültüden üretilir (belirleyici, doku dosyası yok). Üst katmanda çizgiler çoğunlukla yana uzanır; derin katmanda üst banttan seyrek ama açıkça görünür, daha kalın (ekranda en az ~1,2 px), uzun ve kesintisiz, aşağı doğru, birkaç kısa yan dallıdır. Çizgilerin arası katmanın örtücülüğünün küçük bir payıyla (%22) hafifçe boyanır; bant tek bir bölge olarak okunur. Toprakla karşıtlık için çizgiler aradaki kremden daha parlaktır (`#fffaf0`), üst bantta biraz kalındır; kesit yüzlerinin toprağı duvarlardan biraz koyudur (×0,86; üst yüz ve toprak rengi değişmez). Bloğun solduğu alt yarıda da çizgiler kendi renginde kalır.
- **Ölçülmüş taç kenarı:** toprak açıkken ölçülmüş taç çapı zemine kesikli sarı çember olarak, her kesit yüzüne de taç yarıçapında zeminden D1 derinliğine inen kesikli sarı dikey çizgi olarak çizilir (LiDAR çizgilerinin rengi). Göz emici kök bandının taç kenarının altında durduğunu görür. Yalnız kök bölgesi taç çapından çizildiğinde (kaynak "taç"); boydan çizildiğinde sarı çizgi yoktur. Kış ziyaretinde kök bölgesi 18 aylık yedek taçtan (yapraklı mevsimin taranması) çizildiyse sarı çizgiler de o taçtır.
- **Tacın ölçü çizgileri toprak açıkken gizlenir:** ağaç boyu çizgisi, düz taç çapı halkası ve kesikli taç tabanı toprak açıkken çizilmez; altlarındaki "Sarı çizgiler bu denetimin LiDAR ölçüleridir..." cümlesi de kalkar (kesikli sarıyı açıklama maddesi anlatır). Toprak kapanınca ikisi de geri gelir. Gerekçe: alçak yandan bakışta düz halka kenarından görülür ve tacın içinden geçen yersiz bir yatay sarı çizgi gibi okunur; kış ziyaretinde de ziyaretin kendi taç halkası, kök bölgesinin kullandığı yedek taçtan farklı bir taç gösterebilir. Kesikli taç kenarı başka bir ziyaretin taç ölçüsündense açıklama maddesi "Taç kenarı (<tarih> taramasında ölçüldü)" olur; tarih sabit etiketteki ekle aynı biçimdedir.
- **Sahnede sözcükler, sayı yok:** üç kısa etiket 3D noktalara bağlıdır ve kamerayla yer değiştirir: "Emici kökler" (üst bantta, yaklaşık r = 0,7·R1, d = D1/2, ortalı); "Seyrek derin kökler" (derin katmanın yanında: yüz boyunca R2'nin hemen dışında, r = R2 + 0,1 m, D1 ile D2'nin ortasındaki derinlikte; etiketten derin çizgilere 1 piksellik, %70 beyaz kısa bir gösterge çizgisi iner ve o derinlikte derin katmanın tam çizildiği kısmın ortasında biter; etiket çizgisi olmayan yere konmaz); "Taç kenarı" (kesikli dikey çizginin üst ucunun hemen dışında, bloğun dış kenarına doğru, r = taç yarıçapı + 0,08 m; çizginin üstüne binmez; yalnız çizgi varken). Nokta ekran dışındaysa, yüz kameraya dönük değilse (ör. yukarıdan bakış) ya da etiket bir başkasının üstüne binecekse gizlenir. Dar görüntüleyicide (tuval 480 pikselden dar) yalnız "Emici kökler" daha küçük yazıyla (11 px, dar iç boşluk) görünür; ötekileri görüntünün altındaki açıklama taşır. Etiket boyutları her karede değil, metin ya da boyut değişince bir kez ölçülür. Ekran okuyucudan gizlidir; metni sabit etiket ve aşağıdaki cümle taşır. 13.4'teki "sayı yok" kuralı geçerlidir.
- **Oran ve toprak:** toprak açıkken bloğun yatay yarıçapı R1 + 0,6 m, derinliği **D2 + 0,6 m, en az 1,2 m**'dir (ilk sürümde sabit 2,5 m; çizimin altında büyük, boş bir kahverengi solma kalıyordu); kök bölgesi çizilmediğinde (`none`) derinlik 2,5 m kalır. Toprak açıkken bağlam noktalarının hepsi gizlenir (bloğun içindekiler benek gibi okunuyordu; pürüzsüz ölçülmüş zemin onların yerini tutar), bloğun dışındaki zemin de gizlenir. Toprak rengi daha açık ve sıcaktır (`#8b6a4b`), yine tek renktir, aşağı doğru biraz koyulaşır ve alt yarıda solarak kaybolur (13.11/4). Bloğun üstündeki zemin pürüzsüz çizilir (renk yumuşatılır ve soldurulur, benek yok). Kamera düğmeye basılınca **20°** yüksekliğe, yandan bakışa iner (ilk sürümde 12°; 20°'de bloğun üstündeki taç kenarı çemberi elips olarak okunur, kesit yüzleri görünür kalır); yönü korunur, gövde eksenine bakar, ağacı ve bloğun derinliğinin %80'ini birlikte çerçeveler. Yakınlaştırma sınırı geri çekilmenin bittiği yere göre konur; hedef toprak kapalıyken de izin verilen aralıkta kalır, toprağı kapatmak kamerayı oynatmaz.
- **Mesaj görünür:** toprak açıkken görüntünün altında tek cümle durur: "Ağacı besleyen ince köklerin çoğu taç kenarının altında ve toprağın üst kısmındadır; gövde dibinde değil." Altında iki maddelik açıklama: krem kök dokusu "Kök bölgesi (şematik, ölçülmedi)" ve kesikli sarı "Taç kenarı (ölçüldü)" (ikincisi yalnız sarı çizgi varken). Sabit köşe etiketi, "Toprak görseldir.", "Bu nedir?" paneli ve pratik notlar değişmedi.

**Gerekçe:** Soluk ve bulanık hacim belirsizliği anlatmak isterken mesajı da sildi; sahip şekil göremeyince "bu ne?" diye sordu. Kesit yüzü bir toprak kesiti gibi okunur, kök dokusu "burada kök var" der; yoğunluk ve geniş, sığ bant mesajı taşır. Belirsizlik artık sabit etiket, "şematik, ölçülmedi" açıklaması, sayının olmaması ve yumuşak kenarla anlatılır. Sarı çizgi ölçülmüş tek şeyi (taç) çizimle ilişkilendirir; çizginin kendisi kök bölgesinin sınırı değildir.

**Güven:** orta (görsel tasarım; sahiplerle denenmeli). **Gerçek uzmana soru:** Yok.

**Kaynaklar:** Allen, R. G., Pereira, L. S., Raes, D., Smith, M. (1998), *Crop evapotranspiration*, FAO Irrigation and Drainage Paper 56, Tablo 22 (Antep fıstığı: en büyük etkili kök derinliği 1,0–1,5 m, p 0,40). Özmen, S., Kanber, R., Steduto, P., Ünlü, M., Aydın, Y., Diker, K. (2015), "Distribution of water loss via evapotranspiration in a pistachio tree orchard under drip irrigation and non-irrigation conditions", *Soil & Water Research* 10(1): 56–63 (Gaziantep, Antepfıstığı Araştırma Enstitüsü; damlada ET 518 mm ve en çok 60–80 cm, sulanmayanda 220 mm ve en çok 20–40 cm; sulanmayanda ızgaranın dış köşelerinde daha yüksek; yalnız özeti okundu). UC ANR yayım sunumu, fıstık sulaması (ıslatılan alan genç ağaçta %30, yetişkinde %60; yılı doğrulanmadı). Goldhamer (2005), fıstık kökünün 2,5 m'ye inmesi (ikinci elden; aslı görülmedi). İran, Horasan Feyzabad istasyonu çalışması (toprak altı damlada kök 60–140 cm, karıkta ~50 cm; yalnız özet, yazar ve yıl doğrulanmadı). YÖK Açık Bilim, "Farklı antepfıstığı anaçlarında kök gelişimi üzerine araştırmalar" (tez özeti; P. terebinthus'ta kazık kök gelişimi daha iyi). Ankara Üniversitesi Açık Ders, Antep fıstığının toprak ve iklim istekleri (kök büyüme gücü yüksek, üst toprak kuraklığı önemsiz). Kaynaksız: kıraç yarıçap katsayısı 1,5, boydan taç katsayısı 1,0, 4 m'lik tam boy eşiği, sınır değerleri, görsel kurallar.

### 13.13 Tür bazında kök bölgesi: `root-zone-v2` (kalibre edilmedi; insan ziraat mühendisi onaylamadı)

**Tarih:** 6 Aralık 2026 · **Durum:** Uzman ajan kararı; bir ziraat mühendisi tarafından doğrulanmadı, saha verisiyle **kalibre edilmedi; insan ziraat mühendisi onaylamadı**. Uygulandı (PR #263; [3d-dunya.md](3d-dunya.md) §13). · **Dayanak:** 13.1–13.12; `public.fruit_species` (14 kod); `apps/web/src/lib/species.ts` (`effectiveSpecies`, `SPECIES_NAMES`); ürün sahibinin isteği: fıstık dışındaki 12 tanımlı türe kural, `diger` ve tanınmayan her koda ortalama bir meyve ağacı kuralı.

**Ne değişir, ne değişmez.**
- Değişen: 13.2'deki parametreler türe bağlanır; etiketin ikinci satırı türü taşır; açıklama ve pratik not türe göre yazılır (13.13.8).
- Değişmeyen: iki katmanlı biçim (13.1), 13.2'deki formül, alt sınırlar (`min_deep_depth_m = 0,6`, `min_upper_depth_m = 0,3`, `min_upper_radius_m = 0,5`, `min_deep_radius_m = 0,3`), eksik ölçü kuralları (13.3: taç yoksa boydan, ikisi de yoksa çizme, 18 aylık yedek taç, Kuru ve Yok sınıfında çizme, `crown_valid_range_m` 0,3–12 m, `height_valid_range_m` 0,5–10 m, `height_to_crown_factor` 1,0), eğim kuralları (13.5), gösterim (13.12), yasaklar (13.7) ve "yalnız gösterim, hiçbir işe girdi değil" ilkesi.
- Antep fıstığının çizimi **birebir aynı** kalır; yalnız etiketteki sürüm adı `root-zone-v2 · Antep fıstığı` olur.
- Kökü yine hiçbir türde ölçmüyoruz. Diğer türler için elimizde fıstıktan da az bilgi var: Gaziantep'e özgü bir ölçüm yok, anaç yok. Bu yüzden v2'nin tür satırları v1'in fıstık satırından daha düşük güvenlidir.

#### 13.13.1 Biçim ve formül

**Öneri: Kabul.** 13.1'deki iki katman ve 13.2'deki formül bütün türlerde aynen kullanılır:

```
s  = min(1, c / full_size_crown_m)
D2 = clamp(deep_depth_max_m * s,               min_deep_depth_m,   deep_depth_max_m)
D1 = clamp(min(upper_depth_max_m, 0.5 * D2),   min_upper_depth_m,  upper_depth_max_m)
R1 = clamp(upper_radius_factor * r_c,          min_upper_radius_m, max_upper_radius_m)
R2 = min(clamp(deep_radius_factor * r_c,       min_deep_radius_m,  max_deep_radius_m), R1)
```

Türden okunanlar: `full_size_crown_m`, sulama satırına göre `upper_radius_factor`, `upper_depth_max_m`, `deep_radius_factor`, `deep_depth_max_m`, ve türün `max_upper_radius_m`, `max_deep_radius_m`. `max_deep_depth_m` formüle girmez; türün iki `deep_depth_max_m` değerinden büyüğüdür ve testte "D2 bu sınırı geçmez" denetimi içindir.

**Gerekçe:** Bütün bu türlerde mesaj aynıdır: ince köklerin çoğu üstte ve taç kenarının altında, birkaç kök gövdeye yakın derine iner. Türler arasındaki fark bu biçimin oranlarındadır, biçimin kendisinde değil. Türe göre ayrı şekil (örneğin turunçgile tek yassı disk) sahibe yeni bir bilgi vermez, kodu ve sınamayı çoğaltır. Tablodaki her satırda `deep_depth_max_m ≥ 2 × upper_depth_max_m` tutuldu; böylece tam boy ağaçta `D1` her türde kendi en çoğuna ulaşır.

**Güven:** **yüksek** (biçimi korumak); türlerin oranları için aşağıdaki tabloya bakın.

**Gerçek uzmana soru:** Listedeki türlerden herhangi birinde kökün "geniş, sığ bant ve gövdeye yakın birkaç derin kök" biçimine hiç uymadığını düşünüyor musunuz?

#### 13.13.2 Tür çözümü ve sürüm

**Öneri:**
- Kullanılacak tür, uygulamanın her yerde kullandığı etkin türdür: ağacın `tree.species`'i, yoksa parselin türü, o da yoksa `antep_fistigi` (`effectiveSpecies`; türden önceki satırlar pilotundur).
- Etkin tür tablodaki 14 koddan biri değilse (yeni eklenmiş ya da tanınmayan bir kod) **`diger` satırı** kullanılır ve etiket "genel meyve ağacı" der.
- Sulama satırı parselin `irrigation`'ından seçilir: `rainfed` → kıraç satırı, `irrigated` → sulu satırı, `unknown` (ya da boş) → türün `unknown_irrigation_as` değerindeki satır. Bilinmeyen sulamada etiketin "· sulama bilinmiyor" eki v1'deki gibi kalır.
- Yöntem adı `root-zone-v2`. v1 sabitleri kodda ayrı tutulmaz; v2'nin fıstık satırı onlarla aynıdır.

**Gerekçe:** Türü ağaçtan almak, parselde karışık dikilmiş ağaçlarda (fıstık parselinde birkaç zeytin ya da badem sık görülür) doğru çizimi verir. Tanınmayan kodda çizmemek yerine genel kural kullanmak ürün sahibinin isteğidir ve bu kuralın etiketi "genel" olduğunu açıkça söyler.

**Güven:** **yüksek**.

**Gerçek uzmana soru:** Yok.

#### 13.13.3 Parametre tablosu

**Öneri:** Kod bu tabloyu sabit olarak okur. *Kalibre edilmedi; insan ziraat mühendisi onaylamadı.*

Kısaltmalar: `full` = `full_size_crown_m`; `unk` = `unknown_irrigation_as`; kıraç ve sulu sütunlarında sırayla `upper_radius_factor` (fu), `upper_depth_max_m` (ud), `deep_radius_factor` (fd), `deep_depth_max_m` (dd); `maxR1` = `max_upper_radius_m`, `maxR2` = `max_deep_radius_m`, `maxD2` = `max_deep_depth_m`. Uzunluklar m, katsayılar taç yarıçapının katı.

| Kod | Grup | full | unk | Kıraç fu | Kıraç ud | Kıraç fd | Kıraç dd | Sulu fu | Sulu ud | Sulu fd | Sulu dd | maxR1 | maxR2 | maxD2 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `antep_fistigi` | fıstık (v1) | 4,0 | `rainfed` | 1,5 | 0,6 | 1,0 | 2,0 | 1,0 | 0,75 | 0,6 | 1,5 | 6,0 | 4,0 | 2,0 |
| `zeytin` | zeytin | 5,0 | `rainfed` | 1,5 | 0,6 | 0,8 | 1,8 | 1,0 | 0,6 | 0,6 | 1,4 | 6,0 | 4,0 | 1,8 |
| `mandalina` | turunçgil | 4,0 | `irrigated` | 1,2 | 0,6 | 0,6 | 1,4 | 1,0 | 0,5 | 0,5 | 1,2 | 5,0 | 3,0 | 1,4 |
| `portakal` | turunçgil | 4,0 | `irrigated` | 1,2 | 0,6 | 0,6 | 1,4 | 1,0 | 0,5 | 0,5 | 1,2 | 5,0 | 3,0 | 1,4 |
| `limon` | turunçgil | 4,0 | `irrigated` | 1,2 | 0,6 | 0,6 | 1,4 | 1,0 | 0,5 | 0,5 | 1,2 | 5,0 | 3,0 | 1,4 |
| `greyfurt` | turunçgil | 4,0 | `irrigated` | 1,2 | 0,6 | 0,6 | 1,4 | 1,0 | 0,5 | 0,5 | 1,2 | 5,0 | 3,0 | 1,4 |
| `nar` | nar | 3,0 | `irrigated` | 1,4 | 0,6 | 0,8 | 1,5 | 1,0 | 0,6 | 0,6 | 1,2 | 4,0 | 2,5 | 1,5 |
| `incir` | incir | 5,0 | `irrigated` | 1,5 | 0,6 | 0,8 | 1,6 | 1,0 | 0,6 | 0,6 | 1,2 | 6,0 | 4,0 | 1,6 |
| `kayisi` | sert çekirdekli | 5,0 | `rainfed` | 1,4 | 0,6 | 0,8 | 1,8 | 1,0 | 0,6 | 0,6 | 1,4 | 6,0 | 4,0 | 1,8 |
| `kiraz` | sert çekirdekli | 5,0 | `irrigated` | 1,4 | 0,6 | 0,8 | 1,8 | 1,0 | 0,6 | 0,6 | 1,4 | 6,0 | 4,0 | 1,8 |
| `elma` | elma | 4,0 | `irrigated` | 1,3 | 0,6 | 0,7 | 1,6 | 1,0 | 0,6 | 0,5 | 1,2 | 5,0 | 3,0 | 1,6 |
| `badem` | badem | 5,0 | `rainfed` | 1,5 | 0,6 | 1,0 | 2,0 | 1,0 | 0,7 | 0,6 | 1,6 | 6,0 | 4,0 | 2,0 |
| `ceviz` | ceviz | 8,0 | `irrigated` | 1,4 | 0,75 | 1,0 | 2,5 | 1,0 | 0,75 | 0,6 | 2,2 | 8,0 | 5,0 | 2,5 |
| `diger` ve tanınmayan kod | genel meyve ağacı | 4,0 | `irrigated` | 1,4 | 0,6 | 0,8 | 1,6 | 1,0 | 0,6 | 0,6 | 1,3 | 6,0 | 4,0 | 1,6 |

Sınırlar (13.3'ün türe göre hali): `R1` 0,5 m ile türün `maxR1`'i arasında; `R2` 0,3 m ile türün `maxR2`'si arasında ve `R2 ≤ R1`; `D1` 0,3 m ile satırın `ud`'si arasında (en çok 0,75 m); `D2` 0,6 m ile satırın `dd`'si arasında (en çok türün `maxD2`'si). v1'in genel sınırlarını (R1 ≤ 6,0, R2 ≤ 4,0, D2 ≤ 2,0) yalnız ceviz aşar; turunçgil, nar ve elma onların içinde kalır.

**Gerekçe (grup grup):**
- *Fıstık:* v1, 13.2 ve 13.11; değişmedi.
- *Zeytin:* FAO-56 Tablo 22 zeytinde (taç örtüsü %40–60) en büyük etkili kök derinliğini 1,2–1,7 m verir; sulu satırın 1,4 m'si aralığın ortası. Kıraçta derin katman 1,8 m: fıstıktan biraz sığ, çünkü zeytin kökü genelde daha saçaklı ve yüzeye yakındır, ama kıraç kireçli topraklarda çatlaktan inebilir. Endülüs'te kumlu tın ve killi tın toprakta yapılan çalışmada (Fernández ve diğ., 1991) damla kurulunca yetişkin ağacın köklerinin damlatıcı yakınındaki ıslak bölgede toplandığı, altta yaklaşık 0,8 m'de sert kireçli tabaka olan killi toprakta kökün daha geniş bir hacme yayıldığı bildirilir. Aynı ekibin minirizotron çalışmasına göre (ikinci elden; başlık ve dergi doğrulanmadı) kıraçta kök gövdeden uzakta da büyür, damlada ıslak alanda kalır. Kıraç yarıçap 1,5 ve sulu 1,0 bu yüzden fıstıkla aynı. Taç yetişkin zeytinde fıstıktan biraz geniş olduğu için `full` 5,0.
- *Turunçgiller (mandalina, portakal, limon, greyfurt):* FAO-56 Tablo 22 turunçgilde etkili kök derinliğini taç örtüsüne göre 0,8–1,1 m (%20), 1,1–1,5 m (%50), 1,2–1,5 m (%70) verir; sulu satırın 1,2 m'si bu aralıkların ortası. Turunçgil yayım kaynaklarında saçak köklerin büyük kısmının sulanan alanda ve üst toprakta toplandığı yazar (UF/IFAS yayımları; yalnız arama özeti görüldü, sayılar doğrulanmadı); bu yüzden sulu üst katman 0,5 m, öbür türlerden ince, derin yarıçap 0,5. Türkiye'de turunçgil bahçeleri neredeyse hep sulanır; kıraç satırı yalnız kayıt hatası ya da sulaması kesilmiş bahçe içindir ve sulu satırdan biraz geniş ve derindir (1,2 ve 1,4 m), fıstıktaki kadar değil. `maxR1` 5,0 ve `maxR2` 3,0, turunçgilin yaygın 4–6 m dikim aralığına göredir. Dört tür tek satırda: mandalina daha küçük taçlıdır ama `R1` zaten taçla ölçeklenir; derinlik ölçeği (`full` 4,0) için türler arasında ayrım yapacak bir bilgimiz yok.
- *Nar:* FAO-56 Tablo 22'de nar yok. Nar çalı-ağaç biçimli, saçak köklü, taç yetişkinde 3–4 m'dir; sulu satır turunçgile yakın ama biraz daha kalın üst katmanla (0,6 m), kıraç satırı kuraklığa dayanıklılığı nedeniyle biraz daha geniş ve derin (1,4 ve 1,5 m). `full` 3,0, `maxR1` 4,0 ve `maxR2` 2,5, küçük taça ve sık dikime göre. Hiçbir sayının kaynağı yok.
- *İncir:* FAO-56 Tablo 22'de incir yok. Yayım ve bahçecilik kaynakları incir kökünü saçaklı, yüzeye yakın ve taç kenarının epey dışına yayılan diye tarif eder; sayılar kaynaktan kaynağa çok farklı ve çoğu güvenilir değil (doğrulanmadı). Aydın'ın incir bahçelerinin çoğu kıraçtır; Gaziantep'te ise incir bahçesi pek yoktur, ev önünde, bağda ya da kuyu kenarında ara ara su gören tek ağaçtır (13.13.13/1). Bu yüzden kıraç yarıçap fıstıkla aynı (1,5), derinlik daha sığ (1,6 m); sulu satır turunçgilden biraz derin (1,2 m, üst 0,6 m). Kaynaksız.
- *Sert çekirdekliler (kayısı, kiraz):* FAO-56 Tablo 22 kayısı, şeftali ve sert çekirdeklilerde de elma, kiraz ve armutta da 1,0–2,0 m verir. Sulu satırın 1,4 m'si aralığın ortasına yakın; kıraçta 1,8 m. Türkiye'de kayısıda yaygın anaç zerdali (çöğür), kirazda idris (*P. mahaleb*); ikisi de güçlü ve görece derin köklüdür, kıraç satırı bu anaçlara göredir. Bodur kiraz anaçları (Gisela gibi) çok daha sığ ve dardır; anacı bilmediğimiz için yaygın güçlü anacı çiziyoruz (13.13.4). İki tür aynı sayılarla, yalnız `unk` farklı (13.13.5).
- *Elma:* FAO-56 aralığı aynı (1,0–2,0 m), ama Türkiye'de yeni elma bahçelerinin çoğu bodur ve yarı bodur anaçlıdır (M9, MM106); bu anaçlarda kök belirgin olarak sığ ve dardır. Bu yüzden elma sert çekirdeklilerden sığ: sulu 1,2 m ve derin yarıçap 0,5, kıraç 1,6 m. `maxR1` 5,0 ve `maxR2` 3,0, sık dikime göre. Yaşlı, çöğür anaçlı ağacı dar çizer; metin "anaca göre çok değişir" der.
- *Badem:* FAO-56 aralığı 1,0–2,0 m. Badem kuraklığa en dayanıklı meyve ağaçlarındandır; Türkiye'de geleneksel bahçeler kıraçta, çöğür anaçlıdır ve derin köklüdür. Kıraç satırı fıstıkla aynı (1,5 / 0,6 / 1,0 / 2,0). Sulu satırda yeni bahçelerin güçlü anaçlarına (GF677 gibi şeftali-badem melezleri) göre fıstıktan biraz derin (1,6 m) ve kalın üst katman (0,7 m).
- *Ceviz:* FAO-56 Tablo 22 ceviz bahçesinde 1,7–2,4 m verir, listedeki en derin meyve ağacı. Sulu satırın 2,2 m'si aralığın üst kısmı, kıraçta 2,5 m. Ceviz büyük taçlıdır (yetişkinde 8–12 m), dikim aralığı 8–12 m; bu yüzden `full` 8,0, `maxR1` 8,0, `maxR2` 5,0, `maxD2` 2,5: v1'in genel sınırlarını aşan tek tür. Kıraç yarıçap 1,4 (1,5 değil), çünkü taç zaten çok geniş ve `R1` sınıra çabuk varır. Bu genişlemenin bedeli: toprak bloğu en büyük cevizde R1 + 0,6 = 8,6 m yarıçap ve D2 + 0,6 = 3,1 m derinlik olur (13.12'deki kurala göre); tek ağaç görünümünde büyük ama tutarlı.
- *`diger` (genel meyve ağacı):* her parametre, tablodaki türlerin aşağı yukarı ortası. Kıraç: fu 1,4 (gruplarda ve türlerde ortanca), ud 0,6 (ortanca), fd 0,8 (ortanca), dd 1,6 (türlerin ortancası; grupların ortancası 1,8). Sulu: fu 1,0 (bütün türlerde aynı), ud 0,6, fd 0,6 (ortanca), dd 1,3 (türlerin ortancası 1,2 ile grupların ortancası 1,4 arası). `full` 4,0 (türlerin ortancası). `maxR1` 6,0, `maxR2` 4,0: v1'in genel sınırları. Amaç, listede olmayan erik, şeftali, armut, ayva, dut gibi bir ağaçta ne fazla derin ne fazla sığ bir resim çizmek; ceviz gibi uç türler ortalamayı çekmesin diye ortalama değil ortanca alındı.

**Güven:**

| Kod | Güven | Neden |
| --- | --- | --- |
| `antep_fistigi` | v1'deki gibi (13.2) | Değişmedi |
| `zeytin` | **orta** (sulu derinlik ve yarıçaplar); **düşük–orta** (kıraç 1,8 m) | FAO-56 aralığı ve kök dağılımı çalışması var; Gaziantep'te ölçüm yok |
| turunçgil (4 kod) | **orta** (sulu satır); **düşük** (kıraç satırı) | FAO-56 ve yayım bilgisi sulu satırı destekler; kıraç satırı varsayımdır |
| `nar` | **düşük** | FAO-56 satırı yok, kaynak bulunamadı |
| `incir` | **düşük** | FAO-56 satırı yok, kaynaklar tutarsız |
| `kayisi`, `kiraz` | **orta** (sulu derinlik); **düşük** (kıraç satırı, yarıçaplar) | FAO-56 aralığı geniş (1,0–2,0 m); anaç bilinmiyor |
| `elma` | **düşük–orta** | FAO-56 aralığı var ama anaç (bodur ya da güçlü) kökü iki katına kadar değiştirir |
| `badem` | **orta** (kıraç); **düşük–orta** (sulu) | FAO-56 aralığı ve kıraçta derin kök genel bilgisi |
| `ceviz` | **orta** (sulu derinlik 2,2 m); **düşük** (kıraç 2,5 m, `maxR1` 8,0, `maxR2` 5,0) | FAO-56 aralığı var; büyük taç sınırları kaynaksız |
| `diger` | **düşük** (tanımı gereği) | Ortanca bir kural; hiçbir türün gerçek kökü değil |
| `unknown_irrigation_as` | **yüksek** (`ceviz`); **orta** (`antep_fistigi`, `zeytin`, `badem`, turunçgil, `elma`, `kiraz`, `nar`, `incir`); **düşük** (`kayisi`, `diger`) | 13.13.5, 13.13.13 |

**Gerçek uzmana soru:** Tablodaki türlerden hangisinin derinliği ya da yayılışı yöre topraklarında açıkça yanlış duruyor? Özellikle: kıraç zeytinin 1,8 m ve kıraç incirin 1,6 m derin katmanı; bodur anaçlı elmada 1,2 m'nin bile fazla olup olmadığı.

#### 13.13.4 Anaç

**Öneri:** Anaç bilgisi yok; v2 ona göre çizmez. Her türde Türkiye'de yaygın anaç varsayılır: turunçgilde turunç ya da sitranj (orta güçlü), kayısıda zerdali çöğürü, kirazda idris (*P. mahaleb*), elmada yarı bodur (MM106'ya yakın; sulu satır bodura doğru sığ tutuldu), bademde kıraçta çöğür, sulu bahçede güçlü melez anaç. Açıklamaya anaç cümlesi eklenir (tam metinler 13.13.8 sonundaki listede):
- Turunçgil (4 kod): "Bu türde kökün derinliği ve genişliği ağacın anacına göre çok değişir; çizim yaygın kullanılan bir anaca göredir."
- Elma ve kiraz: aynı cümle, sonunda "(bodur anaçta kökler çok daha sığ ve dardır)".
- Ceviz, badem ve kayısı: "Ağaç aşılıysa kökün derinliği ve genişliği anaca göre çok değişir." *(13.13.13/5: yörede kayısı ve ceviz çoğu zaman aşısız ya da tohumdandır.)*

Anacın adı hiçbir metinde geçmez (13.7/5).

**Gerekçe:** Bu türlerde anaç kök derinliğini ve yayılışını iki katına kadar değiştirebilir (bodur elma anacında ağacın desteğe bağlanması bunun için gerekir). Anaca göre ayrı satır anaç bilgisi olmadan bir şey katmaz; yanlış anaçla "kesin" bir resim vermektense yaygın anacı çizip belirsizliği metinde söylemek daha dürüsttür. Cevizde, kayısıda ve köy bademinde ağaç çoğu zaman tohumdandır (aşısız); "çizim yaygın kullanılan bir anaca göredir" demek orada yanlış olur, bu yüzden bu üç türde cümle koşulludur ("aşılıysa"). Yörede ticari kiraz ve elma bahçesi ve bodur anaç görülmedi (13.13.13/5); bodur eki yine kalır, çünkü sistem Türkiye'nin her yerindeki bahçelere açıktır. Fıstıkta 13.11/5'teki karar (sahip anacını bilir, "anaca göre değişir" yeterli) aynen geçerli; fıstık metni değişmez. Sahip "anacım bodur" derse bugün yapılacak bir şey yok; bu bir ağaç alanı (`rootstock`) gerektirir ve şema kararıdır (13.13.10/2).

**Güven:** **orta** (anaç etkisinin büyüklüğü genel bilgi; yaygın anaç varsayımı yöreden yöreye değişir).

**Gerçek uzmana soru:** Tohumdan yetişmiş (aşısız) kayısı ve cevizde kök, aşılı ağaçtan belirgin olarak derin ve geniş mi?

#### 13.13.5 Sulaması bilinmeyen ağaç: `unknown_irrigation_as`

**Öneri:** 13.13.3'teki `unk` sütunu. Kısaca: fıstık, zeytin, kayısı, badem → `rainfed`; dört turunçgil, nar, incir, kiraz, elma, ceviz, `diger` → `irrigated`. *(Bahçe sahibi ajanının cevabıyla `incir` `rainfed`'den `irrigated`'a alındı; 13.13.13.)*

**Gerekçe:** v1'deki ilke aynen: bilinmeyen sulamada **en olası durum** çizilir, metin yine "sulama bilinmiyor" der.
- *`rainfed`:* fıstık, zeytin ve badem Gaziantep'te çoğunlukla kıraçtır; yeni dikimde damla artıyor (13.13.13/1). Kayısıda ticari bahçe azdır; eski ağaçlar bağ ve ev kenarında, kıraç ya da arada sulanır (13.13.13/2).
- *`irrigated`:* turunçgil, elma ve kiraz Türkiye'de ticari olarak hemen hep sulanır. Ceviz Gaziantep'te neredeyse hep sulu ya da su kenarındadır (13.13.13/2). Satılık nar (Nizip, Karkamış) suludur; köydeki eski nar kıraç ya da can suyuyla yaşar, ama çoğunluk suludur. İncirin Gaziantep'te bahçesi pek yoktur; ev önünde, bağda ya da kuyu kenarında ara ara su gören tek ağaçtır, bu yüzden sulu satırı daha olasıdır (Aydın'ın kıraç incir bahçeleri pilot bölgesinde yok). `diger`: listede olmayan meyve ağaçlarının (erik, şeftali, armut, ayva, dut) ticari bahçeleri çoğunlukla sulanır; kıraçta yetişen başlıca türler (fıstık, zeytin, badem, kayısı) zaten tabloda ayrı satırdadır.

**Güven:** ceviz: **yüksek**. Fıstık, zeytin, badem, turunçgil, elma, kiraz, nar, incir: **orta**. Kayısı, `diger`: **düşük** (kayısıda kıraç ve sulu ağaç yan yana; `diger` tanımı gereği).

**Gerçek uzmana soru:** Gaziantep'te kayısı ağaçlarının çoğu sulanıyor mu, kıraç mı?

#### 13.13.6 Örnekler

*Kalibre edilmedi; insan ziraat mühendisi onaylamadı.* Antep fıstığı için 13.2'deki örnekler geçerlidir. Değerler m; "(sınır)" türün `maxR1` ya da `maxR2`'sine dayandığını gösterir.

| Grup | Ağaç | Sulama | R1 | D1 | R2 | D2 |
| --- | --- | --- | --- | --- | --- | --- |
| zeytin | taç 1 m | kıraç | 0,75 | 0,3 | 0,4 | 0,6 |
| zeytin | taç 3 m | kıraç | 2,25 | 0,54 | 1,2 | 1,08 |
| zeytin | taç 6 m | kıraç | 4,5 | 0,6 | 2,4 | 1,8 |
| zeytin | taç 6 m | sulu | 3,0 | 0,6 | 1,8 | 1,4 |
| turunçgil | taç 1,5 m | sulu | 0,75 | 0,3 | 0,38 | 0,6 |
| turunçgil | taç 3 m | sulu | 1,5 | 0,45 | 0,75 | 0,9 |
| turunçgil | taç 5 m | sulu | 2,5 | 0,5 | 1,25 | 1,2 |
| turunçgil | taç 5 m | kıraç | 3,0 | 0,6 | 1,5 | 1,4 |
| nar | taç 1 m | sulu | 0,5 | 0,3 | 0,3 | 0,6 |
| nar | taç 3 m | sulu | 1,5 | 0,6 | 0,9 | 1,2 |
| nar | taç 3 m | kıraç | 2,1 | 0,6 | 1,2 | 1,5 |
| nar | taç 6 m | kıraç | 4,0 (sınır) | 0,6 | 2,4 | 1,5 |
| incir | taç 2 m | kıraç | 1,5 | 0,32 | 0,8 | 0,64 |
| incir | taç 5 m | kıraç | 3,75 | 0,6 | 2,0 | 1,6 |
| incir | taç 5 m | sulu | 2,5 | 0,6 | 1,5 | 1,2 |
| incir | taç 5 m | bilinmiyor (`unk` → sulu satırı) | 2,5 | 0,6 | 1,5 | 1,2 |
| incir | taç 8 m | kıraç | 6,0 (sınır) | 0,6 | 3,2 | 1,6 |
| sert çekirdekli | taç 2 m | sulu | 1,0 | 0,3 | 0,6 | 0,6 |
| sert çekirdekli | taç 5 m | sulu | 2,5 | 0,6 | 1,5 | 1,4 |
| sert çekirdekli | taç 5 m | kıraç | 3,5 | 0,6 | 2,0 | 1,8 |
| sert çekirdekli | taç 7 m | kıraç | 4,9 | 0,6 | 2,8 | 1,8 |
| kayısı | taç 5 m | bilinmiyor (`unk` → kıraç satırı) | 3,5 | 0,6 | 2,0 | 1,8 |
| kiraz | taç 5 m | bilinmiyor (`unk` → sulu satırı) | 2,5 | 0,6 | 1,5 | 1,4 |
| elma | taç 1,5 m | sulu | 0,75 | 0,3 | 0,38 | 0,6 |
| elma | taç 3 m | sulu | 1,5 | 0,45 | 0,75 | 0,9 |
| elma | taç 5 m | sulu | 2,5 | 0,6 | 1,25 | 1,2 |
| elma | taç 5 m | kıraç | 3,25 | 0,6 | 1,75 | 1,6 |
| badem | taç 2 m | kıraç | 1,5 | 0,4 | 1,0 | 0,8 |
| badem | taç 5 m | kıraç | 3,75 | 0,6 | 2,5 | 2,0 |
| badem | taç 5 m | sulu | 2,5 | 0,7 | 1,5 | 1,6 |
| ceviz | taç 3 m | sulu | 1,5 | 0,41 | 0,9 | 0,83 |
| ceviz | taç 8 m | sulu | 4,0 | 0,75 | 2,4 | 2,2 |
| ceviz | taç 12 m | sulu | 6,0 | 0,75 | 3,6 | 2,2 |
| ceviz | taç 12 m | kıraç | 8,0 (sınır) | 0,75 | 5,0 (sınır) | 2,5 |
| genel meyve ağacı | taç 1 m | sulu | 0,5 | 0,3 | 0,3 | 0,6 |
| genel meyve ağacı | taç 3 m | sulu | 1,5 | 0,49 | 0,9 | 0,98 |
| genel meyve ağacı | taç 5 m | sulu | 2,5 | 0,6 | 1,5 | 1,3 |
| genel meyve ağacı | taç 5 m | kıraç | 3,5 | 0,6 | 2,0 | 1,6 |

Bu tablo testlerde beklenen değer olarak kullanılabilir (iki ondalığa yuvarlandı; 0,375 → 0,38, 0,825 → 0,83, 0,4125 → 0,41, 0,4875 → 0,49, 0,975 → 0,98).

#### 13.13.7 Eksik ölçü ve uç durumlar (türe göre)

**Öneri: Kabul (13.3 aynen), iki not ile.**
1. `height_to_crown_factor` bütün türlerde 1,0 kalır. Bodur elma ve sık dikilmiş kirazda taç boydan dar, yaşlı zeytin ve incirde geniştir; ama boydan çizim zaten yalnız taç ölçüsü yoksa kullanılır ve etiket bunu söyler.
2. `crown_valid_range_m` 0,3–12 m ve `height_valid_range_m` 0,5–10 m bütün türlerde aynı kalır. Sonucu: 10 m'den uzun ve taç ölçüsü olmayan bir ceviz için kök bölgesi çizilmez; 12 m'den geniş taçlı ceviz de çizilmez. Bu nadirdir ve "ölçü yoksa çizme" ilkesine uyar.

**Gerekçe:** Türe göre boydan taç katsayısı ya da geçerli aralık, ölçmediğimiz bir şeye bir katman daha ekler; tek ağaç görünümünde taç ölçüsü yaygın durumdur.

**Güven:** **orta**.

**Gerçek uzmana soru:** Yok.

#### 13.13.8 Sahibe gösterilecek metinler (13.6'nın türe göre hali)

**Öneri:** 13.6'daki yapı, sıra ve "Toprak görseldir.", "Şekil taç ölçüsüyle birlikte değişir...", "Bu ağacın taç ölçüsü yok; kök bölgesi çizilmedi." metinleri ve 13.12'deki sahne etiketleri ve alt cümle değişmez. `<Tür>`, `SPECIES_NAMES`'teki adıdır (Zeytin, Mandalina, Portakal, Limon, Greyfurt, Nar, İncir, Kayısı, Kiraz, Elma, Ceviz, Badem).

**Etiket** (iki satır):

> **Kök bölgesi · şematik, ölçülmedi**
>
> root-zone-v2 · `<Tür adı>`

Fıstıkta `root-zone-v2 · Antep fıstığı`; `diger` ve tanınmayan kodda `root-zone-v2 · genel meyve ağacı`. Ek etiketler 13.6'daki gibi sona eklenir: "· taç ölçüsü yok, ağacın boyundan çizildi" · "· taç ölçüsü <tarih> taramasından" · "· sulama bilinmiyor".

**Açıklama** ("Bu nedir?"):

- *Antep fıstığı:* 13.6'daki metin, değişmeden.
- *Tanımlı diğer 12 tür:* 13.6'daki metinde "Fıstık ağaçlarında" yerine "`<Tür>` ağaçlarında" yazılır:
  > Bu şekil bir çizimdir, ölçüm değildir. `<Tür>` ağaçlarında köklerin genelde nerede yoğunlaştığını gösterir; bu ağacın kökleri ölçülmedi. Şeklin büyüklüğü yalnız ağacın taç genişliğinden ve bahçenizin sulu ya da kıraç oluşundan çizildi. Gerçek kökler toprağın derinliğine, taşa, anaca ve sulamaya göre bundan çok farklı olabilir; daha derine de, daha sığa da gidebilir.

  Bu paragrafın sonuna türe göre anaç cümlesi eklenir (13.13.4): turunçgilde, elmada ve kirazda "yaygın anaç" cümlesi (elma ve kirazda bodur ekiyle), cevizde, bademde ve kayısıda "aşılıysa" cümlesi. Zeytinde, narda ve incirde anaç cümlesi yok.
- *`diger` ve tanınmayan kod:*
  > Bu şekil bir çizimdir, ölçüm değildir. Bu ağacın türü bilinmediği ya da listemizde olmadığı için genel bir meyve ağacı çizimi kullanıldı: meyve ağaçlarında köklerin genelde nerede yoğunlaştığını gösterir; bu ağacın kökleri ölçülmedi. Şeklin büyüklüğü yalnız ağacın taç genişliğinden ve bahçenizin sulu ya da kıraç oluşundan çizildi. Gerçek kökler türe, toprağın derinliğine, taşa, anaca ve sulamaya göre bundan çok farklı olabilir; daha derine de, daha sığa da gidebilir.
- Her türde ikinci paragraf ("Toprak da görseldir: ...") 13.6'daki gibi.

**Pratik not** (çizimin kullandığı sulama satırına göre biri; bilinmeyen sulamada `unk` satırının notu). Her not üç parçadır: **taban metin + en çok bir ek cümle + kapanış cümlesi**.

- *Taban metin:* fıstıkta 13.6'daki iki not, iki değişiklikle (aşağıda); öbür 12 türde ve genel meyve ağacında ortak kıraç ve sulu metni.
- *Fıstık metnindeki değişiklikler (yalnız bunlar; fıstığın çizimi değişmez):* (1) kıraç notunda "taç kenarının içinden dışına uzanan geniş bir banda" yerine "dalların uçlarının altına denk gelen geniş bir halkaya"; (2) iki notta da kapanış "Ne ve ne kadar verileceğine kendi ziraat mühendisinizle karar verin." yerine "Ne ve ne kadar verileceğine bir ziraat mühendisine ya da ilçe tarım müdürlüğüne danışın." 13.6 v1'in kaydı olarak değişmeden durur; v2 bu iki değişikliği uygular.
- *Öbür türlerde* aynı iki değişiklik zaten taban metinde ve kapanışta vardır.
- *Ek cümle:* aşağıdaki sırayla **ilk uyan tek ek** gösterilir; öbürleri düşer. Not hiçbir koşulda birden fazla ek taşımaz.
  1. **Karışık bahçe, kıraç** (`note_extra_mixed_rainfed`): ağacın kendi türü dolu ve parselin etkin türünden farklı (parselin türü boşsa `antep_fistigi` sayılır) ve parselin `irrigation`'ı `rainfed`. Bütün türlerde, fıstık dahil.
  2. **Turunçgil parseli, kıraç kaydı** (`note_extra_citrus_record`): parselin kendi türü `mandalina`, `portakal`, `limon` ya da `greyfurt` ve parselin `irrigation`'ı `rainfed`. Ağacın türüne bakılmaz.
  3. **Tür eki** (türler ayrı olduğu için en çok biri uyar): genel meyve ağacı (`note_extra_generic`, `diger` ve tanınmayan kod, iki satırda da); ceviz (`note_extra_walnut`, iki satırda da); incir (`note_extra_fig_rainfed`, yalnız kıraç satırında); turunçgil (`note_extra_citrus_shallow`, yalnız sulu satırında).

  Örnek: kıraç bir turunçgil parselindeki ceviz ağacında 1 ve 2 ve 3 uyar; yalnız 1 gösterilir. Kıraç bir turunçgil parselindeki portakalda 2 gösterilir. Sulu bir fıstık parselindeki cevizde 3 (ceviz eki) gösterilir.

**Gerekçe:** Metinler v1'in denenmiş yapısını korur, yalnız türü söyler; sahip her türde aynı düzeni görür. "`<Tür>` ağaçlarında" kalıbı Türkçe ekleri türe göre değiştirmeden her adla doğru okunur. Pratik notun özü (ince kök üstte ve taç kenarında, gübre gövde dibine değil dalların uçlarının altına, damlada ıslak şerit) bu türlerin hepsinde yaygın yayım bilgisidir; türe özgü bir doz ya da ürün yoktur. "Dalların uçlarının altı" sahibin gözüyle bulduğu bir yerdir; "taç kenarının içinden dışına bant" soyut kalıyordu ve köyde gübrenin çoğu gövde dibine atılıyor (13.13.13/4). "İlçe tarım müdürlüğü", kendi mühendisi olmayan köylü sahibe gerçek bir adres verir. Ek cümleler yalnız mesajı değiştiren yerde var ve en çok bir tane: karışık bahçede çizim parselin kıraç kaydına göre yapıldığı için ağacın ayrıca sulanması çizimi bozar ve bunu söylemek gerekir; turunçgil parselinde kıraç kaydı büyük olasılıkla bir kayıt hatasıdır ve sahibe suçlamadan düzeltme yolu gösterilir; turunçgilin kökü öbür türlerden belirgin olarak sığdır; incirde ve cevizde yayılış öbür türlerden belirgin olarak geniştir; genel çizim "türünüz değil" der. Sıra, ağaca özgü açıklamadan (karışık bahçe) parselin kaydına, oradan genel tür bilgisine gider: daha özel olan genel olanı bastırır. Sulu notta v1'deki "kıraçtaki gibi geniş" yerine "daha geniş" denir, çünkü turunçgil ve elmada kıraç dönemi yoktur.

**Güven:** Etiket ve açıklama: **orta–yüksek**. Pratik notun ortak özü: **orta–yüksek** (yaygın yayım bilgisi). "Dalların uçlarının altı" ve ilçe tarım müdürlüğü: **orta–yüksek** (bahçe sahibi ajanının dili). Ek cümleler: **orta** (incir ve ceviz eki), **orta–yüksek** (karışık bahçe ve turunçgil kayıt eki). Bir ek kuralı ve sıra: **orta–yüksek**. Anaç cümlesi: **orta–yüksek**.

**Gerçek uzmana soru:** Zeytinde, narda ya da kayısıda gübrenin dalların uçlarının altına verilmesi yöre pratiğine uyuyor mu, yoksa bu türlerde gövde dibine verme mi yaygın?

**Kodun uygulayacağı metinlerin tam listesi (root-zone-v2).** Kod bu listeyi birebir kopyalar. `{species_name}` = `SPECIES_NAMES[kod]` (13 tanımlı tür: Antep fıstığı, Zeytin, Mandalina, Portakal, Limon, Greyfurt, Nar, İncir, Kayısı, Kiraz, Elma, Ceviz, Badem); `{date}` 13.3'teki tarih biçimi. `*...*` italik demektir. "Satır" çizimin kullandığı sulama satırıdır (13.13.2).

*Etiket (sabit, iki satır):*

| Anahtar | Metin | Ne zaman |
| --- | --- | --- |
| `label_title` | Kök bölgesi · şematik, ölçülmedi | Kök bölgesi çizildiğinde, her zaman (1. satır) |
| `label_version_species` | root-zone-v2 · {species_name} | 13 tanımlı türde (2. satır) |
| `label_version_generic` | root-zone-v2 · genel meyve ağacı | `diger` ve tanınmayan kodda (2. satır) |
| `label_suffix_height` | · taç ölçüsü yok, ağacın boyundan çizildi | Taç boydan türetildiğinde; 2. satırın sonuna |
| `label_suffix_fallback_crown` | · taç ölçüsü {date} taramasından | 18 aylık yedek taç kullanıldığında; 2. satırın sonuna |
| `label_suffix_irrigation_unknown` | · sulama bilinmiyor | Parselin `irrigation`'ı `unknown` ya da boşsa; 2. satırın sonuna, eklerin sonuncusu |
| `soil_note` | Toprak görseldir. | Toprak bloğu açıkken, bloğun üstünde ya da köşesinde |

*Açıklama ("Bu nedir?" paneli; sırayla 1. paragraf, varsa anaç cümlesi aynı paragrafın sonuna boşlukla, sonra 2. paragraf):*

| Anahtar | Metin | Ne zaman |
| --- | --- | --- |
| `explanation_pistachio` | Bu şekil bir çizimdir, ölçüm değildir. Fıstık ağaçlarında köklerin genelde nerede yoğunlaştığını gösterir; bu ağacın kökleri ölçülmedi. Şeklin büyüklüğü yalnız ağacın taç genişliğinden ve bahçenizin sulu ya da kıraç oluşundan çizildi. Gerçek kökler toprağın derinliğine, taşa, anaca ve sulamaya göre bundan çok farklı olabilir; daha derine de, daha sığa da gidebilir. | `antep_fistigi` |
| `explanation_species` | Bu şekil bir çizimdir, ölçüm değildir. {species_name} ağaçlarında köklerin genelde nerede yoğunlaştığını gösterir; bu ağacın kökleri ölçülmedi. Şeklin büyüklüğü yalnız ağacın taç genişliğinden ve bahçenizin sulu ya da kıraç oluşundan çizildi. Gerçek kökler toprağın derinliğine, taşa, anaca ve sulamaya göre bundan çok farklı olabilir; daha derine de, daha sığa da gidebilir. | Fıstık dışındaki 12 tanımlı tür |
| `explanation_generic` | Bu şekil bir çizimdir, ölçüm değildir. Bu ağacın türü bilinmediği ya da listemizde olmadığı için genel bir meyve ağacı çizimi kullanıldı: meyve ağaçlarında köklerin genelde nerede yoğunlaştığını gösterir; bu ağacın kökleri ölçülmedi. Şeklin büyüklüğü yalnız ağacın taç genişliğinden ve bahçenizin sulu ya da kıraç oluşundan çizildi. Gerçek kökler türe, toprağın derinliğine, taşa, anaca ve sulamaya göre bundan çok farklı olabilir; daha derine de, daha sığa da gidebilir. | `diger` ve tanınmayan kod |
| `explanation_rootstock` | Bu türde kökün derinliği ve genişliği ağacın anacına göre çok değişir; çizim yaygın kullanılan bir anaca göredir. | `mandalina`, `portakal`, `limon`, `greyfurt` |
| `explanation_rootstock_dwarf` | Bu türde kökün derinliği ve genişliği ağacın anacına göre çok değişir; çizim yaygın kullanılan bir anaca göredir (bodur anaçta kökler çok daha sığ ve dardır). | `elma`, `kiraz` |
| `explanation_rootstock_if_grafted` | Ağaç aşılıysa kökün derinliği ve genişliği anaca göre çok değişir. | `ceviz`, `badem`, `kayisi` |
| `explanation_soil` | Toprak da görseldir: toprağınızın derinliği ve katmanları ölçülmedi. Yalnız üstteki zemin yüzeyi taramada ölçüldü. | Her zaman, 2. paragraf |

`zeytin`, `nar`, `incir`, `antep_fistigi`, `diger` ve tanınmayan kodda anaç cümlesi yok.

*Pratik not (açıklamanın altında; taban + en çok bir ek + kapanış, aralarında boşluk; sıra yukarıda):*

| Anahtar | Metin | Ne zaman |
| --- | --- | --- |
| `note_base_pistachio_rainfed` | *Genel bilgi:* Fıstıkta suyu ve besini alan ince köklerin çoğu toprağın üst yarım metresinde, taç kenarının altında ve biraz dışındadır. Bu yüzden gübre genelde gövdenin dibine değil, dalların uçlarının altına denk gelen geniş bir halkaya verilir. Kıraç bahçede kökler suya ulaşmak için daha geniş ve derine gidebilir. | `antep_fistigi`, kıraç satırı |
| `note_base_pistachio_irrigated` | *Genel bilgi:* Damla sulamalı bahçede ince köklerin çoğu damlatıcıların ıslattığı şeritte toplanır; suyla verilen gübre de oraya gider. Bu çizim damlatıcılarınızın yerini bilmez. Salma ya da çanakla sulanan bahçede ve sonradan sulamaya geçen eski ağaçlarda kökler kıraçtaki gibi geniş kalabilir. | `antep_fistigi`, sulu satırı |
| `note_base_species_rainfed` | *Genel bilgi:* {species_name} ağaçlarında suyu ve besini alan ince köklerin çoğu toprağın üst kısmında, taç kenarının altında ve biraz dışındadır. Bu yüzden gübre genelde gövdenin dibine değil, dalların uçlarının altına denk gelen geniş bir halkaya verilir. Kıraç bahçede kökler suya ulaşmak için daha geniş ve derine gidebilir. | Fıstık dışındaki 12 tanımlı tür, kıraç satırı |
| `note_base_generic_rainfed` | *Genel bilgi:* Meyve ağaçlarında suyu ve besini alan ince köklerin çoğu toprağın üst kısmında, taç kenarının altında ve biraz dışındadır. Bu yüzden gübre genelde gövdenin dibine değil, dalların uçlarının altına denk gelen geniş bir halkaya verilir. Kıraç bahçede kökler suya ulaşmak için daha geniş ve derine gidebilir. | `diger` ve tanınmayan kod, kıraç satırı |
| `note_base_irrigated` | *Genel bilgi:* Damla sulamalı bahçede ince köklerin çoğu damlatıcıların ıslattığı şeritte toplanır; suyla verilen gübre de oraya gider. Bu çizim damlatıcılarınızın yerini bilmez. Salma ya da çanakla sulanan bahçede ve sonradan sulamaya geçen eski ağaçlarda kökler daha geniş kalabilir. | Fıstık dışındaki 12 tanımlı tür, `diger` ve tanınmayan kod; sulu satırı |
| `note_extra_mixed_rainfed` | Bu çizim bahçenin kıraç kaydına göre yapıldı. Bu ağaç ayrıca sulanıyorsa kökleri daha dar ve sığ olabilir. | Ek sırası 1: ağacın türü dolu ve parselin etkin türünden farklı, parsel `rainfed`; bütün türler |
| `note_extra_citrus_record` | Kayıtlarımızda bu bahçe kıraç görünüyor; sulanıyorsa bize söyleyin, düzeltelim. | Ek sırası 2: parselin kendi türü turunçgil (4 kod), parsel `rainfed` |
| `note_extra_generic` | Bu genel bir çizimdir; ağacınızın türünde kökler farklı olabilir. | Ek sırası 3: `diger` ve tanınmayan kod, iki satır |
| `note_extra_walnut` | Ceviz büyük bir ağaçtır; kökleri taçla birlikte geniş bir alana yayılır. | Ek sırası 3: `ceviz`, iki satır |
| `note_extra_fig_rainfed` | İncirin kökleri taç kenarının epey dışına yayılabilir. | Ek sırası 3: `incir`, kıraç satırı |
| `note_extra_citrus_shallow` | Turunçgillerde ince köklerin çoğu toprağın çok üst kısmındadır. | Ek sırası 3: ağacın türü turunçgil (4 kod), sulu satırı |
| `note_closing` | Ne ve ne kadar verileceğine bir ziraat mühendisine ya da ilçe tarım müdürlüğüne danışın. | Her notun son cümlesi, bütün türler |

*Öbür panel metinleri (v1'den değişmedi; tam liste olsun diye):*

| Anahtar | Metin | Ne zaman |
| --- | --- | --- |
| `shape_changes_note` | Şekil taç ölçüsüyle birlikte değişir; köklerin değiştiğini göstermez. | Ziyaret değişince şekil değişirse, panelde bir kez |
| `no_crown_note` | Bu ağacın taç ölçüsü yok; kök bölgesi çizilmedi. | 13.3'e göre çizilmediğinde |
| `toggle_label` | Toprak ve kök bölgesi (şematik) | Aç-kapa düğmesi |
| `scene_label_upper` | Emici kökler | 13.12 |
| `scene_label_deep` | Seyrek derin kökler | 13.12 |
| `scene_label_crown_edge` | Taç kenarı | 13.12, yalnız sarı çizgi varken |
| `caption_message` | Ağacı besleyen ince köklerin çoğu taç kenarının altında ve toprağın üst kısmındadır; gövde dibinde değil. | 13.12, toprak açıkken görüntünün altında |
| `legend_root_zone` | Kök bölgesi (şematik, ölçülmedi) | 13.12 açıklama maddesi |
| `legend_crown_edge` | Taç kenarı (ölçüldü) | 13.12, sarı çizgi ziyaretin kendi taçından |
| `legend_crown_edge_dated` | Taç kenarı ({date} taramasında ölçüldü) | 13.12, sarı çizgi yedek taçtan |

#### 13.13.9 Kesinlikle söylenmemesi gerekenler (13.7'ye ek)

13.7'deki on madde bütün türlerde geçerlidir; `root-zone-v1` geçen yerde `root-zone-v2` okunur. Ek olarak:

1. **Türler arası karşılaştırma:** "zeytinin kökü fıstıktan derindir", "ceviz kökü en geniş olandır", "bu türün kökü sığdır, kuraklığa dayanmaz". Şekiller arasındaki fark bir kuralın parametresidir, ölçülmüş bir tür farkı değildir.
2. **Türe dair sayı:** "cevizin kökü 2,5 m'ye iner", "turunçgil kökü 1,2 m'dir". Tablo sahibe gösterilmez.
3. **Anacın adı ya da tahmini:** "ağacınız bodur anaçlı görünüyor", "idris anacında kök şöyledir".
4. **Türe ya da sulamaya dair yargı ve sahibi suçlayan dil:** "bu tür kıraçta yetişmez", "bu ağaç sulanmalı", "turunçgil genelde sulanır", "kaydınız yanlış". Turunçgil kayıt eki ve karışık bahçe eki yalnız kaydı söyler ve düzeltme yolunu gösterir; yetiştiricilik yargısı vermez.
5. **Genel çizimin türe bağlanması:** `diger`'de "erik/şeftali kökü böyledir" denmez; yalnız "genel meyve ağacı".

**Güven:** **yüksek**.

#### 13.13.10 Belgelerdeki eksikler ve uyum notları (ana ajan için)

1. **13.11/1 ile çelişki (düzeltildi):** 13.11/1 "`root-zone-v2`'de `irrigation_method` ile birlikte ele alınır" diyordu; v2 artık tür sürümüdür ve sulama yöntemini ele almaz. 13.11/1 "sonraki sürümde (`root-zone-v3`)" diye düzeltildi; ıslak şerit ve `irrigation_method` (13.2 sonu, 13.8/2) oraya kalır. 13.8/1'deki "parametreler değişirse `root-zone-v2` olur" cümlesi bu bölümle uyumludur.
2. **Anaç alanı yok:** ağaçta ya da parselde `rootstock` yok. Anaca göre çizim (özellikle bodur elma ve kiraz) için bir alan gerekir; bu bir şema kararıdır, `veri-modeli.md`'de tartışılmalı. v2 bunu beklemez.
3. **Türü null olan satırlar:** `effectiveSpecies` null'u `antep_fistigi` sayar; v2 de öyle yapar (fıstık çizimi). Yalnız listede olmayan bir kod `diger` kuralına düşer. Kod ve testler bu iki durumu ayırmalı.
4. **Türe göre pratik notun sahip ekranında yeri:** 13.13.8'deki notlar yalnız kök bölgesi panelindedir; ağaç karnesinde, raporda ya da bulgularda "türe göre gübre yeri" gibi bir metne dönüşmemelidir (13.7/6).
5. **Toprak bloğu cevizde büyür:** 13.12'deki kuralla en büyük cevizde blok yarıçapı 8,6 m, derinliği 3,1 m olur. Kamera çerçevesi (bloğun derinliğinin %80'i) ve bağlam yarıçapı (13.8/4) bu boyda denenmeli; ekran görüntüsüne bakılmalı.
6. **Tek parselde karışık türler:** ağacın kendi türü parselden farklıysa etiket ağacın türünü gösterir; sulama satırı yine parselin `irrigation`'ından gelir (ağaç düzeyinde sulama yok). Parsel kıraçsa pratik not `note_extra_mixed_rainfed`'i taşır (13.13.8); ağaç düzeyinde bir sulama alanı bu eki gereksiz kılar, ama bu bir şema kararıdır.
7. **Fıstık metni v2'de iki yerde değişir:** kıraç notunda "dalların uçlarının altına denk gelen geniş bir halka" ve iki notta da kapanış cümlesi (13.13.8). 13.6 v1'in kaydıdır ve değişmedi; kod v2 metinlerini 13.13.8 sonundaki listeden almalı. Fıstık sahibi karışık bahçede (ağaç türü parselden farklı, parsel kıraç) karışık bahçe ekini de görür.

#### 13.13.11 Bahçe sahibine sorular

**Cevaplandı (6 Aralık 2026); cevaplar ve etkileri 13.13.13'te.** Bölüm 10.11 ve 13.11'deki gibi bahçe sahibi ajanına (`.claude/agents/bahce-sahibi.md`) soruldu. Gaziantep'te fıstığın yanında zeytin, nar, badem, ceviz, incir ve kayısı da yetişir.

1. **Gaziantep'te zeytin, badem ve incir** bahçelerinin çoğu kıraç mı? Kıraç zeytinde ya da bademde söküm ya da hendekte kökü kaç metre derinde ve gövdeden kaç adım ötede gördünüz; fıstıktan farklı mı? *`zeytin`, `badem`, `incir` satırları ve `unk`.* **Cevaplandı (13.13.13/1).**
2. **Nar, kayısı ve ceviz** bahçelerinin çoğu sulu mu, kıraç mı, can suyuyla mı? Yaşlı kayısı ve ceviz ağaçları sulanıyor mu? *`nar`, `kayisi`, `ceviz` için `unknown_irrigation_as` (güveni düşük).* **Cevaplandı (13.13.13/2).**
3. **Ceviz ağacının** kökleri ne kadar uzağa gider: komşu tarlada, yolda, kuyuda ceviz kökü gördünüz mü, ağacın gölgesinin ne kadar dışında? *`ceviz` kıraç fu 1,4 ve `maxR1` 8,0.* **Cevaplandı (13.13.13/3).**
4. **Nar ve incirde** gübreyi nereye veriyorsunuz: gövde dibine mi, taç kenarına mı? Sürümde ya da çapada kaç cm'de kök çıkıyor? *Pratik notun bu türlerde doğruluğu ve üst katman kalınlığı 0,6 m.* **Cevaplandı (13.13.13/4).**
5. **Kayısı, kiraz ya da elma** dikenler hangi anacı kullanıyor (çöğür, idris, bodur)? Bodur anaçlı bahçe var mı? *13.13.4'teki yaygın anaç varsayımı.* **Cevaplandı (13.13.13/5).**

#### 13.13.12 Pilot uzmana sorular

1. Gaziantep'in sığ, kireçli kıraç topraklarında zeytin, badem ve incir kökleri fıstıktan sığ mı, derin mi? Kıraç satırlarındaki 1,8 / 2,0 / 1,6 m sıralaması savunulabilir mi? *Kıraç `deep_depth_max_m`.*
2. Narın ve incirin kök yayılışı için güvendiğiniz bir kaynak ya da gözlem var mı? Bu iki türde FAO-56 satırı yok. *`nar`, `incir` satırları (güven düşük).*
3. Anaç bilinmeden turunçgil, elma, kiraz ve kayısıda tek kural göstermek sahibi yanıltır mı; yoksa "anaca göre çok değişir" cümlesi yeterli mi? *13.13.4.*

#### 13.13.13 Bahçe sahibi ajanının cevapları (6 Aralık 2026)

13.13.11'deki sorular bahçe sahibi ajanına (`.claude/agents/bahce-sahibi.md`) soruldu. İşletme talimatı: ajanların cevabı nihai kabul edilir. Cevaplar yöre için verilen, çok anlatılan bilgilerdir; ölçüm değildir. Sayı tablosunda (13.13.3) yalnız `incir`'in `unknown_irrigation_as`'ı değişti.

| # | Cevap | Etkisi |
| --- | --- | --- |
| 1 | Zeytin ve badem çoğunlukla kıraç, yeni dikimde damla artıyor. İncirin bahçesi pek yok; ev önünde, bağda ya da kuyu kenarında tek ağaçtır ve ara ara su görür. Badem fıstık gibi zor sökülür, kazık kökü inatçıdır; zeytin kütüğü yayvandır, kökü yanlara gider. Derinlik sayısı yok | `zeytin` ve `badem` `unk` = `rainfed` kalır. **`incir` `unk` `rainfed` → `irrigated`** (13.13.3, 13.13.5, örnekler 13.13.6). Badem kıraç satırının fıstıkla aynı olması ve zeytinin yana yayılan, fıstıktan sığ çizimi cevapla uyumlu; sayılar değişmez |
| 2 | Ceviz neredeyse hep sulu ya da su kenarında. Satılık nar (Nizip, Karkamış) sulu; köydeki eski nar kıraç ya da can suyuyla. Kayısıda ticari bahçe az; eski ağaçlar bağ ve ev kenarında, kıraç ya da arada sulanır | `ceviz` `irrigated` kalır, güven **yüksek**. `nar` `irrigated` kabul, güven **orta**. `kayisi` `rainfed` kalır, güven **düşük** (13.13.5) |
| 3 | Ceviz kökünün uzaklığı için sayı yok. Cevizin dibinde ve gölgesinin biraz dışında ekin zayıf kalır, ama bunun kökten mi, gölgeden mi, zehirden mi olduğu ayrılamaz | `ceviz` kıraç fu 1,4 ve `maxR1` 8,0 değişmez (sınanamadı). Ekin zayıflığı sahibe kök kanıtı diye anlatılmaz (13.13.9/1–2) |
| 4 | Köyde gübre çoğunlukla gövde dibine ya da çanağa atılır; bilenler taç altına halka açar. Nar ve incirde çoğu zaman gübre verilmez; sürüm değil çapa yapılır. Fıstıkta kültivatör 10–20 cm iner ve ince kök koparır (ölçülmedi) | Pratik notta "taç kenarının içinden dışına uzanan geniş bir bant" yerine **"dalların uçlarının altına denk gelen geniş bir halka"** (fıstık dahil). Kapanış **"bir ziraat mühendisine ya da ilçe tarım müdürlüğüne danışın"** (bütün türler). Kültivatör gözlemi "kök üstte" mesajını doğrular, `upper_depth_max_m` 0,6'yı sınamaz; sayı değişmez |
| 5 | Kayısı zerdali çöğürüne aşılı ya da tohumdandır; aşısız da çoktur. Ticari kiraz ve elma bahçesi ve bodur anaç görülmedi. Ceviz çoğunlukla aşısız | Cevizde, bademde ve kayısıda anaç cümlesi koşullu: **"Ağaç aşılıysa kökün derinliği ve genişliği anaca göre çok değişir."** Turunçgil, elma ve kirazda "yaygın anaç" cümlesi ve elma ile kirazda bodur eki kalır (sistem Türkiye geneline açık) (13.13.4) |

**İtirazlar ve kararlar:**
1. *Turunçgil kıraç eki ("Turunçgil bahçeleri genelde sulanır; ...") sahibi suçlar gibi okunur ve karışık bahçeyi düşünmez.* Karar: ek kaldırıldı. Yerine iki ek: karışık bahçede kıraç kaydı (`note_extra_mixed_rainfed`, bütün türler) ve parselin kendi türü turunçgilse kıraç kaydı (`note_extra_citrus_record`). "Genelde sulanır" ya da suçlayan dil yok (13.13.8, 13.13.9/4).
2. *Ekler birleşince not uzar.* Karar: notta en çok bir ek; sıra karışık bahçe → turunçgil kaydı → tür eki (13.13.8).
3. *Nar ve incirde çoğu zaman gübre verilmez.* Karar: pratik not değişmez. Not "gübre verin" demiyor; "verilirse nereye" bilgisini veriyor ve kararı mühendise bırakıyor.
4. *"Gübre genelde gövdenin dibine değil" cümlesi köyde yaygın uygulamanın tersini söylüyor.* Karar: cümle yayım bilgisi olarak kalır, "dalların uçlarının altı" ile somutlaştı. Sahibin uygulaması hakkında yargı yok.
5. *13.11/1'deki "v2'de `irrigation_method`" ifadesi.* Karar: "sonraki sürümde (`root-zone-v3`)" diye düzeltildi.

**Kaynaklar:** Allen, R. G., Pereira, L. S., Raes, D., Smith, M. (1998), *Crop evapotranspiration*, FAO Irrigation and Drainage Paper 56, Tablo 22, "n. Fruit Trees" (çevrimiçi metni okundu): badem 1,0–2,0 m (p 0,40); elma, kiraz, armut 1,0–2,0 m (0,50); kayısı, şeftali, sert çekirdekliler 1,0–2,0 m (0,50); turunçgil %70 taç 1,2–1,5 m, %50 taç 1,1–1,5 m, %20 taç 0,8–1,1 m (0,50); zeytin (%40–60 örtü) 1,2–1,7 m (0,65); Antep fıstığı 1,0–1,5 m (0,40); ceviz bahçesi 1,7–2,4 m (0,50); nar ve incir satırı yok. Fernández, J. E., Moreno, F., Cabrera, F., Arrue, J. L., Martín-Aranda, J. (1991), "Drip irrigation, soil characteristics and the root distribution and root activity of olive trees", *Plant and Soil* 133: 239–251 (yalnız özeti ve künyesi görüldü; 7 × 7 m, 20 yaşlı zeytin; damla kurulunca kök ıslak bölgede toplanır; ~0,8 m'de sert kireçli tabakalı killi toprakta kök daha geniş hacme yayılır). Aynı ekibin 1992 tarihli minirizotron çalışması (kıraçta kök gövdeden uzakta da büyür, damlada ıslak alanda kalır; yalnız arama özetinde görüldü, başlık ve dergi doğrulanmadı). UF/IFAS turunçgil kök sağlığı yayımları (sağlıklı ağaçta saçak köklerin %64–82'si damla ve mini yağmurlamanın sulanan alanında; mini yağmurlamada %80'i ıslak alanın üst ~25 cm'sinde; yalnız arama özeti görüldü, yayın numarası ve sayılar doğrulanmadı; Florida'nın kumlu toprakları için). İncir kökü için bulunan sayıların çoğu güvenilir olmayan bahçecilik sitelerindendir; kullanılmadı. Kaynaksız: türlerin `full_size_crown_m`'si, bütün yarıçap katsayıları, nar ve incir derinlikleri, turunçgil ve elmanın kıraç satırı, ceviz sınırları (8,0 / 5,0 / 2,5 m), `diger`'in ortanca kuralı, yaygın anaç varsayımları, `unknown_irrigation_as` değerleri (yöre bilgisi).


## 14. Robotlar için 07.00–24.00: gece saatlerinin hava kuralları (`workability-v3`; kalibre edilmedi; insan ziraat mühendisi onaylamadı)

**Tarih:** 6 Aralık 2026 · **Dayanak:** ürün sahibinin kararı ("tüm robotlar 07.00–24.00, hava uygunsa"), bölüm 9 ve 11, `params.ts`, `rules.ts`, `windows.ts` · **Süreç:** ziraat mühendisi ajanı önerdi, bahçe sahibi ajanı sınadı; bahçe sahibinin cevapları son karardır. Tasarım: [superpowers/specs/2026-12-06-calisma-saatleri-design.md](superpowers/specs/2026-12-06-calisma-saatleri-design.md).

**Genel.** 07.00–24.00 yalnız aday saatlerdir; işi saat kuralları keser. "Gece" iki parçadır: gün batımından 24.00'e (Haziran'da ~4 saat, Aralık'ta ~6,7 saat) ve 07.00'den gün doğumuna (yalnız Kasım–Şubat, en çok ~40 dk). Tarama (`scan`) değişmez; v1 ve v2 sonuçları kendi sürümleriyle kalır.

### 14.1 Pencereler

| Hizmet | Başlangıç | Bitiş | Yaz öğle arası |
| --- | --- | --- | --- |
| `mowing` | 07.00 ile gün doğumu + 30 dk'nın geç olanı | gün batımı (14.3) | kalkar |
| `spraying` | 07.00 ile gün doğumu + 30 dk'nın geç olanı | 24.00; iş en geç 23.00'te biter | kalkar |
| `tillage` | 07.00 | 24.00 | kalkar |

Sabah ofseti kalır: çiy ve terselme gün doğumunda en güçlüdür. Öğle arasının gerekçeleri (sıcak, ΔT, öğleden sonra rüzgârı, kıvılcım; 11.1) saatlik kurallardır; Temmuz'da 11–17 zaten `blocked` çıkar. Sıcak eşikleri insan içindi (11.8/1); robotun model kaydı gelene kadar aynen kalır. 23.00 sınırı: karışım geceyi tankta geçirmez, gece takılan robota kimse gitmez. Güven: orta.

### 14.2 Gece çiyi: `dew_night` (`mowing`, `spraying`)

Gece saatlerinde `risky`: RH ≥ %85, ya da RH ≥ %80 ile birlikte bulut < %30 ve w < 2 m/s. `blocked`: yalnız biçmede RH ≥ %95. Kilit: gün batımından sonra bir kez tetiklenirse 24.00'e kadar en iyi `risky` (gece çiy kurumaz). Gündüz biçmesine `wet.mowing.dewRh: 90` (`risky`) eklenir. Açık ve sakin gecede ot yüzeyi 2 m'deki havadan 2–4 °C soğuktur; RH ≥ %90 yaprak ıslaklığı için yaygın yaklaşımdır (Sentelhas ve diğ., 2008), düşürülmüş eşik tahmindir. Güven: düşük–orta. Bahçe sahibi: biçme Nisan–Mayıs işi, sabah çiyi ağır; ıslak ot bıçağa yapışır, tekerlek kayar, çiy kuruyana kadar beklenir.

### 14.3 Gece biçme: ürün sahibi açtı

Ziraat mühendisi gece biçmeyi kapattı, ısrar edilirse gün batımından sonrayı `wildlife_night` ile `risky` saymayı önerdi. **Bahçe sahibi (son karar): gece biçme hiç olmasın, "riskli" diye de olmasın.** Gerekçe: kirpi Nisan–Ekim (en çok Mayıs–Eylül) gece gezer; tavşan yavrusu Nisan–Haziran otun dibine yatar, kaçmaz; tosbağa gece ağaç dibinde ya da otta kıpırdamadan yatar, en çok o ezilir; yılan Temmuz–Ağustos akşam ve gece çıkar. Rasmussen ve diğ. (2021, *Animals* 11:1191): 18 robot biçme makinesinin hiçbiri 200 g altı yavru kirpiyi dokunmadan algılayamadı. Asıl korku yangın: Haziran'dan sonra kıraçta ot kurur, bıçak taşa vurunca kıvılcım çıkar, gündüz biri görür, gece görmez. **Ürün sahibinin kararı (6 Aralık 2026): gece biçme açık.** "Tüm robotlar 07.00–24.00, hava uygunsa çalışır" kararı biçme için de geçerli; uzman ajanların cevabı burada kayıtlı kalır. Biçme penceresi 24.00'te biter (`windows.mowingEndHour: 24`); gece saatlerini 14.2 gece çiyi (biçmede RH ≥ %95 `blocked`), 14.5 akşam donu ve gece donu belirler; `night_irrigated` işaretli parselde gün batımından sonra biçme yok. `wildlife_night` kuralı yazılmadı; hayvan ve kıvılcım riski pilotta gözlenir.

### 14.4 Gece ilaçlaması ve terselme: `night_inversion`

Gün batımından sonra ve gün doğumundan önce: `blocked` ⇔ bulut < %70 ve w < 3,0, ya da w < 1,5 (bulut ne olursa olsun); `risky` ⇔ bulut ≥ %70 ve 1,5 ≤ w < 3,0; w ≥ 3'te mevcut `wind` kuralı. Gün batımından önceki ve gün doğumundan sonraki 120 dk'da bugünkü `calm` kuralı kalır. Açık ve sakin gecede terselme gün batımında kurulur, gece güçlenir; ince damla yere yakın bir bulut gibi uzağa gider; 9 km'lik ızgara yerel terselmeyi göremez. Sonuç: açık yaz gecelerinde ilaçlama fiilen kapalı; bilinçli. Güven: yön için orta–yüksek, %70 ve 3,0 için düşük.

Bahçe sahibi: akşamüstü ilaçlama yörede yaygın (yazın öğleden sonra rüzgâr ve 35–40 °C); pisilla zamanı (Haziran–Temmuz) atomizörcüler traktör farıyla gece de atar. Rüzgârsız gecede ilaç havada asılı kalır, çukura ve dere boyuna iner, sabah alçak yerdeki evde koku olur; şikâyeti arıcılar ve bitişik evler eder. Robot kokuyu alıp duramaz. 23.00 sınırına ve "açık sakin gecede ilaçlama yok" kuralına evet. **Parselin yanında ev, arılık ya da alçak yerleşim varsa gece ilaçlama hava ne olursa olsun kapalı** (parsel işareti `night_spraying_blocked`).

### 14.5 Gece donu

`frost.nightFromHour: 18` yerine önceki günün gün batımı. `mowing` ve `spraying`'de bulut < %30, w < 2 iken akşam T ≤ 3 °C → `risky` (otta kırağı). Yeni `frost_after`, yalnız ilaçlama, Mart–Mayıs: işten sonraki 12 saatte T ≤ 0 °C → `risky` (ıslak sürgün ve tomurcuk). Bahçe sahibi: Nisan'da geç don olur, o yıllarda ilaç boşa gider; kural yerinde. Toprak işlemede mevcut don ve `frozen_soil` aynen. Güven: düşük–orta.

### 14.6 Gece toprak işleme

Tarımsal gece sınırı yok; `mud`, `frost`, `frozen_soil`, `rain`, `fog` aynen. Bahçe sahibi: sulu bahçeler çoğunlukla gece sulanır (elektrik ucuz); gece ağaç dibi ıslak ve damla hortumu orada, çapa hortumu keser, ıslak toprağı kesek eder. **Parsel gece sulanıyorsa gün batımından sonra toprak işleme yok** (parsel işareti `night_irrigated`; personel sahibine sorar). Köy köpekleri havlar, ışık yakan robotu bekçi hırsız sanabilir. Robotun ağaç başına atlama nedenlerine `animal` eklenir.

### 14.7 Planlayıcıya saat dilimleri

Gün kararına ek olarak `slots: [{start, end, cls: ok|risky, codes}]`. `mowing` ve `tillage` bölünebilir: en kısa dilim 1 saat (daha kısası istasyona gidiş-dönüşe gider); gün `suitable` ⇔ ≥ 1 saatlik dilimlerdeki `ok` toplamı ≥ 3; `risky` ⇔ `ok` + `risky` toplamı ≥ 2; değilse `unsuitable`. Robot için ardışık saat şartı yok, toplam yeter. `spraying` bölünmez: tek kesintisiz `ok` dizisi ≥ ⌈D⌉ saat (D bilinmiyorsa 3), `risky` için 2. Güven: orta.

### 14.8 Gönderim anında denetim

İlaçlama (11.4'e ek): G8: iş gün batımından sonrasına uzanıyorsa `night_inversion` en yeni bulut ve rüzgârla yeniden hesaplanır, `blocked` saat varsa iş bekletilir; G9: iş sonu ≤ 23.00. Biçme ve toprak işleme (yeni, hafif): gönderimde ve her şarjdan işe dönüşte önümüzdeki 2 saatte yağış ≥ 0,2 mm, `wind` ya da `frost` `blocked`, sis ≥ %50 ya da biçmede `dew_night` `blocked` varsa iş bekletilir, saat başı yeniden bakılır; tahmin 12 saatten eskiyse bekletilir. Gece gözetmen yok; yağmurda gönderilen robot çamura saplanır. Tahmine MET `cloud_area_fraction` eklenir; yoksa açık gökyüzü varsayılır.

### 14.9 Kalibre edilmemiş sayılar

`dew_night` 85/80/95; bulut %30 ve %70; `night_inversion` w 3,0 ve 1,5; akşam don eşiği 3 °C; `frost_after` 0 °C ve 12 saat; 23.00; en kısa dilim 1 saat; hafif denetim 2 saat; robotta kalan sıcak eşikleri.

### 14.10 Sahibe bildirim ve gece riskleri (bahçe sahibi)

Gece bildirim istemez. Akşam üstü kısa bir haber ("Bu gece 20.00–23.30 arası şu bahçede ilaçlama var"), sabah bir özet (ne bitti, ne kaldı, sorun oldu mu). Köylü 22.00'de yatar; gece telefon yalnız gerçek acilde: yangın ya da duman, robotu biri götürdü ya da kurcaladı, robot bahçeden çıktı, ilaç döküldü. Robot takılıp kaldıysa sabah söylenir. Bekçiye ve komşuya önceden haber verilmeli. Tank 18.00–20.00'de hazırlanabilir (22.00'den sonra adam bulmak zor ve ölçü şaşar); gündüz hazırlanıp güneşte bekleyen tanka güvenmez. Gece riskleri: Ağustos–Eylül fıstık hırsızı (bekçi tutulur), sahipsiz köpek sürüleri (makineye saldırır, hortum keser), yazın gece ve şafakta otlatan çobanlar, Fırat'a yakın yerlerde gece domuz avcısı (güven düşük).

### 14.11 Gerçek uzmana sorular (bölüm 6'ya)

1. Yörede gece ilaçlaması yapılıyor mu; sürüklenme şikâyeti oluyor mu?
2. Nisan–Mayıs'ta otta akşam çiyi kaçta başlar?
3. Kirpi ve tosbağa bahçede hangi aylarda, hangi saatlerde görülür?
4. Mart–Nisan'da akşam ilaçlamasından sonra don beklenirse ilaçlar mısınız?
5. Robot gözetmensizken sıcak sınırı neye göre konmalı?

Kaynaklar: Rasmussen ve diğ. 2021 (PMC8143328); Oxford robot biçme makinesi kirpi güvenlik testi; PubMed 38200853 (2023 testi); GRDC "Hazardous inversion" ve NDSU terselme yayınları (erişilemedi, teyit edilmedi).
