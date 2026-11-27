# İP19-A Hava verisi: veritabanı

**Dalga 1.** B (hat ve iş akışı) ile paralel. C (web) ve D (demo verisi) senin sözleşmene dayanır; genel adları ve imzaları aynen koru.

## Koordinatör notları (27 Kasım 2026)

1. **Taban ve dal:** `origin/claude/ip19-weather`'dan `claude/ip19-a-veri-modeli` dalını aç. PR'ı **`claude/ip19-weather`'a** aç, `main`'e değil: `gh api repos/yusuftiryaki/orchadOS/pulls -f title='İP19-A: …' -f head=claude/ip19-a-veri-modeli -f base=claude/ip19-weather -F body=@<dosya>` (`gh pr` engelli). PR açıklaması Türkçe. **PR birleştirme, `main`'e ya da başka dala gönderme, force-push yok.**
2. **Sözleşme bağlayıcıdır:** [veri-modeli.md](../veri-modeli.md) "Hava verisi (İP19)" bölümündeki tablo, sütun, fonksiyon adları, imzalar ve `parcel_weather_summary` anahtarları. Parametre değerleri [metodoloji.md](../metodoloji.md) 9.1. Sapman gerekirse PR'da açıkça yaz ve veri-modeli.md'deki bölümü aynı PR'da güncelle (bu dokümana yalnız o bölüm için dokunabilirsin).
3. **Soru sorma, karar ver;** kararları PR'da listele. Docker ya da yerel Supabase açılmazsa birim testleri ve lint ile PR'ı aç, CI'ya bırak, PR'da yaz.
4. **Son mesaj:** dal, PR adresi, commit'ler, her test komutu ve geçen/kalan sayıları, sözleşmeden sapmalar, takip işleri.

## Sahip olduğun yollar

`supabase/migrations/` (yeni dosyalar), `supabase/tests/`, `supabase/testing/`, `apps/web/src/lib/database.types.ts` (yalnız `pnpm web:typegen` çıktısı), `docs/veri-modeli.md` "Hava verisi (İP19)" bölümü.

## Önce oku

`CLAUDE.md` (migration kuralları: zaman damgası `20261120100000`'dan sonra, `scripts/check-migration-order.sh origin/main`; demo guard'ları), `docs/veri-modeli.md` "Hava verisi (İP19)" ve "Zamansal durum", `docs/metodoloji.md` 9.1, `docs/demo-turu.md` §6.1–6.2. Örnek kalıplar: `private.forbid_mutation` (`20261018120000_extensions_and_types.sql`), `robot_model` gibi org'suz genel tablo ve okuma politikası (`20261106100100_service_layer.sql`), parsel okuma yetkisi (`authz.user_parcel_ids` ve benzerleri), `supabase/testing/purge.sql`.

## İş

1. **Migration `20261127100000_weather_data.sql`** (aralık `20261127100000`–`20261127109999`):
   - `public.weather_cell`, `public.weather_daily`, `public.weather_normal` (sütunlar ve tekillik sözleşmedeki gibi; makul CHECK'ler: `status`, `source`, `hours_count` 1–24, `month_day` biçimi, negatif olmayan yağış/ET0/saat/porsiyon). Ekleme-yalnız tetikleyicisi, `attach_demo_guard`. RLS: kimliği doğrulanmış herkes okur; `anon` okumaz; API yazması yok.
   - İndeksler: (`weather_cell_id`, `day`), (`weather_cell_id`, `period`, `month_day`), hücre geometrisi için GiST.
   - `private.weather_params(p_version text default 'weather-v1') returns jsonb`: metodoloji 9.1'in tamamı, makinece okunur anahtarlarla (`chill_hours_min_c`, `chill_hours_max_c`, `chill_start` `"11-01"`, `hot_day_tmax_c`, `kernel_fill_window` `{"from":"07-01","to":"08-20"}`, `frost_day_tmin_c`, `late_frost_window`, `late_frost_alert_tmin_c`, `severe_cold_tmin_c`, `gdd_base_c`, `gdd_start`, `water_year_start`, `bloom_window`, `bloom_rainy_day_mm`, `normal_period`, `precip_normal_band`, `chill_normal_band`, `chill_reference_kerman_cp`, `coverage_min`, `first_visit_days`, `elevation_note_m`). Anahtar listesini PR'da ve veri-modeli.md'de yaz; C bunu kullanacak.
   - `private.record_weather(p_payload jsonb) returns jsonb`: hücreleri ekler (varsa atlar), günlük ve normal satırlarını ekler; aynı hücre-gün için geçerli satırla değerleri aynı olan günlük satırı atlar. `{cells_inserted, daily_inserted, daily_skipped, normals_inserted, normals_skipped}` döndürür. Geçersiz yükte kısa hata kodu (`invalid_input`, `detail` alan adı). Hiçbir role grant yok.
   - `private.weather_fetch_points()`: etkin (pasif olmayan) parsellerin `parcel_id, lat, lon`'u; sınır varsa ağırlık merkezi, yoksa `position`; ikisi de yoksa satır yok.
   - `private.parcel_weather_cell(p_parcel_id uuid, p_source text)`: sözleşmedeki gibi. Parsel yüksekliği için mevcut veride kullanılabilir bir alan (ör. yer ya da sınır köşesi yüksekliği) varsa kullan, yoksa `elevation_diff_m` boş; kararını PR'da yaz.
   - Geçerli satır seçimi tek bir yardımcıda (`private.weather_daily_asof(p_cell uuid, p_from date, p_to date, p_as_of timestamptz)`): `fetched_at ≤ coalesce(p_as_of, now())`, önce `final`, sonra en yeni `fetched_at`.
   - `public.parcel_weather_summary(p_parcel_id uuid, p_from date, p_to date, p_as_of timestamptz default null) returns jsonb` ve `public.parcel_weather_daily(...)`: sözleşmedeki anahtarlar, sezon ve su yılı kuralları, normallerin aynı takvim günleri üzerinden toplanması (`02-29` artık yılda), kapsama. Yetki: parseli okuyamayan çağırana `forbidden`; `authenticated`'a grant, `anon`'a değil. `p_from > p_to` ya da 400 günden uzun günlük istek `invalid_input`. Veri yoksa özet yine döner (`source` boş, kapsama 0); hata değil.
2. **pgTAP testleri** (`supabase/tests/`): tablo ve yetki (sahip, izleyici, başka org, demo, anon), ekleme-yalnız, `record_weather` tekrar yazmama, geçerli satır seçimi ve `p_as_of` ile yayın anı sabitliği (geçici → kesin), soğuklama sezonu sınırları (Ekim, Kasım, Şubat sonu, Mart; artık yıl), su yılı, geç don penceresi ve `late_alert_nights`, sıcak gün, GDD başlangıcı, normal oranı, kapsama, `synthetic` kaynağına düşme, `weather_fetch_points`. Elle hesaplanmış küçük sentetik veriyle.
3. **Test temizliği:** `supabase/testing/`'e web testleri için `testing.purge_weather(p_source text default 'synthetic')` (ekleme-yalnız tabloları `session_replication_role = replica` ile temizler; mevcut kalıba uy).
4. **Tipler:** `pnpm web:typegen`; `apps/web/src/lib/database.types.ts` commit'lenir.

## Doğrulama

`scripts/check-migration-order.sh origin/main`, `pnpm db:reset`, `pnpm db:test` (tamamı), `pnpm web:lint` (tipler derleniyor mu). CI sonucunu (`gh api 'repos/yusuftiryaki/orchadOS/actions/runs?branch=claude/ip19-a-veri-modeli'`) bekle ve raporla.
