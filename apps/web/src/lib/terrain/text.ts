import { formatNumber } from "@/lib/i18n";
import { terrainText } from "@/lib/i18n/messages/terrain";
import type { OwnerTerrain } from "./types";

// The owner's terrain lines (docs/uzman-ajan-onerileri.md 10.8). Values arrive
// rounded from parcel_terrain; slope and relief show one decimal at most,
// elevation and dönüm are whole numbers.
export function ownerTerrainLines(t: OwnerTerrain): { lines: string[]; note: string } {
  const x = terrainText;
  const pct = formatNumber(t.slope_pct, 1);
  const relief = formatNumber(t.relief_m, 1);
  const lines = [x.elevation(formatNumber(t.elevation_m))];
  if (t.slope_class === "flat" || t.direction === null) {
    lines.push(x.flat(pct, relief));
  } else {
    lines.push(x.slope(x.directions[t.direction][0], x.classWords[t.slope_class], pct, relief));
  }
  if (t.runoff) {
    lines.push(
      x.runoff(
        formatNumber(t.runoff.upslope_donum),
        x.directions[t.runoff.in][1],
        x.directions[t.runoff.out][1],
      ),
    );
  }
  return { lines, note: x.note };
}
