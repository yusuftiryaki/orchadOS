# Hasat Yardımcısı ve Branda Döngüsü (konsept)

4 Aralık 2026 · Yusuf

Kırmızı Antep fıstığı hasadında zamanın büyük kısmı fıstığı dalda toplamaya değil, brandayı sermeye, taşımaya ve yerde kalan fıstığı elle toplamaya gidiyor. Bu doküman bu işleri en az insan emeğiyle, ucuz makine ve ekipmanla yapmanın yolunu anlatır. Üç parçası var: kaçağı azaltan bir branda tasarımı, brandayı yükle taşımayı kaldıran bir branda döngüsü ve bu döngüyü taşıyan uzaktan kumandalı ya da kendi giden bir hasat yardımcısı. Yerde kalan fıstık için de emişli toplama önerilir.

Bu doküman bir konsepttir: iş paketi, şema ve kod yok. Hasat yardımcısı, [robot-filo-platformu.md](robot-filo-platformu.md)'deki hizmet kataloğunda "hasat yardımcısı (saatlik kiralama)" olarak yer alıyor. Buradaki gereksinimler o hizmetin sahadaki karşılığıdır. Ağaç başına tartım [verim-tahmini.md](verim-tahmini.md) §7'deki kalibrasyona veri verebilir.

Ölçüler **varsayımdır**: branda ölçüsü hasattan önce doğrulanacak (§9). Varsayım değişirse §4 ve §5'teki sayılar yeniden hesaplanır.

## 1. Sorun

| İş | Bugün nasıl yapılıyor | Neden zaman alıyor |
| --- | --- | --- |
| **Önceden düşmüş kuru fıstık** | Branda serilmeden önce ağaç altından elle toplanır | Branda altında kalırsa ezilip yumuşak toprağa gömülür ve kaybolur. Bu yüzden toplama zorunlu, ama tek tek eğilerek yapılıyor |
| **Brandadan kaçan fıstık** | Hasattan sonra branda kenarlarından, iki branda arasından ve gövde dibinden elle toplanır | Sırıkla vurulan salkım brandada sekip dışarı kaçar. İki branda kenar kenara serildiği için arada ve gövde çevresinde boşluk kalır |
| **Brandayı taşımak** | Ağaç başına iki branda serilir, her birini iki kişi serer. Dolu branda römorka, boş branda bir sonraki ağaca iki kişiyle taşınır | Yük insan sırtında taşınıyor. Serme, vurma ve taşıma birbirini bekliyor |

## 2. Bugünkü yöntem ve varsayımlar

- Ağaç başına **iki branda**, her biri yaklaşık **5 × 3 m** (sahibin tahmini, doğrulanmadı).
- Ağaç başına **10–30 kg yaş fıstık** (sahibin tahmini).
- Kırmızı hasatta römork sıraya girer, fıstık önce elekten geçer (yaprak ve sap ayrılır, kırmızı ile yeşil ayrılmaz), sonra römorka gider. Boz hasatta branda doğrudan römorka boşaltılır.
- Hasat boyunca traktör şoförü römorkun başında kalır.
- Branda malzemesi bugünkü PE branda olarak alındı. Ağırlığı yaklaşık 150–200 g/m², yani 5 × 3 m'lik bir branda 2–3 kg.

## 3. Kısıtlar (sahip kararları, 4 Aralık 2026)

| Seçenek | Karar | Neden |
| --- | --- | --- |
| Hasattan haftalar önce ağaç altına ağ sermek | Olmaz | Sahip kararı |
| Ağaç altını düzleyip sıkıştırmak | Olmaz | Ağaç altında yapılamaz. Bu yüzden düz zemin isteyen yöntemler elendi: yerde yuvarlanan sepet toplayıcı ve fıstığı üfleyiciyle brandaya geri itmek |
| Gövde silkeleme makinesi ya da silkeleme hizmeti | Olmaz | Ağaca zarar veriyor |
| Önceden düşenleri branda altında bırakıp hasattan sonra toplamak | Olmaz | Branda altında ezilip toprağa gömülüyorlar |
| Hasat yardımcısının yanında ayrı bir yürüyen sürücü | Olmaz | O zaman bir kişi kazanılmaz. Yardımcı en az uzaktan kumandalı olmalı |
| Yardımcının taşıma yükü | Yaklaşık 100 kg yeter | 500 kg zaten fazla |

## 4. Branda tasarımı: yakalı branda

Bahçede **tek tip branda** dolaşır. Her branda hem yarım branda hem ek parça olarak kullanılabilir. Standart brandayı buna çevirmenin ölçülü şeması, malzeme listesi ve adımları: [hasat/branda-donusum.pdf](hasat/branda-donusum.pdf) (OK-HAS-001; kaynağı `hasat/make_pdfs.py`, `uv run docs/hasat/make_pdfs.py` ile yeniden üretilir).

