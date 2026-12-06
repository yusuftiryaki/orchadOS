// Ops robots page (robot bridge): registering robots and their last state;
// on a service request, "Robota gönder" and the live mission card.
// Reachable as opsRobotsText.

export const opsRobotsText = {
  nav: "Robotlar",
  title: "Robotlar",
  lead: "Kayıtlı robotlar, son görülmeleri ve görev durumları. Robot kaydedilirken hesabı da açılır.",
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
    active_changed: "Robotun durumu güncellendi.",
    home_station_saved: "Robotun ana istasyonu kaydedildi.",
    // Station network on: the home moves when ops marks the robot carried.
    home_station_relocation:
      'İstasyon ağı açık: ev hemen değişmedi, araçla taşıma kaydı açıldı. Robot yeni istasyona getirilince Filo planı ekranında "Araçla taşındı" deyin.',
    attachment_saved: "Robotun aparatı güncellendi; planlayıcı planı yeniden yapar.",
    current_station_saved: "Robot istasyonda olarak işaretlendi; planlayıcı onu yeniden planlar.",
  } as Record<string, string>,
  // Station network: a robot that stalled on a transit leg.
  transitFailed: {
    badge: "Yolda kaldı",
    label: (name: string) => `${name} hangi istasyona getirildi?`,
    submit: "İstasyonda",
    hint: "Robot bir istasyona yanaşıp bildirene ya da siz işaretleyene kadar planlanmaz.",
  },
  // Multi-service fleet: the attachment mounted on a robot (ops mounts and
  // removes it by hand).
  attachment: {
    column: "Aparat",
    none: "Aparat takılı değil",
    noneOption: "Aparat yok (sök)",
    kind: {
      sprayer: "ilaçlama",
      tiller: "toprak işleme",
      carrier: "taşıma",
    } as Record<string, string>,
    tank: (litres: string) => `${litres} L tank`,
    mountedAt: (when: string) => `takıldı: ${when}`,
    label: (name: string) => `${name} için aparat`,
    save: "Değiştir",
    hint: "Açık görevi olan robotun aparatı değiştirilemez. Değişiklikten sonra planlayıcı planı yeniden yapar.",
    readOnly: "Aparatı yalnız operasyon değiştirebilir.",
  },
  register: {
    title: "Robot kaydet",
    lead: "Robotu kaydeder ve robotun kendi hesabını açar. Hesabın e-postasını ve parolasını sistem üretir; kayıttan sonra robotun ortam dosyası (robot.env) bir kez gösterilir.",
    name: "Ad",
    model: "Robot modeli",
    manufacturer: "Üretici",
    serialNumber: "Seri numarası",
    submit: "Robotu kaydet",
    pending: "Kaydediliyor…",
    another: "Başka bir robot kaydet",
  },
  // The robot's robot.env, shown once after registering or a new password
  // (robot-account Edge Function).
  env: {
    registered: (name: string) => `${name} kaydedildi.`,
    reset: (name: string) => `${name} için yeni parola üretildi.`,
    title: "Robotun ortam dosyası (robot.env)",
    once: 'Bu bilgiler bir daha gösterilmez. Şimdi kopyalayın; kaybederseniz robot satırındaki "Parolayı yenile" ile yeni parola üretin.',
    // ~/robot.env also holds MARABA_JOYSTICK_MAC; the agent reads the file
    // only when robot.service starts (maraba docs/deployment.md, Adım 11).
    apply:
      "Robottaki ~/robot.env dosyasında yalnız ORCHADOS_* satırlarını ekleyin ya da değiştirin, öteki satırları (MARABA_JOYSTICK_MAC) koruyun; sonra robotta sudo systemctl restart robot çalıştırın. Görevdeki robot duraklatılmış gelir; talep sayfasında Sürdür'e basın.",
    copy: "Kopyala",
    copied: "Kopyalandı",
    copyFailed: "Kopyalanamadı. Metni seçip elle kopyalayın.",
    label: "robot.env içeriği",
  },
  reset: {
    button: "Parolayı yenile",
    title: (name: string) => `${name}: parolayı yenile`,
    body: "Robotun hesabına yeni bir parola üretilir ve robotun bütün oturumları kapanır: eski parolayla oturum açılamaz, açık oturum yenilenemez. Yeni robot.env değerlerini robota yazıp robotu yeniden başlatın; robot ancak onlarla yeniden bağlanır.",
    warning:
      "Görevdeki robot da bağlantısını kaybeder (en geç bir saat içinde) ve yeni robot.env robota yazılana kadar orchadOS'a hiçbir şey göndermez: işini çevrimdışı sürdürür, durumunu ve izini saklar, ama ekranda bir şey görünmez ve komut alamaz. Hesabın ele geçirildiğinden şüpheleniyorsanız önce robotu pasifleştirin (hemen keser; açık görevi varsa önce talep sayfasında \"Görevi robotsuz kapat\"), sonra parolayı yenileyin, yeni robot.env'i robota yazın ve robotu etkinleştirin.",
    confirm: "Yeni parola üret",
    cancel: "Vazgeç",
    close: "Kapat",
  },
  errors: {
    robot_model: "Robot modeli geçerli değil.",
    name: "Ad 1–80 karakter olmalı.",
    manufacturer: "Üretici 1–80 karakter olmalı.",
    serial_number:
      "Seri numarası 1–80 karakter olmalı ve bu üretici ile modelde daha önce kaydedilmemiş olmalı.",
    forbidden: "Bu işlem için bu işletmede operasyon yetkiniz yok.",
    not_found: "Robot bulunamadı. Sayfayı yenileyin.",
    account_unavailable:
      "Robot hesabı şu an açılamıyor. Biraz sonra yeniden deneyin; sürerse teknik ekibe haber verin.",
    // ops_set_robot_attachment: invalid_input attachment / robot_busy.
    attachment: "Bu aparat seçilemez: kayıtlı değil ya da kullanımdan kalktı.",
    attachment_busy:
      "Robotun açık bir görevi var; aparat görev bitince ya da görev iptal edilince değiştirilebilir.",
    // ops_set_robot_active: invalid_status / robot_busy.
    robot_busy:
      'Robotun açık bir görevi var; pasifleştirilirse görevi kapatamaz. Görev bitsin ya da talep sayfasından iptal edin. Robot yanıt vermiyorsa talep sayfasında görevi "Görevi robotsuz kapat" ile kapatın, sonra pasifleştirin.',
    generic: "Kaydedilemedi. Alanları kontrol edip yeniden deneyin.",
  } as Record<
    | "robot_model"
    | "name"
    | "manufacturer"
    | "serial_number"
    | "forbidden"
    | "not_found"
    | "account_unavailable"
    | "robot_busy"
    | "attachment"
    | "attachment_busy"
    | "generic",
    string
  >,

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
    // ops_close_robot_mission: the last resort when the robot does not answer.
    close: {
      button: "Görevi robotsuz kapat",
      hint: "Robot yanıt vermiyorsa (kapalı, arızalı, kayıp) görev kaydını robotsuz kapatabilirsiniz.",
      title: "Görevi robotsuz kapat",
      body: "Bu işlem yalnız görev kaydını kapatır: görev iptal edildi olarak kapanır, bekleyen komutlar düşer. Robota hiçbir şey gönderilmez, robot durdurulmaz.",
      warning:
        "Robot çalışıyorsa sahada, kendi arayüzünden ya da acil durdurma düğmesiyle durdurun. Kapatılan görev geri açılamaz; biçilen alan hesaplanmaz.",
      note: "Not",
      optional: "isteğe bağlı",
      noteHint: "Neden robotsuz kapattığınız; denetim kaydına yazılır. En fazla 500 karakter.",
      confirm: "Kaydı robotsuz kapat",
      cancel: "Vazgeç",
    },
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
    // Station network (spec 2026-12-05-istasyon-agi-design.md §7.1).
    not_at_parcel:
      "Robot parselde değil: son konumu parselin içinde ya da girişine 15 m yakın değil. İstasyon ağı açıkken robotu parsele planlayıcı götürür. Planlayıcıya bırak ya da günü kilitle.",
    dock_route:
      'Robotun şarj için döneceği istasyonun yolu artık onaylı değil. Planı yeniden çalıştırın (Filo planı, "Şimdi planla").',
    station_no_heading:
      "Dönüş istasyonunun yanaşma yönü girilmemiş. İstasyonlar sayfasından girin.",
    site_spread: "Siparişin haritası robotun sınırını (5 km) aşıyor; dönüş yolu çok uzun.",
  } as Record<string, string>,
  // The robot's short codes (docs/arayuzler.md "Robot görev protokolü"; maraba
  // robot_fleet_agent): a mission's reason (order_ack reason, order_result
  // message) and a command's message (action_result, or the server's
  // order_closed). Shown through robotCodeText; an unknown code as it is.
  codes: {
    mission: {
      busy: "Robot başka bir görevle meşguldü.",
      robot_busy: "Robot başka bir görevle meşguldü.",
      // No longer sent (agents before the undock on order); kept for old missions.
      docked: "Robot istasyonda; görev ancak istasyondan çıkmışken başlar.",
      charging: "Robot istasyonda şarj oluyordu; şarjı dolunca yeniden gönderin.",
      undock_failed:
        "Robot istasyondan çıkamadı. Robotu ve istasyonu kontrol edip yeniden gönderin.",
      site_invalid: "Robot saha dosyasını geçersiz buldu (sınır, ağaçlar ya da geçilmez bölgeler).",
      reload_failed: "Robot saha haritasını yükleyemedi.",
      map_timeout: "Robotun saha haritası zamanında hazır olmadı.",
      start_refused: "Robot görevi başlatmadı.",
      invalid_order: "Robot görev iletisini okuyamadı.",
      agent_restarted: "Robot yeniden başladı; görevi yeniden gönderin.",
      cancelled: "Görev, robot başlamadan iptal edildi.",
      local_abort: "Görev robotun kendi arayüzünden iptal edildi.",
      ops_closed: "Görev, robot yanıt vermediği için operasyon tarafından robotsuz kapatıldı.",
      unsupported_mission: "Robotun yazılımı bu görev türünü bilmiyor.",
      // Station network (docs/arayuzler.md "İstasyon ağı").
      transit_far: "Robot yolun başına uzaktı ve parselin içinde değildi; yol görevini almadı.",
      off_route: "Robot onaylı yoldan saptığı için durdu. Robotu yerinde kontrol edin.",
      dock_failed: "Robot yolun sonunda istasyona yanaşamadı.",
    } as Record<string, string>,
    command: {
      not_current_order: "Komut robotun o anki görevine ait değildi; uygulanmadı.",
      order_closed: "Görev kapandığı için komut robota gitmedi.",
      agent_restarted: "Robot yeniden başladı; komutu yeniden gönderin.",
      undock_failed:
        "Robot sabah istasyondan çıkamadı; görev duraklamış kaldı. Robotu ve istasyonu kontrol edip sürdürün.",
    } as Record<string, string>,
  },
  // ops_close_robot_mission.
  closeErrors: {
    reason: "Not en fazla 500 karakter olabilir.",
    invalid_status: "Görev zaten kapanmış. Sayfayı yenileyin.",
  } as Record<string, string>,
  // ops_robot_command.
  commandErrors: {
    action: "Komut geçerli değil.",
    invalid_status: "Görev artık açık değil; komut gönderilemez. Sayfayı yenileyin.",
  } as Record<string, string>,
  // Robot camera (docs/superpowers/specs/2026-12-04-filo-haritasi-design.md §5.7).
  camera: {
    title: "Kamera",
    photo: "Fotoğraf",
    pano: "360°",
    live: "Canlı",
    privacy: "Görüntüler yalnız operasyon ve saha ekibine açıktır; 30 gün sonra silinir.",
    recent: "Son fotoğraflar",
    none: "Henüz fotoğraf yok.",
    waiting: "Robottan fotoğraf bekleniyor…",
    expired: "Robot 60 saniyede cevap vermedi. Yeniden deneyin.",
    sent: "Fotoğraf geldi.",
    thisMission: "bu görevde",
    reason: {
      requested: "istenen",
      self_paused: "robot durdu",
      error: "hata",
    } as Record<string, string>,
    kind: { front: "ön kamera", pano360: "360°" } as Record<string, string>,
    takenAt: (when: string, reason: string, kind: string) => `${when} · ${reason} · ${kind}`,
    open: (when: string) => `Fotoğrafı büyüt (${when})`,
    closeView: "Kapat",
    viewLabel: "Robot fotoğrafı",
    panoLabel: "Robotun 360° fotoğrafı",
    // The robot's camera_result codes; an unknown code as it is.
    failures: {
      camera_unavailable: "Robotun bu kamerası şu an çalışmıyor.",
      camera_busy: "360° kamera kayıtta; kayıt bitince yeniden deneyin.",
      too_soon: "Robot bir önceki çekimi bitirmedi; biraz sonra yeniden deneyin.",
      upload_failed: "Robot fotoğrafı yükleyemedi (bağlantı). Yeniden deneyin.",
    } as Record<string, string>,
    // ops_robot_camera_request and robot-video open: invalid_input details.
    errors: {
      too_soon: "Bu robottan az önce fotoğraf istendi; 10 saniye sonra yeniden deneyin.",
      camera: "Robot bu kamerayı şu an bildirmiyor.",
      robot: "Robot etkin değil.",
      live: "Robot şu an canlı görüntü veremiyor.",
      kind: "Kamera türü geçerli değil.",
      not_found: "Robot bulunamadı.",
      failed: "İstek gönderilemedi. Yeniden deneyin.",
    } as Record<string, string>,
    video: {
      title: "Canlı görüntü",
      opening: "Bağlanıyor…",
      live: "Canlı",
      remaining: (time: string) => `Kalan süre ${time}`,
      extend: "Devam",
      extendFailed: "Süre uzatılamadı. Yeniden deneyin; canlı görüntü en çok 30 dakika açık kalır.",
      stop: "Kapat",
      fullscreen: "Tam ekran",
      noConnection: "Bağlantı kurulamadı. Robotun hattı zayıf olabilir; fotoğraf isteyebilirsiniz.",
      ended: "Canlı görüntü kapandı.",
      replaced: "Bu robotu başka biri izlemeye başladı.",
      expired: "Süre doldu.",
      unsupported: "Bu tarayıcı canlı görüntüyü desteklemiyor.",
      notRecorded: "Canlı görüntü kaydedilmez.",
    },
  },
};

// A robot code in Turkish (opsRobotsText.codes); an unknown code, or free
// text from the robot, as it is.
export function robotCodeText(kind: "mission" | "command", code: string): string {
  const texts = opsRobotsText.codes[kind];
  return Object.hasOwn(texts, code) ? texts[code] : code;
}
