// The robot camera's pure rules for the screen (docs/superpowers/specs/
// 2026-12-04-filo-haritasi-design.md §5.7): which buttons show, how a request
// reads, and the snapshot rows. No I/O.

import type { CameraCaps, CameraKind, RobotState, SnapshotReason } from "./protocol";

/** A pending request older than this counts as expired (robot_fetch_order's window). */
export const REQUEST_EXPIRES_MS = 60_000;
/** How many recent photos the block lists. */
export const RECENT_SNAPSHOTS = 8;

/**
 * The camera buttons to show: only while the robot's last state says it has
 * a camera and the robot is not silent. An older agent sends no `camera`.
 */
export function cameraButtons(state: RobotState | null, stale: boolean): CameraCaps | null {
  const caps = state?.camera;
  if (stale || !caps) return null;
  if (!caps.front && !caps.live && !caps.pano360) return null;
  return caps;
}

export type RequestStatus = "pending" | "done" | "failed" | "expired";

export interface CameraRequestRow {
  id: string;
  kind: CameraKind;
  status: RequestStatus;
  message: string | null;
  requestedAt: string;
  snapshotId: string | null;
}

/** The request's status as the screen shows it: pending past 60 s is expired. */
export function requestStatus(row: CameraRequestRow, now: number | null): RequestStatus {
  if (row.status !== "pending" || now == null) return row.status;
  return now - Date.parse(row.requestedAt) > REQUEST_EXPIRES_MS ? "expired" : "pending";
}

export interface SnapshotRow {
  id: string;
  kind: CameraKind;
  reason: SnapshotReason;
  takenAt: string;
  missionId: string | null;
  width: number;
  height: number;
  storagePath: string;
  // A short-lived signed URL (null when it could not be made).
  url: string | null;
}

/** Newest first; one row per id (a live notice and a read may both bring it). */
export function mergeSnapshots(a: SnapshotRow[], b: SnapshotRow[], limit = RECENT_SNAPSHOTS) {
  const byId = new Map<string, SnapshotRow>();
  for (const row of [...a, ...b]) {
    const known = byId.get(row.id);
    byId.set(row.id, known && known.url && !row.url ? known : row);
  }
  return [...byId.values()]
    .sort((x, y) => Date.parse(y.takenAt) - Date.parse(x.takenAt) || y.id.localeCompare(x.id))
    .slice(0, limit);
}

/** mm:ss of what is left until `until`, never negative. */
export function remaining(until: string | null, now: number | null): string | null {
  if (!until || now == null) return null;
  const s = Math.max(0, Math.round((Date.parse(until) - now) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Signed URLs of robot photos live this long (s). */
export const SIGNED_URL_S = 600;
/** A held signed URL is made again when it has less than this left (ms). */
export const RESIGN_BEFORE_MS = 120_000;

export interface SignedUrl {
  url: string;
  // When it stops working (this browser's clock, ms).
  until: number;
}

/**
 * The paths whose signed URL is missing or runs out soon: only these are
 * signed again, so a thumbnail keeps its URL (and its loaded image) across
 * the fleet map's 30-second reads.
 */
export function pathsToSign(
  paths: readonly string[],
  held: ReadonlyMap<string, SignedUrl>,
  now: number,
): string[] {
  return [...new Set(paths)].filter((p) => {
    const h = held.get(p);
    return !h || h.until - now < RESIGN_BEFORE_MS;
  });
}
