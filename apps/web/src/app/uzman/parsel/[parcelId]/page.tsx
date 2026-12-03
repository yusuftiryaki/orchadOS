import { ParcelDetail } from "@/components/parcel-detail";
import { ButtonLink } from "@/components/ui/button";
import { requireSection } from "@/lib/auth/session";
import { t } from "@/lib/i18n";
import { staffTourHref } from "@/lib/portal/tour-view";

export default async function Page({ params }: { params: Promise<{ parcelId: string }> }) {
  await requireSection("uzman");
  const { parcelId } = await params;
  return (
    <ParcelDetail
      section="uzman"
      parcelId={parcelId}
      headerActions={
        <ButtonLink
          variant="secondary"
          href={staffTourHref("uzman", parcelId)}
          title={t.staffTour.openHint}
          data-testid="staff-tour-open"
        >
          {t.staffTour.open}
        </ButtonLink>
      }
    />
  );
}
