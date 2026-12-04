# Uydu izleme ve sunum (İP21)

1 Aralık 2026 · Yusuf

Dört parça: uydudan ot tahmini (yalnız personel), haritadan bahçeye iniş ve ot katmanı (demo), bahçenin masada artırılmış gerçeklikle gösterimi, bahçede ağaçların üstünde artırılmış gerçeklik.

| Parça | Durum |
| --- | --- |
| Uydu gözlemi ve ot tahmini (`weed-signal-v1`) | Yazılım var. Toplama her gün kendiliğinden; sınırı olan parsel ertesi sabah listeye girer. Eşikler kalibre edilmedi, yerde doğrulanmadı |
| Haritadan iniş, 3D dünyada ot katmanı | Var. İniş bütün parsellerde; ot katmanı yalnız demo parsellerinde: A'da gerçek gözlemle (gerçek bir bahçede), B'de sentetik veriyle |
| Masada AR, bahçede AR | Var (Android Chrome). Gerçek telefonda ve bahçede denenmedi; iPhone Safari'de düğme çıkmaz |

## 1. Ne iddia ediyoruz, ne etmiyoruz

- Uydu **ölçmez, işaret eder**: "bahçede yeşillik kendi yazına göre arttı". Ot boyu, ağaç bazında değer ve su stresi bu veriden çıkmaz: 20 dönüm ~200 pikseldir, piksel başına ~1,5 ağaç düşer.
- Gözlem bir ölçüm değildir: `public.measurement`'a, karneye ve hizmet önerisine girmez. Hizmet önerisi yayımlanmış ziyaretin `weed_height` cevabına dayanmaya devam eder.
- Otun kuruması, sürüm ve biçme birbirinden ayrılamaz. Ekim–kasımda ve nisan–mayısta ağaç yaprağı da sinyale karışır.

## 2. Görünürlük

- **Sessiz toplama:** Gerçek parsellerin tahminini yalnız personel görür; liste ops ekranındadır. Sahip ve hissedar ne gözlemi ne tahmini okur (`satellite_observation` satır yetkisi, `ops_weed_signals`).
- **Sahip katmanı:** `parcel_weed_layer` yalnız demo org'unun parsellerinde dolar, diğer bütün parsellerde boştur. Demo parselinde gerçek gözlemler bir katman çıkarıyorsa (sezonda açık bir sahne ve önceki yazın tabanı) onları, yoksa sentetikleri gösterir. Gerçek parsele açmak yeni bir migration ister; şartı, en az bir sezonluk gözlemin `weed_height` cevaplarıyla karşılaştırılmasıdır.
- Sentetik satır gerçek org'a yazılamaz. Gerçek satır demo org'unda yalnız gerçek bir bahçedeki parsele yazılır (`private.demo_parcel.real_location`; sahip kararı 2 Aralık 2026); tahmin bir kaynağın satırlarından hesaplanır, ikisi karışmaz (`record_satellite`, `parcel_weed_signal(…, kaynak)`).

## 3. Kural: `weed-signal-v1`

Parametreler `private.weed_signal_params`'tadır; `calibrated: false` taşır.

- **Açık gözlem:** Parselin piksellerinin en az %85'i açık. Gün başına bir gözlem.
- **Taban:** Gözlemden önce biten son yazın (1 Temmuz–31 Ağustos) NDVI ortancası; en az 3 açık gün. Yazın ot kurudur, kalan yeşil büyük ölçüde ağaçtır.
- **Sezon:** 1 Ekim–31 Mayıs.
- **Düzey:** Son iki açık gözlemin **ikisi de** tabanın üstünde olmalı (aralarında en çok 40 gün); düzeyi küçüğü belirler: ≥ 0,06 az, ≥ 0,10 orta, ≥ 0,15 çok.
- **Durumlar:** `ok`, `unconfirmed` (tek gözlem), `no_base`, `out_of_season`, `stale` (30 günden eski), `no_data`. Düzey yalnız `ok`'ta vardır.

