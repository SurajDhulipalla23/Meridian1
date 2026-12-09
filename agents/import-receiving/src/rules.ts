// Business logic. Pure functions only: no I/O, no tools, no Date.now().
// One function per Rule card in the spec; keep the card id in the doc comment
// so a failing eval can be traced back to the sentence the process owner wrote.
import type {
  AttachmentReading,
  CertificateOfAnalysis,
  CommercialInvoice,
  Conflict,
  Discrepancy,
  DocumentSource,
  EmailReading,
  MissingItem,
  QualityProblem,
  SharedNumber,
} from "./schema";

// ── Thresholds, each from the brief ─────────────────────────────────────────

/** r_quality / A-c_c7e9e050: an expiry less than 90 days after receipt is a quality problem. */
export const MIN_SHELF_LIFE_DAYS = 90;
/** r_tries: after the second corrected submission the thread goes to the supervisor. */
export const MAX_CORRECTED_SUBMISSIONS = 2;

// ── Normalisation, only as far as the brief allows ──────────────────────────

/** A blank or unreadable value counts as missing (in_coa, A-c_350ca575). */
export function isBlank(value: string | null | undefined): value is null | undefined {
  return value === null || value === undefined || value.trim() === "";
}

/** Lot numbers: ignore capitals, spaces and hyphens (r_consistent, A-c_8b9844f5). */
export function normalizeLot(lot: string): string {
  return lot.toLowerCase().replace(/[\s\-‐‑‒–—−]/g, "");
}

/** Product names: ignore capitals and extra spaces only (r_consistent, A-c_8b9844f5). */
export function normalizeProduct(name: string): string {
  return name.toLowerCase().trim().replace(/\s+/g, " ");
}

/** Overall result: ignore capitals (r_quality, A-c_3b6ae316). */
function normalizeResult(result: string): string {
  return result.trim().toLowerCase();
}

/** Invoice numbers: the brief allows no tolerance, so only surrounding whitespace is dropped. */
function invoiceNumberKey(value: string | null): string | null {
  return isBlank(value) ? null : value.trim();
}

function lotKey(value: string | null): string | null {
  if (isBlank(value)) return null;
  const key = normalizeLot(value);
  return key === "" ? null : key;
}

/** The bare address out of `Name <a@b.c>` or `a@b.c`, lower-cased. */
export function addressOf(mailbox: string): string {
  const angled = /<([^<>]+)>/.exec(mailbox);
  return (angled ? angled[1]! : mailbox).trim().toLowerCase();
}

function domainOf(address: string): string {
  const at = address.lastIndexOf("@");
  return at < 0 ? "" : address.slice(at + 1);
}

// ── The documents under review ──────────────────────────────────────────────

export interface Doc<T> {
  source: DocumentSource;
  fingerprint: string;
  fields: T;
}

export interface DocumentSet {
  invoices: Doc<CommercialInvoice>[];
  coas: Doc<CertificateOfAnalysis>[];
  /** r_present third branch: found inside a single email. */
  conflicts: Conflict[];
  /** The latest email that carried an invoice or COA (r_quality counts the 90 days from here, A-c_2e74227b). */
  latestDocumentEmail: { emailId: string; receivedAt: string } | null;
}

function uniqueByFingerprint<T extends { fingerprint: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => (seen.has(item.fingerprint) ? false : (seen.add(item.fingerprint), true)));
}

function invoicesIn(email: EmailReading): Doc<CommercialInvoice>[] {
  const docs = email.attachments.flatMap((a) =>
    a.documentType === "commercial_invoice" && a.invoice
      ? [{ source: { emailId: email.id, receivedAt: email.receivedAt, filename: a.filename }, fingerprint: a.fingerprint, fields: a.invoice }]
      : [],
  );
  // Exact duplicate copies of the same file count once (r_present, A-c_61f49c70).
  return uniqueByFingerprint(docs);
}

function coasIn(email: EmailReading): Doc<CertificateOfAnalysis>[] {
  const docs = email.attachments.flatMap((a) =>
    a.documentType === "certificate_of_analysis" && a.coa
      ? [{ source: { emailId: email.id, receivedAt: email.receivedAt, filename: a.filename }, fingerprint: a.fingerprint, fields: a.coa }]
      : [],
  );
  return uniqueByFingerprint(docs);
}

export function hasInvoiceOrCoa(email: EmailReading): boolean {
  return invoicesIn(email).length > 0 || coasIn(email).length > 0;
}

/** Every lot number a COA says it covers, normalised and de-duplicated. */
function coaLotKeys(coa: CertificateOfAnalysis): string[] {
  const keys = [coa.lotNumber, ...(coa.additionalLotNumbers ?? [])].map(lotKey).filter((k): k is string => k !== null);
  return [...new Set(keys)];
}

function coversSeveralLots(coa: CertificateOfAnalysis): boolean {
  return coaLotKeys(coa).length > 1;
}

