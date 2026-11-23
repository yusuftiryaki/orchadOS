// Builds the PowerPoint version of the DemoDay deck (../orchados-demoday.pptx)
// from the same content as ../index.html. Needs pptxgenjs, react-icons, react,
// react-dom and sharp on NODE_PATH, and the pptx skill's apply_theme.js:
//   NODE_PATH=<node_modules> APPLY_THEME=<skill>/scripts/apply_theme.js node build-pptx.js
const path = require("path");
const fs = require("fs");
const pptxgen = require("pptxgenjs");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const sharp = require("sharp");
const fa = require("react-icons/fa6");
const { applyTheme } = require(process.env.APPLY_THEME);

const DIR = path.resolve(__dirname, "..");
const A = (f) => path.join(DIR, "assets", f);
const OUT = path.join(DIR, "orchados-demoday.pptx");

const THEME = {
  name: "orchadOS",
  headFontFace: "Cambria",
  bodyFontFace: "Calibri",
  colors: {
    dk1: "11261F", lt1: "FFFFFF", dk2: "3D4A43", lt2: "F5F2E8",
    accent1: "2F6B3A", accent2: "A8C256", accent3: "D9922B", accent4: "1B3A2F",
    accent5: "E3EBC6", accent6: "5A665F", hlink: "2F6B3A", folHlink: "5A665F",
  },
};
const HEX = THEME.colors;

const pres = new pptxgen();
pres.layout = "LAYOUT_WIDE"; // 13.333 x 7.5 in
pres.title = "orchadOS · TechGreen DemoDay 2026";
pres.author = "orchadOS";
pres.company = "orchadOS";
pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
const C = pres.SchemeColor;
// Scheme roles: text1=dk1 (dark green), text2=dk2 (ink), background1=white,
// background2=cream, accent1 green, accent2 pistachio, accent3 amber,
// accent4 dark card, accent5 tint, accent6 muted.

const W = 13.333, M = 0.89;

function frame(name, dark) {
  pres.defineSlideMaster({
    title: name,
    background: { color: dark ? C.text1 : C.background2 },
    objects: [
      { placeholder: { options: { name: "eyebrow", type: "body", x: M, y: 0.55, w: W - 2 * M, h: 0.4, fontFace: THEME.bodyFontFace, fontSize: 14, bold: true, charSpacing: 3, color: dark ? C.accent2 : C.accent1, margin: 0, valign: "top", align: "left" }, text: "" } },
      { placeholder: { options: { name: "title", type: "title", x: M, y: 0.95, w: W - 2 * M, h: 0.95, fontFace: THEME.headFontFace, fontSize: 36, bold: true, color: dark ? C.background2 : C.text1, margin: 0, valign: "top", align: "left" }, text: "" } },
      { text: { text: "orchadOS", options: { x: M, y: 6.9, w: 3, h: 0.3, fontSize: 12, color: dark ? C.accent6 : C.accent6, margin: 0 } } },
    ],
    slideNumber: { x: W - M - 0.6, y: 6.9, w: 0.6, h: 0.3, fontSize: 12, color: C.accent6, align: "right" },
  });
}
frame("Content light", false);
frame("Content dark", true);
pres.defineSlideMaster({ title: "Cover", background: { color: C.text1 }, objects: [] });

async function icon(Comp, color) {
  const svg = renderToStaticMarkup(React.createElement(Comp, { color: "#" + color, size: 256 }));
  const buf = await sharp(Buffer.from(svg)).png().toBuffer();
  return "image/png;base64," + buf.toString("base64");
}
const b64 = (file, mime) => mime + ";base64," + fs.readFileSync(file).toString("base64");

function card(slide, x, y, w, h, dark, name) {
  slide.addShape(pres.shapes.ROUNDED_RECTANGLE, {
    x, y, w, h, rectRadius: 0.12, objectName: name,
    fill: { color: dark ? C.accent4 : C.background1 },
    line: { color: dark ? C.accent4 : "DAD6C6", width: 0.75 },
  });
}
function iconDot(slide, data, x, y, d, bg) {
  slide.addShape(pres.shapes.OVAL, { x, y, w: d, h: d, fill: { color: bg }, line: { type: "none" } });
  const p = d * 0.26;
  slide.addImage({ data, x: x + p, y: y + p, w: d - 2 * p, h: d - 2 * p });
}
const T = (slide, text, o) => slide.addText(text, { isTextBox: true, margin: 0, valign: "top", ...o });