**Deneme (1 Aralık 2026).** Şanlıurfa'nın kuzeyinde OpenStreetMap'te fıstık etiketli 16 parsel, 2019–2026. İşaretlenen parsel sayısı sezonla değişti: 2020'de 5, 2021'de 6, 2022'de 0, 2023'te 11, 2024'te 7, 2025'te 1, 2026'da 15. En kurak sezonda (2025) 1, en yağışlılarından birinde (2026) 15. Etiketler ve ot yerde doğrulanmadı. Yapraksız dönemde (15 Kasım–31 Mart) 112 parsel-sezonun yalnız 13'ü işaretlendi.

**Kalibrasyon planı:** Bağlanan her bahçede ilkbahar ve yaz ziyaretinin `weed_height` cevabı, aynı günlerin tahminiyle ops ekranında yan yana durur. Sonra eşik ve parsel düzeyinde düzeltme yeni bir sürümle (`weed-signal-v2`) gelir.

## 4. Veri ve hat

- **Kaynak:** Sentinel-2 L2A, Earth Search açık kataloğu (hesapsız). Atıf: "Sentinel-2 verisi (Copernicus) içerir, işlenmiştir". Servis garantisi yoktur.
- **İki koleksiyon:** Gün önce `sentinel-2-c1-l2a`'dan, yoksa `sentinel-2-l2a`'dan alınır; birincisinde 2022 neredeyse yoktur.
- **Işık düzeltmesi:** İşleme sürümü 04.00'ten beri dosyalara 1000 eklenir. Eski koleksiyonda düzeltmenin yapıldığı işaretlenmemiş 04.00+ dosyalar **atlanır**: 2022 yazında bunlar zaten düzeltilmişti, ikinci kez çıkarmak NDVI'yi 0,09 kaydırdı. Kural `satellite/scenes.py` `offset_of`.
- **Parsel pikselleri:** Merkezi sınırın en az 8 m içinde olanlar; en az 30 piksel. Daha küçük parselde gözlem yoktur.
- **Gizlilik:** Arama kutusu parselin içinde bulunduğu 0,25°'lik hücredir, parselin kendisi gönderilmez. Dosyalardan yalnız ilgili bloklar okunur (bir blok ~10 km).
- **Tablo:** `public.satellite_observation`, ekleme-yalnız; aynı sahne ve yöntem sürümü bir kez yazılır, yeni sürüm yeni satırdır.
- **Komutlar:** `uv sync --extra satellite` (rasterio), sonra `orchados-pipeline satellite fetch|load|update`. Barındırılan projeler: `satellite-data` iş akışı her gün 05:30 UTC'de `SATELLITE_SCHEDULED_PROJECTS`'teki projeler için koşar (varsayılan `["test"]`; pilot, migration pilota çıkınca eklenir); elle de çalıştırılabilir. Sınırı olan yeni parselin ilk çekimi 500 gün geriye gider, sonrakiler yalnız son görüntüden bu yana.
- **Ekran:** `/operasyon/uydu` (ops menüsünde "Uydu: ot").

## 5. Haritadan bahçeye iniş

İnişin ayrı düğmesi yoktur: gezideki **"3D dünya"** düğmesi uydu görüntüsünden indirir (sahip kararı). Önce ülkenin uydu görüntüsü (karolar çizilince, 1,2–3,5 sn), sonra parselin sınırına uçuş (7 sn, en çok 16. yakınlaştırma düzeyine), varsa ot katmanı ve göstergesi, sonra o ziyaretin 3D dünyası kuşbakışı.

