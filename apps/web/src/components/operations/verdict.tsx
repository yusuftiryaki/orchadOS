import { Badge } from "@/components/ui/badge";
import { IconAlert, IconCheck, IconClose, IconInfo } from "@/components/ui/icons";
import { statusTone } from "@/components/ui/status";
import { workabilityText } from "@/lib/i18n/messages/workability";
import { reasonText, verdictText } from "@/lib/workability/format";
import type { Reason, Verdict } from "@/lib/workability/types";
import styles from "./day-strip.module.css";

const T = workabilityText;

const ICON = { suitable: IconCheck, risky: IconAlert, unsuitable: IconClose } as const;

// A day's verdict: icon, text and tone (the colour is never the only signal).
// `walk`: the verdict on foot when it differs (the platform is not chosen).
export function VerdictBadge({
  verdict,
  walk,
  testId,
}: {
  verdict: Verdict | null;
  walk?: Verdict | null;
  testId?: string;
}) {
  const Icon = verdict ? ICON[verdict] : IconInfo;
  const text = verdictText(verdict);
  return (
    <Badge tone={verdict ? statusTone(verdict) : "neutral"} testId={testId}>
      <Icon size={14} />
      <span className={styles.badgeText}>
        {walk ? `${T.carrier(T.wheeled, text)} · ${T.carrier(T.walk, verdictText(walk))}` : text}
      </span>
    </Badge>
  );
}

// The reasons of a day, what blocks it first. The level is written out.
export function ReasonList({ reasons, testId }: { reasons: Reason[]; testId?: string }) {
  if (reasons.length === 0) return null;
  return (
    <ul className={styles.reasons} data-testid={testId}>
      {reasons.map((r) => (
        <li key={r.code} data-reason={r.code} data-level={r.level}>
          {r.code !== "forecast_missing" && (
            <span className={styles.level}>{T.level[r.level]}: </span>
          )}
          {reasonText(r)}
        </li>
      ))}
    </ul>
  );
}
