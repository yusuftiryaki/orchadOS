# Akşam istasyona dönüş, şarjda hazır olma zamanı, test projesinde filo denemesi (tasarım)

Tarih: 3 Aralık 2026. Sahip onayı: aynı gün. Üzerine kurulduğu iş: filo planlayıcısı (#212; [tasarım](2026-12-03-filo-planlayici-design.md); PR açıklamasının "Robot tarafı" bölümü bu iki sorunu ilk kez yazdı).

## Amaç

Planlayıcı simülasyonda çalışıyor, ama gerçek robotla iki boşluğu var ve test projesinde hiç denenmedi:

1. Çok günlük işte planlayıcı akşam görevi `pause` ile duraklatıyor; bugünkü maraba ajanı yalnız `mission_runner ~/pause` çağırıyor, robot gece tarlada kalıyor.
2. İşi reddeden robot o gün başka iş almıyor (#212, uygulayıcı kararı 6). `charging` reddi de böyle: şarjı yarım saatte dolacak robot gün boyu boş kalıyor.
3. Planlayıcı test projesinde açılmadı; Vault adresi elle girilmeli, test projesinde robot, istasyon ve planlanabilir talep yok.

## Sahip kararları (3 Aralık 2026)

- Üç iş bu tasarımla yapılır; uygulama bulut ajanlarına verilir (iki oturum: 1 ve 2 birlikte, 3 ayrı).
- Test projesindeki deneme gerçek saatte yürür: aynı gün iş yok kuralı değişmez; yüklenen talepler o akşamki gece planında kesinleşir, ertesi gün robotlara gider.

## Tasarım

### 1. Akşam istasyona dönüş (orchadOS + maraba)

- **Protokol (`orchados.robot/1`, geriye uyumlu ekleme):** `instant_action`'a isteğe bağlı `reason` alanı: planlayıcının akşam duraklatmasında `planner_evening`, sabah sürdürmesinde `planner_morning`. Alan yoksa ya da başka değerse davranış bugünkü gibidir. `docs/arayuzler.md` ve ortak test vektörleri (`docs/robot-protocol/v1`, maraba'da `ros2/src/robot_fleet_agent/protocol/v1`, `SHA256SUMS` dahil) iki repoda birebir aynı güncellenir.
- **orchadOS:** planlayıcı bu iki komutu `reason`'la gönderir (komut satırında zaten yazılan neden, iletiye de girer).
- **maraba ajanı:**
  - `pause` + `planner_evening`: görevi duraklatır (`mission_runner ~/pause`), sonra `battery_supervisor/return_home`. Robot istasyonda şarj olur ve **görevi kendiliğinden sürdürmez** (supervisor'ın düşük batarya sonrası kendiliğinden sürdürmesi bu durumda devre dışı kalmalı; uygulayıcı supervisor'ın bugünkü davranışını okuyup en dar değişikliği seçer).
  - `resume` + `planner_morning`: robot istasyondaysa önce istasyondan çıkar (`undocking` evresi, [robot-saha-hazırlığı](2026-12-03-robot-saha-hazirligi-design.md) §2: `battery_supervisor/resume`, `NORMAL` beklenir, 90 sn sınırı), sonra görevi kaldığı yerden sürdürür. Çıkış başarısızsa `action_result` `ok=false`, mesaj `undock_failed`; planlayıcı bunu robot istisnası olarak ops'a düşürür.
  - Akşam dönüşü sırasında gelen `abort` görevi kapatır, robot istasyona dönmeye devam eder.
  - Yeniden açılış kuralı korunur: ajan yeniden açılınca görevi kendiliğinden sürdürmez.
- **Doğrulama:** ajan politika birim testleri; maraba simülatöründe uçtan uca: görev → akşam duraklatma → istasyona dönüş ve şarj → sabah sürdürme → istasyondan çıkış → görev `done`.

### 2. Şarjda hazır olma zamanı (orchadOS + maraba)

- **Protokol:** `order_ack` reddine isteğe bağlı `ready_at` (ISO 8601, UTC): robotun işe hazır olacağı tahmini an. Yalnız `charging` gerekçesinde anlamlıdır.
- **maraba ajanı:** `charging` reddinde `ready_at`'i batarya durumundan (doluluk, şarj akımı ya da modelin şarj eğrisi) tahmin eder; tahmin edemezse alanı göndermez.
- **Planlayıcı:**
  - `charging` reddinde robot `ready_at` + 10 dakika paya kadar iş dışıdır, sonra yeniden iş alabilir; o günün işleri bu zamana göre yeniden dizilir.
  - `ready_at` yoksa (eski ajan) robot modelin şarj süresi (`charge_min`) kadar iş dışıdır.
  - Hazır olma zamanı çalışma saatinin sonunu geçiyorsa robot o gün iş dışıdır (bugünkü gibi).
  - Başka gerekçeli retler (`busy`, `undock_failed`, `docked`…) ve görevi düşen robot için bugünkü kural kalır: gün boyu iş dışı.
- `robot_rejected` uyarısı `charging`'de hazır olma zamanını da gösterir.

### 3. Test projesinde filo denemesi (yalnız orchadOS)

- **Vault adresi otomatik:** `deploy-db` ve `deploy-db-pilot`, hava tahmini kurulumundaki gibi (`scripts/weather-forecast-setup.sh`) Vault `fleet_planner_url`'i (`https://<ref>.supabase.co/functions/v1/fleet-planner`) ekler ya da düzeltir. Anahtar org başına kapalı olduğundan pilotta etkisi yoktur. `docs/deployment.md`'deki elle adım kalkar.
- **Yeni iş akışı `fleet-sim`** (yalnız elle tetiklenir; pilot projesini reddeder; secret'lar GitHub'da):
  - `load`: test projesine ayrı bir "Filo sim" org'u yükler ya da yeniler: bir istasyon, 4 robot (robot hesapları `robot-account` yolundan ya da yönetici API'siyle), sahte bir ops kullanıcısı gerekmez (iş akışı servis rolüyle yazar), onaylı sınırlı ve konumlu ağaçlı 20–30 sentetik parsel, fiyatlı ve erken ifa işaretli `requested` talepler, istasyon çevresinde. Gerçek sahip ya da kişisel veri yok. Yalnız bu org'da `fleet_planner_enabled` açılır. Tekrar çalıştırılabilir.
  - `run --hours N` (varsayılan 4, en çok 5,5): sahte robotları (web testlerindeki sürücünün komut satırı eşi) gerçek saatte çalıştırır: sipariş alır, biçer gibi ilerler, durum, iz ve sonuç gönderir, akşam duraklatmasında istasyona "döner". Sonunda özet yazar (gönderilen, biten, reddedilen iş; uyarılar).
  - `status`: son çalıştırmalar, atamalar ve uyarılar özeti (salt okuma).
- Hava: test projesinde tahmin servisi çalışıyor; "Filo sim" parselleri gerçek bir hücreye düşer, ya da yükleyici sentetik tahmin yazar (uygulayıcının kararı; gerçek tahmin tercih edilir).
- `docs/deployment.md` ve `docs/personel-kilavuzu.md`'ye kısa kullanım.

## Kısıtlar

- `CLAUDE.md` kuralları (migration damgası main'in en yenisinden sonra, demo koruması, docs Türkçe, kod İngilizce, gizli bilgi repoya girmez).
- Protokol değişikliği yalnız isteğe bağlı alanlar ekler; eski ajan ve eski sunucu birbirini bozmaz.
- Sim org'u ve robotları yalnız test projesinde ve yerelde; pilota yazılmaz.
- Planlayıcının #212'deki diğer davranışları ve testleri değişmez.

## Uygulayıcıya kalanlar

Supervisor'da kendiliğinden sürdürmeyi kapatmanın yolu; `ready_at` tahmini; `fleet-sim`'in dili ve yeri (TypeScript betik ya da pipeline alt komutu); sim org'unun verisi; hava kaynağı.
