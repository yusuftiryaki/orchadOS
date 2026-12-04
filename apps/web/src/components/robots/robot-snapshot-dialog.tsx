"use client";

import dynamic from "next/dynamic";
import { Dialog } from "@/components/ui/dialog";
import { formatDateTime } from "@/lib/i18n";
import { opsRobotsText } from "@/lib/i18n/messages/ops-robots";
import type { CameraKind, SnapshotReason } from "@/lib/robots/protocol";
import styles from "./robot-camera.module.css";

const C = opsRobotsText.camera;

const RobotPanorama = dynamic(() => import("./robot-panorama").then((m) => m.RobotPanorama), {
  ssr: false,
});

export interface ShownSnapshot {
  id: string;
  kind: CameraKind;
  reason: SnapshotReason;
  takenAt: string;
  // A short-lived signed URL (null when it could not be made).
  url: string | null;
}

// A robot photo opened large (spec §5.7): a front camera photo as an image,
// a 360° one in the tour's panorama viewer. The camera block and the fleet
// map's attention list open it.
export function RobotSnapshotDialog({
  shown,
  onClose,
}: {
  shown: ShownSnapshot | null;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={shown != null}
      onClose={onClose}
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
  );
}
