"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import {
  approveTransitEdgeAction,
  retireTransitEdgeAction,
  saveTransitEdgeAction,
  saveTransitNodeAction,
} from "@/app/operasyon/plan/ag/actions";
import { ActionForm } from "@/components/back-office/action-form";
import { Field } from "@/components/operations/field";
import ops from "@/components/operations/operations.module.css";
import { Button } from "@/components/ui/button";
import { Facts } from "@/components/ui/facts";
import { Checkbox } from "@/components/ui/field";
import { Panel } from "@/components/ui/panel";
import type { EntryCandidate } from "@/lib/fleet-planner/data";
import {
  edgeProblems,
  ENDPOINT_TOLERANCE_M,
  lineLengthM,
  nearestNode,
  snapPoint,
  type LonLat,
  type NetEdge,
  type NetNode,
} from "@/lib/fleet-planner/network";
import { planHref } from "@/lib/fleet-planner/view";
import { formatNumber } from "@/lib/i18n";
import { fleetMapText } from "@/lib/i18n/messages/fleet-map";
import { fleetPlannerText } from "@/lib/i18n/messages/fleet-planner";
import { stationNetworkText } from "@/lib/i18n/messages/station-network";
import { MAP_COLOR_TOKENS } from "@/lib/map/tree-style";
import {
  currentBasemap,
  DEFAULT_BASEMAP,
  setBasemap,
  subscribeBasemap,
} from "@/lib/robots/fleet-basemap";
import { NetworkMap, type NetworkMode, type NetworkSelection } from "./network-map";
import styles from "./network.module.css";

const T = stationNetworkText;

// A degree as typed in Turkey ("38,4237").
const degree = (v: number) => String(Math.round(v * 1e7) / 1e7).replace(".", ",");
const metres = (m: number) => formatNumber(Math.round(m));

