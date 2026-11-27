# İP19-C Hava verisi: karne, PDF ve uzman paneli

**Dalga 2.** A (veritabanı) `claude/ip19-weather`'a birleştikten sonra başlar. D (demo verisi) ile paralel.

## Koordinatör notları (27 Kasım 2026)

1. **Taban ve dal:** `origin/claude/ip19-weather`'dan (A birleşmiş) `claude/ip19-c-web` dalını aç. PR'ı **`claude/ip19-weather`'a** aç: `gh api repos/yusuftiryaki/orchadOS/pulls -f title='İP19-C: …' -f head=claude/ip19-c-web -f base=claude/ip19-weather -F body=@<dosya>` (`gh pr` engelli). PR açıklaması Türkçe. **PR birleştirme, `main`'e ya da başka dala gönderme, force-push yok.**
2. **Sözleşme bağlayıcıdır:** [veri-modeli.md](../veri-modeli.md) "Hava verisi (İP19)" (`parcel_weather_summary` anahtarları, `p_as_of` kuralı, dönem tanımı, kaynak atfı) ve [metodoloji.md](../metodoloji.md) 9.1 (kutunun satırları, öncelik, metinler, yuvarlama, alt not). Metinler oradaki örneklerle birebir aynı biçimde üretilir. A'nın PR'ındaki `private.weather_params` anahtar listesine bak.
3. **Soru sorma, karar ver;** kararları PR'da listele. **Son mesaj:** dal, PR adresi, commit'ler, test komutları ve sonuçları, ekran görüntüleri (varsa), sapmalar, takip işleri.

## Sahip olduğun yollar

`apps/web/**` (`apps/web/src/lib/database.types.ts` hariç; A üretti).

## Önce oku

`CLAUDE.md`, `docs/tasarim-sistemi.md`, yukarıdaki iki bölüm, `docs/uzman-ajan-onerileri.md` 8.7. Kod: `apps/web/src/lib/portal/data.ts` (`getParcelReport`), `apps/web/src/app/portal/parsel/[parcelId]/page.tsx`, `apps/web/src/lib/pdf/` (`report-pdf`), `apps/web/src/app/uzman/ziyaret/[sessionId]/` (ziyaret incelemesi ve özet), i18n düzeni (`apps/web/src/lib/i18n/`), demo modu.

## İş

1. **Saf mantık (`apps/web/src/lib/weather/`):** özet tipi; dönemi hesaplayan yardımcı (önceki yayımlanmış ziyaretin günü → bu ziyaretin günü, yoksa 90 gün; ziyaret günü `coalesce((started_at at time zone 'Europe/Istanbul')::date, planned_date)`); `weatherBoxLines(summary, ctx)` → başlık, en fazla 4 satır ve alt not. Kurallar metodoloji 9.1: yağış her zaman; geç don > yaz > kış önceliği, en fazla iki sıcaklık satırı; soğuklama yalnız kış ziyaretlerinde (mevsim metodoloji sürümüne göre `apps/web/src/lib/methodology.ts`), sezon bitmişse kapanış cümlesi; bant ifadeleri; kapsama altında "veri eksik (… gününden …'ının verisi var)"; geçici gün, yükseklik ve kaynak cümleleri; `synthetic` için "Sentetik demo verisi; gerçek hava değildir". Türkçe sayı ve tarih biçimi (−1,5 °C; 1.420 saat; 6 Nisan). Eşikleri `summary.params`'tan oku, kodda sabit yazma. Vitest: metodoloji 9.1 ve uzman-ajan-onerileri 8.7'deki her örnek metin birebir; uç durumlar (veri yok, kapsama düşük, Şubat 29, dönem iki pencereyle kesişiyor).
2. **Sahip karnesi:** parsel sayfasında son yayımlanmış ziyaretin karnesinde "Ziyaretler arası hava" kutusu, ağaç bölümlerinden sonra, sakin bir görünümle (tasarım sistemi). Özet `p_as_of = published_at` ile alınır. Veri hiç yoksa kutu gösterilmez. Telefon görünümü.
3. **PDF raporu:** aynı kutu, aynı metinler.
4. **Uzman paneli:** ziyaret incelemesinde (ya da özet sayfasında) hava paneli: metodoloji 9.1 "Uzman panelinde ek olarak" listesi; günlük grafik `parcel_weather_daily` ile (projede mevcut grafik yaklaşımı yoksa basit SVG; yeni ağır bağımlılık ekleme). Yayımlanmamış ziyarette `p_as_of` boş.
5. **Testler:** birim (Vitest), yerel Supabase'e karşı entegrasyon (`testing.purge_weather` ile temizlik, sentetik hücre ve günlük satırlarla karne ve PDF'te kutunun çıktığı), mümkünse bir Playwright senaryosu (sahip karnesinde kutu).

## Doğrulama

`pnpm web:lint`, `pnpm web:test` (tamamı), `pnpm web:build`; Playwright'ı yalnız eklediğin senaryo için. Yerel veride görmek için B'nin komutu birleşmişse `uv run orchados-pipeline weather update --source synthetic --target local` kullanılabilir; yoksa test yardımcınla sentetik satır ekle.
