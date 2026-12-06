# orchadOS Personel Kullanım Kılavuzu

29 Ekim 2026

## Giriş

Bu kılavuz, orchadOS'ta ofiste ve sahada çalışan personelin günlük işini adım adım anlatır. Bahçe sahibi portalı ve uzman paneli burada yalnızca işin size değdiği yerde geçer.

Her ekranın düğme düğme, ekran görüntülü anlatımı: [Ekran ekran kullanım kılavuzu](kilavuz/README.md).

orchadOS, Antep fıstığı bahçelerini yılda dört kez 360° kamera ve GPS ile tarar. Yapay zekâ ön değerlendirme yapar, ziraat mühendisi (uzman) her ağaca karar verip raporu imzalar, sahip raporu portalda görür. Sizin işiniz bu zincirin başı ve ortasıdır: bahçeyi sisteme almak, ziyareti planlamak, sahada eksiksiz taramak ve veriyi uzmana hazır hale getirmek.

| Rol | Kim | Ne yapar | Kullandığı araç |
| --- | --- | --- | --- |
| Operasyon (ofis) | Başvuru, teklif, ödeme, planlama ve işleme sorumlusu | Müşteriyi ve bahçeyi kaydeder, ziyaret planlar, kartları işler, sorunları çözer | Web: `/operasyon`, işleme istasyonu |
| Ofis aracı kullanıcısı | Saha personeli ya da operasyon | Envanterde ağaç gövdelerini panoramadan işaretler, ağaçları kodlar | Web: `/ofis` |
| Saha personeli | Köyde yaşayan, eğitimli saha çalışanı | Sınır yürüyüşü, grid tarama, yakın plan, doğrulama turu | Android saha uygulaması + tarama kiti |
| Uzman | Ziraat mühendisi, uzaktan | İnceler, karar verir, imzalar | Web: `/uzman` |

Web uygulamasında herkes yalnızca kendi rolünün bölümünü görür. Bir ziyaretin hiçbir sonucunu sahip, uzman imzalayıp yayımlamadan önce göremez.

## Başlarken

Hesabınızı operasyon açar; e-posta ve parola size ayrıca iletilir. Parolayı kimseyle paylaşmayın, WhatsApp'tan göndermeyin.

**Ofis personeli**

1. Bilgisayarda tarayıcıyı açın, pilot adresine (orchados-pilot.vercel.app) gidin ve `/giris`'ten e-posta ve parolanızla girin.
2. Girişte önce "Ofis" bölümü (parsel listesi) açılır; üst menüden "Operasyon"a geçince `/operasyon` panosu gelir. Pano bekleyen işleri sayar: incelenecek başvurular, açık teklifler, geciken ödemeler, iadeler, yaklaşan ve geciken ziyaretler.
3. Ofis aracı (`/ofis`) geniş ekran ister; iki panoramayı yan yana göreceğiniz bir bilgisayar kullanın.

**Saha personeli**

1. Android telefona orchadOS saha uygulaması kurulur (operasyon kurar).
2. Uygulamayı açın, E-posta ve Parola ile "Giriş yap"a dokunun. İlk giriş internet ister; sonrasında uygulama bahçede internetsiz çalışır.
3. Tarama kitini tanıyın: robota, elle çekilen arabaya ya da ATV'ye takılan direkte 360° kamera, RTK GNSS anteni, LiDAR ve kayıt bilgisayarı. Saha kitinde ayrıca QR kodlu bilgilendirme levhası ve tanıtım kartı bulunur.
4. Kamera, kaydedici ve telefon her ziyaretten önceki akşam şarj edilir; kamera hafıza kartı ve kaydedicinin SD kartı boş olmalıdır.

## Ofis personeli

Ofisin işi dört başlıkta toplanır: müşteriyi ve bahçeyi almak, ziyareti planlamak, sahadan gelen veriyi işlemek ve sorunları kapatmak. Hepsi `/operasyon` menüsünden yapılır.

### Başvurudan aktif müşteriye

1. **Başvuruyu inceleyin** (`/operasyon/basvuru`). Bahçeler haritada ve tabloda görünür. Her bahçede "Doğrula" ile alanı dönüm olarak girin; gerekirse sınırı haritada yeniden çizin. Doğrulama notu iç bilgidir, müşteri görmez.
2. **Teklif verin.** Bütün bahçeler doğrulanınca teklif önizlemesi çıkar. İndirim yüzde olarak girilir ve açıklama ister; aynı köyden komşu bahçeye %10–15 indirim burada verilir. "Teklif ver" ya da "Başvuruyu reddet"; müşteriye SMS gider.
    - Konuma göre ret yalnızca yazılı iç ölçüte (mesafe, yol süresi, kapasite, erişim güvenliği) göre yapılır ve gerekçe nota yazılır. Müşteriye “hizmet bölgemiz dışı” denmez.
3. **Ödemeyi izleyin** (`/operasyon/siparis`). Kartla ödeme kendiliğinden düşer. Havalede sipariş sayfasında "Havale/EFT kaydet" ile tutarı, valör tarihini ve banka referansını girin. Her ödemeye makbuz (`M-…`) verilir; makbuz fatura değildir.
4. **Aktivasyon.** Planın ilk ödemesi gelince sipariş "Aktif" olur, her bahçe için parsel açılır ve sahip portala erişir. Sipariş sayfasından parsele geçip envanter ziyaretini planlayın.

**Telefonla gelen müşteri** (`/operasyon/sahip/yeni`, `/operasyon/parsel/yeni`): Ad, telefon ve iletişim tercihini alın. Aydınlatma metnini verin ve aldığını kaydedin; buna “KVKK onayı” demeyin, “aydınlatma metni verildi” deyin. Parselde il/ilçe/köy, kaba sınır, tahmini alan ve ağaç sayısı, erişim notu ve sınırı gösterecek kişiyi girin. Tek kullanımlık parola ekranda bir kez görünür; sahibe SMS ya da telefonla iletin.

### Ziyaret planlama (`/operasyon/ziyaret`)

1. "Ziyaret planla": parsel, tür (envanter ya da periyodik), tarih ve sorumlu saha personeli. Ziyaret personelin telefonunda "Bugünkü görevler"e düşer.
2. Tarihi **en az 3 gün sonrasına** koyun; sistem sahibe ziyaret SMS'ini gönderir. Daha yakın bir tarihte SMS gitmez; sahibi telefonla arayın ve arama saatini forma yazın.
3. Sistem şu durumlarda planı reddeder; nedeni ekranda yazar:
    - cayma süresi sürüyor ve sahip erken başlama istememiş,
    - o pencerenin ziyaret ödemesi yapılmamış (sahibin yazılı talebiyle "Ödemesiz ziyarete izin ver" açılabilir),
    - parselde açık sınır itirazı var.
4. Sahip ziyaretten en geç bir gün önce, bir kez erteleyebilir. Telefonla gelen ertelemeyi ziyaret sayfasında "Ertelemeyi kaydet" ile girin ve aynı pencerede yeni tarih verin.
5. Ziyaretten önce kontrol: bildirim gitti mi, levha ve tanıtım kartı kitte mi? Sonucu ziyaret notuna yazın.

### Sahadan gelen veriyi işleme

Saha personeli telefondaki kayıtları internetle gönderir; kameranın hafıza kartını ve kaydedicinin SD kartını elden ofise getirir (ziyaret başına yaklaşık 90 GB).

1. Kartlardaki video ve GNSS kayıtlarını işleme istasyonunda ziyaretin klasörüne kopyalayın.
2. `orchados-pipeline run <oturum>` çalıştırın: konum düzeltilir, video ile zaman eşlenir, panoramalar ve ağaç kesitleri üretilir.
3. `orchados-pipeline upload <çalıştırma> --session-id <ziyaret>` ile yükleyin. Ziyaret "işlendi" olur ve uzmanın kuyruğuna düşer. Ham video istasyonda kalır.