function conflictsWithin(emailId: string, invoices: Doc<CommercialInvoice>[], coas: Doc<CertificateOfAnalysis>[]): Conflict[] {
  const conflicts: Conflict[] = [];

  if (invoices.length > 1) {
    // Same invoice number, different contents → two versions (A-c_61f49c70).
    const byNumber = new Map<string, Doc<CommercialInvoice>[]>();
    for (const doc of invoices) {
      const key = invoiceNumberKey(doc.fields.invoiceNumber);
      if (key !== null) byNumber.set(key, [...(byNumber.get(key) ?? []), doc]);
    }
    for (const [invoiceNumber, docs] of byNumber) {
      if (docs.length > 1) conflicts.push({ kind: "two_versions_of_one_invoice", emailId, invoiceNumber, filenames: docs.map((d) => d.source.filename) });
    }
    // Two or more invoices that are not versions of one number (A-c_aaec0839). An invoice whose
    // number is blank cannot be shown to be the same invoice as another, so it counts as a further one.
    const distinct = byNumber.size + invoices.filter((d) => invoiceNumberKey(d.fields.invoiceNumber) === null).length;
    if (distinct > 1) {
      conflicts.push({
        kind: "several_invoices_in_one_email",
        emailId,
        invoiceNumbers: invoices.map((d) => invoiceNumberKey(d.fields.invoiceNumber)),
        filenames: invoices.map((d) => d.source.filename),
      });
    }
  }

  // Two different COAs for the same lot (A-c_61f49c70).
  const byLot = new Map<string, Doc<CertificateOfAnalysis>[]>();
  for (const doc of coas) {
    const key = lotKey(doc.fields.lotNumber);
    if (key !== null) byLot.set(key, [...(byLot.get(key) ?? []), doc]);
  }
  for (const docs of byLot.values()) {
    if (docs.length > 1) {
      conflicts.push({ kind: "different_coas_for_one_lot", emailId, lotNumber: docs[0]!.fields.lotNumber!.trim(), filenames: docs.map((d) => d.source.filename) });
    }
  }
  return conflicts;
}

/**
 * Everything received in the thread, as one set of documents  [spec cards r_reply, s_ask]
 * `emails` is the first email followed by each corrected submission, oldest first.
 * A newer invoice replaces the older one; a newer COA for the same lot replaces the
 * older one (r_reply, A-c_ca1250a4). Exact duplicate copies count once (r_present).
 */
export function collectDocuments(emails: EmailReading[]): DocumentSet {
  let invoices: Doc<CommercialInvoice>[] = [];
  let coas: Doc<CertificateOfAnalysis>[] = [];
  const conflicts: Conflict[] = [];
  let latestDocumentEmail: DocumentSet["latestDocumentEmail"] = null;

  for (const email of emails) {
    const newInvoices = invoicesIn(email);
    const newCoas = coasIn(email);
    if (newInvoices.length === 0 && newCoas.length === 0) continue;
    latestDocumentEmail = { emailId: email.id, receivedAt: email.receivedAt };
    conflicts.push(...conflictsWithin(email.id, newInvoices, newCoas));

    if (newInvoices.length > 0) invoices = newInvoices;
    const replacedLots = new Set(newCoas.map((d) => lotKey(d.fields.lotNumber)).filter((k): k is string => k !== null));
    const resent = new Set(newCoas.map((d) => d.fingerprint));
    coas = coas
      .filter((old) => {
        const key = lotKey(old.fields.lotNumber);
        return !(key !== null && replacedLots.has(key)) && !resent.has(old.fingerprint);
      })
      .concat(newCoas);
  }
  return { invoices, coas, conflicts, latestDocumentEmail };
}

interface InvoiceLot {
  key: string;
  lotNumber: string;
  productNames: string[];
}

/** The lots on the invoice(s), one entry per distinct lot number, with the product name(s) on its line(s). */
export function invoiceLots(set: DocumentSet): InvoiceLot[] {
  const lots = new Map<string, InvoiceLot>();
  for (const invoice of set.invoices) {
    for (const line of invoice.fields.lines ?? []) {
      const key = lotKey(line.lotNumber);
      if (key === null) continue;
      const lot = lots.get(key) ?? { key, lotNumber: line.lotNumber!.trim(), productNames: [] };
      if (!isBlank(line.productName)) lot.productNames.push(line.productName.trim());
      lots.set(key, lot);
    }
  }
  return [...lots.values()];
}

/**
 * COAs from an earlier email that nothing has replaced and whose lot cannot be told
 * (lot number blank, or several lots on one certificate).
 * The brief says a newer document "for the same lot" replaces an older one, and that a reported
 * COA for a lot that isn't on the invoice is set aside (A-c_10e8bf7a). Whether a newly sent COA
 * was meant to replace one of these is not covered.
 */
export function unreplacedOlderCoas(set: DocumentSet, newEmailIds: string[]): Doc<CertificateOfAnalysis>[] {
  return set.coas.filter((doc) => {
    if (newEmailIds.includes(doc.source.emailId)) return false;
    return lotKey(doc.fields.lotNumber) === null || coversSeveralLots(doc.fields);
  });
}

/** Does this COA count as the one COA for this invoice lot? One COA covers exactly one lot (A-c_f48580a9). */
function isCoaFor(doc: Doc<CertificateOfAnalysis>, invoiceLotKey: string): boolean {
  return !coversSeveralLots(doc.fields) && lotKey(doc.fields.lotNumber) === invoiceLotKey;
}

