// Orchestration: follow the spec's flow from Trigger to an Outcome.
// Deterministic. Touch the world only through ctx.step / ctx.waitFor / ctx.now.
// This file is bundled into the Temporal workflow sandbox: import only from
// ./rules, ./schema, ./generated/* and "@meridian/agent-skeleton" (types + errors).
import { SpecGapError, THREAD_REPLY_EVENT, type AgentResult, type ProcessContext, type ThreadReply } from "@meridian/agent-skeleton";
import type { Outcome } from "./generated/spec-ref";
import {
  addressOf,
  alreadyHadTwoCorrectedSubmissions,
  anythingMoreWithinTheHour,
  areAllRequiredDocumentsThere,
  collectDocuments,
  exporterAddresses,
  followUpInANewEmail,
  invoiceLots,
  isBlank,
  isFromOwnCompany,
  isItShipmentPaperwork,
  isTheInformationConsistent,
  isThereAQualityProblem,
  MAX_CORRECTED_SUBMISSIONS,
  setAsideWrongLotCoas,
  unreplacedOlderCoas,
  wasThreadIgnoredSoFar,
  whatCameBackInTheThread,
  wrongLotCoas,
  type DocumentSet,
  type ReplyBranch,
  type ReportedWrongLotCoa,
} from "./rules";
import type { Conflict, Discrepancy, EmailReading, Input, MissingItem, QualityProblem, ResultData, SharedNumber } from "./schema";
import type { steps } from "./steps";

export type Result = AgentResult<Outcome, Record<string, unknown>>;

// The Outcome that means "a person needs to look at this" [o_supervisor].
// The hosts end a run here when the process raises SpecGapError.
export const ESCALATION_OUTCOME: Outcome = "sent_to_supervisor";

type Ctx = ProcessContext<typeof steps>;

// ── Constants, each from the brief ──────────────────────────────────────────

/** s_wait: wait up to 48 hours, and another 48 hours after a reminder. */
const REPLY_WAIT_MS = 48 * 60 * 60 * 1000;
/** s_batch (A-c_69bc7ae8): 1 hour since the exporter's latest reply with an invoice or COA. */
const MORE_REPLIES_WAIT_MS = 60 * 60 * 1000;
/** s_ask (A-c_bc3bb4ab) and o_supervisor (A-c_aa08028c). */
const SUPERVISOR = "supervisor@harborlinewarehouse.example";
/** o_cleared (A-c_f8dc1d3c). */
const RECEIVING_TEAM = "receiving-team@harborlinewarehouse.example";

// Not from the brief: technical bounds so no loop is open-ended.
/** There is no shipment register to consult, so r_stray and r_reply's linked-email check read this many recent inbox emails with attachments. */
const INBOX_LOOKBACK = 100;
/** Most thread events handled during one wait (out-of-office replies, duplicates) before giving up. */
const MAX_EVENTS_PER_WAIT = 50;

// Brief, "Still open".
const OPEN_NUMBER_FORMATTING =
  'When checking whether a new email shares an invoice or lot number with an earlier shipment, should capitals, spaces and hyphens be ignored (so "LOT-123" and "lot 123" are the same)?';
const OPEN_FORWARDED_BY_OWN_COMPANY = "If someone at your own company forwards an exporter's invoice or COAs to the receiving inbox, what should the agent do?";
/** Recorded as data on every run that sent a reminder (see s_remind below). */
const OPEN_REMINDER_RECIPIENTS = "Who should the reminder go to, and should you be copied as you are on the problem email?";

// ── Run state and results ───────────────────────────────────────────────────

interface Run {
  emailId: string;
  threadId: string;
  subject: string;
  exporterTo: string;
  correctedSubmissions: number;
  problemEmailsSent: number;
  remindersSent: number;
  notified: string[];
  /** Ids of the emails this run sent, so they are never taken for replies (r_reply). */
  sentIds: string[];
  /** Every email this run has read for the shipment, in order: what a hand-over gives the supervisor (o_supervisor). */
  originals: EmailReading[];
}

interface Findings {
  set: DocumentSet | null;
  qualityProblems: QualityProblem[];
  missing: MissingItem[];
  discrepancies: Discrepancy[];
  conflicts: Conflict[];
  /** File names of wrong-lot COAs set aside (A-c_10e8bf7a). */
  setAside: string[];
}

const NO_FINDINGS: Findings = { set: null, qualityProblems: [], missing: [], discrepancies: [], conflicts: [], setAside: [] };

