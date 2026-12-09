# Robotların çalışma saatleri: 07.00–24.00

**Tarih:** 6 Aralık 2026 · **Durum:** ürün sahibinin kararı; uygulama bulut ajanlarında · **Entegrasyon dalı:** `claude/calisma-saatleri` (main'den, istasyon ağı #255 birleştikten sonra)

## 1. Karar ve gerekçe

Ürün sahibi: "Tüm robotlar 07.00–24.00 çalışabilir kabul edelim; hava şartları uygunsa çalışırlar." Bugün bütün robot işleri sabit 07.00–19.00'a sığdırılıyor (`fleet_planner_claim` girdisinde `workStartHour: 7, workEndHour: 19`), hava kuralları da yalnız gün doğumu ile batımı arasındaki pencereye bakıyor. Gerekçe kapasite: 120 dk iş, 90 dk şarj modelinde bir robot 12 saatte ~410 dk iş çıkarır; 17 saatte belirgin biçimde daha çok. İstasyonlar arası yol ve geçişler de akşam saatlerine kayabilir.

Taramayı yapan insan ekibi (`scan`) değişmez.

## 2. Uzman ajan önerileri ve cevaplar

Ziraat mühendisi ajanı gece saatleri için kurallar önerdi, bahçe sahibi ajanı sınadı (cevapları son karar; `docs/uzman-ajan-onerileri.md` bölüm 14'e yazılır). Sonuç:

| Hizmet | Aday saatler | Kural |
| --- | --- | --- |
| Biçme (`mowing`) | 07.00 ile gün doğumu + 30 dk'nın geç olanı → **24.00** | **Gece biçme açık (ürün sahibinin kararı, 6 Aralık 2026)**; uzman ajanların kapatma önerisi aşağıda. Gece saatlerini hava kuralları belirler: gece çiyi (`dew_night`, biçmede RH ≥ %95 `blocked`), açık akşamda don (`evening_frost`), gece donu. Gündüz biçmeye çiy kuralı eklenir (RH ≥ %90 `risky`). **Parsel gece sulanıyorsa gün batımından sonra biçme de yok** (§4.2). |
| İlaçlama (`spraying`) | 07.00 ile gün doğumu + 30 dk'nın geç olanı → 24.00; **iş en geç 23.00'te biter** | Gece terselmesi (`night_inversion`): gün batımından sonra ve gün doğumundan önce bulut < %70 ve rüzgâr < 3 m/s ya da rüzgâr < 1,5 m/s → `blocked`; bulut ≥ %70 ve 1,5–3 m/s → `risky`. Gece çiyi (`dew_night`). Mart–Mayıs'ta işten sonraki 12 saatte ≤ 0 °C → `risky` (`frost_after`). **Parselin yanında ev, arılık ya da alçak yerleşim varsa gün batımından sonra ilaçlama yok** (parsel işareti, §4.2). Tank 18.00–20.00'de hazırlanabilir; karışım geceyi tankta geçirmez (bugünkü kural). |
| Toprak işleme (`tillage`) | 07.00 → 24.00 | Tarımsal gece sınırı yok; mevcut çamur, don, donmuş toprak, yağmur, sis kuralları. **Parsel gece sulanıyorsa gün batımından sonra toprak işleme yok** (damla hattı ağaç dibinde, ıslak toprak kesek olur; parsel işareti, §4.2). Ağaç başına atlama nedenlerine `animal` eklenir. |
| Kiralama (`hourly_rental`) | Sahibin penceresi, 07.00–24.00 içinde | Bugünkü 07.00–19.00 sınırı 24.00'e genişler. |

Yaz öğle arası (sabit `summerMorningEnd` / `summerAfternoonStart`) robot hizmetlerinde kalkar; sıcak, ΔT ve öğleden sonra rüzgârı zaten saatlik kurallardır. Gece donu `frost.nightFromHour: 18` yerine önceki günün gün batımından sayılır; açık ve sakin akşamda T ≤ 3 °C biçme ve ilaçlamada `risky`.

Gece biçme: uzman ajanlar kapatmayı önerdi (kirpi Nisan–Ekim gece, tavşan yavrusu Nisan–Haziran, tosbağa gece otta kıpırdamadan yatar; kuru otta kıvılcımı gece gören olmaz). Ürün sahibi 6 Aralık 2026'da "tüm robotlar 07.00–24.00" kararını biçme için de korudu: gece biçme açık, parametre `PARAMS_V3.windows.mowingEndHour: 24`. `workability-v3` hiçbir projede çalışmadan değiştiği için sürüm aynı kaldı. Hayvan riski için kural yok; pilotta gözlenir (§8).

Sayıların hepsi kalibre edilmemiş uzman ajan önerisidir (bölüm 14.9 listesi).

## 3. Planlayıcıya saat aralıkları

Bugün planlayıcıya parsel × gün × hizmet için tek gün kararı gidiyor; iş günün 07.00'sinden itibaren yerleşiyor. 17 saatlik pencerede bu, sabah yağmurlu akşam kuru bir günde robotu yağmura gönderir. Bundan sonra `workability-v3` gün kararıyla birlikte o günün **saat dilimlerini** de verir:

```ts
// supabase/functions/_shared/workability/slots.ts (paket W)
export interface HourSlot { start: string; end: string; cls: "ok" | "risky"; codes: string[] }
export interface DaySlots { verdict: DayVerdict; slots: HourSlot[] }
export function hourSlots(
  forecast: ForecastInput, now: string, activity: RobotActivity,
  parcels: ParcelFacts[], // konum, gece ilaçlama ve gece sulama işaretleri
  opts?: { sprayHours?: Record<string, number> }, // istek id -> D (ilaçlamanın süresi, saat)
): Record<string, Record<string, DaySlots>>; // parsel id -> gün (YYYY-MM-DD) -> ...
```

- Biçme ve toprak işleme bölünebilir: en kısa dilim 1 saat; gün `suitable` ⇔ ≥ 1 saatlik dilimlerdeki `ok` toplamı ≥ 3 saat; `risky` ⇔ `ok` + `risky` toplamı ≥ 2 saat; değilse `unsuitable`. Çok günlü iş dilimlere yayılır; robot için ardışık saat şartı yok.
- İlaçlama bölünmez: tek kesintisiz `ok` dizisi ≥ ⌈D⌉ saat (D bilinmiyorsa 3); `risky` için 2 saat. Dilim 23.00'ü geçmez.
- Planlayıcı girdisinde yeni, isteğe bağlı alan `hourSlotsBy: Partial<Record<JobActivity, Record<parcelId, Record<day, HourSlot[]>>>>`. Yokken bugünkü gibi bütün pencere (golden test bayt bayt aynı kalır). Varken iş yalnız dilimlere yerleşir; `risky` dilimler, bugünkü `risky` gün geçişi gibi, yalnız ikinci geçişte kullanılır. Dilim dışındaki saatlerde robot yol, şarj ve bekleme yapabilir.
- Gönderim anı denetimi (11.4'e ek): ilaçlamada gün batımından sonraya uzanan işte `night_inversion` en yeni tahminle yeniden hesaplanır, `blocked` saat varsa iş bekletilir; iş sonu ≤ 23.00. **Biçme ve toprak işlemede yeni hafif denetim:** gönderimde ve şarjdan işe dönüşte önümüzdeki 2 saatte yağış ≥ 0,2 mm, `wind`/`frost` `blocked`, sis ≥ %50 ya da biçmede `dew_night` `blocked` varsa iş bekletilir, saat başı yeniden bakılır; tahmin 12 saatten eskiyse bekletilir. Planlayıcı girdisinde `sprayHolds` gibi `lightHolds` (istek id → nedenler).
- Tahmine bulutluluk eklenir (MET `cloud_area_fraction`); yoksa "açık gökyüzü" varsayılır (temkinli taraf).

## 4. Veri

### 4.1 Çalışma saatleri

`fleet_planner_org`'a `work_start_hour smallint not null default 7`, `work_end_hour smallint not null default 24` (`0 ≤ start < end ≤ 24`). `fleet_planner_claim` sabit 7/19 yerine bunları verir. Arayüzde değiştirilmez (bütün org'lar 07.00–24.00); test ve simülasyon için veritabanında değiştirilebilir. Mevcut org'lar migration'la 24'e geçer.

### 4.2 Parsel işaretleri

Parsele iki işaret (personel ve ops parsel sayfasından işaretler, sahip görür; varsayılan kapalı):
- `night_spraying_blocked`: yanında ev, arılık ya da alçak yerleşim var; gün batımından sonra ilaçlama yok.
- `night_irrigated`: parsel geceleri sulanır (damla hattı ağaç dibinde); gün batımından sonra toprak işleme ve biçme yok (biçme, gece biçme açılınca eklendi).

Yeri ve adı `docs/veri-modeli.md`'de tartışılır (paket W karar verir, `parcel` tablosuna sütun ya da ayrı tablo). Demo kilidi kuralları geçerli.

## 5. Planlayıcı, gönderim, akşam düzeni

- Çalışma saatinin sonu 24.00: çok günlü iş 24.00'te duraklatılır (`planner_evening`), robot 24.00'e kadar istasyona varacak şekilde planlanır; sabah 07.00'de sürer (`planner_morning`). `planner-v3`'te günün sonu evde ya da gece istasyonunda 24.00'e kadar.
- Gece planı 20.00'de kalır (sahibe bildirim akşam gider, gece değil). Artık robotlar 20.00'de çalışıyor: gece planı bugünün kalan, kesinleşmiş ve gönderilmiş işlerine dokunmamalı (bugüne kadar saat dışında koştuğu için gizli bir varsayım olabilir; testle sabitlenir). 20.00'den sonra gelen talep bugüne eklenmez.
- D paketinin açık bulgusu (iki günlük işin ikinci günü gece yarısını geçti) gün sonu 24.00 olunca doğrudan gün sınırına denk gelir: kökü bulunup düzeltilir.
- Kiralama penceresi doğrulaması 07.00–24.00.
- Geç kalan kesinleşmiş iş (gece biçme açılınca fleet-sim'in bulduğu): robot parsele planlanan başlangıçtan sonra vardı, işin kesinleşmiş saatleri artık gece yarısından önce bitmiyordu. Gönderim işi gün sonuna kadar bekletiyor, donmuş saatler ise robotu parsel girişinde tutuyordu; eve yürüyüş gece yarısını geçti ve robot geceyi dışarıda geçirdi. Kural (`affected`, `late_start`): bugünün tek günlük kesinleşmiş işi başlangıcında gönderilmediyse ve saatlerinin uzunluğu şimdiden gün sonunu geçiyorsa iş şimdiden yeniden yerleştirilir (sığarsa bugün, sığmazsa iki güne bölünür ya da başka güne gider), robotun günü istasyonda biter.
- Saatini aşan gönderilmiş iş (aynı simülasyonun bulduğu): işin siparişi düşük bataryada yalnız `order.dock` istasyonuna şarja gider; planlanan bitişten sonra o yer boş sayılıyor, bir geçiş yolu yer varken gönderiliyor ve iki yerli istasyonda üç robot oluyordu. Gönderimdeki doluluk sayımı (`private.fleet_station_full`, `20261211100400`) siparişi açık ve `order.dock`'u o istasyon olan robotu da sayar; `planner-v3` bugünkü işin saatini aşıp hâlâ açık siparişinin işini ve istasyon yerini şimdiden 60 dk ileriye kadar uzatır (`V3_LATE_HOLD_MIN`, gün sonunu geçmez).
- Kısa son gün (aynı simülasyon): iki günlük işin ikinci günü 10 dakikaydı (07.53–08.03). Planlayıcının duraklattığı iş, gün bitişinden duraklatma payı kadar önce (10 dk) son devam ettirme saatine sahipti; bu saat dilimin başlangıcına denk geldi, 10 dakikalık çalıştırmaların hiçbiri aralığa düşmedi, iş bütün gün duraklatılmış kaldı ve robot yanaşma istasyonunda yattı (yeri başka robota verildi). İşin son gününde devam ettirme artık dilimin başlangıcından günün kendi duraklatma payına kadar açık (iş bitirilir, dilim sonunda yanaşma gerekmez); planlayıcı açık siparişi saatini aşan her işin yerini de şimdiden ileriye tutar.
- Kesinleşmiş işine yürüyen robotun varsayılan günü (aynı simülasyon): gönderilmiş yolu bir parselin girişinde biten robotun günü, aynı çalıştırmada sonradan o işten kurulur; o ana kadar planlayıcı onun yerine varsayılan bir gün (girişten eve yürüyüş) koyuyordu. Bu yürüyüş yoldaki bir istasyonda şarj oluyor ve o yeri tutuyordu; daha önce yerleşen başka bir robotun kesinleşmiş işi kendi yanaşma istasyonunu dolu görüp başka istasyona geçiyor, sipariş o istasyonla gidiyor ve istasyonda yerinden fazla robot oluyordu. Kural: bugünkü işi kesinleşmiş ve çapası istasyon dışında olan robotun geçici varsayılan günü yer tutmaz; son plandaki varsayılan günler eskisi gibi hesaplanır.
- Hiçbir istasyonda yeri olmayan kesinleşmiş çok günlü iş (aynı simülasyon): kendi istasyonunda ikinci günü bir dakikalık bir çakışma vardı; işin kendi istasyonu da yakındaki diğer istasyon da sıkı denetimden geçemeyince iş en son denenen istasyona geçiyordu, orada başka bir işin robotu ve sakini bütün gün yer tutuyordu ve seçim her çalıştırmada ikisi arasında gidip geliyordu. Kural (`frozenMulti`): hiçbirinde yer yoksa iş kendi istasyonunda kalır ve aşım uyarılır (istasyon ağı tasarımı §6.4'ün yazdığı gibi).
- Kesinleşmiş işe düşük bataryayla yürüyüş (aynı simülasyon): kesinleşmiş işin yürüyüşü bataryaya bakmıyordu; robot 79 dakikayla doğrudan yürüdü, girişe 23 dakikayla vardı, en yakın istasyon 41 dakika uzaktaydı; iş sonra başka yere yerleşince robot üç gün parselde kaldı. Kural (`frozenJob`): yeni işteki gibi robot girişe, oradan yanaşma istasyonuna yürüyecek bataryayla varır; gerekirse yolda şarj olur.
- Gün sonunda pay (istasyon ağı filo simülasyonu): ağdaki robotun günün son işi 23.51'de bitecek, 6 dakikalık yürüyüşle 23.57'de gece istasyonuna yanaşacaktı. İş 6 dakika uzun sürdü; 23.50'deki çalıştırma işi zamanında buldu, sonraki çalıştırma 24.00'teydi ve robot gece yarısından sonra yanaştı. Planlayıcı 10 dakikada bir çalıştığından bu üretimde de olur. Kural (`DAY_END_MARGIN_MIN`): ağdaki robotun planlanan günü çalışma saatinin sonundan bir çalıştırma (10 dk) önce biter; iş, yürüyüş ve şarj durakları 23.50'ye göre yerleşir, geciken işin akşam duraklatması da buna göre hesaplanır. Ev merkezli robotlar (`planner-v2.1`) eskisi gibidir.
- Günün son saati (aynı simülasyon): `workability-v3` bugünü bir sonraki tam saatten değerlendirdiğinden 23.01–23.59 arası bugünün dilimleri boş gelir. Planlayıcı bunu havanın boşluğu sayıp çok günlü işi 23.10'da, planlanan bitişinden 43 dk önce duraklatıyordu; ertesi sabahın payı uzamadı, iş saatlerce aştı ve yanaşma istasyonundaki yer başka işe verilmişti (iki yerli istasyonda üç robot). Kural: günün son saatinde boş gelen gün süren işi duraklatmaz (iş planlanan bitişine kadar çalışır); önceden duraklatılmış iş bu saatte sürdürülmez.
- Yöntem sürümü: saat dilimleriyle yerleştirme bir kural değişikliğidir. `hourSlotsBy` varken çalıştırma yeni bir yöntem sürümüyle kaydedilir (adı paket P seçer, örn. `planner-v2.1` / `planner-v3.1`; `plan_run`'a hava sürümü `workability-v3` da yazılır). Golden test girdileri (dilimsiz) eski sürümle aynı çıktıyı verir.

## 6. Sahibe bildirim

Bahçe sahibi cevabı: gece bildirim istemez; akşam üstü bir haber, sabah bir özet ister; gece ancak gerçek acilde aranır.

- **Akşam haberi:** saat 18.00'de (yerel), o akşam gün batımından sonraya uzanan işi olan her parselin sahibine tek mesaj: hangi iş, hangi saat aralığı ("Bu akşam 19.30–23.00 arası Şark Kıraç parselinde ilaçlama"), bekçiye ve komşuya haber vermesi hatırlatması. 18.00'den sonra akşama eklenen işte haber gönderilmez (planlayıcı bu durumda akşam işini zaten yeni eklemez; 20.00 kuralı).
- **Sabah özeti:** 08.00'de, gün batımından sonra çalışılan parsellerin sahiplerine: ne bitti, ne kaldı, sorun oldu mu.
- **Sessiz saatler:** sahibe giden robot ve planlayıcı mesajları 22.00–08.00 arası bekletilir, 08.00'de gider. Acil sınıfı (yangın ya da duman, robotu biri götürdü ya da kurcaladı, robot bahçeden çıktı, ilaç döküldü) şimdilik yok; sessiz saatin istisnası olarak tasarımda bırakılır, robot o olayları bildirmeye başlayınca eklenir.
- Mesajlar `private.message_outbox` ve `send-notifications` yolundan; metinler `apps/web/src/lib/i18n/messages/`.

## 7. Paketler

Hepsi `claude/calisma-saatleri`'ne PR açar; her biri bağımsız ajanla incelenir, sonra birleşir. Migration zaman damgaları önceden ayrıldı (çakışmasın diye): W `20261211100000`, P `20261211100100`, N `20261211100200`.

> Not (paket P): N önce birleştiği için P'nin migration'ı ayrılan `20261211100100` yerine `20261211100300_robot_working_hours.sql` oldu (CI'ın sıra denetimi; P N'ye, N P'ye dayanmaz).

| Paket | Kapsam | Dokunduğu yerler |
| --- | --- | --- |
| **W** hava | `workability-v3` (§2, §3): pencereler, `dew_night`, `night_inversion`, gece donu, `frost_after`, bulutluluk, `hourSlots`, hafif gönderim denetimi fonksiyonu (`lightDispatchCheck`), ilaçlamada G8/G9; parsel işaretleri (migration, personel ve ops parsel ekranı, sahip görür); ops hava ve takvim ekranlarında yeni pencereler ve dilimler; `docs/uzman-ajan-onerileri.md` §14 (öneri + bahçe sahibi cevapları), `docs/calisma-takvimi.md`, `docs/veri-modeli.md` | `supabase/functions/_shared/workability/**` (ve web'deki karşılığı), `weather-forecast`, tahmin tablosu |
| **P** planlayıcı | §4.1, §5; planlayıcıda `hourSlotsBy` ve `lightHolds` (v2 ve v3), handler'ın W fonksiyonlarını çağırması (W birleşmeden önce tipler ve testlerle; W birleşince bağlanır), akşam duraklatması 24.00, gece planı testleri, D'nin açık bulgusu, kiralama 07.00–24.00, plan ve filo ekranlarında saat eksenleri ve seçiciler, ekranlardaki "19.00"/"20.00" metinleri, `fleet-sim` (rapordaki 07.00–19.00, sahte robot, entegrasyon testleri 07.00–24.00), `docs/personel-kilavuzu.md`, `docs/deployment.md`, filo planlayıcı tasarımına not | `supabase/functions/_shared/planner/**`, `fleet_planner_*` SQL, `apps/web/src/app/operasyon/**`, `apps/web/scripts/fleet-sim/**`, `tests/**` |
| **N** bildirim | §6: akşam haberi, sabah özeti, sessiz saatler (pg_cron işleri, outbox), metinler, sahip portalında talep sayfasında planlanan saat aralığı; `docs/kullanim-kilavuzu.md` sahip bölümü | bildirim SQL'i, `send-notifications`, sahip portalı |

Sıra: W, P, N birlikte; P'nin handler bağlantısı W birleşince. Sonra entegrasyon dalında `fleet-sim --network` ve normal `fleet-sim` yerelde bir gün 07.00–24.00; main'e tek PR, birleştirme ve yayın ürün sahibinin kararıyla.

## 8. Kapsam dışı

- Gece biçmede hayvan (kirpi, tavşan yavrusu, tosbağa) ve kuru otta kıvılcım riski için kural ya da algılama: yok, pilotta gözlenir (§2).
- Gece acil arama (robot o olayları henüz bildirmiyor).
- Robotta ışık, kızılötesi kamera, gece uzaktan sürüş.
- Hasat dönemi (Ağustos–Eylül) gece hırsızlık ve sahipsiz köpek riski: bahçe sahibi uyardı; şimdilik kural yok, pilotta gözlenir.
