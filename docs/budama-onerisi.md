# Budama önerisi (İP22)

1 Aralık 2026 · Yusuf

Araştırma. Önce/sonra kış taramalarından hangi dalların kesildiğini öğrenen, yeni bir kış iskeletinde kesilebilecek dalları öneren ve bunları telefonda (AR) gösteren akış. Baştan sona **sentetik veriyle** çalışır.

**Amaç (sahip, 1 Aralık 2026):** Önerinin doğruluğu değil, baştan sona çalışan akış. AR için tarayıcı yeterli; APK yok.

## 1. Durum

| Parça | Durum |
| --- | --- |
| Sentetik bahçe, sahte ustalar, etiket, model, öneri | Var (`orchados-pipeline lidar advice`) |
| 3D görünüm, "kestim / kesmedim" cevapları | Var (`/operasyon/budama`, yalnız operasyon) |
| AR: boş alanda sentetik ağaç, iki noktayla hizalama | Var (Android Chrome, WebXR); **gerçek telefonda denenmedi** |
| Cevapların eğitime dönmesi | Var (`lidar advice feedback`) |
| Ustaya bağlantı: hesapsız `/budama#<belirteç>`, ağaç listesi, 3D ve kamerada kesilecek dallar; sahibin ve back office'in bağlantı kartı | Var (2 Aralık 2026); öneri yalnız sentetik taramada, bugün yalnız demo A parselinde. AR **gerçek telefonda denenmedi** |
| Gerçek tarama, gerçek ağaç, gerçek usta | Yok |
| Sahibin portalında önerilerin gösterilmesi; ustadan geri bildirim | Yok (hedef değil) |

## 2. Akış

```
sentetik bahçe (önce/sonra bulut) → lidar skeleton, lidar pruning → dataset.csv
  → model/ → pruning-advice.json → advice-web.json → /operasyon/budama (3D, AR)
  → budama-cevaplari.json → dataset.csv (feedback) → yeniden eğitim
```

Ustanın bağlantısı aynı öneriden ayrı, daha küçük bir paket okur:

```
skeleton.json + pruning-advice.json → lidar advice web --link --out <paket.json>
  → lidar advice upload <paket> --session-id <uuid> → pruning_advice asset'i
  → sahip ya da back office bağlantı üretir → /budama#<belirteç> (usta)
```

İskelet ve budama aşamaları gerçek hattın kendisidir ([lidar-olcumleri.md](lidar-olcumleri.md) §5); yalnız bulutlar sentetiktir. Tek komut: `uv run orchados-pipeline lidar advice demo <klasör> --workers 6` (varsayılan 6 bahçe × 25 ağaç; 8 çekirdekli dizüstünde yaklaşık 4 dakika).

## 3. Yöntem (`lidar_pruning_advice` 0.1.0)

- **Aday:** İskelette bir çatalın her kolu (sıra 1 ve üstü, alt ağacı en az 0,35 m). İskeletin "devam" saydığı kol da adaydır; hangi kolun devam sayıldığı uzunluklarına bağlıdır, ustanın gördüğüne değil.
- **Etiket:** Her kesimin aldığı odun, en çok örtüşen (uzunlukça en az %50) adayla eşlenir: kesildi. Kesilmiş dalın içindekiler, açıklanamayan odun kaybı olanlar, budanmamış ve karşılaştırılamayan ağaçlar dışarıda kalır.
- **Özellikler (20):** dalın çapı, uzunluğu, sırası, açısı, yüksekliği, içe dönüklüğü, çevresindeki odun; ağacın boyu, tacı, ana kol sayısı. Yalnız budama öncesi iskeletten. Usta kimliği modele verilmez.
- **Model:** Gradient boosting (`xgboost-cpu`, isteğe bağlı `advice` eki) dalın kesilme olasılığını, ikinci küçük model ağaçtaki kesim sayısını verir. Model klasörü sürüm, parametre hash'i ve dosya hash'i taşır.
- **Öneri:** Dallar birer birer seçilir; her seçimden sonra kalan odun yeniden değerlendirilir. Ana kol önerilmez, en çok 6 kesim, odunun en çok %25'i.
- **Neden:** Olasılığı artıran özellik grubu (çevresi sık, içe uzuyor, dik, alçakta); grup yoksa "öğrenilen kesimlere benziyor". Modelin gerekçesidir, ustanınki değil.