```
          5 m
  ┌──────────────────┐
  │                  │
  │                  │ 3 m      Dış üç kenarda Ø16 PE boru
  │        ╭─╮       │          7 halka: 4 köşe, karşı kenar ortası, oyuğun iki yanı
  │        │ │       │
  └────────┘ └───────┘
          U oyuk + yaka
     (50 cm genişlik, 50 cm derinlik)
```

| Özellik | Ölçü (varsayım) | Ne işe yarar |
| --- | --- | --- |
| **Gövde oyuğu** | 5 m'lik kenarın ortasında U oyuk: 50 cm genişlik, 50 cm derinlik (25 cm düz, ucu 25 cm yarıçaplı yarım daire). Kenarı iki yüzden bantlı | Branda gövdeye kadar sürülür, gövde oyuğun ucuna oturur. Oyuğun ucu gövdeye dayanınca iki brandanın oyuklu kenarları gövdeyi 25'er cm geçer, yani bindirme kendiliğinden 50 cm olur. Yarım daire oyuk bunu sağlamaz: iki brandanın oyuk merkezleri 50 cm kayık kalır |
| **Yaka** | 170 × 30 cm yumuşak kumaş, serbest kenarından 8 cm arayla 20 cm derin saçak kesikli. Oyuk kenarına ve iki yanda kenar boyunca 20'şer cm dikilir ya da bantlanır | Açık kalan tek yer gövde çevresindeki 25 cm yarıçaplı dairedir. Saçaklar gövdeye yaslanıp bu halkayı kapatır. Oyuk 45 cm'ye kadar gövde alır, daha kalın ya da çok gövdeli ağaçta 60 cm kesilir |
| **Bindirme** | İki branda birleşim çizgisinde 50 cm üst üste (dikiş yok) | Brandalar arasında boşluk kalmaz. Eğimde yukarıdaki branda üste gelir, yuvarlanan fıstık alttakinin üstüne akar |
| **Kenar borusu** | Dış üç kenarda (iki kısa ve oyuksuz uzun kenar), kenardan 5 cm içeride Ø16 PE boru, 50 cm arayla kuşgözünden kablo bağıyla. Atölyede kenar kılıfına geçirilir | Kenar ağırlaşır, rüzgârda kalkmaz. Sekip kenara gelen fıstık takılır. Gerçek bir duvar değildir |
| **Halkalar** | 7 halat halka: 4 köşe, oyuksuz kenarın ortası (L6) ve oyuğun iki yanı (L2, L3; oyuğun yırtılmasını da durdurur). Karabina L6'ya bağlı | Halkalar karabinaya toplanınca branda çuval gibi kapanır (bohça), kaldırırken kenardan fıstık dökülmez. Römork başında tek noktadan asılır (§6) |
| **Numara** | Her brandaya boyayla büyük bir numara ve ÜST yazısı | İstenirse ağaç başına tartım için (§6) |

**Örtülen alan.** İki branda 50 cm bindirmeyle yaklaşık **5 × 5,5 m** örter. Gövde ortadadır. Kenarlara uzaklık 2,5–2,75 m'dir. Yani taç çapı 5 m'ye kadar olan ağaçlar kenarda pay kalmadan örtülür. Sekme payı da isteniyorsa taç çapı yaklaşık 4 m'ye kadar rahattır.

**Büyük ağaçlar: ek parça.** Taç daha büyükse aynı tip bir branda, taşan tarafa 50 cm bindirilerek eklenir. Oyuk bindirmenin altında kalır (oyuk derinliği 50 cm, bindirmeye eşit). Önce eğimin aşağısına ya da vuruş yapılan tarafa eklenir. Büyük ağaçta brandanın üç ya da dört olması döngüdeki branda sayısını artırır (§5).

**Ölçüyü veriden seçmek.** Envanterdeki ve LiDAR ölçümlerindeki taç çaplarından ([lidar-olcumleri.md](lidar-olcumleri.md)) ağaçların kaçta kaçının iki brandayla örtüldüğü hesaplanabilir. Hedef: ağaçların yaklaşık %80'i iki branda, kalanı ek parça. Gerekirse branda boyu buna göre değiştirilir.

**Sermek.** Her branda gövdeye bir yandan sürülür, oyuk gövdeye oturur. Bugünkü sermeyle aynı hareket. Boş ve tek tip olduğu için hangi brandanın hangi ağaca gideceğini düşünmek gerekmez.

## 5. Branda döngüsü

