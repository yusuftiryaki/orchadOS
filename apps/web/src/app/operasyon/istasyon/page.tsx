import Link from "next/link";
import { ActionForm } from "@/components/back-office/action-form";
import { Facts, OrgPicker } from "@/components/back-office/parts";
import { Field, Notice } from "@/components/operations/field";
import ops from "@/components/operations/operations.module.css";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Checkbox, Select } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { Panel } from "@/components/ui/panel";
import { Table, cell } from "@/components/ui/table";
import { requireSection } from "@/lib/auth/session";
import { chooseOrg } from "@/lib/back-office/data";
import { firstParam } from "@/lib/back-office/urls";
import { localTime } from "@/lib/fleet-planner/view";
import { formatDateTime, formatNumber } from "@/lib/i18n";
import { fleetPlannerText } from "@/lib/i18n/messages/fleet-planner";
import { stationsText } from "@/lib/i18n/messages/stations";
import { opsOrgs } from "@/lib/operations/data";
import { serviceHref } from "@/lib/operations/services";
import { todayIn } from "@/lib/operations/visits";
import {
  listOpenMixes,
  listPrepJobs,
  listReceivableRequests,
  listStock,
  listStorageStations,
  type StockRow,
} from "@/lib/stations/data";
import {
  DOSE_UNITS,
  prepIssue,
  readStationNotice,
  stationHref,
  type PrepJob,
  type PrepTank,
} from "@/lib/stations/view";
import { createClient } from "@/lib/supabase/server";
import { shortDay } from "@/lib/workability/format";
import {
  disposeChemicalAction,
  disposeMixAction,
  receiveChemicalAction,
  recordPreparationAction,
  returnChemicalAction,
} from "./actions";
import styles from "./istasyon.module.css";

const T = stationsText;
const NONE = "—";

const unitText = (unit: string | null) => (unit ? (T.units[unit] ?? unit) : "");
const qty = (value: number, unit: string | null) =>
  `${formatNumber(value, 2)} ${unitText(unit)}`.trim();
// A quantity as typed in Turkey ("1,5").
const typed = (value: number) => String(value).replace(".", ",");