(async () => {
  const ic = {
    eye: await icon(fa.FaEyeSlash, HEX.accent1),
    file: await icon(fa.FaFileCircleXmark, HEX.accent1),
    user: await icon(fa.FaUserSlash, HEX.accent1),
    spray: await icon(fa.FaSprayCan, HEX.accent1),
    gas: await icon(fa.FaGasPump, HEX.accent1),
    road: await icon(fa.FaRoad, HEX.accent1),
    leaf: await icon(fa.FaLeaf, HEX.dk1),
  };
  const qr = "image/png;base64," + (await sharp(A("demo-qr.svg"), { density: 300 }).png().toBuffer()).toString("base64");

  // 1 Cover --------------------------------------------------------------
  pres.addSection({ title: "Açılış" });
  let s = pres.addSlide({ masterName: "Cover", sectionTitle: "Açılış" });
  s.addImage({ path: A("dunya.jpg"), x: 7.55, y: 0.95, w: 5.4, h: 5.4, rounding: true, sizing: { type: "cover", w: 5.4, h: 5.4 }, altText: "Örnek bahçenin LiDAR nokta bulutundan 3D görünümü", objectName: "Hero" });
  T(s, "TECHGREEN DEMODAY 2026", { x: M, y: 0.55, w: 6, h: 0.4, fontSize: 14, bold: true, charSpacing: 3, color: C.accent2 });
  T(s, "orchadOS", { x: M, y: 1.75, w: 6.6, h: 1.3, fontFace: THEME.headFontFace, fontSize: 72, bold: true, color: C.background2 });
  T(s, "Meyve bahçelerinin dijital ikizi ve robotik bahçe hizmetleri", { x: M, y: 3.15, w: 6.3, h: 1.1, fontFace: THEME.headFontFace, fontSize: 26, color: C.background2 });
  T(s, "Gözden kaçan sorunları erken görün, bahçe işlerini hizmet olarak alın", { x: M, y: 4.35, w: 6.3, h: 0.8, fontSize: 17, color: "C9D8CC" });
  T(s, "Yusuf Tiryaki · Teknik lider", { x: M, y: 6.55, w: 6, h: 0.4, fontSize: 15, color: "C9D8CC" });
  s.addNotes("Merhaba, ben Yusuf Tiryaki, orchadOS’un teknik lideriyim. Ekibimizin hepsi gibi aile bahçemizde Antep fıstığı yetiştiriyorum. orchadOS meyve bahçelerinin dijital ikizini çıkarıyor: çiftçi sorunları erken görüyor, bahçe işlerini de bizden hizmet olarak alıyor. [~20 sn]");

  // 2 Sorun ----------------------------------------------------------------
  pres.addSection({ title: "Sorun ve çözüm" });
  s = pres.addSlide({ masterName: "Content light", sectionTitle: "Sorun ve çözüm" });
  s.addText("SORUN", { placeholder: "eyebrow" });
  s.addText("Yüzlerce ağaç, gözden kaçan sorunlar, bulunmayan işçi", { placeholder: "title" });
  [["Görülemiyor", "Çiftçi bile yüzlerce ağacı tek tek izleyemez. Sorun çoğu zaman yayılınca fark ediliyor.", ic.eye],
   ["Kayıtsız", "Ağacın yıllar içindeki değişimi kayıtlı değil. İlaç ve su bütün bahçeye aynı veriliyor.", ic.file],
   ["İşçi yok", "Ot biçme, toprak işleme için işçi bulmak zor ve pahalı. Uzaktaki sahip işi göremiyor bile.", ic.user]]
    .forEach(([h, p, im], k) => {
      const x = M + k * 3.95, y = 2.6, w = 3.6;
      card(s, x, y, w, 3.45, false, "Card " + h);
      iconDot(s, im, x + 0.35, y + 0.35, 0.8, C.accent5);
      T(s, h, { x: x + 0.35, y: y + 1.35, w: w - 0.7, h: 0.5, fontFace: THEME.headFontFace, fontSize: 22, bold: true, color: C.text1 });
      T(s, p, { x: x + 0.35, y: y + 1.95, w: w - 0.7, h: 1.5, fontSize: 16, color: C.text2, lineSpacingMultiple: 1.15 });
    });
  s.addNotes("Bir fıstık bahçesinde yüzlerce ağaç var; bahçenin başındaki çiftçi bile her ağaca düzenli bakamıyor. Kuruyan ağacı, zararlıyı, dip sürgününü çoğu zaman yayıldıktan sonra fark ediyoruz. Ağacın geçen yılki halinin kaydı yok; ilaç, gübre ve su bütün bahçeye aynı gidiyor. Üstüne işçi bulmak her yıl zorlaşıyor. Bahçeden uzakta yaşayan hisseli sahip ise bahçesini hiç göremiyor. [~30 sn]");

  // 3 Çözüm ----------------------------------------------------------------
  s = pres.addSlide({ masterName: "Content light", sectionTitle: "Sorun ve çözüm" });
  s.addText("ÇÖZÜM", { placeholder: "eyebrow" });
  s.addText("Bahçenin kanıtlı dijital ikizi", { placeholder: "title" });
  [["Tara", "Kitimiz bahçeyi ağaç ağaç tarar: RTK GPS, 360° kamera, LiDAR. Bugün ekibimiz taşır; düzenli ziyaretleri MARABA-I otonom yapacak."],
   ["Değerlendir", "Yapay zekâ ön değerlendirir, ziraat mühendisi onaylar ve imzalar."],
   ["Gör", "Çiftçi karneyi, sağlık haritasını, bahçe gezisini ve 3D bahçesini telefonundan açar."]]
    .forEach(([h, p], k) => {
      const x = M + k * 3.95, y = 2.45, w = 3.6;
      card(s, x, y, w, 3.6, false, "Step " + (k + 1));
      T(s, String(k + 1), { x: x + 0.35, y: y + 0.3, w: 1, h: 0.9, fontFace: THEME.headFontFace, fontSize: 48, bold: true, color: C.accent1 });
      T(s, h, { x: x + 0.35, y: y + 1.35, w: w - 0.7, h: 0.5, fontFace: THEME.headFontFace, fontSize: 22, bold: true, color: C.text1 });
      T(s, p, { x: x + 0.35, y: y + 1.95, w: w - 0.7, h: 1.5, fontSize: 16, color: C.text2, lineSpacingMultiple: 1.15 });
      if (k < 2) T(s, "→", { x: x + w + 0.02, y: y + 1.5, w: 0.33, h: 0.5, fontSize: 24, bold: true, color: C.accent1, align: "center" });
    });
  s.addNotes("Çözümümüz üç adım. Kendi geliştirdiğimiz kit bahçeyi ağaç ağaç tarıyor: RTK GPS, 360 derece kamera ve LiDAR. İlk sezon kiti ekibimiz taşıyor; düzenli ziyaretleri robotumuz MARABA-I otonom yapacak. Yapay zekâ ön değerlendiriyor; son kararı ve imzayı ziraat mühendisi veriyor. Çiftçi de uzaktaki sahip de sonucu telefonundan görüyor. Göstereyim. [~20 sn]");

  // 4 Ürün: video ------------------------------------------------------------
  pres.addSection({ title: "Ürün" });
  s = pres.addSlide({ masterName: "Content dark", sectionTitle: "Ürün" });
  s.addText("ÜRÜN · CANLI PORTAL, ÖRNEK BAHÇE", { placeholder: "eyebrow" });
  s.addText("Çiftçinin telefonunda gördüğü", { placeholder: "title" });
  s.addMedia({ type: "video", path: A("portal-turu.mp4"), x: M, y: 1.75, w: 8.62, h: 4.85, cover: b64(A("portal-turu-poster.jpg"), "image/jpeg"), objectName: "Portal tour video" });
  const chapters = ["Parsel karnesi", "Sağlık haritası", "360° bahçe gezisi", "Aynı nokta, başka denetim", "3D bahçe (LiDAR)", "Kış iskeleti ve budama", "Ağaç karnesi ve hash kanıtı", "Hizmetin öncesi ve sonrası"];
  T(s, chapters.flatMap((c, k) => [
      { text: `${k + 1}   `, options: { bold: true, color: C.accent2 } },
      { text: c, options: { color: C.background2, breakLine: k < chapters.length - 1 } }]),
    { x: 9.85, y: 1.85, w: 2.75, h: 4.6, fontSize: 15, paraSpaceAfter: 9, objectName: "Chapters" });
  T(s, "Sentetik örnek bahçe · 52 sn · videoyu başlatmak için tıklayın", { x: M, y: 6.62, w: 8.6, h: 0.3, fontSize: 11, color: "9DB3A3" });
  s.addNotes("[Videoya tıkla, 52 sn] Bu ürünün kendisi, örnek bir bahçe üzerinde. Bahçenin karnesi ve sağlık haritası sorunlu köşeleri gösteriyor. 360 derece gezide bahçede yürüyorsunuz; aynı noktayı yazın ve kışın, yıllar içinde karşılaştırabiliyorsunuz. Tek tıkla LiDAR taramasından çıkan 3D bahçeye geçiyoruz: her ağacın boyu ve taç çapı ölçülü. Kışın dal iskeletini görüyoruz, budanan dallar kırmızı. Her fotoğrafın sonradan değişmediği doğrulanabiliyor; yaptığımız işin öncesi ve sonrası da öyle.");

  // 5 LiDAR -------------------------------------------------------------------
  s = pres.addSlide({ masterName: "Content dark", sectionTitle: "Ürün" });
  s.addText("YENİ · LİDAR ÖLÇÜMLERİ", { placeholder: "eyebrow" });
  s.addText("Ağacın boyu, tacı ve budaması ölçülüyor", { placeholder: "title" });
  [["dunya.jpg", "Yaz taraması", " · her ağacın boyu, taç çapı ve hacmi otomatik", "Örnek bahçenin LiDAR bulutundan 3D görünümü; her ağacın kodu ve boyu"],
   ["dunya-budama.jpg", "Kış taraması", " · dal iskeleti; kırmızı: budanan dallar, 161 kesim", "Kış taramasında dal iskeleti; budanan dallar kırmızı"]]
    .forEach(([f, b, t, alt], k) => {
      const x = M + k * 5.95, w = 5.6, h = 3.55;
      s.addImage({ path: A(f), x, y: 2.05, w, h, sizing: { type: "cover", w, h }, altText: alt, objectName: b });
      T(s, [{ text: b, options: { bold: true, color: C.background2 } }, { text: t, options: { color: "C9D8CC" } }], { x, y: 5.75, w, h: 0.6, fontSize: 15 });
    });
  T(s, "Yazılım hazır, sentetik bahçede doğrulandı · gerçek tarama Aralık 2026’da", { x: M, y: 6.45, w: 11, h: 0.3, fontSize: 11, color: "9DB3A3" });
  s.addNotes("Bu en yeni parçamız. LiDAR bulutundan her ağacın boyunu, taç çapını ve hacmini otomatik ölçüyoruz. Kış taramasında dalları çıkarıyor, iki tarama arasında hangi dalın budandığını buluyoruz; bu örnek bahçede 161 kesim. Budamanın yapılıp yapılmadığı artık bir iddia değil, bir ölçüm. [~25 sn]");

  // 6 Hizmet -----------------------------------------------------------------
  s = pres.addSlide({ masterName: "Content light", sectionTitle: "Ürün" });
  s.addText("HİZMET", { placeholder: "eyebrow" });
  s.addText("İzlemenin üstüne iş: gördüğümüzü yapıyoruz", { placeholder: "title" });
  s.addImage({ path: A("once-sonra.jpg"), x: M, y: 2.05, w: 5.3, h: 4.31, altText: "Ot biçme işinin öncesi ve sonrası fotoğrafları, bütünlük özetleriyle", objectName: "Before after" });
  [["Gör", "Ziyarette otun uzadığı kayda geçer"], ["Öner", "Mevsiminde, fiyatıyla teklif gider"], ["Yap", "Önce ekibimiz, sonra MARABA-I biçer"], ["Kanıtla", "Öncesi ve sonrası dijital ikizde"]]
    .forEach(([h, p], k) => {
      const x = 6.65, y = 2.05 + k * 0.72, w = 5.8;
      card(s, x, y, w, 0.58, false, "Flow " + h);
      T(s, [{ text: h, options: { fontFace: THEME.headFontFace, bold: true, color: C.accent1 } }], { x: x + 0.25, y: y + 0.13, w: 1.3, h: 0.35, fontSize: 17 });
      T(s, p, { x: x + 1.6, y: y + 0.13, w: w - 1.8, h: 0.35, fontSize: 16, color: C.text2 });
    });
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: 6.65, y: 5.05, w: 5.8, h: 1.3, rectRadius: 0.1, fill: { color: C.accent5 }, line: { type: "none" }, objectName: "Callout" });
  T(s, "Çiftçi rapor için değil, iş için ödüyor. İlk hizmet: yabani ot biçme, 2027 baharı.", { x: 6.9, y: 5.25, w: 5.3, h: 0.95, fontSize: 17, bold: true, color: C.text1, valign: "middle" });
  s.addNotes("Saha görüşmelerinden öğrendik: çiftçi rapor için değil, iş için ödüyor. O yüzden gördüğümüz işi yapıyoruz. Ziyarette otun uzadığı kayda geçiyor, mevsiminde fiyatıyla teklif gidiyor; önce ekibimiz, sonra robotumuz biçiyor. Öncesi ve sonrası fotoğrafla kanıtlanıyor, uzaktaki sahip görmeden ödemiyor. İlk hizmet yabani ot biçme, 2027 baharında. [~30 sn]");

  // 7 Fark -----------------------------------------------------------------
  pres.addSection({ title: "Fark ve etki" });
  s = pres.addSlide({ masterName: "Content light", sectionTitle: "Fark ve etki" });
  s.addText("FARK", { placeholder: "eyebrow" });
  s.addText("Ağaç ağaç, tekrarlanan, kanıtlı", { placeholder: "title" });
  const hd = (t) => ({ text: t, options: { bold: true, fontSize: 13, color: C.accent6, charSpacing: 1 } });
  const us = (t) => ({ text: t, options: { bold: true, color: C.text1, fill: { color: C.accent5 } } });
  s.addTable([
    [hd(""), hd("ÖLÇEK"), hd("KAYIT"), hd("İŞİ DE YAPAR")],
    ["Uydu, drone", "Parsel, tepeden", "Görüntü", "Hayır"],
    ["Danışman ziyareti", "Göz kararı", "Yok", "Hayır"],
    ["Çiftçi ve işçi", "Göz kararı", "Yok", "İşçi bulunursa"],
    [us("orchadOS"), us("Her ağaç, yakından, 3D"), us("Kanıt zinciri"), us("Evet, robotla")],
  ], { x: M, y: 2.2, w: W - 2 * M, colW: [3.2, 2.85, 2.85, 2.65], fontSize: 17, color: C.text2, rowH: 0.7, valign: "middle",
       border: { type: "solid", pt: 0.75, color: "DAD6C6" }, margin: [0, 0.15, 0, 0.15], objectName: "Comparison" });
  s.addNotes("Uydu ve drone bahçeye tepeden bakıyor; gövdeyi, dip sürgününü, dalı göremiyor. Danışman ziyareti kayıt bırakmıyor. Biz her ağacı yakından ve üç boyutlu, her ziyarette yeniden görüyoruz; uzman onaylıyor, kanıt saklanıyor ve gördüğümüz işi yapıyoruz. [~20 sn]");

  // 8 Karbon, ilaç, masraf -----------------------------------------------------
  s = pres.addSlide({ masterName: "Content light", sectionTitle: "Fark ve etki" });
  s.addText("YEŞİL ETKİ", { placeholder: "eyebrow" });
  s.addText("Daha az ilaç, daha az yakıt, daha az masraf", { placeholder: "title" });
  [[ic.spray, "%46–68", "daha az ilaç: ağaca göre ayarlı püskürtme denemelerinde",
    "Takvime göre bütün bahçeye; Türkiye’de yılda ~58 bin ton bitki koruma ürünü", "Sorunlu ağaç ve bölge haritada; ilaç yalnız oraya"],
   [ic.gas, "2,7 kg CO₂", "her litre dizelden",
    "Ot biçme ve toprak işleme dizel traktörle", "MARABA-I elektrikli; bataryası güneşle şarj"],
   [ic.road, "0 km", "uzmanın bahçeye yolu",
    "Danışman her ziyarette bahçeye gider; uzaktaki sahip yol yapar", "Uzman görüntüden bakar; saha ekibi bahçeyle aynı köyde"]]
    .forEach(([im, stat, lab, now, us2], k) => {
      const x = M + k * 3.95, y = 2.05, w = 3.6, h = 3.65;
      card(s, x, y, w, h, false, "Impact " + (k + 1));
      iconDot(s, im, x + 0.3, y + 0.3, 0.62, C.accent5);
      T(s, stat, { x: x + 1.05, y: y + 0.28, w: w - 1.25, h: 0.7, fontFace: THEME.headFontFace, fontSize: 30, bold: true, color: C.accent1, valign: "middle" });
      T(s, lab, { x: x + 0.3, y: y + 1.05, w: w - 0.6, h: 0.6, fontSize: 13, color: C.accent6 });
      T(s, [{ text: "Bugün  ", options: { bold: true, color: C.accent3 } }, { text: now, options: { color: C.text2 } }], { x: x + 0.3, y: y + 1.7, w: w - 0.6, h: 0.9, fontSize: 14 });
      T(s, [{ text: "orchadOS  ", options: { bold: true, color: C.accent1 } }, { text: us2, options: { color: C.text1 } }], { x: x + 0.3, y: y + 2.65, w: w - 0.6, h: 0.9, fontSize: 14 });
    });
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: M, y: 5.88, w: W - 2 * M, h: 0.62, rectRadius: 0.1, fill: { color: C.accent5 }, line: { type: "none" }, objectName: "Impact callout" });
  iconDot(s, ic.leaf, M + 0.15, 5.95, 0.48, C.accent2);
  T(s, "Daha az ilaç, yakıt ve yol: çiftçiye daha az masraf, bahçeye daha az karbon. Tarım, Türkiye’nin sera gazı salımının %12’si.", { x: M + 0.8, y: 5.98, w: 10.6, h: 0.42, fontSize: 15, bold: true, color: C.text1, valign: "middle" });
  T(s, "Kaynak: USDA ARS (ağaca göre ayarlı püskürtücü denemeleri) · T.C. Tarım ve Orman Bakanlığı BKÜ istatistikleri 2023 · TÜİK Sera Gazı 2023 · DEFRA dizel faktörü · orchadOS’un etkisi pilotta ölçülecek", { x: M, y: 6.58, w: 11.2, h: 0.3, fontSize: 10, color: C.accent6 });
  s.addNotes("Bugünkü yöntemlerin bir bedeli var. İlaç takvime göre bütün bahçeye atılıyor; Türkiye’de yılda yaklaşık 58 bin ton. Sorunlu ağaç belli olunca ilaç yalnız oraya gidiyor; ağaca göre ayarlı püskürtme denemelerinde ilaç yarı yarıya azalmış. Ot biçme ve toprak işleme dizel traktörle; her litre dizel yaklaşık 2,7 kilo karbondioksit. Robotumuz elektrikli ve güneşle şarj oluyor. Uzman da bahçeye gitmeden bakıyor. Daha az ilaç, yakıt ve yol, çiftçi için daha az masraf demek. [~30 sn]");

  // 9 Pazar ve gelir -----------------------------------------------------------
  pres.addSection({ title: "İş" });
  s = pres.addSlide({ masterName: "Content light", sectionTitle: "İş" });
  s.addText("PAZAR VE GELİR", { placeholder: "eyebrow" });
  s.addText("38 milyon dekar meyve bahçesi", { placeholder: "title" });
  [["38 M da", "Türkiye’de meyve alanı", 2.9], ["4,2 M da", "Antep fıstığı: ilk pazar, Gaziantep", 2.9]].forEach(([st, lab, w], k) => {
    const x = M + k * 3.2, y = 1.95;
    card(s, x, y, w, 1.6, false, "Stat " + st);
    T(s, st, { x: x + 0.3, y: y + 0.2, w: w - 0.5, h: 0.75, fontFace: THEME.headFontFace, fontSize: 36, bold: true, color: C.accent1 });
    T(s, lab, { x: x + 0.3, y: y + 1.0, w: w - 0.5, h: 0.5, fontSize: 14, color: C.text2 });
  });
  card(s, M + 6.4, 1.95, W - 2 * M - 6.4, 1.6, false, "Revenue");
  T(s, "2 gelir", { x: M + 6.7, y: 2.15, w: 4, h: 0.5, fontFace: THEME.headFontFace, fontSize: 20, bold: true, color: C.text1 });
  T(s, [{ text: "Dönüm başına yıllık izleme aboneliği", options: { bullet: true, breakLine: true } }, { text: "İş başına bahçe hizmeti (ot biçme, toprak işleme)", options: { bullet: true } }],
    { x: M + 6.7, y: 2.65, w: 4.9, h: 0.8, fontSize: 14, color: C.text2, paraSpaceAfter: 4 });
  T(s, "İZLEME İÇİN DÖNÜM BAŞINA YILLIK FİYAT (TL, KDV HARİÇ)", { x: M, y: 3.9, w: 9, h: 0.3, fontSize: 13, bold: true, charSpacing: 1, color: C.accent6 });
  const bx = M, bw = W - 2 * M, by = 4.95, pos = (v) => bx + bw * v / 1800;
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: bx, y: by, w: bw, h: 0.2, rectRadius: 0.1, fill: { color: "E3DDCB" }, line: { type: "none" }, objectName: "Price band" });
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: pos(416), y: by - 0.1, w: pos(1008) - pos(416), h: 0.4, rectRadius: 0.1, fill: { color: C.accent1 }, line: { type: "none" }, objectName: "orchadOS band" });
  [[45, "35–55", "Uydu takibi", "left"], [1760, "1.760", "Mühendis ziyareti", "right"]].forEach(([v, val, lab, al]) => {
    const x = pos(v);
    s.addShape(pres.shapes.LINE, { x, y: by - 0.15, w: 0, h: 0.5, line: { color: C.text1, width: 2.5 } });
    const bxX = al === "left" ? x - 0.02 : x - 2.5;
    T(s, val, { x: bxX, y: by - 0.6, w: 2.5, h: 0.4, fontFace: THEME.headFontFace, fontSize: 18, bold: true, color: C.text1, align: al });
    T(s, lab, { x: bxX, y: by + 0.42, w: 2.5, h: 0.3, fontSize: 13, color: C.accent6, align: al });
  });
  const mid = (pos(416) + pos(1008)) / 2;
  T(s, [{ text: "orchadOS paketleri", options: { color: C.accent1, breakLine: true } }, { text: "416 – 720 – 1.008", options: { fontFace: THEME.headFontFace, bold: true, fontSize: 18, color: C.text1 } }],
    { x: mid - 1.6, y: by + 0.42, w: 3.2, h: 0.75, fontSize: 13, align: "center" });
  T(s, "Kaynak: TÜİK 2024 · TEPGE 2024 · Agrovech · ZMO 2026 tarifesi (20 da, 4 ziyaret) · orchadOS lansman fiyat listesi", { x: M, y: 6.58, w: 11, h: 0.3, fontSize: 10, color: C.accent6 });
  s.addNotes("Türkiye’de 38 milyon dekar meyve bahçesi var; ilk pazarımız 4,2 milyon dekarlık Antep fıstığı. Bugün izleme için iki uç var: dönüm başına yılda 35 liralık uydu takibi ya da 1.760 lirayı bulan mühendis ziyareti. Paketlerimiz arada: dönüm başına yılda 416 ile 1.008 lira. İkinci gelirimiz iş başına bahçe hizmeti. Yöntem türe bağlı değil; sırada narenciye ve zeytin. [~30 sn]");

  // 10 Yol haritası ---------------------------------------------------------
  s = pres.addSlide({ masterName: "Content dark", sectionTitle: "İş" });
  s.addText("YOL HARİTASI VE ÖLÇEK", { placeholder: "eyebrow" });
  s.addText("Düzenli ziyaretleri robot yapacak", { placeholder: "title" });
  s.addImage({ path: A("maraba-dijital-ikiz.jpg"), x: M, y: 2.05, w: 5.6, h: 3.7, sizing: { type: "cover", w: 5.6, h: 3.7 }, altText: "Temsili görsel: MARABA-I robotu bahçe koridorunda, ağaçların dijital ikiziyle", objectName: "MARABA-I" });
  const tl = [["EKİM–KASIM 2026", "Platform yazılımı hazır; kit parçaları alındı", true], ["ARALIK 2026", "İlk saha taraması, ekiple, aile bahçemizde", false],
    ["MART 2027", "İlk kış raporları; ot biçme sezonu", false], ["2027", "MARABA-I saha denemeleri, robotla ilk taramalar", false],
    ["SONRA", "Ziyaretler otonom: bir operatör, 2–4 robot", false]];
  tl.forEach(([d, p, done], k) => {
    const x = 6.95, y = 2.05 + k * 0.74;
    s.addShape(pres.shapes.OVAL, { x, y: y + 0.06, w: 0.26, h: 0.26, fill: { color: done ? C.accent2 : C.accent3 }, line: { type: "none" } });
    if (k < tl.length - 1) s.addShape(pres.shapes.LINE, { x: x + 0.13, y: y + 0.34, w: 0, h: 0.46, line: { color: "4E6B5C", width: 1.5 } });
    T(s, d, { x: x + 0.45, y, w: 4.9, h: 0.28, fontSize: 12, bold: true, charSpacing: 1, color: done ? C.accent2 : "E9B25E" });
    T(s, p, { x: x + 0.45, y: y + 0.27, w: 4.9, h: 0.36, fontSize: 15, color: C.background2 });
  });
  T(s, "Temsili görsel · Kit robota fişle takılır: aynı tarama, aynı veri · otonomi simülasyonda doğrulandı", { x: M, y: 5.9, w: 11, h: 0.3, fontSize: 11, color: "9DB3A3" });
  s.addNotes("Platform yazılımı hazır; tarama kitimizin parçaları geldi. Aralıkta ilk saha taramasını ekibimizle aile bahçemizde yapıyoruz, martta ilk raporları teslim ediyoruz. Büyüdükçe darboğaz saha ekibi olur; bu yüzden kiti baştan robota takılacak şekilde tasarladık. Kit robotumuz MARABA-I’ye fişle takılıyor, robot kendini ayarlıyor ve düzenli ziyaretleri otonom yapıyor; veri ve rapor aynı. Otonomisi simülasyonda doğrulandı, 2027’de sahada. Bir operatör iki ila dört robotu izleyecek. [~30 sn]");

  // 11 Ekip ve talep ----------------------------------------------------------
  s = pres.addSlide({ masterName: "Content dark", sectionTitle: "İş" });
  s.addText("EKİP VE TALEP", { placeholder: "eyebrow" });
  s.addText("Antalya’dan büyümek istiyoruz", { placeholder: "title" });
  [["Furkan Özer", "Kurucu, iş ve ürün", "Muğla Sıtkı Koçman Üniv., İşletme"], ["Yusuf Tiryaki", "Teknik lider", "İTÜ Bilgisayar Müh. · 20 yıl yazılım"], ["Berkay Aslan", "Makine öğrenmesi, donanım", "Dokuz Eylül Üniv., Kimya Müh."]]
    .forEach(([n, r, e], k) => {
      const x = M + k * 2.83, y = 2.05, w = 2.65;
      card(s, x, y, w, 1.75, true, "Team " + n);
      T(s, n, { x: x + 0.25, y: y + 0.22, w: w - 0.4, h: 0.4, fontFace: THEME.headFontFace, fontSize: 17, bold: true, color: C.background2 });
      T(s, [{ text: r, options: { bold: true, color: C.background2, breakLine: true } }, { text: e, options: { color: "C9D8CC" } }], { x: x + 0.25, y: y + 0.7, w: w - 0.4, h: 0.95, fontSize: 12.5 });
    });
  T(s, "Üçümüz de aile işletmesinde Antep fıstığı yetiştiriyoruz · gönüllü ziraat mühendisi uzman ağı", { x: M, y: 3.98, w: 8.3, h: 0.35, fontSize: 13, color: "C9D8CC" });
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: M, y: 4.5, w: 8.3, h: 1.05, rectRadius: 0.1, fill: { color: C.accent2 }, line: { type: "none" }, objectName: "Ask" });
  T(s, "Arıyoruz: tohum yatırım · Tarım Teknokenti’nde yer · narenciye pilot ortakları", { x: M + 0.3, y: 4.62, w: 7.7, h: 0.8, fontSize: 17, bold: true, color: C.text1, valign: "middle" });
  T(s, "Teşekkürler", { x: M, y: 5.95, w: 6, h: 0.6, fontFace: THEME.headFontFace, fontSize: 26, bold: true, color: C.background2 });
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: 9.75, y: 2.05, w: 2.7, h: 3.5, rectRadius: 0.12, fill: { color: C.background2 }, line: { type: "none" }, objectName: "QR card" });
  s.addImage({ data: qr, x: 10.05, y: 2.25, w: 2.1, h: 2.1, altText: "Demo turunun QR kodu: orchados-demo.vercel.app", objectName: "QR" });
  T(s, [{ text: "Demoyu şimdi deneyin", options: { bold: true, breakLine: true } }, { text: "orchados-demo.vercel.app" }], { x: 9.8, y: 4.5, w: 2.6, h: 0.8, fontSize: 13, color: C.text1, align: "center" });
  s.addNotes("Ekibimiz üç kişi: Furkan iş ve ürün geliştirmede, ben teknik tarafta, Berkay makine öğrenmesi ve donanımda; yanımızda gönüllü ziraat mühendisleri var. Sizden üç şey istiyoruz: saha ekibini büyütmek ve robotu sahaya çıkarmak için tohum yatırım, Tarım Teknokenti’nde bir yer ve Antalya’da narenciye pilotu için ortaklar. Demoyu şimdi telefonunuzdan deneyebilirsiniz. Teşekkürler. [~35 sn]");

  // 12 Yedek ------------------------------------------------------------------
  pres.addSection({ title: "Yedek" });
  s = pres.addSlide({ masterName: "Content light", sectionTitle: "Yedek" });
  s.addText("YEDEK · TARAMA KİTİ", { placeholder: "eyebrow" });
  s.addText("Tarama kiti", { placeholder: "title" });
  s.addImage({ path: path.join(DIR, "drive", "tarama-kiti-semasi.png"), x: (W - 8.6) / 2, y: 1.75, w: 8.6, h: 5.12, altText: "Tarama kiti şeması: sensör yükseklikleri ve bağlantılar", objectName: "Kit diagram" });
  s.addNotes("Yedek slayt, yalnız soru gelirse: kit, direk, sensör yükseklikleri ve bağlantılar. Parçalar alındı, Pi kuruldu; montaj ve ilk saha taraması Aralık’ta.");

  // 13 Yedek: MARABA-I simülasyonu ------------------------------------------
  s = pres.addSlide({ masterName: "Content light", sectionTitle: "Yedek" });
  s.addText("YEDEK · MARABA-I SİMÜLASYONU", { placeholder: "eyebrow" });
  s.addText("Kit takılı robot bahçeyi kendi tarıyor", { placeholder: "title" });
  s.addMedia({ type: "video", path: A("maraba-sim.mp4"), x: M, y: 1.85, w: 7.9, h: 4.44, cover: b64(A("maraba-sim-poster.jpg"), "image/jpeg"), objectName: "MARABA-I simulation video" });
  [["15 / 15 ağaç", "dört yönden görüldü"], ["20 koridor", "gövdelere sıfır temas"], ["RTK fixed", "konum kitin alıcısından, ±1 cm"], ["Tek tık", "operatör görevi robotun arayüzünden başlatır"]]
    .forEach(([h, p], k) => {
      const x = 9.1, y = 1.85 + k * 1.14, w = W - M - 9.1;
      card(s, x, y, w, 1.0, false, "Sim fact " + (k + 1));
      T(s, h, { x: x + 0.25, y: y + 0.14, w: w - 0.4, h: 0.38, fontFace: THEME.headFontFace, fontSize: 17, bold: true, color: C.accent1 });
      T(s, p, { x: x + 0.25, y: y + 0.52, w: w - 0.4, h: 0.4, fontSize: 13, color: C.text2 });
    });
  T(s, "Simülasyon · robotun kendi yazılımı ve web arayüzü · 24× hızlı · saha denemeleri 2027 · videoyu başlatmak için tıklayın", { x: M, y: 6.4, w: 11, h: 0.3, fontSize: 11, color: C.accent6 });
  s.addNotes("Yedek slayt, robot sorulursa. Bu, robotun kendi yazılımı simülasyonda: orchadOS kiti takılı, RTK sabit. Operatör görevi arayüzden başlatıyor; robot 15 ağaçlık bahçede 20 koridoru kendisi geziyor, her ağacı dört yönden görüyor ve hiçbir gövdeye değmiyor. Gerçek sürede 13 dakika, burada 24 kat hızlı. Saha denemeleri 2027’de.");

  // 14 Yedek: finansal öngörü ------------------------------------------------
  s = pres.addSlide({ masterName: "Content light", sectionTitle: "Yedek" });
  s.addText("YEDEK · FİNANSAL ÖNGÖRÜ", { placeholder: "eyebrow" });
  s.addText("Başa baş ~10 bin dönümde, 4. yılda", { placeholder: "title" });
  const fin = (t) => ({ text: t, options: { bold: true, color: C.text1, fill: { color: C.accent5 } } });
  s.addTable([
    [hd("YIL"), hd("BAHÇE"), hd("DÖNÜM"), hd("GELİR"), hd("FAALİYET SONUCU")],
    ["1 · 2027", "20", "400", "0,4 M ₺", "−1,1 M ₺"],
    ["3 · 2029", "150", "3.000", "2,7 M ₺", "−1,3 M ₺"],
    [fin("4 · 2030"), fin("500"), fin("10.000"), fin("9,3 M ₺"), fin("+0,45 M ₺")],
    ["5 · 2031", "1.000", "20.000", "17,4 M ₺", "+2,8 M ₺"],
  ], { x: M, y: 2.0, w: W - 2 * M, colW: [2.2, 2.0, 2.2, 2.55, 2.6], fontSize: 17, color: C.text2, rowH: 0.62, valign: "middle",
       border: { type: "solid", pt: 0.75, color: "DAD6C6" }, margin: [0, 0.15, 0, 0.15], objectName: "Projection" });
  T(s, [{ text: "Standart paket, 20 dönüm: yılda 14.400 ₺; saha, uzman ve ödemeden sonra " }, { text: "%38 katkı payı", options: { bold: true } }, { text: ". Robotla ziyaret maliyeti yarıya inerse başa baş ~9 bin dönüme iner." }],
    { x: M, y: 5.35, w: W - 2 * M, h: 0.7, fontSize: 15, color: C.text1 });
  T(s, "Tahmin · sabit fiyatlar, KDV hariç · ot biçme geliri ve robot tasarrufu hariç · 5. yıl aynı varsayımlarla uzatıldı · kaynak: orchadOS finansal planı", { x: M, y: 6.58, w: 11, h: 0.3, fontSize: 10, color: C.accent6 });
  s.addNotes("Yedek slayt, yalnız finansal soru gelirse. Başa baş: yaklaşık 10 bin dönüm, 500 bahçe, dördüncü yıl. Yalnız yenileyen müşterilerle sabit giderleri karşılamak ~14 bin dönüm. Bahçe başına katkı payı %38; asıl maliyet saha emeği, robot bunu düşürüyor. Ayrıntı soru-cevap.md, Finansal öngörü.");

  await pres.writeFile({ fileName: OUT });
  await applyTheme(OUT, THEME);
  console.log("wrote", OUT);
})().catch((e) => { console.error(e); process.exit(1); });
