# Hedef Veri Modeli: Sensörden Bağımsız

17 Ekim 2026 · Yusuf

Hedef veri modeli dört soruyu ayrı tutar: **neyi** tarif ediyoruz (ağaç, yer, parsel), veriyi **nasıl** topladık (oturum, cihaz, kalibrasyon, ham kayıt), ham veriden **ne ürettik** (panorama, kesit, nokta bulutu) ve **ne bulduk** (ölçüm, değerlendirme, bulgu). Böylece yeni bir sensör, yöntem ya da robot üreticisi geldiğinde şema değişmez; sadece yeni kayıtlar eklenir.

MVP bu modelin bir alt kümesiyle başlar. MVP tablolarından geçiş en sonda.

## Neden gerekli: bir örnek

Aynı ağacın gövde kalınlığı üç farklı yoldan gelebilir:

| Tarih | Yöntem | Değer | Belirsizlik | Kaynak |
| --- | --- | --- | --- | --- |
| Ocak 2027 | Personel, şerit metre | 24,5 cm | ±0,3 cm | Saha personeli |
| Ocak 2028 | LiDAR, silindir uydurma v1 | 25,8 cm | ±1,2 cm | Algoritma |
| Ocak 2029 | LiDAR, silindir uydurma v2 (2028 verisi yeniden işlendi) | 25,1 cm | ±0,8 cm | Algoritma |

Bunlar aynı ağaçta aynı metriğin ölçümleridir; sadece yöntem, sürüm ve belirsizlik farklıdır. Dar bir şemada her yeni yöntem yeni bir sütun ya da tablo ister. Genel şemada her biri `Measurement` tablosunda bir satırdır.

## Katmanlar

```mermaid
erDiagram
    PARCEL ||--o{ SLOT : "içerir"
    SLOT ||--o{ TREE : "barındırır"
    PARCEL ||--o{ SESSION : "ziyaret edilir"
    SESSION ||--o{ CAPTURE : "kaydeder"
    RIG ||--o{ CAPTURE : "ile yakalanır"
    RIG ||--o{ CALIBRATION : "kalibre edilir"
    CAPTURE ||--o{ ASSET : "işlenir"
    ASSET ||--o{ ASSET : "türetilir"
    METRIC_DEFINITION ||--o{ MEASUREMENT : "tanımlar"
    TREE ||--o{ MEASUREMENT : "ölçülür"
    SESSION ||--o{ MEASUREMENT : "üretir"
    MEASUREMENT }o--o{ ASSET : "kanıt"
    TREE ||--o{ ASSESSMENT : "değerlendirilir"
    ASSESSMENT ||--o{ FINDING : "doğurur"
    SESSION ||--o{ OPERATION : "uygular"
```

### 1. Konu: neyi tarif ediyoruz

