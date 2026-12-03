"use client";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { formatDate, t } from "@/lib/i18n";
import styles from "./portal.module.css";

const tt = t.portal.tour;
const st = t.staffTour;

// The tour's visit picker (time travel) under the map. In the staff tour
// visits in review are listed too, labelled "İncelemede", and the visit on
// screen says when it is not published yet. The owner's tour never lists one
// (lib/portal/data.ts getTour), and passes showsReview = false.
export function TourVisitPicker({
  visits,
  index,
  onChange,
  showsReview,
}: {
  visits: { visit: { id: string; time: string }; inReview: boolean }[];
  index: number;
  onChange: (index: number) => void;
  showsReview: boolean;
}) {
  const current = visits[index];
  const inReview = showsReview && current?.inReview === true;
  return (
    <>
      {visits.length > 1 && (
        <label className={styles.small}>
          {tt.timeTravel}{" "}
          <select
            value={index}
            onChange={(e) => onChange(Number(e.target.value))}
            data-testid="tour-visit"
          >
            {visits.map((v, i) => (
              <option key={v.visit.id} value={i} data-in-review={showsReview && v.inReview}>
                {showsReview
                  ? st.visitOption(formatDate(v.visit.time), v.inReview)
                  : formatDate(v.visit.time)}
              </option>
            ))}
          </select>
        </label>
      )}
      {inReview && (
        <Alert tone="warning" title={st.notPublished} testId="tour-in-review">
          <p className={styles.small}>
            <Badge tone="warning">{st.inReview}</Badge> {st.notPublishedBody}
          </p>
        </Alert>
      )}
    </>
  );
}