// The station network editor (spec 2026-12-05-istasyon-agi-design.md §9): the
// map, the tools (draw a path, add a junction), the side panel of what is
// selected and the save forms. Ops edit; field staff only look (canEdit).
// The page lists the paths with their actions under it.
export function NetworkEditor({
  orgId,
  nodes,
  edges,
  candidates,
  canEdit,
}: {
  orgId: string;
  nodes: NetNode[];
  edges: NetEdge[];
  candidates: EntryCandidate[];
  canEdit: boolean;
}) {
  const basemap = useSyncExternalStore(subscribeBasemap, currentBasemap, () => DEFAULT_BASEMAP);
  const [mode, setMode] = useState<NetworkMode>("view");
  const [selected, setSelected] = useState<NetworkSelection | null>(null);
  const [draft, setDraft] = useState<LonLat[]>([]);
  const [finished, setFinished] = useState(false);
  const [editing, setEditing] = useState<NetEdge | null>(null);
  const [pick, setPick] = useState<LonLat | null>(null);
  const [showRetired, setShowRetired] = useState(false);

  const shownEdges = useMemo(
    () => edges.filter((e) => showRetired || e.status !== "retired"),
    [edges, showRetired],
  );
  const nodeName = (id: string | null) =>
    nodes.find((n) => n.id === id)?.name || (id ? T.kinds.junction : "—");

  const from = draft.length > 0 ? nearestNode(nodes, draft[0], ENDPOINT_TOLERANCE_M) : null;
  const to =
    draft.length > 1 ? nearestNode(nodes, draft[draft.length - 1], ENDPOINT_TOLERANCE_M) : null;
  const problems = edgeProblems(
    { from: from?.id ?? null, to: to?.id ?? null, coords: draft },
    nodes,
  );
  const blocking = problems.filter((p) => p !== "node_inactive");

  function stopDrawing() {
    setMode("view");
    setDraft([]);
    setFinished(false);
    setEditing(null);
  }

  function startDrawing(edge: NetEdge | null) {
    setSelected(null);
    setPick(null);
    setEditing(edge);
    setDraft(edge ? [...edge.coords] : []);
    setFinished(edge !== null);
    setMode("draw");
  }

  function startJunction() {
    stopDrawing();
    setSelected(null);
    setPick(null);
    setMode("junction");
  }

  const selectedEdge =
    selected?.type === "edge" ? (edges.find((e) => e.id === selected.id) ?? null) : null;
  const selectedNode =
    selected?.type === "node" ? (nodes.find((n) => n.id === selected.id) ?? null) : null;
  const selectedCandidate =
    selected?.type === "candidate"
      ? (candidates.find((c) => c.zoneId === selected.id) ?? null)
      : null;

  return (
    <div className={styles.editor} data-testid="network-editor">
      <div className={styles.mapArea}>
        <div className={styles.toolbar} role="toolbar" aria-label={T.tools.title}>
          {canEdit && mode === "view" && (
            <>
              <Button size="sm" onClick={() => startDrawing(null)} data-testid="network-draw">
                {T.tools.draw}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={startJunction}
                data-testid="network-junction"
              >
                {T.tools.junction}
              </Button>
            </>
          )}
          {mode === "draw" && (
            <>
              <Button
                size="sm"
                variant="secondary"
                disabled={draft.length === 0}
                onClick={() => {
                  setDraft((d) => d.slice(0, -1));
                  setFinished(false);
                }}
                data-testid="network-undo"
              >
                {T.tools.undo}
              </Button>
              <Button
                size="sm"
                disabled={draft.length < 2}
                onClick={() => setFinished(true)}
                data-testid="network-finish"
              >
                {T.tools.finish}
              </Button>
              <Button size="sm" variant="quiet" onClick={stopDrawing} data-testid="network-cancel">
                {T.tools.cancel}
              </Button>
            </>
          )}
          {mode === "junction" && (
            <Button
              size="sm"
              variant="quiet"
              onClick={() => {
                setMode("view");
                setPick(null);
              }}
              data-testid="network-cancel"
            >
              {T.tools.cancel}
            </Button>
          )}
          <Checkbox
            id="network-retired"
            label={T.retiredToggle}
            checked={showRetired}
            onChange={(e) => setShowRetired(e.currentTarget.checked)}
          />
          <Button
            size="sm"
            variant="secondary"
            aria-pressed={basemap === "satellite"}
            title={fleetMapText.controls.satelliteHint}
            onClick={() => setBasemap(basemap === "satellite" ? "osm" : "satellite")}
          >
            {fleetMapText.controls.satellite}
          </Button>
        </div>
        {mode === "draw" && (
          <p className={styles.status} data-testid="network-draw-status" aria-live="polite">
            {T.tools.drawHint}{" "}
            {T.tools.points(formatNumber(draft.length), metres(lineLengthM(draft)))}
            {draft.length > 1 &&
              ` · ${from && to ? T.tools.snapped(from.name, to.name) : T.tools.notSnapped}`}
          </p>
        )}
        {mode === "junction" && <p className={styles.status}>{T.tools.junctionHint}</p>}
        <NetworkMap
          key={basemap}
          nodes={nodes}
          edges={shownEdges}
          candidates={candidates}
          selected={selected}
          draft={mode === "draw" ? draft : null}
          pick={mode === "junction" ? pick : null}
          mode={mode}
          basemap={basemap}
          label={T.mapLabel}
          onSelect={setSelected}
          onDrawClick={(p, snapM) => {
            setDraft((d) => [...d, snapPoint(nodes, p, snapM).point]);
            setFinished(false);
          }}
          onDraftMove={(i, p, snapM) =>
            setDraft((d) => d.map((q, k) => (k === i ? snapPoint(nodes, p, snapM).point : q)))
          }
          onPick={setPick}
        />
        <Legend />
      </div>

      <div className={styles.side}>
        {mode === "draw" && finished && (
          <Panel
            title={
              editing ? T.edgeForm.editTitle(editing.name ?? T.list.unnamed) : T.edgeForm.title
            }
            testId="network-edge-form"
          >
            {editing?.status === "approved" && (
              <p className={ops.hint}>{T.edgeForm.editApprovedHint}</p>
            )}
            <p className={styles.status}>
              {from && to ? T.tools.snapped(from.name, to.name) : T.tools.notSnapped} ·{" "}
              {T.list.length(metres(lineLengthM(draft)))}
            </p>
            {problems.length > 0 && (
              <ul className={styles.problems} data-testid="network-draft-problems">
                {problems.map((p) => (
                  <li key={p}>{T.problems[p] ?? p}</li>
                ))}
              </ul>
            )}
            <ActionForm action={saveTransitEdgeAction} testId="network-edge-save">
              <input type="hidden" name="org_id" value={orgId} />
              {editing && <input type="hidden" name="edge_id" value={editing.id} />}
              {editing && <input type="hidden" name="source" value={editing.source} />}
              <input type="hidden" name="from_node" value={from?.id ?? ""} />
              <input type="hidden" name="to_node" value={to?.id ?? ""} />
              <input type="hidden" name="path" value={JSON.stringify(draft)} />
              <Field label={T.edgeForm.name} hint={T.edgeForm.nameHint} optional>
                <input
                  id="network-edge-name"
                  name="name"
                  maxLength={80}
                  defaultValue={editing?.name ?? ""}
                />
              </Field>
              <Checkbox
                id="network-edge-bidirectional"
                name="bidirectional"
                label={T.edgeForm.bidirectional}
                hint={T.edgeForm.bidirectionalHint}
                defaultChecked={editing?.bidirectional ?? true}
              />
              <Field label={T.edgeForm.note} optional>
                <textarea
                  id="network-edge-note"
                  name="note"
                  maxLength={500}
                  rows={2}
                  defaultValue={editing?.note ?? ""}
                />
              </Field>
              <div className={ops.actions}>
                <Button type="submit" disabled={blocking.length > 0}>
                  {T.edgeForm.save}
                </Button>
              </div>
            </ActionForm>
          </Panel>
        )}

        {mode === "junction" && pick && (
          <Panel title={T.junctionForm.title} testId="network-junction-form">
            <JunctionForm orgId={orgId} at={pick} />
          </Panel>
        )}

        {mode === "view" && selectedEdge && (
          <Panel title={selectedEdge.name ?? T.list.unnamed} testId="network-selected-edge">
            <Facts
              rows={[
                [T.list.columns.status, T.status[selectedEdge.status]],
                [
                  T.list.columns.ends,
                  T.list.ends(
                    nodeName(selectedEdge.from),
                    nodeName(selectedEdge.to),
                    selectedEdge.bidirectional,
                  ),
                ],
                [T.list.columns.length, T.list.length(metres(selectedEdge.lengthM))],
                [T.list.columns.source, T.source[selectedEdge.source]],
              ]}
            />
            <EdgeProblems edge={selectedEdge} nodes={nodes} />
            {canEdit && selectedEdge.status !== "retired" && (
              <div className={styles.rowActions}>
                <EdgeActions orgId={orgId} edge={selectedEdge} />
                <Button size="sm" variant="secondary" onClick={() => startDrawing(selectedEdge)}>
                  {T.list.edit}
                </Button>
              </div>
            )}
          </Panel>
        )}

        {mode === "view" && selectedNode && (
          <Panel
            title={selectedNode.name || T.kinds[selectedNode.kind]}
            testId="network-selected-node"
          >
            <Facts
              rows={[
                [T.node.kind, T.kinds[selectedNode.kind]],
                [
                  T.node.place,
                  selectedNode.lat !== null && selectedNode.lon !== null
                    ? `${formatNumber(selectedNode.lat, 6)}, ${formatNumber(selectedNode.lon, 6)}`
                    : T.node.noPlace,
                ],
                [T.node.active, selectedNode.active ? T.node.activeYes : T.node.activeNo],
                [
                  T.node.paths,
                  formatNumber(
                    edges.filter(
                      (e) =>
                        e.status !== "retired" &&
                        (e.from === selectedNode.id || e.to === selectedNode.id),
                    ).length,
                  ),
                ],
              ]}
            />
            {selectedNode.kind === "station" && (
              <p className={ops.hint}>
                {T.node.stationHint}{" "}
                <Link href={planHref.stations(orgId)}>{fleetPlannerText.stations.title}</Link>
              </p>
            )}
            {canEdit && selectedNode.kind === "junction" && selectedNode.lat !== null && (
              <JunctionForm
                orgId={orgId}
                node={selectedNode}
                at={[selectedNode.lon!, selectedNode.lat]}
              />
            )}
            {canEdit && selectedNode.kind === "parcel_entry" && (
              <ActionForm action={saveTransitNodeAction} testId="network-entry-active">
                <input type="hidden" name="org_id" value={orgId} />
                <input type="hidden" name="node_id" value={selectedNode.id} />
                <input type="hidden" name="kind" value="parcel_entry" />
                <input type="hidden" name="active" value={selectedNode.active ? "off" : "on"} />
                <Button type="submit" size="sm" variant="secondary">
                  {selectedNode.active ? T.entry.deactivate : T.entry.activate}
                </Button>
              </ActionForm>
            )}
          </Panel>
        )}

        {mode === "view" && selectedCandidate && (
          <Panel
            title={T.entry.candidateTitle(selectedCandidate.parcelName)}
            testId="network-selected-candidate"
          >
            <p className={ops.hint}>{T.entry.candidateHint}</p>
            {canEdit && (
              <ActionForm action={saveTransitNodeAction} testId="network-entry-add">
                <input type="hidden" name="org_id" value={orgId} />
                <input type="hidden" name="kind" value="parcel_entry" />
                <input type="hidden" name="zone_id" value={selectedCandidate.zoneId} />
                <Button type="submit" size="sm">
                  {T.entry.add}
                </Button>
              </ActionForm>
            )}
          </Panel>
        )}
      </div>
    </div>
  );
}

