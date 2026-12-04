# Akşam istasyona dönüş ve şarjda hazır olma zamanı (uygulama planı)

Tasarım: [2026-12-03-robot-aksam-donus-design.md](../specs/2026-12-03-robot-aksam-donus-design.md), yalnız bölüm 1 ve 2 (3 başka oturumun işi). İki repo: orchadOS (`claude/robot-aksam-donus`) ve maraba (`feat/evening-dock`). Her görev TDD ile, görev sonunda iki repoda ayrı commit ve push.

## Görevler

1. **Protokol (iki repo, önce):** `docs/arayuzler.md` "Robot görev protokolü": `instant_action.reason` (`planner_evening`, `planner_morning`), `order_ack.ready_at`, `action_result` `undock_failed`. Yeni vektörler: `instant_action.pause_evening.json`, `instant_action.resume_morning.json`, `order_ack.rejected_charging.json`, `action_result.undock_failed.json`; `SHA256SUMS`. maraba'ya birebir kopya. Web `parseInstantAction` ve maraba `protocol.py` isteğe bağlı alanları okur/yazar.
2. **orchadOS migration:** `robot_mission_command.reason` (komut satırında da neden), `private.robot_instant_action_message` `reason`'ı iletiye koyar; `robot_mission.ready_at` (sunucu saatinde: alındığı an + (`ready_at` − `ts`), 0–24 saat); `robot_ack_order` `ready_at`'i yalnız `charging` reddinde saklar; `fleet_planner_claim` robota `charging` (`rejectedAt`, `readyAt`, planlama saatinde) verir, `downToday` yalnız öteki ret ve düşmelerden gelir. pgTAP `98_robot_evening_dock`.
3. **Planlayıcı motoru:** `Robot.charging`; hazır olma = `readyAt` + 10 dk ya da `rejectedAt` + `charge_min`; o ana kadar bugün iş yok (yerleşim, gönderme, bugünkü kesinleşmiş işin saati), çalışma saatinin sonunu geçerse gün boyu iş dışı; `robot_rejected` uyarısı `why: charging`, `ready_at`. Birim testleri.
4. **Web:** uyarı ayrıntısında hazır olma saati; `undock_failed` komut mesajı çevirisi.
5. **Entegrasyon testi (`fleet-planner.test.ts`):** akşam duraklatma `reason`'ı taşır; `charging` reddi `ready_at`'li ve `ready_at`'siz; `busy` reddi gün boyu.
6. **maraba ajanı:** `planner_evening` → runner `pause` → `return_home`; `planner_morning` → istasyondaysa çıkış (`undocking` kuralları) → runner `resume`; başarısızsa `undock_failed`; `abort` dönüşte görevi kapatır. Yeniden açılış kuralı değişmez. `charging` reddinde `ready_at` tahmini (`/battery`). Birim testleri.
7. **maraba simülasyon testi:** görev → akşam duraklatma → istasyon ve şarj → sabah sürdürme → çıkış → `done` (`test_fleet_agent_stack.py`, CI `agent`).
8. **Belgeler:** orchadOS `docs/veri-modeli.md`, `docs/plan.md`; maraba `docs/missions.md`.
9. **PR'lar:** iki PR, birbirine bağlı; CI izlenir.
