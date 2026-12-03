# Çok hizmetli robot filosu: ilaçlama, hasat yardımcısı, ağaç dibi toprak işleme (tasarım)

Tarih: 3 Aralık 2026. Filo platformunun ([robot-filo-platformu.md](../../robot-filo-platformu.md)) biçmeden sonraki adımı. Üzerine kurulduğu işler: robot köprüsü ([tasarım](2026-12-02-robot-koprusu-design.md)), gerçek robottan önceki eksikler ([tasarım](2026-12-03-robot-saha-hazirligi-design.md)), filo planlayıcısı ([tasarım](2026-12-03-filo-planlayici-design.md); `claude/filo-planlayici` dalı, migration `20261208100100_fleet_planner.sql`).

## 1. Amaç ve gerekçe

Bugün filonun yürüttüğü tek hizmet ot biçme. Hedef, test ortamında üç hizmeti daha ve bu hizmetleri yapan simülasyon robotlarını uçtan uca çalıştırmak: talep, planlama, robota gönderme, yürütme, kayıt. Hizmetlerin her birinin kendi ayrıntısı var (ilaçlamada reçete, hasat yardımcısında kiralanan saatler, toprak işlemede ağaçlar). Bu tasarım her hizmeti ayrı ayrı kodlamak yerine ortak bir çatı kurar: dördüncü hizmet çoğu zaman bir katalog satırı ve bir parametre şemasıyla eklenir. Gerekçe filo platformunun hedefi: çok sağlayıcı, çok model, çok hizmet, az operatör.

## 2. Sahip kararları (3 Aralık 2026)

1. **Hizmetler iş biçimine göre ayrılır** (yaklaşım 1, §4): alan kapsama, ağaç başına, saatlik kiralama.
2. **İlaç reçetesini sahip getirir.** Sahibin kendi ziraat mühendisinin yazdığı e-reçete; biz reçete yazmayız, yükler, ops'a onaylatır ve uygularız.
3. **İlaç istasyonda dolar.** Sahip ürünü istasyona bırakır ya da biz alırız. İstasyon sorumlusu ürünü teslim alır, saklar, iş günü tankı reçeteye göre hazırlar. Kimyasalın teslimi, saklanması, karıştırılması ve kalanı bizim sorumluluğumuzdadır. İlaçlama esnek bir güne planlanır; sahibin parselde olması gerekmez.
4. **Hasat yardımcısında kiralayan robotu fiziksel kumandayla yönetir.** Ölü adam düğmeli kumanda robotun üstünde gider; kilitli kutu yok. Kumandayı yalnız kiralama saatleri içinde robotun yazılımı kabul eder.
5. **Bu iş paketi orchadOS tarafıdır ve simülasyondadır.** Robot tarafının gerçek karşılıkları (ağaç başına görev, kiralık oturum, ilaçlama aparatı) maraba'da sonraki işlerdir.
6. **Planlayıcı PR'ı birleştikten sonra başlar** (aynı tablolara dokunur).

## 3. Hedefler, hedef olmayanlar, kabul edilemezler

**Hedefler**
- Test ortamında ilaçlama, hasat yardımcısı ve ağaç dibi toprak işleme talep edilir, planlanır, sahte robota gönderilir, yürütülür ve kaydedilir.
- Her hizmetin talepte istenen ayrıntıları hizmetin parametre şemasından gelir; sunucu talebi aynı şemayla denetler.
- Planlayıcı üç iş biçimini ve hizmetler arası kuralları (hasat öncesi bekleme, yeniden girme) uygular.
- İlaçlamada reçete onayı, istasyondaki ürün stoku, günlük hazırlık listesi ve uygulama kaydı çalışır.
- Biçme bugünkü gibi çalışmaya devam eder (alan kapsama biçiminin ilk hizmeti olarak).

