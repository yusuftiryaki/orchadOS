# Geçmişi canlandırma: hava olayını arazi üstünde saat saat oynatmak

3 Aralık 2026 · Durum: tasarım (sahip yetkisiyle ana ajan kararı) · Dayanak: [arazi-katmani.md](../../arazi-katmani.md) §9a ve Faz 2 (Kot, Eğim, Su yolu katmanları), [2026-12-03-uzman-gezi-design.md](2026-12-03-uzman-gezi-design.md), hava verisi ([veri-modeli.md](../../veri-modeli.md) "Hava verisi (İP19)")

## Amaç

Sahip ve uzman bir zaman aralığı seçer ve o aralıktaki hava olayının arazi üstünde nasıl geçtiğini izler. Olay örnekleri: bir geç don gecesi, sağanaklı bir gün, sıcak bir hafta. Sahip kendi bahçesinin geçmişini görür. Uzman öneride bulunmadan önce sahibin gördüğünü görür. Demo ziyaretçisi de demo parselinde dener.

Sahip kararları (3 Aralık 2026):
- Kitle demo ziyaretçisi, sahip ve uzmandır; sunum değildir.
- Zaman aralığı seçilir ve olay arazide izlenir.
- Uzman da geçmişi canlandırabilmelidir.

## Hedefler

