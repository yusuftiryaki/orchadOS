import Link from "next/link";
import { ActionForm } from "@/components/back-office/action-form";
import { OrgPicker } from "@/components/back-office/parts";
import { Field, Notice } from "@/components/operations/field";
import ops from "@/components/operations/operations.module.css";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Checkbox } from "@/components/ui/field";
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

// A degree as typed in Turkey ("38,4237").
const degree = (v: number | null) => (v === null ? "" : String(v).replace(".", ","));

// The org's stations (design §5.5): list, a new one, and editing one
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
                <th>{T.columns.position}</th>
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
                  <td className={cell.nowrap}>
                    {s.lat !== null && s.lon !== null
                      ? T.positionValue(formatNumber(s.lat, 6), formatNumber(s.lon, 6))
                      : NONE}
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
          <StationForm orgId={org.id} station={editing} />
        </Panel>
      )}
      <Panel title={T.newTitle} testId="station-new">
        <StationForm orgId={org.id} />
      </Panel>
    </main>
  );
}

function StationForm({ orgId, station }: { orgId: string; station?: Station }) {
  const prefix = station ? `station-${station.id}` : "station-new";
  return (
    <ActionForm action={saveStationAction} testId={`${prefix}-form`}>
      <input type="hidden" name="org_id" value={orgId} />
      {station && <input type="hidden" name="station_id" value={station.id} />}
      <div className={ops.grid}>
        <Field label={T.name}>
          <input
            id={`${prefix}-name`}
            name="name"
            maxLength={80}
            defaultValue={station?.name ?? ""}
            required
          />
        </Field>
        <Field label={T.lat} hint={T.latHint}>
          <input
            id={`${prefix}-lat`}
            name="lat"
            inputMode="decimal"
            defaultValue={degree(station?.lat ?? null)}
            required
          />
        </Field>
        <Field label={T.lon} hint={T.lonHint}>
          <input
            id={`${prefix}-lon`}
            name="lon"
            inputMode="decimal"
            defaultValue={degree(station?.lon ?? null)}
            required
          />
        </Field>
        <Field label={T.slots} hint={T.slotsHint}>
          <input
            id={`${prefix}-slots`}
            name="charge_slots"
            type="number"
            min={1}
            max={50}
            defaultValue={station?.chargeSlots ?? 1}
            required
          />
        </Field>
      </div>
      <Checkbox
        id={`${prefix}-active`}
        name="active"
        label={T.activeLabel}
        defaultChecked={station?.active ?? true}
      />
      <Checkbox
        id={`${prefix}-chemical-storage`}
        name="chemical_storage"
        label={T.chemicalStorage}
        hint={T.chemicalStorageHint}
        defaultChecked={station?.chemicalStorage ?? false}
      />
      <fieldset className={ops.fieldset}>
        <legend>{T.fillTitle}</legend>
        <p className={ops.hint}>{T.fillHint}</p>
        <div className={ops.grid}>
          <Field label={T.fillLat} hint={T.latHint} optional>
            <input
              id={`${prefix}-fill-lat`}
              name="fill_lat"
              inputMode="decimal"
              defaultValue={degree(station?.fillLat ?? null)}
            />
          </Field>
          <Field label={T.fillLon} hint={T.lonHint} optional>
            <input
              id={`${prefix}-fill-lon`}
              name="fill_lon"
              inputMode="decimal"
              defaultValue={degree(station?.fillLon ?? null)}
            />
          </Field>
        </div>
      </fieldset>
      <div className={ops.actions}>
        <Button type="submit">{station ? T.save : T.create}</Button>
      </div>
    </ActionForm>
  );
}
