/**
 * Renders a frozen spec as a build brief (BRIEF.md): the same content as
 * spec.json, ordered the way an implementer reads it. The coding agent works
 * from this; spec.json stays the source of truth.
 */
import type { FrozenSpec, SpecCard } from "@meridian/spec";

const fieldLines = (card: SpecCard) =>
  Object.entries(card.fields)
    .filter(([, v]) => (Array.isArray(v) ? v.length : v))
    .map(([k, v]) => `  - ${k}: ${Array.isArray(v) ? v.join("; ") : v}`);

export function renderBrief(spec: FrozenSpec): string {
  const title = (id: string) => spec.cards.find((c) => c.id === id)?.title ?? id;
  const ofType = (t: SpecCard["type"]) => spec.cards.filter((c) => c.type === t);
  const section = (heading: string, type: SpecCard["type"]) => {
    const cards = ofType(type);
    if (!cards.length) return [];
    return [
      `## ${heading}`,
      `_${spec.primitives[type]}_`,
      "",
      ...cards.flatMap((card) => {
        const out = spec.connections.filter((c) => c.kind === "flow" && c.from === card.id).map((c) => `  - → ${c.label ? `when “${c.label}”: ` : ""}${title(c.to)} \`${c.to}\``);
        const uses = spec.connections.filter((c) => c.kind === "reference" && (c.from === card.id || c.to === card.id)).map((c) => `  - uses: ${title(c.from === card.id ? c.to : c.from)}`);
        const notes = spec.assumptions.filter((a) => a.about.kind === "card" && a.about.id === card.id).map((a) => `  - agreed (${a.id}): ${a.question} → **${a.answer}**`);
        return [`### ${card.title} \`${card.id}\``, ...(card.details ? [card.details] : []), ...fieldLines(card), ...out, ...uses, ...notes, ""];
      }),
    ];
  };

  const general = spec.assumptions.filter((a) => a.about.kind !== "card");
  return [
    `# Build brief: ${spec.process.name}`,
    "",
    `Spec \`${spec.specId}\` · hash \`${spec.contentHash.slice(0, 12)}\` · frozen ${spec.frozenAt} · ${spec.review.rounds} review round(s)`,
    "",
    spec.process.description,
    "",
    ...section("Triggers", "trigger"),
    ...section("Inputs", "input"),
    ...section("Steps", "step"),
    ...section("Rules", "rule"),
    ...section("Exceptions", "exception"),
    ...section("Outcomes", "outcome"),
    ...section("Systems", "system"),
    ...section("Notes", "note"),
    "## Agreed in review (process-wide)",
    ...(general.length ? general.map((a) => `- (${a.id}) ${a.question} → **${a.answer}**`) : ["- none"]),
    "",
    "## Out of scope — do not build",
    ...(spec.outOfScope.length ? spec.outOfScope.map((o) => `- ${o.question} — _${o.reason}_`) : ["- none"]),
    "",
    "## Still open — do not guess; raise SpecGapError if a run depends on one",
    ...(spec.openQuestions.length ? spec.openQuestions.map((o) => `- ${o.question}`) : ["- none"]),
    "",
  ].join("\n");
}
