# Design

This is the design doc / PRD for the take-home: what was built, why, what was cut.
It is written to be read without the code open; file references are for when you want to check a claim.

## 1. The problem, restated

Meridian has under a week to learn how a customer's process really runs. Today that
knowledge arrives as chat, docs and screen-shares and an engineer turns it into
something buildable by hand. Two things go wrong in that hand-off:

1. **Gaps stay invisible.** A document that says "check the documents are consistent"
   reads as complete until someone tries to implement it.
2. **Answers don't land anywhere.** A clarification given in a call lives in a
   transcript, not in the artefact the agent is built from.

So the product is a loop — *describe → get asked precisely what is missing → answer →
repeat* — whose output is one artefact that is complete enough to build from, and
that cannot drift afterwards. Everything else (canvas, comments, spec format) serves that loop.

## 2. Architecture

```
┌─ apps/whiteboard (React, React Flow) ─┐        ┌─ packages/reviewer ───────────────┐
│ palette · canvas · inspector          │  HTTP  │ lint (deterministic)              │
│ pinned comment threads · submit       │ ─────▶ │ verify answers + find gaps (LLM)  │
└───────────────────────────────────────┘        └───────────────────────────────────┘
                 │  apps/api (Hono) — service.ts │ store/: FileStore | SupabaseStore
                 ▼
        packages/spec  ── Board, Card, Connection · Comment + transition() · FrozenSpec + hash
                 │  Submit
                 ▼
        frozen spec JSON ──▶ packages/agent-builder
                               scaffold  (deterministic: spec copy, hash, outcome set, wiring, stubs)
                               ▼
                             coding agent + generate-agent skill  (writes rules / steps / process)
                               ▼
                             agents/<name>/  ◀── evals (in-process host) ──▶ FAILURES.md
                               ▲                                                │
                               └──────── coding agent + heal-agent skill ◀──────┘
                               ▼
                             packages/agent-skeleton/temporal  (same process code as a Temporal workflow)
```

One language (TypeScript) end to end, so the card definitions, comment state machine
and spec schema are literally the same code in the browser, the API and the builder.

## 3. Primitives

Eight card types, defined once in `packages/spec/src/primitives.ts`. The palette, the
card editor, the reviewer's prompt and the frozen spec all read from that file.

| Card | The one sentence shown to the process owner | Asks for |
|---|---|---|
| **Trigger** | What kicks the process off. | where it comes from |
| **Input** | A document or piece of information the process needs. | what it must contain |
| **Step** | Something that gets done. | who or what does it today |
| **Rule** | A check that decides which way the work goes next. | what exactly is checked |
| **Exception** | Something that can go wrong, and what to do about it. | when, and what you do |
| **Outcome** | A way the process can end. | who needs to know |
| **System** | A tool, inbox or database the work touches. | what it is used for |
| **Note** | Anything we should know that doesn't fit another card. | — |

Every card also has a title and a free-text box. Connections are just arrows with an
optional label.

### Why these

- **They are the nouns of an SOP, not of a program.** Each maps to a question you
  would ask in a discovery interview: what starts it, what do you look at, what do
  you do, how do you decide, what goes wrong, how does it end, what tools are involved.
  There is no loop card, no variable, no "set field" — those are programmer nouns.
- **Rule and Exception are separate on purpose.** Structurally an exception is a
  branch. But process owners think of "the normal path" and "what if…" differently,
  and the second list is the one they under-report. Giving it its own card is a
  prompt to write them down.
- **Fields are interview questions.** A Step asks "Who or what does it today?", not
  `assignee`. Empty required fields become review comments automatically.
- **Note is the pressure valve.** A fixed vocabulary will always miss something.
  Rather than tempt people to misuse a card, there is one that means nothing, and
  the reviewer's job is to turn its contents into questions.

### What was deliberately left out

- **Connection types.** The user never chooses. "Then" vs "uses" is derived from the
  two cards' types (`connectionKind()` in `board.ts`): an arrow touching an Input,
  System or Note is a reference; anything else is flow.
- **A Role/Person card.** "Who" is a field on Step and Outcome. A separate card
  doubled the number of arrows on every board without adding information.
- **Loops, waits, timers as primitives.** Loops are simply arrows that point
  backwards — cycles are legal (§7). A wait is a Step ("Wait for the exporter's reply").
- **Structured conditions.** A Rule's condition is a sentence, not an expression
  builder. This is the single most important "no": the moment conditions are
  structured, the owner is programming, and the structure is still not what the
  agent runs. Precision comes from review, not from the input widget.

The test for the set is the example: an owner-level description of the receiving
process went from 9 cards to 21 over five review rounds without needing a ninth
card type, and it grew two backward arrows (re-check after a reply; keep waiting on
an out-of-office) on its own.

## 4. Comments and the revision loop

