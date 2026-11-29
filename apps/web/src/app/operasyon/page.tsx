import Link from "next/link";
import { BillingCard } from "@/components/back-office/billing-card";
import { statusTone } from "@/components/ui/status";
import { ForecastNote, NoForecast } from "@/components/operations/forecast-note";
import { ExpertRequests } from "@/components/operations/expert-requests";
import { PendingLidarRegistrations } from "@/components/operations/lidar-registrations";
import { decideLidarRegistrationAction } from "@/components/staff/actions";
import { Pagination, pageOf } from "@/components/ui/pagination";
import { Panel } from "@/components/ui/panel";
import { QueueList, type QueueItem } from "@/components/operations/queue-list";
import { ResultNotice } from "@/components/operations/result-notice";
import { ViewerInvitations } from "@/components/operations/viewer-invitations";
import { VisitTable } from "@/components/operations/visit-table";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Table, cell } from "@/components/ui/table";
import { requireSection } from "@/lib/auth/session";
import { billingSummary } from "@/lib/back-office/data";
import { listFollowups } from "@/lib/expert/followups";
import { listPendingRegistrations } from "@/lib/lidar/registration";
import { formatNumber, t } from "@/lib/i18n";
import { listFieldStaff, listVisits, opsOrgs } from "@/lib/operations/data";
import { listViewerInvitations } from "@/lib/operations/invitations";
import { getKvkkVersions } from "@/lib/operations/kvkk-versions";
import { workabilityText } from "@/lib/i18n/messages/workability";
import { opsServicesText } from "@/lib/i18n/messages/ops-services";
import { serviceDemand } from "@/lib/operations/service-data";
import { serviceHref } from "@/lib/operations/services";
import { opsHref } from "@/lib/operations/urls";
import {
  addDays,
  countByStatus,
  overdueVisits,
  PIPELINE_STATUSES,
  todayIn,
  UPCOMING_DAYS,
  upcomingVisits,
} from "@/lib/operations/visits";
import { listParcels } from "@/lib/parcels";
import { createClient } from "@/lib/supabase/server";
import { countVerdict, loadJobForecasts } from "@/lib/workability/jobs";
import styles from "./dashboard.module.css";

const T = t.operations;

// A badge tone as a queue tone ("highlight" is not a status tone).
const queueTone = (tone: BadgeTone): QueueItem["tone"] => (tone === "highlight" ? "info" : tone);

