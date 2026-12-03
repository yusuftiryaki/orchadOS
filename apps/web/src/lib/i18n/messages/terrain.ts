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
  ops: {
    title: "Arazi katmanı",
    method: (version: string, at: string) => `${version}, hesaplandı ${at}; kalibre edilmedi.`,
    none: "Bu parsel için arazi özeti yok.",
  },
} as const;