A comment is pinned to a card, a connection, or the board — never to a chat. Model:
`packages/spec/src/comments.ts`.

```
Comment {
  anchor      { kind: card | connection | board, id }
  category    missing_info | ambiguity | contradiction | edge_case | structure
  severity    blocking | important | minor      // blocking = an agent would take a wrong real-world action
  question    one question the owner can answer in a sentence or two
  why         why it matters to the agent
  suggestion  a default the owner can accept with one click
  status      open | answered | rejected | resolved
  thread      [{ author: ai | owner | implementer, text, at }]
  resolution  { kind: answer_accepted | canvas_updated | rejected | implementer, summary }
  round, boardRevision, fingerprint
}
```

Status only changes through one pure function, `transition()`:

```
          reply (owner)            verify ✓ (AI)
 open ─────────────────▶ answered ───────────────▶ resolved
  ▲ ◀───────────────────────┘                        │
  │        verify ✗ (AI adds the follow-up)          │ reopen
  ├──────────── reject (with a reason) ──▶ rejected ─┤
  └── canvas fixed (the gap no longer exists) ──▶ resolved
```

The design decisions that make this a loop rather than decoration:

- **Answering is not resolving.** An owner's reply moves a comment to `answered`.
  Only the next review can resolve it, and it can also send it back to `open` with a
  specific follow-up. "It depends" does not close a question.
- **Two ways to close a gap, both first-class.** Reply in the thread, or just fix the
  canvas. Structural findings (an unlabelled branch, a dead end, an empty required
  field) are deterministic lint with a stable fingerprint; when the canvas no longer
  trips the check, the comment resolves itself on the next review.
- **`rejected` is knowledge, not deletion.** "Customs isn't us" is exactly what a
  coding agent needs to be told not to build. Rejected comments go into the spec as
  `outOfScope` with the reason, and the reviewer is told never to re-raise them.
- **Severity gates Submit.** Any `blocking` comment that is `open` *or merely
  `answered`* blocks Submit, and the UI says which. Non-blocking open questions
  don't block; they are frozen into the spec as `openQuestions`, and the generated
  agent is required to escalate rather than guess if a run depends on one.
- **Lint and LLM are separate layers** (`packages/reviewer`). Lint is free,
  instant and never wrong about what it checks. The model is used only for what
  needs judgment: is this sentence implementable, and did that answer actually settle it.

## 5. The frozen spec

`packages/spec/src/frozen.ts`. Submit produces:

```
FrozenSpec {
  specId "import-receiving@v1", version, frozenAt
  contentHash        sha256 of the canonical JSON of everything else
  process            { name, description }
  primitives         { trigger: "What kicks the process off.", … }   // self-describing
  cards[]            id, type, title, details, fields                 // layout dropped
  connections[]      id, from, to, label, kind: flow | reference      // kind made explicit
  assumptions[]      { about: {card…, title}, question, answer, source, commentId }
  outOfScope[]       { question, reason }
  openQuestions[]    { question, about }
  review             { rounds, commentsRaised, boardRevision }
}
```

- **Immutable in four independent ways.** (1) `freezeSpec` deep-clones, so the object
  shares nothing with the live board. (2) The store is insert-only: `FileStore` writes
  with `wx`, and the Supabase `specs` table has a trigger that raises on UPDATE/DELETE.
  (3) `contentHash` makes any later edit detectable (`verifySpec`), and the scaffold
  refuses a spec that fails it. (4) Editing the board after submit never touches v1;
  submitting again creates v2. The UI shows "changed since v1".
- **Assumptions are requirements.** Every resolved comment becomes a
  question → agreed-answer pair attached to the card it was about. The spec carries
  not only the final picture but the specific sentences where the picture was once
  ambiguous — which are exactly the places a coding agent would otherwise guess.
- **Traceable forward.** The generated agent embeds `{specId, contentHash}`
  (`src/generated/spec-ref.ts`) and its rule functions carry the card ids. A wrong
  behaviour in production can be walked back to a card, and to the comment thread
  that shaped it.

## 6. Spec → agent → self-healing

### Skeleton (`packages/agent-skeleton`)

Every agent is the same three things in three files:

| | Is | May | May not |
|---|---|---|---|
| `steps.ts` | tool calls (fetch email, extract fields, send) | touch the world via `tools` | decide anything |
| `rules.ts` | business logic, one function per Rule card | compute | do I/O or read the clock |
| `process.ts` | the flow from Trigger to Outcome | call `ctx.step`, `ctx.waitFor`, `ctx.now` | import Node APIs |

`process` only ever talks to a `ProcessContext`. Two hosts implement it:

- **In-process host** — used by evals and the healing loop. No infrastructure;
  waits are scripted ("the exporter replies with this", "nobody answers").