### Envanter: ofis aracı (`/ofis`)

Envanter her bahçenin ağaç haritasını bir kez çıkarır; sonraki ziyaretler bu haritaya eşlenir.

1. Parseli açın: solda harita ve panorama noktaları, sağda iki panorama.
2. Her ağacın gövdesine iki farklı panoramada tıklayın; yazılım konumu hesaplar (ağaç başına yaklaşık 10 saniye). Uyarı çıkarsa başka bir panorama çifti seçin.
3. Yazılım sıraları oturtur ve kod verir (S5-12, ara ağaç S5-12a). Ağaç beklenen ama bulunmayan yerler "boş yer" olur. Yaş, aşı ve altyapıyı da burada işaretleyin.
4. Doğrulama listesine bakın (belirsiz ağaçlar, boş yerler, "emin değilim" işaretlileri), sonra "Kaydet" sekmesinde "Veritabanına kaydet". Liste saha personelinin doğrulama turu olur.
5. LiDAR taraması olan bahçede envanter çalışma alanının "Ağaç özellikleri" sekmesinde "LiDAR önerisi" sütunu çıkar: taramanın taç çapından önerdiği büyüklük sınıfı ve güveni. "Öneriyle uyuşmayanları seç" ve "Seçilenlere LiDAR önerisini uygula" ile farklı olanları bir kerede düzeltin; güveni düşük öneriler uygulanmaz, onlara panoramadan bakın. Sayfanın üstündeki "3D dünya" düğmesi bahçenin LiDAR bulutunu açar; bir ağaca tıklayınca kayıtlı sınıf ve öneri görünür, "Öneriyi uygula" ile kaydedilir ([3d-dunya.md](3d-dunya.md) §9).

### Günlük takip

| Ekran | Ne zaman bakılır |
| --- | --- |
| Pano (`/operasyon`) | Her sabah: sayılar ve uyarılar |
| Mutabakat (`/operasyon/mutabakat`) | Pencere ya da dönem bitince yapılamayan ziyaretler; 14 gün içinde iade ya da aktarım |
| İadeler (`/operasyon/iade`) | İstenen, başarısız ve belirsiz iadeler |
| Çıkarma (`/operasyon/cikarma`) | Bahçe çıkarma talepleri ve tarih teyidi |
| Bildirimler (`/operasyon/bildirimler`) | Gönderilen SMS'ler ve durumları |
| KVKK (`/operasyon/kvkk`) | Kişisel veri başvuruları, 30 gün sayacı |
| Personel (`/operasyon/personel`) | Ad ve unvan; uzmanın unvanı raporda görünür |
| Fiyat (`/operasyon/fiyat`) | Paketler ve fiyat listeleri; yayımlanan liste değişmez, kopyalanır |
| Hizmet talepleri (`/operasyon/hizmet`) | Ot biçme talepleri ve ön talepler; planlama, kapanış, ödeme |
| Robotlar (`/operasyon/robotlar`) | Kayıtlı robotlar, son görülmeleri ve son durumları; robot kaydı ve hesabı, parola yenileme |
| Filo (`/operasyon/filo`) | Bütün robotlar tek haritada; önce insana ihtiyacı olanlar (dikkat listesi), robot paneli ve komutlar. Saha personeli de açar |

### Hizmet talepleri: yabani ot biçme (`/operasyon/hizmet`)

Sahip, bahçesi için ot biçme hizmetini portaldan talep eder ve işi yapacak robotu seçer (bugün tek model MARABA-I). İşi otonom robotumuz MARABA-I saha personelinin gözetiminde yapar; robotun ulaşamadığı ya da güvenle çalışamadığı kısımları saha ekibi tamamlar. Sahiple konuşurken hizmeti yalnız "otonom robotumuz MARABA-I" ile anlatın, başka bir yöntem adı vermeyin. İşi gerçekte kimin yaptığını işi kapatırken iç kayda yazarsınız; sahip bunu görmez. Hizmet katmanı `services_enabled` anahtarıyla açılır. Sahip kararıyla (2 Kasım 2026) hizmet katmanı her ortamda açık; gerçek müşteri yok. Avukat incelemesi (T34), fiyat ve diğer açık işler sonra yapılır.

