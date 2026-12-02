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
| Gerçek tarama, gerçek ağaç, gerçek usta | Yok |
| Sahibe ya da ustaya gösterim, veritabanı | Yok |

## 2. Akış

```
sentetik bahçe (önce/sonra bulut) → lidar skeleton, lidar pruning → dataset.csv
  → model/ → pruning-advice.json → advice-web.json → /operasyon/budama (3D, AR)
  → budama-cevaplari.json → dataset.csv (feedback) → yeniden eğitim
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

## 6. Telefonda deneme

1. Android telefon, Chrome, Google Play AR Hizmetleri. Sayfa https üzerinden açılır (PR önizlemesi ya da test ortamı).
2. Ops hesabıyla `/operasyon/budama`; "Boş alanda göster" → "Kamerayı aç" → yere dokun.
3. İki noktayla hizalama için açık alanda 8 m arayla iki işaret.
4. Not edilecekler: yerleşme süresi, yürüyünce kayma (cm), güneşte görünürlük, dalı seçme kolaylığı.
5. "Cevapları indir" → `lidar advice feedback` → `lidar advice train`.

## 7. Gerçek veriye geçiş için gerekenler

- Aynı ağaçların aynı kış budamadan önce ve sonra taranması (Temel ve Standart pakette tek kış ziyareti var; metodoloji §2).
- Elle doğrulanmış kesimlerle etiket doğruluğu.
- Kesim nedenlerinin kaydı, ustayı tanıtmayan bir usta anahtarı.
- Görülmemiş bahçe ve ustada sıklık kuralını geçen bir model ve uzmanın kör değerlendirmesinde düşük zararlı öneri oranı.
- Öneri gören usta modelden etkilenir: cevaplar yarım ağırlıkla eğitime girer, bazı ağaçlar önerisiz budanmalıdır.
