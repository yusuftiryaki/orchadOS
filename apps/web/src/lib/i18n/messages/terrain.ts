// Arazi katmanı (İP23): the owner's terrain lines and the staff labels.
// Owner copy word for word from docs/arazi-katmani.md and
// docs/uzman-ajan-onerileri.md 10.8; no "risk" word, no relative position.
// Arguments arrive formatted (lib/terrain/text.ts).

export const terrainText = {
  title: "Arazi",
  elevation: (m: string) => `Bahçenizin yüksekliği yaklaşık ${m} m.`,
  slope: (dirDative: string, classWord: string, pct: string, relief: string) =>
    `Arazi ${dirDative} doğru ${classWord} (%${pct}); en yüksek ve en alçak yeri arasında yaklaşık ${relief} m fark var.`,
  flat: (pct: string, relief: string) =>
    `Arazi düz (eğim %${pct}); en yüksek ve en alçak yeri arasında yaklaşık ${relief} m fark var.`,
  runoff: (donum: string, inAblative: string, outAblative: string) =>
    `Yukarıdaki yaklaşık ${donum} dönümün yağmur suyu bahçenizden geçiyor: su ${inAblative} girip ${outAblative} çıkıyor.`,
  note: "Kaynak: Google GEM-15 ve Copernicus GLO-30 uydu yükseklik verileri. Değerler yaklaşıktır, bahçenizde ölçülmedi. Set, duvar ve hendek gibi küçük yapılar bu verilerde görünmez.",
  classWords: {
    gentle: "hafif eğimli",
    moderate: "eğimli",
    steep: "dik",
  },
  // Compass code → [dative ("kuzeye"), ablative ("kuzeyden")].
  directions: {
    N: ["kuzeye", "kuzeyden"],
    NE: ["kuzeydoğuya", "kuzeydoğudan"],
    E: ["doğuya", "doğudan"],
    SE: ["güneydoğuya", "güneydoğudan"],
    S: ["güneye", "güneyden"],
    SW: ["güneybatıya", "güneybatıdan"],
    W: ["batıya", "batıdan"],
    NW: ["kuzeybatıya", "kuzeybatıdan"],
  },
  // The raindrops on the demo descent (docs/arazi-katmani.md §9a).
  flow: {
    legendTitle: "Yağmur suyunun yolu",
    note: "Yükseklik verisinden çizildi, ölçüm değil. Kaynak: Google GEM-15, Copernicus GLO-30.",
  },
  // The map layers (İP23 Faz 2): names, legend lines. Neutral words only: no
  // pit, no "lower than around", no risk.
  layers: {
    group: "Arazi",
    elevation: "Kot",
    slope: "Eğim",
    water: "Su yolu",
    contourStep: (step: string) => `Eş yükselti çizgileri ${step} m arayla.`,
    elevationRange: (low: string, high: string) =>
      `Çevredeki 2 km'lik alanda yaklaşık ${low} m (açık) – ${high} m (koyu).`,
    // Staff map only: the terrain_summary row says the canopy is suspect.
    canopySuspect:
      "Bu parselde ağaç tacı yükseklik verisine karışmış olabilir; parsel içindeki kot ve eğim güvenilir değil.",
    slopeClasses: {
      flat: "düz (%0–2)",
      gentle: "hafif eğimli (%2–5)",
      moderate: "eğimli (%5–10)",
      steep: "dik (%10 ve üstü)",
    },
    waterLegend: "Yağmur suyunun yolu",
    note: "Yükseklik verisinden çizildi, ölçüm değil. Kaynak: Google GEM-15, Copernicus GLO-30.",
  },
  ops: {
    title: "Arazi katmanı",
    method: (version: string, at: string) => `${version}, hesaplandı ${at}; kalibre edilmedi.`,
    none: "Bu parsel için arazi özeti yok.",
    empty: "Arazi hesaplanmadı",
    emptyBody: "Arazi hesabı çalışınca yükseklik, eğim ve su yolu burada görünür.",
    sources: "GEM-15 2022–2024 · Copernicus GLO-30 2011–2015",
    gem: "GEM-15",
    glo: "GLO-30",
    statuses: { unreliable: "güvenilmez", too_small: "parsel küçük" },
    flat: "düz",
    yes: "evet",
    no: "hayır",
    labels: {
      elevation: "Kot (EGM96)",
      slope: "Eğim",
      slopeClass: "Eğim sınıfı",
      aspect: "Eğimin yönü (°)",
      direction: "Akış yönü",
      relief: "Yükseklik farkı (p5–p95)",
      tpi150: "TPI 150 m",
      tpi500: "TPI 500 m",
      lowerShare: "Daha alçak alan payı (1 km)",
      pit: "Çukur",
      upslope: "Yukarıdan gelen alan",
      upslopeRatio: "Yukarı alan / parsel alanı",
      canopy: "Taç etkisi",
      position: "Göreli konum",
      runoffPath: "Su yolu",
    },
  },
} as const;