**Hedef olmayanlar**
- maraba'da gerçek ağaç başına görev, kiralık oturum, kumanda penceresi, ilaçlama aparatı ve debi kontrolü (sonraki işler; bu tasarım protokolü tanımlar, sahte robot taklit eder).
- Reçete yazmak, reçetenin içeriğini tarımsal olarak değerlendirmek, doz önermek.
- İlaçların ve fiyatların gerçek listesi, hasat yardımcısının gerçek fiyatı.
- Sağlayıcı (pazar yeri) tarafı, aparatın kimlik çipiyle otomatik tanınması.
- Pilot ve gerçek müşteri: simülasyon robotları ve modelleri pilot projesine girmez.

**Kabul edilemezler**
- Onaylı reçetesi ya da istasyonda ürünü olmayan ilaçlamanın kesinleşmesi veya robota gitmesi.
- Hasat öncesi bekleme süresi dolmadan parsele hasat yardımcısı, yeniden girme süresi dolmadan insanlı bir iş planlanması.
- Kumandanın kiralama saatleri dışında robotu hareket ettirebilmesi; kumandayla parsel sınırının ya da geçilmez bölgenin aşılabilmesi.
- Robotun hava "uygunsuz" iken işe gönderilmesi (hizmetin kendi hava kuralına göre).
- Bir talebin sessizce plansız kalması (planlayıcının kuralı aynen geçerli).
- Simülasyon modellerinin ya da robotlarının pilot projesine yazılması.
- Reçete belgesinin (kişisel veri içerebilir) LLM'e gönderilmesi ya da herkese açık depoda durması.

## 4. Yaklaşımlar

1. **Ortak çatı (seçildi).** Hizmet tipine iş biçimi ve parametre şeması eklenir. İlaçlamaya özgü kurallar (reçete, ürün stoku, uygulama kaydı) gerçek tablolar olur. Planlayıcı iş biçimine göre kural seçer; robota giden görevde iş biçimine göre tür olur. Bedeli: şema doğrulaması ve formun şemadan üretilmesi baştan bir kez yazılır.
2. **Her hizmete kendi tabloları ve kodu.** Bugün hızlı, ama dördüncü hizmette aynı iş baştan yazılır ve planlayıcı her hizmeti ayrı tanır. Filo platformunun hedefine ters.
3. **Bütün ayrıntı serbest JSON alanında.** En az iş, ama reçete onayı, stok ve bekleme süreleri sunucuda denetlenemez. İlaçlamada kabul edilemez.

## 5. Tasarım

### 5.1 İş biçimleri

| İş biçimi | Hizmetler (bu paket) | Planlama | Süre | Robota giden görev |
|---|---|---|---|---|
| `area_coverage` | biçme, ilaçlama | esnek gün (planlayıcı) | alan ÷ (model, hizmet) iş hızı + yol + dolum turları | `coverage` (bugünkü) + hizmet parametreleri |
| `per_tree` | ağaç dibi toprak işleme | esnek gün | ağaç sayısı ÷ ağaç/saat + yol | `per_tree`: ağaç konumları + ağaç başına iş parametreleri |
| `hourly_rental` | hasat yardımcısı | sabit rezervasyon (sahibin seçtiği tarih ve saat aralığı) | kiralanan saatler + gidiş ve dönüş | `rental`: giriş noktası, pencere başı ve sonu, kumanda izni |

İlaçlama alan kapsama biçimindedir; ağaç başına ilaçlama bu paketin dışında kalır ama iş biçimi onu da taşır.

### 5.2 Katalog ve parametre şeması