- **Temporal host** — `ctx.step` → activity with retries, `ctx.waitFor` → signal +
  durable timer, `ctx.now` → workflow time. An agent's `workflow.ts` is three lines.

Shared error vocabulary: `RetryableToolError`, `FatalToolError`, and `SpecGapError`.
The last one matters most: when a run reaches something the spec does not cover, the
agent does not improvise — it ends in the escalation outcome, and the error message
is the question to take back to the whiteboard. That closes the outer loop: production
surprises become review comments.

### Generation = deterministic scaffold + coding agent

`agent:scaffold` produces everything that can be derived mechanically and must be
right by construction: the spec copy and hash, the closed set of outcomes (from the
Outcome cards), the Temporal wiring, a readable `BRIEF.md`, and a stub per Rule card
carrying the card's text and agreed assumptions as its doc comment.

The judgment — turning "ignore capitals, spaces and hyphens" into a comparison, and
a diagram with two back-edges into a bounded loop — is done by a coding agent
following `.claude/skills/generate-agent`. The skill's main rules: the brief is the
only source of requirements; cite the card id for every branch; never guess (raise
`SpecGapError`); **do not read the evals**.

### Evals

A case is a small world (an inbox, plus what happens each time the agent waits), an
input, and expectations about **decisions and actions**: the outcome, who was
emailed / copied / not emailed, and that the message names the specific problem.
Never prose matching, and no dependence on the shape of the agent's internal data —
so the generating agent is free to structure its code however it likes.

LLM extraction goes through a record/replay cache, so a healing iteration re-runs
the suite in seconds, deterministically, at no cost.

### Closing the loop

`agent:heal`: run evals → write `FAILURES.md` (mismatches, what the agent concluded,
the step trace with what was extracted from each document) → hand to a headless
coding agent with the `heal-agent` skill → re-run → repeat.

The skill makes it diagnose the layer before editing (extraction / rule / flow /
architecture) and forbids fixes keyed on fixture values. The loop enforces what the
skill asks:

- `evals/cases`, `spec.json`, `BRIEF.md`, `src/generated` are fingerprinted and
  restored if the fixer touches them. It cannot grade its own homework.
- An iteration that lowers the pass count is reverted.
- If an eval and the spec disagree, the instruction is to leave it failing and say
  so. That is either a wrong eval or a spec gap, and both are a human's call.

A human can run either skill interactively instead; the loop is only the automation.

## 7. The core tension: graph builder vs code

Where this landed: **the whiteboard is a capture format, not an execution format —
and that is the whole point.** The customer gets a visual surface because drawing
boxes is the fastest way to get a non-engineer's knowledge out. But nothing ever
*executes* the boxes. They are frozen into a spec, and the thing that runs is code.

Three things from building this make the case concretely.

**A DAG could not have held the example.** Nobody asked for loops. The first board
was a straight line. By round 3 of review the owner had drawn two back-edges because
that is what the process *is*: ask the exporter → wait → re-check everything, up to
twice; and "out-of-office → keep waiting". Add the 48-hour timer, the single
reminder, "someone other than the exporter replied", and "a reply arrives after we
already cleared it", and this is a state machine with waiting states and external
events, not a pipeline. Real back-office processes are mostly this: waiting on
someone, re-doing a check with new information, giving up after N. A strictly
acyclic builder forces you to either unroll the loop (ask-1, wait-1, check-1,
ask-2, …), bolt on a special "loop node" with its own mini-language, or push the
state into a database and re-trigger from the top. All three hide the actual logic.
In code it is a `while` with a counter around `ctx.waitFor(reply, 48h)`, and Temporal
makes that durable. The canvas allows cycles precisely because it doesn't have to run them.

**The abstraction runs out exactly where the business logic gets interesting.** Look
at what one Rule card became: "the product name on each COA matches the invoice line
for that lot (ignore capitals and extra spaces only)", "an expiry date that can be
read more than one way counts as a quality problem", "on a re-check, count the 90
days from the reply, not the first email", "a newer document for the same lot
replaces the older one". Each is one line of code. In a node-and-edge builder each
is either a custom-code node (so you are writing code anyway, in the worst possible
editor, without tests) or a pile of generic compare/transform nodes that nobody can
read back. The low-code abstraction is cheaper than code only while the logic is
shaped like the abstraction; the moment it isn't, you pay for both.

**A custom schema taxes the one thing that is getting cheap.** The self-healing loop
here is a general-purpose coding agent, a test command, and a page of instructions.
It works because the agent is editing TypeScript: it can read a stack trace, run one
eval, restructure a function, rely on the type checker, and it has seen millions of
examples of all of it. Had the executable been a bespoke graph JSON, I would have had
to build the interpreter, the validator, the debugger and the error messages, then
teach the model the schema in a prompt — and its fixes would be limited to what the
schema can say. "Modify its own logic *or architecture*" is trivial in code (add a
step, split a rule) and close to impossible in a fixed node vocabulary.

