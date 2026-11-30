# Verim Tahmini (İP18)

23 Kasım 2026 · Yusuf

Yaz taramasının ağaç kesitlerinde görünen meyve salkımları sayılır. Sayım, ağacın taç büyüklüğüyle birlikte bir modele girer. Model ağaç başına toplam salkım sayısını ve yaş verimi (kg) tahmin eder. Parsel toplamı da bir güven aralığıyla verilir.

**Neden:** Bahçe sahibi hasattan önce ne kadar ürün beklediğini bilmek ister. Bu sayı birkaç işe yarar:

- Hasat için işçi ve gün planı yapmak.
- Tüccarla satış öncesinde elinde bir rakamla konuşmak.
- Periyodisiteyi yıldan yıla izlemek.

Üçüncü bir tarafın verdiği **bağımsız verim tahmini**, orchadOS'un denetim kimliğine doğrudan oturur. İki ziyaret arasındaki salkım sayısı düşüşü de hırsızlık şüphesine sayısal bir dayanak verir. Bu ikinci kullanım sonraki işlerdendir (§11).

Bu doküman yöntemi, kalibrasyonu, sentetik veriyi, çıktı biçimini ve fazları anlatır. Uygulama planı (Faz 1): [superpowers/plans/2026-11-23-verim-tahmini-faz1.md](superpowers/plans/2026-11-23-verim-tahmini-faz1.md).

## 1. Kapsam ve durum

| Konu | Durum |
| --- | --- |
| Sentetik kesitler ve doğru cevap (`yield synth`) | Var (Faz 1) |
| Salkım tespiti: renk tabanlı başlangıç yöntemi (`color`) | Var (Faz 1), yalnız sentetik görüntüde sınandı. Gerçek görüntüde doğruluğu bilinmiyor (§4) |
| Görünen sayıdan toplam salkıma ve kg'a model, belirsizlik, parsel toplamı (`yield estimate`) | Var (Faz 1) |
| Kalibrasyon (`yield calibrate`) ve değerlendirme (`yield eval`) | Var (Faz 1). Sentetik sonuçlar §8'de |
| Etiketleme: CVAT kurulumu ve parti dışa ve içe aktarma (`yield labels`) | Var. CVAT'ın kendisiyle henüz denenmedi |
| Eğitilmiş tespit modeli (`onnx`) | Faz 2: ilk yaz taramasının kesitleriyle |
| Veritabanına yazma, uzman ve operasyon ekranları | Faz 2 |
| Gerçek ağaçlarda kalibrasyon ve doğrulama | Faz 3: hasatta, referans ağaçlarda (§7) |
| Sahibe gösterim | Karar (23 Kasım 2026, §12): kalibrasyon tutarsa yalnız parsel toplamı, aralığıyla. O zamana kadar sahibe gösterilmez |

**Faz 1'in değeri:** Gerçek salkım görüntüsü ilk yaz taramasına kadar yok. Faz 1 bu yüzden bütün iskeleti sentetik veriyle kurar: tespit arayüzü, kesitlerden ağaca toplama, model, belirsizlik, kalibrasyon ve değerlendirme aracı. Gerçek görüntü gelince yalnız tespit yöntemi değişir. Kalibrasyon verisi gelince de yalnız model katsayıları değişir.

## 2. Ne zaman ölçülür

Ölçüm yaz taramasından yapılır ([metodoloji.md](metodoloji.md) §2):

