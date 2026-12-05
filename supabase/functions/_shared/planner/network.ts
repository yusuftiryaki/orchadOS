// The station network of planner-v3
// (docs/superpowers/specs/2026-12-05-istasyon-agi-design.md §6.2): approved
// paths between stations, parcel entries and junctions; shortest ways by
// length (time is length over the robot's speed, no detour factor); the
// battery-aware way with charging stops at stations; splitting a way into
// robot orders. Pure: no clock, no I/O.

import { haversineKm } from "./geo.ts";
import type { Network, NetworkNode, Station } from "./types.ts";

// Battery minutes one minute of travel uses (a constant, not a model figure).
export const TRAVEL_DRAIN = 1.0;
// A robot reaches every charging point with this share of its battery left.
export const RESERVE_SHARE = 0.15;
// The geometry of one robot order stays within this of its first point (the
// robot's 5 km site rule with a margin).
export const MAX_ORDER_M = 4500;

export interface Arc {
  edgeId: string;
  from: string;
  to: string;
  lengthM: number;
  // true: walked from -> to as drawn.
  forward: boolean;
  bidirectional: boolean;
}

// A way over the network: nodes in order and the arcs between them.
export interface Path {
  nodes: string[];
  arcs: Arc[];
  lengthM: number;
}

export interface RobotMotion {
  travelKmh: number;
  batteryWorkMin: number;
  chargeMin: number;
}

// One stretch of a battery-aware way, between two stops.
export interface Hop {
  path: Path;
  minutes: number;
}

// A charging stop on the way: arrives with `arrive` minutes of battery left
// and charges to full for `chargeMin` minutes.
export interface Stop {
  nodeId: string;
  stationId: string;
  arrive: number;
  chargeMin: number;
}

export interface Route {
  hops: Hop[];
  // stops[i] is between hops[i] and hops[i + 1].
  stops: Stop[];
  travelMin: number;
  chargeMin: number;
  // Battery left on arrival.
  arrival: number;
  lengthM: number;
}

export function travelMin(lengthM: number, motion: RobotMotion): number {
  return Math.ceil((lengthM / 1000 / motion.travelKmh) * 60);
}

export function reserveMin(motion: RobotMotion): number {
  return RESERVE_SHARE * motion.batteryWorkMin;
}

// Minutes to charge from `left` to a full battery (proportional, as geo.ts).
export function chargeTo(left: number, motion: RobotMotion): number {
  if (left >= motion.batteryWorkMin) return 0;
  return Math.ceil(
    (motion.chargeMin * (motion.batteryWorkMin - Math.max(0, left))) / motion.batteryWorkMin,
  );
}

const pathKey = (src: string, bidiOnly: boolean) => `${bidiOnly ? "b" : "a"}|${src}`;

interface Tree {
  dist: Map<string, number>;
  prev: Map<string, Arc>;
}

export class StationNetwork {
  readonly nodes = new Map<string, NetworkNode>();
  // station id -> its node (usable stations only: listed, with a heading).
  readonly stationNode = new Map<string, string>();
  readonly nodeStation = new Map<string, string>();
  private readonly out = new Map<string, Arc[]>();
  private readonly trees = new Map<string, Tree>();
  // Stations listed but not docked at (no heading).
  readonly noHeading: string[] = [];