| Varlık | Temel alanlar |
| --- | --- |
| Org | Kiracı: işletme, kooperatif, sigorta vb. |
| Parcel | Sahibin kullandığı bahçe bölümü; tapu referansı opsiyonel; ana meyve türü (bkz. [Meyve türü](#meyve-türü)) |
| Boundary | Poligon, kaynak, sürüm, sahip onayı |
| Slot (yer) | Kod (S5-12, S5-12a), konum, sıra, pozisyon |
| Tree | Kalıcı kimlik, bağlı olduğu yer, cinsiyet (yalnız Antep fıstığı), aşı, gövde yapısı (tek/çok gövdeli), çeşit, isteğe bağlı tür (karışık bahçe), ilk görülme, durum |
| Zone | Ağaç dışı alanlar: hücre, geçilmez bölge, giriş noktası, sulama hattı |

`Tree` kimliği hiç değişmez. Ağaç kurursa durumu değişir; yerine yeni ağaç dikilirse aynı yere yeni bir `Tree` kaydı bağlanır.

### 2. Toplama: veriyi nasıl topladık

| Varlık | Temel alanlar |
| --- | --- |
| Session | Bahçede yapılan bir oturum (MVP'deki ziyaret); tür (tarama / biçme / ilaçlama / elle kayıt), yapan (ekip ya da robot), tarih, metodoloji sürümü; taramada yöntem (`walk` yürüyüş, elle çekilen arabayla; `atv`; `robot`. `motorcycle` 20 Kasım 2026'dan beri sunulmuyor, eski kayıtlarda kalır ve veritabanı onu kabul etmeye devam eder; migration `20261120100000`) ve ölçülen kamera yüksekliği |
| Device | Üretici, model, seri no, yazılım sürümü; insan kiti ya da robot |
| Sensor | Bir cihaza bağlı sensör: 360° kamera, LiDAR, GNSS, termal, telefon kamerası |
| Rig | Bir oturumda birlikte kullanılan sensörlerin düzeni |
| Calibration | Sensörlerin iç parametreleri ve birbirlerine göre konumları; geçerlilik tarihleri. Rig düzeyindeki kayıtta `extrinsics.lidar_to_antenna_m` LiDAR'dan GNSS antenine kaldıraç kolunu (LiDAR gövde çerçevesi, m) tutar; LiDAR kayıt adımı onu buradan okur; kaydı oturumun kitine ve başlangıç zamanına göre (`valid_from ≤ t < valid_to`) kendisi bulur ([arayuzler.md](arayuzler.md#kayıtlı-nokta-bulutu)). Kit robota takılacaksa `extrinsics.kit_mount` sensör pozlarını robotun `kit_mount` frame'inde tutar; `chip_id` kitin kimlik çipine yazılan numaradır. İkisi de yazıldıktan sonra değişmez, yeniden kalibrasyon yeni kayıttır ([arayuzler.md](arayuzler.md#kit-kimlik-çipi)) |
| Capture | Ham kayıt: dosya, zaman aralığı, rig, kalibrasyon sürümü (video, MCAP, GNSS ham, fotoğraf) |

### 3. Ürün: ham veriden ne ürettik

| Varlık | Temel alanlar |
| --- | --- |
| Asset | Türetilmiş dosya: panorama, ağaç kesiti, yörünge, nokta bulutu, ağaç bulutu. Tür, dosya hash'i, poz, kalite skoru, **kaynak kayıtlar** ve **üreten hat + sürüm + parametre hash'i** |

Her ürün, hangi ham kayıttan ve hangi hat sürümüyle üretildiğini bilir. Hat güncellendiğinde ham kayıt hâlâ duruyorsa ürünler yeniden üretilebilir; eski ürünler sürümleriyle birlikte kalır.

### 4. Bulgu: ne bulduk

| Varlık | Temel alanlar |
| --- | --- |
| MetricDefinition | Metrik kaydı: kod, ad, birim, değer tipi (sayı / ölçek / kategori / evet-hayır), geçerli dönemler, karnede gösterilip gösterilmediği |
| Measurement | Konu (ağaç, yer, parsel ya da bölge), metrik, değer, birim, belirsizlik, yöntem + sürüm, kaynak (personel / algoritma / AI / uzman), oturum, kanıt ürünleri, ölçüm zamanı |
| Assessment | Yargı: genel sınıf; dayandığı ölçümler; kaynak (AI / model / uzman); güven |
| Finding | Raporlanan bulgu: tür, önem, açıklama, öneri, kanıtlar, onaylayan |
| Operation | Bahçeye yapılan işlem: biçilen alan, ilaç ürünü, doz, reçete no, toprak işleme alanı; yapan (insan ya da robot) |

`Operation`, robotların yaptığı işleri ve elle girilen işleri aynı yerde tutar. Böylece bir ölçümdeki değişim, öncesindeki işlemlerle (budama, ilaçlama) ilişkilendirilebilir.

## Metrik kaydı örnekleri

| Kod | Birim | Yöntemler | Dönem | Karnede |
| --- | --- | --- | --- | --- |
| `dead_branch_scale` | 0–3 | personel sorusu, AI görsel, uzman | Tümü | Evet |
| `crown_diameter` | m | LiDAR (`lidar_crown`), fotogrametri | Yapraklı | Evet |
| `crown_volume` | m³ | LiDAR (`lidar_crown`, dışbükey zarf) | Yapraklı | Evet |
| `tree_height` | m | LiDAR (`lidar_crown`) | Tümü | Evet |
| `crown_base_height` | m | LiDAR (`lidar_crown`) | Tümü | Hayır (portalda taç çizimi için) |
| `size_class` | fidan / genç / verimli / yaşlı | LiDAR önerisi (`lidar_crown`, taç çapından) | Yapraklı | Hayır (ofis ve uzman için öneri) |
| `trunk_diameter_h30` | cm | şerit metre, LiDAR silindir uydurma | Tümü | Evet |
| `scaffold_branch_count` | adet | uzman gözlemi, QSM (`lidar_qsm`) | Kış | Evet |
| `fractal_dimension` | — | QSM, kutu sayma (`lidar_qsm`) | Kış | Hayır (araştırma) |
| `wood_volume` | m³ | QSM (`lidar_qsm`) | Kış | Hayır (araştırma) |
| `pruned_wood_volume` | m³ | iki kış taramasının farkı (`lidar_pruning`) | Kış | Değerlendirilecek (araştırma) |
| `pruned_wood_fraction` | oran | iki kış taramasının farkı (`lidar_pruning`) | Kış | Değerlendirilecek (araştırma) |
| `pruning_cut_count` | adet | iki kış taramasının farkı (`lidar_pruning`) | Kış | Evet |
| `fruit_load_scale` | 0–3 | personel, AI görsel, uzman | Yaz | Evet |
| `canopy_temp_delta` | °C | termal | Yaz | Değerlendirilecek |
| `weed_height` | kısa / orta / uzun (parsel) | personel sorusu | İlkbahar, yaz | Evet |
| `visible_cluster_count` | adet | kesitlerde salkım tespiti (`yield_estimate`); planlanan, İP18 Faz 2 | Yaz | Hayır |
| `cluster_count_estimate` | adet | görünen sayı + taç hacmi modeli (`yield_estimate`); planlanan, İP18 Faz 2 | Yaz | Hayır |
| `yield_estimate_kg` | kg (yaş) | `yield_estimate`; planlanan, İP18 Faz 2 | Yaz | Hayır |
| `parcel_yield_estimate_kg` | kg (yaş, parsel) | ağaç tahminlerinin toplamı, sistematik hatayla (`yield_estimate`); planlanan, İP18 Faz 2 | Yaz | Kalibrasyon tutarsa, aralıkla (karar: [verim-tahmini.md](verim-tahmini.md) §12) |

Yeni bir ölçüm türü eklemek, bu tabloya bir satır eklemek demektir. LiDAR satırlarının yöntemleri ve doğruluğu: [lidar-olcumleri.md](lidar-olcumleri.md); verim satırlarınınki: [verim-tahmini.md](verim-tahmini.md). Algoritmanın yazdığı `pruning_status` ve `size_class` birer öneridir; ağacın `age_class` özelliğini ve budama kararını ofis ya da uzman verir.

## Kurallar

- **Yöntem önceliği:** Aynı metrik birden çok yöntemle ölçüldüğünde karnede hangisinin gösterileceği metrik başına tanımlanır (örneğin gövde kalınlığında önce LiDAR v2, yoksa şerit metre). Diğer değerler kaybolmaz.
- **Yöntemler arası tutarlılık:** Yeni bir yöntem devreye girmeden önce, aynı ağaçlarda eski yöntemle yan yana ölçülür. Aradaki sapma belgelenir; gerekirse düzeltme uygulanır. Böylece zaman serisinde yöntem değişikliğinden gelen sıçramalar ağaçtaki gerçek değişim sanılmaz.
- **Belirsizlik:** Sayı ve ölçek değerli her ölçüm bir belirsizlik değeri taşır (zorunlu). Kategori ve evet/hayır değerlerinde belirsizlik boş bırakılabilir: personelin "kuru dal var mı?" sorusuna verdiği cevabın sayısal bir hata payı yoktur, uydurulmuş bir değer (ör. 0) yanıltıcı olur. Bu değerlerin güvenilirliği kaynak, yöntem ve gerekiyorsa `confidence` (0–1) ile ifade edilir. Karne, belirsizliği yüksek değişimleri "anlamlı değişim" olarak göstermez.
- **Evet/hayır değerleri:** Ayrı bir değer tipi (`boolean`) ve sütunu (`value_boolean`) vardır; 0/1 ölçeğine ya da `yes`/`no` kategorisine sıkıştırılmaz. Saha uygulamasının personel cevapları (`value_bool`) buraya yazılır. Evet/hayır metriğinin birimi yoktur.
- **Gösterilecek değer:** Bir ağaç için birden çok değerlendirme ya da aynı metrik için birden çok ölçüm varsa, karne ve harita tek bir değer gösterir. Sıra:
  1. **En yeni oturum kazanır.** Oturumun zamanı başlangıcıdır (`started_at`; yoksa planlanan gün, o da yoksa kayıt zamanı). Oturuma bağlı olmayan bir satırda satırın kendi zamanı (`assessed_at` / `measured_at`) kullanılır. Böylece eski bir uzman görüşü, sonraki bir ziyaretin sonucunu gölgelemez.
  2. **Aynı oturum içinde kaynak karar verir:** değerlendirmede uzman > model > AI; ölçümde uzman > algoritma > personel > AI.
  3. **Eşitlikte** satırın zamanı, sonra kayıt zamanı (`created_at`), sonra kimlik.

  Sahip ve izleyici yayımlanmamış oturumları görmediği için onlar için en yeni **yayımlanmış** oturum geçerlidir; kurum rolleri yayımlanmamış daha yeni bir oturumu görür. Veritabanında `tree_latest_assessment` ve `tree_latest_measurement` görünümleri bu kuralı uygular (`session_time` sütunu seçilen oturumun zamanıdır); diğer değerler silinmez. Metrik başına yöntem önceliği (yukarıda) tanımlandığında 2. adım onunla değiştirilecek.
- **Yayın:** Bir oturumun sonuçları (ham kayıt, ürün, ölçüm, değerlendirme, bulgu) sahip ve izleyiciye ancak oturum `published` durumuna geçince görünür. Kurum rolleri (saha personeli, uzman, operasyon) her zaman görür. Oturuma bağlı olmayan kayıtlar (parsel, sınır, yer, ağaç) ve oturum satırının kendisi bundan etkilenmez. Kural veritabanında satır bazlı yetkiyle uygulanır; görünümler ve medya dosyaları da aynı kurala uyar. Yayın sadece uzmanın çağırdığı `publish_session` fonksiyonuyla yapılır; ziyaretteki her aktif ağacın uzman değerlendirmesi olmalıdır. Yayın geri alınamaz; yayımlanmış ziyaretin değerlendirme ve bulguları değiştirilemez, uzman ölçümü eklenemez (düzeltme yeni ziyaretle yapılır). Saha personelinin, algoritmanın ve AI'ın geç gelen ölçümleri eklenebilir.
- **Yeniden hesaplanabilirlik:** Her ölçüm ve ürün, onu üreten hat sürümüne bağlıdır. Yeni bir model eski veriyi yeniden işleyebilir; eski sonuçlar da silinmeden sürümleriyle saklanır.
- **Koordinatlar:** Global koordinatlar WGS84'te tutulur; her parsel için ayrıca yerel bir koordinat sistemi tanımlanır (köşe orijinli, metre cinsinden). Robot navigasyonu ve ağaç bazında ölçümler bu yerel sistemde çalışır. Her poz, hangi koordinat sisteminde olduğunu ve belirsizliğini taşır.
- **Zaman:** Tüm zaman damgaları UTC ve GNSS zamanına bağlıdır.
- **Ölçek:** `Measurement` en büyük tablo olacak. Örneğin 5.000 bahçe × yılda 4 ziyaret × 300 ağaç × ~30 metrik, yılda ~180 milyon satır eder. Bu tablo yıla göre bölümlenir; analiz için object storage'da Parquet kopyası tutulur.

## Etiketli veri: gövde tıklamaları

Ofis üçgenleme aracında (İP5) her ağaç konumu, panoramalarda gövdeye yapılan tıklamalardan hesaplanır. Bu tıklamalar ileride bir gövde tespit modelinin eğitim ve değerlendirme etiketleridir; envanterle birlikte `trunk_label` tablosuna yazılır.

| Alan | Anlamı |
| --- | --- |
| `org_id`, `parcel_id`, `session_id` | Kurum, parsel ve envanterin kaydedildiği oturum |
| `panorama_asset_id` | Tıklanan panoramanın `asset` satırı (tam çözünürlük, yoksa önizleme). Yerel geliştirme kaynağında boş |
| `panorama_gps_time_ns` | Panorama karesinin GPS zamanı; aynı karenin tam ve önizleme satırlarını birlikte tanımlar |
| `yaw_deg`, `pitch_deg` | Tıklamanın panorama orta sütununa (`pose.heading_deg`) göre yatay açısı (sağa pozitif) ve yataya göre dikey açısı (yukarı pozitif). Piksel bunlardan çıkar: `x = (yaw/360 + 0,5) × genişlik`, `y = (0,5 − pitch/180) × yükseklik` |
| `azimuth_deg` | Tıklamanın mutlak yönü (`heading_deg + yaw_deg`) |
| `tree_id`, `slot_id` | Tıklanan ağaç ve yeri |
| `unsure`, `moved` | Kişi ağacı "emin değilim" diye işaretledi; ya da üçgenlenen konumu haritada elle kaydırdı (tıklamalar o zaman şüphelidir) |
| `method`, `method_version` | `office_triangulation` ve aracın sürümü |
| `labelled_by`, `labelled_at` | Kim tıkladı, ne zaman |

Kurallar:

- **Ekleme-yalnız:** API kullanıcıları etiket ekler, değiştiremez ve silemez. Kimse güncelleyemez; güvenilir roller (servis rolü) testler ve veri silme talepleri için silebilir. Etiketi olan bir ağaç ya da yer, etiketleri silinmeden silinemez.
- **Sadece kurum rolleri görür:** saha personeli, uzman, operasyon. Sahip ve hissedar görmez. Yazma saha personeli ve operasyonla sınırlı, yalnız kendi adına (`labelled_by = auth.uid()`).
- Etiketler `save_inventory(...)` ile yer ve ağaçlarla aynı işlemde yazılır; bir satır geçersizse hiçbiri yazılmaz.
- Görüntünün kendisi kopyalanmaz; etiket panorama satırını ve karesini gösterir.

## Doğrulama listesi ve envanter onayı

Envanterde ofis üçgenlemesinden sonra belirsiz yerler sahada kontrol edilir (`docs/MVP.md` Modül 2, adım 8–10). Liste bir `verification` oturumuna (doğrulama turu) bağlı kalemlerdir: `verification_item`.

| Alan | Anlamı |
| --- | --- |
| `org_id`, `parcel_id`, `session_id` | Kurum, parsel ve doğrulama turu (`session.kind = verification`) |
| `slot_id`, `tree_id` | Bakılacak yer; kalem açıldığında yerdeki aktif ağaç (boş yerde boş) |
| `reasons` | Nedenler (en az bir): `high_uncertainty` (belirsizlik yüksek), `empty_slot` (boş yer), `unsure` (emin değilim), `multi_stem` (çok gövdeli), `possible_sapling` (fidan olabilir), `off_row` (sıra dışında), `triangulation` (üçgenleme uyarısı), `other` |
| `note` | Ofisin personele notu |
| `status` | `open` (açık), `checked` (bakıldı: sonuç girildi), `closed` (bakılmadan kapatıldı; not zorunlu) |
| `tree_present`, `closeup_capture_id`, `result_note` | Sonuç: yerde ağaç var mı, yakın plan fotoğrafı (`capture`, tür `photo`), not |
| `checked_by`, `checked_at` | Kim, ne zaman baktı ya da kapattı |

Kurallar:

- **Sadece kurum rolleri görür**; sahip ve hissedar görmez. Yazma yalnızca fonksiyonlarla: `create_verification_tour(...)` (saha personeli, operasyon: `planned` bir `verification` oturumu ve kalemleri), `record_verification_result(...)` (saha personeli, operasyon), `close_verification_item(...)` (saha personeli, uzman, operasyon). Saha uygulamasının okuyacağı ve yazacağı alanlar: `docs/arayuzler.md`, "Doğrulama kalemleri".
- **Sonuç envantere işlenir:** "ağaç var" boş yere yeni bir aktif ağaç ekler (`first_seen_session_id` = doğrulama turu); "ağaç yok" yerdeki ağacı `lost` yapar. Yer kodu korunur, ağaç kimliği silinmez.
- Açık kalemi kalmayan tur `captured` olur.
- **Envanter onayı:** `approve_inventory(oturum)` sadece işletmenin uzmanı çağırır. Parselde yer olmalı ve açık kalem kalmamalı; yoksa eksikler hata ayrıntısında döner. Envanter oturumu `publish_session` gibi yayımlanır (`published_at`, `published_by`; bulgular ve uzman değerlendirmeleri imzalayan adına onaylanır), ama her aktif ağacın uzman değerlendirmesi aranmaz. Parsel `inventory_done` olur (izlemedeki parsel durumunu korur).
- **Onaydan sonra kodlama donar:** yayımlanmış bir envanter oturumu olan parselde yerlerin kodu (`row_no`, `position_no`, `suffix`, `kind`) ve konumu (`position`, belirsizlik, yerel koordinat) kimse tarafından değiştirilemez, API kullanıcıları yer silemez, ağaç başka yere taşınamaz. Ağaç özellikleri (cinsiyet, aşı, yaş, çeşit, durum) değişebilir; yeni yer eklenebilir (sonradan dikilen ara ağaç).
- **Saha sınırı:** Saha uygulamasının köşe olaylarından işleme hattı (`orchados-pipeline boundary`) yeni bir `boundary` sürümü yazar: kaynak `field_survey`, köşe belirsizliğiyle. Gerekirse sınır ofiste de çizilebilir. Sahip `approve_boundary` ile onaylar.

## Kapsama raporu

İşleme hattı her taramada kapsama kalite kapısını hesaplar (`docs/metodoloji.md` bölüm 10): her aktif ağaç iki yönden yeterince görüldü mü, parselde kapsanan ağaçların oranı eşiği geçiyor mu, kapsanmayan ağaçlar 10×10 m hücrelerde kümeleniyor mu (kör nokta). Ağaç başına ayrıntı çalıştırma klasöründeki `coverage.json`'da kalır; yükleme sırasında özet `coverage_report` tablosuna yazılır.

| Alan | Anlamı |
| --- | --- |
| `org_id`, `parcel_id`, `session_id` | Kurum, parsel, ziyaret |
| `pipeline`, `pipeline_version`, `params_hash` | Raporu üreten hat, sürümü ve parametre hash'i |
| `active_trees`, `covered_trees` | Aktif (konumlu) ağaç ve kapsanan ağaç sayısı |
| `ratio`, `passed`, `missing_trees` | Sayılardan veritabanında hesaplanır: oran, `ratio >= threshold`, eksik ağaç sayısı |
| `threshold` | Raporun eşiği (hattın parametresi; ilk değer 0,95) |
| `blind_spots`, `blind_spot_cells` | Kör nokta hücre sayısı ve hücreler (hücre no, köşeler, eksik ağaçların yer kodları) |
| `rescan_needed` | Eşiğin altında ya da kör nokta var: ek ziyaret gerekir |
| `missing_slot_codes` | Kapsanmayan ağaçların yer kodları |
| `rule` | Raporun kuralı: hattın kapsama parametreleri (`min_view_score`, `min_directions`, `min_view_spread_deg`, hücre kuralı) |
| `created_by`, `created_at` | Kaydeden (ops kullanıcısı, hat) ve zaman |

Kurallar:

- **Ekleme-yalnız ve sürümlü.** Yazma yalnız `record_coverage_report(oturum, rapor)` ile, operasyon rolüyle (hattın kullanıcısı). Aynı ziyaretin en yeni raporu aynı hat sürümü, parametreler ve sayılarla geliyorsa yeni satır açılmaz; yeniden işleme yeni bir rapor ekler, eskisi kalır. Ziyaretin geçerli raporu en yenisidir.
- **Görünürlük** diğer sonuçlarla aynıdır: kurum rolleri her zaman, sahip ve hissedar ziyaret yayımlandıktan sonra görür (karnede "Denetim güveni").
- **Karar:** `session` üzerinde bir JSON alan yerine ayrı tablo. Gerekçe: ölçümler gibi sürümlü olmalı (yeniden işleme eskiyi silmez), oturum satırını değiştirme yetkisi hatta verilmemeli, alanlar sorgulanabilir olmalı (eşiğin altındaki ziyaretler, envanter onayının denetimi) ve satır bazlı yetki sonuç tablolarıyla aynı kalmalı. Parsel konulu bir `measurement` (ör. `coverage_ratio`) da düşünüldü; ama eşik, sonuç, kör noktalar ve kural tek bir ölçüm değerine sığmıyor.

## LiDAR kaydı ve kapısı

LiDAR'lı kitin taramasında ölçümler (İP16) ve 3D dünya bulutu (İP17), ham kayıttan kayıt adımıyla (`orchados-pipeline lidar register`) üretilen buluttan çıkar. LiDAR ölçümleri sahibe uzman onayı beklemeden gider ([lidar-olcumleri.md](lidar-olcumleri.md) §9); bu yüzden kaydın kalite kararı onların önündeki kapıdır. Her kayıt çalıştırması `lidar_registration` tablosunda bir satırdır. Rapor dosyası ve neden kodları: [arayuzler.md](arayuzler.md#kayıtlı-nokta-bulutu); tasarım ve gerekçe: [superpowers/specs/2026-11-18-lidar-kayit-adimi-design.md](superpowers/specs/2026-11-18-lidar-kayit-adimi-design.md) §5.8, §5.11.

| Alan | Anlamı |
| --- | --- |
| `id` | Satır kimliği; ölçümlerin ve dünya bulutunun taşıdığı `registration_id` |
| `run_id` | Hattın çalıştırma kimliği (`registration.json`); tekil |
| `org_id`, `parcel_id`, `session_id` | Kurum, parsel (ziyaretten) ve ziyaret |
| `method`, `method_version`, `params_hash` | Kayıt yöntemi (`point_lio+gtsam_ppk` …), sürümü, parametre hash'i |
| `ppk_status` | `ppk`, `no_ppk`, `ppk_failed` |
| `metrics` | Kalite ölçütleri (`registration.json` `metrics`) |
| `auto_verdict`, `reasons` | Hattın kararı (`accepted_auto`, `review`, `rejected_auto`) ve neden kodları |
| `status` | `recording` (yükleniyor: ölçümleri ve bulutu henüz yükleniyor), `pending_review` (incelemede), `accepted` (kabul), `rejected` (ret), `superseded` (yerine daha yeni bir kabul geldi) |
| `decided_by`, `decided_at`, `decision_note` | Operasyonun kararı; otomatik kararda boş |
| `created_at` | Kayıt zamanı |

Kurallar:

- **Önce yükleme, sonra etkinleştirme:** Kayıt `recording` durumunda açılır. Bu durumda parsel okuyucuları onun satırlarını görmez, önceki kabulün yerine geçmez ve operasyonun inceleme listesine girmez. Hat ölçümleri ve dünya bulutunu yükledikten sonra kaydı `activate_lidar_registration` ile etkinleştirir; durum `auto_verdict`'ten gelir: `accepted_auto` → `accepted`, `review` → `pending_review`, `rejected_auto` → `rejected`. Yükleme yarıda kalırsa kayıt `recording`'de kalır ve sahip ziyaretin önceki kabulünün değerlerini görmeye devam eder.
- **Ekleme-yalnız:** Satır silinmez. Yeniden işleme yeni bir `run_id` ile yeni satır ekler; eskisi kalır.
- **Karar bir kez:** `pending_review` kayıt yalnız `decide_lidar_registration` ile ve yalnız bir kez `accepted` ya da `rejected` olur (ya da daha yeni bir kabulle `superseded`, aşağıda). `recording` yalnız etkinleştirmeyle ve yalnız kararının verdiği duruma ya da `superseded`'e geçer. Başka tek geçiş `accepted` → `superseded`'dir ve kendiliğinden olur (aşağıda). `rejected` ve `superseded` son durumdur.
- **Ziyarette tek geçerli kabul:** Bir kayıt `accepted` olunca (otomatik ya da operasyon kararıyla) aynı ziyaretin o ana kadar geçerli `accepted` kaydı `superseded` olur. Ziyaretin geçerli kaydı tek `accepted` satırıdır; olmayabilir.
- **Eski kayıtlar kabulün önüne geçmez:** Kabul edilen kayıttan önce açılmış (`created_at`) `pending_review` kayıtlar aynı anda kararsız `superseded` olur ve inceleme listesinden düşer; daha yeni olanlar incelemede kalır. Ziyaretin kabul edilmiş kaydından eski bir kayıt etkinleştirilirse (`accepted_auto` ya da `review`) doğrudan `superseded` olur. Operasyon, kabul edilmiş kayıttan eski bir `pending_review` kaydı kabul edemez (`newer_accepted`, P0001); reddedebilir.
- **`record_lidar_registration(p_session_id, p_payload)`** (yalnız operasyon; hat, `lidar upload`) → satırın kimliği. `p_payload`: `registration.json` (`run_id`, `method`, `method_version`, `params_hash`, `ppk_status`, `metrics`, `verdict`, `reasons`). Satır `recording` olarak açılır. Aynı `run_id` yeniden gelirse yeni satır açılmaz, var olanın kimliği döner. Demo claim'i reddedilir.
- **`activate_lidar_registration(p_id)`** (yalnız operasyon; hat, `lidar upload` ölçümleri ve bulutu yükledikten sonra) → güncel satır. `recording` kaydı kararının durumuna geçirir; `accepted` olursa ziyaretin önceki kabulü `superseded` olur. Zaten etkinleşmiş kayıtta bir şey değiştirmeden satırı döner. Demo claim'i reddedilir.
- **`decide_lidar_registration(p_id, p_accept, p_note)`** (yalnız operasyon) → güncel satır. Kayıt `pending_review` değilse (ikinci karar, yarış) `not_pending` (55000), ziyaretin daha yeni bir kaydı kabul edilmişken kabulde `newer_accepted` (P0001) hatası verir. Ret notu zorunludur. Demo claim'i reddedilir.
- **Tabloyu kim okur:** Kurum rolleri. Parsel okuyucuları (sahip, hissedar, izleyici, demo ziyaretçisi) tabloyu okumaz.
- Migration `private.attach_demo_guard('lidar_registration')` çağırır.

**Kapı (LiDAR ölçümleri, dünya bulutu ve ağaç bulutları):**

- LiDAR yöntemli ölçüm satırı (`lidar_crown`, `lidar_qsm`, `lidar_pruning`) hangi kayıttan geldiğini taşır (`registration_id`, boş olabilir); `world_cloud` ve `tree_clouds` asset'i `pose.registration_id` taşır ([arayuzler.md](arayuzler.md#asset-pose-alanı)).
- `record_lidar_measurements`, `world_cloud` ve `tree_clouds` yüklemesi `recording` kaydı da kabul eder (yükleme etkinleştirmeden önce gelir); `rejected` kaydı reddeder.
- Parsel okuyucuları bir LiDAR ölçümünü, `world_cloud`'u ya da `tree_clouds`'u yalnız kaydı ziyaretin geçerli kabulüyse (`status = accepted`) görür. `recording`, `pending_review`, `rejected` ve `superseded` kaydın satırları ve dosyaları onlara kapalıdır. [Yayın](#kurallar) kuralı ayrıca geçerlidir. Görünümler (`tree_latest_measurement` gibi) ve medya imzası aynı kurala uyar.
- `registration_id`'si boş satırlar bugünkü gibi görünür: bunlar demo, sentetik ve eski verilerdir. Gerçek kit verisinin her zaman kaydı olur, çünkü `lidar upload` kaydı olmayanı `--allow-unregistered` verilmedikçe yüklemez.
- Kurum rolleri hepsini görür; personel dünyasındaki inceleme bunun için var ([3d-dunya.md](3d-dunya.md) §9.4).
- Kabul anında ölçümler ve bulut zaten yüklü olduğu için hemen görünür olur; hattı yeniden çalıştırmak gerekmez. Ret sonrası kapalı kalırlar.
- `record_lidar_measurements`: `registration_id` aynı ziyaretin kaydı olmalıdır, `rejected` bir kayda ölçüm yazılmaz. "Zaten var" denetiminin anahtarı `registration_id`'yi de içerir; yeni çalıştırmanın ölçümleri eskilerin yanına eklenir.
- Mekanizma (sütun ve satır yetkisi ya da görünüm) migration'da seçilir. pgTAP denetler: sahip, hissedar, izleyici ve demo ziyaretçisi bekleyen ya da reddedilmiş bir kaydın ölçümünü ve `world_cloud`'unu göremez; kabulden sonra görür (`80_lidar_registration`; `tree_clouds` için `79_tree_clouds`).

## Müşteri, teklif ve ödeme

İP12 ile müşteri hesabını kendisi açar, başvurur, teklif alır ve öder. Tasarım ve bütün sözleşmeler (sütunlar, fonksiyon imzaları, hata kodları) [musteri-yonetimi.md](musteri-yonetimi.md) §6'da; burada yalnızca özet var. Migration'lar `20261030100000`–`104999` (İP12-A1) ve `20261030105000`–`109999` (İP12-A2).

| Tablo | Şema | Ne tutar |
| --- | --- | --- |
| `org_billing_setting` | public | Kayda açık mı (en fazla bir org), satıcı bilgileri, IBAN, süreler, `identity_number_required`, `allow_fake_payments` ve `legal_gate_enforced` (üretim kapısı, T21; ikisi de yalnız SQL ile) |
| `service_package`, `price_list`, `price_list_item` | public | Paket (yıllık periyodik ziyaret sayısı) ve sürümlü fiyat listesi (dönüm başına birim fiyat, minimum ücret, envanter ücreti, KDV). Yayımlanan sürüm değişmez |
| `service_application`, `application_garden` | public | Başvuru (`B-YYYY-NNNNNN`) ve bahçeleri: konum, kaba sınır, beyan ve doğrulanmış alan. Parsel, ödeme tamamlanınca açılır |
| `quote`, `quote_item` | public | Teklif: girdiler ve tutarlar dondurulur (`quote_guard`, satırlar ekleme-yalnız) |
| `service_order`, `service_order_item` | public | Sipariş, hizmet dönemi, ödenen ve iade edilen tutar |
| `order_installment`, `order_installment_item` | public | Ödeme planı (`installments-v1`): envanter ödemesi ve ziyaret ödemeleri, son günleri, ödenen ve iptal edilen tutar; satır payları. Silinmez, tutarı değişmez ([musteri-yonetimi.md](musteri-yonetimi.md) §5.6, §6.14) |
| `payment`, `payment_item`, `refund` | public | Kart denemesi ya da havale, makbuz numarası, kalem bazında iade. Her ödeme tam olarak bir plan ödemesini öder (`order_installment_id`) |
| `audit_event` | public | Denetim kaydı: aktör ve rolü açıkça verilir, ayrıntıda kişisel veri yok. Ekleme-yalnız |
| `billing_profile`, `payment_billing_snapshot` | private | Fatura bilgisi; TCKN yalnızca gerekirse, anlık görüntüde maskeli |
| `consent_record` | private | KVKK aydınlatma ve açık rızalar, metin sürümüyle. Ekleme-yalnız; hesap silinse de `subject_id` ile kalır |
| `customer_signup`, `signup_attempt` | private | Telefonu doğrulanmayı bekleyen kayıt; oran sınırı için IP, telefon ve e-posta özeti (HMAC) |
| `application_garden_detail` | private | Bahçenin tapu, yetki, erişim notu ve saha kişisi bilgisi |
| `payment_event` | private | Sağlayıcı çağrıları ve bildirimleri (izinli alanlar). Ekleme-yalnız |
| `document_sequence` | private | Belge numarası sayaçları (B, T, S, M, I; yıl başına) |

Kurallar:

- **Para** kuruş cinsinden `bigint`, yanında `currency = 'TRY'`; **alan** m² (`numeric(12,2)`).
- **Görünürlük:** Müşteri kendi satırlarını, işletmenin `ops` kullanıcısı işletmenin satırlarını görür; saha, uzman, sahip ve hissedar faturalama verisi görmez. İç sütunlar (`ops_note`, `provider_token`, `manual_note`, `refund.note` …) **sütun yetkisiyle** gizlidir: `select *` reddedilir, web `BILLING_COLUMNS` (`apps/web/src/lib/billing/columns.ts`) listeleriyle okur. API kullanıcıları bu tablolara yazamaz; her değişiklik `customer_*`, `ops_*`, `signup_*` ya da `payment_*` fonksiyonlarından geçer.
- **Durum geçişleri** koşullu güncellemedir; satır bu arada değiştiyse `state_changed`. Kilit sırası başvuru → teklif → sipariş → ödeme → iade.
- **Silme:** `customer_user_id` `on delete restrict`; testler `testing.purge_billing_users` ile temizler.
- **Hesap eşleştirme:** Self-servis hesap (`app_metadata.signup = 'self'`) e-postayla hiç eşleştirilmez; telefonla eşleşme doğrulanmış telefon ve tamamlanmış kayıt ister (`ops_find_user_id`).
- **Geçiş:** İP12 öncesindeki her KVKK onaylı `owner_profile` için bir `kvkk_notice` rıza kaydı yazıldı (kaynak `ops`, metin sürümü profilden).

### Fonksiyonlar (İP12-A2)

Hepsi `security definer`, `search_path = ''`; hatalar kısa koddur, `detail` yalnızca alan adını taşır. İmzalar [musteri-yonetimi.md](musteri-yonetimi.md) §6.9'da.

| Grup | Fonksiyonlar | Kim |
| --- | --- | --- |
| Fiyat | `public_package_prices`, `price_preview` (kayda açık org, yayımlı liste); `ops_preview_quote`. Hesap tek yerde: `private.price_lines` (`pricing-v1`) | anon + authenticated; ops |
| Teklif | `ops_issue_quote` (doğrulanmış alanlar; açık teklif `superseded`), `ops_issue_parcel_quote` (mevcut parseller: ilk yıl ya da yenileme, yenilemede başlangıç eski bitiş + 1 gün) | ops |
| Müşteri | `customer_accept_quote` (fatura profili, son KVKK aydınlatma kaydı, mesafeli satış ve ön bilgilendirme onayı; toplam 0 ise sipariş hemen aktif), `customer_decline_quote`, `customer_cancel_order`, `customer_payment_instructions`, `receipt_data` | müşteri (makbuz: müşteri ya da ops) |
| Sipariş | `ops_cancel_order`, `ops_extend_payment_due`, `ops_terminate_order` | ops |
| Ödeme | `payment_begin`, `payment_attach_token`, `payment_by_token`, `payment_record_event`, `payment_finalize`, `payment_attempts_to_reconcile` (Edge sözleşmesi `supabase/functions/_shared/payments/db.ts`) | service_role |
| Havale ve inceleme | `ops_record_manual_payment` (bir plan ödemesine ya da açık ödemelere sırayla), `ops_void_manual_payment`, `ops_resolve_payment_review` | ops |
| Ödeme planı | `quote_installment_plan` (teklif sayfası), `package_visit_windows` (herkese açık); `ops_order_installments`, `ops_overdue_installments`, `ops_allow_unpaid_visit` | müşteri ya da ops; ops |
| İade | `ops_request_refund`, `ops_can_process_refund`, `ops_complete_manual_refund`, `ops_cancel_refund`, `ops_resolve_refund`; `payment_refund_claim`, `payment_refund_report` | ops; service_role |
| Back office | `ops_billing_summary`, `ops_customers`, `ops_billing_internal` (iç sütunlar), `ops_orders`, `ops_payments`, `ops_payment_events`, `ops_refunds`, `ops_audit_events` | ops |
| Yardımcı ve zamanlanmış | `private.activate_order`, `private.create_customer_parcel`, `private.open_system_refund`, `private.enqueue_billing_notification`, `private.billing_housekeeping` (her gece), `private.dispatch_payment_reconcile` (10 dakikada bir) | — |

- **Tutulan para:** Siparişin kalan borcu, aktivasyon ve iptal `paid_kurus - refunded_kurus` ile hesaplanır; iade edilmiş havale ödenmiş sayılmaz, tamamı iade edilen sipariş iptal edilebilir.
- **Aktivasyon:** `paid_kurus - refunded_kurus >= total_kurus` olunca tek işlemde her bahçe için `registered` parsel, ayrıntısı, kaba sınırı (v1 `owner_declared`) ve sahip erişimi açılır; hizmet dönemi bir yıldır. Fonksiyon idempotenttir.
- **`payment_finalize`:** Sağlayıcının tutarı ödeme satırıyla karşılaştırılır. Uyuşmazlıkta sonuç `pending_review` olur ve `provider_mismatch` nedenli bir `void` iadesi açılır. Kapalı siparişe düşen başarılı ödeme tam tutarla (`order_closed`), toplamı aşan kısım `overpayment` nedeniyle iade edilir. `succeeded`/`voided` satıra yinelenen çağrı hiçbir şey değiştirmez. `failed` satır yalnızca sağlayıcı paranın çekildiğini bildirirse (geç başarı, `payment.late_success` denetim kaydı) değişir; ops'un reddettiği inceleme (`review_rejected`) değişmez. Uyuşmazlık incelemesindeki satır (`amount_mismatch`, `reference_mismatch`) yalnızca void iadesiyle `voided` olur; o void ops tarafından iptal edilemez. Mutabakat önce `initiated`, sonra token süresinden 10 dakika sonrasına kadar `expired` ve `not_completed` ile `failed`, en son dolandırıcılık incelemesindeki denemeleri listeler; sahte ödeme `allow_fake_payments` kapalıyken başarılı yazılmaz.
- **Canlı deneme:** `pending_review`, ya da süresi dolmamış token'lı `initiated`/`expired` kart denemesi. Token'ı henüz eklenmemiş `initiated` deneme 15 dakika canlı sayılır. Canlı deneme varken sipariş iptal edilmez ve havale kaydedilmez (`payment_in_progress`).
- **İade tavanı:** `tutar + Σ(requested, processing, succeeded)` ödemenin (`coalesce(provider_amount_kurus, amount_kurus)`) ve kalemin tutarını aşamaz; başarısız iadenin yeniden denenmesinde yeniden denetlenir. `retryable = false` iade yeniden gönderilmez; ops `processing` iadeyi ancak sağlayıcı çağrısından 15 dakika sonra elle sonuçlandırır. `refunded_kurus` alanları yalnızca `succeeded`'a geçişte, bir kez artar.
- **Bildirimler:** `notification` artık hesap mesajlarını da taşır (`ref_id` belge kimliği, `vars.ref` belge numarası; parsel ve ziyaret boş). Şablonlar `quote_ready`, `application_rejected`, `payment_received`, `refund_completed`, `payment_reminder`; alıcı başına, şablon ve belge başına bir mesaj (`notification_ref_once`).

## Demo turu (İP13)

Olası müşteriye kısa ömürlü, salt okunur bir demo hesabı açılır; hesap tek bir demo org'unun etkin parsellerine `owner` erişimi alır. Tasarım, sözleşmeler ve hata kodları [demo-turu.md](demo-turu.md) §5–§7'de. Migration'lar `20261101120000`–`120200`. Herkese açık demo yalnızca kendi projesinde çalışır; nesneler her projeye gider ve demo org'u yoksa etkisizdir.

| Tablo | Şema | Ne tutar |
| --- | --- | --- |
| `demo_org` | private | Demo org'u ve turun sınırları: süre (`session_ttl`, 15 dk–24 sa), IP başına saatlik ve günlük başlatma, aynı anda etkin oturum, günlük toplam, oturum başı görüntü eşleme ve PDF, ziyaretçi e-posta alan adı, tur hedefleri (`tour`), veri sürümü, `loaded_at`. En fazla biri `enabled`; etkin satırın `loaded_at` değeri dolu |
| `demo_parcel` | private | Demo org'unun ziyaretçiye açılan parselleri, sırası ve etkinliği. Parsel aynı org'a ait olmalı (tetikleyici). `real_location`: parsel, sahibinin demoya verdiği gerçek bir bahçede; gerçek uydu gözlemi çekilir (varsayılan `false`, [uydu-izleme.md](uydu-izleme.md) §5) |
| `demo_session` | private | Ziyaretçi hesabı başına bir satır: bitiş, kapanış, IP özeti, sayaçlar (`sign_calls`, `pdf_renders`) |
| `demo_attempt` | private | Başlatma sayacı: IP kovası özeti, sonuç (`admitted`, `rate_limited`, `capacity`, `closed`) ve dakika başına tek satır. Sınırlar yalnızca kabul edilenleri sayar; 48 saat tutulur |

Dördüne de `anon` ve `authenticated` için yetki yoktur; RLS açık, politika yok. Ziyaretçi yalnızca `demo_info`, `demo_end`, `demo_hit` fonksiyonlarını çağırır; Edge `demo_admit`, `demo_start` ve temizlik fonksiyonlarını servis rolüyle çağırır.

**Yazma kilidi:**
- `zz_demo_read_only`, `public` ve `private` şemalarındaki her temel tabloda bir `BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ... FOR EACH STATEMENT` tetikleyicisidir. İstekte `app_metadata.demo` claim'i varsa (`authz.is_demo_user()`) `demo_read_only` (42501) yükseltir. Security definer fonksiyonların içindeki yazmaları da yakalar.
- İstisnalar eklenti tabloları ve `private.demo_session`'dır (`demo_end`, `demo_hit`).
- Ayrıca kısıtlayıcı politikalar (`parcel_access`, `question`, `question_reply`, `session` okuma, `storage.objects`) ve `approve_boundary`, `owner_invite_viewer`, `owner_cancel_viewer_invitation` başında `assert_not_demo` vardır.
- **Zorunluluk:** Tablo ekleyen her migration `select private.attach_demo_guard('<tablo>');` çağırır. pgTAP `43_demo_write_guard` eksik tabloyu bulur.
- **Migration sırası:** `db push --include-all` eski zaman damgalı bir migration'ı IP13-A'dan sonra uygulayabilir. Her yayına alma iş akışı push'tan sonra `private.attach_demo_guards()` çalıştırır ve `private.demo_guard_drift()` satır döndürürse başarısız olur (`20261101120300_demo_guard_drift.sql`).
- Demo ziyaretçisi `session` tablosunda yalnızca yayımlanmış ziyaretleri görür (`session_demo_select`, kısıtlayıcı); sıradan sahip incelemedeki ziyareti de görür.
- Bildirimler (`enqueue_notifications`, `enqueue_billing_notification`) demo org'larını ve demo hesaplarını atlar; `save_ai_assessment` demo org'unun ziyaretini `demo_org_no_ai` ile reddeder; demo org'unda `org_billing_setting` kayıt ya da sahte ödeme açamaz (`demo_billing_forbidden`).

**Hesap kilidi ve erişim kapsamı:**
- **Hesap kilidi:** `auth.users` üzerindeki `demo_account_freeze` tetikleyicisi, demo hesabının e-postasını, telefonunu, bekleyen e-posta ve telefon değişikliğini, parolasını ve kullanıcı metaverisini değiştirmez (`demo_account_locked`). GoTrue'nun kendi tuttuğu `email_verified`, `phone_verified`, `email`, `sub` anahtarları, oturum açma ve token sütunları serbesttir. Parolanın boşaltılmasına izin verilir: `demo_start`, Admin API'nin koyduğu rastgele parola özetini siler. Barındırılan proje tetikleyiciye izin vermezse migration uyarıyla geçer; o durumda housekeeping, bilgileri değişen demo hesabının oturumunu bitirir.
- **Erişim kapsamı:** `demo_account_scope_<sütun>` satır tetikleyicileri servis rolü dahil her çağıranda çalışır. Demo hesabı yalnızca demo org'unda `parcel_access` alır; `membership`, `owner_profile`, `billing_profile`, `consent_record` (`user_id` ve `subject_id`), `customer_signup`, `viewer_invitation`, `notification` (alıcı) ve `customer_user_id` taşıyan faturalama tablolarında (`service_application`, `application_garden`, `quote`, `quote_item`, `service_order`, `service_order_item`, `payment`, `payment_item`, `refund`) hiç satırı olmaz (`demo_account_scope`).
- **Zorunluluk:** Kullanıcıya erişim veren ya da kimliğini tutan yeni bir tablo ayrıca `select private.attach_demo_account_guard('<tablo>', '<kullanıcı sütunu>');` çağırır.
- `ops_find_user_id` ve `signup_find_account` demo hesabını hiç döndürmez. `ops_find_user_id` robot hesabını da döndürmez (`app_metadata.robot` ya da bir `robot` satırının kullanıcısı; `20261205100000_robot_field_readiness.sql`): `invite-user` onu bir sahibin ya da izleyicinin parsellerine bağlamaz.

**`demo-media` kovası:** Herkese açık kova; demo org'unun dosyaları `org/<demo org>/parcel/<parsel>/<sha256>` yolunda, `media` ile aynı baytlarla durur ve `/object/public` üzerinden imzasız sunulur. Yalnızca demo org'unun `ops` üyesi yükler (demo claim'i olmadan); güncelleme ve silme politikası yoktur.

## Üyelik boyunca bahçe ekleme ve çıkarma (İP14)

Tasarım: [bahce-yonetimi.md](bahce-yonetimi.md). Yeni üyelik tablosu yoktur; üyelik dönemi **temel sipariştir** (`addon_of_order_id` boş). Migration'lar `20261102120000`–`20261102120400`.

| Tablo / sütun | Ne tutar |
| --- | --- |
| `quote.addon_of_order_id`, `service_order.addon_of_order_id` | Ek teklif ve ek sipariş: bağlandığı temel sipariş. Ek sipariş temel siparişle aynı gün biter; yenileme hedefi olamaz |
| `application_garden.withdrawn_at` | Gönderilmiş ya da teklif verilmiş başvurudan geri çekilen bahçe; ön izlemeye, teklife ve doğrulamaya girmez |
| `service_order_item.removed_on`, `garden_removal_id` | Satırın hizmetten çıktığı ilk gün ve çıkarma kaydı; ikisi birlikte, bir kez yazılır (`service_order_item_guard`) |
| `refund.garden_removal_id` | Çıkarmanın açtığı sistem iadesi |
| `org_billing_setting` | `garden_changes_enabled` (anahtar, varsayılan kapalı), `addon_min_days` (30), `removal_notice_days` (30), `removal_access_days` (90), `removal_refund_mode` (`unused_visits` ya da `manual`) |
| `garden_removal` | Bir parselin bir müşteri için hizmetten çıkışı (`C-YYYY-NNNNNN`): `requested` → `scheduled` → `completed` ya da `cancelled`; çıkış günü (`effective_on`), salt okunur erişim sonu (`access_until`), iade hesabı (`calculation`, `removal-v1`), iade modu ve tutarı. Silinmez; tamamlanmış kayıtta yalnızca erişim bildirimi ve erişimin kaldırılması yazılır. Parsel ve müşteri başına tek açık kayıt (`garden_removal_open_uq`) |

**Kurallar:**
- **Fiyat:** Ek teklif `pricing-v2` ile fiyatlanır (`private.price_lines_v2`): ziyaret hakkı kalan güne göre orantılanır (`private.addon_visits`), minimum ücret aynı oranla, envanter ücreti satır bazında. `pricing-v1` artık teklif başına 50 alan alır.
- **Çift kapsama yok:** Bir parsel dönemleri çakışan iki siparişte bulunamaz (`private.parcel_in_service`); teklifte, bağlamada ve kabulde `parcel_coverage:<parsel>` danışma kilidi altında denetlenir. Hesap başına en çok 50 bahçe (`account_garden_limit`).
- **Çıkarma:** Çıkış gününde satırlar `removed_on` alır, parselin bütün planlı ziyaretleri, açık takip istekleri ve bekleyen davetleri iptal edilir, parsel `passive` olur, iade satırları `requested` açılır, boşalan siparişler `terminated` olur. Veri silinmez.
- **Salt okunur dönem:** `access_until` gününe kadar sahip ve hissedar soru yazamaz, hissedar davet edilemez (`parcel_read_only`); ops parseli sürdüremez (`parcel_removed`); çıkış günü ve sonrasına ziyaret planlanamaz (`parcel_removal_scheduled`). Süre bitince müşterinin sahip satırı ve davet ettiği hissedarlar kaldırılır (`private.garden_removal_housekeeping`, her gece 00:30).
- **Yetki:** Müşteri kendi çıkarma kayıtlarını iç sütunlar (`ops_note`, `requested_by`, `decided_by`, `blocked_reason`, `revoke_all_access`) olmadan okur; ops org'unun kayıtlarını. API'den yazma yoktur; bütün geçişler fonksiyonlarla yapılır (`bahce-yonetimi.md` §9.6).
- **Demo:** `garden_removal` yazma kilidini ve hesap kilidini taşır; yeni müşteri yazma fonksiyonları `assert_not_demo` ile başlar; `enqueue_garden_notification` demo org'unu ve demo hesabını atlar.

## Hukuk takip işleri, dalga 1 (T27, T21, T04, T03, T18)

Kararlar: [hukuk/kararlar.md](hukuk/kararlar.md) "Takip işleri"; sözleşmeler [musteri-yonetimi.md](musteri-yonetimi.md) §6.9, §9.3, §9.4, §20 ve [bahce-yonetimi.md](bahce-yonetimi.md) §21. Migration'lar `20261103100000`–`20261103100600`.

| Tablo / sütun | Ne tutar |
| --- | --- |
| `private.legal_text_version` | Hukuki metinlerin veritabanının bildiği sürümleri: tür, sürüm, şablon özeti (güncel olanlarda), güncel mi, son hâli mi (`-taslak` değil). Yalnızca migration'lar yazar (`private.register_legal_text`) |
| `org_billing_setting` | `kep_address`, `site_domain`, `kvkk_email` (satıcının şirket bilgileri; altbilgi ve metinler), `marketing_consent_enabled` (yalnızca SQL, İYS'den sonra açılır), `inventory_reuse_months` (yalnızca SQL, varsayılan 24) |
| `consent_kind` | `early_performance`: teklif kabulündeki isteğe bağlı erken başlama kutusu |
| `consent_record.text_sha256`, `display_sha256` | Onaylanan şablonun kayıtlı özeti; müşterinin gördüğü doldurulmuş metnin özeti (gönderilirse) |
| `private.contract_document` | Siparişe özel sözleşme belgeleri (ön bilgilendirme, sözleşme, cayma teyidi): şablon sürümü ve özeti, depo yolu, PDF özeti ve boyutu, üretici, ilgili onay kayıtları. Ekleme-yalnız; 10 yıl saklanır |
| `garden_removal.notice_channel`, `notice_received_on` | Caymanın nasıl (portal, e-posta, KEP, posta) ve hangi gün geldiği |
| `notification_template` | `contract_ready`, `withdrawal_received`, `addon_order_closed` |

**Kurallar:**
- **Sorulmayan rıza yok (T27):** `explicit_service_improvement` hiçbir zaman, `explicit_marketing` `marketing_consent_enabled` açılana kadar verilemez (`consent_not_asked`); kayıtta `false` yazılır. Geri alma serbesttir. Eski `granted = true` satırları kanıt olarak kalır, dayanak değildir.
- **Kayıtlı sürümler (T21):** Teklif kabulü ve KVKK teyidi yalnızca kayıtlı güncel sürümle olur (`legal_text_outdated`, `invalid_input`). Pilot ve üretimde (`allow_fake_payments` kapalı) taslak metin, son hâli olmayan KVKK kaydı ya da eksik şirket bilgisiyle kabul alınmaz (`legal_texts_not_final`).
- **Belgeler değiştirilemez (T04):** `contract-documents` kovasındaki nesneler güncellenemez ve silinemez (hizmet rolü dahil, `storage.objects` tetikleyicisi).
- **Erken başlama (T03):** Onay yoksa cayma süresi bitmeden envanter ve periyodik ziyaret planlanmaz (`withdrawal_period_open`); caymada kesinti yapılmaz.
- **Ek teklif (T18):** Döküm `quote.inputs.addon` içinde saklanır; envanter ücreti son envanterden 24 ay içinde yeniden eklenen bahçeden alınmaz.

## Hukuk takip işleri, dalga 2 (T23, T09, T20, T15, T16, T13, T11)

Kararlar: [hukuk/kararlar.md](hukuk/kararlar.md) H01, H05, H07, H16, H22, H25, H26, H27, H30, H32. Migration'lar `20261104100000`–`20261104100700`.

| Tablo / sütun | Ne tutar |
| --- | --- |
| `org_billing_setting` | `coowner_notice_flow_enabled` (T15), `boundary_declaration_required` (T16), `kvkk_request_form_enabled` (T11). Yalnızca SQL; barındırılan projelerde `false`, `seed.sql`'de `true`. Kapalıyken bugünkü davranış değişmez |
| `private.staff_profile` | Personelin kurum başına görünen adı ve unvanı (`(org_id, user_id)`; o kurumun ops'u `/operasyon/personel`'de düzenler; başka kurumun ops'u değiştiremez). Raporu onaylayan uzmanın adı ve unvanı raporda ve PDF'lerde (H05); demo org'unda gösterilmez (`visit_approver`) |
| `private.media_suppression` | Görüntü gizleme (T20, H01): hedef (`asset` ya da `capture`), `hide`/`unhide`, neden (`kvkk_objection`, `third_party`, `other`), not, yapan, zaman. Ekleme-yalnız (hesap silinince yalnız `created_by` boşalır, `insert_only_unlink_user`); bir hedefin en yeni kaydı geçerlidir. Medya satırı ve dosya değişmez |
| `private.boundary_approval` | Sınır onayındaki beyan (T16, Md. 6/2): sınır, kullanıcı, kayıtlı `distance_sales` sürümü, metin özeti, zaman. Ekleme-yalnız; hesap silinince yalnız `user_id` boşalır, kayıt kalır |
| `private.boundary_pointer` | Sınırı gösteren kişinin adı ve rolü (T16, H07); `boundary_pointer` olaylarından `session_event` üzerindeki tetikleyiciyle kopyalanır. Yalnız personel okur, telefon tutulmaz. Ekleme-yalnız |
| `private.boundary_dispute` | Sınır itirazı / askı (T16, Md. 6/4): `open`/`close` satırları ve not; ekleme-yalnız (hesap silinince yalnız `created_by` boşalır). Açıkken yeni envanter ve periyodik ziyaret planlanmaz (`boundary_dispute_open`) |
| `private.viewer_invitation.declared_at`, `declaration_version`, `declaration_sha256` | Sahibin hissedar davetindeki beyanı (T15): "Bu kişinin bahçede hakkı var ve numarasını vermeye yetkiliyim." |
| `private.kvkk_request` | Portaldan KVKK başvurusu (T11): tür, metin, durum, `due_at` (+30 gün), sonuçlanma. `answered` ve `rejected` kesindir: durum bir daha değişmez, `settled_at` (10 yıllık saklamanın başlangıcı) bir kez yazılır. Başvuru defteri kaydı; sonuçlandıktan sonra 10 yıl |
| `private.billing_profile.identity_number` | T13: her zaman boş (kısıt). TCKN ödeme anında alınır, yalnızca ödeme kuruluşuna gider; `payment_billing_snapshot.identity_number_last4` tek izdir |
| `notification_template` | `viewer_invited` (hissedar davet SMS'i; değişkenler: bahçe adı, portal yolu) |
| `audit_event.entity_type` | `staff_profile`, `media_suppression`, `boundary`, `boundary_dispute`, `viewer_invitation`, `kvkk_request` |

**Görünürlük (T23):**
- **Soru-cevap:** Sahip ve hissedar yalnız kendi başlattığı dizileri ve cevaplarını okur (`question.created_by`); aynı bahçenin diğer sahibinin ya da hissedarının sorularını görmez, çıkan sahibin soruları kalan sahibe açılmaz (H22, H32). Uzman ve ops org'un bütün dizilerini görür. Demo turunun kurgusal dizileri demo ziyaretçilerine açıktır. Soru bildirimi bugün yoktur; eklenecek bildirim aynı kurala uyar.
- **Personel izi (H05):** Parsel okuyucuları (sahip, hissedar, izleyici, demo ziyaretçisi) zamanı taşıyan satırları okumaz. `asset`'ten yalnız kesit ve fotoğraf satırlarını okur (kesitin `pose`'unda yön, açı ve panorama kimliği vardır, zaman yoktur). Panoramaları `public.portal_panorama_frames` verir: kare başına bir satır, tam ve önizleme kimliği sunucuda eşlenmiş, konum ve yön ile; `pose.gps_time_ns`, kare anahtarı ve çekim sırası dışarı çıkmaz. `capture` satırlarını (`started_at`, konum, `metadata.gps_time_ns`/`phone_time`) hiç okumaz; ağaca bağlı yakın planları `public.portal_closeups` verir: kimlik, ziyaret, ağaç, dosya ve çeken personel. Medya kovası bu dosyaları `authz.parcel_reader_media_object` ile imzalatır. Ham GNSS kaydı, MCAP, 360° video, ses notu, yörünge ve nokta bulutu yalnız personele açıktır (dosyaları da). İstisna, gezinin 3D dünyasının zamansız web bulutudur (`asset.kind = world_cloud`, İP17): parsel okuyucuları yayımlanmış ziyaretin bu satırını (LiDAR kaydı varsa ziyaretin geçerli kabulü olmalı: [LiDAR kaydı ve kapısı](#lidar-kaydı-ve-kapısı)) okur ve dosyasını imzalatır; ham `point_cloud` personelde kalır ([3d-dunya.md](3d-dunya.md) §5). Aynı kural, aynı fonksiyon ve politikalarla ağaç karnesindeki tek ağaç 3D'sinin ağaç başına bloklu bulutu için de geçerlidir (`asset.kind = tree_clouds`, `application/vnd.orchados.tree-clouds`, ziyaret başına bir satır, konumu bulutun orijini, `pose = {schema, tree_count, crs, registration_id}`; biçim [arayuzler.md](arayuzler.md) "Ağaç bulutları"; migration `20261209100400` yalnız tür, `20261209100500` okuma politikası `asset_parcel_reader_kinds`, imza `authz.parcel_reader_media_object` ve gizleme `private.media_target`; tasarım [superpowers/specs/2026-12-04-tek-agac-design.md](superpowers/specs/2026-12-04-tek-agac-design.md) §3.2). Ağaç aşaması aynı kayıtla yeniden çalışırsa (`lidar process --reuse-registration --upload`) ziyaretin ikinci bir `tree_clouds` satırı olur; dosyalar değişmez olduğundan eski satır silinmez. Okuyucu `(session_id, pose->>'registration_id')` başına `created_at`'i en yeni satırı alır (eşitlikte `id`; pgTAP `79_tree_clouds`). `session_event` yalnız personel (saha, uzman, ops) içindir. Personel (kurum üyeleri) iki tabloyu eskisi gibi okur: ofis aracı, uzman paneli, işleme hattı, AI worker ve saha uygulaması değişmez. Portal tarama izini göstermez; turdaki panoramalar zaman damgası ve aralarında çizgi olmadan ayrık noktalardır. Ağaç karnesindeki fotoğraf kanıtı çekim saati yerine ziyaret gününü gösterir; konum kesitte kameranın durduğu ayrık nokta, yakın planda boştur. Sahip, hissedar ve demo ziyaretçisinin `pose->>'gps_time_ns'` okuyamadığı pgTAP ile denetlenir (`60_`, `42_`).
- **Gizlenen görüntü (T20):** Kısıtlayıcı politikalar gizli satırları ops ve saha personeli dışında herkesten saklar; medya kovası politikası dosyayı da kapatır (imzalı adres verilmez). Gizlenen panoramayla karenin öteki çözünürlüğü ve ondan kesilen ağaç kesitleri de gizlenir. Daha önce verilmiş imzalı adres en fazla 15 dakika geçerli kalır. Demo org'unun dosyalarının herkese açık `demo-media` kovasında aynı adla birer kopyası vardır ve bu kopyayı politikalar kapatmaz. Demo verisi bugün sentetiktir, ama vitrin veri kümesi (`showcase`, H28) gerçek bir bahçe olabilir. Bu yüzden kopyası duran bir demo dosyası gizlenmez (`demo_mirror_public`): ops önce kopyayı kovadan kaldırır, sonra gizler.

**`session_event` kabul edilen sapma (T16):** Sınırı gösteren kişinin adı ve rolü saha uygulamasının `boundary_pointer` olayının `payload`'ında taşınır ve orada kalır (ekleme-yalnız taşıma kaydı); asıl okuma yeri `private.boundary_pointer`'dır. `session_event` T23'ten beri yalnız personele açıktır ve KVKK betikleri her iki yeri de takma ada çevirir (`scripts/kvkk/README.md`). Geçersiz bir yük (bozuk JSON, eksik ad, bilinmeyen rol) sessizce atlanır; saha uygulamasının yazması hiçbir zaman başarısız olmaz.

**Kısa saklama işleri (T09):** `notification-purge` (12 ay), `auth-session-purge` (sona erdikten 30 gün sonra), `auth-audit-log-purge` (30 gün, H27); ayrıntı [hukuk/saklama-imha-politikasi.md](hukuk/saklama-imha-politikasi.md) §5.

## Hukuk takip işleri, dalga 3 (T05, T07, T06, T08, T09, T23, T04)

Kararlar: [hukuk/kararlar.md](hukuk/kararlar.md) H01, H12, H15, H20, H21, H22, H23, H25. Migration'lar `20261105100000`–`20261105100500`; kurallar [bahce-yonetimi.md](bahce-yonetimi.md) §22, tarama [musteri-yonetimi.md](musteri-yonetimi.md) §20.8.

| Tablo / sütun | Ne tutar |
| --- | --- |
| `org_billing_setting` | `visit_notice_sms_enabled` (T07) ve `service_end_access_flow_enabled` (T08). Yalnızca SQL; barındırılan projelerde `false`, `seed.sql`'de `true`. Kapalıyken bugünkü davranış değişmez |
| `garden_removal_reason` | Ops'un haklı sebepleri (H20, H36) `location_misdeclared`, `owner_breach`, `no_authority`, `third_party_objection`, `staff_safety`, `payment_default`, `service_withdrawn_district`, `by_agreement` (ve mevcut `transfer`, `duplicate`); sistem nedenleri `period_ended`, `order_terminated`, `pilot_ended` |
| `garden_removal.timing` | Müşterinin açık zaman seçimi: `immediate`, `notice`, `period_end`, `withdrawal` (kaydın kimliği; T05 öncesi satırlarda boş) |
| `garden_removal.owner_consent_note` | Anlaşmayla ya da bildirim süresinden erken çıkarmada Sahip'in yazılı onayının kaydı (iç; kaydın kimliği) |
| `garden_removal.initiated_by = 'system'` | T08 hizmet sonu penceresi: tamamlanmış, iadesiz satır (`calculation.formula = 'service-end-v1'`); pilot satırında `order_id` ve `order_item_id` boştur |
| `garden_removal.calculation.formula` | `removal-v2` (T05'ten sonra); `removal-v1` kayıtları değişmez |
| `private.visit_notice` | Ziyaret tarihi bildirimi (T07, 8A/1): ziyaret, gün, kanal (`message` = `visit_scheduled`, ya da `phone`), zaman, mesaj kimliği, alıcı, kaydeden. Ekleme-yalnız |
| `private.visit_postponement` | Sahip'in ertelemesi (8A/1): ziyaret başına bir kez, ilk gün, istenme zamanı, kanal (`portal`, `phone`, `written`), isteyen ya da kaydeden. Ekleme-yalnız |
| `private.missed_visit` | Yapılamayan ziyaret (8A/2–4): neden (`customer`, `company`, `weather`, `force_majeure`), ayrıntı kodu, not, `report_lost`, saha olayı (`visit_blocked`), kanıt (yakalama kimlikleri ve `visit-evidence` kovası yolları), Sahip'e bildirim (gün, kanal), önerilen tarih ya da "pencerede tarih yok", sonuç (`rescheduled`, `deemed_done`, `refunded`, `carried_over`; bir kez), iade, aktarılan pencere. Silinmez; kayıt değişmez, sonuç bir kez yazılır |
| `private.visit_reconciliation` | 8A mutabakat görevi (T06): sipariş satırı, kontrol (`window_end`, `period_end`, `removal`), kapsam sonu, ziyaret sayıları (ödenmemiş ziyaretler `visits_unpaid` dahil; eksik yalnızca ödenmiş ama yapılmamış ziyaretlerdir, T28), ziyaret bedeli, son gün (+14), durum ve kapanış. Sayılar dondurulur, görev bir kez kapanır |
| `private.contract_end` | Sözleşmenin parsel ve kullanıcı için sona erme tarihi (T09, H25): son hizmet günü ve neden; her tamamlanan çıkarma ya da hizmet sonu penceresiyle yazılır. Ekleme-yalnız |
| `private.contract_sweep_ticket` | Belge taraması bileti (T04): token özeti, sipariş kimlikleri, 10 dakikalık süre; kişisel veri yok |
| `notification_template` | `visit_scheduled` (parsel ve ziyareti taşır; değişkenler `date`, `path`, `parcel_name`), `garden_transfer_reports` (C-…) |
| `audit_event.entity_type` | `session`, `missed_visit`, `visit_reconciliation`, `parcel` |
| Kova `visit-evidence` | Ops'un yüklediği yapılamayan ziyaret fotoğrafları (`<org>/<parsel>/<sha256>.<uzantı>`; özel, yalnız org'un ops'u okur ve ekler) |

**Kullanılmış ziyaret (`private.visit_usage`):** Faturalanan ziyaretler (§ İP14) artı 8A/3'e göre yapılmış sayılanlar, eksi raporu yayımlanamayanlar (`report_lost`). Çıkarma hesabı ve Bahçelerim'deki ziyaret sayısı bunu okur.

**Erişim (T08, T09):** Hizmet sonu penceresi çıkarmanın salt okunur dönemini ve erişim kaldırmasını kullanır. Pencere kapanınca ve parsele hiçbir satır hizmet vermiyorsa `parcel_detail.site_contact_phone` (ve müşterinin başvuru kopyası) silinir.

## Meyve türü

orchadOS bütün meyve bahçelerine hizmet verir; Antep fıstığı pilottur. Tür bahçe (parsel) düzeyinde tutulur, karışık bahçede ağaç düzeyinde ayrıca işaretlenir. Migration: `20261106090000_fruit_species`.

| Tablo / sütun | Ne tutar |
| --- | --- |
| `fruit_species` | Tür sözlüğü: `code` (ör. `antep_fistigi`, `zeytin`, `nar`, `diger`), Türkçe `name`, `has_methodology`, `active`, `sort_order`. Yalnız migration'la yazılır; herkes (giriş yapmamış ziyaretçi dahil) okur. Bugün `has_methodology` yalnız `antep_fistigi` için `true` |
| `parcel.species` | Bahçenin ana türü, zorunlu. Mevcut parseller pilotun türüyle (`antep_fistigi`) dolduruldu; sütunun varsayılanı da odur, ama formlar seçimi zorunlu tutar ve önceden seçili değer göstermez. Yalnız ops değiştirir (`parcel_update`) |
| `tree.species` | İsteğe bağlı tür (karışık bahçe): `null` = parselin türü. Saha personeli, uzman ve ops yazar (`tree_update`); ofis envanter düzenleyicisinde “Parselin türü (X)” varsayılandır |
| `application_garden.species` | Başvurudaki bahçe için müşterinin seçtiği tür; etkinleşmede (`private.create_customer_parcel`) parsele kopyalanır |
| `tree_species(tree_id)` | Ağacın geçerli türü: kendi türü, yoksa parselinki (çağıranın satır yetkisiyle) |
| `service_type_season` | Bir hizmetin tür başına sezon penceresi; satır yoksa `service_type`'taki varsayılan pencere geçer (bkz. aşağıda "Hizmet katmanı") |

**Kurallar:**
- **Çeşit tür değildir:** `tree.cultivar` çeşittir (ör. Siirt, Kırmızı); tür `species`'tir.
- **Fonksiyonlar:** `register_parcel` (`p_parcel ->> 'species'`), `customer_save_application_garden` (`p_garden ->> 'species'`) ve `private.create_customer_parcel` türü taşır. Listede olmayan ya da etkin olmayan kod `invalid_input`, ayrıntı `species` ile reddedilir. Türü belirtmeyen eski çağrılar: başvuru bahçesinde mevcut tür, yoksa `antep_fistigi`.
- **Metodoloji:** Antep fıstığına özgü alanlar (ağaç cinsiyeti, erkek ağaç oranı bulgusu, fıstık zararlı türleri, polen ve beyaz pul soruları, erken boşaltılmış salkım) yalnız geçerli türü `antep_fistigi` olan ağaç ve parsellerde sorulur ve gösterilir. Diğer türler genel izleme alır ([metodoloji.md](metodoloji.md#kapsam-meyve-türü)). Web uygulamasında kural tek yerdedir: `apps/web/src/lib/species.ts`.

## Hizmet katmanı: yabani ot biçme (İP15)

Ürün kararı: [MVP.md](MVP.md#modül-6--hizmet-katmanı-yabani-ot-biçme). Katalog meyve türünden ve hizmetten bağımsızdır: yeni bir hizmet (toprak işleme, budama) şema değişmeden `service_type`'a bir satır olarak eklenir. İş kaydı mevcut `operation` tablosudur. Sahip kararıyla (2 Kasım 2026) hizmeti otonom robot MARABA-I yapar ve orchadOS bir robot filosu ↔ bahçe sahibi eşleştirme platformuna dönüşür: sahip robotu seçer, fiyat robota göre değişebilir (migration `20261107100000_robot_fleet.sql`). İşi gerçekte kimin yaptığı (`performer`: `robot` ya da `crew`) iç kayıttır, sahibe gösterilmez.

| Tablo / sütun | Ne tutar |
| --- | --- |
| `service_type` | Org başına hizmet kataloğu, hizmet türü başına bir satır: `code` (ör. `weed_mowing`), ad, açıklama, `operation_kind` (mevcut `operation_kind` enum'u, ör. `mowing`), varsayılan sezon penceresi (`season_start_month`/`_day`, `season_end_month`/`_day`; yıl sonunu aşabilir, 29 Şubat seçilemez), `recommend_from_weed_height` (`medium` ya da `tall`), `observation_max_age_days` (varsayılan 60), `active`, `sort_order`, `updated_by`/`updated_at`. Fiyat tutmaz. Yalnız `weed_mowing` yüklenir, fiyatsız |
| `robot_model` | Robot filosunun modelleri, genel katalog (org'a bağlı değil): `code` (ör. `maraba_i`), `name` (ör. "MARABA-I"), `operator_org_id` (modelin robotlarını işleten org; boş: orchadOS'un kendisi, ileride üçüncü taraf işletmeciler), `short_description`, `capabilities` (sahibe gösterilen yetenek cümleleri, en fazla 12), `image_path` (`apps/web/public` altında), `active`, `sort_order`. Giriş yapmış herkes okur; yalnız migration yazar. MARABA-I (`91600000-0000-4000-8000-000000000001`) yüklenir |
| `service_type_robot_model` | Bir org'un kataloğundaki hizmeti hangi robot modellerinin yapabildiği: `org_id`, `service_type_id`, `robot_model_id`, `sort_order`; birincil anahtar (`service_type_id`, `robot_model_id`). Hizmetin varsayılan modeli sıradaki ilk etkin modeldir (`private.service_default_robot_model`). `service_type` gibi okunur; migration, seed ve demo yükleyicisi yazar. Her org'un `weed_mowing` satırına MARABA-I bağlanır |
| `service_type_season` | Bir hizmetin meyve türüne göre sezon penceresi: `service_type_id`, `species` (→ `fruit_species`), başlangıç ve bitiş ay/gün, `updated_by`/`updated_at`; birincil anahtar (`service_type_id`, `species`). Satırı olmayan tür hizmetin varsayılan penceresini kullanır. Her tür için 1 Mart – 30 Haziran yüklenir. Yazma yalnız `ops_save_service_season` ile (ops; demo reddedilir) |
| `price_list_service_item` | Bir fiyat listesi sürümünde hizmet fiyatı: `price_list_id`, `service_type_id`, `robot_model_id` (fiyatın geçtiği robot modeli; boş: "Tüm robotlar"), `unit_price_kurus` (dönüm başına, KDV hariç), `minimum_fee_kurus` (KDV hariç); KDV listenin `vat_rate_bp`'sidir. Liste, hizmet ve model başına bir satır (`unique nulls not distinct`). `price_list_item` gibi yalnız liste taslakken yazılır (`price_list_item_guard`), yalnız ops okur. Yazma `ops_save_price_list_service_items(liste, [{service_type_id, robot_model_id?, unit_price_kurus, minimum_fee_kurus?}])` ile (model, hizmeti yapabilen bir model olmalı; değilse `invalid_input`, ayrıntı `robot_model_id`) (taslağın hizmet fiyatlarını değiştirir; boş dizi hepsini fiyatsız bırakır); `ops_create_price_list_draft` kopyalarken bunları da alır. Satır yoksa hizmet o sürümde fiyatsızdır. Lansman listesinde satır yok |
| `service_request` | Bir sahibin bir parsel ve bir hizmet için talebi (`H-YYYY-NNNNN`). Durum `service_request_status`: `pre_request`, `requested`, `scheduled`, `done`, `cancelled`. Talep eden, `season_year`, `preferred_window` (`asap`, `within_2_weeks`, `within_month`, `flexible`), sahibin notu, `terms_version`. Talepte sabitlenen teklif: `area_m2`, `area_source` (`boundary` ya da `declared`), fiyatın geldiği yayımlı liste (`price_list_id`, `price_list_version`), `price_per_donum_kurus`, `minimum_fee_kurus`, `vat_rate_bp`, ara toplam, KDV ve toplam (kuruş), `pricing_rule` (`service-v1`). Bu sekiz fiyat sütunu ya hep doludur ya hep boştur (hizmet talep günü fiyatsızdı). Ops'un onayladığı `quote_total_kurus`, `scheduled_date`, `session_id`, `operation_id`, `completed_on`, `cancelled_by_role` ve gerekçe, ödeme (`payment_received_on`, `payment_amount_kurus`, `payment_method`: `cash`, `transfer`, `other`), `ops_note`, öneri dayanağı (tetikleyen ölçümün kimliği ve ot boyu; varsa), `robot_model_id` (sahibin seçtiği robot modeli; hizmetin modeli yoksa boş). `customer_request_service` `p_robot_model_id` alır: boşsa hizmetin varsayılan modeli, hizmeti yapamayan model `invalid_input` (ayrıntı `robot_model`); teklif seçilen modelin fiyatıyla sabitlenir |
| `service_request_event` | Durum tarihçesi, ekleme-yalnız: `from_status`, `to_status`, yapan, `actor_role`, not, `created_at` |
| `service_request_photo` | İş kanıtı: bir `asset`'i (tür `photo`, içerik hash'iyle adreslenir, ekleme-yalnız) talebe `phase` (`before` ya da `after`) ile bağlar. Fotoğraf ya işin biçme oturumuna yüklenmiş bir asset'tir ya da aynı parselin yayımlanmış bir ziyaretinin medyasına bağlantıdır |
| `parcel_robot_note` | Parsel başına bir satır robot uygunluk notu: `slope` (`flat`, `gentle`, `steep`), `stoniness` (`low`, `medium`, `high`), `lowest_branch_cm`, not, `updated_by`/`updated_at` |
| `parcel_night_setting` | `workability-v3` (robotlar 07.00–24.00, [calisma-takvimi.md](calisma-takvimi.md) §9.5): parsel başına bir satır gece işareti; satır yoksa ikisi de kapalı. `night_spraying_blocked` (yanında ev, arılık ya da alçak yerleşim: gün batımından sonra ilaçlama yok), `night_irrigated` (gece sulanıyor: gün batımından sonra toprak işleme ve biçme yok), `updated_by`/`updated_at` |
| `metric_definition` | `weed_height`: kategori (`short`, `medium`, `tall`), özne parsel, dönemler ilkbahar ve yaz, karnede gösterilir. Saha sorusu ziyaret başına bir kez sorulur ([metodoloji.md](metodoloji.md)) |
| `org_billing_setting.services_enabled` | Hizmet katmanının anahtarı. Yalnızca SQL; varsayılanı `true`. Sahip kararıyla (2 Kasım 2026) hizmet katmanı her ortamda açık; gerçek müşteri yok. Avukat incelemesi (T34), fiyat ve diğer açık işler sonra yapılır. |
| `notification_template` | `service_scheduled`, `service_completed`, `service_cancelled`; `ref_id` talebin kimliğidir. Öneri için mesaj yoktur: yeni hizmet öneren SMS ticari elektronik iletidir ve İYS onayı ister (hukuk/kararlar.md H06); öneri yalnız portalda görünür |

**Kurallar:**
- **Biçme oturumu:** Talep planlanınca parsel için `mowing` türünde bir `session` açılır ve talebe bağlanır; yapanı varsayılan olarak `robot`tur (`private.service_default_performer`: `mowing` için robot, diğer işlerde ekip). Bu oturum hiçbir zaman `published` olmaz; sahibin portalında denetim ziyareti olarak görünmez. İş bitince `operation` satırı (tür `mowing`, `details.robot_model` = seçilen modelin kodu) yazılır ve talebe bağlanır.
- **İşi kim yaptı (iç gerçek):** `ops_complete_service_request(talep, gün, not, p_performer)`: operasyon işi kapatırken yapanı seçer (`robot` ya da `crew`; boş: varsayılan, ot biçmede `robot`). Seçim `operation.performer`'a ve oturumun `performer`'ına yazılır, denetim kaydına girer. Ops kuyruğu (`ops_service_requests`) robot modelini (`robot_model_id`, kod, ad) ve yapanı (`performer`: işin, yoksa oturumun) döndürür. Sahibe yapan hiçbir yerde gösterilmez; hizmet sahibe yalnız "otonom robotumuz MARABA-I" ile anlatılır.
- **Fiyat (`service-v1`):** Fiyat sürümlü fiyat listesindedir (`price_list_service_item`); geçerli olan, gün itibarıyla yürürlükteki yayımlı listedir (`private.current_price_list`: başlangıcı o günden sonra olmayan en yüksek sürüm; `private.service_price`). `ara toplam = max(ceil(alan_m² / 100) × dönüm fiyatı / 10, minimum ücret)`, üstüne listenin KDV'si; yuvarlama abonelik fiyatıyla aynıdır ([musteri-yonetimi.md](musteri-yonetimi.md) §6.6). Alan son sınır sürümünden, yoksa beyandan gelir. Tutar ve liste sürümü talep anında sabitlenir; sonradan yayımlanan sürüm talebi değiştirmez. Ops tutarı planlarken `quote_total_kurus` ile onaylar; sabitlenen tutarı aşamaz (H37).
- **Robota göre fiyat:** `private.service_price(hizmet, gün, model)` önce modelin kendi satırını, yoksa "Tüm robotlar" satırını (`robot_model_id` boş) alır; ikisi de yoksa hizmet fiyatsızdır. `service_offers` kartta varsayılan modelin (açık talep varsa talebin modelinin) fiyatını ve modeli (`robot_model_id`, kod, ad) döndürür; `service_robot_offers(parsel, hizmet)` talep formu için hizmeti yapabilen her modeli kendi tahminiyle döndürür.
- **Fiyatsız hizmet:** Yürürlükteki listede hizmetin satırı yoksa `service_offers` tutar ve sürüm döndürmez (portal "Fiyat teklifle bildirilir" yazar), talep fiyat sütunları boş açılır ve `ops_schedule_service_request` tutarsız çağrıyı `invalid_input` (ayrıntı `quote_total`) ile reddeder: ops tutarı elle girer. Onaylanmış tutar varsa yeni gün aynı tutarı korur.
- **Sezon:** Kart, öneri ve ön talep bahçenin meyve türünün penceresini kullanır (`private.service_type_for_species`: `service_type_season` satırı, yoksa varsayılan). Talebin `season_year`'ı bu pencerenin başladığı yıldır.
- **Öneri:** Yalnız yayımlanmış ziyaretin `weed_height` ölçümüne dayanır; sezon penceresi, eşik (`recommend_from_weed_height`), gözlemin yaşı (`observation_max_age_days`) ve gözlemden sonra biçme yapılıp yapılmadığı denetlenir.
- **Görünürlük:** Sahip kendi taleplerini ve tarihçesini görür; bağlı fotoğrafların `asset` satırlarını `asset` üzerindeki ek bir okuma politikasıyla okur (biçme oturumu yayımlanmasa da). `ops_note` sahibe gösterilmez. `parcel_robot_note`'u org üyeleri okur, `field_staff` ve `ops` yazar; sahibe gösterilmez. `parcel_night_setting`'i org üyeleri ve parselin sahipleri (`owner` rolü; izleyici değil) okur, `field_staff` ve `ops` yazar (satır bazlı yetki, doğrudan `upsert`; `org_id` değiştirilemez); demo kilidi var.
- **Gece işaretleri neden ayrı tablo (`workability-v3` kararı):** `parcel` tablosunu yalnız `ops` günceller (bütün sütunlar), `field_staff` güncelleyemez; işaretleri saha personeli de koymalı ve sahibe gösterilmeli, `parcel_robot_note` ise sahibe kapalı. Ayrı, küçük bir tablo yetkiyi bu iki işarete daraltır ve `parcel`'in yetki kuralına dokunmaz. Planlayıcı ve ops ekranları işaretleri `private.work_forecast_payload`'ın parsel girdisinden alır (yalnız açıkken anahtar yazılır).
- **Medya değiştirilemez:** Kanıt fotoğrafı güncellenmez; yanlış fotoğraf yerine yenisi bağlanır.

### Robot köprüsü

Tasarım: [superpowers/specs/2026-12-02-robot-koprusu-design.md](superpowers/specs/2026-12-02-robot-koprusu-design.md) §5.2–5.6, §5.8, §5.9. Mesaj biçimi: [arayuzler.md](arayuzler.md) "Robot görev protokolü". Migration'lar `20261202120000_robot_identity.sql` (kimlik, kanal), `20261202120100_robot_missions.sql` (görevler, saha dosyası, gönderme, komutlar), `20261202120150_robot_rpc.sql` (robotun RPC'leri, iz, son durum), `20261202120200_robot_coverage.sql` (kapsama, sahibe gösterim) ve `20261205100000_robot_field_readiness.sql` (gerçek robottan önce: bölge adları, kapsama zaman aşımı ve yeniden deneme, `ops_robot_account`; tasarım [superpowers/specs/2026-12-03-robot-saha-hazirligi-design.md](superpowers/specs/2026-12-03-robot-saha-hazirligi-design.md)).

| Tablo / sütun | Ne tutar |
| --- | --- |
| `robot` | Bir robot birimi: `org_id` (robotu işleten org), `device_id` (tekil; `device` satırı, tür `robot`, aynı org: bileşik yabancı anahtar), `robot_model_id` (→ `robot_model`), `auth_user_id` (robotun kendi Supabase Auth kullanıcısı, tekil, silinirse reddedilir), `name` (1–80 karakter), `active`, `created_by`, `created_at`, `updated_at`. Okuma: org'un `ops` ve `field_staff` üyeleri. Doğrudan yazma yok, yalnız RPC. `attach_demo_guard` ve `attach_demo_account_guard(auth_user_id)` bağlı. Yerelde seed'de bir örnek: `92000000-0000-4000-8000-000000000001` "MARABA-I sim", cihaz `d0000000-0000-4000-8000-000000000002` (`orchadOS`, `maraba_i`, `SIM-0001`), kullanıcı `robot@example.com` |
| `robot_mission` | Görev (protokolde sipariş, `order_id` = `id`): `org_id`, `robot_id` (bileşik yabancı anahtar `(robot_id, org_id)`), `service_request_id`, `session_id` (talebin `mowing` oturumu), `parcel_id` (bileşik yabancı anahtarlar `(service_request_id, parcel_id, org_id)` ve `(session_id, parcel_id, org_id)`), `boundary_id` (saha dosyasının alanını veren sınır sürümü), `site` (saha dosyası, GeoJSON), `mission` (maraba görevi), `order_update` (v1'de hep 0), `status` (`robot_mission_status`: `dispatched`, `accepted`, `rejected`, `running`, `paused`, `done`, `failed`, `aborted`), `reason` (ret gerekçesi ya da kapanış mesajı), `work_width_m` (robotun `order_ack`'te bildirdiği, 0 < g ≤ 5), `last_chunk_seq` (`order_result`'tan; iz yoksa -1), `dispatched_by`, `dispatched_at`, `accepted_at`, `finished_at`, `ready_at` (yalnız `charging` reddinde: robotun işe hazır olacağı tahmini an, sunucu saatinde: ret alındığı an + `order_ack`'teki `ready_at − ts`, 0–24 saat; tahmin yoksa boş). Açık durumlar `dispatched`, `accepted`, `running`, `paused` (`private.robot_mission_open`); robot başına ve talep başına en fazla bir açık görev (benzersiz kısmi indeksler `robot_mission_one_open_per_robot`, `robot_mission_one_open_per_request`). **Anlık görüntü:** `site`, `mission`, `boundary_id` ve görevin bağlandığı anahtarlar güncellenemez (tetikleyici, `invalid_input` / `immutable`); değişen yalnız durum, zamanlar ve robotun bildirdikleri |
| `robot_mission_event` | Ekleme-yalnız görev geçmişi (UPDATE ve DELETE tetikleyiciyle reddedilir): `id` (identity; aynı işlemdeki olayları sıralar, `public`'te uuid olmayan tek `id`), `org_id`, `mission_id`, `robot_id`, `kind` (`dispatched`, `ack`, `rejected`, `state`, `command`, `command_result`, `finished`, `coverage_failed`, `ops_closed`), `mission_state` (`state` olaylarında protokolün durumu), `payload`, `created_at` |
| `robot_mission_command` | Komut: `id` (protokolün `action_id`'si), `org_id`, `mission_id`, `robot_id`, `action` (`robot_action`: `pause`, `resume`, `abort`), `status` (`pending`, `ok`, `failed`; `resolved_at` yalnız `pending` değilken dolu), `message` (robotun `action_result` mesajı), `requested_by` (boş: sistem, ör. iptal edilen talep), `reason` (komutun nedeni, `instant_action` iletisine `reason` olarak girer: planlayıcının `planner_evening` / `planner_morning`'i; ops'un ve sistemin komutunda boş; küçük harfli kod), `requested_at`, `resolved_at` |
| `robot_track_chunk` | Ekleme-yalnız iz parçaları (UPDATE ve DELETE tetikleyiciyle reddedilir): `mission_id`, `chunk_seq` (0'dan; birincil anahtar `(mission_id, chunk_seq)`), `org_id`, `robot_id` (bileşik yabancı anahtar `(mission_id, robot_id, org_id)`), `points` (`[[t (epoch s), enlem, boylam, biçme açık mı], ...]`, en fazla 600 nokta), `created_at` |
| `robot_state` | Robotun son durumu, robot başına tek satır (birincil anahtar `robot_id`): `org_id`, `mission_id` (durumdaki `order_id` bu robotun göreviyse; değilse boş), `seq`, `mission_state` (protokolün kümesi), `state` (gelen mesajın tamamı), `reported_at` (mesajın `ts`'i, robotun saati), `received_at`. Yalnız daha büyük `seq` üzerine yazar. Geçmiş `robot_mission_event`'tedir |
| `robot_mission_coverage` | Kapsama sonucu (`coverage-v1`, §5.6), ekleme-yalnız (UPDATE ve DELETE tetikleyiciyle reddedilir): `org_id`, `mission_id`, `method_version`, `params` (`{work_width_m, max_gap_s, tree_radius_m}`), `params_hash` (`md5(params::text)`), `covered_geom` (biçilen ∩ biçilebilir, `MultiPolygon` 4326, boş olabilir), `mowable_area_m2` (> 0), `covered_area_m2`, `ratio` (0–1), `computed_at`. Tekil `(mission_id, method_version, params_hash)`: aynı yöntem ve parametrelerle yeniden hesap yeni satır açmaz; başka parametreler yeni satırdır, eskisi kalır. Okuma: org'un `ops` ve `field_staff` üyeleri; sahip okumaz. Yazma yalnız `private.compute_mission_coverage`. `attach_demo_guard`'lı |
| `service_request.owner_coverage_id` | Operasyonun "Tamamla"da sahibe göstermeyi seçtiği kapsama sonucu (→ `robot_mission_coverage`; boş: gösterilmez). Yalnız `ops_complete_service_request` yazar. Sütun yetkisi verilmez: sahip onu tablodan okuyamaz, yalnız `owner_service_coverage` ile |
| `audit_event.entity_type` | `robot` (`robot.register`, `robot.set_active`, `robot.password_reset`; ayrıntıda e-posta ve parola yok), `robot_mission` (`robot_mission.dispatch`: talep, robot, sınır, ağaç yarıçapı, açı; `robot_mission.command`: eylem, `action_id`). `service_request.complete` ayrıntısında `owner_coverage_id` (seçilmediyse `null`) |

**Fonksiyonlar:**
- `ops_register_robot(org, e-posta, ad, robot_model_id, üretici, seri no)` → robot kimliği. `require_ops`; demo reddedilir. Auth kullanıcısı önceden açılmış olmalı (ops ekranında Edge Function `robot-account` `register` açar ve hemen bunu çağırır; kayıt hata verirse açtığı kullanıcıyı siler); e-posta büyük-küçük harf duyarsız aranır, demo hesabı bulunmaz (`invalid_input`, ayrıntı `email`). Kullanıcı zaten robotsa, bir org'un üyesiyse, bir parsele erişimi varsa ya da self-servis müşteriyse `email_in_use`. Model yoksa ya da pasifse `robot_model`; boş ad `name`, boş üretici `manufacturer`; boş ya da org'da aynı üretici ve model için var olan seri no `serial_number`. Bir `device` (tür `robot`, `model` = modelin `code`'u, ad = robotun adı) ve bir `robot` satırı yazar.
- `ops_set_robot_active(robot, etkin)`: robotun org'unun ops'u. Yetki satır kilidinden önce denetlenir; robot yoksa da çağıran robotun org'unun ops'u değilse de `not_found` (robotun varlığı sızmaz). Boş değer `invalid_input` (`active`). Değer aynıysa bir şey yapmaz. Açık görevi (`dispatched`, `accepted`, `running`, `paused`) olan robot pasifleştirilmez: `invalid_status`, ayrıntı `robot_busy`. Pasif robot hiçbir RPC çağıramaz (`forbidden`): komut alamaz, görevi kapatamaz. Ajanı iletileri kutusunda tutup yeniden dener, ama görev robot yeniden etkinleştirilene kadar açık kalır; önce görev iptal edilir ya da bitmesi beklenir, robot yanıt vermiyorsa görev `ops_close_robot_mission` ile robotsuz kapatılır. Robot satırı kilidi (`FOR UPDATE`) bunu `ops_dispatch_robot_mission` ile sıraya koyar (o `FOR SHARE` kilitleyip etkinliği denetler).
- `ops_robot_account(robot)` → robotun Auth kullanıcısının kimliği. Edge Function `robot-account`'ın parola yenilemesi (`reset_password`) yeni parolayı servis rolüyle atamadan önce bunu çağıranın JWT'siyle çağırır: karar ve denetim burada kalır. Demo reddedilir; robot yoksa `not_found`; çağıran robotun org'unun ops'u değilse `forbidden` (`require_ops`). Denetim kaydı `robot.password_reset` (yapan ops, ayrıntı boş); parola veritabanına hiç gelmez. Yalnız `authenticated` çağırır (servis rolünün kullanıcısı yoktur).
- Edge Function `robot-account` (`supabase/functions/robot-account`, `verify_jwt = true`): ops ekranının robot hesabı yolu; servis anahtarı Supabase'in dışına çıkmaz. `register` (`org_id`, ad, model, üretici, seri no): çağıran org'da ops değilse hesap açılmadan `forbidden`; servis rolüyle Auth kullanıcısı açar (e-posta `robot-<32 onaltılık>@robots.orchados.invalid`, onaylı; 32 karakterlik rastgele parola; `app_metadata` `{robot: true, invited_by, invited_at}`), sonra çağıranın JWT'siyle `ops_register_robot`'u çağırır. Kayıt hata verirse kullanıcıyı siler (silme de olmazsa logda yalnız kullanıcı kimliği) ve `invalid_input`'u `detail` ile döner (`robot_model`, `name`, `manufacturer`, `serial_number`). `reset_password` (`robot_id`): `ops_robot_account`, sonra servis rolüyle yeni parola. GoTrue'nun yönetici parola güncellemesi hesabın bütün oturumlarını siler (entegrasyon testi sabitler): açık oturum yenilenemez, verilmiş erişim anahtarı süresi dolana kadar (`jwt_expiry`) geçer; robot yeni `robot.env`'e kadar bağlanamaz. Ele geçirilmiş hesapta önce `ops_set_robot_active(false)` (hemen keser). İkisinin cevabı `{robot_id, email, password}`; parola yalnız bu cevapta, bir kez. Demo token'ı her şeyden önce `demo_read_only`. Hatalar: 400, 401, 403 `forbidden` | `demo_read_only`, 404 `not_found`, 500 `failed`; e-posta, parola ve istek gövdesi loglanmaz.
- `private.robot_for_caller()`: çağıranın (`auth.uid()`) etkin robot satırı; yoksa `forbidden` (42501). Robotun çağırdığı bütün `robot_*` RPC'leri çağıranı bununla bulur.
- `ops_close_robot_mission(görev, not = boş)`: ops'un son çaresi. Görev açık durumlardan yalnız robotun çağrısıyla (`robot_ack_order`, `robot_finish_order`) çıkar; robot kapalı, arızalı, kayıp ya da kimlik bilgisi sızmışsa görev hiç kapanmaz ve robot pasifleştirilemez. Görevin org'unun ops'u (`ops_robot_command` gibi: görev bulunamazsa ya da çağıranın org'unda değilse `not_found`, ops değilse `forbidden`); not en fazla 500 karakter (`invalid_input` / `reason`). Açık görevi (`dispatched`, `accepted`, `running`, `paused`) `aborted`, `reason` = `ops_closed`, `finished_at` ile kapatır; olay `ops_closed` (yükte önceki durum ve not); bekleyen komutları `failed` / `order_closed` (`robot_close_pending_commands`); denetim kaydı `robot_mission.ops_close`. Kapalı görevde `invalid_status`. Robota hiçbir şey göndermez, robotu durdurmaz; kapsama denenmez (`last_chunk_seq` boş, oran bilinmiyor). Kilit sırası görev → komutlar (`robot_finish_order` ile aynı); ikisi görev satırında sıraya girer, ikincisi kapalı görev görür. Robot sonra cevap verirse kapalı her görevdeki cevabı alır: `robot_finish_order` aynı sonuçla (`aborted`) sessizce geçer, `done` ya da `failed` ile `invalid_status`; `robot_ack_order` retle `invalid_status`, kabulle sessizce geçer (geç gelen genişliği yine yazar); `robot_append_track` parçayı alır, kapsama hesaplanmaz; `robot_ack_action` sessizce geçer (komut zaten kapandı). Ajan `invalid_status`'ı kesin sayar ve iletiyi bırakır.
- `private.can_use_robot_channel(topic)`: `robot:<robot_id>` kanalını dinleyebilir mi. Etkin robotun kendisi ya da robotun org'unun `ops`/`field_staff` üyesi. Politikalar `authenticated` olarak çalıştığı ve bu rolün `private` şemasında yetkisi olmadığı için `realtime.messages` politikaları aynı kuralı `authz.can_use_robot_channel(topic)` sarmalayıcısıyla çağırır.
- `private.can_send_robot_channel(topic)`: `robot:<robot_id>` kanalına yayın yapabilir mi. Yalnız etkin robotun kendisi; ops ve saha ekibi dinler ama yayın yapamaz (yapabilseydi `ops_robot_command`'ı, komut satırını ve denetim kaydını atlayıp robota `abort` gönderebilirdi). Sarmalayıcısı `authz.can_send_robot_channel(topic)`.
- `private.robot_broadcast(robot, olay, yük)`: `robot:<robot_id>` özel kanalına yayın (`realtime.send`, özel). `realtime.send` çağıranın yetkisiyle çalışır; bu fonksiyon `security definer` ve sahibi `postgres` (`bypassrls`) olduğundan ekleme politikası ona uygulanmaz: `order_available` ve `instant_action` yalnız bu yoldan gider. En iyi gayret: Realtime yoksa hiçbir şey yapmaz, hata yutulur (uyarı yazılır). Kalıcı yol her zaman veritabanıdır.
- `ops_dispatch_robot_mission(talep, robot, ağaç yarıçapı = 0,5, açı = boş)` → görev kimliği. Sırayla: demo reddedilir; talep ops'un (`service_request_for_ops`, satır kilitlenir); talep `scheduled` değilse `invalid_status`; hizmetin `operation_kind`'ı `mowing` değilse `invalid_input` / `service_type`; robot yoksa, başka org'unsa, pasifse, modeli hizmete bağlı değilse (`service_type_robot_model`) ya da talepte bir model seçiliyse (`service_request.robot_model_id`; sahip onu seçti ve ona göre fiyatlandı) ve robotun modeli o değilse `robot`; ağaç yarıçapı 0,1–3 m dışında ya da boşsa `tree_radius`; açı verildiyse 0–360 dışında `angle_deg`; parselin onaylı sınırı yoksa `boundary`; etkin ağaçlardan birinin yerinin (`slot.position`) konumu yoksa `tree_positions` (saha dosyasında olmayan ağaca robot çarpar); robotun açık görevi varsa `robot_busy`, talebin açık görevi varsa `request_busy` (aynı anda iki gönderme: kısmi indeks ihlali de bu iki hataya çevrilir). Son onaylı sınır, ağaç yerleri denetimi ve saha dosyası tek sorguda, aynı anlık görüntüyle okunur: `boundary_id` her zaman saha dosyasındaki alanın sınırıdır. Saha dosyasını ve görevi (`{"type":"coverage","area":<talep numarası>,"params":{}}`, açı verildiyse `params.angle_deg`) üretir, görevi yazar, `dispatched` olayını ekler, denetim kaydı yazar ve `order_available` (`{order_id}`) yayınlar.
- `ops_robot_command(görev, eylem)` → komut kimliği (`action_id`). Görev bulunamazsa ya da çağıran görevin org'unun üyesi değilse `not_found`, ops değilse `forbidden`; görev açık değilse `invalid_status`. Önce komut satırı ve `command` olayı yazılır, sonra `instant_action` yayınlanır; denetim kaydı.
- `private.robot_site(parsel, alan adı, ağaç yarıçapı)`: maraba'nın saha dosyası (GeoJSON FeatureCollection, WGS84, [boylam, enlem], koordinatlar 8 ondalık). Özellik sırası: `area` (parselin son onaylı sınırı, adı talep numarası; parselin adı robota gitmez), `obstacle` (etkin ağaçlar yerlerinin konumunda, ad yer kodu, `radius_m` ağaç yarıçapı; ardından `no_go`, `well`, `pool`, `shed` türlerinin nokta bölgeleri, `radius_m` 1,0), `keepout` (aynı türlerin çokgen bölgeleri, çok parçalılar parça parça; kimliğe göre), `poi` (`entry_point` ve `gate` noktaları, `label` bölge türü). Her bölge (çokgen `keepout`, nokta `obstacle` ve `poi`) `Z-<kimliğin ilk 8 karakteri>` adını alır; bölgenin adı (sahibin ya da ops'un yazdığı serbest metin) robota hiç gitmez (`20261205100000`; önceden çokgenler adlarıyla gidiyordu). Bir tür içinde tekrarlanan ada (çok parçalı bölgenin ikinci parçası, ilk 8 karakteri aynı iki kimlik) özelliğin ` (Z-<kimliğin ilk 8 karakteri>)` eki eklenir (çok parçalı bölgenin parçalarında `.<parça>` ile). Ek de tekrarlanırsa kimliğin tamamı kullanılır (maraba aynı türde iki aynı adı reddeder). Diğer bölge türleri ve geometriler (ör. çit çizgisi) dosyaya girmez.
- **Robotun RPC'leri** (`robot_*`; `authenticated`'a açık, yetki içeride): hepsi demo'yu reddeder ve çağıranın robotunu `robot_for_caller` ile bulur (yoksa ya da pasifse `forbidden`). Başka bir robotun görevi ya da komutu `not_found`'dur. Mesajlar `schema` = `orchados.robot/1` taşımalıdır; mesajdaki `robot_id` kullanılmaz (robot çağırandır). Robotun metinleri (`reason`, `message`, `agent_version`) kırpılır, boşsa boş değer, en fazla 500 karakter. Her tekrar gönderim zararsızdır.
  - `robot_fetch_order()` → `{"order": açık görevin order mesajı ya da null, "commands": bekleyen komutların instant_action mesajları, eskiden yeniye}`. Yayını kaçıran komut robota buradan ulaşır.
  - `robot_ack_order(p_ack)` (`order_ack`): kabulde görev `accepted`, `accepted_at`, `work_width_m` (0 < g ≤ 5, aksi `invalid_input` / `work_width_m`), olay `ack`; retde `rejected`, `reason`, `finished_at`, olay `rejected` (görev kapanır, robot yeniden gönderilebilir; bekleyen komutları kapanır, aşağıda). Görev `dispatched` değilse: aynı karar sessizce geçer (geç gelen bir kabul, genişlik henüz yoksa yine yazar), farklı karar `invalid_status`. Biçim hatası `invalid_input` / `ack`.
  - `robot_report_state(p_state)` (`state`): `seq` tamsayı ve ≥ 0, `mission_state` protokolün kümesinden, `ts` ISO 8601, en fazla 16 KB; aksi `invalid_input` / `state`. `seq` robotun satırındakinden büyük değilse hiçbir şey yapılmaz (eski ya da tekrar gelen durum son durumu geri almaz). `order_id` robotun açık göreviyse ve `mission_state` öncekinden farklıysa olay `state` (yükte `seq`, varsa `errors`) ve görev durumu: `starting`, `running`, `charging` → `running`; `paused` → `paused`. `received`, `idle`, `done`, `failed`, `aborted` görev durumunu değiştirmez; görevi `robot_finish_order` kapatır.
  - `robot_append_track(p_chunk)` (`track_chunk`): `chunk_seq` ≥ 0, en fazla 600 nokta, her nokta `[t (sayı), enlem (-90..90), boylam (-180..180), biçme (bool)]`; aksi `invalid_input` / `track`. Aynı `chunk_seq` ikinci kez gelirse yok sayılır. Kapanmış görevin parçası da alınır (ajanın çevrimdışı kutusu). Yeni parçadan sonra `private.robot_try_coverage(görev)`.
  - `robot_ack_action(p_result)` (`action_result`): bekleyen komut `ok` ya da `failed`, `message`, `resolved_at`; olay `command_result`. Komut beklemiyorsa sessizce geçer. Biçim hatası `invalid_input` / `action_result`. Önce komutun görevini `FOR SHARE`, sonra komutu `FOR UPDATE` kilitler (görev → komut sırası, `robot_finish_order` ile aynı; ikisi kilitlenmez).
  - `robot_finish_order(p_result)` (`order_result`): `outcome` `done`, `failed` ya da `aborted`; `last_chunk_seq` ≥ -1 (iz yoksa -1); aksi `invalid_input` / `result`. Açık görevi kapatır: durum, `reason` = `message` (robotun yerel arayüzünden iptalde `local_abort`), `last_chunk_seq`, `finished_at`; olay `finished`; bekleyen komutları kapanır; ardından `private.robot_try_coverage`. Görev kapalıysa aynı sonuç sessizce geçer, farklısı `invalid_status`.
  - **Kapanan görevin komutları:** Görev kapanınca (sonuç ya da ret; başka kapatan yol yok) cevaplanmamış komutları `failed`, mesaj `order_closed`, `resolved_at` dolu ve her biri için `command_result` olayı (`private.robot_close_pending_commands`). Böylece eski bir `pause`, `resume` ya da `abort` sonraki görevde robota gelmez. Ajan da `order_id`'si o anki siparişi olmayan komutu uygulamaz, `ok=false` / `not_current_order` ile cevaplar.
  - **Kilit:** `robot_append_track` görev satırını `FOR SHARE`, `robot_finish_order` `FOR UPDATE` kilitler; son parça ile sonuç sırayla işlenir ve ikisinden biri kapsamayı tam izle dener. Kapsama hesabı görev başına bir işlem danışma kilidi (`robot_coverage:<görev>`) alır ve parçaları ondan sonra yeni bir sorguyla okur: aynı anda gelen iki son parçadan ikinci deneme ikisini de görür.
  - **İstasyon ağında kilit sırası:** Görevin durumu değişince `robot_mission_legs_end` tetikleyicisi org'un bacak kilidini (`private.fleet_legs_lock`) alır; planlayıcının apply'ı ve dakikalık iş bu kilidi önce alıp sonra görev satırlarını kilitler (akşam duraklatma, sabah devam: `FOR UPDATE`). Ters sıra kilitlenmeye (deadlock) yol açıyordu: filo simülasyonunda yaklaşık 20 koşuda bir `robot_report_state` ile `fleet_planner_apply` birbirini bekledi. Anahtarı açık org'da görev durumunu değiştiren fonksiyonlar bacak kilidini her satır kilidinden önce alır (`20261211100600_fleet_legs_lock_order.sql`): `robot_ack_order`, `robot_finish_order` ve `ops_close_robot_mission` her zaman; `robot_report_state` yalnız durum açık görevi başka bir duruma taşıyacaksa (görevin durumu kilitsiz okunur; hiçbir şeyi değiştirmeyen kalp atışı kilidi almaz ve bir apply'ı beklemez).
- `private.robot_try_coverage(görev)` → kapsama kimliği ya da boş. Görev açıksa boş; kapalıysa `compute_mission_coverage(görev)` (varsayılan parametreler). Hesap hata verirse hesap geri alınır, uyarı yazılır, göreve `coverage_failed` olayı eklenir (yükte yalnız `sqlstate` ve `method_version`; hata metni veri içerebileceği için yazılmaz) ve boş döner: robotun parçası ya da sonucu bu yüzden reddedilmez, oran bilinmiyor kalır. Çağıranın `statement_timeout`'u (`authenticated` için 8 sn) hesabı keserse de (`query_canceled`, 57014; PL/pgSQL'de `when others` bunu yakalamaz, adıyla ayrıca yakalanır) aynısı olur. Zaman aşımı `retry_robot_coverage` ile bir kez yeniden denenir; diğer hatalar kendiliğinden yeniden denenmez: görevin sonraki bir parçası yeniden dener, yoksa düzeltmeden sonra geliştirici `compute_mission_coverage`'ı çalıştırır. Ops talep sayfasında "Kapsama hesaplanamadı" görür; yeniden denenecek bir zaman aşımında "Kapsama hesabı uzun sürdü" görür (`ops_service_coverage`, `coverage_retry_pending`).
- `private.retry_robot_coverage()` → yeniden denenen görev sayısı. pg_cron işi `robot-coverage-retry` (10 dakikada bir, `postgres` rolüyle: sorgu süresi sınırı yok) çağırır. Seçim (`private.robot_coverage_retry_pending(görev)`): kapalı görev, izi tam (`compute_mission_coverage`'ın kendi koşulları: `last_chunk_seq` ≥ 0, `0..last_chunk_seq` parçaları var, `work_width_m` dolu), kapsaması yok, son `coverage_failed` olayının `sqlstate`'i `57014` ve `retry` işaretli bir `coverage_failed` olayı yok; en eski bitiş önce. Her göreve bir kez: hesap yine hata verirse (iptal dahil) ya da yine boş dönerse yüke `"retry": true` eklenmiş bir `coverage_failed` olayı yazılır (hata verdiyse `sqlstate` ile) ve görev bir daha seçilmez. Başarılı denemede olay yazılmaz. Seçim `coverage_failed` olaylarının kısmi dizininden (`robot_mission_event_coverage_failed_idx`) okunur.
- `private.compute_mission_coverage(görev, max_gap_s = 5)` → kapsama kimliği ya da boş (`coverage-v1`, tasarım §5.6). Boş döner: `last_chunk_seq` boşsa ya da `0..last_chunk_seq` parçalarından biri yoksa (iz eksik; sonraki parçalar sayılmaz), robot `work_width_m` bildirmediyse, sahada biçilebilir alan yoksa. `last_chunk_seq = -1` (iz yok) da boş döner: oran 0 değil, bilinmiyor (sahibe gösterilemez). Aynı `(görev, coverage-v1, params_hash)` varsa onun kimliği döner. Adımlar:
  1. Parçalar `chunk_seq`, sonra parça içindeki sırayla açılır; ardışık iki noktanın ikisi de biçiyorsa ve `0 < dt ≤ max_gap_s` ise bir segment olur.
  2. Segmentler UTM'e (`private.utm_srid`: alanın ağırlık merkezinin dilimi; kuzeyde `326zz`, güneyde `327zz`) dönüştürülür ve `work_width_m / 2` kadar genişletilir (yuvarlak uç); birleşimi biçilen alandır.
  3. Biçilebilir alan = `site`'taki `area` − (`obstacle` noktaları `radius_m` daireleriyle + `keepout` çokgenleri). Hepsi görevin `site` anlık görüntüsünden: gönderimden sonra değişen sınır, ağaç ya da bölge hesabı değiştirmez.
  4. `ratio = alan(biçilen ∩ biçilebilir) / alan(biçilebilir)`; `covered_geom` aynı kesişimin WGS84 hali.
  5. `params.tree_radius_m` sahadaki ilk `obstacle`'ın `radius_m`'si (ağaçlar önce gelir), yoksa `null`.
- `private.service_last_done_mission(talep)`: talebin son `done` görevi (son gönderilen).
- `ops_complete_service_request(talep, gün, not, yapan = boş, p_owner_coverage_id = boş)`: önceki davranış aynen (dört ve üç argümanlı çağrılar çalışır), ek olarak `p_owner_coverage_id` verilmişse kapsama talebin son `done` görevine ait olmalı ve etkin yapan (`coalesce(yapan, hizmetin varsayılanı)`) `robot` olmalı; aksi `invalid_input` / `owner_coverage`. Seçim talebe (`owner_coverage_id`) ve denetim kaydına yazılır.
- `ops_service_coverage(talep)` → `(mission_id, coverage_id, ratio, mowable_area_m2, covered_area_m2, covered_geojson, can_show_owner, coverage_failed, shown_to_owner, coverage_retry_pending)`. Talebin ops'u (`service_request_for_ops`). Talebin son `done` görevi ve onun en yeni kapsaması; kapsama henüz yoksa kapsama sütunları boş ve `can_show_owner` yanlış; `done` görev yoksa satır yok. `coverage_failed`: kapsama yok ve görevin `coverage_failed` olayı var (iz eksik değil, hesap hata verdi). `coverage_retry_pending`: hata bir zaman aşımıydı ve `robot-coverage-retry` görevi henüz yeniden deneyecek (`private.robot_coverage_retry_pending`). `shown_to_owner`: talebin `owner_coverage_id`'si dolu, yani ops kapatırken kapsamayı sahibe göstermeyi seçti (iş `done` olduktan sonra yeni görev gönderilemediğinden bu hep bu görevin kapsamasıdır). "Tamamla" formu bununla kutuyu açar ya da kapatır; talep sayfası oranı, "Kapsama hesabı uzun sürdü" (yeniden denenecek), "Kapsama hesaplanamadı" ya da "Bilinmiyor" yazısını ve `done` talepte "Sahibe gösterildi" ya da "Sahibe gösterilmedi" bilgisini gösterir.
- `owner_service_coverage(talep)` → `(ratio, covered_geojson, boundary_geojson)`. Çağıran parselin sahibi (`authz.user_parcel_ids('{owner}')`, talepleri okuyabilenle aynı; demo sahibi de okur, fonksiyon salt okur), talep `done` ve `owner_coverage_id` dolu; aksi satır yok. `boundary_geojson` hesabın yapıldığı alan (sahanın `area`'sı). Robot, görev, iz, parametre döndürmez.
- `private.robot_order_message(görev)`: protokolün `order` mesajı (`schema`, `robot_id`, `ts`, `order_id`, `order_update`, `site`, `mission`, `issued_at` = gönderme zamanı). `private.robot_instant_action_message(komut)`: `instant_action` mesajı (`action_id` = komut kimliği, `order_id` = görev). Zamanlar UTC, ISO 8601, milisaniyeli (`private.robot_ts`).

**Kurallar:**
- **Robot org üyesi değildir:** `org_role`'e değer eklenmez. Robot kullanıcısının `membership`'i, `parcel_access`'i yoktur ve hiçbir tabloyu doğrudan okumaz (kendi `robot` satırını da). Yetkisi yalnız kendi robot satırı üzerinden, `security definer` RPC'lerle gelir. Pasif robot RPC çağıramaz ve kanala katılamaz.
- **Kanal (`robot:<robot_id>`):** Realtime Authorization ile özel kanal. `realtime.messages` üzerinde iki politika, `to authenticated`, yalnız `extension = 'broadcast'` ve satırın `topic`'i katılınan kanalın konusu (`realtime.topic()`):
  - `robot_channel_select` (dinleme): `can_use_robot_channel(realtime.topic())`, robot, ops ve saha ekibi.
  - `robot_channel_insert` (yayın): `can_send_robot_channel(realtime.topic())`, yalnız robotun kendisi, ve `event` boş, `state` ya da `video_signal` (robot kamerası, `20261209100600`). Realtime (2.143) istemcinin yayın yetkisini kanala katılırken bir kez, olayı boş bir deneme satırıyla denetler (`realtime.authorize`) ve istemci yayınlarını tabloya yazmaz. Bu yüzden boş olay kabul edilir ve olay sınırı yalnız olay adı taşıyan satırlarda işler; Realtime'ın canlı yolda gerçekten uyguladığı, gönderenin robot olmasıdır. Robotun kendi kanalına başka bir olay yayınlaması ise zararsızdır: kanalı yalnız kendisi ve personel dinler, komutlar veritabanından gelir.
  Tablo Realtime'ın kendisinindir; migration politikaları yalnız tablo varsa yazar. Realtime yerelde açıktır (`supabase/config.toml`).
- **Devre dışı bırakma:** `ops_set_robot_active(robot, false)` RPC yolunu hemen keser (`robot_for_caller` pasif robotu reddeder); bu yüzden açık görevli robotta reddedilir (`robot_busy`). Yanıt vermeyen robotun görevi önce `ops_close_robot_mission` ile kapatılır. Canlı kanal ise Realtime yetkiyi katılırken ve belirteç yenilenirken denetlediği için robotun bir sonraki katılımında ya da belirteç yenilemesinde kesilir; o ana kadar açık bağlantı yayın alabilir.
- **Görevler ve komutlar:** `robot_mission`, `robot_mission_event`, `robot_mission_command`, `robot_track_chunk` ve `robot_state`'i org'un `ops` ve `field_staff` üyeleri okur; sahip ve robot okumaz. Doğrudan yazma yok, yalnız RPC. Hepsi `attach_demo_guard`'lı. Robot görevini ve bekleyen komutlarını yalnız `robot_*` RPC'leriyle alır.
- **İptal edilen talep:** Talep hangi yoldan olursa olsun `cancelled`'a geçince (`service_request_abort_robot_mission` tetikleyicisi) açık görevi için `abort` komutu yazılır (`requested_by` boş, olay yükünde `reason: service_request_cancelled`) ve yayınlanır. Görevi robotun sonucu kapatır.
- **Kimlik bilgileri** robottaki ortam dosyasındadır (`~/robot.env`), repoya girmez.
- **Kapsama ve sahibe gösterim (sahip kararı, 2 Aralık 2026, seçenek A):** Oran robotun kendi konum tahminine dayanır; GPS hatası onu yüksek ya da düşük gösterebilir. Bu yüzden sahibe kendiliğinden gösterilmez: operasyon "Tamamla"da kapsamayı göstermeyi seçerse (`p_owner_coverage_id`) sahip talep sayfasında biçilen alanı ve oranı görür. Seçim yalnız yapan `robot` iken ve talebin son `done` görevinin kapsaması için yapılabilir. Seçilmediyse ya da iş `crew` ile kapandıysa sahip hiçbir şey görmez (eksik oran ya da "kapsama yok" yazısı da yok). Sahip robot kimliğini, izi, olayları ve parametreleri hiçbir durumda görmez.
- **Kapsama sürümlüdür:** Sonuç yöntem sürümünü (`coverage-v1`) ve parametrelerini taşır. Yeniden hesap eski sonucu silmez ve değiştirmez; başka parametreler yeni satırdır. Sahibe gösterilen sonuç talepte adıyla tutulur, sonradan bir yeniden hesap onu değiştirmez.

### Robot kamerası

Tasarım: [superpowers/specs/2026-12-04-filo-haritasi-design.md](superpowers/specs/2026-12-04-filo-haritasi-design.md) §5 (iş paketi B). Mesajlar: [arayuzler.md](arayuzler.md) "Robot görev protokolü" › "Kamera". Migration `20261209100600_robot_camera.sql`. Görüntüleri ve kayıtları yalnız robotun org'unun `ops` ve `field_staff` üyeleri görür; sahip, izleyici, başka org ve demo ziyaretçisi görmez; görüntüler LLM'e ve AI worker'a gitmez.

| Tablo | Ne tutar |
| --- | --- |
| `robot_camera_request` | Fotoğraf isteği: `org_id`, `robot_id` (bileşik yabancı anahtar), `kind` (`front` ön kamera, `pano360` kitin 360° kamerası), `requested_by`, `requested_at`, `status` (`pending`, `done`, `failed`, `expired`; `answered_at` yalnız `pending` değilken dolu), `message` (robotun hata kodu: `camera_unavailable`, `camera_busy`, `too_soon`, `upload_failed`), `snapshot_id` (yalnız `done`'da). 60 sn'den eski `pending` okunurken `expired` sayılır; aynı robota sonraki istek onu `expired` yazar. Geç gelen fotoğraf `expired` isteği de `done` yapar |
| `robot_snapshot` | Robotun yüklediği fotoğrafın kaydı, ekleme-yalnız (UPDATE reddedilir; DELETE yalnız 30 günden eski satırda, saklama işi için): `id` (robotun `snapshot_id`'si), `org_id`, `robot_id`, `mission_id` (robotun kendi görevi ise), `request_id` (`reason` `requested` ise dolu, değilse boş), `kind`, `reason` (`requested`, `self_paused`, `error`), `sha256`, `bytes` (ön kamera en çok 512 KB, 360° en çok 4 MB), `width`, `height`, `taken_at` (robotun saati), `received_at`, `position` (`Point`, 4326, boş olabilir), `heading_deg`, `storage_path` (= `<org_id>/<robot_id>/<sha256>.jpg`) |
| `robot_video_session` | Canlı görüntü oturumu: `org_id`, `robot_id`, `opened_by`, `opened_at`, `expires_at` (açılışta +5 dk; en çok açılış +30 dk), `closed_at`, `close_reason` (`closed`, `expired`, `replaced`, `no_connection`, `robot_ended`). Robot başına en çok bir açık oturum (kısmi benzersiz indeks). Görüntünün kendisi hiçbir yere yazılmaz |

Üçü de `attach_demo_guard`'lı; erişim ya da kimlik vermedikleri için `attach_demo_account_guard` gerekmez. Okuma RLS ile; doğrudan yazma yok.

**Depolama:** özel kova `robot-snapshots` (yalnız `image/jpeg`, kova sınırı 4 MB). Yol `<org_id>/<robot_id>/<sha256>.jpg`: içerik hash'iyle adreslenir, var olan nesne değiştirilmez. Ekleme: yalnız etkin robotun kendisi, kendi klasörüne (`authz.robot_snapshot_own_path`); okuma: org'un `ops` ve `field_staff`'ı (imzalı URL) ve robotun kendisi. Güncelleme ve silme politikası yok; demo kullanıcısı hiçbirini yapamaz.

**Fonksiyonlar** (hepsi önce `private.assert_not_demo()`):
- `ops_robot_camera_request(robot, tür)` → istek kimliği. Robotun org'unun ops'u ya da saha ekibi (başkasına robot var olsa da `not_found`); tür bilinmiyorsa `invalid_input` / `kind`; robot pasifse `robot`; robotun son durumunda `camera.<tür>` doğru değilse `camera`; aynı robota 10 sn içinde bir istek daha `too_soon`. Robot satırı kilidiyle sıraya girer. İstek, denetim kaydı `robot.camera_requested` (`request_id`, `kind`) ve kanala `camera_request` yayını; isteyenin kimliği robota gitmez.
- `robot_report_snapshot(p_snapshot)` (robot): biçim hatası `invalid_input` / `snapshot`, boyut sınırı `bytes`, nesne yoksa ya da boyutu ve türü uymuyorsa `object`, isteğin türünden başka tür `kind`, başka robotun isteği `not_found`. Aynı `snapshot_id` ikinci kez zararsız. İsteği `done` yapar ve kanala `snapshot` yayınlar.
- `robot_report_camera_result(p_result)` (robot): yalnız `ok` yanlış; `pending` isteği `failed` yapar ve `camera_result` yayınlar, cevaplanmış isteğe dokunmaz.
- `ops_robot_video_open(robot)` → `{session_id, expires_at}`: ops ya da saha ekibi; robot etkin ve son durumunda `camera.live` doğru (`live`); robotun açık oturumu `replaced` ile kapanır (robota `bye`). Denetim `robot.video_opened`. Edge Function `robot-video` (`open`) çağırır.
- `robot_video_session(oturum)` (robot) → `{session_id, expires_at}`; kapalı ya da süresi dolmuşsa `invalid_status`. `robot-video` (`ice`) çağırır.
- `ops_robot_video_signal(oturum, tür, yük)`: yalnız oturumu açan (başkasına `not_found`); oturum açık değilse `invalid_status`; tür `offer` (`{sdp}`, en çok 16 KB) ya da `ice` (`{candidate}`); `answer` robotundur, `bye` kapanışla gider (`type`). Robota `video_signal` yayını.
- `ops_robot_video_extend(oturum)` → yeni bitiş: +5 dk, en çok açılış +30 dk. `ops_robot_video_close(oturum, gerekçe = 'closed')`: açan kapatır (`closed`, `no_connection`, `robot_ended`, `expired`: tarayıcının süre sayacı; süresi geçmişse her zaman `expired`), denetim `robot.video_closed` (`duration_s` ile; aktör oturumu açan, `replaced`'te ayrıntıda `replaced_by`; `expired`'da aktör `system`), süresi dolmamışsa robota `bye`; kapalıysa bir şey yapmaz. Kimsenin kapatmadığı süresi geçmiş oturumları pg_cron `robot-video-expire` (dakikada bir, `private.close_expired_robot_video_sessions()`) `expired` olarak kapatır ve denetler.
- `robot_fetch_order()` cevabına `snapshot_prefix` (`"<org_id>/<robot_id>/"`: robotun kovadaki klasörü; robot tablo okumaz) ve `camera_requests`: 60 sn'den genç `pending` isteklerin `camera_request` mesajları.

**Saklama (30 gün):** pg_cron `robot-snapshot-purge` (her gün 02.53 UTC) 30 günden eski satır ya da hiçbir satırın göstermediği 30 günden eski nesne varsa Edge Function `robot-snapshot-purge`'ü çağırır (Vault `robot_snapshot_purge_url`, `orchados_cron_secret`). Fonksiyon servis rolüyle `robot_snapshot_purge_due(limit)` (eski satırlar ve nesnesi silinebilir mi: aynı nesneye bağlı genç satır yoksa; ayrıca bildirimi hiç gelmemiş yüklemeler, yani hiçbir satırın göstermediği 30 günden eski nesneler, `id` boş) okur, nesneleri Storage API ile siler, sonra `robot_snapshot_purge_done(kimlikler)` satırları siler. İstek ve oturum satırları (görüntü yok) silinmez.

### Filo planlayıcısı

Tasarım: [superpowers/specs/2026-12-03-filo-planlayici-design.md](superpowers/specs/2026-12-03-filo-planlayici-design.md) (filo Aşama 2). Migration'lar `20261208100000_fleet_planner_enum_values.sql` (`service_postponed` şablonu) ve `20261208100100_fleet_planner.sql`. Kural motoru `supabase/functions/_shared/planner/` (`planner-v1`), Edge Function `fleet-planner`. Org başına bir anahtarla açılır (`fleet_planner_enabled`, varsayılan kapalı); kapalıyken hiçbir şey değişmez, ops'un elle yolu (`ops_schedule_service_request`, "Robota gönder") aynen çalışır.

| Tablo / sütun | Ne tutar |
| --- | --- |
| `station` | Robotların beklediği ve şarj olduğu istasyon: `org_id`, `name` (1–80), `location` (nokta, 4326), `charge_slots` (1–50, aynı anda şarj olabilecek robot), `active`, `created_by`. Yalnız `ops_save_station` yazar |
| `robot.home_station_id` | Robotun ana istasyonu (bileşik yabancı anahtar `(home_station_id, org_id)`); boş ya da pasif istasyon: robot planlanmaz (`robot_no_station` uyarısı). `ops_set_robot_home_station` yazar |
| `robot_model` planlama sütunları | `mow_rate_m2_h` (biçme hızı), `battery_work_min` (dolu bataryayla biçme süresi), `charge_min` (boştan dolu şarj), `travel_kmh` (istasyon ile parsel arası hız), `range_km` (istasyondan en uzak parsel, kuş uçuşu). MARABA-I başlangıç değerleri simülasyondan: 600 m²/sa, 120 dk, 90 dk, 3 km/sa, 5 km; gerçek robotla güncellenir. Biri boşsa modelin robotları planlanmaz |
| `fleet_planner_org` | Org başına anahtar ve tetik defteri: `fleet_planner_enabled` (varsayılan `false`; satır yoksa kapalı), `rerun_requested` (çalışma sürerken gelen olay), `poked_at`, `poke_reason`, `updated_by`; robotların yerel çalışma saatleri `work_start_hour` (varsayılan 7) ve `work_end_hour` (varsayılan 24 = gece yarısı; `0 ≤ başlangıç < bitiş ≤ 24`; bütün org'lar 07.00–24.00, arayüzde değiştirilmez, test ve simülasyon veritabanında değiştirir; migration `20261211100300`, tasarım [2026-12-06-calisma-saatleri-design.md](superpowers/specs/2026-12-06-calisma-saatleri-design.md) §4.1). `ops_set_fleet_planner_enabled` yazar. Demo org'u hiçbir zaman planlanmaz |
| `plan_run` | Bir çalıştırma (silinmez): `trigger` (`tick`: pg_cron, `event`: tetikleyici, `manual`: "Şimdi planla"), `reason`, `mode` (`nightly`: bütün ufuk yeniden; `event`: yalnız olayın dokunduğu), `commit_day` (yarını kesinleştiren gece çalıştırması), `method_version` (`planner-v1`, `planner-v2`, `planner-v3`; saat dilimleriyle yerleştiren çalıştırma `planner-v2.1` / `planner-v3.1`), `workability_version` (dilimlerin geldiği hava sürümü, örn. `workability-v3`; `result_summary.workabilityVersion`'dan üretilen sütun, dilimsiz çalıştırmada boş), `status` (`running`, `done`, `failed`; org başına tek `running`), `now_at` (planlama saati), `input_summary`, `result_summary` (motorun sayıları ve uygulananlar: `kept`, `inserted`, `moved`, `committed`, `dispatched`, `paused`, `resumed`, `postponed`, `conflicts`, `warnings`, `utilization`…), `error` |
| `plan_assignment` | Atama: `service_request_id`, `parcel_id` (bileşik yabancı anahtar), `robot_id` (yalnız robotu henüz seçilmemiş bir kilitte boş), `start_day`, `day_count` (1–14; büyük parsel aynı robotla ardışık günler), `slots` (`[{day, start, end}]`, gün başına planlanan saat; boş: henüz yerleşmedi), `seq` (robotun o günkü sırası), `status` (`plan_assignment_status`: `proposed` → `committed` → `dispatched` → `done` / `failed` / `moved`), `locked`, `locked_by`, `locked_at`, `reason` (kural ve değerler: geçiş, en erken ve son gün, hava kararları, iş ve yol dakikası, uzaklık, elenen adaylar), `mission_id` (gönderilen görev), `replaces_id` (yerini aldığı atama), `end_reason`, `postponed_from` (sahibe "ertelendi" denen gün), `run_id` (ops taşıması ve tetikleyici kilidinde boş), `created_by`, `committed_at`, `ended_at`. Talep başına tek açık (`proposed`, `committed`, `dispatched`) atama. Yeniden planlama silmez: eski satır `moved`, yenisi eklenir |
| `plan_warning` | Çalıştırmanın uyarısı: `run_id`, `service_request_id` ve/veya `robot_id`, `code`, `detail`. Kodlar: `no_capable_robot`, `out_of_range`, `no_boundary`, `no_price`, `deadline_missed`, `weather`, `weather_unknown`, `capacity` (tasarım §5.1) ve uygulayıcının eklediği robot istisnaları `robot_paused` (robot kendini duraklattı), `robot_offline` (15 dakikadır sessiz), `robot_rejected` (bugün bir işi reddetti ya da düşürdü; `charging` reddinde `detail.why` `charging` ve `detail.ready_at` robotun yeniden iş alacağı an), `robot_no_station`, gönderme hatası `dispatch_failed`. Güncel liste son `done` çalıştırmanın satırlarıdır; `event` çalıştırması gece planına bıraktığı taleplerin önceki uyarılarını taşır |
| `audit_event.entity_type` | `station` (`station.create`, `station.update`), `plan_assignment` (`plan_assignment.lock`, `.unlock`, `.move`), `fleet_planner` (`fleet_planner.enable`, `.disable`); `robot.home_station`; planlayıcının kesinleştirmesi `service_request.schedule` (aktör `system`, ayrıntıda `by: planner`) |

Okuma: beş tabloyu org'un `ops` ve `field_staff` üyeleri okur; sahip, izleyici ve robot okumaz. Doğrudan yazma yok. Hepsi `attach_demo_guard`'lı (kimlik ya da erişim vermedikleri için hesap kilidi yok).

**Fonksiyonlar:**
- Servis rolü (Edge Function `fleet-planner`): `fleet_planner_orgs()` (anahtarı açık, demo olmayan org'lar); `fleet_planner_claim(org, tetik, p_now = now())` → `{run_id, input, forecast}` ya da `{skipped: disabled|busy}`: çalıştırmayı açar (10 dakikadan eski `running` `failed` olur; meşgulse `rerun_requested`), kipi seçer (yerel 20:00'den sonra ve yarın için gece çalıştırması yoksa `nightly` ve kesinleştirme; `manual` da `nightly`, kesinleştirmesiz; diğerleri `event`), motorun girdisini (istasyonlar, robotlar: model değerleri, istasyon, `downToday` (`offline` 15 dk sessiz, `rejected`/`failed` bugünün planlı işini `charging` dışı bir gerekçeyle reddetti ya da düşürdü), `charging` (bugünün planlı işini `charging` ile reddettiyse son reddin anı `rejectedAt` ve robotun tahmini `readyAt`, ikisi de planlama saatinde; migration `20261208100200_robot_evening_dock.sql`), açık görev ve kimin duraklattığı (`planner`, `ops`, `robot`); talepler: alan, konum, `siteReady`, `hasPrice`, yapabilen modeller, en erken ve son gün, `pinned`, `plannedBefore`, `inProgress`; açık atamalar) ve parsellerin `work_forecast` yükünü (`private.work_forecast_payload`, 500'erli) döndürür. `fleet_planner_apply(run, sonuç)`: motorun çıktısını yazar (aşağıda), çalıştırmayı kapatır, `{rerun, kept, inserted, moved, committed, dispatched, paused, resumed, postponed, conflicts}` döner. `fleet_planner_fail(run, hata)`.
- `fleet_planner_apply` sırası: (1) `keepId`'li atamalar dokunulmadan kalır; diğerleri için talebin açık ataması `replacesId` ile aynı ve gönderilmemişse `moved` olur, yenisi eklenir (değilse çakışma sayılır, yeniden çalıştırma istenir); yeni atama yalnız sahibe bildirilen günde (`scheduled_date`) `committed` kalır. (2) Ele alınan taleplerin (`consideredRequestIds`) plana girmeyen açık atamaları `moved`. (3) Kesinleşmiş bir gün değişirse sahibe hemen `service_postponed` (bildirilen gün başına bir kez, `postponed_from`). (4) `commitRequestIds`: yarının önerisi `private.fleet_commit` ile kesinleşir: talep `scheduled`, `scheduled_date`, biçme oturumu, `quote_total_kurus` (tutar ya da tahmin), olay ve denetim, sahibe tek `service_scheduled` (çok günlük işte `days`). (5) `dispatchRequestIds`: `private.robot_dispatch` (ops'un "Robota gönder"iyle aynı denetimler); hata atamayı `failed` yapar, `dispatch_failed` uyarısı. (6) Akşam duraklatma ve sabah sürdürme komutları (`requested_by` boş, `reason` `planner_evening` / `planner_morning`: komut satırında, olay yükünde ve robota giden iletide; robot akşam istasyona döner, sabah istasyondan çıkıp sürdürür, `docs/arayuzler.md`). (7) Uyarılar.
- Ops: `ops_set_fleet_planner_enabled(org, açık)`; `ops_save_station(istasyon|boş, org, ad, enlem, boylam, şarj yeri, etkin)` → kimlik (`invalid_input`: `name`, `position`, `charge_slots`); `ops_set_robot_home_station(robot, istasyon|boş)` (`station`); `ops_lock_plan_assignment(atama, kilit)` (robotsuz kilidin kilidi açılmaz: `invalid_status` / `no_robot`); `ops_move_plan_assignment(atama, gün, robot = boş)` → yeni atama: kilitli; gün en erken yarın (bugün yalnız bugünkü işin robotunu değiştirmek için), en geç bugün + 14, yasal en erken günden önce değil (`withdrawal_period`, ayrıntı gün); robot org'un, etkin, istasyonlu ve modeli uygun (`robot`); kesinleşmiş gün değişirse sahibe "ertelendi"; `ops_set_service_quote(talep, tutar)`: fiyatsız (`estimate_total_kurus` boş) `requested` talebe tutar (karar 7; fiyatlı talepte `invalid_status` / `priced`); `ops_run_fleet_planner(org)` → Edge Function çağrıldı mı (Vault yoksa `false`). Hepsi demo'yu reddeder, `require_ops`.
- `portal_fleet_planner_enabled(parsel)`: talep formu model seçimini göstermesin diye.
- `customer_request_service`: planlayıcı açıkken talep model taşımaz (`robot_model_id` boş, fiyat hizmetin "tüm robotlar" satırından); model verilirse `invalid_input` / `robot_model`. Kapalıyken eskisi gibi.
- `public.work_forecast` gövdesi `private.work_forecast_payload`'a taşındı (davranış aynı); `ops_dispatch_robot_mission` denetimleri `private.robot_dispatch`'e taşındı (davranış aynı).
- Tetikleme: `private.fleet_planner_poke(org, neden)` Vault'ta `fleet_planner_url` ve `orchados_cron_secret` varsa `net.http_post` ile Edge Function'ı `event` olarak çağırır (20 saniyede en fazla bir kez; arada gelen `rerun_requested` olur); yoksa yalnız işaretler. pg_cron `fleet-planner` 10 dakikada bir (`tick`); gece planı 20:00'den sonraki ilk çalıştırmadır.

**Tetikleyiciler** (anahtarı açık org'larda; planlayıcının kendi yazdıkları `orchados.fleet_planner` işlem bayrağıyla atlanır):
- `robot_mission` eklenince (ops'un "Robota gönder"i): talebin açık ataması aynı robot ve bugünse `dispatched` olur, değilse `moved` ve yeni bir `dispatched` atama eklenir.
- `robot_mission.status`: `done` → atama `done`; `rejected`, `failed`, `aborted` → `failed` (`end_reason` `mission_<durum>:<gerekçe>`); `paused` dahil hepsi planlayıcıyı dürter.
- `robot.active` ya da `home_station_id` değişince dürter.
- `service_request`: `cancelled` → açık (gönderilmemiş) atama `moved`; `done` → açık atama `done`; ops'un verdiği ya da değiştirdiği `scheduled_date` (`ops_schedule_service_request`) → açık atama `moved`, o güne robotsuz, kilitli, `committed` bir atama (sahip zaten bildirim aldı); robotu sonraki çalıştırma seçer.

**Kurallar:**
- Kesinleşme (H37) sahibe bir gün önceden bildirilen gün ve tutardır: yalnız tutarı olan ve yarının hava kararı bilinen atama kesinleşir. Aynı gün için ikinci bildirim gitmez; gün içi saat değişikliği bildirilmez.
- Kilitli atamanın günü ve robotu planlayıcı tarafından değiştirilmez (yalnız saatleri o gün içinde yeniden dizilir); günü geçmiş kilit düşer.
- Kişisel veri planlayıcıya girmez: parsel kimliği, konumu, alanı ve talep bilgisi.

### Çok hizmetli filo: ilaçlama, ağaç dibi toprak işleme, hasat yardımcısı

Tasarım: [superpowers/specs/2026-12-03-coklu-hizmet-design.md](superpowers/specs/2026-12-03-coklu-hizmet-design.md); plan [superpowers/plans/2026-12-03-coklu-hizmet.md](superpowers/plans/2026-12-03-coklu-hizmet.md). Migration'lar `20261209100000_multi_service_enum_values.sql` (`service_unavailable` şablonu), `20261209100100_multi_service_catalog.sql` (katalog, aparat, parametreler, saatlik fiyat), `20261209100200_spraying.sql` (reçete, stok, hazırlık, uygulama kaydı), `20261209100300_multi_service_planner.sql` (gönderme, robot sonucu, planlayıcı). Kural motoru `planner-v2` (biçmeyi `planner-v1` gibi planlar); hava `workability-v2` (ilaçlama, toprak işleme; tarama ve biçme değişmedi). Simülasyon modelleri migration'la eklenmez (yükleyici, aşağıda).

| Tablo / sütun | Ne tutar |
| --- | --- |
| `service_type.work_mode` | İş biçimi: `area_coverage` (biçme, ilaçlama), `per_tree` (ağaç dibi toprak işleme), `hourly_rental` (hasat yardımcısı). Varsayılan `area_coverage` |
| `service_type.param_schema` | Talebin parametre şeması `orchados.params/1`: `{schema, version, fields: [{key, type, label, help?, unit?, optional?, min?, max?, step?, max_length?, options?}]}`; türler `number`, `text`, `choice`, `row_list`, `date`, `time` (`HH:MM`; `24:00` günün sonu, gece yarısı: 24.00'e kadar kiralama, migration `20261211100300`). Denetim `private.service_params_check` (web'de aynı kurallar `supabase/functions/_shared/service-params.ts`, ortak vektörler `service-params.vectors.json`); web formu şemadan üretilir. Kiralama şemasında zorunlu `date`, `start`, `end` |
| `service_type.notice_name`, `rental_min_minutes`, `rental_step_minutes` | Sahip mesajında hizmetin adı (ör. "ilaçlama"; boş: "ot biçme"); kiralamada en az süre ve saat adımı (dakika; yalnız `hourly_rental`) |
| `attachment_model` | Aparat modeli (genel liste, `robot_model` gibi): `code`, `name`, `kind` (`sprayer`, `tiller`, `carrier`), `tank_l` (yalnız ilaçlama tankı), `defaults` (talep boş bıraktığında iş parametreleri, ör. frezede `radius_m`, `depth_cm`), `active`. Migration ve simülasyon yükleyicisi yazar |
| `robot_attachment` | Robota takılı aparat geçmişi: `robot_id`, `attachment_model_id`, `mounted_at/by`, `removed_at/by`; robot başına tek takılı. `ops_set_robot_attachment` yazar (açık görevde `robot_busy`) |
| `service_type_robot_model` | `area_rate_m2_h` (alan işi m²/sa), `tree_rate_per_h` (ağaç/sa), `attachment_model_id` (hizmetin bu modelde istediği aparat; boş: yok). Biçme satırlarına modelin `mow_rate_m2_h`'ı taşındı; oranı olmayan biçme satırı modelin değerine düşer |
| `station.chemical_storage`, `fill_point` | İstasyonda ilaç deposu (deposuz istasyonun robotu ilaçlama almaz); tank dolum noktası (boş: istasyonun yeri). `ops_save_station` yazar |
| `price_list_service_item.unit` | `donum` ya da `hour`; hizmetin iş biçiminden konur (kiralama saatlik). Saatlik kural `private.service_quote_hours`: max(dakika/60 × saat ücreti, en az ücret) + KDV |
| `service_request.params`, `param_schema_version`, `price_unit`, `rental_start`, `rental_end`, `prescription_id` | Şemayla denetlenmiş, normalize parametreler (kiralamada kumandayı kullanacak kişinin adı olabilir: kişisel veri, LLM'e gitmez); şemanın sürümü; fiyatın birimi (`hour`'da `price_per_donum_kurus` saat ücretidir); kiralamanın penceresi (gün ve saatlerden); ilaçlamanın güncel reçetesi |
| `prescription` | Sahibin getirdiği e-reçete: belge yolu (`service-documents` kovası, `<org>/<parsel>/<sha256>.<uzantı>`), ürün adı, ruhsat numarası, dönüm başına doz ve birimi (`ml`, `l`, `g`, `kg`), dönüm başına su (L), hedef, hasattan önce bekleme (gün, `phi_days`), yeniden girme (saat, `rei_hours`), tarih ve geçerlilik; `status` `pending` → `approved` / `rejected` (gerekçeyle). İncelenen reçete değişmez; yenisi yeni satırdır |
| `chemical_stock` | İstasyonda teslim alınan ürün: istasyon, parsel, talep, kontrol edildiği reçete, ürün ve ruhsat, birim, etiket fotoğrafı (`label_path`), teslim alan. Ekleme-yalnız; başka sahibin işinde kullanılmaz |
| `chemical_stock_movement` | Ekleme-yalnız hareketler: `receipt`, `prepared`, `returned` (sahibe iade), `disposed` (açılmamış ürün imhası), `mix_disposed` (hazır karışımdaki ürün; stoğu değiştirmez); imhalarda `reason` ve `at_our_cost` (bedel bizde mi; ödeme ops'un işi). Stok: teslim − hazırlanan − iade − imha (`private.chemical_balance`) |
| `spray_preparation` | Bir gün için hazırlanan tank: talep (atamaya değil), robot, gün, tank no / tank sayısı, konan ürün ve su; `prepared` → `used` (iş bitti) ya da `disposed` (gece, iş başka güne kaydı ya da düştü, iptal). Aynı gün başka robota geçen işin tankları o robota aktarılır (denetim kaydı) |
| `spray_application` | Uygulama kaydı (iş bitince, değişmez): reçete, ürün ve ruhsat, atılan ürün (tanklardan), karışım (robotun bildirdiği), alan, başlangıç ve bitiş, o saatlerin tahmini (`weather`), bekleme ve yeniden girme süreleri. Hasat öncesi bekleme `finished_at`'ten sayılır |
| `robot_mission.result` | `order_result`'ın türe göre sonucu (`docs/arayuzler.md` "Görev türleri") |
| `plan_warning.code` | Yeni kodlar: `no_prescription` (onaylı ya da geçerli reçete yok), `no_product` (robotun istasyonunda ürün yok ya da yetmiyor), `no_trees` (konumlu ağaç yok), `phi_conflict` (hasat öncesi bekleme çakışması), `no_attachment` (gerekli aparat takılı robot yok), `prep_missing` (iş günü tank hazırlığı kaydedilmedi) |
| `audit_event.entity_type` | `robot_attachment`, `prescription`, `chemical_stock`, `spray_preparation` |

Okuma: `attachment_model`'i her oturum açmış kullanıcı; `robot_attachment`'ı org'un ops ve saha personeli; reçete, stok, hareketler, hazırlıklar ve uygulama kayıtlarını org'un ops ve saha personeli ile parselin sahibi (izleyici değil). Doğrudan yazma yok. Yeni tabloların hepsi `attach_demo_guard`'lı (kimlik ya da erişim vermezler). `service-documents` kovası özeldir (10 MB, PDF ve JPG/PNG/WEBP): okuma org'un ops ve saha personeli ile parselin sahibi, ekleme bu ikisi (parsel klasörüne); demo hiçbir zaman. Belgeler LLM'e gitmez; saklama mevcut saklama ve imha politikasına göre.

**Fonksiyonlar:**
- Sahip: `customer_request_service(…, p_params jsonb)` (parametreler şemayla denetlenir: `invalid_input`, ayrıntı `params.<alan>`, ipucu kod; kiralamada gün ve saat → pencere, 07.00–24.00 (migration `20261211100300`; önce 07.00–19.00), en az süre ve adım, cayma süresi kuralı H37 (`withdrawal_period`, ayrıntı en erken gün), en çok 90 gün sonrası; saatlik tahmin); `service_offers` iş biçimini, fiyat birimini, şemayı ve kiralama kurallarını da döner (saatlik hizmette alan tahmini yok); `customer_submit_prescription(talep, belge yolu, alanlar)` (yalnız ilaçlama, `pre_request`/`requested`; belge kovada yüklü olmalı); `service_job_record(talep)` (sahip ve personel: uygulama kaydı, kiralamanın kumanda süresi, yolu ve duruşları, işlenen ve atlanan ağaçlar).
- Ops: `ops_set_robot_attachment(robot, aparat|boş)`; `ops_save_station(…, p_chemical_storage, p_fill_lat, p_fill_lon)`; `ops_review_prescription(reçete, onay, gerekçe)` (ret gerekçesiz olmaz; karar kesin); `ops_parcel_reentry(org)` (yeniden girme ve hasat öncesi bekleme süresi süren parseller; ziyaret planlamasında uyarı için).
- İstasyon (org'un ops ve saha personeli): `ops_receive_chemical(talep, istasyon, ruhsat, miktar, birim, etiket yolu, not)` (ruhsat güncel reçeteyle, birim reçetenin dozuyla aynı; istasyonda depo şart); `ops_return_chemical`, `ops_dispose_chemical` (gerekçe ve bedel kimde); `ops_spray_prep_list(org, gün)` (o günün kesinleşmiş ya da gönderilmiş ilaçlamaları, robot, istasyon, reçete, stok, tank başına ürün ve su, hazırlananlar); `ops_record_spray_preparation(talep, tank, ürün, su)` (bugünün işi, onaylı ve geçerli reçete, robotun istasyonundaki stoktan); `ops_dispose_spray_mix(talep, gerekçe, bedel)`.
- Tank planı `private.spray_tanks(alan, doz, su, tank)`: tam tanklar ve kalan alana göre son tank; ürün orantılı; tankta artık kalmaz.
- Gönderme `private.robot_dispatch` → `private.robot_mission_body`: iş biçimine göre görev; robotun hizmetin aparatı takılı olmalı; ilaçlamada onaylı ve geçerli reçete ve o günün bütün tankları hazır olmalı (`invalid_input` `prescription` / `preparation`); toprak işlemede konumlu ağaç (`trees`).
- Robot: `robot_finish_order` türe göre `result` alır (`per_tree` bittiğinde ağaçlar zorunlu); bitmiş ilaçlama uygulama kaydını yazar, tankları `used` yapar. Kapsama yalnız `coverage` görevlerinde hesaplanır.
- Planlayıcı: `fleet_planner_claim` bütün robot hizmetlerini verir (iş biçimi, hava etkinliği, yetenekler ve oranlar, aparatlar, ağaç sayısı, kiralama penceresi, ilaçlama bilgisi: reçete durumu ve geçerliliği, bekleme süreleri, karışım ve ürün ihtiyacı, istasyon başına stok, bugün robot başına hazır tank; istasyonların deposu; robotların aparatı ve tankı; parsellerin bekleme pencereleri `sprayWindows`). `fleet_planner_apply` ayrıca: gece kalan karışımları imha eder (`overnight`, bedel bizde), bugünün tanklarını işin yeni robotuna aktarır ya da artık bugünün olmayan işin tanklarını imha eder, kesinleşmiş kiralamayı robotu kalmayınca sahibe "robot sağlanamadı" (`service_unavailable`, "ertelendi" değil) ile bildirir, yarının kiralamasını gece planından sonra da kesinleştirir. `ops_move_plan_assignment` kiralamanın gününü değiştirmez (`invalid_input` `day`).
- Tetikleyici: iptal edilen ilaçlamanın hazır karışımı imha edilir (ops iptalinde bedel bizde, sahip iptalinde değil).

**Kurallar:**
- Onaylı ve geçerli reçetesi, robotun istasyonunda ürünü olmayan ilaçlama kesinleşmez; tankları hazırlanmadan ya da gönderme anı denetiminden (rüzgâr, yağış, ıslaklık; `workability-v2` 11.4) geçmeden robota gitmez.
- Hasat öncesi bekleme kesinleşmiş ilaçlamanın planlanan bitişinden, uygulama kaydı yazılınca gerçek bitişten sayılır; o süre içinde parsele kiralama planlanmaz, kiralaması olan parsele ilaçlama o tarihlere yazılmaz (`phi_conflict`). Yeniden girme süresi boyunca insanlı iş (kiralama) planlanmaz.
- Kiralamanın penceresi değişmez; planlayıcı yalnız robotu seçer, hava yüzünden kaydırmaz (ops'a uyarı); robot yalnız pencere ve gidiş-dönüş süresince meşguldür.

**Simülasyon:** üç model (`sim_sprayer_bot`, `sim_tiller_bot`, `sim_carrier_bot`), aparatları, oranları, birer robot, ilaç depolu istasyon, üç hizmet ve örnek talepler `supabase/sim/multi-service.sql`'de; yalnız `scripts/fleet-sim-load.sh --target local|test` yükler (`pnpm db:fleet-sim`; barındırılan test projesine `fleet-sim-data` iş akışı). Pilot hedefi yoktur; pilot projesinin ref'ini taşıyan adres reddedilir.

### İstasyon ağı

Tasarım: [superpowers/specs/2026-12-05-istasyon-agi-design.md](superpowers/specs/2026-12-05-istasyon-agi-design.md) (§5; paket A: veri ve ekranlar). Migration `20261210100000_station_network.sql`. Org anahtarı `fleet_planner_org.station_network_enabled` (varsayılan kapalı; yalnız planlayıcı açıkken açılır, `private.station_network_enabled`). Kapalıyken hiçbir şey değişmez: planlayıcı `planner-v2`, siparişler bugünkü gibi; ağ düzenlenebilir ama planlamaya girmez. Açıkken planlayıcı `planner-v3` (B1), bacakları yazar ve gönderir (B2, migration `20261210100100_station_network_dispatch.sql`; aşağıda "Planlama ve gönderme").

| Tablo / sütun | Ne tutar |
| --- | --- |
| `station.kind` | `depot` (şarj yeri, ilaç deposu, tank dolumu, bakım) ya da `charge` (yalnız şarj ve bekleme); varsayılan `charge`. `chemical_storage` ve `fill_point` yalnız depoda (kısıt `station_depot_only_check`). Migration'da deposu ya da dolum noktası olan istasyonlar `depot` oldu; yalnız `chemical_storage`/`fill_point` yazan eski yazıcılar için tetikleyici (`station_infer_depot`) türü `depot` yapar |
| `station.dock_heading_deg` | Yanaşmış robotun pusula yönü (0 ≤ x < 360; maraba `station.heading_deg`). Ağda kullanılan istasyonda zorunlu (yoksa planlayıcı uyarısı `station_no_heading`). `location` artık yanaşmış robotun konumu demek. Robota giden adı `ST-<kimliğin ilk 8 hanesi>` (`private.station_dock_name`); org içinde tekil (`station_dock_name_unique`; `ops_save_station` böyle bir kimlik seçer) |
| `transit_node` | Ağ düğümü: `kind` (`station`, `parcel_entry`, `junction`), `station_id` (yalnız istasyon), `zone_id` ve `parcel_id` (yalnız giriş; parselin `entry_point` nokta bölgesi), `location` (yalnız kavşak), `name` (kavşakta zorunlu), `active`. Konum kopyalanmaz: istasyon düğümü istasyonun, giriş düğümü bölgenin noktasını okur (görünüm `transit_node_point`, `private.transit_node_geom`). İstasyon ve giriş bölgesi başına en çok bir düğüm. İstasyon düğümü istasyonla birlikte tetikleyiciyle oluşur ve istasyonun `active`'ini izler. Bir düğüm (istasyon, kavşak, giriş bölgesi) ancak oradaki her taslak ve onaylı yolun ucu yeni yere 3 m'den yakın kalırsa taşınır (`node_in_use`). `zone` tetikleyicisi (`zone_transit_guard`): taslak ya da onaylı yolu olan giriş bölgesi taşınamaz, türü ya da geometri tipi değişemez, silinemez (`node_in_use` / `zone`; ofis aracı Türkçe mesaj gösterir); böyle yolu yoksa silinen bölgenin düğümü ayrılır (`zone_id` boş, pasif; kaldırılan yolların geçmişi kalır) ve yeniden açılamaz |
| `transit_edge` | İki düğüm arası yol: `from_node`, `to_node`, `path` (LineString, 4326), `length_m` (coğrafi uzunluk, kayıtta hesaplanır; ≤ 2.500), `bidirectional` (varsayılan `true`), `status` (`draft` → `approved` → `retired`), `source` (`drawn`, `taught`), `name`, `note`, `replaces_id` (onaylı bir yolun düzenlemesi olan taslak), `created_by`, `approved_by/at`, `retired_by/at`. Onaylı yolun çizgisi değişmez: düzenleme yeni taslaktır (onaylı yol başına en çok bir açık taslak; yeniden düzenleme o taslağı değiştirir, not taşınır), onaylanınca eski yol `retired` olur; değiştirdiği yol artık onaylı değilse onay reddedilir (`invalid_status` / `replaced_not_approved`). Yalnız `approved` ve iki ucu `active` yollar planlamaya ve robota girer |
| `robot.current_station_id` | Robotun son yanaştığı istasyon (bileşik yabancı anahtar). `robot_state` tetikleyicisi `state.dock` org'un bir etkin istasyonunun adına (`ST-…`) karşılık gelince yazar; `null` ya da bilinmeyen ad değiştirmez. Ops `ops_set_robot_current_station` ile işaretler |
| `robot.transit_failed_at` | B2: robotun son yol yürüyüşünün başarısız olduğu an (görev `failed` ya da `aborted`, ya da `transit_far` ile reddedildi). Doluyken robot planlanmaz (`transitFailed`, uyarı `transit_failed`); robot bundan sonra bir istasyona yanaşınca (`state.dock` değişir ya da orada şarj başlar; aynı bildirimin tekrarı saymaz), ops `ops_set_robot_current_station` ile işaretleyince ya da "Araçla taşındı" (`ops_complete_vehicle_relocation`) ile boşalır |
| `robot_mission.dock` | B2: siparişin `order.dock`'u `{station, route}` (ikisi de sitede); yoksa boş. `robot_order_message` siparişe ekler |
| `robot_relocation` | Robotun evinin başka istasyona taşınması: `robot_id`, `from_station_id`, `to_station_id`, `origin` (`planner`, `ops`), `mode` (`self`, `vehicle`), `status` (`proposed`, `approved`, `rejected`, `expired`, `in_progress`, `done`, `failed`, `cancelled`), `reason` (planlayıcının sayıları; kişisel veri yok), `planned_day`, `proposed_by/at`, `decided_by/at`, `started_at`, `completed_at`, `note`. Robot başına en çok bir açık (`proposed`, `approved`, `in_progress`) geçiş. Öneri 2 günde düşer: saatlik pg_cron işi `relocation-expiry` (`private.expire_relocation_proposals`) `expired` yapar, `system` denetim kaydı yazar ve planlayıcıyı dürter; daha eski bir öneriye karar `invalid_status` / `expired`. B2: planlayıcının önerisi `origin = planner`, `mode = self`, `reason` ile yazılır (ops'un eşzamanlı önerisi kazanır, `on conflict do nothing`); onaylının günü `planned_day`'e yazılır; ilk bacağı gidince `in_progress` (şarj ya da meşguliyet reddinde, hiç yürümediyse yeniden `approved`); aynı saatlik iş onaylanmasından 7 gün sonra başlamamış kendi yürüyen geçişi `expired` (`completed_at` dolu), 2 günden uzun `in_progress` olanı `failed` yapar; araçla geçiş düşmez (7 günden uzun bekleyince uyarı); yol bacağı başarısız olunca `failed` (tasarım §5.5) |
| `plan_leg` | Planlayıcının robot günü parçası (B2 yazar; kurallar aşağıda): `robot_id`, `day`, `seq`, `kind` (`transit`, `work`, `charge`, `refill`, `night`), `assignment_id` (iş ve dolumda zorunlu), `relocation_id`, `station_id` (şarj, dolum, gecede zorunlu), `from_node`, `to_node`, `edge_ids` ve `edge_dirs` (sıralı, aynı uzunlukta; yolda en az bir yol zorunlu), `start_at`, `end_at`, `status` (`planned`, `committed`, `dispatched`, `done`, `failed`, `skipped`), `mission_id`, `run_id`; atama, geçiş ve görev bağları org'la bileşik yabancı anahtar (`plan_assignment` için `unique (id, org_id)` eklendi) |
| `robot_mission.kind`, `plan_leg_id` | `service` (talebin işi) ya da `transit` (iki düğüm arası yol). `transit` görevinde `service_request_id`, `session_id`, `parcel_id`, `boundary_id` boş olabilir (kısıt `robot_mission_service_fields_check`); ops'un elle gönderme tetikleyicisi (`robot_mission_fleet_insert`) yalnız `service` görevlerinde çalışır |
| `plan_warning.code` | Yeni kodlar: `no_path`, `no_depot`, `no_berth`, `station_no_heading`, `robot_no_transit`, `relocation_proposed`, `relocation_failed`, `transit_failed` |
| `audit_event.entity_type` | `transit_node` (`transit_node.create`, `.update`), `transit_edge` (`transit_edge.create`, `.update`, `.approve`, `.retire`), `robot_relocation` (`.propose`, `.approve`, `.reject`, `.cancel`, `.done`; robotun varışında aktör `system`); `robot.current_station`; `fleet_planner` (`station_network.enable`, `.disable`) |

Okuma: dört yeni tabloyu ve `transit_node_point`'i org'un `ops` ve `field_staff` üyeleri okur; sahip, izleyici ve robot okumaz. Doğrudan yazma yok; hepsi `attach_demo_guard`'lı (kimlik ya da erişim vermezler).

**Fonksiyonlar** (hepsi demo'yu reddeder, `require_ops`, denetim kaydı yazar ve `fleet_planner_poke` ile planlayıcıyı dürter; planlayıcı kapalıyken dürtme bir şey yapmaz):
- `ops_set_station_network_enabled(org, açık)`: açmak için planlayıcı açık olmalı (`invalid_status` / `planner_disabled`).
- `ops_save_station(…, p_kind, p_dock_heading_deg, p_clear_fill_point, p_clear_dock_heading)`: tür verilmezse korunur (yeni istasyonda depo ya da dolum noktası verildiyse `depot`, değilse `charge`); boş yön ve dolum noktası korunur, açık temizleme bayrağıyla silinir. Hatalar `invalid_input`: `kind` (şarj istasyonunda depo ya da dolum noktası), `dock_heading`, `fill_point` (nokta ile temizleme birlikte). Taslak ya da onaylı yolu olan istasyon 3 m ya da daha fazla taşınamaz (`node_in_use` / `moved`).
- `ops_save_transit_node(düğüm|boş, org, tür, ad, enlem, boylam, bölge, etkin)`: kavşak ekler ya da düzenler (ad ve konum zorunlu; yolu olan kavşak 3 m'den fazla taşınamaz), parselin giriş noktasını düğüm yapar (bölge `entry_point` nokta olmalı; varsa mevcut düğümü döner), giriş ve kavşağın etkinliğini değiştirir. İstasyon düğümü buradan değişmez (`invalid_input` / `kind`).
- `ops_save_transit_edge(yol|boş, org, başlangıç, bitiş, GeoJSON LineString, iki yönlü, ad, not, kaynak)`: taslak açar ya da taslağı yerinde düzenler; onaylı yol verilirse onu değiştiren yeni taslak açar. Kurallar: en az 2 nokta (`invalid_input` / `path`), iki uç farklı düğüm (`same_node`), kendini kesmez (`self_intersecting`), düğümler org'un ve konumlu (`from_node`, `to_node`, `…_point`), ilk ve son nokta düğüme 3 m'den yakın (`edge_endpoint_far`, ayrıntı `from` / `to`), uzunluk ≤ 2.500 m (`edge_too_long`, ayrıntı metre).
- `ops_approve_transit_edge(yol)`: yalnız taslak (`invalid_status`, ayrıntı durum); kurallar düğümlerin güncel konumuna göre yeniden denetlenir; değiştirdiği onaylı yol `retired` olur. `ops_retire_transit_edge(yol)`: taslak ya da onaylı yolu kaldırır (satır kalır).
- `ops_import_transit_route(org, rota, ad, iki yönlü, not)`: robotun öğret-kaydet rotası (LineString ya da onu taşıyan Feature); uçlar 3 m içindeki en yakın etkin düğüme oturur (yoksa `edge_endpoint_far`), `taught` taslak açar.
- `ops_set_robot_current_station(robot, istasyon)`: robot bir istasyona getirildi (org'un etkin istasyonu; `invalid_input` / `station`).
- `ops_propose_relocation(robot, hedef, kip = self, not)`: ops'un önerisi (`origin = ops`); robot etkin, hedef org'un etkin istasyonu ve evden farklı (`station`), açık geçiş yok (`invalid_status` / `open_relocation`). `ops_decide_relocation(geçiş, onay, not)`: yalnız 2 günden genç öneri. `ops_complete_vehicle_relocation(geçiş)`: araçla taşındı (öneri, onaylı, yürüyen ya da başarısız geçişten; başarısız geçiş, robotun başka açık geçişi varken `invalid_status` / `open_relocation`); `done`, `mode = vehicle`, ev ve `current_station_id` hemen hedef olur. `ops_cancel_relocation(geçiş, not)`: açık geçişi iptal eder.
- Varış: `in_progress` durumundaki kendi yürüyen (`self`) geçişte robot hedef istasyonda `state.dock` bildirince (ya da ops robotu oraya işaretleyince) geçiş `done` olur, `home_station_id` ve `current_station_id` hedef olur, denetim kaydı yazılır.

**Planlama ve gönderme (B2,** tasarım §5.5–5.7, §6.1, §6.6, §7.1–7.2**):**
- `fleet_planner_claim` anahtar açık org'a `types.ts`'in başındaki JSON'u ekler: `network` (etkin, konumlu düğümler; onaylı, iki ucu etkin ve uçları düğümlerine hâlâ 3 m'den yakın yollar: süzülür, hata değildir; `private.transit_edge_usable`, `private.fleet_network_input`), istasyonlara `kind`, `fillLat/Lon`, `hasHeading`, robotlara `currentStationId`, `transit` (`state.transit`), `transitFailed`, `anchor` (bugünün gönderilmiş ya da bitmiş son bacağının bitiş düğümü; gönderilmişse planlanan bitişi, bitmişse şimdi ve `batteryMin` = `state.battery.soc` × modelin iş dakikası; gönderilmiş ve bir istasyona yanaşacak yol bacağında `batteryMin` bu değerden kalan yürüme dakikası düşülerek, en az 0; batarya bildirilmemişse ya da başka bir bacak sürüyorsa yok, motor kendi varsayımını kullanır; `private.fleet_robot_anchor`, `20261211100700`), `relocation` (yalnız açık kayıt), taleplere `entryNodeId`, atamalara `dockStationId` (işin yanaşma istasyonu: gönderilmişse siparişin `order.dock`'u, değilse `reason.path.dock_station_id`; kesinleşmiş iş, istasyonda yer kaldıkça onu korur), `openRelocations`, `relocationHistory` (son 7 günde karar verilen ya da biten). Hiç bacağı gitmemiş günde robot yanaşık değilse ve son siparişi bitmiş (ya da kapanmış) bir işse çapa o parselin girişidir (iş günlerini aşıp parselde bitti; `20261210100200_station_network_charging_ready.sql`). Robotun açık `transit` görevi `openMission` değildir (robot çapasından planlanır). Anahtar kapalıyken girdi bayt bayt eskisidir.
- `fleet_planner_apply` (`private.fleet_write_legs`): bugünün ve sonrasının `planned`/`committed` bacakları her çalıştırmada silinip yeniden yazılır (reddedilmiş bir siparişin bacağı `skipped` kalır); `dispatched` ve `done` bacaklar donar ve aynı siparişin bacakları yeniden yazılmaz (başarısız ya da atlanmış sipariş yeniden planlanır); geçmiş günün kalan bacakları `skipped` olur. Claim'den sonra siparişi değişen (bir bacağı gitmiş ya da bitmiş) robotun bacaklarına dokunulmaz ve planlayıcı yeniden çalışır. Org'un bacaklarını aynı anda tek yazıcı değiştirir (`private.fleet_legs_lock`: apply, dakikalık iş, sipariş sonu). Kalan atamaların `reason.path`'i her çalıştırmada yenilenir; ağ değiştiği için iş siparişinin `order.dock`'u kurulamazsa (`dock_route`, `station_no_heading`, `site_spread`) atama düşmez, uyarı yazılır ve planlayıcı yeniden çalışır. Bacağın talebi o robottaki açık atamaya bağlanır (atamasız iş ve dolum bacağı yazılmaz). Durum: bugün ve kesinleşmişse yarın `committed`, gönderilmiş bir siparişin bugünkü bacağı `dispatched`, öteki `planned`. Öneriler (`private.fleet_write_relocations`), geçiş günleri ve `expireRelocationIds` (`private.expire_relocation`, saatlik işle aynı geçiş ve denetim kaydı) da yazılır; sonuç özetine `legs`, `transits`, `relocations_proposed`, `relocations_expired`. Çalıştırmaya `planner-v3` yazılır.
- Gönderme: `transit` bacağı `robot_mission.kind = 'transit'` ve `plan_leg_id` ile gider (`private.dispatch_transit_leg`); sitesinde önce rota (`R-<bacak kimliğinin ilk 8 hanesi>`: onaylı yolların çizgisi bacak sırasıyla ve yönüyle, ≤ 5 m aralıkla sıklaştırılmış; `private.transit_route_line`), sonra girişten başlıyorsa parselin alanı (`P-<parsel kimliğinin ilk 8 hanesi>`, görevin `area`'sı), başlangıç istasyonu (yanaşma yönü varsa), yanaşılacak istasyon (`ST-…`, yön) ve `order.dock` rotası (yolun tamamı iki yönlüyse kendisi, değilse istasyona giren iki yönlü kuyruğu `R-…-dock`; yoksa gönderilmez, uyarı `no_path` / `no_dock`); bütün site ilk noktasından (rotanın başı, planlayıcının ölçtüğü yer) 4,5 km içinde (`private.assert_site_spread`, `invalid_input` / `site_spread`). Ağdaki robotun iş siparişi `order.dock` taşır (`private.robot_order_dock`): atamanın `reason.path.dock_station_id`'si ve girişten istasyona yalnız iki yönlü yollardan rota (`dock_edge_ids`, `dock_edge_dirs`; rota `R-<atama kimliğinin ilk 8 hanesi>`, sitenin ilk özelliği); rota artık geçerli değilse `invalid_input` / `dock_route`. İş, günün o işe giden yol bacakları bitmeden gönderilmez: planlayıcı işi gönderdiğinde önce ilk yol bacağı gider (bacağın saati geldiyse); iş yalnız parselde (sınırın içinde ya da girişine 15 m'den yakın) ya da bugünkü son siparişi o parselin girişine giden yol olan robota gider (değilse `dispatch_failed` / `not_at_parcel`). Bir işe giden yolculuğun her bacağını planlayıcı gönderir (hava, tank hazırlığı, ilaçlama bekletmesi denetimleriyle); işe gitmeyen yolculuk (eve, gece istasyonuna, geçiş) önceki sipariş bitince gider (`private.fleet_next_leg`, `private.fleet_leg_ready`: bir siparişten hemen sonra hemen; şarj durağından sonra planlanan saatinde; günün ilk siparişi başlangıcından 15 dk önce; her durumda bacağın gerektirdiği batarya (dakikası + %15, `state.battery.soc`'tan) bildirilmişse ve robot `CHARGING` bildirmiyorsa (ajan şarj olurken her siparişi reddeder); yanaşan bir yolun hemen ardından ancak o siparişten sonra bildirilen bir durumla; evinden başka bir istasyona yanaşan yol planlanan başlangıcından en çok 15 dk önce: bunlar filo simülasyonunun bulduğu düzeltmeler, `20261210100200_station_network_charging_ready.sql`); dakikada bir pg_cron işi `fleet-legs` (`private.fleet_leg_tick`) ve her planlama da bakar. Yanaşan yolun hemen ardındaki şarj bacağı o siparişle `dispatched` tutulur, sıradaki yol gidince `done`; `night` yanaşma bitince `done`. Ret: şarj, meşgul ya da istasyondan çıkamama (`charging`, `busy`, `undock_failed`) yürüme sayılmaz, bacak geri çekilir ve 5 dakika (ya da robotun `ready_at`'i) beklenir (`private.robot_transit_held`; bir saatte üç ret ya da başarısızlıktan sonra da beklenir); başka gerekçeli ret yalnız bacağı düşürür. Başarısız yürüyüş (`failed`, `aborted`, `transit_far`): bacak `failed`, robotun o günkü kalan bacakları `skipped`, `robot.transit_failed_at`, yürüyen geçiş `failed`. `state.transit` bildirmeyen robota yol görevi gitmez.
- `ops_dispatch_robot_mission` (anahtar açık): robotun son `state.position`'ı parselin onaylı sınırında ya da bir giriş noktasına 15 m'den yakın değilse `not_at_parcel` (ekranda "Planlayıcıya bırak ya da günü kilitle").
- `ops_set_robot_home_station` (anahtar açık, robotun evi varken): ev değişmez, onaylı araçla geçiş açılır (`origin = ops`, `mode = vehicle`); açık geçiş varsa `invalid_status` / `open_relocation`.
- İlaçlama deposu (`private.spray_job_station(atama, gün)`): `reason.path.depot_id` (her çalıştırmada yenilenir; işin `order.dock.station`'ı da odur), yoksa o günün atlanmamış `refill` bacağının istasyonu, yoksa (ve anahtar kapalıyken) robotun evi. `ops_spray_prep_list`, `ops_record_spray_preparation` (stok ve `spray_preparation.station_id`) ve siparişin `refill_at`'i (dolum noktası, yoksa konum) buna göre.
- `ops_complete_vehicle_relocation` (B2'de yeniden): robotu plana geri alır (`transit_failed_at` boşalır).
- Denetim kaydı: `robot_relocation.start`, `.fail` (`system`), `robot.transit_failed`; planlayıcının önerisi `robot_relocation.propose` (`system`).

### Robot çalışma saatleri: sahibe akşam haberi, sabah özeti, sessiz saatler (paket N)

Tasarım: [superpowers/specs/2026-12-06-calisma-saatleri-design.md](superpowers/specs/2026-12-06-calisma-saatleri-design.md) §6; bahçe sahibinin cevabı [uzman-ajan-onerileri.md](uzman-ajan-onerileri.md) §14.10. Migration'lar `20261211100200_owner_robot_notice_enum_values.sql` (şablonlar) ve `20261211100201_owner_robot_notices.sql`. Yeni tablo yok.

| Nesne | Ne yapar |
| --- | --- |
| `notification_template` | `robot_evening_notice` (akşam haberi), `robot_morning_summary` (sabah özeti). İkisi de sahip başına (org, kullanıcı) ve gün başına bir mesajdır (iki org'da parseli olan sahip iki mesaj alır: telefon org başına `owner_profile`'dadır); `ref_id` şablon, org, kullanıcı ve günden türetilir (`private.robot_notice_ref`, md5), `notification_ref_once` ikinciyi atlar. Birden çok parsel varsa `parcel_id` boştur |
| `notification_status` | Yeni değer `superseded`: gece bekletilen ve sabah özetinin yerini aldığı mesaj (gönderilmedi, başarısız da değil). Ops bildirim ekranında "Sabah özetine katıldı" |
| `notification.vars.items`, `.more` | Robot mesajlarının listesi: en çok 5 öğe ve yaklaşık 420 karakter (ilk öğe her zaman), parsel adı denetim karakterlerinden arındırılıp 40 karaktere kısaltılır (`private.robot_notice_parcel`); metin 600 karakteri aşarsa gönderici sondaki öğeleri "ve N iş daha"ya katar (`ROBOT_NOTICE_MAX`); akşamda `{parcel, service?, from, to}` (yerel `HH:MM`, gece yarısı `24:00`), sabahta `{parcel, service?, outcome}` (`done`, `continues`, `not_done`, `problem`); `more` dışarıda kalan iş sayısı (1–99). Kişisel veri, robot iç bilgisi (batarya, hata kodu, konum) yok |
| `private.sunset_at(gün, enlem, boylam)` | `supabase/functions/_shared/workability/sun.ts`'in gün batımı denkleminin satır satır SQL karşılığı (üst kenar, kırılma −0,833°; Türkiye'de ~2 dk). pgTAP üç günü `sun.ts`'in değerleriyle karşılaştırır |
| `private.parcel_sunset(parsel, gün)` | Parselin hava noktasında (`weather_parcel_point`: son sınırın merkezi, yoksa konum; ikisi de yoksa Gaziantep merkezi 37,066 K, 37,383 D) gün batımı |
| `private.robot_evening_work(gün, 18.00_itibarıyla)` | Bir günün akşam kümesi: ataması 18.00'e kadar kesinleşmiş (`coalesce(committed_at, created_at)`) talep başına o günün gün batımından ve 18.00'den sonra biten dilimleri; aralık bu dilimlerin ilk başlangıcından (18.00'den önce değil) son bitişine, yani işin akşam kısmı. Akşam haberinde yalnız şu an `committed`/`dispatched`; sabah özetinde 18.00'de açık olan (`ended_at` boş ya da 18.00'den sonra) her durum: 18.00'den önce taşınmış ya da bitmiş atama o akşamın işi sayılmaz. `slots` boşsa (ops'un elle verdiği gün, planlayıcısı kapalı org) saat bilinmez ve akşam haberi gitmez; sabah özeti böyle işi görev olaylarından yakalar. Demo org'u yok |
| `private.enqueue_robot_evening_notices(şimdi)` | Yalnız yerel 18.00–22.00 arası; o günün akşam kümesinden sahip başına bir `robot_evening_notice` (`date`, `path` `/portal/hizmetler`, `items` başlangıca göre). 18.00'den sonra kesinleşen iş girmez |
| `private.enqueue_robot_morning_summaries(şimdi)` | Yalnız yerel 07.50–12.00 arası (sessiz saatte kuyruğa girer, 08.00'de gider); dünkü akşam kümesi ile dün gün batımından bu sabah 07.00'ye kadar `running` durumu bildirmiş görevlerin talepleri. Talep başına sonuç: `done` (talep bitti, ya da dün öğleden beri atama `done` ya da son görev `done`: talebi ops fotoğrafla gündüz kapatır, o zamana kadar `scheduled` kalır), `problem` (dün öğleden beri `failed` atama ya da son görev `failed`/`aborted`/`rejected`), `continues` (talep `scheduled`, açık görev, `dispatched` atama), `not_done` (geri kalan: ertelendi, gönderilmedi, iptal). Sıra: sorun, yapılamayan, süren, biten. Özet, listelediği taleplerin dün 22.00'den beri bekletilen `service_completed` ve `service_postponed` mesajlarını `superseded` yapar: 08.00'de aynı iş için tek mesaj |
| `private.notification_quiet_templates()` | Sessiz saatlerde bekletilen şablonlar: `service_scheduled`, `service_postponed`, `service_unavailable`, `service_completed`, `service_cancelled`, `robot_evening_notice`, `robot_morning_summary` |
| `private.notification_emergency_templates()` | Acil sınıfı: sessiz saatin istisnası. Bilerek **boş**; yangın ya da duman, robotu biri götürdü ya da kurcaladı, robot bahçeden çıktı, ilaç döküldü olayları robot bildirmeye başlayınca buraya şablon olarak eklenir |
| `private.notification_expires_at(şablon, vars)` | Robot mesajlarının süresi: akşam haberi gününün 22.00'si, sabah özeti ertesi sabahın 12.00'si; diğerleri boş. Tetikleyici bir sonraki denemesi bu ana düşen mesajı `failed` / `expired` yapar (bekletmez); `private.dispatch_notifications` her dakika süresi geçmiş `pending` robot mesajlarını aynı biçimde kapatır |
| `private.notification_quiet_release(şablon, an)` + tetikleyici `notification_quiet_hours` | `pending` bir mesajın `next_attempt_at`'i bekletilen şablonda yerel 22.00–08.00 arasına düşerse sabah 08.00'e alınır: ekleme, `notification_report` tekrar denemesi ve `ops_retry_notification` aynı yoldan geçer. Rapor, ziyaret, hesap ve giriş kodu mesajları etkilenmez |
| `public.service_request_plan(talep)` | Sahip portalı: `scheduled` talebin `committed`/`dispatched` atamasının gün başına aralığı (`day`, `starts_at`, `ends_at`), parselin gün batımı (`sunset_at`) ve `evening` (`ends_at > sunset_at`). Talebi göremeyen (sahip ya da org üyesi olmayan) ve önerilmiş atama için boş. `authenticated` |

**Zamanlama (pg_cron, UTC; Türkiye yıl boyu UTC+3):** `robot-evening-notice` `*/10 15-16 * * *` (yerel 18.00–19.50), `robot-morning-summary` `50 4 * * *` (yerel 07.50) ve `robot-morning-summary-catch-up` `*/10 5-6 * * *` (yerel 08.00–09.50). İlk çalıştırma mesajı yazar; sonrakiler yalnız kaçan bir çalıştırmayı telafi eder (gün başına bir mesaj). Gönderim her zamanki `dispatch-notifications` → `send-notifications` yolundandır; metinler `supabase/functions/_shared/messaging.ts`'te.

**Demo:** `private.is_demo_org` ve `authz.is_demo_account` her iki kuyruğa yazmada da atlanır (diğer bildirimler gibi).


## Zamansal durum: kavram eşlemesi

Kasım 2026'da bir "Zamansal Canlı Durum Modeli" (Temporal State Model) önerisi geldi: ağacın biyolojik durumunu çevresel veri, gözlem ve müdahalelerden zaman içinde tahmin eden bir katman. Önerinin kavramlarının çoğu bu modelde zaten var. Bu bölüm eşlemeyi, benimsenen kuralları ve bilinen boşlukları kayda geçirir. Paralel bir şema (ayrı `StateSnapshot` / `StateEstimate` tabloları) kurulmaz.

| Öneri | Bu modeldeki karşılığı |
| --- | --- |
| Organism / Tree, bahçe-parsel-ağaç | `Parcel` → `Slot` → `Tree`; tür ayrımı [Meyve türü](#meyve-türü) ile |
| Observation | `Measurement` (personel, uzman, AI, algoritma) ve `Assessment` |
| StateVariableDefinition | `MetricDefinition` |
| StateEstimate | Bir `Measurement` satırı: yöntem ve sürüm, belirsizlik, kaynak |
| StateSnapshot (bir andaki durum) | [Gösterilecek değer](#kurallar) kuralı: `tree_latest_measurement` ve `tree_latest_assessment`. Belirli bir tarihteki durum, aynı kuralın o tarihe kadarki satırlara uygulanmasıdır |
| Intervention | `Operation` |
| ModelVersion | `method` + `method_version` + `params_hash`; ürünlerde üreten hat ve sürüm |
| EnvironmentalMeasurement | Ölçüm değil, bağlam: aşağıdaki "Hava verisi (İP19)" bölümü |
| Prediction / Simulation Engine | Yok; kapsam dışı (aşağıda) |

**Kurallar:**
- **Tahmin bir ölçümdür.** Bir modelin ürettiği değer `Measurement`'a yazılır; yöntem ve sürümünü, belirsizliğini ve kanıtlarını taşır. Yeniden hesaplama eski tahmini silmez. İP18 verim tahmini bu kuralla yazılıyor ([verim-tahmini.md](verim-tahmini.md)).
- **Gözlenen, ölçülen, tahmin edilen, çıkarılan ayrı tutulur.** Gözlenen: personel cevabı ya da uzmanın görsel ölçeği (`staff`, `expert`). Ölçülen: cihazdan geometrik ölçüm (`algorithm`, örneğin `lidar_crown`). Tahmin edilen: modelin ölçülmeyen bir büyüklük için verdiği değer (`algorithm`, örneğin `yield_estimate`). Çıkarılan: ölçümlerden varılan yargı (`Assessment`, `Finding`). Ölçülen ile tahmin edilen bugün aynı kaynakla (`algorithm`) yazılıyor. Ayrım şimdilik metrik kodundadır: tahminin kendi kodu olur (`visible_cluster_count` ölçülen, `cluster_count_estimate` tahmin). Aynı metrik hem ölçülüp hem tahmin edilmez.
- **Veri yetmiyorsa tahmin yazılmaz.** Kalibre edilmemiş ya da girdisi eksik bir model sahibe değer göstermez; "veri yetersiz" gösterilir.
- **Ziyaretler arasındaki durum için ağaç başına model kurulmaz.** Yılda 2–6 ziyaretle ve sensörsüz, ağaç başına bir durum geçiş modeli (örneğin su stresi) kalibre edilemez; çıkan değer büyük ölçüde modelin varsayımı olur. Bu iş en az iki sezonluk veriden sonra, tek bir değişkenle ve parsel düzeyinde yeniden ele alınır. Adaylar (uzman ajan, [uzman-ajan-onerileri.md](uzman-ajan-onerileri.md) 8.8): periyodisite beklentisi, ana girdisi 1 ve 2 yıl önceki `fruit_load_scale` (soğuklama değil; daha güçlü girdi Ağustos'ta çiçek gözü dökümü ya da kışın çiçek gözü yoğunluğu gözlemi); kuraklık için önce SPI/SPEI (3, 6, 12 ay, parsel düzeyinde, yalnız uzmana). FAO-56 su dengesi ancak toprak derinliği bilinirse. İlk sürümde sahibe parsel düzeyinde bir stres endeksi de gösterilmez.

**Bilinen boşluklar** (ilk ihtiyaç doğunca çözülür, şimdi değil):
- **Ölçülen / tahmin bayrağı:** Metrik kodundaki ayrım portalda gösterilecekse `metric_definition`'a bir alan (ör. `is_estimate`) eklenir. İlk aday İP18 Faz 2.
- **Girdi soyu:** `measurement_evidence` bir ölçümü yalnız ürünlere (`asset`) bağlar. Başka ölçümlerden türetilen bir tahminin (verim: görünen salkım + taç hacmi) girdileri bugün yalnız `params_hash`'te izlenir. Gerekince `measurement_input` (tahmin → girdi ölçümleri) tablosu eklenir.
- **Oturumsuz ölçüm:** `measurement.session_id` zorunlu. Ziyaretler arasında üretilen bir tahmin bir oturuma bağlanamaz. Böyle bir model gelirse ya bir model çalıştırma oturumu türü açılır ya da sütun boş bırakılabilir hale gelir; karar o zaman verilir. Hava verisi bu yüzden `Measurement`'a değil kendi tablosuna yazılır.
- **Müdahale ayrıntısı:** `operation` parsel ya da alan düzeyindedir, ağaç hedefi yoktur. Yapan yalnız `crew` ya da `robot`'tur; sahibin kendi beyan ettiği işlemler (sulama, gübreleme) kaydedilmez. Sahip beyanı model girdisi olacaksa düşük güvenli ayrı bir kaynak olarak eklenir.

## Uydu gözlemi (İP21)

Tasarım, kural ve görünürlük: [uydu-izleme.md](uydu-izleme.md). Gözlem ölçüm değildir, `measurement`'a yazılmaz.

| Tablo / fonksiyon | Ne tutar |
| --- | --- |
| `public.satellite_observation` | Bir parselin bir uydu sahnesindeki NDVI'si: `parcel_id`, `org_id`, `source` (`sentinel2_l2a`, `synthetic`), `scene_id`, `observed_at`, `clear_fraction`, `pixel_count`, `ndvi_median`/`p10`/`p90`, `cell_size_m`, `cells` (`[[lon, lat, ndvi]]`), `method`, `method_version`, `fetched_at`. Ekleme-yalnız; tekil (`parcel_id`, `source`, `scene_id`, `method_version`). Org personeli okur; sahip okumaz |
| `private.record_satellite(payload)` | Tek yazma yolu (psql, API yetkisi yok). Sentetik satır yalnız demo org'una; gerçek satır diğerlerine ve demo org'unda yalnız `demo_parcel.real_location` parseline. Hata: `invalid_input` (ayrıntı: alan) |
| `private.satellite_targets()` | Çekilecek parseller: pasif değil, sınırı var; demo parseli yalnız `real_location` ise |
| `private.parcel_weed_signal(parsel, an, kaynak)` | `weed-signal-v1` sonucu (durum, düzey, artış, taban), o anda bilinen gözlemlerle; kaynak verilirse yalnız o kaynağın satırları |
| `public.ops_weed_signals()` | Ops'un parselleri, tahmin ve son `weed_height` cevabı. Ops değilse `forbidden` |
| `public.parcel_weed_layer(parsel)` | Ot katmanı hücreleri `[lon, lat, düzey 0–3]`; yalnız demo parselinde: gerçek satırlar katman çıkarıyorsa onlar, yoksa sentetikler. Diğer parsellerde null |

## Budama bağlantısı (İP22)

Ustaya hesapsız budama bağlantısı: tasarım [superpowers/specs/2026-12-02-budama-usta-baglantisi-design.md](superpowers/specs/2026-12-02-budama-usta-baglantisi-design.md) §2, arka plan [budama-onerisi.md](budama-onerisi.md). Migration'lar `20261202100000` (yalnız tür) ve `20261202100100`. Desen sözleşme taraması biletiyle aynıdır (`private.contract_sweep_ticket`): rastgele belirteç, yalnız özeti saklanır.

| Tablo / tür | Ne tutar |
| --- | --- |
| `asset.kind = pruning_advice` | Budamadan önceki kış taramasının usta paketi (`orchados.pruning_advice_link/1`, [arayuzler.md](arayuzler.md) "Budama önerisi"), ziyarete ve parsele bağlı. Bugünkü okuyucu politikaları (`asset_parcel_reader_kinds`, `authz.parcel_reader_media_object`) bu türü kapsamaz: sahip ve izleyici portalda okumaz; yayın, kayıt ve gizleme kapıları aşağıdaki fonksiyonlarda açıkça yazılır |
| `private.pruning_link` | Bir parselin usta bağlantısı: `id`, `parcel_id`, `org_id`, `token_sha256` (belirtecin SHA-256'sı, 64 küçük onaltılık; tekil), `created_by`, `created_role` (`owner`, `ops`), `created_at`, `expires_at`, `revoked_at`, `revoked_by`. Parsel silinince silinir. RLS açık; API rollerine hiçbir yetki yok, yalnız aşağıdaki fonksiyonlar. `private.attach_demo_guard` ve `created_by`, `revoked_by` için `private.attach_demo_account_guard` çağrılır. Bir parselde birden çok etkin bağlantı olabilir (birden çok usta) |

**Belirteç:** 32 rastgele bayt, 64 küçük onaltılık karakter (`^[0-9a-f]{64}$`). Yalnız `encode(digest(belirteç, 'sha256'), 'hex')` saklanır; düz hali bir kez, `create_pruning_link`'in dönüşünde verilir.

**Budama sezonu:** 1 Kasım – 31 Mart (İstanbul). Bağlantı içinde bulunulan sezonun sonunda kapanır: `expires_at` 1 Nisan 00:00 Europe/Istanbul. Demo org'unda sezon sınırı uygulanmaz; sezon dışında demo bağlantısı üretimden 30 gün sonra kapanır.

| Fonksiyon | Ne yapar |
| --- | --- |
| `private.pruning_now()` | Bu özelliğin saati (`now()`). Sezon ve süre hesapları buradan okur; pgTAP testi aynı işlem içinde sabit bir ana çevirir (geri alınır), API'den değiştirilemez |
| `private.pruning_season_start(p_day)` | `p_day`'i içeren sezonu açan 1 Kasım; Nisan–Ekim için boş |
| `private.pruning_link_expiry(p_org_id, p_now)` | Sezon sonu (1 Nisan 00:00 İstanbul); demo org'unda sezon dışında `p_now + 30 gün`; diğer org'larda sezon dışında boş |
| `private.pruning_advice_candidate(p_parcel_id, p_day)` | Parselin en yeni `pruning_advice` asset'i: ziyareti yayımlanmış (`status = published`), LiDAR kaydı kapısını geçen (`pose->>'registration_id'` boş ya da kabul edilmiş kayıt, [LiDAR kaydı ve kapısı](#lidar-kaydı-ve-kapısı)), gizlenmemiş (`authz.hidden_asset_ids`) ve ziyaret günü (`coalesce((started_at at time zone 'Europe/Istanbul')::date, planned_date)`) `pruning_season_start(p_day)`'den önce olmayan. Önceki kışın önerisi dönmez: o ağaçlar budanmıştır. Demo org'unda sezon koşulu aranmaz. Yoksa boş. Kapısızdır; bağlantının ne sunduğuna yalnız `pruning_advice_asset` karar verir |
| `private.pruning_advice_asset(p_parcel_id, p_day)` | Bağlantının sunduğu öneri: parsel demo org'undaysa `pruning_advice_candidate`, değilse boş. İlk sürüm yalnız demo verisinde çalışır; gerçek bahçeler [budama-onerisi.md](budama-onerisi.md) §7 (gerçek bahçede doğrulama) tamamlanınca açılır (tasarım §1 "Koruma aynen kalır"). Bu yüzden gerçek bir org'da `pruning_link_available` yanlış döner, `create_pruning_link` `no_pruning_advice` verir ve bir bağlantının görünümünde `advice` boştur; depo politikası da nesne açmaz |
| `private.pruning_link_valid(l)` | Bağlantı geçerli: iptal edilmemiş, süresi dolmamış (`expires_at > pruning_now()`), parsel salt okunur değil (`private.parcel_read_only`), bağlantı üretildikten sonra parselin tamamlanmış bir bahçe çıkarması yok (`garden_removal.status = completed` ve `completed_at >= created_at`: çıkarılan bahçe yeniden eklenince `parcel_access` geri gelir ama eski bağlantılar dirilmez); sahibin ürettiği bağlantıda üreten kişinin parselde hâlâ `owner` erişimi var, back office'in ürettiğinde parselin en az bir sahibi var. Back office bağlantısı, üreten kişi sonradan `ops` rolünü yitirse de geçerli kalır: bağlantıyı org vermiştir, kişi değil; kapatmak için sahip ya da back office iptal eder. Demo org'unda sahip koşulları aranmaz (demo parsellerinin sahipleri kısa ömürlü ziyaretçi hesaplarıdır). Erişim penceresi bitince `parcel_access` satırları silindiği için bağlantı da kapanır; ortak sahiplerden biri ayrılınca yalnız onun bağlantıları kapanır. `private.parcel_served_on` kullanılmaz: sipariş kaydı olmayan pilot ve demo parsellerini kapatırdı |
| `public.create_pruning_link(p_parcel_id)` | Yeni bağlantı; `(id, token, expires_at)` döner. Önce `private.assert_not_demo()` (`demo_read_only`), sonra yetki, sonra `parcel_read_only`, sonra `no_pruning_advice` (bu sezonun yayımlanmış önerisi yok) |
| `public.revoke_pruning_link(p_id)` | Bağlantıyı iptal eder (`revoked_at = pruning_now()`, `revoked_by`); tekrar çağrı hata vermez ve denetim kaydına ikinci satır yazmaz. Önce `assert_not_demo` |
| `public.pruning_links(p_parcel_id)` | Parselin etkin bağlantıları (`pruning_link_valid`), en yenisi önce: `id`, `created_role`, `created_by_me` (bağlantıyı çağıran mı üretti: `created_by = auth.uid()`), `created_at`, `expires_at`. Belirteç ve üreten kimliği yok; kart sahibin kendi bağlantısını "Siz", ortak sahibinkini "Bahçe sahibi" diye adlandırır |
| `public.pruning_link_available(p_parcel_id)` | Parselin bu sezonun yayımlanmış önerisi var ve parsel salt okunur değil: kartın görünmesi ve düğmenin açılması için |

**Yetki:** Dört genel fonksiyon da `security definer`, `authenticated`'a açıktır. Çağıran parselin sahibi (`parcel_access.role = 'owner'`) ya da parselin org'unda `ops` olmalıdır; değilse `forbidden` (42501). İzleyici, başka parselin sahibi ve personelin diğer rolleri çağıramaz. Back office'in ürettiği ve iptal ettiği bağlantılar denetim kaydına yazılır: `audit_event` (`actor_role = 'ops'`, `action` `pruning_link.create` ya da `pruning_link.revoke`, `entity_type = 'parcel'`, `details.link_id`). Sahibin işlemleri denetim kaydına yazılmaz; satırın `created_by` ve `revoked_by` sütunları yeter.

**Hata kodları:** `demo_read_only` (42501), `forbidden` (42501), `parcel_read_only` (P0001), `no_pruning_advice` (P0001), `pruning_link_invalid` (P0001, ustanın okuması).

**Ustanın okuması (anon):** Usta hesap açmaz. Web'in `/budama/veri` yolu anon anahtarla ve belirteci `x-orchados-pruning-link` istek başlığında göndererek çağırır; PostgREST ve Storage başlıkları `request.headers`'a koyar (sözleşme taraması biletiyle aynı yol, `public.contract_sweep_ticket_orders()`).

| Fonksiyon / politika | Ne yapar |
| --- | --- |
| `public.pruning_link_from_header()` | Başlıktaki belirteci denetler (JSON başlık, `^[0-9a-f]{64}$`), SHA-256'sıyla satırı bulur; `pruning_link_valid` ise satırı, değilse boş döner. API rollerine açık değildir; yalnız aşağıdaki ikisi kullanır |
| `public.pruning_link_view()` | `anon` ve `authenticated`'a açık. Geçersiz ya da eksik bağlantıda tek hata: `pruning_link_invalid` (neden söylenmez). Geçerliyse `jsonb`: `parcel_name`, `expires_at` (bağlantının), `demo` (parsel demo org'unda mı), `trees` (parselin etkin ağaçları; her biri `tree_id`, `code` (yuvanın kodu), `position` (`[boylam, enlem]`, yuvanın konumu yoksa boş); sıra numarası, yuva numarası ve koda göre sıralı), `advice` (`pruning_advice_asset(parsel, pruning_now()'ın İstanbul günü)`; yoksa boş, hata değil: `asset_id`, `object_path` (`uri`'nin `storage://media/`'sız hali), `scanned_on` (ziyaret günü)). Sahibin kimliği, başka medya ya da başka parsel yoktur |
| `public.pruning_link_object()` | Başlıktaki geçerli bağlantının önerisinin `media` kovasındaki yolu, yoksa boş; `anon` ve `authenticated`'a açık |
| Depo politikası `media_pruning_link_select` | `storage.objects` üzerinde `anon` için okuma: `bucket_id = 'media' and name = pruning_link_object()`. Aynı parselin diğer nesneleri (panorama, dünya bulutu) ve başka parsellerin nesneleri açılmaz |

## Arazi katmanı (İP23)

Tasarım, göstergeler ve sahibe gösterim: [arazi-katmani.md](arazi-katmani.md), eşikler [uzman-ajan-onerileri.md](uzman-ajan-onerileri.md) bölüm 10. Katman araziyi ölçer, yorum yapmaz; ölçüm değildir, `measurement`'a, karneye ve hizmet önerisine girmez.

| Tablo / fonksiyon | Ne tutar |
| --- | --- |
| `public.terrain_summary` | Bir parselin bir sınır sürümü için arazi özeti: `parcel_id`, `org_id`, `boundary_id`, `source` (`combined`: GEM-15 ve GLO-30 birlikte), `values` (aşağıda), `geometry` (GeoJSON FeatureCollection, en çok 200 öğe: akış çizgileri, çukurlar), `method` (`terrain`), `method_version` (`terrain-v1`), `params` (parametre seti, `calibrated: false`), `computed_at`. Ekleme-yalnız; tekil (`parcel_id`, `boundary_id`, `source`, `method_version`). Org personeli okur; sahip tabloyu okumaz, yalnız `parcel_terrain` ile bir satır görür |
| `private.record_terrain(payload)` | Tek yazma yolu (psql, API yetkisi yok). Yükü: `summaries[]`. `boundary_id` o parselin sınırı olmalıdır. Demo parseli yalnız `demo_parcel.real_location` ise. Var olan satıra dokunmaz. `{inserted, skipped}` döndürür; hata: `invalid_input` (ayrıntı: yol, ör. `summaries[0].boundary_id`) |
| `private.terrain_targets(sürüm)` | Hesaplanacak parseller: pasif değil, demo org'unda değil (`real_location` hariç), en yeni sınırı için o sürümde satırı yok. `parcel_id`, `boundary_id`, `boundary` (GeoJSON). Sınır yeniden çizilince parsel yine listelenir |
| `public.parcel_terrain(parsel)` | Sahibin satırı: `{version, elevation_m, slope_pct, slope_class, direction, relief_m, runoff}`. Çağıran parseli okuyabilmelidir, yoksa `forbidden`. Yalnız en yeni sınırın `terrain-v1` satırından; koşullar aşağıda, sağlanmazsa null |
| `private.parcel_weather_cell(parsel, kaynak)` | İP19 fonksiyonu; `elevation_diff_m` artık arazi satırından gelir |
| `public.terrain_flow_field` | Arazi alanı: su akışı (`flow-v1`) ve harita katmanları için kot ve eğim (`flow-v2`) (`docs/arazi-katmani.md` §5, §9a): `parcel_id`, `org_id`, `boundary_id`, `field` (jsonb, aşağıda), `method` (`terrain_flow`), `method_version` (`flow-v1`, `flow-v2`), `params` (`{"calibrated": false, "cell_m": 30, "size_m": 2000}`), `computed_at`, `created_at`. Ekleme-yalnız, demo korumalı; personel org'una göre okur, diğer okuyucular `parcel_flow_field` ile. Tekil: (`parcel_id`, `boundary_id`, `method_version`). Kısıt: `flow-v2` satırı `elev`, `slope` ve `elev_min_m` taşır |
| `private.record_terrain_flow(payload)` | Tek yazma yolu (psql, API yetkisi yok). Yükü: `flows[]` (`parcel_id`, `boundary_id`, `field`, `method`, `method_version`, `params`, `computed_at`). `record_terrain` ile aynı kurallar: sınır o parselin olmalı; demo parseli yalnız gerçek yerdeyse (uydurma yerdeki demo parseli reddedilir; İP23 Faz 2'den önce gerçek parseller de reddediliyordu). `flow-v2` satırının alanı kot ve eğim taşımalı. `field` aşağıdaki biçimde ve sınırlarda doğrulanır. `{inserted, skipped}`; hata: `invalid_input` (ayrıntı: yol, ör. `flows[0].field`) |
| `private.terrain_flow_targets(sürüm default 'flow-v2')` | `terrain_targets` ile aynı kapsam: pasif olmayan gerçek parseller ve gerçek yerdeki demo parselleri; en yeni sınırı için o sürümde satırı olmayanlar |
| `public.parcel_flow_field(parsel, sürüm default null)` | `{version, field}`: en yeni sınırın satırı; sürüm verilmezse en yeni sürüm (`flow-v2`, yoksa `flow-v1`). Çağıran parseli okuyabilmelidir (sahip, hissedar, demo ziyaretçisi, kurum personeli), yoksa `forbidden`. Satır yoksa (uydurma yerdeki demo parseli dahil) null. Geçmişi canlandırma (İP24) aynı alanı kullanır: `elev` saatin ışığını (tepe gölgesi), `dir` ve `speed` yağmur damlalarını sürer |

**`field` biçimi (`flow-v1`):** `{"bbox": [batı, güney, doğu, kuzey], "cols": C, "rows": R, "dir": [...], "speed": [...], "acc": [...]}`. Üç dizi C×R uzunlukta tamsayıdır, satır sıralı, satır 0 kuzey. C ve R en çok 100. `dir`: suyun aktığı yön, kuzeyden saat yönünde 0–359; `speed` 0–100 (`min(100, round(eğim_% × 20))`); `acc` 0–100 (`min(100, round(25 × log10(birikim_hücre)))`). Izgara EPSG:4326'da düzenlidir; değerler UTM ızgarasında hesaplanıp en yakın komşuyla aktarılır. Ölçüm değildir.

**`field` biçimi (`flow-v2`):** `flow-v1` anahtarları ve ayrıca `"elev": [...]`, `"elev_min_m": sayı`, `"slope": [...]`. `elev`: alanın en düşük hücresine göre kot, tamsayı dm, 0–20000; `elev_min_m`: o hücrenin kotu (m, −500–9000); `slope`: eğim yüzde × 10, tamsayı, 0–1000. Diziler C×R uzunlukta. Üç anahtar ya hep birlikte vardır ya hiç (`private.flow_field_valid`). Kot ve eğim, çukurları doldurulmuş 30 m yüzeydendir; pencere dışındaki hücreler en yakın pencere hücresinin değerini alır.

**`values` anahtarları** (`terrain-v1`; her `status` değeri `ok`, `unreliable` ya da `too_small`; `gem` parsel içi GEM-15, `glo` GLO-30 değeridir):

| Anahtar | İçerik |
| --- | --- |
| `cells`, `cells_glo`, `area_ha`, `regional_offset_m` | Parseldeki GEM ve GLO hücre sayısı, alan, GEM − GLO bölgesel sapma |
| `elevation_m` | `{gem, glo}` |
| `relief_p5_p95_m`, `slope_deg`, `aspect_deg`, `tpi_150_m`, `tpi_500_m`, `upslope_area_ha` | `{gem, glo, status}`; `slope_deg` ayrıca `p90` |
| `lower_share_1km`, `upslope_ratio` | Bağlam göstergeleri; `upslope_ratio` GEM yukarı alanının parsel alanına oranıdır. `upslope_area_ha` iki kaynakta da 30 m ızgarada hesaplanır (GEM-15 2×2 ortalama, GLO-30 kendi ızgarası); parsel 20 hücreden küçükse durumu `too_small` |
| `pit` | `{depth_m, area_m2, status}` |
| `runoff` | `{in, out}` (8 yön kodu) ya da null |
| `canopy` | `{dsm_minus_dtm_m, texture_m, data_suspect}` |
| `slope_class`, `direction`, `relative_position`, `tpi_low`, `pit_reported`, `runoff_path` | Sınıflar; `slope_class`: `flat`, `gentle`, `moderate`, `steep`; yön: `N`, `NE`, `E`, `SE`, `S`, `SW`, `W`, `NW` |

**Sahibe koşullar (`parcel_terrain`):** `values.slope_deg.status = ok`, `values.relief_p5_p95_m.status = ok` (parsel içi kot farkında da iki kaynak uyuşmalı), parsel düz değilse `values.aspect_deg.status = ok` (iki kaynağın uyuşmadığı yön gösterilmez), `values.canopy.data_suspect` yanlış ve parselin etkin ağaçlarının yarısından fazlası `productive` ya da `old` değil. Aksi halde satır yok ve "güvenilmez" yazısı yok. Yuvarlama: kot 10 m (GLO-30), eğim yüzde 0,5, yükseklik farkı 0,5 m, yukarıdan gelen alan dönüm (1 ha = 10 dönüm) olarak 10'a; iki kaynağın 30 m değerinin küçüğü (`least(gem, glo)`). `direction`, sınıf `flat` ise boştur. `runoff` yalnız `runoff_path` doğruysa. Sınıf `values.slope_class`'tan okunur, yeniden hesaplanmaz. Sınır yeniden çizilirse yalnız en yeni sınırın satırı okunur; eskiler kalır.

## Hava verisi (İP19)

Parsel başına günlük hava verisi: karnede ve uzman panelinde "ziyaretler arasında hava nasıldı" bağlamı, İP18 verim modeli için girdi. Ağaç için bir iddiada bulunmaz ve tek başına bulgu doğurmaz. Değerler bahçenin yakınındaki bir grid hücresinindir, bahçede ölçülmüş değildir; bu yüzden hava verisine "ölçüm" denmez ve `Measurement`'a yazılmaz. Eşikler ve gösterim kararları uzman ajandan ([uzman-ajan-onerileri.md](uzman-ajan-onerileri.md) bölüm 8), parametre seti `weather-v1` [metodoloji.md](metodoloji.md) bölüm 9.1'de. Plan: [plan.md](plan.md) İP19; görevler `docs/gorevler/ip19-*.md`.

**Kaynak:** Copernicus ERA5-Land (`era5_land`): saatlik, yaklaşık 0,1° (~9 km), 1950'den bugüne. Geçici veri (ERA5-Land-T) yaklaşık 5–6 gün gecikmeyle gelir, kesin veri 2–3 ay sonra onun yerini alır. Ücretsizdir ve kaynak gösterilerek ticari kullanılabilir. Yerel geliştirme, testler ve demo için ayrıca `synthetic` kaynağı vardır (anahtar istemez, aynı girdiye aynı çıktıyı verir). Open-Meteo'nun ücretsiz katmanı ticari kullanıma kapalı olduğu için seçilmedi.

### Tablolar

Üç tablo da genel referans veridir: org'a bağlı değil, kişisel veri değil, yayın kuralına bağlı değil. Üçü de ekleme-yalnızdır (`private.forbid_mutation`) ve `private.attach_demo_guard(...)` çağırır. Kimliği doğrulanmış her kullanıcı okur (demo dahil); API'den yazma yoktur.

| Tablo | Sütunlar |
| --- | --- |
| `weather_cell` | `id`, `source` (`era5_land`, `synthetic`), `grid_lat`, `grid_lon` (hücre merkezi), `resolution_deg`, `geom` (hücre poligonu, 4326), `elevation_m` (kaynağın hücre için verdiği yükseklik; boş olabilir), `created_at`. Tekil: (`source`, `grid_lat`, `grid_lon`) |
| `weather_daily` | `id`, `weather_cell_id`, `day` (yerel gün), `t_min_c`, `t_max_c`, `t_mean_c`, `precip_mm`, `et0_mm` (FAO-56 Penman-Monteith), `rh_mean_pct`, `wind_mean_ms` (2 m), `solar_mj_m2`, `chill_hours` (0 ≤ T ≤ 7,2 °C saat sayısı), `chill_portions` (Dinamik Model, o günün katkısı), `hours_count` (günün kaç saatlik değerden toplandığı, 1–24), `status` (`preliminary`, `final`), `dataset` (ör. `reanalysis-era5-land`), `method` (`weather_daily`), `method_version`, `fetched_at`, `created_at` |
| `weather_normal` | `id`, `weather_cell_id`, `period` (`1991-2020`), `month_day` (`MM-DD`, `02-29` dahil), `precip_mm`, `chill_hours`, `chill_portions` (o takvim gününün 30 yıllık ortalaması), `method_version`, `fetched_at`, `created_at`. Bir dönemin normali, aynı takvim günlerinin toplamıdır |

### Fonksiyonlar

| Fonksiyon | Ne yapar |
| --- | --- |
| `private.record_weather(p_payload jsonb)` | Tek yazma yolu. Yükü: `cells[]` (hücre satırları; varsa dokunmaz), `daily[]`, `normals[]` (biçim aşağıda). Aynı hücre ve gün için son geçerli satırla değerleri aynı olan satırı yazmaz; o gün için `final` satır varken gelen `preliminary` satırı da yazmaz. `{cells_inserted, daily_inserted, daily_skipped, normals_inserted, normals_skipped}` döndürür; geçersiz yükte `invalid_input` (`detail`: alan, ör. `daily[3].t_min_c`). Hiçbir API rolüne grant yok; yükleyici veritabanına doğrudan bağlanır (`psql`, demo yükleyicisiyle aynı yol), bu yüzden JWT ve demo claim'i söz konusu değildir |
| `private.weather_fetch_points()` | Çekilecek noktalar: pasif olmayan ve demo org'unda olmayan her parselin konumu (`parcel_id`, `lat`, `lon`): sınırın ağırlık merkezi, yoksa `position`; ikisi de yoksa satır yok. Demo parselleri sentetik veriyi demo yükleyicisinden alır (İP19-D); `era5_land` çekilseydi kaynak önceliği yüzünden demo karnesinde gerçek hava görünürdü. Yükleyici noktaları kaynağın gridine oturtur ve tekilleştirir |
| `private.parcel_weather_cell(p_parcel_id, p_source)` | Parselin hücresi: parselin geçerli sınırının ağırlık merkezi, sınır yoksa `parcel.position`; o kaynağın noktayı içeren hücresi, yoksa en fazla bir hücre boyu uzaktaki en yakın hücresi (daha uzaktaki bir hücre o parseli temsil etmez; satır yok). `weather_cell_id`, `distance_m` (noktadan hücre merkezine) ve parselin yüksekliği mevcut veriden çıkarılabiliyorsa `elevation_diff_m` (parsel − hücre; yoksa boş) döndürür. `elevation_diff_m`, parselin en yeni sınırının `terrain-v1` arazi satırındaki GLO-30 kotu (`values.elevation_m.glo`) eksi hücrenin `elevation_m`'idir (İP23, [Arazi katmanı](#arazi-katmanı-ip23)); satır ya da kot yoksa ya da hücrenin yüksekliği boşsa boştur |
| `parcel_weather_summary(p_parcel_id, p_from, p_to, p_as_of default null)` | Dönem özeti, `jsonb` (anahtarlar aşağıda). Çağıran parseli okuyabilmelidir (sahip, izleyici, kurum rolleri, demo); okuyamıyorsa (bilinmeyen parsel dahil) `forbidden`; `p_from > p_to` ya da boş argüman `invalid_input`. Kaynak önceliği: `era5_land`, yoksa `synthetic`; bir kaynak, parselin o kaynakta hücresi ve o hücrenin `p_as_of`'a kadar çekilmiş en az bir günlük satırı varsa sayılır. Veri yoksa özet yine döner (`source` ve `cell` boş, kapsama 0, toplamlar boş, sayaçlar 0) |
| `parcel_weather_daily(p_parcel_id, p_from, p_to, p_as_of default null)` | Uzman grafiği için günlük satırlar (`day`, `t_min_c`, `t_max_c`, `t_mean_c`, `precip_mm`, `et0_mm`, `chill_hours`, `chill_portions`, `status`); en fazla 400 gün. Yetki özetle aynı |

**Geçerli satır ve yayın anı:** Bir hücre ve gün için birden çok satır olabilir: geçici veri kesinleşince ya da türetme değişince yeni satır yazılır, eskisi kalır. Geçerli satır `fetched_at ≤ p_as_of` olanlar arasında seçilir: önce `final`, sonra en yeni `fetched_at` (tek yardımcı: `private.weather_daily_asof(p_cell, p_from, p_to, p_as_of)`). `p_as_of` boşsa şimdi. Normaller de aynı kurala uyar: (hücre, dönem, takvim günü) için `fetched_at ≤ p_as_of` olan en yeni satır. Kaynak seçimi de `p_as_of`'a göredir. Yayımlanmış bir ziyaretin karnesi `p_as_of = session.published_at` ile çağrılır; böylece sonradan kesinleşen veri eski karneyi sessizce değiştirmez. Karnede geçici gün varsa bu yazılır.

**`parcel_weather_summary` anahtarları** (`weather-v1`; sayılar yuvarlanmadan döner, yuvarlama gösterimdedir):

| Anahtar | İçerik |
| --- | --- |
| `version`, `params` | `weather-v1` ve parametre setinin tamamı (metodoloji 9.1); web eşikleri buradan okur |
| `source`, `cell` | Kaynak; `id`, `distance_m`, `elevation_diff_m` |
| `period` | `from`, `to`, `days` |
| `coverage` | `days_with_data`, `ratio`, `preliminary_days` (dönemde geçerli satırı `preliminary` olan gün sayısı) |
| `precip` | `total_mm` (dönem); `water_year_from` (`p_to`'yu içeren su yılının 1 Ekim'i), `water_year_mm`, `water_year_normal_mm`, `water_year_ratio_pct`, `water_year_coverage` |
| `temp` | `min_c`, `min_day`, `max_c`, `max_day` |
| `frost` | `nights` (t_min < 0), `winter_nights` (geç don penceresi dışında), `late_nights` (pencerede t_min < 0; `[{day, t_min_c}]`), `late_alert_nights` (pencerede t_min ≤ 2; `[{day, t_min_c}]`), `severe_cold_nights` (t_min ≤ −15; `[{day, t_min_c}]`), `period_overlaps_late_window` |
| `heat` | `hot_days` (t_max ≥ 38), `kernel_fill_hot_days` (iç dolum penceresinde), `period_overlaps_summer` (dönem Mayıs–Eylül ile kesişiyor mu) |
| `chill` | `season_from` (1 Kasım), `through` (`min(p_to, Şubat sonu)`), `hours`, `portions`, `hours_normal`, `portions_normal`, `hours_ratio_pct`, `portions_ratio_pct`, `season_complete` (`p_to` Şubat sonundan sonra mı), `coverage`. `p_to` 1 Mart–31 Ekim arasındaysa geçen kışın sezonu, 1 Kasım–Şubat sonu arasındaysa bu kışınki |
| `gdd` | `from` (15 Nisan), `value` (Σ max(0, t_mean − 7)); `p_to` 15 Nisan'dan önceyse boş |
| `water` | `et0_mm`, `deficit_mm` (ET0 − yağış), dönem için |
| `bloom` | `rainy_days` (çiçeklenme penceresinde, dönemle kesişen günlerde `precip_mm ≥ 1`) |

**Yük biçimi (`record_weather`):**

```json
{
  "fetched_at": "2026-11-27T04:30:00Z", "dataset": "reanalysis-era5-land",
  "method": "weather_daily", "method_version": "0.1.0",
  "cells":   [{"source": "era5_land", "grid_lat": 37.0, "grid_lon": 37.5, "resolution_deg": 0.1, "elevation_m": 845.2}],
  "daily":   [{"source": "era5_land", "grid_lat": 37.0, "grid_lon": 37.5, "day": "2026-11-20",
               "t_min_c": 1.2, "t_max_c": 14.8, "t_mean_c": 7.1, "precip_mm": 0.4, "et0_mm": 1.3,
               "rh_mean_pct": 71, "wind_mean_ms": 1.8, "solar_mj_m2": 10.2,
               "chill_hours": 6, "chill_portions": 0.9, "hours_count": 24, "status": "preliminary"}],
  "normals": [{"source": "era5_land", "grid_lat": 37.0, "grid_lon": 37.5, "period": "1991-2020",
               "month_day": "11-20", "precip_mm": 1.6, "chill_hours": 5.1, "chill_portions": 0.8}]
}
```

- Üst düzeydeki `fetched_at`, `dataset`, `method`, `method_version` öğelerin varsayılanıdır; öğe kendi değerini taşıyabilir. `fetched_at` yoksa şimdi, `method` yoksa `weather_daily`. `dataset` (günlük) ve `method_version` (günlük ve normal) öğede ya da üstte bulunmalıdır.
- `daily[]` ve `normals[]` öğesi hücresini `weather_cell_id` ile ya da `source` + `grid_lat` + `grid_lon` ile gösterir; hücre veritabanında ya da aynı yükün `cells[]`'ında olmalıdır. Hücre merkezleri 6 ondalıkla saklanır (`numeric(9,6)`), eşleşme bu yuvarlamayla yapılır.
- Yeni hücrenin `geom`'u merkez çevresinde `resolution_deg` kenarlı karedir. Mevcut hücreye dokunulmaz.
- Zorunlu günlük alanlar: `day`, `t_min_c`, `t_max_c`, `t_mean_c` (`t_min ≤ t_mean ≤ t_max`), `precip_mm`, `hours_count` (1–24 tam sayı), `status`. Öteki ölçüler boş olabilir. Normalde zorunlu: `period` (`YYYY-YYYY`), `month_day`, `precip_mm`.
- Atlama: günlük satır, (hücre, gün) için şimdi geçerli satırla bütün değerleri ve `status`'u aynıysa ya da o gün için `final` satır varken `preliminary` ise yazılmaz; `method_version` ya da `dataset` değişikliği tek başına yeni satır yazdırmaz. Normal, (hücre, dönem, takvim günü) için en yeni normalle değerleri aynıysa yazılmaz. Eşzamanlı iki yükleyici sırayla çalışır (danışma kilidi).

**Parametre anahtarları (`private.weather_params('weather-v1')`, özetin `params`'ı):** pencereler aynı takvim yılı içinde ve iki ucu dahil `{"from": "MM-DD", "to": "MM-DD"}`; bantlar normale oranın yüzdesi, iki ucu dahil.

| Anahtar | Değer |
| --- | --- |
| `version` | `"weather-v1"` |
| `chill_hours_min_c`, `chill_hours_max_c` | `0`, `7.2` |
| `chill_model_primary` | `"dynamic"` |
| `chill_start`, `chill_end_before` | `"11-01"`, `"03-01"` (sezon bu günden önceki gün, yani Şubat'ın son günü biter) |
| `chill_reference_kerman_cp` | `{"min": 54, "max": 60}` |
| `hot_day_tmax_c` | `38` (t_max ≥) |
| `kernel_fill_window` | `{"from": "07-01", "to": "08-20"}` |
| `summer_window` | `{"from": "05-01", "to": "09-30"}` (`heat.period_overlaps_summer`) |
| `frost_day_tmin_c` | `0` (t_min <) |
| `late_frost_window` | `{"from": "03-15", "to": "05-15"}` |
| `late_frost_alert_tmin_c` | `2` (t_min ≤) |
| `severe_cold_tmin_c` | `-15` (t_min ≤) |
| `gdd_base_c`, `gdd_start` | `7`, `"04-15"` |
| `water_year_start` | `"10-01"` |
| `water_year_min_days` | `60` (ziyaret günü su yılının ilk 60 günündeyse karne biten su yılını yazar; istemci onu `p_from` = önceki 1 Ekim, `p_to` = 30 Eylül ile ikinci bir özet çağrısıyla alır) |
| `bloom_window`, `bloom_rainy_day_mm` | `{"from": "04-10", "to": "05-05"}`, `1` (precip ≥) |
| `normal_period` | `"1991-2020"` |
| `precip_normal_band` | `{"low_pct": 85, "high_pct": 115}` |
| `chill_normal_band` | `{"low_pct": 90, "high_pct": 110}` |
| `coverage_min` | `0.8` (`coverage.ratio` ile aynı ölçekte, 0–1) |
| `first_visit_days` | `90` |
| `elevation_note_m` | `200` |
| `max_daily_days` | `400` (`parcel_weather_daily` üst sınırı) |
| `source_priority` | `["era5_land", "synthetic"]` |

**Özetin hesap ayrıntıları:**
- `period.days = p_to − p_from + 1` (iki uç dahil); `coverage.ratio = days_with_data / days` (0–1). Karnede dönem önceki ziyaretin ertesi gününden başlatılırsa ("27 Mart – 29 Nisan (33 gün)") `p_from` o gündür; bu seçim istemcinindir (İP19-C).
- Normaller ve kapsama: `water_year_normal_mm`, `hours_normal`, `portions_normal` aralığın her takvim günü için normal varsa toplanır, bir gün bile eksikse boştur (oran da boş). `02-29` yalnız artık yılda aralığa girer. `water_year_coverage` ve `chill.coverage` kendi aralıklarının (su yılı başı → `p_to`; `season_from` → `through`) kapsamasıdır.
- `chill.season_from`: `p_to`'ya eşit ya da ondan önceki son 1 Kasım; `through = min(p_to, Şubat'ın son günü)`; `season_complete = p_to > Şubat'ın son günü`.
- `gdd`: `p_to`'nun yılının 15 Nisan'ından `p_to`'ya; `p_to` 15 Nisan'dan önceyse `from` ve `value` boş.
- `temp.min_day` / `max_day`: uç değerin görüldüğü ilk gün. `frost.*_nights` listeleri güne göre sıralı. `heat.kernel_fill_hot_days` bir sayıdır. `water.deficit_mm` ET0'ı olan günlerde Σ(ET0 − yağış).
- Toplamlar (`precip.total_mm`, `water_year_mm`, `chill.hours`, `gdd.value`, `water.*`) veri yoksa boştur; sayaçlar 0'dır.

### Kurallar

- **Gün:** `day` yerel gündür (Europe/Istanbul, UTC+3, yaz saati yok). Kaynaktan saatlik veri UTC ile çekilir, günlük değerler yerel güne göre toplanır. Saatlik ham veri günlük türetmeye girmez; son iki yılın saatleri geçmişi canlandırma için ayrıca `weather_hourly`'de tutulur ([Saatlik hava (İP24)](#saatlik-hava-ip24)).
- **Soğuklama porsiyonu** sıralı bir modeldir (ara ürün günden güne taşınır): her sezon 1 Kasım 00:00'dan başlayarak saat saat hesaplanır, günlük satır o günün katkısını tutar. Sezonun bir günü sonradan değişirse sezonun sonraki günleri de yeniden yazılır.
- **Gösterim** ([metodoloji.md](metodoloji.md) 9.1): Karnede "Ziyaretler arası hava" kutusunun dönemi, önceki yayımlanmış ziyaretin gününden bu ziyaretin gününe kadardır; önceki ziyaret yoksa son 90 gün. Ziyaret günü `coalesce((started_at at time zone 'Europe/Istanbul')::date, planned_date)`. Kutunun satırları ve metinleri istemcide `params` ve özetten üretilir. Uzman paneli aynı özeti ve günlük grafiği görür.
- **Kaynak atfı:** `era5_land` için "Kaynak: Copernicus ERA5-Land", `synthetic` için "Sentetik demo verisi; gerçek hava değildir".

**Sonraya kalanlar:** Geç don uyarısının (pencerede grid t_min ≤ 2 °C) operasyona bildirim ve dona bağlı ek ziyaret isteği olarak bağlanması ([metodoloji.md](metodoloji.md) 4.5); SPI/SPEI kuraklık endeksleri (yalnız uzman); geçen yılın aynı dönemiyle karşılaştırma; toprak sıcaklığı ve kar.

### Saatlik hava (İP24)

Geçmişi canlandırma ([gecmisi-canlandirma.md](gecmisi-canlandirma.md)) için hücrenin saatlik satırları: parsel haritasında en çok 7 günlük bir aralığın saatleri oynatılır. Değerler hücrenindir, bahçede ölçülmedi; `Measurement`'a yazılmaz. Migration `20261207100000_weather_hourly`.

| Tablo | Sütunlar |
| --- | --- |
| `weather_hourly` | `id`, `weather_cell_id`, `hour_utc` (saat başı anı), `t_c` (zorunlu, −80..70), `dewpoint_c`, `precip_mm` (`hour_utc`'de **biten** saatin yağışı, ERA5-Land damgası; 0..500), `wind_u_ms`, `wind_v_ms` (10 m bileşenleri: u doğuya, v kuzeye; −150..150), `status` (`preliminary`, `final`), `dataset`, `method` (bloğun `method`'u; yoksa `weather_hourly`; yükün üst düzey `method`'u günlük satırlarındır), `method_version`, `fetched_at`, `created_at`. Tekil: (`weather_cell_id`, `hour_utc`, `method_version`, `fetched_at`) |

Ötekiler gibi ekleme-yalnızdır, demo kilidi vardır, API'den yazma yoktur. Günlük tablolardan farklı olarak oturum açmış kullanıcıya doğrudan `select` izni yoktur (yalnız `service_role`): uygulama saatleri aşağıdaki iki okuyucudan (security definer, parsel erişimi orada denetlenir) okur. Bir (hücre, saat) için birden çok satır olabilir: kesin veri geçici satırın yanına yeni satır olarak gelir. **Tekillik kararı:** tasarım (`weather_cell_id`, `hour_utc`, `method_version`) diyordu; kesin satırın geçici satırın yanına eklenebilmesi için `fetched_at` da anahtara girdi. Geçerli satır `weather_daily` gibi seçilir: önce `final`, sonra en yeni `fetched_at` (`private.weather_hourly_valid(p_cell, p_from, p_to)`); `p_as_of` yoktur, oynatıcı bugünkü geçerli satırı okur.

| Fonksiyon | Ne yapar |
| --- | --- |
| `private.record_weather_hourly(p_payload jsonb)` | Yazma yolu (psql ile yükleyici; API grant'i yok). `cells[]` `record_weather` ile yazılır; `hourly[]` sütunlu bloklardır (aşağıda). `t_c`'si boş saat yazılmaz; geçerli satırla `status`'u ve bütün değerleri aynı olan, ya da `final` satır varken gelen `preliminary` satır atlanır. Öteki anahtarlar (`daily[]`, `normals[]`) yok sayılır. `{cells_inserted, hourly_inserted, hourly_skipped}`; geçersiz yükte `invalid_input` (`detail`: ör. `hourly[0].precip_mm`) |
| `private.replay_params()` | `replay-v1`: `max_range_hours` 168, `downpour_day_mm` 20, `events_years` 2, `max_events` 12. Geç don penceresi, don ve sıcak gün eşikleri `weather-v1`'den |
| `parcel_weather_hourly(p_parcel_id, p_from, p_to)` | `p_from`–`p_to` (ikisi dahil, `timestamptz`, en çok 168 saat arayla) geçerli saatlik satırlar: `hour_utc`, `t_c`, `dewpoint_c`, `precip_mm`, `wind_u_ms`, `wind_v_ms`, `status`, `source`, `dataset`; saate göre sıralı. Erişim `parcel_weather_summary`'ninki (parseli okuyabilen herkes, demo dahil; değilse `forbidden`); aralık hatası `invalid_input` (`detail`: `period`). Kaynak önceliği `era5_land`, yoksa `synthetic`; bir kaynak, parselin o kaynaktaki hücresinin saatlik satırı varsa sayılır. Veri yoksa satır yok |
| `parcel_weather_events(p_parcel_id)` | Oynatıcının önerileri: `kind` (`late_frost`, `downpour`, `hot`), `first_day`, `last_day` (yerel günler; aynı türün ardışık günleri tek olay), `peak_value` (en düşük °C, günün mm'si, en yüksek °C), `peak_hour_utc`. Son iki yıl, en yeniden eskiye, en çok 12. Günler geçerli saatlik satırlardan yerel güne toplanır; bir günün yağışı o günde biten saatlerinkidir. Kurallar [gecmisi-canlandirma.md](gecmisi-canlandirma.md) §4. Erişim yukarıdaki gibi |

**Yük biçimi (`hourly[]`):**

```json
{
  "fetched_at": "2026-12-03T04:30:00Z", "dataset": "reanalysis-era5-land", "method_version": "1.0.0",
  "cells": [{"source": "era5_land", "grid_lat": 37.0, "grid_lon": 37.5, "resolution_deg": 0.1}],
  "hourly": [{"source": "era5_land", "grid_lat": 37.0, "grid_lon": 37.5,
              "start_utc": "2025-04-03T21:00:00Z", "status": "final",
              "t_c": [3.1, 2.8, null], "dewpoint_c": [...], "precip_mm": [0, 0, 0.4],
              "wind_u_ms": [...], "wind_v_ms": [...]}]
}
```

- Bir blok bir hücrenin kesintisiz saat dizisidir: `k`. değer `start_utc + k saat`'e aittir; tek `status`, tek `fetched_at`. `start_utc` saat başında olmalı; `t_c` zorunlu (1–24 000 değer), öteki diziler varsa `t_c` ile aynı uzunlukta; öğeler sayı ya da `null`.
- `dataset`, `method_version`, `fetched_at` blokta ya da üst düzeyde; `fetched_at` yoksa şimdi.
- Hat bir yerel günü 00:00–23:00 anlarıyla yazar (`weather/hourly.py`), durum değişince bloğu böler. Yuvarlama: sıcaklık ve rüzgâr 2, yağış 3 ondalık. Yazılan dönem son iki yıldır (`RETENTION_DAYS` 731); eski satırları silen iş henüz yok.

## Hava tahmini (İP20)

Saha işini planlamak için 9 günlük tahmin; yalnız personel okur. Tahmin ölçüm değildir: `measurement`'a, `weather_daily`'ye ve karneye girmez. Tablolar `private.weather_forecast` (ekleme-yalnız koşu arşivi), `private.weather_forecast_fetch` (çekme durumu) ve `private.forecast_synthetic_cell` (test projesinde filo simülasyonunun sentetik hava hücreleri; pilotta boş), fonksiyonlar ve çıktı biçimi: [calisma-takvimi.md](calisma-takvimi.md) §2–3 (sözleşmenin kaynağı orasıdır). `workability-v3`: adımlar isteğe bağlı bulutluluk `cloud` (%, MET `cloud_area_fraction`) taşır; yeni sütun yoktur (`steps` jsonb), eski koşularda alan yoktur ve motor açık gökyüzü sayar. Parselin gece işaretleri `public.parcel_night_setting`'te (yukarıda, hizmet katmanı).

## MVP tablolarından geçiş

| MVP | Hedef |
| --- | --- |
| Visit | Session (tür: tarama, yapan: ekip) |
| Track | Capture (GNSS ham) + Asset (yörünge) |
| Panorama, Media | Capture (ham video, yakın plan fotoğraf) + Asset (panorama, kesit) |
| Observation (personel cevapları) | Measurement (kaynak: personel) |
| Assessment içindeki ölçek değerleri | Measurement (kaynak: AI ya da uzman) |
| Assessment (genel sınıf) | Assessment |
| Finding | Finding |
| ParcelScore | Measurement (konu: parsel) |
| — | Yeni: Device, Sensor, Rig, Calibration, MetricDefinition, Operation, Zone |

**Öneri: MVP doğrudan bu modelle başlasın.** Bugün maliyeti düşük; sonradan geçmek, birikmiş veriyi taşımak demek. Sorguların biraz karmaşıklaşmasını, sık kullanılan görünümlerle (örneğin her ağacın son ölçek değerleri) dengelemek mümkün.
