import { terrainText } from "@/lib/i18n/messages/terrain";
import styles from "./world.module.css";

const T = terrainText.flow;

// The raindrops' legend (docs/arazi-katmani.md §9a). The canvas is hidden from
// assistive technology; this text is what the drops mean, and it always says
// they are drawn from elevation data, not measured, with the source.
export function FlowLegend() {
  return (
    <div className={styles.weedLegend} data-testid="flow-legend">
      <strong>
        <span className={styles.swatchFlow} aria-hidden="true" /> {T.legendTitle}
      </strong>
      <span>{T.note}</span>
    </div>
  );
}
