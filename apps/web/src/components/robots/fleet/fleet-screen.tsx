"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { fleetTerrainAction } from "@/app/operasyon/filo/actions";
import { Notice } from "@/components/operations/field";
import { TerrainToggles } from "@/components/map/terrain-layers";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDateTime, formatNumber } from "@/lib/i18n";
import { fleetMapText as F } from "@/lib/i18n/messages/fleet-map";
import { opsRobotsText as R } from "@/lib/i18n/messages/ops-robots";
import type { LatLon } from "@/lib/office/local-frame";
import { isStale } from "@/lib/robots/data";
import {
  attentionList,
  nextFixOnset,
  trackSoc,
  type AttentionRow,
  type FleetAlertInput,
  type SocSample,
} from "@/lib/robots/fleet-alerts";
import {
  autoSnapshotCutoff,
  formatAlerts,
  formatSince,
  type FleetAutoSnapshot,
  type FleetMission,
  type FleetParcel,
  type FleetRobot,
  type FleetSnapshot,
} from "@/lib/robots/fleet";
import { paintedCoverage, recentTrail, trimTrail, type TrackPoint } from "@/lib/robots/fleet-paint";
import {
  batteryBand,
  batteryPercent,
  chargingByStation,
  markerTone,
  stationSummary,
} from "@/lib/robots/fleet-view";
import {
  currentBasemap,
  DEFAULT_BASEMAP,
  setBasemap,
  subscribeBasemap,
} from "@/lib/robots/fleet-basemap";
import {
  appendLive,
  liveTail,
  mergeTracks,
  pruneLive,
  sinceOf,
  type LivePaint,
} from "@/lib/robots/fleet-tracks";
import type { RobotState } from "@/lib/robots/protocol";
import { availableLayers } from "@/components/map/terrain-layers";
import type { FlowField } from "@/lib/terrain/flow";
import type { TerrainLayer } from "@/lib/terrain/layers";
import { RobotCamera } from "../robot-camera";
import { RobotSnapshotDialog } from "../robot-snapshot-dialog";
import { useSignedSnapshotUrls } from "../use-signed-snapshot-urls";
import { newerState } from "../robot-live-card";
import {
  FleetMapView,
  type FleetMapViewport,
  type MapRobot,
  type MapStation,
} from "./fleet-map-view";
import { FleetRobotPanel, type FleetCameraSlotProps } from "./fleet-robot-panel";
import { FleetStationPanel } from "./fleet-station-panel";
import { useFleetChannels } from "./use-fleet-channels";
import styles from "./fleet.module.css";

// The server's data is read again this often (spec §4.3).
export const REFRESH_MS = 30_000;
const EARLY_READ_MS = 5_000;
const C = R.camera;

// What this browser keeps per robot from the live states it hears.
interface Seen {
  socHistory: SocSample[];
  notFixedSince: number | null;
  // Receipt time (ms): the trail of the last two minutes.
  trail: TrackPoint[];
}

const emptySeen = (): Seen => ({
  socHistory: [],
  notFixedSince: null,
  trail: [],
});

// Live points are painted at most this often (not on every state).
const PAINT_MS = 1000;

// Robots with an open mission first (their channels matter most under the cap).
function channelOrder(robots: readonly FleetRobot[], missions: readonly FleetMission[]): string[] {
  const busy = new Set(missions.map((m) => m.robotId));
  return [...robots.filter((r) => busy.has(r.id)), ...robots.filter((r) => !busy.has(r.id))].map(
    (r) => r.id,
  );
}

// The selected robot's camera block (spec §5.7): the request page's
// self-contained RobotCamera, reading and asking with the user's own session
// (ops and field staff of the robot's org). Keyed by robot: a request, a
// photo shown or a live view never carries over to another robot.
function fleetCamera({ robot, state, stale, missionId }: FleetCameraSlotProps) {
  return (
    <RobotCamera
      key={robot.id}
      robotId={robot.id}
      state={state}
      stale={stale}
      missionId={missionId}
    />
  );
}

// When a row's alert began: its earliest rule.
function rowSince(row: AttentionRow): number {
  return Math.min(row.primary.since, ...row.others.map((o) => o.since));
}

