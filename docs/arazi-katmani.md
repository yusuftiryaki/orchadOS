# Arazi katmanı (`terrain-v1`): tasarım notu

2 Aralık 2026 · Yusuf · Durum: İP23, ilk sürüm yapıldı (3 Aralık 2026)

Parselin arazisini açık yükseklik verisinden ölçen bir katman. Parsel başına kot, eğim, eğimin baktığı yön, çevresine göre konum, kapalı çukur ve parsele yukarıdan su getiren alan çıkarır. Bunlar yorum değil, geometridir. Personel hepsini görür; sahip yalnız yorumsuz olanları (kot, eğim, suyun yönü) görür.

Göstergelerin fıstıkta neye yaradığı, eşikler ve sahibe metin [uzman-ajan-onerileri.md](uzman-ajan-onerileri.md) bölüm 10'dadır. Ziraat mühendisi ajanı önerdi; açık soruları bir bahçe sahibi ajanı cevapladı (10.11). İşletme talimatıyla ajanların kararı nihai kabul edildi; bir ziraat mühendisi doğrulamadı. Bu not oradaki sayıları tekrarlamaz, adlarını kullanır.

| Parça | Durum |
| --- | --- |
| Kaynakların denenmesi (GEM-15, Copernicus GLO-30) | Yapıldı, iki gerçek parselde (§8). Betik repoda değil |
| Göstergeler, uyum kuralı, tanımlayıcı sınıflar | Bu not ve ajan önerisi (bölüm 10) |
| Tablo ve fonksiyonlar (`terrain_summary`, `record_terrain`, `parcel_terrain`) | Yapıldı; sözleşme [veri-modeli.md](veri-modeli.md) "Arazi katmanı (İP23)" |
| Hat komutu (`terrain compute\|load\|update`) | Yapıldı (§7) |
| Ops parsel sayfasındaki "Arazi" kutusu | Yapıldı: göstergeler, iki kaynak, güvenilirlik. Harita yok |
| Sahibin parsel sayfasındaki "Arazi" satırı | Yapıldı (`parcel_terrain`) |
| Haritalar (ops'ta akış çizgisi ve noktalar, sahipte suyun yönü oku) | Sonra |
| PPK kaynağı (`ppk_ground`) | Sonra; şimdilik yalnız `combined` |
| Envanter raporundaki tek satır | Sonra |
| "Don riski", "su birikmesi riski" sınıfları | Bu sürümde yok; önce sahada iz (§9) |
| Sahibe gösterim | Karar verildi (işletme, 2 Aralık 2026): kot, eğim, suyun yönü; §5 |

## 1. Ne iddia ediyoruz, ne etmiyoruz

- Katman **araziyi ölçer, sonucu söylemez**: "parsel kuzeybatıya %3 eğimli", "yukarıdaki ~10 ha'nın yüzey suyu parselden geçiyor". "Don riski yüksek", "drenaj gerekli" demez.
- Ölçü 15 m'lik hücrelerdir; 1 ha'lık parsel ~45 hücredir. Ağaç bazında değer çıkmaz. Set, duvar, çit ya da sık ağaç sırası, teras, hendek, menfez gibi suyu ve soğuk havayı yönlendiren küçük yapılar görünmez. Bahçede don ve su sorunlarını çoğu zaman tam bunlar belirler. Bu yüzden gösterge bir **soru üretir**, cevabı sahada ölçülür.
- **İki kaynağın uyuşması doğruluğu kanıtlamaz.** GEM-15'in çıplak arazi modeli bahçede tacı tam ayıklayamıyor (§8). GLO-30 zaten yüzey modelidir. İkisi aynı taçtan aynı yönde etkilenebilir.
- Mutlak kot birkaç metre yanlış olabilir (§2). Eğim, yön, göreli konum ve akış bu sabit farktan etkilenmez. Mutlak kot yalnız bilgi olarak tutulur, kaynaklar arasında karşılaştırılmaz.
- Gözlem bir ölçüm değildir: `public.measurement`'a, karneye ve hizmet önerisine girmez. Bu, [uydu-izleme.md](uydu-izleme.md) §1'deki uydu gözlemi kuralının aynısıdır. Metinde "ölçtük" değil, "yükseklik verisine göre" denir.

## 2. Kaynaklar

| | GEM-15 (Google) | Copernicus GLO-30 | PPK yörüngesi (`ppk_ground`) |
| --- | --- | --- | --- |
| Çözünürlük | 15 m (2,5 m yüzeyden, 1 m çıplak araziden toplanmış) | 30 m | Taranan sıralar boyunca, cm düzeyi |
| Dönem | Ağırlıkla 2022–2024 (Pléiades Neo 30 cm; bir kısmı WorldView, SPOT) | 2011–2015 (TanDEM-X radar) | Tarama günü |
| Ne ölçer | `dsm` (yüzey), `dtm` (çıplak arazi, derin öğrenmeyle tahmin), hücre içi `dsm_std` ve `dsm_percentile_5/50/95` | Yüzey | Zemin (anten yüksekliği bilinen araçtan) |
| Düşey datum | EGM96 (katalog: EPSG:5773) | EGM2008 (Gaziantep'te EGM96'ya geçiş −1,11 m) | Elipsoid (EGM96'ya geçiş yerelde ~27,2 m) |
| Lisans | CC BY 4.0, atıf "This dataset is produced by Google"; deneysel, sürüm `gem-15_v1` | Copernicus DEM lisansı, ücretsiz, atıfla | Kendi verimiz |
| Erişim | `gs://climate-and-sustainability/gem-15`, 1°×1° COG, STAC kataloğu; Earth Engine `projects/climate-and-sustainability/assets/gem-15_v1` | AWS açık veri `copernicus-dem-30m`, 1°×1° COG | Oturumun PPK çıktısı |

- **GEM-15'in bilinen sınırları** (katalog): bölgesel ortalama sapma hava LiDAR'ına göre −4,8 ile +1,9 m arası; sık taçta çıplak arazi zayıf; su, tuzla ve dokusuz yüzeyler maskeli; GLO-30'dan 50 m'den çok sapan hücreler boş; görüntü sınırlarında yıl geçişi izi kalabilir.
- **Bizim bulduğumuz** (§8): yetişkin bir bahçede taç, GEM-15'in çıplak arazisine ~1–2 m kabartı olarak karışıyor. Bölgede GEM, GLO-30'dan ortalama +3,7 m yüksek (6×7 km, ortanca; mutlak sapma ortancası 0,6 m).
- **PPK yörüngesi** taranmış parselde parsel içi eğim ve kot farkı için asıl kaynaktır; her taramada zaten üretilir. İP16 LiDAR'ının zemin noktaları ([lidar-olcumleri.md](lidar-olcumleri.md)) daha sık ikinci kaynaktır.

## 3. Göstergeler

Her parsel için, parselin geçerli sınır sürümüyle. Hücrenin parselde sayılması için merkezinin sınırın içinde olması gerekir. Bağlam hesapları (göreli konum, akış) parselin çevresinde en az 3 km'lik pencerede yapılır. Her değer kaynağını, kaynağın dönemini ve `terrain-v1`'i taşır.

**Ölçüler**

| Ad | Tanım | Kaynak |
| --- | --- | --- |
| `elevation_m` | Ortalama kot (EGM96) | GEM `dtm`; GLO-30 yanında |
| `relief_p5_p95_m` | Parsel içi kot farkı: %95 ile %5 yüzdelik arası (en yüksek eksi en düşük değil; tek hücre ve köşe kabarması kesilir) | GEM; PPK varsa PPK |
| `slope_deg`, `slope_pct`, `slope_p90` | Ortalama eğim (Horn, 3×3) derece ve yüzde; en dik %10'un eğimi | GEM; GLO-30 kendi 30 m ızgarasında yanında; PPK varsa PPK |
| `aspect_deg` | Eğimin baktığı yönün dairesel ortalaması, sekiz yönlü ad | İkisi |
| `tpi_150_m`, `tpi_500_m` | Parselin ortalama kotu − 150 m ve 500 m yarıçaplı çevrenin ortalaması (eksi: çevresinden alçak) | İkisi |
| `lower_share_1km` | 1 km yarıçap içinde parselin ortalama kotundan alçak alanın payı | GEM |
| `low_point`, `high_point` | Parselin en alçak ve en yüksek hücresinin konumu (ops haritasında) | GEM |
| `pit` | Kapalı çukur: çukur doldurmanın (priority-flood) parselde yükselttiği en çok miktar, çukurun alanı ve konumu | GEM; GLO-30 ya da PPK teyidi |
| `upslope_area_ha`, `upslope_ratio` | Parsele dışarıdan su getiren alan (D8 akış birikimi, doldurulmuş yüzeyde, 30 m ızgarada; parselin en büyük birikimi eksi kendi alanı) ve GEM değerinin parsel alanına oranı | İkisi, 30 m'de: GEM 2×2 ortalama, GLO-30 kendi ızgarası |
| `flow_lines` | Parselden geçen, birikimi 1 ha'yı aşan akış çizgileri, parsele giriş ve çıkış noktalarıyla (GeoJSON) | GEM |
| `canopy_m` | GEM'in o yıl gördüğü taç: parselde `dsm − dtm` ortancası ve hücre içi `dsm_percentile_95 − dsm_percentile_5` ortalaması | GEM |

**Tanımlayıcı sınıflar ve işaretler** (eşikler ajan önerisi, bölüm 10; risk sınıfı değildir)

| Ad | Ne için |
| --- | --- |
| `slope_class` (`flat`, `gentle`, `moderate`, `steep`, yüzde sınırlarıyla) | Personelin parseli tek kelimeyle görmesi (10.2) |
| `relative_position` (`low`, `mid`, `high`, `lower_share_1km`'den) ve `tpi_low` işareti | Geç don uyarısında hangi parsele önce gidileceği (10.3) |
| `pit_reported` | Çukur, derinlik ve alan eşiğini geçerse, taç şüphesi yoksa ve GLO-30 ya da PPK teyit ediyorsa; yoksa "ölçüm sınırının altında" (10.4) |
| `runoff_path` | Akış çizgisi parselden geçiyor, iki kaynak yukarıdan gelen alanda uyuşuyor ve küçüğü eşiği aşıyor (10.5): sahibe "yukarıdan gelen su" satırı |

Ek: `elevation_m`, hava verisindeki `private.parcel_weather_cell(...).elevation_diff_m`'i doldurur. Bugün parselde yükseklik olmadığı için hep boştur ([veri-modeli.md](veri-modeli.md) "Hava verisi (İP19)"). Parselin ERA5-Land hücresinden ne kadar yüksek ya da alçak olduğu böylece bilinir. Arazi göstergesi hava değerini düzeltmez.

## 4. Güvenilirlik

Her gösterge `ok`, `unreliable` ya da `too_small` olur; `canopy_bias_suspect` işareti ayrıca taşınır. Sayısal sınırlar ajan önerisindedir (10.1), sürümün parametresidir (`calibrated: false`).

- **Küçük parsel:** GEM'de 20 hücreden az (~0,45 ha) parselde parsel içi göstergeler (eğim, yön, kot farkı, çukur) `too_small` olur; `upslope_area_ha` da (30 m'de birkaç hücre kalır), değerleri yine yazılır. Bağlam göstergeleri (`tpi_500_m`, `lower_share_1km`) yine hesaplanır.
- **Parsel içi göstergeler GEM'den** hesaplanır; GLO-30 parselde yalnız karşılaştırma içindir (1 ha'ya ~11 hücresi düşer).
- **Uyuşma** her gösterge için ayrı denetlenir: eğim, yön (iki eğim de belirginse), TPI, parsel içi kot farkı ve yukarı alan (en çok 2 kat; ikisi de 0,5 ha altındaysa uyuşur). Tutmayan gösterge `unreliable` olur ve iki değer yan yana gösterilir; GLO-30 değeri "doğru" diye yerine konmaz.
- **Yukarı alan 30 m'de karşılaştırılır** (GEM-15 2×2 ortalama, GLO-30 kendi ızgarası); 15 m'de GEM'in ince pürüzü (tarla kenarı, yol) akışı topluyordu, iki kaynak hiç uyuşmuyordu (§8). Akış çizgisi ve suyun giriş ve çıkış yönü 15 m GEM'den kalır.
- **Taç şüphesi** iki yoldan açılır:
  - Envanterde yetişkin ağaç (verimli ya da yaşlı sınıf) çoğunluktaysa, PPK'lı tarama gelene kadar.
  - Veriden: parselde GEM − GLO-30 farkı, 3 km pencerenin ortancasından belirgin biçimde ayrılıyorsa (ilk deneme: 0,75 m) ve hücre içi doku taç görüyorsa (p95 − p5 ≥ 1,5 m). İlk iki parselden çıkarıldı.
- **PPK önceliklidir:** Taranmış parselde parsel içi eğim ve kot farkı yörüngeden de hesaplanır. GEM ile fark ajanın sınırını (0,5 m) aşarsa yörünge değeri esas alınır ve taç şüphesi kapanır.

## 5. Görünürlük ve kullanım

- **Tablo personelindir.** `terrain_summary`'yi org personeli ve ops okur (`satellite_observation` gibi); sahip ve hissedar yalnız aşağıdaki seçilmiş alanları görür.
- **Ops parsel sayfasında** bir "Arazi" kutusu: göstergeler, kaynakları ve dönemleri, güvenilirlikleri; akış çizgisi, giriş ve çıkış noktası, en alçak ve en yüksek noktanın işaretli olduğu küçük bir harita.
- **Saha sorusu yok** (işletme kararı, 2 Aralık 2026). Katman yalnız uydu kaynaklarına ve iki kaynağın uyumuna dayanır; ziyaret protokolü ve saha uygulaması değişmez. Ajanın önerdiği kenar kaydı ve su izi soruları (10.7) uygulanmaz.
- **Geç don uyarısı** (8.3) çıkınca ops, dona bağlı ek ziyaret için `relative_position`, `tpi_low` ve `pit_reported`'a göre sıralanmış listeyi görür (10.6). Bu yalnız bir sıralamadır.
- **Robot uygunluk notu:** Eğim (`slope_p90`) ops'a bilgi olarak gösterilir. `parcel_robot_note.slope` kendiliğinden doldurulmaz. Ajan, robotun eğim sınırı ölçülmeden ve 15 m veri yerel dikliği göstermezken erişim eşiği önermiyor (10.2). Robot yetenek profili ölçülünce yeniden ele alınır ([robot-filo-platformu.md](robot-filo-platformu.md)).
- **Sahibe** (karar: işletme, 2 Aralık 2026; biçim ve metin 10.8):
  - Kot, eğim, suyun akış yönü ve parsel içi kot farkı gösterilir. Eğim yüzde ve sözle ("%3, hafif eğimli"), suyun yönü haritada okla.
  - Koşul güvenilirliktir: uyuşma var, taç şüphesi yok ya da PPK doğruladı. Tutmazsa satır hiç çıkmaz. Parsel başına uzman onayı aranmaz.
  - "Yukarıdan gelen su" `runoff_path` olan parselde, alan dönümle ("yukarıdaki yaklaşık 100 dönümün yağmur suyu bahçenizden geçiyor"); dönüm iki kaynağın 30 m değerinin küçüğüdür. Uzun, düzgün bir yamaçta da yukarıdan inen yüzey suyu bu satırı açar; sayı, 3 km'lik pencere içindeki yukarı uzunluğa bağlıdır. Zarar ya da yarar demez.
  - Göreli konum ("çevresinden alçak"), çukur, yüzdelik sıralar, ham akış sayıları ve "don riski" gösterilmez. ~~Akış çizgisi ve yukarıdaki alan sahibin haritasına çizilmez.~~ **Değişti (sahip kararı, 3 Aralık 2026):** akış çizgileri "Su yolu" katmanında sahibin haritasına çizilir (aşağıda "Harita katmanları"); yukarıdaki alanın sınırı yine çizilmez.
  - Yer: parsel sayfasında sabit "Arazi" satırı ve envanter raporunda tek satır; kaynak satırıyla.
  - Satır yetkisi: sahip `terrain_summary`'yi doğrudan okumaz; sahibe yalnız bu alanları döndüren bir okuma fonksiyonu açılır (§6).
- **Harita katmanları** (İP23 Faz 2, sahip kararı 3 Aralık 2026; tasarım [superpowers/specs/2026-12-03-arazi-gorunumu-design.md](superpowers/specs/2026-12-03-arazi-gorunumu-design.md)): Sahibin sağlık haritasında (`HealthMap`) ve personelin parsel haritasında (`ParcelExplorer`) üç açılır-kapanır katman. Hepsi varsayılan kapalı, %60 saydam, parselin sınırı, ağaçları ve bulgularının altında.
  - **Kot:** açık bejden koyu kahveye yükseklik zemini ve 1 m'lik eş yükselti çizgileri (her beşincisi kalın). Aralık parselin çevresine göre seçilir: parsel merkezinden 500 m içindeki kot farkı 150'den çok çizgi verecekse 2, 5, 10 m'ye büyür; bütün 2 km'lik karede çizgi sayısı 500'ü geçmez. Gösterge: `Çevredeki 2 km'lik alanda yaklaşık {en düşük} m (açık) – {en yüksek} m (koyu)`, tam metre (bahçenin kendi kot aralığı gibi okunmasın; sahibin satırı 10 m'ye yuvarlar), ve çizgi aralığı.
  - **Eğim:** `slope_class` sınıflarıyla zemin: düz (%0–2) açık yeşil, hafif eğimli (%2–5) yeşil, eğimli (%5–10) sarı-turuncu, dik (%10 ve üstü) turuncu. Kırmızı yok.
  - **Su yolu:** birikimi 50 ve üstü olan hücrelerden akış yönündeki komşuya açık mavi çizgiler (birikim arttıkça kalın) ve üstünde inişteki damlalar; az hareket tercihinde damla yerine durağan çizgiler.
  - Altında her zaman: `Yükseklik verisinden çizildi, ölçüm değil. Kaynak: Google GEM-15, Copernicus GLO-30.`
  - Kot ve eğim, su yönüyle aynı **doldurulmuş** 30 m yüzeyden çizilir: kapalı çukur zeminde de görünmez. Taç kabarması 30 m'lik 2×2 ortalamada büyük ölçüde söner; kalanı göstergede "yaklaşık" diye söylenir.
  - Kaynak: `parcel_flow_field` (`flow-v2`, §9a). Alanı olmayan parselde katman seçenekleri görünmez; yalnız `flow-v1` alanı olan parselde yalnız "Su yolu" çıkar. Sahibin raporunda `?katman=kot,egim,su` katmanları açık getirir.
  - **Sahipte Kot ve Eğim yalnız sahibin arazi satırı varken** (`parcel_terrain` boş değilse) çıkar. Satır taç şüphesinde, eğim ya da kot farkı güvenilmezken ve ağaçların çoğu verimli ya da yaşlıyken gizlenir; o parsellerde yetişkin bir bahçenin taç kabarması haritada sahte bir tepe ya da kapalı bir eş yükselti halkası gibi görünebilir. "Su yolu" alan oldukça açıktır.
  - **Personel** üç katmanı da görür. Arazi satırında taç şüphesi varsa (`values.canopy.data_suspect`) Kot ya da Eğim açıkken göstergenin altında: `Bu parselde ağaç tacı yükseklik verisine karışmış olabilir; parsel içindeki kot ve eğim güvenilir değil.`
  - Yine gösterilmez: çukur, "çevresinden alçak", don ve risk sözleri (10.8).
- **Demo:** Demo parseli A gerçek bir bahçede olduğu için katmanı gerçek veriden hesaplanır; harita katmanları ve iniş damlaları demo ziyaretçisine de görünür. Uydurma yerdeki demo parseli (B) için alan yoktur.

## 6. Veri modeli önerisi

Öneri olarak yazıldı. Yapılan sözleşme [veri-modeli.md](veri-modeli.md) "Arazi katmanı (İP23)" bölümündedir ve bu öneriden ayrıldığı yerde o geçerlidir. İlk sürümde `source` yalnız `combined` (GEM-15 ve GLO-30 birlikte); `session_id` sütunu yok, PPK kaynağıyla gelir.

- `public.terrain_summary`:
  - `parcel_id`, `org_id`, `boundary_id` (hesaplanan sınır sürümü)
  - `source` (`gem15_v1`, `glo30_2024_1`, `ppk_ground`, `combined`), PPK için `session_id`
  - `values` (jsonb: §3 göstergeleri, her birinin güvenilirliği ve kaynak dönemi)
  - `geometry` (jsonb GeoJSON, 4326: akış çizgileri, giriş ve çıkış noktaları, en alçak ve en yüksek nokta, raporlanan çukur)
  - `method` (`terrain`), `method_version` (`terrain-v1`), `params` (jsonb, `calibrated: false`), `computed_at`
  - Ekleme-yalnız; tekil (`parcel_id`, `boundary_id`, `source`, `session_id`, `method_version`). Yeni sınır, yeni tarama ya da yeni sürüm yeni satırdır; eskisi silinmez.
- Yükleme `private.record_terrain` ile (servis rolü, demo claim'ini reddeder), `record_satellite` gibi. Migration `private.attach_demo_guard('public.terrain_summary')` çağırır.
- Raster saklanmaz. Kaynaklar açıktır ve sürümlüdür, gerektiğinde yeniden okunur.
- Sahibe okuma: `public.parcel_terrain(p_parcel_id)` yalnız gösterilebilir alanları (kot, eğim, sınıf sözü, akış yönü, kot farkı, kaynak) ve sahada doğrulanmış su yolunu döndürür; güvenilirlik koşulu fonksiyonun içindedir. Çağıran parseli okuyabilmelidir.

## 7. Hat

- `orchados-pipeline terrain compute|load|update`, `uv sync --extra satellite` (rasterio) ile.
- Parselin çevresindeki pencere, iki kaynağın COG'larından blok blok okunur; dosyanın tamamı indirilmez.
- **Gizlilik:** İstek yalnız 1°×1°'lik dosyanın ve bloğun adresidir. Parsel sınırı ya da kimliği gönderilmez. Bir blok bir bahçeden çok daha geniştir.
- Arazi değişmediği için hesap parsel başına bir kez yapılır. Sınır yeni sürüm aldığında ya da kaynak yeni sürüm çıkardığında yinelenir. `ppk_ground` her taramanın işlenmesinde (`orchados-pipeline run`) bir adım olur. Zamanlanmış iş gerekmez; uydu kaynakları `satellite-data` iş akışına adım olarak eklenebilir.
- Akış birikimi ve çukur doldurma saf Python ile 3 km pencerede (~470×470 hücre) birkaç saniye sürer; yeni bağımlılık gerekmez.

## 8. İlk deneme (2 Aralık 2026)

İki gerçek fıstık parseli, Şehitkamil: demo parseli A (0,56 ha, sulu, yetişkin) ve bir pilot parseli (1,05 ha, kıraç).

| | Demo parseli A | Pilot parseli |
| --- | --- | --- |
| Hücre sayısı, GEM / GLO-30 | 27 / 5 | 46 / 10 |
| Ortalama eğim, GEM / GLO-30 | 2,5° / 0,7° | 1,6° / 1,6° |
| Eğimin baktığı yön, GEM / GLO-30 | GB / DGD | KB / BKB |
| Parsel içi kot farkı (en yüksek − en düşük), GEM / GLO-30 | 3,7 / 0,9 m | 3,3 / 3,1 m |
| GEM − GLO-30 (bölge ortancası +3,7 m) | +4,6 m | +3,8 m |
| `canopy_m` (dsm − dtm; hücre içi p95 − p5) | 0,5 m; 2,7 m | 0,1 m; 1,0 m |
| `tpi_500_m`, GEM / GLO-30 | −1,5 / −1,8 m | −1,0 / −1,0 m |
| `lower_share_1km` | %38 | %40 |
| Kapalı çukur derinliği | 0,9 m | 0,15 m |
| `upslope_area_ha`, 15 m, GEM / GLO-30 | 1,3 / 2,6 ha | 12,3 / 2,4 ha |
| `upslope_area_ha`, 30 m, GEM / GLO-30 (3 Aralık 2026) | 0 / 2,3 ha | 3,8 / 3,2 ha |
| `terrain-v1` ile | eğim, yön ve yukarı alan `unreliable`, taç şüphesi; çukur raporlanmaz; `relative_position` `mid` | eğim, yön ve yukarı alan `ok`; `relative_position` `mid`; `runoff_path` (sahibe ~30 dönüm) |

- **Demo parseli A:** Uzun eksen boyunca kesitte GEM'in çıplak arazisi, ağaç bloğunda yüzeyle birlikte ~2 m kabarıyor: taç araziye karışmış. Eğim, yön ve çukur bu yüzden sahte. 700 m'lik kesitte gerçek eğim %1'in altında.
- **Pilot parseli:** İki kaynak uyuşuyor. GEM bu parselde neredeyse hiç taç görmüyor. Bir akış çizgisi parsele güneyden girip kuzeyden çıkıyor; iki parseldeki en dikkate değer arazi bulgusu bu. Yukarıdaki alan 15 m'de GEM'de 12,3, GLO-30'da 2,4 ha çıkıyordu: GEM'in 15 m'lik yüzeyindeki tarla kenarı ve yol pürüzü D8 akışını topluyor, 15 m'ye ara değerlenen GLO-30 ise düzlemsel kalıyor. 30 m'de iki kaynak uyuşuyor (3,8 / 3,2 ha).
- **Bölge:** Geniş, hafif eğimli bir düzlük (6×7 km'de kot 449–531 m). İki parsel de çevresinden biraz alçak ama 1 km içinin ~%40'ından yüksek. Bu, soğuk havanın toplandığı bir çukur görüntüsü değil; ama §1'deki nedenle "risk yok" kanıtı da değil.
- **Fark haritası:** Bölgedeki GEM − GLO-30 farkında tarla biçimli lekeler var. Lekeler hücre içi dokusu (taç) yüksek yerlerde biraz daha büyük, ama ilişki zayıf (r = 0,18). Taç karışmasından mı, GLO-30'un eskiliğinden mi geldikleri ayrılamadı.

## 9. Doğrulama

Doğrulama uydu kaynaklarının birbiriyle uyumuna ve taramalarda zaten üretilen veriye dayanır; saha sorusu yoktur:

- **Mutlak kot ve sabit fark:** PPK'lı sınır yürüyüşünün köşe yükseklikleri (`orchados-pipeline boundary`) ve tarama yörüngesi GEM ve GLO-30 ile karşılaştırılır.
- **Taç karışması ve eğim:** PPK yörüngesi ve LiDAR zemini parsel içi eğimi ve kot farkını cm düzeyinde verir. İlk taramalardan sonra §4'ün sınırları bununla düzeltilir.
- **Don:** Sıcaklık kaydedici kurulmaz (işletme kararı, 2 Aralık 2026). Arazinin donla ilişkisi, ziyaretlerde zaten girilen don hasarı ölçeğinden (`frost_damage_scale`) sınanır: iki sezon sonra parselin alçak ve yüksek kısmındaki hasar karşılaştırılır (ajan önerisi 10.6/3). Ağaçların kotu PPK yörüngesinden ya da LiDAR'dan bilinir.

## 9a. Su akışı ve arazi alanı (iniş ve harita katmanları)

Sahip kararı (3 Aralık 2026): haritadan inişte parselin çevresinde yağmur suyunun yolu, akan damlalarla gösterilir. ~~Yalnız demo org'unun gerçek yerdeki parselinde (demo parseli A); gerçek parsellerde kapalıdır.~~ **Değişti (sahip kararı, 3 Aralık 2026, İP23 Faz 2):** alan bütün etkin parseller için hesaplanır ve parseli okuyabilen herkese açılır; iniş damlaları gerçek parsellerde de akar ve aynı alan sağlık ve parsel haritalarının Kot, Eğim ve Su yolu katmanlarını besler (§5 "Harita katmanları").

- **Ne gösterir:** Suyun eğim yönünde nereden gelip nereye gittiğini. Damlalar dik yerde hızlı, düzde yavaş akar; akış çizgilerinde toplanır ve parlaklaşır. Miktar, derinlik ya da süre göstermez. Hidrolik hesap değildir.
- **Veri:** Arazi penceresinden parselin ortasında 2 km'lik kare, 30 m'lik ızgara (GEM-15 2×2 ortalaması, çukurları doldurulmuş; yukarı alanla aynı yüzey). Her hücrede:
  - akış yönü (kuzeyden saat yönünde derece; eğim düzse D8'in yönü);
  - hız (eğim yüzdesinden, 0–100);
  - akış birikimi (logaritmik, 0–100).
- **Biçim:** Izgara EPSG:4326'da düzenlidir (kutunun batı, güney, doğu, kuzey sınırı; sütun ve satır sayısı); kuzeyden başlar. Yön birkaç derece içindedir (UTM ızgara kuzeyi, yuvarlama); düzlükte D8'in 45°'lik yönüdür.
- **`flow-v2` (arazi alanı):** `flow-v1`'in üç dizisine ek olarak, aynı uzunlukta:
  - `elev`: alanın en düşük hücresine göre kot, tamsayı dm (0–20000);
  - `elev_min_m`: o hücrenin kotu, metre (0,1'e yuvarlı);
  - `slope`: eğim, yüzde × 10, tamsayı (0–1000).

  Kot ve eğim doldurulmuş yüzeydendir. Arazi penceresinin dışına düşen hücreler en yakın pencere hücresinin kotunu ve eğimini alır (kenarda sahte eş yükselti çizgisi çıkmaz); `dir`, `speed`, `acc` dışarıda 0 kalır. Bir parsel için yaklaşık 60 KB.
- **Kayıt:** `public.terrain_flow_field`, ekleme-yalnız, sınır sürümüne bağlı; `flow-v1` satırları kalır, yeni satırlar `flow-v2`. Yazma yolu `private.record_terrain_flow`, hedefler `private.terrain_flow_targets(sürüm)` (varsayılan `flow-v2`): `terrain-v1` ile aynı kapsam, yani pasif olmayan gerçek parseller ve gerçek yerdeki demo parselleri; uydurma yerdeki demo parseli reddedilir. Okuma `public.parcel_flow_field(parsel, sürüm)`: parseli okuyabilen herkese (sahip, hissedar, demo ziyaretçisi, kurum personeli); sürüm verilmezse en yeni sınırın en yeni sürümü (`flow-v2`, yoksa `flow-v1`; sıra metinle değil açık bir sırayla, yeni sürüm fonksiyona eklenir); satır yoksa boş.
- **Hat:** `terrain update` arazi satırının yanında alanı da yazar. Yalnız en yeni sınırı için `flow-v2` satırı eksik olan parselleri hesaplar.
- **Ekran:** İnişte parsele varınca harita üstünde bir tuval açılır, yaklaşık 2 000 damla haritanın dönüşüyle eşzamanlı akar. Duruş süresi akış varken 6 sn'dir. Gösterge: başlık `Yağmur suyunun yolu`, not `Yükseklik verisinden çizildi, ölçüm değil. Kaynak: Google GEM-15, Copernicus GLO-30.` Az hareket tercihinde animasyon yoktur; damla izleri bir kez, durağan çizilir.
- **Durum:** Tablo, okuma fonksiyonu, hat, inişteki damlalar (`flow-v1`, 3 Aralık 2026) ve `flow-v2` ile harita katmanları (bütün parseller, İP23 Faz 2, PR #203) kodda hazır. Barındırılan projelerde damlaların ve katmanların görünmesi için migration `20261206100000_terrain_field_v2` uygulanmış olmalı ve bir `terrain update` çalışmalıdır (sabah 05:30 uydu verisi çalışması ya da elle tetikleme). Demo her sıfırlandığında ya da yeniden yüklendiğinde, o çalışma olana dek damlalar ve katmanlar yoktur.
- **Gerçek yerde deneme (demo parseli A, kayıt yazmadan):** Izgara 67 × 67 hücre. Hızı sıfırdan büyük 4 479 hücrenin yön dağılımı (8 pusula dilimi): K 1 011, KD 1 040, D 948, GD 385, G 122, GB 77, B 245, KB 651. Yani su ağırlıkla kuzey ve doğuya akar. Birikimi 50'nin üstünde olan hücreler %6,5; hızı sıfır olan hücreler %0,2.

## 10. Açık kararlar

1. Güvenilirlik sınırları (20 hücre, uyuşma eşikleri, taç şüphesi testi, PPK farkı) yeterli mi? İlk PPK ve LiDAR verisini bekler.
2. Robot notu: eğimden öneri, robot yetenek profili ölçülünce.
3. ~~Demo parseli A'da katman gösterilecek mi?~~ Gösterilir (İP23 Faz 2, 3 Aralık 2026).
5. Küçük parsellerde eş yükselti aralığı 0,5 m'ye insin mi? Şimdilik 1 m (kurucuya kaldı).
4. GEM-15 deneysel. Sürüm değişirse eski satırlar kalır, yeni sürüm yeni satır olur. Kaynak kaldırılırsa GLO-30 ve PPK yeterli mi?

## 11. Yapılmayanlar

Sıcaklık kaydedici ve saha soruları (işletme kararı, 2 Aralık 2026); ağaç bazında arazi değeri; soğuk hava akış modeli; metreyi dereceye çeviren don tahmini; toprak, taban suyu ve drenaj tahmini; sahibe göreli konum, çukur ya da don etiketi; lisanslı yüksek çözünürlüklü yükseklik verisi.