1. **Planlayın.** Kuyrukta talebi açın: parsel, alan, sahibin seçtiği robot, tercih ettiği zaman ve talepte sabitlenen tutar (fiyat listesi sürümüyle) görünür. Tutarı onaylayın (yalnız indirebilirsiniz) ve tarih verin. Talep günü yayımlı fiyat yoksa talepte tutar yoktur ("fiyatsız"): tutarı siz elle girersiniz, girmeden planlanmaz; tutar sahibin portalındaki talep sayfasında görünür (SMS'te tutar yoktur). Parsel için biçme oturumu açılır (yapan: robot), sahibe gün SMS ile gider. Günü değiştirirseniz sahibe yeniden SMS gider; yeni gün en erken yarındır ve onayladığınız tutarı artıramazsınız. Sezon dışındaki ön talepler ayrı sayılır ve planlanamaz (bağlayıcı değildir); sezon açılınca sahip aynı formla talebe çevirir, sizinle görüşmesi de bunun içindir.
2. **Kapatın.** İş bitince en az bir "öncesi" ve bir "sonrası" fotoğrafı bağlayın: saha personelinin çektiklerini yükleyin ya da aynı parselin yayımlanmış bir ziyaretinden fotoğraf seçin. Yüklenen fotoğraf değiştirilemez; yanlışsa yenisini bağlayın. "İşi kim yaptı?" sorusunu cevaplayın: Robot seçili gelir; işin tamamını ya da çoğunu saha ekibi yaptıysa Saha ekibi'ni seçin. Seçim iş kaydına ve oturuma yazılır, kuyrukta ve talep sayfasında "Yapan" olarak görünür; sahip görmez.
3. **Ödemeyi kaydedin.** Tutar, yöntem (nakit, havale, diğer) ve tarih. Kartla ödeme yoktur.
4. **İptal.** Sahip planlanan tarihten önceki güne kadar portaldan iptal eder; siz tamamlanmamış her talebi gerekçe yazarak iptal edebilirsiniz.

**Fiyat** (`/operasyon/fiyat`): Hizmet fiyatı paketlerle aynı sürümlü fiyat listesindedir. Bir taslağın "Hizmet fiyatları" bölümüne dönüm fiyatını ve minimum ücreti (TL, KDV hariç) girin, kaydedin, listeyi yayımlayın. Her hizmetin bir "Tüm robotlar" satırı ve hizmeti yapabilen her robot modeli için bir satırı vardır: modele ayrı fiyat girerseniz o robotu seçen talep bu fiyatı alır, modelin satırı boşsa "Tüm robotlar" fiyatı geçer. Hiç fiyatı olmayan hizmet fiyatsızdır: portal rakam göstermez, "Fiyat teklifle bildirilir" yazar. Fiyat henüz belirlenmedi; lansman listesinde hizmet satırı yok. Yeni sürüm açık talepleri değiştirmez.

**Katalog** (`/operasyon/hizmet/katalog`): Varsayılan sezon penceresi, meyve türüne göre sezon (tablo ve "Bir türün sezonunu değiştir" formu), öneri eşiği ve hizmetin sunulup sunulmadığı. Sayfa, hizmeti bugün hangi fiyat listesi sürümünün fiyatlandırdığını ya da "Yayımlı fiyat listesinde fiyat yok — tutar teklifte elle girilir" bilgisini gösterir.

**Robot uygunluk notları** (parsel sayfası): Her parsel için eğim (düz, hafif, dik), taşlılık (az, orta, çok), en alçak dal yüksekliği (cm) ve kısa not. Saha personelinin sahada gördüklerini de buraya işleyin. Sahip görmez; robotun bahçede nerede güvenle çalışabileceğini ve hangi kısımları saha ekibinin tamamlaması gerektiğini planlamak için kullanılır.

### Robota gönder (`/operasyon/robotlar`, talep sayfası)

Planlanmış bir ot biçme talebini robota doğrudan gönderebilirsiniz: robot parselin sınırını, ağaçlarını ve geçilmez bölgelerini alır, işi kendisi biçer, durumunu ve izini canlı bildirir. Bugün yalnız simülasyonda denendi (simüle MARABA-I, yerelde `robot@example.com`); gerçek robotla deneme açık.

1. **Robotu kaydedin** (`/operasyon/robotlar`). "Robot kaydet" formuna robotun adını, modelini (bugün MARABA-I), üreticisini ve seri numarasını girin. Kayıt robotun kendi hesabını da açar: e-postayı ve parolayı sistem üretir, siz yazmazsınız. Aynı üretici ve modelde aynı seri numarası ikinci kez kaydedilemez; kayıt reddedilirse hesap da açılmaz. Kayıttan sonra ekran robotun ortam dosyasını (`robot.env`: Supabase adresi ve anahtarı, robotun e-postası, parolası ve kimliği) **bir kez** gösterir. "Kopyala" ile alın. Robottaki `~/robot.env` dosyasında yalnız `ORCHADOS_*` satırlarını ekleyin ya da değiştirin, öteki satırları (`MARABA_JOYSTICK_MAC`) koruyun; sonra robotta `sudo systemctl restart robot` çalıştırın (maraba `docs/deployment.md` Adım 11). Robot dosyayı yalnız açılışta okur: yeniden başlatmadan yeni değerler geçmez. Görevdeki robot duraklatılmış gelir; talep sayfasında **Sürdür**'e basın. Bu bilgiler bir daha gösterilmez; sayfadan çıkınca ya da "Başka bir robot kaydet"e basınca kaybolur. Parolayı WhatsApp'a, e-postaya ya da bir nota yapıştırmayın. Kaybederseniz robot satırındaki **Parolayı yenile** ile yeni parola üretin: onaydan sonra yeni `robot.env` yine bir kez gösterilir, eski parolayla artık oturum açılamaz. Parola yenilemek robotun bütün oturumlarını kapatır: görevdeki robot da en geç bir saat içinde bağlantısını kaybeder ve yeni `robot.env` robota yazılana kadar orchadOS'a hiçbir şey göndermez. Robot işini çevrimdışı sürdürür, durumunu ve izini saklar; ama bu sürede ekranda bir şey görünmez ve robot komut alamaz. Bu yüzden görevdeki bir robotun parolasını, yeni dosyayı hemen yazabilecekseniz yenileyin. Hesabın ele geçirildiğinden şüpheleniyorsanız sıra şudur: robotun açık görevi varsa önce talep sayfasında "Görevi robotsuz kapat" ile kapatın (açık görevi olan robot pasifleştirilemez, aşağıda), robotu **Pasifleştir**in (hemen keser, pasif robot hiçbir robot çağrısı yapamaz), **Parolayı yenile**yin, yeni değerleri robota yazıp robotu yeniden başlatın, robotu **Etkinleştir**in. Robot hesabı yalnız robot olarak çalışır: portalda hiçbir şey görmez ve bir sahibe ya da izleyiciye bağlanamaz. Tablo her robotun durumunu (Etkin, Pasif), son görülmesini ve son durumunu gösterir; robottan 60 saniyedir haber yoksa "Bağlantı yok" uyarısı çıkar. "Pasifleştir" robotun sunucu çağrılarını hemen keser (canlı kanal robotun bir sonraki bağlanışında kesilir); "Etkinleştir" geri açar. **Uyarı:** Açık görevi olan (gönderilmiş, kabul edilmiş, çalışan ya da duraklatılmış) bir robot pasifleştirilemez; ekran "Robotun açık bir görevi var" der. Pasif robot komut alamaz ve görevini kapatamaz; elindeki kayıtları saklar ama ancak yeniden etkinleştirilince gönderir. Önce görevin bitmesini bekleyin ya da talep sayfasında "İptal et" deyin; iptal yalnız robota bir komut kuyruğa koyar, görevi robot kapatır. Robot yanıt vermiyorsa (kapalı, arızalı, kayıp ya da hesabı ele geçirilmiş) talep sayfasındaki robot kartında "Görevi robotsuz kapat" ile görevi kapatın, sonra pasifleştirin. Bu düğme yalnız kaydı kapatır: robota bir şey gönderilmez, robot durmaz; çalışıyorsa sahada durdurun. Kapatılan görevin biçilen alanı hesaplanmaz.
2. **Gönderin** (talep sayfası, "Robota gönder"). Form yalnız planlanmış (`scheduled`) bir ot biçme talebinde ve talebin açık bir robot görevi yokken görünür. Robotu seçin: listede yalnız etkin olan, bu hizmete uygun ve sahibin talepte seçtiği modelden robotlar vardır; her birinin yanında son durumu ya da "Bağlantı yok" yazar. "Ağaç çevresi" robotun her ağacın çevresinde biçmeden bıraktığı yarıçaptır (0,1–3 m, varsayılan 0,5 m); "Şerit açısı" boşsa robot kendisi seçer. Gönderme şu durumlarda reddedilir ve nedeni formda yazar: parselin sahibin onayladığı bir sınırı yoksa, parselde konumu olmayan ağaç varsa (önce envanteri tamamlayın), robotun başka bir açık görevi varsa, robot uygun değilse. Gönderilen saha (sınır, ağaçlar, bölgeler) o anki halinin kopyasıdır; sonradan envanterde yapılan değişiklik bu görevi etkilemez. İstasyonda şarjı dolmuş bekleyen robot siparişi alınca istasyondan kendisi çıkar ve işe başlar. Robot meşgulse, şarj oluyorsa ("şarj oluyordu"), istasyondan çıkamadıysa ya da sahayı yükleyemezse görevi gerekçesiyle reddeder; görev "Reddedildi" olur ve yeniden gönderebilirsiniz.
3. **Canlı kartı izleyin** ("Robot görevi" paneli). Kart görev durumunu (Gönderildi, Kabul edildi, Çalışıyor, Duraklatıldı, Bitti, Başarısız, İptal edildi), robotun durumunu, ilerlemeyi (yüzde ve nokta sayısı), bataryayı, son görülmeyi ve robotun açıklamasını gösterir; haritada sınır, ağaçlar, geçilmez bölgeler, robotun izi ve şu anki konumu vardır. Canlı bağlantı açıkken "Canlı" rozeti görünür ve sayfa kendiliğinden güncellenir. Komutlar:
    - **Duraklat** (robot çalışırken ya da şarjdayken) ve **Sürdür** (duraklatılmışken). Canlı bağlantı varsa robot komutu saniyeden kısa sürede uygular; yoksa bir sonraki sorguda (en geç ~15 saniye) alır. Kartın altında son komut ve robotun cevabı yazar. Komut 15 saniyede cevaplanmazsa "Robota ulaşmadı" uyarısı çıkar: robotun bağlantısını kontrol edin, bağlanınca komutu alır.
    - **İptal et** (görev açıkken). İptal edilen görev sürdürülemez, yeniden göndermek gerekir. Talebi iptal ederseniz açık görevine iptal komutu kendiliğinden gider.
    - Robot görev ortasında yeniden açılırsa görevi **Duraklatıldı** olarak getirir ve kendiliğinden sürmez: çevresini kontrol ettirip **Sürdür**'e basın. Robot art arda birkaç noktaya gidemezse de görevi kendisi duraklatır; aynı şekilde kontrol ettirip sürdürün.
    - Robotun başındaki saha personeli robotun kendi ekranından ya da kumandasından duraklatıp sürdürebilir; bu kartta durum olarak görünür. Robotta yapılan iptal görevi "İptal edildi" yapar, açıklamada `local_abort` yazar.
    - Bağlantı kesilirse robot işini sürdürür; durumunu ve izini saklar, bağlantı gelince sırayla gönderir. İz kaybolmaz.
4. **Kapsamaya bakın ve kapatın.** Görev "Bitti" olunca talep sayfasında "Kapsama" paneli çıkar: robotun izinden hesaplanan biçilen oran, biçilen ve biçilebilir alan (m²) ve biçilen alanın haritası. Biçilebilir alan sınırın içinde, ağaç çevreleri ve geçilmez bölgeler dışındaki alandır. Robotun izi eksikse oran "Bilinmiyor" görünür; iz tam geldiği halde hesap hata verdiyse "Kapsama hesaplanamadı" yazar (teknik ekibe bildirin). Hesap uzun sürüp kesildiyse "Kapsama hesabı uzun sürdü" yazar: sistem 10 dakika içinde kendiliğinden yeniden dener. Kapsamayı sahibe göstermek istiyorsanız işi kapatmadan bekleyin, sonra sayfayı yenileyin. İş kapandıktan sonra panel kapsamanın sahibe gösterilip gösterilmediğini de yazar ("Sahibe gösterildi" ya da "Sahibe gösterilmedi"). Oran robotun kendi konum kaydından ölçülür; RTK'sız bir konumla yanlış olabilir, sahibe göstermeden önce haritaya bakın. İşi "Tamamla" ile kapatırken (yukarıdaki 2. adım) oran biliniyorsa formda "Biçilen alanı sahibe göster" kutusu vardır: "İşi kim yaptı?" Robot iken işaretli gelir, kaldırabilirsiniz; Saha ekibi seçiliyse kapalıdır, kapsama gösterilmez. Oran bilinmiyorsa ya da robot görevi yoksa kutu hiç görünmez. Seçim kapanışta kesinleşir ve denetim kaydına girer.
5. **Sahibin gördüğü.** Kutuyu işaretlediyseniz sahip portalındaki talep sayfasında yalnız "Biçilen alan: %…" oranını ve bahçesinin sınırı üstünde biçilen alanın haritasını görür. Robotun adını, izini, görev olaylarını ve işi kimin yaptığını hiçbir durumda görmez. İşaretlemediyseniz sahip yalnız "Tamamlandı" görür; eksik bir oran ya da "kapsama yok" yazısı da görmez.

### Filo haritası (`/operasyon/filo`)

Bütün robotları tek ekranda izlersiniz: nerede oldukları, ne yaptıkları ve hangisinin size ihtiyacı olduğu. Önce soldaki **Dikkat** listesine bakın, sonra haritaya.

1. **Dikkat listesi.** Robot başına bir satır; en ağır sorun başta, ötekiler küçük etiket. Önce kritikler (kırmızı), sonra uyarılar; aynı düzeyde en eski önce. Satırdaki süre sorunun ne zamandır sürdüğüdür. Kritik: **Sınır dışı** (çalışan robot görev sahasının 2 m'den ve konum belirsizliğinden fazla dışında), **Hata** (robot bir hata kodu bildiriyor), **Sessiz** (açık görevi var, 60 saniyedir haber yok), **Batarya kritik** (çalışırken %15'in altı). Uyarı: **Kendini duraklattı** (görevin son duraklat/sürdür komutu duraklat değilken duraklamış: engel, takılma), **Komut ulaşmadı** (15 saniyedir yanıtsız komut), **Batarya düşük** (%25'in altı), **Batarya hızlı düşüyor** (bu ekranın gördüğü 10 dakikada 10 puandan fazla), **Konum kalitesi** (biçerken 30 saniyeden uzun RTK fixed değil), **Görev başarısız** (robot başarısız dedi, görev kaydı hâlâ açık). Satıra basınca harita robota gider ve sağda paneli açılır. Batarya hızı ve konum kalitesi bu ekranın açık kaldığı sürede görülen durumlardan hesaplanır; sayfayı yenileyince baştan sayılır. Robot kendini duraklattığında ya da hata verdiğinde kendiliğinden bir fotoğraf çektiyse (sorun başladığından beri ya da son 10 dakikada), satırın yanında küçük resmi görünür; basınca büyük açılır (360° ise panorama görüntüleyicisinde). Robotu sürdürmeden önce bu fotoğrafa bakın. Küçük resim yalnız dikkat listesindeki robotlar için, 30 saniyelik okumayla gelir.
2. **Robotlar.** Altta bütün etkin robotlar (boştakiler dahil): durum, batarya, "konum yok" ya da "Haber yok".
3. **Harita.** Ok robotun yönünü, rengi görev durumunu gösterir (yeşil çalışıyor, sarı duraklatıldı, mavi şarjda, gri boşta, kırmızı başarısız); dış halka batarya (yeşil, sarı %25'in, kırmızı %15'in altı); RTK fixed değilse altında küçük bir rozet (FLT, GPS, DGPS, YOK). Haber gelmeyen robot gri ve kesik çerçevelidir. Ev simgesi istasyondur: "şarjdaki robot / şarj yeri". Açık görevi olan parselin sahası koyu, öteki parseller soluk çizilir. Biçilen alan robotun iş genişliğinde canlı boyanır ve arkasında son 2 dakikanın izi solarak kalır; bu bir görselleştirmedir, işin kapsaması talep sayfasındaki oran ve haritadır. **Arazi** seçili robotun görev parselinin arazi katmanlarını açar (parselde arazi verisi varsa); **Sığdır** bütün robotları ve istasyonları kadraja alır. Ekran robotların canlı kanallarını dinler, sunucudan 30 saniyede bir yeniden okur.
4. **Robot paneli.** Model, durum, görev, ilerleme, batarya, konum kalitesi, son haber, talep sayfasına bağlantı ve görev komutları (Duraklat, Sürdür, İptal et; talep sayfasındaki canlı kartla aynı). Robotun kamerası varsa panelin altında **Kamera** bölümü (Fotoğraf, 360°, Canlı ve son fotoğraflar) talep sayfasındaki kartla aynı kurallarla görünür (aşağıda). Komutları yalnız operasyon verir; saha personeli paneli görür ama düğme görmez. Kamera bölümünü saha personeli de kullanır: fotoğraf isteyebilir, canlı görüntü açabilir. Seçili robot adres satırında kalır (`?robot=…`), bağlantıyı paylaşabilirsiniz.

Saha personeli operasyon bölümünde yalnız bu ekranı açar: üstteki bölüm bağlantılarında "Ofis"in yanında "Filo" görür (ekrandayken seçili), menüde de tek "Filo" vardır; öteki operasyon ekranları ona kapalıdır. Sahip ve izleyici bu ekranı ve robot verisini hiçbir zaman görmez. Telefonda harita üstte, panel ve listeler altta.

### Robot kamerası (talep sayfasındaki robot kartı ve filo paneli)

Kamerası olan robotun kartında "Kamera" bölümü görünür; robot kamerasını bildirmiyorsa ya da bir dakikadır haber vermiyorsa görünmez. Düğmeler robotun o an yapabildiğine göre çıkar:

- **Fotoğraf:** robotun ön kamerasından bir kare. Robot birkaç saniyede gönderir; gelince küçük resmi "Son fotoğraflar"da belirir. Aynı robottan 10 saniyede en çok bir fotoğraf istenebilir. 60 saniyede gelmezse "Robot cevap vermedi" yazar; yeniden deneyin.
- **360°:** kitin 360° kamerasından bir fotoğraf (kit takılı ve kamera bağlıyken). Kamera kayıttaysa (tarama sürerken) robot "kayıtta" der; tarama bitince yeniden deneyin. Açınca panorama görüntüleyicisinde çevrilerek bakılır.
- **Canlı:** robotun ön kamerasından canlı görüntü (yalnız robot destekliyorsa). 5 dakika açık kalır; "Devam" 5'er dakika uzatır, en çok 30 dakika. Sekmeyi değiştirince ya da "Kapat"a basınca kapanır. Aynı robotu aynı anda tek kişi izler; başkası açarsa sizinki kapanır. Robotun hattı zayıfsa "Bağlantı kurulamadı" der; fotoğraf isteyin. Canlı görüntü kaydedilmez.
- **Kendiliğinden fotoğraf:** robot görevi kendisi duraklattığında (engel, takılma) ve hata verdiğinde bir fotoğraf çekip gönderir ("robot durdu", "hata"). Duraklatan robotu sürdürmeden önce bu fotoğrafa bakın.

Fotoğraflar ve canlı görüntü yalnız operasyon ve saha ekibine açıktır; bahçe sahibi ve izleyici görmez. Görüntüde kişi olabilir: fotoğrafları dışarıya göndermeyin, ekran görüntüsü almayın. Fotoğraflar 30 gün sonra kendiliğinden silinir.

### Filo planı (`/operasyon/plan`)

Filo planlayıcısı açıksa hangi biçme işini hangi robotun hangi gün yapacağına sistem karar verir; siz yalnız istisnalara bakarsınız. Kapalıyken hiçbir şey değişmez: işleri bugünkü gibi elle tarihlersiniz ve "Robota gönder" ile yollarsınız.

1. **Açın** (`/operasyon/ayarlar`, "Filo planlayıcısı"). Açmadan önce istasyonu kaydedin ve robotlara ana istasyonlarını verin; istasyonu olmayan robot planlanmaz.
2. **İstasyonlar** (`/operasyon/plan/istasyonlar`): ad, enlem, boylam ve şarj yeri sayısı (aynı anda şarj olabilecek robot). Robotlar sayfasında her robotun "Ana istasyon"unu seçin.
3. **Nasıl çalışır?** Robotlar hava uygunsa **07.00–24.00** arasında çalışır (bütün org'lar; ayarı yoktur). Planlayıcı her akşam 20.00'den sonra önümüzdeki 14 günü yeniden planlar ve **yarının işlerini kesinleştirir** (o saatte bugünün kalan işleri sürer, gece planı onlara dokunmaz): sahibe tek SMS gider ("… günü için planlandı"; birkaç gün sürecek işte tahmini gün sayısıyla). İşler o gün sırası gelince robotlara kendiliğinden gider. Gün içinde robot reddederse, görev düşerse, robot kendini duraklatırsa ya da 15 dakika sessiz kalırsa, hava o gün için "uygun değil" olursa plan dakikalar içinde yenilenir; kesinleşmiş bir iş başka güne kayarsa sahibe hemen "ertelendi" mesajı gider, yeni gün yine bir gün önceden bildirilir. Hava "uygun değil" iken robot hiçbir zaman gönderilmez; hava kararı yoksa iş gönderilmez ve uyarı çıkar.
4. **Zaman çizelgesi:** satırlar robotlar, sütunlar bugün ve önümüzdeki 14 gün. Her iş kartında talep numarası, parsel, saat aralığı (07.00–24.00 içinde; gece yarısında biten iş "…–24:00") ve durum (Öneri, Kesinleşti, Gönderildi) yazar. **Akşam işi:** 19.00'dan sonra da iş sürer; birkaç gün süren iş günün sonunda (robot 24.00'e kadar istasyonunda olacak biçimde) duraklatılır, sabah 07.00'de sürdürülür; planlanandan uzun süren tek günlük iş de 24.00'ten önce duraklatılır ve ertesi sabah sürdürülür (robot gece çalışmaz). **Saat dilimleri:** hava kuralları gün içindeki uygun saatleri verdiğinde iş yalnız o dilimlere yerleşir (biçme ve toprak işleme en az birer saatlik parçalarla dilimlere bölünür, robot aradaki saatlerde istasyonunda bekler ya da şarj olur; ilaçlama tek kesintisiz dilime sığar); kartın saat aralığı ilk çıkıştan son dönüşe kadardır. Robot dilimler arasında planlayıcı tarafından duraklatılır, sonraki dilimde sürdürülür. **Bekletmeler:** biçme ve toprak işlemede gönderimden ve sürdürmeden önce kısa bir hava denetimi yapılır (önümüzdeki 2 saatte yağış, rüzgâr, don, sis, gece çiyi; tahmin eskiyse); tutarsa iş bekletilir ve uyarılarda "robota gönderilmedi" ya da "robot işe geri gönderilmedi" ile nedeni yazar, sonraki çalıştırmada yeniden bakılır (ilaçlamanın saatlik denetimi gibi). "Neden?" atamanın gerekçesini gösterir: hangi gün ve robot, uygun gün mü riskli gün mü, en erken ve son gün, iş ve yol süresi, elenen robotlar.
5. **Kilitle / Taşı:** Kilitli işi planlayıcı değiştirmez. "Taşı" ile işi başka güne (en erken yarın, en geç 14 gün sonra, cayma süresinden önce değil) ya da robota verirsiniz; taşınan iş kilitlenir. Robotu boş bırakırsanız o gün için robotu planlayıcı seçer. Kesinleşmiş işi başka güne taşırsanız sahibe "ertelendi" gider.
6. **Uyarılar:** planlanamayan talepler nedeniyle (robot yok, menzil dışında, sınır ya da ağaç konumu eksik, tutar yok, son gün kaçtı, hava, kapasite) ve robot istisnaları (robot kendini duraklattı, bağlantı yok, bugün iş reddetti, istasyonu yok, gönderilemedi). Robotun kendi duraklatmasını planlayıcı sürdürmez: robotun yanına birini gönderin, sonra canlı karttan "Sürdür". Bir talebi elle de tarihleyebilir ve robota gönderebilirsiniz; elle verdiğiniz tarih o güne kilitli bir iş olur.
7. **Tutarı olmayan talep kesinleşmez.** Yayımlı fiyatı olmayan bir talep gelince talep sayfasındaki "Tutar" kutusuna KDV dahil tutarı bir kez girin.
8. "Şimdi planla" kilitli işlere dokunmadan planı hemen yeniden yapar (yarını gece planı kesinleştirir). Yeni gelen talepler gece planına girer; 20.00'den sonra gelen talep, siz taşımazsanız yarına eklenmez.

Test sitesinde planlayıcıyı denemek için sentetik bir "Filo sim" org'u ve sahte robotları vardır (gerçek bahçe ya da sahip yok). Yönetici `fleet-sim` iş akışıyla bir gün yükler, ertesi gün robotları birkaç saat çalıştırır ([deployment.md](deployment.md) "Test projesinde deneme"). Sonuçları görmek için "Filo sim" org'unda `ops` rolünüz olmalı; bu org'un işleri gerçek değildir, sahibine bildirim gitmez. "Filo sim"de biçmenin yanında ilaçlama, ağaç dibi toprak işleme ve hasat yardımcısı kiralaması da vardır. İlaçlama tanklarını sahte koşu sabah kendisi kaydeder; `/operasyon/istasyon`'da tank hazırlığını kendiniz denemek isterseniz koşuyu `prep_tanks=off` ile başlatın ve o günün tanklarını ekrandan kaydedin (kaydedilene kadar ilaççı çıkmaz, planda `prep_missing` görünür).

### Çok hizmetli filo: ilaçlama, toprak işleme, hasat yardımcısı

Ot biçmenin yanında ilaçlama (alan kapsama), ağaç dibi toprak işleme (ağaç başına) ve hasat yardımcısı (saatlik kiralama) da filo planlayıcısıyla yürür. Bugün yalnız test ortamında simülasyon robotlarıyla (`pnpm db:fleet-sim`; test projesinde `fleet-sim-data` iş akışı).

1. **Aparatlar** (`/operasyon/robotlar`): her robotta takılı aparatı görürsünüz (ilaçlama tankı, freze, taşıma sepeti). Aparatı elle takıp söktüğünüzde robotun satırında seçin; açık görevi olan robotta değiştirilmez. Planlayıcı yalnız gerekli aparatı takılı robota iş verir; robot gün içinde tek aparatla çalışır, aparatı değiştirince plan yenilenir. Gerekli aparat takılı robot yoksa uyarı: "aparat yok".
2. **İstasyonda ilaç deposu** (`/operasyon/plan/istasyonlar`): "İlaç deposu var" işaretli ve isterseniz ayrı bir dolum noktası. Deposu olmayan istasyonun robotu ilaçlama almaz.
3. **Reçete onayı** (talep sayfası, "İlaç reçetesi"): sahibin yüklediği belgeyi açın, ürün adı, ruhsat numarası, doz, su, hedef, bekleme ve yeniden girme süreleri, tarih ve geçerliliği belgeyle karşılaştırın. Uyuşuyorsa "onayla"; uyuşmuyorsa gerekçesiyle reddedin (sahip görür, yeni reçete yükleyebilir). Reçeteyi tarımsal olarak değerlendirmeyiz, doz önermeyiz. Onaysız reçeteli talep kesinleşmez.
4. **Plan ekranındaki yeni uyarılar:** onaylı reçete yok (ya da süresi dolmuş), istasyonda ürün yok ya da yetersiz, konumlu ağaç yok, hasat öncesi bekleme çakışıyor, aparat yok, tank hazırlığı kaydedilmedi. Hasat yardımcısının penceresi değişmez: planlayıcı yalnız robotu seçer; hava "uygun değil" olursa kaydırmaz, uyarı düşer, sahiple konuşursunuz. Robot sağlanamazsa sahibe "robot sağlanamadı" gider; ücret alınmaz, yeni bir saat önerirsiniz; kabul etmezse talep ücretsiz iptal olur. Kiralamayı başka güne taşıyamazsınız, yalnız robotunu değiştirebilirsiniz.
5. **Ziyaret planlarken** bir parselde ilaçlamanın yeniden girme süresi sürüyorsa ekibi göndermeyin (`ops_parcel_reentry`).

### İstasyon ağı (`/operasyon/plan/ag`)

Birden çok istasyonlu filoda robotlar istasyonlar ve bahçeler arasında yalnız onaylı yollardan gider. Ağ ve istasyonlar yalnız personel içindir; sahip görmez. Ağın planlamaya girmesi ayrı bir anahtardır (`/operasyon/ayarlar`, "İstasyon ağı"; yalnız filo planlayıcısı açıkken açılır). Kapalıyken ağı çizip onaylayabilirsiniz ama planlayıcı bugünkü gibi ana istasyondan planlar. Açıkken planlayıcı yolları ağ üzerinden hesaplar ve robota yol görevleri gönderir (aşağıda "Ağ açıkken plan ekranı").

1. **İstasyon türü** (`/operasyon/plan/istasyonlar`): **Depo** (şarj yeri, ilaç deposu, tank dolumu) ya da **Şarj** (yalnız şarj ve bekleme; ilaç tutulmaz, dolum noktası yok). Konumu haritaya tıklayarak seçebilirsiniz: konum yanaşmış robotun duracağı yerdir. **Yanaşma yönü** yanaşmış robotun baktığı pusula yönüdür (0 kuzey, 90 doğu); ağda kullanılan istasyonda zorunludur. Depoda dolum noktasını da haritadan seçebilir, kayıtlı dolum noktasını silebilirsiniz. Taslak ya da onaylı yolu olan bir istasyon 3 metreden fazla taşınamaz; önce yolları kaldırın.
2. **Ağ ekranı:** haritada istasyonlar (depo mavi, şarj kırmızı), ağdaki parsel girişleri (yeşil), henüz ağda olmayan giriş noktaları (içi boş halka), kavşaklar (koyu) ve yollar (onaylı düz yeşil, taslak kesikli sarı; "Kaldırılan yolları göster" ile kaldırılanlar). Bir şeye tıklayınca yan panelde ayrıntısı açılır.
3. **Parsel girişini ağa ekleyin:** içi boş halkaya tıklayın, "Girişi ağa ekle". Giriş noktası olmayan parsel ağda planlanamaz; giriş noktası envanterde bir bölgedir.
4. **Kavşak ekleyin:** "Kavşak ekle", haritada yere tıklayın, adını yazıp kaydedin.
5. **Yol çizin:** "Yol çiz", başlangıç düğümüne tıklayın, yol boyunca noktalar ekleyin, bitiş düğümüne tıklayın; uçlar yakındaki düğüme yapışır, noktaları sürükleyerek taşıyabilirsiniz. "Çizimi bitir", isterseniz ad verin ve "Taslak olarak kaydet". Kurallar: iki uç farklı düğümlerde ve onlara 3 m'den yakın, yol en çok 2.500 m (daha uzununu bir kavşakla bölün), çizgi kendini kesmez. **İki yönlü** işaretli değilse robot yolu yalnız çizim yönünde kullanır.
6. **Robotla kaydedilen yol:** robotun öğret-kaydet çıktısını (saha dosyasındaki rota, GeoJSON) "Robotla kaydedilen yolu içe aktar" ile yapıştırın ya da dosyadan seçin; uçlar 3 m içindeki düğümlere oturur, yol taslak açılır.
7. **Onaylayın:** yol listesinde ya da yan panelde "Onayla". Yalnız onaylı ve iki ucu etkin yollar planlamaya ve robota girer. Onaylı bir yolu "Düzenle" ile değiştirirseniz yeni bir taslak açılır; o onaylanınca eski yol kaldırılır. "Kaldır" yolu geçmişte bırakarak devreden çıkarır. Listede her yolun uzunluğu ve sorunları (ör. bir uç pasif, uç düğümden uzak) yazar.
8. **Geçiş (robotun evini taşımak):** planlayıcı iş yüküne göre bir robotun evini başka istasyona taşımayı önerebilir; öneriyi onaylar ya da reddedersiniz (2 gün içinde karar verilmeyen öneri düşer). Robot yeni evine kendisi yürür ve yanaşınca ev değişir; araçla taşıdıysanız "Araçla taşındı" ile hemen değişir. Robot yolda kalırsa bir istasyona getirildiğini işaretleyin. Öneriler plan ekranındaki "Geçişler" kartındadır (aşağıda).

Saha personeli ağ ekranını görür ama değiştiremez.

#### Ağ açıkken plan ekranı

- **Bacak şeridi:** zaman çizelgesinde her robot ve gün için günün parçaları sırayla görünür: yol (gri), şarj (sarı, istasyon adıyla), iş (yeşil, talep numarasıyla), dolum (mavi) ve gece (robotun o gece yattığı istasyon). Üzerine gelince saat aralığı ve durumu yazar (planlandı, kesinleşti, robotta, bitti, başarısız, atlandı); atlanan ve başarısız parçalar üstü çizili, geçiş parçaları kesikli çerçeveli.
- **Robota ne gider:** robot bir işe önce yol göreviyle gider (onaylı yolu sıkı izler); girişe varınca planlayıcı işi gönderir. İş siparişi, şarj için döneceği istasyonu ve oraya giden yolu taşır. İş bitince eve (ya da gecelik istasyona) dönüş hemen gider; robot yanaşınca istasyon adı bildirilir ve filo haritasında doluluk ona göre görünür.
- **Robot yolda kalırsa** (yoldan saptı, yanaşamadı ya da yolun başına uzak olduğu için görevi reddetti): uyarı "Robot yolda kaldı"; o günün kalan işleri atlanır ve başka robota ya da güne kayar. Robot bir istasyona yeniden yanaşıp bildirene, siz robotlar sayfasında "İstasyonda" diye işaretleyene ya da "Araçla taşındı" diyene kadar planlanmaz. Robot yol görevini şarjda olduğu ya da meşgul olduğu için reddederse yolda kalmış sayılmaz: görev birkaç dakika sonra yeniden gönderilir.
- **Geçişler kartı:** planlayıcının önerileri gerekçe cümlesiyle ("Kuzey: 14 saatlik iş karşılanmıyor; MARABA-3 robotunun önümüzdeki 7 günlük doluluğu %10; yol 4,2 km, 1 şarj durağı.") ve açık geçişler. "Onayla" ile planlayıcı robotun işsiz ilk gününü geçiş günü yapar; o gün robot iş almaz, yeni evine yürür. "Reddet": aynı öneri 7 gün gelmez. "Araçla taşındı": robotu araçla getirdiyseniz ev hemen değişir. Onaylanan geçiş 7 gün içinde başlamazsa düşer, yürüyen geçiş 2 günde yanaşma bildirmezse başarısız sayılır; ikisinde de "Geçiş başarısız" uyarısı çıkar. Araçla taşıma kaydı düşmez; 7 günden uzun beklerse aynı uyarı çıkar.
- **Ev değiştirme:** robotlar sayfasında başka bir ana istasyon seçmek ağ açıkken evi hemen değiştirmez: araçla taşıma kaydı açılır; robotu getirince "Geçişler" kartında "Araçla taşındı" deyin.
- **Elle gönderme:** talep sayfasındaki "Robota gönder" ağ açıkken yalnız robot parselin içindeyse ya da girişine 15 m'den yakınsa çalışır (robotun son bildirdiği konum). Değilse "Robot parselde değil … Planlayıcıya bırak ya da günü kilitle." yazar: işi planlayıcıya bırakın ya da plan ekranında günü kilitleyin; robotu parsele planlayıcı yol göreviyle götürür.
- **İlaçlamada depo:** tank hazırlığı artık robotun evinde değil, işin dolum deposunda yapılır; `/operasyon/istasyon` listesinde istasyon olarak o depo yazar.

### İstasyon sorumlusu (`/operasyon/istasyon`)

Org'un ops ve saha personeli istasyon işlerini yapar. Kimyasalın teslimi, saklanması, karıştırılması ve kalanı bizim sorumluluğumuzdadır.

1. **Ürün teslim al:** ilaçlama talebini, istasyonu (ilaç depolu), ruhsat numarasını (reçeteyle aynı olmalı), miktarı (reçetenin doz biriminde) ve etiketin fotoğrafını girin. Ürün talebe ve sahibine bağlıdır; başka sahibin işinde kullanılmaz.
2. **Bugünün tank hazırlıkları:** o gün kesinleşmiş her ilaçlama için robot, parsel, ürün ve tank tank karıştırılacak ürün ve su miktarı listelenir (son tank kalan alana göredir, tankta artık kalmaz). Tankı hazırladığınızda gerçekte koyduğunuz miktarlarla "Hazırlandı" deyin. Bütün tanklar kaydedilmeden robot çıkmaz; gecikme planda "tank hazırlığı kaydedilmedi" olarak görünür.
3. **Hazır karışım geceyi tankta geçirmez:** iş aynı gün başka robota geçerse tanklar o robota aktarılır; iş başka güne kayar ya da düşerse karışım imha edilmiş sayılır ve stok hareketi olarak kaydedilir (bizim kusurumuzla harcanan ürünün bedeli bizdedir; ödemeyi ops yapar). Elle imha için "Karışımı imha et".
4. **Stok:** her ürünün kalanı; açılmamış ürünü "Sahibe iade" ile, bozulmuş ya da süresi geçmiş ürünü gerekçesiyle "İmha" ile kaydedin.

## Saha personeli

Sahadaki her ziyaret aynı sırayla yürür: görevi aç, ön kontrolü bitir, saati eşle, tara, yakın plan çek, ziyareti bitir. Uygulama internetsiz çalışır; kayıtlar internet olunca kendiliğinden gönderilir.

### Bir ziyaret adım adım

1. **Bugünkü görevler.** Uygulamayı açın; size atanan ziyaretler "Bugün", "Yarın" ve "Gecikmiş" olarak listelenir. Kartta bahçenin alanı ve yakın plan ağaç sayısı yazar. İnternet yoksa "Son indirilen liste gösteriliyor" yazar; bu normaldir.
2. **Ön kontrol.** Liste bitmeden tarama başlamaz:
    - kamera lensleri temiz, batarya ve SD kart yeterli, kamera yüksekliği metreyle ölçüldü,
    - bilgilendirme levhası bahçe girişine kondu, tanıtım kartınız görünür ("Hayır" derseniz nedenini yazın),
    - hasat ya da çöpleme sürüyorsa, son günlerde ilaçlama yapıldıysa ya da yaprak ıslaksa bahçeye girmeyin; emin değilseniz sahibe sorun.
3. **Kaydediciyi bağlayın.** Uygulama Bluetooth ile GNSS kaydediciye bağlanır ve konum kalitesini gösterir.
4. **Kaydı başlatın.** "Kaydı başlat"a dokunun.
5. **Başlangıç QR.** "Başlangıç QR"a dokunup telefondaki saat QR'ını 360° kameraya okutun. Bu adım video ile GPS zamanını eşler; atlanmaz.
6. **Tarama.** Robotla, ATV ile ya da arabayı çekerek önce sıralar boyunca, sonra dik koridorlar, en son kenarlar. Sorunlu bir ağaç görürseniz "Sorun gördüm"e dokunup ağacı seçin; yakın plan listesine eklenir.
7. **Bitiş QR ve kaydı durdurun.** Bitiş QR'ını kameraya gösterin, "Kaydı durdur", sonra kameradaki videoyu da durdurun.
8. **Yakın plan.** Listenin başında bahçenin tamamı için sorular bir kez gelir; ilkbahar ve yazda "Bahçede yabani ot ne boyda?": **kısa** (bileğe kadar), **orta** (dize kadar), **uzun** (dizi aşıyor). Bahçenin genelini düşünün; bilemiyorsanız "Göremedim". Sonra listedeki her ağaçta mevsime göre 2–3 fotoğraf çekin ve evet/hayır sorularını cevaplayın. Göremediğiniz bir şey için "Göremedim" seçin; isterseniz sesli not ekleyin. Bulanık ya da karanlık fotoğrafı uygulama reddeder; "Yeniden çek". Fotoğraflar yalnızca uygulama içinden çekilir.
9. **Ziyareti bitirin.** Ziyaret özetinde kapsama, atlanan koridorlar ve yakın plan sayısı görünür. Hava, kamera seri numarası ve sahadaki sorunları not edin, "Bahçede rastlanan kişilere sözlü bilgi verildi mi?" sorusunu cevaplayın ve "Ziyareti bitir".
10. **Kartları ofise getirin.** Kameranın hafıza kartı ve kaydedicinin SD kartı elden ofise gider. Ham video telefondan gönderilmez.

### Envanter ziyaretinde ek işler

- **Sınır yürüyüşü.** Sahibin ya da yetkilendirdiği kişinin gösterdiği sınır boyunca yürüyün; her köşede uygulamada "Köşe"ye basın, sınır işaretlerini fotoğraflayın.
- **Sınırı gösteren kişi.** Ekrandaki kısa bilgiyi okuyun; adını ve rolünü (bahçe sahibi, sahibin yakını, işçi / bekçi, komşu, diğer) kaydedin. Telefon numarasını yazmayın.
- **Doğrulama turu.** Ofis aracı ağaçları kodladıktan sonra telefona bir doğrulama listesi gelir. Listedeki her yere gidin, "Ağaç var" ya da "Ağaç yok" seçin; gerekirse yakın plan çekip not ekleyin. Bu tur ilk periyodik ziyaretle birleştirilebilir.

### Ot biçme işi

Ofis size bir ot biçme işi verdiğinde (tarih ve bahçe ofisten gelir). Bu bölüm iç talimattır; sahiple konuşurken işi yalnız "otonom robotumuz MARABA-I" ile anlatın.

1. Biçmeye başlamadan bahçeyi birkaç noktadan fotoğraflayın ("öncesi").
2. Robotu (MARABA-I) bahçeye kurun ve işi gözetimde yaptırın; robot uygunluk notunda dik ya da taşlı diye işaretli yerlere dikkat edin. Robot çalışırken bahçedeki kişileri robotun alanından uzak tutun.
3. Robotun ulaşamadığı ya da güvenle çalışamadığı kısımları (ağaç diplerine çok yakın yerler, dik ya da çok taşlı köşeler) motorlu tırpanla tamamlayın. Ağaç gövdelerine, sulama hortumlarına ve aşı yerlerine dikkat edin.
4. Bitince aynı noktalardan yeniden fotoğraflayın ("sonrası") ve fotoğrafları ofise iletin; ofis işi kapatırken bunları bağlar. İşin tamamını ya da çoğunu ekip yaptıysa ofise söyleyin; ofis işi kapatırken "Saha ekibi" seçer.
5. Robotun nerede zorlandığını, bahçenin eğimini, taşlılığını ve en alçak dalların yüksekliğini ofise söyleyin; ofis bunları parselin robot uygunluk notuna yazar.

### Bahçede bulunan kişiler

- Kişi kadraja yakınsa geçmesini bekleyin.
- Rastladığınız kişilere kısaca söyleyin: bahçe denetimi için görüntü kaydı yapılıyor, kişiler hedeflenmiyor, ayrıntı levhadaki adreste.
- Kişi itiraz ederse o bölümü sonra tarayın ve tarama ekranında "Bir kişi itiraz etti" notunu girin.
- Notlara telefon numarası ya da başka kişilerin adını yazmayın.

### Ziyaret yapılamadıysa

Kapı kapalıysa, anahtar ya da bekçi yoksa, sınırı gösterecek kişi gelmediyse ya da hava uygun değilse:

1. Görev kartında "Ziyaret yapılamadı"ya dokunun.
2. Nedeni seçin ve kapalı kapıyı ya da engeli fotoğraflayın. Sahipten kaynaklı engelde en az bir fotoğraf ve not zorunludur.
3. "Kaydet". Ziyaret planda kalır; engel aynı gün kalkarsa yine taranabilir. Ofisi telefonla haberdar edin; yeni tarihi ofis verir.

## Ofis–saha iş akışı

Bir ziyaret ofis ile saha arasında iki kez el değiştirir: ofis planlar, saha tarar, ofis işler, uzman imzalar. Kesik çizgiler geri dönüşlerdir.

```mermaid
flowchart LR
    A["Ofis: Planla<br/>en az 3 gün önce"] --> B["Saha: Tara<br/>QR, yakın plan"]
    B --> C["Saha: Bitir<br/>özet, not"]
    C -- "kayıtlar + kartlar" --> D["Ofis: Kartları işle<br/>run + upload"]
    D -- "işlendi" --> E["Uzman imzalar<br/>kabul / düzelt"]
    E --> F["Sahip görür<br/>portal, PDF"]
    B -. "yapılamadı: yeni tarih" .-> A
    E -. "sonraki ziyarette yakın plan isteği" .-> B
```

Yapılamayan ziyaret ofise döner ve aynı pencerede yeni tarih alır. Uzmanın yakın plan ya da ek ziyaret isteği bir sonraki taramada saha personelinin listesine düşer. Envanter ziyaretinde işlemeden sonra ofis aracı ve doğrulama turu araya girer (bkz. Ofis ve Saha bölümleri).

## Sık sorulan sorular ve sorun giderme

| Durum | Ne yapılır |
| --- | --- |
| Telefonda "Sunucuya ulaşılamadı" yazıyor | Sorun değil. Son indirilen görev listesiyle çalışın; kayıtlar internet olunca gönderilir. |
| "Kaydedildi. İnternet olunca gönderilecek." | Kayıt telefonda güvende. Akşam Wi-Fi'ye bağlanıp uygulamayı açın. |
| Kaydedici kaydı durdurdu | SD kart dolu ya da hatalıdır. Uygulamanın dediği gibi bitiş QR'ını gösterip kaydı durdurun; kartı değiştirip ofise bildirin. |
| Ziyaret özetinde atlanan koridor var | Mümkünse o koridoru hemen tarayın; değilse ofise bildirin, gerekirse yeniden tarama planlanır. |
| Fotoğraf sürekli reddediliyor | Işık yetersiz ya da lens kirli. Lensi silin; şafakta, gün batımında ve kırağı kalkmadan çekmeyin. |
| Görev telefonda görünmüyor | Ofis ziyareti size atadı mı, tarih doğru mu? İnternete bağlanıp listeyi yenileyin. |
| Ziyaret planı reddedildi (ofis) | Ekrandaki nedene bakın: cayma süresi, ödenmemiş ziyaret ya da sınır itirazı. |
| Sahip ziyaret sonucunu görmüyor | Uzman imzalayıp yayımlamadan sahip hiçbir sonuç göremez; ziyaretin durumuna bakın. |
| Sahip ödediğini ama ödemenin açık göründüğünü söylüyor | 2 iş günü içinde cevap verin; havaleyse dekontu isteyip kaydedin. |
| Biri görüntüsünün silinmesini istiyor | Ofis, ziyaret sayfasındaki "Görüntü gizleme (KVKK itirazı)" ile gizler; talep KVKK defterine girer. |

**Ziyaretin durumları**, ekranlarda göreceğiniz sırayla: Planlandı → Tarandı (sahadan gönderildi) → İşlendi → İncelemede (uzman inceliyor) → Yayımlandı. Yayımlanan ziyaret geri alınamaz.

## Destek ve iletişim

Sahadaki her sorunu önce operasyona telefonla bildirin; ofis gerekirse yeniden tarama ya da yeni tarih planlar. Uygulama hatasında ekranın fotoğrafını çekin, saati ve hangi bahçede olduğunuzu not edin.

- Operasyon telefonu: 0536 281 77 11
- Teknik destek (uygulama ve web): 0536 281 77 11
- Ayrıntılı kurallar: [kullanim-kilavuzu.md](kullanim-kilavuzu.md) (uçtan uca akış) ve [metodoloji.md](metodoloji.md) (değerlendirme kuralları).
