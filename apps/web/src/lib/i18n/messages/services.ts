// Service layer of the owner portal (IP15, docs/MVP.md Module 6): the offer
// cards, the request form, "Hizmetlerim" and the request page, and the
// independence note on the care row (decision 5). Product rules (owner
// decision of 2 November 2026): the job is presented as done by our
// autonomous robot (MARABA-I today) and the owner picks the robot; the portal
// never says how else the work is done (the addendum carries that nuance);
// the recommendation is shown only in the portal (docs/hukuk/kararlar.md H37).

import type { Database } from "@/lib/database.types";

type Enums = Database["public"]["Enums"];

export const servicesText = {
  nav: "Hizmetlerim",
  // Short name of a service in running text; the catalogue name otherwise.
  shortName: { weed_mowing: "Ot biçme" } as Record<string, string>,
  weedHeight: { short: "Kısa", medium: "Orta", tall: "Uzun" } as Record<string, string>,
  // "Bahçenizde ot uzun" / "orta boyda".
  weedPhrase: { medium: "orta boyda", tall: "uzun", short: "kısa" } as Record<string, string>,
  areaSource: {
    boundary: "ölçülen sınır",
    declared: "beyan edilen alan",
  } as Record<string, string>,
  status: {
    pre_request: "Ön talep",
    requested: "Talep alındı",
    scheduled: "Planlandı",
    done: "Tamamlandı",
    cancelled: "İptal edildi",
  } satisfies Record<Enums["service_request_status"], string>,
  window: {
    asap: "En kısa sürede",
    within_2_weeks: "2 hafta içinde",
    within_month: "Bu ay içinde",
    flexible: "Esnek",
  } satisfies Record<Enums["service_window"], string>,

  card: {
    title: "Bahçe hizmetleri",
    lead: "Biçmeyi otonom robotumuz MARABA-I yapar. Öneri, yayımlanmış son ziyaretteki gözleme ve mevsime dayanır; uzman bulgusu değildir. İşi başkasına da yaptırabilirsiniz.",
    // The amount when the published price list prices the service.
    price: (amount: string) => `${amount}, KDV dahil`,
    priceListVersion: (version: number) => `Fiyat listesi sürüm ${version}`,
    // No price for the service in the published price list (owner decision of
    // 2 November 2026): no number anywhere, ops gives the amount.
    noPrice: "Fiyat teklifle bildirilir",
    recommended: (weed: string, date: string) => `Bahçenizde ot ${weed} (son ziyaret: ${date}).`,
    offer: (service: string) => `${service} hizmetini bu bahçe için talep edebilirsiniz.`,
    preRequest: (service: string, opens: string) =>
      `${service} sezonu ${opens} açılıyor. Gelecek sezon için ön talep bırakın; bağlayıcı değildir.`,
    open: (service: string, number: string, status: string) =>
      `${service} talebiniz ${number}: ${status}.`,
    request: "Talep et",
    preRequestAction: "Ön talep bırak",
    showRequest: "Talebi gör",
    allRequests: "Hizmetlerim",
  },

  form: {
    genericTitle: "Hizmet talebi",
    title: (service: string) => `${service} talebi`,
    preTitle: (service: string) => `${service} için ön talep`,
    back: "Bahçeye dön",
    lead: "Biçmeyi otonom robotumuz MARABA-I yapar. Talebiniz bir öneridir: tutarı ve iş gününü onayladığımızda sözleşme kurulur ve size SMS ile bildiririz. Ödeme iş bittikten sonra, havale/EFT ile ya da işyerimizde yapılır; çevrimiçi ödeme yoktur.",
    preLead: (opens: string) =>
      `Sezon dışındayız. Ön talep, gelecek sezon bu hizmetle ilgilendiğinizi bildirir; bağlayıcı değildir, fiyat ve tarih taahhüdü içermez. Sezon ${opens} açılınca sizi arar, talebinizi o günün fiyatıyla birlikte konuşuruz. Ön talebinizi istediğiniz zaman geri çekebilirsiniz.`,
    summaryTitle: "Bahçe ve tutar",
    parcel: "Bahçe",
    area: "Alan",
    areaValue: (area: string, source: string) => `${area} (${source})`,
    pricePerDonum: "Dönüm fiyatı",
    pricePerDonumValue: (amount: string) => `${amount} + KDV`,
    minimumFee: "Minimum ücret",
    minimumFeeValue: (amount: string) => `${amount} + KDV`,
    subtotal: "Ara toplam",
    vat: (rate: string) => `KDV (%${rate})`,
    total: "Toplam (KDV dahil)",
    frozenNote:
      "Talep anındaki tutar talebinize sabitlenir; onaylarken yalnızca indirebiliriz, artıramayız.",
    priceListNote: (version: number) => `Yayımlı fiyat listesi, sürüm ${version}.`,
    noPriceTitle: "Fiyat teklifle bildirilir",
    noPriceNote:
      "Bu hizmetin fiyatı henüz yayımlanmadı. Talebinizi aldıktan sonra tutarı ve iş gününü size SMS ile bildiririz. İş gününden önceki günün sonuna kadar ücretsiz iptal edebilirsiniz.",
    preNoPriceNote:
      "Bu hizmetin fiyatı henüz yayımlanmadı. Ön talepte fiyat taahhüt edilmez; sezon açılınca tutarı size ayrıca bildiririz.",
    preEstimateNote:
      "Bugünkü fiyatla hesaplanmış yaklaşık tutardır. Ön talepte fiyat taahhüt edilmez; sezon açılınca güncel fiyatı ayrıca onaylarsınız.",
    roundingNote: "Her başlamış 100 m² 0,1 dönüm sayılır.",
    robotTitle: "Hangi robot yapsın?",
    robotHint: "Tutar seçtiğiniz robota göre hesaplanır.",
    robotPrice: (amount: string) => `Tahmini ${amount}, KDV dahil`,
    robotNoPrice: "Fiyat teklifle bildirilir",
    robotDefault: "Önerilen",
    windowLabel: "Ne zaman yapılsın?",
    windowHint: "Tercihinizdir; kesin günü size biz bildiririz.",
    noteLabel: "Notunuz",
    noteHint:
      "Otların arasında görülmesi güç engelleri yazın: damla sulama hortumu, vana, büyük taş, yeni dikilmiş fidan, kuyu ya da çukur, tel. Kapı, anahtar ve iletişim bilgisi de buraya. En fazla 1000 karakter.",
    optional: "isteğe bağlı",
    termsTitle: "Onaylar",
    termsIntro: "Ön bilgilendirme ve ek sözleşme aynı belgededir:",
    termsLink: "Bakım Hizmetleri Ek Sözleşmesi – Ot Biçme (yeni sekmede açılır)",
    preInformationCheck:
      "Ek sözleşmenin 2. bölümündeki ön bilgilendirmeyi okudum; talep bilgilerini ve toplam tutarı gördüm.",
    // Unpriced: there is no total to have seen.
    preInformationCheckNoPrice:
      "Ek sözleşmenin 2. bölümündeki ön bilgilendirmeyi okudum; talep bilgilerini gördüm. Tutarın bana teklifle bildirileceğini biliyorum.",
    termsCheck: "Bakım Hizmetleri Ek Sözleşmesi'ni onaylıyorum.",
    version: (v: string) => `sürüm ${v}`,
    earlyTitle: "İşin cayma süresi içinde yapılması (isteğe bağlı)",
    earlyHint: "İşaretlemezseniz iş, talebinizden en erken 15 gün sonraki bir güne planlanır.",
    // Section 10/3 of the addendum, word for word (docs/hukuk/
    // bakim-hizmeti-ek-sozlesme-taslagi.md); a change needs a new version.
    earlyCheck:
      "Ot biçmenin 14 günlük cayma süresi dolmadan yapılmasını istiyorum. İşe başlandığında cayma hakkımın sona ereceğini biliyorum. Bu kutuyu işaretlemezsem iş, cayma süresi dolduktan sonraki bir güne planlanır.",
    preTermsNote:
      "Ön talep ek sözleşmenin 11. bölümüne göre yapılır; sözleşme ya da sözleşme önerisi değildir.",
    submit: "Talebi gönder",
    preSubmit: "Ön talep bırak",
    noOffer:
      "Bu bahçe için şu anda talep edilebilecek bir hizmet yok. Bahçenin alanı bilinmiyorsa ya da hizmet kapalıysa bizi arayın.",
    openExists: (number: string) =>
      `Bu bahçe için açık bir talebiniz var (${number}). Yeni talep açmadan önce onu görebilirsiniz.`,
  },

  list: {
    title: "Hizmetlerim",
    lead: "Bahçeleriniz için açtığınız hizmet talepleri ve ön talepler.",
    emptyTitle: "Henüz hizmet talebiniz yok",
    emptyBody:
      "Ot biçme gibi bahçe hizmetlerini bahçe sayfanızdaki hizmet kartından talep edebilirsiniz.",
    emptyAction: "Bahçelerime git",
    columns: {
      number: "Talep",
      parcel: "Bahçe",
      service: "Hizmet",
      status: "Durum",
      date: "Tarih",
      amount: "Tutar",
    },
    requestedOn: (date: string) => `Talep: ${date}`,
    scheduledOn: (date: string) => `İş günü: ${date}`,
    doneOn: (date: string) => `Yapıldı: ${date}`,
    cancelledOn: (date: string) => `İptal: ${date}`,
    // An amount frozen at the request that ops has not confirmed yet.
    notConfirmed: "onay bekliyor",
  },

  detail: {
    title: (number: string) => `Talep ${number}`,
    back: "Hizmetlerim",
    summaryTitle: "Talep",
    parcel: "Bahçe",
    service: "Hizmet",
    robot: "Robot",
    window: "Tercih edilen zaman",
    note: "Notunuz",
    early: "Cayma süresi içinde yapılsın",
    yes: "Evet",
    no: "Hayır",
    terms: "Onaylanan koşullar",
    area: "Alan",
    estimateTitle: "Talepte sabitlenen tutar",
    amountTitle: "Tutar",
    noEstimate:
      "Talep anında bu hizmet için yayımlanmış bir fiyat yoktu: fiyat teklifle bildirilir. Tutarı iş gününü onaylarken size bildiririz.",
    confirmed: "Onaylanan tutar (KDV dahil)",
    notConfirmed: "Tutarı ve iş gününü onayladığımızda burada görünür.",
    scheduled: "İş günü",
    // Robot working hours 07:00-24:00 (spec 2026-12-06 §6): the planned
    // time range per working day, and the evening note.
    plannedHours: "Planlanan saat",
    planRange: (day: string, from: string, to: string) => `${day}, ${from}–${to}`,
    eveningMark: "akşam, hava karardıktan sonra da",
    eveningNotice:
      "Bu işte robot hava karardıktan sonra da çalışacak; robotlarımız hava uygunsa 07.00–24.00 arasında çalışır. O gün saat 18.00'de size kısa bir haber, ertesi sabah 08.00'de ne bittiğini ve ne kaldığını bildiren bir özet göndeririz. Bekçinize ve komşularınıza haber vermenizi rica ederiz.",
    quietHours:
      "Gece 22.00 ile sabah 08.00 arasında robot ve iş planı mesajı göndermeyiz; o saatlere düşen mesajlar sabah 08.00'de gelir.",
    completed: "İşin yapıldığı gün",
    payment: "Ödeme",
    paid: (date: string) => `Ödeme alındı (${date})`,
    payLater: "İş bitince ödenir",
    paymentHow:
      "Ödeme, iş tamamlandı bildiriminden itibaren 14 gün içinde havale/EFT ile (açıklamaya talep numarasını yazın) ya da işyerimizde yapılır. Bahçede ödeme alınmaz.",
    historyTitle: "Durum geçmişi",
    created: "Talep açıldı",
    by: { owner: "sizin tarafınızdan", ops: "ekibimiz tarafından", system: "sistem" } as Record<
      string,
      string
    >,
    cancelTitle: "Talebi iptal et",
    cancelRule: "İş gününden önceki günün sonuna kadar ücretsiz iptal; iş günü için bizi arayın.",
    cancelReason: "İptal nedeni",
    cancelSubmit: "Talebi iptal et",
    cancelConfirm: "Talebi iptal etmek istediğimi onaylıyorum.",
    tooLate: "İş günü geldiği için talep portaldan iptal edilemez. İş günü için bizi arayın.",
    cancelReasonShown: (reason: string) => `Neden: ${reason}`,
    cancelledBy: { owner: "Sizin iptaliniz", ops: "Ekibimizin iptali" } as Record<string, string>,
    proofTitle: "Öncesi ve sonrası",
    proofLead:
      "İşin kanıtı: fotoğraflar bahçenizin kayıtlarına eklenir, içerik özetiyle (SHA-256) saklanır ve sonradan değiştirilmez.",
    before: "Öncesi",
    after: "Sonrası",
    photoAlt: (phase: string, parcel: string, date: string) =>
      `${parcel}: iş ${phase.toLocaleLowerCase("tr")} fotoğrafı, ${date}`,
    photoMissing: "Görüntü açılamadı",
    photoDate: (date: string) => `Tarih: ${date}`,
    fromVisit: "Denetim ziyaretinden",
    integrity: "Bütünlük (SHA-256)",
    noProof: "Fotoğraflar iş tamamlanınca burada görünür.",
    complaint:
      "İşte eksik ya da hasar görürseniz tamamlandı bildiriminden itibaren 7 gün içinde fotoğrafla bize bildirin; geç bildirim hakkınızı düşürmez.",
    // Robot coverage, when ops shows it (spec 2026-12-02 §5.8).
    coverageTitle: "Biçilen alan",
    coverageLead:
      "Otonom robotumuz MARABA-I'nin bu işte biçtiği alan, bahçenizin sınırı içinde. Oran, ağaç diplerinin ve geçilmez yerlerin dışındaki biçilebilir alanın ne kadarının biçildiğini gösterir; robotun kendi konum kaydından ölçülür.",
    coverageRatio: (pct: number) => `Biçilen alan: %${pct}`,
    coverageMapLabel: "Biçilen alan haritası",
  },

  notices: {
    recete_gonderildi: "Reçeteniz gönderildi. Onaylandığında iş planlanır.",
    talep_alindi:
      "Talebiniz alındı. Tutarı ve iş gününü onayladığımızda size SMS ile bildireceğiz.",
    on_talep_alindi:
      "Ön talebiniz alındı. Sezon açılınca sizi arayacağız; ön talep bağlayıcı değildir.",
    iptal_edildi: "Talebiniz iptal edildi.",
  } as Record<string, string>,

  errors: {
    request_open:
      "Bu bahçe için bu hizmette açık bir talebiniz var. Yeni talep açmadan önce onu Hizmetlerim'de görebilir ya da iptal edebilirsiniz.",
    services_disabled: "Bahçe hizmetleri şu anda talep alınmıyor. Sorunuz varsa bizi arayın.",
    service_inactive:
      "Bu hizmet şu anda bu bahçe için sunulmuyor. Hizmetten çıkarılan bir bahçe için talep açılamaz.",
    area_unknown:
      "Bahçenizin alanı bilinmediği için talep açılamadı. Bizi arayın; alanı birlikte belirleyelim.",
    terms_outdated:
      "Hizmet koşulları güncellendi. Sayfayı yenileyip güncel koşulları onaylayarak yeniden gönderin.",
    note_too_long: "Not en fazla 1000 karakter olabilir. Kısaltıp yeniden gönderin.",
    reason_too_long: "İptal nedeni en fazla 500 karakter olabilir. Kısaltıp yeniden deneyin.",
    invalid_input: "Formdaki bilgiler eksik ya da hatalı. Kontrol edip yeniden gönderin.",
    consent_missing:
      "Talep için ön bilgilendirmeyi okuduğunuzu ve ek sözleşmeyi onayladığınızı işaretleyin.",
    cancel_confirm_missing: "İptal için onay kutusunu işaretleyin.",
    demo_read_only:
      "Demoda kapalı: gerçek hesabınızda hizmet talep edebilir ve iptal edebilirsiniz.",
    robot_model:
      "Seçtiğiniz robot bu hizmeti şu anda yapamıyor. Listeden başka bir robot seçip yeniden gönderin.",
    not_found: "Talep, bahçe ya da hizmet bulunamadı. Bahçe sayfanızdan yeniden deneyin.",
    invalid_status: "Talebin durumu değişti; bu işlem artık yapılamaz. Sayfayı yenileyin.",
    too_late_to_cancel:
      "İş günü geldiği için talep portaldan iptal edilemez. İş günü için bizi arayın.",
    forbidden: "Bu işlemi yalnızca bahçenin sahibi yapabilir.",
    write_failed: "Kaydedilemedi. Bağlantınızı kontrol edip yeniden deneyin; sürerse bizi arayın.",
    params: "Hizmetin bilgilerinden biri eksik ya da hatalı. Kontrol edip yeniden gönderin.",
    withdrawal_period:
      "Seçtiğiniz gün cayma süresinin içinde. Daha sonraki bir gün seçin ya da işin cayma süresinde yapılmasını istediğinizi işaretleyin.",
    prescription_document:
      "Reçete belgesi yüklenemedi. PDF ya da fotoğraf (JPG, PNG, WEBP), en fazla 4 MB olmalı.",
    prescription_fields:
      "Reçetenin bilgilerinden biri eksik ya da hatalı. Kontrol edip yeniden gönderin.",
  } as Record<string, string>,

  // Multi-service fleet: the service's own fields (orchados.params/1) and the
  // spraying prescription.
  params: {
    title: "Hizmetin ayrıntıları",
    optional: "isteğe bağlı",
    rowsHint: "Sıra numaralarını virgülle ayırın, ör. 1, 4, 7.",
    // field label, then what is wrong.
    error: (label: string, why: string) => `${label}: ${why}`,
    why: {
      required: "boş bırakılamaz",
      type: "biçimi hatalı",
      min: "çok küçük",
      max: "çok büyük",
      step: "izin verilen adımda değil",
      length: "çok uzun",
      option: "seçeneklerden biri olmalı",
      unknown: "bu hizmette yok",
      schema: "hizmetin tanımı hatalı (bizi arayın)",
      order: "bitiş başlangıçtan sonra olmalı",
      min_duration: "kiralama en az süreden kısa",
      hours: "07.00 ile 24.00 arasında olmalı",
      too_far: "en çok 90 gün sonrası seçilebilir",
    } as Record<string, string>,
    hourly: "Saatlik ücret",
    hourlyValue: (amount: string) => `${amount} / saat, KDV hariç`,
    hourlyNote: (min: string, step: string) =>
      `Tutar seçtiğiniz saatlere göre hesaplanır. En az ${min}, ${step} adımlarla.`,
    rentalNote:
      "Robot seçtiğiniz saatlerde bahçenizin girişinde hazır olur. Kumandayı yalnız bu saatler içinde kabul eder; süre bitmeden 15 dakika önce sesli uyarı verir ve sonra istasyona kendisi döner.",
    sprayNote:
      "İlaçlama için kendi ziraat mühendisinizin yazdığı e-reçeteyi talepten sonra talep sayfasında yükleyeceksiniz. Reçeteyi biz yazmayız; onaylanmadan iş planlanmaz.",
    yes: "Var",
    none: "Yok",
  },
  prescription: {
    title: "İlaç reçetesi",
    lead: "Kendi ziraat mühendisinizin yazdığı e-reçeteyi (PDF ya da fotoğraf) ve bilgilerini girin. Operasyon ekibimiz belgeyle karşılaştırıp onaylar. Reçeteyi değerlendirmeyiz, doz önermeyiz.",
    status: {
      none: "Reçete yüklenmedi",
      pending: "İnceleniyor",
      approved: "Onaylandı",
      rejected: "Reddedildi",
    } as Record<string, string>,
    rejected: (reason: string) => `Gerekçe: ${reason}`,
    replace: "Yeni reçete yükle",
    document: "Reçete belgesi",
    documentHint: "PDF, JPG, PNG ya da WEBP; en fazla 4 MB. Belge yalnız bizde ve sizde görünür.",
    product: "Ürün adı",
    registration: "Ruhsat numarası",
    dose: "Doz (dönüm başına)",
    doseUnit: "Birim",
    water: "Su (dönüm başına, litre)",
    target: "Hedef zararlı ya da hastalık",
    phi: "Hasattan önce bekleme süresi (gün)",
    rei: "Bahçeye yeniden girme süresi (saat)",
    prescribedOn: "Reçete tarihi",
    validDays: "Geçerlilik (gün)",
    submit: "Reçeteyi gönder",
    units: { ml: "ml", l: "litre", g: "gram", kg: "kg" } as Record<string, string>,
  },
  record: {
    title: "İş kaydı",
    application: "Uygulama kaydı",
    product: "Ürün",
    amount: "Atılan ürün",
    mix: "Karışım",
    area: "Alan",
    time: "Uygulama",
    phiUntil: "Hasat bu tarihten sonra",
    reiUntil: "Bahçeye giriş bu saatten sonra",
    rental: "Kiralama kaydı",
    window: "Pencere",
    remote: "Kumandanın kullanıldığı süre",
    distance: "Gidilen yol",
    stops: "Duruşlar",
    trees: "İşlenen ağaçlar",
    treesValue: (done: number, total: number) => `${done} / ${total}`,
    skipped: "Atlanan ağaçlar",
    skipReason: {
      obstacle: "engel",
      trunk_not_found: "gövde bulunamadı",
      soil_hard: "toprak sert",
      // workability-v3 (docs/uzman-ajan-onerileri.md 14.6).
      animal: "hayvan",
    } as Record<string, string>,
  },

  // workability-v3 (§4.2): the parcel's night flags, read-only for the owner.
  night: {
    title: "Gece çalışma",
    lead: "Robotlar hava uygunsa 07.00–24.00 arası çalışır. Bu bahçe için:",
    sprayingBlocked:
      "Yanında ev, arılık ya da alçak yerleşim olduğu için gün batımından sonra ilaçlama yapılmaz.",
    irrigated: "Bahçe gece sulandığı için gün batımından sonra toprak işleme ve biçme yapılmaz.",
    change: "Değişmesi gerekiyorsa bize yazın.",
  },

  // The robot badge and its card (components/services/robot-badge.tsx).
  robot: {
    badge: (name: string) => `Otonom robot · ${name}`,
    kind: "Otonom robot",
    imageAlt: (name: string) =>
      `${name}: ağaç sıraları arasında dört tekerlekli otonom bahçe robotu, dijital ikiz çizimi`,
    imageCaption: "Temsili görsel",
    drawing: "Teknik çizim",
    newTab: "(yeni sekmede açılır)",
    capabilities: "Özellikleri",
    close: "Kapat",
  },

  // Care row of the report card, the PDF report and the expert review.
  care: {
    weedHeight: (label: string) => `Yabani ot boyu: ${label}`,
    weedHelp: "Kısa: bileğe kadar · Orta: dize kadar · Uzun: dizi aşıyor",
    ownWork: (dates: string) =>
      `Bu dönemde yabani ot biçmeyi orchadOS yaptı (${dates}). Bakım uyumu satırı kendi işimizi de içerir.`,
    expertTitle: "Bağımsızlık uyarısı",
    expertBody:
      "Değerlendirme ve imza akışı değişmez; karne ve PDF raporda bu açıklama sahibe de gösterilir.",
  },
};
