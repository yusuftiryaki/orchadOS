# İstasyon ağı: çok istasyon, onaylı yollar, ev ve mevsimsel geçiş — tasarım

Tarih: 5 Aralık 2026. Durum: sahip onayladı ("uygun, devam et", 5 Aralık 2026). Bağlam: [robot-filo-platformu.md](../../robot-filo-platformu.md) §5 (küme istasyonları, geçiş yolları ağı), filo planlayıcısı ([2026-12-03-filo-planlayici-design.md](2026-12-03-filo-planlayici-design.md)), çok hizmetli filo ([2026-12-03-coklu-hizmet-design.md](2026-12-03-coklu-hizmet-design.md)), akşam dönüşü ([2026-12-03-robot-aksam-donus-design.md](2026-12-03-robot-aksam-donus-design.md)), filo haritası ([2026-12-04-filo-haritasi-design.md](2026-12-04-filo-haritasi-design.md)), robot protokolü ([arayuzler.md](../../arayuzler.md) "Robot görev protokolü").

## 1. Amaç ve neden

Tek istasyonun menzili uzak bahçelere yetmez. Sahip iki tür istasyon kurmayı düşünüyor: **deposu olan büyük istasyonlar** (ilaç deposu, tank dolumu) ve aralarına serpiştirilmiş **çok sayıda küçük istasyon** (yalnız şarj ve bekleme). İş yükü mevsime göre bölgeler arasında kayar; robotların işin olduğu bölgeye geçmesi gerekir. Sahibin kararları:

1. Robot istasyonlar arasında **kendi gider** (araçla taşıma yalnız yedek). İstasyonlar çok dağınık değildir: komşu istasyonlar bir şarjla ulaşılacak kadar yakındır.
2. Robotun bir **ev istasyonu** vardır. Gün içinde yoldaki istasyonlarda şarj olabilir; akşam evine döner, yetmezse en yakın boş istasyonda kalır. Mevsimsel geçişte **planlayıcı önerir, ops onaylar**, robot birkaç durakla yeni evine yürür.
3. İlaçlamada dolum **yalnız depoda**; küçük istasyonda ilaç tutulmaz.
4. Geçiş gününde robot iş almaz.

**Hedefler**
- İstasyon türleri (depo, şarj) ve istasyonları, parsel girişlerini ve kavşakları bağlayan **onaylı yol ağı**. Robot iki yer arasında yalnız onaylı yollardan gider.
- Planlayıcı menzili ve yol süresini kuş uçuşu değil ağ üzerinden hesaplar; yolda şarj durağı, depoya dolum gidişi ve gece durağı planlar; her istasyonun şarj yeri hiçbir anda aşılmaz.
- Planlayıcı iş yüküne göre gerekçeli **geçiş önerisi** yazar; ops onaylar; robot yeni evine yürür; ev değişir.
- Robot sunucunun söylediği istasyona yanaşır, onaylı yolu sıkı izler, nerede yanaştığını bildirir.
- Ops ağı haritada çizer ya da robotun öğret-kaydet yolunu içe aktarır, onaylar; filo haritasında ağ, istasyon doluluğu ve yoldaki robotlar görünür.
- Filo simülasyonunda çok istasyonlu bir senaryo uçtan uca çalışır.

**Hedef olmayanlar (ilk sürüm)**
- Gezen (evsiz) filo; planlayıcının her gece robotun yatacağı yeri serbestçe seçmesi (karar 2: ev var).
- İki robotun aynı yolda karşılaşmasının çözümü (yol rezervasyonu, sollama). Pilot ağında yoğunluk düşük; sonraki iş (§12).
- En iyi (optimal) rota ve atama. Kurallı plan yeter.
- Köy yolunda otonom gidiş. Köy yolu ağa girmez; ağ tarla yolu ve bahçe içinden geçer (platform §5.1).
- Kamyonetle taşımanın planlanması. Yalnız elle kaydedilir (§6.4).
- Robotun yolu kendisinin bulması. Robot yalnız sunucunun verdiği yolu izler.
- Bahçe sahibine bir şey göstermek. Ağ, istasyonlar ve geçişler yalnız `ops` ve `field_staff` içindir.

**Başarısızlık sayılır (çalışsa bile)**
- Robotun onaylı ağın dışından, başkasının arazisinden geçmesi; yoldan saptığında durmaması.
- Robotun şarj yeri dolu bir istasyona gönderilmesi ya da gece yatacak yer bulamaması.
- Anahtar kapalı bir org'da bugünkü planlayıcının davranışının değişmesi (pilot bozulmaz).
- Bir talebin ağ yüzünden sessizce plansız kalması: ulaşılamayan her iş ops'un önüne nedeniyle düşer.
- Onaylanmamış bir geçişin kendiliğinden yürütülmesi.

## 2. Bugün olan (5 Aralık 2026, `main`)

**orchadOS**
- `public.station` (`20261208100100_fleet_planner.sql`): org, ad, `location` (nokta), `charge_slots` (1–50), `active`; sonradan `chemical_storage`, `fill_point` (`20261209100100_multi_service_catalog.sql`). Yazma yalnız `ops_save_station` ile. Bir org'da çok istasyon olabilir; aralarında hiçbir ilişki yok.
- `robot.home_station_id`: robotun tek istasyonu. Her şey ona göre: menzil, şarj yeri, ilaç stoku (`chemical_stock.station_id`), tank hazırlığı (`spray_preparation.station_id`, `ops_spray_prep_list`), `refill_at` (`private.robot_mission_body`), plan taşıma (`ops_move_plan_assignment`).
- Planlayıcı (`supabase/functions/_shared/planner/`, `planner-v2`; `engine.ts` ~1400 satır, saf TypeScript, testleri `apps/web/src/lib/fleet-planner/engine*.test.ts`):
  - Menzil: ev istasyonundan parselin noktasına kuş uçuşu `≤ range_km`.
  - Yol: `km × 1,4 / travel_kmh`, her iş ev ↔ parsel gidiş-dönüş; parselden parsele yol yok.
  - Batarya: iş ortasında biterse eve dönüp şarj; her gün dolu başlar.
  - Şarj yeri: yalnız ev istasyonunda, o günkü örtüşen şarjlar `charge_slots`'u aşmaz.
  - İlaçlama: ev istasyonunda `chemical_storage` zorunlu; dolum gidişleri ev ↔ parsel süresiyle eklenir.
