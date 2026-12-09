import { z } from "zod";

/**
 * Review comments are pinned to a thing on the canvas (Figma-style), not to a
 * chat transcript. Their lifecycle is a small state machine:
 *
 *            reply                 verify(ok)
 *   open ───────────▶ answered ───────────────▶ resolved
 *    ▲  ◀─────────────────┘                        │
 *    │     verify(follow-up)                       │ reopen
 *    │                                             │
 *    ├──────────── reject ───────▶ rejected ───────┤
 *    └─────────────────────────────────────────────┘
 *
 * A comment can also go straight open → resolved when the canvas itself is
 * edited so the gap no longer exists ("canvas_updated").
 */

export const COMMENT_STATUSES = ["open", "answered", "rejected", "resolved"] as const;
export type CommentStatus = (typeof COMMENT_STATUSES)[number];

export const Anchor = z.object({
  kind: z.enum(["card", "connection", "board"]),
  /** Card or connection id; the board id when kind is "board". */
  id: z.string(),
});
export type Anchor = z.infer<typeof Anchor>;

export const Actor = z.enum(["ai", "owner", "implementer"]);
export type Actor = z.infer<typeof Actor>;

export const Reply = z.object({
  id: z.string(),
  author: Actor,
  text: z.string(),
  at: z.string(),
});
export type Reply = z.infer<typeof Reply>;

export const Comment = z.object({
  id: z.string(),
  boardId: z.string(),
  anchor: Anchor,
  author: Actor,
  category: z.enum(["missing_info", "ambiguity", "contradiction", "edge_case", "structure"]),
  /** blocking = an agent built without this answer would guess. Blocks Submit. */
  severity: z.enum(["blocking", "important", "minor"]),
  question: z.string(),
  /** Why the answer matters to the agent we will build. */
  why: z.string().default(""),
  /** A concrete proposed answer the owner can accept as-is. */
  suggestion: z.string().default(""),
  status: z.enum(COMMENT_STATUSES),
  thread: z.array(Reply).default([]),
  /** How the comment was closed, written when status becomes resolved/rejected. */
  resolution: z
    .object({
      kind: z.enum(["answer_accepted", "canvas_updated", "rejected", "implementer"]),
      summary: z.string(),
      at: z.string(),
    })
    .nullable()
    .default(null),
  /** Review round that raised it (1-based) and board revision it was raised against. */
  round: z.number().int(),
  boardRevision: z.number().int(),
  /** Stable key for deterministic (lint) findings so they are not re-raised each round. */
  fingerprint: z.string().nullable().default(null),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Comment = z.infer<typeof Comment>;

export type CommentEvent =
  | { type: "reply"; by: Actor; text: string }
  | { type: "reject"; by: Actor; reason: string }
  | { type: "verify"; ok: true; summary: string }
  | { type: "verify"; ok: false; followUp: string }
  | { type: "canvas_fixed"; summary: string }
  | { type: "resolve"; by: "implementer"; summary: string }
  | { type: "reopen"; by: Actor; text?: string };

const ALLOWED: Record<CommentEvent["type"], CommentStatus[]> = {
  reply: ["open", "answered"],
  reject: ["open", "answered"],
  verify: ["answered"],
  canvas_fixed: ["open", "answered"],
  resolve: ["open", "answered"],
  reopen: ["resolved", "rejected"],
};

export class InvalidTransition extends Error {}

/** Pure transition function — the only place comment status is allowed to change. */
export function transition(c: Comment, ev: CommentEvent, now: string, newId: () => string): Comment {
  if (!ALLOWED[ev.type].includes(c.status)) {
    throw new InvalidTransition(`Cannot ${ev.type} a comment that is ${c.status}`);
  }
  const say = (author: Actor, text: string): Reply[] => [...c.thread, { id: newId(), author, text, at: now }];
  const base = { ...c, updatedAt: now };
  switch (ev.type) {
    case "reply":
      // An AI/implementer reply is a clarification and does not answer the question.
      return { ...base, thread: say(ev.by, ev.text), status: ev.by === "owner" ? "answered" : c.status };
    case "reject":
      return { ...base, thread: say(ev.by, ev.reason), status: "rejected", resolution: { kind: "rejected", summary: ev.reason, at: now } };
    case "verify":
      return ev.ok
        ? { ...base, status: "resolved", resolution: { kind: "answer_accepted", summary: ev.summary, at: now } }
        : { ...base, thread: say("ai", ev.followUp), status: "open" };
    case "canvas_fixed":
      return { ...base, status: "resolved", resolution: { kind: "canvas_updated", summary: ev.summary, at: now } };
    case "resolve":
      return { ...base, status: "resolved", resolution: { kind: "implementer", summary: ev.summary, at: now } };
    case "reopen":
      return { ...base, thread: ev.text ? say(ev.by, ev.text) : c.thread, status: "open", resolution: null };
  }
}
