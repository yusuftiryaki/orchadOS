"use client";

import "@photo-sphere-viewer/core/index.css";
import { useId } from "react";
import { usePanoramaViewer } from "@/components/panorama/use-panorama-viewer";
import chrome from "@/components/panorama/panorama.module.css";
import { t } from "@/lib/i18n";
import styles from "./robot-camera.module.css";

// A robot's 360° photo in the garden tour's panorama viewer (Photo Sphere
// Viewer through usePanoramaViewer). Loaded only in the browser
// (robot-camera.tsx imports it with next/dynamic).
export function RobotPanorama({ id, url, label }: { id: string; url: string; label: string }) {
  const hintId = useId();
  const { containerRef, loaded, broken, onFocus, onBlur } = usePanoramaViewer({
    panoramaId: id,
    image: url,
    kind: "full",
    fullUrl: null,
    lookYawDeg: 0,
    lookPitchDeg: -5,
    lookVersion: 0,
    defaultZoom: 20,
    markers: [],
  });
  return (
    <div className={chrome.wrap}>
      <div
        ref={containerRef}
        className={`${styles.pano} ${chrome.frame}`}
        data-testid="robot-snapshot-pano"
        data-loaded={loaded ? "true" : "false"}
        aria-label={label}
        aria-describedby={hintId}
        role="region"
        tabIndex={broken ? undefined : 0}
        onFocus={onFocus}
        onBlur={onBlur}
      />
      <p id={hintId} className={chrome.visuallyHidden}>
        {t.panorama.keyboardHint}
      </p>
      {broken ? (
        <p className={chrome.error} role="alert">
          {t.panorama.unsupported}
        </p>
      ) : (
        !loaded && (
          <p className={chrome.status} role="status">
            {t.panorama.loading}
          </p>
        )
      )}
    </div>
  );
}
