# Geçmişi canlandırma (İP24)

3 Aralık 2026 · Durum: yazılım tamam, görsel denetim ve barındırılan projelerde ilk doldurma bekliyor · Tasarım: [superpowers/specs/2026-12-03-gecmisi-canlandirma-design.md](superpowers/specs/2026-12-03-gecmisi-canlandirma-design.md) · Plan: [superpowers/plans/2026-12-03-gecmisi-canlandirma.md](superpowers/plans/2026-12-03-gecmisi-canlandirma.md)

Sahip, izleyici, demo ziyaretçisi ve personel parsel haritasında bir zaman aralığı seçer (en çok 7 gün) ve o aralığın saatlik havasını arazi üstünde saat saat izler: bir geç don gecesi, sağanaklı bir gün, sıcak bir hafta. Uzman öneride bulunmadan önce sahibin gördüğünü görür. Risk sözü, hasar tahmini ve öneri yoktur; yalnız hava ve arazi.

## 1. Nerede

| Harita | Kim | Düğme |
| --- | --- | --- |
| Sağlık haritası (`/portal/parsel/[id]`, `HealthMap`) | sahip, izleyici, demo ziyaretçisi | Haritanın altında "Geçmişi canlandır" |
| Parsel haritası (`/uzman/parsel/[id]`, `/operasyon/parsel/[id]`, `/ofis/parsel/[id]`, `ParcelExplorer`) | uzman, ops, saha | Haritanın altında "Geçmişi canlandır" |
| 3D dünya (sahip ve demo gezisi, uzman ve ops gezisi, personel dünyası; `WorldView`) | sahip, izleyici, demo ziyaretçisi, uzman, ops, saha | Dünyanın araç çubuğunda "Geçmişi canlandır" (§9, Faz 2) |

Panoramada oynatma bu işin dışındadır. Oynatıcının mantığı haritadan bağımsız `apps/web/src/lib/replay/` modülündedir; 3D dünya aynı kareleri kullanır (§9).

## 2. Oynatıcı

Düğmeye basınca harita altında şerit açılır:

- **Aralık:** başlangıç ve bitiş (`datetime-local`, saat adımlı). Bütün saatler Türkiye saatidir (Europe/Istanbul, UTC+3, yaz saati yok) ve şeritte böyle yazar. Aralık en çok 7 gündür (168 saat); daha uzun seçilirse bitiş kısaltılır ve bu söylenir.
- **Hazır olaylar:** parselin son iki yılının hava geçmişinden (§4). Şerit açılınca en yeni olay seçili gelir; olay yoksa bir hafta önce biten iki gün (ERA5-Land yaklaşık 5 gün gecikir).
- **Oynat, duraklat, hız:** saniyede 1 saat ya da 3 saat. Sona gelince durur; yeniden oynatınca baştan başlar.
- **İmleç:** kaydırıcı (`input type="range"`). Klavyede ← → bir saat, Shift ile bir gün, Home ve End uçlar. Değeri (`aria-valuetext`) imleç anının okumasıdır.
- **Grafik:** sıcaklık çizgisi (eksik saatlerde kırılır), saatlik yağış çubukları, aralık 0 °C'ye değiyorsa kesikli 0 °C çizgisi, yerel gece yarılarında gün çizgileri, oynatma imleci.
- **Okuma:** "4 Nisan 2025 05:00 · −1,8 °C · yağış yok · rüzgâr KB 2 m/sn". Ekran okuyucu durunca okumayı imlecin `aria-valuetext`'inden duyar; `aria-live="polite"` bölgesi yalnız oynatırken ve en çok saniyede bir konuşur (iki kez duyurulmaz).
- **Odak:** şerit açılınca odak başlığına ("Geçmişi canlandır") gider, kapanınca "Geçmişi canlandır" düğmesine döner.
- **Yükleniyor:** yeni bir aralık okunurken eski grafik kalır ve üstünde küçük bir "yükleniyor…" yazar.
- **Az hareket tercihi** (`prefers-reduced-motion`): oynatma kendiliğinden başlamaz, imleç elle sürülür; damlalar hareketsiz yol çizgileridir.
- **Veri yoksa:** "Bu tarihler için saatlik hava verisi henüz yok." Okuma hatasında ayrı bir ileti.