- **Temmuz ziyareti** (#4, Standart ve Kapsamlı): Kabuk sertleşmiştir ve dökümler bitmiştir. Salkımlar henüz yeşildir, yaprakla karışır, tespit zordur. İlk tahmin bu ziyaretten çıkar.
- **Ağustos başı ziyareti** (#5, yalnız Kapsamlı): Hasattan hemen öncedir. Kabuk kızarmaya başlamıştır, tespit kolaylaşır. Asıl tahmin bu ziyaretten çıkar. Temmuz'la arasındaki düşüş hırsızlığa işaret edebilir.

Kış, ilkbahar ve hasat sonrası taramaları verim tahmini üretmez. Bu taramalarda aşama çalışmaz. Erkek ağaçlarda salkım yoktur. Envanterde cinsiyeti bilinen erkek ağaçlar ilk sürümde ayrı tutulmaz; tespit onlarda sıfıra yakın sayar (§12).

## 3. Veri akışı

```mermaid
flowchart LR
    CR["crops.json + kesitler<br/>(crops aşaması, ağaç başına 4 yön)"] --> D["Tespit<br/>color · onnx (Faz 2)"]
    D --> DT["detections.json"]
    D --> A["Ağaç başına görünen sayı<br/>yön sayısına göre düzeltme"]
    LC["crown.json (isteğe bağlı)<br/>taç hacmi"] --> M
    A --> M["Model<br/>görünen → toplam → kg"]
    MP["model.json<br/>katsayılar + kalibrasyon bilgisi"] --> M
    M --> Y["yield.json<br/>ağaç + parsel, p10 / p50 / p90"]
    REF["Referans ağaçlar<br/>elle sayım, hasat tartımı<br/>(repoya girmez)"] --> CAL["yield calibrate"]
    Y --> CAL
    CAL --> MP
```

Girdi, işleme hattının mevcut `crops` aşamasının çıktısıdır: ağaç başına en fazla dört yönden (K, D, G, B) kesilmiş 1024 piksellik perspektif görüntüler ve her birinin geometrisi (`orchados.tree_crop/1`: uzaklık, görüş açısı, eğim). LiDAR'lı taramada `lidar crown` aşamasının `crown.json`'u varsa taç hacmi modele girer. Yoksa model hacimsiz katsayılarla çalışır.

Komutlar (`services/pipeline/`):

```bash
uv run orchados-pipeline yield synth /tmp/verim --rows 2 --trees-per-row 6 --stage blush
uv run orchados-pipeline yield estimate /tmp/verim [--crown /tmp/verim/crown.json] [--model model.json]
uv run orchados-pipeline yield eval /tmp/verim/yield/yield.json /tmp/verim/truth.json
uv run orchados-pipeline yield calibrate /tmp/verim/yield/yield.json --truth /tmp/verim/truth.json --out model.json
uv run orchados-pipeline yield calibrate <yield.json>... --reference referans.csv --out model.json
```

Raporlar aynı girdi ve parametrelerle bayt bayt aynıdır ve zaman damgası taşımaz. Bu, LiDAR aşamalarıyla aynı kuraldır.

## 4. Salkım tespiti

Tespit değiştirilebilir bir arayüzdür. Her yöntem bir kesit alır, salkım merkezlerini, yarıçaplarını ve skorlarını döndürür. Yöntem adı ve sürümü rapora yazılır.

**Beklenen salkım boyu.** Bir salkım yaklaşık 10–14 cm çapındadır (parametre `cluster_radius_m`, varsayılan 0,06 m). Kesitin odak uzaklığı f = (boyut / 2) / tan(görüş açısı / 2) ile ağaca uzaklık d bilindiği için salkımın pikseldeki yarıçapı f · r / d olur. Tespit bu boya göre ayarlanır, böylece yakın ve uzak kesitler aynı kuralla sayılır.

Bu hesapta uzaklık ağacın gövdesine değil, tacın kameraya bakan yüzüne göre alınır: d − 0,5 · taç yarıçapı (parametre `front_frac`, en az d / 2). Görünen salkımlar tacın dış yüzündedir ve kameraya gövdeden epey yakındır. Gövde uzaklığıyla hesaplanan boy, büyük taçlarda tek salkımı iki salkım saydırır.

**Ağacın penceresi.** Kesit ağaca ortalanmıştır ama kenarlarda komşu ağaçlar görünür. Yalnız merkezden yatayda f · (taç yarıçapı) / d piksel içindeki tespitler sayılır. Taç yarıçapı varsa `crown.json`'dan alınır, yoksa parametredir (`crown_width_m` / 2, varsayılan 2,5 m).

**`color` (Faz 1, sürüm 0.1.0).** Renk tabanlı başlangıç yöntemidir:

1. Görüntü Lab renk uzayına çevrilir.
2. Kabuk rengindeki pikseller seçilir. Kızarmış kabukta a* yüksektir. Sarımsı yeşil kabuk, koyu yapraktan daha açık ve daha sarıdır (L*, b*).
3. Maske açılıp kapanır (morfoloji). Bağlı bileşenler bulunur.
4. Beklenen salkım alanının belirli bir oranından küçük bileşenler atılır.
5. Büyük bir bileşen, beklenen alana bölünerek birden çok salkım sayılır. Bu, birbirine değen salkımları ayırır.

Eşikler sentetik görüntülerde ayarlandı. **Gerçek görüntüde doğruluğu bilinmiyor.** Özellikle Temmuz'un yeşil salkımında zayıf kalması beklenir. Yöntem, Faz 2'de eğitilmiş model gelene kadar iskeletin uçtan uca çalışmasını sağlar.

**`onnx` (Faz 2).** Eğitilmiş bir nesne tespit modeli ONNX biçiminde dışa aktarılır ve CPU'da çalıştırılır. Eğitim verisi ilk yaz taramasının kesitlerinden etiketlenir: birkaç yüz kesit, sentetik ön eğitimin üstüne. Etiketleme CVAT'ta yapılır (karar §12, aşağıda "Etiketleme"). Eğitim ve model dosyası repoya girmez. Model hash'i ve sürümü rapora yazılır.

**Etiketleme (CVAT).** Etiketleme açık kaynaklı CVAT ile, kendi makinemizde yapılır. Kurulum ve akış: [deploy/cvat/README.md](../deploy/cvat/README.md). Hat ile CVAT arasında COCO 1.0 biçimi kullanılır. Bu, CVAT'ın kendi dışa aktarım biçimidir.

- **Dışa aktarma:** `yield labels export` kesit çalıştırmalarından bir parti yazar: `images/`, `annotations.zip` ve `manifest.json` (`orchados.label_batch/1`). `--prelabel` verilirse renk tespitinin kutuları ön etiket olur.
- **İçe alma:** `yield labels import`, CVAT'tan dışa aktarılan zip'i `labels.json`'a (`orchados.cluster_labels/1`) çevirir. Etiketler görüntünün SHA-256'sına bağlanır.
- **Değerlendirme:** `yield labels eval`, tespiti etiketlere karşı ölçer.

Partiler saha verisidir ve repoya girmez.

Etiketleme kuralları:

- **Tek etiket:** `nut_cluster`, dikdörtgen.
- **Bütün görüntü kutulanır.** Görüntüdeki her görünen salkım kutulanır, komşu ağaçlarınki de. Pencereyi tahmin aşaması uygular, etiket uygulamaz.
- **Kısmen görünen salkım:** Görünen kısmı kabaca üçte birden fazlaysa kutulanır. Kutu salkımın görünen kısmını sarar.
- **Birbirine değen salkımlar:** Ayırt edilebiliyorsa ayrı kutulanır, edilemiyorsa tek kutu olur.
- **Boş görüntü:** Salkımı olmayan görüntü boş bırakılır. Partide olup kutusu olmayan görüntü "sıfır salkım" sayılır. Bu yüzden görev bitmeden dışa aktarılmaz.
- **Denetim:** Her partide görüntülerin onda biri ikinci bir kişiye de etiketletilir. İki kişinin sayıları arasındaki fark kaydedilir.

## 5. Görünenden toplama

Kesitten yalnız tacın dış yüzü görünür. Tacın içindeki ve arka yüzdeki salkımlar sayılamaz. Model bu yüzden görünen sayıyı bir düzeltmeyle toplama çevirir.

**Ağacın görünen sayısı.** Yönlerin sayıları toplanır: V = Σ yön sayısı. Dört yönden daha az kesit varsa toplam dört yöne ölçeklenir: V₄ = V · 4 / n_yön. Komşu yönlerin örtüşmesi, yani aynı salkımın iki kesitte birden sayılması, model katsayısının içinde kalır. Kalibrasyon bunu kendiliğinden düzeltir.

**Model.** Logaritmik doğrusal bir regresyondur:

> ln(N + 1) = β₀ + β₁ · ln(V₄ + 1) + β₂ · ln(max(H, H_min))

- N: toplam salkım
- H: taç hacmi (m³)
- H_min: hacim tabanı, 0,5 m³

Büyük ve sık taç daha çok salkım gizler, bunu β₂ taşır. Hacim yoksa ayrı katsayılarla hacimsiz model kullanılır: ln(N + 1) = γ₀ + γ₁ · ln(V₄ + 1). Kalibrasyon iki modeli de oturtur. Artıkların standart sapması σ ağaç başına belirsizliktir.

**Ağaç durumu:**

| Durum | Anlamı |
| --- | --- |
| `ok` | En az iki yönden kesit var |
| `one_side` | Tek yönden kesit var. Tahmin yazılır, güven düşük (0,5) |
| `no_crops` | Kesit yok. Tahmin yazılmaz, parsel toplamında ayrıca sayılır |

## 6. Kilogram ve belirsizlik

**Yaş verim.** Ağacın yaş verimi N · m'dir. m, ortalama yaş salkım kütlesidir (kg). Kalibrasyonsuz başlangıç değeri 0,05 kg'dır. Bu **kaba bir tahmin, doğrulanmadı**; hasat tartımıyla kalibre edilir (§7). Kuru kabuklu verime çevirme oranı (`dry_fraction`) bilinmediği için ilk sürümde boştur. Boşken yalnız yaş kg yazılır.

**Ağaç aralığı.** ln(N + 1) normal dağılır (σ). p10, p50 ve p90 bu dağılımdan hesaplanır. kg aralığına m'nin bağıl belirsizliği de eklenir.

**Parsel toplamı.** Toplam, ağaçların beklenen değerlerinin toplamıdır. Belirsizliğin iki kaynağı vardır:

- **Ağaçtan ağaca rastgele hata.** Birbirinden bağımsızdır, ağaç sayısı arttıkça toplamda göreli olarak küçülür.
- **Ortak (sistematik) hata.** Kalibrasyonun kendi hatasıdır: az referans ağaçla oturtulmuş katsayılar ve m bütün ağaçları aynı yöne kaydırır. Bu hata ağaç sayısıyla küçülmez. Parsel düzeyinde baskın olan budur.

Sistematik bağıl hata kalibrasyonda hesaplanır: √(σ² / n_ref + bağıl_m²). Sentetik ön modelde parametredir, varsayılan 0,30. Toplam varyans, iki kaynağın varyanslarının toplamıdır. p10 ve p90 normal yaklaşımla verilir ve sıfırın altına inmez.

**Hedef doğruluk** (kaba tahmin, doğrulanmadı): Kalibrasyondan sonra parsel düzeyinde ±%15–25. Ağaç düzeyinde tahmin güvenilir değildir. Ağaç değerleri parsel toplamının ve haritanın yapı taşıdır, tek başına karar dayanağı değildir.

## 7. Kalibrasyon

**Referans ağaç protokolü (Faz 3):**

1. **Ağaç seçimi.** Pilot parsellerde 30–50 dişi ağaç seçilir. Ağaçlar büyüklük sınıflarına (genç, verimli, yaşlı) ve meyve yüküne yayılmalıdır.
2. **Elle sayım.** Ağustos başı ziyaretinde, tarama ile aynı hafta, bu ağaçların salkımları elle sayılır. Bir kişi sayar, bir kişi işaretler. Ağaç dört çeyreğe bölünür.
3. **Hasat tartımı.** Hasatta bu ağaçların ürünü ayrı brandada toplanır ve yaş olarak tartılır.
4. **Kayıt.** Sonuç bir CSV'ye yazılır: `tree_id,cluster_count,harvest_kg_fresh`. İki sütundan biri boş olabilir. Bu dosya saha verisidir, **repoya girmez**.

**`yield calibrate`.** Referansları, aynı taramanın `yield.json`'undaki görünen sayılar ve hacimlerle eşleştirir.

- Elle sayım varsa sayı modeli (β, γ, σ) oturtulur.
- Tartım varsa m = Σ kg / Σ N oturtulur. N, elle sayım varsa sayımdır, yoksa modelin tahminidir. m'nin bağıl belirsizliği ağaç oranlarının dağılımından çıkar.
- En az 8 eşleşen ağaç gerekir.
- Çıktı yeni bir `model.json`'dur. Kalibrasyon bilgisini (`status: field`, ağaç sayısı, girdilerin hash'i) taşır. Kimliği içeriğinin hash'idir.

**Ziyaret başına ayrı kalibrasyon.** Model, salkımın görünüşüne göre ayrı kalibre edilir. Temmuz'un yeşil salkımı ile Ağustos başının kızaran salkımı ayrı modeller ister, çünkü tespit iki aşamada aynı oranda salkım yakalamaz. Sentetik denemede kızaran kabuğa oturtulmuş model, kırmızı kabukta toplamı yaklaşık %30–40 fazla, yeşil kabukta yaklaşık %45–50 eksik tahmin etti (§8). Model dosyası bu yüzden ziyaretin kabuk aşamasıyla birlikte seçilir. Aşama görüntüden çıkarılır (§12). Faz 2'de aşama `model.json`'a yazılır.

Eski model silinmez. Her tahmin hangi modelle yapıldığını taşır. Bu, "ölçümler sürümlüdür" kuralıdır.

**Sentetik ön model.** Repodaki varsayılan model sentetik doğru cevapla oturtulmuştur (`status: synthetic`). Yalnız iskeletin çalışmasını sağlar. Bu modelle yapılan tahmin raporda `uncalibrated` diye işaretlenir.

**Hasat arabası.** İleride hasat arabası her brandayı konumuyla tartarsa ağaç ya da sıra başına tartım kendiliğinden toplanır. Kalibrasyon o zaman yalnız referans ağaçlara bağlı kalmaz, her hasatta büyür. Bu ayrı bir iştir.

## 8. Sentetik veri

`yield synth` bir sentetik "kesit çalıştırması" yazar: `crops.json` ve kesitler, gerçek `crops` aşamasıyla aynı sözleşmede. Yanına `trees.json`, `crown.json` ve doğru cevap (`truth.json`) gelir.

**Sahne.** Sıralı bir parseldir: varsayılan 2 sıra × 6 ağaç, sıra arası 8 m, ağaç arası 7 m. Taç yarıçapı 1,0–2,2 m.

- **Taç:** Ağacın tacı, taç hacmini dolduran yüzlerce küçük yaprak öbeğinden (küre) oluşur. Öbekler arasında boşluklar kalır.
- **Salkımlar:** Sayı, taç yüzeyi ve ağacın meyve yüküyle orantılıdır, rastgele dağılır. Konumları dış yüzeye yakın yoğunlaşır ama bir kısmı tacın içindedir. Her salkım, dikeyde uzamış birkaç küçük küreden oluşur.
- **Renk:** Kabuk aşamasına (`green`, `blush`, `red`) göre değişir.
- **Sahnenin geri kalanı:** Gökyüzü, toprak ve komşu ağaçlar da görüntüye girer.

**Görüntüleme.** Kamera her ağaca dört yönden 3–4 m uzaktan bakar (tacın yüzünden en az 0,8 m). Kamera yüksekliği 2,0 m'dir. Görüş açısı ve eğim `crops` aşamasının kuralıyla hesaplanır. Görüntü, kürelerin z-tamponuna basılmasıyla çizilir. Her piksel hangi nesneye ait olduğunu da tutar.

**Doğru cevap:**

- Ağaç başına toplam salkım sayısı.
- Kesit başına görünen salkımların listesi: piksel merkezi, yarıçapı ve görünen alan oranı. Görünen alanının en az %30'u önde olan salkım görünür sayılır.

**Neyi doğrular, neyi doğrulamaz.** Sentetik veri şunları doğrular:

- Sayma, pencere, yön düzeltmesi ve modelin mantığı.
- Belirsizliğin tutarlılığı.
- Kalibrasyonun katsayıları geri bulması.
- Uçtan uca zincir.

Gerçek görüntünün renk, doku ve ışık çeşitliliğini taşımaz. **Tespit doğruluğu gerçek görüntüde ölçülür** (Faz 2). Sentetik sayılar başarı iddiası olarak kullanılmaz.

**Faz 1 sentetik sonuçları (23 Kasım 2026).** Varsayılan model 4 × 10 ağaçlık, kızaran kabuklu bir parselde (tohum 7) oturtuldu. Sonuçlar başka tohumlu üç adet 2 × 6 ağaçlık parselden:

| Kabuk | Tespit kesinliği | Tespit duyarlılığı | Ağaç sayım hatası (ortalama, mutlak) | Parsel hatası | Gerçek değer p10–p90 içinde |
| --- | --- | --- | --- | --- | --- |
| Kızaran (`blush`), model aynı aşamadan | 0,89–0,93 | 0,81–0,86 | %15–19 | −%0,2 ile +%11 | 3 parselde 3 |
| Kırmızı (`red`), model kızaran kabuktan | 0,75–0,82 | 0,89–0,94 | %31–36 | +%31 ile +%41 | 3 parselde 3 |
| Yeşil (`green`), model kızaran kabuktan | 0,84–0,92 | 0,39–0,45 | %51–56 | −%44 ile −%51 | 3 parselde 0 |

Bu sonuçlardan çıkanlar:

- Aynı aşamada kalibre edilen model, sentetik sahnede parsel toplamını iyi buluyor. Sentetik sahne gerçek bahçeye benzemediği için bu sayılar gerçek doğruluk hakkında bir şey söylemez. Yalnız iskeletin doğru çalıştığını gösterir.
- Aşama değişince model sistematik olarak sapıyor. %30'luk sistematik hata payı bu sapmayı karşılamıyor. Ziyaret başına ayrı kalibrasyon bu yüzden şart (§7).
- Yeşil salkım renkle yakalanmıyor. Temmuz tahmini için eğitilmiş model (Faz 2) gerekli.

## 9. Çıktı: `yield.json`

Şema `orchados.yield_estimate/1`. Varsayılan konum `<kesit çalıştırması>/yield/yield.json`, yanında `detections.json` (`orchados.yield_detections/1`). Alanlar:

- **Üretici:** `producer` (hat, sürüm, parametre hash'i), `method` (`yield_estimate`), `method_version`, `detector` ve `detector_version`.
- **Model bilgisi:** `model_id` ve `calibration`. `calibration` şunları taşır: `status` (`synthetic` · `field`), `n_trees`, `uncalibrated` (yalnız `field` değilse doğru).
- **Kimlik:** `session_id` ve `parcel_id` (verilirse).
- **`trees[]`:** `tree_id`, `slot_code`, `status`, `sides`, `visible_count`, `visible_count_4`, `crown_volume_m3`. Tahmin alanları üçer değerdir (p10, p50, p90): `clusters` ve `yield_kg_fresh`.
- **`parcel`:**
  - Ağaç sayıları: `trees_total`, `trees_estimated`, `trees_without_crops`.
  - Tahminler: `clusters` ve `yield_kg_fresh` (p10, p50, p90), `systematic_rel`.
- **`measurements[]`:** LiDAR raporlarıyla aynı satır biçimi (`tree_id`, `metric`, `value_numeric`, `unit`, `uncertainty`, `confidence`, `method`, `method_version`). Metrik kodları §10'da. Faz 2'de yükleme bu satırları `public.measurement`'a çevirir.

`detections.json` kesit başına tespitleri tutar: x, y, yarıçap, skor ve pencerede olup olmadığı. Ayrıca kesitin yönü, ağaç kimliği ve görüntü yolu vardır. `yield eval` tespit kesinliğini ve duyarlılığını bu dosyadan hesaplar.

## 10. Veritabanı ve gösterim (Faz 2)

Yeni metrikler ([veri-modeli.md](veri-modeli.md#metrik-kaydı-örnekleri)):

| Kod | Birim | Konu | Karnede |
| --- | --- | --- | --- |
| `visible_cluster_count` | adet | ağaç | Hayır |
| `cluster_count_estimate` | adet | ağaç | Hayır |
| `yield_estimate_kg` | kg (yaş) | ağaç | Hayır |
| `parcel_yield_estimate_kg` | kg (yaş) | parsel | Kalibrasyon tutarsa, p10–p90 aralığıyla (karar §12) |

Hepsi `algorithm` kaynaklıdır. Yöntem `yield_estimate` ve sürümüyle yazılır. Belirsizlik zorunludur: (p90 − p10) / 2,563, yani normal yaklaşımla 1 sigma. Yükleme yolu, LiDAR yüklemesindeki gibi bir veritabanı fonksiyonudur. Kalibre edilmemiş modelle yapılan tahminler yazılabilir ama yalnız kurum rollerine görünür. Ayrıntısı Faz 2 tasarımında. Demo verisine girmesi ayrıca kararlaştırılır.

Uzman ve operasyon ekranlarında ağaç ve parsel tahmini gösterilir. Uzman paneli ağaç incelemesinde görünen salkım sayısını `fruit_load_scale` sorusunun yanında görür. İkisinin uyuşmaması kendi başına bir denetimdir.

## 11. Fazlar ve takvim

Sabit dış çapalar: **Temmuz 2027 yaz ziyareti**, **Ağustos 2027 başı hasat öncesi ziyareti**, **Eylül 2027 hasadı**. Bunlar kaymaz. Kaçarlarsa iş bir yıl kayar.

| Faz | Ne zaman | Ne |
| --- | --- | --- |
| 1 | Şimdi (kış) | Sentetik veriyle iskelet: `yield synth`, `color` tespiti, model, belirsizlik, `yield estimate`, `calibrate`, `eval`. Plan: [2026-11-23-verim-tahmini-faz1.md](superpowers/plans/2026-11-23-verim-tahmini-faz1.md) |
| 2a | Temmuz 2027'den önce | Veritabanı metrikleri ve yükleme, uzman ve operasyon ekranları, kabuk aşamasının görüntüden sınıflandırılması ve aşamaya göre model seçimi, etiketlerin veritabanına yazılması, EVREN denemesi, sentetik ön eğitimli tespit modeli |
| 2b | Temmuz 2027 taramasından sonra | Kesitlerin etiketlenmesi, `onnx` tespitinin eğitimi ve gerçek kesitlerde kesinlik ve duyarlılık |
| 3 | Ağustos başı ve Eylül 2027 | Referans ağaçlarda elle sayım ve hasat tartımı, `yield calibrate`, parsel düzeyinde doğruluk, sahibe gösterim kararı |
| Sonra | — | İki ziyaret arası düşüşün hırsızlık şüphesine bağlanması, yıldan yıla periyodisite, hasat arabasının tartımıyla kalibrasyon |

## 12. Kararlar ve açık sorular

**Kararlar (23 Kasım 2026, sahip):**

- **Sahibe gösterim.** Sahibe yalnız parsel toplamı gösterilir, p10–p90 aralığıyla birlikte. Bunun şartı, Faz 3 kalibrasyonunun hedef doğruluğu (§6) tutturmasıdır. Ağaç düzeyindeki tahmin sahibe gösterilmez. Kalibre edilmemiş modelin tahmini sahibe hiç gösterilmez.
- **Kabuk aşaması görüntüden çıkarılır.** Personel sorusu olmaz. Faz 2a'da tespit edilen kabukların renginden ziyaretin aşaması (yeşil, kızaran, kırmızı) sınıflandırılır. Aşama `yield.json`'a yazılır ve modeli o seçer. Aşamalar arasında kalan, karışık bir parsel raporda işaretlenir.
- **Etiketleme hazır bir araçla, CVAT ile yapılır** (CVAT kararı 23 Kasım 2026, §4 "Etiketleme"). Ofis aracına etiketleme kipi eklenmez. Etiketler COCO biçiminde içe alınır, sonra veritabanına yazılır ([veri-modeli.md](veri-modeli.md#etiketli-veri-gövde-tıklamaları); Faz 2a). Değerlendirilen araçlar:
  - **CVAT (seçildi):** Açık kaynaklıdır, kendi makinemizde Docker ile çalışır. Dikdörtgen etiketleme yapar, YOLO ve COCO biçiminde dışa aktarır, modelle ön etiketleme destekler.
  - **EVREN:** Savunma Sanayii Başkanlığı'nın yapay zeka platformudur (`evren.ssyz.org.tr`). Etiketleme, ön etiketleme (SAM-2, YOLO) ve GPU'da YOLO eğitimi sunduğu söyleniyor. Şunlar netleşmeden gerçek kesit yüklenmez: eğitilen ağırlığın (ONNX) dışarı alınabilmesi, etiketlerin dışa aktarım biçimi, verinin saklanması ve kimin erişebildiği, veri ve modelin sahipliği, şirket hesabı. Önce sentetik kesitlerle (`yield synth`) küçük bir deneme yapılır.

**Açık sorular:**

- **Salkım kütlesi ve kuru oranı.** Başlangıç değerleri (0,05 kg yaş salkım, kuru oranı boş) doğrulanmadı. Pilotta tartılır.
- **Erkek ağaçlar.** Envanterde erkek olarak işaretli ağaçlar tahmin dışı mı tutulacak? Ağaç listesi (`trees.json`) bugün cinsiyet taşımıyor.
- **Robotla tarama.** Kit robota takıldığında kamera yüksekliği ve uzaklık değişir. Beklenen salkım boyu geometriden hesaplandığı için yöntem bundan etkilenmez, ama kalibrasyon kamera yüksekliğine göre ayrılabilir.