  constructor(network: Network, stations: Station[]) {
    const byId = new Map(stations.map((s) => [s.id, s]));
    for (const n of [...network.nodes].sort((a, b) => a.id.localeCompare(b.id))) {
      this.nodes.set(n.id, n);
      this.out.set(n.id, []);
      if (n.kind !== "station" || !n.stationId) continue;
      const st = byId.get(n.stationId);
      if (!st) continue;
      if (st.hasHeading === false) {
        this.noHeading.push(st.id);
        continue;
      }
      if (!this.stationNode.has(st.id)) {
        this.stationNode.set(st.id, n.id);
        this.nodeStation.set(n.id, st.id);
      }
    }
    for (const e of [...network.edges].sort((a, b) => a.id.localeCompare(b.id))) {
      if (!this.nodes.has(e.from) || !this.nodes.has(e.to) || e.from === e.to) continue;
      if (!(e.lengthM >= 0)) continue;
      const base = { edgeId: e.id, lengthM: e.lengthM, bidirectional: e.bidirectional };
      this.out.get(e.from)!.push({ ...base, from: e.from, to: e.to, forward: true });
      if (e.bidirectional)
        this.out.get(e.to)!.push({ ...base, from: e.to, to: e.from, forward: false });
    }
  }

  // Shortest lengths from `src` (Dijkstra; ties by node id for a fixed result).
  private tree(src: string, bidiOnly: boolean): Tree {
    const key = pathKey(src, bidiOnly);
    const cached = this.trees.get(key);
    if (cached) return cached;
    const dist = new Map<string, number>([[src, 0]]);
    const prev = new Map<string, Arc>();
    const done = new Set<string>();
    for (;;) {
      let u: string | null = null;
      let best = Infinity;
      for (const [n, d] of dist)
        if (!done.has(n) && (d < best || (d === best && u !== null && n < u))) {
          u = n;
          best = d;
        }
      if (u === null) break;
      done.add(u);
      for (const arc of this.out.get(u) ?? []) {
        if (bidiOnly && !arc.bidirectional) continue;
        const d = best + arc.lengthM;
        const old = dist.get(arc.to);
        if (old === undefined || d < old - 1e-9) {
          dist.set(arc.to, d);
          prev.set(arc.to, arc);
        }
      }
    }
    const tree = { dist, prev };
    this.trees.set(key, tree);
    return tree;
  }

  // The shortest way from `src` to `dst` (null: none). bidiOnly: only over
  // bidirectional edges (an order.dock route, walked back the same way).
  path(src: string, dst: string, bidiOnly = false): Path | null {
    if (!this.nodes.has(src) || !this.nodes.has(dst)) return null;
    if (src === dst) return { nodes: [src], arcs: [], lengthM: 0 };
    const t = this.tree(src, bidiOnly);
    const lengthM = t.dist.get(dst);
    if (lengthM === undefined) return null;
    const arcs: Arc[] = [];
    for (let n = dst; n !== src;) {
      const arc = t.prev.get(n) as Arc;
      arcs.push(arc);
      n = arc.from;
    }
    arcs.reverse();
    return { nodes: [src, ...arcs.map((a) => a.to)], arcs, lengthM };
  }

  lengthM(src: string, dst: string, bidiOnly = false): number | null {
    if (src === dst) return this.nodes.has(src) ? 0 : null;
    const d = this.tree(src, bidiOnly).dist.get(dst);
    return d === undefined ? null : d;
  }

