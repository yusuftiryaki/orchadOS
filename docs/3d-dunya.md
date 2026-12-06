# 3D Dünya (İP17)

5 Kasım 2026 · Yusuf

360° gezide sahip bir düğmeye basınca panorama fotoğrafı LiDAR taramasının renkli nokta bulutuna dönüşür. Kamera yükselir ve bahçe 3D olarak görünür. Her ağacın üzerinde ölçüleri çizilir: boy, taç çapı, taç tabanı. Bu doküman deneyimi, veriyi, yetkileri ve kodu anlatır.

Bulutun dosya biçimi bileşenler arası bir sözleşmedir: [arayuzler.md](arayuzler.md#3d-dünya-bulutu). Ölçümlerin kendisi [lidar-olcumleri.md](lidar-olcumleri.md)'dedir.

## 1. Kapsam ve durum

| Konu | Durum |
| --- | --- |
| Web bulutu biçimi (`world.owc`, `orchados.world_cloud/1`) | Sözleşme yazıldı |
| `orchados-pipeline lidar world`: renklendirme, seyreltme, paketleme | Var |
| `lidar upload` ile `world_cloud` asset'inin yüklenmesi | Var |
| Veritabanı: `asset_kind` `world_cloud`, sahibe okuma ve imza | Var (migration `20261107500000`, `20261107500100`) |
| Gezide geçiş efekti, 3D dünya, ağaç ölçüleri, renk kipleri | Var (Faz 1) |
| Demo turu verisi: sentetik bulut (sürüm 5) ve taç ölçümleri (sürüm 4) | Var |
| Kademeli yükleme (önce dörtte bir, sonra kalanı), denetimler arası geçiş, boy değişimi kipi | Var (Faz 2) |
| Kış iskeleti ve budama görünümü | Var (Faz 2b): bulut dosyasında isteğe bağlı iskelet ve kesim dizileri, `lidar world --skeleton --pruning`, 3D dünyada tüpler, kırmızı budanan dallar ve kesim noktaları, demo verisi sürüm 6 (A'nın iki kış taraması) |
| Oktree ile ayrıntı düzeyi (çok büyük bahçeler) | Faz 2b; gerçek bulut boyutu görülünce karar |
| Uzman paneli ve ofis çalışma alanında 3D dünya, büyüklük sınıfı önerisinin kabulü | Var (Faz 3, §9) |
| Bahçede gezinme: göz hizasında yürüme kipi, zemindeki panorama noktaları ve birine iniş | Var (§10) |
| Haritadan iniş, ot katmanı, masada AR | Var (İP21; [uydu-izleme.md](uydu-izleme.md) §5–6) |
| Geçmişi canlandırma: saatlik hava bulutun içinde (gökyüzü, ışık, don, yağmur, yüzey suyu, salınım) | Var (İP24 Faz 2; [gecmisi-canlandirma.md](gecmisi-canlandirma.md) §9) |
| Tek ağaç kipi: yalnız bir ağaç, döndür/durdur, kesit, ziyaret geçişi | Var (§11) |
| Ağaç karnesinin 3D'sinde ölçülmüş zemin yüzeyi, görsel toprak bloğu ve şematik kök bölgesi (`root-zone-v2`, tür bazında) | Var (§13) |
| Gerçek LiDAR verisi | Karar (11 Kasım 2026): kit LiDAR'lı yapılır. Kayıt adımı (MCAP → bulut) var, yalnız sentetik ham kayıtla sınandı (PR #149; [lidar-olcumleri.md](lidar-olcumleri.md) §1); kitin kendisi bekleniyor |

[MVP.md](MVP.md)'de "Gerçek 3D model" kapsam dışıdır. 3D dünya bir model değil, ölçülmüş bulutun kendisidir ve ayrı bir iş paketidir ([plan.md](plan.md), İP17).

## 2. Kararlar

- **Sahibe nokta bulutu gösterilir (5 Kasım 2026, sahip).** Taramalarda bahçede insan olmaz. Bu yüzden bulutun kişileri kaydetmesi engel sayılmadı. Önceki kural ham bulutu yalnız personele açıyordu ([lidar-olcumleri.md](lidar-olcumleri.md) §8). Bu kural ham `cloud.ply` için geçerli kalır. Sahibe yalnız ondan türetilen web bulutu açılır.
- **Personel izi yine gösterilmez (H05, T23).** Web bulutu zaman, yörünge ve kare sırası taşımaz. Taşıyan kişi (sensörün 1,5 m çevresi) buluttan atılır. Panoramalar zaten zamansız ayrık noktalardır. Bu kural yeni kararla değişmedi.
- **Model değil, bulut.** Ağaçlar noktalarıyla görünür; şematik ağaç çizilmez. Ölçüler ağacın üzerine çizgiyle konur ve "yaklaşık" diye etiketlenir. Değerin kendisi panelde, belirsizliğiyle yazılır. Tek taraftan görülmüş ya da ölçülemeyen ağaçta çizim yoktur, yalnız noktalar vardır.
- **Gizleme:** Ops bir dünya bulutunu panorama gibi gizleyebilir (T20, H01; `private.media_target`).

## 3. Deneyim

1. **Düğme:** Gezide, bakılan ziyaretin dünya bulutu varsa görüntünün sağ üstünde "3D dünya" düğmesi çıkar.
2. **Yükleme:** Bulut imzalanır ve indirilir. Görüntünün ortasında "3D dünya yükleniyor… %42" yazar. Panorama bu sırada ekranda kalır.
> **Güncelleme (2 Aralık 2026, sahip):** Gezide "3D dünya" artık haritadan inişle açılır ve kuşbakışında başlar ([uydu-izleme.md](uydu-izleme.md) §5). 3–5. adımlardaki fotoğraftan buluta geçiş yalnız konumu olmayan parselde oynar; panoramaya dönüş (9) değişmedi.

3. **İlk kare panoramanın aynısı:** 3D kamera, panoramanın kamerasıyla aynı yerde durur. Bakış yönü, eğimi ve dikey görüş açısı da aynıdır (PSV'den okunur). Ekrandaki fotoğraf kameranın çevresindeki bir kürenin üzerine çizilir. Bu yüzden ilk karede bir şey değişmiş görünmez.
4. **Tarama dalgası (0,1–1,5 sn):** Kameradan dışarı doğru parlak bir halka yayılır. Halka kameranın yakınında yavaş, uzakta hızlı ilerler; ilk ağaçların noktalara dönüştüğü görülür. Halkanın geçtiği yerde noktalar belirir. Fotoğraf, o yönde görülen bulut halkadan yakın olduğu yerlerde silinir. Bunun için bulutun panoramadan görünen derinliği (512 × 256 eşdikdörtgen) bir kez hesaplanır. Gökyüzü fotoğraf olarak kalır ve 1,0–1,5 sn arasında söner.
5. **Yükseliş (1,5–2,8 sn):** Fotoğraf tamamen gidince kamera yükselir. Kuşbakışı bütün parseli, ziyaretçinin baktığı yönden çerçeveler (4 Aralık 2026, sahip: eskiden hedef bakılan yönde 12–40 m ileride, kamera onun 28–90 m gerisindeydi; ziyaretçi kenardaysa ya da parsel büyükse parselin bir kısmı ekran dışında kalıyordu). Hedef parsel kutusunun ortasıdır, zeminde. Kamera bakılan yönden, 38° yukarıdan ve kutunun sekiz köşesi de ekrana sığacak en yakın uzaklıktan bakar: her kenarda %8 pay, yatay ve dikey görüş açısı birlikte (dikey telefon ekranı da sığar), en az 25 m. Parsel kutusu: bu bulutta noktası olan ağaçların izdüşümü, taç yarıçapı (yoksa 3 m) kadar genişletilmiş; böyle en az üç ağaç yoksa noktaların doğu ve kuzeyde %2–98 aralığı (kaçak noktalar sayılmaz). Yükseklik: kutunun ortasındaki zeminden kutudaki noktaların %98'lik yüksekliğine. Uzaklık ekranın o anki en-boy oranıyla hesaplanır; ekranın boyutu bilinmeden geçiş başlamaz (`lib/world/geometry.ts` › `framedOverviewPose`, `parcelBox`). Kamera ancak fotoğraf gittikten sonra hareket eder. Böylece fotoğraf hiçbir zaman paralaksla kaymaz.
6. **Ölçüler (1,9–2,7 sn):** Her ölçülmüş ağaçta gövdeden tepeye boy çizgisi, taç ortasında taç çapı halkası ve taç tabanında kesikli halka belirir. Etiketlerde kod ve boy yazar; hangi ağaçların etiketlendiği bulunulan yere göre değişir (§10.3).
7. **Dünyada gezinme:** Sürükleyerek çevirme, iki parmak ya da tekerlekle yakınlaştırma, sağ tuşla ya da üç parmakla kaydırma vardır (three.js `OrbitControls`). Göz hizasında yürüme ve panorama noktalarına iniş §10'dadır. Bir ağaca ya da etiketine dokununca ağacın noktaları sarıya döner. Panelde kodu, sınıfı, boyu, taç çapı, taç hacmi ve taç tabanı yazar. Panelde "Ağaca yaklaş" ve "Ağaç karnesi" düğmeleri bulunur.
8. **Renk kipleri:** Fotoğraf renkleri (varsayılan), ağaç boyu, taç çapı ve boy değişimi. Ölçü kiplerinde ağaçlar viridis rampasıyla boyanır, zemin ve ölçülmemiş ağaçlar gri olur. Gösterge en küçük ve en büyük değeri yazar.
   - **Boy değişimi (Faz 2):** Her ağacın boyu, o ağacı ölçmüş bir önceki denetimle karşılaştırılır. Kısalan ağaçlar turuncu-kırmızı, değişmeyenler gri, uzayanlar yeşil boyanır. Rampa iki yana simetriktir ve en büyük değişime göre ölçeklenir (en az ±0,1 m). Kip yalnız bakılan denetimde değişim hesaplanabilen bir ağaç varsa sunulur. Panelde "Boy değişimi +0,32 m (önceki ölçüm 15 Tem 2025)" yazar; 1 cm'nin altındaki fark "Değişmedi" olarak gösterilir.
   - **Kış iskeleti (Faz 2b):** Kış taramasında her ağacın dal iskeleti açık renkli tüplerle çizilir. Kalınlık iskeletin yarıçapıdır; en ince tüp 1,2 cm'dir. Önceki kış taramasından bu yana budanan dallar kırmızı tüplerle, kesim noktaları kırmızı toplarla gösterilir. Üst çubukta "Dal iskeleti" kutusu iskeleti açıp kapatır; iskelet açıkken noktalar soluklaşır. Gösterge kesim sayısını yazar. Ağaç panelinde "Budama: 3 kesim, 2,4 m dal" gibi bir satır çıkar; kesim yoksa "Kesim yok". Bu değerler çizilen geometriden (iskelet ve kesim dizileri) hesaplanır. Ölçüm satırları (`pruning_cut_count`, `pruning_status`) ağaç karnesindedir.
   - **Denetim (Faz 2):** Bulutu olan birden çok denetim varsa üst çubukta denetim seçilir. Seçilen denetimin bulutu ilk kez kademeli indirilir. Eski bulut çözülürken yenisi belirir (1,4 sn). Noktalar karıştırılmış sırada olduğu için ilk `k` noktayı çizmek düzgün bir örnektir; eskinin `k`'sı azalır, yeninin artar. Etiketler, ölçü çizgileri, panel ve renkler seçilen denetimin ölçümlerine geçer. Başka bir oturumun bulutu, kendi orijininden ilk bulutun düzlemine yerleştirilir. Kamera yerinde kalır.
9. **Geri dönüş:** "Panoramaya dön" ya da Escape ile ölçüler söner. Kamera, ziyaretçinin bıraktığı yerden panoramanın kamerasına iner (1 sn) ve fotoğraf yeniden belirir. Gezi, aynı panoramada ve aynı bakışta kaldığı yerden devam eder.

**Geçmişi canlandır** (İP24 Faz 2, [gecmisi-canlandirma.md](gecmisi-canlandirma.md) §9): araç çubuğundaki düğme haritadaki zaman şeridini dünyanın altına yerleştirir. Her saat gökyüzünü ve noktaların ışığını güneşe göre değiştirir; 0 °C'nin altında noktalar yere yakın açık mavi-beyaza döner; yağışlı saatte kameranın çevresinde çizgi damlalar düşer ve zeminde parlak noktalar taramanın eğimiyle akar; rüzgârda taçlar salınır, rozet yönü ve hızı yazar. Kapanınca sahne aynen eski haline döner. Sahne seçilen ziyaretin taramasıdır; yaprak durumu tarihe göre değişmez.

**Az hareket tercihi** (`prefers-reduced-motion`): Dalga ve uçuş oynatılmaz; dünya doğrudan genel görünümde açılır, dönüş anında olur. Sürüklemede ataletli kayma yoktur.

**Erişilebilirlik:** Dünya bir bölgedir (`role="region"`, "3D dünya"). Açılınca odak ona geçer, Escape önce seçili ağacı, sonra dünyayı kapatır. Ağaç etiketleri düğmedir ve klavyeyle seçilir. Bütün düğmeler 44 px'tir. Yükleme notu `role="status"`, hata notu `role="alert"`'tir. Dünya açıkken panorama sürükleme, tekerlek ve ok tuşlarını almaz.

**Kademeli yükleme (Faz 2):** Bulut HTTP aralık istekleriyle gelir. Önce başlık (ilk 64 KB) indirilir. Sonra her dizinin ilk dörtte biri indirilir ve sahne hemen bununla kurulur. Kalan noktalar arkadan gelir ve aynı katmanı tamamlar. 20 binden az noktalı bulut tek adımda gelir. Aralık desteklemeyen bir sunucu ilk istekte bütün dosyayı döndürür, o zaman tek adımda açılır (`lib/world/stream.ts`). Yerel depoda ve demo aynasında aralık destekleniyor (206).

**Hata:** İmza ya da indirme başarısız olursa "3D dünya açılamadı" notu çıkar; geri düğmesi çalışır. Demo oturumu görüntü sınırını aşmışsa sınır notu çıkar. WebGL yoksa düğme hiç çıkmaz, çünkü gezi de açılmaz.

## 4. Veri

```mermaid
flowchart LR
    C["lidar/cloud.ply<br/>+ cloud.json"] --> W["lidar world<br/>taşıyanı at, seyrelt,<br/>ağaca ata, renklendir"]
    P["panoramalar<br/>+ yan dosyalar"] --> W
    T["trees.json"] --> W
    W --> O["lidar/world.owc"]
    O --> U["lidar upload"]
    U --> A["asset<br/>kind = world_cloud"]
    U --> S["media kovası"]
    A --> G["gezi: imza,<br/>indirme, 3D dünya"]
```

- **Renklendirme:** Her nokta, kendisini gören en yakın panoramanın pikselinden renk alır. Bir noktanın görülüp görülmediği, her panorama için buluttan çıkarılan bir derinlik tamponuyla bulunur. Hiçbir panoramanın görmediği noktalar (taç içi, arkası) en yakın renkli komşusunun rengini alır.
- **Seyreltme:** 4 cm voksel, en çok 1,5 milyon nokta. Noktalar sabit tohumla karıştırılmış sıradadır. Dosyanın her ön kısmı düzgün bir alt örnektir; Faz 2'de akıtma buna dayanır.
- **Boyut:** Nokta başına 11 bayt (konum 6, renk 3, ağaç 2). Demo parselinde birkaç MB'tır.
- **Yerleşim:** Web, ağaç ve panorama konumlarını bulutun yerel düzlemine çevirir (`lib/world/geometry.ts`, `localFrame`: işleme hattının `geo.LocalFrame`'i, milimetre içinde birim testle). Panoramanın kamera yüksekliği, buluttan bulunan zemin (2 m'lik hücrelerde ağaca ait olmayan en alçak nokta) artı ziyaretin `camera_height_m`'idir.
- **Ölçüler:** `lidar_crown` ölçümleri (`tree_height`, `crown_diameter`, `crown_volume`, `crown_base_height`) gezinin zaten okuduğu yoldan gelir (`crownsOfVisits`). Çizim karnedeki taç çizimiyle aynı kuralları kullanır (`crownGuide`).

## 5. Yetkiler

| Kim | Dünya bulutu satırı | Dosya |
| --- | --- | --- |
| Sahip, hissedar, demo ziyaretçisi | Yayımlanmış ziyaretlerinin bulutu (`asset_parcel_reader_kinds`, `asset_select`) | İmzalanır (`authz.parcel_reader_media_object`); demoda herkese açık `demo-media` aynası, `demo_hit('sign')` sayacıyla |
| Kurum personeli | Hepsi, incelemedeki ziyaretler dahil | Hepsi; uzman panelinde, ofis çalışma alanında ve uzman ile ops gezisinde personel imzasıyla (§9, §9.7) |
| Başkası | Hiçbiri | Hiçbiri |

Ham `point_cloud`, yörünge ve GNSS kayıtları yalnız personele açıktır; bu değişmedi. pgTAP: `supabase/tests/79_world_cloud.test.sql`.

**LiDAR kaydı kapısı (18 Kasım 2026):** Bulutun bir LiDAR kaydı varsa (`pose.registration_id`), parsel okuyucuları onu yalnız kayıt ziyaretin geçerli kabulüyse (`accepted`) görür; incelemedeki, reddedilmiş ya da yerine yenisi gelmiş kaydın bulutu personelde kalır. Kaydı olmayan bulutlar (demo, sentetik) bugünkü gibi görünür. Kural: [veri-modeli.md](veri-modeli.md#lidar-kaydı-ve-kapısı).

## 6. Kod

| Dosya | Görevi |
| --- | --- |
| `services/pipeline/src/orchados_pipeline/lidar/world.py` | `lidar world`: taşıyanı atma, seyreltme, ağaç ataması, renklendirme, `world.owc` |
| `services/pipeline/src/orchados_pipeline/lidar/upload.py` | `world.owc`'nin yüklenmesi, `world_cloud` asset'i |
| `apps/web/src/lib/world/format.ts` | Dosya okuyucu: başlık, dizi aralıkları, parçalardan bulut kurma (ve testler için yazıcı) |
| `apps/web/src/lib/world/stream.ts` | Kademeli indirme (aralık istekleri) |
| `apps/web/src/lib/world/visits.ts` | Bulutu olan denetimler, önceki ölçüme göre boy değişimi |
| `apps/web/src/lib/world/skeleton.ts` | Kış iskeletinden ağaç başına kesim sayısı ve kesilen dal uzunluğu |
| `apps/web/src/lib/world/geometry.ts` | Yerel düzlem, sahne eksenleri, zemin ızgarası, derinlik panoraması, geçiş zaman çizelgesi, kamera pozları, renk rampası (saf, birim testli) |
| `apps/web/src/components/portal/world-scene.ts` | three.js sahnesi: denetim başına nokta katmanı ve dalga gölgelendiricisi, katmanlar arası çözülme, fotoğraf küresi, ölçü çizgileri, etiketler, yörünge denetimi, WebGL bağlamının serbest bırakılması |
| `apps/web/src/components/portal/world-view.tsx` | İmza, kademeli indirme, denetim seçimi, arayüz katmanı; gezi tarafından dinamik yüklenir |
| `apps/web/src/lib/world/replay-3d.ts`, `components/portal/world-replay.tsx` | Geçmişi canlandırma (İP24 Faz 2): bir saatin görünüşü ve şerit; sahnede `setReplay` (gölgelendirici uniform'ları, zemin ızgarası dokusu, yağmur ve yüzey suyu katmanları) |
| `apps/web/src/components/portal/tour.tsx`, `tour-viewer.tsx` | Düğme, PSV bakışının okunması, dünya açıkken panoramanın etkileşiminin kapatılması |

**Performans ilkeleri:**
- three.js'in ek kodu yalnız dünyayı açana iner.
- Dünya her karede değil, yalnız değişince çizilir: geçişte, yörüngede, sönümlemede.
- Noktalar tek çizim çağrısıdır; ölçü çizgileri ağaç başına iki küçük çizgi kümesidir.
- Kapanınca bağlam hemen serbest kalır (`forceContextLoss`). Gezi ile dünya arasında gidip gelmek bağlam biriktirmez.

## 7. Faz 2 ve sonrası

- **Yapıldı (Faz 2):** Kademeli yükleme (dörtte bir, sonra kalanı), denetimler arası geçiş, boy değişimi kipi.
- **Yapıldı (Faz 2b):** Kış iskeleti ve budama görünümü. Yeni asset türü açılmadı. İskelet ve kesimler aynı `world_cloud` dosyasında isteğe bağlı dizilerdir ([arayuzler.md](arayuzler.md#3d-dünya-bulutu), "Kış iskeleti ve budama"). Web bu dizileri noktalardan sonra tek bir aralık isteğiyle indirir. Parçalar tek bir `InstancedMesh` ile tüp olarak çizilir (altı yüzlü silindir).
- **Oktree (Faz 2b):** Bir hektarı aşan bahçelerde kademeli yükleme yetmezse yaklaştıkça ayrıntı (COPC/Potree tarzı). Gerçek bulut boyutu görülünce karar verilir.
- **Demo sınırı:** Sentetik ağaçlar yıllar arasında çizimde büyümez (sürüm 1 medyası değişmez). Bu yüzden demoda boy değişimi çoğunlukla "Değişmedi"dir; kısalan ağaçlar kuruyan ve sorunlu olanlardır.
- **Yapıldı (Faz 3):** Uzman panelinde ve ofis çalışma alanında aynı dünya; büyüklük sınıfı önerisinin tek tıkla kabulü (§9).
- **Gerçek veri:** Kayıt adımından gelen ilk bulutta renklendirme hizası (kamera-LiDAR kalibrasyonu, zaman eşlemesi) ve zemin kestiriminin sağlamlığı denenir.
- **LiDAR'ın görmediği yer dünyada yok:** Dünyanın noktaları LiDAR'dan gelir; panorama yalnız onları boyar. LiDAR yerden 0,6 m'de ve taban düzleminin ancak 6° altını görür ([tarama-kiti.md](tarama-kiti.md#montaj-ve-yükseklikler)). Gerçek bulutta gövdenin en alt ~30 cm'si (çoğu yerde ot) ve koridorun ortasındaki ~3 m'lik zemin şeridi eksik ya da seyrek olur. Demo bulutu sentetiktir, gövdeyi ve zemini tam içerir; bu sınır demoda görünmez. Zemin ızgarası (yürüme, panorama yüksekliği) seyrek zeminde ilk gerçek bulutta denetlenir.

## 8. Test

- **Geçmişi canlandırma (İP24 Faz 2):** birim `src/lib/world/replay-3d.test.ts`, bileşen `src/components/portal/world-replay.test.tsx`, tarayıcı `demo-tour.spec.ts` › "3D world" › "replays past weather in the world…" ([gecmisi-canlandirma.md](gecmisi-canlandirma.md) §9).
- **Gezinme (§10):** birim `src/lib/world/walk.test.ts` (yürüme adımı, koşma, çapraz hız, dönüş, sınırlar, çift tıklanan noktaya yürüme, bakış ve eğim sınırı, zemine ışın, en yakın nokta, yön dönüşümü); tarayıcı `demo-tour.spec.ts` › "3D world" › "walks at eye level…" (yürüme kipi, düğme boyutları, tuşlarla yürüme, yön düğmesiyle dönme, kuşbakışına dönüş, en yakın panoramaya iniş ve gezinin orada sürmesi) ve `staff-lidar.spec.ts` (personelde yürüme kipi, panorama noktası yok).

- **Birim (Vitest):** `src/lib/world/world.test.ts`. Kapsadığı konular: biçim gidiş dönüşü, hizalama, bozuk dosyaların reddi, işleme hattıyla aynı yerel düzlem, eksenler, zemin, derinlik panoraması, geçişte kameranın fotoğraf gitmeden kıpırdamaması, poz, kuşbakışının parseli çerçevelemesi ("framed overview": 200 × 120 m kutu 16:9 ve 9:16 ekranda birçok yönden sığar, küçük parselde en az 25 m, parsel kutusu ağaçlardan ya da noktalardan), renk ve seçim. Faz 2'de eklenenler: kademeli indirme (aralıklı, aralıksız ve küçük bulut), bulut orijininin yerleşimi, değişim rampası, önceki ölçüme göre boy değişimi. Faz 2b: kış dizilerinin okunması, tek aralıkla indirilmesi, ağaç başına kesim ve kesilen uzunluk.
- **İşleme hattı (pytest):** biçim, belirlenim, taşıyanın atılması, örtülen noktanın örten yüzeyin rengini almaması, ağaç ataması, başlıkta zaman olmaması.
- **Veritabanı (pgTAP):** `79_world_cloud.test.sql`.
- **Tarayıcı:** demo verisinde düğme, yükleme, giriş, ağaç seçimi, renk kipleri, boy değişimi, 2025 denetimine geçiş ve geri dönüş (`tests/e2e/demo-tour.spec.ts` › "3D world").
- **Faz 3 (personel):** birim `src/lib/lidar/lidar.test.ts` (en yeni öneri, durumlar, düşük güven, toplu uygulamanın gruplaması, ağaç başına LiDAR değerleri) ve `world.test.ts` › "overview start"; entegrasyon `tests/integration/staff-lidar.test.ts` (uzmanın ağaç değerleri ve önerisi, incelemedeki ziyaretin bulutu, personel imzası ve dosyanın okunması, sahibe incelemedeki ziyaretten hiçbir şey gitmemesi, kabul); tarayıcı `tests/e2e/staff-lidar.spec.ts` (uzman: LiDAR bloğu, ağaçla açılan dünya, büyüklük sınıfı kipi, kabul; ofis: tablo sütunu, dünyadan uygulama, düşük güvenin uygulanmaması, uyuşmayanları seçip toplu uygulama). Test verisi: `tests/e2e/lidar-fixtures.ts` (ölçümler `record_lidar_measurements` ile, küçük sentetik bulut).

## 9. Faz 3: personel ekranları

**Karar (11 Kasım 2026, sahip):** Kit LiDAR'lı yapılır. LiDAR verisi pilotun ilk taramasından itibaren gelir; bu yüzden personelin bu veriyi kullanması öne alındı. Önceki durumda LiDAR ölçümleri ve 3D dünya yalnız sahip portalında ve demoda vardı; ofis aracı ve uzman paneli LiDAR verisini hiç okumuyordu.

Faz 3 yeni tablo, migration ya da yetki eklemez. Personel bulut satırlarını ve dosyalarını zaten okuyabiliyordu (§5). Büyüklük sınıfının kabulü, ağacın `age_class` alanını ofisin ve uzmanın zaten kullandığı satır yetkisiyle (`tree_update`) yazar.

### 9.1 Büyüklük sınıfı önerisi

- **Kaynak:** Ağacın parseldeki en yeni `size_class` ölçümü (`lidar_crown`, kaynak `algorithm`). Personel incelemedeki ziyaretlerin ölçümlerini de görür. Aynı ziyarette birden çok satır varsa en yenisi alınır.
- **Gösterim:** "LiDAR önerisi: Verimli (güven 0,9)", ölçüldüğü tarama tarihiyle. Öneri kayıtlı sınıftan farklıysa vurgulanır. Kayıtlı sınıf "bilinmiyor" ise her öneri farklı sayılır.
- **Düşük güven:** Güveni 0,5'in altındaki öneri (tek taraftan görülmüş, değen ya da yapraksız taç; [lidar-olcumleri.md](lidar-olcumleri.md) §4) gösterilir ama tek tıkla kabul ve toplu uygulama ona kapalıdır. Kişi sınıfı yine elle seçebilir.
- **Kabul:** Ağacın `age_class`'ı önerilen sınıf olur. Ölçüm satırı değişmez; öneri ile kayıtlı sınıf ayrı kalır. Böylece pilotta önerinin ofis kişisinin verdiği sınıfla uyumu ölçülebilir ([lidar-olcumleri.md](lidar-olcumleri.md) §7).

### 9.2 Uzman paneli

- **Ağaç incelemesi:** Değer varsa "LiDAR ölçümleri" bloğu çıkar. Bu ziyaretin ve önceki ziyaretin LiDAR değerleri yan yanadır: ağaç boyu, taç çapı, taç hacmi, ana kol sayısı, kesim sayısı, budama durumu. Altında büyüklük sınıfı önerisi, kayıtlı sınıf ve öneri farklıysa "Öneriyi kabul et" düğmesi bulunur. Değerler yalnız LiDAR'ın (`algorithm`) değerleridir. Uzmanın kendi girdiği değer karar panelinde kalır ve kaynak önceliğiyle sahibe gidenin önüne geçer ([lidar-olcumleri.md](lidar-olcumleri.md) §9).
- **3D dünya:** Parselin bulutu olan bir ziyareti varsa ziyaret başlığında "3D dünya" düğmesi çıkar. Dünya bu ziyaretin bulutuyla açılır; bu ziyaretin bulutu yoksa parselin en yeni bulutuyla. Seçili ağaç varsa kamera ona uçar ve ağaç seçili gelir. Ağaç panelinde "Bu ağacı incele" bağlantısı inceleme sayfasında o ağacı açar.

### 9.3 Ofis çalışma alanı

- **Ağaç özellikleri sekmesi:** Tabloda "LiDAR önerisi" sütunu vardır. "Öneriyle uyuşmayanları seç" düğmesi, önerisi kayıtlı sınıftan farklı ve güveni yeterli ağaçları seçer. "LiDAR önerisini uygula" seçili ağaçların her birine kendi önerisini yazar; önerisi olmayan ya da güveni düşük ağaçlar atlanır ve sayısı yazılır.
- **3D dünya:** Sekme çubuğunun üstündeki "3D dünya" düğmesi parselin en yeni bulutunu açar. Ağaç panelinde kayıtlı sınıf, öneri ve "Öneriyi uygula" düğmesi bulunur.

### 9.4 Personel dünyası

Sahibin dünyasıyla aynı bileşendir (`world-view.tsx`, `world-scene.ts`). Farkları:

- **Panoramasız açılış:** Dünya bir panoramadan değil, doğrudan genel görünümde açılır (az hareket tercihindeki gibi). Kamera kuzeye bakar ve bütün parseli çerçeveler (§3, 5. adım). "Kapat" ya da Escape dünyayı hemen kapatır.
- **Bütün ziyaretler:** Denetim seçicide parselin bulutu olan bütün ziyaretleri bulunur. Yayımlanmamış olanların yanında "(İncelemede)" yazar. Bulutu olan tek ziyaret varsa seçici yerine üst çubukta o ziyaretin adı yazar; panorama olmadığı için bulutun hangi taramadan geldiği böylece görünür.
- **İmza:** Personel imzası (`createMediaSigner`, kullanıcı kapsamı). Sunucu yalnız o parselin bir `world_cloud` asset'ini imzalar.
- **Renk kipi "Büyüklük sınıfı":** Yalnız personelde vardır. Önerisi kayıtlı sınıftan farklı ağaçlar turuncu, aynı olanlar yeşil, önerisi olmayanlar gri boyanır. Öneri bakılan denetimin değil, ağacın en yeni önerisidir (§9.1).
- **Ağaç paneli:** Ölçülerin altında kayıtlı sınıf ve öneri satırı vardır. Uzmanda inceleme bağlantısı, ofiste "Öneriyi uygula" düğmesi bulunur.
- **LiDAR kaydı bandı** ([tasarım](superpowers/specs/2026-11-18-lidar-kayit-adimi-design.md) §5.9; `registration-band.tsx`): Dünyanın üstünde, seçili ziyaretin en yeni LiDAR kaydı (`lidar_registration`) gösterilir; ziyarette incelemede bekleyen bir kayıt varsa bant onu (en yenisini) gösterir, böylece panodan gelen operasyon her zaman karar verebileceği kayda bakar. Dünya, bandın kaydının bulutunu (`pose.registration_id`) gösterir; o kaydın bulutu yoksa ziyaretin en yeni bulutu açılır ve bant bunu söyler. Kayıt `pending_review` ise üstte "LiDAR kaydı incelemede" bandı çıkar: kalite özeti (GNSS sapması, gövde tutarlılığı, kapsama, PPK durumu) ve nedenler. Operasyon rolüne "Kabul et" ve "Reddet" düğmeleri görünür; ret için not istenir (`decide_lidar_registration`). `rejected` kayıtta "LiDAR kaydı reddedildi" ve not, `accepted` kayıtta karar ve karar veren yazar. Ziyaretin önceki kayıtları varsa sayısı ve durumları özetlenir. Personel bekleyen kaydın bulutunu görür; inceleme bunun için var. Kabulden sonra ölçümler ve bulut sahibe hemen açılır ([veri-modeli.md](veri-modeli.md#lidar-kaydı-ve-kapısı)).
- **Operasyon panosu:** "İncelemede bekleyen LiDAR kayıtları" listesi; her satırda parsel, ziyaret, kayıt tarihi ve nedenler. Ziyaretin dünya bulutu varsa satırdaki bağlantı personel dünyasını o ziyaretle açar: ofis envanter çalışma alanı, `?dunya=<ziyaret>` (envanter yoksa da dünya düğmesi oradadır); yoksa "3D dünya yok" yazar. "Kabul et" ve "Reddet" satırda da vardır, böylece bulutu olmayan kayıt da karara bağlanır. Hâlâ yüklenen (`recording`) kayıt listede yoktur; bantta yalnız ziyaretin başka kaydı yoksa "LiDAR kaydı yükleniyor" olarak görünür. Uzman panelindeki dünyada da bant görünür; düğmeler yalnız operasyon rolü olan kullanıcıya çıkar.

### 9.5 Kod

| Dosya | Görevi |
| --- | --- |
| `apps/web/src/lib/lidar/size-class.ts` | Ağaç başına en yeni öneri, uyuşmazlık, kabul edilebilirlik (saf, birim testli) |
| `apps/web/src/lib/lidar/facts.ts` | Ağaç başına ziyaretin LiDAR değerleri (yalnız `algorithm`, en yenisi; saf) |
| `apps/web/src/lib/lidar/staff.ts` | Personel verisi: ziyaretlerin LiDAR değerleri, bulutlar, ağaç konumları, öneriler; personel imzası |
| `apps/web/src/components/staff/staff-world.tsx` | Düğme ve tam ekran katman; `WorldView`'ı personel seçenekleriyle açar |
| `apps/web/src/components/portal/world-view.tsx`, `world-scene.ts` | Ortak dünya: imzalama, ağaç bağlantısı ve panel satırları dışarıdan; `start` yoksa genel görünümle açılış (`startOverview`, `lib/world/geometry.ts` › `overviewStart`); "Büyüklük sınıfı" kipi |
| `apps/web/src/components/expert/lidar-block.tsx` | Ağaç incelemesindeki LiDAR bloğu ve öneri kabulü |
| `apps/web/src/components/office/tree-attribute-editor.tsx` | Ofiste öneri sütunu, uyuşmayanları seçme, önerileri uygulama |
| `apps/web/src/app/uzman/actions.ts`, `app/ofis/parsel/[parcelId]/envanter/duzenle/actions.ts` | Öneri kabulü (`setTreeAttributes`) ve personel imzası eylemleri |

### 9.7 Personel gezisi

**Karar (3 Aralık 2026, sahip; [tasarım](superpowers/specs/2026-12-03-uzman-gezi-design.md)):** Uzman, öneride bulunabilmek için sahibin gördüğü her görseli görür. Uzman ve ops, sahibin gezisini (`Tour`, `audience: "staff"`) `/uzman/parsel/<parsel>/gezi` ve `/operasyon/parsel/<parsel>/gezi` adreslerinde açar. Gezideki "3D dünya" düğmesi sahibinki gibi haritadan inişle (su akışıyla) açılır; dünya, ekrandaki ziyaretin en yeni bulutudur.

- **Ziyaretler:** Yayımlanmış ziyaretlerle birlikte uzman kuyruğundakiler (`processed`, `in_review`); dünyanın denetim seçicisinde bunların yanında "(İncelemede)" yazar. Seçilen ağacın bağlantısı dünyada gösterilen ziyarete göre kurulur (envanter ziyaretinde envanter onayı). LiDAR kaydı kapısı personeli bağlamaz (§5): incelemedeki kaydın bulutu da görünür. Kayıt bandı ve büyüklük sınıfı kipi gezide yoktur; onlar §9.4'teki personel dünyasındadır.
- **İmza:** `signStaffTourImages` ve `signStaffTourWorld` (`lib/portal/tour-sign.ts`). Görüntü başına sınır (istek başına 50 kimlik) ve süre (15 dakika) sahibinkiyle aynıdır. İmza personel imzası olarak tutulur: imzalayıcı kapsamı `staff:<kullanıcı>`, önbellek sahip imzasından ayrıdır. Demo sayacı ve demo aynası kullanılmaz; sahibin kotasından düşmez. Sunucu yalnız parselin listelenen ziyaretlerindeki panoramaları ve `world_cloud` asset'lerini imzalar.
- **Yetki:** Yeni tablo ya da migration yok. Personel bu satırları ve dosyaları zaten okuyordu; satır yetkisi personeli kendi kurumuyla sınırlar (başka kurumun uzmanına gezi 404, imza `null`). Sahibin yolu değişmedi: personel kipini istese bile incelemedeki ziyaret ona dönmez.
- **Test:** entegrasyon `tests/integration/staff-tour.test.ts`, birim `src/lib/portal/tour-view.test.ts` ve `src/components/portal/tour-staff.test.tsx`, tarayıcı `tests/e2e/staff-tour.spec.ts`.

### 9.6 Sonraki işler

- **Konum denetimi:** Buluttaki gövde ile envanter konumunun karşılaştırılması (üçgenlemeyi doğrulamak ya da yerine geçmek). Bulutun ağaç ataması bugün envanter konumuna dayandığı için bu ayrı bir yöntem ister. Ölçme aracı var: `lidar trunk-check`, gövdeleri buluttan envantersiz bulur ve envanterle karşılaştırır ([lidar-olcumleri.md](lidar-olcumleri.md) §3.1). Ofis ekranındaki kullanımı (haritada aday katmanı, uyarı eşiği) ilk gerçek taramanın sayılarıyla tasarlanır.
- **Ofis üçgenleme aracında dünya:** Envanter kaydedilmeden önce ağaç ataması yoktur; bulutun bu aşamada nasıl kullanılacağı gerçek veriyle karar verilir.

## 10. Bahçede gezinme

**İstek (11 Kasım 2026, sahip):** 3D dünyada panoramadaki gibi bahçenin içinde gezinmek. Önceki dünya yalnız kuşbakışıydı: kamera bir noktanın çevresinde döner, zeminin altına inmez; dünyadan başka bir panorama noktasına geçilemez. İki yol birlikte yapıldı.

### 10.1 Panorama noktaları

- Gezide, bakılan denetimin her panorama noktası zeminde beyaz bir halka olarak durur (yarıçap 0,32–0,5 m). Denetim değişince halkalar o denetimin noktalarına geçer.
- **İniş:** Bir halkaya **çift tıklayınca** kamera, o noktada panorama kamerasının yüksekliğine (zemin + ziyaretin `camera_height_m`'i) şu anki bakış yönüyle iner (1,1 sn; az hareket tercihinde anında). Ölçüler ve etiketler bu sırada söner. Sonra dünya kapanır ve gezi o denetimde, o panoramada, aynı yöne bakarak sürer. Adres o panoramayı gösterir.
- **Tek tıklama dünyada kalır (1 Aralık 2026, §10.7):** Halkaya tek tıklama yürürken oraya yürütür, kuşbakışında o noktada yürümeye indirir. Panoramaya geçmez; böylece yanlışlıkla tıklayan dünyadan çıkmaz. Tek tıklama, çift tıklama gelebileceği 0,3 sn boyunca bekler; bu sürede kamera kımıldamaz, ikinci tıklama aynı halkaya düşer. Halkanın üstünde ipucu: "Tıklayın: buraya gidin. Çift tıklayın: panoramaya inin".
- **Seçim:** Tıklamaya en yakın halka 28 px, en yakın ağaç 48 px içinde aranır. İkisi de varsa ekranda tıklamaya daha yakın olan kazanır.
- **Klavye ve ekran okuyucu:** Üst çubuktaki "En yakın panoramaya in" düğmesi, kuşbakışında bakılan yere, yürürken durulan yere en yakın noktaya iner.
- Personel dünyasında gezi ve panorama noktası yoktur; düğme ve halkalar çıkmaz.

### 10.2 Yürüme kipi

- **Geçiş:** Üst çubuktaki "Yürü" düğmesi kamerayı kuşbakışının baktığı yere, göz hizasına (zemin + 1,6 m) indirir; yön korunur, bakış yataya iner (0,9 sn). Bakılan yer ağaçların dışındaysa (kuşbakışı parselin kenarının ötesine bakabilir) ağaçların 3 m yakınına çekilir ve 12 m içindeki en yakın panorama noktasına oturulur. Önündeki 8 m ağaçların dışına düşüyorsa (kenarda, dışarı bakarken) yüz ağaçların ortasına döner. "Kuşbakışı" yürüme yönünü koruyarak yukarı çıkar ve bütün parseli çerçeveler (§3, 5. adım); "Yürü" bundan sonra, başka yere bakılmadıysa parselin ortasından başlar (yukarıdaki kurallarla ağaçların içine ve en yakın panorama noktasına çekilir). Kuşbakışında zemine çift tıklamak da o noktada yürümeye başlatır.
- **Bakış:** Sürükleyerek etrafa bakılır. Eğim ±80° ile sınırlıdır; görüş açısı 70°, tekerlekle ya da iki parmakla 25–90° arasında değişir (§10.7).
- **Yürüme:** W/S ya da ↑/↓ ileri geri, A/D yana adım, ←/→ dönüş (90°/sn), Shift koşma. Hız 3 m/sn, koşarken 7,5 m/sn. Çapraz yürüme tek yönden hızlı değildir. Kamera zemini izler (2 m'lik zemin ızgarası) ve bulutun sınırından çıkmaz. Ağaçların içinden geçilebilir; çarpışma yoktur.
- **Tıklama ve çift tıklama:** Zemine tıklamak (ya da çift tıklamak) oraya süzülerek yürütür; bakış yönü değişmez (§10.4). "Ağaca yaklaş" yürürken ağacın 4 m önüne kadar yürütür ve yüzü ağaca döndürür.
- **Telefon:** Sağ altta dört düğmeli yön takımı vardır: ileri, geri, sola dön, sağa dön. Basılı tutulunca yürür ya da döner. Klavyeyle basılınca kısa bir adım atılır. Düğmeler 44 px'tir.
- **Odak:** Tuşlar dünya bölgesine odak varken çalışır. Seçim kutularında (denetim, renk) ok tuşları kutuya kalır. Pencere odağı kaybedince yürüme durur. Escape yine önce seçili ağacı, sonra dünyayı kapatır.

**Uyarı:** Bulut fotoğraf değil, nokta kümesidir; göz hizasından ve yakından seyrek görünür. Yürürken bir nokta ekranda en çok 12 piksel olur (kuşbakışında 28); yoksa kameranın dibindeki noktalar görüşü kapatan lekelere dönüşür. Gerçek LiDAR bulutunda nokta yoğunluğu ve nokta boyutu göz hizası için yeniden ayarlanabilir.

### 10.3 Etiketler ve seçim

**İstek (12 Kasım 2026, sahip):** Etiket ve seçim kameranın yerinden bağımsızdı. Yürürken ya da bir ağaca yaklaşmışken ekranda çok fazla etiket vardı ve bakılan ağacın arkasındaki ağaç yanlışlıkla seçilebiliyordu. Önceki kural: kameraya en yakın 20 ağacın etiketi; tıklamaya ekranda en yakın ağacın gövde ortası (48 px içinde).

- **Yakın kip:** yürürken, ya da kuşbakışında kamera baktığı noktaya 25 m'den yakınken ("Ağaca yaklaş" kamerayı 10–18 m'ye getirir). Yalnız çevredeki ağaçlar etiketlenir ve seçilebilir: yürürken durulan yerin 15 m, yaklaşınca bakılan noktanın 10 m çevresi. En çok 8 etiket gösterilir, kameraya en yakınlar önce.
- **Uzak kip (kuşbakışı):** bütün ağaçlar seçilebilir. Etiketi, kameraya daha yakın bir ağacın etiketiyle çakışmayan her ağaç etiketlenir (en çok 80). Böylece yukarıdan bakınca sığdığı kadar çok ağaç görünür, etiketler üst üste binmez.
- **Seçili ağaç:** ekrandaysa etiketi her iki kipte de görünür.
- **Önden arkaya seçim:** Her ağacın ekrandaki silueti zeminden tepeye uzanır, genişliği taç çapı kadardır; ölçülmemiş ağaçta 1,5 m yarıçap varsayılır. Tıklama birden çok siluete düşerse kameraya en yakın ağaç seçilir. Bakılan ağacın arkasındaki ağaç böylece onun içinden seçilemez. Hiçbir siluete düşmeyen tıklama, ortası 24 px içindeki ağacı seçer.
- **Panorama halkası:** halka ile ağaç arasında kameraya yakın olan kazanır. Yakın kipte yalnız çevredeki halkalar seçilebilir.
- **Uzun ağaç:** tepesi ekran dışında kalsa da gövdesi ekrandaysa ağaç seçilebilir; etiketi görünmez.
- **Denetimler altında etiket yok:** Üst çubuk, ağaç paneli ve köşedeki yürüme düğmeleri ile açıklamanın kapladığı yere etiket konmaz; orada okunamaz ve tıklanamaz. Seçili ağacın etiketi de oraya düşünce gizlenir. Bu alanlar `data-world-chrome` ile işaretlidir.
- Etiket katmanı kipini `data-scope` (`near`, `far`) ile gösterir; tarayıcı testi buna bakar.

### 10.4 Street View'a yakın gezinme

**İstek (30 Kasım 2026, sahip):** panoramadaki Street View gezinmesinin ([panorama-gezi.md](panorama-gezi.md) §1.4) benzeri 3D dünyada da olsun.

- **Zemin diski:** Yürürken fare zeminde gezindikçe altında 0,45 m yarıçaplı bir disk çizilir (dolgu ve kenar, noktaların üstünde). Disk ile tıklama aynı kuralı izler (§10.7): fare bir ok, halka ya da ağaç tacı üstündeyken disk çıkmaz; ufkun üstünde ve 40 m'den uzak zeminde de çıkmaz. Tıklanabilecek bir şeyin üstünde imleç el olur. Tuval, imlecin ne üstünde olduğunu `data-cursor` (`ground`, `arrow`, `ring`, `pick`, boş) ile gösterir; tarayıcı testi buna bakar.
- **Tıklayarak yürüme:** Yürürken zemine tek tıklama oraya süzülerek yürütür (7,5 m/sn, son metrelerde yavaşlayarak durur). Bakış yönü korunur. Seçili ağaç bırakılır. Ağaç tacına tıklama ağacı seçer; halkaya tek tıklama oraya yürütür, çift tıklama panoramaya indirir (§10.1).
- **Halka vurgusu:** Fare bir panorama halkasının üstündeyken halka sarıya döner (her iki kipte).
- **Pusula:** Üst çubukta, bakışla birlikte dönen bir pusula iğnesi vardır (kırmızı uç kuzey). Erişilebilir adı yönü söyler; tıklayınca görünüm 0,6 sn'de kuzeye döner: yürürken yerinde, kuşbakışında bakılan noktanın çevresinde. Az hareket tercihinde anında döner. İğne her karede sahnece döndürülür; React yalnızca 8 ana yönden biri değişince yeniden çizer.

### 10.5 Performans

- Etiket yerleşimi her karede ağaç başına yeni nesne üretmez: ağacın tepe, gövde ve orta noktaları ile taç yarıçapı denetim gösterilince bir kez hesaplanır, izdüşüm hazır vektörlerle yapılır.
- Ekrandaki ağaçlar listesi kameranın konumu, yönü ve boyutuyla önbelleğe alınır; etiketler ve fareyle üstüne gelme aynı kareyi paylaşır.
- Denetim alanlarının (üst çubuk, panel, köşe) ölçümü en çok 250 ms'de bir yapılır; boyut değişince yenilenir.
- Etiket öğelerine yalnızca yeri, sırası ya da görünürlüğü değişince yazılır.
- Seçili ağacın sarı çizimi değişince eskisinin geometrisi ve malzemesi serbest bırakılır (önceden her seçimde birikiyordu).

### 10.6 Kod

| Dosya | Görevi |
| --- | --- |
| `apps/web/src/lib/world/labels.ts` | Yakın/uzak kip, gösterilecek etiketler (çakışma elemesi), önden arkaya seçim, yürürken yalnız taç (`crownOnly`) (saf, birim testli; §10.3, §10.7) |
| `apps/web/src/lib/world/walk.ts` | Yürüme adımı, noktaya yürüme (yönü koruyarak, yavaşlayarak duruş), kısa yoldan dönüş, bakış, sınırlar, zemine ışın, en yakın nokta, yürürken yakınlaşma (`zoomFov`), yön okları (`walkArrows`) (saf, birim testli) |
| `apps/web/src/components/portal/world-scene.ts` | Gezinme durumu (`orbit`/`walk`), uçuşlar (kip geçişi, iniş), halkalar (`InstancedMesh`, üstündeki sarı), yön okları, zemin diski, tek seçim kuralı (`pickAt`), tıklayarak yürüme, kuzeye dönüş, pusula iğnesi, sürükleyerek bakış, tekerlek ve iki parmakla yakınlaşma, çift tıklama |
| `apps/web/src/components/portal/world-view.tsx` | "Yürü"/"Kuşbakışı", "En yakın panoramaya in", tam ekran, kapanabilir açıklama, yön takımı (`PadButton`), tuşlar, inişte `onExit({ visitId, panoramaId, azimuthDeg })` |
| `apps/web/src/components/portal/tour.tsx` | Denetimlerin panorama noktalarını dünyaya verir; inişte o denetime ve panoramaya geçer |

### 10.7 Dünyada gezinme düzeltmeleri

**İstek (1 Aralık 2026, sahip):** Demo canlıda denenince 3D dünyadaki gezinme kötü bulundu: tekerlekle yakınlaşma çalışmıyordu, kullanıcı istemeden bir panorama noktasına tıklayınca panoramaya geçiyordu, tam ekran yoktu, yürürken yön okları yoktu ve zemin diski tutarsızdı. Nedenleri ve çözümler:

- **Tekerlek:**
    - Yürürken tekerlek bağlı değildi. Artık görüş açısını değiştirir (Street View gibi): yukarı yakınlaştırır, aşağı uzaklaştırır, 25–90°. Dokunmatikte iki parmak aynısını yapar. Yürümeye her geçişte 70°'ye döner.
    - Kuşbakışında tekerlek ağaç etiketlerinin (DOM düğmeleri) üstünde sahneye ulaşmıyor, sayfayı kaydırıyordu; yukarıdan bakınca etiketler görüşün büyük kısmını kaplar. Etiket katmanı tekerleği tuvale iletir. Yakınlaşma daha güçlüdür (`zoomSpeed` 1,6) ve farenin altına doğrudur (`zoomToCursor`).
    - Sağ alttaki açıklama kutusu (360 px genişliğe kadar) sahnenin bir köşesini kaplıyor, tekerleği ve tıklamaları yutuyordu. Kutu "×" ile kapanır, "?" düğmesi geri açar. Seçim tarayıcı oturumu boyunca hatırlanır (`sessionStorage`, `orchados.world.help`).
- **Yanlışlıkla panoramaya geçiş:** Halkaya tek tıklama artık dünyada kalır; panoramaya çift tıklama ya da "En yakın panoramaya in" düğmesiyle inilir (§10.1).
- **Tam ekran:** Dünya, panoramanın araç çubuğunun (tam ekran düğmesi orada) üstünü örter. Dünyanın kendi üst çubuğunda bir tam ekran düğmesi vardır (`world-fullscreen`). Gezi görüntüleyicisinin öğesini, içindeki dünyayla birlikte tam ekrana alır; panoramaya dönünce tam ekran sürer. Tarayıcı izin vermiyorsa düğme çıkmaz (iPhone Safari).
- **Yön okları:** Yürürken zeminde, durulan yerin 3,4 m önünde, çevredeki panorama noktalarına doğru oklar yatar (panoramadakilerle aynı biçim, biraz büyük). Seçim: 0,8–20 m içindeki noktalardan en yakını; her yöne en çok bir ok, aralarında en az 30°, en çok 8 ok (`walkArrows`). Fare üstündeyken ok sarıya döner; tıklayınca o noktaya bakış yönü korunarak yürünür. Oklar yürüyenle birlikte kayar; 0,4 m yürüyünce yeniden seçilir. Uçuşta ve kuşbakışında yoktur.
- **Zemin diski:**
    - Önceden ağaç seçimi, hiçbir siluete düşmeyen tıklamayı 24 px içindeki ağaca veriyordu. Bahçede hemen her yer bir ağaca yakın olduğundan disk çoğu yerde kayboluyordu.
    - Yürürken artık yalnız ağacın tacı seçer: silueti tepeden aşağı %60'ı (`CROWN_SHARE`), zeminin oradaki noktasından önde durduğunda. Gövdenin ve tacın altındaki zemin yürümeye aittir; ağaçlar etiketleriyle de seçilir.
    - Disk ile tıklama aynı seçimi kullanır (`pickAt`), yani disk görünen yere tıklayan oraya yürür.
    - Tıklama, basıldığı anın işaretçi konumunu kullanır. Fare olaylarının koordinatları tam pikseldir, üstüne gelmeninkiler değil; sınırdaki bir halka yoksa üstüne gelince yanar ama tıklanınca kaçardı.

## 11. Tek ağaç kipi

**İstek (4 Aralık 2026, sahip):** Sahip ve uzman tek bir ağacın 3D'siyle oynayabilsin: çevirsin, döndürsün, içine baksın. Tasarım: [2026-12-04-tek-agac-design.md](superpowers/specs/2026-12-04-tek-agac-design.md) §2 (Aşama 1, iş A). Veri, tablo ve yetki değişmedi: `world.owc` her noktanın ağacını zaten taşır. Ağaç karnesindeki 3D (Aşama 2, işler B ve C): §12.

### 11.1 Davranış

- **Giriş:** Dünyada bir ağaç seçilince panelde "Yalnız bu ağaç" düğmesi çıkar. Düğme, ekrandaki denetimin bulutunda en az bir noktası olan ağaçta görünür; ölçülmemiş olması engel değildir. Yürürken basılırsa yürüme biter, kip yörüngeyle çalışır.
- **Ayırma:** Ağacın noktaları tam parlaklıkta kalır. Gövdeden yatayda `taç yarıçapı + 1 m` (taç çapı yoksa 2,5 m) içindeki, hiçbir ağaca ait olmayan noktalar (zemin, ot) %40 parlaklıkla bağlam olarak kalır. Başka ağaçlar ve uzak zemin 0,4 sn'de söner, sonra hiç çizilmez. Bu iş gölgelendiricide uniform'larla yapılır (odak ağacın indisi, bağlam yarıçapı, gövde konumu, kesit düzlemi); nokta dizileri yeniden yüklenmez. Seçimin sarı tonu kipte uygulanmaz; renk kipleri olduğu gibi görünür.
- **Gizlenenler:** başka ağaçların etiketleri ve ölçü çizgileri, panorama halkaları, ot katmanı, "Yürü", "En yakın panoramaya in", yön takımı ve köşedeki açıklama. Kipte tuvale tıklamak bir şey seçmez. Bu ağacın ölçü çizgileri ve kış taramasında yalnız bu ağacın iskeleti ve kesimleri görünür kalır.
- **Çalışmaya devam edenler:** renk kipleri (personelde büyüklük sınıfı dahil), geçmişi canlandırma (ışık, don, yağış, rüzgâr; yüzey suyu yalnız bağlam zemininde akar), pusula, tam ekran, dal iskeleti kutusu.
- **Kamera:** 0,8 sn'de ağaca uçar. Hedef ağacın noktalarının sınır kutusunun ortasıdır (yatayda gövde, düşeyde kutunun ortası). Uzaklık, hedefin çevresinde kutuyu içine alan küreyi görüş açısına %15 payla sığdırır; bakış 20° yukarıdan, yatay yön korunur. Sürükleme ağacın çevresinde döndürür, tekerlek hedefe doğru yakınlaştırır (`0,3 × r`–`4 × r`; dar dikey ekranda sığdırma uzaklığı `4 × r`'den büyükse üst sınır odur, taç kesilmez). Kipe giriş ve sığdırma yörüngenin görüş açısıyla (50°) yapılır; yürürken yakınlaştırılmış görüş açısı kipe taşınmaz. Kaydırmada hedef kutunun dışına çıkamaz. Kamera tacın altından yukarı bakabilir ama zeminin 0,2 m altına inemez.
- **Döndür:** Tek etiketli bir aç-kapa düğmesidir; durumu `aria-pressed` taşır (basılıyken dönüyor). 40 sn'de bir tur. Kipe girince dönüş kendiliğinden başlar; az hareket tercihinde başlamaz. Sürükleme ya da yakınlaştırma dönüşü durdurur ve dönüş kendiliğinden yeniden başlamaz. Dönüş sürerken sahne her karede çizilir.
- **Kesit:** Seçenekler Yok, Yatay ve Dikey; kesit seçilince dönüş durur. Yatay kesit yerden ağacın tepesine kadar bir yükseklik seçer; varsayılan tacın ortasıdır, değer "Yükseklik 2,4 m" diye yazar. Dikey kesit gövdeden geçer ve kameraya dönüktür; kamera dönünce dilim de döner. Kaydırıcı dilimi gövdeden `−r…+r` kaydırır, değer "Gövdeden 0,6 m" diye yazar. Kaydırıcı 0,05 m adımlıdır ve uçları adımın katlarına dışa doğru yuvarlanır: dikeyde 0 tam seçilir, yatayda ağacın tepesine ulaşılır. Dilim 0,3 m kalınlığındadır; ağacın dilim dışındaki noktaları %8 parlaklıkta kalır, bağlam değişmez. Kipten çıkarken kesit hemen kalkar.
- **Ziyaret geçişi:** Denetim seçici kipte de çalışır. Kip, kesit ve kamera aynen kalır: geçiş kamerayı oynatmaz; yakınlaştırma sınırları ve kaydırma kutusu yalnız genişler (öteki denetimde ağaç küçükse kamera yaklaşmaz). Ağaç yeni bulutta kimliğiyle bulunur, çünkü indis bulutlar arasında farklı olabilir. Ağacın o bulutta noktası yoksa yalnız bağlam zemini görünür ve panelde "Bu ağaç bu denetimin taramasında yok." yazar.
- **Panel:** ağaç kodu, "Denetim: <tarih>" (kış taramasında "Kış taraması (yapraksız)"), ölçüler, Döndür, Kesit seçimi ve kaydırıcısı, "Bahçeye dön", ağaç karnesi bağlantısı (personelde "Bu ağacı incele"). Düğmeler 44 px'tir. Panel bugünkü ağaç paneliyle aynı yerdedir ve `data-world-chrome` taşır. Basılan düğme kaybolduğu için odak taşınır: girince "Döndür"e, çıkınca (düğmeyle ya da Escape'le) "Yalnız bu ağaç"a.
- **Çıkış:** "Bahçeye dön" ya da Escape. Escape sırası şöyledir: önce tek ağaç kipi, sonra seçim, sonra geçmişi canlandırma, sonra dünya. Çıkınca her şey 0,4 sn'de geri gelir. Kamera kipe girmeden önceki yerine 0,8 sn'de döner ve ağaç seçili kalır. Kipe yürürken girildiyse çıkışta kuşbakışındadır: "Kuşbakışı" düğmesinin verdiği, bütün parseli kipe girerken yürünen yönden ve ekranın o anki en-boy oranıyla çerçeveleyen kuşbakışı (§3, 5. adım; `framedOverviewPose`). Dönüş uçuşu sürerken kipe yeniden girilirse çıkış yine ilk yere döner. Çıkış sürerken "Yürü"ye basılırsa çıkış hemen tamamlanır ve yürüme başlar; yürüme ya da kuşbakışı uçuşu sürerken düğmeye yeniden basılırsa uçuş hemen biter ve istenen kipe geçilir. Düğmenin durumu her zaman sahnenin kipini gösterir. "Panoramaya dön" ve panoramaya iniş kipi anında bırakır.
- Dünya bölgesi kip açıkken `data-tree-mode="<tree_id>"` taşır; tarayıcı testi buna bakar.

### 11.2 Kod

| Dosya | Görevi |
| --- | --- |
| `apps/web/src/lib/world/tree-focus.ts` | Saf, three.js'siz (Aşama 2'nin görüntüleyicisi yeniden kullanır): ağacın indisi (bulut başına), noktası olan ağaçlar, sınır kutusu ve küre, bağlam yarıçapı, sığdırma uzaklığı ve kamera konumu, yakınlaştırma sınırları, hedefin kutuya sıkıştırılması, kameranın en alçak yeri, yatay ve dikey dilim, noktanın dilime düşmesi, kaydırıcı aralıkları (adım katı), kutu birleşimi, dönüş açısı, sönme ve kipin bitişi (`treeFade`), bir noktanın parlaklığı (gölgelendiricinin kuralı) |
| `apps/web/src/components/portal/world-scene.ts` | `enterTreeMode`, `exitTreeMode`, `setTurntable`, `setSlice`; nokta gölgelendiricisinde odak uniform'ları (ortak: açık, sönme, bağlam yarıçapı, kesit; katman başına: ağaç indisi, gövde, kesit düzlemi), kamera uçuşu, dönüş, hedefin ve kameranın sınırlanması, yalnız bu ağacın iskeleti ve ölçü çizgileri |
| `apps/web/src/components/portal/world-view.tsx` | "Yalnız bu ağaç" düğmesi, kipteki panel (denetim, kış notu, yokluk notu, Döndür (`aria-pressed`), Kesit ve kaydırıcı, "Bahçeye dön"), Escape sırası, `data-tree-mode` |

### 11.3 Test

- Birim: `src/lib/world/tree-focus.test.ts` bütün saf fonksiyonları, denetim geçişinde ağaç kimliğinden indis eşlemesini ve noktası olmayan ağacı sınar; ayrıca 390 × 844 dikey telefonda yakınlaştırma sınırının sığdırma uzaklığının altına inmemesini, kaydırıcı uçlarının adım katı olmasını ve kare çizilmeden girip çıkınca kipin bitmesini (`treeFade`).
- Tarayıcı: `demo-tour.spec.ts` › "3D world" › "only this tree…": ağaç seçimi, "Yalnız bu ağaç", `data-tree-mode`, odağın "Döndür"e ve geri "Yalnız bu ağaç"a taşınması, gizlenen düğmeler ve etiketler, "Döndür" etiketi sabit ve `aria-pressed`, Yatay kesit ve kaydırıcı, Dikey kesit (kaydırıcı tam 0'da), 2025 denetimine geçişte kipin ve kesitin kalması, Escape ile çıkış ve seçimin kalması, "Bahçeye dön", 44 px. `staff-lidar.spec.ts`: uzman dünyasında bir kez açılış ve "Bahçeye dön".
- Görsel denetim (ayırmanın, kesitin ve dönüşün ekranda nasıl göründüğü) insan gözüyle yapılmadı.


## 12. Ağaç karnesinde 3D

**İstek (4 Aralık 2026, sahip):** Sahip ve uzman bir ağacın 3D'sini, bahçenin bütün bulutunu indirmeden ağacın kendi sayfasında görsün. Tasarım: [2026-12-04-tek-agac-design.md](superpowers/specs/2026-12-04-tek-agac-design.md) §3.4 (iş C). Veri ağaç bulutları dosyasıdır (`tree_clouds`, [arayuzler.md](arayuzler.md#ağaç-bulutları), iş B). Yeni tablo, migration ya da yetki kuralı yok: okuma ve imza `world_cloud`'unkiyle aynı yoldan gider (§5).

### 12.1 Davranış

- **Nerede:** sahibin ağaç karnesi (`/portal/parsel/<parsel>/agac/<ağaç>`; hissedar ve demo ziyaretçisi dahil) ve uzmanın ziyaret incelemesinde seçili ağacın ayrıntısı (`/uzman/ziyaret/<ziyaret>?agac=<ağaç>`, "Bu ağacı incele"nin açtığı yer; uzmanın ayrı ağaç sayfası yok).
- **Ne zaman çıkar:** Ağaç bulutları dosyası ağacı içeren bir ziyaret varsa. Sayfa (sunucuda) okuyabildiği ziyaretlerin dosyalarının başlığını okur ve ağacın bloğu olanları listeler. Sahip yalnız yayımlanmış ziyaretleri (LiDAR kaydı kapısı dahil) görür; uzman incelemedekileri de. Ziyaret başına `(ziyaret, pose.registration_id)` için en yeni satır (`created_at`, eşitlikte `id`) alınır; uzmanın gördüğü birden çok kayıt varsa personel dünyasının seçtiği kayıt (`lib/lidar/pick-cloud.ts` `pickCloud`): ziyaretin kayıt şeridindeki koşu (incelemede bekleyen, yoksa en yeni), onun dosyası yoksa ziyaretin en yeni satırı. Böylece uzmanın 3D'si, dünyası ve ölçü çizgileri aynı koşuyu gösterir. Başlıklar dosyanın içerik hash'iyle sunucuda önbelleğe alınır (dosya değişmez); en çok 12 ziyaretin başlığı okunur. Okunamayan başlık 60 sn boyunca yeniden denenmez. Başlık uzunluğu 8 MiB'ı, bir ağacın bloğu 64 MiB'ı aşan dosya bozuk sayılır (bellek ayrılmadan reddedilir). Başlığı okunamayan ziyaret listede kalır, görüntüleyici açamazsa not yazar. Bölüm `<Suspense>` arkasında akar: başlık okumaları karnenin ve incelemenin geri kalanını bekletmez.
- **Açılış:** en yeni ziyaret; uzmanda incelenen ziyaret. Seçici birden çok ziyaret varsa çıkar, incelemedekiler "(İncelemede)" etiketlidir. Uzman listeden ya da "Kaydet ve sonraki" ile başka ağaca geçince görüntüleyici sıfırlanır (ağaca göre anahtarlı): yeni ağacın açılış ziyareti, dönüş yeniden kendiliğinden başlar. Ziyaret değişip yükleme başarısız olursa eski ziyaretin noktaları ve çizgileri ekranda kalmaz.
- **Yükleme:** İmza sayfanın sunucu eylemiyle alınır (sahip: `signTreeCloudsAction`, demo ziyaretçisinde `demo_hit('sign')` ve herkese açık `demo-media` aynası; uzman: `signStaffTreeCloudsAction`, personel imzası). Sonra aralık istekleri: ilk 8 bayt, başlık, ağacın bloğu. Blok 200 KB'tan büyükse önce parça 0 (ağaç noktalarının dörtte biri) gösterilir, sonra parça 1 (kalanı ve bağlam). Sunucu aralığa 200 ile cevap verirse (bütün dosya) ağaç o gövdeden kesilir, başka istek yapılmaz.
- **Görünüm:** Ağacın noktaları tam parlaklıkta, bağlam zemini %40. Görüntüleyici ağacın kendi düzleminde çalışır: gövde orijin, zemin 0 (GPU'da büyük koordinat yok). Kamera, yakınlaştırma sınırları, kaydırma kutusu, zeminin 0,2 m altı sınırı, Döndür (40 sn'de bir tur, `aria-pressed`, az hareket tercihinde kendiliğinden başlamaz, sürükleme ya da tuş durdurur) ve Kesit (Yok, Yatay, Dikey; 0,3 m dilim, dilim dışı %8; kesit dönüşü durdurur; dikey dilim kameraya dönüktür) §11'deki tek ağaç kipinin `tree-focus.ts` kurallarıdır. Ölçü çizgileri o ziyaretin `lidar_crown` ölçülerinden: boy çizgisi, taç çapı halkası, kesikli taç tabanı (dünyadaki çizimin aynısı); ölçü yoksa çizgi yok ve not bunu söyler.
- **Klavye:** Tuval odaklanabilir (`role="application"`, `aria-roledescription` "3D görünüm", etiketinde ağaç kodu ve denetim tarihi, tuşlar erişilebilir açıklamada); sol ve sağ ok çevirir, yukarı ok ve `+` yaklaştırır, aşağı ok ve `-` uzaklaştırır. Düğmeler gerçek düğmedir; tam ekran düğmesi etiketlidir.
- **Tam ekran:** bütün görüntüleyici (tuval ve denetimleri: Döndür, Kesit, kaydırıcı, ziyaret seçici) tam ekrana geçer; tuval denetimlerden kalan alanı doldurur.
- **"Bahçede gör":** Gezide 3D dünyası olan ziyaret varsa çıkar. Adres `…/gezi?ziyaret=<ziyaret>&agac=<ağaç>&dunya=agac` (sahipte `/portal/…`, uzmanda `/uzman/…`): ekrandaki ziyaretin dünyası varsa o, yoksa en yeni dünyası olan ziyaret. Gezi, ağaca en yakın panoramadan, haritadan iniş olmadan dünyayı açar ve dünya açılınca tek ağaç kipine girer (`WorldView` `focusTreeMode`); ağacın o bulutta noktası yoksa ağaç yalnız seçilir ve kamera ona uçar. `dunya` parametresi ops gezisinde de çalışır.
- **WebGL 2 yoksa** bölüm hiç çıkmaz (three.js 0.185 WebGL 1'i desteklemez; panorama görüntüleyicilerinin denetimi WebGL 1'i kabul etmeye devam eder). WebGL bağlamı yine de kurulamazsa, imza ya da indirme başarısızsa "3D görünüm açılamadı" yazar; demo oturumunun sınırı dolduysa bunu söyler.
- **Performans:** three.js ve sahne yalnız bölüm görünürken istemcide yüklenir (`next/dynamic`, SSR yok). Sahne yalnız değişince ya da dönüş sürerken çizilir; kapanınca WebGL bağlamı hemen bırakılır.

### 12.2 Kod

| Dosya | Görevi |
| --- | --- |
| `apps/web/src/lib/world/tree-viewer.ts` | Saf: aralık planı (`planTreeFetch`, 200 KB eşiği), kademeli indirme ve 200 geri dönüşü (`loadTreeCloud`), parçaların birleşimi, ağaç düzlemi, ağacın kutusu (`tree-focus.ts` `treeBox` ile), ölçü çizgileri (`measureLines`, `crownGuide` ile), kameranın yatay yönü |
| `apps/web/src/lib/portal/tree-3d.ts` | Saf: ziyaret başına satır (personelde `pickCloud` ile kayıt şeridinin koşusu), ağacı içeren ziyaretler, açılış ziyareti, "Bahçede gör" adresi ve ziyareti, gezinin `?dunya=agac` okuması |
| `apps/web/src/lib/portal/tree-3d-data.ts` | Sunucu: ziyaretler, satırlar, kayıt şeridi (personel), başlık okuma, üst sınırlar, önbellek ve 60 sn'lik hata önbelleği, ölçüler, imza (sahip, demo, personel) |
| `apps/web/src/components/portal/tree-3d-async.tsx` | Bölümü `<Suspense>` arkasında, ağaca göre anahtarlı çizer |
| `apps/web/src/components/portal/tree-3d-section.tsx` | Bölüm: WebGL denetimi, başlık, görüntüleyicinin dinamik yüklenmesi |
| `apps/web/src/components/portal/tree-viewer.tsx`, `tree-viewer-scene.ts` | Görüntüleyici ve three.js sahnesi (gölgelendirici, OrbitControls, dönüş, kesit, ölçü çizgileri, tam ekran) |
| `apps/web/src/lib/world/slice-text.ts` | "Yükseklik 2,4 m", "Gövdeden 0,6 m" (dünya ve karne ortak) |

### 12.3 Test

- Birim: `src/lib/world/tree-viewer.test.ts` (aralık planı, 8 bayt–başlık–blok sırası, büyük blokta önce parça 0, 200 geri dönüşü her istekte, hata ve kısa aralık, ağaç düzlemi, kutu, ölçü çizgileri), `src/lib/portal/tree-3d.test.ts` (en yeni satır, kayıt şeridinin koşusu, ziyaret listesi, açılış ziyareti, "Bahçede gör" ziyareti ve adresi, `?dunya=agac`), `src/lib/portal/tree-3d-data.test.ts` (başlık uzunluğu sınırı, aralıksız sunucuda gövdenin başı), `src/lib/world/tree-clouds.test.ts` (başlık ve blok sınırı) ve `src/lib/panorama/runtime.test.ts` (WebGL 2 denetimi).
- Entegrasyon: `tests/integration/tree-3d.test.ts` (sahip yayımlanmış ziyaretin dosyasını listeler, imzalar ve ağacın bloğunu aralıkla okur; incelemedekini imzalayamaz; uzman ikisini de, incelenen ziyaret önce; başka org'un uzmanı hiçbirini; iki LiDAR koşusu dosyası olan ziyarette sahip yalnız kabul edilen koşununkini görür ve imzalar, uzman incelemedeki koşununkini; demo ziyaretçisi demo ziyaretinin dosyasını `demo-media` aynasından okur, başka org'unkini imzalayamaz, imza sınırı dolunca `capped` alır). Test dosyası ortak sentetik örneğin ağaçları yeniden adlandırılmış hâlidir (`tests/tree-clouds-fixture.ts`).
- Tarayıcı: `demo-tour.spec.ts` › "tree card 3D" (demo karnesinde 3D bölümü, Döndür ve `aria-pressed`, ok tuşu, Kesit ve kaydırıcı, ziyaret değiştirme, tam ekran düğmesi, "Bahçede gör" ile dünyanın `data-tree-mode`'da açılması; WebGL yokken bölümün olmaması) ve `staff-tour.spec.ts` (uzman: incelemedeki ziyaretle açılış, dosyada olmayan ağaçta bölüm yok, "Bahçede gör" ile uzman gezisinde tek ağaç kipi, listeden başka ağaca geçince açılış ziyareti ve dönüşün yeniden başlaması).
- Görsel denetim (renk, nokta boyu, kesitin görünüşü) insan gözüyle yapılmadı; tarayıcı testi tuvalin boş olmadığına bakar.


## 13. Zemin, toprak ve kök bölgesi

**İstek (5 Aralık 2026, sahip):** Ağaç karnesindeki 3D'de ağaç havada durur gibi görünmesin; altında toprak ve köklerin genelde nerede olduğu görülsün. Tasarım: [2026-12-05-zemin-kok-bolgesi-design.md](superpowers/specs/2026-12-05-zemin-kok-bolgesi-design.md). Kurallar, sayılar ve sahibe metinler: [uzman-ajan-onerileri.md](uzman-ajan-onerileri.md) bölüm 13 (`root-zone-v1`; kalibre edilmedi, insan ziraat mühendisi onaylamadı; 13.11'deki bahçe sahibi kararları 13.6'nın üstündedir) ve tür bazındaki sürümü 13.13 (`root-zone-v2`, 6 Aralık 2026; geçerli metinler 13.13.8'in sonundaki listedir). Yalnız ağaç karnesinde ve uzmanın ağaç incelemesindeki 3D'de; dünyanın tek ağaç kipinde (§11) yok. Yeni tablo, RPC, migration ya da yetki kuralı yok.

### 13.1 Davranış

- **Zemin yüzeyi (`ground-surface-v1`, her zaman açık):** ağacın bloğundaki bağlam noktalarından (ağacın kendi noktaları girmez) gövde merkezli 0,25 m'lik ızgara; hücre yüksekliği noktaların 20. yüzdeliği (ot ve taş tepeleri girmez), rengi ortalamaları (doğrusal uzayda). Boş hücreler en yakın 8 dolu hücreden ters uzaklık ağırlığıyla doldurulur ve %70 parlaklıkta çizilir; 3'ten az dolu hücre varsa yüzey gövde dibinden geçen yatay düzlemdir (nötr toprak rengi). Yarıçap `max(bağlam yarıçapı, R1 + 0,5 m)`; kök bölgesi çizilmiyorsa bağlam yarıçapı (dosyanın `context_radius_m`'si, yoksa tek ağaç kipinin kuralı). Yüzey ışıksızdır, köşe renkleriyle, gerçek yüzeyin 2 cm altında çizilir (bağlam noktaları üstünde ot gibi durur) ve dış 0,5 m'de solar. Kesit açıkken kesit dışındaki noktalar gibi %8'e iner. Toprak açıkken bloğun üstünde pürüzsüz çizilir (renk 0,6 m çevresinde ortalanır, büyük ölçüde soldurulur ve toprak rengine çekilir; benek yok), bağlam noktalarının hepsi gizlenir ve bloğun dışında zemin çizilmez (13.12). Zemin ağı, bloğun üstü ve kesik yüzleri, kök bölgesinin derinlikleri, taç kenarı kesikleri ve sözcüklerin noktaları hep aynı, 2 cm aşağıdaki çizilen yüzeyi referans alır.
- **Düğme:** "Toprak ve kök bölgesi (şematik)", gerçek düğme, `aria-pressed`, varsayılan kapalı. Ziyaret değişince durumu korunur; ağaç değişince sıfırlanır (görüntüleyici ağaca göre anahtarlı). Tam ekranda da görünür.
- **Toprak bloğu (düğme açıkken):** yüzeyin kenarından (eğimi izleyerek) gövde dibinin zemininin altına inen dikey duvar; derinliği kök bölgesi çizilirken `D2 + 0,6 m`, en az 1,2 m, çizilmezse 2,5 m (13.12); yatay yarıçapı kök bölgesi çizilirken `R1 + 0,6 m` (çizilmezse zemin yüzeyininki); tek renk, açık ve sıcak toprak kahvesi (`#8b6a4b`, krem kökler seçilsin diye), ışıksız, aşağı doğru hafif koyulaşır; üst yarı tam, alt yarı doğrusal olarak saydamlaşır, alt kenar ve alt yüz yoktur (13.11/4). Kameraya bakan çeyrek kesiktir: kesik gövde ekseninde birleşen iki dikey yüzle (üstleri o doğrultudaki yüzey profilini izler) bloğun rengiyle doludur; kesik çeyrekte zemin yüzeyi ve bağlam noktaları çizilmez. Kesik kamerayla (dönüşte de) döner. Köşede "Toprak görseldir."
- **Kök bölgesi (`root-zone-v2`):** üst katman (yarıçap `R1`, her noktada ölçülmüş yüzeyden `D1` aşağı, alt kenarı `D1 / 2` ile yuvarlatılmış) ve gövde dibinin zeminine oturan dikey yarım elipsoit derin katman (`R2`, `D2`; yalnız `D1`'in altında). Sayılar 13.2 ve 13.3'ten: taç çapı (0,3–12 m), yoksa boy (0,5–10 m, katsayı 1,0), o da yoksa çizilmez; ziyaretin `lidar_crown`'u yoksa aynı ağacın o ziyaretten önceki 18 ay içindeki en yeni ölçüsü (aynı görünürlük; adaylarda yapraklı dönem önce, sonra geçerli taç çapı olan en yeni, yoksa geçerli boyu olan en yeni). **Kış ziyareti** (metodoloji §2: Kasım–Mart, ziyaretin ayından) kendi tacını değil, 18 ay içinde aynı ağacın yapraklı dönem tacı varsa onu kullanır (yapraksız tarama tacı dar ölçer; hat kış taramasından da taç yükler); yoksa kendi tacını. Bu kural yalnız kök bölgesi içindir; ölçü çizgileri (toprak kapalıyken) her zaman ziyaretin kendi tacını gösterir. Yayımlanmış genel sınıf Kuru ya da Yok ise çizilmez. **Tür (13.13):** ağacın etkin türü (`tree.species`, yoksa parselin türü, o da yoksa Antep fıstığı) 13.13.3'teki satırı seçer: taç ölçeği (`full_size_crown_m`), kıraç ve sulu katsayılar, türün `R1`, `R2` ve `D2` üst sınırları; tabloda olmayan her kod `diger` (genel meyve ağacı) satırını kullanır. Sulama satırı parselin `irrigation`'ından; bilinmiyorsa (ya da boşsa) türün `unknown_irrigation_as`'ı (fıstık, zeytin, kayısı, badem kıraç; ötekiler sulu). Antep fıstığı v1'in sayılarıyla birebir aynıdır; v1'in genel sınırlarını (R1 6, R2 4, D2 2 m) yalnız ceviz aşar (R1 8, R2 5, D2 2,5 m; en büyük cevizde blok yarıçapı 8,6 m, derinliği 3,1 m; kamera bloğu aynı kuralla çerçeveler). **Kesit olarak çizilir (13.12):** hacim değil, bloğun iki kesik yüzüne boyanmış kesit (r yüz boyunca gövdeden uzaklık, d yerel yüzeyin altındaki derinlik; derin katman gövdedeki zeminden). Dolgu ince, dalgalı, dallanan ve ucu incelen kök çizgileridir (gölgelendiricide gürültüden, belirleyici, doku dosyası yok): üst katmanda yoğun ve çoğunlukla yana, derin katmanda üst banttan seyrek ama açıkça görünür, kalın (ekranda en az ~1,2 px), uzun ve aşağı doğru, birkaç kısa yan dallı; çizgiler parlak krem (`#fffaf0`), araları kırık beyazla (`#f1ead8`) örtücülüğün %22'siyle hafifçe boyanır; kesik yüzlerin toprağı duvarlardan biraz koyudur (×0,86), bloğun solan alt yarısında çizgiler kendi renginde kalır. Üst katman en çok %85, derin katman en çok %80 örtücülük, dış %15'te yatayda ve derinlikte solar; kontur, ızgara, sayı yok, renk kiplerinden etkilenmez.
- **Taç kenarı (ölçüldü):** kök bölgesi taç çapından çizildiyse (boydan değil) ölçülmüş taç yarıçapında zeminde kesikli sarı çember (kesik çeyrekte yok) ve her kesik yüzde zeminden `D1` derinliğine inen kesikli sarı dikey çizgi; kesikler düz şeritlerdir (GL çizgisi bir piksel kalır); çemberin kesik çeyreğin kenarına taşan kesikleri kenarda kırpılır. Yedek taçtan (kış ziyareti) çizilen kök bölgesinde kesikler de o taçtır.
- **Tacın ölçü çizgileri toprak açıkken gizlenir (13.12):** boy çizgisi, düz taç çapı halkası, kesikli taç tabanı ve altlarındaki "Sarı çizgiler bu denetimin LiDAR ölçüleridir…" cümlesi; toprak kapanınca geri gelir. (Yandan bakışta halka kenarından yersiz bir yatay çizgi gibi görünüyordu; kışın da kök bölgesinin yedek tacından farklı bir taç gösterebiliyordu.)
- **Sahnedeki sözcükler:** "Emici kökler" (bir yüzde üst bantta, yaklaşık `r = 0,7·R1`, `d = D1/2`, ortalı), "Taç kenarı" (öbür yüzde kesikli dikey çizginin üst ucunun hemen dışında, bloğun dış kenarına doğru, `r = taç yarıçapı + 0,08 m`; çizginin üstünde değil; yalnız çizgi varken) ve "Seyrek derin kökler" (öbür yüzde derin katmanın yanında, `r = R2 + 0,1 m`, `D1` ile `D2`'nin ortasındaki derinlikte; haptan derin çizgilere 1 piksellik, %70 beyaz kısa bir gösterge çizgisi, o derinlikte derin katmanın tam çizildiği kısmın ortasında biter). Yanındaki hapın iç kenarı noktadan 6 px dış kenar yönündedir. Tuval 480 pikselden darsa yalnız "Emici kökler", 11 px yazı ve dar iç boşlukla; ötekileri alttaki açıklama taşır. Koyu hap içinde beyaz yazı, 3D noktaya bağlı, her karede yeniden konumlanır (boyutları metin ya da boyut değişince bir kez ölçülür); nokta ekran dışındaysa, yüz kameraya yeterince dönük değilse (yüz normaliyle kameraya doğrultu arasındaki kosinüs 0,3'ün altında, ör. yukarıdan bakış) ya da başka bir etiketin üstüne binecekse gizlenir. `aria-hidden`; sayı yok.
- **Mesaj ve açıklama** (toprak açıkken ve kök bölgesi çizilmişken denetimlerin altında): "Ağacı besleyen ince köklerin çoğu taç kenarının altında ve toprağın üst kısmındadır; gövde dibinde değil." ve iki madde: krem kök dokusu örneği "Kök bölgesi (şematik, ölçülmedi)", kesikli sarı örnek "Taç kenarı (ölçüldü)" (ikincisi yalnız sarı çizgi varken; taç başka ziyaretin ölçüsündense "Taç kenarı (<tarih> taramasında ölçüldü)", tarih etiketteki ekle aynı biçimde).
- **Etiket** (tuvalin sol üstünde, sabit, `aria-live="polite"`): "Kök bölgesi · şematik, ölçülmedi" / "root-zone-v2 · <tür adı>" (`SPECIES_NAMES`; `diger` ve tanınmayan kodda "root-zone-v2 · genel meyve ağacı") ve koşula göre "· taç ölçüsü yok, ağacın boyundan çizildi", "· taç ölçüsü <tarih> taramasından" (yalnız başka ziyaretin taç çapından çizilince; başka ziyaretin boyundan çizilince yalnız boy eki), "· sulama bilinmiyor". Canlı bölge ziyaret değişirken de yerinde kalır; metin değişmezse yeniden okunmaz. Çizilmiyorsa yerine "Bu ağacın taç ölçüsü yok; kök bölgesi çizilmedi." ya da "Bu ziyarette ağaç kuru ya da yok olarak sınıflandı; kök bölgesi çizilmedi."; toprak bloğu yine çizilir.
- **"Bu nedir?"** (düğme açıkken denetimlerin altında açılır metin; kök bölgesi çizilmese de türe göre): 13.13.8'deki açıklama (fıstıkta 13.6'nın metni; öbür 12 türde "<Tür> ağaçlarında"; turunçgil, elma ve kirazda yaygın anaç cümlesi, elma ve kirazda bodur ekiyle; ceviz, badem ve kayısıda "aşılıysa" cümlesi; `diger` ve tanınmayan kodda genel metin) ve çizimin sulama satırına göre "Genel bilgi" notu: taban metin (fıstıkta kendi iki notu, öbür türlerde ortak kıraç ve sulu metin; kıraçta "dalların uçlarının altına denk gelen geniş bir halka"), en çok bir ek cümle (sırayla: karışık bahçe ve kıraç parsel; kıraç kayıtlı turunçgil parseli; tür eki: genel, ceviz, kıraç satırında incir, sulu satırında turunçgil) ve kapanış "Ne ve ne kadar verileceğine bir ziraat mühendisine ya da ilçe tarım müdürlüğüne danışın." Çizim açıkken ziyaret değişince çizilen şekil değişirse o değişimde: "Şekil taç ölçüsüyle birlikte değişir; köklerin değiştiğini göstermez."; bir sonraki ziyaret değişiminde ya da düğme kapanınca kalkar.
- **Kamera:** düğme açılınca bir kez, 0,6 sn'de, 20° yükseklikten yandan bakışa geçer (bloğun üstündeki taç kenarı çemberi elips olarak okunur); hedef gövde ekseninde, ağacın tepesiyle bloğun üst %80'inin ortasına iner (kaydırılmış hedef eksene döner; kısa ağaçta hedef ağacın kutusunun içinde tutulur ve çerçeve o kadar genişler, böylece toprak kapanınca ilk sürükleme kamerayı oynatmaz), uzaklık ağacı ve bloğu birlikte çerçeveler (yakından da uzaktan da aynı çerçeve); yatay yön korunur, dönüş sürer. Az hareket tercihinde anında. Kapanınca dokunulmaz (uzaklaşma sınırı kameranın o anki uzaklığının altına inmez, yakınlaştıkça iner). Uzaklaşma sınırı blok açıkken bloğu da kapsar ve geri çekilmenin bittiği yerden hesaplanır (canlandırma sürerken ilk sürükleme kamerayı içeri çekmez); blok açıkken ziyaret değişince yeni ağaç bloğuyla birlikte anında çerçevelenir. Zeminin 0,2 m altı sınırı aynı.
- Kök bölgesi hiçbir yerde saklanmaz, dışa aktarılmaz, rapora girmez (13.8/1); yalnız istemcide çizilir. 13.7'deki söylemler hiçbir metinde yok.

### 13.2 Kod

| Dosya | Görevi |
| --- | --- |
| `apps/web/src/lib/world/ground-surface.ts` | Saf: ızgara, 20. yüzdelik, renk ortalaması, ters uzaklık ağırlıklı doldurma ve işareti, yatay düzlem, yarıçap kuralı, `heightAt` (çift doğrusal), köşe rengi ve kenar sönmesi |
| `apps/web/src/lib/world/root-zone.ts` | Saf: `ROOT_ZONE_METHOD = "root-zone-v2"`, 13.13.3'ün tür tablosu (`SPECIES_PARAMS`), tür çözümü (`rootZoneSpecies`: null fıstık, tanınmayan `diger`) ve sulama satırı (`irrigationRow`), 13.2–13.3 alt sınırları ve blok derinliği, `rootZone`, 18 ay için takvim ayı |
| `apps/web/src/lib/world/root-zone-text.ts` | Saf: etiketin ikinci satırı (tür ve ekler), "Bu nedir?" paragrafları ve anaç cümlesi, pratik notun tabanı, tek eki (13.13.8 sırası) ve kapanışı |
| `apps/web/src/lib/world/root-zone-display.ts` | Saf, gösterim (13.12): örtücülük sabitleri (%85, %60, kenar %15, alt boya %22), iki katmanın örtücülük kuralı ve kök dokusuyla birleşimi (gölgelendiricinin aynısı), blok yarıçapı `R1 + 0,6`, blok derinliği `D2 + 0,6` (en az 1,2; çizilmezse 2,5), taç kenarı yarıçapı (yalnız taç kaynağında), sahnedeki sözcüklerin noktaları ve gösterge çizgisinin ucu, dar görüntüleyici eşiği (480 px) |
| `apps/web/src/lib/world/soil-view.ts` | Saf: kesik çeyrek (`cutQuarter`, `inCutQuarter`), bloğun derinlikle sönmesi, kameranın 20°'ye inip gövde eksenine bakarak ağacı ve bloğu çerçevelemesi (hedef izin verilen kutuda), taç kenarı kesiklerinin kesik çeyrekte kırpılması (`clipDashOutsideCut`) |
| `apps/web/src/lib/portal/tree-3d.ts`, `tree-3d-data.ts` | Ziyaret başına yayımlanmış genel sınıf (yapay zekâ satırı değil; incelemedeki ziyarette yok), 18 aylık taç geri dönüşü (`crownFallback`), parselin `irrigation`'ı ve türü, ağacın kendi türü (`tree.species`; aynı satır bazlı yetkiyle okunur); `visitRootZone` |
| `apps/web/src/components/portal/tree-viewer-scene.ts` | Zemin ağı (kutupsal ağ, ızgaradan örneklenir; toprak açıkken pürüzsüz renkler), toprak bloğu ve kesik yüzleri, kök bölgesi: bloğun gölgelendiricisinde kesik yüzlere boyanan kesit ve gürültüden kök çizgileri, taç kenarı kesikleri, sahnedeki sözcüklerin yerleşimi, geri çekilme, temizlik |
| `apps/web/src/components/portal/tree-viewer.tsx` | Düğme, etiket, sahnedeki sözcükler, "Toprak görseldir.", mesaj ve açıklama, "Bu nedir?", şekil değişimi notu; metinler `t.tree3d.rootZone` (anahtarlar 13.13.8'deki adlarla) |

### 13.3 Test

- Birim: `ground-surface.test.ts` (düz ve eğimli zemin, 20. yüzdelik ot tepesini atar, boş hücre ara değeri ve işareti, %70, 3'ten az hücrede yatay düzlem, yarıçap kuralı, `heightAt`, kenar), `root-zone.test.ts` (13.2'nin beş örnek satırı 0,01 m içinde, türsüz girdi fıstıktır; tablo bir ondalığa yuvarlar, genç ağacın `R1`'i 1,875; sınırlar, boydan geri dönüş, aralık dışı ölçü, Kuru/Yok, fıstıkta `unknown` = kıraç ve işareti; 13.13: 14 kodun ve tanınmayan kodun çözümü, 13.13.3 tablosu sütun sütun, her türde `unknown_irrigation_as`, 13.13.6'nın bütün satırları iki ondalık içinde, türlerin kendi sınırları, v1 sınırlarını yalnız cevizin aşması, 13.13.7), `root-zone-display.test.ts` (%85 ve %60 üst sınırları, %15 kenar, biçim kuralı, kök dokusuyla birleşim, blok yarıçapı ve derinliği, taç kenarı yalnız taç kaynağında, sözcüklerin noktaları: üst bantta, derin katmanın yanında ve gösterge çizgisi tam çizilen kısımda, taç kenarının dışında), `soil-view.test.ts` (kesik çeyreğin azimuttan hesabı, sönme, 20° ve çerçeve, gövde eksenine dönen hedef, kısa ağaçta izin verilen kutu, kesiklerin kırpılması, en büyük ceviz ve küçük turunçgilde bloğun kadrajda kalması), `tree-3d.test.ts` (18 aylık geri dönüş: en yeni, sınır günü dahil, sahip incelemedekini görmez, kış ziyareti yapraklı dönem tacını yeğler, çap yoksa boy; yayımlanmış sınıf; `visitRootZone`, `visitCrownDiameter`), `ground-surface.test.ts` (pürüzsüz renk beneği siler), `root-zone-text.test.ts` (etiket ekleri ve her türün etiketi, açıklama ve anaç cümleleri, pratik notun tabanları, ek sırası: karışık bahçe, turunçgil kaydı, genel, ceviz, yalnız kıraçta incir, yalnız suluda turunçgil, en çok bir ek), `tree-viewer-scene.test.ts` (WebGL'siz: ziyaret değişiminde blokla çerçeve ve sınır, blok kapanınca kamera yerinde, canlandırılmış geri çekilmede sınır sonuna göre, kısa ağaçta blok kapanınca sıçrama yok, ölçü çizgileri blok açıkken gizli, dar tuvalde yalnız üst sözcük, sözcük boyutu bir kez ölçülür).
- Tarayıcı: `demo-tour.spec.ts` › "tree card 3D" › "soil block and schematic root zone…": düğme varsayılan kapalı ve 44 px, açınca etiket ve "root-zone-v2 · Antep fıstığı", "Toprak görseldir.", canlı bölge, tuval değişir ve boş değil, mesaj ve iki maddelik açıklama, sahnedeki üç sözcük görünür ve `aria-hidden` içinde, ölçü çizgilerinin açıklaması toprak açıkken yok, kapanınca geri gelir, "Bu nedir?" açılır, demo parselinin sulamasına (sulu) uygun not ve v2 kapanışı, ziyaret değişince açık kalır, tam ekranda düğme ve etiket, kapatınca etiket ve açıklama gider.
- Görsel denetim yalnız yerel ekran görüntüleriyle yapıldı (demo verisi, sulu ve kıraç); insan gözüyle sahipte denenmedi. 13.12 revizyonu demo verisinde (sulu parsel) masaüstü ve telefon genişliğinde, varsayılan görünüşte, 90° döndürülmüş ve yukarıdan bakışta ekran görüntüleriyle denetlendi; inceleme düzeltmeleri (ölçü çizgileri gizli, 20°, blok derinliği, kontrast, sözcük kuralları) aynı yolla, ayrıca bir kış ziyaretinde (yedek taç) denetlendi. `root-zone-v2` demo verisinde, ağacın ve parselin türü yalnız yerelde SQL ile değiştirilerek masaüstü (1440 × 900) ve telefon (390 × 844) genişliğinde denetlendi: değişmemiş fıstık, limon, büyük taçlı ceviz (taç ölçüsü yerelde büyütüldü), `diger` ve kıraç zeytin parselinde fıstık (karışık bahçe notu); görüntüler `claude/screens-kok-turleri` dalında.

