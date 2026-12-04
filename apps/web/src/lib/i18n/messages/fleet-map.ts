// Fleet map (/operasyon/filo, docs/superpowers/specs/2026-12-04-filo-haritasi-design.md
// §4): every robot on one map, the attention list and the robot panel.
// Reachable as fleetMapText.

import type { AlertRule } from "@/lib/robots/fleet-alerts";

export const fleetMapText = {
  nav: "Filo",
  title: "Filo",
  lead: "Bütün robotlar tek haritada: önce insana ihtiyacı olanlar, sonra harita. Robotu seçince sağda durumu ve komutları açılır.",
  empty: {
    title: "Henüz robot yok",
    body: "Robot kaydedilince burada görünür.",
    link: "Robotlara git",
  },
  mapLabel:
    "Filo haritası: robotlar, istasyonlar, parseller, biçilen alan ve robotların son iki dakikalık izi",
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
  },
  station: (name: string, charging: string, slots: string) =>
    `${name} · şarjda ${charging}/${slots}`,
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
