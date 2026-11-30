"use client";

import { useState } from "react";
import { opsServicesText } from "@/lib/i18n/messages/ops-services";
import type { WorkDays } from "@/lib/workability/data";
import { DayStrip } from "./day-strip";
import { Field } from "./field";

// The day of a service job, under the work forecast of its days. `data` is
// undefined for a service the rule engine has no activity for (no strip).
export function ServiceDateField({
  data,
  planned,
  initial,
  min,
  max,
}: {
  data: WorkDays | null | undefined;
  planned: string | null;
  initial: string;
  min: string;
  max: string;
}) {
  const [date, setDate] = useState(initial);
  return (
    <>
      {data !== undefined && (
        <DayStrip
          data={data}
          planned={planned}
          chosen={date || null}
          onChoose={setDate}
          min={min}
        />
      )}
      <Field label={opsServicesText.date}>
        <input
          id="service-scheduled-date"
          type="date"
          name="scheduled_date"
          min={min}
          max={max}
          value={date}
          onChange={(e) => setDate(e.target.value)}
          required
        />
      </Field>
    </>
  );
}
