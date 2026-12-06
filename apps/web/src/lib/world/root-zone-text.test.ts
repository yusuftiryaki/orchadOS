import { describe, expect, it } from "vitest";
import { t } from "@/lib/i18n";
import { rootZone, type Irrigation, type RootZone } from "./root-zone";
import {
  practicalExtra,
  practicalNote,
  practicalNoteText,
  rootstockSentence,
  rootZoneDetail,
  rootZoneExplanation,
  type RootZoneSite,
} from "./root-zone-text";

const rz = t.tree3d.rootZone;

const drawn = (z: RootZone) => {
  if (z.kind !== "zone") throw new Error("no zone");
  return z;
};

const site = (
  irrigation: Irrigation,
  treeSpecies: string | null,
  parcelSpecies: string | null,
): RootZoneSite => ({ irrigation, treeSpecies, parcelSpecies });

// docs/uzman-ajan-onerileri.md 13.13.8, the list at its end.
const PISTACHIO_EXPLANATION =
  "Bu şekil bir çizimdir, ölçüm değildir. Fıstık ağaçlarında köklerin genelde nerede yoğunlaştığını gösterir; bu ağacın kökleri ölçülmedi. Şeklin büyüklüğü yalnız ağacın taç genişliğinden ve bahçenizin sulu ya da kıraç oluşundan çizildi. Gerçek kökler toprağın derinliğine, taşa, anaca ve sulamaya göre bundan çok farklı olabilir; daha derine de, daha sığa da gidebilir.";
const SOIL =
  "Toprak da görseldir: toprağınızın derinliği ve katmanları ölçülmedi. Yalnız üstteki zemin yüzeyi taramada ölçüldü.";
const CLOSING =
  "Ne ve ne kadar verileceğine bir ziraat mühendisine ya da ilçe tarım müdürlüğüne danışın.";

describe("rootZoneDetail", () => {
  const base = { irrigation: "irrigated" as const, generalClass: null };
  it("names the other scan's day for a crown diameter from it", () => {
    const z = drawn(
      rootZone({ ...base, crownDiameterM: 4, treeHeightM: null, crownFromVisitDate: "2025-08-01" }),
    );
    expect(rootZoneDetail(z)).toMatch(
      /^root-zone-v2 · Antep fıstığı · taç ölçüsü .+ taramasından$/,
    );
  });

  it("a height from another visit says only that it was drawn from the height", () => {
    const z = drawn(
      rootZone({ ...base, crownDiameterM: null, treeHeightM: 4, crownFromVisitDate: "2025-08-01" }),
    );
    expect(rootZoneDetail(z)).toBe(
      "root-zone-v2 · Antep fıstığı · taç ölçüsü yok, ağacın boyundan çizildi",
    );
  });

  it("adds the unknown irrigation last", () => {
    const z = drawn(
      rootZone({
        crownDiameterM: null,
        treeHeightM: 4,
        irrigation: "unknown",
        generalClass: null,
        crownFromVisitDate: null,
        species: "limon",
      }),
    );
    expect(rootZoneDetail(z)).toBe(
      "root-zone-v2 · Limon · taç ölçüsü yok, ağacın boyundan çizildi · sulama bilinmiyor",
    );
  });

  it.each([
    ["antep_fistigi", "root-zone-v2 · Antep fıstığı"],
    ["zeytin", "root-zone-v2 · Zeytin"],
    ["mandalina", "root-zone-v2 · Mandalina"],
    ["portakal", "root-zone-v2 · Portakal"],
    ["limon", "root-zone-v2 · Limon"],
    ["greyfurt", "root-zone-v2 · Greyfurt"],
    ["nar", "root-zone-v2 · Nar"],
    ["incir", "root-zone-v2 · İncir"],
    ["kayisi", "root-zone-v2 · Kayısı"],
    ["kiraz", "root-zone-v2 · Kiraz"],
    ["elma", "root-zone-v2 · Elma"],
    ["ceviz", "root-zone-v2 · Ceviz"],
    ["badem", "root-zone-v2 · Badem"],
    ["diger", "root-zone-v2 · genel meyve ağacı"],
    ["erik", "root-zone-v2 · genel meyve ağacı"],
  ])("labels %s as %s", (species, label) => {
    const z = drawn(
      rootZone({
        crownDiameterM: 4,
        treeHeightM: null,
        irrigation: "rainfed",
        generalClass: null,
        crownFromVisitDate: null,
        species,
      }),
    );
    expect(rootZoneDetail(z)).toBe(label);
  });
});

