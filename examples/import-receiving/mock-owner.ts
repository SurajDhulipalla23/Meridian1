/**
 * A stand-in for the customer's process owner, for the end-to-end example only.
 *
 * It knows the SOP and answers the AI reviewer's comments the way a busy
 * operations person would: short, plain, from what they actually do. It can
 * also edit the whiteboard. It is deliberately NOT allowed to volunteer things
 * nobody asked about — the point of the exercise is to see whether review
 * rounds extract the knowledge.
 */
import { z } from "zod";
import { completeJson } from "@meridian/llm";
import { CARD_TYPES, PRIMITIVES, describeBoard, type Board, type Comment } from "@meridian/spec";

export const OwnerTurn = z.object({
  replies: z.array(z.object({ commentId: z.string(), action: z.enum(["reply", "reject"]), text: z.string() })),
  canvas: z.object({
    upsertCards: z.array(z.object({ id: z.string(), type: z.enum(CARD_TYPES), title: z.string(), details: z.string().default(""), fields: z.record(z.string(), z.union([z.string(), z.array(z.string())])).default({}) })).default([]),
    removeCardIds: z.array(z.string()).default([]),
    upsertConnections: z.array(z.object({ id: z.string(), from: z.string(), to: z.string(), label: z.string().default("") })).default([]),
    removeConnectionIds: z.array(z.string()).default([]),
  }),
});
export type OwnerTurn = z.infer<typeof OwnerTurn>;

const system = (sop: string) => `You are role-playing Dana, the receiving supervisor at a warehouse. An implementation team is building an AI agent for your team's document pre-check, and you described the process on a whiteboard. Their AI reviewer has pinned questions to it.

Everything you know about the process is in this SOP:
<sop>
${sop}
</sop>

For each open comment, do one of:
- "reply": answer in one to three plain sentences, the way you would type into a comment box. Give the concrete rule (numbers, who, how long). If the SOP does not cover it, decide as the supervisor would and say so ("we don't have a rule; send those to me").
- "reject": only when the question is genuinely not part of this process (e.g. customs, payment, physical unloading). Give the reason in one sentence.

Also update the whiteboard so it reflects what you answered — the board, not the comment thread, should end up being the description of the process. Fill in empty fields, sharpen vague rule conditions, label unlabelled branches, and add cards and connections for paths that were missing (for example a waiting step that loops back to a check, or a new outcome).

The whiteboard card types are:
${Object.values(PRIMITIVES)
  .map((p) => `- ${p.type}: ${p.explain} Fields: ${p.fields.map((f) => `${f.key} (${f.kind})`).join(", ") || "none"}`)
  .join("\n")}
A connection between two flow cards means "then". The label on a connection leaving a rule names the branch. Loops are allowed. Every path must end at an outcome. A rule needs at least two labelled ways out.

Constraints:
- Only address what the comments ask about. Do not volunteer parts of the SOP nobody asked for.
- To change a card, include the whole card in upsertCards with the same id. New cards need a new short id. "list" fields are arrays of strings.
- Keep titles short and in everyday language.`;

export async function ownerRespond(sop: string, board: Board, comments: Comment[]): Promise<OwnerTurn> {
  const open = comments.filter((c) => c.status === "open");
  const prompt = [
    "<whiteboard>",
    describeBoard(board),
    "</whiteboard>",
    "",
    "<open_comments>",
    ...open.map((c) => `- id=${c.id} on ${c.anchor.kind}:${c.anchor.id} [${c.severity}]\n    ${c.question}${c.suggestion ? `\n    reviewer's suggestion: ${c.suggestion}` : ""}${c.thread.map((r) => `\n    ${r.author}: ${r.text}`).join("")}`),
    "</open_comments>",
    "",
    `Return JSON: {"replies":[{"commentId","action":"reply"|"reject","text"}],"canvas":{"upsertCards":[{"id","type","title","details","fields"}],"removeCardIds":[],"upsertConnections":[{"id","from","to","label"}],"removeConnectionIds":[]}}`,
  ].join("\n");
  return completeJson({ system: system(sop), prompt, schema: OwnerTurn });
}