function minutes(ms: number): string {
  const m = Math.floor(ms / 60_000);
  return m < 1 ? F.attention.justNow : F.attention.minutes(formatNumber(m));
}

export function FleetScreen({
  initial,
  parcels,
  opsOrgIds,
  initialRobotId,
  initialStationId = null,
  notice,
}: {
  initial: FleetSnapshot;
  parcels: FleetParcel[];
  // Orgs the user is ops of: commands are offered only there.
  opsOrgIds: string[];
  initialRobotId: string | null;
  // ?istasyon=<id>: the station panel open (a robot wins over it).
  initialStationId?: string | null;
  notice: string | null;
}) {
  // The server's data: the page's render, then the 30-second reads. A new
  // render of the page (after a command) starts again from it.
  const [snapshot, setSnapshot] = useState(initial);
  const [tracks, setTracks] = useState(() => mergeTracks(new Map(), initial));
  const [shownInitial, setShownInitial] = useState(initial);
  if (initial !== shownInitial) {
    setShownInitial(initial);
    setSnapshot(initial);
    setTracks((prev) => mergeTracks(prev, { ...initial, tracks: [] }));
  }

  const [selectedId, setSelectedId] = useState<string | null>(initialRobotId);
  const [selectedStationId, setSelectedStationId] = useState<string | null>(
    initialRobotId ? null : initialStationId,
  );
  const [fitKey, setFitKey] = useState(0);
  const [terrainOn, setTerrainOn] = useState(false);
  // Station network: the approved paths layer (off by default).
  const [networkOn, setNetworkOn] = useState(false);
  const [terrain, setTerrain] = useState<{ parcelId: string; field: FlowField | null } | null>(
    null,
  );
  const [terrainLayers, setTerrainLayers] = useState<TerrainLayer[]>([]);
  // Satellite unless this browser chose the street map (localStorage).
  const basemap = useSyncExternalStore(subscribeBasemap, currentBasemap, () => DEFAULT_BASEMAP);
  // The map is remounted on a basemap change (a fresh map and its overlays)
  // and opens in the view of the old one.
  const mapViewport = useRef<FleetMapViewport | null>(null);

  // The clock, only in the browser.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);

  // The 30-second read: new chunks only (since), the rest whole. One read at
  // a time (two with the same `since` would add the same chunks twice).
  // A live state of a mission this screen does not know yet (just sent)
  // asks for a read at once, at most every EARLY_READ_MS.
  // Live states and what this browser keeps of them. Live points to paint
  // gather in pendingPaint (no copy per state) and join livePaint at most
  // once every PAINT_MS.
  const [seen, setSeen] = useState<ReadonlyMap<string, Seen>>(new Map());
  const [livePaint, setLivePaint] = useState<LivePaint>(new Map());
  const pendingPaint = useRef(new Map<string, TrackPoint[]>());

  // tracksRef holds every chunk received and is updated inside `read` from
  // the response (not after a render): a read right after this one (a live
  // state of a new mission) asks with the new `since`, never adding a chunk
  // twice.
  const tracksRef = useRef(tracks);
  const knownMissions = useRef(new Set(snapshot.missions.map((m) => m.id)));
  useEffect(() => {
    knownMissions.current = new Set(snapshot.missions.map((m) => m.id));
  });
  const readNow = useRef<() => void>(() => {});
  // The robots of the attention list and when each one's alert began: the
  // read asks for their newest automatic photos (none for the others).
  const alertsRef = useRef<ReadonlyMap<string, number>>(new Map());
  useEffect(() => {
    let stopped = false;
    let busy = false;
    // An early read asked for while a read was busy: run once it ends (the
    // busy read may have named the alerting robots before a new one came).
    let again = false;
    let lastEarly = 0;
    let early: ReturnType<typeof setTimeout> | null = null;
    const read = async (asked = false) => {
      if (document.visibilityState === "hidden") return;
      if (busy) {
        if (asked) again = true;
        return;
      }
      busy = true;
      try {
        const res = await fetch(
          `/operasyon/filo/veri?since=${encodeURIComponent(formatSince(sinceOf(tracksRef.current)))}` +
            `&alerts=${encodeURIComponent(formatAlerts(alertsRef.current))}`,
          { cache: "no-store" },
        );
        if (!res.ok || stopped) return;
        const next = (await res.json()) as FleetSnapshot;
        if (stopped) return;
        const merged = mergeTracks(tracksRef.current, next);
        tracksRef.current = merged;
        knownMissions.current = new Set(next.missions.map((m) => m.id));
        setSnapshot(next);
        setTracks(merged);
        // Live points the stored track now paints, closed missions and
        // robots that left are dropped.
        setLivePaint((prev) => pruneLive(prev, merged, knownMissions.current));
        const robots = new Set(next.robots.map((r) => r.id));
        setSeen((prev) => {
          if ([...prev.keys()].every((id) => robots.has(id))) return prev;
          return new Map([...prev].filter(([id]) => robots.has(id)));
        });
      } catch {
        // The next read tries again.
      } finally {
        busy = false;
        if (again && !stopped) {
          again = false;
          void read();
        }
      }
    };
    // An early read at most every EARLY_READ_MS; one asked for sooner waits
    // for its turn rather than being dropped.
    readNow.current = () => {
      if (early) return;
      const wait = lastEarly + EARLY_READ_MS - Date.now();
      early = setTimeout(
        () => {
          early = null;
          lastEarly = Date.now();
          void read(true);
        },
        Math.max(0, wait),
      );
    };
    const timer = setInterval(() => void read(), REFRESH_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
      if (early) clearTimeout(early);
    };
  }, []);

  const onState = useCallback((robotId: string, state: RobotState, at: number) => {
    if (state.order_id && !knownMissions.current.has(state.order_id)) readNow.current();
    setSeen((prev) => {
      const s = prev.get(robotId) ?? emptySeen();
      const point = state.position && {
        t: at,
        lat: state.position.lat,
        lon: state.position.lon,
        work: state.work,
      };
      const out = new Map(prev);
      out.set(robotId, {
        socHistory: trackSoc(s.socHistory, state, at),
        notFixedSince: nextFixOnset(s.notFixedSince, state, at),
        trail: point ? trimTrail([...s.trail, point], at) : s.trail,
      });
      return out;
    });
    const ts = Date.parse(state.ts);
    if (state.position && state.order_id && Number.isFinite(ts)) {
      const pending = pendingPaint.current;
      const list = pending.get(state.order_id);
      const p = { t: ts, lat: state.position.lat, lon: state.position.lon, work: state.work };
      if (list) list.push(p);
      else pending.set(state.order_id, [p]);
    }
  }, []);
  useEffect(() => {
    const timer = setInterval(() => {
      const pending = pendingPaint.current;
      if (pending.size === 0) return;
      pendingPaint.current = new Map();
      setLivePaint((prev) => appendLive(prev, pending, tracksRef.current, knownMissions.current));
    }, PAINT_MS);
    return () => clearInterval(timer);
  }, []);
  const robotIds = useMemo(
    () => channelOrder(snapshot.robots, snapshot.missions),
    [snapshot.robots, snapshot.missions],
  );
  const channels = useFleetChannels(robotIds, onState);

  // Per robot: newest state (live or server), its mission and commands.
  const view = useMemo(() => {
    const missionOf = new Map(snapshot.missions.map((m) => [m.robotId, m]));
    return snapshot.robots.map((robot) => {
      const heard = channels.heard.get(robot.id) ?? null;
      const newest = newerState(
        heard?.state ?? null,
        robot.state,
        robot.seenAt,
        heard?.receivedAt ?? null,
      );
      const mission = missionOf.get(robot.id) ?? null;
      return {
        robot,
        state: newest.state,
        seenAt: newest.seenAt,
        mission,
        commands: mission ? snapshot.commands.filter((c) => c.missionId === mission.id) : [],
      };
    });
  }, [snapshot, channels.heard]);

  const nowDate = now === null ? null : new Date(now);
  const staleOf = (seenAt: string | null) => nowDate !== null && isStale(seenAt, nowDate);

  // The attention list, with when each rule was first seen here: worked out
  // again on every tick of the clock and every new state (state adjusted
  // during render, keeping the onsets from the last time).
  const inputs: FleetAlertInput[] = useMemo(
    () =>
      view.map((v) => {
        const s = seen.get(v.robot.id);
        return {
          robotId: v.robot.id,
          robotName: v.robot.name,
          state: v.state,
          seenAt: v.seenAt,
          mission: v.mission
            ? { id: v.mission.id, status: v.mission.status, area: v.mission.area }
            : null,
          commands: v.commands,
          socHistory: s?.socHistory ?? [],
          notFixedSince: s?.notFixedSince ?? null,
        };
      }),
    [view, seen],
  );
  const [attentionState, setAttentionState] = useState<{
    now: number | null;
    inputs: FleetAlertInput[] | null;
    rows: AttentionRow[];
    onsets: Map<string, number>;
  }>({ now: null, inputs: null, rows: [], onsets: new Map() });
  if (now !== null && (attentionState.now !== now || attentionState.inputs !== inputs)) {
    const next = attentionList(inputs, now, attentionState.onsets);
    setAttentionState({ now, inputs, ...next });
  }
  const attention = attentionState.rows;

  // Automatic photos of the alerting robots (spec §4.4, §5.6): the reads ask
  // for the robots in the list, a robot new to it at once (early read).
  const alertKey = attention.map((r) => `${r.robotId}:${rowSince(r)}`).join(",");
  useEffect(() => {
    const prev = alertsRef.current;
    const next = new Map<string, number>();
    for (const part of alertKey ? alertKey.split(",") : []) {
      const [id, since] = part.split(":");
      next.set(id, Number(since));
    }
    alertsRef.current = next;
    if ([...next.keys()].some((id) => !prev.has(id))) readNow.current();
  }, [alertKey]);
  const autoOf = useMemo(
    () => new Map((snapshot.autoSnapshots ?? []).map((a) => [a.robotId, a])),
    [snapshot.autoSnapshots],
  );
  // A row's photo: taken (received) since its alert began, or within the
  // last ten minutes.
  const thumbs = new Map<string, FleetAutoSnapshot>();
  if (now !== null) {
    for (const row of attention) {
      const a = autoOf.get(row.robotId);
      if (a && Date.parse(a.receivedAt) >= autoSnapshotCutoff(rowSince(row), now)) {
        thumbs.set(row.robotId, a);
      }
    }
  }
  const [shownAuto, setShownAuto] = useState<FleetAutoSnapshot | null>(null);
  // The open photo stays signed after its row leaves the list (the alert
  // cleared), so the dialog does not go blank under the reader.
  const thumbUrls = useSignedSnapshotUrls([
    ...[...thumbs.values()].map((a) => a.storagePath),
    ...(shownAuto ? [shownAuto.storagePath] : []),
  ]);

  // Map marks: rebuilt only when a state or a robot's staleness changes, not
  // on every tick of the clock.
  const staleKey = useMemo(
    () =>
      now === null
        ? ""
        : view
            .filter((v) => isStale(v.seenAt, new Date(now)))
            .map((v) => v.robot.id)
            .join(","),
    [view, now],
  );
  const mapRobots: MapRobot[] = useMemo(() => {
    const stale = new Set(staleKey.split(","));
    return view.flatMap((v) => {
      const p = v.state?.position;
      if (!p) return [];
      return [
        {
          id: v.robot.id,
          lat: p.lat,
          lon: p.lon,
          heading: v.state?.heading_deg ?? null,
          tone: markerTone(v.state?.mission_state ?? null),
          battery: batteryBand(v.state?.battery?.soc),
          fix: p.fix,
          stale: stale.has(v.robot.id),
        },
      ];
    });
  }, [view, staleKey]);

  const charging = useMemo(
    () => chargingByStation(snapshot.stations, view),
    [snapshot.stations, view],
  );
  const mapStations: MapStation[] = useMemo(
    () =>
      snapshot.stations.map((s) => ({
        id: s.id,
        lat: s.lat,
        lon: s.lon,
        count: `${charging.get(s.id) ?? 0}/${s.chargeSlots}`,
      })),
    [snapshot.stations, charging],
  );

  const parcelRings = useMemo(() => parcels.map((p) => p.ring), [parcels]);
  const relocationOf = useMemo(
    () => new Map((snapshot.relocations ?? []).map((r) => [r.robotId, r])),
    [snapshot.relocations],
  );
  const networkLines = useMemo(
    () => (networkOn ? (snapshot.network ?? []).map((e) => e.coords) : []),
    [networkOn, snapshot.network],
  );
  const areas = useMemo(
    () => snapshot.missions.flatMap((m) => (m.area ? [m.area] : [])) as LatLon[][],
    [snapshot.missions],
  );

  // The stored tracks paint again only after a read; the live tails at most
  // once a second (two map sources).
  const painted = useMemo(
    () =>
      paintedCoverage(
        snapshot.missions.map((m) => ({
          missionId: m.id,
          workWidthM: m.workWidthM,
          points: tracks.get(m.id)?.points ?? [],
        })),
      ),
    [snapshot.missions, tracks],
  );
  const paintedLive = useMemo(
    () =>
      paintedCoverage(
        snapshot.missions.map((m) => ({
          missionId: m.id,
          workWidthM: m.workWidthM,
          points: liveTail(tracks.get(m.id), livePaint.get(m.id)),
        })),
      ),
    [snapshot.missions, tracks, livePaint],
  );
  const trail = useMemo(
    () =>
      now === null
        ? recentTrail([], 0)
        : recentTrail(
            [...seen].map(([robotId, s]) => ({ robotId, points: s.trail })),
            now,
          ),
    [seen, now],
  );

  // Selection in the URL (?robot=<id> or ?istasyon=<id>, one at a time),
  // without a server round trip.
  const pick = useCallback((robot: string | null, station: string | null) => {
    setSelectedId(robot);
    setSelectedStationId(station);
    const url = new URL(window.location.href);
    if (robot) url.searchParams.set("robot", robot);
    else url.searchParams.delete("robot");
    if (station) url.searchParams.set("istasyon", station);
    else url.searchParams.delete("istasyon");
    url.searchParams.delete("bilgi");
    window.history.replaceState(null, "", url.toString());
  }, []);
  const select = useCallback((id: string | null) => pick(id, null), [pick]);
  const selectStation = useCallback((id: string | null) => pick(null, id), [pick]);

  const selected = view.find((v) => v.robot.id === selectedId) ?? null;
  const selectedStation = selected
    ? null
    : (snapshot.stations.find((s) => s.id === selectedStationId) ?? null);
  // Cheap (a handful of robots): worked out on every render.
  const stationInfo =
    selectedStation && now !== null
      ? stationSummary(
          selectedStation,
          snapshot.stations,
          view,
          snapshot.relocations ?? [],
          snapshot.stationLegs ?? [],
          now,
        )
      : null;

  // "Arazi": the terrain of the selected robot's mission parcel.
  const terrainParcel = selected?.mission?.parcelId ?? null;
  useEffect(() => {
    if (!terrainOn || !terrainParcel || terrain?.parcelId === terrainParcel) return;
    let cancelled = false;
    fleetTerrainAction(terrainParcel).then(
      (field) => {
        if (cancelled) return;
        setTerrain({ parcelId: terrainParcel, field });
        setTerrainLayers(availableLayers(field).slice(0, 1));
      },
      () => {
        if (!cancelled) setTerrain({ parcelId: terrainParcel, field: null });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [terrainOn, terrainParcel, terrain?.parcelId]);
  const terrainField =
    terrainOn && terrain && terrain.parcelId === terrainParcel ? terrain.field : null;

  return (
    <div className={styles.screen} data-testid="fleet-screen">
      {notice && (
        <div className={styles.notice}>
          <Notice>{notice}</Notice>
        </div>
      )}
      <div className={styles.lists}>
        <section
          className={styles.attention}
          data-testid="fleet-attention"
          aria-labelledby="fleet-attention-title"
        >
          <h2 id="fleet-attention-title" className={styles.listTitle}>
            {F.attention.title(formatNumber(attention.length))}
          </h2>
          {attention.length === 0 ? (
            <p className={styles.hint}>{F.attention.none}</p>
          ) : (
            <ul className={styles.list}>
              {attention.map((row) => {
                const thumb = thumbs.get(row.robotId) ?? null;
                const thumbUrl = thumb ? (thumbUrls.get(thumb.storagePath) ?? null) : null;
                return (
                  <li key={row.robotId} className={styles.attentionItem}>
                    <button
                      type="button"
                      className={styles.row}
                      data-robot-id={row.robotId}
                      data-rule={row.primary.rule}
                      aria-current={row.robotId === selectedId || undefined}
                      onClick={() => select(row.robotId)}
                    >
                      <span className={styles.dot} data-level={row.primary.level} aria-hidden />
                      <span className={styles.rowMain}>
                        <strong>{F.rule[row.primary.rule]}</strong>{" "}
                        <span className={styles.hint}>
                          {now !== null && minutes(now - row.primary.since)}
                        </span>
                        <span className={styles.rowName}>{row.robotName}</span>
                      </span>
                      <span className={styles.tags}>
                        {row.others.map((o) => (
                          <Badge key={o.rule} tone={o.level === "critical" ? "danger" : "warning"}>
                            {F.rule[o.rule]}
                          </Badge>
                        ))}
                      </span>
                    </button>
                    {thumb && (
                      <button
                        type="button"
                        className={styles.autoThumb}
                        data-testid="fleet-auto-snapshot"
                        data-snapshot-id={thumb.id}
                        aria-label={F.attention.photo(
                          formatDateTime(thumb.takenAt),
                          C.reason[thumb.reason] ?? thumb.reason,
                        )}
                        onClick={() => setShownAuto(thumb)}
                      >
                        {thumbUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed URL
                          <img
                            src={thumbUrl}
                            alt=""
                            className={styles.autoThumbImage}
                            loading="lazy"
                          />
                        ) : (
                          <span className={styles.autoThumbImage} />
                        )}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <RobotSnapshotDialog
            shown={
              shownAuto ? { ...shownAuto, url: thumbUrls.get(shownAuto.storagePath) ?? null } : null
            }
            onClose={() => setShownAuto(null)}
          />
        </section>
        <section
          className={styles.robots}
          data-testid="fleet-robots"
          aria-labelledby="fleet-robots-title"
        >
          <h2 id="fleet-robots-title" className={styles.listTitle}>
            {F.robots.title(formatNumber(view.length))}
          </h2>
          <ul className={styles.list}>
            {view.map((v) => {
              const stale = staleOf(v.seenAt);
              const battery = batteryPercent(v.state);
              return (
                <li key={v.robot.id}>
                  <button
                    type="button"
                    className={styles.row}
                    data-robot-id={v.robot.id}
                    aria-current={v.robot.id === selectedId || undefined}
                    onClick={() => select(v.robot.id)}
                  >
                    <span
                      className={styles.dot}
                      data-tone={stale ? "stale" : markerTone(v.state?.mission_state ?? null)}
                      aria-hidden
                    />
                    <span className={styles.rowMain}>
                      <strong>
                        {v.robot.name}
                        {relocationOf.has(v.robot.id) && (
                          <>
                            {" "}
                            <Badge tone="info">
                              {F.relocation.status[relocationOf.get(v.robot.id)!.status]}
                            </Badge>
                          </>
                        )}
                      </strong>
                      <span className={styles.hint}>
                        {[
                          v.state
                            ? (R.missionState[v.state.mission_state] ?? v.state.mission_state)
                            : null,
                          battery != null ? F.robots.battery(formatNumber(battery)) : null,
                          v.state && !v.state.position ? F.robots.noPosition : null,
                          !v.seenAt ? F.robots.neverSeen : stale ? F.stale : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
        {snapshot.stations.length > 0 && (
          <section
            className={styles.stations}
            data-testid="fleet-stations"
            aria-labelledby="fleet-stations-title"
          >
            <h2 id="fleet-stations-title" className={styles.listTitle}>
              {F.stations.title(formatNumber(snapshot.stations.length))}
            </h2>
            <ul className={styles.list}>
              {snapshot.stations.map((s) => {
                const docked = charging.get(s.id) ?? 0;
                const full = docked >= s.chargeSlots;
                return (
                  <li key={s.id}>
                    <button
                      type="button"
                      className={styles.row}
                      data-station-id={s.id}
                      aria-current={s.id === selectedStation?.id || undefined}
                      onClick={() => selectStation(s.id)}
                    >
                      <span
                        className={styles.dot}
                        data-tone={full ? "station-full" : "station"}
                        aria-hidden
                      />
                      <span className={styles.rowMain}>
                        <strong>
                          {s.name}
                          {full && (
                            <>
                              {" "}
                              <Badge tone="warning">{F.stations.full}</Badge>
                            </>
                          )}
                        </strong>
                        <span className={styles.hint}>
                          {[
                            F.stations.kind[s.kind ?? "charge"],
                            F.stations.docked(formatNumber(docked), formatNumber(s.chargeSlots)),
                          ].join(" · ")}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>

      <div className={styles.mapArea}>
        <FleetMapView
          key={basemap}
          robots={mapRobots}
          stations={mapStations}
          parcels={parcelRings}
          network={networkLines}
          areas={areas}
          painted={painted}
          paintedLive={paintedLive}
          trail={trail}
          selectedId={selectedId}
          onSelect={select}
          selectedStationId={selectedStation?.id ?? null}
          onSelectStation={selectStation}
          fitKey={fitKey}
          terrainField={terrainField}
          terrainLayers={terrainLayers}
          basemap={basemap}
          viewRef={mapViewport}
          label={F.mapLabel}
        />
        <div className={styles.controls}>
          <Button
            size="sm"
            variant="secondary"
            aria-pressed={terrainOn}
            title={F.controls.terrainHint}
            onClick={() => setTerrainOn((on) => !on)}
            data-testid="fleet-terrain"
          >
            {F.controls.terrain}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            aria-pressed={basemap === "satellite"}
            title={F.controls.satelliteHint}
            onClick={() => setBasemap(basemap === "satellite" ? "osm" : "satellite")}
            data-testid="fleet-basemap"
          >
            {F.controls.satellite}
          </Button>
          {(snapshot.network ?? []).length > 0 && (
            <Button
              size="sm"
              variant="secondary"
              aria-pressed={networkOn}
              title={F.controls.networkHint}
              onClick={() => setNetworkOn((on) => !on)}
              data-testid="fleet-network"
            >
              {F.controls.network}
            </Button>
          )}
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setFitKey((k) => k + 1)}
            data-testid="fleet-fit"
          >
            {F.controls.fit}
          </Button>
          {terrainOn && !terrainParcel && (
            <span className={styles.hint}>{F.controls.terrainPick}</span>
          )}
          {terrainOn && terrainParcel && terrain?.parcelId === terrainParcel && !terrain.field && (
            <span className={styles.hint}>{F.controls.terrainNone}</span>
          )}
          {terrainField && (
            <fieldset className={styles.terrainLayers}>
              <legend className="sr-only">{F.controls.layers}</legend>
              <TerrainToggles
                field={terrainField}
                active={terrainLayers}
                onToggle={(layer) =>
                  setTerrainLayers((on) =>
                    on.includes(layer) ? on.filter((l) => l !== layer) : [...on, layer],
                  )
                }
              />
            </fieldset>
          )}
        </div>
      </div>

      <div className={styles.side}>
        {selected && (
          <FleetRobotPanel
            robot={selected.robot}
            state={selected.state}
            seenAt={selected.seenAt}
            stale={staleOf(selected.seenAt)}
            live={channels.connected.has(selected.robot.id)}
            mission={selected.mission}
            commands={selected.commands}
            canCommand={opsOrgIds.includes(selected.robot.orgId)}
            now={now}
            onClose={() => select(null)}
            cameraSlot={fleetCamera}
            relocation={relocationOf.get(selected.robot.id) ?? null}
            stations={snapshot.stations}
          />
        )}
        {selectedStation && stationInfo && (
          <FleetStationPanel
            station={selectedStation}
            summary={stationInfo}
            canManage={!!selectedStation.orgId && opsOrgIds.includes(selectedStation.orgId)}
            onSelectRobot={select}
            onClose={() => selectStation(null)}
          />
        )}
      </div>
    </div>
  );
}
