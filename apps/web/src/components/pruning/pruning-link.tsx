"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/i18n";
import { pruningLinkText as T } from "@/lib/i18n/messages/pruning-link";
import {
  linkTrees,
  parseLinkAdvice,
  phoneEn,
  toAdviceTree,
  tokenFromLocation,
  type LinkAdvice,
  type LinkView,
} from "@/lib/pruning/link";
import { arSupported } from "@/lib/world/ar";
import type { BareTree } from "./link-ar";
import type { TreeScene } from "./tree-scene";
import styles from "./pruning-link.module.css";

const LinkArOverlay = dynamic(() => import("./link-ar-overlay"), { ssr: false });

// The worker's page of a pruning link (İP22,
// docs/superpowers/specs/2026-12-02-budama-usta-baglantisi-design.md §3): the
// token from the address fragment is posted to /budama/veri once; then the
// tree list, the chosen tree in 3D with its branches to cut, and the camera
// view where the phone has it. No probability, reasons or answers.

type State =
  | { kind: "loading" }
  | { kind: "invalid" }
  | { kind: "failed" }
  | { kind: "noAdvice"; view: LinkView }
  | { kind: "ready"; view: LinkView; advice: LinkAdvice };

export function PruningLink() {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const token = tokenFromLocation(window.location.hash, window.location.search);
    let live = true;
    const set = (s: State) => live && setState(s);
    if (!token) {
      set({ kind: "invalid" });
      return;
    }
    set({ kind: "loading" });
    void (async () => {
      try {
        const response = await fetch("/budama/veri", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ token }),
          cache: "no-store",
        });
        if (response.status === 404 || response.status === 400) return set({ kind: "invalid" });
        if (!response.ok) return set({ kind: "failed" });
        const body = (await response.json()) as { view: LinkView; advice: unknown };
        if (body.advice == null) return set({ kind: "noAdvice", view: body.view });
        set({ kind: "ready", view: body.view, advice: parseLinkAdvice(body.advice) });
      } catch {
        set({ kind: "failed" });
      }
    })();
    return () => {
      live = false;
    };
  }, [attempt]);

  return (
    <main className={styles.page} data-testid="pruning-link" data-state={state.kind}>
      {state.kind === "loading" && <p role="status">{T.loading}</p>}
      {state.kind === "invalid" && (
        <Alert tone="warning" title={T.title}>
          <p>{T.invalid}</p>
        </Alert>
      )}
      {state.kind === "failed" && (
        <Alert tone="danger" title={T.title}>
          <p>{T.failed}</p>
          <Button size="sm" variant="secondary" onClick={() => setAttempt((n) => n + 1)}>
            {T.retry}
          </Button>
        </Alert>
      )}
      {state.kind === "noAdvice" && (
        <>
          <Header view={state.view} />
          <Alert tone="neutral">
            <p>{T.noAdvice}</p>
          </Alert>
        </>
      )}
      {state.kind === "ready" && <Ready view={state.view} advice={state.advice} />}
    </main>
  );
}

function Header({ view }: { view: LinkView }) {
  return (
    <header className={styles.header}>
      <p className={styles.kicker}>{T.title}</p>
      <h1>{view.parcelName}</h1>
      <p className="muted">
        {T.expires(formatDate(view.expiresAt))}
        {view.advice && ` · ${T.scanned(formatDate(view.advice.scannedOn))}`}
      </p>
      {view.demo && (
        <p>
          <Badge tone="warning">{T.synthetic}</Badge>
        </p>
      )}
    </header>
  );
}

function Ready({ view, advice }: { view: LinkView; advice: LinkAdvice }) {
  const list = useMemo(() => linkTrees(view, advice), [view, advice]);
  const [treeId, setTreeId] = useState<string | null>(null);
  const [arReady, setArReady] = useState<boolean | null>(null);
  const [ar, setAr] = useState(false);
  const viewerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    let live = true;
    void arSupported().then((ok) => live && setArReady(ok));
    return () => {
      live = false;
    };
  }, []);

  // Unmeasured trees with a place in the inventory: a label in AR.
  const bare = useMemo((): BareTree[] => {
    const measured = new Set(advice.trees.map((t) => t.treeId));
    return view.trees.flatMap((t) =>
      measured.has(t.treeId) || !t.position
        ? []
        : [
            {
              treeId: t.treeId,
              code: t.code,
              footEn: phoneEn(advice.origin, { longitude: t.position[0], latitude: t.position[1] }),
            },
          ],
    );
  }, [view, advice]);

  const tree = advice.trees.find((t) => t.treeId === treeId) ?? null;

  const pick = useCallback((id: string) => {
    setTreeId(id);
    requestAnimationFrame(() => viewerRef.current?.scrollIntoView({ block: "nearest" }));
  }, []);

  return (
    <>
      <Header view={view} />
      <section className={styles.ar}>
        {arReady ? (
          <Button block onClick={() => setAr(true)} data-testid="pruning-link-open-ar">
            {T.openAr}
          </Button>
        ) : (
          arReady === false && <p className="muted">{T.arUnsupported}</p>
        )}
      </section>
      <section ref={viewerRef} aria-label={tree ? T.viewer(tree.code) : T.pickTree}>
        {tree ? (
          <>
            <TreeViewer adviceTree={tree} />
            <p className="muted">{T.viewerHint}</p>
          </>
        ) : (
          <p className="muted">{T.pickTree}</p>
        )}
      </section>
      <section>
        <h2 className={styles.listTitle}>{T.trees}</h2>
        <div className={styles.trees} role="group" aria-label={T.trees}>
          {list.map((t) => (
            <button
              key={t.treeId}
              type="button"
              className={styles.tree}
              data-testid="pruning-link-tree"
              data-measured={t.measured}
              aria-pressed={t.treeId === treeId}
              disabled={!t.measured}
              onClick={() => pick(t.treeId)}
            >
              {T.treeButton(t.code, t.measured ? T.cuts(t.cuts) : T.unmeasured)}
            </button>
          ))}
        </div>
      </section>
      {ar && (
        <LinkArOverlay advice={advice} bare={bare} demo={view.demo} onClose={() => setAr(false)} />
      )}
    </>
  );
}

function TreeViewer({ adviceTree }: { adviceTree: LinkAdvice["trees"][number] }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<TreeScene | null>(null);
  const [scene, setScene] = useState<"loading" | "ready" | "failed">("loading");

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let live = true;
    void import("./tree-scene")
      .then(({ TreeScene }) => {
        if (!live) return;
        sceneRef.current = new TreeScene(host);
        setScene("ready");
      })
      .catch(() => live && setScene("failed"));
    return () => {
      live = false;
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (scene === "ready") sceneRef.current?.show(toAdviceTree(adviceTree));
  }, [scene, adviceTree]);

  return (
    <div
      ref={hostRef}
      className={styles.viewer}
      role="img"
      aria-label={T.viewer(adviceTree.code)}
      data-testid="pruning-link-viewer"
      data-scene={scene}
    >
      {scene === "failed" && <p role="alert">{T.noWebgl}</p>}
    </div>
  );
}