- `service_type`'a iş biçimi ve bir parametre şeması (sürümlü JSON Schema alt kümesi: sayı, metin, seçim, sıra listesi; en/en çok sınırları, varsayılan) eklenir. Talep, parametrelerini ve şemanın sürümünü saklar. Sunucu talebi açarken parametreleri şemayla denetler; web formu şemadan üretilir.
- Bu paketteki parametreler:
  - **Ağaç dibi toprak işleme:** gövdeden yarıçap (m), derinlik (cm), hariç tutulan sıralar. Yarıçap ve derinlik boşsa modelin varsayılanı. Varsayılan olarak parseldeki bütün konumlu ağaçlar işlenir.
  - **Hasat yardımcısı:** tarih, başlangıç ve bitiş saati (en az süre ve saat adımı katalogdan), kumandayı kimin kullanacağı (serbest ad, isteğe bağlı).
  - **İlaçlama:** reçete (§5.4); başka parametre yok.
  - **Biçme:** bugünkü gibi (parametresiz).
- **İş hızı model ve hizmet başınadır.** Planlayıcıdaki biçmeye özgü `robot_model.mow_rate_m2_h`, model × hizmet eşleşmesine (`service_type_robot_model` ya da eşi) taşınan iş hızına genellenir: alan işlerde m²/saat, ağaç başına işte ağaç/saat. İlaçlamada ayrıca tank hacmi (L).
- **Fiyat birimi:** hizmet kalemine birim eklenir: dönüm (bugünkü) ya da saat. Hasat yardımcısı saatlik ücretlenir, en az ücret katalogdan. Fiyat yayımlanmamışsa planlayıcının `no_price` kuralı geçerlidir (ops tutarı girer).

### 5.3 Yetenek: model ve aparat

- Aparat modeli (ör. ilaçlama tankı ve memeleri, toprak frezesi, taşıma sepeti) ve robota takılı aparat kaydı eklenir; hizmet, onu yapabilen model ve aparat birleşimlerine bağlanır (`robot-filo-platformu.md` §3). Aparatı ops ekranında elle takar ve söker; kimlik çipiyle otomatik tanıma bu pakette yok.
- Planlayıcı yalnız gerekli aparatı takılı robota iş verir. Aparat değişimi bu pakette planlanmaz: robot gün içinde tek aparatla çalışır, ops aparatı değiştirince plan yenilenir.

### 5.4 İlaçlama: reçete, ürün, hazırlık, uygulama kaydı

- **Reçete:** sahip talepte e-reçeteyi (PDF ya da fotoğraf, özel depoda) yükler ve alanları girer: ürün adı ve ruhsat numarası, doz (dönüm başına miktar ve birimi), su miktarı (dönüm başına L), hedef zararlı, hasattan önce bekleme süresi (gün), yeniden girme süresi (saat), reçetenin tarihi ve geçerlilik süresi. Ops belgeyle alanları karşılaştırıp onaylar ya da gerekçeyle reddeder; onaylanan reçete değişmez (yeni reçete yeni kayıttır). Onaysız reçeteli talep kesinleşmez: `no_prescription` uyarısı.
- **Ürün stoku (istasyon):** istasyon sorumlusu ürünü teslim alırken etiket fotoğrafını, ruhsat numarasının reçeteyle eşleştiğini ve miktarı kaydeder. Ürün talebe ve sahibe bağlıdır; başka sahibin işinde kullanılmaz. Gereken miktar (doz × alan) istasyonda yoksa iş kesinleşmez: `no_product` uyarısı. İstasyona `chemical_storage` (var/yok) ve dolum noktası eklenir; deposu olmayan istasyonun robotu ilaçlama almaz.
- **Hazırlık listesi:** iş günü istasyon sorumlusunun önüne o günkü ilaçlamaların tank hazırlıkları düşer (robot, iş, ürün, karıştırılacak ürün ve su miktarı, tur sayısı). Sorumlu hazırlığı gerçekte konan miktarlarla kaydeder; kayıt yoksa iş robota gitmez ve gecikme ops'a düşer. Planlayıcı tankta artık kalmayacak kadar karışım hazırlatır (son turun miktarı kalan alana göre).
- **Hazır karışım:** hazırlık kaydı atamaya değil talebe bağlıdır. İş aynı gün başka robota geçerse karışım o robota aktarılır (kayıtla); iş ertesi güne kayarsa ya da düşerse karışım imha edilir ve imha miktarı, nedeni ve tarihiyle stok hareketi olarak kaydedilir. Karışım geceyi tankta geçirmez. Bizim kusurumuzla (robot arızası, hazırlıktan sonra bizim iptalimiz) harcanan ürünün bedelini biz üstleniriz; bu pakette yalnız kaydı tutulur, ödeme ops'un işidir.
- **Dolum turları:** parsel bir tanka sığmazsa robot dolum için istasyona döner; planlayıcı turları ve gidiş-dönüşleri iş süresine ekler, her tur hazırlık listesinde ayrı satırdır.
- **Uygulama kaydı:** iş bitince yazılır ve değişmez: reçete, atılan miktar, alan, başlangıç ve bitiş, o anki hava (tahmin ya da gözlem), robot. Bahçenin işlem geçmişine `spraying` olarak düşer; sahip görür. Açılmamış ürün sahibin bölmesinde kalır; iade de stok hareketi olarak kaydedilir.

