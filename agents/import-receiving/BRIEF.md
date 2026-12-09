# Build brief: Inbound import receiving – document pre-check

Spec `import-receiving@v2` · hash `f2bcf8aac7ed` · frozen 2026-12-09T00:33:57.023Z · 7 review round(s)

Before a container arrives, check the exporter's emailed paperwork so the dock can receive the shipment.

## Triggers
_What kicks the process off._

### Exporter emails shipment documents `t_email`
A reply in a thread we ignored earlier counts as a new email if it has an invoice, a COA or a file that can't be opened or read, and goes through the normal checks from the start. That reply is then treated as the first email of the shipment.
  - source: Email to the receiving inbox, including such a reply in a previously ignored thread
  - → Is it shipment paperwork? `r_isdocs`
  - uses: Receiving inbox (Gmail)
  - agreed (A-c_ceb7679c): How can we tell that an email in the receiving inbox is an exporter's shipment paperwork and not something else? → **It has at least one attachment that is a Commercial Invoice or a Certificate of Analysis. Anything else (newsletters, rate sheets, general questions, out-of-office) is ignored with no reply.**

### Exporter replies after clearance `t_late`
Any reply from the exporter in the same thread after the shipment was cleared: new or changed documents, a message only, or a file that can't be opened. Automatic out-of-office replies are ignored.
  - source: Reply in a cleared shipment's email thread
  - → Reply after clearance `x_late`
  - agreed (A-c_a1e505b3): After a shipment is cleared, what should happen if the exporter replies with only a message (such as "the container number has changed") or with a file that can't be opened? → **Any reply from the exporter after clearance comes to me, including a message with no attachment or a file that won't open. Automatic out-of-office replies are ignored.**

## Inputs
_A document or piece of information the process needs._

### Commercial Invoice `in_ci`
  - must_contain: Invoice number; PO number; Container number; Products and lot numbers
  - format: PDF attachment
  - uses: Review the documents
  - agreed (A-c_5e21399a): Should the PO number, products and quantities on the invoice be checked against our own purchase order, and if so, where are purchase orders kept? → **No, this pre-check doesn't compare the invoice against our purchase orders. It checks the emailed documents against each other.**

### Certificate of Analysis (COA) `in_coa`
One COA per lot. A blank or unreadable value counts as missing.
  - must_contain: Product name; Lot number; Manufacture date; Expiry date; Overall result (Pass / Fail)
  - format: PDF attachment
  - uses: Review the documents
  - agreed (A-c_350ca575): What must it contain? (not filled in on “Certificate of Analysis (COA)”) → **Each COA must show product name, lot number, manufacture date, expiry date and overall result (Pass / Fail). A blank or unreadable value counts as missing.**

## Steps
_Something that gets done._

### Review the documents `s_review`
Open the attachments and read them.
  - who: Receiving clerk
  - → Is there a quality problem? `r_quality`
  - uses: Commercial Invoice
  - uses: Certificate of Analysis (COA)

### Email the exporter about the problem `s_ask`
Sent without waiting for approval, as a reply in the same thread to the exporter, copying supervisor@harborlinewarehouse.example. List every problem in one message: missing document and lot, blank field and document, and both values where they disagree.
  - who: Receiving clerk
  - → Wait for the exporter's reply `s_wait`
  - agreed (A-c_ca1250a4): What happens after “Email the exporter about the problem”? Nothing follows it. → **Wait for the reply, then re-run the whole check on everything received in the thread, with the newest version of a document replacing the older one. No reply in 48 hours gets one reminder and another 48 hours; if there's still nothing, or it's still wrong after their second corrected submission, it comes to me.**
  - agreed (A-c_bc3bb4ab): Should the agent send the problem email to the exporter on its own or leave a draft for the receiving clerk to approve, and who should receive it? → **My call: send it without waiting for approval, as a reply to the exporter in the same thread with me (supervisor@harborlinewarehouse.example) copied. List every problem in one message and show both values where they disagree.**

### Wait for the exporter's reply `s_wait`
Wait up to 48 hours, and another 48 hours after a reminder.
  - who: Receiving clerk
  - → What came back in the thread? `r_reply`