**Koruma:** Sentetik veriyle eğitilmiş model gerçek taramada öneri üretmeyi reddeder. Web paketi yalnız sentetik taramadan yazılır; okuyucu da yalnız sentetik paketi açar.

## 4. Sentetik sonuç

6 bahçe × 25 ağaç, 3 sahte usta, 6.148 aday, 278 kesim:

| Sınama | AUC | İsabet* | Sıklık kuralı | Rastgele |
| --- | --- | --- | --- | --- |
| Görülmemiş bahçe | 0,77 | %19 | %21 | %6 |
| Görülmemiş usta | 0,69 | %15 | %21 | %6 |

\* Ağaçta n kesim varsa, en yüksek puanlı n adaydan kaçı gerçekten kesilmiş.

- **Model tek satırlık kuraldan ("çevresi en sık dal") iyi değil.** Rastgeleden yaklaşık üç kat iyi olması öğrenme zincirinin çalıştığını gösterir, işe yaradığını göstermez.
- **Etiketler gürültülü:** Gerçekte 409 kesim varken 286'sı etiketlendi; 187'si doğru yerde (0,5 m). Kaçan kesimler veriye "bırakıldı" diye girer. Sahte ustalar ince ve sık dalları keser; iskeletin en zayıf olduğu yer orasıdır.
- **Sonuç döngüseldir:** Sahte ustalar modelin de gördüğü özelliklerle karar verir. Bu sayılar gerçek budama hakkında bir şey söylemez.

## 5. Ekran ve AR

`/operasyon/budama` (yalnız operasyon): ağaç seçimi, çevrilebilen 3D iskelet, kırmızı önerilen dallar, çap, uzunluk, neden, güven; "Kestim" dalı kaldırır, "Kesmedim" grileştirir. Cevaplar yalnız o cihazda durur ve dosya olarak indirilir. Ekran müşteri verisi okumaz, veritabanına yazmaz. Veri dosyası `apps/web/public/deneme/budama-onerisi.json` (sentetik; herkese açık adreste).

**AR** (WebXR, [uydu-izleme.md](uydu-izleme.md) §6 ile ortak oturum):

- **Boş alanda:** Tek dokunuşla sentetik ağaç yere yerleşir (1:1, 1:2, 1:4; çevirme). Gerçek ağaç gerekmez.
- **İki noktayla hizalama:** Yere, seçilen ağaç ile en yakın komşusunun aralığı kadar (8 m) arayla iki işaret konur ve sırayla dokunulur. Aralık 0,5 m'den fazla tutmazsa dokunuş reddedilir. Seçilen ağaç tam dokunulan yerde durur; ikinci nokta yalnız yönü verir. 5 cm kaydırma, 1° çevirme düğmeleri vardır.
- Ekranın ortasındaki dal seçilir; "Sıradaki dal" düğmesi de seçer.

**Sınırlar:** Arkadaki dal öndeymiş gibi görünür (derinlik örtmesi yok). Düz zemin varsayılır. Çevrimdışı çalışmaz. iPhone Safari desteklemez; orada 3D görünüm çalışır.

### 5.1 Ustanın sayfası (`/budama`)

Budamayı yapan usta hesap açmaz. Sahip ya da back office bir bağlantı üretir ve WhatsApp, kopyalama ya da QR ile ustaya verir (tasarım: [superpowers/specs/2026-12-02-budama-usta-baglantisi-design.md](superpowers/specs/2026-12-02-budama-usta-baglantisi-design.md)).