/** COAs for a lot that isn't on the invoice (r_consistent, A-c_8b9844f5). None when the invoice shows no readable lot to compare against. */
export function wrongLotCoas(set: DocumentSet): Doc<CertificateOfAnalysis>[] {
  const onInvoice = new Set(invoiceLots(set).map((l) => l.key));
  if (onInvoice.size === 0) return [];
  return set.coas.filter((doc) => {
    const key = lotKey(doc.fields.lotNumber);
    return key !== null && !onInvoice.has(key); // blank lot number: missing information, reported by r_present
  });
}

/** A wrong-lot COA the exporter has been told about in a problem email. */
export interface ReportedWrongLotCoa {
  fingerprint: string;
  /** The email the reported copy came in. The same file sent again later is a new COA, not this one. */
  emailId: string;
  /** Every email of the shipment that had been received when it was reported. */
  receivedBeforeReport: string[];
}

/**
 * Set aside a wrong-lot COA  [spec cards r_consistent, r_quality; A-c_10e8bf7a]
 * A wrong-lot COA that we already reported to the exporter is set aside once they've sent the right one
 * and every invoice lot has its COA. It is then ignored in all checks, including quality and expiry.
 * A new COA for a lot that isn't on the invoice is still a problem.
 */
export function setAsideWrongLotCoas(set: DocumentSet, reported: ReportedWrongLotCoa[]): { set: DocumentSet; setAside: Doc<CertificateOfAnalysis>[] } {
  const lots = invoiceLots(set);
  // "Every invoice lot has its COA."
  const everyLotHasItsCoa = lots.length > 0 && lots.every((lot) => set.coas.some((doc) => isCoaFor(doc, lot.key)));
  if (reported.length === 0 || !everyLotHasItsCoa) return { set, setAside: [] };

  const setAside = wrongLotCoas(set).filter((doc) => {
    // "We've reported the wrong-lot COA": this very copy, not one sent since.
    const report = reported.find((r) => r.fingerprint === doc.fingerprint && r.emailId === doc.source.emailId);
    if (!report) return false;
    // "The exporter has sent the right one": a COA for an invoice lot that arrived after the report.
    return set.coas.some((other) => !report.receivedBeforeReport.includes(other.source.emailId) && lots.some((lot) => isCoaFor(other, lot.key)));
  });
  if (setAside.length === 0) return { set, setAside };
  return { set: { ...set, coas: set.coas.filter((doc) => !setAside.includes(doc)) }, setAside };
}

/**
 * Are all required documents there?  [spec card r_present]
 * Don't wait for more emails before asking for what's missing. If one email has two or more invoices, two versions of the same invoice, or two different COAs for the same lot, don't split it, pick one or email the exporter; send it to the supervisor. Exact duplicate copies of the same file count once.
 * condition: There is one Commercial Invoice and one COA for every lot number on it (one COA covers exactly one lot), and no required value, including the container number on the invoice, is blank or unreadable. Count exact duplicate copies of a file once. A separate branch applies if one email has two or more invoices with different invoice numbers, two different versions of the invoice with the same invoice number, or two different COAs for the same lot.
 * → "yes": Is the information consistent?
 * → "no": Already had two corrected submissions?
 * → "extra invoices or conflicting copies": Sent to supervisor
 * Agreed (A-c_f48580a9): How many COAs does a shipment need: one for every lot on the invoice, one for every product, or just one per shipment? → One Commercial Invoice, plus one COA for every lot number on it. One COA covers exactly one lot, so a single file doesn't cover several.
 * Agreed (A-c_aaec0839): What should happen if one email contains two or more invoices with different invoice numbers? → Send it to me without emailing the exporter, and don't try to split it.
 * Agreed (A-c_61f49c70): What should happen if one email has two different COAs for the same lot, or two different versions of the invoice with the same invoice number? → Send it to me without emailing the exporter, whether it's two different COAs for one lot or two versions of the invoice with the same number. Exact duplicate copies of the same file count once.
 */
