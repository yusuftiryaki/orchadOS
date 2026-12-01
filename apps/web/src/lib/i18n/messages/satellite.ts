import type { SignalStatus, WeedLevel } from "@/lib/satellite/types";

// Satellite estimates (İP21, docs/uydu-izleme.md): the staff's weed list, the
// weed layer, the descent from the satellite view and the table-top AR view.

export const satelliteText = {
  ops: {
    nav: "Uydu: ot",
    title: "Uydudan ot tahmini",
    lead: "Parsellerin yeşilliği kendi son yazıyla karşılaştırılır. Yalnız bizim gördüğümüz, doğrulanmamış bir tahmindir: sahibe gösterilmez, öneri ya da teklif üretmez.",
    empty: "Takip edilen parsel yok",
    listTitle: "Parseller",
    summary: (n: number) =>
      n === 0 ? "Ot artışı görünen parsel yok." : `${n} parselde ot artışı görünüyor.`,
    columns: {
      parcel: "Parsel",
      signal: "Uydu tahmini",
      day: "Son açık gün",
      rise: "Yaza göre artış",
      field: "Son saha cevabı",
    },
    level: {
      none: "Artış yok",
      low: "Az",
      medium: "Orta",
      high: "Çok",
    } satisfies Record<WeedLevel, string>,
    status: {
      ok: "",
      unconfirmed: "Teyit bekliyor",
      out_of_season: "Sezon dışı",
      no_base: "Yaz verisi yetersiz",
      stale: "Güncel görüntü yok",
      no_data: "Veri yok",
    } satisfies Record<SignalStatus, string>,
    note: "Kural weed-signal-v1: ekim–mayısta art arda iki açık günde NDVI, parselin son yazındaki ortancanın en az 0,06 üstünde. Eşikler saha cevaplarıyla henüz ayarlanmadı; otun kuruması, sürüm ve biçme ayrılamaz, nisan–mayıs ve ekim–kasımda ağaç yaprağı da sinyale karışır.",
    attribution: "Sentinel-2 verisi (Copernicus) içerir, işlenmiştir.",
  },
  layer: {
    toggle: "Ot (uydu tahmini)",
    legendTitle: "Ot yoğunluğu",
    levels: { 1: "az", 2: "orta", 3: "çok" } as Record<1 | 2 | 3, string>,
    estimate: "Uydu tahmini, ölçüm değil",
    synthetic: "Sentetik örnek, gerçek uydu verisi değil",
    day: (date: string) => `Görüntü: ${date}`,
  },
  descent: {
    enter: "Uzaydan in",
    enterHint: "Haritadan bahçenize inin",
    region: "Uzaydan bahçeye iniş",
    skip: "Geç",
    cancel: "Vazgeç",
    status: (name: string) => `${name} bahçesine iniliyor…`,
    arrived: "Bahçeye varıldı",
  },
  ar: {
    enter: "Masada göster (AR)",
    enterHint: "Bahçenin 3D taramasını artırılmış gerçeklikle masanızın üstüne koyun",
    region: "Artırılmış gerçeklik",
    starting: "Kamera açılıyor…",
    find: "Telefonu yavaşça gezdirip masayı ya da zemini gösterin. Halka belirince dokunun.",
    placed: "Bahçe yerleşti. Başka bir yere dokununca oraya taşınır.",
    error: "Artırılmış gerçeklik başlatılamadı. Kamera iznini denetleyip yeniden deneyin.",
    turnLeft: "Sola çevir",
    turnRight: "Sağa çevir",
    smaller: "Küçült",
    larger: "Büyüt",
    exit: "AR'den çık",
  },
  orchardAr: {
    enter: "Bahçede AR",
    enterHint: "Bahçedeyken telefonu ağaçlara tutun: kodlarını ve ölçülerini üzerlerinde görün",
    region: "Bahçede artırılmış gerçeklik",
    findGround: "Telefonu yavaşça gezdirip zemini gösterin.",
    touchFirst:
      "Kodunu bildiğiniz bir ağacın dibine gidin, halkayı gövdenin dibine getirip dokunun.",
    touchSecond: "Şimdi en az 4 m ötede ikinci bir ağacın dibine dokunun.",
    choose: "Dokunduğunuz ağaç hangisi?",
    tree: "Ağaç",
    start: "Başlat",
    again: "Yeniden dokun",
    intro:
      "Bu görünüm bahçedeyken kullanılır. İki ağacın dibine dokunup kodlarını seçince çevredeki ağaçların etiketleri belirir.",
    locate: "Ağaçları konumuma göre sırala",
    located: "Konumunuza göre sıralandı",
    locateHint: "Konumunuz yalnız listeyi sıralar ve telefonda kalır",
    aligned:
      "Etiketler yaklaşıktır. Yakındaki bir ağacın kodunu karşılaştırın; tutmuyorsa yeniden hizalayın.",
    drifting: "Hizaladığınız ağaçlardan uzaklaştınız, etiketler kayabilir. Yeniden hizalayın.",
    restart: "Yeniden hizala",
    height: (v: string) => `Boy ${v}`,
    crown: (v: string) => `Taç çapı ${v}`,
    problem: {
      need_two: "",
      too_close: "Bu ağaç ilkine çok yakın. En az 4 m ötede bir ağaca dokunun.",
      mismatch:
        "Dokunduğunuz noktaların arası haritadaki ağaçların arasıyla tutmuyor. Yanlış ağaç seçilmiş olabilir; yeniden dokunun.",
    },
  },
};