- **Bekleme yok:** Varışta 3D dünya haritanın altında yüklenir; harita, dünya açılana kadar ekranda kalır (en az 1,6 sn, ot katmanı varsa 3,2 sn).
- **Dönüş:** "Panoramaya dön" eskisi gibi, düğmeye basıldığı andaki panoramaya ve bakışa uçar.
- "Geç" inişi atlar; "Vazgeç" ve Escape panoramaya döner. Az hareket tercihinde uçuş yoktur. WebGL yoksa doğrudan 3D dünyaya devredilir. Sınırı ve konumu olmayan parselde iniş yoktur, fotoğraf buluta dönüşür ([3d-dunya.md](3d-dunya.md) §3). Personel ekranları iniş göstermez.
- **Altlık** uydu görüntüsüdür: EOxCloudless 2017, Sentinel-2'nin bulutsuz yıllık mozaiği (EOX). Yalnız inişte; diğer haritalar OpenStreetMap'te kalır.
    - **Lisans:** 2016 ve 2017 mozaikleri CC BY 4.0'dır, ücretli hizmette atıfla kullanılabilir. 2018 ve sonrası CC BY-NC-SA 4.0'dır (ticari kullanım yok) ya da EOX'un ücretli ticari lisansını ister. Bu yüzden 2017. Daha yeni bir yıl lisans alınmadan konmaz.
    - **Atıf** haritanın köşesinde, bağlantılarıyla: "EOxCloudless 2017 by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2017), CC BY 4.0" (`SATELLITE_ATTRIBUTION`, `lib/map/basemap.ts`).
    - **Netlik:** Piksel 10 m'dir. Ülke ve il ölçeğinde keskindir; bahçe ölçeğinde bulanıktır, ağaç ve sıra seçilmez. Karolar 15. yakınlaştırma düzeyinde biter, yakında MapLibre büyütür. Bu yüzden uçuş küçük parselde de en çok 16. düzeye iner (`MAX_ZOOM`, `lib/world/descent.ts`); 20 dönümlük parsel ekranda ~150 px'tir. 2017'den sonra kurulan bahçe görüntüde yoktur.
    - **Yol:** Üretimde tarayıcı EOX'a gitmez; karolar kendi vekilimizden gelir (`/harita/uydu/{z}/{x}/{y}.jpg`, H03, T12; [deployment.md](deployment.md) › Harita altlığı). Geliştirmede doğrudan EOX'tan.
    - Keskin, güncel uydu fotoğrafı lisanslı görüntü ister (Maxar, Airbus ya da EOX'un ticari lisansı).
- **Ot katmanı** zemine serilen 10 m'lik karelerdir. Kuşkuya yer bırakmamak için göstergesi her zaman görüntünün gününü ve "uydu tahmini, ölçüm değil" ya da "sentetik örnek, gerçek uydu verisi değil" yazısını taşır. Seviyeler açıktan (az) koyuya (çok) yeşil tonlarla çizilir (`#d9f0a3`, `#78c679`, `#238443`; gösterge, harita, 3D dünya ve AR aynı renkleri kullanır). Bulutun renklerine karışmaz; 3D dünyada kutuyla açılıp kapanır.
- **Su akışı:** Demo parselinde iniş, ot katmanının yanında yağmur suyunun yolunu da animasyonlu damlalarla gösterir (yalnız demo; [arazi-katmani.md](arazi-katmani.md) §9a).
- **Demo verisi:** Parsel başına 2025 yazından üç, 2026 ilkbaharından iki sentetik gözlem (sürüm 9, `demo/satellite.py`).
    - **A gerçek bir bahçede** (sürüm 11; sahibi demoya verdi, 2 Aralık 2026; [demo-turu.md](demo-turu.md) §8.2 Konum): `satellite_targets` onu da verir, günlük `satellite-data` işi gerçek Sentinel-2 gözlemlerini yazar, katman ve göstergesi ("uydu tahmini, ölçüm değil", Copernicus atfı) onları gösterir. Gerçek gözlem yokken (yeni yükleme, CI) sentetikler gösterilir.
    - **B uydurma bir yerde:** yalnız sentetik; gerçek pikseller başka bir tarlayı gösterirdi.
    - Bant yine "konum temsilî" der (sahip kararı).

## 6. Artırılmış gerçeklik

### 6.1 Masada

3D dünyada "Masada göster (AR)": WebXR `immersive-ar` oturumu açılır, yüzey bulununca halka belirir, dokununca nokta bulutu oraya yerleşir (uzun kenarı ~80 cm). Çevirme ve boyutlandırma düğmelerle.

- Gösterilen yine **ölçülmüş bulutun kendisidir**, model değildir (en çok 300 bin nokta, seyreltilmiş ön kısım; [3d-dunya.md](3d-dunya.md) §2).
- Düğme yalnız tarayıcı desteklediğinde çıkar: Android Chrome. iPhone Safari WebXR AR'yi desteklemez; Quick Look model istediği için kapsam dışıdır.
- Kamera görüntüsü tarayıcıda kalır, hiçbir yere gönderilmez.
- **Denenmeyen:** gerçek telefon. Birim testleri ölçek ve merkezlemeyi, tarayıcı testi reddedilen kamerayı denetler.

### 6.2 Bahçede

Gezideki "Bahçede AR" (Android Chrome, bahçedeyken): telefon ağaçlara tutulunca kodları üzerlerinde, taç çapı halkası ve boy çizgisi ölçülmüş ağaçlarda; ortadaki ağacın sınıfı, boyu, taç çapı ve karne bağlantısı altta.

- **Konum GPS'ten alınmaz.** Telefonun GPS'i 3–5 m, pusulası ~10° yanılır; ağaçlar 6–8 m aralıklıdır. Ziyaretçi kodunu bildiği **iki ağacın dibine dokunup** kodlarını seçer; haritanın dönüşü ve kayması bu iki noktadan hesaplanır (`lib/world/orchard-ar.ts`).
- **Denetim:** Dokunulan noktaların arası haritadakiyle 1,2 m'den fazla farklıysa yanlış ağaç seçilmiştir, dokunuş reddedilir. İki ağaç en az 4 m aralıklı olmalıdır. Eşit aralıklı bahçede **aynı aralıktaki başka bir çift** seçilirse denetim bunu yakalayamaz; ekran yakındaki bir kodu karşılaştırmayı ister. Sahadaki doğru kullanım, kodu etiketten ya da karneden bilinen ağaçlarla başlamaktır.
- **Kayma:** İzleme yürüdükçe kayar. 30 m'den uzak ağaç çizilmez; dokunulan ağaçlardan 25 m uzaklaşınca yeniden hizalama önerilir. Düz zemin varsayılır (etiketler dokunulan noktaların ortalama yüksekliğine göre).
- **Gizlilik:** Konum yalnız istenirse, oturumdan önce sorulur; yalnız ağaç listesini sıralar ve telefonda kalır. Kamera görüntüsü de telefonda kalır.
- **Denenmeyen:** gerçek telefon ve gerçek bahçe. Hizalama hesabı birim testlerle (dokunuşlar 15 cm hatalıyken 15 m'de 1 m altı), reddedilen kamera tarayıcı testiyle sınanır.

## 7. Yapılmayanlar

Ağaç bazında uydu değeri, 20 dönümde uydu termali, meyve boyu, santimetreyle ot boyu, sahibe bildirim.

## 8. Testler

`supabase/tests/85_satellite.test.sql`; `services/pipeline/tests/test_satellite.py`, `test_demo_satellite.py`; web birim `lib/satellite/satellite.test.ts`, `lib/map/basemap.test.ts`, `lib/map/tile-proxy.test.ts`, `app/harita/uydu/…/route.test.ts`, `lib/world/descent-ar.test.ts`, `lib/world/orchard-ar.test.ts`; entegrasyon `satellite.test.ts`; tarayıcı `satellite-ops.spec.ts`, `demo-tour.spec.ts` (iniş, ot katmanı, iki AR görünümünde kamera reddi).
