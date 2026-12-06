import Link from "next/link";
import type { ReactNode } from "react";
import { ActionForm } from "@/components/back-office/action-form";
import { Facts, OrgPicker, when } from "@/components/back-office/parts";
import { Field, Notice } from "@/components/operations/field";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Select } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { Panel } from "@/components/ui/panel";
import { Table, cell } from "@/components/ui/table";
import { requireSection } from "@/lib/auth/session";
import { chooseOrg } from "@/lib/back-office/data";
import { boHref, firstParam } from "@/lib/back-office/urls";
import {
  latestRuns,
  listFleetRobots,
  listOpenAssignments,
  listOpenMowingRequests,
  listPlanLegs,
  listRelocations,
  listStations,
  listWarnings,
  plannerSwitches,
  type PlanWarningRow,
} from "@/lib/fleet-planner/data";
import {
  legStrip,
  relocationActions,
  relocationReasonText,
  relocationStatusText,
  type LegNames,
  type PlanLeg,
  type Relocation,
} from "@/lib/fleet-planner/legs";
import {
  buildGrid,
  moveDays,
  planDays,
  planHref,
  readPlanNotice,
  reasonLines,
  runCounts,
  runReasonText,
  slotRange,
  waitingRequests,
  warningDetail,
  warningExplanation,
  warningLabel,
  type GridItem,
  type PlanRobot,
} from "@/lib/fleet-planner/view";
import { formatNumber } from "@/lib/i18n";
import { fleetPlannerText } from "@/lib/i18n/messages/fleet-planner";
import { opsOrgs } from "@/lib/operations/data";
import { serviceHref } from "@/lib/operations/services";
import { todayIn } from "@/lib/operations/visits";
import { createClient } from "@/lib/supabase/server";
import { shortDay } from "@/lib/workability/format";
import {
  completeVehicleRelocationAction,
  decideRelocationAction,
  lockAssignmentAction,
  moveAssignmentAction,
  runFleetPlannerAction,
} from "./actions";
import styles from "./plan.module.css";

const T = fleetPlannerText;
const NONE = "—";

const STATUS_TONE: Record<string, BadgeTone> = {
  proposed: "info",
  committed: "success",
  dispatched: "highlight",
};

const RUN_TONE: Record<string, BadgeTone> = {
  running: "info",
  done: "success",
  failed: "danger",
};

