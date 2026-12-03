# Geçmişi canlandırma (İP24)

3 Aralık 2026 · Durum: yazılım tamam, görsel denetim ve barındırılan projelerde ilk doldurma bekliyor · Tasarım: [superpowers/specs/2026-12-03-gecmisi-canlandirma-design.md](superpowers/specs/2026-12-03-gecmisi-canlandirma-design.md) · Plan: [superpowers/plans/2026-12-03-gecmisi-canlandirma.md](superpowers/plans/2026-12-03-gecmisi-canlandirma.md)

Sahip, izleyici, demo ziyaretçisi ve personel parsel haritasında bir zaman aralığı seçer (en çok 7 gün) ve o aralığın saatlik havasını arazi üstünde saat saat izler: bir geç don gecesi, sağanaklı bir gün, sıcak bir hafta. Uzman öneride bulunmadan önce sahibin gördüğünü görür. Risk sözü, hasar tahmini ve öneri yoktur; yalnız hava ve arazi.

## 1. Nerede

| Harita | Kim | Düğme |
| --- | --- | --- |
| Sağlık haritası (`/portal/parsel/[id]`, `HealthMap`) | sahip, izleyici, demo ziyaretçisi | Haritanın altında "Geçmişi canlandır" |
| Parsel haritası (`/uzman/parsel/[id]`, `/operasyon/parsel/[id]`, `/ofis/parsel/[id]`, `ParcelExplorer`) | uzman, ops, saha | Haritanın altında "Geçmişi canlandır" |

3D dünyada ve panoramada oynatma bu işin dışındadır (sonraki adım). Oynatıcının mantığı haritadan bağımsız `apps/web/src/lib/replay/` modülündedir; 3D dünya aynı kareleri kullanabilir.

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

## 7. İlişkiler

- [arazi-katmani.md](arazi-katmani.md) §5, §9a: kot alanı ve damlalar buradan.
- [calisma-takvimi.md](calisma-takvimi.md): çalışma takvimi ileriye (tahmin, MET Norway) bakar; geçmişi canlandırma geriye (yeniden analiz, ERA5-Land). İkisi ayrı tablolardadır ve birbirini beslemez.
- [veri-modeli.md](veri-modeli.md) "Hava verisi (İP19)": günlük satırlar, hücreler ve kaynak kuralları aynıdır.

## 8. Açık işler

- Gerçek ve demo parselde görsel denetim: gece koyuluğu, kırağı tonunun saydamlığı, damla yoğunluğu, telefon genişliği.
- Barındırılan projelerde ilk doldurma (`backfill-hourly`) ve günlük işin saatleri yazdığının denetimi.
- İki yıldan eski saatlik satırların silinmesi ya da anonimleştirilmesi (hava verisi kişisel veri değildir; yine de saklama politikasına bir satır).
- 3D dünyada ve panoramada oynatma (`lib/replay` hazır).
