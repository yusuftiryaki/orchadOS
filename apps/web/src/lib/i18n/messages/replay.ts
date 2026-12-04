// Geçmişi canlandırma (İP24, docs/gecmisi-canlandirma.md): the replay bar on
// the owner's health map and the staff's parcel map, and in the 3D world. Owner copy: no risk
// word, no advice; the disclaimer and the frost note word for word from the
// design. Staff see neutral wording ("bahçenin", "bahçede ölçülmedi"). Every
// time is local (Europe/Istanbul, UTC+3) and says so. Arguments arrive
// formatted (lib/replay/format.ts).

export type ReplayAudience = "owner" | "staff";

export const replayText = {
  open: "Geçmişi canlandır",
  close: "Canlandırmayı kapat",
  title: "Geçmişi canlandır",
  intro: {
    owner:
      "Bir zaman aralığı seçin (en çok 7 gün); saatlik hava bahçenizin arazisi üstünde saat saat oynar.",
    staff:
      "Bir zaman aralığı seçin (en çok 7 gün); saatlik hava bahçenin arazisi üstünde saat saat oynar.",
  },
  from: "Başlangıç",
  to: "Bitiş",
  timeZone: "Saatler Türkiye saatidir (UTC+3).",
  show: "Göster",
  loading: "Saatlik hava yükleniyor…",
  loadingShort: "yükleniyor…",
  error: "Saatlik hava okunamadı. Biraz sonra yeniden deneyin.",
  noData: "Bu tarihler için saatlik hava verisi henüz yok.",
  tooLong: "En çok 7 günlük bir aralık seçilebilir; bitiş buna göre kısaltıldı.",
  play: "Oynat",
  pause: "Duraklat",
  speed: "Hız",
  speeds: { 1: "1 saat/sn", 3: "3 saat/sn" },
  scrubber: "Oynatma imleci",
  scrubberHelp: "Sol ve sağ ok bir saat, Shift ile bir gün ilerletir.",
  reducedMotion: "Hareket azaltma açık: oynatma kendiliğinden başlamaz, imleci elle sürün.",
  events: "Hazır olaylar",
  eventsNone: "Son iki yılda öneri yok.",
  eventKinds: {
    late_frost: "Geç don",
    downpour: "Sağanak",
    hot: "Sıcak gün",
  },
  eventPeak: {
    late_frost: (t: string) => `en düşük ${t} °C`,
    downpour: (mm: string) => `${mm} mm`,
    hot: (t: string) => `en yüksek ${t} °C`,
  },
  // The readout under the chart: "4 Nisan 2025 05:00 · −1,8 °C · yağış yok · rüzgâr KB 2 m/sn".
  noRain: "yağış yok",
  rain: (mm: string) => `yağış ${mm} mm`,
  wind: (compass: string, ms: string) => `rüzgâr ${compass} ${ms} m/sn`,
  calm: "rüzgâr sakin",
  noHour: "bu saat için veri yok",
  chartLabel: (from: string, to: string) =>
    `Saatlik sıcaklık ve yağış, ${from} – ${to} (Türkiye saati)`,
  windLabel: (compass: string, ms: string) => `Rüzgâr ${compass} yönünden, ${ms} m/sn`,
  windCalm: "sakin",
  windCalmLabel: "Rüzgâr sakin",
  legend: {
    light: "Işık: o saatin güneşiyle arazinin gölgesi.",
    night: "Gece: harita alacakaranlıkta koyulaşır.",
    rain: "Damlalar: o saatin yağışı (az, orta, yoğun); su yolunun yönünde akar.",
    frost: "Açık mavi ton: hava 0 °C'nin altında; −2 °C ve altında daha belirgin.",
  },
  source: {
    owner:
      "ERA5-Land saatlik hava verisi (Copernicus), yaklaşık 9 km'lik hücre ortalaması; bahçenizde ölçülmedi.",
    staff:
      "ERA5-Land saatlik hava verisi (Copernicus), yaklaşık 9 km'lik hücre ortalaması; bahçede ölçülmedi.",
  },
  // The 3D world (İP24 Faz 2): the same bar under the world, its own intro,
  // legend and the note that the scene is the visit's scan.
  world: {
    intro: {
      owner:
        "Bir zaman aralığı seçin (en çok 7 gün); saatlik hava bahçenizin 3D taraması içinde saat saat oynar.",
      staff:
        "Bir zaman aralığı seçin (en çok 7 gün); saatlik hava bahçenin 3D taraması içinde saat saat oynar.",
    },
    legend: {
      light: "Işık: gökyüzü ve noktalar o saatin güneşine göre; gece koyulaşır.",
      rain: "Yağmur: o saatin yağışı (az, orta, yoğun); zemindeki parlak noktalar taramadaki eğimle aşağı akar.",
      frost:
        "Açık mavi-beyaz ton: hava 0 °C'nin altında; −2 °C ve altında daha belirgin, yere yakın daha güçlü.",
      wind: "Rüzgâr: taçlar rüzgârın yönünde ve hızıyla hafifçe salınır.",
    },
    scene: "Sahne bu ziyaretin taramasıdır; o tarihteki bahçenin görüntüsü değildir.",
    // The dock's toggle: collapsed to the play controls and the scrubber.
    collapse: "Küçült",
    expand: "Genişlet",
    reducedMotion:
      "Hareket azaltma açık: oynatma kendiliğinden başlamaz, imleci elle sürün; yağmur ve salınım gösterilmez.",
  },
  sourceSynthetic: "Sentetik deneme verisi; gerçek hava değildir.",
  frostNote: "Hava sıcaklığı; yaprak ve çiçekteki sıcaklık farklı olabilir.",
  preliminary: "Son günlerin değerleri ön veridir; kesin veri gelince değişebilir.",
};
