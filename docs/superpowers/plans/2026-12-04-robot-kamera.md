# Robot kamerası (filo haritası tasarımı, iş paketi B): uygulama planı

Tasarım: [../specs/2026-12-04-filo-haritasi-design.md](../specs/2026-12-04-filo-haritasi-design.md) §5 ve §6'nın kamera kısmı. Dallar: orchadOS `claude/robot-kamera`, maraba `feat/robot-camera`. Paket A (`/operasyon/filo`) paralel yürür; ona dokunulmaz. Kamera bölümü talep sayfasındaki canlı kartta, kendi başına bir bileşen olarak (`robot id`, son durum, görev kimliği) durur; C paketi onu filo paneline takar.

## Görevler

1. **Protokol.** `docs/arayuzler.md` "Robot görev protokolü"ne kamera mesajları; `docs/robot-protocol/v1` vektörleri (geçerli ve geçersiz) ve `SHA256SUMS`; maraba'ya birebir kopya. Web'de ayrıştırıcılar (`lib/robots/protocol.ts`) ve vektör testleri; maraba `protocol.py` kurucuları ve ayrıştırıcıları.
2. **Veritabanı.** Migration `20261209100600_robot_camera.sql`: `robot_camera_request`, `robot_snapshot`, `robot_video_session`; özel kova `robot-snapshots` ve politikaları; RPC'ler (`ops_robot_camera_request`, `robot_report_snapshot`, `robot_report_camera_result`, `ops_robot_video_open`, `robot_video_session`, `ops_robot_video_signal`, `ops_robot_video_extend`, `ops_robot_video_close`); `robot_fetch_order`'a `camera_requests`; kanalda robotun `video_signal` yayını; 30 günlük saklama (pg_cron + Edge `robot-snapshot-purge`, nesneler Storage API ile). pgTAP `100_robot_camera.test.sql`. `pnpm web:typegen`, `docs/veri-modeli.md`, CLAUDE.md damga satırı.
3. **Edge Function'lar.** `robot-video` (`open`, `ice`; STUN her zaman, Cloudflare TURN sırlar varsa) ve `robot-snapshot-purge` (cron sırrı). Mantık `_shared/robot-video/` ve `_shared/robot-snapshot-purge.ts`'te, Vitest ile sahte `fetch` (TURN'lü ve TURN'süz); yerel Edge çalışma zamanına karşı entegrasyon testi. Vault adresi betiği ve `deploy-db*` adımı.
4. **Web.** Ortak kanal yöneticisi (`robot-channel-hub.ts`, bir robota tek abonelik); `RobotCamera` bileşeni (Fotoğraf, 360°, Canlı; son fotoğraflar; büyük görünüm, 360° panorama görüntüleyicisinde); canlı görüntü (`use-robot-video.ts`, saf sinyalleşme durum makinesi `lib/robots/video-session.ts`, sahte `RTCPeerConnection` ile birim testi). Canlı karta takılır.
5. **Sahte robot.** `tests/support/fake-robot.ts`'e isteğe bağlı `camera` (durumda `camera`, istek gelince sentetik JPEG yükleme ve `robot_report_snapshot`); varsayılan davranış değişmez. Entegrasyon testi ve Playwright (`robot-camera.spec.ts`).
6. **maraba.** Protokol; `camera_policy.py` (istek, kendiliğinden fotoğraf, sıklık sınırları; ROS'suz), `camera_worker.py` (çekme, yükleme, rapor; kendi iş parçacığı), `video.py` (aiortc oturum yöneticisi, kendi iş parçacığı ve olay döngüsü; aiortc yoksa `live: false`); ajan düğümüne bağlama; shim'e `photo` komutu (sahte shim sentetik eşdikdörtgen JPEG; gerçek C++ shim doğrulanmadı); `kit_camera/photo` servisi. Birim testleri, sim kamerasından aiortc izleyicisine kare testi. Dockerfile'a aiortc.
7. **Dokümanlar.** `docs/personel-kilavuzu.md` (Kamera), `docs/hukuk/kararlar.md` (yeni T), `docs/deployment.md` (TURN sırları, saklama işi), `docs/plan.md` ilerleme satırı, maraba `docs/missions.md`.
8. **PR'lar.** İki PR, birbirine bağlı; CI izlenir.

## Uygulayıcının kararları (tasarımın sustuğu yerler)

Ayrıntı ve gerekçe PR gövdelerinde ve ilgili dokümanlarda.

- Bekleyen istek: 60 sn sonra okunurken `expired` sayılır; aynı robota yeni istek geldiğinde eskileri yazılı olarak `expired` olur. Geç gelen fotoğraf yine kaydedilir ve isteği `done` yapar.
- `too_soon` sunucuda `invalid_input` (`22023`, ayrıntı `too_soon`); robotun kendi `too_soon`'u ayrı (aynı türde çekim sürerken).
- Robot cevap sinyallerini (`answer`, `bye`) kendi kanalına doğrudan yayınlar; kanal ekleme politikası `state` ve `video_signal`'e izin verir. Tarayıcının sinyalleri yalnız RPC ile.
- ICE: tarayıcı adayları toplayıp tam teklif gönderir (trickle yok), robot (aiortc) tam cevap verir; `ice` türü geç adaylar için kalır.
- Oturum uzatma `ops_robot_video_extend`; robot süreyi `robot-video` `ice` ile 30 sn'de bir yeniden sorar (uzatmayı ve kapanışı böyle öğrenir).
- Saklama işi ayrı Edge Function'da (`robot-snapshot-purge`, `verify_jwt = false`, cron sırrı): `robot-video` `verify_jwt = true` kalır.
- Kendiliğinden fotoğraf: `paused`'a ajanın uygulamadığı bir duraklatmayla geçiş (`self_paused`), `errors`'ta yeni kod ya da `failed`'a geçiş (`error`).
