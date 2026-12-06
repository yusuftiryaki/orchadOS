import type { ReasonCode, Verdict } from "@/lib/workability/types";

// Work calendar of the operations screens (IP20, docs/calisma-takvimi.md §6).
// Reason texts are those of docs/uzman-ajan-onerileri.md 9.8, word for word;
// arguments arrive formatted (lib/workability/format.ts).

export const workabilityText = {
  nav: "Çalışma takvimi",
  title: "Çalışma takvimi",
  lead: "Önümüzdeki 9 günün planlı işleri ve o günün hava tahmini. Takvim önerir, planlamayı engellemez.",
  strip: {
    label: (activity: "scan" | "mowing" | "spraying" | "tillage") =>
      ({
        scan: "Tarama için gün gün tahmin",
        mowing: "Ot biçme için gün gün tahmin",
        spraying: "İlaçlama için gün gün tahmin",
        tillage: "Toprak işleme için gün gün tahmin",
      })[activity],
    today: "Bugün",
    planned: "Planlı",
    chosen: "Seçili",
    choose: "Bu günü seç",
    trend: "eğilim",
    window: (hours: string) => `En uygun saatler: ${hours}`,
    outside: (date: string) => `${date} tahminin dışında.`,
    loading: "Tahmin yükleniyor…",
    chooseParcel: "Tahmin için parsel seçin.",
  },
  // workability-v3: hour slots of the robot activities (07.00–24.00).
  slots: {
    title: "Çalışılabilir saatler",
    item: (range: string, risky: boolean, night: boolean) =>
      risky || night
        ? `${range} (${[risky ? "riskli" : null, night ? "gece" : null].filter(Boolean).join(", ")})`
        : range,
    none: "Çalışılabilir saat yok.",
    sunset: (time: string) => `Gün batımı ${time}; sonrası gece.`,
    robotHours:
      "Robotlar hava uygunsa 07.00–24.00 arası çalışır; biçme gün batımında biter, ilaçlama en geç 23.00'te biter.",
  },
  none: "Tahmin yok",
  noneHint: "Hava tahmini alınamadı. Planlama etkilenmez.",
  verdict: {
    suitable: "Uygun",
    risky: "Riskli",
    unsuitable: "Uygun değil",
  } as Record<Verdict, string>,
  noVerdict: "Veri yok",
  // Tarama: the visit's platform is not chosen yet and the classes differ.
  wheeled: "ATV/robot",
  walk: "yürüyerek",
  walkTitle: "Yürüyerek",
  carrier: (carrier: string, verdict: string) =>
    `${carrier}: ${verdict.toLocaleLowerCase("tr-TR")}`,
  confidence: {
    high: "Saatlik tahmin",
    medium: "6 saatlik tahmin",
    low: "Yalnız eğilim",
  } as Record<"high" | "medium" | "low", string>,
  mud: (m: string) => `Zemin ıslaklığı ${m} mm.`,
  level: { blocking: "Engel", risk: "Risk", info: "Bilgi" } as Record<string, string>,
  reason: {
    forecast_missing: () => "Bu gün için tahmin yok.",
    mud: (v) => `Zemin çamurlu olabilir (ıslaklık ${v.m} mm, eşik ${v.threshold} mm).`,
    rain: (v) => `Çalışma saatlerinde yağmur bekleniyor (${v.mm} mm).`,
    wet_vegetation: () => "Yağmur ya da çiyden yaprak ve ot ıslak olabilir.",
    snow_possible: () => "Son günlerde kar yağmış olabilir; yer kapalı ya da çamurlu olabilir.",
    fog: () => "Sis bekleniyor.",
    frost: (v) =>
      v.hourFrom
        ? `Sabah don ya da kırağı bekleniyor; ${v.hourFrom} önce başlamayın.`
        : "Sabah don ya da kırağı bekleniyor; kırağı kalkmadan başlamayın.",
    wind: (v) => `Rüzgâr kuvvetli (ortalama ${v.kmh} km/sa, hamleler daha yüksek).`,
    heat: (v) => `Aşırı sıcak bekleniyor (${v.t} °C).`,
    dry_grass_fire: (v) => `Kuru otta yangın riski yüksek (${v.hour} sonrası).`,
    short_window: () => "Kalan uygun saat yetmiyor.",
    mud_unknown: () => "Son günlerin yağışı eksik; zemin sahada kontrol edilmeli.",
    forecast_stale: (v) => `Tahmin güncel değil (${v.ageHours} saatlik).`,
    trend_only: () => "Yalnız eğilim: tahmin bu kadar uzak gün için güvenilir değil.",
    coarse_steps: () => "6 saatlik tahmin; saatler yaklaşık.",
    fire_watch: () =>
      "Kuru ot: söndürücü ve su bulundurun, iş bitince 30 dk gözcü bırakın, taşlı yerde misina kullanın.",
    // workability-v2, 11.5.
    calm_inversion: () =>
      "Rüzgâr çok zayıf, sabah ya da akşam: ilaç yere yakın asılı kalıp uzağa gidebilir.",
    dry_air: (v) => `Hava kuru ve sıcak; damlalar buharlaşır (ΔT ${v.dt} °C).`,
    rain_after: (v) =>
      `Uygulamadan sonraki ${v.hours} saatte yağmur bekleniyor (${v.mm} mm); ilaç yıkanabilir.`,
    cold: (v) => `Hava soğuk (${v.t} °C); bazı ürünlerin etkisi düşer, etikete bakın.`,
    // workability-v3, robots 07.00–24.00 (docs/uzman-ajan-onerileri.md §14).
    dew_night: () => "Gece çiyi: ot ve yaprak ıslak; gün batımından sonra kurumaz.",
    night_inversion: () =>
      "Gece hava sakin ve açık: ilaç yere yakın bir bulut gibi asılı kalıp uzağa gidebilir.",
    evening_frost: (v) => `Açık ve sakin akşam, hava ${v.t} °C: otta kırağı olabilir.`,
    frost_after: (v) =>
      `İlaçlamadan sonraki ${v.hours} saatte don bekleniyor; ıslak sürgün ve tomurcuk zarar görebilir.`,
    night_spraying_blocked: () =>
      "Parselin yanında ev, arılık ya da alçak yerleşim var: gün batımından sonra ilaçlama yapılmaz.",
    night_irrigated: () => "Parsel gece sulanıyor: gün batımından sonra toprak işleme yapılmaz.",
  } satisfies Record<ReasonCode, (v: Record<string, string | null>) => string>,
  // 9, general principle; on every screen.
  note: "Tahmin yaklaşık 9 km'lik bir alan içindir. Son karar sahada verilir.",
  // 9.10 item 6: what the engine does not know.
  notKnown: {
    scan: "Ziyaretler arası en az 3 hafta, ilaçlama, hasat ve çöpleme kuralları ayrıca kontrol edilir.",
    mowing: "İlaçlama, hasat ve sulama ayrıca kontrol edilir.",
    spraying: "Reçete, etiket (arı uyarısı) ve hasat öncesi bekleme ayrıca kontrol edilir.",
    tillage: "Damla sulama hatları ve gövdeye uzaklık sahada kontrol edilir.",
  },
  banCheck:
    "Haziran–Ekim: valilik ve orman idaresinin yangın kısıtlarını kontrol edin; yasak varsa gün uygun değildir.",
  attribution: {
    before: "Tahmin: ",
    source: "MET Norway",
    middle: " verisinden (",
    license: "CC BY 4.0",
    after: "), orchadOS tarafından işlendi",
    sourceUrl: "https://api.met.no/weatherapi/locationforecast/2.0/documentation",
    licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
  },
  synthetic: "Sentetik tahmin; gerçek hava değildir.",
  version: (version: string, issued: string | null) =>
    issued ? `Kurallar ${version} · tahmin ${issued}` : `Kurallar ${version}`,
  jobs: {
    listTitle: "Planlı işler",
    empty: "Önümüzdeki 9 günde planlı iş yok",
    columns: {
      day: "Gün",
      verdict: "Durum",
      job: "İş",
      parcel: "Parsel",
      window: "Uygun saatler",
      reasons: "Nedenler",
    },
    service: (name: string, number: string) => `${name} (${number})`,
    summary: (unsuitable: number, risky: number) =>
      `${unsuitable} iş uygun değil, ${risky} iş riskli görünüyor.`,
  },
  dashboard: {
    title: "Yakın günlerin havası",
    tomorrow: "yarın uygun olmayan iş",
    dayAfter: "öbür gün uygun olmayan iş",
    open: "Takvimi aç",
  },
};
