# Çok hizmetli robot filosu: uygulama planı

Tasarım: [2026-12-03-coklu-hizmet-design.md](../specs/2026-12-03-coklu-hizmet-design.md) (bağlayıcı; §2 sahip, §8 tasarımcı kararları). Üzerine kurulduğu iş: filo planlayıcısı ([tasarım](../specs/2026-12-03-filo-planlayici-design.md), [plan](2026-12-03-filo-planlayici.md), #212). Dal: `claude/coklu-hizmet`. Her görev ayrı commit ve push; her görevde önce test (kırmızı), sonra kod (yeşil), sonra görevin kendi incelemesi.

## Mimari özeti

```
service_type ── work_mode (area_coverage | per_tree | hourly_rental), param_schema (orchados.params/1)
   │              └─ customer_request_service: params şemayla denetlenir (private.service_params_check)
   ├── service_type_robot_model ── iş hızı (m²/sa | ağaç/sa), gerekli aparat modeli
   │                                (robot_model.mow_rate_m2_h biçme satırlarına taşınır, sütun kalır)
   └── price_list_service_item.unit (donum | hour)

attachment_model (global) ── robot_attachment (takılı aparat geçmişi; ops takar/söker)
station.chemical_storage, fill_point

İlaçlama: prescription (özel depo `service-documents`; ops onaylar; onaylı değişmez)
          chemical_stock + chemical_stock_movement (istasyon, talep ve sahibe bağlı; hareketler ekleme-yalnız)
          spray_preparation (talep başına tank; hazırlandı → kullanıldı | aktarıldı | imha)
          spray_application (iş bitince, değişmez; bekleme süresinin gerçek bitişi)

Planlayıcı planner-v2 (_shared/planner): iş biçimine göre süre; önce sabit kiralamalar, sonra esnek işler;
          aparat, reçete, ürün, PHI/REI kuralları; yeni uyarılar; hava hizmet başına (workability: spraying,
          tillage); ilaçlamada gönderme anında saatlik denetim.
Robot:    private.robot_dispatch → mission.type coverage (+ spray params) | per_tree | rental;
          robot_finish_order result → robot_mission.result; ilaçlamada uygulama kaydı.
```

## Görevler

### 1. Plan ve veri modeli
- Bu dosya. `docs/veri-modeli.md`'ye "Çok hizmetli filo" bölümü (tablolar, durumlar, RPC'ler, hata kodları) uygulamayla birlikte yazılır (görev 13).

### 2. Hava kuralları: ilaçlama ve toprak işleme
- Ziraat mühendisi ajanının önerileri `docs/uzman-ajan-onerileri.md`'de (kalibre edilmedi).
- `supabase/functions/_shared/workability/`: `Activity` += `spraying`, `tillage`; parametreler `params.ts`'te; biçme ve taramanın sonuçları değişmez (mevcut testler aynen yeşil). İlaçlamada uygulamadan sonraki yağış (yağmura dayanım) ve düşük nem; toprak işlemede çamur eşikleri.
- `sprayDispatchCheck(cell, now, hours)`: gönderme anında önümüzdeki saatlerin rüzgârı ve yağışı.
- Test: `apps/web/src/lib/workability/*.test.ts` (yeni etkinlikler için ayrı dosya).

### 3. Parametre şeması `orchados.params/1`
- `supabase/functions/_shared/service-params.ts`: şema tipi (alan türleri `number`, `text`, `choice`, `row_list`, `date`, `time`; `min`/`max`/`step`/`max_length`/`options`/`optional`/`default`), `checkParams(schema, params)` → normalize edilmiş parametreler ya da alan hatası. Web formu aynı modülle üretilir ve denetlenir.
- SQL eşi migration'da: `private.service_params_check(schema, params)`; aynı test vektörleri iki tarafta (`supabase/functions/_shared/service-params.vectors.json`).

### 4. Migration: enum değerleri
- `notification_template` += `service_unavailable` (kiralamada "robot sağlanamadı").