- Robota giden siparişin `site`'ında istasyon yok; akşam dönüşünde (`planner_evening`) robot maraba'nın bildiği tek istasyona döner. Parsel girişi `zone.kind = 'entry_point'` (sitede `poi`, `label: entry_point`).
- Filo simülasyonunda "Filo sim" org'u iki istasyonlu (biri ilaç depolu), robotlar istasyon ile parsel arasında yol almaz (sahte robot eve ışınlanır).
- İstasyon düzenleme `/operasyon/plan/istasyonlar` (enlem/boylam elle; harita yok). Ev seçimi `/operasyon/robotlar`.

**maraba (robot)**
- `battery_supervisor` tek istasyona yanaşır: başlangıçta okunan `dock_id` (varsayılan `home`); sitede o adda `station` varsa pozu oradan, yoksa `docks.yaml`. Çalışırken değişmez. Dönüş: staging pozuna (istasyonun 1,5 m önü) tek bir Nav2 hedefi, sonra AprilTag ile yanaşma (her istasyonda aynı etiket kimliği 0). Şarj akımı > 0,5 A yanaşmış sayılır.
- Görev türleri: `coverage`, `orchard_grid`, `patrol`, `route`, `goto`. `route` her nokta için ayrı NavigateToPose gönderir: robot çizgiye bağlı değildir, nokta toleransı 1 m.
- Sitenin her geometrisi ilk noktadan en çok 5 km uzakta olabilir. Bir siparişin sitesi robottaki saha dosyasının yerine geçer.
- Simülatörde tek istasyon var.
- Not: `per_tree`, `rental`, ilaçlamadaki `refill_at` robot kodunda yok, yalnız protokol vektörlerinde. Bu tasarımın konusu değil; robot tarafındaki çok hizmet işi ayrıdır.

## 3. Yaklaşımlar (seçilen ve elenen)

| Konu | Seçenekler | Seçilen ve neden |
| --- | --- | --- |
| İstasyonlar arası gidiş | (a) hep araçla, (b) robot kendisi | **(b)**, sahip kararı. Veri modeli araçla taşımayı da elle kayıt olarak taşır |
| Robotun yeri | (A) ev istasyonu ve planlı geçiş, (B) evsiz gezen filo | **(A)**, sahip kararı: geçiş görünür ve gerekçeli bir karar; köy sorumlusu ve bakım için düzen |
| Yol tanımı | (i) robot Nav2 ile serbest gider, (ii) onaylı yol ağı | **(ii)**: başkasının arazisi ve köy yolu; platform §5.1 zaten "geçiş yolları ağı" diyor |
| Robot hangi istasyona döner | (i) robota sabit ev (`dock_id`), (ii) her sipariş yanaşılacak istasyonu ve oraya giden yolu taşır | **(ii)**: ev sunucuda tutulur; robotun kalıcı ayarı değişmez, bağlantı koparsa elindeki siparişin istasyonuna döner |
| Bacakların robota gidişi | (i) tek siparişte bütün gün, (ii) her bacak ayrı sipariş (`transit`, iş, `transit`) | **(ii)**: bugünkü tek-açık-sipariş kuralı ve 5 km site sınırı korunur; her bacak ayrı kanıtlanır |
| Planlayıcı | v2'yi genişletmek, yeni sürüm | **`planner-v3` ve org anahtarı** `station_network_enabled` (varsayılan kapalı): anahtar kapalıyken v2 aynen çalışır |

**Belgeyi yazanın kararları** (sahip ayrıntıyı bıraktı; düzeltilebilir): her sipariş yanaşılacak istasyonu taşır, robotun kalıcı ayarı değişmez; robot aynı yoldan geri döner (bu yüzden `order.dock` yalnız iki yönlü yollardan); iş ortası şarj ve ilaç dolumu iş siparişinin içinde, `order.dock` istasyonunda; gün içi yeniden planlamada gönderilmiş bacak zinciri dondurulur; anahtar açıkken elle gönderme yalnız robot parseldeyken; geçiş eşikleri `U ≥ 480 dk` ve `%25` doluluk.

## 4. Kavramlar

- **Depo istasyonu (`depot`):** şarj yeri ve ayrıca ilaç deposu, tank dolum noktası (`fill_point`), bakım. İlaç stoku ve tank hazırlığı yalnız depoda.
- **Şarj istasyonu (`charge`):** yalnız şarj ve bekleme.
- **Ağ düğümü:** istasyon, parsel girişi ya da kavşak (yolların birleştiği nokta).
- **Yol (bağlantı):** iki düğüm arasında çizilmiş ya da robotla kaydedilmiş, ops'un onayladığı çizgi. Uzunluğu çizgiden hesaplanır.
- **Ev:** robotun sezon boyunca bağlı olduğu istasyon (`robot.home_station_id`, bugünkü alan).
- **Gece durağı:** robotun o gece yattığı istasyon; normalde ev.
- **Şarj durağı:** gün içinde yoldaki ya da işe yakın bir istasyonda şarj.
- **Bacak:** robotun bir günündeki tek parça: yol (`transit`), iş, şarj, dolum, gece.
- **Geçiş (relocation):** robotun evinin başka istasyona taşınması. Planlayıcı önerir, ops onaylar, robot yürür (ya da araçla taşınır, elle kaydedilir).

## 5. Veri modeli (orchadOS)

[veri-modeli.md](../../veri-modeli.md) güncellenir. Her yeni tablo `select private.attach_demo_guard('<tablo>')` çağırır. RLS: org'un `ops` ve `field_staff`'ı okur; yazma yalnız RPC'lerle (`ops`), `private.assert_not_demo()` ve denetim kaydı (`audit`) ile, bugünkü `ops_save_station` kalıbında. Migration zaman damgası `supabase/migrations/`'taki en yeniden sonra gelir (şu an `20261209100600`; birleştirme anında yeniden bakılır, başka oturumlar migration ekliyor).

### 5.1 Org anahtarı

