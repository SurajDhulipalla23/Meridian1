import { z } from "zod";
import { Anchor, type Comment } from "./comments";
import { Card, connectionKind, type Board } from "./board";
import { PRIMITIVES, type CardType } from "./primitives";

/**
 * The frozen spec: the hand-off contract between "what the process owner told
 * us" and "what a coding agent builds". It is self-describing (it embeds the
 * meaning of each primitive) and content-addressed (contentHash), so a
 * generated agent can state exactly which spec it was built from.
 */

export const SpecCard = Card.omit({ position: true });
export type SpecCard = z.infer<typeof SpecCard>;

export const SpecConnection = z.object({
  id: z.string(),
  from: z.string(),
  to: z.string(),
  label: z.string(),
  kind: z.enum(["flow", "reference"]),
});

export const Assumption = z.object({
  id: z.string(),
  about: Anchor.extend({ title: z.string() }),
  question: z.string(),
  /** The agreed answer, in the owner's words where possible. */
  answer: z.string(),
  source: z.enum(["answer_accepted", "canvas_updated", "implementer"]),
  commentId: z.string(),
});
export type Assumption = z.infer<typeof Assumption>;

export const FrozenSpec = z.object({
  schemaVersion: z.literal(1),
  specId: z.string(),
  boardId: z.string(),
  version: z.number().int(),
  frozenAt: z.string(),
  /** sha256 of the canonical JSON of every other field. */
  contentHash: z.string(),
  process: z.object({ name: z.string(), description: z.string() }),
  primitives: z.record(z.string(), z.string()),
  cards: z.array(SpecCard),
  connections: z.array(SpecConnection),
  /** Ambiguities that were raised in review and closed. Treat as requirements. */
  assumptions: z.array(Assumption),
  /** Questions the owner explicitly ruled out, with their reason. Do not build these. */
  outOfScope: z.array(z.object({ question: z.string(), reason: z.string(), commentId: z.string() })),
  /** Non-blocking questions still open at submit time. The agent must not guess: escalate. */
  openQuestions: z.array(z.object({ question: z.string(), about: Anchor, commentId: z.string() })),
  review: z.object({ rounds: z.number().int(), commentsRaised: z.number().int(), boardRevision: z.number().int() }),
});
export type FrozenSpec = z.infer<typeof FrozenSpec>;

export type SpecBody = Omit<FrozenSpec, "contentHash">;

/** Why a board cannot be submitted yet. Empty array = ready. */
export function submitBlockers(board: Board, comments: Comment[]): string[] {
  const blockers: string[] = [];
  if (board.reviewRound < 1) blockers.push("Run at least one AI review before submitting.");
  if (board.cards.length === 0) blockers.push("The canvas is empty.");
  const pending = comments.filter((c) => c.severity === "blocking" && (c.status === "open" || c.status === "answered"));
  if (pending.length) {
    const open = pending.filter((c) => c.status === "open").length;
    const answered = pending.length - open;
    if (open) blockers.push(`${open} important question${open === 1 ? " still needs" : "s still need"} an answer.`);
    if (answered) blockers.push(`${answered} answer${answered === 1 ? " hasn't" : "s haven't"} been checked yet. Run the AI review again.`);
  }
  return blockers;
}

function anchorTitle(board: Board, c: Comment): string {
  if (c.anchor.kind === "card") return board.cards.find((x) => x.id === c.anchor.id)?.title ?? "(deleted card)";
  if (c.anchor.kind === "connection") {
    const conn = board.connections.find((x) => x.id === c.anchor.id);
    const name = (id?: string) => board.cards.find((x) => x.id === id)?.title ?? "?";
    return conn ? `${name(conn.from)} → ${name(conn.to)}` : "(deleted connection)";
  }
  return board.name;
}

/** Build the spec body from live state. Pure: hashing and persistence happen in freeze.ts. */
export function buildSpecBody(board: Board, comments: Comment[], version: number, frozenAt: string): SpecBody {
  const lastOwnerReply = (c: Comment) => [...c.thread].reverse().find((r) => r.author === "owner")?.text;
  return {
    schemaVersion: 1,
    specId: `${board.id}@v${version}`,
    boardId: board.id,
    version,
    frozenAt,
    process: { name: board.name, description: board.description },
    primitives: Object.fromEntries((Object.keys(PRIMITIVES) as CardType[]).map((t) => [t, PRIMITIVES[t].explain])),
    cards: board.cards.map(({ position: _p, ...rest }) => rest),
    connections: board.connections.map((c) => ({ ...c, kind: connectionKind(board, c) })),
    assumptions: comments
      .filter((c) => c.status === "resolved" && c.resolution && c.resolution.kind !== "rejected")
      .map((c) => ({
        id: `A-${c.id}`,
        about: { ...c.anchor, title: anchorTitle(board, c) },
        question: c.question,
        answer: lastOwnerReply(c) ?? c.resolution!.summary,
        source: c.resolution!.kind as "answer_accepted" | "canvas_updated" | "implementer",
        commentId: c.id,
      })),
    outOfScope: comments
      .filter((c) => c.status === "rejected")
      .map((c) => ({ question: c.question, reason: c.resolution?.summary ?? "", commentId: c.id })),
    openQuestions: comments
      .filter((c) => c.status === "open" || c.status === "answered")
      .map((c) => ({ question: c.question, about: c.anchor, commentId: c.id })),
    review: { rounds: board.reviewRound, commentsRaised: comments.length, boardRevision: board.revision },
  };
}

/** Deterministic JSON: object keys sorted recursively, so equal content ⇒ equal bytes. */
export function canonicalJson(value: unknown): string {
  const sort = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sort);
    if (v && typeof v === "object") {
      return Object.fromEntries(
        Object.keys(v as object)
          .sort()
          .map((k) => [k, sort((v as Record<string, unknown>)[k])]),
      );
    }
    return v;
  };
  return JSON.stringify(sort(value));
}
