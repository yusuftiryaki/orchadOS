import type { Advice } from "./advice";

// "Kestim" / "kesmedim" answers (İP22). They stay on this device until they are
// downloaded and read by `orchados-pipeline lidar advice feedback`.

export type Decision = "cut" | "kept";
export type Decisions = Record<string, Decision>;

const key = (a: Advice) => `orchados.pruning-feedback/${a.sessionId}/${a.modelHash.slice(0, 16)}`;

interface Store {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function loadDecisions(advice: Advice, store: Store): Decisions {
  try {
    const saved = JSON.parse(store.getItem(key(advice)) ?? "{}") as Record<string, unknown>;
    const ids = new Set(advice.trees.flatMap((t) => t.suggestions.map((s) => s.id)));
    const out: Decisions = {};
    for (const [id, d] of Object.entries(saved)) {
      if (ids.has(id) && (d === "cut" || d === "kept")) out[id] = d;
    }
    return out;
  } catch {
    return {};
  }
}

// False when the device did not keep them (private mode, full storage).
export function saveDecisions(advice: Advice, decisions: Decisions, store: Store): boolean {
  try {
    store.setItem(key(advice), JSON.stringify(decisions));
    return true;
  } catch {
    return false;
  }
}

// The same answer again takes it back.
export function decide(decisions: Decisions, id: string, decision: Decision): Decisions {
  const next = { ...decisions };
  if (next[id] === decision) delete next[id];
  else next[id] = decision;
  return next;
}

export function feedbackFile(advice: Advice, decisions: Decisions) {
  return {
    schema: "orchados.pruning_feedback/1",
    session_id: advice.sessionId,
    model_hash: advice.modelHash,
    synthetic: true,
    items: advice.trees.flatMap((t) =>
      t.suggestions
        .filter((s) => decisions[s.id])
        .map((s) => ({
          tree_id: t.id,
          suggestion_id: s.id,
          node: s.node,
          decision: decisions[s.id],
        })),
    ),
  };
}