export function areAllRequiredDocumentsThere(set: DocumentSet): { answer: "yes" | "no" | "extra invoices or conflicting copies"; missing: MissingItem[]; conflicts: Conflict[] } {
  const missing: MissingItem[] = [];

  // One Commercial Invoice (A-c_f48580a9) with every "must contain" value (in_ci; container number: A-c_4c65ae77).
  if (set.invoices.length === 0) missing.push({ kind: "missing_document", document: "commercial_invoice" });
  for (const invoice of set.invoices) {
    const blank = (field: string, lotNumber: string | null = null, productName: string | null = null) =>
      missing.push({ kind: "blank_field", document: "commercial_invoice", filename: invoice.source.filename, field, lotNumber, productName });
    if (isBlank(invoice.fields.invoiceNumber)) blank("invoice number");
    if (isBlank(invoice.fields.poNumber)) blank("PO number");
    if (isBlank(invoice.fields.containerNumber)) blank("container number");
    const lines = invoice.fields.lines ?? [];
    if (lines.length === 0) blank("products and lot numbers");
    lines.forEach((line, index) => {
      const product = isBlank(line.productName) ? null : line.productName.trim();
      const lot = isBlank(line.lotNumber) ? null : line.lotNumber.trim();
      if (product === null) blank(`product name (line ${index + 1})`, lot, null);
      if (lot === null) blank(`lot number (line ${index + 1})`, null, product);
    });
  }

  // One COA for every lot number on the invoice; one COA covers exactly one lot (A-c_f48580a9).
  for (const lot of invoiceLots(set)) {
    if (!set.coas.some((doc) => isCoaFor(doc, lot.key))) missing.push({ kind: "missing_document", document: "certificate_of_analysis", lotNumber: lot.lotNumber, productName: lot.productNames[0] ?? null });
  }

  // Every COA shows each "must contain" value (in_coa, A-c_350ca575).
  for (const coa of set.coas) {
    const f = coa.fields;
    const lot = isBlank(f.lotNumber) ? null : f.lotNumber.trim();
    const product = isBlank(f.productName) ? null : f.productName.trim();
    const blank = (field: string) => missing.push({ kind: "blank_field", document: "certificate_of_analysis", filename: coa.source.filename, field, lotNumber: lot, productName: product });
    if (product === null) blank("product name");
    if (lot === null) blank("lot number");
    if (isBlank(f.manufactureDate)) blank("manufacture date");
    if (isBlank(f.expiryDate)) blank("expiry date");
    if (isBlank(f.overallResult)) blank("overall result (Pass / Fail)");
    if (coversSeveralLots(f)) {
      const lots = [f.lotNumber, ...(f.additionalLotNumbers ?? [])].filter((l): l is string => !isBlank(l)).map((l) => l.trim());
      missing.push({ kind: "coa_covers_several_lots", filename: coa.source.filename, lotNumbers: lots });
    }
  }

  const answer = set.conflicts.length > 0 ? "extra invoices or conflicting copies" : missing.length > 0 ? "no" : "yes";
  return { answer, missing, conflicts: set.conflicts };
}

/**
 * Is the information consistent?  [spec card r_consistent]
 * The invoice is not compared against our own purchase orders. A wrong-lot COA that we already reported to the exporter is set aside once they've sent the right one and every invoice lot has its COA. It is then ignored in all checks, including quality and expiry.
 * (Pass the set that `setAsideWrongLotCoas` returns.)
 * condition: All of these hold: every invoice lot has a COA with the same lot number (ignore capitals, spaces and hyphens); no COA is for a lot that isn't on the invoice (not counting a wrong-lot COA that has been set aside); the product name on each COA matches the invoice line for that lot (ignore capitals and extra spaces only). Any other difference is a discrepancy.
 * → "yes": Cleared for receiving
 * → "no": Already had two corrected submissions?
 * Agreed (A-c_b1019eed): Some paths out of “Is the information consistent?” have no label. Which result of the check leads down each path? → Yes, everything matches: cleared for receiving. No, anything disagrees: we ask the exporter, unless they've already sent two corrected submissions, in which case it comes to me.
 * Agreed (A-c_8b9844f5): Which details must agree between the invoice and the COAs, and do any small differences count as a match (such as spacing or dashes in a lot number, or a shortened product name)? → Every invoice lot needs a COA with the same lot number (ignore capitals, spaces and hyphens), no COA may be for a lot that isn't on the invoice, and the product name must match for each lot (ignore capitals and extra spaces only). Any other difference, including a shortened product name, is a discrepancy and goes back to the exporter.
 * Agreed (A-c_c7e9e050): If the paperwork is complete and matches, but a COA says Fail or shows an expiry date that has already passed, what should happen? → Don't clear it or ask the exporter: send it to me with the lot, product, result and expiry date. That applies to a Fail or an expiry less than 90 days after the date we received the email (not just already expired), and it comes before any missing paperwork, which should be listed too.
 */
export function isTheInformationConsistent(set: DocumentSet): { consistent: boolean; discrepancies: Discrepancy[] } {
  const discrepancies: Discrepancy[] = [];
  const lots = invoiceLots(set);
  const byKey = new Map(lots.map((l) => [l.key, l]));

  // "Every invoice lot has a COA with the same lot number" is the same test as r_present's
  // "one COA for every lot", so a lot without a COA is reported there as a missing document.
  // With no readable lot on the invoice there is nothing to compare a COA against; r_present reports that.
  if (lots.length > 0) {
    // No COA may be for a lot that isn't on the invoice.
    for (const coa of wrongLotCoas(set)) {
      discrepancies.push({ kind: "coa_lot_not_on_invoice", filename: coa.source.filename, coaLotNumber: coa.fields.lotNumber!.trim(), invoiceLotNumbers: lots.map((l) => l.lotNumber) });
    }
    for (const coa of set.coas) {
      const key = lotKey(coa.fields.lotNumber);
      if (key === null) continue; // blank lot number: missing information, reported by r_present
      const lot = byKey.get(key);
      if (!lot) continue; // not on the invoice: reported above
      // The product name on each COA matches the invoice line for that lot.
      if (isBlank(coa.fields.productName) || lot.productNames.length === 0) continue; // blank: reported by r_present
      const coaProduct = normalizeProduct(coa.fields.productName);
      if (!lot.productNames.some((name) => normalizeProduct(name) === coaProduct)) {
        discrepancies.push({
          kind: "product_name_mismatch",
          filename: coa.source.filename,
          lotNumber: lot.lotNumber,
          invoiceValue: [...new Set(lot.productNames)].join(" / "),
          coaValue: coa.fields.productName.trim(),
        });
      }
    }
  }
  return { consistent: discrepancies.length === 0, discrepancies };
}

