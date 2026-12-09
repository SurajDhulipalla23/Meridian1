import { z } from "zod";
import { CARD_TYPES, PRIMITIVES, isFlowCard } from "./primitives";

export const FieldValue = z.union([z.string(), z.array(z.string())]);
export type FieldValue = z.infer<typeof FieldValue>;

export const Card = z.object({
  id: z.string(),
  type: z.enum(CARD_TYPES),
  title: z.string(),
  /** Free text. The escape hatch for nuance that has no field. */
  details: z.string().default(""),
  /** Keyed by `FieldDef.key` for the card's type (see primitives.ts). */
  fields: z.record(z.string(), FieldValue).default({}),
  position: z.object({ x: z.number(), y: z.number() }).default({ x: 0, y: 0 }),
});
export type Card = z.infer<typeof Card>;

export const Connection = z.object({
  id: z.string(),
  from: z.string(),
  to: z.string(),
  /** On a connection leaving a Rule this is the branch name ("yes", "no", "missing docs"). */
  label: z.string().default(""),
});
export type Connection = z.infer<typeof Connection>;

export const Board = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().default(""),
  cards: z.array(Card),
  connections: z.array(Connection),
  /** Bumped on every save; comments remember the revision they were written against. */
  revision: z.number().int().default(0),
  /** Number of completed AI review rounds. */
  reviewRound: z.number().int().default(0),
  updatedAt: z.string(),
});
export type Board = z.infer<typeof Board>;

/**
 * A connection's kind is derived, never chosen:
 *  - flow:      "then" — both ends are things that happen (cycles are allowed)
 *  - reference: "uses" — one end is context (an Input, System or Note)
 */
export type ConnectionKind = "flow" | "reference";

export function connectionKind(board: Pick<Board, "cards">, c: Connection): ConnectionKind {
  const from = board.cards.find((x) => x.id === c.from);
  const to = board.cards.find((x) => x.id === c.to);
  if (!from || !to) return "reference";
  return isFlowCard(from.type) && isFlowCard(to.type) ? "flow" : "reference";
}

export function isFieldEmpty(v: FieldValue | undefined): boolean {
  if (v === undefined) return true;
  return Array.isArray(v) ? v.every((s) => !s.trim()) : !v.trim();
}

/** Compact, human-readable rendering used in LLM prompts and in generated-agent docs. */
export function describeBoard(board: Pick<Board, "name" | "description" | "cards" | "connections">): string {
  const lines: string[] = [`# ${board.name}`, board.description, "", "## Cards"];
  for (const card of board.cards) {
    lines.push(`- [${card.id}] ${PRIMITIVES[card.type].label}: ${card.title}`);
    if (card.details) lines.push(`    details: ${card.details}`);
    for (const f of PRIMITIVES[card.type].fields) {
      const v = card.fields[f.key];
      const shown = isFieldEmpty(v) ? "(empty)" : Array.isArray(v) ? v.join("; ") : v;
      lines.push(`    ${f.key} — ${f.label} ${shown}`);
    }
  }
  lines.push("", "## Connections");
  for (const c of board.connections) {
    const kind = connectionKind(board, c);
    lines.push(`- [${c.id}] ${c.from} ${kind === "flow" ? "→ then" : "— uses"} ${c.to}${c.label ? ` (when: ${c.label})` : ""}`);
  }
  return lines.join("\n");
}
