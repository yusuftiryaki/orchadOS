// Fleet map (/operasyon/filo, docs/superpowers/specs/2026-12-04-filo-haritasi-design.md
// §4): every robot on one map, the attention list and the robot panel.
// Reachable as fleetMapText.

import type { AlertRule } from "@/lib/robots/fleet-alerts";

export const fleetMapText = {
  nav: "Filo",
  title: "Filo",
  lead: "Bütün robotlar tek haritada: önce insana ihtiyacı olanlar, sonra harita. Robotu seçince sağda durumu ve komutları, istasyonu seçince yanaşmış ve gelen robotları açılır.",
  empty: {
    title: "Henüz robot yok",
    body: "Robot kaydedilince burada görünür.",
    link: "Robotlara git",
  },
  mapLabel:
    "Filo haritası: robotlar, istasyonlar, parseller, biçilen alan ve robotların son iki dakikalık izi. Robota ya da istasyona tıklayınca durumu sağda açılır.",
  attention: {
    title: (n: string) => `Dikkat (${n})`,
    none: "Şu an insana ihtiyacı olan robot yok.",
    // How long the heaviest alert has lasted.
    minutes: (n: string) => `${n} dk`,
    justNow: "az önce",
    // The thumbnail of the robot's own photo (paused itself, error).
    photo: (when: string, reason: string) =>
      `Robotun kendi çektiği fotoğrafı büyüt (${when}, ${reason})`,
  },
  robots: {
    title: (n: string) => `Robotlar (${n})`,
    noPosition: "konum yok",
    neverSeen: "hiç görülmedi",
    battery: (pct: string) => `bat %${pct}`,
  },
  rule: {
    out_of_bounds: "Sınır dışı",
    error: "Hata",
    silent: "Sessiz",
    battery_critical: "Batarya kritik",
    self_paused: "Kendini duraklattı",
    command_unreached: "Komut ulaşmadı",
    battery_low: "Batarya düşük",
    battery_dropping: "Batarya hızlı düşüyor",
    fix_quality: "Konum kalitesi",
    mission_failed: "Görev başarısız",
  } satisfies Record<AlertRule, string>,
  level: { critical: "kritik", warning: "uyarı" },
  fix: {
    none: "Konum yok",
    gps: "GPS",
    dgps: "DGPS",
    rtk_float: "RTK float",
    rtk_fixed: "RTK fixed",
  } as Record<string, string>,
  controls: {
    terrain: "Arazi",
    terrainHint: "Seçili robotun görev parselinin arazisi",
    terrainNone: "Bu parselde arazi katmanı yok.",
    terrainPick: "Arazi için görevdeki bir robot seçin.",
    fit: "Sığdır",
    satellite: "Uydu",
    satelliteHint: "Uydu görüntüsü ile sokak haritası arasında geçiş",
    layers: "Arazi katmanları",
    // Station network (spec 2026-12-05-istasyon-agi-design.md §9).
    network: "Yol ağı",
    networkHint: "Onaylı yolları göster ya da gizle",
  },
  station: (name: string, docked: string, slots: string) => `${name} · yanaşmış ${docked}/${slots}`,
  // The station list and panel (station network spec §9): a station's
  // robots now and its planned stops.
  stations: {
    title: (n: string) => `İstasyonlar (${n})`,
    docked: (docked: string, slots: string) => `yanaşmış ${docked}/${slots}`,
    full: "Dolu",
    kind: { depot: "Depo", charge: "Şarj istasyonu" },
  },
  stationPanel: {
    close: "Kapat",
    kind: "Tür",
    slots: "Şarj yerleri",
    slotsValue: (docked: string, slots: string) => `dolu ${docked}/${slots}`,
    storage: "İlaç deposu",
    storageYes: "Var",
    storageNo: "Yok",
    docked: (n: string) => `Yanaşmış (${n})`,
    dockedNone: "Şu an yanaşmış robot yok.",
    charging: "şarj oluyor",
    waiting: "bekliyor",
    coming: (n: string) => `Buraya geliyor (${n})`,
    comingTransit: (km: string) => `yolda, ${km} km kaldı`,
    comingTransitUnknown: "yolda",
    comingAfterWork: "işi bitince yanaşacak",
    legs: (n: string) => `Planlı duraklar (${n})`,
    legKind: { charge: "şarj", refill: "dolum", night: "gece" },
    home: (n: string) => `Evi burası (${n})`,
    homeHere: "burada",
    homeAway: "dışarıda",
    relocating: (n: string) => `Geçişle gelecek (${n})`,
    planLink: "Plan sayfası",
    stockLink: "İstasyon sayfası",
  },
  // A robot under an approved or walking relocation (badge), and the transit
  // order's way ("Kuzey istasyonuna gidiyor, 1,2 km kaldı").
  relocation: {
    status: { approved: "Geçiş onaylı", in_progress: "Geçişte" },
    to: (station: string) => `yeni ev: ${station}`,
  },
  transit: {
    label: "Yol",
    toStation: (station: string, km: string) => `${station} istasyonuna gidiyor, ${km} km kaldı`,
    toEntry: (km: string) => `Parsel girişine gidiyor, ${km} km kaldı`,
    unknownLeft: "kalan yol bilinmiyor",
  },
  panel: {
    title: "Robot",
    close: "Kapat",
    model: "Model",
    mission: "Görev",
    noMission: "Açık görevi yok",
    state: "Durum",
    progress: "İlerleme",
    battery: "Batarya",
    position: "Konum kalitesi",
    lastSeen: "Son haber",
    request: "Talep sayfası",
    commandsOpsOnly: "Komutları yalnız operasyon verebilir.",
    commandSent: "Komut robota gönderildi.",
  },
  live: "Canlı",
  stale: "Haber yok",
} as const;
