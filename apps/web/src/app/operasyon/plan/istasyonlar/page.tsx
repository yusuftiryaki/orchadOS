import Link from "next/link";
import { ActionForm } from "@/components/back-office/action-form";
import { OrgPicker } from "@/components/back-office/parts";
import { Notice } from "@/components/operations/field";
import ops from "@/components/operations/operations.module.css";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { StationFields } from "@/components/fleet-planner/station-fields";
import { PageHeader } from "@/components/ui/page-header";
import { Panel } from "@/components/ui/panel";
import { Table, cell } from "@/components/ui/table";
import { requireSection } from "@/lib/auth/session";
import { chooseOrg } from "@/lib/back-office/data";
import { firstParam } from "@/lib/back-office/urls";
import { listFleetRobots, listStations, type Station } from "@/lib/fleet-planner/data";
import { planHref, readPlanNotice } from "@/lib/fleet-planner/view";
import { formatNumber } from "@/lib/i18n";
import { fleetPlannerText } from "@/lib/i18n/messages/fleet-planner";
import { opsOrgs } from "@/lib/operations/data";
import { isUuid } from "@/lib/supabase/query";
import { createClient } from "@/lib/supabase/server";
import { saveStationAction } from "../actions";

const T = fleetPlannerText.stations;
const NONE = "—";

// The org's stations (design §5.5; station network spec
// 2026-12-05-istasyon-agi-design.md §9: kind, docking heading, the map picker,
// a fill point only at a depot): list, a new one, and editing one
// (?duzenle=<station>). Saving goes through ops_save_station; the robots'
// home stations are chosen on the robots page.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireSection("operasyon");
  const query = await searchParams;
  const supabase = await createClient();
  const orgs = await opsOrgs(supabase, user.id);
  const org = chooseOrg(orgs, firstParam(query.org));
  const notice = readPlanNotice(query);
  const header = (
    <PageHeader
      title={T.title}
      lead={T.lead}
      back={{ href: planHref.plan(org?.id), label: T.back }}
    />
  );
  if (!org) return <main className="page">{header}</main>;
  const [stations, robots] = await Promise.all([
    listStations(supabase, org.id),
    listFleetRobots(supabase, org.id),
  ]);
  const editId = firstParam(query.duzenle);
  const editing = isUuid(editId ?? "") ? stations.find((s) => s.id === editId) : undefined;

  return (
    <main className="page">
      {header}
      <OrgPicker orgs={orgs} current={org.id} action={planHref.stations()} />
      {notice && <Notice>{notice}</Notice>}
      {stations.length === 0 ? (
        <EmptyState title={T.empty} />
      ) : (
        <Panel plain title={T.title}>
          <Table data-testid="stations-table" label={T.title}>
            <thead>
              <tr>
                <th>{T.columns.name}</th>
                <th>{T.kindColumn}</th>
                <th>{T.columns.position}</th>
                <th>{T.headingColumn}</th>
                <th>{T.columns.slots}</th>
                <th>{T.columns.active}</th>
                <th>{T.storageColumn}</th>
                <th>{T.columns.robots}</th>
                <th>{T.columns.edit}</th>
              </tr>
            </thead>
            <tbody>
              {stations.map((s) => (
                <tr key={s.id} data-station-id={s.id}>
                  <td className={cell.nowrap}>{s.name}</td>
                  <td data-testid="station-kind">
                    <Badge tone={s.kind === "depot" ? "info" : "neutral"}>{T.kinds[s.kind]}</Badge>
                  </td>
                  <td className={cell.nowrap}>
                    {s.lat !== null && s.lon !== null
                      ? T.positionValue(formatNumber(s.lat, 6), formatNumber(s.lon, 6))
                      : NONE}
                  </td>
                  <td className={cell.num}>
                    {s.dockHeading !== null
                      ? T.headingValue(formatNumber(s.dockHeading, 1))
                      : T.headingNone}
                  </td>
                  <td className={cell.num}>{formatNumber(s.chargeSlots)}</td>
                  <td>
                    <Badge tone={s.active ? "success" : "neutral"}>
                      {s.active ? T.active : T.passive}
                    </Badge>
                  </td>
                  <td data-testid="station-storage">
                    <Badge tone={s.chemicalStorage ? "info" : "neutral"}>
                      {s.chemicalStorage ? T.storageYes : T.storageNo}
                    </Badge>
                    {s.fillLat !== null && s.fillLon !== null && (
                      <span className={ops.hint}>
                        {" "}
                        {T.fillValue(formatNumber(s.fillLat, 6), formatNumber(s.fillLon, 6))}
                      </span>
                    )}
                  </td>
                  <td>
                    {robots
                      .filter((r) => r.homeStationId === s.id)
                      .map((r) => r.name)
                      .join(", ") || NONE}
                  </td>
                  <td>
                    <Link href={planHref.stations(org.id, undefined, s.id)}>{T.columns.edit}</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Panel>
      )}

      {editing && (
        <Panel title={T.editTitle(editing.name)} testId="station-edit">
          <StationForm orgId={org.id} station={editing} stations={stations} />
        </Panel>
      )}
      <Panel title={T.newTitle} testId="station-new">
        <StationForm orgId={org.id} stations={stations} />
      </Panel>
    </main>
  );
}

function StationForm({
  orgId,
  station,
  stations,
}: {
  orgId: string;
  station?: Station;
  stations: Station[];
}) {
  const prefix = station ? `station-${station.id}` : "station-new";
  return (
    <ActionForm action={saveStationAction} testId={`${prefix}-form`}>
      <input type="hidden" name="org_id" value={orgId} />
      {station && <input type="hidden" name="station_id" value={station.id} />}
      <StationFields prefix={prefix} station={station} others={stations} />
      <div className={ops.actions}>
        <Button type="submit">{station ? T.save : T.create}</Button>
      </div>
    </ActionForm>
  );
}