function JunctionForm({ orgId, node, at }: { orgId: string; node?: NetNode; at: LonLat }) {
  const prefix = node ? `junction-${node.id}` : "junction-new";
  return (
    <ActionForm action={saveTransitNodeAction} testId={`${prefix}-form`}>
      <input type="hidden" name="org_id" value={orgId} />
      <input type="hidden" name="kind" value="junction" />
      {node && <input type="hidden" name="node_id" value={node.id} />}
      <div className={ops.grid}>
        <Field label={T.junctionForm.name}>
          <input
            id={`${prefix}-name`}
            name="name"
            maxLength={80}
            defaultValue={node?.name ?? ""}
            required
          />
        </Field>
        {/* Keyed by the place: a new click on the map refills them. */}
        <Field label={T.junctionForm.lat}>
          <input
            key={`lat-${at[1]}`}
            id={`${prefix}-lat`}
            name="lat"
            inputMode="decimal"
            defaultValue={degree(at[1])}
            required
          />
        </Field>
        <Field label={T.junctionForm.lon}>
          <input
            key={`lon-${at[0]}`}
            id={`${prefix}-lon`}
            name="lon"
            inputMode="decimal"
            defaultValue={degree(at[0])}
            required
          />
        </Field>
      </div>
      {node && (
        <label className={ops.hint}>
          <select
            name="active"
            defaultValue={node.active ? "on" : "off"}
            aria-label={T.junctionForm.active}
          >
            <option value="on">{T.node.activeYes}</option>
            <option value="off">{T.node.activeNo}</option>
          </select>
        </label>
      )}
      <div className={ops.actions}>
        <Button type="submit">{T.junctionForm.save}</Button>
      </div>
    </ActionForm>
  );
}

