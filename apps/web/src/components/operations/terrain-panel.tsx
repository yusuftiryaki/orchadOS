import { Facts } from "@/components/back-office/parts";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Panel } from "@/components/ui/panel";
import { formatDate, formatNumber } from "@/lib/i18n";
import { terrainText } from "@/lib/i18n/messages/terrain";
import type { OpsTerrain } from "@/lib/terrain/types";

const X = terrainText.ops;
const DASH = "—";

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (v && typeof v === "object" ? (v as Rec) : {});
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

const fmt = (v: unknown, digits: number, unit = "") => {
  const n = num(v);
  return n === null ? DASH : `${formatNumber(n, digits)}${unit}`;
};
// Slope in percent from degrees, as the owner's line computes it.
const pctOf = (deg: unknown) => {
  const n = num(deg);
  return n === null ? null : Math.tan((n * Math.PI) / 180) * 100;
};

function StatusBadge({ status }: { status: unknown }) {
  const label = typeof status === "string" && status !== "ok" ? (X.statuses as Rec)[status] : null;
  if (typeof status !== "string" || status === "ok") return null;
  return (
    <>
      {" "}
      <Badge tone="warning" testId="terrain-status">
        {typeof label === "string" ? label : status}
      </Badge>
    </>
  );
}

// GEM and GLO side by side, with the status of the pair when it is not ok.
function Pair({ v, digits, unit = "" }: { v: unknown; digits: number; unit?: string }) {
  const r = rec(v);
  return (
    <>
      {X.gem} {fmt(r.gem, digits, unit)} · {X.glo} {fmt(r.glo, digits, unit)}
      <StatusBadge status={r.status} />
    </>
  );
}

const yesNo = (v: unknown) => (v === true ? X.yes : v === false ? X.no : DASH);

// Staff view of the parcel's terrain summary (terrain-v1, docs/arazi-katmani.md):
// all indicators with both sources and their reliability; the owner sees a
// rounded subset only.
export function TerrainPanel({ terrain }: { terrain: OpsTerrain | null }) {
  const L = X.labels;
  if (!terrain) {
    return (
      <Panel title={terrainText.title} testId="parcel-terrain">
        <EmptyState compact headingLevel={3} title={X.empty}>
          {X.emptyBody}
        </EmptyState>
      </Panel>
    );
  }
  const v = terrain.values;
  const slope = rec(v.slope_deg);
  const pit = rec(v.pit);
  const canopy = rec(v.canopy);
  const slopeClass = str(v.slope_class);
  const direction = str(v.direction);
  const slopeCell = (
    <>
      {X.gem} {fmt(slope.gem, 1, "°")} (%{fmt(pctOf(slope.gem), 1)}) · {X.glo}{" "}
      {fmt(slope.glo, 1, "°")} (%{fmt(pctOf(slope.glo), 1)}) · p90 {fmt(slope.p90, 1, "°")}
      <StatusBadge status={slope.status} />
    </>
  );
  const pitCell =
    v.pit_reported === true || num(pit.depth_m) !== null ? (
      <>
        {fmt(pit.depth_m, 1, " m")}, {fmt(pit.area_m2, 0, " m²")}
        <StatusBadge status={pit.status} />
      </>
    ) : (
      DASH
    );
  const rows: [string, React.ReactNode][] = [
    [L.elevation, <Pair key="e" v={v.elevation_m} digits={1} unit=" m" />],
    [L.slope, slopeCell],
    [L.slopeClass, slopeClass ?? DASH],
    [L.aspect, <Pair key="a" v={v.aspect_deg} digits={0} unit="°" />],
    [L.direction, slopeClass === "flat" ? X.flat : (direction ?? DASH)],
    [L.relief, <Pair key="r" v={v.relief_p5_p95_m} digits={1} unit=" m" />],
    [L.tpi150, <Pair key="t1" v={v.tpi_150_m} digits={1} unit=" m" />],
    [L.tpi500, <Pair key="t5" v={v.tpi_500_m} digits={1} unit=" m" />],
    [
      L.lowerShare,
      num(v.lower_share_1km) === null ? DASH : `%${fmt((num(v.lower_share_1km) ?? 0) * 100, 0)}`,
    ],
    [L.pit, pitCell],
    [L.upslope, <Pair key="u" v={v.upslope_area_ha} digits={1} unit=" ha" />],
    [L.upslopeRatio, fmt(v.upslope_ratio, 1)],
    [
      L.canopy,
      <>
        {fmt(canopy.dsm_minus_dtm_m, 1, " m")}, {fmt(canopy.texture_m, 1, " m")}
        {canopy.data_suspect === true && (
          <>
            {" "}
            <Badge tone="warning" testId="terrain-status">
              {X.statuses.unreliable}
            </Badge>
          </>
        )}
      </>,
    ],
    [L.position, str(v.relative_position) ?? DASH],
    [L.runoffPath, yesNo(v.runoff_path)],
  ];
  return (
    <Panel title={terrainText.title} testId="parcel-terrain">
      <Facts rows={rows} />
      <p className="muted" data-testid="terrain-method">
        {terrain.methodVersion} · {formatDate(terrain.computedAt)}
      </p>
    </Panel>
  );
}
