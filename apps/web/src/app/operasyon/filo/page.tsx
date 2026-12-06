import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { FleetScreen } from "@/components/robots/fleet/fleet-screen";
import { requireFleet } from "@/lib/auth/session";
import { fleetMapText as F } from "@/lib/i18n/messages/fleet-map";
import { opsOrgs } from "@/lib/operations/data";
import { opsHref } from "@/lib/operations/urls";
import { loadFleet, loadFleetParcels } from "@/lib/robots/fleet";
import { isUuid } from "@/lib/supabase/query";
import { createClient } from "@/lib/supabase/server";

// The fleet map (spec 2026-12-04-filo-haritasi-design.md §4): every robot of
// the user's orgs on one map, the attention list first. Ops and field staff
// (the layout lets field staff in for this page only); reads as the user
// (row level security), never the service role. Commands are ops only
// (ops_robot_command checks).
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireFleet();
  const params = await searchParams;
  const supabase = await createClient();
  const [fleet, parcels, orgs] = await Promise.all([
    loadFleet(supabase),
    loadFleetParcels(supabase),
    opsOrgs(supabase, user.id),
  ]);
  const robot = typeof params.robot === "string" && isUuid(params.robot) ? params.robot : null;
  const station =
    typeof params.istasyon === "string" && isUuid(params.istasyon) ? params.istasyon : null;
  const notice = params.bilgi === "command_sent" ? F.panel.commandSent : null;

  return (
    <main className="page">
      <PageHeader title={F.title} lead={F.lead} />
      {fleet.robots.length === 0 ? (
        <EmptyState
          title={F.empty.title}
          testId="fleet-empty"
          action={
            <ButtonLink href={opsHref.robots()} variant="secondary">
              {F.empty.link}
            </ButtonLink>
          }
        >
          <p>{F.empty.body}</p>
        </EmptyState>
      ) : (
        <FleetScreen
          initial={fleet}
          parcels={parcels}
          opsOrgIds={orgs.map((o) => o.id)}
          initialRobotId={robot}
          initialStationId={station}
          notice={notice}
        />
      )}
    </main>
  );
}
