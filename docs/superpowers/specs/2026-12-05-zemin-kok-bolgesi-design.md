# Tek ağaç 3D'de zemin, toprak ve şematik kök bölgesi: tasarım

**Tarih:** 5 Aralık 2026 · **Durum:** Tasarım; uygulanmadı · **Yer:** ağaç karnesindeki 3D (`docs/3d-dunya.md` §12) · **Kurallar:** `docs/uzman-ajan-onerileri.md` bölüm 13 (`root-zone-v1`, kalibre edilmedi; insan ziraat mühendisi onaylamadı)

## 1. Amaç

Ağaç karnesindeki tek ağaç 3D'si (sahip, hissedar, demo ziyaretçisi, uzman) bugün noktaları koyu bir boşlukta gösteriyor: ağaç havada durur gibi. Bu iş iki şey ekler:

1. **Ölçülmüş zemin yüzeyi**: ağacın çevresindeki zemin noktalarından, gerçek eğimiyle, noktaların renginde bir yüzey. Her zaman görünür.
2. **Toprak bloğu ve şematik kök bölgesi**: yüzeyin altında görsel bir toprak bloğu ve onun içinde, taç ölçüsünden ve sulama türünden çizilen yarı saydam bir kök bölgesi. Varsayılan kapalı, tek düğmeyle açılır, "şematik, ölçülmedi" etiketini taşır.

**Amaç olmayan:** ağaca özel kök tahmini, kök çizgisi, toprak katmanları, kökü bir ölçüm ya da kurala girdi olarak saklamak. Kökü ölçen verimiz yok (bölüm 13 genel ilke).

**Anti-amaç:** çizimin ölçüm sanılması. Bunu önleyen kurallar: varsayılan kapalı, sabit etiket, sayı yok, tek renk ve bulanık kenar, bölüm 13.7'deki yasak söylemler.

## 2. Yaklaşımlar