  // The way from `src` (with `battery` minutes left) to `dst`, charging to
  // full at stations when needed: the earliest arrival (ties: more battery
  // left, then fewer stops). Every station is reached with the reserve left;
  // `dst` with `needAtDst` left. `excluded` stations are not stopped at.
  route(
    src: string,
    dst: string,
    battery: number,
    motion: RobotMotion,
    needAtDst: number,
    excluded: ReadonlySet<string> = new Set(),
  ): Route | null {
    if (!this.nodes.has(src) || !this.nodes.has(dst)) return null;
    const reserve = reserveMin(motion);
    const full = motion.batteryWorkMin;
    if (src === dst)
      return battery >= needAtDst - 1e-9
        ? { hops: [], stops: [], travelMin: 0, chargeMin: 0, arrival: battery, lengthM: 0 }
        : null;
    // Waypoints: the source, usable stations, the destination.
    const stops = [...this.stationNode.entries()]
      .filter(([sid, n]) => !excluded.has(sid) && n !== src && n !== dst)
      .map(([sid, n]) => ({ sid, n }))
      .sort((a, b) => a.n.localeCompare(b.n));
    interface Label {
      time: number;
      battery: number;
      stops: number;
      from: string | null;
      hop: Hop | null;
      charge: number;
      arrive: number;
    }
    const labels = new Map<string, Label>([
      [src, { time: 0, battery, stops: 0, from: null, hop: null, charge: 0, arrive: battery }],
    ]);
    const done = new Set<string>();
    const better = (a: Label, b: Label | undefined) =>
      b === undefined ||
      a.time < b.time ||
      (a.time === b.time &&
        (a.battery > b.battery || (a.battery === b.battery && a.stops < b.stops)));
    for (;;) {
      let u: string | null = null;
      let lu: Label | undefined;
      for (const [n, l] of labels)
        if (
          !done.has(n) &&
          (lu === undefined || better(l, lu) || (!better(lu, l) && n < (u as string)))
        ) {
          u = n;
          lu = l;
        }
      if (u === null || lu === undefined) break;
      if (u === dst) break;
      done.add(u);
      const targets = [...stops.map((s) => s.n), dst];
      for (const v of targets) {
        if (done.has(v) || v === u) continue;
        const p = this.path(u, v);
        if (!p) continue;
        const minutes = travelMin(p.lengthM, motion);
        const left = lu.battery - minutes * TRAVEL_DRAIN;
        const need = v === dst ? needAtDst : reserve;
        if (left < need - 1e-9) continue;
        const charge = v === dst ? 0 : chargeTo(left, motion);
        const label: Label = {
          time: lu.time + minutes + charge,
          battery: v === dst ? left : full,
          stops: lu.stops + (v === dst ? 0 : 1),
          from: u,
          hop: { path: p, minutes },
          charge,
          arrive: left,
        };
        if (better(label, labels.get(v))) labels.set(v, label);
      }
    }
    const end = labels.get(dst);
    if (!end) return null;
    const hops: Hop[] = [];
    const routeStops: Stop[] = [];
    for (let n = dst; n !== src;) {
      const l = labels.get(n) as Label;
      hops.push(l.hop as Hop);
      if (n !== dst)
        routeStops.push({
          nodeId: n,
          stationId: this.nodeStation.get(n) as string,
          arrive: l.arrive,
          chargeMin: l.charge,
        });
      n = l.from as string;
    }
    hops.reverse();
    routeStops.reverse();
    return {
      hops,
      stops: routeStops,
      travelMin: hops.reduce((s, h) => s + h.minutes, 0),
      chargeMin: routeStops.reduce((s, x) => s + x.chargeMin, 0),
      arrival: end.battery,
      lengthM: hops.reduce((s, h) => s + h.path.lengthM, 0),
    };
  }

  // Straight-line metres between two nodes.
  crowM(a: string, b: string): number {
    const na = this.nodes.get(a);
    const nb = this.nodes.get(b);
    if (!na || !nb) return Infinity;
    return haversineKm(na.lat, na.lon, nb.lat, nb.lon) * 1000;
  }
}

// Splits a way into pieces of at most MAX_ORDER_M walked from each piece's
// first node (the walked length bounds the distance of every point of the
// geometry from the first one). An edge is never cut (each is ≤ 2,500 m).
export function splitPath(path: Path, maxM = MAX_ORDER_M): Path[] {
  if (path.arcs.length === 0) return [];
  const out: Path[] = [];
  let cur: Arc[] = [];
  let len = 0;
  for (const arc of path.arcs) {
    if (cur.length > 0 && len + arc.lengthM > maxM) {
      out.push(pieceOf(cur, len));
      cur = [];
      len = 0;
    }
    cur.push(arc);
    len += arc.lengthM;
  }
  out.push(pieceOf(cur, len));
  return out;
}

function pieceOf(arcs: Arc[], lengthM: number): Path {
  return { nodes: [arcs[0].from, ...arcs.map((a) => a.to)], arcs, lengthM };
}