## 3. Haritada her saat

| Katman | Ne | Kaynak |
| --- | --- | --- |
| Işık | Kot alanından tepe gölgesi (hillshade), o saatin güneşiyle ve **düz zemine göre**: her hücre düz zeminin aldığı ışıktan ne kadar az alıyorsa o kadar koyu (`gölge = SHADOW_ALPHA × [1 − aydınlanma / sin(güneş yüksekliği)]`, 0–1 arası). Düz zemin ve güneşe dönük yamaç açık, öteki yamaç koyu; alçak güneş geceye benzemez, kabartma sabah ve akşam en iyi görünür. Güneş ufkun altına inince gölge çizilmez (en düşük 2°'lik güneşle hesaplanır). Koyu mavi-gri (18, 26, 46), yamaç gölgesi en çok %45 opaklık. Kabartma 2 kat abartılır | `flow-v2` alanının `elev`'i; güneş NOAA formülüyle (`lib/replay/sun.ts`) |
| Gece | Bütün harita görünümünün üstünde tek renk, eşit bir ton (parselin kutusunda değil): gündüz sıfır; güneş −2°'nin altına inince başlar, −6°'de (sivil alacakaranlığın sonu) yarı, −10° ve altında tam: %42 opaklık, aynı koyu mavi-gri. Kot gerektirmez ve kot sızdırmaz; arazi satırı olmayan sahip dahil herkeste oynar. Altlık ve arazinin üstünde, sınır ve ağaçların altındadır | güneş yüksekliği |
| Yağmur | Saatin yağışı damla sayısını ve hızını sürer: < 0,1 mm yok; 0,1–2 mm az (400 damla, 0,7 hız); 2–10 mm orta (1200, 1,2); > 10 mm yoğun (2500, 1,8). Damlalar su yolu alanının yönünde akar (Faz 2 damlaları, `startFlow`). Canlandırma açıkken haritanın tek damla tuvali budur: Su yolu katmanı açık olsa da onun damlaları durur (kuru saatte damla akmaz), canlandırma kapanınca geri gelir | `precip_mm`, akış alanının `dir`, `speed` |
| Don | Hava 0 °C'nin altındaysa parselin üstünde açık mavi-beyaz ton (`rgb(225, 240, 255)`): %22; −2 °C ve altında %38. Söz yok, yalnız ton | `t_c`; sınır, yoksa alanın karesi |
| Rüzgâr | Sol üst köşede yön oku (rüzgârın gittiği yön) ve "KB 2 m/sn" (geldiği yön, 8 yön, Türkçe kısaltma: K, KD, D, GD, G, GB, B, KB); hız yuvarlanınca 0 ise ok yok, okumayla aynı "sakin" | `wind_u_ms`, `wind_v_ms` (10 m) |

**Sahip kapısı (Faz 2):** Sahibin arazi satırı yoksa `ownerTerrainField` kot ve eğimi çıkarır; o zaman sahipte ışık katmanı kapalıdır ve göstergede yazmaz. Gece tonu, yağmur, don ve rüzgâr oynar. Akış alanı hiç yoksa damla yoktur ve göstergede yağmur satırı yazmaz; don tonu sınırla çizilir.

**Gösterge ve dürüstlük notu:** her zaman "ERA5-Land saatlik hava verisi (Copernicus), yaklaşık 9 km'lik hücre ortalaması; bahçenizde ölçülmedi." (personelde yansız: "bahçede ölçülmedi"; giriş metninde de "bahçenizin" yerine "bahçenin") (sentetik kaynakta "Sentetik deneme verisi; gerçek hava değildir."); don tonunun yanında "Hava sıcaklığı; yaprak ve çiçekteki sıcaklık farklı olabilir."; aralıkta ön veri varsa ayrıca söylenir.

## 4. Olay önerileri (`replay-v1`)

`public.parcel_weather_events(p_parcel_id)` parselin hücresinin geçerli saatlik satırlarından hesaplar:

| Tür | Kural | Tepe değeri |
| --- | --- | --- |
| Geç don (`late_frost`) | 15 Mart – 15 Mayıs (`weather-v1` `late_frost_window`) arasında saatlik en düşük ≤ 0 °C (`frost_day_tmin_c`) olan yerel günler | en düşük °C ve saati |
| Sağanak (`downpour`) | Günlük yağış ≥ 20 mm (`replay_params.downpour_day_mm`); bir yerel günün yağışı, o günün içinde biten saatlerin yağışıdır | o günün mm'si, en yağışlı saat |
| Sıcak gün (`hot`) | Saatlik en yüksek ≥ 38 °C (`hot_day_tmax_c`) | en yüksek °C ve saati |

Aynı türün ardışık günleri tek olaydır ("sıcak bir hafta"); tepe değeri ve saati olayın en uç saatidir. Son iki yıl (bugünden geriye), en yeniden eskiye, en çok 12 öneri. Öneriye basınca açılan aralık: geç donda önceki akşam 18:00'den son günün 12:00'sine, sağanakta günlerin tamamı (gece yarısında biten saat dahil), sıcakta 06:00'dan 22:00'ye; 7 günü aşarsa tepe saati içeride kalacak biçimde kısaltılır. İmleç tepe saatinde başlar.

## 5. Veri

Saatlik satırlar `public.weather_hourly`'dedir (sütunlar, yük biçimi ve okuyucular: [veri-modeli.md](veri-modeli.md) "Saatlik hava (İP24)"). Kısaca:

- Hat, günlük satırları üretirken çektiği saatlik veriyi artık yazar: `weather update` getirdiği günlerin saatlerini son iki yıl içinde `private.record_weather_hourly` ile ekler.
- Henüz hiç saatlik satırı olmayan hücre (yeni bir hücredeki yeni parsel ya da İP24'ten önceki hücre) kendiliğinden yetişir: `weather update` o hücrenin saatlerini iki yıllık pencerenin başından alır (günlük satırlar için yalnız yaklaşık 14 ay çekilse de). Bu okuma ERA5-Land önbelleğinden ay ay geçer ve CDS istek bütçesine (`--max-requests`) uyar; bütçe biterse o hücrenin saatleri o çalıştırmada yazılmaz (günlükler yazılır), hücre "saatsiz" kalır ve sonraki çalıştırma önbelleğe alınmış aylardan devam eder.
- Proje başına ilk doldurma yine bir kez yararlıdır (bütün hücreleri tek seferde, ay ay işlemle): `orchados-pipeline weather backfill-hourly --target remote --source era5_land --since 2025-01-01` (ay ay, her ay ayrı işlem; CDS istek bütçesi bitince kalınan aydan devam). İş akışı: `weather-data`, elle `action=backfill-hourly`.
- Okuma `public.parcel_weather_hourly(p_parcel_id, p_from, p_to)`: en çok 7 gün, `parcel_weather_summary`'nin erişim kuralı (parseli okuyabilen herkes, demo dahil), kaynak önceliği `era5_land`, yoksa `synthetic`.
- Hücre başına yılda yaklaşık 9–10 bin satır (8 760 saat; son günlerin ön verisi ve sonra gelen kesin verisi aynı saat için iki satırdır). İki yıldan eski satırları silen iş yok (saklama kuralı ve politikası açık iş, §8).
- Demo: demo veri sürümü 12, demo hücresinin 2024-10-01 – 2026-07-20 saatleri (`synthetic`, demo yükleyicisi). Demoda Mart 2026'daki geç don geceleri ve 2025, 2026 yazlarının sıcak günleri öneri olarak çıkar.

## 6. Kod

| Yer | Ne |
| --- | --- |
| `supabase/migrations/20261207100000_weather_hourly.sql` | Tablo, `private.record_weather_hourly`, `private.replay_params`, `parcel_weather_hourly`, `parcel_weather_events`; pgTAP `supabase/tests/95_weather_hourly.test.sql` |
| `services/pipeline/src/orchados_pipeline/weather/hourly.py` | Sütunlu bloklar, iki yıllık pencere, aylara bölme; `update.py` (`update`, `backfill_hourly`), `cli.py` (`backfill-hourly`), `db.py` (iki yazma fonksiyonu tek işlemde) |
| `apps/web/src/lib/replay/` | `time.ts` (yerel saat), `sun.ts` (NOAA), `weather.ts` (yağış sınıfı, don, rüzgâr), `light.ts` (tepe gölgesi), `timeline.ts` (aralık, klavye, olay aralığı), `frame.ts` (bir saatin karesi), `chart.ts`, `format.ts`, `data.ts` |
| `apps/web/src/components/replay/` | `replay-bar.tsx` (şerit), `replay-layers.tsx` (harita katmanları, rüzgâr rozeti) |
| `apps/web/src/components/portal/flow-particles.tsx` | `startFlow`'un `count` ve `speed` seçenekleri |
| `apps/web/src/lib/world/replay-3d.ts` | 3D dünyada bir saatin görünüşü (§9): gökyüzü, nokta ışığı, zemin normali, don, salınım, yağmur ve yüzey suyu, kare bütçesi |
| `apps/web/src/components/portal/world-replay.tsx`, `world-scene.ts` (`setReplay`), `world-view.tsx` | Dünyadaki düğme, şerit, rüzgâr rozeti; gölgelendirici uniform'ları, yağmur ve yüzey suyu katmanları |

## 7. İlişkiler

- [arazi-katmani.md](arazi-katmani.md) §5, §9a: kot alanı ve damlalar buradan.
- [calisma-takvimi.md](calisma-takvimi.md): çalışma takvimi ileriye (tahmin, MET Norway) bakar; geçmişi canlandırma geriye (yeniden analiz, ERA5-Land). İkisi ayrı tablolardadır ve birbirini beslemez.
- [veri-modeli.md](veri-modeli.md) "Hava verisi (İP19)": günlük satırlar, hücreler ve kaynak kuralları aynıdır.

## 8. Açık işler

- Gerçek ve demo parselde görsel denetim: gece koyuluğu, kırağı tonunun saydamlığı, damla yoğunluğu, telefon genişliği.
- Barındırılan projelerde ilk doldurma (`backfill-hourly`) ve günlük işin saatleri yazdığının denetimi.
- İki yıldan eski saatlik satırların silinmesi ya da anonimleştirilmesi (hava verisi kişisel veri değildir; yine de saklama politikasına bir satır).
- Panoramada oynatma.
- 3D dünyada görsel denetim (§9): orta sınıf bir telefonda kare hızı, gece ve şafak renkleri, don tonunun gücü, yağmur yoğunluğu, gerçek bulutta seyrek zeminde yüzey suyu.
- 3D dünyada yüzey suyu 2 m'lik yürüme ızgarasında akar; karık, çanak ve set ölçeğindeki akışı gösteremez, yalnız arazinin genel eğimini izler.

## 9. 3D dünyada (Faz 2)

Tasarım: [superpowers/specs/2026-12-03-gecmis-3d-design.md](superpowers/specs/2026-12-03-gecmis-3d-design.md) · Plan: [superpowers/plans/2026-12-03-gecmis-3d.md](superpowers/plans/2026-12-03-gecmis-3d.md)

Aynı oynatıcı LiDAR bulutunun içinde de çalışır. Sahip, demo ziyaretçisi, uzman ve ops bir geç don gecesini ya da bir sağanağı bahçenin içinden izler.

- **Nerede:** 3D dünyanın araç çubuğunda "Geçmişi canlandır" düğmesi. Sahip ve demo gezisi, uzman ve ops gezisi ve ağaç incelemesindeki personel dünyası; hepsi aynı `WorldView`'dır. Sahipte ve demoda sahip metni ("bahçenizin"), personelde yansız metin.
- **Şerit:** haritadakinin aynısı (`ReplayBar`, `view="world"`): aralık, hazır olaylar, oynat ve duraklat, hız, grafik, klavyeyle imleç, okuma, notlar. Dünyanın altına yerleşir (en çok yüksekliğin %42'si, kendi içinde kayar; tam ekranda da). Dünyanın alt köşeleri (ağaç paneli, yön düğmeleri) şeridin üstüne çıkar; nasıl gezinileceği açıklaması şerit açıkken gizlenir. Ot katmanı da (bir tahmin; göstergesi ve "sentetik, tahmin" notu şeride yer açar, kareler gece de tam parlak kalırdı) şerit açıkken gizlenir ve anahtarı kilitlenir; kapanınca önceki haline döner. Başlıktaki "Küçült" şeridi oynat ve duraklat düğmesine, hıza, imlece, değer satırına ve kaynak notuna indirir (aralık, olaylar, grafik ve gösterge gizlenir; oynatma ve saat kesilmez), "Genişlet" geri açar; şerit her açılışta geniştir. Rüzgâr rozeti şeridin sağ üst köşesindedir. Escape önce seçili ağacı, sonra şeridi, sonra dünyayı kapatır. Odak açılınca şerit başlığına, kapanınca düğmeye gider. Tuval ekran okuyucudan gizlidir (`aria-hidden="true"`; fareyle üstüne gelince çıkan ipucu yoktur); değer satırı ve `aria-live` bölgesi haritadaki gibidir.
- **Güneş:** konumu bulutun orijininden hesaplanır (`sun.ts`).
- **Veri ve erişim:** haritadakiyle aynı okuyucular (`parcel_weather_hourly`, `parcel_weather_events`) ve aynı erişim kuralı. Veritabanı değişmedi.

**Sahne her saatte** (`lib/world/replay-3d.ts` saf işlevleri, `world-scene.ts` gölgelendiricisi):

| Katman | Ne |
| --- | --- |
| Gökyüzü | Arka plan rengi güneş yüksekliğine göre: −12° ve altı koyu lacivert, −4° mor-lacivert, +2° turuncu (şafak ve akşam), +12° açık, +25° ve üstü açık mavi; aralarında doğrusal |
| Nokta ışığı | Genel parlaklık (gece 0,38, gündüz 1) ve ton (gece mavimsi, alçak güneşte sıcak, gündüz nötr). Yön ışığı: `ortam 0,72 + 0,38 × gündüz ağırlığı × max(0, normal · güneş)`. Zemin noktalarında normal yürüme ızgarasından (`groundGrid`, 2 m, merkezi fark), taç noktalarında yukarı. Fotoğraf renkleri çekimin ışığını zaten taşıdığı için yön terimi hafiftir. Gölge düşürme yok |
| Don | Hava 0 °C'nin altında noktalar açık mavi-beyaza (225, 240, 255) karışır: %28; −2 °C ve altında %50. Yerden yüksekliğe göre `1 / (1 + h / 2 m)`: zeminde tam, 2 m'de yarı |
| Yağmur | Kameranın (kuşbakışında önündeki en çok 25 m'lik noktanın) çevresinde 36 × 24 × 36 m'lik kutuda çizgi damlalar; dünyaya bağlı, kamerayla kaymaz. Az, orta, yoğun: 600, 1 500, 3 000 çizgi; 6, 8, 10 m/sn; 0,35, 0,5, 0,7 m; rüzgârla eğilir. Gölgelendiricide düşer |
| Yüzey suyu | Yağışlı saatte zeminde küçük parlak noktalar: 500, 1 200, 2 000; geceleri rengi ve saydamlığı noktalarla birlikte koyulaşır. Bulunulan ya da bakılan yerin 25 m çevresinde doğar, yürüme ızgarasının (hücre merkezleri arasında çift doğrusal örneklenen yükseklik ve eğim) eğim yönünde akar (0,25, 0,4, 0,6 m/sn, eğimle 0,3–1,5 kat), düz yerde durur, 3–6 sn sonra yeniden doğar. Kaynak bahçenin kendi LiDAR zeminidir |
| Rüzgâr | Taç noktaları rüzgârın gittiği yöne salınır: genlik `0,006 × hız (m/sn) × yerden yükseklik (m)`, en çok 0,25 m, 0,6 Hz; gövde dibinde sıfır. Salınım rüzgâr altına doğru sabit bir eğilmenin çevresindedir (genliğin 0,1–1 katı arası), rüzgâra karşı hiç dönmez: sürekli esen rüzgâr tacı bir yana yatırır. Rozet haritadakinin aynısı (yön, hız, "sakin") |

Kış iskeleti, seçili ağaç, kılavuz çizgileri ve etiketler gece de renklerini korur: ölçülmüş sahne değil, üstüne çizilmiş işaretlerdir ve okunur kalmalıdır.

**Kapanınca** gölgelendiricinin oynatma kolu kapanır (`uReplay = 0`, eski yol aynen), arka plan rengi döner, yağmur ve yüzey suyu gizlenir; sahne açılmadan önceki halindedir (tarayıcı testi ekran görüntüsünü karşılaştırır).

**Telefon sınırları:** en çok 3 000 çizgi ve 2 000 parçacık; `devicePixelRatio` en çok 2. Bütçe (`stepBudget`): kare süresinin ortalamasına iki saniyelik pencerenin sonunda bakılır; 40 ms'yi geçerse sayılar yarıya iner (en az dörtte bir). Saniyede 30 kareye kısılmış bir telefon (33 ms; iOS düşük güç kipi, Android tasarruf kipleri) bu yüzden düşmez. Ortalama 5 saniye boyunca 30 ms'nin altında kalırsa bir basamak geri çıkar. 250 ms'den uzun bir ara (sekmeye geri dönüş) kare sayılmaz, ortalama ve pencere baştan başlar; yağmur katmanı ilk kurulunca ya da sayılar değişince de (gölgelendirici derlenir) pencere baştan başlar. Sahne yalnız oynatma bir şeyi hareket ettirirken her karede çizilir; kamera durgunken bu çizimler saniyede en çok 60'tır ve etiketler, pusula ve fare seçimi yeniden hesaplanmaz.

**Az hareket tercihi:** kendiliğinden oynatma yok, yağmur, yüzey suyu ve salınım yok; ışık, ton ve don imleçle değişir. Şerit bunu söyler ve göstergede yağmur ve rüzgâr satırı yazmaz.

**Dürüstlük notları:** haritadakilerin aynısı (ERA5-Land hücre ortalaması, bahçede ölçülmedi; don tonu hava sıcaklığıdır) ve ayrıca: "Sahne bu ziyaretin taramasıdır; o tarihteki bahçenin görüntüsü değildir." Risk sözü yok.

**Testler:** birim `src/lib/world/replay-3d.test.ts` (gece, şafak, gündüz renkleri; yön ışığı; zemin normali, eğim ve çift doğrusal örnekleme; don eşikleri ve yükseklikle azalma; salınım gövde dibinde sıfır, yükseklik ve rüzgârla artar; gölgelendiricideki don, ışık ve salınım sabitlerinin TS işlevleriyle aynılığı; sınıfa göre damla ve parçacık sayıları, telefon sınırı; bütçe: 60 ve 30 karede düşmez, yavaşta yarıya ve dörtte bire iner, sekme dönüşünü saymaz, hızlı dönemden sonra geri çıkar; suyun yokuş aşağı akması; az hareket kipinde damla ve salınım yok); bileşen `src/components/portal/world-replay.test.tsx` (her saatin görünüşü sahneye gider, kapanınca `setReplay(null)`, dünya metinleri ve sahne notu, şerit başlığının odağı haritada kaydırır dünyada kaydırmaz, ot katmanı şerit açıkken gizlenir); tarayıcı `tests/e2e/demo-tour.spec.ts` › "3D world" › "replays past weather in the world…" (düğme, odak, yürüme kipinde ok tuşları imleci oynatır yürüyüşü değil, geç don olayı, rozet, kapatmadan önce sağanak saati ve sonra sahnenin ekran görüntüsünün aynısı, Escape) ve "descends from the map to the 3D world…" (şerit açıkken ot kareleri yok ve anahtar kilitli, kapanınca geri).
