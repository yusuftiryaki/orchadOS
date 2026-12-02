# Ustaya budama bağlantısı: kamerada kesilecek dallar (tasarım)

Tarih: 2 Aralık 2026. Durum: onaylandı (sahip, 2 Aralık 2026). İş paketi: İP22 (budama önerisi), [budama-onerisi.md](../../budama-onerisi.md)'nin devamı.

## Neden

İP22'nin ilk adımı öneri akışını uçtan uca sentetik veriyle gösterdi; ekran yalnız operasyon personeline açık ve tek bir sabit dosyayı okuyor. Budamayı müşterinin bahçesinde usta yapıyor. Usta hesap açmaz, portal kullanmaz; elinde telefon, karşısında ağaç var.

**Amaç:** Müşterinin LiDAR'la taranmış bahçesinde usta, sahibin ya da back office'in gönderdiği bir bağlantıyı telefonda açar, kamerayı ağaca tutar ve kesilmesi önerilen dalları ağacın üstünde işaretli görür. Ağacın çevresinde dönerken, yaklaşıp uzaklaşırken işaretler yerinde ve akıcı kalır; ağaçtan ağaca geçmek bir dokunuş sürer.

**Hedef değil:**

- Ustadan geri bildirim ("Kestim / Kesmedim"). Sahip istemedi (2 Aralık 2026); öğrenme budamadan sonraki taramadan gelir.
- Neden, güven, çap gibi ayrıntılar. Usta yalnız işaretli dalı görür.
- Telefonla tarama; taranmamış bahçe.
- Dokunuşsuz otomatik hizalama (yol C, aşağıda).
- Gerçek ağaçta hizalama doğruluğunun ölçülmesi: gerçek bir kış taraması ve korumada personele özel bir deneme istisnası ister; sonraki adım.
- Derinlik örtmesi (arkadaki dalın önündeki gerçek dalın arkasında kalması).
- Sayfanın çekim yokken yeniden açılması (servis çalışanı, çevrimdışı önbellek).
- Sahibin portalında önerilerin gösterilmesi.

**Olmaması gereken:**

- Bağlantının o parselin ağaç kodları ve budama önerisinden başka bir şey açması: sahibin kimliği, raporlar, panoramalar, başka parseller.
- Bağlantının sahibin erişiminden uzun yaşaması: iptal, süre sonu, bahçenin çıkarılması.
- İşaretin yanlış dalın üstüne düştüğünün ustaca fark edilemeyeceği bir hizalama.
- Sentetik veriyle eğitilmiş modelin önerisinin gerçek bir ağaçta gösterilmesi.

## Kararlar (konuşmada verildi)

- Kullanıcı: müşterinin taranmış bahçesindeki usta (2 Aralık 2026).
- Giriş: hesapsız bağlantı ya da QR (2 Aralık 2026). İzleyici daveti (yol 2) sürtünme yüzünden seçilmedi.
- Bağlantıyı **sahip de back office de** üretir (2 Aralık 2026).
- Hizalama: yol A (aşağıda) (2 Aralık 2026).
- Ekranda yalnız kesilecek dallar; geri bildirim yok (2 Aralık 2026).
- Bu sürümde AR boş alanda denenir (yol a); gerçek ağaçta personel denemesi ilk gerçek kış taraması gelince ayrı bir adım (2 Aralık 2026).

## Yollar (hizalama)

Telefonun takibi yürüdükçe kayar, kabaca yürünen yolun %1'i. Tek ağacın çevresinde birkaç cm, bir sıra boyunca metrelerce; dal 2–4 cm kalınlığında.

