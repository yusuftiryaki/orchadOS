# Tek ağaç 3D: dünyada tek ağaç kipi ve ağaç karnesinde 3D

**Tarih:** 4 Aralık 2026. **İstek (sahip):** "Sahibe ve uzmana tek bir ağacın 3D modeli ile oynama (çevirme, döndürme) imkânı vermeliyiz." Sahip sırayı seçti: önce 3D dünyada tek ağaç kipi (döndür/durdur, kesit, ziyaret geçişi), sonra ağaç karnesinde 3D.

İlgili: [3d-dunya.md](../../3d-dunya.md) (dünya, renk kipleri, etiket ve seçim §10.3, yetkiler §5), [arayuzler.md](../../arayuzler.md) "3D dünya bulutu", [lidar-olcumleri.md](../../lidar-olcumleri.md).

## 1. Amaç ve sınırlar

- **Amaç:** Bir ağacı tek başına, her yönden ve içinden görmek. Sahip ağacının biçimini ve iki ziyaret arasındaki farkını görür; uzman tacın içini, kolların dağılımını ve budamanın etkisini öneri yazmadan önce inceler.
- **Kitle:** sahip, hissedar, demo ziyaretçisi, uzman, ops. Yetkiler bugünkü bulut kurallarıyla aynıdır (3d-dunya.md §5, LiDAR kaydı kapısı dahil); yeni yetki kuralı yok, yalnız yeni dosya türü eski kurala eklenir (Aşama 2).
- **Model değil, bulut (3d-dunya.md §2):** Ağaç noktalarıyla gösterilir. Yüzey, ağ, üretilmiş dal ya da şematik ağaç yoktur. Görülmeyen yer uydurulmaz.
- **Kapsam dışı:** uzmanın 3D'ye not ve işaret bırakması (ayrı iş), yan yana iki ziyaret karşılaştırması, masada AR'da tek ağaç, ağaçtan ölçü alma (cetvel).

## 2. Aşama 1: 3D dünyada tek ağaç kipi (yalnız web)

Veri değişmez: `world.owc` her noktanın ağacını (`tree` dizisi) zaten taşır.

### 2.1 Giriş ve çıkış
- Dünyada bir ağaç seçilince ağaç panelinde **"Yalnız bu ağaç"** düğmesi çıkar. Ölçülmemiş ama noktası olan ağaçta da çıkar; bu bulutta hiç noktası olmayan ağaçta çıkmaz.
- Çıkış: panelde **"Bahçeye dön"** ya da Escape. Escape sırası: önce tek ağaç kipi, sonra seçim, sonra dünya. Çıkınca kamera kipe girmeden önceki yerine 0,8 sn'de döner, ağaç seçili kalır.
- Kip açıkken dünya bölgesi `data-tree-mode="<tree_id>"` taşır (tarayıcı testi buna bakar).

### 2.2 Görünüm
- **Ayırma:** Ağacın noktaları tam parlaklıkta kalır. Ağacın gövdesinden yatayda `taç yarıçapı + 1 m` içindeki ağaca ait olmayan noktalar (zemin, ot) %40 parlaklıkla bağlam olarak kalır (taç çapı yoksa 2,5 m). Diğer her şey (başka ağaçlar, uzak zemin) 0,4 sn'de söner ve çizilmez. Uygulama gölgelendiricide tek uniform'la (odak ağaç indisi, bağlam yarıçapı, gövde konumu); nokta dizileri yeniden yüklenmez.
- Başka ağaçların etiketleri, panorama halkaları, ot katmanı, yürüme kipi ve köşedeki yürüme düğmeleri kipte gizlenir. Bu ağacın ölçü çizgileri (boy, taç çapı halkası, taç tabanı) ve kış iskeleti varsa onun bu ağaca ait parçaları ve kesimleri görünür kalır.
- Renk kipleri (fotoğraf, ağaç boyu, taç çapı, boy değişimi, personelde büyüklük sınıfı) kipte de çalışır. Geçmişi canlandır kipte de çalışır (ışık, don, yağış, rüzgâr).

