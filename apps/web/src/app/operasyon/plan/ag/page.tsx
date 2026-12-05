import Link from "next/link";
import { OrgPicker } from "@/components/back-office/parts";
import {
  EdgeActions,
  EdgeProblems,
  NetworkEditor,
} from "@/components/fleet-planner/network-editor";
import { RouteImportForm } from "@/components/fleet-planner/route-import-form";
import styles from "@/components/fleet-planner/network.module.css";
import { Notice } from "@/components/operations/field";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Panel } from "@/components/ui/panel";
import { Table, cell } from "@/components/ui/table";
import { requireFleet } from "@/lib/auth/session";
import { boHref, firstParam } from "@/lib/back-office/urls";
import { loadNetwork, networkOrgs, plannerSwitches } from "@/lib/fleet-planner/data";
import { planHref, readNetworkNotice } from "@/lib/fleet-planner/view";
import { formatNumber } from "@/lib/i18n";
import { stationNetworkText } from "@/lib/i18n/messages/station-network";
import { createClient } from "@/lib/supabase/server";

const T = stationNetworkText;

const STATUS_TONE = { draft: "warning", approved: "success", retired: "neutral" } as const;

// The station network (spec 2026-12-05-istasyon-agi-design.md §9): stations,
// parcel entries, junctions and paths on a map, drawing, importing,
// approving and retiring paths, and the list of paths with their length and
// problems. Ops of the org edit; field staff see it read only (the layout
// lets field staff into the operations frame; requireFleet is this page's
// own gate: ops or field staff, never owners or viewers). Reads as the user
// (row level security), writes through the ops_* network functions.
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireFleet();
  const query = await searchParams;
  const supabase = await createClient();
  const orgs = await networkOrgs(supabase, user.id);
  const wanted = firstParam(query.org);
  const org = orgs.find((o) => o.id === wanted) ?? orgs[0] ?? null;
  const notice = readNetworkNotice(query);
  const header = (
    <PageHeader
      title={T.title}
      lead={T.lead}
      back={{ href: planHref.plan(org?.id), label: T.back }}
    />
  );
  if (!org) return <main className="page">{header}</main>;
  const [network, switches] = await Promise.all([
    loadNetwork(supabase, org.id),
    plannerSwitches(supabase, org.id),
  ]);
  const canEdit = org.ops;
  const name = (id: string) => network.nodes.find((n) => n.id === id)?.name || T.kinds.junction;
  const listed = network.edges.filter((e) => e.status !== "retired");
  // The editor starts over after a save (the server's new rows).
  const version =
    network.edges.map((e) => `${e.id}:${e.status}`).join(",") +
    `|${network.nodes.map((n) => `${n.id}:${n.active}:${n.lat}:${n.lon}`).join(",")}`;

  return (
    <main className="page">
      {header}
      <OrgPicker orgs={orgs} current={org.id} action={planHref.network()} />
      {notice && <Notice>{notice}</Notice>}
      <p className={styles.status} data-testid="network-switch">
        {switches.planner && switches.network ? T.switchOn : T.switchOff}{" "}
        {canEdit && !(switches.planner && switches.network) && (
          <Link href={boHref.settings({}, org.id)}>{T.settingsLink}</Link>
        )}
      </p>
      {!canEdit && <Notice>{T.readOnly}</Notice>}

      <NetworkEditor
        key={version}
        orgId={org.id}
        nodes={network.nodes}
        edges={network.edges}
        candidates={network.candidates}
        canEdit={canEdit}
      />

      <Panel title={T.list.title} testId="network-edges">
        {listed.length === 0 ? (
          <EmptyState title={T.list.empty} />
        ) : (
          <Table data-testid="network-edges-table" label={T.list.title}>
            <thead>
              <tr>
                <th>{T.list.columns.name}</th>
                <th>{T.list.columns.ends}</th>
                <th>{T.list.columns.length}</th>
                <th>{T.list.columns.status}</th>
                <th>{T.list.columns.source}</th>
                <th>{T.list.columns.problems}</th>
                {canEdit && <th>{T.list.columns.actions}</th>}
              </tr>
            </thead>
            <tbody>
              {listed.map((e) => (
                <tr key={e.id} data-edge-id={e.id} data-status={e.status}>
                  <td>
                    {e.name ?? T.list.unnamed}
                    {e.replacesId && <span className="muted"> ({T.list.replaces})</span>}
                  </td>
                  <td>{T.list.ends(name(e.from), name(e.to), e.bidirectional)}</td>
                  <td className={cell.num}>{T.list.length(formatNumber(Math.round(e.lengthM)))}</td>
                  <td>
                    <Badge tone={STATUS_TONE[e.status]}>{T.status[e.status]}</Badge>
                  </td>
                  <td>{T.source[e.source]}</td>
                  <td>
                    <EdgeProblems edge={e} nodes={network.nodes} />
                  </td>
                  {canEdit && (
                    <td>
                      <div className={styles.rowActions}>
                        <EdgeActions orgId={org.id} edge={e} />
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Panel>

      {canEdit && (
        <Panel title={T.importForm.title} description={T.importForm.lead} testId="network-import">
          <RouteImportForm orgId={org.id} />
        </Panel>
      )}
    </main>
  );
}