function finish(run: Run, outcome: Outcome, reason: ResultData["reason"], summary: string, findings: Findings, extra: Partial<ResultData> = {}): Result {
  const invoice = findings.set?.invoices.length === 1 ? findings.set.invoices[0]!.fields : null;
  const data: ResultData = {
    reason,
    emailId: run.emailId,
    threadId: run.threadId,
    invoiceNumber: invoice?.invoiceNumber ?? null,
    poNumber: invoice?.poNumber ?? null,
    containerNumber: invoice?.containerNumber ?? null,
    lotNumbers: findings.set ? invoiceLots(findings.set).map((l) => l.lotNumber) : [],
    qualityProblems: findings.qualityProblems,
    missing: findings.missing,
    discrepancies: findings.discrepancies,
    conflicts: findings.conflicts,
    unreadableAttachments: [],
    sharedWithEarlierShipment: [],
    sharedWithNewEmail: [],
    setAsideCoas: findings.setAside,
    correctedSubmissions: run.correctedSubmissions,
    problemEmailsSent: run.problemEmailsSent,
    remindersSent: run.remindersSent,
    replyEmailId: null,
    replyFrom: null,
    notified: run.notified,
    openQuestions: run.remindersSent > 0 ? [OPEN_REMINDER_RECIPIENTS] : [],
    ...extra,
  };
  return { outcome, summary, data };
}

async function send(ctx: Ctx, run: Run, message: { to: string[]; cc?: string[]; subject: string; body: string; threadId?: string }): Promise<string> {
  const sent = await ctx.step("sendEmail", message);
  run.sentIds.push(sent.id);
  run.notified.push(...message.to, ...(message.cc ?? []));
  return sent.id;
}

/** One original email, as the supervisor is given it (o_supervisor, A-c_aa08028c). */
function describeOriginal(email: EmailReading, index: number): string {
  return [
    `${index + 1}. From ${email.from}, received ${email.receivedAt}, subject "${email.subject}"`,
    `   Attachments: ${email.attachments.length > 0 ? email.attachments.map((a) => a.filename).join(", ") : "none"}`,
    "   Message:",
    ...email.body.split("\n").map((line) => `   > ${line}`),
  ].join("\n");
}

/**
 * Sent to supervisor [o_supervisor] for anything other than a quality problem (A-c_aa08028c):
 * a new email to the supervisor only, not in the exporter's thread, with the reason, the invoice
 * and container numbers if known, and the original emails and attachments. The email tool cannot
 * attach or forward files, so each original email is quoted and its attachments are listed by name.
 * Once handed over the run ends: no further action on the thread (A-c_d4006170).
 */
async function handToSupervisor(ctx: Ctx, run: Run, reason: ResultData["reason"], summary: string, findings: Findings, extra: Partial<ResultData> = {}): Promise<Result> {
  const invoice = findings.set?.invoices.length === 1 ? findings.set.invoices[0]!.fields : null;
  await send(ctx, run, {
    to: [SUPERVISOR],
    subject: `Sent to supervisor – ${shipmentLabel(findings)}`,
    body: [
      `The email thread from ${run.exporterTo} (subject "${run.subject}") has been handed to you. The shipment has not been cleared, and the agent will take no further action on this thread.`,
      "",
      `Reason: ${summary}`,
      ...(invoice && !isBlank(invoice.invoiceNumber) ? [`Invoice number: ${invoice.invoiceNumber.trim()}`] : []),
      ...(invoice && !isBlank(invoice.containerNumber) ? [`Container number: ${invoice.containerNumber.trim()}`] : []),
      "",
      "Original emails (the attachments are on the original emails in the receiving inbox):",
      ...run.originals.map(describeOriginal),
    ].join("\n"),
  });
  ctx.note(`Handed to the supervisor (${reason}).`);
  return finish(run, "sent_to_supervisor", reason, summary, findings, extra);
}

/** The r_reply / r_batch branches that end the run because of what arrived in the thread. */
async function handOverReply(ctx: Ctx, run: Run, what: ReplyBranch, reply: EmailReading, unreadable: string[], exporter: string[], findings: Findings): Promise<Result> {
  const about = { replyEmailId: reply.id, replyFrom: reply.from };
  if (what === "someone other than the exporter replied") {
    // A-c_34ad1cd7: the agent stops and leaves the thread to the supervisor.
    return handToSupervisor(ctx, run, "reply_from_someone_else", `${reply.from} replied in the thread and is not the exporter (${exporter.join(", ")}). The agent has stopped and left the thread to the supervisor.`, findings, about);
  }
  if (unreadable.length > 0) {
    // A-c_aa2f1e61: even alongside readable files.
    return handToSupervisor(ctx, run, "reply_has_unreadable_attachment", `The exporter's reply has an attachment that can't be opened or read: ${unreadable.join(", ")}.`, findings, { ...about, unreadableAttachments: unreadable });
  }
  // A-c_bfdacc04: no rule for questions, "we'll send it tomorrow" or other messages.
  return handToSupervisor(ctx, run, "reply_not_a_corrected_submission", `The exporter (${reply.from}) replied without an invoice or Certificate of Analysis (a question or other message).`, findings, about);
}

