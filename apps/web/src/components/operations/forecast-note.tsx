import { formatDateTime } from "@/lib/i18n";
import { workabilityText } from "@/lib/i18n/messages/workability";
import { WORKABILITY_VERSION, WORKABILITY_VERSION_V3 } from "@/lib/workability/params";
import type { Activity } from "@/lib/workability/types";
import styles from "./day-strip.module.css";

const T = workabilityText;

// The fixed note and the attribution below every forecast (docs/calisma-takvimi.md
// §1, §6), with what the engine does not know. Synthetic data (local
// environments) is not MET Norway's.
export function ForecastNote({
  activities,
  source = null,
  issuedAt = null,
  banCheck = false,
  versions,
}: {
  activities: readonly Activity[];
  source?: string | null;
  issuedAt?: string | null;
  // Mowing in June-October: official bans are checked by hand.
  banCheck?: boolean;
  // The rule sets shown (workability-v3 for the robot activities); default v1.
  versions?: readonly string[];
}) {
  const shown = versions && versions.length > 0 ? [...new Set(versions)] : [WORKABILITY_VERSION];
  const robots = shown.includes(WORKABILITY_VERSION_V3);
  const A = T.attribution;
  return (
    <div className={styles.note} data-testid="forecast-note">
      {banCheck && (
        <p className={styles.ban} data-testid="forecast-ban-check">
          {T.banCheck}
        </p>
      )}
      <p>
        {T.note} {activities.map((a) => T.notKnown[a]).join(" ")}
      </p>
      {robots && <p data-testid="forecast-robot-hours">{T.slots.robotHours}</p>}
      <p>
        {source === "synthetic" ? (
          T.synthetic
        ) : (
          <>
            {A.before}
            <a href={A.sourceUrl} target="_blank" rel="noreferrer">
              {A.source}
            </a>
            {A.middle}
            <a href={A.licenseUrl} target="_blank" rel="noreferrer">
              {A.license}
            </a>
            {A.after}
          </>
        )}
        {" · "}
        {T.version(shown.join(", "), issuedAt ? formatDateTime(issuedAt) : null)}
      </p>
    </div>
  );
}

export function NoForecast({ title = T.none }: { title?: string }) {
  return (
    <p className={styles.none} data-testid="forecast-none">
      <strong>{title}</strong> {T.noneHint}
    </p>
  );
}