Dolu branda kimsenin sırtında taşınmaz. Bohça olarak hasat yardımcısına konur, boş branda ise bir sonraki ağaca önceden serilmiş olarak bekler. Serme, vurma ve toplama birbirini beklemeden aynı anda yürür.

```mermaid
flowchart LR
    S["Serme ekibi<br/>önce yerdeki fıstığı emer,<br/>sonra 2 boş branda serer<br/>(1–2 ağaç önden)"] --> V["Vuruş ekibi<br/>serili ağaca gelir,<br/>vurur, geçer"]
    V --> B["Bohça ekibi<br/>halkaları karabinaya toplar,<br/>bohçayı yardımcıya koyar"]
    B --> Y["Hasat yardımcısı<br/>römorka gider"]
    Y --> R["Römork başı (şoför)<br/>bohçayı eleğe boşaltır"]
    R -->|boş brandalar| Y2["Yardımcı boş brandalarla<br/>serme ekibine döner"]
    Y2 --> S
```

**Döngüdeki branda sayısı.** Aynı anda döngüde olan ağaç sayısına bağlıdır: önde serili 1–2 ağaç, vurulan 1, toplanmayı bekleyen 1, yardımcının üstünde ve römork başında 2–3. Toplam 5–7 ağaç, yani **10–14 branda** ve yedekle **16 branda**. Ek parça alan büyük ağaçlar sayıyı artırır. Bugün 2–4 branda kullanılıyor. Fark birkaç branda parası, buna karşılık dolu branda taşıyan iki kişi serbest kalır.

**Bohça ağırlığı.** Ağaç başına 10–30 kg fıstık iki brandaya bölününce branda başına 5–15 kg fıstık düşer. Brandanın 2–3 kg'ı eklenince **bohça 7–18 kg** olur. İki kişi kolayca kaldırır.

**Sefer başına ağaç.** Ağaç başına yük 15–35 kg (fıstık ve iki branda). 100 kg yükle bir seferde **düşük verimde yaklaşık 6, yüksek verimde 2–3 ağaç** taşınır. Römorka uzaklık ve yardımcının hızı bilinince saatte kaç sefer gerektiği hesaplanır (§9).

**Boz hasat.** Elek yoktur, bohça doğrudan römorka boşaltılır. Döngünün geri kalanı aynıdır.

## 6. Hasat yardımcısı gereksinimleri

| Gereksinim | Değer (varsayım) | Neden |
| --- | --- | --- |
| Taşıma yükü | 100 kg | Sahip kararı (§3). 2–6 ağacın bohçası |
| Kasa yüksekliği | Yerden 50–60 cm | Bohçayı iki kişi diz-kalça hizasına kaldırır, omuza değil |
| Kasa alanı | Yaklaşık 1,0 × 1,4 m, 30–40 cm kenarlıklı | 6–8 bohça yan yana ya da üst üste. Bohça hacmi ölçülünce kesinleşir |
| Tahrik | Elektrikli | Sessiz, egzozsuz ve robot beyniyle sürülebilir |
| Zemin | Sürülmüş, yumuşak, tekerlek izli sıra arası. Yardımcı ağaç altına girmez | Bohçalar sıra arasındaki yardımcıya taşınır |
| Kumanda, aşama 1 | Ölü adam düğmeli uzaktan kumanda | Ayrı bir sürücü gerekmez, bohça ekibinden biri gönderir |
| Kumanda, aşama 2 | Beni izle (UWB) | Bohça ekibini kendiliğinden izler |
| Kumanda, aşama 3 | Ağaç haritası ve RTK ile ağaç ile römork arasında mekik | İnsansız. MARABA'nın beyni ve yazılımı ortaktır, tahrik tabanı daha ağırdır |

**Römork başında boşaltma.** Şoför her bohçayı (7–18 kg) yerden kaldırıp eleğe boşaltırsa bu hasat boyunca yüzlerce kaldırma eder. Römork yanına kurulan basit bir askı (dikme, kol ve el vinci ya da makara) bohçayı karabinasından kaldırıp eleğin üstüne getirir. Halkaların bir kısmı çözülünce bohça eleğe boşalır. Boş branda katlanıp yardımcıya geri konur.

**Ağaç başına tartım (isteğe bağlı).** Askıya bir asma kantar eklenirse her bohça boşaltılmadan tartılır. Branda numarası serme sırasında ağaç numarasıyla eşleştirilirse ağaç başına yaş kg kendiliğinden toplanır. Bu, [verim-tahmini.md](verim-tahmini.md) §7'deki `harvest_kg_fresh` kalibrasyonunu yalnız referans ağaçlara bağlı olmaktan çıkarır. Eşleştirme yükü (hangi branda hangi ağaçta) aşama 3'te yardımcının konumundan gelir, öncesinde elle tutulur.