### 5.5 Hasat yardımcısı: kiralama

- Sahip tarihi ve saat aralığını seçer. Planlayıcı bunu **sabit rezervasyon** olarak yazar: aralık değişmez, yalnız robot seçilir. Kalkış saati, robotun pencere başından önce parselin giriş noktasında olacağı şekilde hesaplanır.
- En erken tarih diğer hizmetlerdeki gibidir: cayma süresi kuralı (H37) geçerli; sahip erken ifayı işaretlediyse ertesi gün, işaretlemediyse talepten 15 gün sonrası. Robot yalnız pencere ile gidiş ve dönüş süresince meşguldür; günün geri kalanında başka iş alabilir.
- Rezervasyon bir gün önce, diğer işler gibi kesinleşir ve sahibe bildirilir. Atanan robot kalkıştan önce düşerse (pasif, red, sessiz) planlayıcı aynı pencereye başka uygun robot arar; yoksa ops'a istisna ve sahibe "ertelendi" yerine "robot sağlanamadı" mesajı gider. Robot sağlanamaz ya da hava yüzünden iptal edilirse sahipten ücret alınmaz; ops yeni bir saat önerir, sahip kabul etmezse talep ücretsiz iptal olur.
- Hava "uygunsuz" olursa planlayıcı rezervasyonu kendisi kaydırmaz (sahip saati seçti): ops'a istisna düşer, ops sahiple konuşur.
- **Pencere:** robot giriş noktasına varınca bekler; pencere başında kumanda izni açılır. Kumanda yalnız pencere içinde ve kiralık oturumdayken kabul edilir. Kumandayla da parsel sınırında ve geçilmez bölgelerde robot durur; ölü adam düğmesi bırakılınca durur. Bitişten 15 dakika önce sesli uyarı; pencere sonunda kumanda kapanır, robot istasyona kendisi döner.
- **Kayıt:** kumandanın kullanıldığı süre, gidilen yol, pencere içindeki duruşlar. Ücret kiralanan saate göredir; kayıt itiraz için kanıttır.

### 5.6 Ağaç dibi toprak işleme