The same reasoning is why the *spec* is JSON and not code: it is the layer a
non-engineer owns, it must be diffable and immutable, and it should state intent
without committing to a mechanism. The boundary is: **structured data for what the
customer said; code for what the machine does.** The frozen spec is where one hands
off to the other, and the hash makes that hand-off auditable.

What the visual-builder approach genuinely gives you — a non-technical buyer can
see the process and believe it — is kept: the whiteboard is that picture. It just
isn't the runtime.

## 8. What was consciously cut

- **Auth, multi-user, realtime.** Single user, optimistic revision check on save.
  Supabase gives all three later without changing the model.
- **Applying AI suggestions as canvas edits.** The reviewer proposes answers, not
  diffs to the board. "Accept and apply to the card" is the obvious next step.
- **A spec diff view** between versions.
- **Eval generation from the spec.** Cases here are hand-specified. Every resolved
  assumption is a natural test case; deriving a starter suite from `assumptions[]`
  is the highest-value follow-up.
- **Reply paths under Temporal in the automated check.** `agent:temporal` runs the
  cases whose waits time out (timers) through a real Temporal test server; cases
  with replies are covered in-process only. An inbox watcher that signals waiting
  workflows is designed for (`THREAD_REPLY_EVENT`) but not built.

## 9. With more time

1. **Run against the real SOP and inbox.** The example uses a stand-in for both (§10).
2. **Derive evals from assumptions**, and show eval coverage per card on the whiteboard.
3. **Feed `SpecGapError`s back as review comments** on a new board revision, closing
   the production → whiteboard loop in the product rather than in a README.
4. **Review convergence policy.** The reviewer kept finding real questions for five
   rounds, with diminishing importance. It needs an explicit budget and a "good
   enough to build" signal rather than relying on severity alone.
5. **Let the owner talk.** Voice or pasted-SOP → draft cards, with the canvas as the
   place to correct it. Starting from blank is the slowest part.
6. **Holdout evals.** The healing loop should be scored on cases the fixer never sees.

## 10. What happened in the example run

Everything below was actually run; artefacts are in `examples/import-receiving/` and
`agents/import-receiving/`. The SOP and the eval emails are stand-ins (the real PDF
and test inbox were not available), and the process owner was played by an LLM
persona that knew only the stand-in SOP.

| Stage | Result |
|---|---|
| First whiteboard | 9 cards, a straight line, vague rules (`initial-board.ts`) |
| Review rounds 1–5 | 31 comments raised (11, 9, 5, 4, 2); 29 resolved; board grew to 21 cards / 31 connections with two loops (`TRANSCRIPT.md`) |
| Submit | `import-receiving@v1`: 29 agreed answers, 2 non-blocking open questions |
| Generate (coding agent, brief only, evals unseen) | **7 / 12** evals on first run |
| Heal, iteration 1 | **10 / 12** — one root cause fixed (non-quality hand-overs never told the supervisor) |
| Heal, iterations 2–3 | no change. The fixer refused the last two: one eval contradicted the spec, one hit a rule the spec made impossible to satisfy (`HEAL_LOG.md`) |
| Back to the whiteboard | those two questions pinned as comments, answered, verified → `import-receiving@v2` (23 cards, 35 agreed answers). v1 untouched |
| Re-scaffold from v2 + heal | **12 / 12** in one iteration |
| Same process on Temporal | the 8 cases without scripted replies pass as real workflows on Temporal's test server, including the 48-hour wait → reminder → 48-hour wait → escalate path |

Three things worth noticing:

1. **The generating agent's report was itself a review round.** Building from the
   brief alone, it returned ~20 specific places it had to choose (`SPEC_FEEDBACK.md`):
   "a newer document *for the same lot* replaces the older one — so a COA re-sent to
   fix a wrong lot number can never replace the original". No amount of reading the
   whiteboard found that; trying to implement it did.
2. **The loop stopped instead of cheating.** Two cases could have been made green by
   special-casing. The skill forbids it, the loop protects the evals, and the fixer
   reported "this is a wrong eval or a spec change" — which is what it was. The
   resolution was a spec v2, not a patch.
3. **The mock owner contradicted the SOP once** (v1 sent every invoice-less email to
   the supervisor; the SOP asks the exporter). The evals, written from the SOP,
   caught it. Independent evals are what make "the spec is wrong" detectable at all.

Caveats on these numbers: the suite is 12 synthetic cases written by the same person
who wrote the SOP, there is no holdout set, and during this run the headless fixer
could not execute shell commands (it reasoned from `FAILURES.md` and the loop did
the verifying) — the default command now allows the eval and typecheck commands.
Three type errors it left behind were fixed by hand; the loop should gate on
`npm run typecheck` as well as the evals.