## 7. Yerdeki fıstık: emişli toplama

Önceden düşenler serilmeden önce toplanmak zorunda. Branda kaçağı da §4 ile azalsa bile sıfırlanmaz. Zemin düzlenemediği için düz zemin isteyen yöntemler elendi (§3). Geriye **emişli toplama** kalıyor.

- **Fındık tipi aspiratörlü toplayıcı.** Karadeniz'de eğimli, taşlı ve düz olmayan fındık bahçeleri için yapılmıştır. Makine sıra arasında durur, işçi 5–10 m'lik hortumun ucuyla ağaç altını gezer. Fıstık fandan geçmez, önce ayırma haznesine düşer, bu yüzden kırılmaz. Elek toprağın ve yaprağın çoğunu ayırır. Ağaç altındaki toprak yumuşak olduğu için hortum toprak da çekecektir. Elekli model şarttır. Kuru fıstıkta denenmedi, alınmadan önce sınanmalı.
- **Ucuz deneme düzeneği.** Islak-kuru elektrikli süpürge ile hortum arasına siklon ayırıcı kova konur, fıstık kovaya düşer, motora gitmez. Akımı arabadaki küçük bir jeneratör verir. Ucuzdur ve emişin bu bahçede işe yarayıp yaramadığını birkaç ağaçta gösterir. Malzeme, montaj, tezgah testi, saha testi ve veri formu: [hasat/emis-deneyi.pdf](hasat/emis-deneyi.pdf) (OK-HAS-002).
- **Kaçınılacak:** Yaprak emici bahçe makineleri. Çoğu emdiğini fanda öğütür.
- **Ayrı torba.** Yerden toplanan fıstık hasat edilen fıstıkla karıştırılmaz. Önceden düşenlerin çoğu boş, kurtlu ya da kabuğu bozuktur. Toprağa değen fıstıkta aflatoksin riski de daha yüksektir.
- **İleride.** Emiş ünitesi hasat yardımcısına konabilir. Serme ekibinin önünde giden yardımcıda işçi yalnız hortumu tutar.

## 8. Deneme planı

Hasattan önce yapılabilecek bir şey yok, deneme ilk hasada bağlı. 10 ağaçlık bir deneme yeterli: 5 ağaç eski yöntemle, 5 ağaç yeni yöntemle. Ölçülecekler:

| Ölçü | Nasıl |
| --- | --- |
| Ağaç başına serme, vurma, bohça ve taşıma süresi | Kronometre, iş başına dakika ve kişi sayısı |
| Önceden düşenlerin toplanması | Ağaç başına kg ve dakika, elle ile emişli karşılaştırılır |
| Brandadan kaçan fıstık | Branda kaldırıldıktan sonra kenar, ara ve gövde dibinden toplanan kg |
| Kaldırırken dökülen | Bohça kapatılırken ve taşınırken yere düşen kg (göz kararı yeter) |
| Ağaç başına verim | Tartılıyorsa yaş kg |

Hasat yardımcısı hazır değilse branda döngüsü önce bir el arabası ya da römorkun kendisiyle denenebilir. Branda tasarımının ve bohçanın kazancı yardımcıdan bağımsız ölçülür.

## 9. Açık sorular

- **Branda ölçüsü** doğrulanacak. §4 ve §5'teki sayılar 5 × 3 m varsayımına dayanıyor.
- **Taç çapı dağılımı:** Envanter ve LiDAR'dan iki brandayla örtülen ağaç oranı hesaplanacak.
- **Gövde kalınlığı:** Yaşlı ve çok gövdeli ağaçlarda 50 cm'lik oyuk yetiyor mu, yoksa 60 cm mi kesilmeli? Bahçedeki en kalın gövde ölçülecek.
- **Sıra arası genişliği, ağaçtan römorka ortalama uzaklık ve sıra başına dönüş alanı:** Sefer sayısı ve yardımcının boyu buna bağlı.
- **Bohça hacmi:** Kasa alanı için 5–15 kg yaş fıstığın bohça olarak kapladığı yer ölçülecek.
- **Emişli toplayıcı:** Fındık makinesi kuru fıstıkta ve yumuşak toprakta nasıl çalışıyor? Toprak ayırma yeterli mi?
- **Ekip düzeni:** Bugün ağaç başına kaç kişi çalışıyor? Döngüde serme, vuruş ve bohça ekiplerinin kişi sayısı denemeyle belirlenecek.
- **Ağaç başına tartım isteniyor mu?** İsteniyorsa branda ile ağaç eşleştirmesi baştan kurulur.
