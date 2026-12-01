import type { Confidence, Reason } from "@/lib/pruning/advice";

// Pruning advice trial (İP22, docs/budama-onerisi.md): staff only, synthetic.

export const pruningText = {
  nav: "Budama: deneme",
  title: "Budama önerisi denemesi",
  lead: "Sentetik ağaçlarda öneriden telefondaki görünüme kadar bütün akış. Ağaçlar da model de sentetiktir: gerçek ağaçta budama kararı için kullanılmaz.",
  synthetic: "Sentetik deneme",
  loading: "Ağaçlar yükleniyor…",
  failed: "Ağaçlar yüklenemedi. Sayfayı yenileyin.",
  noWebgl: "Bu tarayıcı 3D çizemiyor.",
  trees: "Ağaçlar",
  treeButton: (code: string, n: number) => `${code} · ${n} öneri`,
  viewer: (code: string) => `${code} ağacının dal iskeleti, 3D`,
  viewerHint: "Çevirmek için sürükleyin. Kırmızı dala dokununca ayrıntısı seçilir.",
  list: "Önerilen dallar",
  none: "Bu ağaçta öneri yok.",
  branch: (n: number) => `${n}. dal`,
  facts: (cm: string | null, m: string, share: string | null) =>
    [cm ? `çap ${cm} cm` : "ince dal", `uzunluk ${m} m`, share ? `odunun %${share}` : null]
      .filter(Boolean)
      .join(", "),
  confidence: {
    high: "Güven yüksek",
    medium: "Güven orta",
    low: "Güven düşük",
  } satisfies Record<Confidence, string>,
  reason: {
    crowded: "çevresi sık",
    inward: "tacın içine uzuyor",
    upright: "dik büyüyor",
    low: "alçakta",
    similar: "öğrenilen kesimlere benziyor",
  } satisfies Record<Reason, string>,
  cut: "Kestim",
  kept: "Kesmedim",
  answered: (n: number, total: number) => `${n} / ${total} cevap`,
  download: "Cevapları indir",
  notSaved: "Cevaplar bu cihazda saklanamadı; sayfadan ayrılmadan indirin.",
  keptOnDevice: "Cevaplar yalnız bu cihazda durur.",
  ar: {
    title: "Telefonda (AR)",
    free: "Boş alanda göster",
    freeHint: "Tek dokunuşla sentetik ağaç önünüze yerleşir; gerçek ağaç gerekmez.",
    pair: "İki noktayla hizala",
    pairHint: (a: string, b: string, m: string) =>
      `Yere ${m} m arayla iki işaret koyun: biri ${a}, öbürü ${b}. İkisine dokununca bahçe yerine oturur.`,
    unsupported:
      "Bu tarayıcıda AR yok. Android telefonda Chrome ve Google Play AR Hizmetleri gerekir; sayfa https üzerinden açılmalı. 3D görünüm her cihazda çalışır.",
    region: "Budama önerisi, artırılmış gerçeklik",
    intro: "Kamera açılacak. Görüntü telefonda kalır.",
    start: "Kamerayı aç",
    starting: "Kamera açılıyor…",
    error: "AR başlatılamadı. Kamera iznini ve Google Play AR Hizmetleri'ni kontrol edin.",
    findGround: "Telefonu yere tutup yavaşça gezdirin.",
    tapTree: "Ağacın duracağı yere dokunun.",
    tapFoot: (code: string) => `${code} ağacının dibine (ya da işaretine) dokunun.`,
    look: "Kırmızı dallar önerilenler. Birini ekranın ortasına getirin.",
    allDone: "Bu ağaçtaki bütün önerileri cevapladınız.",
    mismatch: (m: string) =>
      `İki dokunuşun arası ${m} m olmalıydı. İkinci noktaya yeniden dokunun.`,
    next: "Sıradaki dal",
    turnLeft: "Sola çevir",
    turnRight: "Sağa çevir",
    nudge: { left: "Sola kaydır", right: "Sağa kaydır", near: "Yakına", far: "Uzağa" },
    size: (scale: string) => `Boy ${scale}`,
    again: "Yeniden yerleştir",
    exit: "Kapat",
  },
};
