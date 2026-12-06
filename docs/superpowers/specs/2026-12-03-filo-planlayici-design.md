# Filo planlayıcısı (İP23): tasarım

> **Not (6 Aralık 2026, çalışma saatleri, paket P):** Çalışma saatleri artık sabit 07.00–19.00 değildir: `fleet_planner_claim` org'un `fleet_planner_org.work_start_hour` ve `work_end_hour`'unu verir (bütün org'lar 07.00–24.00). Akşam duraklatması günün sonundan (24.00) bir çalıştırma ve ev merkezli robotta yol süresi kadar önce yapılır; kaçarsa gece yarısından sonra yapılır; son gününde (ya da tek günlük) olup gün sonunda hâlâ süren iş de duraklatılır ve ertesi sabah sürdürülür (fleet-sim'de bulundu: robot plandan yavaş, iş gece yarısını geçiyordu); `planner-v3`'te gün evde ya da gece istasyonunda 24.00'e kadar biter. Gece planı 20.00'de kalır; o saatte robotlar çalışırken bugünün kesinleşmiş ve gönderilmiş işlerine, bacaklarına ve duraklatmalarına dokunmaz (testle). Planlayıcı girdisine `workability-v3`'ün saat dilimleri (`hourSlotsBy`) ve hafif gönderim denetiminin bekletmeleri (`lightHolds`) eklenir; varken iş yalnız dilimlere yerleşir ve çalıştırma `planner-v2.1` / `planner-v3.1` olarak kaydedilir (`plan_run.workability_version`). Kiralama (`hourly_rental`) dilim kararlarını almaz. Biçme, ilaçlama ve toprak işleme dışındaki hizmetler (claim'de `mowing` faaliyetine eşlenir) biçmenin dilim kurallarını alır: gece çalışmaz, gece çiyi kuralı uygulanır (bilinçli karar: bahçede gece çalışan robotun yaban hayatı ve görünürlük gerekçeleri biçmeyle aynı). Ayrıntı: [2026-12-06-calisma-saatleri-design.md](2026-12-06-calisma-saatleri-design.md) §3–§5.

Tarih: 3 Aralık 2026. Filo platformunun Aşama 2'si ([robot-filo-platformu.md](../../robot-filo-platformu.md) §7, §12). Önceki işler: robot köprüsü ([tasarım](2026-12-02-robot-koprusu-design.md)), gerçek robottan önceki eksikler ([tasarım](2026-12-03-robot-saha-hazirligi-design.md)).

## 1. Amaç ve gerekçe

Bugün ops her biçme talebine elle bir tarih koyuyor (`ops_schedule_service_request`) ve işi "Robota gönder" ile tek tek robota yolluyor. Hedef: hangi işin hangi robot tarafından ne zaman yapılacağına orchadOS'un kendisinin karar vermesi. Planlayıcı akşam ertesi günün planını çıkarır, işleri vakti gelince robotlara kendisi gönderir, gün içinde aksaklıkta yeniden planlar. Ops yalnız istisnaya bakar. Gerekçe, filo platformunun "insan istisnada" kararı: yüzlerce robot en az operatörle yönetilecek.

## 2. Sahip kararları (3 Aralık 2026)

1. **Robotlar istasyon kümesinde yaşar.** Köydeki istasyonda bekler ve şarj olur, menzildeki parsellere kendileri gider, işi bitirince döner.
2. **Sahip hizmeti seçer, robotu planlayıcı seçer.** Talep formunda robot modeli seçimi kalkar; fiyat robota değil hizmete bağlanır (`robot-filo-platformu.md` §11 soru 1 böyle kapanır; İP15'teki "sahip robotu seçer" kararı değişir).
3. **Plan kendiliğinden yürür.** Ops planı görür; isterse işi kilitler, başka güne ya da robota taşır. Müdahale etmezse işler robotlara kendiliğinden gider. Ops'a yalnız planlayıcının çözemediği durumlar düşer.
4. **Sahip işin gününü bir gün önceden öğrenir.** Ertesi günün planı kesinleşince sahibe tek bildirim gider. Gün içi yeniden planlama aynı gün saati kaydırabilir; sahibe ikinci bildirim gitmez.
5. **Kurallı planlayıcı, Supabase içinde** (yaklaşımlar §4).
6. **Bir günde bitmeyen parseli aynı robot ardışık günlerde bitirir.** Parsel bölümlere ayrılmaz; sahip tek başlangıç günü ve tahmini gün sayısını öğrenir. Robot o günlerde başka iş almaz.
7. **Tutarı olmayan talep kesinleşmez.** Kesinleşme, tutar ve tarihle verilen onaydır (H37). Ops tutarı talep gelince bir kez girer (bugünkü gibi); planlayıcı yalnız tutarı olan talepleri kesinleştirir, tutarsızlar `no_price` uyarısıyla ops'a düşer. Biçme fiyatı yayımlanınca tutar fiyat listesinden gelir ve bu adım kalkar.
8. **Kesinleşmiş iş başka güne kayarsa** sahibe hemen kısa bir "iş ertelendi" mesajı gider; yeni gün yine bir gün önceden, kesinleşince bildirilir.

## 3. Hedefler, hedef olmayanlar, kabul edilemezler

**Hedefler**
- Planlanabilir her biçme talebi, son gününden önce, yapabilen bir robota ve güne yazılır.
- Plan her gece kendiliğinden çıkar; ertesi gün kesinleşir, işler saatinde robota gider.
- Robot reddederse, görev düşerse, robot pasifleşir ya da bağlantısı kesilirse, robot kendini duraklatırsa ya da hava o gün için uygunsuz olursa plan dakikalar içinde yenilenir.
- Her atamanın gerekçesi okunur ("neden bu robot, neden bu gün").
- Ops bir ekranda günleri, robotları ve işleri görür, kilitler, taşır.

**Hedef olmayanlar**
- En iyi (optimal) plan. Pilot küme (bir istasyon, 3–5 robot, onlarca parsel) için kurallı plan yeter; çözücü sonra değişebilir.
- Robotun parseller arasında yol alması (maraba'da yok; ayrı robotik iş). Planlayıcı yol süresini tahminle hesaplar.
- Görev bitince istasyona dönüş (maraba'da yok). Simülasyonda sahte robot döner.
- Biçme dışındaki hizmetler. Model yetenekleri genel tutulur, ama yürütülen tek hizmet biçme.
- Sahibin saat seçmesi, robotlar arası trafik, çok istasyonlu kümeler arasında iş kaydırma.
- Sağlayıcı (pazar yeri) tarafı, gelir paylaşımı, kalite puanı.

**Kabul edilemezler** (çalışsa bile başarısızlık sayılır)
- Robotun hava "uygunsuz" iken işe gönderilmesi.
- Bir talebin sessizce plansız kalması: planlanamayan her talep ops'un önüne nedeniyle düşer.
- Sahibe aynı iş için birden çok gün bildirimi.
- Ops'un her gün planı onaylamak zorunda kalması.
- Ops'un kilitlediği bir atamanın planlayıcı tarafından değiştirilmesi.

## 4. Yaklaşımlar

1. **Kurallı planlayıcı, Supabase içinde (seçildi).** Bir Edge Function (`fleet-planner`); pg_cron ve olaylarla tetiklenir; açık sıralı kurallar. Yeni sunucu yok, karar açıklanabilir. Bedeli: büyük filoda en iyi planı bulmaz.
2. **Python ve OR-Tools, ayrı serviste.** En iyi planı arar, ama sürekli çalışan bir sunucu ister (yok); GitHub Actions ile gün içi yeniden planlama dakikalarca gecikir.
3. **Karışık:** gece OR-Tools, gün içi kurallar. İki mantığın bakımı; pilot için fazla.

Tablolar çözücüden bağımsızdır: filo büyüyünce kural motoru OR-Tools'la değiştirilir, tablolar ve ekranlar kalır. Her plan, onu üreten yöntem sürümünü taşır (`planner-v1`).

## 5. Tasarım

### 5.1 Yeni kavramlar (veri modeli; ayrıntı [veri-modeli.md](../../veri-modeli.md)'ye yazılır)

- **İstasyon (`station`):** org, ad, konum (nokta), şarj yeri sayısı, etkin. Robot bir ana istasyona bağlanır (`robot.home_station_id`). Kayıt ve düzenleme ops ekranından.
- **Model özellikleri (`robot_model`'e eklenir):** biçme hızı (m²/saat), batarya ile çalışma süresi (dk), şarj süresi (dk), yol hızı (km/saat), istasyondan en uzak menzil (km). MARABA-I için başlangıç değerleri simülasyondan; gerçek robotla güncellenir.
- **Plan çalıştırması (`plan_run`):** ne zaman, neden (gece, olay türü), yöntem sürümü (`planner-v1`), girdi özeti, sonuç sayıları. Silinmez.
- **Atama (`plan_assignment`):** talep, robot, başlangıç günü ve tahmini gün sayısı (karar 6: büyük parsel aynı robotla ardışık günler), her gün için planlanan başlangıç ve bitiş, sıra, durum (`proposed` → `committed` → `dispatched` → `done` | `failed` | `moved`), kilit (ops), gerekçe (yapılandırılmış: kural ve değerler), hangi çalıştırmanın ürettiği. Yeniden planlama eski atamayı silmez, `moved` yapar ve yenisini ekler. Bir talebin tek açık ataması olur.
- **Planlanamayan talep uyarısı:** çalıştırma başına, talep ve neden kodu (`no_capable_robot`, `out_of_range`, `no_boundary`, `no_price`, `deadline_missed`, `weather`, `weather_unknown`, `capacity`).
- **Açma anahtarı:** planlayıcı org başına bir anahtarla açılır (`fleet_planner_enabled`, varsayılan kapalı; `garden_changes_enabled` gibi). Kapalıyken bugünkü elle yol aynen çalışır.
- Yeni her tablo `private.attach_demo_guard(...)` çağırır; demo org'u planlanmaz.

### 5.2 Talepten işe

- Talep formundan robot modeli seçimi kalkar. Fiyat yayımlanmışsa hizmetin "Tüm robotlar" satırından (İP15'te zaten var) gelir; yayımlanmamışsa ops tutarı girer (karar 7). Eski taleplerdeki `robot_model_id` kalır; planlayıcı onu kısıt olarak uygular, yeni taleplerde boştur.
- Planlayıcı yalnız `requested` talepleri alır. Ön talepler (`pre_request`) bugünkü gibi kalır: bağlayıcı değildir, sezon açılınca sahip talebe çevirir (H37 f).
- **En erken gün:** yasal en erken gün. Sahip erken ifayı işaretlemediyse talepten 15 gün sonrası (cayma süresi, H37; `ops_schedule_service_request`'in bugünkü kuralı); işaretlediyse ertesi gün. Aynı gün iş yoktur: sahip günü bir gün önceden öğrenir.
- **Son gün:** en erken günden itibaren `preferred_window`'a göre: `asap` 3 gün, `within_2_weeks` 14 gün, `within_month` 30 gün, `flexible` hizmetin sezon sonu (`service_type_season`).
- **Elle yol:** ops'un `ops_schedule_service_request` ile verdiği tarih o güne kilitli bir atamadır (robotu ve saati planlayıcı seçer, ops seçtiyse o). "Robota gönder" ops'un elle müdahalesi olarak kalır; ops elle gönderirse planlayıcı robotu meşgul ve atamayı `dispatched` sayar. Planlayıcı açıldığında zaten `scheduled` olan talepler kilitli atama olarak alınır.
- **İş süresi:** biçilecek alan / modelin biçme hızı, artı istasyondan gidiş ve dönüş (kuş uçuşu × 1,4 / yol hızı). Alan parselin onaylı sınırından.
- Planlayıcı yalnız onaylı sınırı ve konumlu ağaçları olan parselleri planlar (gönderme bugün de bunları istiyor); olmayanlar `no_boundary` uyarısıdır.

### 5.3 Kurallar (`planner-v1`)

Planlama ufku 14 gün; yalnız yarın kesinleşir, sonrası öneridir.

1. Kilitli ve kesinleşmiş atamalar sabittir.
2. Bekleyen talepler son güne göre sıralanır (eşitlikte eski talep önce).
3. Her talep için en erken uygun gün ve robot aranır:
   - robotun modeli hizmeti yapabilir (`service_type_robot_model`) ve talepte model varsa o model;
   - parsel robotun istasyonunun menzilinde;
   - o gün için hava (İP20 `workability-v1`, biçme işi) `unsuitable` değil; `risky` gün ancak son güne kadar uygun gün yoksa seçilir. Tahmin ufku (9 gün) dışındaki günlerde ya da kararı olmayan günde hava bilinmiyor sayılır: öneri için engel değildir, ama yarının atamaları hava kararı olmadan kesinleşmez (`weather_unknown`, ops'a düşer);
   - talebin tutarı var (karar 7); yoksa atama öneri kalır ve `no_price` uyarısı verir;
   - robotun o günkü süresine sığar: çalışma saatleri (07:00–19:00, yerel), bataryanın taşıdığı iş + şarj araları;
   - istasyonun şarj yeri sayısı aşılmaz.
4. Aynı gün aynı robotun işleri istasyondan en yakın parselden başlayarak sıralanır.
5. Son güne sığmayan talep yine en erken güne yazılır ve `deadline_missed` uyarısı verir; hiç sığmayan `capacity`.
6. Her atamaya gerekçe yazılır (hangi kural, hangi değerler, elenen adaylar ve nedenleri).

### 5.4 Ritim ve tetikler

- **Gece (20:00 yerel, pg_cron):** 14 günlük plan yeniden hesaplanır, yarının atamaları `committed` olur. Sahibe bildirim yalnız `committed` anında gider (bugünkü ziyaret bildirimi bu anda tetiklenir; sahip tarihi önceden öğrenmez).
- **Gün içi (olay ve 10 dakikada bir):** robot reddi (`charging`, `busy`, `undock_failed`…), görev `failed`/`aborted`, robot pasif ya da 15 dakikadır sessiz (sessizlik çalışma günü başlayınca, 07:00'den itibaren sayılır: gece istasyonda sessiz kalan robot bugünün kesinleşmiş işini kaybetmez; 07:00'de hâlâ sessizse kaybeder ve uyarı o zaman çıkar), robot kendini duraklattı, bugünün havası `unsuitable` oldu. Yalnız bugünün kalan işleri ve etkilenen robotlar yeniden planlanır; bugün içindeki saat değişikliği sahibe bildirilmez. Kesinleşmiş bir iş başka güne kayarsa karar 8 uygulanır: hemen "ertelendi" mesajı, yeni gün kesinleşince bildirim. Talep o arada `scheduled` kalır (sözleşme kurulmuştur); yeni gün kesinleşince `scheduled_date` güncellenir.
- **Yeni talep:** gece planına girer. 20:00'den sonra gelen talep, ops taşımazsa kesinleşmiş yarına eklenmez.
- **Gönderme:** robotun sıradaki işinin başlangıç saati gelince ve robot boşsa planlayıcı işi gönderir (bugünkü `ops_dispatch_robot_mission`'ın servis tarafındaki eşi; aynı denetimler). Bir iş `done` olunca sıradaki iş gönderilir.
- **Çok günlük iş (karar 6):** çalışma saati bitince planlayıcı görevi duraklatır ve robotu istasyona gönderir; ertesi sabah aynı görevi sürdürür (maraba'nın şarjdan sonra kaldığı yerden sürme davranışı; simülasyonda doğrulanır). Planlayıcı yalnız kendi akşam duraklatmasını sürdürür.
- **Robotun kendi duraklatması** ("3 waypoints in a row failed" gibi) otomatik sürdürülmez: robot takılmıştır, ops'a istisna olarak düşer; robotun o günkü kalan işleri başka robota ya da güne kaydırılır.
- Tetik yolu bugünkü kalıptır: pg_cron ve tetikleyiciler `net.http_post` ile Edge Function'ı çağırır (Vault'ta adres ve `orchados_cron_secret`, `weather-forecast` gibi). Çakışan çalıştırmalar kilitle tekilleştirilir.

### 5.5 Ops ekranı (`/operasyon/plan`)

- Gün × robot zaman çizelgesi (bugün ve önümüzdeki 14 gün): her iş parsel, saat aralığı, durum, kilit.
- İşi kilitle / kilidi aç, başka güne ya da robota taşı (taşınan iş kilitlenir).
- "Neden?" ile atamanın gerekçesi.
- Uyarılar listesi: planlanamayan talepler nedeniyle; ops elle tarih ve robot verebilir (eski elle yol kalır).
- Son çalıştırma: ne zaman, neden, kaç atama değişti.
- İstasyonlar: kayıt ve düzenleme; robotlar sayfasında ana istasyon seçimi.

### 5.6 Doğrulama

- Kural motoru birim testleri: sabit girdilerle (robotlar, istasyon, talepler, hava) beklenen atamalar ve uyarılar; her kural ve her kabul edilemez için en az bir test.
- pgTAP: tablolar, yetkiler, demo koruması, `committed` anında tek bildirim.
- **Sahte filo, uçtan uca:** web testlerindeki sahte robot sürücüsünden 3–5 robot, bir istasyon, 20–40 parsel, sentetik hava; birkaç günlük planı saat ilerletilerek koşturan bir test ya da betik. Ölçülen: plansız kalan talep, son günü kaçan talep, robot doluluk oranı, olay sonrası yeniden planlama süresi.
- Tek robotun gerçek sürüşü maraba simülatöründe (robot köprüsünün e2e'si), yol süresi tahminle.

## 6. Kısıtlar

- Migration'lar ve demo koruması `CLAUDE.md` kurallarına uyar; servis rolüyle yazan Edge yolu demo claim'ini reddeder.
- Hava kural motoru bugün web kodunda (`apps/web/src/lib/workability/`). Edge Function'dan kullanılabilmesi için ortak bir yere taşınır (`supabase/functions/_shared/`, `forecast` gibi), web oradan içe aktarır.
- Edge Function'ın süre sınırları (barındırılan projede CPU ve duvar saati) pilot ölçeğinde yeter; aşılırsa ilk adım çalıştırmayı istasyon başına bölmek.
- Kişisel veri planlayıcıya girmez: parsel kimliği, konumu, alanı ve talep bilgisi yeter.

## 7. Uygulayıcıya kalanlar

Tabloların sütunları ve adları; kural motorunun iç yapısı; zaman çizelgesinin görünümü; tetikleyicilerin debouncing'i; sahte filo testinin biçimi; MARABA-I başlangıç değerleri.

## 8. Tasarımcının kararları (sahip itiraz etmedi; 3 Aralık 2026)

Bir inceleyicinin sorularından çıktı; sahibin üç cevabı §2'de (6–8). Geri kalanlar tasarımcının kararıdır:
- Son gün yasal en erken günden sayılır (cayma süresi); aynı gün iş yoktur (§5.2).
- Planlayıcı org başına bir anahtarla açılır; elle verilen tarih kilitli atamadır; "Robota gönder" kalır (§5.1, §5.2).
- Ön talepler planlanmaz (§5.2).
- Hava kararı olmayan yarın kesinleşmez; riskli gün yalnız uygun gün yoksa (§5.3).
- Robotun kendi duraklatması otomatik sürdürülmez (§5.4).