### 2.3 Kamera
- Kipe girince kamera 0,8 sn'de ağaca döner: hedef, ağacın noktalarının sınır kutusunun ortası (gövde x, y; z kutunun ortası). Uzaklık sınır küresini dikey görüş açısına %15 payla sığdıran uzaklıktır, bakış 20° yukarıdan, kameranın o anki yatay yönü korunur.
- Sürükleme ağacın çevresinde döndürür (OrbitControls, hedef sabit). Yakınlaştırma sınırları `0,3 × r`–`4 × r` (r sınır küresi yarıçapı). Kaydırma açık ama hedef ağacın sınır kutusunun dışına çıkamaz. Kamera zeminin 0,2 m altına inemez.

### 2.4 Döndür / Durdur
- Panelde **"Döndür"** / **"Durdur"** düğmesi (`aria-pressed`). Dönüş 40 sn'de bir tur, yatay eksende.
- Kipe girince dönüş kendiliğinden başlar; az hareket tercihinde (`prefers-reduced-motion`) başlamaz, düğmeyle başlatılabilir.
- Kullanıcı sürüklemeye ya da yakınlaştırmaya başlayınca dönüş durur ve düğme "Döndür"e döner; kendiliğinden yeniden başlamaz.
- Dönüş sürerken sahne her karede çizilir; durunca bugünkü "yalnız değişince çiz" kuralına döner.

### 2.5 Kesit
- Panelde **"Kesit"** seçimi: **Yok** (varsayılan), **Yatay**, **Dikey**, ve bir kaydırıcı.
- **Yatay:** yerden ağacın tepesine kadar bir yükseklik seçilir (varsayılan taç ortası). Bu yüksekliğin ±0,15 m'si (0,3 m dilim) tam parlaklıkta, dilimin dışındaki ağaç noktaları %8 parlaklıkta soluk kalır. Tacın o yükseklikte ne kadar dolu olduğu görülür. Kaydırıcının değeri "Yükseklik 2,4 m" diye yazar.
- **Dikey:** gövdeden geçen, kameraya dönük bir dilim. Dilimin yönü kameranın yatay bakışına diktir ve kamera dönünce (dönüş dahil) onunla döner. Kaydırıcı dilimi gövdeden `−r…+r` kaydırır (varsayılan 0, gövdeden). Değer "Gövdeden 0,6 m" diye yazar.
- Kesit seçilince dönüş durur. Ölçü çizgileri kesitte de görünür.
- Dilim hesabı (düzlem normali, uzaklık, kalınlık) saf fonksiyondur ve birim testlidir; gölgelendiriciye uniform olarak gider.

### 2.6 Ziyaret geçişi
- Bulutu olan birden çok denetim varsa üst çubuktaki denetim seçici kipte de çalışır. Geçişte kip, kesit ve kamera aynen kalır; yeni denetimin bulutunda aynı ağacın noktaları odaklanır (ağaç kimliğiyle, `trees` tablosundan; indis bulutlar arasında farklı olabilir).
- Ağacın seçilen denetimin bulutunda noktası yoksa yalnız bağlam zemini görünür ve panelde "Bu ağaç bu denetimin taramasında yok." yazar.
- Panelde bakılan denetimin tarihi ve o denetimin ölçüleri yazar. Kış taraması ise "Kış taraması (yapraksız)" notu.

### 2.7 Panel (kipte)
Ağaç kodu, denetim tarihi, ölçüler (bugünkü panel satırları), Döndür/Durdur, Kesit seçimi ve kaydırıcısı, "Bahçeye dön", "Ağaç karnesi" bağlantısı (bugünkü gibi; personelde personel bağlantısı). Düğmeler 44 px. Panel `data-world-chrome` taşır. Dar ekranda panel bugünkü ağaç paneliyle aynı yerde ve boyda kalır.

### 2.8 Kod ve test
- Saf yardımcılar `apps/web/src/lib/world/tree-focus.ts`: ağacın noktalarından sınır kutusu ve küre, bağlam yarıçapı, kamera pozu, yakınlaştırma sınırları, hedefin kutuya sıkıştırılması, yatay ve dikey dilimin düzlemi ve bir noktanın dilime düşüp düşmediği, dönüş açısı. Aşama 2'deki görüntüleyici bunları yeniden kullanır; three.js'e bağlı olmamalı.
- `world-scene.ts`: kip, uniform'lar, kamera geçişi, dönüş. `world-view.tsx`: panel ve düğmeler. Metinler i18n mesajlarında.
- Birim (Vitest): `tree-focus.test.ts` bütün saf fonksiyonlar; denetim geçişinde ağaç kimliğinden indis eşlemesi; noktası olmayan ağaç.
- Tarayıcı (`tests/e2e/demo-tour.spec.ts` › "3D world"): demo verisinde ağaç seç → "Yalnız bu ağaç" → `data-tree-mode`; Döndür/Durdur `aria-pressed`; Kesit Yatay ve kaydırıcı; 2025 denetimine geçişte kip kalır; Escape ile çıkış ve seçimin kalması. Personel dünyasında bir kez açılış (`staff-lidar.spec.ts`).
- Doküman: `docs/3d-dunya.md`'ye yeni bölüm "§11 Tek ağaç kipi" (bu bölümün özeti, kod tablosu), `docs/kullanim-kilavuzu.md`'de 3D dünya maddesine bir cümle.

