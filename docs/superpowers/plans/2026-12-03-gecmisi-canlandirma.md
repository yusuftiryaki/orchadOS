# Geçmişi canlandırma (İP24): uygulama planı

3 Aralık 2026 · Tasarım: [../specs/2026-12-03-gecmisi-canlandirma-design.md](../specs/2026-12-03-gecmisi-canlandirma-design.md) · Doküman: [../../gecmisi-canlandirma.md](../../gecmisi-canlandirma.md)

## Kurucu kararları (tasarımın "Kurucuya kalanlar"ı)

- **Yazma yolu ayrı fonksiyon:** `private.record_weather_hourly(p_payload)`. `record_weather` değişmez; yük aynı `cells[]`'i taşıyabilir, saatlik satırlar `hourly[]` içinde **sütunlu bloklar** olarak gelir (bir hücre, bir başlangıç saati, değer dizileri). İki yıllık saatlik veri satır başına nesneyle megabaytlarca olurdu; bloklar küçük ve küme tabanlı SQL ile (unnest) hızlı yazılır.
- **Tekillik:** tasarım (`weather_cell_id`, `hour_utc`, `method_version`) diyor ama aynı zamanda kesin verinin geçici satırın yanına yeni satır olarak gelmesini istiyor; ikisi birlikte olmaz. Anahtar (`weather_cell_id`, `hour_utc`, `method_version`, `fetched_at`) oldu. Geçerli satır `weather_daily` gibi seçilir: önce `final`, sonra en yeni `fetched_at`. Değerleri geçerli satırla aynı olan satır yazılmaz (tekrar yükleme bir şey eklemez).
- **Saat anlamı:** `hour_utc` anındaki sıcaklık, çiğ noktası ve rüzgâr; `precip_mm` `hour_utc`'de **biten** saatin yağışı (ERA5-Land'in damgası, hattın `Hourly.tp_mm`'si).
- **Olaylar saatlik satırlardan:** öneriler oynatılabilecek veriden çıkar; yerel güne toplanır (yağış biten saate göre). Ardışık aynı tür günler tek olayda birleşir (sıcak hafta tek öneri), en çok 7 gün gösterilir.
- **Saklama:** hat yalnız son 2 yılın saatlerini yazar; eski satırları silen iş yok (saklama kuralı, sonra).
- **Grafik:** yeni küçük SVG geometrisi `lib/replay/chart.ts` (`lib/weather/chart.ts` günlük ve uzun dönem için; saatlik 7 günlük şerit ayrı ölçek ister).
- **Kırağı tonu:** `rgb(225, 240, 255)`; −2 °C'nin üstünde %22, −2 °C ve altında %38 saydamlık. **Gece:** güneş ufkun altındayken koyu mavi-gri örtü %40, gün doğumu ve batımında (−6°..+6°) yumuşak geçiş.
- **Gölgelendirme:** kot alanından tepe gölgesi (hillshade), o saatin güneş azimut ve yüksekliğiyle; tuval üstünde, harita görüntüsü kaynağı olarak (her saat yeniden çizilir).
- **Demo:** demo veri sürümü 12; `weather.json`'a A ve B'nin sentetik hücresi için 2024-10-01 – 2026-07-20 saatlik blok eklenir, yükleyici `record_weather_hourly`'yi de çağırır.

## Adımlar

1. Migration `20261207100000_weather_hourly.sql`: tablo, kilitler, `record_weather_hourly`, `parcel_weather_hourly`, `parcel_weather_events`; pgTAP `95_weather_hourly.test.sql`.
2. Hat: `derive.hourly_blocks`, `payload` (`hourly[]`), `db.record` iki fonksiyonu çağırır, `update` son günlerin saatlerini yazar, `backfill-hourly` komutu, iş akışı seçeneği; testler.
3. Demo: sürüm 12, saatlik blok, yükleyici, doğrulama; testler.
4. Web: `lib/replay/` (zaman, yerel saat, güneş, yağış sınıfı, don, rüzgâr, grafik, olay penceresi) ve birim testleri; `components/replay/` (şerit, katmanlar); `startFlow`'a yoğunluk ve hız; sağlık ve parsel haritalarına düğme; i18n metinleri; entegrasyon testi.
5. Dokümanlar: `gecmisi-canlandirma.md`, veri-modeli, haritalar, kullanım kılavuzu, calisma-takvimi, plan.md, CLAUDE.md, demo-turu.
6. Doğrulama: db:reset, db:test, migration sırası, typegen, web lint ve test, hat ruff ve pytest.