/**
 * Is it shipment paperwork?  [spec card r_isdocs]
 * condition: Can every attachment be opened and read (not password-protected or damaged)? If not, it goes to the supervisor. Otherwise, at least one attachment must be a Commercial Invoice or a Certificate of Analysis. Newsletters, rate sheets, general questions and out-of-office replies are not.
 * → "yes": Follow-up in a new email?
 * → "no": Ignored – not shipment documents
 * → "can't open or read": Sent to supervisor
 * Agreed (A-c_a799cd6a): What should happen if an attachment can't be opened or read at all, for example a password-protected or damaged file, so we can't tell what it is? → Don't ignore it. If an attachment can't be opened or read, send the email to me.
 */
export function isItShipmentPaperwork(attachments: AttachmentReading[]): { answer: "yes" | "no" | "can't open or read"; unreadable: string[] } {
  // No text at all, or text that cannot be made out, means the file can't be opened or read (A-c_a799cd6a).
  const unreadable = attachments.filter((a) => !a.hasText || a.documentType === "unreadable" || a.documentType === null).map((a) => a.filename);
  if (unreadable.length > 0) return { answer: "can't open or read", unreadable };
  // At least one attachment is a Commercial Invoice or a COA (A-c_ceb7679c).
  const isPaperwork = attachments.some((a) => a.documentType === "commercial_invoice" || a.documentType === "certificate_of_analysis");
  return { answer: isPaperwork ? "yes" : "no", unreadable };
}

/**
 * Already had two corrected submissions?  [spec card r_tries]
 * condition: Has the exporter already sent a second corrected submission and the documents are still not right? Only a reply with an invoice or COA counts as a corrected submission. Replies each arriving within 1 hour of the one before count together as one.
 * → "no": Email the exporter about the problem
 * → "yes": Sent to supervisor
 */
export function alreadyHadTwoCorrectedSubmissions(correctedSubmissions: number): boolean {
  return correctedSubmissions >= MAX_CORRECTED_SUBMISSIONS;
}

/**
 * Who counts as "the exporter"  [spec card r_reply, A-c_21a91a85]
 * The address that sent the first email, plus any address copied on that first email at the same company domain.
 */
export function exporterAddresses(firstEmail: { from: string; cc: string[] }): string[] {
  const sender = addressOf(firstEmail.from);
  const domain = domainOf(sender);
  const copied = firstEmail.cc.map(addressOf).filter((address) => domain !== "" && domainOf(address) === domain);
  return [...new Set([sender, ...copied])];
}

export type ReplyBranch =
  | "exporter sent invoice or COA, all files readable"
  | "no reply in 48 hours"
  | "no reply 48 hours after reminder"
  | "out-of-office"
  | "question, other message or any unreadable file"
  | "someone other than the exporter replied"
  | "linked new email arrived"
  /** Not a branch on the card: "The agent's own emails don't count as replies." The wait simply continues. */
  | "agent's own email";

/**
 * What came back in the thread?  [spec card r_reply]
 * "The exporter" means the address that sent the first email, plus any address copied on that first email at the same company domain. A reply from the exporter with an invoice or COA and every file readable starts a 1-hour wait for more replies, then the whole check is re-run using all documents in the thread. A newer document for the same lot, or a newer invoice, replaces the older one. An automatic out-of-office from anyone is ignored and the timer keeps running. The agent's own emails don't count as replies. A new email outside the thread that shares an invoice or lot number ends the waiting: both threads go to the supervisor.
 * condition: Has a new email outside this thread arrived that shares its invoice number or a lot number? If so, hand both to the supervisor. Otherwise, within 48 hours, has a reply arrived? If it is an automatic out-of-office, keep waiting. If a person other than the exporter sent it (supervisor, colleague, outside party or any other address), the agent stops and leaves the thread to the supervisor. The exporter is only the address that sent the first email, or an address copied on that first email at the same company domain. If it is from the exporter: does it have an invoice or COA with every attachment readable, or is it something else (a question, "we'll send it tomorrow", or any unreadable attachment, even alongside readable ones)? If nothing has arrived, has the reminder for the latest problem email been sent?
 * → "exporter sent invoice or COA, all files readable": Wait 1 hour for more replies
 * → "no reply in 48 hours": Send one reminder
 * → "no reply 48 hours after reminder": Sent to supervisor
 * → "out-of-office": Wait for the exporter's reply
 * → "question, other message or any unreadable file": Sent to supervisor
 * → "someone other than the exporter replied": Sent to supervisor
 * → "linked new email arrived": Documents come in a separate email
 * Agreed (A-c_bfdacc04): What should happen if the exporter's reply has no new documents, such as an out-of-office message, "we'll send it tomorrow" or a question? → Only a reply with an invoice or COA counts as a corrected submission. Ignore out-of-office replies and keep the 48-hour timer running; we don't have a rule for questions, "we'll send it tomorrow" or other messages, so send those to me.
 * Agreed (A-c_aa2f1e61): If a reply has a readable invoice or COA and also a file that can't be opened, should we check the readable ones or send it to you? → Send it to me, even if the other files are readable, the same as a first email with an attachment we can't open.
 * Agreed (A-c_34ad1cd7): If someone other than the exporter replies in the thread, for example you or a colleague, what should the agent do? → If anyone other than the exporter replies, whether that's me, a colleague or an outside party, the agent stops and leaves the thread to me. The agent's own emails and automatic out-of-office replies don't count.
 * Agreed (A-c_21a91a85): Who counts as "the exporter" in a thread: only the address that sent the first email, or anyone at the same company? → We don't have a written rule, so here's my call: the exporter is the address that sent the first email, plus any address copied on that first email at the same company domain. A reply from anyone else comes to me and the agent stops.
 */
