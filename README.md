# Meridian take-home — whiteboard → frozen spec → self-healing agent

A process owner draws their process on a whiteboard out of eight kinds of cards.
An AI reviewer pins questions to the cards until nothing is left to guess.
**Submit** freezes that into an immutable, hashed spec. A coding agent turns the
spec into a code-first agent on a shared skeleton, and a loop runs it against
evals and fixes it until they pass.

```
 whiteboard ──review──▶ comments ──answers / canvas edits──▶ … ──Submit──▶ frozen spec (JSON + hash)
 (React)      (LLM + lint)                                                     │
                                                                    agent:scaffold (deterministic)
                                                                               │
                                                     generate-agent skill (coding agent fills in logic)
                                                                               │
                         evals ◀── agent:eval ── agents/<name>/ {steps, rules, process} ──▶ Temporal workflow
                           │                               ▲
                           └── FAILURES.md ── heal-agent skill (coding agent) ┘   agent:heal loops this
```

> **Status: first pass.** See [What is and isn't verified](#what-is-and-isnt-verified) before relying on anything.
> Design rationale, the primitive set, data models and the code-vs-graph argument are in [docs/DESIGN.md](docs/DESIGN.md).

## Quick start

Requires Node 22+. No accounts are needed to try it: storage falls back to local
JSON files, and LLM calls fall back to the `claude` CLI if `ANTHROPIC_API_KEY` is unset.

```bash
npm install
npm run dev            # API on :8787, whiteboard on http://localhost:5173
```

Open the whiteboard, create a board, drop cards, connect them, click **Review with AI**,
answer the pinned comments, review again, then **Submit**.

To load the worked example instead of starting from a blank canvas:

```bash
npm run example:load                    # load the committed result (no LLM calls)
npm run example:whiteboard -- --reset   # or re-run it: incomplete board → review rounds → frozen spec (a few minutes of LLM calls)
```

Then open the `import-receiving` board in the UI.

### The agent half

```bash
npm run agent:scaffold -- examples/import-receiving/spec.v2.json import-receiving   # spec → agents/import-receiving/
# …a coding agent runs the generate-agent skill here (see below)…
npm run agent:eval     -- agents/import-receiving        # run the eval suite
npm run agent:heal     -- agents/import-receiving        # eval → coding agent fixes → re-eval, until green
npm run agent:temporal -- agents/import-receiving        # same cases as real Temporal workflows (test server)
```

Generation and healing are done by a coding agent following a skill, with a human
free to step in at either point:

- **Generate:** in Claude Code, `/generate-agent agents/import-receiving`
  (Codex: "follow .claude/skills/generate-agent/SKILL.md for agents/import-receiving").
- **Heal:** `npm run agent:heal` runs the loop headlessly (`CODING_AGENT_CMD`, default `claude -p`),
  or run `/heal-agent agents/import-receiving` interactively.

### Against real services

Copy `.env.example` to `.env`.

| To use | Set | Then |
|---|---|---|
| Supabase storage | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | apply `supabase/migrations/0001_init.sql` |
| Anthropic API instead of the CLI | `ANTHROPIC_API_KEY` | — |
| Gmail via Composio | `COMPOSIO_API_KEY`, `COMPOSIO_USER_ID` | `npm run agent:inbox -- agents/import-receiving` (creates **drafts** unless `AGENT_SEND_MODE=send`) |
| Temporal (local or Cloud) | `TEMPORAL_ADDRESS` (+ `TEMPORAL_API_KEY`) | `npm run agent:worker -- agents/import-receiving` |

## Repo map

```
packages/
  spec/            The data model. Start here.
                     primitives.ts  the 8 card types (single source of truth for UI, reviewer, spec)
                     board.ts       Card, Connection, Board
                     comments.ts    Comment + its status state machine (transition())
                     frozen.ts      FrozenSpec, submit blockers          freeze.ts  hashing (node-only)
  reviewer/        One review round = lint (deterministic) + verify answers + discover gaps (LLM)
  llm/             The only place an LLM is called. SDK or CLI backend, JSON-validated, record/replay cache
  agent-skeleton/  What every generated agent shares
                     agent.ts       steps / rules / process contract, ProcessContext
                     errors.ts      Retryable / Fatal / SpecGap
                     hosts/         in-process host (evals)
                     temporal/      workflow host, activities, worker
                     tools/         email (Composio Gmail, fixture), document extraction
  agent-builder/   spec → agent tooling: scaffold, eval runner, heal loop, Temporal check, CLI
apps/
  api/             Hono HTTP API. service.ts is the logic; store/ is FileStore | SupabaseStore
  whiteboard/      React + React Flow canvas, pinned comments, submit
agents/
  import-receiving/  A generated agent: spec.json, BRIEF.md, src/, evals/, AGENT.md, HEAL_LOG.md
examples/
  import-receiving/  The end-to-end example: SOP, first whiteboard, review transcript, frozen spec, eval-case builder
.claude/skills/    generate-agent, heal-agent — the instructions the coding agent follows
supabase/          SQL migration (specs table is append-only by trigger)
docs/DESIGN.md     Why it is built this way
```

## Checks

```bash
npm run typecheck
npm test
npm run agent:eval -- agents/import-receiving
```

## What is and isn't verified

**Ran and passed in this first pass**
- `npm run typecheck`, `npm test` (14 unit tests: comment state machine, spec freezing/immutability/hash, lint, review rounds).
- The whiteboard UI in a browser against the real API: create, add/edit/connect/delete cards, autosave, one live AI review, pinned threads, reply / not-relevant, submit blockers, submit, versions drawer.
- The full example, with real LLM calls: 5 review rounds → spec v1 → generated agent 7/12 → healed to 10/12 → two spec gaps taken back to the whiteboard → spec v2 → healed to **12/12** (`examples/import-receiving/TRANSCRIPT.md`, `agents/import-receiving/HEAL_LOG.md`).
- The generated process as real Temporal workflows (time-skipping test server) for the 8 eval cases that have no scripted replies.

**Stand-ins — replace before drawing conclusions**
- **The SOP.** `example_agent_impound_import_recieving.pdf` was not available. `examples/import-receiving/SOP.stand-in.md` was written from the task description.
- **The eval set.** The provisioned Gmail inbox and its ~10 emails were not available. The 12 cases are synthetic text documents (`examples/import-receiving/build-eval-cases.ts`). Real PDFs will stress extraction in ways these do not.
- **The process owner** in the example is an LLM persona that knows only the stand-in SOP.

**Written but never run against the real service**
- `SupabaseStore` and the SQL migration.
- `ComposioGmail` (`agent:inbox`) — tool slugs and response shapes are from documentation and will need adjusting on first contact.
- The Anthropic SDK backend in `packages/llm` (all LLM calls in this pass went through the `claude` CLI fallback).
- A long-lived Temporal worker against a real cluster (`agent:worker`), and delivering thread replies to waiting workflows as signals.

**Known rough edges**
- UI: drag-from-palette, save-conflict handling, "Use this suggestion", reopen, and switching between spec versions exist but were not clicked through. A very wide board opens zoomed far out.
- The heal loop gates on evals only, not on typecheck.
- No auth; one user at a time.

**Not done:** the demo video and the Word/PDF write-up (its content is `docs/DESIGN.md` plus this README).
