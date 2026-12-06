import { formatDate, t } from "@/lib/i18n";
import { PILOT_SPECIES, SPECIES_NAMES } from "@/lib/species";
import {
  CITRUS_SPECIES,
  GENERIC_SPECIES,
  irrigationRow,
  rootZoneSpecies,
  type Irrigation,
  type IrrigationRow,
  type RootZone,
  type RootZoneSpecies,
} from "./root-zone";

const rz = t.tree3d.rootZone;

// Owner-facing texts of the schematic root zone (`root-zone-v2`):
// docs/uzman-ajan-onerileri.md 13.13.8 (the list at its end is the source,
// key for key) on the structure of 13.6. Pure: the tree viewer only renders
// what these return.

// The fixed label's detail line of a drawn root zone (13.13.8, 13.3): the
// method and the species (or "genel meyve ağacı"), then "drawn from the
// tree's height" or "crown from the <date> scan" (only for a crown diameter
// taken from another visit; never both), then "irrigation unknown" last.
export function rootZoneDetail(zone: Extract<RootZone, { kind: "zone" }>): string {
  let text: string =
    zone.species === GENERIC_SPECIES
      ? rz.label_version_generic
      : rz.label_version_species(SPECIES_NAMES[zone.species]);
  if (zone.source === "height") text += rz.label_suffix_height;
  else if (zone.crownFromVisitDate)
    text += rz.label_suffix_fallback_crown(formatDate(zone.crownFromVisitDate));
  if (zone.irrigationUnknown) text += rz.label_suffix_irrigation_unknown;
  return text;
}

// The rootstock sentence of a species (13.13.4), appended to the first
// paragraph; none for pistachio, olive, pomegranate, fig and the generic row.
export function rootstockSentence(species: RootZoneSpecies): string | null {
  if (CITRUS_SPECIES.includes(species)) return rz.explanation_rootstock;
  if (species === "elma" || species === "kiraz") return rz.explanation_rootstock_dwarf;
  if (species === "ceviz" || species === "badem" || species === "kayisi")
    return rz.explanation_rootstock_if_grafted;
  return null;
}

// "Bu nedir?": the first paragraph (species or generic, the rootstock
// sentence after a space), then the soil paragraph.
export function rootZoneExplanation(species: RootZoneSpecies): [string, string] {
  const first =
    species === PILOT_SPECIES
      ? rz.explanation_pistachio
      : species === GENERIC_SPECIES
        ? rz.explanation_generic
        : rz.explanation_species(SPECIES_NAMES[species]);
  const rootstock = rootstockSentence(species);
  return [rootstock ? `${first} ${rootstock}` : first, rz.explanation_soil];
}

// What the practical note depends on: the tree's and the parcel's species
// and the parcel's irrigation (there is no tree-level irrigation).
export interface RootZoneSite {
  // The tree's own species (tree.species), null when it follows the parcel.
  treeSpecies: string | null;
  // The parcel's own species (parcel.species), null when not set.
  parcelSpecies: string | null;
  irrigation: Irrigation;
}

export type RootZoneExtra =
  | "note_extra_mixed_rainfed"
  | "note_extra_citrus_record"
  | "note_extra_generic"
  | "note_extra_walnut"
  | "note_extra_fig_rainfed"
  | "note_extra_citrus_shallow";

export interface RootZoneSiteRule {
  // The table row drawn (effective species; unknown codes `diger`).
  species: RootZoneSpecies;
  row: IrrigationRow;
}

// The effective species' table row and the irrigation row (13.13.2).
export function rootZoneSiteRule(site: RootZoneSite): RootZoneSiteRule {
  const species = rootZoneSpecies(site.treeSpecies || site.parcelSpecies);
  return { species, row: irrigationRow(species, site.irrigation) };
}

// The one extra sentence of the practical note, the first that applies in
// 13.13.8's order (more specific first), or null.
export function practicalExtra(site: RootZoneSite): RootZoneExtra | null {
  const { species, row } = rootZoneSiteRule(site);
  const rainfedParcel = site.irrigation === "rainfed";
  // 1. Mixed orchard, rainfed: the tree's own species is set and differs
  // from the parcel's effective one (an empty parcel species counts as the
  // pilot's). Every species, pistachio included.
  if (
    rainfedParcel &&
    !!site.treeSpecies &&
    site.treeSpecies !== (site.parcelSpecies || PILOT_SPECIES)
  )
    return "note_extra_mixed_rainfed";
  // 2. A citrus parcel recorded as rainfed (the parcel's own species; the
  // tree's is not looked at).
  if (rainfedParcel && !!site.parcelSpecies && CITRUS_SPECIES.includes(site.parcelSpecies))
    return "note_extra_citrus_record";
  // 3. The species' sentence (at most one can apply).
  if (species === GENERIC_SPECIES) return "note_extra_generic";
  if (species === "ceviz") return "note_extra_walnut";
  if (species === "incir" && row === "rainfed") return "note_extra_fig_rainfed";
  if (CITRUS_SPECIES.includes(species) && row === "irrigated") return "note_extra_citrus_shallow";
  return null;
}

export interface PracticalNote {
  // Shown in italics before the base.
  lead: string;
  base: string;
  extra: string | null;
  closing: string;
}

// The practical note (13.13.8): the row's base text, at most one extra and
// the closing sentence.
export function practicalNote(site: RootZoneSite): PracticalNote {
  const { species, row } = rootZoneSiteRule(site);
  let base: string;
  if (species === PILOT_SPECIES) {
    base = row === "rainfed" ? rz.note_base_pistachio_rainfed : rz.note_base_pistachio_irrigated;
  } else if (row === "irrigated") {
    base = rz.note_base_irrigated;
  } else {
    base =
      species === GENERIC_SPECIES
        ? rz.note_base_generic_rainfed
        : rz.note_base_species_rainfed(SPECIES_NAMES[species]);
  }
  const extra = practicalExtra(site);
  return {
    lead: rz.note_general_info,
    base,
    extra: extra ? rz[extra] : null,
    closing: rz.note_closing,
  };
}

// The note as one line of plain text (tests, the screen reader's reading
// order): lead, base, extra and closing with spaces.
export function practicalNoteText(note: PracticalNote): string {
  return [note.lead, note.base, note.extra, note.closing].filter(Boolean).join(" ");
}
