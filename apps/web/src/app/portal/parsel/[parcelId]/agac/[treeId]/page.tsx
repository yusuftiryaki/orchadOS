import { notFound } from "next/navigation";
import { TreeCardView } from "@/components/portal/tree-card";
import { requireSection } from "@/lib/auth/session";
import { demoMediaOptions } from "@/lib/demo/media";
import { getTreeCard } from "@/lib/portal/data";
import { getParcelServiceStatus } from "@/lib/portal-billing/data";
import { listThreads } from "@/lib/portal/questions";
import { loadTree3d } from "@/lib/portal/tree-3d-data";
import { createClient } from "@/lib/supabase/server";

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ parcelId: string; treeId: string }>;
  searchParams: Promise<{ soru?: string; soru_hata?: string }>;
}) {
  const user = await requireSection("portal");
  const [{ parcelId, treeId }, query] = await Promise.all([params, searchParams]);
  const supabase = await createClient();
  const media = await demoMediaOptions(user);
  const card = await getTreeCard(supabase, parcelId, treeId, user.id, media);
  if (!card) notFound();
  // The tree's 3D (docs/3d-dunya.md §12): published visits whose file holds
  // it. Not awaited here: the section streams in behind <Suspense>
  // (tree-3d-async.tsx), so slow header reads do not hold the card.
  const tree3d = loadTree3d(supabase, parcelId, treeId, {
    audience: "owner",
    scope: user.id,
    publicMirror: media.publicMirror,
  }).catch(() => null);
  const [threads, status] = await Promise.all([
    listThreads(supabase, user.id, { parcelId, treeId }),
    // IP14: a removed garden is read-only (docs/bahce-yonetimi.md §5.4).
    user.demo ? null : getParcelServiceStatus(supabase, parcelId),
  ]);
  return (
    <TreeCardView
      card={card}
      tree3d={tree3d}
      questions={{
        threads,
        sent: query.soru === "1",
        error: typeof query.soru_hata === "string" ? query.soru_hata : null,
        demo: user.demo,
        readOnly: status?.status === "removed",
      }}
    />
  );
}
