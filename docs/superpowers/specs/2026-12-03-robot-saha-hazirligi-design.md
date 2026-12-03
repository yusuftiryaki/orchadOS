# Gerçek robottan önce: hesap, istasyondan çıkış, bölge adları, kapsama zaman aşımı

Tarih: 3 Aralık 2026. Sahip onayı: aynı gün. Önceki iş: robot köprüsü ([tasarım](2026-12-02-robot-koprusu-design.md); orchadOS #195, maraba #59).

## Amaç

Robot köprüsü yalnız simülasyonda denendi. İlk gerçek MARABA-I'ı pilota bağlamadan önce dört eksik kapanır:

1. Pilotta robot hesabı açmanın yolu yok (yerelde seed'deki `robot@example.com` var).
2. Gerçek robot istasyonda durur; ajan istasyondaki robota gelen siparişi `docked` diye reddediyor.
3. Geçilmez bölgelerin adları (sahibin ya da ops'un yazdığı serbest metin) robota gidiyor.
4. Kapsama hesabı rolün 8 saniyelik `statement_timeout`'unu aşarsa `robot_finish_order` (ya da `robot_append_track`) düşüyor; ajan bu hatayı kesin saymadığı için iletiyi sonsuza kadar yeniden gönderiyor.

Kapsam dışı: planlayıcı (filo Aşama 2, [robot-filo-platformu.md](../../robot-filo-platformu.md) §7.2), görev bitince istasyona dönüş, oturum iptali.

## Kararlar (sahip, 3 Aralık 2026)

- Robot hesabını ops ekranından açar; e-postayı sistem üretir, ops yazmaz.
- Şarjı dolmamış (`CHARGING`) robot siparişi `charging` gerekçesiyle reddeder. Neden: robotun ne zaman çalışacağını orchadOS planlar (bugün ops, yarın planlayıcı); robot yalnız yapamadığını söyler, planlayıcı bu cevabı kullanır.
- İstasyonda dolu bekleyen (`DOCKED_IDLE`) robot istasyondan çıkıp göreve başlar.

## Yaklaşımlar

- **Robot hesabı:** (a) yeni Edge Function, ops ekranından tek adım; (b) teknik ekibin elle çalıştırdığı betik; (c) `invite-user`'a robot kipi. (a) seçildi: servis anahtarı Supabase'in dışına çıkmaz (`invite-user` ile aynı gerekçe, `docs/deployment.md`), ops terminale ihtiyaç duymaz. (c) `invite-user`'ın "var olan hesabı bul" mantığını robotla karıştırırdı.
- **Kapsama zaman aşımı:** (a) hesabı kapanış işleminden ayırıp yalnız zamanlanmış görevde yapmak; (b) zaman aşımını yakalayıp kapanışı geçirmek, ardından zamanlanmış görevle bir kez yeniden denemek. (b) seçildi: küçük görevlerde kapsama bugünkü gibi hemen çıkar, testler ve ekranlar değişmez. PL/pgSQL `when others` `query_canceled`'ı (57014) yakalamaz, ama adıyla yakalanabilir; yakalandıktan sonra fonksiyon sürer (yerelde denendi).

## Tasarım

### 1. Robot hesabı (orchadOS)

- **Edge Function `robot-account`** (POST, çağıranın JWT'si; `invite-user`'ın kalıbı: uzak import yok, demo claim'i hemen reddedilir, kişisel veri ve parola loglanmaz).
  - `{"action": "register", "org_id", "name", "robot_model_id", "manufacturer", "serial_number"}`: çağıran `org_id`'de ops olmalı. Servis rolüyle Auth kullanıcısı açar: üretilmiş e-posta (`robot-<rastgele>@robots.orchados.invalid` gibi; GoTrue'nun kabul ettiği bir biçim, uygulayıcı yerelde doğrular), `email_confirm: true`, 32 karakterlik rastgele parola, `app_metadata: {robot: true, invited_by, invited_at}`. Sonra çağıranın JWT'siyle `ops_register_robot`'u çağırır (karar ve doğrulamalar orada kalır). Kayıt hata verirse açtığı Auth kullanıcısını siler ve hatanın `detail`'ını döner.
  - `{"action": "reset_password", "robot_id"}`: çağıran robotun org'unda ops olmalı (yeni `ops_robot_account(p_robot_id)` RPC'si: yetki, denetim kaydı `robot.password_reset`, robotun `auth_user_id`'si). Yeni parola atanır ve robotun açık oturumları kapanır (GoTrue'nun yönetici parola güncellemesi hesabın bütün oturumlarını siler; entegrasyon testi bunu sabitler): robot, yeni `robot.env` üzerine yazılana kadar orchadOS'la konuşmaz. Ele geçirilmiş hesap için sıra: "Pasifleştir", "Parolayı yenile", yeni `robot.env`'i robota yazmak, "Etkinleştir" (personel kılavuzuna yazılır). (İnceleme düzeltmesi, 3 Aralık 2026: ilk taslak "eski oturumları kapatmaz" diyordu.)
  - Cevap (ikisi de): `{robot_id, email, password}`; parola bir kez döner.
- **Web, `/operasyon/robotlar`:** Kayıt formundan e-posta alanı kalkar. Başarılı kayıt ve parola yenilemede ekran `robot.env` içeriğini bir kez gösterir (kopyalanabilir blok: `ORCHADOS_SUPABASE_URL`, `ORCHADOS_SUPABASE_ANON_KEY`, `ORCHADOS_ROBOT_EMAIL`, `ORCHADOS_ROBOT_PASSWORD`, `ORCHADOS_ROBOT_ID`; maraba `docs/deployment.md` Adım 11) ve "bir daha gösterilmez" uyarısı. Parola URL'ye, loga ve sunucu tarafı önbelleğe girmez. Robot satırına "Parolayı yenile" (onaylı).
- `ops_register_robot` aynı kalır (var olan e-postayla kayıt, seed robotu ve testler onu kullanır).

### 2. İstasyondan çıkış ve şarj (maraba, `robot_fleet_agent`)

- Sipariş geldiğinde supervisor `DOCKED_IDLE` ise (ve robot başka bakımdan hazırsa) ajan siparişi alır, yeni bir `undocking` evresine girer, `battery_supervisor/resume`'u çağırır ve supervisor `NORMAL` olunca bugünkü akışa (`InstallSite` → `StartMission` → `order_ack(accepted)`) geçer.
- 90 saniyede (`undock_timeout_s`) `NORMAL` olmazsa, `resume` reddedilirse ya da supervisor `SAFE_STOP`'a geçerse sipariş `undock_failed` ile reddedilir.
- İstasyondan çıktıktan sonra sipariş başka bir nedenle reddedilirse ajan `battery_supervisor/return_home`'u çağırır: robot boşta tarlada kalmaz.
- `CHARGING` → `order_ack` reddi, gerekçe `charging`. `docked` gerekçesi artık üretilmez (eski sürüm ajanlar için ekranda çevirisi kalır).
- `undocking` evresinde gelen `abort`/`cancel` siparişi `cancelled` ile reddeder (kurulum evresiyle aynı).
- Simülatörün istasyon testleriyle (CI `dock` aşaması) uçtan uca denenir.

### 3. Geçilmez bölge adları (orchadOS migration)

- `private.robot_site`: alan bölgeleri (`keepout`) her zaman `Z-<id'nin ilk 8'i>` adıyla gider; `zone.name` robota gitmez. Çakışma kuralı (`Z-<tam id>`) aynı kalır.

### 4. Kapsama zaman aşımı (orchadOS migration)

- `private.robot_try_coverage`: `when query_canceled` ayrıca yakalanır, `coverage_failed` olayı (`sqlstate` 57014) yazılır, `null` döner; çağıran RPC başarıyla biter.
- Zamanlanmış görev (pg_cron, 10 dakikada bir): kapalı, izi tam, kapsaması olmayan ve son kapsama hatası 57014 olan görevlerin kapsamasını `postgres` rolüyle (sorgu sınırı yok) **bir kez** yeniden hesaplar; yine düşerse işaretli bir `coverage_failed` olayı yazar ve bir daha denemez.

### Belgeler

`docs/arayuzler.md` (gerekçe kodları `charging`, `undock_failed`; `docked` eski), `docs/veri-modeli.md`, `docs/personel-kilavuzu.md` (hesap açma ve parola yenileme), `docs/plan.md` (robot köprüsü satırı), maraba `docs/missions.md` ve `docs/deployment.md` Adım 11, `CLAUDE.md` (migration damgası).

## Uygulayıcıya kalanlar

Üretilmiş e-postanın tam biçimi; web'de parolanın bir kez gösterilme yöntemi (sunucu eylemi dönüş değeri, istemci durumu); ajanın yeni evresinin iç yapısı; zamanlanmış görevin seçim sorgusu.