// The fleet plan (design §5.5) of one ops org: the last run with "Şimdi
// planla", the robot × day grid of open assignments (today + 14 days) with
// lock, move and "Neden?", and the warnings of the latest done run plus the
// open mowing requests waiting for the nightly plan. ?org=<org>.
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
  const notice = readPlanNotice(query);
  const header = (
    <PageHeader
      title={T.title}
      lead={T.lead}
      actions={
        org && (
          <>
            <ButtonLink variant="secondary" href={planHref.stations(org.id)}>
              {T.stationsLink}
            </ButtonLink>
            <ButtonLink variant="secondary" href={planHref.network(org.id)}>
              {T.networkLink}
            </ButtonLink>
          </>
        )
      }
    />
  );
  if (!org) {
    return <main className="page">{header}</main>;
  }
  const switches = await plannerSwitches(supabase, org.id);
  if (!switches.planner) {
    return (
      <main className="page">
        {header}
        <OrgPicker orgs={orgs} current={org.id} action={planHref.plan()} />
        {notice && <Notice>{notice}</Notice>}
        <EmptyState
          title={T.off.title}
          testId="plan-off"
          action={
            <ButtonLink variant="secondary" href={boHref.settings({}, org.id)}>
              {T.off.link}
            </ButtonLink>
          }
        >
          <p>{T.off.body}</p>
        </EmptyState>
      </main>
    );
  }

  const today = todayIn(new Date());
  // Station network on: the day's legs, the relocations, station names.
  const network = switches.network;
  const [runs, robots, assignments, requests, legs, relocations, stations] = await Promise.all([
    latestRuns(supabase, org.id),
    listFleetRobots(supabase, org.id),
    listOpenAssignments(supabase, org.id),
    listOpenMowingRequests(supabase, org.id),
    network ? listPlanLegs(supabase, org.id, today) : Promise.resolve([] as PlanLeg[]),
    network ? listRelocations(supabase, org.id) : Promise.resolve([] as Relocation[]),
    network ? listStations(supabase, org.id) : Promise.resolve([]),
  ]);
  const warnings = runs.lastDone ? await listWarnings(supabase, runs.lastDone.id) : [];
  const stationNames = new Map(stations.map((st) => [st.id, st.name]));
  const legNames: LegNames = {
    stations: stationNames,
    jobs: new Map(assignments.map((a) => [a.id, a.requestNumber])),
  };
  const days = planDays(today);
  const robotNames = new Map(robots.map((r) => [r.id, r.name]));
  const activeRobots: PlanRobot[] = robots.filter((r) => r.active);
  // A move may name only an active robot with a home station.
  const movable = robots.filter((r) => r.active && r.homeStationId);
  const grid = buildGrid(assignments, activeRobots, days, robotNames);
  const waiting = waitingRequests(
    requests,
    new Set(assignments.map((a) => a.serviceRequestId)),
    new Set(warnings.flatMap((w) => (w.serviceRequestId ? [w.serviceRequestId] : []))),
  );
  const last = runs.last;
  const counts = last ? runCounts(last.resultSummary) : null;

  return (
    <main className="page">
      {header}
      <OrgPicker orgs={orgs} current={org.id} action={planHref.plan()} />
      {notice && <Notice>{notice}</Notice>}

      <Panel title={T.run.title} testId="plan-last-run">
        {last && counts ? (
          <Facts
            rows={[
              [T.run.at, when(last.startedAt)],
              [
                T.run.why,
                [
                  T.run.trigger[last.trigger] ?? last.trigger,
                  T.run.mode[last.mode] ?? last.mode,
                  runReasonText(last.reason),
                ]
                  .filter(Boolean)
                  .join(", "),
              ],
              [
                T.run.status,
                <Badge key="status" tone={RUN_TONE[last.status] ?? "neutral"}>
                  {T.run.statusLabel[last.status] ?? last.status}
                </Badge>,
              ],
              ...(last.status === "done"
                ? ([
                    [
                      T.run.result,
                      <span key="result" data-testid="plan-run-result">
                        {T.run.resultValue(
                          formatNumber(counts.changed),
                          formatNumber(counts.inserted),
                          formatNumber(counts.committed),
                          formatNumber(counts.dispatched),
                        )}
                        {"; "}
                        {T.run.warnings(formatNumber(counts.warnings))}
                      </span>,
                    ],
                  ] as [string, ReactNode][])
                : []),
              ...(last.error ? ([[T.run.error, last.error]] as [string, string][]) : []),
            ]}
          />
        ) : (
          <p className={styles.hint}>{T.run.none}</p>
        )}
        <ActionForm action={runFleetPlannerAction} testId="plan-run-now">
          <input type="hidden" name="org_id" value={org.id} />
          <div className={styles.runBar}>
            <Button type="submit" variant="secondary">
              {T.run.runNow}
            </Button>
            <p className={styles.hint}>{T.run.runNowHint}</p>
          </div>
        </ActionForm>
      </Panel>

      <Panel plain title={T.grid.title} description={T.grid.lead} testId="plan-grid">
        {activeRobots.length === 0 && <p className={styles.hint}>{T.grid.noActiveRobots}</p>}
        <Table className={styles.grid} label={T.grid.label}>
          <thead>
            <tr>
              <th scope="col">{T.grid.robot}</th>
              {days.map((d) => (
                <th key={d} scope="col" className={d === today ? styles.today : undefined}>
                  <span className={styles.dayHead}>
                    {shortDay(d)}
                    {d === today && <span className={styles.sub}>{T.grid.today}</span>}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.map((row) => (
              <tr key={row.robotId ?? "none"} data-robot-id={row.robotId ?? "none"}>
                <th scope="row" className={cell.nowrap}>
                  {row.name}
                </th>
                {row.cells.map((items, i) => (
                  <td
                    key={days[i]}
                    data-day={days[i]}
                    className={days[i] === today ? styles.today : undefined}
                  >
                    {network && row.robotId && (
                      <LegStrip legs={legs} robotId={row.robotId} day={days[i]} names={legNames} />
                    )}
                    {items.length === 0 ? (
                      <>
                        <span className={styles.empty} aria-hidden="true">
                          {NONE}
                        </span>
                        <span className="sr-only">{T.grid.empty}</span>
                      </>
                    ) : (
                      <ul className={styles.jobs}>
                        {items.map((item) => (
                          <Job
                            key={`${item.assignment.id}-${item.dayIndex}`}
                            item={item}
                            orgId={org.id}
                            today={today}
                            firstColumn={i === 0}
                            robots={movable}
                            robotNames={robotNames}
                          />
                        ))}
                      </ul>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </Table>
      </Panel>

      {network && (
        <RelocationPanel
          orgId={org.id}
          relocations={relocations}
          robotNames={robotNames}
          stationNames={stationNames}
        />
      )}

      <Panel plain title={T.warnings.title} description={T.warnings.lead} testId="plan-warnings">
        {warnings.length === 0 && waiting.length === 0 ? (
          <EmptyState compact headingLevel={3} title={T.warnings.none} />
        ) : (
          <Table label={T.warnings.title}>
            <thead>
              <tr>
                <th>{T.warnings.columns.code}</th>
                <th>{T.warnings.columns.request}</th>
                <th>{T.warnings.columns.robot}</th>
                <th>{T.warnings.columns.detail}</th>
              </tr>
            </thead>
            <tbody>
              {warnings.map((w) => (
                <WarningRow key={w.id} warning={w} robotNames={robotNames} />
              ))}
              {waiting.map((r) => (
                <tr key={r.id} data-code="waiting">
                  <td>
                    <Badge tone="neutral">{T.warnings.waiting}</Badge>
                    <span className={styles.explain}>{T.warnings.waitingHint}</span>
                  </td>
                  <td className={cell.nowrap}>
                    <Link href={serviceHref.request(r.id)}>{r.number}</Link>
                    <span className={styles.explain}>{r.parcelName}</span>
                  </td>
                  <td>{NONE}</td>
                  <td>{NONE}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Panel>
    </main>
  );
}

// Station network: the robot day's legs as a strip (spec §9).
function LegStrip({
  legs,
  robotId,
  day,
  names,
}: {
  legs: PlanLeg[];
  robotId: string;
  day: string;
  names: LegNames;
}) {
  const pieces = legStrip(legs, robotId, day, names);
  if (pieces.length === 0) return null;
  return (
    <ol className={styles.legs} aria-label={T.legs.label} data-testid="plan-legs">
      {pieces.map((p) => (
        <li
          key={p.id}
          className={styles.leg}
          data-kind={p.kind}
          data-status={p.status}
          data-relocation={p.relocation || undefined}
          title={p.title}
        >
          {p.label}
        </li>
      ))}
    </ol>
  );
}

// Station network: relocation proposals and open relocations with Onayla /
// Reddet and "Araçla taşındı" (spec §5.5, §6.5, §9).
function RelocationPanel({
  orgId,
  relocations,
  robotNames,
  stationNames,
}: {
  orgId: string;
  relocations: Relocation[];
  robotNames: Map<string, string>;
  stationNames: Map<string, string>;
}) {
  const R = T.relocations;
  const station = (id: string | null) =>
    (id ? stationNames.get(id) : undefined) ?? T.legs.unknownStation;
  return (
    <Panel plain title={R.title} description={R.lead} testId="plan-relocations">
      {relocations.length === 0 ? (
        <EmptyState compact headingLevel={3} title={R.none} />
      ) : (
        <Table label={R.title}>
          <thead>
            <tr>
              <th>{R.columns.robot}</th>
              <th>{R.columns.way}</th>
              <th>{R.columns.why}</th>
              <th>{R.columns.status}</th>
              <th>{R.columns.actions}</th>
            </tr>
          </thead>
          <tbody>
            {relocations.map((r) => {
              const robot = robotNames.get(r.robotId) ?? T.reason.unknownRobot;
              const can = relocationActions(r);
              return (
                <tr key={r.id} data-relocation-id={r.id} data-status={r.status}>
                  <td className={cell.nowrap}>{robot}</td>
                  <td>{R.way(station(r.fromStationId), station(r.toStationId))}</td>
                  <td>{relocationReasonText(r, robot, stationNames)}</td>
                  <td>
                    <Badge
                      tone={
                        r.status === "failed"
                          ? "danger"
                          : r.status === "proposed"
                            ? "info"
                            : "success"
                      }
                    >
                      {relocationStatusText(r)}
                    </Badge>
                  </td>
                  <td>
                    <div className={styles.relocationActions}>
                      {can.decide && (
                        <>
                          <ActionForm action={decideRelocationAction} inline>
                            <input type="hidden" name="org_id" value={orgId} />
                            <input type="hidden" name="relocation_id" value={r.id} />
                            <input type="hidden" name="approve" value="true" />
                            <Button type="submit" size="sm" variant="secondary">
                              {R.approve}
                            </Button>
                          </ActionForm>
                          <ActionForm action={decideRelocationAction} inline>
                            <input type="hidden" name="org_id" value={orgId} />
                            <input type="hidden" name="relocation_id" value={r.id} />
                            <input type="hidden" name="approve" value="false" />
                            <Button type="submit" size="sm" variant="quiet">
                              {R.reject}
                            </Button>
                          </ActionForm>
                        </>
                      )}
                      {can.vehicle && (
                        <ActionForm action={completeVehicleRelocationAction} inline>
                          <input type="hidden" name="org_id" value={orgId} />
                          <input type="hidden" name="relocation_id" value={r.id} />
                          <Button type="submit" size="sm" variant="quiet" title={R.vehicleHint}>
                            {R.vehicle}
                          </Button>
                        </ActionForm>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
    </Panel>
  );
}

function WarningRow({
  warning: w,
  robotNames,
}: {
  warning: PlanWarningRow;
  robotNames: Map<string, string>;
}) {
  const explain = warningExplanation(w.code, w.detail);
  const detail = warningDetail(w.detail);
  return (
    <tr data-code={w.code}>
      <td>
        <Badge tone="warning">{warningLabel(w.code, w.detail)}</Badge>
        {explain && <span className={styles.explain}>{explain}</span>}
      </td>
      <td className={cell.nowrap}>
        {w.serviceRequestId ? (
          <>
            <Link href={serviceHref.request(w.serviceRequestId)}>
              {w.requestNumber ?? w.serviceRequestId}
            </Link>
            {w.parcelName && <span className={styles.explain}>{w.parcelName}</span>}
          </>
        ) : (
          NONE
        )}
      </td>
      <td className={cell.nowrap}>
        {w.robotId ? (robotNames.get(w.robotId) ?? T.reason.unknownRobot) : NONE}
      </td>
      <td>{detail || NONE}</td>
    </tr>
  );
}

// One job in one day cell: request, parcel, hours, status, lock; for an
// assignment not yet dispatched the lock and move forms; "Neden?" always.
function Job({
  item,
  orgId,
  today,
  firstColumn,
  robots,
  robotNames,
}: {
  item: GridItem;
  orgId: string;
  today: string;
  firstColumn: boolean;
  robots: PlanRobot[];
  robotNames: Map<string, string>;
}) {
  const a = item.assignment;
  const actionable = a.status === "proposed" || a.status === "committed";
  // Forms only on the job's first day shown: a multi-day job has one set.
  const first = item.dayIndex === 1 || firstColumn;
  const lines = reasonLines(a.reason, robotNames);
  const moveOptions = moveDays(today, a.startDay);
  const formId = `move-${a.id}`;
  return (
    <li
      className={styles.job}
      data-assignment-id={a.id}
      data-locked={a.locked}
      data-rental={a.rental || undefined}
    >
      <div className={styles.jobHead}>
        <Link href={serviceHref.request(a.serviceRequestId)}>{a.requestNumber}</Link>
        <span className={styles.sub}>{a.parcelName}</span>
      </div>
      <span className={styles.sub}>
        {item.slot ? slotRange(item.slot) : T.grid.noSlot}
        {item.dayTotal > 1 && ` · ${T.grid.dayOf(item.dayIndex, item.dayTotal)}`}
      </span>
      <span className={styles.badges}>
        <Badge tone={STATUS_TONE[a.status] ?? "neutral"}>{T.status[a.status] ?? a.status}</Badge>
        {a.locked && <Badge tone="neutral">{T.locked}</Badge>}
        {a.rental && <Badge tone="info">{T.grid.rental}</Badge>}
      </span>
      {first && (
        <div className={styles.jobActions}>
          {/* A lock without a robot (a day ops gave) is moved, not unlocked. */}
          {actionable && !(a.locked && a.robotId === null) && (
            <ActionForm action={lockAssignmentAction} inline>
              <input type="hidden" name="org_id" value={orgId} />
              <input type="hidden" name="assignment_id" value={a.id} />
              <input type="hidden" name="locked" value={String(!a.locked)} />
              <Button type="submit" size="sm" variant="quiet">
                {a.locked ? T.actions.unlock : T.actions.lock}
              </Button>
            </ActionForm>
          )}
          {actionable && (
            <details className={styles.details}>
              <summary>{T.actions.move}</summary>
              <ActionForm action={moveAssignmentAction}>
                <input type="hidden" name="org_id" value={orgId} />
                <input type="hidden" name="assignment_id" value={a.id} />
                <div className={styles.moveForm}>
                  <p className={styles.sub}>{T.actions.moveHint}</p>
                  <Field label={T.actions.day}>
                    <Select
                      id={`${formId}-day`}
                      name="day"
                      defaultValue={moveOptions.includes(a.startDay) ? a.startDay : undefined}
                    >
                      {moveOptions.map((d) => (
                        <option key={d} value={d}>
                          {d === today ? `${shortDay(d)} (${T.grid.today})` : shortDay(d)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label={T.actions.robot} optional>
                    <Select
                      id={`${formId}-robot`}
                      name="robot_id"
                      defaultValue={
                        a.robotId && robots.some((r) => r.id === a.robotId) ? a.robotId : ""
                      }
                    >
                      <option value="">{T.actions.noRobot}</option>
                      {robots.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Button type="submit" size="sm" variant="secondary">
                    {T.actions.moveSubmit}
                  </Button>
                </div>
              </ActionForm>
            </details>
          )}
          <details className={styles.details} data-testid="plan-why">
            <summary>{T.actions.why}</summary>
            <ul className={styles.reason}>
              {lines.map((l, i) => (
                <li key={i}>
                  {l.label && <strong>{l.label}: </strong>}
                  {l.text}
                </li>
              ))}
            </ul>
          </details>
        </div>
      )}
    </li>
  );
}