// Operations dashboard: what needs action today first (late work, the
// customer and payment queues, open requests), then visits by status and the
// parcels with their life cycle status.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireSection("operasyon");
  const supabase = await createClient();
  const now = new Date();
  const params = await searchParams;
  // Staff, invitations and the billing summary wait for the orgs only.
  const orgsP = opsOrgs(supabase, user.id);
  const visitsP = listVisits(supabase);
  // IP20: work planned for tomorrow and the day after.
  const tomorrow = addDays(todayIn(now), 1);
  const dayAfter = addDays(todayIn(now), 2);
  const [
    visits,
    parcels,
    followups,
    kvkkVersions,
    staff,
    invitations,
    billing,
    demand,
    lidarRuns,
    nearJobs,
  ] = await Promise.all([
    visitsP,
    listParcels(supabase),
    listFollowups(supabase, { statuses: ["open", "planned"] }),
    getKvkkVersions(supabase),
    orgsP.then((orgs) => listFieldStaff(supabase, orgs)),
    orgsP.then((orgs) =>
      listViewerInvitations(
        supabase,
        orgs.map((o) => o.id),
      ),
    ),
    orgsP.then((orgs) => billingSummary(supabase, orgs)),
    // IP15: open service requests (weed mowing).
    serviceDemand(supabase),
    // IP16/17: LiDAR registrations the pipeline left for review.
    listPendingRegistrations(supabase),
    Promise.all([orgsP, visitsP]).then(([orgs, all]) =>
      loadJobForecasts(supabase, orgs, tomorrow, dayAfter, all),
    ),
  ]);
  const leads = new Map(staff.map((s) => [s.userId, s.email]));

  const counts = countByStatus(visits);
  const upcoming = upcomingVisits(visits, todayIn(now));
  const overdue = overdueVisits(visits, now);
  const lateReasons = new Map(
    overdue.map((o) => [o.visit.id, T.dashboard.overdueReason[o.reason](o.days)]),
  );
  const parcelPage = pageOf(parcels, params.sayfa);

  return (
    <main className="page">
      <PageHeader
        title={T.dashboard.title}
        actions={
          <>
            <ButtonLink href={opsHref.newVisit()}>{T.nav.newVisit}</ButtonLink>
            <ButtonLink variant="secondary" href={opsHref.newOwner()}>
              {T.nav.newOwner}
            </ButtonLink>
            <ButtonLink variant="secondary" href={opsHref.newParcel()}>
              {T.nav.newParcel}
            </ButtonLink>
          </>
        }
      />
      <ResultNotice params={params} />

      {overdue.length > 0 && (
        <Panel plain title={T.dashboard.overdue} id="overdue">
          <VisitTable
            visits={overdue.map((o) => o.visit)}
            leads={leads}
            late={lateReasons}
            testId="overdue-visits"
          />
        </Panel>
      )}

      {nearJobs.length > 0 && (
        <Panel
          title={workabilityText.dashboard.title}
          actions={
            <ButtonLink variant="secondary" size="sm" href={opsHref.workCalendar()}>
              {workabilityText.dashboard.open}
            </ButtonLink>
          }
        >
          {nearJobs.some((j) => j.day) ? (
            <QueueList
              testId="work-counts"
              label={workabilityText.dashboard.title}
              ordered
              items={[
                {
                  key: "tomorrow",
                  label: workabilityText.dashboard.tomorrow,
                  value: countVerdict(nearJobs, "unsuitable", tomorrow),
                  href: opsHref.workCalendar(),
                  tone: "danger",
                },
                {
                  key: "day_after",
                  label: workabilityText.dashboard.dayAfter,
                  value: countVerdict(nearJobs, "unsuitable", dayAfter),
                  href: opsHref.workCalendar(),
                  tone: "warning",
                },
              ]}
            />
          ) : (
            <NoForecast />
          )}
          <ForecastNote activities={[]} source={nearJobs.find((j) => j.source)?.source} />
        </Panel>
      )}

      {billing && <BillingCard summary={billing} />}

      {demand.length > 0 && (
        <Panel
          title={opsServicesText.title}
          actions={
            <ButtonLink variant="secondary" size="sm" href={serviceHref.queue()}>
              {opsServicesText.nav}
            </ButtonLink>
          }
        >
          <QueueList
            testId="service-counts"
            label={opsServicesText.title}
            items={(["requested", "scheduled", "pre_request"] as const).map((status) => ({
              key: status,
              label: opsServicesText.status[status],
              value: demand.reduce(
                (n, d) =>
                  n +
                  (status === "requested"
                    ? d.requested
                    : status === "scheduled"
                      ? d.scheduled
                      : d.pre_requests),
                0,
              ),
              href: serviceHref.queue({ durum: status }),
              tone:
                status === "pre_request" ? "neutral" : status === "requested" ? "warning" : "info",
            }))}
          />
        </Panel>
      )}

      <Panel
        title={T.dashboard.counts}
        actions={
          overdue.length === 0 ? (
            <Badge tone="success">{T.dashboard.noOverdue}</Badge>
          ) : (
            <Badge tone="danger">{T.dashboard.overdueCount(overdue.length)}</Badge>
          )
        }
      >
        <QueueList
          testId="visit-counts"
          label={T.dashboard.counts}
          // A status breakdown, not a work queue: pipeline order, and each
          // count in its status badge's tone.
          ordered
          items={PIPELINE_STATUSES.map((status) => ({
            key: status,
            label: t.office.sessionStatus[status],
            value: counts[status],
            href: opsHref.visits({ durum: status }),
            tone: queueTone(statusTone(status, "visit")),
          }))}
        />
      </Panel>

      {invitations.length > 0 && (
        <ViewerInvitations
          invitations={invitations}
          today={todayIn(now)}
          kvkkVersions={kvkkVersions}
        />
      )}
      {lidarRuns.length > 0 && (
        <PendingLidarRegistrations runs={lidarRuns} decide={decideLidarRegistrationAction} />
      )}
      {followups.length > 0 && (
        <ExpertRequests
          followups={followups}
          parcels={new Map(parcels.map((p) => [p.id, p.name]))}
          visits={visits.filter((v) => v.status === "planned")}
        />
      )}

      <Panel plain title={T.dashboard.upcoming(UPCOMING_DAYS)} id="upcoming">
        {upcoming.length === 0 ? (
          // "Ziyaret planla" is in the page header; no second link here.
          <EmptyState compact headingLevel={3} title={T.dashboard.noUpcoming} />
        ) : (
          <VisitTable visits={upcoming} leads={leads} testId="upcoming-visits" />
        )}
      </Panel>

      <Panel plain title={T.dashboard.parcels} id="parcels">
        {parcels.length === 0 ? (
          <EmptyState
            compact
            headingLevel={3}
            title={T.dashboard.noParcels}
            action={
              <ButtonLink variant="secondary" size="sm" href={opsHref.newParcel()}>
                {T.nav.newParcel}
              </ButtonLink>
            }
          />
        ) : (
          <>
            <Table data-testid="parcel-list">
              <thead>
                <tr>
                  <th>{t.parcels.columns.name}</th>
                  <th>{t.parcels.columns.status}</th>
                  <th>{t.parcels.columns.location}</th>
                  <th className={cell.num}>{t.parcels.columns.area}</th>
                  <th className={cell.num}>{t.parcels.columns.trees}</th>
                </tr>
              </thead>
              <tbody>
                {parcelPage.rows.map((parcel) => (
                  <tr key={parcel.id} data-parcel-id={parcel.id}>
                    <td className={cell.nowrap}>
                      <Link href={opsHref.parcel(parcel.id)} className={styles.parcelName}>
                        {parcel.name}
                      </Link>
                    </td>
                    <td>
                      <Badge tone={statusTone(parcel.status)}>
                        {t.parcels.status[parcel.status]}
                      </Badge>
                    </td>
                    <td>
                      {[parcel.village, parcel.district, parcel.province]
                        .filter(Boolean)
                        .join(", ")}
                    </td>
                    <td className={cell.num}>
                      {parcel.estimated_area_m2 != null &&
                        `${formatNumber(parcel.estimated_area_m2)} ${t.parcels.areaUnit}`}
                    </td>
                    <td className={cell.num}>
                      {parcel.estimated_tree_count != null &&
                        formatNumber(parcel.estimated_tree_count)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pagination {...parcelPage} href={(p) => `${opsHref.dashboard()}?sayfa=${p}#parcels`} />
          </>
        )}
      </Panel>
    </main>
  );
}