### Send one reminder `s_remind`
One reminder after each problem email. The 48-hour timer starts again each time.
  - who: Receiving clerk
  - → Wait for the exporter's reply `s_wait`
  - agreed (A-c_dda8f08c): Is it one reminder for the whole shipment, or one each time we email the exporter about a problem and hear nothing? → **One reminder after each problem email, with the 48-hour timer starting again each time. If there's still nothing 48 hours after that reminder, send it to me.**

### Wait 1 hour for more replies `s_batch`
The hour starts again with each new reply from the exporter that has an invoice or COA. All replies gathered this way count as one corrected submission.
  - who: Receiving clerk
  - → Anything more within the hour? `r_batch`

## Rules
_A check that decides which way the work goes next._

### Are all required documents there? `r_present`
Don't wait for more emails before asking for what's missing. If one email has two or more invoices, two versions of the same invoice, or two different COAs for the same lot, don't split it, pick one or email the exporter; send it to the supervisor. Exact duplicate copies of the same file count once.
  - condition: There is one Commercial Invoice and one COA for every lot number on it (one COA covers exactly one lot), and no required value, including the container number on the invoice, is blank or unreadable. Count exact duplicate copies of a file once. A separate branch applies if one email has two or more invoices with different invoice numbers, two different versions of the invoice with the same invoice number, or two different COAs for the same lot.
  - → when “yes”: Is the information consistent? `r_consistent`
  - → when “no”: Already had two corrected submissions? `r_tries`
  - → when “extra invoices or conflicting copies”: Sent to supervisor `o_supervisor`
  - agreed (A-c_f48580a9): How many COAs does a shipment need: one for every lot on the invoice, one for every product, or just one per shipment? → **One Commercial Invoice, plus one COA for every lot number on it. One COA covers exactly one lot, so a single file doesn't cover several.**
  - agreed (A-c_aaec0839): What should happen if one email contains two or more invoices with different invoice numbers? → **Send it to me without emailing the exporter, and don't try to split it.**
  - agreed (A-c_61f49c70): What should happen if one email has two different COAs for the same lot, or two different versions of the invoice with the same invoice number? → **Send it to me without emailing the exporter, whether it's two different COAs for one lot or two versions of the invoice with the same number. Exact duplicate copies of the same file count once.**

### Is the information consistent? `r_consistent`
The invoice is not compared against our own purchase orders. A wrong-lot COA that we already reported to the exporter is set aside once they've sent the right one and every invoice lot has its COA. It is then ignored in all checks, including quality and expiry.
  - condition: All of these hold: every invoice lot has a COA with the same lot number (ignore capitals, spaces and hyphens); no COA is for a lot that isn't on the invoice (not counting a wrong-lot COA that has been set aside); the product name on each COA matches the invoice line for that lot (ignore capitals and extra spaces only). Any other difference is a discrepancy.
  - → when “yes”: Cleared for receiving `o_cleared`
  - → when “no”: Already had two corrected submissions? `r_tries`
  - agreed (A-c_b1019eed): Some paths out of “Is the information consistent?” have no label. Which result of the check leads down each path? → **Yes, everything matches: cleared for receiving. No, anything disagrees: we ask the exporter, unless they've already sent two corrected submissions, in which case it comes to me.**
  - agreed (A-c_8b9844f5): Which details must agree between the invoice and the COAs, and do any small differences count as a match (such as spacing or dashes in a lot number, or a shortened product name)? → **Every invoice lot needs a COA with the same lot number (ignore capitals, spaces and hyphens), no COA may be for a lot that isn't on the invoice, and the product name must match for each lot (ignore capitals and extra spaces only). Any other difference, including a shortened product name, is a discrepancy and goes back to the exporter.**
  - agreed (A-c_c7e9e050): If the paperwork is complete and matches, but a COA says Fail or shows an expiry date that has already passed, what should happen? → **Don't clear it or ask the exporter: send it to me with the lot, product, result and expiry date. That applies to a Fail or an expiry less than 90 days after the date we received the email (not just already expired), and it comes before any missing paperwork, which should be listed too.**

### Is it shipment paperwork? `r_isdocs`
  - condition: Can every attachment be opened and read (not password-protected or damaged)? If not, it goes to the supervisor. Otherwise, at least one attachment must be a Commercial Invoice or a Certificate of Analysis. Newsletters, rate sheets, general questions and out-of-office replies are not.
  - → when “yes”: Follow-up in a new email? `r_stray`
  - → when “no”: Ignored – not shipment documents `o_ignored`
  - → when “can't open or read”: Sent to supervisor `o_supervisor`
  - agreed (A-c_a799cd6a): What should happen if an attachment can't be opened or read at all, for example a password-protected or damaged file, so we can't tell what it is? → **Don't ignore it. If an attachment can't be opened or read, send the email to me.**

