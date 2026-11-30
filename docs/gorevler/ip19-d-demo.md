# İP19-D Hava verisi: demo turu verisi

**Dalga 2.** A (veritabanı) ve B (hat) `claude/ip19-weather`'a birleştikten sonra başlar. C (web) ile paralel.

## Koordinatör notları (27 Kasım 2026)

1. **Taban ve dal:** `origin/claude/ip19-weather`'dan `claude/ip19-d-demo` dalını aç. PR'ı **`claude/ip19-weather`'a** aç: `gh api repos/yusuftiryaki/orchadOS/pulls -f title='İP19-D: …' -f head=claude/ip19-d-demo -f base=claude/ip19-weather -F body=@<dosya>` (`gh pr` engelli). PR açıklaması Türkçe. **PR birleştirme, `main`'e ya da başka dala gönderme, force-push yok.**
2. **Soru sorma, karar ver;** kararları PR'da listele. **Son mesaj:** dal, PR adresi, commit'ler, test komutları ve sonuçları, sapmalar, takip işleri.

## Sahip olduğun yollar

`services/pipeline/src/orchados_pipeline/demo/`, `services/pipeline/tests/` altında demo testleri, `supabase/demo/tour/`, `docs/demo-turu.md` (yalnız hava verisi için kısa ek).

## Önce oku

`CLAUDE.md`, `docs/demo-turu.md` (özellikle veri kümesi, yükleyici, sürüm ve doğrulama bölümleri), `docs/veri-modeli.md` "Hava verisi (İP19)", `supabase/demo/tour/README.md`, `services/pipeline/src/orchados_pipeline/weather/` (B'nin `synthetic` kaynağı ve yük biçimi).

## İş

1. Demo veri kümesine demo parsellerinin hücreleri için `synthetic` kaynaklı hava verisi ekle: demo ziyaretlerinin dönemlerini kapsayan günlük satırlar (önceki su yılının 1 Ekim'inden bugüne kadar, demo ziyaret tarihleri yükleme gününe göre kaydırılıyorsa ona göre) ve 1991–2020 normalleri. Örnekler karnede anlamlı bir tablo çizsin: kış ziyaretinde don geceleri ve soğuklama, ilkbaharda bir geç don gecesi, yazda 38 °C üstü günler.
2. Yükleme `private.record_weather` üzerinden, demo SQL'inin geri kalanıyla aynı işlemde; `--reset-local` ve `--demo-only` davranışları korunur. Hava tabloları org'a bağlı olmadığı için "demo org'unu temizle" adımı onları silmez; tekrar yükleme `record_weather`'ın tekrar yazmama kuralına dayanır.
3. `demo verify` hava verisinin varlığını ve demo parselleri için `parcel_weather_summary`'nin kapsamasını denetler. Veri kümesi sürümünü artır (mevcut sürümleme kuralına uy).
4. Testler: derleme ve SQL üretimi birim testleri; yerel Supabase varsa `pnpm db:demo-tour --profile test --reset-local` sonrası doğrulama.

## Doğrulama

`cd services/pipeline && uv run pytest tests/ -k demo`, ardından tamamı; yerelde `pnpm db:reset && pnpm db:demo-tour -- --profile test --reset-local` (komut biçimi README'deki gibi).
