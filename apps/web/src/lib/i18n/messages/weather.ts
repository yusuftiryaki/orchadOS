// "Ziyaretler arası hava" (İP19): the owner's box on the report card and the
// PDF, and the expert panel. Texts of docs/metodoloji.md 9.1 and
// docs/uzman-ajan-onerileri.md 8.7, word for word; the weather is never called
// a measurement ("ölçüm"), and the box gives no advice. Arguments arrive
// formatted (lib/weather/format.ts).

export const weatherText = {
  box: {
    title: "Ziyaretler arası hava",
    period: (from: string, to: string, days: number) => `${from} – ${to} (${days} gün)`,
    precip: (mm: string) => `Yağış: ${mm} mm (metrekareye ${mm} kg).`,
    waterYear: (since: string, mm: string) => `${since} bu yana ${mm} mm`,
    endedWaterYear: (from: string, to: string) => `Geçen su yılı (${from} – ${to})`,
    endedWaterYearMissing: (label: string, days: number, withData: number, suffix: string) =>
      `${label}: veri eksik (${days} günden ${withData}'${suffix} verisi var).`,
    near: (pct: string) => `uzun yıllar ortalamasına yakın (%${pct})`,
    below: (pct: string, suffix: string) =>
      `uzun yıllar ortalamasının %${pct}'${suffix}, ortalamanın altında`,
    above: (pct: string, suffix: string) =>
      `uzun yıllar ortalamasının %${pct}'${suffix}, ortalamanın üstünde`,
    lateFrost: (nights: number, min: string, day: string) =>
      `Bu dönemde ${nights} gece don oldu; en düşük ${min} °C (${day}). Bahçenin çukur yerlerinde daha soğuk olmuş olabilir.`,
    noLateFrost: (min: string, day: string) =>
      `Bu dönemde don olmadı; en düşük ${min} °C (${day}).`,
    noFrost: "Bu dönemde don olmadı.",
    summer: (max: string, day: string) => `En yüksek sıcaklık ${max} °C (${day}).`,
    hotDays: (threshold: string, days: number) => `${threshold} °C'yi geçen ${days} gün oldu.`,
    noHotDays: (threshold: string) => `${threshold} °C'yi geçen gün olmadı.`,
    winter: (min: string, day: string) => `En düşük sıcaklık ${min} °C (${day}).`,
    frostNights: (nights: number) => `${nights} gece don oldu.`,
    chill: (since: string, range: string, hours: string) =>
      `Soğuklama: ${since} bu yana ${range} °C arasında ${hours} saat geçti`,
    chillGoesOn: (month: string) => `Birikim ${month} sonuna kadar sürer.`,
    chillSeason: (from: string, to: string, range: string, hours: string) =>
      `Bu kışın soğuklaması (${from} – ${to}): ${range} °C arasında ${hours} saat`,
    missing: {
      precip: (days: number, withData: number, suffix: string) =>
        `Yağış: veri eksik (bu dönemin ${days} gününden ${withData}'${suffix} verisi var).`,
      temp: (days: number, withData: number, suffix: string) =>
        `Sıcaklık: veri eksik (bu dönemin ${days} gününden ${withData}'${suffix} verisi var).`,
      chill: (since: string, days: number, withData: number, suffix: string) =>
        `Soğuklama: veri eksik (${since} bu yana geçen ${days} günden ${withData}'${suffix} verisi var).`,
    },
    source: {
      era5_land: "Kaynak: Copernicus ERA5-Land.",
      synthetic: "Sentetik demo verisi; gerçek hava değildir.",
    } as Record<string, string>,
    sourceOther: (source: string) => `Kaynak: ${source}.`,
    grid: "Değerler bahçenizin bulunduğu yaklaşık 9 km'lik bölgenin ortalamasıdır, bahçenizde ölçülmedi.",
    hollows: "Bahçenin çukur ya da yüksek yerlerinde sıcaklık birkaç derece farklı olabilir.",
    elevation: (m: string, lower: boolean) =>
      `Bahçeniz bu bölgenin ortalama yüksekliğinden yaklaşık ${m} m daha ${lower ? "alçakta" : "yüksekte"}; sıcaklıklar burada yazılandan farklı olabilir.`,
    preliminary: (days: number) => `Son ${days} günün verisi geçicidir.`,
  },
  expert: {
    title: "Ziyaretler arası hava",
    lead: (version: string) =>
      `Bahçenin bulunduğu grid hücresinin günlük verisi; bahçede ölçülmedi. Parametre seti ${version}.`,
    none: "Bu parsel için bu dönemde hava verisi yok.",
    ownerBox: "Karnede sahibe görünen kutu",
    noOwnerBox: "Karnede hava kutusu görünmez (veri yok).",
    chart: "Günlük grafik",
    chartLabel: (from: string, to: string) =>
      `${from} ile ${to} arasında günlük en düşük ve en yüksek sıcaklık ile yağış`,
    axisTemp: "°C",
    axisPrecip: "mm",
    chartTruncated: (days: number) => `Grafik dönemin son ${days} gününü gösterir.`,
    legend: {
      tMax: "En yüksek",
      tMin: "En düşük",
      precip: "Yağış (mm)",
      lateFrost: "Geç don penceresi",
      kernelFill: "İç dolum penceresi",
      previous: "Önceki ziyaret",
      current: "Bu ziyaret",
    },
    facts: "Değerler",
    chill: "Soğuklama",
    chillValue: (hours: string, portions: string) => `${hours} saat · ${portions} porsiyon`,
    chillRatio: (hours: string, portions: string) =>
      `Normale oran: saat ${hours}, porsiyon ${portions}`,
    kerman: (min: number, max: number) =>
      `Kerman başvuru bandı ${min}–${max} porsiyon (California; Gaziantep çeşitleri için doğrulanmadı)`,
    chillSeason: (from: string, to: string) => `Sezon: ${from} – ${to}`,
    water: "Su",
    waterValue: (et0: string, deficit: string) => `ET0 ${et0} mm · su açığı ${deficit} mm`,
    gdd: "Derece-gün",
    gddValue: (value: string, from: string, base: string) =>
      `${value} (${from} tarihinden, taban ${base} °C)`,
    gddNone: (from: string) => `Henüz başlamadı (${from} tarihinden sayılır)`,
    lateAlert: "Geç don olası",
    lateAlertNone: (threshold: string) =>
      `Geç don penceresinde en düşük sıcaklık ${threshold} °C ya da altına inmedi.`,
    lateAlertList: (threshold: string) =>
      `Geç don penceresinde ${threshold} °C ya da altı geceler:`,
    severe: "Şiddetli soğuk",
    severeNone: (threshold: string) => `${threshold} °C ya da altı gece yok.`,
    severeList: (threshold: string) => `${threshold} °C ya da altı geceler:`,
    kernelHot: "İç dolumda sıcak gün",
    kernelHotValue: (threshold: string, days: number) => `${threshold} °C'yi geçen ${days} gün`,
    bloomRain: "Çiçeklenmede yağışlı gün",
    bloomRainValue: (mm: string, days: number) => `${days} gün (yağış ≥ ${mm} mm)`,
    cell: "Hücre",
    cellValue: (source: string, distance: string) => `${source}, parsele ${distance} m`,
    elevation: "Yükseklik farkı",
    elevationNone: "Bilinmiyor (parselde yükseklik yok)",
    elevationValue: (m: string) => `${m} m (parsel − hücre)`,
    coverage: "Kapsama",
    coverageValue: (withData: number, days: number, pct: string) =>
      `${withData}/${days} gün (%${pct})`,
    preliminary: "Geçici gün",
    asOf: "Veri anı",
    asOfPublished: (when: string) => `Yayın anı (${when}) itibarıyla çekilmiş satırlar`,
    asOfNow: "Şimdi (ziyaret yayımlanmadı)",
    missing: "—",
    sources: { era5_land: "ERA5-Land", synthetic: "Sentetik" } as Record<string, string>,
  },
};
