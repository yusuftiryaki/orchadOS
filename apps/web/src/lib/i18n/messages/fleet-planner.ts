// Fleet planner (docs/superpowers/specs/2026-12-03-filo-planlayici-design.md
// §5.5): the ops plan screen, stations, the settings switch, the robot's home
// station and the planner's bits on a service request. Reachable as
// fleetPlannerText.

export const fleetPlannerText = {
  nav: "Filo planı",
  title: "Filo planı",
  lead: "Robotların önümüzdeki 15 günlük işleri, gece planının sonucu ve ops'un bakması gereken uyarılar. Robotlar 07.00–24.00 arasında, havanın izin verdiği saatlerde çalışır. Planlayıcı her akşam 20.00'de yarını kesinleştirir (o saatte bugünün işleri sürer); gününde işi robota kendisi gönderir.",
  off: {
    title: "Filo planlayıcısı bu işletmede kapalı",
    body: "Kapalıyken talepler bugünkü gibi elle tarihlenir ve talep sayfasından robota gönderilir. Açmak için ayarlara gidin.",
    link: "Ayarlara git",
  },
  stationsLink: "İstasyonlar",
  networkLink: "Yol ağı",

  // (a) Last run.
  run: {
    title: "Son çalıştırma",
    none: 'Planlayıcı henüz çalışmadı. İlk plan akşam 20.00\'de ya da "Şimdi planla" ile yapılır.',
    at: "Ne zaman",
    why: "Neden",
    status: "Durum",
    result: "Sonuç",
    error: "Hata",
    resultValue: (changed: string, inserted: string, committed: string, dispatched: string) =>
      `${changed} atama değişti (${inserted} yeni), ${committed} kesinleşti, ${dispatched} robota gönderildi`,
    warnings: (n: string) => `${n} uyarı`,
    trigger: {
      tick: "Zamanlanmış",
      event: "Olay",
      manual: "Elle (Şimdi planla)",
    } as Record<string, string>,
    mode: {
      nightly: "gece planı",
      event: "olay sonrası güncelleme",
    } as Record<string, string>,
    statusLabel: {
      running: "Çalışıyor",
      done: "Bitti",
      failed: "Başarısız",
    } as Record<string, string>,
    // What woke an event run (fleet_planner_poke reasons).
    reason: {
      enabled: "planlayıcı açıldı",
      manual_dispatch: "ops işi elle robota gönderdi",
      ops_moved: "ops bir işi taşıdı",
      ops_scheduled: "ops bir talebi elle tarihledi",
      robot_station: "bir robotun istasyonu değişti",
      station: "bir istasyon değişti",
      unlock: "bir işin kilidi açıldı",
      // Multi-service fleet.
      prescription: "bir reçete gönderildi ya da incelendi",
      chemical_stock: "istasyona ürün teslim alındı",
      spray_preparation: "bir tank hazırlığı kaydedildi",
      robot_attachment: "bir robotun aparatı değişti",
      // Station network.
      network: "istasyon ağı değişti",
      relocation: "bir geçiş önerildi ya da kararlaştırıldı",
    } as Record<string, string>,
    missionReason: (status: string) => `robot görevi: ${status}`,
    requestReason: (status: string) => `talep: ${status}`,
    runNow: "Şimdi planla",
    runNowHint:
      "Kilitli işlere dokunmadan planı şimdi yeniden yapar. Yarının işleri gece planında kesinleşir.",
  },

  // (b) The timeline.
  grid: {
    title: "Zaman çizelgesi",
    lead: "Satırlar robotlar, sütunlar bugün ve önümüzdeki 14 gün. Saatler Türkiye saatidir.",
    label: "Robotların günlük işleri",
    robot: "Robot",
    noRobot: "Robot seçilmedi",
    empty: "Açık iş yok.",
    noSlot: "saat yok",
    today: "Bugün",
    dayOf: (n: number, total: number) => `${n}/${total}. gün`,
    noActiveRobots: "Etkin robot yok. Robotlar sayfasından kaydedin ya da etkinleştirin.",
    // An assignment of an hourly rental (hasat yardımcısı): a fixed booking.
    rental: "Kiralama",
  },
  // Station network (spec 2026-12-05-istasyon-agi-design.md §9): the day's
  // leg strip in a robot × day cell.
  legs: {
    label: "Günün bacakları",
    kind: {
      transit: "Yol",
      work: "İş",
      charge: "Şarj",
      refill: "Dolum",
      night: "Gece",
    } as Record<string, string>,
    at: (name: string) => `· ${name}`,
    night: (name: string) => `Gece: ${name}`,
    status: {
      planned: "planlandı",
      committed: "kesinleşti",
      dispatched: "robotta",
      done: "bitti",
      failed: "başarısız",
      skipped: "atlandı",
    } as Record<string, string>,
    title: (kind: string, range: string, status: string) => `${kind}, ${range} (${status})`,
    relocation: "geçiş",
    unknownStation: "bilinmeyen istasyon",
  },
  // Relocation proposals and open relocations (§5.5, §6.5).
  relocations: {
    title: "Geçişler",
    lead: "Planlayıcının iş yüküne göre önerdiği ev değişiklikleri ve açık geçişler. Öneri 2 gün içinde onaylanmazsa düşer; onaylanan geçiş 7 gün içinde başlamazsa düşer.",
    none: "Açık geçiş ya da öneri yok.",
    columns: {
      robot: "Robot",
      way: "Nereden → nereye",
      why: "Gerekçe",
      status: "Durum",
      actions: "İşlem",
    },
    way: (from: string, to: string) => `${from} → ${to}`,
    status: {
      proposed: "Öneri",
      approved: "Onaylandı",
      in_progress: "Yolda",
      failed: "Başarısız",
    } as Record<string, string>,
    mode: {
      self: "kendi gider",
      vehicle: "araçla taşınır",
    } as Record<string, string>,
    plannedDay: (day: string) => `geçiş günü: ${day}`,
    noDay: "geçiş günü henüz yok",
    // The planner's reason (§6.5) as a sentence.
    reason: (
      target: string,
      hours: string,
      robot: string,
      pct: string,
      km: string,
      stops: string,
    ) =>
      `${target}: ${hours} saatlik iş karşılanmıyor; ${robot} robotunun önümüzdeki 7 günlük doluluğu %${pct}; yol ${km} km, ${stops}.`,
    stops: (n: number) => (n === 0 ? "şarj durağı yok" : `${n} şarj durağı`),
    estDays: (n: string) => `Tahminen ${n} günlük iş.`,
    byOps: "Ops'un kaydı.",
    approve: "Onayla",
    reject: "Reddet",
    vehicle: "Araçla taşındı",
    vehicleHint: "Robot araçla yeni istasyona getirildiyse: ev hemen değişir.",
  },
  status: {
    proposed: "Öneri",
    committed: "Kesinleşti",
    dispatched: "Gönderildi",
    done: "Bitti",
    failed: "Başarısız",
    moved: "Taşındı",
  } as Record<string, string>,
  locked: "Kilitli",

  // (c) Actions of one assignment.
  actions: {
    lock: "Kilitle",
    unlock: "Kilidi aç",
    move: "Taşı",
    moveTitle: "Başka güne ya da robota taşı",
    day: "Gün",
    robot: "Robot",
    sameRobot: "Robot aynı kalsın",
    noRobot: "Robotu planlayıcı seçsin",
    moveSubmit: "Taşı ve kilitle",
    moveHint:
      "Taşınan iş kilitlenir; planlayıcı onu değiştirmez. Bugüne yalnız bugünkü işin robotu değiştirilebilir.",
    why: "Neden?",
  },

  // "Neden?": the assignment's reason in Turkish.
  reason: {
    rule: {
      earliest_feasible: "Uygun en erken gün ve o gün işi en erken bitiren robot seçildi.",
      locked_day: "Ops günü verdi; o gün işi en erken bitiren robot seçildi.",
      kept: "Önceki plandaki yeri korundu.",
      ops_moved: "Ops taşıdı.",
      fixed_rental: "Sabit rezervasyon: saat aralığını sahip seçti; yalnız robot seçildi.",
    } as Record<string, string>,
    kept: {
      dispatched: "İş robota gönderilmişti.",
      locked: "İş kilitliydi.",
      committed: "Gün sahibe bildirilmişti (kesinleşmişti).",
      proposed: "Öneri değişmeden kaldı.",
      locked_held: "Kilitli iş, robotu ya da günü artık uygun olmasa da yerinde tutuldu.",
    } as Record<string, string>,
    pass: {
      suitable: "uygun gün",
      risky: "riskli gün (uygun gün bulunamadı)",
      late: "son günden sonra",
      any: "hava dikkate alınmadan (ops'un verdiği gün)",
    } as Record<string, string>,
    passLabel: "Seçim turu",
    robot: "Robot",
    day: "Gün",
    days: (n: string) => `${n} gün`,
    window: "En erken / son gün",
    windowValue: (earliest: string, deadline: string) => `${earliest} / ${deadline}`,
    work: "Süre",
    workValue: (work: string, travel: string) => `${work} dk iş, ${travel} dk yol (gidiş-dönüş)`,
    distance: "İstasyona uzaklık",
    distanceValue: (km: string) => `${km} km (kuş uçuşu)`,
    verdicts: "Hava",
    verdict: {
      suitable: "uygun",
      risky: "riskli",
      unsuitable: "uygun değil",
      unknown: "bilinmiyor",
    } as Record<string, string>,
    from: "Önceki yeri",
    fromValue: (day: string, robot: string) => `${day}, ${robot}`,
    rejected: "Elenen adaylar",
    rejectedItem: (robot: string, day: string, why: string, pass: string) =>
      `${robot}, ${day}: ${why} (${pass})`,
    why: {
      robot_down: "robot bugün iş almıyor",
      robot_busy: "robotun o gün başka işi var",
      weather: "hava uygun değil",
      capacity: "güne sığmıyor",
      horizon: "15 günlük planın dışına taşıyor",
      phi_conflict: "hasat öncesi bekleme süresi çakışıyor",
      too_late: "bugün için saat geçti",
      robot_charging: "robot o saatte şarjda",
      charging: "robot şarjda",
      rejected: "robot bugün bir işi reddetti",
      failed: "robot bugün bir işi düşürdü",
      // Station network (planner-v3 and its dispatch).
      no_entry_node: "parselin girişi ağda değil",
      unreachable: "ağda yol yok ya da batarya yetmiyor",
      no_dock: "iki yönlü yolla dönülebilen istasyon yok",
      no_dock_place: "dönüş istasyonunda yer yok",
      home_not_in_network: "robotun evi ağda değil",
      current_station_not_in_network: "robotun bulunduğu istasyon ağda değil",
      relocation_unreachable: "yeni eve ağda yol yok",
      no_relocation_day: "geçiş için uygun gün yok",
      home_overbooked: "evde yaşayan robot sayısı şarj yerini aşıyor",
      overrun_no_berth:
        "iş dilimini aştı; bağlantı istasyonunda gece yeri yok, robot işi bitirip eve döner",
      charge_slots_exceeded: "istasyonun şarj yeri aşılıyor",
      not_started: "onaylanan geçiş 7 gün içinde başlamadı",
      transit_failed: "robot yolda kaldı",
      not_arrived: "robot 2 gün içinde yeni evine yanaşmadı",
      vehicle_waiting: "araçla taşıma 7 gündür bekliyor",
    } as Record<string, string>,
    none: "Gerekçe kaydı yok.",
    unknownRobot: "bilinmeyen robot",
  },

  // (d) Warnings of the latest done run.
  warnings: {
    title: "Uyarılar",
    lead: "Son tamamlanan çalıştırmanın planlayamadıkları ve ops'un bakması gerekenler. Talebi talep sayfasından elle tarihleyip robota gönderebilirsiniz.",
    none: "Uyarı yok.",
    columns: {
      code: "Uyarı",
      request: "Talep",
      robot: "Robot",
      detail: "Ayrıntı",
    },
    waiting: "Gece planını bekliyor",
    // no_prescription with detail.expired.
    expiredLabel: "Reçetenin süresi dolmuş",
    expiredExplain:
      "Onaylı reçetenin geçerlilik süresi işin son gününden önce bitiyor; iş kesinleşmez. Sahipten yeni reçete isteyin.",
    waitingHint: "Yeni talep; ilk gece planında yer alır.",
    code: {
      no_capable_robot: "Uygun robot yok",
      out_of_range: "Menzil dışında",
      no_boundary: "Sınır ya da ağaç konumu eksik",
      no_price: "Tutar yok",
      deadline_missed: "Son gün kaçtı",
      weather: "Hava uygun değil",
      weather_unknown: "Hava bilinmiyor",
      capacity: "Kapasite yok",
      robot_paused: "Robot kendini duraklattı",
      robot_offline: "Robot bağlı değil",
      robot_rejected: "Robot bugün iş almıyor",
      robot_no_station: "Robotun istasyonu ya da model değerleri yok",
      dispatch_failed: "Robota gönderilemedi",
      // Multi-service fleet (planner-v2).
      no_prescription: "Onaylı reçete yok",
      no_product: "İstasyonda ürün yok",
      no_trees: "Konumlu ağaç yok",
      phi_conflict: "Hasat öncesi bekleme süresi çakışıyor",
      no_attachment: "Gerekli aparat takılı robot yok",
      prep_missing: "Tank hazırlığı kaydedilmedi",
      // Station network (planner-v3).
      no_path: "Ağda yol yok",
      no_depot: "Ulaşılabilen depo yok",
      no_berth: "Gece yeri yok",
      station_no_heading: "İstasyonun yanaşma yönü yok",
      robot_no_transit: "Robot ağda yol almayı desteklemiyor",
      relocation_proposed: "Geçiş önerildi",
      relocation_failed: "Geçiş başarısız",
      transit_failed: "Robot yolda kaldı",
    } as Record<string, string>,
    explain: {
      no_capable_robot:
        "Bu hizmeti (ve talepteki modeli) yapabilen, istasyonu olan etkin robot yok.",
      out_of_range: "Parsel, uygun robotların istasyonundan menzilin ötesinde.",
      no_boundary:
        "Parselin sahibin onayladığı sınırı ya da her ağacın konumu yok; robot gönderilemez.",
      no_price: "Talebin tutarı yok; tutar girilmeden gün kesinleşmez. Talep sayfasından girin.",
      deadline_missed: "Talep son günden sonraya planlandı.",
      weather: "Ufuktaki günlerde hava uygun değil ya da kilitli günün havası bozuldu.",
      weather_unknown: "Günün hava tahmini yok; gün kesinleşmedi.",
      capacity: "Robotların ufuktaki günlerinde yer yok.",
      robot_paused:
        "Robot görevini kendisi duraklattı; robotu ve talep sayfasındaki görevi kontrol edin.",
      robot_offline: "Robot bağlantıda değil; bugün ona iş verilmiyor.",
      robot_rejected:
        "Robot bugün bir görevi reddetti ya da başarısız oldu; bugün ona iş verilmiyor. Şarj yüzünden reddettiyse hazır olacağı saate kadar iş verilmiyor.",
      robot_no_station:
        "Robotun ana istasyonu ya da modelinin planlama değerleri yok; planlamaya alınmıyor.",
      dispatch_failed: "Planlayıcı işi robota gönderemedi; talep sayfasından elle gönderin.",
      no_prescription:
        "İlaçlama talebinin onaylı ve geçerli bir reçetesi yok; iş kesinleşmez. Reçeteyi talep sayfasından inceleyin.",
      no_product:
        "Reçetedeki ürün robotun istasyonunda yok ya da yetersiz; iş kesinleşmez. Ürünü İstasyon sayfasından teslim alın.",
      no_trees: "Parselde konumlu ağaç yok; ağaç dibi işi planlanmaz. Önce envanteri tamamlayın.",
      phi_conflict:
        "Parselde açık bir hasat öncesi bekleme süresi ile hasat yardımcısı rezervasyonu çakışıyor; iş o tarihe yazılmadı.",
      no_attachment:
        "Bu hizmetin gerektirdiği aparat hiçbir uygun robota takılı değil. Robotlar sayfasından aparatı takın.",
      prep_missing:
        "İlaçlamanın tankları hazırlanmadan iş robota gönderilmez. İstasyon sayfasından hazırlığı kaydedin.",
      no_path:
        "Parsele onaylı yol ağında ulaşılamıyor ya da batarya yolu geçmeye yetmiyor. Parselin girişini ağa ekleyip yolu onaylayın.",
      no_depot:
        "İlaçlama işinin girişinden şarj durağı olmadan ulaşılabilen ve ürünü olan depo istasyonu yok.",
      no_berth:
        "Robota bu gece yatacak boş şarj yeri bulunamadı; robotun eve dönebileceği kadar iş verildi.",
      station_no_heading:
        "İstasyonun yanaşma yönü girilmemiş; istasyon ağda kullanılmıyor. İstasyonlar sayfasından girin.",
      robot_no_transit:
        "Robotun yazılımı yol görevini bildirmiyor; robot ağda planlanmıyor, bugünkü gibi ana istasyonundan planlanıyor.",
      relocation_proposed:
        "Planlayıcı bir robotun evini iş yükü nedeniyle başka istasyona taşımayı önerdi. Plan ekranında onaylayın ya da reddedin.",
      relocation_failed:
        "Robot yeni evine giderken yolda kaldı; ev değişmedi. Robotu bulunduğu yerden alın ya da istasyona getirildiğini işaretleyin.",
      transit_failed:
        "Robot iki yer arasındaki yolda kaldı (yoldan saptı ya da yanaşamadı); günün kalan işleri atlandı. Robot bir istasyona yanaşana ya da ops işaretleyene kadar planlanmaz.",
    } as Record<string, string>,
    detail: {
      day: (day: string) => `gün: ${day}`,
      deadline: (day: string) => `son gün: ${day}`,
      locked: "kilitli iş",
      why: (why: string) => `neden: ${why}`,
      readyAt: (time: string) => `hazır: ${time}`,
      noStation: "ana istasyon yok",
      noFigures: "model değerleri yok",
      error: (text: string) => `hata: ${text}`,
      rejected: (n: string) => `${n} aday elendi`,
      prescription: {
        none: "reçete yok",
        pending: "reçete onay bekliyor",
        rejected: "reçete reddedildi",
      } as Record<string, string>,
      expired: (day: string) => `reçetenin süresi doldu (son geçerli gün: ${day})`,
      product: (needed: string, inStock: string) => `gerekli: ${needed}, istasyonda: ${inStock}`,
      noStationProduct: "robotun istasyonu yok",
      tanks: (prepared: string, tanks: string) => `hazırlanan tank: ${prepared}/${tanks}`,
      rental: "hasat yardımcısı rezervasyonu",
      dispatchHold: (why: string) => `robota gönderilmedi: ${why}`,
      resumeHold: (why: string) => `robot işe geri gönderilmedi: ${why}`,
      hold: {
        forecast_missing: "saatlik tahmin yok",
        wind: "rüzgâr",
        rain: "yağış",
        rain_after: "işten sonra yağış",
        wet_vegetation: "yapraklar ıslak",
        // workability-v3 (14.8): spraying G8, G9 and the night flag; the
        // light check of mowing and tillage.
        night_inversion: "gece terselmesi",
        late_finish: "iş 23.00'ten sonra biter",
        night_spraying_blocked: "parselde gece ilaçlama yok",
        forecast_stale: "tahmin 12 saatten eski",
        frost: "don",
        fog: "sis",
        dew_night: "gece çiyi",
      } as Record<string, string>,
    },
  },

  // Stations.
  stations: {
    title: "İstasyonlar",
    lead: "Robotların beklediği ve şarj olduğu yerler. Planlayıcı yol süresini ve menzili ana istasyondan hesaplar.",
    back: "Filo planı",
    empty: "Henüz istasyon yok.",
    columns: {
      name: "Ad",
      position: "Konum",
      slots: "Şarj yeri",
      active: "Durum",
      robots: "Robotlar",
      edit: "Düzenle",
    },
    active: "Etkin",
    passive: "Pasif",
    positionValue: (lat: string, lon: string) => `${lat}, ${lon}`,
    newTitle: "Yeni istasyon",
    editTitle: (name: string) => `${name}: düzenle`,
    name: "Ad",
    lat: "Enlem",
    latHint: "Ondalık derece, ör. 38,4237",
    lon: "Boylam",
    lonHint: "Ondalık derece, ör. 27,1428",
    slots: "Şarj yeri",
    slotsHint: "Aynı anda şarj olabilecek robot sayısı, 1–50.",
    activeLabel: "Etkin",
    // Multi-service fleet: chemical storage and the fill point.
    chemicalStorage: "İlaç deposu var",
    chemicalStorageHint:
      "Bitki koruma ürünü saklanabilen istasyon. Deposu olmayan istasyonun robotlarına ilaçlama işi verilmez.",
    fillTitle: "Dolum noktası (isteğe bağlı)",
    fillHint:
      "Tankların doldurulduğu yer; boşsa istasyonun konumu. Enlem ve boylamı birlikte girin. Yalnız depo istasyonunda.",
    fillClear: "Kayıtlı dolum noktasını sil",
    // Station network: kind, docking heading, the map.
    kind: "Tür",
    kindHint:
      "Depo: şarj yeri, ilaç deposu ve tank dolumu. Şarj: yalnız şarj ve bekleme; ilaç tutulmaz.",
    kinds: {
      depot: "Depo",
      charge: "Şarj",
    } as Record<string, string>,
    kindColumn: "Tür",
    heading: "Yanaşma yönü (derece)",
    headingHint:
      "Yanaşmış robotun baktığı pusula yönü, 0–359 (0 kuzey, 90 doğu). İstasyon ağında kullanılan istasyonda zorunlu.",
    headingColumn: "Yanaşma yönü",
    headingValue: (deg: string) => `${deg}°`,
    headingNone: "girilmedi",
    mapTitle: "Haritadan konum",
    mapHint:
      "Haritada yanaşmış robotun duracağı yere tıklayın; enlem ve boylam alanları dolar. Depoda “Dolum noktası” seçiliyken tıklama dolum noktasını yazar.",
    mapTarget: "Tıklama neyi yazsın",
    mapTargets: {
      location: "İstasyon konumu",
      fill: "Dolum noktası",
    } as Record<string, string>,
    mapLabel: "İstasyon konumu seçme haritası",
    fillLat: "Dolum noktası enlemi",
    fillLon: "Dolum noktası boylamı",
    storageColumn: "İlaç deposu",
    storageYes: "Var",
    storageNo: "Yok",
    fillValue: (lat: string, lon: string) => `dolum: ${lat}, ${lon}`,
    save: "Kaydet",
    create: "İstasyonu kaydet",
  },
  // Robots page: the home station.
  homeStation: {
    column: "Ana istasyon",
    none: "İstasyon yok",
    save: "Kaydet",
    label: (name: string) => `${name} için ana istasyon`,
  },
  // Settings.
  settings: {
    legend: "Filo planlayıcısı",
    hint: "Kapalı: ops talepleri bugünkü gibi elle tarihler ve robota gönderir. Açık: planlayıcı her akşam 20.00'de planı yapar, yarının işlerini kesinleştirip sahibe bildirir, gününde robotlara gönderir; ops yalnız uyarılara ve istisnalara bakar.",
    label: "Filo planlayıcısını aç",
    save: "Planlayıcı ayarını kaydet",
    planLink: "Filo planına git",
    networkLegend: "İstasyon ağı",
    networkHint:
      "Açık: planlayıcı menzili ve yol süresini onaylı yol ağı üzerinden hesaplar; robotlar istasyonlar arasında yalnız onaylı yollardan gider. Yalnız filo planlayıcısı açıkken açılabilir. Kapalıyken ağ düzenlenebilir ama planlamaya girmez.",
    networkLabel: "İstasyon ağıyla planla",
    networkSave: "Ağ ayarını kaydet",
    networkLink: "Yol ağına git",
  },
  // Service request page.
  request: {
    title: "Filo planı",
    noneWaiting: "Talep henüz planlanmadı; gece planını bekliyor ya da uyarılar listesinde.",
    day: "Gün",
    robot: "Robot",
    status: "Durum",
    time: "Saat",
    link: "Filo planında göster",
    quoteTitle: "Tutar",
    quoteLead:
      "Talebin yayımlanmış fiyatı yok. Planlayıcı yalnız tutarı olan talepleri kesinleştirir; tutarı bir kez girin (KDV dahil, TL).",
    quoteLabel: "Tutar (TL, KDV dahil)",
    quoteSubmit: "Tutarı kaydet",
  },

  notices: {
    locked: "İş kilitlendi; planlayıcı onu değiştirmez.",
    unlocked: "Kilit açıldı; planlayıcı işi yeniden planlayabilir.",
    moved: "İş taşındı ve kilitlendi.",
    run_sent: "Planlayıcı çağrıldı. Sonuç birkaç saniye içinde burada görünür; sayfayı yenileyin.",
    run_unavailable:
      "Planlayıcı bu ortamda çağrılamıyor; 10 dakikalık zamanlanmış çalıştırmayı bekleyin.",
    station_saved: "İstasyon kaydedildi.",
    relocation_approved:
      "Geçiş onaylandı. Planlayıcı robotun işsiz ilk gününü geçiş günü yapar; robot o gün yeni evine yürür.",
    relocation_rejected: "Geçiş önerisi reddedildi; aynı öneri 7 gün tekrarlanmaz.",
    relocation_moved: "Robot araçla taşındı olarak işaretlendi; evi değişti.",
  } as Record<string, string>,

  errors: {
    forbidden: "Bu işlem için bu işletmede operasyon yetkiniz yok.",
    not_found: "Kayıt bulunamadı. Sayfayı yenileyin.",
    demo_read_only: "Demo hesabında değişiklik yapılamaz.",
    invalid_status: "Kaydın durumu bu işleme uygun değil. Sayfayı yenileyip yeniden deneyin.",
    no_robot: "Robotu olmayan bir kilit açılamaz; işi bir robota taşıyın.",
    priced: "Talebin tutarı zaten var.",
    planner_disabled: "Filo planlayıcısı bu işletmede kapalı.",
    planner_disabled_network: "İstasyon ağını planlamaya almak için önce filo planlayıcısını açın.",
    relocation_expired: "Önerinin süresi doldu (2 gün). Planlayıcı gerekirse yeniden önerir.",
    open_relocation: "Robotun açık bir geçişi var; önce onu tamamlayın ya da iptal edin.",
    node_in_use:
      "Bu istasyonun ya da kavşağın taslak veya onaylı yolu var; 3 metreden fazla taşınamaz. Önce yolları kaldırın ya da yeni konuma yeniden çizin.",
    withdrawal_period: "Cayma süresi bitmeden iş bu güne alınamaz.",
    withdrawalUntil: (day: string) =>
      `Sahip erken ifa istemedi; cayma süresi nedeniyle iş en erken ${day} gününe alınabilir.`,
    generic: "Kaydedilemedi. Alanları kontrol edip yeniden deneyin.",
    field: {
      name: "Ad 1–80 karakter olmalı.",
      position: "Enlem −90 ile 90, boylam −180 ile 180 arasında ondalık bir sayı olmalı.",
      charge_slots: "Şarj yeri 1 ile 50 arasında bir tam sayı olmalı.",
      fill_point:
        "Dolum noktası için enlem ve boylamı birlikte girin: enlem −90 ile 90, boylam −180 ile 180 arasında.",
      station: "Bu istasyon seçilemez: etkin değil ya da bu işletmenin değil.",
      day: "Gün yarından itibaren en çok 14 gün sonrası olmalı; bugüne yalnız bugünkü işin robotu değiştirilebilir.",
      robot:
        "Bu robot seçilemez: etkin değil, ana istasyonu yok ya da bu hizmete (ya da talepteki modele) uygun değil.",
      quote_total: "Tutar geçerli değil.",
      enabled: "Ayar geçerli değil.",
      locked: "Kilit geçerli değil.",
      kind: "Tür depo ya da şarj olmalı; ilaç deposu ve dolum noktası yalnız depoda olabilir.",
      dock_heading: "Yanaşma yönü 0 ile 359 arasında bir sayı olmalı.",
    } as Record<string, string>,
  },
};
