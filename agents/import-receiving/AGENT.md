# import-receiving

Implements spec `import-receiving@v2` (hash `f2bcf8aac7ed`). Requirements source: `BRIEF.md` only.
(First generated from `import-receiving@v1`; brought in line with v2 by the heal run of 2026-12-08.)

## What it does

A run starts from one email in the receiving inbox (`{ emailId }`).

1. A reply in a thread where nothing so far was shipment paperwork (an ignored thread) is checked from the start as a new email. A reply in a thread that already holds shipment documents cannot be placed from a single run (see gaps).
2. Reads the email's attachments. If any can't be opened or read it goes to the supervisor; if none is a Commercial Invoice or COA it is ignored with no reply.
3. If the new email shares an invoice number or lot number with an earlier email in another thread it goes to the supervisor. A COA with no invoice and no such link goes through the normal checks, so the exporter is asked for the invoice.
4. Checks the documents: quality first (result other than Pass, expiry ambiguous / without a day / under 90 days from the latest email with documents) – the supervisor is emailed the lot, product, result and expiry plus everything else found. Then extra invoices or conflicting copies (supervisor), then completeness and consistency.
5. Complete and consistent: emails receiving-team@ the invoice, PO, container and lot numbers – cleared.
6. Otherwise replies to the exporter in the thread (supervisor copied) listing every problem, waits 48 h for a `thread_reply` event, sends one reminder, waits another 48 h.
7. A reply from the exporter with an invoice or COA (all readable) starts a 1-hour wait for more such replies; the hour restarts with each one and together they are one corrected submission. Then the whole check re-runs on all documents in the thread, newer replacing older. A wrong-lot COA that was reported to the exporter is set aside once they have sent the right one and every invoice lot has its COA.
8. Out-of-office replies are ignored. Any other reply, anyone else replying, silence after the reminder, or still wrong after the second corrected submission goes to the supervisor. So does a new email outside the thread that shares an invoice or lot number while the run is waiting (checked each time a wait ends).

Every hand-over other than a quality problem is a new email to the supervisor only, with the reason, the invoice and container numbers if known, and the original emails.

Outcomes: `cleared_for_receiving`, `ignored_not_shipment_documents`, `sent_to_supervisor` (also the escalation outcome).

## Spec card / assumption → code

| Spec item | Implemented in |
|---|---|
| `t_email` | `process()` entry, `steps.readEmail` |
| `t_email` / `o_ignored` reply in an ignored thread, A-c_49f55e1a | `rules.wasThreadIgnoredSoFar`, `process()` (reply-in-existing-thread guard) |
| `t_late`, `x_late`, A-c_a1e505b3, A-c_b3f4894c | **Not implementable from a single run** – `process()` (reply-in-existing-thread guard): out-of-office → ignored, otherwise `SpecGapError`. Within a run, a reply found to have arrived after the documents that cleared the shipment is sent to the supervisor (`process()`, cleared branch) |
| `in_ci` | `schema.CommercialInvoice`, `steps.readEmail` (`INVOICE_INSTRUCTIONS`) |
| `in_coa`, A-c_350ca575 | `schema.CertificateOfAnalysis`, `steps.readEmail` (`COA_INSTRUCTIONS`), `rules.isBlank` |
| A-c_5e21399a (no PO comparison) | nothing compares against purchase orders |
| `s_review` | `steps.readEmail`, `rules.collectDocuments`, `rules.setAsideWrongLotCoas` |
| `r_isdocs`, A-c_ceb7679c, A-c_a799cd6a | `rules.isItShipmentPaperwork` |
| `r_stray`, A-c_b3a837e8, A-c_7fca3ae7, A-c_b0ac52bd | `rules.followUpInANewEmail`, `steps.listInbox`, `process()` |
| `x_split`, A-c_ec435ce5, A-c_f90c5f08 | `process()`: r_stray hand-over for the new email; `linkedNewEmail` / `handOverLinked` for the waiting thread |
| `r_quality`, A-c_3b6ae316, A-c_a8978e0b, A-c_2e74227b, A-c_c7e9e050 | `rules.isThereAQualityProblem`, `rules.readExpiryDate`, `rules.MIN_SHELF_LIFE_DAYS`; supervisor email in `process()` |
| `r_present`, A-c_f48580a9, A-c_aaec0839, A-c_61f49c70, A-c_4c65ae77 | `rules.areAllRequiredDocumentsThere`, `rules.collectDocuments` (duplicates, conflicts) |
| `r_consistent`, A-c_b1019eed, A-c_8b9844f5 | `rules.isTheInformationConsistent`, `rules.wrongLotCoas`, `rules.normalizeLot`, `rules.normalizeProduct` |
| Wrong-lot COA set aside, A-c_10e8bf7a | `rules.setAsideWrongLotCoas`, `rules.ReportedWrongLotCoa`; recorded in `process()` after each problem email |
| `r_tries` | `rules.alreadyHadTwoCorrectedSubmissions`, `rules.MAX_CORRECTED_SUBMISSIONS` |
| `s_ask`, A-c_bc3bb4ab | `process()` (problem email), `problemList`, `steps.sendEmail` |
| `s_wait`, A-c_ca1250a4 | `process()` wait loop (`REPLY_WAIT_MS`, `ctx.waitFor(THREAD_REPLY_EVENT)`) |
| `s_remind`, A-c_dda8f08c | `process()` wait loop, branch "no reply in 48 hours" |
| `r_reply`, A-c_bfdacc04, A-c_aa2f1e61, A-c_34ad1cd7, A-c_21a91a85 | `rules.whatCameBackInTheThread`, `rules.exporterAddresses`, `process()` `handOverReply` |
| `s_batch`, `r_batch`, A-c_69bc7ae8 | `rules.anythingMoreWithinTheHour`, `process()` 1-hour loop (`MORE_REPLIES_WAIT_MS`) |
| `o_cleared`, A-c_f8dc1d3c | `process()` (email to receiving-team) |
| `o_ignored` | `process()` (`finish(… "ignored_not_shipment_documents")`) |
| `o_supervisor`, A-c_d4006170, A-c_aa08028c | `process()` `handToSupervisor`, `describeOriginal`; every hand-over ends the run |
| A-c_dac411b8 (no arrival-date warnings) | nothing built |
| `sys_gmail` | `tools.email` via `steps` |