### Already had two corrected submissions? `r_tries`
  - condition: Has the exporter already sent a second corrected submission and the documents are still not right? Only a reply with an invoice or COA counts as a corrected submission. Replies each arriving within 1 hour of the one before count together as one.
  - → when “no”: Email the exporter about the problem `s_ask`
  - → when “yes”: Sent to supervisor `o_supervisor`

### What came back in the thread? `r_reply`
"The exporter" means the address that sent the first email, plus any address copied on that first email at the same company domain. A reply from the exporter with an invoice or COA and every file readable starts a 1-hour wait for more replies, then the whole check is re-run using all documents in the thread. A newer document for the same lot, or a newer invoice, replaces the older one. An automatic out-of-office from anyone is ignored and the timer keeps running. The agent's own emails don't count as replies. A new email outside the thread that shares an invoice or lot number ends the waiting: both threads go to the supervisor.
  - condition: Has a new email outside this thread arrived that shares its invoice number or a lot number? If so, hand both to the supervisor. Otherwise, within 48 hours, has a reply arrived? If it is an automatic out-of-office, keep waiting. If a person other than the exporter sent it (supervisor, colleague, outside party or any other address), the agent stops and leaves the thread to the supervisor. The exporter is only the address that sent the first email, or an address copied on that first email at the same company domain. If it is from the exporter: does it have an invoice or COA with every attachment readable, or is it something else (a question, "we'll send it tomorrow", or any unreadable attachment, even alongside readable ones)? If nothing has arrived, has the reminder for the latest problem email been sent?
  - → when “exporter sent invoice or COA, all files readable”: Wait 1 hour for more replies `s_batch`
  - → when “no reply in 48 hours”: Send one reminder `s_remind`
  - → when “no reply 48 hours after reminder”: Sent to supervisor `o_supervisor`
  - → when “out-of-office”: Wait for the exporter's reply `s_wait`
  - → when “question, other message or any unreadable file”: Sent to supervisor `o_supervisor`
  - → when “someone other than the exporter replied”: Sent to supervisor `o_supervisor`
  - → when “linked new email arrived”: Documents come in a separate email `x_split`
  - agreed (A-c_bfdacc04): What should happen if the exporter's reply has no new documents, such as an out-of-office message, "we'll send it tomorrow" or a question? → **Only a reply with an invoice or COA counts as a corrected submission. Ignore out-of-office replies and keep the 48-hour timer running; we don't have a rule for questions, "we'll send it tomorrow" or other messages, so send those to me.**
  - agreed (A-c_aa2f1e61): If a reply has a readable invoice or COA and also a file that can't be opened, should we check the readable ones or send it to you? → **Send it to me, even if the other files are readable, the same as a first email with an attachment we can't open.**
  - agreed (A-c_34ad1cd7): If someone other than the exporter replies in the thread, for example you or a colleague, what should the agent do? → **If anyone other than the exporter replies, whether that's me, a colleague or an outside party, the agent stops and leaves the thread to me. The agent's own emails and automatic out-of-office replies don't count.**
  - agreed (A-c_21a91a85): Who counts as "the exporter" in a thread: only the address that sent the first email, or anyone at the same company? → **We don't have a written rule, so here's my call: the exporter is the address that sent the first email, plus any address copied on that first email at the same company domain. A reply from anyone else comes to me and the agent stops.**
  - agreed (A-c_69bc7ae8): If the exporter sends their corrections in several replies a few minutes apart (for example, one missing COA in each), should the agent check each reply straight away or wait a while and treat them as one corrected submission? → **We didn't have a rule, so here's my call: wait until 1 hour has passed since the exporter's latest reply with an invoice or COA, then check everything together and count it as one corrected submission. If a question, an unreadable file or someone else's message arrives during that hour, it comes to me.**
  - agreed (A-c_10e8bf7a): The exporter first sent a COA for the wrong lot (one that isn't on the invoice), then replied with the right COA. Does the corrected COA replace the wrong one, or does the wrong one still count as a problem? → **We didn't have a written rule for this, so my call: once we've reported the wrong-lot COA and the exporter has sent the right one, so every invoice lot has its COA, set the wrong one aside and ignore it in all checks. A new COA for a lot that isn't on the invoice is still a problem.**

### Follow-up in a new email? `r_stray`
Applies to new emails, not replies in an existing thread. A COA with no invoice and no link to an earlier shipment goes through the normal checks, so the exporter is asked for the invoice.
  - condition: Does the new email share an invoice number or lot number with an earlier shipment?
  - → when “yes”: Documents come in a separate email `x_split`
  - → when “no”: Review the documents `s_review`
  - agreed (A-c_b3a837e8): A first email arrives with a COA but no Commercial Invoice, and it has nothing to do with any earlier shipment. Do we ask the exporter for the invoice, or does it come straight to you? → **If it has no link to an earlier shipment, treat it as missing paperwork: ask the exporter for the invoice in the same thread, copying me. The quality check still comes first, so a failed or short-dated COA comes straight to me.**

### Is there a quality problem? `r_quality`
Comes before the paperwork checks. Don't ask the exporter to fix it or email them about it. Send the supervisor the lot, product, result and expiry date, plus anything else found, including missing paperwork. A blank or unreadable value is missing information, not a quality problem. A wrong-lot COA that has been set aside is not checked.
  - condition: Does any COA show any of these: an overall result with any wording other than Pass (ignore capitals), such as Fail, Pending, Conditional or Conforms; an expiry date that can be read more than one way (e.g. 03/04/2027) or has no day (e.g. April 2027); or an expiry date less than 90 days after the date the latest email with an invoice or COA was received? On a re-check after a reply, count from that reply, not from the first email.
  - → when “yes”: Sent to supervisor `o_supervisor`
  - → when “no”: Are all required documents there? `r_present`
  - agreed (A-c_3b6ae316): What should happen if a COA's overall result is something other than a clear Pass or Fail, such as "Pending", "Conditional" or "Conforms"? → **Only "Pass" (capitals don't matter) can be cleared. Any other wording, such as "Pending", "Conditional" or "Conforms", comes to me, and don't email the exporter about it; a blank or unreadable result still counts as missing.**
  - agreed (A-c_a8978e0b): How should we treat an expiry date that can be read more than one way (03/04/2027) or has no day (April 2027)? → **We don't have a rule, so send those to me and don't email the exporter. That covers any expiry date that can be read more than one way or has no day, even if every reading looks more than 90 days out.**
  - agreed (A-c_2e74227b): When documents are re-checked after a reply, is the 90-day expiry limit counted from the day the first email arrived or the day the latest reply arrived? → **There's no written rule for re-checks, so I'm deciding: count the 90 days from the date we received the latest email with an invoice or COA.**