// Approve (a draft) and retire (a draft or an approved path).
export function EdgeActions({ orgId, edge }: { orgId: string; edge: NetEdge }) {
  return (
    <>
      {edge.status === "draft" && (
        <ActionForm action={approveTransitEdgeAction} testId={`edge-approve-${edge.id}`} inline>
          <input type="hidden" name="org_id" value={orgId} />
          <input type="hidden" name="edge_id" value={edge.id} />
          <Button type="submit" size="sm">
            {T.list.approve}
          </Button>
        </ActionForm>
      )}
      {edge.status !== "retired" && (
        <ActionForm action={retireTransitEdgeAction} testId={`edge-retire-${edge.id}`} inline>
          <input type="hidden" name="org_id" value={orgId} />
          <input type="hidden" name="edge_id" value={edge.id} />
          <Button type="submit" size="sm" variant="danger">
            {T.list.retire}
          </Button>
        </ActionForm>
      )}
    </>
  );
}

export function EdgeProblems({ edge, nodes }: { edge: NetEdge; nodes: readonly NetNode[] }) {
  if (edge.status === "retired") return null;
  const problems = edgeProblems(edge, nodes);
  if (problems.length === 0) return <span>{T.list.ok}</span>;
  return (
    <ul className={styles.problems}>
      {problems.map((p) => (
        <li key={p}>{T.problems[p] ?? p}</li>
      ))}
    </ul>
  );
}

function Legend() {
  const L = T.legend;
  const dot = (token: string) => (
    <span className={styles.swatch} style={{ background: `var(${token})` }} aria-hidden />
  );
  const line = (token: string, kind?: "dashed" | "dotted") => (
    <span
      className={`${styles.lineSwatch} ${kind ? styles[kind] : ""}`}
      style={{ color: `var(${token})` }}
      aria-hidden
    />
  );
  return (
    <ul className={styles.legend} aria-label={L.title}>
      <li>
        {dot(MAP_COLOR_TOKENS.info)}
        {L.depot}
      </li>
      <li>
        {dot(MAP_COLOR_TOKENS.highlight)}
        {L.charge}
      </li>
      <li>
        {dot(MAP_COLOR_TOKENS.accent)}
        {L.entry}
      </li>
      <li>
        {dot(MAP_COLOR_TOKENS.surface)}
        {L.candidate}
      </li>
      <li>
        {dot(MAP_COLOR_TOKENS.ink)}
        {L.junction}
      </li>
      <li>
        {dot(MAP_COLOR_TOKENS.emptyRing)}
        {L.inactive}
      </li>
      <li>
        {line(MAP_COLOR_TOKENS.accent)}
        {L.approved}
      </li>
      <li>
        {line(MAP_COLOR_TOKENS.warning, "dashed")}
        {L.draft}
      </li>
      <li>
        {line(MAP_COLOR_TOKENS.muted, "dotted")}
        {L.retired}
      </li>
    </ul>
  );
}
