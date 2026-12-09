---
name: generate-agent
description: Turn a frozen whiteboard spec into a first working agent on the shared agent skeleton. Use after `npm run agent:scaffold` has created agents/<name>/, when asked to "generate the agent" or "build the agent from the spec".
---

# Generate an agent from a frozen spec

You are given `agents/<name>/`, created by `npm run agent:scaffold -- <spec.json> <name>`.
Your job is to replace every `TODO(generate)` so the agent implements the spec — nothing more, nothing less.

## Read first, in this order
1. `agents/<name>/BRIEF.md` — the spec rendered for an implementer. **This is your only source of requirements.**
2. `packages/agent-skeleton/src/agent.ts` — the contract (steps / rules / process, `ProcessContext`).
3. `packages/agent-skeleton/src/tools/types.ts` — the tools steps may call.
4. `packages/agent-skeleton/src/errors.ts` — especially `SpecGapError`.

Do **not** read `agents/<name>/evals/`. The evals check your work; writing to the tests instead of the spec defeats them.

## What goes where
| File | Contains | Must not contain |
|---|---|---|
| `src/schema.ts` | zod schemas: agent input, one schema per Input card (every "must contain" item is a nullable field), result data | logic |
| `src/steps.ts` | tool calls: fetch, extract (`tools.documents.extract` with the schema), send | business decisions |
| `src/rules.ts` | one pure function per Rule card; keep the `[spec card …]` doc comment | I/O, `Date.now()`, tool calls |
| `src/process.ts` | the flow: Trigger → steps → rules → branch → Outcome, using only `ctx` | imports of Node APIs or `steps.ts` values (type-only import is fine) |

Do not edit `spec.json`, `BRIEF.md`, or `src/generated/` — they are derived from the spec.

## Rules of the road
- **Trace everything to the spec.** Every branch in `process.ts` and every threshold in `rules.ts` should correspond to a card or an "agreed" assumption (A-…) in the brief. Cite the id in a short comment.
- **Never guess.** If a run would depend on something the brief does not say (or lists under "Still open"), `throw new SpecGapError("<the question to ask the process owner>")`. The host turns that into the escalation outcome.
- **Outcomes are a closed set.** Return only values from `OUTCOMES` in `src/generated/spec-ref.ts`. Set `ESCALATION_OUTCOME` in `process.ts` to the one that means "a person needs to look at this".
- **Loops are code.** "Ask, wait, re-check" is a `while` loop around `ctx.waitFor(event, timeoutMs)`; a timeout returns `null`. Bound every loop. To wait for a reply in an email thread use the standard event `THREAD_REPLY_EVENT` (payload `ThreadReply = { emailId }`) from `@meridian/agent-skeleton`, then re-read the thread with a step.
- **Time comes from the host.** Use `ctx.now()` or timestamps on the data (e.g. an email's `receivedAt`), never `Date.now()`.
- **Extraction ≠ judgment.** Steps extract what the document says (null when absent). Rules decide what that means. Normalise for comparison (case, whitespace, punctuation) inside rules, and only as far as the brief allows.
- **Result `data` is for machines.** Put structured facts there (which documents are missing, which fields disagree and their two values). Put the human sentence in `summary`.
- **Outgoing email** states exactly what is missing or inconsistent, item by item, so the recipient can fix it in one reply.

## Finish
1. `npx tsc -p tsconfig.json --noEmit` must pass.
2. Write `agents/<name>/AGENT.md`: what the agent does in 5–10 lines, a table mapping each spec card / assumption id to the function that implements it, and any `SpecGapError` you added with the question it asks.
3. Report which spec items you could not implement and why. Do not run the evals; the heal loop does that next.