| Yaklaşım | Artı | Eksi |
| --- | --- | --- |
| **A. Yalnız istemcide çizim (seçilen)** | Yeni tablo yok, göç yok; kurallar `root-zone-v1` sabitlerinde; zemin zaten ağaç bulutu dosyasının bağlam noktalarında | Zemin yüzeyi her açılışta hesaplanır (küçük: en çok 15 000 bağlam noktası) |
| B. Hatta (pipeline) zemin ağı ve kök bölgesi üretip ağaç bulutu dosyasına eklemek | Hesap bir kez | Dosya biçimi (`orchados.tree_clouds/1`) değişir, demo yeniden derlenir; kök bölgesi ölçüm gibi saklanmış olur (13.8/1'e aykırı) |
| C. Ağaca özel kök modeli (dallanan kökler) | Görsel olarak çarpıcı | Ölçülmemiş kesinlik; reddedildi |

A seçildi: B'nin tek kazancı hız, ama kök bölgesini veriye yazmak kuralın kendisine aykırı; zemin yüzeyi istemcide ucuz.

## 3. Zemin yüzeyi (`ground-surface-v1`)

**Kaynak:** ağacın bloğundaki bağlam noktaları (`tree-clouds.ts`, ağaca ait olmayan noktalar; ağaç çerçevesinde, gövde dibi 0). Ağacın kendi noktaları yüzeye girmez.

**Yöntem** (saf fonksiyon, `apps/web/src/lib/world/ground-surface.ts`):
- Kare ızgara, hücre 0,25 m, gövdeyi merkez alır; yarıçap `surfaceRadius = max(bağlam yarıçapı, R1 + 0,5)` (13.8/4; kök bölgesi çizilmiyorsa bağlam yarıçapı). Bağlam yarıçapı `tree-focus.ts`'teki tek ağaç kipinin kuralıdır.
- Hücre yüksekliği: hücredeki bağlam noktalarının 20. yüzdeliği (ot ve taş tepeleri yüzeye girmez). Hücre rengi: aynı noktaların renk ortalaması (sRGB → doğrusal ortalama → sRGB).
- Boş hücreler: en az 3 dolu hücre varsa ters uzaklık ağırlıklı ara değer (en yakın 8 dolu hücre); renk de aynı biçimde. Ara değerlenmiş hücreler işaretlenir ve %70 parlaklıkta çizilir (13.8/3: dürüstlük).
- Dolu hücre 3'ten azsa: yüzey gövde dibinden geçen yatay düzlemdir (13.5 kaynak sırası 3); renk nötr toprak (`#6b5a45`), tümü "ara değer" sayılır.
- Gövde dibi düzeltmesi yok: yüzey gövdeye kendi yüksekliğinde dokunur; 20–30 cm boşluk ya da çakışma kabul (13.8/3).
- Yuvarlak kenar: yarıçap dışındaki hücreler çizilmez; dış 0,5 m'de saydamlık sıfıra iner.
- Çıktı: `{ cellM, size, heights: Float32Array, colors: Uint8Array, interpolated: Uint8Array, radius, groundAtTrunk }`; `heightAt(x, y)` çift doğrusal örnekleme (kök bölgesi için).

**Çizim** (`tree-viewer-scene.ts`): ızgaradan üçgen ağı (köşe renkleri), ışıksız (`MeshBasicMaterial`, `vertexColors`), yüzeyin 2 cm altına (bağlam noktaları onun üstünde ot gibi görünür). Bağlam noktaları çizilmeye devam eder (%40 parlaklık). Kesit açıkken yüzey de kesit dışındaki noktalar gibi %8'e söner.

## 4. Toprak bloğu

- Yüzeyin altında, yüzeyin dış kenarını izleyen dikey yan yüzler ve aşağıda `soil_block_depth_m = 2,5` m (13.4). Yan yüzler yüzey kenarından başlar (eğimi izler), alt kenar `groundAtTrunk − 2,5` düzleminde.
- Tek renk, düz: toprak kahvesi (ilk sürümde `#5a4632`; 13.12'den beri daha açık ve sıcak `#8b6a4b`), ışıksız, hafif dikey koyulaşma; horizon, taş, kaya, su tablası yok (13.4). 13.12'den beri yatay yarıçap kök bölgesi çizilirken `R1 + 0,6 m`, derinlik `D2 + 0,6 m` (en az 1,2 m; çizilmezse 2,5 m); blok açıkken bağlam noktaları ve bloğun dışındaki zemin gizlenir, bloğun üstündeki zemin pürüzsüz çizilir.
- **Alt yarı solar:** derinliğin ikinci yarısında örtücülük doğrusal olarak sıfıra iner; alt kenar ve alt yüz çizilmez (13.11/4).
- **Kesik görünüm:** kök bölgesi görünsün diye bloğun kameraya bakan çeyreği kesilir (jeoloji çizimlerindeki gibi). Kesik çeyreğin açısı kamera azimutunu izler (döndürmede de); kesik yüzler (iki dikey düzlem, gövde ekseninde birleşir) bloğun rengiyle doludur. Kesik çeyrekte zemin yüzeyi de çizilmez; böylece içerisi açıkça görünür. Uygulama: kesiti shader'da `discard` ile yapmak, kesik yüzleri iki dikey dörtgen olarak çizmek (yükseklikleri o doğrultudaki yüzey profilini izler).
- Blok, kök bölgesi düğmesiyle birlikte açılıp kapanır (13.4). Kapalıyken yalnız zemin yüzeyi vardır; kesik yoktur.
- Köşede küçük yazı: "Toprak görseldir."

## 5. Kök bölgesi (`root-zone-v1`)

Kurallar bölüm 13'tedir; uygulama onlardan sapmaz. Saf fonksiyon `apps/web/src/lib/world/root-zone.ts`:

```ts
export const ROOT_ZONE_METHOD = "root-zone-v1";
export type Irrigation = "irrigated" | "rainfed" | "unknown";
export interface RootZoneInput {
  crownDiameterM: number | null;
  treeHeightM: number | null;
  irrigation: Irrigation;
  // Published overall_class (health_class) of the tree in that visit, if any
  // (methodology §5); "dead" and "absent" draw nothing.
  generalClass: "healthy" | "attention" | "problem" | "dead" | "absent" | null;
  // Crown source when the visit had none (13.3, 18-month fallback).
  crownFromVisitDate: string | null;
}
export type RootZone =
  | { kind: "none"; reason: "no_crown" | "dead_or_missing" }
  | { kind: "zone"; R1: number; D1: number; R2: number; D2: number;
      source: "crown" | "height"; crownFromVisitDate: string | null;
      irrigationUnknown: boolean };
export function rootZone(input: RootZoneInput): RootZone;
```

- Sabitler 13.2 ve 13.3'ten birebir (`full_size_crown_m`, katsayı tablosu, `min_*`/`max_*`, geçerli aralıklar, `height_to_crown_factor`). Kodda bölüm 13'e atıf.
- **Kuru ya da Yok** (yayımlanmış `overall_class` `dead` ya da `absent`; sahip için yalnız yayımlanmış değerlendirme): `none/dead_or_missing`. Uzman incelemesinde sınıf yoksa çizilir (13.8/6).
- **18 aylık geri dönüş** (13.3, "en yeni yapraklı dönem `lidar_crown`'u"): adaylar aynı ağacın o ziyaretten önceki 18 ay içindeki `lidar_crown`'larıdır (sınır günü dahil; aynı görünürlük: sahip için yayımlanmış ziyaretler; geçerli taç çapı ya da geçerli boy taşıyanlar). Adaylar arasında önce yapraklı dönem ziyaretleri, sonra: geçerli taç çapı olan en yenisi, yoksa geçerli boyu olan en yenisi.
  - **Yapraklı dönem** kış dışıdır. **Kış** metodoloji §2'deki eşleme: Kasım–Mart (ziyaretin ayı, UTC; oturumda ayrı bir mevsim alanı yok). İşleme hattı yapraksız kış taramasından da taç yükler (yalnız uyarıyla); kışın taç daha dar ölçülür.
  - **Kış ziyareti** kendi tacı olsa bile kendi tacını kullanmaz, 18 ay içinde aynı ağacın yapraklı dönem tacı varsa onu kullanır. Yoksa kendi tacını kullanır (13.3'ün alt satırları geçerli); o da yoksa kış adaylarından seçilir.
  - **Kış dışındaki ziyaret** kendi geçerli taç çapını ya da boyunu kullanır; ikisi de yoksa adaylardan seçilir.
  - Sunucu tarafı veri yükleyicisinde (`tree-3d-data.ts`, `tree-3d.ts` `crownFallbackFor`) seçilir, ziyaret başına `crownFallback: { values, visitDate } | null` olarak verilir; varsa kök bölgesi ondan çizilir. Ölçü çizgileri (§12) geri dönüşü kullanmaz, her zaman ziyaretin kendi tacını gösterir; kural yalnız kök bölgesi içindir.
  - Etiketin "· taç ölçüsü <tarih> taramasından" eki yalnız başka ziyaretin **taç çapından** çizilince eklenir (`source === "crown"`). Başka ziyaretin yalnız boyundan çizilince "· taç ölçüsü yok, ağacın boyundan çizildi"den başka ek yoktur; iki ek birlikte görünmez.
- **Geometri** (`tree-viewer-scene.ts`):
  - `upper`: gövde merkezli, yarıçap `R1`; her (x, y) için üst yüzü `heightAt(x, y)`, alt yüzü `heightAt(x, y) − D1`; alt kenar `D1 / 2` yarıçapla yuvarlatılmış (13.1, 13.5).
  - `deep`: gövde dibindeki zeminden (`groundAtTrunk`) aşağı dikey yarım elipsoit (yatay `R2`, derinlik `D2`); yalnız `D1`'in altında kalan kısmı görünür (13.1).
  - **Revizyon (13.12, 5 Aralık 2026):** aşağıdaki iki maddenin hacim gösterimi demoda okunmadı (soluk sis gibi görünüyordu) ve kaldırıldı. Şimdi kök bölgesi bloğun iki kesik yüzüne kesit olarak boyanır (aynı biçim kuralı; r yüz boyunca uzaklık, d yerel yüzeyden derinlik), dolgu gölgelendiricide gürültüden üretilen krem kök çizgileridir (çizgiler alttaki kremden parlak, kesik yüzlerin toprağı biraz koyu); üst en çok %85, derin en çok %60 (ilk sürümde %45), kenar %15. Ölçülmüş taç kenarı kesikli sarı çember ve kesik yüzlerde `D1`'e inen kesikli sarı çizgiyle (yalnız taç kaynağında); toprak açıkken tacın LiDAR ölçü çizgileri (boy, taç halkası, kesikli taç tabanı) ve açıklamaları gizlenir, yedek taçtan çizilince açıklama maddesi "Taç kenarı (<tarih> taramasında ölçüldü)". "Emici kökler" (üst bantta), "Seyrek derin kökler" (R2'nin hemen dışında, D1 ile D2 ortasında, derin çizgilere kısa gösterge çizgisiyle), "Taç kenarı" (kesikli çizginin tepesinin dışında) sözcükleri sahnede, dar görüntüleyicide (480 px altı) yalnız "Emici kökler", mesaj cümlesi ve iki maddelik açıklama görüntünün altında. Ayrıntı [3d-dunya.md](../../3d-dunya.md) §13.1, kurallar [uzman-ajan-onerileri.md](../../uzman-ajan-onerileri.md) 13.12.
  - ~~Çizim yöntemi uygulayıcıya bırakılır (ışın yürütmeli hacim shader'ı ya da iç içe saydam kabuklar). Görsel koşullar bağlayıcıdır: tek renk kırık beyaz (`#f1ead8`), üst katman en çok %30, derin katman en çok %15 örtücülük; dış %30'da (`edge_fade_fraction`) yatayda ve derinlikte saydamlık sıfıra iner; kontur, ızgara, sayı yok (13.4). Renk kiplerinden etkilenmez. Derinlik yazımı yok (saydam sıralama sorunları için `depthWrite: false`, kesik bloğun içinde çizilir).~~
  - ~~Uygulama (ışın yürütme): kesik çeyreğin prizması iki yüzlü çizilir; kamera prizmanın dışındayken ön yüzler, içindeyken (0,15 m pay) arka yüzler ışını başlatır, böylece kamera kesiğe inince bölge kaybolmaz. Arka yüzler bloğun kesik yüzleriyle çakıştığından derinlikleri kameraya doğru küçük bir payla çekilir (negatif polygon offset'in karşılığı; parça derinliği gölgelendiricide yazıldığı için orada). Parça derinliği prizmanın düz üst yüzünün değil, örtücülüğü olan ilk örneğin derinliğidir (`gl_FragDepth`): eğimde ağacın kesik çeyrekte zemin üstündeki kendi noktaları bölgenin önündeyse örtülmez. Örnek sayısı prizmanın içindeki ışın parçasının uzunluğuna göredir: yaklaşık 2,5 cm'de bir, en az 16, en çok 96 (telefonda ekranın çoğunu kaplayan kısa parçalar az örnek alır; görüntü aynı kalır).~~ *(13.12 ile kaldırıldı.)*
  - Blok kesiğinin dışında kalan kısmı bloğun arkasında kalır; kesik çeyrekte kök bölgesi açıkça görünür.
- Kamera: zemin altına inmez (`lowestCamera` aynı). Düğme açılınca kamera bir kez, yumuşakça (0,6 s), bloğu da içine alacak biçimde uzaklaşır ve yükselme açısı en az 25° olur (13.12'den beri: 20° yükseklikten yandan bakış, hedef gövde ekseninde ağacın tepesiyle bloğun üst %80'inin ortasına iner ve ağacın kutusunda tutulur, ağaç ve blok birlikte çerçevelenir; uzaklaşma sınırı geri çekilmenin bittiği yerden); kapanınca dokunulmaz: uzaklaşma sınırı ağacınkine iner ama kameranın o anki uzaklığının altına düşmez, kullanıcı yakınlaştıkça onunla birlikte iner (bir sonraki sürükleme ya da tekerlek kamerayı içeri çekmez). Blok açıkken ziyaret değişince yeni ziyaretin ilk bloğu bloğu da içine alacak biçimde, anında çerçevelenir ve uzaklaşma sınırı bloğu kapsar.

## 6. Arayüz

- Görüntüleyicinin denetimlerine bir aç-kapa düğmesi: **"Toprak ve kök bölgesi (şematik)"**, `aria-pressed`, varsayılan kapalı. Durumu ziyaret değişince korunur; ağaç değişince sıfırlanır (görüntüleyici zaten ağaç kimliğiyle anahtarlı).
- Açıkken sabit etiket (canvas üstünde, kamera dönünce kaybolmaz): "**Kök bölgesi · şematik, ölçülmedi**" / "root-zone-v1" + koşula göre ekler (13.6: boydan çizildi, `<tarih>` taramasından, sulama bilinmiyor).
- Kök bölgesi çizilmiyorsa (ölçü yok): etiket yerine "Bu ağacın taç ölçüsü yok; kök bölgesi çizilmedi." Toprak bloğu yine çizilir. Kuru ya da Yok: "Bu ziyarette ağaç kuru ya da yok olarak sınıflandı; kök bölgesi çizilmedi."
- "Bu nedir?" açılır metni: 13.6'daki açıklama ve sulama türüne göre pratik not (13.11'de güncellenmiş hali). Çizim açıkken bir ziyaret değişimi çizilen şekli değiştirdiyse o değişimde "Şekil taç ölçüsüyle birlikte değişir; köklerin değiştiğini göstermez." görünür; bir sonraki ziyaret değişiminde ya da düğme kapanınca kalkar.
- Etiketin canlı bölgesi ve etiket ziyaret değişirken yüklenme sürerken de yerinde kalır (yalnız gizlenir); metin değişmezse yeniden okunmaz.
- Bütün metinler `t.tree3d` altında, 13.6 ve 13.11'den kelimesi kelimesine. 13.7'deki yasak söylemler hiçbir metne girmez.
- Tam ekranda düğme ve etiket de görünür.
- Az hareket tercihi: kamera geçişi anında olur.

## 7. Veri

- Parselin `irrigation` alanı (`irrigated`, `rainfed`, `unknown`) görüntüleyiciye sayfa verisiyle gelir (sahip ve uzman sayfası parseli zaten okuyor).
- Ziyaret başına ağacın yayımlanmış genel sınıfı (sahip: yayımlanmış ziyaret; uzman: varsa) ve 18 aylık taç geri dönüşü `tree-3d-data.ts`'te eklenir. Yeni RPC, tablo ya da göç yok; mevcut okuyucular ve satır kuralları kullanılır.
- Kök bölgesi hiçbir yerde saklanmaz, dışa aktarılmaz, rapora girmez (13.8/1).

## 8. Kapsam dışı

- Dünyanın tek ağaç kipi (§11): dünyada parselin zemini zaten var; zemin altı ve kök bölgesi bu sürümde yalnız karnede.
- `irrigation_method` ve lateral düzeni alanları (13.8/2): şema kararı ayrıca `veri-modeli.md`'de tartışılır; `root-zone-v2`.
- Ziyaret seçicinin ve dünyadaki denetim geçişinin 18 ay kuralını kullanması (13.8/5): bu sürümde yalnız kök bölgesi kullanır.

## 9. Test

- Birim (`ground-surface.test.ts`): düz ve eğimli sentetik zemin (eğim korunur, 20. yüzdelik ot tepesini atar), boş hücre ara değeri ve işareti, 3'ten az hücrede yatay düzlem, yarıçap kuralı, `heightAt`.
- Birim (`root-zone.test.ts`): 13.2'deki örnek tablonun beş satırı (tolerans 0,01 m), sınırlar, boydan geri dönüş, aralık dışı ölçü, Kuru/Yok, `unknown` = `rainfed` sayıları ve `irrigationUnknown`.
- Birim: kesik çeyreğin azimuttan hesaplanması (saf yardımcı).
- Birim (veri): 18 aylık geri dönüş seçimi (en yeni, sınırda 18 ay, yayımlanmamışı sahip görmez; kış ziyareti 18 ay içindeki yapraklı dönem tacını kendi tacına yeğler, yoksa kendi tacı; adaylarda yapraklı dönem önce; geçerli çap yoksa geçerli boy) ve etiket ekleri (`root-zone-text.test.ts`: boydan çizilince tarih eki yok).
- Birim (`tree-viewer-scene.test.ts`, WebGL'siz): blok açıkken ziyaret değişiminde çerçeve ve uzaklaşma sınırı bloğu kapsar; blok kapanınca kamera yerinde kalır, sınır yakınlaşmayla iner.
- Tarayıcı (`demo-tour.spec.ts`, ağaç karnesi 3D): düğme varsayılan `aria-pressed=false`; açınca etiket görünür ve "root-zone-v1" içerir; canvas görüntüsü değişir (piksel karşılaştırması yok, boş olmama ve farklılık); mesaj cümlesi, açıklama ve sahnedeki üç sözcük görünür, ölçü çizgilerinin açıklaması gizli (13.12); kapatınca etiket, mesaj ve sözcükler gider; "Bu nedir?" metni açılır. Demo verisinde parsel sulama türü neyse ona uygun pratik not.
- Erişilebilirlik: düğme gerçek `button`, etiket `aria-live="polite"` bölgede bir kez okunur.

## 10. Dokümanlar

- `docs/3d-dunya.md` yeni "§13 Zemin, toprak ve kök bölgesi" (bu tasarımın özeti, bölüm 13'e atıf).
- `docs/kullanim-kilavuzu.md`: sahibin ağaç karnesi 3D'sine iki cümle.
- `docs/metodoloji.md`: "şematik çizimler ölçüm değildir" ilkesine `root-zone-v1` örneği (bir madde).
- `docs/uzman-ajan-onerileri.md` bölüm 13 durum satırı: "Uygulandı (PR #…)".

## 11. Uygulayıcıya bırakılanlar

Kök bölgesinin çizim tekniği (hacim shader'ı ya da kabuklar), ağ üretiminin ayrıntısı, kesik yüzlerin üretimi, etiketin yerleşimi; görsel koşullar (§4, §5, §6) sağlandıkça.
