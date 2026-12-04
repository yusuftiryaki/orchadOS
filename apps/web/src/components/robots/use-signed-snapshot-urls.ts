"use client";

import { useEffect, useState } from "react";
import { RESIGN_BEFORE_MS, SIGNED_URL_S, pathsToSign, type SignedUrl } from "@/lib/robots/camera";
import { createClient } from "@/lib/supabase/browser";

// Signed URLs of robot photos (bucket robot-snapshots), made with the
// signed-in user's own session: the storage policy lets the org's ops and
// field staff read, never owners or viewers (the same path as the camera
// block). A URL is kept while it lives and made again shortly before it
// runs out.
export function useSignedSnapshotUrls(paths: readonly string[]): ReadonlyMap<string, string> {
  const [held, setHeld] = useState<ReadonlyMap<string, SignedUrl>>(new Map());
  const [tick, setTick] = useState(0);
  const key = [...new Set(paths)].sort().join("\n");

  useEffect(() => {
    const wanted = key ? key.split("\n") : [];
    const now = Date.now();
    const missing = pathsToSign(wanted, held, now);
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    if (missing.length > 0) {
      void createClient()
        .storage.from("robot-snapshots")
        .createSignedUrls(missing, SIGNED_URL_S)
        .then(({ data }) => {
          if (cancelled) return;
          const at = Date.now();
          const until = at + SIGNED_URL_S * 1000;
          setHeld((prev) => {
            const out = new Map([...prev].filter(([p]) => wanted.includes(p)));
            // A path that could not be signed is tried again in a minute.
            for (const p of missing) out.set(p, { url: "", until: at + RESIGN_BEFORE_MS + 60_000 });
            for (const s of data ?? []) {
              if (s.path && s.signedUrl) out.set(s.path, { url: s.signedUrl, until });
            }
            return out;
          });
        })
        .catch(() => {
          // The next read of the list tries again.
        });
    } else {
      const next = Math.min(...wanted.map((p) => held.get(p)!.until - RESIGN_BEFORE_MS));
      if (Number.isFinite(next)) {
        timer = setTimeout(() => setTick((t) => t + 1), Math.max(1_000, next - now));
      }
    }
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [key, held, tick]);

  // Only the paths asked for now (the held ones of earlier paths are dropped
  // at the next signing).
  const out = new Map<string, string>();
  for (const p of paths) {
    const url = held.get(p)?.url;
    if (url) out.set(p, url);
  }
  return out;
}