## 3. Aşama 2: ağaç karnesinde 3D

Sahip ve uzman ağacın sayfasında, bahçenin bütün bulutunu indirmeden o ağacın 3D'sini görür. Bugünkü `world.owc` noktaları karışık sırada tuttuğu ve en çok 1,5 milyon noktayla seyreltildiği için tek ağaç için uygun değildir: ayrı, ağaç başına bloklu bir dosya gerekir.

### 3.1 Veri: ağaç bulutları dosyası (`orchados.tree_clouds/1`)
- `orchados-pipeline lidar trees <oturum>` kayıtlı buluttan (`cloud.ply`) ve `lidar world` ile aynı ağaç atamasıyla ve renklendirmeyle (kod paylaşılır, yeniden yazılmaz) `<oturum>.processed/lidar/trees.otc` üretir. `lidar process` dünyadan sonra çalıştırır; `lidar upload` yükler.
- **Seyreltme:** 1,5 cm voksel; ağaç başına en çok 60 000 nokta (fazlaysa sabit tohumlu rastgele alt örnek).
- **Bağlam zemini:** Her ağacın bloğu, gövdeden yatayda `taç yarıçapı + 1 m` (taç çapı yoksa 2,5 m) içindeki ağaca ait olmayan noktaları da taşır (en çok 15 000, 4 cm voksel).
- **Dosya düzeni (küçük sonlu):** `OTC1`, `uint32` başlık uzunluğu `H`, UTF-8 JSON başlık, sıfır dolgu, sonra ağaç blokları. Her blok 4'ün katı bir bayt konumundan başlar ve bitişiktir; web başlığı (önce ilk 8 bayt, sonra başlık) ve tek bir ağacın bloğunu (iki parçasını) HTTP aralık isteğiyle indirir.
- **Başlık:** `schema`, `session_id`, `parcel_id`, `origin_lat/lon/height_m` (world.owc ile aynı yerel düzlem), `voxel_m`, `context_voxel_m`, `colorized`, `method` (`lidar_trees`), `method_version`, `params_hash`, `registration_method`, `registration_version`, ve `trees: [{tree_id, offset, byte_length, point_count, context_count, quantization: {min, scale}, trunk: [x, y], ground_z}]`. Zaman, yörünge ya da kare sırası yoktur (H05).
- **Blok:** `point_count + context_count` nokta; önce ağacın noktaları, sonra bağlam. Blok bitişik iki parçadır, her biri kendi başına çözülür: parça 0 ağaç noktalarının ilk dörtte biri (yukarı yuvarlanır; 4'ten azsa hepsi), parça 1 kalan ağaç noktaları ve bağlam. Parça içinde diziler art arda: `position` `uint16 × 3` (bloğun kendi nicemlemesi), `color` `uint8 × 3` (sRGB), her dizi 4 bayta dolgulu. Başlıkta ağaç başına `chunks: [{offset, byte_length, count}]`. Ağacın noktaları sabit tohumla karıştırılmış sıradadır (her ön kısım düzgün alt örnek).
- **Sözleşme:** `docs/arayuzler.md`'ye "Ağaç bulutları" bölümü. Python yazıcı ve TS okuyucu (`apps/web/src/lib/world/tree-clouds.ts`) aynı küçük sentetik örnek dosyayla test edilir (repoda, test verisi olarak; gerçek bahçe verisi değil).

### 3.2 Veritabanı
- `asset_kind`'e `tree_clouds` (`mime_type = application/vnd.orchados.tree-clouds`), ziyaret başına bir satır, konumu bulutun orijini. Okuma ve imza kuralları `world_cloud` ile birebir aynı: sahip, hissedar ve demo ziyaretçisi yayımlanmış ziyaretin dosyasını; personel hepsini; LiDAR kaydı kapısı aynen. `world_cloud`'u sayan her yetki fonksiyonu ve okuyucu (`asset_parcel_reader_kinds`, imza fonksiyonları, kayıt kapısı) yeni türü de kapsar. Yeni tablo yok.
- pgTAP: `79_world_cloud` deseninde yeni test dosyası (sahip yayımlanmışı görür, incelemedekini görmez; personel görür; kapı; başkası hiçbiri).
- Migration damgası `supabase/migrations/`'taki en yenisinden sonra.

### 3.3 Demo
- Demo derlemesi (`demo build`) bulutu olan her sentetik demo ziyareti için `trees.otc` üretir; yükleyici asset'i ve `demo-media` aynasını yazar; `demo verify` dosyanın varlığını ve başlığını denetler. Demo veri sürümü bir artar. Demo ziyaretçisinin ağaç karnesi bu dosyayı okur.

### 3.4 Web: karnedeki 3D
- Sahibin ağaç karnesi (`/portal/parsel/[parcelId]/agac/[treeId]`) ve uzmanın ziyaret inceleme sayfasında (`/uzman/ziyaret/[sessionId]`) seçili ağacın ayrıntısı (uzmanın ayrı ağaç sayfası yok; "Bu ağacı incele" bağlantısının açtığı yer): ağacın bulutu olan bir ziyaret varsa "3D" bölümü çıkar. En yeni ziyaretle açılır; ziyaret seçici ağacın noktası olan ziyaretleri listeler (sahipte yalnız yayımlanmışlar; uzmanda incelenen ziyaret varsayılan).
- Görüntüleyici (`components/portal/tree-viewer.tsx`, sahnesi `tree-viewer-scene.ts`, dinamik yüklenir): Aşama 1'in `tree-focus.ts` yardımcılarıyla aynı kamera, Döndür/Durdur, Kesit (Yok/Yatay/Dikey) ve ölçü çizgileri (o ziyaretin `lidar_crown` ölçüleri). Bağlam zemini %40 parlaklık. Tam ekran düğmesi. Gezide 3D dünyası olan parselde "Bahçede gör" bağlantısı dünyayı bu ağaçta tek ağaç kipinde açar.
- Kademeli yükleme: önce başlık, sonra ağacın bloğu; blok 200 KB'tan büyükse önce parça 0 (ağaç noktalarının ilk dörtte biri, renkleriyle), sonra parça 1 (kalanı ve bağlam).
- WebGL yoksa bölüm çıkmaz. İmza ya da indirme başarısızsa "3D görünüm açılamadı" notu.
- Test: okuyucu birim testleri (B'de), görüntüleyicinin saf kısımları, entegrasyon (sahibin yayımlanmış ziyaretin dosyasını imzalayabilmesi, incelemedekini imzalayamaması), tarayıcı (demo karnesinde 3D bölümü, Döndür, Kesit, ziyaret değiştirme).
- Doküman: `docs/3d-dunya.md` "§12 Ağaç karnesinde 3D", `docs/veri-modeli.md` yeni asset türü, `docs/kullanim-kilavuzu.md` karnedeki 3D.

## 4. İş bölümü

| İş | İçerik | Bağımlılık |
| --- | --- | --- |
| A | Aşama 1 (§2), yalnız web | Yok |
| B | §3.1–3.3 ve TS okuyucu: hat komutu, dosya, sözleşme, migration, pgTAP, demo, `tree-clouds.ts` | Yok (A ile paralel) |
| C | §3.4 karnedeki görüntüleyici | A ve B birleşmiş olmalı |

## 5. Kararlar (uygulayıcıya bırakılmayanlar)

- Ayrı dosya, `world.owc`'ye ek dizi değil: dünya dosyası karışık sırada ve kademeli yüklemeye göre kurulu; bloklu düzen onu bozardı.
- Ziyaret başına tek dosya, ağaç başına asset değil: yüzlerce asset satırı yerine bir satır ve aralık isteği.
- Kipe girişte dönüş kendiliğinden başlar (az hareket tercihi hariç): demo ziyaretçisi ve sahip için ağacın biçimi ilk bakışta anlaşılır.
- Kesit dilimi 0,3 m, dilim dışı %8: tacın iç sıklığı görünür, bağlam kaybolmaz.
