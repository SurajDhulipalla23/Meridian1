---
name: heal-agent
description: Fix a generated agent so its eval suite passes. Use when `npm run agent:eval` reports failures for agents/<name>/, or when invoked by `npm run agent:heal`.
---

# Heal an agent against its evals

## Loop
1. Run `npm run agent:eval -- agents/<name>` (writes `evals/report.json` and `evals/FAILURES.md`).
2. Read `evals/FAILURES.md`. For each failing case you get: the mismatches, what the agent concluded, and the step trace (including what was extracted from each document).
3. **Diagnose before editing.** For each failure decide which layer is wrong:
   - *Extraction* — the trace shows a step returned the wrong/missing value → fix the schema descriptions or extraction instructions in `src/steps.ts` / `src/schema.ts`.
   - *Rule* — the extracted data is right but the decision is wrong → fix `src/rules.ts`.
   - *Flow* — the right decision led to the wrong branch, a missing wait/loop, or a wrong recipient → fix `src/process.ts`.
   - *Architecture* — the same fix is needed in several places, or a case cannot be expressed in the current structure → restructure (new step, new rule, different data shape). This is allowed and expected.
   Group failures with one root cause and fix the cause once.
4. Check the fix against `BRIEF.md`. The spec is the requirement; the eval is evidence. A fix must be a rule you can state in spec terms ("lot numbers compare ignoring case and spaces") — never `if (caseId === …)` and never a special case keyed on a fixture's literal values.
5. Re-run a single case while iterating: `npm run agent:eval -- agents/<name> <case-id>`. Then run the full suite: a fix that breaks a passing case is not a fix.
6. Repeat until all pass or you are stuck.

## When the spec has moved on
`src/generated/spec-ref.ts` names the spec the agent must implement. If `AGENT.md` records a different spec id (or none), the whiteboard was re-submitted and the scaffold re-run: `BRIEF.md` is new but `src/` is still the old logic. Before fixing evals, read the brief's "agreed (A-…)" items and changed cards, bring `rules.ts` / `process.ts` in line with them, and record the new spec id at the top of `AGENT.md`. Remove any `SpecGapError` whose question the new brief now answers.

## Hard limits
- Never edit `evals/cases/`, `spec.json`, `BRIEF.md`, or `src/generated/`. The loop fingerprints them and restores any change.
- Never weaken a check to make a case pass (catch-all `try/catch`, returning the expected outcome unconditionally, loosening a comparison beyond what the brief allows).
- If extraction results changed, the LLM cache (`evals/llm-cache.json`) will record new entries on the next run; that is fine. Do not hand-edit it.

## When the eval and the spec disagree
If a case expects behaviour the brief does not state or contradicts, do not bend the agent to it. Leave the case failing and say so: that is a **spec gap** to take back to the whiteboard (a new review comment), or a wrong eval. Report it explicitly.

## Finish
- Update the mapping table in `AGENT.md` if functions moved.
- End with a short summary: root cause(s), what changed, and anything still failing with your diagnosis.
