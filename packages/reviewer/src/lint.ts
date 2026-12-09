/**
 * Deterministic structure checks. These need no LLM: they catch the gaps a
 * model should never be trusted (or paid) to find, and they clear themselves
 * the moment the canvas is fixed.
 *
 * Each finding carries a stable fingerprint so it is raised once, not once per round.
 */
import { PRIMITIVES, connectionKind, isFieldEmpty, isFlowCard, type Anchor, type Board, type Comment } from "@meridian/spec";

export interface Finding {
  fingerprint: string;
  anchor: Anchor;
  category: Comment["category"];
  severity: Comment["severity"];
  question: string;
  why: string;
}

export function lintBoard(board: Board): Finding[] {
  const out: Finding[] = [];
  const onBoard: Anchor = { kind: "board", id: board.id };
  const flow = board.connections.filter((c) => connectionKind(board, c) === "flow");
  const outgoing = (id: string) => flow.filter((c) => c.from === id);
  const incoming = (id: string) => flow.filter((c) => c.to === id);
  const byType = (t: string) => board.cards.filter((c) => c.type === t);

  if (!byType("trigger").length) {
    out.push({ fingerprint: "no-trigger", anchor: onBoard, category: "structure", severity: "blocking", question: "What kicks this process off? There is no Trigger card yet.", why: "The agent needs to know what event starts its work." });
  }
  if (!byType("outcome").length) {
    out.push({ fingerprint: "no-outcome", anchor: onBoard, category: "structure", severity: "blocking", question: "How does this process end? There is no Outcome card yet.", why: "Without defined end states the agent cannot tell when it is done or what 'done' looks like." });
  }

  for (const card of board.cards) {
    const at: Anchor = { kind: "card", id: card.id };
    const def = PRIMITIVES[card.type];

    for (const f of def.fields) {
      if (f.required && isFieldEmpty(card.fields[f.key])) {
        out.push({ fingerprint: `empty:${card.id}:${f.key}`, anchor: at, category: "missing_info", severity: card.type === "rule" || card.type === "exception" ? "blocking" : "important", question: `${f.label} (not filled in on “${card.title}”)`, why: `A ${def.label} card without this leaves the agent guessing.` });
      }
    }

    const touches = board.connections.some((c) => c.from === card.id || c.to === card.id);
    if (!touches && card.type !== "note") {
      out.push({ fingerprint: `orphan:${card.id}`, anchor: at, category: "structure", severity: "important", question: `“${card.title}” is not connected to anything. Where does it fit in the process?`, why: "Unconnected cards are context the agent cannot place." });
      continue;
    }
    if (!isFlowCard(card.type)) continue;

    const outs = outgoing(card.id);
    if (card.type === "rule") {
      if (outs.length < 2) {
        out.push({ fingerprint: `rule-branches:${card.id}`, anchor: at, category: "structure", severity: "blocking", question: `The rule “${card.title}” has ${outs.length} way(s) out. What happens for each possible result of the check?`, why: "A check with a single path is not a decision; the unhandled result is where agents fail." });
      } else if (outs.some((c) => !c.label.trim())) {
        out.push({ fingerprint: `rule-labels:${card.id}`, anchor: at, category: "ambiguity", severity: "blocking", question: `Some paths out of “${card.title}” have no label. Which result of the check leads down each path?`, why: "Unlabelled branches cannot be turned into logic." });
      }
    } else if (card.type !== "outcome" && outs.length === 0) {
      out.push({ fingerprint: `dead-end:${card.id}`, anchor: at, category: "structure", severity: "blocking", question: `What happens after “${card.title}”? Nothing follows it.`, why: "Every path has to end at an Outcome." });
    }
    if (card.type !== "trigger" && incoming(card.id).length === 0) {
      out.push({ fingerprint: `unreachable:${card.id}`, anchor: at, category: "structure", severity: "important", question: `Nothing leads to “${card.title}”. When does it happen?`, why: "A step nothing leads to will never run." });
    }
  }
  return out;
}
