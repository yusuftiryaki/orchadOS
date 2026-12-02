import { formatDate } from "@/lib/i18n";
import { satelliteText } from "@/lib/i18n/messages/satellite";
import type { WeedLayer } from "@/lib/satellite/types";
import { WEED_COLORS } from "@/lib/satellite/weed";
import styles from "./world.module.css";

const T = satelliteText.layer;

// The weed layer's legend: levels, the scene's day, and that it is an estimate
// (and synthetic, when the demo shows its made-up rows). Never shown without the
// last two. Real rows name Copernicus, as their licence asks.
export function WeedLegend({ layer }: { layer: WeedLayer }) {
  return (
    <div className={styles.weedLegend} data-testid="weed-legend" data-source={layer.source}>
      <strong>{T.legendTitle}</strong>
      {([1, 2, 3] as const).map((level) => (
        <span key={level}>
          <span
            className={styles.swatchWeed}
            style={{ background: WEED_COLORS[level] }}
            aria-hidden="true"
          />{" "}
          {T.levels[level]}
        </span>
      ))}
      <span>{T.day(formatDate(layer.day))}</span>
      <span>{layer.source === "synthetic" ? T.synthetic : T.estimate}</span>
      {layer.source !== "synthetic" && <span>{satelliteText.ops.attribution}</span>}
    </div>
  );
}
