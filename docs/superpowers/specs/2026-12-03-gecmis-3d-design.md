# Geçmişi canlandırma 3D dünyada (İP24 Faz 2)

3 Aralık 2026 · Durum: tasarım (sahip yetkisiyle ana ajan kararı) · Dayanak: [gecmisi-canlandirma.md](../../gecmisi-canlandirma.md) (haritadaki oynatıcı, İP24), [3d-dunya.md](../../3d-dunya.md), [2026-12-03-gecmisi-canlandirma-design.md](2026-12-03-gecmisi-canlandirma-design.md)

## Amaç

Haritadaki "Geçmişi canlandır" bugün yalnız haritada çalışıyor. Sahip, demo ziyaretçisi ve uzman aynı olayı bahçenin içinde, 3D dünyada da izleyebilsin: o gece don nasıldı, o gün yağmur bahçenin içinde nereden aktı, rüzgâr ağaçları nasıl salladı. Sahip kararı (3 Aralık 2026): uzman da geçmişi canlandırabilmeli; 3D dünya sahipte, demoda ve uzman ile ops gezisinde zaten var.

## Hedefler

1. **Düğme ve şerit.** 3D dünyanın araç çubuğunda "Geçmişi canlandır" düğmesi. Açılınca dünyanın altında haritadaki zaman şeridinin aynısı çıkar:
   - aralık seçimi (en çok 7 gün), olay önerileri;
   - oynat, duraklat, hız;
   - sürüklenebilir imleç, grafik, değer satırı, kaynak notları.
2. **Sahne her saatte şöyle değişir:**
   - **Işık:** Gökyüzü ve arka plan rengi güneş yüksekliğine göre değişir: gece koyu lacivert, şafak ve akşam turuncuya çalan, gündüz açık. Bulutun noktalarına genel parlaklık ve renk sıcaklığı uygulanır. Güneş yönüne göre basit bir yön ışığı da eklenir: zemin noktaları için yürüme ızgarasının (`groundGrid`, 2 m) normali, taç noktaları için yukarı bakan normal.
   - **Yağmur:** Kameranın çevresinde gökten düşen çizgi damlalar; sayı ve hız saatlik yağış sınıfından (haritadaki sınıflarla aynı). Yağış varken zeminde yüzey suyu da görünür: yürüme ızgarasının eğimi yönünde akan küçük parlak noktalar. Kaynak bahçenin kendi LiDAR zeminidir, yani santimetre ölçeğindeki sıra arası ve çanak akışı.
   - **Don:** Sıcaklık 0 °C'nin altındayken noktalar açık mavi-beyaza doğru karışır; −2 °C ve altında daha güçlü. Zemine yakın noktalarda daha belirgindir: yerden yüksekliğe göre azalır, 2 m'de yarıya iner.
   - **Rüzgâr:** Taç noktaları rüzgâr yönünde ve hızıyla orantılı hafifçe salınır. Salınım yerden yüksekliğe göre artar, gövde dibinde sıfırdır. Köşede yön ve hız rozeti.
3. **Dürüstlük notları:** Haritadakinin aynısı (ERA5-Land hücre ortalaması, bahçede ölçülmedi; hava sıcaklığı). Ayrıca: "Sahne bu ziyaretin taramasıdır; o tarihteki bahçenin görüntüsü değildir."

## Hedef dışı

- Panoramada oynatma.
- Gerçek fiziksel su simülasyonu; birikme ve derinlik.
- Gölge düşürme (taçların zemine gölgesi). Yalnız yön ışığı var.
- Mevsime göre yaprak durumunu değiştirmek. Sahne seçilen ziyaretin taramasıdır.

## Başarısızlık sayılır

- **Telefonda kare hızının oynatma açıkken belirgin düşmesi.** Hedef orta sınıf telefonda 30 kare/sn. Damla sayısı ve salınım cihaza göre sınırlanır.
- **Oynatma kapanınca sahnenin eski haline dönmemesi.** Renk, ışık ve salınım tam sıfırlanmalı.
- **Az hareket tercihinde damla ya da salınım animasyonu.** Bu durumda yalnız ışık ve ton imleçle değişir, kendiliğinden oynatma yoktur.

