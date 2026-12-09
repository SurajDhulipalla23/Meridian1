/** Plain-language labels and small selectors over review comments. */
import type { Anchor, Card, Comment, CommentStatus, Connection } from "@meridian/spec";

export type Severity = Comment["severity"];

/** What a pin's colour says: the worst open severity, else waiting on the AI, else all done. */
export type PinTone = Severity | "waiting" | "done";

export interface PinSummary {
  /** Comments still in play (open or answered); when none are, the total, so the thread stays reachable. */
  count: number;
  tone: PinTone;
}

export const STATUS_LABEL: Record<CommentStatus, string> = {
  open: "Needs your answer",
  answered: "Waiting for AI to check",
  resolved: "Resolved",
  rejected: "Not relevant",
};

export const SEVERITY_LABEL: Record<Severity, string> = {
  blocking: "Must answer",
  important: "Important",
  minor: "Nice to know",
};

export const CATEGORY_LABEL: Record<Comment["category"], string> = {
  missing_info: "Missing detail",
  ambiguity: "Unclear",
  contradiction: "Doesn't add up",
  edge_case: "What if…",
  structure: "Flow",
};

const SEVERITY_ORDER: Severity[] = ["blocking", "important", "minor"];
const STATUS_ORDER: CommentStatus[] = ["open", "answered", "resolved", "rejected"];

/** Stable key for "the thing a comment is pinned to". There is only one board, so its id is not part of the key. */
export const anchorKey = (anchor: Anchor) => (anchor.kind === "board" ? "board" : `${anchor.kind}:${anchor.id}`);

export const isActive = (comment: Comment) => comment.status === "open" || comment.status === "answered";

/** Most urgent first: by status, then by severity. */
export function byUrgency(a: Comment, b: Comment): number {
  return (
    STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) ||
    SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity)
  );
}

export function groupByAnchor(comments: Comment[]): Map<string, Comment[]> {
  const groups = new Map<string, Comment[]>();
  for (const comment of [...comments].sort(byUrgency)) {
    const key = anchorKey(comment.anchor);
    groups.set(key, [...(groups.get(key) ?? []), comment]);
  }
  return groups;
}

export function summarizePin(comments: Comment[]): PinSummary | null {
  if (comments.length === 0) return null;
  const active = comments.filter(isActive);
  if (active.length === 0) return { count: comments.length, tone: "done" };
  const open = active.filter((comment) => comment.status === "open");
  const worst = SEVERITY_ORDER.find((severity) => open.some((comment) => comment.severity === severity));
  return { count: active.length, tone: worst ?? "waiting" };
}

/** Human name for what a comment is pinned to. */
export function anchorTitle(anchor: Anchor, canvas: { cards: Card[]; connections: Connection[] }): string {
  const cardTitle = (id: string) => canvas.cards.find((card) => card.id === id)?.title || "Untitled card";
  if (anchor.kind === "board") return "The whole process";
  if (anchor.kind === "card") {
    return canvas.cards.some((card) => card.id === anchor.id) ? cardTitle(anchor.id) : "A card that was removed";
  }
  const connection = canvas.connections.find((c) => c.id === anchor.id);
  return connection ? `${cardTitle(connection.from)} → ${cardTitle(connection.to)}` : "A connection that was removed";
}
