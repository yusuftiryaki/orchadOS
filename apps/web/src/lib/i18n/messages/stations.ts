// Station staff page (docs/superpowers/specs/2026-12-03-coklu-hizmet-design.md
// §5.4, §5.10): the day's tank preparations, receiving a plant protection
// product, the stock with returns and disposals, disposing of a mix.
// Reachable as stationsText.

export const stationsText = {
  nav: "İstasyon",
  title: "İstasyon",
  lead: "İlaçlama işlerinin istasyondaki kayıtları: bugünün tank hazırlıkları, ürün teslim alma, stok, iade ve imha. Ürün yalnız teslim alındığı talepte ve o talebin sahibi için kullanılır.",

  // (a) Today's tank preparations (ops_spray_prep_list).
  prep: {
    title: "Bugünün tank hazırlıkları",
    lead: (day: string) =>
      `${day} günü kesinleşmiş ilaçlama işlerinin tankları. Hazırlığı gerçekte konan miktarlarla kaydedin; kaydı olmayan iş robota gönderilmez.`,
    empty: "Bugün kesinleşmiş ilaçlama işi yok.",
    robot: "Robot",
    parcel: "Parsel",
    request: "Talep",
    product: "Ürün",
    registration: "Ruhsat no",
    start: "Başlangıç",
    station: "İstasyon",
    stock: "İstasyondaki ürün",
    status: "Plan durumu",
    noStation: "istasyon yok",
    noTime: "saat yok",
    tanksTitle: (n: string) => `Tanklar (${n})`,
    columns: {
      tank: "Tank",
      planned: "Plan",
      prepared: "Hazırlık",
    },
    tankOf: (n: string, total: string) => `${n}/${total}`,
    plannedValue: (product: string, water: string) => `${product} ürün, ${water} L su`,
    preparedValue: (product: string, water: string, at: string) =>
      `${product} ürün, ${water} L su · ${at}`,
    productQty: (unit: string) => `Ürün (${unit})`,
    waterL: "Su (L)",
    submit: "Hazırlandı",
    // Why a job has no tank rows or cannot be prepared.
    issues: {
      prescription: "Talebin onaylı reçetesi yok; tank hazırlanamaz.",
      no_tanks:
        "Tank planı çıkarılamadı: robota ilaçlama aparatı takılı değil ya da reçetede su miktarı yok.",
      no_stock: "Ürün robotun istasyonunda teslim alınmamış. Önce aşağıdan ürünü teslim alın.",
    } as Record<string, string>,
  },

  // (b) Receiving a product (ops_receive_chemical).
  receive: {
    title: "Ürün teslim al",
    lead: "Sahibin getirdiği ürünü talebe bağlayarak kaydedin. Ruhsat numarası reçetedekiyle aynı olmalı; etiketin fotoğrafını ekleyin.",
    empty:
      "Ürün teslim alınabilecek ilaçlama talebi yok: talebin reddedilmemiş bir reçetesi olmalı ve talep açık olmalı.",
    noStations:
      "İlaç deposu olan etkin istasyon yok. Önce İstasyonlar sayfasında bir istasyona ilaç deposu ekleyin.",
    request: "Talep",
    requestOption: (number: string, parcel: string, product: string, reg: string, unit: string) =>
      `${number} · ${parcel} · ${product} (${reg}, ${unit})`,
    pending: "reçete onay bekliyor",
    station: "İstasyon",
    registration: "Ruhsat numarası",
    registrationHint: "Etiketteki numara; reçetedekiyle aynı olmalı.",
    quantity: "Miktar",
    quantityHint: "Teslim alınan ürünün toplam miktarı.",
    unit: "Birim",
    unitHint: "Reçetedeki doz birimiyle aynı olmalı.",
    label: "Etiket fotoğrafı",
    labelHint: "JPG, PNG ya da WEBP, en çok 4 MB.",
    note: "Not",
    submit: "Teslim al",
  },
  units: {
    ml: "ml",
    l: "L",
    g: "g",
    kg: "kg",
  } as Record<string, string>,

  // (c) Stock.
  stock: {
    title: "Stok",
    lead: "İstasyonlardaki ürünler ve kalan miktarları. Kalan: teslim alınan − hazırlanan − iade edilen − imha edilen. İmha edilen karışımdaki ürün zaten hazırlananlar içindedir.",
    empty: "İstasyonlarda ürün yok.",
    columns: {
      request: "Talep",
      product: "Ürün",
      station: "İstasyon",
      received: "Teslim alınan",
      used: "Hazırlanan",
      out: "İade / imha",
      balance: "Kalan",
      actions: "İşlem",
    },
    receivedAt: (at: string) => `teslim: ${at}`,
    outValue: (returned: string, disposed: string) => `${returned} / ${disposed}`,
    returnTitle: "Sahibe iade",
    returnSubmit: "İade et",
    disposeTitle: "İmha",
    disposeSubmit: "İmha et",
    quantity: (unit: string) => `Miktar (${unit})`,
    note: "Not",
    reason: "Neden",
    ourCost: "Bedeli bizde (bizim kusurumuz)",
    nothingLeft: "Kalan yok",
  },

  // (d) Prepared mixes.
  mix: {
    title: "Hazır karışımlar",
    lead: "Hazırlanmış ama kullanılmamış tanklar. Karışım geceyi tankta geçirmez; iş ertesi güne kayarsa ya da düşerse imha edin.",
    empty: "Hazırlanmış, kullanılmamış karışım yok.",
    tanks: (n: string, day: string) => `${n} tank, ${day}`,
    reason: "Neden",
    reasonHint: "Ör. iş ertesi güne kaydı, robot arızası. En çok 120 karakter.",
    ourCost: "Bedeli bizde (robot arızası, bizim iptalimiz, hazırlıktan sonra hava)",
    submit: "Karışımı imha et",
  },

  notices: {
    prepared: "Tank hazırlığı kaydedildi.",
    received: "Ürün teslim alındı ve stoka eklendi.",
    returned: "Sahibe iade kaydedildi.",
    disposed: "İmha kaydedildi.",
    mix_disposed: "Karışım imha edildi ve stok hareketi olarak kaydedildi.",
    mix_none: "İmha edilecek hazır karışım yoktu.",
  } as Record<string, string>,

  errors: {
    forbidden: "Bu işlem için bu işletmede istasyon yetkiniz yok.",
    not_found: "Kayıt bulunamadı. Sayfayı yenileyin.",
    demo_read_only: "Demo hesabında değişiklik yapılamaz.",
    invalid_status: "Talebin durumu bu işleme uygun değil. Sayfayı yenileyin.",
    tank_prepared: "Bu tank bugün zaten hazırlandı.",
    generic: "Kaydedilemedi. Alanları kontrol edip yeniden deneyin.",
    label_file: "Etiket fotoğrafı JPG, PNG ya da WEBP olmalı ve 4 MB'ı geçmemeli.",
    upload: "Etiket fotoğrafı yüklenemedi. Yeniden deneyin.",
    field: {
      tank: "Tank numarası bu işin tank planında yok. Sayfayı yenileyin.",
      quantity: "Miktar sıfırdan büyük bir sayı olmalı (en çok iki ondalık).",
      stock: "Bu talebin ürünü robotun istasyonunda teslim alınmamış.",
      insufficient_stock: "Stokta bu kadar ürün yok.",
      prescription: "Talebin geçerli, onaylı bir reçetesi yok.",
      not_today: "Bu talebin bugün kesinleşmiş bir işi yok; hazırlık yalnız iş günü kaydedilir.",
      no_storage: "Bu istasyon seçilemez: etkin değil ya da ilaç deposu yok.",
      station: "Bu istasyon seçilemez: etkin değil ya da ilaç deposu yok.",
      registration_mismatch: "Ruhsat numarası reçetedekiyle aynı değil.",
      unit: "Birim reçetedeki doz birimiyle aynı olmalı.",
      label: "Etiket fotoğrafı bulunamadı. Yeniden yükleyin.",
      reason: "Neden yazın ve bedelin kimde olduğunu seçin.",
      note: "Not en çok 500 karakter olabilir.",
      request: "Talep seçin.",
    } as Record<string, string>,
  },
};
