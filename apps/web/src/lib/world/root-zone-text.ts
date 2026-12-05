import { formatDate, t } from "@/lib/i18n";
import { ROOT_ZONE_METHOD, type RootZone } from "./root-zone";

const rz = t.tree3d.rootZone;

// The fixed label's detail line of a drawn root zone (docs/3d-dunya.md §13,
// docs/uzman-ajan-onerileri.md 13.3, 13.6): the method, then "drawn from
// the tree's height" or "crown from the <date> scan" (only for a crown
// diameter taken from another visit; never both), then "irrigation unknown".
export function rootZoneDetail(zone: Extract<RootZone, { kind: "zone" }>): string {
  let text: string = ROOT_ZONE_METHOD;
  if (zone.source === "height") text += rz.fromHeight;
  else if (zone.crownFromVisitDate) text += rz.fromVisit(formatDate(zone.crownFromVisitDate));
  if (zone.irrigationUnknown) text += rz.irrigationUnknown;
  return text;
}
