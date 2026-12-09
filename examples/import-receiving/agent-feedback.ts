/**
 * The outer loop: questions the generated agent could not answer from spec v1
 * go back onto the whiteboard as pinned comments, the owner answers, the AI
 * verifies, and Submit freezes v2. v1 is untouched.
 *
 *   npx tsx examples/import-receiving/agent-feedback.ts
 *
 * The two questions below are the ones the self-healing loop refused to paper
 * over (agents/import-receiving/HEAL_LOG.md); the two already-open comments
 * from v1 are answered in the same pass.
 */
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { BoardService } from "../../apps/api/src/service";
import { FileStore } from "../../apps/api/src/store/file-store";
import { applyOwnerTurn } from "./apply-turn";
import { ownerRespond } from "./mock-owner";

const here = import.meta.dirname;
const boardId = "import-receiving";
const service = new BoardService(new FileStore(resolve(process.env.MERIDIAN_DATA_DIR ?? join(here, "../../.data"))));
const sop = readFileSync(join(here, "SOP.stand-in.md"), "utf8");

const fromAgent = [
  {
    anchor: { kind: "card" as const, id: "r_stray" },
    question: "A first email arrives with a COA but no Commercial Invoice, and it has nothing to do with any earlier shipment. Do we ask the exporter for the invoice, or does it come straight to you?",
    why: "The whiteboard sends every 'COAs but no invoice' email to the supervisor; the SOP reads as if a missing invoice is simply a missing document.",
  },
  {
    anchor: { kind: "card" as const, id: "r_reply" },
    question: "The exporter first sent a COA for the wrong lot (one that isn't on the invoice), then replied with the right COA. Does the corrected COA replace the wrong one, or does the wrong one still count as a problem?",
    why: "'A newer document for the same lot replaces the older one' cannot apply: the wrong COA is, by definition, for a different lot. As written the shipment can never clear.",
  },
];

let view = await service.view(boardId);
const lines = ["## After building: questions from the generated agent", "", "The agent built from v1 passed 10 of 12 evals. The healing loop traced the other two to the spec, not the code, and stopped. Those questions were pinned to the whiteboard:", ""];
for (const q of fromAgent) {
  if (view.comments.some((c) => c.question === q.question)) continue; // already pinned by an earlier run
  view = await service.addComment(boardId, q);
  lines.push(`- **[from the agent]** on \`${q.anchor.kind}:${q.anchor.id}\` — ${q.question}`);
}

for (let round = 1; ; round++) {
  if (view.comments.some((c) => c.status === "open")) {
    const applied = await applyOwnerTurn(service, view, await ownerRespond(sop, view.board, view.comments));
    lines.push("", "Process owner:", "", ...applied.lines, "");
  }
  const reviewed = await service.review(boardId);
  view = reviewed;
  lines.push(`AI review: ${reviewed.reviewSummary.resolved} resolved, ${reviewed.reviewSummary.reopened} re-opened, ${reviewed.reviewSummary.raised} new.`, "");
  for (const c of reviewed.comments.filter((c) => c.round === reviewed.board.reviewRound && c.author === "ai")) lines.push(`- new **[${c.severity}]** on \`${c.anchor.kind}:${c.anchor.id}\` — ${c.question}`);
  if (reviewed.submitBlockers.length === 0) break;
  if (round === 3) {
    appendFileSync(join(here, "TRANSCRIPT.md"), lines.join("\n") + "\n");
    throw new Error(`Not submittable after ${round} rounds: ${reviewed.submitBlockers.join(" ")}`);
  }
}

const spec = await service.submit(boardId);
writeFileSync(join(here, `spec.v${spec.version}.json`), JSON.stringify(spec, null, 2) + "\n");
const final = await service.view(boardId);
writeFileSync(join(here, "final-state.json"), JSON.stringify({ board: final.board, comments: final.comments }, null, 2) + "\n");
lines.push("", `Frozen as \`${spec.specId}\` (hash \`${spec.contentHash.slice(0, 12)}\`): ${spec.assumptions.length} resolved assumptions, ${spec.openQuestions.length} open questions. v1 is unchanged.`, "");
appendFileSync(join(here, "TRANSCRIPT.md"), lines.join("\n") + "\n");
console.log(lines.join("\n"));
