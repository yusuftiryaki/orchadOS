"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { opsRobotsText } from "@/lib/i18n/messages/ops-robots";
import { remaining } from "@/lib/robots/camera";
import type { VideoSignal } from "@/lib/robots/protocol";
import {
  VideoSession,
  type IceServerConfig,
  type PeerLike,
  type VideoApi,
  type VideoStatus,
} from "@/lib/robots/video-session";
import { createClient } from "@/lib/supabase/browser";
import styles from "./robot-camera.module.css";

const V = opsRobotsText.camera.video;

export interface RobotVideoHandle {
  onSignal(signal: VideoSignal): void;
}

// The browser's side of the robot-video function and the session RPCs.
function videoApi(): VideoApi {
  const supabase = createClient();
  return {
    async open(robotId) {
      const { data, error } = await supabase.functions.invoke("robot-video", {
        body: { action: "open", robot_id: robotId },
      });
      if (error) {
        const context = (error as { context?: Response }).context;
        const body = context ? await context.json().catch(() => null) : null;
        return { ok: false, error: String(body?.detail ?? body?.error ?? "failed") };
      }
      const d = data as { session_id: string; expires_at: string; ice_servers: IceServerConfig[] };
      return {
        ok: true,
        sessionId: d.session_id,
        expiresAt: d.expires_at,
        iceServers: d.ice_servers,
      };
    },
    async signal(sessionId, type, payload) {
      const { error } = await supabase.rpc("ops_robot_video_signal", {
        p_session_id: sessionId,
        p_type: type,
        p_payload: payload as never,
      });
      if (error) throw error;
    },
    async extend(sessionId) {
      const { data, error } = await supabase.rpc("ops_robot_video_extend", {
        p_session_id: sessionId,
      });
      if (error) throw error;
      return data as string;
    },
    async close(sessionId, reason) {
      const { error } = await supabase.rpc("ops_robot_video_close", {
        p_session_id: sessionId,
        p_reason: reason,
      });
      if (error) throw error;
    },
  };
}

const ENDED: Record<string, string> = {
  replaced: V.replaced,
  expired: V.expired,
  no_connection: V.noConnection,
};

// The live view (WebRTC, receive only): opens when mounted, closes when
// unmounted, when the tab is hidden or with "Kapat". Nothing is recorded.
export const RobotVideo = forwardRef<RobotVideoHandle, { robotId: string; onClose: () => void }>(
  function RobotVideo({ robotId, onClose }, ref) {
    const video = useRef<HTMLVideoElement>(null);
    const session = useRef<VideoSession | null>(null);
    const [status, setStatus] = useState<VideoStatus | null>(null);
    const [now, setNow] = useState<number | null>(null);
    const [extendFailed, setExtendFailed] = useState(false);
    const unsupported = typeof window !== "undefined" && !("RTCPeerConnection" in window);

    useImperativeHandle(ref, () => ({
      onSignal: (signal) => void session.current?.onSignal(signal),
    }));

    useEffect(() => {
      if (unsupported) return;
      const s = new VideoSession(robotId, {
        api: videoApi(),
        createPeer: (iceServers) => new RTCPeerConnection({ iceServers }) as unknown as PeerLike,
        onStatus: setStatus,
        onStream: (stream) => {
          if (video.current) video.current.srcObject = (stream as MediaStream | null) ?? null;
        },
      });
      session.current = s;
      void s.start();
      const hidden = () => {
        if (document.visibilityState === "hidden") void s.stop();
      };
      document.addEventListener("visibilitychange", hidden);
      const tick = setInterval(() => setNow(Date.now()), 1000);
      return () => {
        document.removeEventListener("visibilitychange", hidden);
        clearInterval(tick);
        void s.stop();
        session.current = null;
      };
    }, [robotId, unsupported]);

    const phase = status?.phase ?? "opening";
    const left =
      phase === "live" || phase === "connecting" ? remaining(status?.expiresAt ?? null, now) : null;
    const errors = opsRobotsText.camera.errors;

    return (
      <div className={styles.video} data-testid="robot-video" data-phase={phase}>
        <div className={styles.videoHead}>
          <strong>{V.title}</strong>
          {phase === "live" && <Badge tone="success">{V.live}</Badge>}
          {left && <span className={styles.hint}>{V.remaining(left)}</span>}
        </div>
        {unsupported ? (
          <Alert tone="warning">
            <p>{V.unsupported}</p>
          </Alert>
        ) : (
          <video
            ref={video}
            className={styles.player}
            autoPlay
            playsInline
            muted
            aria-label={V.title}
          />
        )}
        {(phase === "opening" || phase === "connecting") && (
          <p className={styles.hint} role="status">
            {V.opening}
          </p>
        )}
        {phase === "failed" && (
          <Alert tone="warning" testId="robot-video-failed">
            <p>
              {status?.reason === "no_connection"
                ? V.noConnection
                : (errors[status?.reason ?? ""] ?? errors.failed)}
            </p>
          </Alert>
        )}
        {phase === "ended" && status?.reason !== "closed" && (
          <p className={styles.hint} role="status">
            {ENDED[status?.reason ?? ""] ?? V.ended}
          </p>
        )}
        {extendFailed && (phase === "live" || phase === "connecting") && (
          <p className={styles.hint} role="alert" data-testid="robot-video-extend-failed">
            {V.extendFailed}
          </p>
        )}
        <div className={styles.actions}>
          {(phase === "live" || phase === "connecting") && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setExtendFailed(false);
                session.current?.extend().catch(() => setExtendFailed(true));
              }}
            >
              {V.extend}
            </Button>
          )}
          {phase === "live" && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void video.current?.requestFullscreen?.()}
            >
              {V.fullscreen}
            </Button>
          )}
          <Button
            size="sm"
            variant="quiet"
            onClick={() => {
              void session.current?.stop();
              onClose();
            }}
          >
            {V.stop}
          </Button>
        </div>
        <p className={styles.hint}>{V.notRecorded}</p>
      </div>
    );
  },
);
