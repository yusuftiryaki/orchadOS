import Link from "next/link";
import styles from "@/components/operations/day-strip.module.css";
import { ForecastNote, NoForecast } from "@/components/operations/forecast-note";
import { ReasonList, VerdictBadge } from "@/components/operations/verdict";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Panel } from "@/components/ui/panel";
import { Table, cell } from "@/components/ui/table";
import { requireSection } from "@/lib/auth/session";
import { t } from "@/lib/i18n";
import { workabilityText } from "@/lib/i18n/messages/workability";
import { opsOrgs } from "@/lib/operations/data";
import { opsHref } from "@/lib/operations/urls";
import { todayIn } from "@/lib/operations/visits";
import { createClient } from "@/lib/supabase/server";
import { isTrend, needsBanCheck, shortDay, slotsText, windowText } from "@/lib/workability/format";
import { calendarRange, countVerdict, jobsSource, loadJobForecasts } from "@/lib/workability/jobs";
import type { Activity } from "@/lib/workability/types";

const T = workabilityText;

// The work calendar (IP20, docs/calisma-takvimi.md §6): planned visits and
// scheduled service jobs of the coming days with their day's forecast,
// unsuitable ones first. Advice only.
export default async function Page() {
  const user = await requireSection("operasyon");
  const supabase = await createClient();
  const orgs = await opsOrgs(supabase, user.id);
  const { from, to } = calendarRange(todayIn(new Date()));
  const rows = await loadJobForecasts(supabase, orgs, from, to);
  const activities = (
    ["scan", "mowing", "spraying", "tillage"] as const satisfies Activity[]
  ).filter((a) => rows.some((r) => r.job.activity === a));
  const known = rows.some((r) => r.day);

  return (
    <main className="page">
      <PageHeader title={T.title} lead={T.lead} />
      {rows.length === 0 ? (
        <EmptyState title={T.jobs.empty} />
      ) : (
        <Panel
          plain
          title={T.jobs.listTitle}
          description={
            known
              ? T.jobs.summary(countVerdict(rows, "unsuitable"), countVerdict(rows, "risky"))
              : undefined
          }
        >
          {!known && <NoForecast />}
          <Table className={styles.jobs} data-testid="work-calendar" label={T.jobs.listTitle}>
            <thead>
              <tr>
                <th>{T.jobs.columns.day}</th>
                <th>{T.jobs.columns.verdict}</th>
                <th>{T.jobs.columns.job}</th>
                <th>{T.jobs.columns.parcel}</th>
                <th>{T.jobs.columns.window}</th>
                <th>{T.jobs.columns.reasons}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ job, day, walk }) => (
                <tr
                  key={`${job.type}-${job.id}`}
                  data-job-id={job.id}
                  data-verdict={day?.verdict ?? "none"}
                  className={day && isTrend(day) ? styles.faded : undefined}
                >
                  <td className={cell.nowrap}>{shortDay(job.day)}</td>
                  <td>
                    {day ? <VerdictBadge verdict={day.verdict} walk={walk?.verdict} /> : T.none}
                  </td>
                  <td>
                    <Link href={job.href}>
                      {job.service
                        ? T.jobs.service(job.service.name, job.service.number)
                        : job.kind && t.operations.visitKind[job.kind]}
                    </Link>
                  </td>
                  <td className={cell.nowrap}>
                    <Link href={opsHref.parcel(job.parcelId)}>{job.parcelName}</Link>
                  </td>
                  <td className={cell.nowrap} data-label={T.jobs.columns.window}>
                    {(day && (slotsText(day) ?? windowText(day))) ?? "—"}
                  </td>
                  <td className={styles.reasonCell}>
                    {day && <ReasonList reasons={day.reasons} />}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Panel>
      )}
      <ForecastNote
        activities={activities}
        source={jobsSource(rows)}
        banCheck={rows.some((r) => needsBanCheck(r.job.activity, r.job.day))}
        versions={rows.flatMap((r) => (r.version ? [r.version] : []))}
      />
    </main>
  );
}
