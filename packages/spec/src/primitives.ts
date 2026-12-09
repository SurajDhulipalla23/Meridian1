/**
 * The whiteboard's primitive set.
 *
 * This file is the single source of truth for what a card *is*. The canvas
 * palette, the card editor, the AI reviewer's prompt and the frozen spec all
 * read from here, so adding or changing a primitive is a one-file change.
 *
 * Design rule: every primitive must be explainable to a non-engineer in one
 * sentence (`explain`). If you cannot write that sentence, do not add the card.
 */

export const CARD_TYPES = [
  "trigger",
  "input",
  "step",
  "rule",
  "exception",
  "outcome",
  "system",
  "note",
] as const;

export type CardType = (typeof CARD_TYPES)[number];

export interface FieldDef {
  key: string;
  /** Phrased as the question we would ask the process owner in an interview. */
  label: string;
  placeholder?: string;
  kind: "text" | "longtext" | "list";
  /** The reviewer raises a comment when a required field is empty. */
  required?: boolean;
}

export interface PrimitiveDef {
  type: CardType;
  label: string;
  /** The one-sentence, non-technical explanation shown in the palette. */
  explain: string;
  /**
   * "flow" cards are the things that happen, in order. "context" cards describe
   * what the flow uses. The distinction is derived from the card type — the
   * process owner never has to choose a connection kind.
   */
  role: "flow" | "context";
  color: string;
  fields: FieldDef[];
}

export const PRIMITIVES: Record<CardType, PrimitiveDef> = {
  trigger: {
    type: "trigger",
    label: "Trigger",
    explain: "What kicks the process off.",
    role: "flow",
    color: "#7c5cff",
    fields: [
      { key: "source", label: "Where does it come from?", placeholder: "e.g. an email to receiving@…", kind: "text", required: true },
    ],
  },
  input: {
    type: "input",
    label: "Input",
    explain: "A document or piece of information the process needs.",
    role: "context",
    color: "#0e9f6e",
    fields: [
      { key: "must_contain", label: "What must it contain?", placeholder: "One item per line", kind: "list", required: true },
      { key: "format", label: "What does it usually look like?", placeholder: "e.g. PDF attachment", kind: "text" },
    ],
  },
  step: {
    type: "step",
    label: "Step",
    explain: "Something that gets done.",
    role: "flow",
    color: "#2f6fed",
    fields: [
      { key: "who", label: "Who or what does it today?", placeholder: "e.g. receiving clerk", kind: "text", required: true },
    ],
  },
  rule: {
    type: "rule",
    label: "Rule",
    explain: "A check that decides which way the work goes next.",
    role: "flow",
    color: "#d97706",
    fields: [
      { key: "condition", label: "What exactly is checked?", placeholder: "e.g. lot number on the invoice matches the COA", kind: "longtext", required: true },
    ],
  },
  exception: {
    type: "exception",
    label: "Exception",
    explain: "Something that can go wrong, and what to do about it.",
    role: "flow",
    color: "#dc2626",
    fields: [
      { key: "when", label: "When does this happen?", kind: "text", required: true },
      { key: "handling", label: "What do you do about it?", kind: "longtext", required: true },
    ],
  },
  outcome: {
    type: "outcome",
    label: "Outcome",
    explain: "A way the process can end.",
    role: "flow",
    color: "#111827",
    fields: [
      { key: "notify", label: "Who needs to know?", placeholder: "e.g. exporter, receiving supervisor", kind: "text" },
    ],
  },
  system: {
    type: "system",
    label: "System",
    explain: "A tool, inbox or database the work touches.",
    role: "context",
    color: "#64748b",
    fields: [
      { key: "used_for", label: "What is it used for here?", kind: "text", required: true },
    ],
  },
  note: {
    type: "note",
    label: "Note",
    explain: "Anything we should know that doesn't fit another card.",
    role: "context",
    color: "#ca8a04",
    fields: [],
  },
};

export const isFlowCard = (type: CardType) => PRIMITIVES[type].role === "flow";