1. **Oynatıcı.** Parsel haritasında (sahibin sağlık haritası ve personelin parsel haritası, Faz 2'nin arazi katmanlarının olduğu haritalar) "Geçmişi canlandır" düğmesi. Açılınca harita altında bir zaman şeridi çıkar: başlangıç ve bitiş seçimi (en çok 7 gün), oynat ve duraklat, hız (1 saat/sn, 3 saat/sn), sürüklenebilir oynatma imleci.
2. **Arazide ne değişir** (her saat için):
   - **Işık:** Kot alanından o saatin güneş konumuyla gölgelendirme. Gece koyulaşır, gün doğumu ve batımı yumuşak geçer.
   - **Yağmur:** Saatlik yağış (mm) damla sayısını ve hızını sürer: yağış yoksa damla yok, 0,1–2 mm az, 2–10 mm orta, > 10 mm yoğun. Damlalar Su yolu alanının yönünde akar.
   - **Don:** Sıcaklık 0 °C'nin altındaysa parselin üstüne açık mavi-beyaz kırağı tonu; −2 °C ve altında daha belirgin. Söz yok, yalnız ton.
   - **Rüzgâr:** Köşede yön oku ve hız (m/sn).
3. **Bilgi şeridi.** Zaman şeridinin üstünde küçük bir grafik: sıcaklık çizgisi, yağış çubukları, 0 °C çizgisi. İmleç anındaki değerler yazılı: "4 Nisan 2025 05:00 · −1,8 °C · yağış yok · rüzgâr KB 2 m/sn".
4. **Olay önerileri.** Seçicinin yanında parselin hava geçmişinden çıkarılan hazır olaylar:
   - geç donlar: 15 Mart–15 Mayıs arasında saatlik en düşük ≤ 0 °C olan geceler;
   - sağanaklar: günlük yağış ≥ 20 mm;
   - sıcak günler: en yüksek ≥ 38 °C.

   Son iki yıl, en yeniden eskiye, en çok 12 öneri.
5. **Gösterge ve dürüstlük notu:** "ERA5-Land saatlik hava verisi (Copernicus), yaklaşık 9 km'lik hücre ortalaması; bahçenizde ölçülmedi." Don tonu için ayrıca: "Hava sıcaklığı; yaprak ve çiçekteki sıcaklık farklı olabilir."

## Hedef dışı

- **3D dünyada ve panoramada oynatma.** Sonraki adım. Bu iş haritada çalışır, ama oynatıcı mantığı (zaman, güneş, yağış, don durumu) haritadan bağımsız bir modülde olur ki 3D dünya sonra aynı modülü kullansın.
- **Don hasarı tahmini, risk sözü, öneri:** yok.
- **Yerel mikro iklim düzeltmesi** (kot farkından sıcaklık düzeltmesi): yok.

## Başarısızlık sayılır

- Seçilen aralık için veri yokken boş ya da donmuş bir oynatıcı. Veri yoksa açık bir ileti verilir: "Bu tarihler için saatlik hava verisi henüz yok."
- Sahibin bir saati yanlış günle eşlemesi. Bütün saatler yerel saattir (Europe/Istanbul, UTC+3, yaz saati yok) ve böyle yazılır.

## Yaklaşımlar

1. **Seçilen: saatlik hava satırlarını saklamak ve tarayıcıda oynatmak.**
   - Hat, günlük satırları üretirken zaten saatlik veriyi çekiyor. Bundan sonra saatlik satırları da yazar.
   - Saklanacak dönem: son 2 yıl, bütün etkin parsel hücreleri için. İlk doldurma bir kez, sonra günlük iş ekler.
   - Tarayıcı aralığın saatlerini tek RPC ile alır ve oynatır. Hücre başına yılda yaklaşık 8 760 satır; birkaç hücre için önemsiz.
2. **Elenen: istek anında Copernicus'tan çekmek.** CDS kuyruğu dakikalar ile saatler sürer.
3. **Elenen: yalnız günlük veriyle oynatmak.** Don gecesinin saati, yağmurun ne zaman başladığı görünmez; amaç bu.

## Kararlar

- **Veri:**
  - Migration `20261207100000_weather_hourly`.
  - Tablo `public.weather_hourly`: `weather_cell_id`, `hour_utc` (timestamptz), `t_c`, `dewpoint_c`, `precip_mm`, `wind_u_ms`, `wind_v_ms`, `status` (`preliminary`, `final`), `dataset`, `method_version`, `fetched_at`. Tekil (`weather_cell_id`, `hour_utc`, `method_version`). Ekleme-yalnız; kesin veri geçici satırın yerine yeni satır olarak gelir, okuyucu en yeni `fetched_at`'i alır. Demo kilidi var.
  - Yazma yolu: `private.record_weather` yüküne `hourly[]` eklenir, ya da ayrı `private.record_weather_hourly`; kurucu seçer.
  - Okuma `public.parcel_weather_hourly(p_parcel_id, p_from, p_to)`. `parcel_weather_summary`'nin erişim kuralıyla: parseli okuyabilen herkes, demo dahil. Aralık en çok 7 gün. Kaynak önceliği `era5_land`, yoksa `synthetic`.
  - Olaylar `public.parcel_weather_events(p_parcel_id)`: önerileri günlük ve saatlik satırlardan hesaplar.
- **Hat:**
  - `weather update` saatlik satırları da yazar.
  - `weather backfill-hourly --since 2025-01-01` bir kez çalışır (`weather-data` iş akışına elle tetiklenen seçenek).
  - Sentetik kaynak demo ve testler için saatlik satır üretir; demo hücresi sentetiktir.
- **Web:**
  - Saf modül `lib/replay/`: zaman çizelgesi, yerel saat, güneş konumu (NOAA formülü), yağış sınıfı, don tonu, rüzgâr yönü; testleri birim düzeyinde.
  - Bileşenler:
    - `components/replay/replay-bar.tsx`: zaman şeridi, grafik, olay önerileri;
    - `components/replay/replay-layers.tsx`: harita üstü gölgelendirme, kırağı tonu, rüzgâr oku; Faz 2'nin `terrain-layers` damla tuvaline yoğunluk ve hız verir.
  - Sahip ve personel haritalarına "Geçmişi canlandır" düğmesi.
  - Az hareket tercihinde otomatik oynatma kapalıdır; imleç elle sürülür.
- **Erişilebilirlik:** Oynat ve duraklat düğmeleri, imleç klavyeyle (← → bir saat, Shift ile bir gün). İmleç anındaki değerler `aria-live="polite"` ile okunur, en çok saniyede bir.
- **Dokümanlar:**
  - yeni [gecmisi-canlandirma.md](../../gecmisi-canlandirma.md);
  - [veri-modeli.md](../../veri-modeli.md) hava bölümü;
  - [calisma-takvimi.md](../../calisma-takvimi.md) ilişkisi;
  - [haritalar.md](../../haritalar.md);
  - [kullanim-kilavuzu.md](../../kullanim-kilavuzu.md) sahip ve uzman bölümleri;
  - [plan.md](../../plan.md) yeni İP24 satırı.

## Kurucuya kalanlar

Yazma yolunun biçimi (record_weather'a ek ya da ayrı fonksiyon); grafik bileşeni (mevcut hava grafiği `lib/weather/chart.ts` yeniden kullanılabilir); kırağı tonunun tam rengi ve saydamlığı (tasarım sistemi renk kurallarıyla); gece koyulaşmasının miktarı.
