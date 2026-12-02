import Link from "next/link";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Panel } from "@/components/ui/panel";
import { Table, cell } from "@/components/ui/table";
import { requireSection } from "@/lib/auth/session";
import { formatDate, formatNumber } from "@/lib/i18n";
import { satelliteText } from "@/lib/i18n/messages/satellite";
import { servicesText } from "@/lib/i18n/messages/services";
import { opsHref } from "@/lib/operations/urls";
import { loadWeedSignals } from "@/lib/satellite/data";
import { raisedCount, sortSignals } from "@/lib/satellite/signals";
import type { WeedLevel, WeedSignal } from "@/lib/satellite/types";
import { createClient } from "@/lib/supabase/server";

const T = satelliteText.ops;
const TONE: Record<WeedLevel, BadgeTone> = {
  none: "neutral",
  low: "info",
  medium: "warning",
  high: "danger",
};

// Weed signals from satellite scenes (İP21, docs/uydu-izleme.md): staff only,
// next to the latest field answer. It proposes nothing and changes nothing.
export default async function Page() {
  await requireSection("operasyon");
  const rows = sortSignals(await loadWeedSignals(await createClient()));

  return (
    <main className="page">
      <PageHeader title={T.title} lead={T.lead} />
      {rows.length === 0 ? (
        <EmptyState title={T.empty} />
      ) : (
        <Panel plain title={T.listTitle} description={T.summary(raisedCount(rows))}>
          <Table data-testid="weed-signals" label={T.listTitle}>
            <thead>
              <tr>
                <th>{T.columns.parcel}</th>
                <th>{T.columns.signal}</th>
                <th>{T.columns.day}</th>
                <th>{T.columns.rise}</th>
                <th>{T.columns.field}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.parcelId}
                  data-parcel-id={row.parcelId}
                  data-status={row.signal?.status ?? "no_data"}
                  data-level={row.signal?.level ?? ""}
                >
                  <td>
                    <Link href={opsHref.parcel(row.parcelId)}>{row.parcelName}</Link>
                  </td>
                  <td>
                    <Signal signal={row.signal} />
                  </td>
                  <td className={cell.nowrap} data-label={T.columns.day}>
                    {row.signal?.day ? formatDate(row.signal.day) : "—"}
                  </td>
                  <td className={cell.nowrap} data-label={T.columns.rise}>
                    {typeof row.signal?.rise === "number" ? signed(row.signal.rise) : "—"}
                  </td>
                  <td data-label={T.columns.field}>
                    {row.weedHeight && row.weedHeightAt
                      ? `${servicesText.weedHeight[row.weedHeight] ?? row.weedHeight} (${formatDate(row.weedHeightAt)})`
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Panel>
      )}
      <p className="muted">{T.note}</p>
      <p className="muted">{T.attribution}</p>
    </main>
  );
}

function Signal({ signal }: { signal: WeedSignal | null }) {
  if (signal?.status === "ok" && signal.level) {
    return <Badge tone={TONE[signal.level]}>{T.level[signal.level]}</Badge>;
  }
  return <Badge>{T.status[signal?.status ?? "no_data"]}</Badge>;
}

function signed(value: number): string {
  return `${value < 0 ? "−" : "+"}${formatNumber(Math.abs(value), 2)}`;
}
