"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { formatDateTime } from "@/lib/i18n";
import { opsRobotsText } from "@/lib/i18n/messages/ops-robots";
import {
  RECENT_SNAPSHOTS,
  cameraButtons,
  mergeSnapshots,
  requestStatus,
  type CameraRequestRow,
  type SnapshotRow,
} from "@/lib/robots/camera";
import {
  parseVideoSignal,
  type CameraKind,
  type RobotState,
  type SnapshotReason,
} from "@/lib/robots/protocol";
import { createClient } from "@/lib/supabase/browser";
import styles from "./robot-camera.module.css";
import { RobotVideo, type RobotVideoHandle } from "./robot-video";
import { useRobotEvents } from "./use-robot-channel";

const C = opsRobotsText.camera;
// Signed URLs of the photos live this long (they are re-made on every read).
const SIGNED_URL_S = 600;
// While a request waits, its row is read this often (the robot's broadcast
// usually comes first).
const REQUEST_POLL_MS = 3_000;

const RobotPanorama = dynamic(() => import("./robot-panorama").then((m) => m.RobotPanorama), {
  ssr: false,
});

interface Props {
  robotId: string;
  // The robot's latest state, whatever its order (live or the server's).
  state: RobotState | null;
  // No state for a minute: the robot is not heard from.
  stale: boolean;
  // The mission the block sits on, if any: its photos carry a mark.
  missionId?: string | null;
}