// The station staff page (multi-service fleet design §5.4, §5.10) of one org:
// today's tank preparations, receiving a product with its label photo, the
// stock with returns and disposals, and the prepared mixes to dispose of.
// ?org=<org>.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireSection("operasyon");
  const query = await searchParams;
  const supabase = await createClient();
  const orgs = await opsOrgs(supabase, user.id);
  const org = chooseOrg(orgs, firstParam(query.org));
  const notice = readStationNotice(query);
  const header = <PageHeader title={T.title} lead={T.lead} />;
  if (!org) return <main className="page">{header}</main>;
  const today = todayIn(new Date());
  const [jobs, requests, stations, stock, mixes] = await Promise.all([
    listPrepJobs(supabase, org.id, today),
    listReceivableRequests(supabase, org.id),
    listStorageStations(supabase, org.id),
    listStock(supabase, org.id),
    listOpenMixes(supabase, org.id),
  ]);

  return (
    <main className="page">
      {header}
      <OrgPicker orgs={orgs} current={org.id} action={stationHref()} />
      {notice && <Notice>{notice}</Notice>}

      <Panel
        plain
        title={T.prep.title}
        description={T.prep.lead(shortDay(today))}
        testId="station-prep"
      >
        {jobs.length === 0 ? (
          <EmptyState compact headingLevel={3} title={T.prep.empty} />
        ) : (
          <div className={styles.jobs}>
            {jobs.map((job) => (
              <PrepJobCard key={`${job.requestId}-${job.robotId}`} job={job} orgId={org.id} />
            ))}
          </div>
        )}
      </Panel>

      <Panel title={T.receive.title} description={T.receive.lead} testId="station-receive">
        {requests.length === 0 ? (
          <p className={ops.hint}>{T.receive.empty}</p>
        ) : stations.length === 0 ? (
          <p className={ops.hint}>{T.receive.noStations}</p>
        ) : (
          <ActionForm action={receiveChemicalAction} testId="station-receive-form">
            <input type="hidden" name="org_id" value={org.id} />
            <div className={ops.grid}>
              <Field label={T.receive.request} wide>
                <Select id="receive-request" name="request_id" required>
                  {requests.map((r) => (
                    <option key={r.id} value={r.id}>
                      {T.receive.requestOption(
                        r.number,
                        r.parcelName,
                        r.prescription.productName,
                        r.prescription.registrationNo,
                        unitText(r.prescription.doseUnit),
                      )}
                      {r.prescription.status === "pending" ? ` · ${T.receive.pending}` : ""}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={T.receive.station}>
                <Select id="receive-station" name="station_id" required>
                  {stations.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={T.receive.registration} hint={T.receive.registrationHint}>
                <input id="receive-registration" name="registration_no" maxLength={60} required />
              </Field>
              <Field label={T.receive.quantity} hint={T.receive.quantityHint}>
                <input id="receive-quantity" name="quantity" inputMode="decimal" required />
              </Field>
              <Field label={T.receive.unit} hint={T.receive.unitHint}>
                <Select
                  id="receive-unit"
                  name="unit"
                  defaultValue={requests[0]?.prescription.doseUnit}
                >
                  {DOSE_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {unitText(u)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={T.receive.label} hint={T.receive.labelHint}>
                <input
                  id="receive-label"
                  name="label"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  required
                />
              </Field>
              <Field label={T.receive.note} optional wide>
                <textarea id="receive-note" name="note" maxLength={500} rows={2} />
              </Field>
            </div>
            <div className={ops.actions}>
              <Button type="submit">{T.receive.submit}</Button>
            </div>
          </ActionForm>
        )}
      </Panel>

      <Panel plain title={T.stock.title} description={T.stock.lead} testId="station-stock">
        {stock.length === 0 ? (
          <EmptyState compact headingLevel={3} title={T.stock.empty} />
        ) : (
          <Table label={T.stock.title} data-testid="station-stock-table">
            <thead>
              <tr>
                <th>{T.stock.columns.request}</th>
                <th>{T.stock.columns.product}</th>
                <th>{T.stock.columns.station}</th>
                <th>{T.stock.columns.received}</th>
                <th>{T.stock.columns.used}</th>
                <th>{T.stock.columns.out}</th>
                <th>{T.stock.columns.balance}</th>
                <th>{T.stock.columns.actions}</th>
              </tr>
            </thead>
            <tbody>
              {stock.map((s) => (
                <StockLine key={s.id} stock={s} orgId={org.id} />
              ))}
            </tbody>
          </Table>
        )}
      </Panel>

      <Panel plain title={T.mix.title} description={T.mix.lead} testId="station-mixes">
        {mixes.length === 0 ? (
          <EmptyState compact headingLevel={3} title={T.mix.empty} />
        ) : (
          <ul className={styles.mixes}>
            {mixes.map((m) => (
              <li key={m.requestId} className={styles.card} data-request-id={m.requestId}>
                <p>
                  <Link href={serviceHref.request(m.requestId)}>{m.requestNumber}</Link>{" "}
                  <span className={ops.hint}>
                    {m.parcelName} · {T.mix.tanks(formatNumber(m.tanks), shortDay(m.day))}
                  </span>
                </p>
                <ActionForm action={disposeMixAction}>
                  <input type="hidden" name="org_id" value={org.id} />
                  <input type="hidden" name="request_id" value={m.requestId} />
                  <Field label={T.mix.reason} hint={T.mix.reasonHint}>
                    <input
                      id={`mix-reason-${m.requestId}`}
                      name="reason"
                      maxLength={120}
                      required
                    />
                  </Field>
                  <Checkbox
                    id={`mix-cost-${m.requestId}`}
                    name="at_our_cost"
                    label={T.mix.ourCost}
                  />
                  <div className={ops.actions}>
                    <Button type="submit" variant="danger" size="sm">
                      {T.mix.submit}
                    </Button>
                  </div>
                </ActionForm>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </main>
  );
}

// One job of the day: robot, parcel, request, product, start; its tanks with
// the plan and a "Hazırlandı" form each, or what is recorded.
function PrepJobCard({ job, orgId }: { job: PrepJob; orgId: string }) {
  const issue = prepIssue(job);
  return (
    <section
      className={styles.card}
      data-request-id={job.requestId}
      data-robot-id={job.robotId}
      aria-label={`${job.requestNumber} · ${job.robotName}`}
    >
      <Facts
        rows={[
          [T.prep.robot, job.robotName],
          [T.prep.parcel, job.parcelName],
          [
            T.prep.request,
            <Link key="request" href={serviceHref.request(job.requestId)}>
              {job.requestNumber}
            </Link>,
          ],
          [T.prep.product, job.productName ?? NONE],
          [T.prep.registration, job.registrationNo ?? NONE],
          [T.prep.start, job.startAt ? localTime(job.startAt) : T.prep.noTime],
          [T.prep.station, job.stationName ?? T.prep.noStation],
          [T.prep.stock, job.stockBalance !== null ? qty(job.stockBalance, job.doseUnit) : NONE],
          [T.prep.status, fleetPlannerText.status[job.assignmentStatus] ?? job.assignmentStatus],
        ]}
      />
      {issue && <p className={styles.issue}>{T.prep.issues[issue]}</p>}
      {job.tanks.length > 0 && (
        <Table label={T.prep.tanksTitle(formatNumber(job.tanks.length))}>
          <thead>
            <tr>
              <th>{T.prep.columns.tank}</th>
              <th>{T.prep.columns.planned}</th>
              <th>{T.prep.columns.prepared}</th>
            </tr>
          </thead>
          <tbody>
            {job.tanks.map((tank) => (
              <TankLine
                key={tank.tankNo}
                tank={tank}
                job={job}
                orgId={orgId}
                canPrepare={issue === null}
              />
            ))}
          </tbody>
        </Table>
      )}
    </section>
  );
}

function TankLine({
  tank,
  job,
  orgId,
  canPrepare,
}: {
  tank: PrepTank;
  job: PrepJob;
  orgId: string;
  canPrepare: boolean;
}) {
  const id = `prep-${job.requestId}-${tank.tankNo}`;
  return (
    <tr data-tank={tank.tankNo} data-prepared={tank.prepared ? "true" : "false"}>
      <td className={cell.nowrap}>
        {T.prep.tankOf(formatNumber(tank.tankNo), formatNumber(tank.tanks))}
      </td>
      <td>
        {T.prep.plannedValue(qty(tank.productQty, job.doseUnit), formatNumber(tank.waterL, 1))}
      </td>
      <td>
        {tank.prepared ? (
          <>
            <Badge tone="success">{T.prep.submit}</Badge>{" "}
            {T.prep.preparedValue(
              qty(tank.prepared.productQty, job.doseUnit),
              formatNumber(tank.prepared.waterL, 1),
              formatDateTime(tank.prepared.at),
            )}
          </>
        ) : canPrepare ? (
          <ActionForm action={recordPreparationAction}>
            <input type="hidden" name="org_id" value={orgId} />
            <input type="hidden" name="request_id" value={job.requestId} />
            <input type="hidden" name="tank_no" value={tank.tankNo} />
            <div className={styles.tankForm}>
              <Field label={T.prep.productQty(unitText(job.doseUnit))}>
                <input
                  id={`${id}-product`}
                  name="product_qty"
                  inputMode="decimal"
                  defaultValue={typed(tank.productQty)}
                  required
                />
              </Field>
              <Field label={T.prep.waterL}>
                <input
                  id={`${id}-water`}
                  name="water_l"
                  inputMode="decimal"
                  defaultValue={typed(tank.waterL)}
                  required
                />
              </Field>
              <Button type="submit" size="sm">
                {T.prep.submit}
              </Button>
            </div>
          </ActionForm>
        ) : (
          NONE
        )}
      </td>
    </tr>
  );
}

// One product in stock: totals and, while something is left, the return and
// dispose forms.
function StockLine({ stock: s, orgId }: { stock: StockRow; orgId: string }) {
  const t = s.totals;
  const id = `stock-${s.id}`;
  return (
    <tr data-stock-id={s.id}>
      <td className={cell.nowrap}>
        <Link href={serviceHref.request(s.requestId)}>{s.requestNumber}</Link>
        <span className={styles.sub}>{s.parcelName}</span>
      </td>
      <td>
        {s.productName}
        <span className={styles.sub}>
          {s.registrationNo} · {T.stock.receivedAt(formatDateTime(s.receivedAt))}
        </span>
      </td>
      <td>{s.stationName}</td>
      <td className={cell.num}>{qty(t.received, s.unit)}</td>
      <td className={cell.num}>{qty(t.prepared, s.unit)}</td>
      <td className={cell.num}>
        {T.stock.outValue(qty(t.returned, s.unit), qty(t.disposed, s.unit))}
      </td>
      <td className={cell.num} data-testid="stock-balance">
        <strong>{qty(t.balance, s.unit)}</strong>
      </td>
      <td>
        {t.balance > 0 ? (
          <div className={styles.stockActions}>
            <details className={styles.details}>
              <summary>{T.stock.returnTitle}</summary>
              <ActionForm action={returnChemicalAction}>
                <input type="hidden" name="org_id" value={orgId} />
                <input type="hidden" name="stock_id" value={s.id} />
                <Field label={T.stock.quantity(unitText(s.unit))}>
                  <input
                    id={`${id}-return-qty`}
                    name="quantity"
                    inputMode="decimal"
                    defaultValue={typed(t.balance)}
                    required
                  />
                </Field>
                <Field label={T.stock.note} optional>
                  <input id={`${id}-return-note`} name="note" maxLength={200} />
                </Field>
                <Button type="submit" size="sm" variant="secondary">
                  {T.stock.returnSubmit}
                </Button>
              </ActionForm>
            </details>
            <details className={styles.details}>
              <summary>{T.stock.disposeTitle}</summary>
              <ActionForm action={disposeChemicalAction}>
                <input type="hidden" name="org_id" value={orgId} />
                <input type="hidden" name="stock_id" value={s.id} />
                <Field label={T.stock.quantity(unitText(s.unit))}>
                  <input
                    id={`${id}-dispose-qty`}
                    name="quantity"
                    inputMode="decimal"
                    defaultValue={typed(t.balance)}
                    required
                  />
                </Field>
                <Field label={T.stock.reason}>
                  <input id={`${id}-dispose-reason`} name="reason" maxLength={200} required />
                </Field>
                <Checkbox id={`${id}-dispose-cost`} name="at_our_cost" label={T.stock.ourCost} />
                <Button type="submit" size="sm" variant="danger">
                  {T.stock.disposeSubmit}
                </Button>
              </ActionForm>
            </details>
          </div>
        ) : (
          <span className={ops.hint}>{T.stock.nothingLeft}</span>
        )}
      </td>
    </tr>
  );
}