### Anything more within the hour? `r_batch`
Automatic out-of-office replies are ignored.
  - condition: In the 1 hour after the exporter's latest reply with an invoice or COA: did nothing else arrive, did the exporter send another invoice or COA with every attachment readable, or did something else arrive (a question or other message, any unreadable file, or a person other than the exporter)?
  - → when “nothing more for 1 hour”: Review the documents `s_review`
  - → when “another invoice or COA”: Wait 1 hour for more replies `s_batch`
  - → when “other message, unreadable file or other sender”: Sent to supervisor `o_supervisor`

## Exceptions
_Something that can go wrong, and what to do about it._

### Documents come in a separate email `x_split`
If the earlier shipment is still waiting on the exporter (including the 1-hour wait for more replies), hand both threads to the supervisor. Stop reminding and checking the first thread and take no further action on either one.
  - when: A new email, not a reply in the thread, shares an invoice number or lot number with an earlier shipment
  - handling: There is no standard rule for this. Send it to the supervisor without emailing the exporter. If we're still waiting on the earlier thread, hand that over too and stop all work on both.
  - → Sent to supervisor `o_supervisor`
  - agreed (A-c_ec435ce5): Nothing leads to “Documents come in a separate email”. When does it happen? → **It happens when the exporter starts a new email instead of replying in the thread, for example to send a missing COA. I've added a check for this after the shipment paperwork check.**
  - agreed (A-c_7fca3ae7): How should we recognise that a new email belongs to a shipment we already have, for example a new email containing only a missing COA? → **We don't have a rule, so send these to me without emailing the exporter. Treat a new email that way if it shares an invoice number or lot number with an earlier shipment, or has COAs but no invoice.**
  - agreed (A-c_f90c5f08): If we're still waiting on the exporter in the first thread and they send the missing document in a new email, which comes to you, should the agent also stop reminding and checking the first thread? → **Yes, hand both threads to me. The agent stops reminding and checking the first one and takes no further action on either, whenever the linked new email arrives while we're still waiting.**

