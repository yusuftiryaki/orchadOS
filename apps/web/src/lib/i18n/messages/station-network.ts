// Station network editor (docs/superpowers/specs/2026-12-05-istasyon-agi-design.md
// §9): /operasyon/plan/ag, the map of stations, parcel entries, junctions and
// paths, drawing and importing paths, approving and retiring them. Reachable
// as stationNetworkText.

export const stationNetworkText = {
  title: "Yol ağı",
  lead: "Robotların istasyonlar ve bahçeler arasında gidebildiği onaylı yollar. Robot iki yer arasında yalnız onaylı yollardan gider; köy yolu ağa girmez.",
  back: "Filo planı",
  readOnly: "Ağı görüyorsunuz; düzenlemeyi yalnız operasyon yapar.",
  switchOff:
    "İstasyon ağı bu işletmede planlamaya kapalı: ağ düzenlenebilir ama planlayıcı bugünkü gibi ana istasyondan planlar. Ayarlardan açılır.",
  switchOn: "İstasyon ağı açık: planlayıcı onaylı yollarla planlar.",
  settingsLink: "Ayarlara git",
  mapLabel: "İstasyon ağı haritası",
  retiredToggle: "Kaldırılan yolları göster",

  legend: {
    title: "Gösterim",
    depot: "Depo istasyonu",
    charge: "Şarj istasyonu",
    entry: "Parsel girişi (ağda)",
    candidate: "Parsel girişi (ağa eklenmedi)",
    junction: "Kavşak",
    approved: "Onaylı yol",
    draft: "Taslak yol (kesikli)",
    retired: "Kaldırılan yol",
    inactive: "Pasif düğüm (gri)",
  },

  kinds: {
    station: "İstasyon",
    parcel_entry: "Parsel girişi",
    junction: "Kavşak",
  } as Record<string, string>,
  status: {
    draft: "Taslak",
    approved: "Onaylı",
    retired: "Kaldırıldı",
  } as Record<string, string>,
  source: {
    drawn: "Çizildi",
    taught: "Robotla kaydedildi",
  } as Record<string, string>,

  // Tools.
  tools: {
    title: "Araçlar",
    draw: "Yol çiz",
    junction: "Kavşak ekle",
    cancel: "Vazgeç",
    undo: "Son noktayı sil",
    finish: "Çizimi bitir",
    drawHint:
      "Haritada başlangıç düğümüne tıklayın, yol boyunca noktalar ekleyin ve bitiş düğümüne tıklayın. Uçlar yakındaki düğüme yapışır; noktaları sürükleyerek taşıyabilirsiniz.",
    junctionHint: "Haritada kavşağın yerine tıklayın.",
    points: (n: string, m: string) => `${n} nokta, ${m} m`,
    snapped: (from: string, to: string) => `${from} → ${to}`,
    notSnapped: "uç bir düğüme oturmadı",
  },

  // The save form of a drawn path.
  edgeForm: {
    title: "Yolu kaydet",
    editTitle: (name: string) => `${name}: düzenle`,
    editApprovedHint:
      "Onaylı yolun çizgisi değişmez: kaydedince yeni bir taslak açılır, o onaylanınca eski yol kaldırılır.",
    name: "Ad",
    nameHint: "İsteğe bağlı, ör. Çeşme yolu.",
    bidirectional: "İki yönlü",
    bidirectionalHint:
      "Robot bu yoldan iki yönde de gidebilir. Bir işin şarja dönüş yolu yalnız iki yönlü yollardan seçilir.",
    note: "Not",
    save: "Taslak olarak kaydet",
  },
  junctionForm: {
    title: "Yeni kavşak",
    editTitle: (name: string) => `${name}: kavşak`,
    name: "Ad",
    lat: "Enlem",
    lon: "Boylam",
    active: "Etkin",
    save: "Kavşağı kaydet",
  },
  entry: {
    add: "Girişi ağa ekle",
    candidateTitle: (parcel: string) => `${parcel}: parsel girişi`,
    candidateHint: "Bu giriş henüz ağda değil. Ağa eklenince yolların ucu olabilir.",
    deactivate: "Pasif yap",
    activate: "Etkin yap",
  },
  node: {
    title: (name: string) => name,
    kind: "Tür",
    place: "Konum",
    active: "Durum",
    activeYes: "Etkin",
    activeNo: "Pasif",
    paths: "Yollar",
    stationHint: "İstasyonun konumu ve durumu İstasyonlar sayfasından değişir.",
    noPlace: "konumu yok",
  },

  // GeoJSON import of a taught route.
  importForm: {
    title: "Robotla kaydedilen yolu içe aktar",
    lead: "Robotun öğret-kaydet çıktısını (saha dosyasındaki route çizgisi, GeoJSON) yapıştırın ya da dosyadan seçin. Uçlar 3 m içindeki en yakın düğümlere oturur; yol taslak olarak açılır.",
    file: "Dosya",
    text: "GeoJSON",
    route: "Rota adı",
    routeHint: "Dosyada birden çok rota varsa hangisi.",
    bidirectional: "İki yönlü",
    submit: "İçe aktar",
  },

  // The list of paths.
  list: {
    title: "Yollar",
    empty: "Henüz yol yok. Haritada “Yol çiz” ile başlayın.",
    columns: {
      name: "Yol",
      ends: "Uçlar",
      length: "Uzunluk",
      status: "Durum",
      source: "Kaynak",
      problems: "Sorunlar",
      actions: "İşlem",
    },
    unnamed: "Adsız yol",
    ends: (from: string, to: string, both: boolean) => `${from} ${both ? "↔" : "→"} ${to}`,
    length: (m: string) => `${m} m`,
    replaces: "onaylı bir yolun düzenlemesi",
    ok: "Yok",
    approve: "Onayla",
    retire: "Kaldır",
    edit: "Düzenle",
    show: "Haritada göster",
  },
  problems: {
    too_few_points: "en az iki nokta olmalı",
    same_node: "iki uç aynı düğüm",
    node_missing: "bir ucun düğümü yok ya da konumu yok",
    from_far: "başlangıç düğüme 3 m'den uzak",
    to_far: "bitiş düğüme 3 m'den uzak",
    too_long: "2.500 m'den uzun",
    self_intersecting: "çizgi kendini kesiyor",
    node_inactive: "bir uç pasif (planlamaya girmez)",
  } as Record<string, string>,

  notices: {
    node_saved: "Düğüm kaydedildi.",
    edge_saved: "Yol taslak olarak kaydedildi. Kontrol edip onaylayın.",
    edge_approved: "Yol onaylandı.",
    edge_retired: "Yol kaldırıldı.",
    route_imported: "Robotla kaydedilen yol taslak olarak açıldı. Kontrol edip onaylayın.",
  } as Record<string, string>,

  errors: {
    forbidden: "Bu işlem için bu işletmede operasyon yetkiniz yok.",
    not_found: "Kayıt bulunamadı. Sayfayı yenileyin.",
    demo_read_only: "Demo hesabında değişiklik yapılamaz.",
    invalid_status: "Yolun durumu bu işleme uygun değil. Sayfayı yenileyin.",
    generic: "Kaydedilemedi. Alanları kontrol edip yeniden deneyin.",
    edge_endpoint_far: {
      from: "Yolun başlangıcı başlangıç düğümüne 3 m'den uzak.",
      to: "Yolun sonu bitiş düğümüne 3 m'den uzak.",
      import_from:
        "Yolun başlangıcında 3 m içinde bir düğüm yok. Önce oraya kavşak ya da giriş ekleyin.",
      import_to: "Yolun sonunda 3 m içinde bir düğüm yok. Önce oraya kavşak ya da giriş ekleyin.",
    },
    edgeTooLong: (m: string) =>
      `Yol ${m} m; en çok 2.500 m olabilir. Araya bir kavşak koyup bölün.`,
    node_in_use:
      "Bu düğümün taslak ya da onaylı yolu var; 3 metreden fazla taşınamaz. Önce yolları kaldırın.",
    import: {
      json: "Metin GeoJSON olarak okunamadı.",
      no_route: "Metinde bir çizgi (LineString) bulunamadı.",
      pick_route: (names: string) => `Dosyada birden çok rota var; rota adını yazın: ${names}.`,
      route_not_found: (names: string) => `Bu adda rota yok. Dosyadaki rotalar: ${names}.`,
    },
    field: {
      path: "Yol geçerli değil: en az iki nokta olmalı.",
      same_node: "Yolun iki ucu farklı düğümler olmalı.",
      self_intersecting: "Yol kendini kesmemeli.",
      from_node: "Başlangıç düğümü bulunamadı; çizginin başını bir düğüme oturtun.",
      to_node: "Bitiş düğümü bulunamadı; çizginin sonunu bir düğüme oturtun.",
      from_node_point: "Başlangıç düğümünün konumu yok.",
      to_node_point: "Bitiş düğümünün konumu yok.",
      name: "Ad 1–80 karakter olmalı.",
      note: "Not en çok 500 karakter olabilir.",
      position: "Enlem −90 ile 90, boylam −180 ile 180 arasında ondalık bir sayı olmalı.",
      zone: "Bu giriş seçilemez: parselin giriş noktası değil.",
      kind: "Bu düğüm buradan değiştirilemez.",
      source: "Yolun kaynağı geçerli değil.",
    } as Record<string, string>,
  },
};