## Yaklaşımlar

1. **Seçilen: mevcut nokta gölgelendiricisine uniform eklemek.** Bulut zaten kendi `ShaderMaterial`'ıyla çiziliyor (`world-scene.ts`). Gölgelendiriciye şu uniform'lar eklenir:
   - güneş yönü ve yüksekliği, genel parlaklık ve ton;
   - don karışımı;
   - rüzgâr vektörü ve zaman.

   Salınım ve don, yerden yükseklikle (yürüme ızgarasından) ayarlanır. Yağmur ve yüzey suyu ayrı, küçük bir `THREE.Points` ya da `LineSegments` katmanıdır. Oynatma mantığı mevcut `lib/replay/` modülünden gelir: zaman çizelgesi, güneş, yağış sınıfı, don, rüzgâr, veri okuma. Veri tabanı değişmez.
2. **Elenen: sahneyi ikinci bir render geçişiyle işlemek (post-processing).** Telefonda pahalı ve ışık yönünü noktaya göre veremez.
3. **Elenen: noktalara normal hesaplamak (taç için).** Taç noktalarının normalleri gürültülü. Taç için yukarı bakan normal yeterli bir yaklaşım.

## Kararlar

- **Kod yeri:**
  - saf işlevler `lib/world/replay-3d.ts`: gökyüzü rengi, parlaklık ve ton, don karışımı, salınım genliği, damla sayısı ve hızı, yüzey suyu parçacıkları;
  - bileşen `components/portal/world-replay.tsx`: şerit ve sahne bağlantısı;
  - `world-scene.ts`'e uniform ve yağmur katmanı için küçük bir arayüz: `setReplay(frame | null)`.
- **Şerit:** `components/replay/replay-bar.tsx` yeniden kullanılır. Haritaya özgü bir şey varsa ayrıştırılır; davranışı haritada değişmez.
- **Veri:** `lib/replay/data.ts` ile aynı okuyucular (`parcel_weather_hourly`, `parcel_weather_events`). Erişim kuralı aynı. Uzman ve ops gezisinde personel olarak okunur.
- **Nerede:** Sahip gezisindeki 3D dünya, demo, uzman ve ops gezisi, ağaç incelemesindeki personel dünyası (`staff-world`). Hepsi aynı `WorldView`'ı kullanır.
- **Telefon sınırları:**
  - Damla en çok 3 000, yüzey suyu parçacığı en çok 2 000.
  - `devicePixelRatio` en çok 2.
  - Kare süresi 33 ms'yi geçmeye başlarsa sayılar yarıya iner.
- **Erişilebilirlik:** Haritadaki şeridin kuralları geçerli: klavye, `aria-live`, odak. Tuval `aria-hidden`; değer satırı ekran okuyucuya okunur.
- **Testler:**
  - Birim: `replay-3d.ts`'in bütün işlevleri. Gece, şafak ve gündüz renkleri; don eşikleri; salınım yükseklikle artıyor, gövde dibinde sıfır; damla sayısı sınıfla değişiyor; az hareket kipinde salınım ve damla yok.
  - Bileşen: şerit açılır ve kapanır, kapanınca `setReplay(null)` çağrılır.
  - Tarayıcı (e2e): demo turunda 3D dünyada "Geçmişi canlandır" açılır, bir olay seçilir, imleç ilerletilir, kapatılır.
- **Dokümanlar:**
  - [gecmisi-canlandirma.md](../../gecmisi-canlandirma.md): yeni bölüm "3D dünyada";
  - [3d-dunya.md](../../3d-dunya.md): araç çubuğu ve sahne;
  - [kullanim-kilavuzu.md](../../kullanim-kilavuzu.md): sahip ve uzman;
  - [plan.md](../../plan.md): İP24 satırına "3D dünyada".

## Kurucuya kalanlar

Gölgelendiricideki tam renk eğrileri; yağmur çizgilerinin uzunluğu ve rengi; yüzey suyu parçacıklarının ömrü ve hızı (haritadaki damlalara benzer); salınımın frekansı; şeridin 3D dünyadaki yerleşimi (tam ekran dahil).