- Görev, parselin konumlu ağaçlarından (hariç sıralar çıkarılarak) bir ziyaret sırasıyla ve ağaç başına iş parametreleriyle (yarıçap, derinlik) gider. Konumlu ağacı olmayan parsel planlanmaz (`no_boundary`'nin eşi, `no_trees`).
- Robot her ağaç için yapıldı/atlandı ve atlama nedenini raporlar; kapsama yerine "işlenen ağaç / toplam" çıkar. Atlanan ağaçlar ops'a ve sahibe görünür.

### 5.7 Planlayıcı

- `planner-v1`'in kuralları iş biçimine göre ayrılır (yeni yöntem sürümü, ör. `planner-v2`):
  - `area_coverage` ve `per_tree`: bugünkü esnek gün kuralları; süre §5.1'deki gibi.
  - `hourly_rental`: önce sabit rezervasyonlar yerleştirilir (robot o pencerede ve gidiş-dönüşünde başka iş almaz), esnek işler etraflarına.
- **Hizmetler arası kurallar:**
  - Hasat öncesi bekleme süresi kesinleşmiş bir ilaçlamanın planlanan bitişinden başlar (ihtiyatlı); uygulama kaydı yazılınca gerçek bitişten yeniden hesaplanır. Kayan ya da düşen ilaçlama süreyi bırakır. Bekleme süresi açıkken: bitişine kadar hasat yardımcısı rezervasyonu planlanmaz; çakışan bir rezervasyon varken ilaçlama o tarihe yazılmaz (`phi_conflict`).
  - Yeniden girme süresi boyunca parsele insanlı iş planlanmaz (hasat yardımcısı; ops'un tarama ziyareti planlama ekranında uyarı).
- **Hava, hizmet başına:** planlama gün düzeyinde karar verir (planlayıcının gün modeli). İlaçlamada ayrıca gönderme anında o saatlerin tahmini denetlenir (rüzgâr, yağış); uygunsuzsa iş gönderilmez ve gün içi yeniden planlama tetiklenir.
- **Hava kuralları:** `workability` bugün ziyaret ve biçme için karar veriyor; ilaçlama (rüzgâr, yağış, sıcaklık) ve toprak işleme (çamur) için kurallar eklenir. Eşikleri ziraat mühendisi ajanı önerir (`docs/uzman-ajan-onerileri.md`), kalibre edilmedi diye işaretlenir.
- Yeni uyarı kodları: `no_prescription`, `no_product`, `no_trees`, `phi_conflict`, `no_attachment` (gerekli aparat takılı robot yok).

### 5.8 Robot protokolü (v1'e ekleme)

- Siparişin `mission.type`'ı: `coverage` (bugünkü; hizmet parametreleri `params`'ta, ilaçlamada doz ve su), `per_tree` (ağaç noktaları ve iş parametreleri), `rental` (giriş noktası, pencere başı ve sonu). Sonuç iletisi türe göre: kapsama; ağaç başına yapıldı/atlandı; kiralamada kumanda süresi ve yol.
- Yeni türler `docs/arayuzler.md`'ye ve ortak test vektörlerine (`docs/robot-protocol/v1`) eklenir; maraba bunları bilinmeyen tür olarak reddettiği sürece (`unsupported_mission` gerekçesi) eski ajanlarla uyumludur. maraba'nın karşılığı sonraki iştir; PR açıklamasında "Robot tarafı" altında yazılır.
- Web testlerindeki sahte robot sürücüsü üç türü de taklit eder: ağaçları sırayla ziyaret eder, ilaçlamada dolum için istasyona döner, kiralamada pencere boyunca kumandada bekler ve kumanda süresini raporlar.

### 5.9 Test ortamı

- Üç simülasyon robot modeli (ilaçlama, toprak işleme, hasat taşıyıcı), aparatları, iş hızları; her birinden bir iki robot; bir istasyon (ilaç depolu); üç hizmet tipi, şemaları, örnek talepler (biri onaylı reçeteli ve ürünü istasyonda).
- Yerelde seed ya da `db:robot-sim` benzeri bir komutla; barındırılan test projesine bir yükleyiciyle (`--target local|remote`). Yükleyici pilot projesini reddeder; simülasyon modelleri migration'la eklenmez.
- **Uçtan uca test:** sahte filoyla birkaç günlük plan; her iş biçiminden en az bir iş `done`; reçetesiz ilaçlamanın kesinleşmemesi; bekleme süresi çakışmasının yakalanması; kumandanın pencere dışında reddedilmesi (sahte robotta).

### 5.10 Ekranlar

- **Sahip:** talep formu şemadan; ilaçlamada reçete yükleme ve alanlar; hasat yardımcısında tarih ve saat seçimi; işlem geçmişinde uygulama kaydı ve kiralama kaydı.
- **Ops:** reçete onayı; aparat takma ve sökme; istasyonda ilaç deposu; planlayıcı ekranında yeni uyarılar ve rezervasyonlar.
- **İstasyon sorumlusu** (org'un ops ve saha personeli; sahip bu kayıtları yalnız kendi talepleri için okur): ürün teslim alma, stok, günlük hazırlık listesi ve hazırlık kaydı.

## 6. Kısıtlar

- `CLAUDE.md` kuralları: migration damgası main'deki en yeniden sonra, yeni tablolar demo koruması, servis rolüyle yazan Edge yolları demo claim'ini reddeder, ölçümler ve kayıtlar sürümlü ve silinmez.
- Reçete belgesi ve ürün etiketi fotoğrafı özel depoda, yalnız sahibin org'u ve personel görür; LLM'e gitmez. Saklama, mevcut saklama ve imha politikasına göre.
- Biçme ve planlayıcının bugünkü davranışı değişmez; mevcut testler yeşil kalır.
- Docs Türkçe; kod, tanımlayıcılar, commit mesajları İngilizce.

## 7. Uygulayıcıya kalanlar

Tablo ve sütun adları; parametre şeması alt kümesinin tam biçimi ve form üretimi; iş hızının nerede tutulacağı; fiyat biriminin şeması; aparat kayıt ekranının yeri; hazırlık listesi ekranının yeri ve görünümü; yeni hava kurallarının eşikleri (ziraat mühendisi ajanıyla); protokoldeki alan adları; test ortamı yükleyicisinin biçimi; planlayıcı yöntem sürümünün adı.

## 8. Tasarımcının kararları (sahip itiraz etmedi)

- Toprak işlemede varsayılan bütün konumlu ağaçlar; sahip sıra çıkarabilir; yarıçap ve derinlik boşsa modelin varsayılanı.
- Hasat yardımcısının rezervasyonu planlayıcı tarafından kaydırılmaz; havada ya da robot sağlanamazsa ops'a düşer.
- Kumanda penceresinin sonundan 15 dakika önce uyarı; pencere sonunda robot kendisi döner.
- Aparat ops tarafından elle takılır; robot gün içinde tek aparatla çalışır.
- Hava eşikleri ziraat mühendisi ajanından, kalibre edilmedi diye işaretli.
- Simülasyon modelleri yalnız yerel ve test projesinde; pilot projesine yazılmaz.

Bir inceleyicinin sorularından çıkan ek kararlar:
- Hazırlık kaydı talebe bağlı; karışım geceyi tankta geçirmez, kayan ya da düşen işin karışımı kayıtla imha edilir; bizim kusurumuzla harcanan ürünün bedeli bizde, bu pakette yalnız kaydı (§5.4).
- Kiralamada en erken tarih cayma kuralına uyar; robot yalnız pencere ve yol süresince meşgul; robot sağlanamazsa ya da hava iptal ettirirse ücret alınmaz (§5.5).
- Hasat öncesi bekleme kesinleşmiş ilaçlamanın planlanan bitişinden başlar, uygulama kaydıyla düzeltilir; kayan iş süreyi bırakır (§5.7).
- Hava planlamada gün düzeyinde; ilaçlamada gönderme anında saatlik denetim (§5.7).
- İstasyon kayıtlarını org'un ops ve saha personeli yazar; sahip kendi taleplerininkini okur; "sahibin bölmesi" mantıksaldır (stok kaydı talebe ve sahibe bağlı), ayrı depo kovası değil.
- Bu iş planlayıcı PR'ı main'e girdikten sonra, main'deki şema üzerine kurulur; biçmeye özgü alanlar genelleştirilirken mevcut testler yeşil kalır.