- **A. Bir kez iki dokunuş, sonra her ağaçta tek dokunuş (seçildi):** Parsele girince iki ağacın dibine dokunulur; yön buradan gelir. Her ağaca varınca o ağacın gövde dibine dokunulur, konum ve zemin yüksekliği o ağaca sıfırlanır, yön korunur. Ağaç başına 1–2 saniye. Mevcut iki kodun birleşimi: parsel hizalama (`lib/world/orchard-ar.ts` `align`, #185) ve budama ekranının tek ağaç hizalaması (`lib/pruning/align.ts`).
- **B. Her ağaçta iki dokunuş** (bugünkü budama ekranı): en sağlam, ama ağaç başına ~10 saniye ve komşuya nişan; yüzlerce ağaçta yorucu.
- **C. Dokunuşsuz:** GPS ve pusulayla kaba yerleştirme, gövdeyi kameradan tanıyıp oturtma. Telefon GPS'i 3–5 m şaşar, gövde tanıma araştırma işi. A çalışınca sonradan eklenebilir.

Sahip A'yı seçti.

## Tasarım

### 1. Öneri verisi (işleme hattı)

- **Usta paketi** `orchados.pruning_advice_link/1` ([arayuzler.md](../../arayuzler.md) "Budama önerisi"). Bugünkü `orchados.pruning_advice_web/1` operasyon denemesi için aynen kalır. Usta paketi yalnız ustanın göreceğini taşır (Claude'un kararı):
  - `parcel_id`, `session_id` (budamadan önceki kış taraması), tarama tarihi, yöntem sürümü ve model hash'i (ölçümler sürümlüdür);
  - çerçevenin başlangıcı (enlem, boylam);
  - her ağaç için `tree_id` (envanter ağacı), kod, LiDAR'ın bulduğu gövde dibi (`en`, cm düzeyinde), iskelet parçaları (AR'sız 3D görünüm için; gövde dibine göre mm) ve önerilen dallar (parça dizinleri ve kesim noktası).
  - Olasılık, neden, çap, uzunluk, model ölçütleri ve parametreleri yoktur.
- **Üretim ve yükleme:** `lidar advice web --link` budamadan önceki taramanın çalıştırma klasöründen (`skeleton.json`) ve bir model klasöründen usta paketini üretir. Yeni `lidar advice upload <çalıştırma> --session-id <uuid>` paketi `media` kovasına içerik hash'iyle yükler ve `public.asset` satırı yazar: yeni tür `pruning_advice` (kendi migration'ında `asset_kind`'a eklenir), oturuma ve parsele bağlı. Mevcut `lidar upload` gibi ops kullanıcısının kendi oturumuyla, RLS altında. Yeniden üretim yeni satır ekler, eskisini silmez.
- **Koruma aynen kalır:** Sentetik model gerçek taramayı reddeder, paket yalnız sentetik taramadan yazılır, okuyucu yalnız sentetik paketi açar. İlk sürüm yalnız demo verisinde çalışır; gerçek bahçeler [budama-onerisi.md](../../budama-onerisi.md) §7 tamamlanınca açılır.
- **Demo verisi:** A parselinin budamadan önceki kış taramasının (2026-01-20) usta paketi bir kez üretilir ve demo kaynaklarına commit'lenir; yeniden üretim komutu ve paketin o taramanın `skeleton.json`'una uyduğunu denetleyen test yanında durur. Derleme modeli eğitmez, xgboost istemez; CI süresi ve barındırılan yükleyicinin bayt eşitliği bozulmaz (Claude'un kararı). Demo veri sürümü 10 ([demo-turu.md](../../demo-turu.md)).

### 2. Bağlantı (veritabanı)

Önce [veri-modeli.md](../../veri-modeli.md) güncellenir.

- **Tablo** `private.pruning_link`:
  - `id`, `parcel_id`, `token_sha256` (benzersiz), `created_by`, `created_role` (`owner` | `ops`), `created_at`, `expires_at`, `revoked_at`, `revoked_by`;
  - `private.attach_demo_guard` çağrılır;
  - tablo kullanıcıya erişim verdiği için kimlik taşıyan sütunlarda (`created_by`, `revoked_by`) `private.attach_demo_account_guard` de çağrılır.
- **Belirteç:** 32 rastgele bayt, 64 küçük onaltılık karakter (sözleşme tarama biletiyle aynı biçim). Yalnız SHA-256'sı saklanır; düz hali bir kez, üretim anında döner. Sözleşme tarama biletiyle aynı desen (`20261105100500_contract_document_sweep.sql`).
- **Budama sezonu:** 1 Kasım – 31 Mart (İstanbul). Budama Aralık–Şubat; tomurcuk Mart'ta kabarır (Claude'un kararı). Bağlantı içinde bulunulan sezonun sonunda kendiliğinden kapanır. Bir parselde birden çok etkin bağlantı olabilir (birden çok usta); her biri ayrı iptal edilir.
- **Fonksiyonlar:**
  - `create_pruning_link(p_parcel_id)`:
    - parselin sahibi ya da `ops` çağırabilir;
    - demo kullanıcı reddedilir (`assert_not_demo`);
    - salt okunur parselde `parcel_read_only` hatası verir;
    - parselde bu sezonun yayımlanmış bir önerisi yoksa `no_pruning_advice` hatası verir;
    - `{id, token, expires_at}` döner.
  - `revoke_pruning_link(p_id)`: aynı yetki.
  - `pruning_links(p_parcel_id)`: liste; belirteç yok.
  - Back office'in çağrıları mevcut denetim kaydına yazılır.
- **Okuma** `pruning_link_view()`:
  - `anon`'a açık, security definer;
  - belirteci istek başlığından okur (`x-orchados-pruning-link`), hash'ler ve bağlantının geçerli olduğunu denetler (Claude'un kararı):
    - iptal edilmemiş ve süresi dolmamış;
    - parsel salt okunur değil (`private.parcel_read_only`): çıkarılan bahçenin erişim penceresinde bağlantı kapanır;
    - sahibin ürettiği bağlantıda üreten kişinin o parselde sahip erişimi (`parcel_access`, `owner`) hâlâ duruyor; back office'in bağlantısında parselin en az bir sahibi var. Erişim penceresi bitince `parcel_access` satırları silindiği için bağlantı da kapanır; ortak sahiplerden biri ayrılınca yalnız onun bağlantıları kapanır. Bağlantı sahibin erişiminden uzun yaşamaz. Demo org'unda sahip koşulu aranmaz: demo parsellerinin sahipleri kısa ömürlü ziyaretçi hesaplarıdır.
    - Not: `private.parcel_served_on` kullanılmaz; sipariş kaydı olmayan pilot parselleri ve demo parselini (durum `none`) yanlışlıkla kapatırdı (plan sırasında bulundu, 2 Aralık 2026).
  - `{parcel_name, expires_at, trees: [{tree_id, code, position}], advice: {asset_id, object_path}}` döner;
  - öneri, parselin **bu sezonki**, **yayımlanmış** ve LiDAR kaydı kabul edilmiş taramasının en yeni `pruning_advice` varlığıdır. Önceki kışın önerisi, o ağaçlar budanmış olduğu için gösterilmez. Demo org'unda sezon sınırı uygulanmaz (demo hikâyesinin tarihleri sabit). Bugünkü okuyucu politikaları (`asset_parcel_reader_kinds`, `authz.parcel_reader_media_object`) yeni türü kapsamaz; yayın ve kayıt kapıları bu fonksiyonda ve depo politikasında açıkça yazılır. Sahibin portalı bu türü okumaz (hedef değil);
  - geçersiz bağlantı tek bir hata kodu verir (`pruning_link_invalid`); neden söylenmez.
