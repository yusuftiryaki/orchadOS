# Arazi görünümü: uygulama planı (İP23 Faz 2)

3 Aralık 2026 · Tasarım: [2026-12-03-arazi-gorunumu-design.md](../specs/2026-12-03-arazi-gorunumu-design.md)

Her adım önce testle yazılır.

## 1. Hat (`services/pipeline/src/orchados_pipeline/terrain/`)

- `params.py`: `FLOW["version"] = "flow-v2"`.
- `flow.py` `build_field`: `elev` (dm, alanın en düşük hücresine göre, 0–20000), `elev_min_m` (0,1 m'ye yuvarlı), `slope` (yüzde × 10, 0–1000). Kot ve eğim, su yönüyle aynı **doldurulmuş** 30 m yüzeyden alınır: çukurlar kot zemininde de görünmez. Pencerenin dışına düşen hücreler en yakın pencere hücresinin kotunu ve eğimini alır (kenarda sahte eş yükselti çizgisi çıkmasın); `dir`, `speed`, `acc` dışarıda yine 0.
- `db.py` `flow_targets`: `private.terrain_flow_targets('flow-v2')` (sürüm `FLOW`'dan).
- Testler: `test_terrain_flow.py` (anahtarlar, uzunluklar, aralıklar, düzlemde kot ve eğim, pencere dışı), `test_terrain_update.py` (sürüm `flow-v2`).

## 2. Veritabanı (`supabase/migrations/20261206100000_terrain_field_v2.sql`, `supabase/tests/93_terrain_field_v2.test.sql`)

- `private.flow_field_valid`: `elev`, `elev_min_m`, `slope`'tan biri varsa üçü de olmalı ve aralıkta olmalı.
- Tabloya kısıt: `flow-v2` satırı `elev` taşır.
- `private.record_terrain_flow`: kapsam terrain-v1'deki gibi (demo dışı her parsel ya da demo org'unun gerçek yerdeki parseli); `flow-v2` satırı kot ve eğim taşımalı.
- `private.terrain_flow_targets(p_version default 'flow-v2')`: pasif olmayan gerçek parseller + gerçek yerdeki demo parselleri.
- `public.parcel_flow_field(p_parcel_id, p_version default null)`: parseli okuyabilen herkese; sürüm verilmezse en yeni sınırın en yeni sürümü (`flow-v2`, yoksa `flow-v1`). Uydurma yerdeki demo parseli null.
- `pnpm web:typegen`.

## 3. Web

- `lib/terrain/flow.ts`: cevap şeması `flow-v1` ve `flow-v2`; `FlowField`'e isteğe bağlı `elev`, `elevMinM`, `slope`.
- `lib/terrain/layers.ts` (saf işlevler, testli): kot renk rampası, eğim sınıfı (`slope_class_pct` 2, 5, 10), RGBA ızgaraları, eş yükselti çizgileri (marching squares, 1 m; 150 çizgiyi geçerse 2, 5, 10 m), akış çizgileri (`acc ≥ 50`, hücreden akış yönündeki komşuya), gösterge değerleri.
- `components/map/terrain-layers.tsx`: `TerrainOverlay` (MapLibre'ye resim kaynakları, çizgi katmanları, damla tuvali; az harekette durağan çizgiler), `TerrainControls` (üç onay kutusu), `TerrainLegend`.
- Sahip: `app/portal/parsel/[parcelId]/page.tsx` alanı yükler → `ParcelReportView` → `HealthMap` → `PortalMap`. `?katman=kot,egim,su` da açar.
- Personel: `ParcelDetail` alanı yükler → `ParcelExplorer` → `ParcelMap`.
- Metin: `lib/i18n/messages/terrain.ts` `layers`.
- Gezi (`tour.tsx`, `gezi/**`, `getTour`) değişmez; inişteki damlalar `parseFlowField` `flow-v2`'yi kabul ettiği için gerçek parsellerde de akar.

## 4. Dokümanlar

`arazi-katmani.md` §5, §9a; `uzman-ajan-onerileri.md` 10.8 "Değiştir (işletme, 3 Aralık 2026)"; `veri-modeli.md` "Arazi katmanı (İP23)"; `haritalar.md`.

## 5. Doğrulama

`pnpm db:reset && pnpm db:test`, `scripts/check-migration-order.sh origin/main`, `pnpm web:typegen`, `pnpm web:lint`, `pnpm web:test`; hatta `uv run ruff check . && uv run ruff format --check . && uv run pytest -q -k terrain`.
