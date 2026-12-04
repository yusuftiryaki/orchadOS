import { Section, workClass as w } from "@/components/portal-billing/workspace";
import styles from "@/components/services/services.module.css";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Facts } from "@/components/ui/facts";
import { Field, Input, Select } from "@/components/ui/field";
import { formatDateTime } from "@/lib/i18n";
import { servicesText as S } from "@/lib/i18n/messages/services";
import { longDate } from "@/lib/services/format";
import type { JobRecord, MultiServiceDetail, PrescriptionRow } from "@/lib/services/job";
import { paramValueText } from "@/lib/services/param-form";
import { DOSE_UNITS } from "@/lib/services/prescription";

const P = S.prescription;
const R = S.record;

const num = (n: number, unit?: string) =>
  `${Number(n).toLocaleString("tr-TR", { maximumFractionDigits: 2 })}${unit ? ` ${unit}` : ""}`;

// The request's own fields (schema order) and its rental window.
export function serviceParamRows(d: MultiServiceDetail): [string, string][] {
  const rows: [string, string][] = [];
  if (d.rentalStart && d.rentalEnd)
    rows.push([
      R.window,
      `${formatDateTime(d.rentalStart)} – ${formatDateTime(d.rentalEnd).slice(-5)}`,
    ]);
  for (const f of d.schema.fields) {
    if (d.workMode === "hourly_rental" && ["date", "start", "end"].includes(f.key)) continue;
    const v = d.params[f.key];
    if (v === undefined) continue;
    rows.push([f.label, paramValueText(f, v)]);
  }
  return rows;
}

const tone = (s: string) => (s === "approved" ? "success" : s === "rejected" ? "danger" : "info");

// Spraying: the current prescription's state and the form for a (new) one.
export function PrescriptionSection({
  detail,
  requestId,
  canSubmit,
  action,
  today,
}: {
  detail: MultiServiceDetail;
  requestId: string;
  canSubmit: boolean;
  action: (form: FormData) => Promise<void>;
  today: string;
}) {
  const current: PrescriptionRow | undefined = detail.prescriptions.find(
    (x) => x.id === detail.prescriptionId,
  );
  const state = current?.status ?? "none";
  return (
    <Section
      title={P.title}
      description={P.lead}
      id="service-prescription"
      testId="service-prescription"
    >
      <div className={w.surface}>
        <p>
          <Badge tone={tone(state)} testId="service-prescription-status">
            {P.status[state]}
          </Badge>
        </p>
        {current && (
          <Facts
            rows={[
              [P.product, `${current.product_name} (${current.registration_no})`],
              [
                P.dose,
                num(current.dose_per_donum, P.units[current.dose_unit] ?? current.dose_unit),
              ],
              [P.water, num(current.water_l_per_donum, "L")],
              [P.target, current.target_pest],
              [P.phi, String(current.phi_days)],
              [P.rei, String(current.rei_hours)],
              [P.prescribedOn, longDate(current.prescribed_on)],
            ]}
          />
        )}
        {current?.status === "rejected" && current.reject_reason && (
          <p className={styles.hint}>{P.rejected(current.reject_reason)}</p>
        )}
        {canSubmit && (
          <form action={action} className={styles.form} data-testid="service-prescription-form">
            <input type="hidden" name="request_id" value={requestId} />
            {current && <p className={styles.hint}>{P.replace}</p>}
            <Field id="rx-document" label={P.document} hint={P.documentHint}>
              <Input
                type="file"
                name="document"
                accept="application/pdf,image/jpeg,image/png,image/webp"
                required
              />
            </Field>
            <Field id="rx-product" label={P.product}>
              <Input name="product_name" maxLength={120} required />
            </Field>
            <Field id="rx-registration" label={P.registration}>
              <Input name="registration_no" maxLength={60} required />
            </Field>
            <Field id="rx-dose" label={P.dose}>
              <Input name="dose_per_donum" type="number" step="any" min="0" required />
            </Field>
            <Field id="rx-unit" label={P.doseUnit}>
              <Select name="dose_unit" defaultValue="ml">
                {DOSE_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {P.units[u]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="rx-water" label={P.water}>
              <Input
                name="water_l_per_donum"
                type="number"
                step="any"
                min="1"
                max="2000"
                required
              />
            </Field>
            <Field id="rx-target" label={P.target}>
              <Input name="target_pest" maxLength={120} required />
            </Field>
            <Field id="rx-phi" label={P.phi}>
              <Input name="phi_days" type="number" min="0" max="365" step="1" required />
            </Field>
            <Field id="rx-rei" label={P.rei}>
              <Input name="rei_hours" type="number" min="0" max="720" step="1" required />
            </Field>
            <Field id="rx-date" label={P.prescribedOn}>
              <Input name="prescribed_on" type="date" max={today} required />
            </Field>
            <Field id="rx-valid" label={P.validDays}>
              <Input name="valid_days" type="number" min="1" max="365" step="1" required />
            </Field>
            <div>
              <Button type="submit" data-testid="service-prescription-submit">
                {P.submit}
              </Button>
            </div>
          </form>
        )}
      </div>
    </Section>
  );
}

// The record of the done robot job as rows: application, rental use, trees.
export function jobRecordRows(record: JobRecord): [string, string][] {
  const rows: [string, string][] = [];
  const a = record.application;
  if (a)
    rows.push(
      [R.product, `${a.product_name} (${a.registration_no})`],
      [R.amount, num(a.product_qty, a.product_unit)],
      [R.mix, num(a.mix_l, "L")],
      [R.time, `${formatDateTime(a.started_at)} – ${formatDateTime(a.finished_at).slice(-5)}`],
      [R.phiUntil, formatDateTime(a.phi_until)],
      [R.reiUntil, formatDateTime(a.rei_until)],
    );
  const rent = record.rental;
  if (rent)
    rows.push(
      [
        R.window,
        `${formatDateTime(rent.window_start)} – ${formatDateTime(rent.window_end).slice(-5)}`,
      ],
      ...(rent.remote_min !== undefined
        ? ([[R.remote, `${rent.remote_min} dk`]] as [string, string][])
        : []),
      ...(rent.distance_m !== undefined
        ? ([[R.distance, `${num(rent.distance_m)} m`]] as [string, string][])
        : []),
      ...(rent.stops !== undefined ? ([[R.stops, String(rent.stops)]] as [string, string][]) : []),
    );
  const t = record.trees;
  if (t) {
    rows.push([R.trees, R.treesValue(t.done, t.total)]);
    if (t.skipped.length > 0)
      rows.push([
        R.skipped,
        t.skipped
          .map((x) => (x.reason ? `${x.name} (${R.skipReason[x.reason] ?? x.reason})` : x.name))
          .join(", "),
      ]);
  }
  return rows;
}

// The record of the done robot job (owner's request page).
export function JobRecordSection({ record }: { record: JobRecord }) {
  const rows = jobRecordRows(record);
  const a = record.application;
  const rent = record.rental;
  if (rows.length === 0) return null;
  return (
    <Section
      title={a ? R.application : rent ? R.rental : R.title}
      id="service-job-record"
      testId="service-job-record"
    >
      <div className={w.surface}>
        <Facts rows={rows} />
      </div>
    </Section>
  );
}