export function whatCameBackInTheThread(
  reply: EmailReading | null,
  context: { exporter: string[]; agentSentIds: string[]; reminderSent: boolean; linkedNewEmailArrived: boolean },
): { branch: ReplyBranch; unreadable: string[] } {
  // A new email outside the thread that shares an invoice or lot number ends the waiting (x_split, A-c_f90c5f08).
  if (context.linkedNewEmailArrived) return { branch: "linked new email arrived", unreadable: [] };
  // Nothing arrived before the timer ran out: has the reminder for the latest problem email been sent? (A-c_dda8f08c)
  if (reply === null) return { branch: context.reminderSent ? "no reply 48 hours after reminder" : "no reply in 48 hours", unreadable: [] };
  // The agent's own emails don't count as replies (A-c_34ad1cd7).
  if (context.agentSentIds.includes(reply.id)) return { branch: "agent's own email", unreadable: [] };
  // An automatic out-of-office from anyone is ignored and the timer keeps running (A-c_bfdacc04).
  if (reply.isAutomaticOutOfOffice === true) return { branch: "out-of-office", unreadable: [] };
  // Anyone other than the exporter: the agent stops (A-c_34ad1cd7, A-c_21a91a85).
  if (!context.exporter.includes(addressOf(reply.from))) return { branch: "someone other than the exporter replied", unreadable: [] };
  // Any unreadable attachment, even alongside readable ones (A-c_aa2f1e61).
  const { unreadable } = isItShipmentPaperwork(reply.attachments);
  if (unreadable.length > 0) return { branch: "question, other message or any unreadable file", unreadable };
  // Only a reply with an invoice or COA counts as a corrected submission (A-c_bfdacc04).
  if (hasInvoiceOrCoa(reply)) return { branch: "exporter sent invoice or COA, all files readable", unreadable };
  return { branch: "question, other message or any unreadable file", unreadable };
}

export type BatchBranch =
  | "nothing more for 1 hour"
  | "another invoice or COA"
  | "other message, unreadable file or other sender"
  /** "Automatic out-of-office replies are ignored", and the agent's own emails don't count as replies: the hour keeps running. */
  | "ignored";

/**
 * Anything more within the hour?  [spec card r_batch]
 * Automatic out-of-office replies are ignored.
 * condition: In the 1 hour after the exporter's latest reply with an invoice or COA: did nothing else arrive, did the exporter send another invoice or COA with every attachment readable, or did something else arrive (a question or other message, any unreadable file, or a person other than the exporter)?
 * → "nothing more for 1 hour": Review the documents
 * → "another invoice or COA": Wait 1 hour for more replies
 * → "other message, unreadable file or other sender": Sent to supervisor
 * Agreed (A-c_69bc7ae8): wait until 1 hour has passed since the exporter's latest reply with an invoice or COA, then check everything together and count it as one corrected submission. If a question, an unreadable file or someone else's message arrives during that hour, it comes to me.
 * `arrived` is what came in during the hour (null: nothing). `what` says which kind of message it was, as r_reply names them.
 */
export function anythingMoreWithinTheHour(arrived: EmailReading | null, context: { exporter: string[]; agentSentIds: string[] }): { branch: BatchBranch; what: ReplyBranch | null; unreadable: string[] } {
  if (arrived === null) return { branch: "nothing more for 1 hour", what: null, unreadable: [] };
  const { branch: what, unreadable } = whatCameBackInTheThread(arrived, { ...context, reminderSent: false, linkedNewEmailArrived: false });
  if (what === "agent's own email" || what === "out-of-office") return { branch: "ignored", what, unreadable };
  if (what === "exporter sent invoice or COA, all files readable") return { branch: "another invoice or COA", what, unreadable };
  return { branch: "other message, unreadable file or other sender", what, unreadable };
}

/**
 * A reply in a thread we ignored earlier  [spec cards t_email, o_ignored; A-c_49f55e1a]
 * A thread was ignored when nothing in it so far was shipment paperwork (no invoice, no COA, every file readable).
 * A reply there counts as a new email if it has an invoice, a COA or a file that can't be opened or read.
 */
export function wasThreadIgnoredSoFar(earlierInThread: EmailReading[]): boolean {
  return earlierInThread.every((email) => isItShipmentPaperwork(email.attachments).answer === "no");
}

/** Is the sender at our own company (the domain of the addresses the brief names for the supervisor and the receiving team)? */
export function isFromOwnCompany(from: string, ownAddresses: string[]): boolean {
  const domain = domainOf(addressOf(from));
  return domain !== "" && ownAddresses.some((own) => domainOf(addressOf(own)) === domain);
}

