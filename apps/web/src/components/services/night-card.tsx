import { Alert } from "@/components/ui/alert";
import { servicesText as S } from "@/lib/i18n/messages/services";

// workability-v3 (docs/superpowers/specs/2026-12-06-calisma-saatleri-design.md
// §4.2): the parcel's night flags as staff set them, read-only for the owner.
// Nothing when no flag is set.
export function NightCard({
  nightSprayingBlocked,
  nightIrrigated,
}: {
  nightSprayingBlocked: boolean;
  nightIrrigated: boolean;
}) {
  if (!nightSprayingBlocked && !nightIrrigated) return null;
  return (
    <Alert tone="info" title={S.night.title} testId="parcel-night-card">
      <p>{S.night.lead}</p>
      <ul>
        {nightSprayingBlocked && <li>{S.night.sprayingBlocked}</li>}
        {nightIrrigated && <li>{S.night.irrigated}</li>}
      </ul>
      <p>{S.night.change}</p>
    </Alert>
  );
}
