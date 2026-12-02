"use client";

import { useState } from "react";
import { Checkbox } from "@/components/ui/field";
import { opsServicesText } from "@/lib/i18n/messages/ops-services";
import { PERFORMERS, type Performer } from "@/lib/operations/services";
import styles from "./service.module.css";

const S = opsServicesText;

// The complete form's choices: who did the job and, when the robot's last
// done mission has a coverage, whether the owner sees it (spec 2026-12-02
// §5.8). The box is ticked by default while the robot is chosen and disabled
// while the field crew is (a disabled box is not sent; parseComplete also
// drops it for the crew). Without a coverage there is no box.
export function CompleteChoice({
  defaultPerformer,
  coverage,
}: {
  defaultPerformer: Performer;
  coverage: { id: string; percent: string } | null;
}) {
  const [performer, setPerformer] = useState<Performer>(defaultPerformer);
  const [show, setShow] = useState(true);
  const robot = performer === "robot";
  return (
    <>
      <fieldset className={styles.choice} data-testid="service-performer-choice">
        <legend>{S.performerQuestion}</legend>
        {PERFORMERS.map((p) => (
          <label key={p} className={styles.choiceOption}>
            <input
              type="radio"
              name="performer"
              value={p}
              checked={performer === p}
              onChange={() => setPerformer(p)}
              required
            />
            {S.performer[p]}
          </label>
        ))}
        <p className={styles.hint}>{S.performerHint}</p>
      </fieldset>
      {coverage && (
        <>
          <input type="hidden" name="coverage_id" value={coverage.id} />
          <Checkbox
            id="service-show-coverage"
            name="show_coverage"
            checked={robot && show}
            disabled={!robot}
            onChange={(e) => setShow(e.target.checked)}
            label={S.showCoverage(coverage.percent)}
            hint={S.showCoverageHint}
            data-testid="service-show-coverage"
          />
        </>
      )}
    </>
  );
}