- **Bağlantı:** `https://<site>/budama#<belirteç>`. Belirteç `#`'ten sonra durur; sunucuya, günlüklere ve `Referer`'a gitmez. Sayfa onu istek gövdesiyle `POST /budama/veri`'ye gönderir; rota anon anahtarla `pruning_link_view()`'ı çağırır, paketi depodan indirir ve ustanın göreceği alanları döner. Veri bir kez iner, sonra AR ağ istemez. Veritabanında yalnız belirtecin SHA-256'sı durur ([veri-modeli.md](veri-modeli.md), paket ve başlık [arayuzler.md](arayuzler.md) "Budama önerisi").
- **Bağlantının ömrü:** Budama sezonunun sonunda (1 Nisan, İstanbul) kendiliğinden kapanır; iptal edilince, bahçe salt okunur olunca (çıkarılan bahçenin erişim penceresi) ya da bağlantıyı üreten sahibin erişimi kalkınca da kapanır. Çıkarılan bahçe sonradan yeniden eklenirse çıkarmadan önce üretilmiş bağlantılar kapalı kalır. Back office'in bağlantısı parselde en az bir sahip oldukça açıktır (üreten kişi ops rolünü yitirse de: bağlantıyı org vermiştir). Parselde birden çok bağlantı olabilir; her biri ayrı iptal edilir. Geçersiz bağlantı nedenini söylemez: "Bu bağlantı geçerli değil. Bahçe sahibinden yenisini isteyin."
- **Ne gösterir:** Parselin adı, son geçerlilik ve tarama tarihi, ağaç listesi (kod ve "n kesim" ya da "kesim yok"; iskeleti ölçülmemiş ağaç "ölçülmedi", seçilemez) ve seçilen ağacın döndürülebilen 3D görünümü: kırmızı önerilen dallar, kesim yerinde parlak halka. Olasılık, neden, çap ve uzunluk yoktur. Öneri yoksa "Bu bahçe için henüz budama önerisi yok."; sentetik öneride "Deneme verisi: öneriler sentetik ağaçlardan." notu.
- **AR'sız cihaz** (iPhone, WebXR'sız Android): yalnız liste ve 3D görünüm; "Kamerada aç" düğmesi çıkmaz.
- **Kamerada (Android Chrome + ARCore):**
    1. "Kamerada aç" bir açıklama gösterir; kamera ancak "Kamerayı aç"a ayrıca dokununca açılır (tarayıcı kamerayı kullanıcı dokunuşuyla başlatır). Açılmazsa "Yeniden dene".
    2. **İlk hizalama, iki ağaçla:** İlk ağacın dibine dokunulur, "Dokunduğunuz ağaç hangisi?" listesinden ağaç seçilir; ikinci ağaçta aynısı. Liste telefonun GPS'ine göre yakından uzağa sıralıdır (GPS'e en çok 5 saniye beklenir; gelmezse koda göre) ve açıkken sırası değişmez. İki dokunuşun arası LiDAR'daki aradan 0,5 m'den fazla saparsa dokunuş reddedilir ("İki ağacın arası haritayla tutmadı. Yeniden dokunun."). Hizalama LiDAR'ın bulduğu gövde diplerine göredir, envanter konumuna göre değil; parselin bütün ağaçları yerine oturur, son dokunulan ağaç başlangıç olur.
    3. **Her ağaçta tek dokunuş:** Yeni bir ağaca gelince o ağacın dibine dokunulur. Tahmini dibi dokunuşa **1,5 m**'den yakın olan ağaç bulunur; dibi tam dokunulan yere ve yüksekliğe taşınır, yön değişmez. Yakında ağaç yoksa dokunuş reddedilir: "Yakında ağaç yok; iki ağaçla yeniden hizala". Ekranın ortasındaki ağaç değişip yeni ağaca henüz dokunulmadıysa "Bu ağacın dibine dokun" hatırlatması çıkar. 1° çevirme ve 5 cm kaydırma düğmeleri işareti gözle dala oturtmak içindir.
    4. **Çizim:** Yalnız önerilen dallar kırmızı tüp, kesim yerinde halka; ağacın geri kalanı çizilmez. Göz hizasında ağaç kodu ve kesim sayısı. Yalnız 15 m içindeki ağaçlar çizilir; kameraya göre gövdenin arkasında kalan dallar soluk çizilir (derinlik örtmesi yok).