/**
 * Follow-up in a new email?  [spec card r_stray; also the first question of r_reply → x_split]
 * Applies to new emails, not replies in an existing thread. A COA with no invoice and no link to an earlier shipment goes through the normal checks, so the exporter is asked for the invoice.
 * condition: Does the new email share an invoice number or lot number with an earlier shipment?
 * → "yes": Documents come in a separate email
 * → "no": Review the documents
 * Agreed (A-c_b3a837e8): A first email arrives with a COA but no Commercial Invoice, and it has nothing to do with any earlier shipment. → If it has no link to an earlier shipment, treat it as missing paperwork: ask the exporter for the invoice in the same thread, copying me. The quality check still comes first.
 *
 * `shared` holds numbers written identically in both emails. The brief leaves open whether capitals,
 * spaces and hyphens should be ignored here, so numbers that match only when those are ignored
 * are returned separately in `sharedOnlyIfFormattingIgnored` and never decided by this rule.
 */
export function followUpInANewEmail(newEmail: EmailReading, otherEmails: EmailReading[]): { followUp: boolean; shared: SharedNumber[]; sharedOnlyIfFormattingIgnored: SharedNumber[] } {
  const numbersIn = (email: EmailReading) => {
    const invoiceNumbers = new Set<string>();
    const lotNumbers = new Set<string>();
    for (const doc of invoicesIn(email)) {
      if (!isBlank(doc.fields.invoiceNumber)) invoiceNumbers.add(doc.fields.invoiceNumber.trim());
      for (const line of doc.fields.lines ?? []) if (!isBlank(line.lotNumber)) lotNumbers.add(line.lotNumber.trim());
    }
    for (const doc of coasIn(email)) {
      for (const raw of [doc.fields.lotNumber, ...(doc.fields.additionalLotNumbers ?? [])]) if (!isBlank(raw)) lotNumbers.add(raw.trim());
    }
    return { invoice_number: invoiceNumbers, lot_number: lotNumbers };
  };

  const mine = numbersIn(newEmail);
  const shared: SharedNumber[] = [];
  const sharedOnlyIfFormattingIgnored: SharedNumber[] = [];
  for (const other of otherEmails) {
    const theirs = numbersIn(other);
    for (const kind of ["invoice_number", "lot_number"] as const) {
      for (const value of mine[kind]) {
        for (const otherValue of theirs[kind]) {
          if (value === otherValue) shared.push({ kind, value, otherValue, otherEmailId: other.id });
          else if (normalizeLot(value) !== "" && normalizeLot(value) === normalizeLot(otherValue)) sharedOnlyIfFormattingIgnored.push({ kind, value, otherValue, otherEmailId: other.id });
        }
      }
    }
  }
  return { followUp: shared.length > 0, shared, sharedOnlyIfFormattingIgnored };
}

// ── Expiry dates ────────────────────────────────────────────────────────────

export type ExpiryReading =
  | { kind: "date"; year: number; month: number; day: number }
  /** Can be read more than one way, e.g. 03/04/2027 (A-c_a8978e0b). */
  | { kind: "ambiguous" }
  /** Has no day, e.g. April 2027 (A-c_a8978e0b). */
  | { kind: "no_day" }
  /** Not blank, but not a date format this rule knows how to read. */
  | { kind: "unrecognised" };

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

function isRealDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1) return false;
  return day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Read an expiry date exactly as written on the COA, without choosing between readings. */