// The robot camera block (spec 2026-12-04-filo-haritasi-design.md §5.7):
// "Fotoğraf" (front camera), "360°" (the kit's camera) and "Canlı" (live view)
// as the robot's last state.camera allows and only while it is heard from;
// its recent photos, opened large (a 360° one in the panorama viewer).
// Self-contained: it reads and asks with the signed-in user's own session
// (row level security: the org's ops and field staff), so the fleet panel can
// mount it as the request page's live card does.
export function RobotCamera({ robotId, state, stale, missionId = null }: Props) {
  const caps = cameraButtons(state, stale);
  const [snapshots, setSnapshots] = useState<SnapshotRow[]>([]);
  const [request, setRequest] = useState<CameraRequestRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<SnapshotRow | null>(null);
  const [live, setLive] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  const video = useRef<RobotVideoHandle>(null);

  // The browser's client (a singleton there); never made during the server render.
  const loadSnapshots = useCallback(async () => {
    const supabase = createClient();
    const { data, error: readError } = await supabase
      .from("robot_snapshot")
      .select("id, kind, reason, taken_at, mission_id, width, height, storage_path")
      .eq("robot_id", robotId)
      .order("taken_at", { ascending: false })
      .limit(RECENT_SNAPSHOTS);
    if (readError || !data) return;
    const paths = data.map((r) => r.storage_path);
    const signed = paths.length
      ? await supabase.storage.from("robot-snapshots").createSignedUrls(paths, SIGNED_URL_S)
      : { data: [] };
    const urlOf = new Map((signed.data ?? []).map((s) => [s.path, s.signedUrl]));
    const rows: SnapshotRow[] = data.map((r) => ({
      id: r.id,
      kind: r.kind as CameraKind,
      reason: r.reason as SnapshotReason,
      takenAt: r.taken_at,
      missionId: r.mission_id,
      width: r.width,
      height: r.height,
      storagePath: r.storage_path,
      url: urlOf.get(r.storage_path) ?? null,
    }));
    setSnapshots((prev) =>
      mergeSnapshots(
        rows,
        prev.filter((p) => rows.some((r) => r.id === p.id)),
      ),
    );
  }, [robotId]);

  const loadRequest = useCallback(
    async (id: string) => {
      const { data } = await createClient()
        .from("robot_camera_request")
        .select("id, kind, status, message, requested_at, snapshot_id")
        .eq("id", id)
        .maybeSingle();
      if (!data) return;
      setRequest({
        id: data.id,
        kind: data.kind as CameraKind,
        status: data.status as CameraRequestRow["status"],
        message: data.message,
        requestedAt: data.requested_at,
        snapshotId: data.snapshot_id,
      });
      if (data.status === "done") void loadSnapshots();
    },
    [loadSnapshots],
  );

  // First read, and the clock (browser only).
  useEffect(() => {
    const first = setTimeout(() => {
      setNow(Date.now());
      void loadSnapshots();
    }, 0);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearTimeout(first);
      clearInterval(tick);
    };
  }, [loadSnapshots]);

  const waiting = request != null && requestStatus(request, now) === "pending";
  useEffect(() => {
    if (!waiting || !request) return;
    const timer = setInterval(() => void loadRequest(request.id), REQUEST_POLL_MS);
    return () => clearInterval(timer);
  }, [waiting, request, loadRequest]);

  useRobotEvents(robotId, (event, payload) => {
    const p = payload as { request_id?: unknown } | null;
    if (event === "snapshot") {
      void loadSnapshots();
      if (request && p?.request_id === request.id) void loadRequest(request.id);
    } else if (event === "camera_result") {
      if (request && p?.request_id === request.id) void loadRequest(request.id);
    } else if (event === "video_signal") {
      const signal = parseVideoSignal(payload);
      if (signal) video.current?.onSignal(signal);
    }
  });

  async function ask(kind: CameraKind) {
    setBusy(true);
    setError(null);
    const { data, error: rpcError } = await createClient().rpc("ops_robot_camera_request", {
      p_robot_id: robotId,
      p_kind: kind,
    });
    setBusy(false);
    if (rpcError || typeof data !== "string") {
      const code = rpcError?.code === "P0002" ? "not_found" : (rpcError?.details ?? "failed");
      setError(C.errors[code] ?? C.errors.failed);
      return;
    }
    setRequest({
      id: data,
      kind,
      status: "pending",
      message: null,
      requestedAt: new Date().toISOString(),
      snapshotId: null,
    });
  }

  if (!caps && !live) return null;
  const status = request ? requestStatus(request, now) : null;

  return (
    <section className={styles.camera} data-testid="robot-camera" aria-label={C.title}>
      <h3 className={styles.title}>{C.title}</h3>
      {caps && (
        <div className={styles.actions}>
          {caps.front && (
            <Button
              size="sm"
              variant="secondary"
              disabled={busy || waiting}
              onClick={() => void ask("front")}
              data-camera-action="front"
            >
              {C.photo}
            </Button>
          )}
          {caps.pano360 && (
            <Button
              size="sm"
              variant="secondary"
              disabled={busy || waiting}
              onClick={() => void ask("pano360")}
              data-camera-action="pano360"
            >
              {C.pano}
            </Button>
          )}
          {caps.live && !live && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setLive(true)}
              data-camera-action="live"
            >
              {C.live}
            </Button>
          )}
        </div>
      )}
      {error && (
        <Alert tone="warning" testId="robot-camera-error">
          <p>{error}</p>
        </Alert>
      )}
      {status === "pending" && (
        <p className={styles.hint} role="status" data-testid="robot-camera-waiting">
          {C.waiting}
        </p>
      )}
      {status === "expired" && (
        <p className={styles.hint} role="status">
          {C.expired}
        </p>
      )}
      {status === "failed" && request?.message && (
        <Alert tone="warning" testId="robot-camera-failed">
          <p>{C.failures[request.message] ?? request.message}</p>
        </Alert>
      )}
      {live && <RobotVideo ref={video} robotId={robotId} onClose={() => setLive(false)} />}
      <h4 className={styles.subtitle}>{C.recent}</h4>
      {snapshots.length === 0 ? (
        <p className={styles.hint}>{C.none}</p>
      ) : (
        <ul className={styles.grid} data-testid="robot-snapshots">
          {snapshots.map((s) => {
            const when = formatDateTime(s.takenAt);
            return (
              <li key={s.id} className={styles.thumb} data-snapshot-id={s.id} data-kind={s.kind}>
                <button
                  type="button"
                  className={styles.thumbButton}
                  onClick={() => setShown(s)}
                  aria-label={C.open(when)}
                >
                  {s.url ? (
                    // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed URL
                    <img src={s.url} alt="" className={styles.image} loading="lazy" />
                  ) : (
                    <span className={styles.missing} />
                  )}
                </button>
                <span className={styles.caption}>
                  {C.takenAt(when, C.reason[s.reason] ?? s.reason, C.kind[s.kind] ?? s.kind)}
                  {missionId && s.missionId === missionId && (
                    <>
                      {" "}
                      <Badge tone="neutral">{C.thisMission}</Badge>
                    </>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <p className={styles.hint}>{C.privacy}</p>
      <Dialog
        open={shown != null}
        onClose={() => setShown(null)}
        title={
          shown
            ? C.takenAt(
                formatDateTime(shown.takenAt),
                C.reason[shown.reason] ?? shown.reason,
                C.kind[shown.kind] ?? shown.kind,
              )
            : ""
        }
        closeLabel={C.closeView}
      >
        {shown?.url &&
          (shown.kind === "pano360" ? (
            <RobotPanorama id={shown.id} url={shown.url} label={C.panoLabel} />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed URL
            <img
              src={shown.url}
              alt={C.viewLabel}
              className={styles.large}
              data-testid="robot-snapshot-large"
            />
          ))}
      </Dialog>
    </section>
  );
}