describe("rootZoneExplanation", () => {
  it("keeps the pistachio text unchanged", () => {
    expect(rootZoneExplanation("antep_fistigi")).toEqual([PISTACHIO_EXPLANATION, SOIL]);
  });

  it("names the species in the shared text, with the species' rootstock sentence", () => {
    const species = (name: string) =>
      PISTACHIO_EXPLANATION.replace("Fıstık ağaçlarında", `${name} ağaçlarında`);
    const plain = (code: Parameters<typeof rootZoneExplanation>[0], name: string) =>
      expect(rootZoneExplanation(code)).toEqual([species(name), SOIL]);
    plain("zeytin", "Zeytin");
    plain("nar", "Nar");
    plain("incir", "İncir");
    for (const [code, name] of [
      ["mandalina", "Mandalina"],
      ["portakal", "Portakal"],
      ["limon", "Limon"],
      ["greyfurt", "Greyfurt"],
    ] as const) {
      expect(rootZoneExplanation(code)[0]).toBe(
        `${species(name)} Bu türde kökün derinliği ve genişliği ağacın anacına göre çok değişir; çizim yaygın kullanılan bir anaca göredir.`,
      );
    }
    for (const [code, name] of [
      ["elma", "Elma"],
      ["kiraz", "Kiraz"],
    ] as const) {
      expect(rootZoneExplanation(code)[0]).toBe(
        `${species(name)} Bu türde kökün derinliği ve genişliği ağacın anacına göre çok değişir; çizim yaygın kullanılan bir anaca göredir (bodur anaçta kökler çok daha sığ ve dardır).`,
      );
    }
    for (const [code, name] of [
      ["ceviz", "Ceviz"],
      ["badem", "Badem"],
      ["kayisi", "Kayısı"],
    ] as const) {
      expect(rootZoneExplanation(code)[0]).toBe(
        `${species(name)} Ağaç aşılıysa kökün derinliği ve genişliği anaca göre çok değişir.`,
      );
    }
  });

  it("the generic row has its own text and no rootstock sentence", () => {
    expect(rootZoneExplanation("diger")).toEqual([
      "Bu şekil bir çizimdir, ölçüm değildir. Bu ağacın türü bilinmediği ya da listemizde olmadığı için genel bir meyve ağacı çizimi kullanıldı: meyve ağaçlarında köklerin genelde nerede yoğunlaştığını gösterir; bu ağacın kökleri ölçülmedi. Şeklin büyüklüğü yalnız ağacın taç genişliğinden ve bahçenizin sulu ya da kıraç oluşundan çizildi. Gerçek kökler türe, toprağın derinliğine, taşa, anaca ve sulamaya göre bundan çok farklı olabilir; daha derine de, daha sığa da gidebilir.",
      SOIL,
    ]);
    for (const code of ["antep_fistigi", "zeytin", "nar", "incir", "diger"] as const)
      expect(rootstockSentence(code)).toBeNull();
  });
});