## SpecGapError raised

| Where (`process.ts`) | Question |
|---|---|
| Trigger email is a reply in a thread that already has shipment documents (and not an out-of-office) | The reply could belong to a cleared shipment, a thread already handed over, or a run still waiting; a run starting from one email has no record of which. Where should the agent look that up? |
| Trigger email has an invoice or COA and its sender is at the company's own domain | Brief "Still open": if someone at your own company forwards an exporter's invoice or COAs, what should the agent do? |
| An invoice or lot number matches one in another thread only when capitals, spaces and hyphens are ignored (r_stray, and the linked-email check while waiting) | Brief "Still open": should they be ignored for this comparison? |
| A COA's expiry date is not blank but not a readable date (e.g. "see label", 31/02/2027) | Missing value (ask the exporter) or send to the supervisor like an ambiguous date? |
| After a corrected submission containing COAs, an older COA with a blank lot number or several lots is still in the set | How do we tell a new COA is the corrected version of such an old one? |
| More than 50 thread events in one wait | Should the agent keep waiting? (technical bound) |

Recorded as data rather than thrown: the brief's open question about **who the reminder goes to and whether the supervisor is copied**. The step itself (`s_remind`) is agreed, so the reminder repeats the problem email to the same people (exporter, supervisor copied) and the question is listed in `data.openQuestions` on every run that sent one. This is a default, not a decision: confirm or correct it at the whiteboard.

## Limits of the shared skeleton (worked around, not changed)

- The email tool cannot attach or forward files, so the hand-over email quotes each original email and lists its attachments by file name instead of attaching them (`o_supervisor` asks for "the original emails and attachments").
- There is no inbox-wide event, only `thread_reply`. A linked new email outside the thread is therefore noticed when a wait ends (a reply arrives or a timer runs out), not the moment it arrives.
- There is no shipment register: `r_stray` and the linked-email check re-read up to 100 recent inbox emails with attachments.
- "Within 1 hour" is judged on the emails' received times, so a reply delivered late but received after the hour had ended is treated as the next reply, not as part of the same corrected submission.

## Result data

`data.reason` says why the run ended; `missing`, `discrepancies` (both values), `conflicts`, `qualityProblems`, `unreadableAttachments`, `sharedWithEarlierShipment`, `sharedWithNewEmail`, `setAsideCoas` carry the facts; counters record corrected submissions, problem emails and reminders. See `schema.ResultData`.