### Reply after clearance `x_late`
  - when: The exporter sends anything in the thread of a cleared shipment, other than an automatic out-of-office
  - handling: Send it to the supervisor. Don't re-clear the shipment or email the exporter.
  - → Sent to supervisor `o_supervisor`

## Outcomes
_A way the process can end._

### Cleared for receiving `o_cleared`
Email the invoice number, PO number, container number and lot numbers. Don't email the exporter. Any later reply from the exporter in the same thread, other than an automatic out-of-office, goes to the supervisor.
  - notify: receiving-team@harborlinewarehouse.example
  - agreed (A-c_f8dc1d3c): When a shipment is cleared, who needs to be told, and how (for example an email to the dock or an entry in a tracking sheet)? → **Email receiving-team@harborlinewarehouse.example with the invoice number, PO number, container number and lot numbers. Don't email the exporter.**
  - agreed (A-c_4c65ae77): Which document gives the container number, and what should happen if it isn't there? → **The container number comes from the Commercial Invoice and is required. If it's missing or unreadable, ask the exporter for it like any other missing value.**
  - agreed (A-c_b3f4894c): If the exporter replies in the same thread with a new or changed invoice or COA after the shipment has been cleared, what should happen? → **We don't have a rule; send it to me. Don't re-clear the shipment or email the exporter.**

### Ignored – not shipment documents `o_ignored`
No reply and no action. If an invoice or COA arrives later as a reply in the same thread, start the checks from the beginning, as for a new email.
  - notify: Nobody
  - agreed (A-c_49f55e1a): If an email is ignored (for example "documents to follow") and the invoice or COAs then arrive as a reply in that same thread, should the agent check them? → **Yes. Treat the first reply in that thread with an invoice or COA as a new shipment email and run the normal checks from the start; if a reply has an attachment that can't be opened or read, it comes to me, same as any new email.**

### Sent to supervisor `o_supervisor`
Once handed over, the agent takes no further action on that thread, even if the exporter sends more documents. For anything other than a quality problem, send a new email to the supervisor only, not in the exporter's thread, with the reason, the invoice and container numbers if known, and the original emails and attachments.
  - notify: Receiving supervisor (supervisor@harborlinewarehouse.example)
  - agreed (A-c_d4006170): If the exporter sends documents in the thread after it has been handed to you, should the agent check them or leave them to you? → **Leave them to me. Once a thread has been handed to the supervisor, the agent takes no further action on it.**
  - agreed (A-c_aa08028c): When something is handed to you for a reason other than a quality problem, what should the message to you contain, and should it be kept separate from the exporter's thread? → **Send a new email to me only (supervisor@harborlinewarehouse.example), not in the exporter's thread. Give the reason, the invoice and container numbers if known, and the original emails and attachments.**

## Systems
_A tool, inbox or database the work touches._

### Receiving inbox (Gmail) `sys_gmail`
  - used_for: Where the exporter's documents arrive
  - uses: Exporter emails shipment documents

## Agreed in review (process-wide)
- (A-c_b0ac52bd) If the invoice and COAs arrive in separate emails, how long should we wait for the rest before telling the exporter something is missing? → **No waiting period: one email is one shipment, so ask for what's missing straight away and count anything they send back in that thread. We don't have a rule for documents arriving in a separate new email, so send those to me.**
- (A-c_dac411b8) If a shipment still isn't cleared as the container's arrival gets close, who should be warned, how far ahead, and how do we know the arrival date? → **We don't have a rule for warnings based on arrival date, so don't build one into this pre-check. Follow-up runs on the 48-hour reply timers, and then it comes to me.**

## Out of scope — do not build
- none

## Still open — do not guess; raise SpecGapError if a run depends on one
- When checking whether a new email shares an invoice or lot number with an earlier shipment, should capitals, spaces and hyphens be ignored (so "LOT-123" and "lot 123" are the same)?
- If someone at your own company forwards an exporter's invoice or COAs to the receiving inbox, what should the agent do?
- Who should the reminder go to, and should you be copied as you are on the problem email?
