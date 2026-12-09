/**
 * One round of AI review. Pure with respect to storage: takes the board and
 * its comments, returns the next list of comments.
 *
 * A round does three things, in order:
 *   1. Lint      — raise structural findings; auto-resolve earlier ones the canvas now fixes.
 *   2. Verify    — for every `answered` comment, decide whether the answer (or a canvas
 *                  edit) actually closes the gap. If not, re-open it with a follow-up.
 *   3. Discover  — read the whole canvas as an implementer would and raise new gaps.
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { completeJson } from "@meridian/llm";
import { PRIMITIVES, describeBoard, transition, type Board, type Comment } from "@meridian/spec";
import { lintBoard } from "./lint";

const ReviewOutput = z.object({
  verdicts: z
    .array(
      z.object({
        commentId: z.string(),
        resolved: z.boolean(),
        /** resolved → one-line statement of the agreed rule. not resolved → the follow-up question. */
        note: z.string(),
      }),
    )
    .default([]),
  newComments: z
    .array(
      z.object({
        anchorKind: z.enum(["card", "connection", "board"]),
        anchorId: z.string(),
        category: z.enum(["missing_info", "ambiguity", "contradiction", "edge_case"]),
        severity: z.enum(["blocking", "important", "minor"]),
        question: z.string(),
        why: z.string(),
        suggestion: z.string().default(""),
      }),
    )
    .default([]),
});
type ReviewOutput = z.infer<typeof ReviewOutput>;

const SYSTEM = `You are an implementation engineer reviewing a business process that a non-technical process owner drew on a whiteboard. A coding agent will later build an autonomous software agent from this whiteboard and nothing else, so anything left unsaid becomes a guess in production.

The whiteboard uses these card types:
${Object.values(PRIMITIVES)
  .map((p) => `- ${p.label}: ${p.explain}`)
  .join("\n")}
Connections between flow cards mean "then"; a label on a connection leaving a Rule names the branch. Loops are allowed.

Your job is to find where an implementer would have to guess. Look for:
- missing_info: a threshold, field, recipient, timing, or data source that is referenced but never stated
- ambiguity: wording that two reasonable people would implement differently ("matches", "recent", "complete")
- contradiction: two cards that cannot both be true
- edge_case: a realistic situation no path handles (duplicates, partial data, a reply that arrives later, timeouts, more than one of something)

Rules for good comments:
- Ask ONE concrete question per comment, answerable by the process owner in a sentence or two, in plain language. No jargon, no implementation talk.
- Pin each comment to the single most relevant card or connection id. Use the board only for process-wide questions.
- severity "blocking" = the agent could take a wrong real-world action without this answer. "important" = it changes behaviour in an uncommon case. "minor" = nice to know.
- Offer a suggestion when a sensible default exists, phrased so the owner can simply agree.
- Do not repeat or rephrase any existing comment, whatever its status. Rejected comments are settled: never raise them again.
- Prefer a few sharp comments over many shallow ones. At most 8 new comments per round. If the process is genuinely well specified, return none.

You also verify answers. For each comment listed under "Awaiting verification", decide whether the owner's reply together with the current whiteboard settles the question well enough to implement.
- resolved=true: note = the agreed rule as one precise sentence.
- resolved=false: note = the specific follow-up question that is still open. Only do this when the answer is evasive, partial, or contradicts the whiteboard — not to ask for more polish.`;

function renderThread(c: Comment): string {
  const replies = c.thread.map((r) => `    ${r.author}: ${r.text}`).join("\n");
  return `- id=${c.id} status=${c.status} on ${c.anchor.kind}:${c.anchor.id}\n    question: ${c.question}${replies ? `\n${replies}` : ""}`;
}

export function buildReviewPrompt(board: Board, comments: Comment[]): string {
  const awaiting = comments.filter((c) => c.status === "answered");
  const others = comments.filter((c) => c.status !== "answered");
  return [
    `This is review round ${board.reviewRound + 1}.`,
    "",
    "<whiteboard>",
    describeBoard(board),
    "</whiteboard>",
    "",
    "<awaiting_verification>",
    awaiting.length ? awaiting.map(renderThread).join("\n") : "(none)",
    "</awaiting_verification>",
    "",
    "<existing_comments>",
    others.length ? others.map(renderThread).join("\n") : "(none)",
    "</existing_comments>",
    "",
    `Return JSON: {"verdicts":[{"commentId","resolved","note"}],"newComments":[{"anchorKind","anchorId","category","severity","question","why","suggestion"}]}`,
  ].join("\n");
}

export type ReviewModel = (board: Board, comments: Comment[]) => Promise<ReviewOutput>;

export const llmReviewModel: ReviewModel = (board, comments) =>
  completeJson({ system: SYSTEM, prompt: buildReviewPrompt(board, comments), schema: ReviewOutput });

export interface ReviewResult {
  comments: Comment[];
  summary: { raised: number; resolved: number; reopened: number };
}

export async function reviewBoard(board: Board, existing: Comment[], model: ReviewModel = llmReviewModel): Promise<ReviewResult> {
  const now = new Date().toISOString();
  const round = board.reviewRound + 1;
  const summary = { raised: 0, resolved: 0, reopened: 0 };
  const anchorExists = (kind: string, id: string) =>
    kind === "board" ? true : kind === "card" ? board.cards.some((c) => c.id === id) : board.connections.some((c) => c.id === id);

  const fresh = (partial: Pick<Comment, "anchor" | "category" | "severity" | "question" | "why"> & { suggestion?: string; fingerprint?: string }): Comment => {
    summary.raised++;
    return {
      id: `c_${randomUUID().slice(0, 8)}`,
      boardId: board.id,
      author: "ai",
      status: "open",
      thread: [],
      resolution: null,
      round,
      boardRevision: board.revision,
      createdAt: now,
      updatedAt: now,
      suggestion: "",
      fingerprint: null,
      ...partial,
    };
  };

  // 1. Lint: clear findings the canvas has fixed, raise new ones.
  const findings = lintBoard(board);
  const firing = new Set(findings.map((f) => f.fingerprint));
  let comments = existing.map((c) => {
    if (c.fingerprint && !firing.has(c.fingerprint) && (c.status === "open" || c.status === "answered")) {
      summary.resolved++;
      return transition(c, { type: "canvas_fixed", summary: "The whiteboard was updated and this gap is gone." }, now, randomUUID);
    }
    return c;
  });
  const known = new Set(comments.map((c) => c.fingerprint).filter(Boolean));
  comments.push(...findings.filter((f) => !known.has(f.fingerprint)).map((f) => fresh(f)));

  // 2 + 3. Verify answers and discover new gaps in a single model call.
  const output = await model(board, comments);

  comments = comments.map((c) => {
    const verdict = output.verdicts.find((v) => v.commentId === c.id);
    if (!verdict || c.status !== "answered") return c;
    if (verdict.resolved) summary.resolved++;
    else summary.reopened++;
    return transition(c, verdict.resolved ? { type: "verify", ok: true, summary: verdict.note } : { type: "verify", ok: false, followUp: verdict.note }, now, randomUUID);
  });

  for (const n of output.newComments.slice(0, 8)) {
    // A comment pinned to something that does not exist is re-pinned to the board rather than dropped.
    const anchor = anchorExists(n.anchorKind, n.anchorId) ? { kind: n.anchorKind, id: n.anchorId } : { kind: "board" as const, id: board.id };
    comments.push(fresh({ anchor, category: n.category, severity: n.severity, question: n.question, why: n.why, suggestion: n.suggestion }));
  }

  return { comments, summary };
}