// ── Wording of outgoing email ───────────────────────────────────────────────

const quoted = (value: string | null) => (isBlank(value) ? "(blank)" : `"${value.trim()}"`);
const documentName = (document: "commercial_invoice" | "certificate_of_analysis") => (document === "commercial_invoice" ? "Commercial Invoice" : "Certificate of Analysis");

function describeMissing(item: MissingItem): string {
  switch (item.kind) {
    case "missing_document":
      return item.document === "commercial_invoice"
        ? "Missing document: the Commercial Invoice."
        : `Missing document: a Certificate of Analysis for lot ${quoted(item.lotNumber)}${item.productName ? ` (${item.productName})` : ""}.`;
    case "blank_field": {
      const about = [item.lotNumber ? `lot ${quoted(item.lotNumber)}` : null, item.productName ? `product ${quoted(item.productName)}` : null].filter(Boolean).join(", ");
      return `Blank or unreadable value: ${item.field} on the ${documentName(item.document)} "${item.filename}"${about ? ` (${about})` : ""}.`;
    }
    case "coa_covers_several_lots":
      return `The Certificate of Analysis "${item.filename}" covers several lots (${item.lotNumbers.map(quoted).join(", ")}). We need one Certificate of Analysis for each lot.`;
  }
}

function describeDiscrepancy(item: Discrepancy): string {
  switch (item.kind) {
    case "coa_lot_not_on_invoice":
      return `Lot numbers disagree: the Certificate of Analysis "${item.filename}" is for lot ${quoted(item.coaLotNumber)}, but the Commercial Invoice lists ${item.invoiceLotNumbers.map(quoted).join(", ")}.`;
    case "product_name_mismatch":
      return `Product names disagree for lot ${quoted(item.lotNumber)}: the Commercial Invoice says ${quoted(item.invoiceValue)}, the Certificate of Analysis "${item.filename}" says ${quoted(item.coaValue)}.`;
  }
}

function describeConflict(item: Conflict): string {
  switch (item.kind) {
    case "several_invoices_in_one_email":
      return `One email has several invoices (${item.invoiceNumbers.map(quoted).join(", ")}): ${item.filenames.join(", ")}.`;
    case "two_versions_of_one_invoice":
      return `One email has different versions of invoice ${quoted(item.invoiceNumber)}: ${item.filenames.join(", ")}.`;
    case "different_coas_for_one_lot":
      return `One email has different Certificates of Analysis for lot ${quoted(item.lotNumber)}: ${item.filenames.join(", ")}.`;
  }
}

const QUALITY_REASON: Record<QualityProblem["reasons"][number], string> = {
  result_not_pass: "overall result is not Pass",
  expiry_date_ambiguous: "expiry date can be read more than one way",
  expiry_date_has_no_day: "expiry date has no day",
  expiry_less_than_90_days_after_receipt: "expiry date is less than 90 days after the documents were received",
};

function describeQuality(item: QualityProblem): string {
  return `Lot ${quoted(item.lotNumber)}, product ${quoted(item.productName)}, result ${quoted(item.overallResult)}, expiry date ${quoted(item.expiryDate)} ("${item.filename}"): ${item.reasons.map((r) => QUALITY_REASON[r]).join("; ")}.`;
}

const describeShared = (s: SharedNumber) => `${s.kind === "invoice_number" ? "invoice number" : "lot number"} ${quoted(s.value)}`;

const numbered = (lines: string[]) => lines.map((line, i) => `${i + 1}. ${line}`).join("\n");
const replySubject = (subject: string) => (/^\s*re:/i.test(subject) ? subject : `Re: ${subject}`);

/** Every problem, item by item, so the exporter can fix it in one reply (s_ask). */
function problemList(findings: Findings): string {
  return numbered([...findings.missing.map(describeMissing), ...findings.discrepancies.map(describeDiscrepancy)]);
}

function shipmentLabel(findings: Findings): string {
  const invoice = findings.set?.invoices[0]?.fields;
  return invoice && !isBlank(invoice.invoiceNumber) ? `invoice ${invoice.invoiceNumber.trim()}` : "shipment documents";
}

