import { notFound } from "next/navigation";
import layout from "@/components/portal/page.module.css";
import { TourLoader } from "@/components/portal/tour-loader";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import type { SessionUser } from "@/lib/auth/session";
import { t } from "@/lib/i18n";
import { getTour } from "@/lib/portal/data";
import { signStaffTourImages } from "@/lib/portal/tour-sign";
import { idsToSign, tourNeighbours, tourStart, type TourSection } from "@/lib/portal/tour-view";
import { tourWorldTree } from "@/lib/portal/tree-3d";
import { createClient } from "@/lib/supabase/server";

// The garden tour of the expert and ops (docs/superpowers/specs/
// 2026-12-03-uzman-gezi-design.md): the owner's tour over the parcel's
// published visits and those in review, read and signed with the staff
// member's permissions. The page has checked the section (requireSection);
// row level security limits the parcel to the staff member's org, and a
// parcel it hides is a 404.
//
// ?ziyaret=<visit id> opens that visit; ?agac=<tree id> the panorama nearest
// the tree, turned towards it; ?panorama=<asset id> that panorama; with
// ?dunya=agac the 3D world opens at once in the single-tree mode on the
// ?agac= tree (the expert's tree 3D, "Bahçede gör").
export async function StaffTourPage({
  user,
  section,
  parcelId,
  query,
}: {
  user: SessionUser;
  section: TourSection;
  parcelId: string;
  query: {
    panorama?: string | string[];
    agac?: string | string[];
    ziyaret?: string | string[];
    dunya?: string | string[];
  };
}) {
  const supabase = await createClient();
  const data = await getTour(supabase, parcelId, { audience: "staff" });
  if (!data) notFound();

  const treeId = first(query.agac);
  const tree = treeId ? data.trees.find((tr) => tr.id === treeId) : undefined;
  const start = {
    panoramaId: first(query.panorama) ?? null,
    lookAt: tree?.position ?? null,
    visitId: first(query.ziyaret) ?? null,
    worldTreeId: tourWorldTree(first(query.dunya), treeId, data.trees),
  };
  const point = tourStart(data.visits, start);
  const images = point
    ? await signStaffTourImages(
        supabase,
        user,
        data.parcel.id,
        idsToSign(
          point.panorama,
          tourNeighbours(data.visits[point.visitIndex].panoramas, point.panorama).map(
            (n) => n.panorama,
          ),
          {},
        ),
      )
    : null;

  return (
    <main className={layout.page} data-testid="staff-tour">
      <PageHeader
        title={t.staffTour.title}
        back={{ href: `/${section}/parsel/${parcelId}`, label: data.parcel.name }}
      />
      {data.panoramas.length === 0 ? (
        <EmptyState title={t.staffTour.empty} testId="tour-empty">
          <p>{t.staffTour.emptyBody}</p>
        </EmptyState>
      ) : (
        <TourLoader data={data} start={start} images={images} audience="staff" section={section} />
      )}
    </main>
  );
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