`fleet_planner_org`'a `station_network_enabled boolean not null default false` (planlayıcı anahtarıyla aynı yerde), `ops_set_station_network_enabled(p_org_id, p_enabled)`. Açılabilmesi için `fleet_planner_enabled` açık olmalı. Kapalıyken: planlayıcı `planner-v2`, siparişler bugünkü gibi, ağ ekranı düzenlenebilir ama planlamaya girmez.

### 5.2 İstasyon

`public.station`'a:
- `kind text not null default 'charge' check (kind in ('depot','charge'))`. Migration'da `chemical_storage = true` olan satırlar `depot` olur. Kısıt: `chemical_storage` yalnız `depot`'ta doğru olabilir; `fill_point` yalnız `depot`'ta.
- `dock_heading_deg real null check (0 ≤ x < 360)`: yanaşmış robotun baktığı pusula yönü (maraba `station.heading_deg` anlamı). Anahtar açıkken ağda kullanılan istasyonda zorunlu (yoksa planlayıcı uyarısı `station_no_heading`, istasyon ağda kullanılmaz).
- `location` anlamı netleşir: yanaşmış robotun konumu (maraba `station` noktası).
- `ops_save_station` yeni parametreleri alır (`p_kind`, `p_dock_heading_deg`); `fill_point`'in hiç temizlenememesi hatası da düzeltilir (açık "temizle" bayrağı).
- Robota giden adı: `ST-<id'nin ilk 8 hanesi>` (bölgelerin `Z-<id>` kalıbı).

### 5.3 Ağ: `transit_node`, `transit_edge`

**`public.transit_node`**: `id`, `org_id`, `kind` (`station`, `parcel_entry`, `junction`), `station_id` (yalnız `station`), `zone_id` (yalnız `parcel_entry`; parselin `entry_point` bölgesi), `parcel_id` (yalnız `parcel_entry`), `location` (yalnız `junction`), `name` (kavşakta zorunlu), `active`, zaman damgaları.
- Konum kopyalanmaz: istasyon düğümü istasyonun, giriş düğümü bölgenin noktasını okur (görünüm `public.transit_node_point` ya da RPC içinde çözülür). İstasyon başına en çok bir, giriş bölgesi başına en çok bir düğüm (kısmi tekil indeksler).
- İstasyon düğümü istasyon kaydedilince kendiliğinden oluşur (tetikleyici); giriş düğümü ops ağ ekranında parselin giriş noktasını seçince oluşur.

**`public.transit_edge`**: `id`, `org_id`, `from_node`, `to_node`, `path geometry(LineString,4326)`, `length_m` (coğrafi uzunluk, kayıtta hesaplanır), `bidirectional boolean default true`, `status` (`draft`, `approved`, `retired`), `source` (`drawn`, `taught`), `name`, `note`, `created_by`, `approved_by`, `approved_at`, zaman damgaları.
- Kurallar (RPC'de denetlenir, hata kodlarıyla): yolun ilk noktası `from_node`'un, son noktası `to_node`'un noktasına 3 m'den yakın (`edge_endpoint_far`); uzunluk ≤ 2.500 m (`edge_too_long`; robotun 5 km site sınırı ve tek bacak için güvenli pay); en az 2 nokta; kendini kesmez; iki uç farklı düğüm.
- Onaylı bir yolun çizgisi değiştirilmez: düzenleme yeni bir `draft` satır açar; o onaylanınca eski satır `retired` olur (geçmiş kalır).
- Yalnız `approved` ve iki ucu `active` olan yollar planlamaya ve robota girer.

**RPC'ler:** `ops_save_transit_node` (kavşak ekle/düzenle, giriş düğümü oluştur), `ops_save_transit_edge` (taslak oluştur/düzenle; GeoJSON LineString alır, `source`), `ops_approve_transit_edge`, `ops_retire_transit_edge`, `ops_import_transit_route` (öğret-kaydet çıktısı: maraba saha dosyasındaki bir `route` LineString'i; uçları en yakın düğümlere 3 m içinde oturtur, `taught` taslak açar). Hepsi `fleet_planner_poke(org, 'network')`.

### 5.4 Robotun bulunduğu istasyon

`public.robot`'a `current_station_id uuid null` (bileşik FK, org'la). Robotun bildirdiği `state.dock` (§7.3) bir istasyon adına (`ST-…`) karşılık gelince tetikleyiciyle yazılır; `null` bildirim alanı silmez (robot istasyondan çıkınca son bilinen istasyon kalır). Planlayıcı günün başlangıç istasyonunu buradan alır (yoksa ev). Robot yolda kalırsa ops `ops_set_robot_current_station(p_robot_id, p_station_id)` ile robotun bir istasyona getirildiğini işaretler (denetim kaydı).

### 5.5 Geçiş: `robot_relocation`

`id`, `org_id`, `robot_id`, `from_station_id`, `to_station_id`, `origin` (`planner`, `ops`), `mode` (`self`, `vehicle`), `status` (`proposed`, `approved`, `rejected`, `expired`, `in_progress`, `done`, `failed`, `cancelled`), `reason jsonb` (planlayıcının sayıları), `planned_day date`, `proposed_at`, `decided_by`, `decided_at`, `started_at`, `completed_at`, `note`. Robot başına en çok bir açık (`proposed`, `approved`, `in_progress`) geçiş.

RPC'ler: `ops_propose_relocation` (ops'un elle önerisi; `mode` seçilir), `ops_decide_relocation(id, approve boolean, note)`, `ops_complete_vehicle_relocation(id)` (araçla taşındı: ev ve `current_station_id` hemen değişir), `ops_cancel_relocation`. Kendi yürüyen geçişte `done`: robot hedef istasyonda `state.dock` bildirince (tetikleyici), o anda `home_station_id` ve `current_station_id` değişir, denetim kaydı yazılır. Önerinin ömrü 2 gün (`expired`).

