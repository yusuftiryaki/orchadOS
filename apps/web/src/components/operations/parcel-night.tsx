import { saveNightSettingAction } from "@/app/operasyon/hizmet/actions";
import { ActionForm } from "@/components/back-office/action-form";
import { when } from "@/components/back-office/parts";
import { Notice } from "@/components/operations/field";
import ops from "@/components/operations/operations.module.css";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/field";
import { Panel } from "@/components/ui/panel";
import { opsServicesText } from "@/lib/i18n/messages/ops-services";
import type { NightSettingRow } from "@/lib/operations/service-data";
import { readServiceNotice } from "@/lib/operations/services";

const S = opsServicesText;
const N = S.night;

// workability-v3 (docs/superpowers/specs/2026-12-06-calisma-saatleri-design.md
// §4.2): the parcel's night flags on the ops parcel page. Field staff and ops
// write (row level security); the owner sees them on the portal.
export function ParcelNight({
  parcelId,
  setting,
  params,
}: {
  parcelId: string;
  setting: NightSettingRow | null;
  params: Record<string, string | string[] | undefined>;
}) {
  const saved = readServiceNotice(params) === "night_setting_saved";
  return (
    <Panel title={N.title} description={N.lead} id="gece" testId="parcel-night">
      {saved && <Notice>{S.notices.night_setting_saved}</Notice>}
      <ActionForm action={saveNightSettingAction} testId="night-setting-form">
        <input type="hidden" name="parcel_id" value={parcelId} />
        <Checkbox
          id="night-spraying-blocked"
          name="night_spraying_blocked"
          defaultChecked={setting?.night_spraying_blocked ?? false}
          label={N.sprayingBlocked}
          hint={N.sprayingBlockedHint}
        />
        <Checkbox
          id="night-irrigated"
          name="night_irrigated"
          defaultChecked={setting?.night_irrigated ?? false}
          label={N.irrigated}
          hint={N.irrigatedHint}
        />
        {setting && <p className={ops.formNote}>{N.updatedAt(when(setting.updated_at))}</p>}
        <div className={ops.actions}>
          <Button type="submit" variant="secondary">
            {N.save}
          </Button>
        </div>
      </ActionForm>
    </Panel>
  );
}
