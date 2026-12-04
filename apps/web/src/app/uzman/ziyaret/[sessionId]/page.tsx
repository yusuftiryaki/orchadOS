import { notFound } from "next/navigation";
import { bulkMessages } from "@/components/expert/bulk-approve";
import { ReviewView } from "@/components/expert/review-view";
import { OwnWorkNotice } from "@/components/services/own-work-notice";
import { requireSection } from "@/lib/auth/session";
import { followupMessage, listFollowups } from "@/lib/expert/followups";
import { loadReview, loadTreeDetail } from "@/lib/expert/review";
import { matchesFilter } from "@/lib/expert/summary";
import { parseFilter } from "@/lib/expert/urls";
import { t } from "@/lib/i18n";
import { loadStaffWorld, loadTreeLidar } from "@/lib/lidar/staff";
import { createMediaSigner } from "@/lib/media/signer";
import { staffSignScope } from "@/lib/portal/tour-sign";
import { loadTree3d } from "@/lib/portal/tree-3d-data";
import { loadOwnWork } from "@/lib/services/data";
import { createClient } from "@/lib/supabase/server";

// Tree-by-tree review of one visit: ?filtre= list filter, ?agac= selected tree.
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ sessionId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireSection("uzman");
  const { sessionId } = await params;
  const query = await searchParams;
  const supabase = await createClient();
  const ctx = await loadReview(supabase, sessionId);
  if (!ctx) notFound();

  const filter = parseFilter(query.filtre);
  const selected =
    ctx.trees.find((tree) => tree.id === query.agac) ??
    ctx.trees.find((tree) => matchesFilter(tree, filter)) ??
    null;
  const visitIds = [ctx.session.id, ...(ctx.previous ? [ctx.previous.id] : [])];
  // The selected tree's 3D (docs/3d-dunya.md §12), the reviewed visit first.
  // Not awaited: it streams in behind <Suspense> (tree-3d-async.tsx).
  const tree3d = selected
    ? loadTree3d(supabase, ctx.session.parcelId, selected.id, {
        audience: "staff",
        scope: staffSignScope(user.id),
        preferredVisitId: ctx.session.id,
      }).catch(() => null)
    : null;
  const [detail, followups, ownWork, lidar, world] = await Promise.all([
    selected
      ? loadTreeDetail(supabase, ctx, selected.id, createMediaSigner(supabase, { scope: user.id }))
      : null,
    listFollowups(supabase, { parcelIds: [ctx.session.parcelId] }),
    loadOwnWork(supabase, ctx.session.parcelId, ctx.session.time),
    selected ? loadTreeLidar(supabase, ctx.session.parcelId, visitIds, selected.id) : null,
    loadStaffWorld(supabase, ctx.session.parcelId),
  ]);

  const r = t.expert.review;
  let error: string | null = null;
  if (typeof query.hata === "string") {
    error = r.errors[query.hata] ?? r.errors.write_failed;
    if (typeof query.metrik === "string") {
      const [code, reason] = query.metrik.split(":");
      const metric = ctx.allMetrics.find((m) => m.code === code);
      const describe = r.metricError[reason as keyof typeof r.metricError];
      if (metric && describe) error = describe(metric.name);
    }
  }
  const findingError =
    typeof query.bulgu_hata === "string"
      ? (t.expert.findings.errors[query.bulgu_hata] ?? t.expert.findings.errors.write_failed)
      : null;

  return (
    <ReviewView
      ctx={ctx}
      filter={filter}
      selected={selected}
      detail={detail}
      messages={{ error, findingError, saved: query.kayit === "1", bulk: bulkMessages(query) }}
      followups={followups}
      followupMessage={followupMessage(query)}
      lidar={lidar}
      lidarMessage={typeof query.lidar === "string" ? query.lidar : null}
      world={world}
      tree3d={tree3d}
      canDecideLidar={user.roles.orgRoles.includes("ops")}
      notice={<OwnWorkNotice days={ownWork} />}
    />
  );
}
