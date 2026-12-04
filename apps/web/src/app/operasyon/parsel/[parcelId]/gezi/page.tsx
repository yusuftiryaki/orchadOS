import { StaffTourPage } from "@/components/staff/staff-tour-page";
import { requireSection } from "@/lib/auth/session";

// The garden tour of the parcel for ops (components/staff/staff-tour-page.tsx).
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ parcelId: string }>;
  searchParams: Promise<{
    panorama?: string | string[];
    agac?: string | string[];
    ziyaret?: string | string[];
    dunya?: string | string[];
  }>;
}) {
  const user = await requireSection("operasyon");
  const [{ parcelId }, query] = await Promise.all([params, searchParams]);
  return <StaffTourPage user={user} section="operasyon" parcelId={parcelId} query={query} />;
}