describe("practicalNote", () => {
  it("pistachio: v1's notes with the 13.13.8 changes", () => {
    expect(practicalNoteText(practicalNote(site("rainfed", null, null)))).toBe(
      `Genel bilgi: Fıstıkta suyu ve besini alan ince köklerin çoğu toprağın üst yarım metresinde, taç kenarının altında ve biraz dışındadır. Bu yüzden gübre genelde gövdenin dibine değil, dalların uçlarının altına denk gelen geniş bir halkaya verilir. Kıraç bahçede kökler suya ulaşmak için daha geniş ve derine gidebilir. ${CLOSING}`,
    );
    expect(practicalNoteText(practicalNote(site("irrigated", null, "antep_fistigi")))).toBe(
      `Genel bilgi: Damla sulamalı bahçede ince köklerin çoğu damlatıcıların ıslattığı şeritte toplanır; suyla verilen gübre de oraya gider. Bu çizim damlatıcılarınızın yerini bilmez. Salma ya da çanakla sulanan bahçede ve sonradan sulamaya geçen eski ağaçlarda kökler kıraçtaki gibi geniş kalabilir. ${CLOSING}`,
    );
    // Unknown irrigation: pistachio's unknown_irrigation_as is rainfed.
    expect(practicalNote(site("unknown", null, null)).base).toBe(rz.note_base_pistachio_rainfed);
  });

  it("other species: the shared rainfed and irrigated bases", () => {
    expect(practicalNoteText(practicalNote(site("rainfed", null, "zeytin")))).toBe(
      `Genel bilgi: Zeytin ağaçlarında suyu ve besini alan ince köklerin çoğu toprağın üst kısmında, taç kenarının altında ve biraz dışındadır. Bu yüzden gübre genelde gövdenin dibine değil, dalların uçlarının altına denk gelen geniş bir halkaya verilir. Kıraç bahçede kökler suya ulaşmak için daha geniş ve derine gidebilir. ${CLOSING}`,
    );
    expect(practicalNoteText(practicalNote(site("irrigated", null, "nar")))).toBe(
      `Genel bilgi: Damla sulamalı bahçede ince köklerin çoğu damlatıcıların ıslattığı şeritte toplanır; suyla verilen gübre de oraya gider. Bu çizim damlatıcılarınızın yerini bilmez. Salma ya da çanakla sulanan bahçede ve sonradan sulamaya geçen eski ağaçlarda kökler daha geniş kalabilir. ${CLOSING}`,
    );
    // Unknown irrigation takes the species' row: nar → irrigated, kayısı → rainfed.
    expect(practicalNote(site("unknown", null, "nar")).base).toBe(rz.note_base_irrigated);
    expect(practicalNote(site("unknown", null, "kayisi")).base).toBe(
      rz.note_base_species_rainfed("Kayısı"),
    );
  });

  it("generic: its own rainfed base and the generic extra on both rows", () => {
    expect(practicalNoteText(practicalNote(site("rainfed", null, "diger")))).toBe(
      `Genel bilgi: Meyve ağaçlarında suyu ve besini alan ince köklerin çoğu toprağın üst kısmında, taç kenarının altında ve biraz dışındadır. Bu yüzden gübre genelde gövdenin dibine değil, dalların uçlarının altına denk gelen geniş bir halkaya verilir. Kıraç bahçede kökler suya ulaşmak için daha geniş ve derine gidebilir. Bu genel bir çizimdir; ağacınızın türünde kökler farklı olabilir. ${CLOSING}`,
    );
    expect(practicalExtra(site("irrigated", null, "erik"))).toBe("note_extra_generic");
    expect(practicalExtra(site("unknown", null, "diger"))).toBe("note_extra_generic");
  });

  it("walnut: its extra on both rows", () => {
    expect(practicalExtra(site("irrigated", null, "ceviz"))).toBe("note_extra_walnut");
    expect(practicalExtra(site("rainfed", null, "ceviz"))).toBe("note_extra_walnut");
    expect(practicalNote(site("irrigated", null, "ceviz")).extra).toBe(
      "Ceviz büyük bir ağaçtır; kökleri taçla birlikte geniş bir alana yayılır.",
    );
  });

  it("fig: its extra on the rainfed row only", () => {
    expect(practicalNote(site("rainfed", null, "incir")).extra).toBe(
      "İncirin kökleri taç kenarının epey dışına yayılabilir.",
    );
    expect(practicalExtra(site("irrigated", null, "incir"))).toBeNull();
    // Unknown irrigation: fig's unk is irrigated, so no fig extra.
    expect(practicalExtra(site("unknown", null, "incir"))).toBeNull();
  });

  it("citrus: the shallow extra on the irrigated row only", () => {
    for (const code of ["mandalina", "portakal", "limon", "greyfurt"]) {
      expect(practicalNote(site("irrigated", null, code)).extra).toBe(
        "Turunçgillerde ince köklerin çoğu toprağın çok üst kısmındadır.",
      );
      // Unknown irrigation → the irrigated row.
      expect(practicalExtra(site("unknown", null, code))).toBe("note_extra_citrus_shallow");
    }
    // A citrus tree in a rainfed pistachio parcel: the mixed note wins.
    expect(practicalExtra(site("rainfed", "limon", null))).toBe("note_extra_mixed_rainfed");
  });

  it("citrus parcel recorded rainfed: the record extra, whatever the tree", () => {
    expect(practicalNote(site("rainfed", null, "portakal")).extra).toBe(
      "Kayıtlarımızda bu bahçe kıraç görünüyor; sulanıyorsa bize söyleyin, düzeltelim.",
    );
    // The tree's own species equal to the parcel's is not mixed.
    expect(practicalExtra(site("rainfed", "portakal", "portakal"))).toBe(
      "note_extra_citrus_record",
    );
    expect(practicalExtra(site("irrigated", null, "portakal"))).toBe("note_extra_citrus_shallow");
  });

  it("mixed orchard, rainfed: every species, pistachio included", () => {
    const mixed =
      "Bu çizim bahçenin kıraç kaydına göre yapıldı. Bu ağaç ayrıca sulanıyorsa kökleri daha dar ve sığ olabilir.";
    // A pistachio tree in a rainfed olive parcel.
    const note = practicalNote(site("rainfed", "antep_fistigi", "zeytin"));
    expect(note.base).toBe(rz.note_base_pistachio_rainfed);
    expect(note.extra).toBe(mixed);
    expect(practicalNoteText(note)).toBe(
      `Genel bilgi: ${rz.note_base_pistachio_rainfed} ${mixed} ${CLOSING}`,
    );
    // An olive tree in a rainfed parcel without a species (counts as pistachio).
    expect(practicalExtra(site("rainfed", "zeytin", null))).toBe("note_extra_mixed_rainfed");
    // A pistachio tree in a parcel without a species is not mixed.
    expect(practicalExtra(site("rainfed", "antep_fistigi", null))).toBeNull();
    // Only a rainfed parcel: irrigated or unknown is not.
    expect(practicalExtra(site("irrigated", "zeytin", "antep_fistigi"))).toBeNull();
    expect(practicalExtra(site("unknown", "zeytin", "antep_fistigi"))).toBeNull();
    // An unknown code on the tree is mixed too (and drawn generic).
    expect(practicalExtra(site("rainfed", "erik", "zeytin"))).toBe("note_extra_mixed_rainfed");
  });

  // 13.13.8's worked examples.
  it("shows at most one extra, in 13.13.8's order", () => {
    // A walnut in a rainfed citrus parcel: 1, 2 and 3 apply; only 1 shows.
    expect(practicalExtra(site("rainfed", "ceviz", "limon"))).toBe("note_extra_mixed_rainfed");
    // An orange in a rainfed citrus parcel: 2.
    expect(practicalExtra(site("rainfed", "portakal", "limon"))).toBe("note_extra_mixed_rainfed");
    expect(practicalExtra(site("rainfed", null, "limon"))).toBe("note_extra_citrus_record");
    // A walnut in an irrigated pistachio parcel: 3 (walnut).
    expect(practicalExtra(site("irrigated", "ceviz", "antep_fistigi"))).toBe("note_extra_walnut");
    // A tree following a rainfed grapefruit parcel: 2.
    expect(practicalExtra(site("rainfed", null, "greyfurt"))).toBe("note_extra_citrus_record");
    // No extra for the plain species.
    for (const code of ["antep_fistigi", "zeytin", "nar", "kayisi", "kiraz", "elma", "badem"]) {
      expect(practicalExtra(site("rainfed", null, code))).toBeNull();
      expect(practicalExtra(site("irrigated", null, code))).toBeNull();
    }
    // Never two extras: every note has base + ≤ 1 extra + closing.
    for (const irrigation of ["rainfed", "irrigated", "unknown"] as const)
      for (const tree of [null, "ceviz", "limon", "incir", "erik"])
        for (const parcel of [null, "limon", "zeytin", "ceviz"]) {
          const note = practicalNote(site(irrigation, tree, parcel));
          expect(note.closing).toBe(CLOSING);
          const extras = [
            rz.note_extra_mixed_rainfed,
            rz.note_extra_citrus_record,
            rz.note_extra_generic,
            rz.note_extra_walnut,
            rz.note_extra_fig_rainfed,
            rz.note_extra_citrus_shallow,
          ].filter((e) => practicalNoteText(note).includes(e));
          expect(extras.length).toBeLessThanOrEqual(1);
        }
  });
});