/** Brief, "Still open": numbers that are the same only if capitals, spaces and hyphens are ignored. */
function numberFormattingGap(uncertain: SharedNumber[]): SpecGapError {
  const first = uncertain[0]!;
  return new SpecGapError(
    `${OPEN_NUMBER_FORMATTING} Here the ${first.kind === "invoice_number" ? "invoice number" : "lot number"} ${quoted(first.value)} on one email and ${quoted(first.otherValue)} on an email in another thread are the same only if they are ignored.`,
  );
}

// ── The flow ────────────────────────────────────────────────────────────────

export async function process(ctx: Ctx, input: Input): Promise<Result> {
  // Trigger t_email: an email arrived in the receiving inbox.
  const trigger = await ctx.step("readEmail", { emailId: input.emailId, detectOutOfOffice: false });
  const run: Run = {
    emailId: trigger.id,
    threadId: trigger.threadId,
    subject: trigger.subject,
    exporterTo: addressOf(trigger.from),
    correctedSubmissions: 0,
    problemEmailsSent: 0,
    remindersSent: 0,
    notified: [],
    sentIds: [],
    originals: [trigger],
  };

  // The checks below are for a new email. A reply inside an existing thread is one of:
  //  - a reply in a thread we ignored earlier: it counts as a new email and goes through the normal
  //    checks from the start, as the first email of the shipment (t_email, o_ignored, A-c_49f55e1a);
  //  - a reply for a run that is still waiting on that thread (r_reply picks it up);
  //  - a reply after clearance (t_late → x_late), or in a thread already handed over (o_supervisor: no further action).
  const thread = await ctx.step("readThreadHeads", { threadId: trigger.threadId });
  const position = thread.findIndex((message) => message.id === trigger.id);
  if (position > 0) {
    const earlierInThread: EmailReading[] = [];
    for (const head of thread.slice(0, position)) earlierInThread.push(await ctx.step("readEmail", { emailId: head.id, detectOutOfOffice: false }));
    if (!wasThreadIgnoredSoFar(earlierInThread)) {
      const message = await ctx.step("readEmail", { emailId: input.emailId, detectOutOfOffice: true });
      // Automatic out-of-office replies are ignored in every one of the remaining cases (t_late, A-c_a1e505b3, r_reply).
      if (message.isAutomaticOutOfOffice === true) {
        return finish(run, "ignored_not_shipment_documents", "out_of_office", "Automatic out-of-office reply in an existing thread; ignored.", NO_FINDINGS);
      }
      throw new SpecGapError(
        `Email ${trigger.id} from ${trigger.from} is a reply in a thread (${trigger.threadId}) that already has shipment documents in it. What happens next depends on whether that thread's shipment was cleared (the reply goes to you), was already handed to you (no further action) or is still waiting for the exporter (the waiting check picks it up). A run that starts from a single email has no record of which it is: where should the agent look that up?`,
      );
    }
    ctx.note("Reply in a thread that was ignored so far: checked from the start as a new email (t_email, A-c_49f55e1a).");
  }

  // r_isdocs: Is it shipment paperwork?
  const paperwork = isItShipmentPaperwork(trigger.attachments);
  if (paperwork.answer === "can't open or read") {
    // A-c_a799cd6a
    return handToSupervisor(ctx, run, "unreadable_attachment", `An attachment on the email from ${trigger.from} can't be opened or read: ${paperwork.unreadable.join(", ")}.`, NO_FINDINGS, {
      unreadableAttachments: paperwork.unreadable,
    });
  }
  if (paperwork.answer === "no") {
    // o_ignored, A-c_ceb7679c: no reply and no action.
    return finish(run, "ignored_not_shipment_documents", "not_shipment_documents", "No Commercial Invoice or Certificate of Analysis attached; ignored with no reply.", NO_FINDINGS);
  }

  // Brief, "Still open": shipment documents sent in by someone at our own company.
  if (isFromOwnCompany(trigger.from, [SUPERVISOR, RECEIVING_TEAM])) {
    throw new SpecGapError(`${OPEN_FORWARDED_BY_OWN_COMPANY} Email ${trigger.id} (subject "${trigger.subject}") with an invoice or COA came from ${trigger.from}.`);
  }

  // r_stray: Follow-up in a new email? → x_split (A-c_7fca3ae7, A-c_b0ac52bd).
  // A COA with no invoice and no link to an earlier shipment goes on to the normal checks (A-c_b3a837e8).
  {
    const receivedAt = Date.parse(trigger.receivedAt);
    const inbox = await ctx.step("listInbox", { query: "has:attachment", limit: INBOX_LOOKBACK });
    const earlierIds = inbox.filter((head) => head.threadId !== trigger.threadId && head.id !== trigger.id && Date.parse(head.receivedAt) < receivedAt).map((head) => head.id);
    if (inbox.length >= INBOX_LOOKBACK) ctx.note(`r_stray look-back stopped at the ${INBOX_LOOKBACK} most recent inbox emails; older shipments were not compared.`);
    const earlier: EmailReading[] = [];
    for (const emailId of earlierIds) earlier.push(await ctx.step("readEmail", { emailId, detectOutOfOffice: false }));
    const stray = followUpInANewEmail(trigger, earlier);
    if (stray.followUp) {
      return handToSupervisor(
        ctx,
        run,
        "follow_up_in_new_email",
        `New email from ${trigger.from} shares ${stray.shared.map(describeShared).join(", ")} with an earlier shipment (email ${[...new Set(stray.shared.map((s) => s.otherEmailId))].join(", ")}). There is no standard rule for documents that come in a separate email; the exporter was not emailed.`,
        { ...NO_FINDINGS, set: collectDocuments([trigger]) },
        { sharedWithEarlierShipment: stray.shared },
      );
    }
    if (stray.sharedOnlyIfFormattingIgnored.length > 0) throw numberFormattingGap(stray.sharedOnlyIfFormattingIgnored);
  }

  const exporter = exporterAddresses(trigger); // A-c_21a91a85: counted from the first email of the shipment
  const submissions: EmailReading[] = [trigger];
  const seen = new Set<string>([trigger.id]);
  /** Wrong-lot COAs the exporter has been told about (A-c_10e8bf7a). */
  const reportedWrongLot: ReportedWrongLotCoa[] = [];
  /** Emails outside the thread already compared with this shipment (r_reply, first question). */
  const comparedOutside = new Set<string>();
  /** The emails of the latest corrected submission. */
  let latestSubmission: EmailReading[] = [];
  /** A reply that turned out to have arrived after the 1-hour wait had ended: the next thing r_reply looks at. */
  let nextReply: EmailReading | null = null;

  /** r_reply, first question: has a new email outside this thread arrived that shares its invoice number or a lot number? */
  const linkedNewEmail = async (shipmentEmails: EmailReading[]): Promise<SharedNumber[]> => {
    const since = Date.parse(trigger.receivedAt);
    const inbox = await ctx.step("listInbox", { query: "has:attachment", limit: INBOX_LOOKBACK });
    const shared: SharedNumber[] = [];
    const uncertain: SharedNumber[] = [];
    for (const head of inbox) {
      if (head.threadId === run.threadId || comparedOutside.has(head.id) || !(Date.parse(head.receivedAt) > since)) continue;
      comparedOutside.add(head.id);
      const other = await ctx.step("readEmail", { emailId: head.id, detectOutOfOffice: false });
      const link = followUpInANewEmail(other, shipmentEmails);
      if (link.shared.length > 0) run.originals.push(other);
      // Seen from this shipment: `value` is ours, the other email is the new one.
      shared.push(...link.shared.map((s) => ({ kind: s.kind, value: s.otherValue, otherValue: s.value, otherEmailId: other.id })));
      uncertain.push(...link.sharedOnlyIfFormattingIgnored.map((s) => ({ kind: s.kind, value: s.otherValue, otherValue: s.value, otherEmailId: other.id })));
    }
    if (shared.length === 0 && uncertain.length > 0) throw numberFormattingGap(uncertain);
    return shared;
  };

  /** x_split while waiting (A-c_f90c5f08): hand both threads over, stop reminding and checking, no further action on either. */
  const handOverLinked = (shared: SharedNumber[], findings: Findings) =>
    handToSupervisor(
      ctx,
      run,
      "linked_new_email_while_waiting",
      `While this shipment was still waiting on the exporter, a new email outside its thread (email ${[...new Set(shared.map((s) => s.otherEmailId))].join(", ")}) arrived that shares ${shared.map(describeShared).join(", ")} with it. There is no standard rule for documents that come in a separate email, so both threads are handed to you: the agent has stopped reminding and checking this thread, takes no further action on either, and has not emailed the exporter about the new email.`,
      findings,
      { sharedWithNewEmail: shared },
    );

  // s_review → r_quality → r_present → r_consistent → r_tries → s_ask → s_wait → r_reply → s_batch → r_batch → s_review …
  // Bounded by r_tries: the first email plus at most two corrected submissions.
  for (let check = 0; check <= MAX_CORRECTED_SUBMISSIONS; check++) {
    // s_review: everything received in the thread, newest version replacing the older one (A-c_ca1250a4);
    // a reported wrong-lot COA is set aside once the right one is in, and ignored in all checks (A-c_10e8bf7a).
    const { set, setAside } = setAsideWrongLotCoas(collectDocuments(submissions), reportedWrongLot);
    const newest = submissions[submissions.length - 1]!;
    const quality = isThereAQualityProblem(set.coas, set.latestDocumentEmail?.receivedAt ?? newest.receivedAt);
    const present = areAllRequiredDocumentsThere(set);
    const consistent = isTheInformationConsistent(set);
    const findings: Findings = {
      set,
      qualityProblems: quality.problems,
      missing: present.missing,
      discrepancies: consistent.discrepancies,
      conflicts: present.conflicts,
      setAside: setAside.map((doc) => doc.source.filename),
    };
    if (setAside.length > 0) ctx.note(`Set aside as an already reported wrong-lot COA: ${findings.setAside.join(", ")}.`);

    // r_quality: comes before the paperwork checks. Supervisor gets lot, product, result and expiry date,
    // plus anything else found, including missing paperwork. The exporter is not emailed. (A-c_c7e9e050)
    if (quality.problems.length > 0) {
      const other = [...present.conflicts.map(describeConflict), ...present.missing.map(describeMissing), ...consistent.discrepancies.map(describeDiscrepancy)];
      await send(ctx, run, {
        to: [SUPERVISOR],
        subject: `Quality problem – ${shipmentLabel(findings)}`,
        body: [
          `The documents from ${trigger.from} (subject "${trigger.subject}") show a quality problem. The shipment has not been cleared and the exporter has not been emailed about it.`,
          "",
          numbered(quality.problems.map(describeQuality)),
          ...(other.length > 0 ? ["", "Also found in the paperwork:", numbered(other)] : []),
        ].join("\n"),
      });
      return finish(run, "sent_to_supervisor", "quality_problem", `Quality problem on ${quality.problems.length} Certificate(s) of Analysis: ${quality.problems.map((p) => `lot ${quoted(p.lotNumber)} (${p.reasons.map((r) => QUALITY_REASON[r]).join("; ")})`).join(", ")}.`, findings);
    }
    if (quality.unrecognisedExpiryDates.length > 0) {
      const first = quality.unrecognisedExpiryDates[0]!;
      throw new SpecGapError(
        `The Certificate of Analysis "${first.filename}" (lot ${quoted(first.lotNumber)}) gives its expiry date as ${quoted(first.expiryDate)}, which isn't blank but isn't a date the check can read. Should that count as a missing value (ask the exporter), or go to you like a date that can be read more than one way?`,
      );
    }

    // r_present, third branch: extra invoices or conflicting copies → supervisor, exporter not emailed (A-c_aaec0839, A-c_61f49c70).
    if (present.answer === "extra invoices or conflicting copies") {
      return handToSupervisor(ctx, run, "extra_invoices_or_conflicting_copies", `${present.conflicts.map(describeConflict).join(" ")} Not split, none picked, exporter not emailed.`, findings);
    }

    // r_present "yes" → r_consistent "yes" → o_cleared (A-c_b1019eed).
    if (present.answer === "yes" && consistent.consistent) {
      const invoice = set.invoices[0]!.fields;
      const lots = invoiceLots(set).map((l) => l.lotNumber);
      // A-c_f8dc1d3c: email the receiving team; don't email the exporter.
      await send(ctx, run, {
        to: [RECEIVING_TEAM],
        subject: `Cleared for receiving – invoice ${invoice.invoiceNumber}, container ${invoice.containerNumber}`,
        body: [
          "The exporter's documents for this shipment are complete and consistent. It is cleared for receiving.",
          "",
          `Invoice number: ${invoice.invoiceNumber}`,
          `PO number: ${invoice.poNumber}`,
          `Container number: ${invoice.containerNumber}`,
          `Lot numbers: ${lots.join(", ")}`,
        ].join("\n"),
      });
      const cleared = `Invoice ${invoice.invoiceNumber} (PO ${invoice.poNumber}, container ${invoice.containerNumber}, lots ${lots.join(", ")}) is cleared for receiving.`;
      if (nextReply !== null) {
        // x_late (A-c_a1e505b3, A-c_b3f4894c): a reply that came in after the documents now cleared.
        // It goes to the supervisor; the shipment is not re-cleared and the exporter is not emailed.
        const late: EmailReading = nextReply;
        await send(ctx, run, {
          to: [SUPERVISOR],
          subject: `Reply after clearance – ${shipmentLabel(findings)}`,
          body: [
            `${cleared} After the documents it was cleared on, a further reply arrived in the thread. It has not been checked, the shipment has not been re-cleared and the exporter has not been emailed.`,
            "",
            `Invoice number: ${invoice.invoiceNumber}`,
            `Container number: ${invoice.containerNumber}`,
            "",
            "The reply (its attachments are on the original email in the receiving inbox):",
            describeOriginal(late, 0),
          ].join("\n"),
        });
        return finish(run, "cleared_for_receiving", "cleared", `${cleared} A later reply from ${late.from} in the thread was sent to the supervisor.`, findings, { replyEmailId: late.id, replyFrom: late.from });
      }
      return finish(run, "cleared_for_receiving", "cleared", cleared, findings);
    }

    // r_tries: Already had two corrected submissions? (A-c_ca1250a4, A-c_b1019eed)
    if (alreadyHadTwoCorrectedSubmissions(run.correctedSubmissions)) {
      return handToSupervisor(ctx, run, "still_wrong_after_two_corrected_submissions", `Still not right after the exporter's second corrected submission: ${[...present.missing.map(describeMissing), ...consistent.discrepancies.map(describeDiscrepancy)].join(" ")}`, findings);
    }

    // Before asking again: the exporter has just sent COAs, yet an older COA whose lot cannot be told is still
    // in the set. The brief only says a newer document "for the same lot" replaces an older one.
    if (latestSubmission.some((email) => email.attachments.some((a) => a.documentType === "certificate_of_analysis"))) {
      const stale = unreplacedOlderCoas(set, latestSubmission.map((email) => email.id));
      if (stale.length > 0) {
        const doc = stale[0]!;
        throw new SpecGapError(
          `The exporter's reply included new Certificates of Analysis, but an earlier one ("${doc.source.filename}", lot number ${quoted(doc.fields.lotNumber)}) has a blank lot number or covers several lots, so no new document is "for the same lot" and replaces it. How do we tell that a new COA is the corrected version of such an old one: by file name, by product, or should every earlier COA be dropped once the exporter sends new ones?`,
        );
      }
    }

    // s_ask: reply in the same thread to the exporter, supervisor copied, sent without approval,
    // every problem in one message with both values where they disagree (A-c_bc3bb4ab).
    const problems = problemList(findings);
    await send(ctx, run, {
      to: [run.exporterTo],
      cc: [SUPERVISOR],
      threadId: run.threadId,
      subject: replySubject(run.subject),
      body: [
        "Hello,",
        "",
        "We have checked the shipment documents in this email thread and cannot receive the shipment yet. Please send the following in one reply to this email:",
        "",
        problems,
        "",
        "Thank you,",
        "Receiving",
      ].join("\n"),
    });
    run.problemEmailsSent++;
    // The wrong-lot COAs in that message have now been reported to the exporter (A-c_10e8bf7a).
    for (const doc of wrongLotCoas(set)) {
      reportedWrongLot.push({ fingerprint: doc.fingerprint, emailId: doc.source.emailId, receivedBeforeReport: submissions.map((email) => email.id) });
    }

    // s_wait → r_reply
    let reminderSent = false; // one reminder after each problem email (A-c_dda8f08c)
    let deadline = ctx.now() + REPLY_WAIT_MS;
    let firstReply: EmailReading | null = null;

    for (let events = 0; firstReply === null; events++) {
      if (events >= MAX_EVENTS_PER_WAIT) {
        throw new SpecGapError(`More than ${MAX_EVENTS_PER_WAIT} messages arrived in thread ${run.threadId} during one 48-hour wait without a reply the check could act on. Should the agent keep waiting?`);
      }
      let reply: EmailReading | null = nextReply;
      nextReply = null;
      if (reply === null) {
        const remaining = deadline - ctx.now();
        const event = remaining > 0 ? await ctx.waitFor<ThreadReply>(THREAD_REPLY_EVENT, remaining) : null;
        if (event !== null) {
          if (seen.has(event.emailId)) continue; // already handled; the timer keeps running
          seen.add(event.emailId);
          reply = await ctx.step("readEmail", { emailId: event.emailId, detectOutOfOffice: true });
          if (reply.threadId !== run.threadId) {
            ctx.note(`Ignored event for email ${reply.id}: it is not in thread ${run.threadId}.`);
            continue;
          }
        }
      }

      const linked = await linkedNewEmail(submissions);
      const came =whatCameBackInTheThread(reply, { exporter, agentSentIds: run.sentIds, reminderSent, linkedNewEmailArrived: linked.length > 0 });
      if (reply !== null && came.branch !== "agent's own email" && came.branch !== "out-of-office") run.originals.push(reply);
      switch (came.branch) {
        case "linked new email arrived":
          return handOverLinked(linked, findings);

        case "agent's own email":
        case "out-of-office":
          // Ignored; the 48-hour timer keeps running (A-c_bfdacc04).
          continue;

        case "no reply in 48 hours": {
          // s_remind: one reminder, and the 48-hour timer starts again (A-c_dda8f08c).
          // The brief still leaves open who the reminder goes to and whether the supervisor is copied.
          // The step itself is agreed, and what it reminds of is the problem email, so it repeats that
          // message to the same people (s_ask); the open question is recorded with the result.
          await send(ctx, run, {
            to: [run.exporterTo],
            cc: [SUPERVISOR],
            threadId: run.threadId,
            subject: replySubject(run.subject),
            body: ["Hello,", "", "A reminder: we have not had a reply to our email about this shipment's documents, and cannot receive the shipment until we do. Please send the following in one reply to this email:", "", problems, "", "Thank you,", "Receiving"].join("\n"),
          });
          ctx.note(`Reminder sent to the problem email's recipients. Still open in the brief: ${OPEN_REMINDER_RECIPIENTS}`);
          run.remindersSent++;
          reminderSent = true;
          deadline = ctx.now() + REPLY_WAIT_MS;
          continue;
        }

        case "no reply 48 hours after reminder":
          return handToSupervisor(ctx, run, "no_reply_after_reminder", `No reply from the exporter 48 hours after the reminder. Still outstanding: ${[...present.missing.map(describeMissing), ...consistent.discrepancies.map(describeDiscrepancy)].join(" ")}`, findings);

        case "someone other than the exporter replied":
        case "question, other message or any unreadable file":
          return handOverReply(ctx, run, came.branch, reply!, came.unreadable, exporter, findings);

        case "exporter sent invoice or COA, all files readable":
          firstReply = reply!;
          break;
      }
    }

    // s_batch → r_batch (A-c_69bc7ae8): wait until 1 hour has passed since the exporter's latest reply with an
    // invoice or COA. The hour starts again with each such reply; all of them count as one corrected submission.
    const batch: EmailReading[] = [firstReply];
    let hourEnds: number = Date.parse(firstReply.receivedAt) + MORE_REPLIES_WAIT_MS;
    for (let events = 0, waiting = true; waiting; events++) {
      if (events >= MAX_EVENTS_PER_WAIT) {
        throw new SpecGapError(`More than ${MAX_EVENTS_PER_WAIT} messages arrived in thread ${run.threadId} while waiting 1 hour for more replies. Should the agent keep waiting?`);
      }
      const remaining: number = hourEnds - ctx.now();
      const event: ThreadReply | null = remaining > 0 ? await ctx.waitFor<ThreadReply>(THREAD_REPLY_EVENT, remaining) : null;
      let arrived: EmailReading | null = null;
      if (event !== null) {
        if (seen.has(event.emailId)) continue;
        seen.add(event.emailId);
        arrived = await ctx.step("readEmail", { emailId: event.emailId, detectOutOfOffice: true });
        if (arrived.threadId !== run.threadId) {
          ctx.note(`Ignored event for email ${arrived.id}: it is not in thread ${run.threadId}.`);
          continue;
        }
      }

      // x_split applies during the 1-hour wait too.
      const linked = await linkedNewEmail([...submissions, ...batch]);
      if (linked.length > 0) {
        if (arrived !== null) run.originals.push(arrived);
        return handOverLinked(linked, findings);
      }

      let more = anythingMoreWithinTheHour(arrived, { exporter, agentSentIds: run.sentIds });
      if (more.branch === "ignored") continue; // out-of-office (r_batch) or the agent's own email
      if (arrived !== null && Date.parse(arrived.receivedAt) > hourEnds) {
        // "Replies each arriving within 1 hour of the one before count together as one" (r_tries). This one was
        // received after the hour had ended, so nothing more came within it; r_reply deals with it next.
        ctx.note(`Email ${arrived.id} was received more than 1 hour after the exporter's latest reply with an invoice or COA; it is not part of this corrected submission.`);
        nextReply = arrived;
        more = anythingMoreWithinTheHour(null, { exporter, agentSentIds: run.sentIds });
      }
      switch (more.branch) {
        case "nothing more for 1 hour":
          waiting = false;
          break;
        case "another invoice or COA":
          run.originals.push(arrived!);
          batch.push(arrived!);
          hourEnds = Date.parse(arrived!.receivedAt) + MORE_REPLIES_WAIT_MS;
          break;
        case "other message, unreadable file or other sender":
          run.originals.push(arrived!);
          return handOverReply(ctx, run, more.what!, arrived!, more.unreadable, exporter, findings);
      }
    }

    // One corrected submission: re-run the whole check using all documents in the thread (r_batch → s_review).
    submissions.push(...batch);
    latestSubmission = batch;
    run.correctedSubmissions++;
  }

  // r_tries ends the loop on the check after the second corrected submission, so this cannot be reached.
  throw new Error("import-receiving: review loop ended without an outcome");
}