- **Depo:** `media` kovasında `anon` için bir okuma politikası, aynı başlıkla yalnız o varlığın nesnesini açar (sözleşme taramasının depo politikası gibi). Sahibin, ustanın ya da başka bir parselin hiçbir başka nesnesi açılmaz.

### 3. Usta sayfası (web)

- **Adres:** `https://<site>/budama#<belirteç>`.
  - Belirteç adresin `#`'ten sonrasında durur; sunucuya, günlüklere ve `Referer`'a gitmez (Claude'un kararı).
  - `/budama` herkese açık yollara eklenir (`lib/site/public-paths.ts`). `/operasyon/budama` ile çakışmaz.
  - Sayfa portal çerçevesi olmadan, telefona göre yapılmış sade bir sayfadır.
- **Veri:** Sayfa belirteci istek gövdesinde `POST /budama/veri`'ye gönderir. Next rotası anon anahtar ve başlıkla `pruning_link_view()`'ı çağırır, paketi depodan indirir ve ikisini birlikte döner. Tarayıcıdan Supabase'e özel başlık CORS'a takılabileceği için sunucu yolu seçildi; belirteç adreste değil gövdede gittiği için günlüklere düşmez (plan sırasında karar). Veri bir kez iner; sonra AR ağ istemez.
- **Durumlar:**
  - geçersiz bağlantı: "Bu bağlantı geçerli değil. Bahçe sahibinden yenisini isteyin.";
  - öneri yok: "Bu bahçe için henüz budama önerisi yok.";
  - yükleniyor.
- **AR olmayan cihaz** (iPhone, eski Android): Ağaç listesi ve seçilen ağacın döndürülebilen 3D görünümü, kırmızı önerilen dallarla (Claude'un kararı). `TreeScene` bugün hep "Kestim / Kesmedim" için dokunuş bekliyor (`tree-scene.ts` `onPick`); dokunuşsuz bir kip eklenir.
- **AR akışı:**
  1. "Kamerayı aç" → zemin bulunur.
  2. **İlk hizalama:** İki ağacın dibine dokunulur. Her dokunuşta hangi ağaç olduğu, telefonun GPS'ine göre sıralı listeden seçilir. Mevcut `align` ve `orchard-ar-overlay.tsx` `choose` akışı, ama budama ekranının sıkı sınırıyla: aralık 0,5 m'den fazla tutmazsa dokunuş reddedilir (`MAX_SPACING_ERROR_M`). LiDAR konumlarıyla 8 m'lik tabanda yön hatası 1°'nin altında kalır.
  3. **Ağaç başına düzeltme:** Hizalandıktan sonra yere her dokunuşta tahmini konumu dokunuşa 1,5 m'den yakın olan ağaç bulunur (`MAX_REANCHOR_M`). Ağacın gövde dibi tam dokunulan yere ve dokunuşun yüksekliğine taşınır; yön değişmez.
     - Böyle bir ağaç yoksa dokunuş reddedilir ve "Hangi ağaç? İki ağaçla yeniden hizala" önerilir.
     - Ekranın ortasındaki ağaç değişip yeni ağaçta henüz düzeltme yapılmadıysa "Bu ağacın dibine dokun" hatırlatması çıkar; parsel hizalamasının 25 m'lik `DRIFT_WARN_M`'si dallar için kaba (Claude'un kararı).
     - Budama ekranındaki 1° çevirme ve 5 cm kaydırma düğmeleri kalır; usta işareti gözle dala oturtabilir.
  4. **Çizim:**
     - Yalnız önerilen dallar kırmızı tüp olarak çizilir. Kesim noktasında parlak bir halka olur.
     - Ağacın geri kalan iskeleti çizilmez.
     - Göz hizasında ağaç kodu ve "3 kesim" ya da "kesim yok" etiketi.
     - Ekranın ortasındaki ağaç vurgulanır (`treeInView`).
     - Yalnız ~15 m içindeki ağaçlar çizilir.
     - Kameraya göre gövdenin arkasında kalan dallar soluk çizilir; derinlik verisi olmadan önde-arkada karışıklığını azaltır (Claude'un kararı).
  5. Hizalama ve düzeltme LiDAR'ın gövde dibine (`en`, paketten) göre yapılır, envanter konumuna göre değil: envanter ağaç başına 0,5 m şaşabilir (`orchard-ar.ts` başı), dal ise aynı LiDAR çerçevesindedir. Telefonun GPS'ine göre sıralama için `en` paketteki çerçeve başlangıcıyla enlem-boylama çevrilir. Envanterden yalnız ağaç kodu gelir (Claude'un kararı).
- **Boş alanda deneme:** Demo bağlantısında (yalnız demo org'unun parselinde) "Boş alanda göster" kipi. Açık alana bugünkü budama denemesindeki gibi seçilen ağaçla komşusunun aralığı kadar arayla iki işaret konur ve sırayla dokunulur; parselin ağaçları oraya yerleşir. Sonrası gerçek akışla aynıdır: ağaçtan ağaca yürüme, ağaç başına dokunuş (ağacın sanal dibine), çizim. Gerçek bahçenin bağlantısında bu kip yoktur. Akışın tamamını ve akıcılığı gösterir; işaretin gerçek dala oturduğunu göstermez.
- **Akıcılık:** Takip WebXR/ARCore'da saniyede 60 kare. Tüpler ağaç başına tek `InstancedMesh`'te çizilir. Kare başına ağ ya da ağır hesap yok.

### 4. Bağlantı kartları (web)

- **Sahip:** Portal parsel sayfasında, `ViewersCard`'ın yanında "Budama bağlantısı" kartı.
  - Yalnız sahibe görünür; izleyiciye görünmez.
  - Parselde yayımlanmış öneri varsa görünür.
  - Demo kullanıcıda ve salt okunur parselde düğmeler kapalıdır.
  - "Bağlantı üret" bağlantıyı, QR'ı ve WhatsApp ile paylaş düğmesini bir kez gösterir. Kapatılınca belirteç bir daha gösterilemez; gerekirse yeni bağlantı üretilir.
  - Etkin bağlantılar listelenir: üretilme tarihi, bitiş tarihi, kimin ürettiği (sahip ya da orchadOS), iptal düğmesi.
- **Back office:** `operasyon/parsel/[parcelId]` sayfasında erişim panelinin (`#erisim`) yanında aynı panel.

### 5. Testler

- **pgTAP:**
  - sahip ve ops üretir; izleyici, başka parselin sahibi ve demo kullanıcı üretemez;
  - süresi dolmuş, iptal edilmiş, salt okunur parselin ve yanlış belirtecin bağlantısı `pruning_link_invalid` verir;
  - hizmeti bitmiş parselin ve sahip erişimi kalkmış üreticinin bağlantısı geçersizdir; aynı parselin diğer sahibinin bağlantısı açık kalır;
  - yayımlanmamış, kaydı reddedilmiş ya da önceki sezonun taramasının önerisi dönmez (demo org'u hariç);
  - anon başlıkla başka bir nesneyi okuyamaz;
  - tabloda demo kilitleri.
- **Hat:** paket sürüm 2'nin alanları, yükleme satırı, gerçek taramanın reddi.
- **Web birim:** ağaç başına düzeltme (`reanchor`), 1,5 m sınırı, geri yarı soluklaştırma.
- **Playwright:** demo org'unun ops personası (`demo/sqlgen.py`; yerel `ops@example.com` yalnız seed org'unda ops) demo parselinde bağlantı üretir; yeni, oturumsuz bir tarayıcı bağlantıyı açar ve AR'sız görünümde ağaç listesini ve önerili ağacı görür; iptalden sonra aynı bağlantı geçersizdir.

### 6. Belgeler

Güncellenecek belgeler:

- [veri-modeli.md](../../veri-modeli.md): tablo, varlık türü; önce bu.
- [arayuzler.md](../../arayuzler.md): paket sürüm 2, bağlantı biçimi, başlık.
- [budama-onerisi.md](../../budama-onerisi.md): §1 durum, §5 ekran.
- [demo-turu.md](../../demo-turu.md): veri sürümü 10.
- [kullanim-kilavuzu.md](../../kullanim-kilavuzu.md): sahip, back office ve usta adımları.
- [plan.md](../../plan.md): İP22 satırı.

## Yapana kalanlar

- QR çizimi (plan: `qrcode` paketi, SVG).
- `pruning_link_view()`'ın kayıt kapısını mevcut `authz` fonksiyonlarından nasıl yeniden kullanacağı.
- Etiket ve halka boyutları, renkler (tasarım sistemine uygun).
- Migration zaman damgası `20261201100000`'dan sonra.