### 5. Migration: katalog, aparat, talep parametreleri, fiyat birimi
- `service_type.work_mode`, `param_schema`, `rental_min_minutes`, `rental_step_minutes`; `service_type_robot_model.area_rate_m2_h`, `tree_rate_per_h`, `attachment_model_id` (biçme satırlarına modelin `mow_rate_m2_h`'ı taşınır); `attachment_model`, `robot_attachment`, `ops_set_robot_attachment`; `station.chemical_storage`, `fill_point`; `price_list_service_item.unit`; `service_request.params`, `param_schema_version`, `price_unit`, `rental_start`, `rental_end`; `customer_request_service` parametreleri alır (eski imza aynı davranır); saatlik fiyat (`service-v1` kuralının saat eşi).
- pgTAP `97_multi_service_catalog.test.sql`.

### 6. Migration: ilaçlama kayıtları
- `prescription`, `chemical_stock`, `chemical_stock_movement`, `spray_preparation`, `spray_application`; `service-documents` kovası ve politikaları; RPC'ler: sahip reçete gönderir, ops onaylar/reddeder, istasyon ürün teslim alır, hazırlık listesi, hazırlık kaydı, imha ve iade.
- pgTAP `98_spraying.test.sql`.

### 7. Migration: gönderme, sonuç ve planlayıcı girdisi
- `private.robot_dispatch` iş biçimine göre görev üretir (`coverage` + ilaçlama parametreleri, `per_tree`, `rental`); ilaçlamada onaylı reçete, ürün ve hazırlık şart. `robot_finish_order` türe göre `result` alır (`robot_mission.result`); ilaçlamada uygulama kaydı, hazırlıklar kullanıldı.
- `fleet_planner_claim`: bütün iş biçimleri, aparatlar, ilaç deposu, reçete ve ürün durumu, PHI/REI girdileri, kiralama pencereleri. `fleet_planner_apply`: kiralamada "robot sağlanamadı" bildirimi, karışımın aktarılması ve imhası, yeni uyarı kodları.
- pgTAP `99_multi_service_planner.test.sql`; mevcut 96 dosyası değişmeden yeşil.

### 8. Kural motoru `planner-v2`
- `supabase/functions/_shared/planner/`: iş biçimine göre süre (alan ÷ iş hızı + dolum turları; ağaç ÷ ağaç/sa; kiralama penceresi), sabit rezervasyonlar önce, esnek işler etraflarına; aparat; ilaçlamada istasyon deposu, reçete (`no_prescription`), ürün (`no_product`); PHI/REI (`phi_conflict`); `no_trees`, `no_attachment`. Biçmenin planı değişmez (planner-v1 testleri aynen yeşil; yöntem sürümü `planner-v2`).
- Edge işleyicisi: talebin etkinliğine göre hava kararları; ilaçlamada gönderme anında saatlik denetim.
- Testler: `apps/web/src/lib/fleet-planner/engine-v2.test.ts`, `handler.test.ts`.

### 9. Robot protokolü
- `docs/arayuzler.md`: `mission.type` `per_tree`, `rental`; ilaçlama parametreleri; `order_result.result`; `unsupported_mission` gerekçesi.
- `docs/robot-protocol/v1/vectors/`: yeni geçerli ve geçersiz vektörler, `SHA256SUMS`; `apps/web/src/lib/robots/protocol.ts` ayrıştırıcıları ve testleri.

### 10. Sahte filo, uçtan uca
- Sahte robot sürücüsü: ağaçları sırayla ziyaret, ilaçlamada dolum turu, kiralamada pencere boyunca kumanda (pencere dışında kumanda reddi).
- `supabase/testing/multi_service.sql` + `apps/web/tests/integration/multi-service-fleet.test.ts`: birkaç günlük plan; her iş biçiminden en az bir iş `done`; reçetesiz ilaçlama kesinleşmez; PHI çakışması yakalanır; kumanda pencere dışında reddedilir.

### 11. Simülasyon yükleyicisi
- `supabase/sim/multi-service.sql` (modeller, aparatlar, iş hızları, istasyon, robotlar, hizmet tipleri ve şemaları, örnek talepler), `scripts/fleet-sim-load.sh --target local|test` (pilotu reddeder), `pnpm db:fleet-sim`, `fleet-sim-data` iş akışı (yalnız test ortamı).

### 12. Web
- Sahip: şemadan form, reçete yükleme ve alanları, kiralama tarih ve saati, talep sayfasında uygulama ve kiralama kaydı, ağaç sonucu.
- Ops: reçete onayı, aparat takma/sökme, istasyonda ilaç deposu, plan ekranında yeni uyarılar ve kiralamalar.
- İstasyon sorumlusu: `/operasyon/istasyon`: ürün teslim alma, stok, günlük hazırlık listesi ve kaydı, imha ve iade.
- `pnpm web:typegen`, lint, birim ve entegrasyon testleri.

### 13. Belgeler
- `docs/veri-modeli.md`, `docs/arayuzler.md`, `docs/personel-kilavuzu.md`, `docs/kullanim-kilavuzu.md`, `docs/plan.md`, `docs/robot-filo-platformu.md`, `docs/calisma-takvimi.md`, `CLAUDE.md` (migration damgası, komut).

### 14. Bütün dal incelemesi ve PR
- Bütün testler; migration sırası `origin/main`'e göre yeniden denetlenir; PR "Çok hizmetli robot filosu: ilaçlama, hasat yardımcısı, toprak işleme".
