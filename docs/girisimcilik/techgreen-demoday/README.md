# TechGreen DemoDay 2026

25 Kasım 2026 · Yusuf (sunan). Sunum 3–5 dakika, ardından kısa soru-cevap.

orchadOS DemoDay'e katılmaya hak kazandı (23 Kasım 2026). Başvuru formu `basvuru/` klasöründe. Sunum ve sahnede gösterilecek her şey bu klasörde ve internet olmadan çalışır.

## 1. Dosyalar

| Dosya | Ne |
| --- | --- |
| [orchados-demoday.pptx](orchados-demoday.pptx) | **Organizatöre verilecek sunum (PowerPoint).** 11 slayt ve soru-cevap için 3 yedek slayt (tarama kiti, MARABA-I simülasyonu, finansal öngörü). Video gömülü, konuşma notları sunucu görünümünde. `uretim/build-pptx.js` ile üretilir |
| [index.html](index.html) | Aynı sunumun tarayıcı sürümü. Video kendiliğinden oynar, bölümler videoyla ilerler, not panelinde süre sayacı var. Kendi bilgisayarınızla sunarsanız bunu kullanın |
| [soru-cevap.md](soru-cevap.md) | Muhtemel sorular ve kısa cevaplar; 1-3-5 yıllık finansal öngörü ve başa baş noktası |
| `assets/portal-turu.mp4`, `.webm` | Portal turu, 52 sn, sessiz. 4. slaytta kendiliğinden oynar. Bölümler: karne, sağlık haritası, 360° gezi, kış ve yaz karşılaştırması, 3D bahçe (LiDAR), budama, ağaç karnesi ve hash doğrulaması, hizmetin öncesi ve sonrası |
| `assets/dunya*.jpg`, `gezi*.jpg`, `harita.jpg`, `once-sonra.jpg` | Portaldan alınan durağan görüntüler. `dunya.jpg`, `dunya-budama.jpg` ve `once-sonra.jpg` slaytlarda kullanılıyor (1., 5. ve 6. slayt); öbürleri sosyal medya ve basın için yedek |
| `assets/demo-qr.svg` | Canlı demonun QR kodu: `https://orchados-demo.vercel.app` (son slayt) |
| `assets/maraba-*` | MARABA-I'nın temsili görselleri; `maraba-sim.mp4`, `.webm` ve `-poster.jpg`: robotun simülasyonda kitle bahçe taraması, 44 sn, 24× hızlı (yedek slayt) |
| `drive/` | Başvuruda Drive'a koyacağımızı yazdığımız dosyalar (§4) |
| `fonts/` | DM Sans ve Domine (SIL Open Font License). Google Fonts'tan indirildi, internet gerekmesin diye yerel |
| `stand/` | **Fuar standının baskı dosyaları** (OBA markası): roll-up, iki A2 afiş, A4 broşür, masa kartı, logo. Baskıya hazır PDF'ler `stand/baski/`'ta (§7) |
| `uretim/` | Videoyu, görüntüleri, PDF'leri yeniden üreten betikler (§5) |
| `basvuru/` | Başvuru formunun 2. ve 3. sayfası (3 Kasım 2026'da gönderildi) |

Görüntülerin hepsi demo turunun **sentetik** örnek bahçesinden alındı. Slaytlarda da bu yazıyor; gerçek bir bahçe ya da kişi yok.

## 2. Sunumu açmak

**PowerPoint (`orchados-demoday.pptx`):** Organizatör sunumu PowerPoint biçiminde istedi; onlara bu dosya gönderilir.
- 4. slayttaki video dosyanın içine gömülü (MP4). Kendiliğinden başlamaz; slayta gelince videonun üstüne bir kez tıklayın.
- Konuşma notları ve hedef süreler slayt notlarında. Sunucu görünümünde görünürler (Alt+F5).
- Yazı tipleri Cambria ve Calibri; her Office kurulumunda bulunurlar.
- Organizatörün bilgisayarında sunmadan önce dosyayı açıp 4. slayttaki videonun oynadığını kontrol edin.
- Tasarım ve metin `index.html` ile aynı. Birinde bir değişiklik yapılırsa öbürüne de işlenir: PowerPoint için `uretim/build-pptx.js` düzenlenip dosya yeniden üretilir.

**Tarayıcı (`index.html`):**

1. `index.html`'i Chrome'da açın (çift tıklama yeter; sunucu gerekmez).
2. `F`: tam ekran. Sağ ok, boşluk ya da tıklama: sonraki slayt. Sol ok: önceki slayt.
3. `N`: konuşma notları. Notların üstünde slayt numarası, geçen süre ve plana göre konum görünür. Sayaç ilk ilerlemede başlar; `T` sıfırlar.
4. 4. slayta gelince video baştan oynar ve sağdaki bölüm adı videoyla birlikte ilerler. `V` videoyu durdurur ya da sürdürür. Bölüm adına tıklayınca video o bölüme atlar.
5. Yedek slaytlar (tarama kiti, MARABA-I simülasyonu, finansal öngörü) son slaytın ardından gelir; simülasyon videosu slayta gelince oynar. Soru gelirse sağ okla ya da `End` tuşuyla (finansal öngörü) açılır.

**Süre:** Notlar ~540 kelime, yani rahat bir hızla ~4 dakika 20 saniye. Slayt başına hedef süreler HTML'de (`data-target`) tanımlı ve not panelinde görünür. Video 52 saniye; 4. slaytın notu videoyla aynı hızda okunur.

**Yedek:** `drive/orchados-demoday-sunum.pdf`. USB bellekte de bulunsun. PDF'te video yerine durağan bir görüntü var.

## 3. Sahne günü kontrol listesi

- [ ] Sunumu sahnede kullanılacak bilgisayarda, internet kapalıyken baştan sona bir kez oynatın: yazı tipleri, video ve QR yerel dosyadan gelmeli.
- [ ] Ekran 16:9 olmalı. Görüntü bağlantısının (HDMI ya da USB-C) adaptörü yanınızda olsun.
- [ ] Chrome dışında bir tarayıcı kullanılacaksa videoyu kontrol edin. Sunum MP4'ü (H.264) oynatamazsa WebM'e geçer.
- [ ] **Demo sınırları:** Canlı demo, ziyaretçinin IP adresi başına saatte 10, günde 40 başlatmaya izin veriyor ([demo-turu.md](../../demo-turu.md) §4). Salonun Wi-Fi'ı herkesi tek IP'den çıkarır; QR'ı okutan 11. kişi bekletilir. Etkinlik sabahı demonun barındırıldığı Supabase projesinde (şimdilik test projesi) sınırı yükseltin ve ertesi gün geri alın:
  ```sql
  -- etkinlik günü
  update private.demo_org set ip_hourly_limit = 100, ip_daily_limit = 300;
  -- ertesi gün
  update private.demo_org set ip_hourly_limit = 10, ip_daily_limit = 40;
  ```
  Aynı anda en fazla 200, günde en fazla 500 demo açılabilir. Bu sınırlar yeterli.
- [ ] QR'ı bir telefonla salonun ağından okutup demonun açıldığını görün.
- [ ] Soru-cevaptan önce [soru-cevap.md](soru-cevap.md)'yi bir kez okuyun.

## 4. Drive'a yüklenecekler

Başvuru formunda (sayfa 3, "Destekleyici unsurlar") bir Drive klasörü ve içindekiler sözü verildi. Klasör henüz boş. Formdaki "[Drive klasör linki]" alanı da boş kaldı; jüri bakarsa klasör dolu olmalı.

| Formda | Dosya | Durum |
| --- | --- | --- |
| DemoDay sunumu (PDF) | `drive/orchados-demoday-sunum.pdf` | Hazır |
| Demo turunun ekran kaydı (~2 dk) | `assets/portal-turu.mp4` | Hazır, 52 sn |
| Örnek parsel karnesi ve envanter raporu ("ÖRNEK RAPOR" filigranlı) | `drive/ornek-parsel-karnesi.pdf`, `drive/ornek-envanter-raporu.pdf` | Hazır, demodan indirildi |
| Tarama kiti ve robot kit soketinin şemaları | `drive/tarama-kiti-semasi.png` (kaynak: [docs/img/tarama-kiti.svg](../../img/tarama-kiti.svg)) | Kit şeması hazır. Kit soketi şeması robot reposunda (`maraba/docs/kit-soketi.md`) |
| MARABA-I'nın temsili görseli | `assets/maraba-i.png`, `assets/maraba-dijital-ikiz.jpg` | Hazır |
| MARABA-I simülasyon videosu | `assets/maraba-sim.mp4` | Hazır. Formda "Gazebo" yazıyor; video robotun kendi yazılımını Python simülatöründe (`robot_sim`) gösteriyor, çünkü bahçe senaryosu orada. Gazebo dünyasında bahçe modeli yok |

## 5. Yeniden üretmek

Video, görüntüler ve örnek PDF'ler yerel demo verisinden üretildi (`uretim/`):

1. Yerel Supabase çalışır ve migration'lar güncel olmalı. Demo verisi yüklenir: `pnpm db:demo-tour` (full profil).
2. Web uygulaması üretim derlemesiyle başlatılır, port 3400: `ORCHADOS_DEMO_ENABLED=1 pnpm --filter web build && pnpm --filter web start --port 3400`. Ortam değişkenleri yerel Supabase'in adresi ve anahtarlarıdır.
3. Yerelde Edge Function'lar kapalıdır. Bu yüzden `uretim/demo-login.mjs`, `demo-start`'ın yaptığını servis anahtarıyla taklit eder: `demo_admit` → ziyaretçi hesabı → `demo_start` → sihirli bağlantı → tarayıcıya oturum çerezi. **Yalnız yerelde çalışır.**
4. Komutlar (`SERVICE_ROLE_KEY` ve `ANON_KEY`, `supabase status`'tan):
   - `node uretim/capture.mjs <çıktı>`: Chrome DevTools ekran akışıyla bölüm bölüm kare kaydı ve durağan görüntüler.
   - `python3 uretim/assemble.py <çıktı>`: her bölümü hedef süresine sıkıştırır; ffmpeg listesini ve bölüm zamanlarını yazar. Bölüm zamanları değişirse `index.html`'deki `#chap li[data-t]` değerleri güncellenir.
   - `ffmpeg -f concat -safe 0 -i <çıktı>/list.txt -vf "fps=30,scale=1600:900:flags=lanczos,format=yuv420p" -c:v libx264 -crf 25 -movflags +faststart -an assets/portal-turu.mp4`. WebM için aynı girdiyle `-c:v libvpx-vp9 -b:v 0 -crf 40` kullanılır.
   - `NODE_PATH=<pptxgenjs, react-icons, react, react-dom, sharp> APPLY_THEME=<pptx becerisi>/scripts/apply_theme.js node uretim/build-pptx.js`: PowerPoint sürümü.
   - `node uretim/pdfs.mjs drive`: demo PDF'leri. `node uretim/render-deck.mjs <index.html> <png klasörü> drive/orchados-demoday-sunum.pdf`: slayt görüntüleri ve sunum PDF'i.

**MARABA-I simülasyon videosu** robot reposundan (`~/repos/maraba`) üretilir; robot reposu değişmez:

1. `maraba`'nın `ros2/src/robot_sim/test/` klasörü geçici bir klasöre kopyalanır; içine `uretim/robot-sim-rig.py`, `test_demo_orchard_web.py` adıyla konur.
2. `maraba` geliştirme imajında (`vsc-maraba-*`, `--network host`, repo `/workspaces/maraba`'ya bağlı; `ros2/install` derlenmiş olmalı), `ROS_DOMAIN_ID=77 ROS_AUTOMATIC_DISCOVERY_RANGE=LOCALHOST` ile (ağdaki kit Pi'ı etkilemesin): `DEMO_RUN_DIR=<klasör> python3 -m pytest -p no:cacheprovider -s test_demo_orchard_web.py`. Simülasyon 3 × 5 ağaçlık bahçeyi, kiti ve robotun web sayfasını (port 18080) açar; kit hazır olunca `<klasör>/ready` yazar.
3. `node uretim/robot-sim.mjs <çıktı>`: sayfayı kayıt için düzenler (uydu katmanı kapalı, ağaçlar taç olarak çizili, robotun izi), görevi sayfanın "Görev" sekmesinden başlatır, bitene kadar kaydeder (~13 dk). Sonuç `<klasör>/result.json`'da: 23 Kasım kaydında 20/20 koridor, 15 ağacın hepsi dört yönden, temas yok.
4. ffmpeg: başlangıçtan 7 sn gerçek hızda, görev 24× hızlı, son kare 2,5 sn; `maraba-sim.mp4` ve `.webm`.

3D sahneler (360° gezi, LiDAR dünyası) yazılımla (SwiftShader) çizildiği için kayıt gerçek zamandan yavaştır. `assemble.py` bu bölümleri hedef süreye sıkıştırır; bu bölümlerde video ~12 kare/sn'dir.

## 6. Kararlar ve açık noktalar

- **Yatırım talebinde tutar yok (sahip kararı, 23 Kasım):** 11. slayt yalnız "tohum yatırım" diyor; sahnede tutar söylenmez. Sorulursa cevap [soru-cevap.md](soru-cevap.md)'de (ilk 12 ay ~1 milyon TL, dört yılda ~4,6 milyon TL dış finansman).
- **Robot vurgusu:** Tarama bugün ekiple, ama düzenli ziyaretleri kit takılı MARABA-I otonom yapacak; 3. ve 10. slayt bunu söylüyor.
- **Finansal öngörü:** [finansal-plan.md](../finansal-plan.md)'den (2027–2030). 5. yıl (2031) soru-cevap için aynı varsayımlarla uzatıldı; finansal planda yok.
- **360° gezi:** Videodaki gezi ve "aynı nokta" bölümleri bahçenin ortasındaki bir noktadan başlar (`capture.mjs`, `INNER_PANORAMA`); gezinin varsayılan ilk panoraması parsel kenarında.
- **E-posta ve alan adı:** Şirket e-postası ve alan adı henüz yok. Son slaytta bunların yerine canlı demonun QR kodu ve adresi var.
- **Fiyatlar:** Lansman fiyat listesinden ([fiyatlandirma.md](../../fiyatlandirma.md)) alındı, KDV hariç ve dönüm başına yıllık: Temel 416, Standart 720, Kapsamlı 1.008 TL. Başvuru formu fiyat için "pilotta kesinleşecek" diyor; slaytta da "lansman fiyat listesi" diye geçiyor.
- **Yeşil etki slaytı (8):** Rakamlar yayımlanmış kaynaklardan alındı; orchadOS'un kendi etkisi henüz ölçülmedi ve slayt da bunu söylüyor.
  - %46–68 daha az ilaç: USDA ARS'ın ağaca (kanopiye) göre ayarlı püskürtücüsü, fidanlık denemeleri. Bizim ürünümüz püskürtmüyor; sorunlu ağacı gösterip hedefli ilaçlamayı mümkün kılıyor.
  - ~58 bin ton bitki koruma ürünü: Tarım ve Orman Bakanlığı BKÜ kullanım istatistikleri, 2023 satırı (57.766). Birim tablodan doğrulanmalı.
  - 2,7 kg CO₂/L dizel: DEFRA faktörü 2,688.
  - Tarımın sera gazındaki payı %12: TÜİK 2023.
- **Sentetik veri:** LiDAR ölçümleri, budama analizi ve portal sentetik bahçede çalışıyor. Gerçek ilk tarama Aralık 2026'da. Slaytlar ve notlar bunu açıkça söylüyor ([../README.md](../README.md) §8, "ölçülmeyeni iddia etme").

## 7. Fuar standı (OBA)

Stantta çatı marka **OBA (Otonom Bahçe Asistanı)**; altında iki ürün: **orchadOS** (platform, dijital ikiz) ve **MARABA-I** (robot). Logo geçicidir: ortada ağaç tacı, çevresinde robotun rotası, üstünde robot (kehribar nokta). Renkler ve yazı tipleri sunumla aynı.

| Dosya (`stand/baski/`) | Ölçü | Baskı |
| --- | --- | --- |
| `oba-rollup-85x200.pdf` | 85 × 200 cm (+3 mm taşma: 856 × 2006 mm) | Roll-up. Üstteki ~4 cm çıtanın, alttaki ~10 cm kasetin içinde kalır; bu bölgelerde önemli bir şey yok |
| `oba-afis-orchados-A2.pdf` | A2 (+3 mm: 426 × 600 mm) | Afiş, platform: adımlar, 3D bahçe, gezi, sağlık haritası, kış iskeleti, QR |
| `oba-afis-maraba-A2.pdf` | A2 (+3 mm) | Afiş, robot: etiketli çizim, ne yapacak, nerede |
| `oba-brosur-A4.pdf` | A4, 2 sayfa (+3 mm: 216 × 303 mm) | Çift yüzlü el broşürü: sorun, çözüm (platform ve robot) / özellikler, hizmet (öncesi ve sonrası), QR. Yol haritası, fiyat ve yeşil etki bilerek yok (sahip kararı, 26 Kasım) |
| `oba-masa-karti-A4.pdf` | A4, taşmasız | Ofis yazıcısında basılır, ortadan katlanır; iki yüzde de QR. Üst yarı ters basılıdır, kart dikilince düz okunur |
| `oba-logo.pdf` | 180 × 90 mm, 3 sayfa | Logo: açık zeminde, koyu zeminde, yalnız işaret |
| `oba-afis-A2.pdf`, `oba-afis-A2-kesimsiz.pdf` | A2 (taşmalı / kesim ölçüsünde) | **Düşük bütçeli stant için tek afiş:** marka, iki ürün, dört adım, QR. Kesimsiz sürüm fotokopi ya da plotter dükkânında olduğu gibi basılır |
| `oba-brosur-A4-kesimsiz.pdf` | A4, 2 sayfa, taşmasız | Broşürün fotokopi dükkânı sürümü: "gerçek boyut / %100" ile basılır; kenarlarda yazıcının beyaz payı kalır, içerik güvenli alanda |

- **Matbaa için:** PDF'lerde yazılar dış hatta çevrildi (yazı tipi gerekmez); çizimler ve QR vektör. Renkler RGB; matbaa CMYK'ya çevirir, koyu yeşil ve fıstık yeşili sorunsuz çıkar. Taşma payı sayfanın içinde, kesim işareti yok; matbaa isterse söylenir.
- **Görüntü çözünürlüğü:** Portal görüntüleri 1560–1920 piksel. A2'de ~100–120 dpi, roll-up'ta ~50 dpi; 1–2 m'den bakınca yeterli ama yakından nokta bulutu yumuşak görünür. Daha net isterseniz `capture.mjs` daha yüksek çözünürlükle yeniden çekilir (§5).
- **Dürüstlük:** Her parçada "sentetik örnek bahçe" ve "MARABA-I temsili görsel; otonomi simülasyonda doğrulandı" notu var (§6, [../README.md](../README.md) §8).
- **İletişim:** Broşürde isimden sonraki e-posta ya da telefon satırı yalnız üretim sırasında doldurulur ve repoya girmez: `STAND_CONTACT="…" node uretim/render-stand.mjs brosur` dosyaları `*-iletisim.pdf` adıyla yazar (`oba-brosur-A4-iletisim.pdf`, `oba-brosur-A4-iletisim-kesimsiz.pdf`); bu adlar `.gitignore`'da. Basılacak broşür bunlardır; repodakiler iletişimsizdir.
- **MARABA-I görselleri:** `stand/maraba-3d/` altında, three.js ile çizilmiş temsili 3D sahneler (3600 × 2250): `maraba-orchard.jpg` (bahçede, ot biçerken; roll-up, afiş, broşür), `maraba-twin.jpg` (gece, dijital ikiz: nokta bulutu ağaçlar, rota, işaretli ağaç halkaları), `maraba-studio.png` (şeffaf zeminli, yalnız robot). Görünüm `assets/maraba-dijital-ikiz.jpg`'deki dört tekerlekli arazi robotuna benzetildi; gerçek tasarımdaki hub motorları ve sarhoş tekerlekleri bu görselde yok, ölçüler yaklaşık. Afişteki etiket çizgileri sahnenin `maraba-orchard.json` dosyasındaki parça konumlarından. Yeniden çizmek: `node uretim/render-maraba.mjs [orchard studio twin] [--w 3600 --h 2250]` (kaynak `stand/maraba-3d/sahne.html`; Chromium yazılımla çizer, yaklaşık 1 dakika). Sahne değişirse afişteki etiket konumları `.json`'a göre güncellenir.
- **Yeniden üretmek:** Kaynaklar `stand/*.html` (ortak stil `stand.css`, logo `stand.js`). `node uretim/render-stand.mjs [rollup afis-oba afis-orchados afis-maraba brosur masa-karti logo]`: Playwright'ın Chromium'u ve Ghostscript (`gs`) gerekir. Chromium değişken yazı tiplerini Type 3 olarak gömdüğü için Ghostscript yazıları dış hatta çevirir.

