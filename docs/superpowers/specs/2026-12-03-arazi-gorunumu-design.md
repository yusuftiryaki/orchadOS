# Arazi görünümü: sahip ve uzman için kot, eğim ve su yolu (İP23 Faz 2)

3 Aralık 2026 · Durum: tasarım (sahip yetkisiyle ana ajan kararı) · Dayanak: [arazi-katmani.md](../../arazi-katmani.md), §9a su akışı

## Amaç

Sahip ve uzman, parselin arazisini **görerek** anlasın: nerede yüksek, nerede alçak, nerede dik, suyun nereden gelip nereye gittiği. Bugün sahip yalnız bir metin satırı görüyor; su animasyonu yalnız demo parselinde var. Uzman öneride bulunmak için sahibin gördüğünü görmeli.

Sahip kararları (3 Aralık 2026):
- Arazi bilgisi yalnız metin olarak yetmez; sahibe ve uzmana görsel gösterilir.
- Hedef kitle demo ziyaretçisi, bahçe sahibi ve uzmandır; gerçek parseller dahil.
- Bu, [uzman-ajan-onerileri.md](../../uzman-ajan-onerileri.md) 10.8'deki "akış çizgisi sahibin haritasına çizilmez" önerisini ve su akışının "yalnız demo" kuralını kaldırır.

## Hedefler

1. **Su akışı bütün parsellerde.** Akış alanı bütün etkin parsellerde hesaplanır. Haritadan iniş gerçek parsellerde de akan damlaları gösterir.
2. **Arazi katmanları.** Sahibin sağlık haritasında ve personelin parsel haritasında üç açılır-kapanır katman:
   - **Kot:** renkli yükseklik zemini ve 1 m'lik eş yükselti çizgileri.
   - **Eğim:** `slope_class` sınıflarıyla (düz, hafif eğimli, eğimli, dik) renklendirilmiş zemin.
   - **Su yolu:** birikimi yüksek hücrelerden akış çizgileri ve üstünde akan damlalar (inişteki animasyonun aynısı).
3. **Gösterge:** Her katmanın altında "yükseklik verisinden, ölçüm değil" ve kaynak (GEM-15, GLO-30).

## Hedef dışı

- Çukur, "çevresinden alçak", don riski: yine gösterilmez. Kural 10.8 bu kısımlarıyla geçerli.
- 3D dünyada arazi katmanı: sonraki adım. 3D dünyanın zemini zaten LiDAR'dan.
- Geçmişi canlandırma: ayrı iş, bu katmanların üstüne kurulur.

## Başarısızlık sayılır

- Taç karışması yüzünden demo parseli A'da parselin içinde sahte bir tepe görünmesi. Kot ve eğim zemini 30 m yüzeyden çizilir; 15 m'lik GEM'deki taç kabarması 2×2 ortalamada büyük ölçüde söner. Kalanı göstergede "yaklaşık" diye söylenir.
- Sahibe "risk" çağrışımı yapan renk ya da söz. Renkler nötrdür: kot için toprak tonları, eğim için yeşilden turuncuya; kırmızı yoktur.

## Yaklaşımlar

1. **Seçilen: akış alanını "arazi alanı"na genişletmek (`flow-v2`).** Mevcut 2 km'lik, 30 m'lik ızgaraya iki dizi daha eklenir: kot (dm, alanın en düşük noktasına göre) ve eğim (yüzde × 10). Tarayıcı katmanları bu küçük JSON'dan çizer: kot ve eğim zeminini tuvalde boyar ve MapLibre'ye resim kaynağı olarak verir; eş yükselti çizgilerini marching squares ile kendisi çıkarır; damlalar mevcut `flow-particles` ile akar. Yeni dosya, depolama ya da karo sunucusu gerekmez. Bir parsel için ~60 KB.
2. **Elenen: karo sunucusu (raster karolar).** Daha keskin olurdu ama yeni bir altyapı ister. Veri 30 m olduğu için kazancı yok.
3. **Elenen: 15 m çözünürlük.** Parsel içinde taç karışmasını gösterirdi (demo parseli A).

## Kararlar

- **Veri:** Migration `20261206100000_terrain_field_v2`. `private.flow_field_valid` iki sürümü de kabul eder. `flow-v2` alanında ayrıca:
  - `elev`: tamsayı dm, 0–20000;
  - `elev_min_m`: sayı;
  - `slope`: tamsayı, yüzde × 10, 0–1000.
- **Kayıt ve hedefler:** `record_terrain_flow` ve `terrain_flow_targets` gerçek parselleri yeniden kabul eder: pasif olmayan bütün parseller artı demo org'unun gerçek yerdeki parselleri. Hedef, `flow-v2` satırı eksik olan parseldir.
- **Okuma:** `parcel_flow_field` sürüm parametresi alır (varsayılan en yenisi). Parseli okuyabilen herkese açıktır: sahip, hissedar, demo ziyaretçisi, kurum personeli. Gerçek parselde boş dönme kuralı kalkar. Uydurma yerdeki demo parseli (B) için yine boştur.
- **Hat:** `flow.build_field` sürüm 2'yi üretir. `terrain update` eksik `flow-v2` satırlarını yazar; `flow-v1` satırları kalır.
- **Web:**
  - Paylaşılan katman modülü `lib/terrain/layers.ts`: zemin renklendirme, eş yükselti çizgileri, sınıf renkleri. Testleri saf işlevlerle.
  - Bileşen `components/map/terrain-layers.tsx`: verilen MapLibre haritasına üç katmanı ekler, açıp kapatır, damla tuvalini yönetir.
  - Sahipte sağlık haritasının (`portal-map.tsx` `HealthMap`) katman denetimine, personelde parsel haritasına (`parcel-map.tsx` `ParcelExplorer`) "Kot", "Eğim", "Su yolu" seçenekleri eklenir. Varsayılan kapalı; "Su yolu" açılınca damlalar akar.
  - Az hareket tercihinde damla yerine durağan çizgiler çizilir.
- **Renkler:** Kot sıralı toprak tonu (açık bej → koyu kahve). Eğim dört sınıf: `flat` açık yeşil, `gentle` yeşil, `moderate` sarı-turuncu, `steep` turuncu. Su yolu açık mavi; eşik `acc ≥ 50`. Hepsi %60 saydam. Tasarım sistemi renk denetiminden (`dataviz` kuralları) geçer.
- **Metin:** Katman adları "Kot", "Eğim", "Su yolu". Gösterge: "Yükseklik verisinden çizildi, ölçüm değil. Kaynak: Google GEM-15, Copernicus GLO-30." Kot göstergesi en düşük ve en yüksek değeri m olarak verir; eğim göstergesi sınıf sözlerini yüzde aralıklarıyla verir.
- **Dokümanlar:**
  - [arazi-katmani.md](../../arazi-katmani.md) §5 ve §9a güncellenir (görsel katmanlar, bütün parseller);
  - [uzman-ajan-onerileri.md](../../uzman-ajan-onerileri.md) 10.8'e "Değiştir (işletme, 3 Aralık 2026)" notu eklenir;
  - [haritalar.md](../../haritalar.md) tablosu güncellenir.

## Kurucuya kalanlar

Katman denetiminin yerleşimi (mevcut düğmelerin yanında), eş yükselti aralığının küçük parsellerde 0,5 m'ye inmesi, tuvalin harita resim kaynağına dönüştürülme biçimi.
