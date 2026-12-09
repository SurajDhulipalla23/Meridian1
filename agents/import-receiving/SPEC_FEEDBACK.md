# Feedback on spec `import-receiving@v1` from the generating agent

Reported by the coding agent that built this agent from `BRIEF.md` alone (it had no
access to the evals or the SOP). This is the list to take back to the whiteboard:
each item is somewhere an implementer had to choose because the spec did not say.

## Not covered — the agent raises `SpecGapError` (ends in "Sent to supervisor")
1. **A run starts from an email that is a reply in an existing thread.** It could belong to a
   cleared shipment, a thread already handed over, or a run still waiting; a run that starts
   from one email cannot tell which.
2. **A COA expiry date that is neither blank nor a readable date** ("see label", 31/02/2027).
   The spec covers blank, ambiguous and day-less dates only.
3. **An older COA that nothing can replace.** "A newer document for the same lot replaces the
   older one" — but a COA re-sent to fix a wrong or blank lot number is, by definition, not for the same lot.
4. **Several replies a few minutes apart** (already an open question in the spec).

## Needs a second entry point or stored state
- **Reply after clearance (`t_late` / `x_late`)** and **"no further action once handed over"**
  both need a per-thread status record. Today they surface as gap 1.

## Choices the agent had to make (confirm or correct)
- Where a **quality hand-over** message goes: a new email to the supervisor, outside the exporter's thread.
- **Non-quality hand-overs send no email** — the spec's open question asks what that message should contain.
- **Reminder**: in-thread, to the exporter, supervisor copied, repeating the problem list.
- **Problem email recipient**: the first email's sender only.
- `r_present` and `r_consistent` **overlap** ("a COA for every invoice lot" is in both); reported once, as a missing document.
- "Conflicting copies in one email" is applied to **reply emails** too.
- **A COA listing several lots** covers none; the exporter is asked for one per lot.
- **Invoice numbers** compare after trimming whitespace only (no tolerance was stated).
- Lot numbers: **en/em dashes** are ignored as well as hyphens.
- **"Pass" is strict**: "Passed" or "Pass." goes to the supervisor.
- **Two-digit-year dates** are treated as ambiguous; `13/04/2027` is not.
- **90 days** is counted on UTC calendar dates; exactly 90 passes.
- A stray follow-up email with a failing COA is handed over as a follow-up, not as a quality problem.
- "**Earlier shipment**" means any earlier email in another thread that carried an invoice or COA.
- A newsletter with one **unreadable attachment** goes to the supervisor (readability is checked first).

## Gaps in the shared skeleton (worked around, not changed)
- `Attachment` exposes only extracted text: no "encrypted / damaged / image" signal and no bytes,
  so "can't be opened" is inferred from empty or garbled text, and exact duplicates from identical text.
- No shipment register: the "follow-up in a new email" rule re-reads up to 100 recent inbox emails per run.
- No way to know the agent's own mailbox address or which thread messages it sent.
- `send()` may create a draft; the spec says send without approval.
