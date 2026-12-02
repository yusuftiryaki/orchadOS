// Ops robots page (robot bridge): registering robots and their last state;
// on a service request, "Robota gönder" and the live mission card.
// Reachable as opsRobotsText.

export const opsRobotsText = {
  nav: "Robotlar",
  title: "Robotlar",
  lead: "Kayıtlı robotlar, son görülmeleri ve görev durumları. Robotun hesabı önceden oluşturulmuş olmalıdır; burada robot olarak kaydedilir.",
  count: (n: string) => `${n} robot`,
  empty: "Henüz kayıtlı robot yok.",
  columns: {
    name: "Ad",
    model: "Model",
    active: "Durum",
    lastSeen: "Son görülme",
    state: "Son durum",
    actions: "İşlem",
  },
  active: "Etkin",
  passive: "Pasif",
  noConnection: "Bağlantı yok",
  neverSeen: "Hiç görülmedi",
  missionState: {
    received: "Görev alındı",
    starting: "Başlıyor",
    running: "Çalışıyor",
    paused: "Duraklatıldı",
    charging: "Şarj oluyor",
    done: "Bitti",
    failed: "Başarısız",
    aborted: "İptal edildi",
    idle: "Boşta",
  } as Record<string, string>,
  disable: "Pasifleştir",
  enable: "Etkinleştir",
  notices: {
    registered: "Robot kaydedildi.",
    active_changed: "Robotun durumu güncellendi.",
  } as Record<string, string>,
  register: {
    title: "Robot kaydet",
    lead: "Robotun e-posta ile oluşturulmuş hesabını robot olarak kaydeder. Hesap başka bir rolde ya da başka bir robotta kullanılamaz.",
    email: "Robot hesabının e-postası",
    name: "Ad",
    model: "Robot modeli",
    manufacturer: "Üretici",
    serialNumber: "Seri numarası",
    submit: "Robotu kaydet",
  },
  errors: {
    email: "Bu e-postayla bir hesap bulunamadı.",
    email_in_use: "Bu hesap zaten bir robot ya da başka bir rolde kullanılıyor.",
    robot_model: "Robot modeli geçerli değil.",
    generic: "Kaydedilemedi. Alanları kontrol edip yeniden deneyin.",
  } as Record<"email" | "email_in_use" | "robot_model" | "generic", string>,

  // Service request: dispatch form (aside).
  dispatch: {
    title: "Robota gönder",
    lead: "Talebin parselini (onaylı sınır, ağaçlar, geçilmez bölgeler) ve biçme görevini seçilen robota gönderir. Robot görevi kabul edince işe başlar.",
    robot: "Robot",
    robotOption: (name: string, model: string, status: string) => `${name} · ${model} · ${status}`,
    treeRadius: "Ağaç çevresi (m)",
    treeRadiusHint:
      "Robotun her ağacın çevresinde biçmeden bıraktığı yarıçap; 0,1–3 m. Boşsa 0,5 m.",
    angle: "Şerit açısı (°)",
    angleHint: "Biçme şeritlerinin yönü, 0–360°. Boşsa robot kendisi seçer.",
    submit: "Robota gönder",
    noRobots:
      "Bu hizmete uygun etkin robot yok. Robotlar sayfasından kaydedin ya da etkinleştirin.",
  },
  // Service request: the mission panel and live card.
  mission: {
    title: "Robot görevi",
    robot: "Robot",
    status: "Görev durumu",
    state: "Robotun durumu",
    progress: "İlerleme",
    progressValue: (pct: string, index: string, total: string) =>
      `%${pct} (${index}/${total} nokta)`,
    battery: "Batarya",
    batteryValue: (pct: string) => `%${pct}`,
    lastSeen: "Son görülme",
    dispatchedAt: "Gönderildi",
    finishedAt: "Bitti",
    reason: "Robotun açıklaması",
    live: "Canlı",
    offline: "Canlı bağlantı yok",
    noState: "Robottan henüz durum gelmedi.",
    mapLabel: "Görev haritası: sınır, ağaçlar, geçilmez bölgeler, iz ve robotun konumu",
    commandsTitle: "Komutlar",
    command: {
      pause: "Duraklat",
      resume: "Sürdür",
      abort: "İptal et",
    } as Record<string, string>,
    commandStatus: {
      pending: "robot yanıtı bekleniyor",
      ok: "robot uyguladı",
      failed: "robot uygulamadı",
    } as Record<string, string>,
    lastCommand: (action: string, status: string) => `Son komut: ${action}, ${status}.`,
    unreached:
      "Robota ulaşmadı: komut 15 saniyedir yanıtlanmadı. Robotun bağlantısını kontrol edin; bağlanınca komutu alır.",
    abortHint: "İptal edilen görev sürdürülemez; yeniden göndermek gerekir.",
  },
  missionStatus: {
    dispatched: "Gönderildi",
    accepted: "Kabul edildi",
    rejected: "Reddedildi",
    running: "Çalışıyor",
    paused: "Duraklatıldı",
    done: "Bitti",
    failed: "Başarısız",
    aborted: "İptal edildi",
  } as Record<string, string>,
  // ops_dispatch_robot_mission: invalid_input fields and invalid_status.
  dispatchErrors: {
    robot:
      "Bu robot seçilemez: etkin değil, bu hizmete ya da talepteki robot modeline uygun değil.",
    robot_busy: "Robotun açık bir görevi var. Önce o görev bitmeli ya da iptal edilmeli.",
    request_busy: "Bu talebin açık bir robot görevi zaten var.",
    boundary: "Parselin sahibin onayladığı bir sınırı yok; robot sınırsız gönderilemez.",
    tree_positions:
      "Parselde konumu olmayan ağaçlar var; robot onlara çarpabilir. Önce envanteri tamamlayın.",
    tree_radius: "Ağaç çevresi 0,1 ile 3 m arasında olmalı.",
    angle_deg: "Şerit açısı 0 ile 360° arasında olmalı.",
    service_type: "Robota yalnız biçme işi gönderilebilir.",
    invalid_status: "Robota yalnız planlanmış bir talep gönderilebilir. Sayfayı yenileyin.",
  } as Record<string, string>,
  // ops_robot_command.
  commandErrors: {
    action: "Komut geçerli değil.",
    invalid_status: "Görev artık açık değil; komut gönderilemez. Sayfayı yenileyin.",
  } as Record<string, string>,
};
