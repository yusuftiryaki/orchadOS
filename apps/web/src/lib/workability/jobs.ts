import type { Client } from "@/lib/supabase/types";
import { fetchAll } from "@/lib/supabase/query";
import { listVisits, type OpsOrg, type Visit } from "@/lib/operations/data";
import { opsHref } from "@/lib/operations/urls";
import { serviceHref } from "@/lib/operations/services";
import { addDays, type VisitKind } from "@/lib/operations/visits";
import { loadWorkForecast, workDays, type WorkDays } from "./data";
import { PARAMS } from "./params";
import type { ParcelForecast } from "./schema";
import type { Activity, DayAssessment, Verdict } from "./types";

// Planned field work of the coming days with the forecast of its day
// (docs/calisma-takvimi.md §6): planned visits and scheduled service requests
// that the engine has an activity for.

export interface Job {
  id: string;
  type: "visit" | "service";
  parcelId: string;
  parcelName: string;
  day: string;
  activity: Activity;
  platform: string | null;
  // Visits: the kind; services: the service name and the request number.
  kind?: VisitKind;
  service?: { name: string; number: string };
  href: string;
}

export interface JobForecast {
  job: Job;
  // Null: no forecast for that day ("Tahmin yok").
  day: DayAssessment | null;
  // On foot, when the platform is not chosen and the verdict differs.
  walk: DayAssessment | null;
  source: string | null;
  version: string | null;
}

export function visitJobs(visits: Visit[], orgIds: Set<string>, from: string, to: string): Job[] {
  return visits
    .filter(
      (v) =>
        v.status === "planned" &&
        v.planned_date !== null &&
        v.planned_date >= from &&
        v.planned_date <= to &&
        orgIds.has(v.org_id),
    )
    .map((v) => ({
      id: v.id,
      type: "visit" as const,
      parcelId: v.parcel_id,
      parcelName: v.parcel_name,
      day: v.planned_date!,
      activity: "scan" as const,
      platform: v.scan_platform,
      kind: v.kind as VisitKind,
      href: opsHref.visit(v.id),
    }));
}

// Service operations the engine has rules for (robot services: workability-v3).
export const serviceActivity = (operationKind: string | undefined): Activity | null =>
  operationKind === "mowing" || operationKind === "spraying" || operationKind === "tillage"
    ? operationKind
    : null;

// Scheduled service requests of the user's ops orgs.
export async function serviceJobs(
  supabase: Client,
  orgIds: string[],
  from: string,
  to: string,
): Promise<Job[]> {
  if (orgIds.length === 0) return [];
  const rows = await fetchAll((a, b) =>
    supabase
      .from("service_request")
      .select(
        "id, number, parcel_id, scheduled_date, parcel(name), service_type(name, operation_kind)",
      )
      .eq("status", "scheduled")
      .in("org_id", orgIds)
      .gte("scheduled_date", from)
      .lte("scheduled_date", to)
      .order("id")
      .range(a, b),
  );
  return rows.flatMap((r) => {
    const activity = serviceActivity(r.service_type?.operation_kind);
    if (!activity || !r.scheduled_date) return [];
    return {
      id: r.id,
      type: "service" as const,
      parcelId: r.parcel_id,
      parcelName: r.parcel?.name ?? "",
      day: r.scheduled_date,
      activity,
      platform: null,
      service: { name: r.service_type?.name ?? "", number: r.number },
      href: serviceHref.request(r.id),
    };
  });
}

// The verdict of each job's day, worst news first: unsuitable, then by day.
export function jobForecasts(jobs: Job[], forecasts: Map<string, ParcelForecast>): JobForecast[] {
  const cache = new Map<string, WorkDays | null>();
  const daysOf = (job: Job) => {
    const key = `${job.parcelId} ${job.activity} ${job.platform ?? ""}`;
    let days = cache.get(key);
    if (days === undefined) {
      days = workDays(forecasts.get(job.parcelId), job.activity, job.platform);
      cache.set(key, days);
    }
    return days;
  };
  return jobs
    .map((job) => {
      const days = daysOf(job);
      const day = days?.days.find((d) => d.day === job.day) ?? null;
      const walk = days?.walkDays?.find((d) => d.day === job.day) ?? null;
      return {
        job,
        day,
        walk: walk && day && walk.verdict !== day.verdict ? walk : null,
        source: days?.source ?? null,
        version: days?.version ?? null,
      };
    })
    .sort(
      (a, b) =>
        Number(b.day?.verdict === "unsuitable") - Number(a.day?.verdict === "unsuitable") ||
        a.job.day.localeCompare(b.job.day) ||
        a.job.parcelName.localeCompare(b.job.parcelName, "tr") ||
        a.job.id.localeCompare(b.job.id),
    );
}

export function countVerdict(rows: JobForecast[], verdict: Verdict, day?: string): number {
  return rows.filter((r) => r.day?.verdict === verdict && (!day || r.job.day === day)).length;
}

// The source the attribution names: synthetic only when every forecast shown is.
export function jobsSource(rows: JobForecast[]): "synthetic" | null {
  const shown = rows.filter((r) => r.day);
  return shown.length > 0 && shown.every((r) => r.source === "synthetic") ? "synthetic" : null;
}

// The jobs of [from, to] with their forecasts. Given visits are reused.
export async function loadJobForecasts(
  supabase: Client,
  orgs: OpsOrg[],
  from: string,
  to: string,
  visits?: Visit[],
): Promise<JobForecast[]> {
  const orgIds = orgs.map((o) => o.id);
  const [planned, services] = await Promise.all([
    visits ?? listVisits(supabase, { status: "planned" }),
    serviceJobs(supabase, orgIds, from, to),
  ]);
  const jobs = [...visitJobs(planned, new Set(orgIds), from, to), ...services];
  if (jobs.length === 0) return [];
  const forecasts = await loadWorkForecast(
    supabase,
    jobs.map((j) => j.parcelId),
  );
  return jobForecasts(jobs, forecasts);
}

export function calendarRange(today: string): { from: string; to: string } {
  return { from: today, to: addDays(today, PARAMS.lastDay) };
}
