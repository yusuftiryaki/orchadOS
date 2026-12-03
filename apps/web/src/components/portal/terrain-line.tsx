import { terrainText } from "@/lib/i18n/messages/terrain";
import { ownerTerrainLines } from "@/lib/terrain/text";
import type { OwnerTerrain } from "@/lib/terrain/types";
import styles from "./parcel.module.css";

// The owner's terrain lines (docs/arazi-katmani.md): rounded values as plain
// sentences, the source note in the weather box's small grey style. The
// parcel has no reliable line (null): nothing is rendered, no "unreliable" text.
export function TerrainLineView({ terrain }: { terrain: OwnerTerrain | null | undefined }) {
  if (!terrain) return null;
  const { lines, note } = ownerTerrainLines(terrain);
  return (
    <section
      className={styles.subsection}
      aria-labelledby="arazi-baslik"
      data-testid="terrain-line"
    >
      <h3 id="arazi-baslik">{terrainText.title}</h3>
      <div className={styles.weather}>
        {lines.map((line) => (
          <p key={line} data-testid="terrain-line-text">
            {line}
          </p>
        ))}
        <p className={styles.weatherNote} data-testid="terrain-note">
          {note}
        </p>
      </div>
    </section>
  );
}
