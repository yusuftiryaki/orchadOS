"use client";

import { useEffect, useState } from "react";
import { workabilityText } from "@/lib/i18n/messages/workability";
import { opsHref } from "@/lib/operations/urls";
import type { WorkDays } from "@/lib/workability/data";
import { DayStrip } from "./day-strip";
import styles from "./day-strip.module.css";

const T = workabilityText.strip;

// The scan strip of the parcel picked in the planning form. The engine runs on
// the server; a failed read is "Tahmin yok" and the form does not wait for it.
export function ParcelDayStrip({
  parcelId,
  chosen,
  onChoose,
  min,
}: {
  // Empty: none picked yet.
  parcelId: string;
  chosen: string | null;
  onChoose: (day: string) => void;
  min: string;
}) {
  const [loaded, setLoaded] = useState<{ parcelId: string; data: WorkDays | null } | null>(null);

  useEffect(() => {
    if (!parcelId) return;
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 10_000);
    let current = true;
    fetch(opsHref.workDays(parcelId), { signal: abort.signal, cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ days: WorkDays | null }>) : { days: null }))
      .then((body) => body.days)
      .catch(() => null)
      .then((data) => {
        clearTimeout(timer);
        if (current) setLoaded({ parcelId, data });
      });
    return () => {
      current = false;
      clearTimeout(timer);
      abort.abort();
    };
  }, [parcelId]);

  if (!parcelId) return <p className={styles.none}>{T.chooseParcel}</p>;
  if (loaded?.parcelId !== parcelId)
    return (
      <p className={styles.none} role="status">
        {T.loading}
      </p>
    );
  return (
    <DayStrip key={parcelId} data={loaded.data} chosen={chosen} onChoose={onChoose} min={min} />
  );
}