export function readExpiryDate(written: string): ExpiryReading {
  const text = written
    .trim()
    .toLowerCase()
    .replace(/^(\d{4}-\d{1,2}-\d{1,2})t[\d:.]+(z|[+-]\d{2}:?\d{2})?$/, "$1") // ISO timestamp → its date
    .replace(/(\d)(st|nd|rd|th)\b/g, "$1");
  const tokens = text.split(/[\s,./\-‐-—]+/).filter((t) => t !== "");
  if (tokens.length === 0 || tokens.length > 3) return { kind: "unrecognised" };

  const monthNames = tokens.filter((t) => t in MONTHS);
  const numbers = tokens.filter((t) => /^\d+$/.test(t));
  if (monthNames.length + numbers.length !== tokens.length || monthNames.length > 1) return { kind: "unrecognised" };
  if (numbers.some((n) => n.length === 3 || n.length > 4)) return { kind: "unrecognised" };
  const fourDigit = numbers.filter((n) => n.length === 4);
  if (fourDigit.length > 1) return { kind: "unrecognised" };
  const year = fourDigit.length === 1 ? Number(fourDigit[0]) : null;
  const rest = numbers.filter((n) => n.length !== 4).map(Number);

  if (monthNames.length === 1) {
    const month = MONTHS[monthNames[0]!]!;
    if (year === null) return rest.length === 0 ? { kind: "unrecognised" } : { kind: "ambiguous" }; // "Apr 27", "03 Apr 27": which number is the year?
    if (rest.length === 0) return { kind: "no_day" }; // "April 2027"
    return isRealDate(year, month, rest[0]!) ? { kind: "date", year, month, day: rest[0]! } : { kind: "unrecognised" };
  }

  // Numbers only.
  if (year === null) return numbers.length >= 2 ? { kind: "ambiguous" } : { kind: "unrecognised" }; // "03/04/27", "04/27"
  if (rest.length === 0) return { kind: "no_day" }; // "2027"
  if (rest.length === 1) return rest[0]! >= 1 && rest[0]! <= 12 ? { kind: "no_day" } : { kind: "unrecognised" }; // "04/2027", "2027-04"
  const [a, b] = rest as [number, number];
  if (tokens[0]!.length === 4) {
    // Year first is written year-month-day.
    return isRealDate(year, a, b) ? { kind: "date", year, month: a, day: b } : { kind: "unrecognised" };
  }
  if (tokens[2]!.length !== 4) return { kind: "unrecognised" };
  const dayFirst = isRealDate(year, b, a);
  const monthFirst = isRealDate(year, a, b);
  if (dayFirst && monthFirst) return a === b ? { kind: "date", year, month: a, day: a } : { kind: "ambiguous" }; // 03/04/2027
  if (dayFirst) return { kind: "date", year, month: b, day: a };
  if (monthFirst) return { kind: "date", year, month: a, day: b };
  return { kind: "unrecognised" };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole calendar days from the day an email was received (UTC) to an expiry date. */
function daysAfterReceipt(expiry: { year: number; month: number; day: number }, receivedAt: string): number {
  const received = new Date(receivedAt);
  const receivedDay = Date.UTC(received.getUTCFullYear(), received.getUTCMonth(), received.getUTCDate());
  return Math.round((Date.UTC(expiry.year, expiry.month - 1, expiry.day) - receivedDay) / DAY_MS);
}

/**
 * Is there a quality problem?  [spec card r_quality]
 * Comes before the paperwork checks. Don't ask the exporter to fix it or email them about it. Send the supervisor the lot, product, result and expiry date, plus anything else found, including missing paperwork. A blank or unreadable value is missing information, not a quality problem. A wrong-lot COA that has been set aside is not checked.
 * (Pass the COAs of the set that `setAsideWrongLotCoas` returns.)
 * condition: Does any COA show any of these: an overall result with any wording other than Pass (ignore capitals), such as Fail, Pending, Conditional or Conforms; an expiry date that can be read more than one way (e.g. 03/04/2027) or has no day (e.g. April 2027); or an expiry date less than 90 days after the date the latest email with an invoice or COA was received? On a re-check after a reply, count from that reply, not from the first email.
 * → "yes": Sent to supervisor
 * → "no": Are all required documents there?
 * Agreed (A-c_3b6ae316): What should happen if a COA's overall result is something other than a clear Pass or Fail, such as "Pending", "Conditional" or "Conforms"? → Only "Pass" (capitals don't matter) can be cleared. Any other wording, such as "Pending", "Conditional" or "Conforms", comes to me, and don't email the exporter about it; a blank or unreadable result still counts as missing.
 * Agreed (A-c_a8978e0b): How should we treat an expiry date that can be read more than one way (03/04/2027) or has no day (April 2027)? → We don't have a rule, so send those to me and don't email the exporter. That covers any expiry date that can be read more than one way or has no day, even if every reading looks more than 90 days out.
 * Agreed (A-c_2e74227b): When documents are re-checked after a reply, is the 90-day expiry limit counted from the day the first email arrived or the day the latest reply arrived? → There's no written rule for re-checks, so I'm deciding: count the 90 days from the date we received the latest email with an invoice or COA.
 */
export function isThereAQualityProblem(
  coas: Doc<CertificateOfAnalysis>[],
  /** When the latest email with an invoice or COA was received (A-c_2e74227b). */
  latestDocumentEmailReceivedAt: string,
): { problems: QualityProblem[]; unrecognisedExpiryDates: { filename: string; lotNumber: string | null; expiryDate: string }[] } {
  const problems: QualityProblem[] = [];
  const unrecognisedExpiryDates: { filename: string; lotNumber: string | null; expiryDate: string }[] = [];

  for (const coa of coas) {
    const f = coa.fields;
    const reasons: QualityProblem["reasons"] = [];

    // Only "Pass" (capitals don't matter) can be cleared; a blank result is missing, not a quality problem (A-c_3b6ae316).
    if (!isBlank(f.overallResult) && normalizeResult(f.overallResult) !== "pass") reasons.push("result_not_pass");

    if (!isBlank(f.expiryDate)) {
      const reading = readExpiryDate(f.expiryDate);
      if (reading.kind === "ambiguous") reasons.push("expiry_date_ambiguous"); // A-c_a8978e0b
      else if (reading.kind === "no_day") reasons.push("expiry_date_has_no_day"); // A-c_a8978e0b
      else if (reading.kind === "unrecognised") unrecognisedExpiryDates.push({ filename: coa.source.filename, lotNumber: f.lotNumber, expiryDate: f.expiryDate });
      else if (daysAfterReceipt(reading, latestDocumentEmailReceivedAt) < MIN_SHELF_LIFE_DAYS) reasons.push("expiry_less_than_90_days_after_receipt"); // A-c_c7e9e050
    }

    if (reasons.length > 0) {
      problems.push({ filename: coa.source.filename, lotNumber: f.lotNumber, productName: f.productName, overallResult: f.overallResult, expiryDate: f.expiryDate, reasons });
    }
  }
  return { problems, unrecognisedExpiryDates };
}
