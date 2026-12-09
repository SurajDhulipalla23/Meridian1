# Inbound Import Receiving — document pre-check (STAND-IN SOP)

> **This is a stand-in.** The take-home's `example_agent_impound_import_recieving.pdf`
> was not available when this first pass was built, so this SOP was written from
> the task description to exercise the pipeline end to end. Replace it with the
> real SOP and re-run `npm run example:whiteboard`; nothing else in the repo
> hard-codes its contents.

It plays two roles in the example: it is what the *mock process owner* knows
(and answers review comments from), and it is what the eval cases' expected
results were written against.

## Purpose
Before an import container arrives, the exporter emails shipment documents to the
warehouse receiving inbox. A receiving clerk checks that every required document
is there and that the documents agree with each other. Only then is the shipment
cleared to be received at the dock.

## People and systems
- **Exporter** — sends the documents by email, replies to questions in the same thread.
- **Receiving clerk** — does the check today.
- **Receiving supervisor** — `supervisor@harborlinewarehouse.example`. Decides anything unusual.
- **Receiving team list** — `receiving-team@harborlinewarehouse.example`. Told when a shipment is cleared.
- **Receiving inbox** — a Gmail inbox, `receiving@harborlinewarehouse.example`.

## 1. What counts as a shipment email
An email is a shipment-document email if it has at least one attachment that is a
Commercial Invoice or a Certificate of Analysis. Anything else (newsletters,
rate sheets, general questions, out-of-office replies) is **ignored**: no reply, no action.

One email = one shipment = one Commercial Invoice. If an email contains more than
one Commercial Invoice, do not try to split it: send it to the supervisor.

## 2. Required documents
- **One Commercial Invoice (CI).**
- **One Certificate of Analysis (COA) for every lot number listed on the CI.**
  One COA covers exactly one lot.

## 3. Required information
The Commercial Invoice must show:
- Invoice number
- Purchase order (PO) number
- Exporter name
- Container number
- For every line: product name, lot number, quantity

Each COA must show:
- Product name
- Lot number
- Manufacture date
- Expiry date
- Overall result (Pass / Fail)

A blank or unreadable value counts as missing.

## 4. Consistency checks
1. **Lots covered.** Every lot number on the CI has a COA with the same lot number.
   When comparing lot numbers ignore upper/lower case, spaces and hyphens
   (`LOT-2291 A` is the same lot as `lot2291a`).
2. **No stray COAs.** A COA whose lot number is not on the CI is a discrepancy.
3. **Product matches.** The product name on the COA is the same product as the CI
   line for that lot. Ignore case and extra spaces; anything else different is a discrepancy.
4. **Quality.** The COA overall result must be Pass.
5. **Shelf life.** The COA expiry date must be at least **90 days** after the date
   the email was received.

## 5. What to do
**Everything present, complete and consistent → Cleared for receiving.**
Email the receiving team list with the invoice number, PO number, container number
and lot numbers. Do not email the exporter.

**Something is missing or does not match (checks 1–3, or missing information) → ask the exporter.**
Reply to the exporter in the same email thread, copy the supervisor, and list every
problem in one message: which document is missing for which lot, which field is
blank on which document, which values disagree (show both values).
Then wait for the exporter's reply:
- The reply usually has the corrected or missing documents attached. Re-run the whole
  check using all documents received in the thread so far. If the exporter re-sends a
  document for the same lot (or a new invoice), the newest one replaces the older one.
- If there is no reply after **48 hours**, send **one** reminder and wait another 48 hours.
- If there is still no reply, or the documents are still not right after the
  exporter's **second** corrected submission, stop and send it to the supervisor.

**Quality problem (check 4 fails, or check 5 fails) → Sent to supervisor.**
Do not ask the exporter to fix this; a failed or short-dated lot is a quality
decision. Email the supervisor with the lot, product, result and expiry date.
This takes priority: if a shipment has a quality problem *and* missing paperwork,
it goes to the supervisor, with everything found listed.

**Anything the clerk cannot make sense of → Sent to supervisor**
(attachment cannot be read, more than one invoice, anything not covered here).

## 6. Ways the process ends
- **Cleared for receiving**
- **Sent to supervisor**
- **Ignored – not shipment documents**
