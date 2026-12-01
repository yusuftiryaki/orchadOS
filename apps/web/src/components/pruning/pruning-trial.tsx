"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Panel } from "@/components/ui/panel";
import { formatNumber } from "@/lib/i18n";
import { pruningText as T } from "@/lib/i18n/messages/pruning";
import { ADVICE_URL, distance, nearestTree, parseAdvice, type Advice } from "@/lib/pruning/advice";
import {
  decide,
  feedbackFile,
  loadDecisions,
  saveDecisions,
  type Decision,
  type Decisions,
} from "@/lib/pruning/feedback";
import { arSupported } from "@/lib/world/ar";
import { branchFacts, branchWhy } from "./branch-facts";
import type { ArMode } from "./pruning-ar-overlay";
import type { TreeScene } from "./tree-scene";
import styles from "./pruning.module.css";

const PruningArOverlay = dynamic(() => import("./pruning-ar-overlay"), { ssr: false });

// The trial screen (İP22): a tree in 3D with the branches proposed to cut, the
// answers, and the way into AR on a phone that has it.
export function PruningTrial() {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<TreeScene | null>(null);
  const [advice, setAdvice] = useState<Advice | null>(null);
  const [failed, setFailed] = useState(false);
  const [sceneState, setSceneState] = useState<"loading" | "ready" | "failed">("loading");
  const [treeId, setTreeId] = useState<string | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [decisions, setDecisions] = useState<Decisions>({});
  const [saved, setSaved] = useState(true);
  const [arReady, setArReady] = useState<boolean | null>(null);
  const [ar, setAr] = useState<ArMode | null>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const response = await fetch(ADVICE_URL);
        if (!response.ok) throw new Error(String(response.status));
        const body = parseAdvice(await response.json());
        if (!live) return;
        setAdvice(body);
        setDecisions(loadDecisions(body, window.localStorage));
        const most = [...body.trees].sort((a, b) => b.suggestions.length - a.suggestions.length);
        setTreeId(most[0]?.id ?? null);
      } catch {
        if (live) setFailed(true);
      }
    })();
    void arSupported().then((ok) => live && setArReady(ok));
    return () => {
      live = false;
    };
  }, []);

  const tree = advice?.trees.find((x) => x.id === treeId) ?? null;

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !advice) return;
    let live = true;
    void import("./tree-scene")
      .then(({ TreeScene }) => {
        if (!live) return;
        sceneRef.current = new TreeScene(host, setFocusId);
        setSceneState("ready");
      })
      .catch(() => live && setSceneState("failed"));
    return () => {
      live = false;
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, [advice]);

  useEffect(() => {
    if (sceneState !== "ready" || !tree) return;
    sceneRef.current?.show(tree);
    sceneRef.current?.update(focusId, decisions);
  }, [sceneState, tree, focusId, decisions]);

  const answer = useCallback(
    (id: string, decision: Decision) => {
      if (!advice) return;
      const next = decide(decisions, id, decision);
      setDecisions(next);
      setSaved(saveDecisions(advice, next, window.localStorage));
    },
    [advice, decisions],
  );

  const pick = (id: string) => {
    setTreeId(id);
    setFocusId(null);
  };

  if (failed) return <Alert tone="danger">{T.failed}</Alert>;
  if (!advice || !tree) return <p role="status">{T.loading}</p>;

  const total = advice.trees.reduce((n, x) => n + x.suggestions.length, 0);
  const answered = Object.keys(decisions).length;
  const partner = nearestTree(advice.trees, tree);
  const download = () => {
    const file = new Blob([JSON.stringify(feedbackFile(advice, decisions), null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = "budama-cevaplari.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className={styles.layout} data-testid="pruning-trial" data-scene={sceneState}>
      <div className={styles.main}>
        <p>
          <Badge tone="warning">{T.synthetic}</Badge>
        </p>
        <div className={styles.trees} role="group" aria-label={T.trees}>
          {advice.trees.map((x) => (
            <Button
              key={x.id}
              size="sm"
              variant={x.id === tree.id ? "primary" : "secondary"}
              aria-pressed={x.id === tree.id}
              onClick={() => pick(x.id)}
            >
              {T.treeButton(x.code, x.suggestions.length)}
            </Button>
          ))}
        </div>
        <div ref={hostRef} className={styles.viewer} role="img" aria-label={T.viewer(tree.code)}>
          {sceneState === "failed" && <p role="alert">{T.noWebgl}</p>}
        </div>
        <p className="muted">{T.viewerHint}</p>
      </div>

      <div className={styles.side}>
        <Panel title={T.ar.title}>
          {arReady ? (
            <div className={styles.actions}>
              <Button onClick={() => setAr("free")} data-testid="pruning-ar-free">
                {T.ar.free}
              </Button>
              <p className="muted">{T.ar.freeHint}</p>
              {partner && (
                <>
                  <Button
                    variant="secondary"
                    onClick={() => setAr("pair")}
                    data-testid="pruning-ar-pair"
                  >
                    {T.ar.pair}
                  </Button>
                  <p className="muted">
                    {T.ar.pairHint(
                      tree.code,
                      partner.code,
                      formatNumber(distance(tree, partner), 1),
                    )}
                  </p>
                </>
              )}
            </div>
          ) : (
            arReady === false && <p className="muted">{T.ar.unsupported}</p>
          )}
        </Panel>

        <Panel title={T.list} description={T.answered(answered, total)}>
          {tree.suggestions.length === 0 && <p>{T.none}</p>}
          <ol className={styles.branches}>
            {tree.suggestions.map((s, i) => (
              <li
                key={s.id}
                className={styles.branch}
                data-testid="pruning-branch"
                data-focused={s.id === focusId}
                data-decision={decisions[s.id] ?? ""}
              >
                <button type="button" className={styles.name} onClick={() => setFocusId(s.id)}>
                  {T.branch(i + 1)}
                </button>
                <span>{branchFacts(s)}</span>
                <span className="muted">{branchWhy(s)}</span>
                <div className={styles.actions}>
                  {(["cut", "kept"] as const).map((d) => (
                    <Button
                      key={d}
                      size="sm"
                      variant={decisions[s.id] === d ? "primary" : "secondary"}
                      aria-pressed={decisions[s.id] === d}
                      onClick={() => answer(s.id, d)}
                    >
                      {T[d]}
                    </Button>
                  ))}
                </div>
              </li>
            ))}
          </ol>
          {!saved && <Alert tone="warning">{T.notSaved}</Alert>}
          <p className="muted">{T.keptOnDevice}</p>
          <Button variant="secondary" disabled={answered === 0} onClick={download}>
            {T.download}
          </Button>
        </Panel>
      </div>

      {ar && (
        <PruningArOverlay
          mode={ar}
          tree={tree}
          partner={partner}
          trees={advice.trees}
          decisions={decisions}
          onAnswer={answer}
          onClose={() => setAr(null)}
        />
      )}
    </div>
  );
}