- **Boş alanda deneme, yalnız demo bağlantısında:** Demo org'unun parselinin bağlantısında kamera açılınca "Nerede deneyeceksiniz?" sorulur: "Gerçek ağaçta" ya da "Boş alanda". Boş alanda başlangıç ağacı seçilir ("Hangi ağaçla başlayalım?"), yere o ağaçla komşusunun aralığı kadar arayla iki işaret konur ve sırayla dokunulur; parselin ağaçları oraya yerleşir. Sonrası gerçek akışla aynıdır (ağaçtan ağaca yürüme, ağaç başına dokunuş, çizim). Akışı gösterir; çizimin gerçek dala oturduğunu göstermez. Gerçek bahçenin bağlantısında bu seçenek yoktur.
- **Koruma:** Paket yalnız sentetik taramadan yazılır, sayfa yalnız sentetik paketi açar. İlk sürüm yalnız demo verisinde çalışır; gerçek bahçeler §7 tamamlanınca açılır. Bu kural birkaç katta uygulanır: veritabanı gerçek org'un önerisini sunmaz (`private.pruning_advice_asset` yalnız demo org'unda öneri döner; gerçek parselde bağlantı kartı çıkmaz, `create_pruning_link` `no_pruning_advice` verir, eski bir bağlantının görünümünde öneri boştur), `/budama/veri` rotası demo olmayan bağlantıda paketi indirmez, `lidar advice upload` demo org'u dışındaki ziyarete paket yüklemez.

## 6. Telefonda deneme

1. Android telefon, Chrome, Google Play AR Hizmetleri. Sayfa https üzerinden açılır (PR önizlemesi ya da test ortamı).
2. Ops hesabıyla `/operasyon/budama`; "Boş alanda göster" → "Kamerayı aç" → yere dokun.
3. İki noktayla hizalama için açık alanda 8 m arayla iki işaret.
4. Not edilecekler: yerleşme süresi, yürüyünce kayma (cm), güneşte görünürlük, dalı seçme kolaylığı.
5. "Cevapları indir" → `lidar advice feedback` → `lidar advice train`.

**Ustanın demo bağlantısı (`/budama`):** §7 tamamlanana kadar bağlantı yalnız demo org'unun parsellerinde üretilir (§5.1 "Koruma").

1. Aynı telefon şartları: Android, Chrome, Google Play AR Hizmetleri (ARCore), https. Demo turu verisi (sürüm 10) yüklü bir ortamın PR önizlemesi ya da test dağıtımı; A parseli "Örnek Bahçe – Kuzey" (`de100000-0000-4000-8000-000000000001`).
2. Bağlantıyı üret: demo org'unda `ops` üyeliği olan bir back office hesabıyla `/operasyon/parsel/de100000-0000-4000-8000-000000000001` → "Budama bağlantısı" → "Bağlantı üret". Demo org'unun ops kişisi (`ornek-operasyon`) bu üyeliği taşır ama yasaklı ve parolasızdır; personelin kendi hesabına demo org'unda `ops` rolü verilir. Demo ziyaretçisi bağlantı üretemez ("Demoda bağlantı üretilemez."). Yerelde: `pnpm db:demo-tour`, sonra yerel `ops@example.com`'a demo org'unda `ops` rolü (`testing.grant_org_role`) ya da doğrudan `testing.pruning_link_for('<parsel>')`; e2e testi (`pruning-link.spec.ts`) böyle yapar.
3. Bağlantıyı telefona QR ya da WhatsApp ile aktar; oturum açmadan açılır. Bağlantı yalnız üretildiği anda gösterilir.
4. "Kamerada aç" → "Kamerayı aç" → "Boş alanda" → başlangıç ağacını seç → açık alanda iki işarete sırayla dokun. Sonra ağaçtan ağaca yürüyüp her ağacın sanal dibine dokun.
5. Not edilecekler: kamera açılma süresi, hizalamanın tutması, dokunuşla düzeltmenin kaç cm oynattığı, yürüyünce kayma, 15 m'deki ağaç sayısında akıcılık, soluk dalların okunurluğu, güneşte kırmızı tüpler.
6. İş bitince kartta "İptal et"; aynı bağlantı "Bu bağlantı geçerli değil." demelidir.

## 7. Gerçek veriye geçiş için gerekenler

- Aynı ağaçların aynı kış budamadan önce ve sonra taranması (Temel ve Standart pakette tek kış ziyareti var; metodoloji §2).
- Elle doğrulanmış kesimlerle etiket doğruluğu.
- Kesim nedenlerinin kaydı, ustayı tanıtmayan bir usta anahtarı.
- Görülmemiş bahçe ve ustada sıklık kuralını geçen bir model ve uzmanın kör değerlendirmesinde düşük zararlı öneri oranı.
- Öneri gören usta modelden etkilenir: cevaplar yarım ağırlıkla eğitime girer, bazı ağaçlar önerisiz budanmalıdır.