**Onaylı geçişin akışı (B2, uygulayanın kararı):** onaylı (`approved`) ve kendi yürüyen geçişin günü (`planned_day`) her planlamada `relocationDays` ile yazılır; o günün ilk bacağı (`transit`, `relocation_id`'li) robota gidince geçiş `in_progress` olur (`started_at`, denetim kaydı). Bir geçiş robotu sonsuza kadar tutmaz (açıkken robota yeni öneri yazılmaz): saatlik `relocation-expiry` işi (`private.expire_relocation_proposals`) onaylanmasının üzerinden **7 gün** geçip hiç başlamamış kendi yürüyen geçişi (günü geçmiş, planlanamayan) `expired` yapar (`completed_at`); araçla geçiş düşmez, 7 günden uzun beklerse planlayıcı `relocation_failed` (`why: vehicle_waiting`) uyarır; **2 günden** uzun süredir `in_progress` olup hedefe yanaşma bildirilmemiş geçişi `failed` yapar; ikisi de `system` denetim kaydı yazar ve planlayıcıyı dürter, sonraki planlama `relocation_failed` uyarısı yazar (`why`: `not_started`, `not_arrived` ya da `transit_failed`). Yol bacağı başarısız olursa geçiş hemen `failed` olur (§7.1); robot yol görevini şarj ya da meşguliyet yüzünden reddederse (yürümeden) geçiş yeniden `approved` olur ve bacak geri çekilerek yeniden gönderilir. Geçişin günü geldiğinde (`planned_day` bugün) planlayıcı o günü korur; yeni gün hiçbir zaman bugün seçilmez. Planlanamayan gün planlayıcının kendi uyarılarıyla görünür (`capacity`/`no_relocation_day`, `no_path`/`relocation_unreachable`). Anahtar açıkken ops'un `/operasyon/robotlar`'da ev seçmesi evi hemen değiştirmez: onaylı bir araçla geçiş açar (`origin = ops`, `mode = vehicle`), ev "Araçla taşındı" (`ops_complete_vehicle_relocation`) ile değişir; evi olmayan robota ev hemen verilir.

### 5.6 Plan bacakları: `plan_leg`

Planlayıcının çıktısı olan robot günlerinin parçaları; `plan_assignment` gibi her çalıştırmada kesinleşmemiş olanlar yeniden yazılır.
`id`, `org_id`, `robot_id`, `day date`, `seq`, `kind` (`transit`, `work`, `charge`, `refill`, `night`), `assignment_id` (iş ve dolum bacağında), `relocation_id` (geçiş yolunda), `station_id` (şarj, dolum, gece), `from_node`, `to_node`, `edge_ids uuid[]` (sıralı; yönü `edge_dirs boolean[]`), `start_at`, `end_at` (timestamptz), `status` (`planned`, `committed`, `dispatched`, `done`, `failed`, `skipped`), `mission_id` (gönderilince), `created_at`.

`robot_mission`'a `plan_leg_id` ve `kind` (`service`, `transit`) eklenir; `service_request_id` `transit` için boş olabilir (kısıtla).

### 5.7 İlaçlama

- İlaç stoku (`chemical_stock`) ve tank hazırlığı (`spray_preparation`) yalnız `depot` istasyonlarda; `ops_receive_chemical` bunu zaten `chemical_storage` ile denetliyor.
- Hazırlığın istasyonu artık robotun evi değil, **işin dolum deposu**: planlayıcının o iş için seçtiği depo (`plan_leg.kind = 'refill'` ya da işin `reason.depot_id`'si). `ops_spray_prep_list` ve `ops_record_spray_preparation` buna göre çözer; anahtar kapalıyken bugünkü gibi ev istasyonu.
- `refill_at` işin dolum deposunun `fill_point`'i (yoksa konumu).

### 5.8 Yeni uyarı kodları

`plan_warning` kısıtına: `no_path` (parsele ağda yol yok ya da batarya ile geçilemiyor), `no_depot` (ilaçlama işine ulaşılabilen ve ürünü olan depo yok), `no_berth` (robota gece yeri bulunamadı), `station_no_heading`, `robot_no_transit` (robot `transit` bildirmiyor, §7.3), `relocation_proposed` (bilgi), `relocation_failed`, `transit_failed` (yol bacağı başarısız; robot yolda kaldı).

## 6. Planlayıcı `planner-v3`

Saf TypeScript olarak `_shared/planner/` altında kalır; `METHOD_VERSION = "planner-v3"` yalnız anahtar açık org'larda. Anahtar kapalı org'un girdisi ve çıktısı `planner-v2` ile bayt bayt aynı kalır (mevcut testler değişmeden geçer).

### 6.1 Girdi eklemeleri

`fleet_planner_claim` anahtar açık org için ekler: `network: { nodes: [{id, kind, stationId?, parcelId?, lat, lon}], edges: [{id, from, to, lengthM, bidirectional}] }` (yalnız onaylı ve etkin), istasyonlara `kind`, `fillLat/fillLon`, `hasHeading`; robotlara `currentStationId`, `transit` (robot `state.transit` bildirdi mi), `relocation` (açık geçiş); parsellere `entryNodeId`; `openRelocations`.

### 6.2 Yol ve batarya

- **Süre:** `travel_min = ceil(length_m / 1000 / travel_kmh × 60)`; ağda 1,4 sapma çarpanı yok (yol gerçek uzunluk).
- **Batarya:** yol bataryayı iş gibi dakika dakika harcar (`TRAVEL_DRAIN = 1.0`; sabit, model alanı değil). Her şarj noktasına (istasyon) en az `RESERVE = 0,15 × battery_work_min` kalarak varılır.
- **En kısa yol:** zamana göre Dijkstra; bataryalı arama: düğüm durumları (düğüm, kalan batarya); istasyon düğümlerinde şarj edilebilir (şarj süresi `chargeMinutes` orantılı). Ağ küçüktür (pilot ≤ 200 düğüm); her robot günü için arama önbelleklenir.
- **Ulaşılabilirlik:** parsel, robotun günün başlangıç istasyonundan girişine bataryalı yolla ulaşılabiliyor ve işten sonra bir istasyona dönülebiliyorsa adaydır. Değilse `no_path`. `range_km` anahtar açıkken kullanılmaz.
- Girişi (düğümü) olmayan parsel ağda planlanamaz: `no_path` (gerekçe: `no_entry_node`).

### 6.3 Bir robot günü

1. Gün, robotun gece durağında (`currentStationId` ya da önceki günün `night` bacağı) dolu bataryayla başlar. Gün içi yeniden planlamada başlangıç robotun **çapasıdır**: gönderilmiş bacak zinciri robot yanaşana ya da zincirin son bacağı bitene kadar dondurulur; robot, gönderilmiş son bacağın bitiş düğümünde ve tahmini bitiş saatinde başlar sayılır (girdi: `anchor: {nodeId, at, batteryMin}`; düğüm istasyon ya da parsel girişi olabilir). Bir istasyona yürümekte olan robotun `batteryMin`'i bildirdiği bataryadan kalan yürüme süresi düşülerek bulunur; yoksa motor onu istasyonda dolu sayar, şarj durağını düşürüp yerini başka robota verirdi (filo simülasyonu: depoda üç yere dört robot, `20261211100700`).
2. İşler bugünkü kurallarla seçilir (son gün, hava, fiyat, yetenek); sıra, başlangıç istasyonundan ağdaki yol süresine göre en yakından.
3. İşe gidiş: `transit` bacağı (gerekirse arada `charge` bacakları; şarj istasyonu yol üzerindeki en uygun, şarj yeri boş istasyon).
4. İş sırasında batarya biterse: robot iş siparişinin `order.dock` istasyonuna gider, şarj olur, aynı yoldan döner, işe devam eder (bugünkü "eve dön, şarj, dön" kuralının ağ karşılığı; robotun kendi davranışı, ayrı sipariş değil). Planlayıcı her iş için bu istasyonu seçer: girişten şarj durağısız ulaşılabilen, işin süresince şarj yeri boş olan en yakın istasyon (ilaçlamada dolum deposu). Planda `charge` bacağı olarak görünür.
5. İlaçlama: işin **dolum deposu**, parsel girişinden ağda şarj durağı olmadan ve tek siparişin 4,5 km sınırı içinde ulaşılabilen, ürünü olan en yakın depodur; yoksa `no_depot`. Dolum gidiş-dönüşleri iş siparişinin içindedir (robot `order.dock` yolunu gider ve döner, §7.2); planda `refill` bacağı olarak görünür ama ayrı sipariş değildir (`SPRAY_FILL_MIN` korunur). İlk tank sabah depoda hazırlanır: robotun evi depo değilse güne depoya gidişle başlar.
6. Gün sonu: eve dönüş çalışma saati (19:00) içinde ve bataryayla mümkünse ev; değilse işin girişinden en yakın, gece için yeri boş istasyon. `night` bacağı.
7. Çok günlü iş: akşam duraklatmada robot o işin siparişindeki istasyona (`dock`, §7.2) döner. Planlayıcı çok günlü işin bütün geceleri için aynı istasyonu ayırır (işin girişine en yakın, yeri olan); işin son gecesinden sonra eve dönülür.

### 6.4 Şarj yerleri

- Bir istasyonun **herhangi bir anda** yanaşmış robot sayısı `charge_slots`'u aşmaz. Yanaşmış sayılır: şarj olan, bekleyen ve **gece yatan** robot (gece yatan robot yeri geceden sabaha tutar).
- Ev istasyonunda yatan robotlar da sayılır; ev istasyonunun robot sayısı `charge_slots`'u aşıyorsa uyarı (`capacity`, gerekçe `home_overbooked`).
- Rezervasyon planın içindedir (`plan_leg`); gerçek doluluk filo haritasında `state.dock`'tan görünür.
- Gece yeri bulunamazsa o günün son işi kısaltılmaz; `no_berth` uyarısı ve robot eve dönecek biçimde iş düşürülür (iş başka güne ya da robota kayar).
- **D paketinin kararları (filo simülasyonunun bulduklarıyla):** robotun evindeki yeri **gün boyu kendisinindir** (dışarıdayken de; erken dönebilir); başka robotlar bir istasyonda yalnız sakinlerinin bıraktığı yerlere yanaşır. Kesinleşmiş iş (bugünkü, gönderilmiş, çok günlü işin her günü, günlerini aşıp hâlâ süren iş) yanaşma istasyonunu işi boyunca tutar, yeni bir iş gibi; istasyonunu korur (`dockStationId`; gönderilmişse siparişin `order.dock`'u), yeri kalmadıysa yeri olan ve kendi istasyonundan en çok 250 m uzak olan bir istasyona geçer (saatleri kendi istasyonunun gidiş gelişleriyle kurulmuştur, `order.dock` düşük bataryada dönüş yoludur; 2 km ötedeki bir istasyon robotu saatlerce taşırdı), yoksa kendi istasyonunda kalır. **Taşma onarımı:** bugünkü kesinleşmiş iş (gönderilmemiş, kilitsiz, tek günlük) böyle yerini aşarsa (o sırada gönderilmiş bir işin siparişi oraya yanaşıyor ya da bir robot orada şarj olmak zorunda) robotunun günü yeniden kurulur: önce iş kendi saatinde, yeri olan herhangi bir yanaşma istasyonunun gidiş gelişleriyle; olmazsa başlangıcı istasyondaki bir robotun ayrıldığı ana kaydırılarak; o da olmazsa iş serbest talep gibi yeniden yerleşir (başka robot ya da başka gün). Yeniden kurulan işin nedeni `dock_full`'dur. En son kurulan iş önce onarılır, birer birer; aşım uyarısı (`charge_slots_exceeded`) yalnız onarılamayan taşmada kalır (filo simülasyonu: iki yerli istasyonda üçüncü robot). Ops'un bir robota ve güne taşıdığı (kilitli) iş o gün yerleşemiyorsa (yolda boş şarj yeri yok, ya da robot o gün çok günlü bir işin içinde) kilit olduğu gibi kalır, `capacity` uyarısı nedeniyle (`no_path`, `robot_busy`) verilir; planlayıcı çalışmaya devam eder.

### 6.5 Geçiş önerisi (gece çalıştırmasında)

Ev grupları: aynı evi olan robotlar. 14 günlük plan bittikten sonra:
- Her grup için **karşılanmayan iş** `U` (plansız kalan ya da `deadline_missed`/`capacity`/`no_path` uyarılı taleplerin tahmini iş dakikası; yalnız o grubun istasyonuna ağda başka istasyonlardan daha yakın parseller) ve robot başına önümüzdeki 7 gündeki **doluluk** (atanan dakika / kullanılabilir dakika).
- Bir grubun `U ≥ 480` dakikası varsa ve başka bir grupta doluluğu `< %25` olan, o işleri yapabilen bir robot varsa, en boş robot için o gruba geçiş önerilir. Robotun evinden hedefe ağda yol yoksa öneri yazılmaz.
- Sınırlar: gece başına grup başına en çok bir öneri; son 7 günde geçiş yapmış robot önerilmez; robotun açık geçişi varsa önerilmez; aynı öneri reddedildiyse 7 gün tekrarlanmaz.
- `reason`: `{u_min_target, utilization_source, robot_utilization, services, path_km, charge_stops, est_days}`; ekranda okunur cümleye çevrilir ("Güney'de 14 saatlik iş karşılanmıyor; MARABA-3'ün önümüzdeki 7 günlük doluluğu %10; yol 4,2 km, bir şarj durağı").
- Ops onaylayınca planlayıcı robotun kesinleşmiş işi olmayan en erken gününü geçiş günü yapar (`planned_day`): o gün iş yok, `transit` (ve `charge`) bacakları evden hedefe; gece hedefte. Sonraki günler yeni evle planlanır. Varış bildirilince §5.5. (D paketi: yeni günü onaydan sonraki **gece planı** seçer; gün içi planlar önerileri tuttuğu için onları kesin iş sayıp günü ufkun sonuna itiyordu; yeni gün zaten hiçbir zaman bugün değildir. Gün, yeni evde sonraki 3 gün için de yer olmasını ister; gün içi planlar seçilmiş günü olduğu gibi tutar.)
- Geçiş yürürken başarısız olursa (bacak `failed`): `relocation_failed`, ev değişmez, robot bulunduğu yerden ops'a istisna.

### 6.6 Çıktı

`PlannerOutput`'a `legs[]` (robot, gün, sıra, tür, düğümler, yollar, istasyon, başlangıç-bitiş), `relocationProposals[]`, `relocationDays[]`. Atama gerekçesine `path: {km, charge_stops, depot_id?, night_station_id}`. `fleet_planner_apply` bacakları ve önerileri yazar.

## 7. Gönderme ve robot protokolü

Şema adı değişmez (`orchados.robot/1`); hepsi geriye uyumlu ektir. Vektörler orchadOS `docs/robot-protocol/v1/` altında yazılır, maraba'ya aynen kopyalanır (`SHA256SUMS`).

### 7.1 Bacakların gönderilmesi

- Anahtar açık org'da gönderici sıradaki bacağın başlangıç saati gelince ve robot boşsa bacağı sipariş olarak gönderir: `transit` bacağı için `transit` görevi, iş bacağı için bugünkü iş görevi. Bir sipariş `done` olunca sıradaki bacak gönderilir. `charge` ve `night` bacakları sipariş değildir: `transit` görevinin sonunda yanaşma ile gerçekleşir.
- Uzun bir yol birden çok `transit` siparişine bölünür; her siparişin bütün geometrisi (site) ilk noktasından 4,5 km içinde kalır (robotun 5 km kuralına pay).
- `order.dock` yolunda yalnız iki yönlü (`bidirectional`) yollar kullanılır, çünkü robot aynı yoldan geri döner. Tek yönlü yollar yalnız `transit` bacaklarında.
- (D paketi) Bacak, robot `CHARGING` bildirirken gitmez (ajan şarj olurken her siparişi reddeder; tam dolunca, `DOCKED_IDLE`); her yol bacağı gerektirdiği bataryayı ister (dakikası + %15), yoksa planlayıcı çapadan şarj duraklı yeni yol kurar; yanaşan bir yolun hemen ardından ancak o siparişten sonra gelen durumla; evinden başka bir istasyona yanaşan yol planlanan başlangıcından en çok 15 dk önce gider (iş erken bittiyse istasyonun yeri rezervasyonundan önce alınmaz). O istasyon şu an doluysa bekler (saatini aşan bir iş gidiş gelişlerinde planın boş saydığı yerde şarj olmaya devam eder); doluluk planlayıcının saydığı gibidir: yanaşık robotlar, orada yaşayıp planda olanlar (`state.transit`, başarısız yoldan sonra plan dışı değil, modelin değerleri tam; ev merkezli robot evini yalnız oradayken tutar) ve iş siparişi açık (`dispatched`, `accepted`, `running`, `paused`) olup `order.dock`'u bu istasyon olan robotlar (düşük bataryada plansız saatte oraya şarja gelir; gece biçmeli filo simülasyonu planlanan saatini aşan bir işin şarjıyla bir geçiş yolunu iki yerli istasyonda üç robota çıkardı, `20261211100400`). Planlayıcı da saatini aşıp siparişi hâlâ açık bugünkü işin istasyon yerini planlanan bitişinden sonra şimdiden 60 dk ileriye kadar tutar (`V3_LATE_HOLD_MIN`, gün sonunu geçmez, her çalıştırma yeniden bakar). İstasyona yanaşan yol bacağı dakikası ve %5 ile gider (parselde yedeğin altına düşmüş robot da bir şarj istasyonuna ulaşsın), diğer yol bacakları %15 ile. Başlangıcından 30 dk sonra hâlâ dolu istasyon ya da robotun bulunduğu yerde (yanaşık değilken) şarj edemeyeceği batarya yüzünden bekleyen bacak için ops'a bir kez `dispatch_failed` / `leg_waiting` uyarısı düşer. Gün içi plan, gece planının seçtiği geçiş gününe iş geldiğini görürse geçişi yürütmez ve `capacity` / `no_relocation_day` uyarır; yeni günü sonraki gece planı seçer. İşsiz günün eve dönüşü de çalışma saatine sığmalıdır; sığmıyorsa robot bulunduğu istasyonda kalır.
- Bir `transit` bacağı başarısız olursa (`off_route`, `transit_far`, yanaşma hatası): robotun o günkü kalan bacakları `skipped`, `transit_failed` uyarısı ops'a düşer, robot bir istasyona yanaşıp `state.dock` bildirene ya da ops "istasyonda" diye işaretleyene (`ops_set_robot_current_station`) kadar planlanmaz.
- **Elle gönderme** (`ops_dispatch_robot_mission`, "Robota gönder"): anahtar açık org'da yalnız robot parselin içindeyse ya da girişine 15 m'den yakınsa (son `state.position`) kabul edilir; değilse `not_at_parcel` hatası ve ekranda "Planlayıcıya bırak ya da günü kilitle" önerisi. Kilitli gün ve `ops_move_plan_assignment` bugünkü gibi çalışır; bacaklar bir sonraki planlamada yeniden hesaplanır (kesinleşmemiş bacaklar dondurulmaz).

### 7.2 Sipariş eklemeleri

- **`site`'a yeni özellikler:** yanaşılacak istasyon `station` (`name: ST-…`, `heading_deg`) ve izlenecek yollar `route` (LineString; sunucu noktaları en çok 5 m aralıkla sıklaştırır). Adlar maraba saha dosyası kurallarına uyar.
- **`order.dock` (isteğe bağlı):** `{"station": "ST-…", "route": "<site route adı>"}`. Bu sipariş boyunca robotun şarj için döneceği istasyon ve o istasyona giden yol (iş siparişinde parselin girişinden istasyona). Batarya düşünce, `planner_evening`'de ve ilaçlamada dolum için robot buraya döner: parsel içinde serbest Nav2 ile rotanın başına, rotayı sıkı izleyerek istasyona. İstasyondan çıkınca (şarj sonrası `resume`, sabah `planner_morning`, dolum sonrası) **aynı rotayı ters yönde** izleyerek girişe döner, sonra parsel içinde serbest Nav2 ile işe katılır. Yoksa bugünkü davranış (robotun kendi `dock_id`'si). İlaçlamada `order.dock.station` dolum deposudur ve `params.spray.refill_at` onun dolum noktasıdır.
- **Yeni görev türü `transit`:** `{"type": "transit", "route": "<site route adı>", "area": "<site area adı, isteğe bağlı>", "params": {"dock": true, "max_offset_m": 3.0}}`.
  - İsteğe bağlı `area` (site `area` adı): rota bir parsel girişinden başlıyorsa sunucu parselin alanını da gönderir; robot bu alanın içindeyse önce alan içinde serbest Nav2 ile rotanın başına gider (iş bittiği yerden girişe). Robot rotanın başlangıcına 15 m'den uzak ve `area`'nın içinde değilse siparişi reddeder (`order_ack.reason = "transit_far"`).
  - Rotayı sıkı izler: çizgiden sapma `max_offset_m`'yi aşarsa durur, `state.errors`'a `off_route` yazar, görev `failed` (`order_result.message = "off_route"`). Varsayılan 3,0 m (NEO-6M'nin 2,5–5 m hatası; istasyonlarda RTK baz gelince düşürülür).
  - `params.dock = true` ise rota `order.dock.station`'ın staging noktasında biter; robot yanaşır, şarj akımı görülünce görev `done`. `false` ise rota sonunda `done` (ör. parsel girişi; sıradaki iş siparişi oradan başlar).
- Eski ajan `transit`'i bilmez ve reddeder (`unsupported_mission`); planlayıcı `state.transit` bildirmeyen robotu ağda planlamaz (`robot_no_transit`) ve bugünkü gibi ev-merkezli planlar.

### 7.3 Durum eklemeleri

- `state.dock`: robot yanaşmışken (`DOCKED_IDLE`, `CHARGING`) yanaştığı istasyonun adı (`ST-…`), değilse `null`. Eski ajan göndermez.
- `state.transit: true`: ajan `transit` görevini ve `order.dock`'u destekliyor (kamera `state.camera` kalıbı).

### 7.4 Vektörler

Geçerli: `order.transit.json` (dock'lu), `order.transit_no_dock.json`, `order.transit_from_area.json` (`area` ile), `order.coverage_dock.json` (`order.dock` ve site `station` + `route` ile iş), `state.docked_at.json` (`dock`, `transit`), `order_ack.transit_far.json`, `order_result.off_route.json`. Geçersiz: `order.transit_unknown_route.json` (sitede olmayan rota), `order.dock_unknown_station.json`.

## 8. Robot tarafı (maraba)

- `battery_supervisor`: yanaşılacak istasyon siparişten gelir (`order.dock`); sitedeki o adlı `station` pozu kullanılır. Dönüş: parsel içinde Nav2 ile `order.dock.route`'un başlangıcına, sonra rotayı sıkı izleyerek staging'e, sonra bugünkü yanaşma. `order.dock` yoksa bugünkü `dock_id` davranışı aynen. Siparişin sonunda eski siteye dönülürken son yanaşılan istasyon robotun yerel durumunda tutulur (bağlantısız düşük bataryada bilinen en son istasyon).
- `order.dock` rotasının ters yönde izlenmesi: istasyondan çıkınca (şarj sonrası, sabah sürdürmesi) girişe ve göreve dönüş.
- `transit` görevi: `area` içinden rotanın başına serbest yaklaşma, rota sıkı izleme (Nav2 `FollowPath` ya da sık noktalı hassas mod; yanal sapma izleme ve durma), sonunda isteğe bağlı yanaşma.
- `state.dock`, `state.transit` bildirimi; `transit_far`, `off_route` kodları.
- Simülatör: birden çok istasyon (AprilTag'li) ve iki istasyon arası `transit` + yanaşma kabul testi.
- Aynı pakette doğrulanacak bir şüphe: `parse_mission` bilinmeyen parametreyi reddediyor; orchadOS'un gönderdiği `params.work_width_m` (vektör `order.json`) robotta reddediliyor olabilir. Doğrulanır, öyleyse ajan tarafında düzeltilir (ayrı commit).

## 9. Ekranlar (web)

- **İstasyonlar** (`/operasyon/plan/istasyonlar`): tür (depo/şarj), yanaşma yönü, haritadan konum seçme (MapLibre, filo haritasının altlığı); depoda dolum noktası.
- **Ağ** (yeni, `/operasyon/plan/ag`): haritada istasyonlar, parsel girişleri (giriş noktası olan parseller), kavşaklar, yollar (taslak kesikli, onaylı düz, durumuna göre renk). Çizgi çizme ve düzenleme (uçlar düğümlere yapışır), kavşak ekleme, parsel girişini düğüm yapma, GeoJSON içe aktarma (öğret-kaydet), onaylama, kaldırma. Yol listesinde uzunluk ve hatalar. Yalnız `ops` düzenler; `field_staff` görür.
- **Filo haritası** (`/operasyon/filo`): ağ katmanı (aç/kapa), istasyon doluluğu artık `state.dock`'a göre (evine göre değil), yoldaki robotun panelinde bacak ("Kuzey istasyonuna gidiyor, 1,2 km kaldı"), geçişteki robota rozet. İstasyona tıklayınca istasyon paneli: yanaşmış ve gelen robotlar, planlı duraklar, evi burası olanlar, geçişle gelecekler ([filo haritası](2026-12-04-filo-haritasi-design.md) §4.5).
- **Plan** (`/operasyon/plan`): robot × gün ızgarasında günün bacak şeridi (yol gri, şarj sarı, iş renkli, gece istasyonu adı); geçiş önerileri kartı (gerekçe cümlesi, Onayla / Reddet, "Araçla taşındı"); ev değiştirme bugünkü `/operasyon/robotlar` seçimiyle de kalır (ops'un elle değiştirmesi geçiş kaydı açar, `origin = ops`, `mode = vehicle`).
- Metinler `apps/web/src/lib/i18n/messages/` altında Türkçe; uyarı kodlarının çevirileri.

## 10. Simülasyon

- `pnpm fleet-sim load --network`: "Filo sim ağ" senaryosu: bir depo, dört şarj istasyonu yaklaşık 6 km'lik bir şeritte, kavşaklar, onaylı yollar (biri `taught`), 8 robot (evler dağıtılmış), 40 parsel; iş yükü bir bölgede yoğun (geçiş önerisi çıkması için). Barındırılan test projesinde `fleet-sim` iş akışına `network` girdisi.
- Sahte robot (`tests/support/fake-robot.ts`): `transit` görevinde rotayı `travel_kmh` ile gerçekten yürür (ışınlanma yok), sonunda yanaşır ve `state.dock` bildirir; `order.dock` ile düşük bataryada istasyona yol üzerinden döner; `state.transit: true`.
- `run --approve-relocations`: önerileri sim içinde ops RPC'siyle onaylar.
- `status` özeti: robot başına km, şarj durakları, gece istasyonları; istasyon başına en yüksek eşzamanlı doluluk (`charge_slots`'u aşmamalı); yoldan sapma sayısı (0 olmalı); geçiş önerileri ve sonuçları.

## 11. Testler

- **Planlayıcı (birim):** gün içi yeniden planlamada çapa (dondurulmuş zincir), küçük ağlarda (3–6 düğüm) yol, şarj durağı, depo seçimi, gece yeri, şarj yeri sınırı (eşzamanlı), geçiş önerisi kuralları ve sınırları, `no_path`/`no_depot`/`no_berth`; anahtar kapalıyken v2 çıktısının değişmediği (mevcut testler aynen).
- **pgTAP:** tablolar, kısıtlar (uç 3 m, uzunluk, tür-kimlik uyumu), RLS (sahip ve izleyici hiçbir şey görmez; `field_staff` okur, yazamaz; başka org göremez), RPC'ler ve hata kodları, demo guard, `state.dock` → `current_station_id` ve geçiş `done` tetikleyicileri.
- **Entegrasyon:** anahtar açık org'da plan → bacaklar → `transit` siparişi (site `station` + `route`, `order.dock`) → sahte robot yürür → yanaşır → sıradaki bacak.
- **Protokol:** yeni vektörler iki tarafta da (web `protocol.test.ts`, maraba `test_protocol.py`) okunur ve doğrulanır.
- **e2e (Playwright):** ağ ekranında yol çizip onaylama; plan ekranında geçiş önerisini onaylama.
- **maraba:** birim (ayrıştırma, yanal sapma), simülatörde iki istasyon arası `transit` ve başka istasyona yanaşma.

## 12. Açık konular

- NEO-6M ile 3 m sapma sınırı dar tarla yolunda yetmeyebilir; gerçek sapma sahada ölçülecek. İstasyonlara RTK baz (platform §5.2) gelince sınır düşer.
- Aynı yolda karşılaşma ve staging noktasında sıra bekleme: ilk sürümde yok; yoğunluk ölçülünce yol rezervasyonu.
- Robotun parsel içinde girişten iş alanına ve geri gidişi bugün de serbest Nav2; ağ yalnız parseller arası.
- Küçük istasyonun güvenliği ve köy sorumlusunun görevleri (platform §6) bu tasarımın dışında.
- Geçiş eşikleri (`U ≥ 480`, `%25`, 7 gün) sentetik; simülasyon ve pilotla ayarlanacak.

## 13. İş paketleri

Bütün PR'lar entegrasyon dalı `claude/istasyon-agi`'ye açılır (bu belge o dalda); paketler incelenip o dala birleştirilir. `main`'e tek bir PR ile, sahibin kararıyla gider. maraba PR'ı maraba `main`'ine taslak açılır.

| Paket | İçerik | Bağımlılık |
| --- | --- | --- |
| **A. Ağ verisi ve ekranları** | §5 (anahtar, istasyon, ağ, `current_station_id`, geçiş tablosu ve RPC'leri, `plan_leg` ve `robot_mission` eklemeleri, uyarı kodları), pgTAP, `/operasyon/plan/istasyonlar` ve `/operasyon/plan/ag`, `veri-modeli.md`, `personel-kilavuzu.md` | yok |
| **B1. Planlayıcı motoru** | §6 saf TypeScript (`planner-v3`), tipler, birim testleri; v2 değişmez | yok (tipler bu belgeden) |
| **C. Protokol ve robot** | §7.2–7.4 vektörleri ve `arayuzler.md` (orchadOS), web `protocol.ts` doğrulayıcıları; maraba §8 | yok |
| **B2. Entegrasyon** | `fleet_planner_claim`/`apply` (v3 girdisi ve bacaklar), gönderici (bacak zinciri, site `station`/`route`, `order.dock`), ilaçlama deposu (§5.7), plan ekranı bacak şeridi ve geçiş kartı, filo haritası eklemeleri, entegrasyon testleri | A, B1, C (orchadOS kısmı) |
| **D. Simülasyon** | §10, e2e | B2 |

Sıra: A, B1 ve C birlikte; sonra B2; sonra D. Her paket bitince bağımsız bir inceleme ajanı okur; bulgular düzeltilir.
